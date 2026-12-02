// ── granular processor (AudioWorklet) ────────────────────────────
// Scatters windowed grains from loaded sample buffers or from a live
// input ring buffer (fed by per-lane GRAIN SEND).

const HANN_SIZE = 2048;

class GranularProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.samples = new Map();
    this.grains = [];
    this.scheduled = [];
    this.pool = [];
    this.maxGrains = 260;
    this.maxScheduled = 900;

    this.window = new Float32Array(HANN_SIZE + 1);
    for (let i = 0; i <= HANN_SIZE; i++) {
      this.window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / HANN_SIZE);
    }

    // Live capture ring: the last 8 seconds of whatever is sent here.
    this.liveLen = Math.ceil(8 * sampleRate);
    this.liveL = new Float32Array(this.liveLen);
    this.liveR = new Float32Array(this.liveLen);
    this.liveWrite = 0;
    this.liveFilled = 0;

    const opts = (options && options.processorOptions) || {};
    if (Array.isArray(opts.bank)) {
      for (const b of opts.bank) this._register(b.id, b.channels);
    }
    this.eventQueue = Array.isArray(opts.events)
      ? opts.events.slice().sort((a, b) => a.time - b.time)
      : null;
    this.eventIndex = 0;

    this.port.onmessage = (e) => this.handle(e.data);
  }

  _register(id, rawChannels) {
    const channels = rawChannels.map(c => (c instanceof Float32Array ? c : new Float32Array(c)));
    this.samples.set(id, {
      chL: channels[0] || new Float32Array(1),
      chR: channels[1] || channels[0] || new Float32Array(1),
      len: channels[0] ? channels[0].length : 1
    });
  }

  handle(msg) {
    switch (msg.type) {
      case 'load':
        this._register(msg.id, msg.channels);
        break;
      case 'note':
        this.schedule(msg);
        break;
      case 'clear':
        this.scheduled.length = 0;
        for (const g of this.grains) this.pool.push(g);
        this.grains.length = 0;
        break;
      case 'drop':
        this.samples.delete(msg.id);
        break;
      case 'debug':
        this.port.postMessage({
          type: 'debug',
          filled: this.liveFilled,
          write: this.liveWrite,
          grains: this.grains.length,
          scheduled: this.scheduled.length,
          inputPeak: this.lastInputPeak || 0,
          inputPeakHold: this.inputPeakHold || 0,
          outputPeak: this.outputPeak || 0
        });
        this.inputPeakHold = 0;
        this.outputPeak = 0;
        break;
    }
  }

  schedule(msg) {
    const live = msg.sampleId === 'live';
    const buf = live ? null : this.samples.get(msg.sampleId);
    if (!live && !buf) return;
    if (live && this.liveFilled < 512) return;

    const len = live ? this.liveLen : buf.len;
    const count = Math.max(1, Math.min(48, msg.count ?? 8));
    const filled = live ? Math.min(this.liveFilled, this.liveLen) : len;

    const posFrac = Math.max(0, Math.min(1, msg.pos ?? 0.5));
    let center;
    if (live) {
      const back = Math.floor((0.12 + posFrac * 0.76) * filled);
      center = ((this.liveWrite - back) % len + len) % len;
    } else {
      center = posFrac * len;
    }

    const spread = (msg.spread ?? 0.08) * filled;
    const duration = msg.duration ?? 0.25;
    const size = msg.size ?? 0.08;
    const pitch = msg.pitch ?? 1;
    const jitter = msg.jitter ?? 0.12;
    const pan = msg.pan ?? 0;
    const panSpread = msg.panSpread ?? 0.6;
    const amp = msg.amp ?? 0.5;
    const reverseProb = msg.reverseProb ?? 0.35;
    const base = msg.time ?? currentTime;

    for (let n = 0; n < count; n++) {
      const offset = (Math.random() * 2 - 1) * spread;
      let p = center + offset;
      if (live) p = ((p % len) + len) % len;
      else p = Math.max(0, Math.min(len - 2, p));

      const panPos = Math.max(-1, Math.min(1, pan + (Math.random() * 2 - 1) * panSpread));
      const a = (panPos + 1) * 0.5;
      const gain = amp * (0.45 + Math.random() * 0.55);

      this.scheduled.push({
        live,
        chL: live ? this.liveL : buf.chL,
        chR: live ? this.liveR : buf.chR,
        len,
        pos: p,
        rate: pitch * (1 + (Math.random() * 2 - 1) * jitter),
        reverse: Math.random() < reverseProb,
        dur: Math.max(64, Math.floor((size * (0.6 + Math.random() * 0.9)) * sampleRate)),
        ampL: gain * Math.sqrt(1 - a),
        ampR: gain * Math.sqrt(a),
        startAt: base + Math.random() * duration
      });
      if (this.scheduled.length > this.maxScheduled) this.scheduled.shift();
    }
  }

  acquire() {
    let g = this.pool.pop();
    if (!g) {
      if (this.grains.length >= this.maxGrains) {
        g = this.grains.shift();
      } else {
        g = {};
        this.grains.push(g);
      }
    }
    return g;
  }

  renderGrain(g, outL, outR, frames) {
    for (let n = g.startFrame; n < frames; n++) {
      if (g.i >= g.dur) break;

      let p = g.pos;
      if (g.wrap) {
        p = ((p % g.len) + g.len) % g.len;
      } else if (p < 1 || p >= g.len - 2) {
        break;
      }

      const idx = p | 0;
      const idx2 = g.wrap ? (idx + 1) % g.len : idx + 1;
      const frac = p - idx;
      const l0 = g.chL[idx], l1 = g.chL[idx2];
      const r0 = g.chR[idx], r1 = g.chR[idx2];
      const sL = l0 + (l1 - l0) * frac;
      const sR = r0 + (r1 - r0) * frac;

      const wIdx = (g.i / g.dur) * HANN_SIZE;
      const w0 = wIdx | 0;
      const w1 = w0 + 1 <= HANN_SIZE ? w0 + 1 : HANN_SIZE;
      const env = this.window[w0] + (this.window[w1] - this.window[w0]) * (wIdx - w0);

      outL[n] += sL * env * g.ampL;
      outR[n] += sR * env * g.ampR;

      g.pos += g.reverse ? -g.rate : g.rate;
      g.i++;

      if (g.wrap) {
        if (g.pos >= g.len) g.pos -= g.len;
        else if (g.pos < 0) g.pos += g.len;
      }
    }

    // The next block starts at its own frame 0; startFrame only marks
    // where the grain begins inside the block it was born in.
    g.startFrame = 0;
    if (g.i >= g.dur) g.active = false;
    if (!g.wrap && (g.pos < 1 || g.pos >= g.len - 2)) g.active = false;
  }

  process(inputs, outputs) {
    const out = outputs[0];
    const outL = out[0];
    const outR = out[1] || out[0];
    const frames = outL.length;
    outL.fill(0);
    if (outR !== outL) outR.fill(0);

    // Feed the live ring.
    const input = inputs[0];
    const inL = input && input[0];
    const inR = input && (input[1] || input[0]);
    let inPeak = 0;
    for (let i = 0; i < frames; i++) {
      const l = inL ? inL[i] : 0;
      const r = inR ? inR[i] : 0;
      this.liveL[this.liveWrite] = l;
      this.liveR[this.liveWrite] = r;
      const a = Math.abs(l), b = Math.abs(r);
      if (a > inPeak) inPeak = a;
      if (b > inPeak) inPeak = b;
      this.liveWrite = (this.liveWrite + 1) % this.liveLen;
    }
    this.lastInputPeak = inPeak;
    this.inputPeakHold = Math.max(this.inputPeakHold || 0, inPeak);
    this.liveFilled = Math.min(this.liveLen, this.liveFilled + frames);

    const now = currentTime;
    const blockEnd = now + frames / sampleRate;

    if (this.eventQueue) {
      while (this.eventIndex < this.eventQueue.length && this.eventQueue[this.eventIndex].time <= blockEnd) {
        this.schedule(this.eventQueue[this.eventIndex]);
        this.eventIndex++;
      }
    }

    for (let i = this.scheduled.length - 1; i >= 0; i--) {
      const s = this.scheduled[i];
      if (s.startAt > blockEnd) continue;
      const g = this.acquire();
      g.chL = s.chL;
      g.chR = s.chR;
      g.len = s.len;
      g.pos = s.pos;
      g.rate = s.rate;
      g.reverse = s.reverse;
      g.wrap = s.live;
      g.i = 0;
      g.dur = s.dur;
      g.ampL = s.ampL;
      g.ampR = s.ampR;
      g.active = true;
      g.startFrame = Math.max(0, Math.round((s.startAt - now) * sampleRate));
      this.scheduled.splice(i, 1);
    }

    for (let i = this.grains.length - 1; i >= 0; i--) {
      const g = this.grains[i];
      if (!g.active) { this.pool.push(g); this.grains.splice(i, 1); continue; }
      this.renderGrain(g, outL, outR, frames);
      if (!g.active) { this.pool.push(g); this.grains.splice(i, 1); }
    }

    let outPeak = 0;
    for (let i = 0; i < frames; i++) {
      const a = Math.abs(outL[i]);
      const b = Math.abs(outR[i]);
      if (a > outPeak) outPeak = a;
      if (b > outPeak) outPeak = b;
    }
    this.outputPeak = Math.max(this.outputPeak || 0, outPeak);

    return true;
  }
}

registerProcessor('granular-processor', GranularProcessor);
