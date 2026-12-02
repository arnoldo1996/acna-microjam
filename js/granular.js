// ── granular front-end + built-in procedural texture bank ─────────

// ── procedural source material ─────────────────────────────────
function normalize(channels, peak = 0.9) {
  let max = 1e-6;
  for (const c of channels) for (let i = 0; i < c.length; i++) max = Math.max(max, Math.abs(c[i]));
  const g = peak / max;
  for (const c of channels) for (let i = 0; i < c.length; i++) c[i] *= g;
  return channels;
}

function metal(sr, seconds = 3.6) {
  const n = Math.floor(sr * seconds);
  const out = new Float32Array(n);
  const partials = [];
  for (let p = 0; p < 11; p++) {
    const f = 70 + Math.pow(Math.random(), 1.7) * 3400;
    partials.push({
      f, amp: 0.5 / (1 + p * 0.5), ph: Math.random() * Math.PI * 2,
      lfo: 0.05 + Math.random() * 0.4, lph: Math.random() * 6.28
    });
  }
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let s = 0;
    for (const p of partials) {
      s += Math.sin(2 * Math.PI * p.f * t + p.ph) * p.amp * (0.55 + 0.45 * Math.sin(2 * Math.PI * p.lfo * t + p.lph));
    }
    s += (Math.random() * 2 - 1) * 0.06;
    out[i] = s;
  }
  return normalize([out]);
}

function water(sr, seconds = 4.2) {
  const n = Math.floor(sr * seconds);
  const out = new Float32Array(n);
  let lp = 0, lp2 = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const mod = 0.5 + 0.5 * Math.sin(2 * Math.PI * 0.09 * t + 1.3);
    const k = 0.004 + mod * 0.028;
    lp += ((Math.random() * 2 - 1) - lp) * k;
    lp2 += (lp - lp2) * 0.4;
    out[i] = lp2 * 0.9;
  }
  // bubbles
  for (let b = 0; b < 34; b++) {
    const at = Math.floor(Math.random() * (n - sr * 0.4));
    const f = 300 + Math.random() * 1400;
    const dur = Math.floor(sr * (0.04 + Math.random() * 0.12));
    for (let i = 0; i < dur; i++) {
      const env = Math.exp(-i / (dur * 0.35));
      out[at + i] += Math.sin((2 * Math.PI * f * i) / sr) * env * 0.18;
    }
  }
  return normalize([out], 0.85);
}

function voice(sr, seconds = 3.2) {
  const n = Math.floor(sr * seconds);
  const out = new Float32Array(n);
  const formants = [700, 1150, 2600, 3400];
  const gains = [1, 0.6, 0.35, 0.15];
  const f0 = 108;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const vib = 1 + 0.008 * Math.sin(2 * Math.PI * 5.2 * t);
    let s = 0;
    for (let h = 1; h <= 16; h++) {
      const f = f0 * h * vib;
      let amp = 0.02;
      for (let k = 0; k < formants.length; k++) {
        const d = Math.abs(f - formants[k]) / formants[k];
        amp += (0.5 * gains[k]) / (1 + d * d * 28);
      }
      s += Math.sin(2 * Math.PI * f * t + h) * amp / Math.sqrt(h);
    }
    const breath = (Math.random() * 2 - 1) * 0.02;
    out[i] = (s + breath) * (0.8 + 0.2 * Math.sin(2 * Math.PI * 0.22 * t));
  }
  return normalize([out], 0.8);
}

function crackle(sr, seconds = 3.4) {
  const n = Math.floor(sr * seconds);
  const out = new Float32Array(n);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    lp += ((Math.random() * 2 - 1) - lp) * 0.02;
    out[i] = lp * 0.25;
  }
  const clicks = Math.floor(seconds * 90);
  for (let c = 0; c < clicks; c++) {
    const at = Math.floor(Math.random() * (n - 400));
    const amp = 0.1 + Math.random() * 0.45;
    const dur = 40 + Math.floor(Math.random() * 260);
    for (let i = 0; i < dur; i++) {
      out[at + i] += (Math.random() * 2 - 1) * Math.exp(-i / (dur * 0.25)) * amp;
    }
  }
  return normalize([out], 0.85);
}

function drone(sr, seconds = 5.0) {
  const n = Math.floor(sr * seconds);
  const out = new Float32Array(n);
  const freqs = [41.2, 61.7, 82.4, 110, 164.8, 220.5];
  const base = freqs.map(f => ({ f: f * (0.995 + Math.random() * 0.01), ph: Math.random() * 6.28, amp: 0.5 / f }));
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let s = 0;
    for (const p of base) {
      s += Math.sin(2 * Math.PI * p.f * t + p.ph) * p.amp * 100;
    }
    s += (Math.random() * 2 - 1) * 0.03;
    out[i] = s * (0.7 + 0.3 * Math.sin(2 * Math.PI * 0.07 * t));
  }
  return normalize([out], 0.8);
}

function tonal(sr, seconds = 3.4) {
  const n = Math.floor(sr * seconds);
  const out = new Float32Array(n);
  const f0 = 130.81; // C3
  const partials = [1, 2, 3, 4, 5, 6, 8, 10];
  const amps = [1, 0.5, 0.35, 0.22, 0.16, 0.11, 0.07, 0.05];
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let s = 0;
    for (let p = 0; p < partials.length; p++) {
      s += Math.sin(2 * Math.PI * f0 * partials[p] * t + p * 0.7)
        * amps[p] * Math.exp(-t * (0.55 + p * 0.12));
    }
    const attack = Math.min(1, t / 0.015);
    out[i] = s * attack + (Math.random() * 2 - 1) * 0.008;
  }
  return normalize([out], 0.85);
}

export function makeTextures(sr) {
  return [
    { id: 'tex-tonal', name: 'STRUCK TONE', channels: tonal(sr), builtin: true },
    { id: 'tex-metal', name: 'RESONANT METAL', channels: metal(sr), builtin: true },
    { id: 'tex-water', name: 'SUBMERGED WATER', channels: water(sr), builtin: true },
    { id: 'tex-voice', name: 'FORMANT VOICE', channels: voice(sr), builtin: true },
    { id: 'tex-crackle', name: 'SURFACE CRACKLE', channels: crackle(sr), builtin: true },
    { id: 'tex-drone', name: 'BENTHIC DRONE', channels: drone(sr), builtin: true }
  ];
}

// Names available before the audio engine has booted.
export const BUILTIN_TEXTURES = [
  { id: 'tex-tonal', name: 'STRUCK TONE', builtin: true },
  { id: 'tex-metal', name: 'RESONANT METAL', builtin: true },
  { id: 'tex-water', name: 'SUBMERGED WATER', builtin: true },
  { id: 'tex-voice', name: 'FORMANT VOICE', builtin: true },
  { id: 'tex-crackle', name: 'SURFACE CRACKLE', builtin: true },
  { id: 'tex-drone', name: 'BENTHIC DRONE', builtin: true }
];

// ── front-end ──────────────────────────────────────────────────
export class Granular {
  constructor(ctx) {
    this.ctx = ctx;
    this.node = null;
    this.textures = [];
    this.activeId = null;
    this.ready = false;
  }

  async init() {
    await this.ctx.audioWorklet.addModule(
      new URL('../worklets/granular-processor.js', import.meta.url)
    );
    this.node = new AudioWorkletNode(this.ctx, 'granular-processor', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      channelCount: 2,
      channelCountMode: 'explicit'
    });

    this.textures = makeTextures(this.ctx.sampleRate);
    for (const t of this.textures) this._send(t);
    this.activeId = this.textures[0]?.id || null;
    this.ready = true;
  }

  _send(tex) {
    // Send a copy so the main thread keeps the source for offline render.
    const channels = tex.channels.map(c => new Float32Array(c));
    this.node.port.postMessage(
      { type: 'load', id: tex.id, channels, sampleRate: this.ctx.sampleRate },
      channels.map(c => c.buffer)
    );
  }

  get active() {
    return this.textures.find(t => t.id === this.activeId) || null;
  }

  setActive(id) {
    if (this.textures.some(t => t.id === id)) this.activeId = id;
  }

  async loadFile(file) {
    const data = await file.arrayBuffer();
    const buffer = await this.ctx.decodeAudioData(data);
    const chans = [];
    for (let ch = 0; ch < Math.min(2, buffer.numberOfChannels); ch++) {
      chans.push(new Float32Array(buffer.getChannelData(ch)));
    }
    const id = `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const tex = { id, name: file.name.replace(/\.[^.]+$/, '').toUpperCase(), channels: chans, builtin: false };
    this._send(tex);
    this.textures.push(tex);
    this.activeId = id;
    return tex;
  }

  note(opts) {
    if (!this.node || !this.activeId) return;
    this.node.port.postMessage({
      type: 'note',
      sampleId: this.activeId,
      time: opts.time,
      delay: 0,
      ...opts
    });
  }

  // Register a buffer captured from the master as a new grain source.
  addSample(name, channels) {
    const id = `resample-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const tex = {
      id,
      name: String(name).toUpperCase().slice(0, 22),
      channels: channels.map(c => new Float32Array(c)),
      builtin: false
    };
    if (this.node) this._send(tex);
    this.textures.push(tex);
    this.activeId = id;
    return tex;
  }

  clear() {
    if (this.node) this.node.port.postMessage({ type: 'clear' });
  }
}
