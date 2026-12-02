// ── dub FX bus: ping-pong delay, plate/spring reverb, master chain ─

export function makeImpulse(ctx, seconds, decay, damp, spread) {
  const rate = ctx.sampleRate;
  const len = Math.max(1, Math.floor(rate * seconds));
  const buf = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    const k = 0.04 + damp * 0.9;
    let lp = 0;
    const taps = [];
    for (let t = 0; t < 6; t++) {
      taps.push({
        at: Math.floor(rate * (0.01 + Math.random() * 0.09)),
        g: (0.4 + Math.random() * 0.6) * (ch ? spread : 1 - spread)
      });
    }
    for (let i = 0; i < len; i++) {
      const n = Math.random() * 2 - 1;
      lp += (n - lp) * k;
      const t = i / len;
      const env = Math.pow(1 - t, decay) * Math.exp(-t * 1.2);
      let s = lp * env;
      for (const tap of taps) {
        if (i >= tap.at && i < tap.at + rate * 0.01) {
          const dt = (i - tap.at) / (rate * 0.01);
          s += lp * 0.5 * tap.g * (1 - dt);
        }
      }
      data[i] = s;
    }
  }
  return buf;
}

function makeDriveCurve(amount) {
  const n = 2048;
  const curve = new Float32Array(n);
  const k = 1 + amount * 24;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * k) / Math.tanh(k);
  }
  return curve;
}

function makeTapeCurve(on) {
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = on ? Math.tanh(x * 1.7) / Math.tanh(1.7) : x;
  }
  return curve;
}

function makeSpringDriveCurve(amount) {
  const n = 1024;
  const curve = new Float32Array(n);
  const k = 1 + Math.max(0, Math.min(1, amount)) * 9;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * k) / Math.tanh(k);
  }
  return curve;
}

// ── spring tank ─────────────────────────────────────────────────
// Four dispersive comb lines into a pair of allpass stages. It is not a
// physical model, but it has the drip and metallic tail a plate lacks.
function makeSpring(c, drive = 0.3) {
  const input = c.createGain();
  const combTimes = [0.0297, 0.0371, 0.0411, 0.0437];
  const sum = c.createGain();
  sum.gain.value = 0.42;
  const combs = [];

  for (const dt of combTimes) {
    const delay = c.createDelay(0.2);
    delay.delayTime.value = dt;
    const damp = c.createBiquadFilter();
    damp.type = 'lowpass';
    damp.frequency.value = 4200;
    const fb = c.createGain();
    fb.gain.value = 0.78;
    input.connect(delay);
    delay.connect(damp);
    damp.connect(fb);
    fb.connect(delay);
    delay.connect(sum);
    combs.push(delay);
  }

  const ap1 = c.createBiquadFilter();
  ap1.type = 'allpass';
  ap1.frequency.value = 1180;
  ap1.Q.value = 0.7;
  const ap2 = c.createBiquadFilter();
  ap2.type = 'allpass';
  ap2.frequency.value = 2350;
  ap2.Q.value = 0.7;
  const hp = c.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 220;
  const shaper = c.createWaveShaper();
  shaper.curve = makeSpringDriveCurve(drive);
  shaper.oversample = '2x';
  const out = c.createGain();

  sum.connect(ap1).connect(ap2).connect(hp).connect(shaper).connect(out);
  return { input, output: out, combs, shaper };
}

export class DubFX {
  constructor(ctx) {
    this.ctx = ctx;
    this.params = {
      delayTime: 0.375,
      delayFeedback: 0.52,
      delayTone: 2600,
      delayMix: 0.9,
      delayTape: false,
      delaySend: 1,
      tapeWow: 0.6,
      tapeFlutter: 0.5,
      reverbSize: 3.2,
      reverbDamp: 0.62,
      reverbMix: 0.95,
      reverbSend: 1,
      reverbMode: 'plate',
      springMod: 0.4,
      springDrive: 0.3,
      filter: 12000,
      drive: 0.18,
      master: 0.78
    };

    const c = ctx;

    // ── master sum + chain ────────────────────────────────
    this.out = c.createGain();
    this.analyser = c.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.82;

    this.masterGain = c.createGain();
    this.masterGain.gain.value = this.params.master;

    this.shaper = c.createWaveShaper();
    this.shaper.curve = makeDriveCurve(this.params.drive);
    this.shaper.oversample = '4x';

    this.compressor = c.createDynamicsCompressor();
    this.compressor.threshold.value = -18;
    this.compressor.knee.value = 22;
    this.compressor.ratio.value = 3;
    this.compressor.attack.value = 0.012;
    this.compressor.release.value = 0.24;

    this.masterFilter = c.createBiquadFilter();
    this.masterFilter.type = 'lowpass';
    this.masterFilter.frequency.value = this.params.filter;
    this.masterFilter.Q.value = 0.6;

    this.sum = c.createGain();

    this.sum
      .connect(this.masterFilter)
      .connect(this.shaper)
      .connect(this.compressor)
      .connect(this.masterGain)
      .connect(this.analyser)
      .connect(this.out);

    // ── dry bus ───────────────────────────────────────────
    this.dry = c.createGain();
    this.dry.connect(this.sum);

    // ── ping-pong delay ───────────────────────────────────
    this.delayIn = c.createGain();
    this.delayIn.gain.value = this.params.delaySend;

    this.dL = c.createDelay(2.5);
    this.dR = c.createDelay(2.5);
    this.dL.delayTime.value = this.params.delayTime;
    this.dR.delayTime.value = this.params.delayTime;

    this.fbL = c.createGain();
    this.fbR = c.createGain();
    const fb = Math.min(0.86, this.params.delayFeedback);
    this.fbL.gain.value = Math.sqrt(fb);
    this.fbR.gain.value = Math.sqrt(fb);

    this.toneL = c.createBiquadFilter();
    this.toneR = c.createBiquadFilter();
    [this.toneL, this.toneR].forEach(f => {
      f.type = 'lowpass';
      f.frequency.value = this.params.delayTone;
      f.Q.value = 0.4;
    });

    this.hpL = c.createBiquadFilter();
    this.hpR = c.createBiquadFilter();
    [this.hpL, this.hpR].forEach(f => { f.type = 'highpass'; f.frequency.value = 180; });

    this.tapeL = c.createWaveShaper();
    this.tapeR = c.createWaveShaper();
    this.tapeL.curve = makeTapeCurve(false);
    this.tapeR.curve = makeTapeCurve(false);

    this.delayIn.connect(this.dL);
    this.dL.connect(this.hpL).connect(this.toneL).connect(this.tapeL).connect(this.fbL).connect(this.dR);
    this.dR.connect(this.hpR).connect(this.toneR).connect(this.tapeR).connect(this.fbR).connect(this.dL);

    // Continuous wow and flutter, engaged with tape mode.
    this.wow = c.createOscillator();
    this.wow.type = 'sine';
    this.wow.frequency.value = 0.27;
    this.wowGain = c.createGain();
    this.wowGain.gain.value = 0;
    this.wow.connect(this.wowGain);
    this.wowGain.connect(this.dL.delayTime);
    this.wowGain.connect(this.dR.delayTime);
    this.wow.start();

    this.flutter = c.createOscillator();
    this.flutter.type = 'sine';
    this.flutter.frequency.value = 5.7;
    this.flutterGain = c.createGain();
    this.flutterGain.gain.value = 0;
    this.flutter.connect(this.flutterGain);
    this.flutterGain.connect(this.dL.delayTime);
    this.flutterGain.connect(this.dR.delayTime);
    this.flutter.start();

    this.delayMerge = c.createChannelMerger(2);
    this.dL.connect(this.delayMerge, 0, 0);
    this.dR.connect(this.delayMerge, 0, 1);

    this.delayReturn = c.createGain();
    this.delayReturn.gain.value = this.params.delayMix;
    this.delayMerge.connect(this.delayReturn).connect(this.sum);

    this.delayMeter = c.createAnalyser();
    this.delayMeter.fftSize = 256;
    this.delayReturn.connect(this.delayMeter);

    // ── reverb: plate + spring in parallel ─────────────────
    this.verbIn = c.createGain();
    this.verbIn.gain.value = this.params.reverbSend;
    this.preDelay = c.createDelay(0.25);
    this.preDelay.delayTime.value = 0.018;

    this.convolver = c.createConvolver();
    this.convolver.buffer = makeImpulse(c, this.params.reverbSize, 2.1, this.params.reverbDamp, 0.5);

    this.convGain = c.createGain();
    this.convGain.gain.value = 1;

    const spring = makeSpring(c, this.params.springDrive);
    this.springIn = spring.input;
    this.springCombs = spring.combs;
    this.springShaper = spring.shaper;
    this.springGain = c.createGain();
    this.springGain.gain.value = 0;
    spring.output.connect(this.springGain);

    // Slow dispersion modulation on the spring tank.
    this.springLfo = c.createOscillator();
    this.springLfo.type = 'sine';
    this.springLfo.frequency.value = 0.17;
    this.springLfoGain = c.createGain();
    this.springLfoGain.gain.value = this.params.springMod * 0.0012;
    this.springLfo.connect(this.springLfoGain);
    for (const comb of this.springCombs) this.springLfoGain.connect(comb.delayTime);
    this.springLfo.start();

    this.verbDamp = c.createBiquadFilter();
    this.verbDamp.type = 'lowpass';
    this.verbDamp.frequency.value = 5200;

    this.verbReturn = c.createGain();
    this.verbReturn.gain.value = this.params.reverbMix * 0.85;

    this.verbMeter = c.createAnalyser();
    this.verbMeter.fftSize = 256;
    this.verbReturn.connect(this.verbMeter);

    this.verbIn.connect(this.preDelay);
    this.preDelay.connect(this.convolver).connect(this.convGain).connect(this.verbDamp);
    this.preDelay.connect(this.springIn);
    this.springGain.connect(this.verbDamp);
    this.verbDamp.connect(this.verbReturn).connect(this.sum);

    this._rebuildTimer = null;
    this.audition = null;
  }

  get input() { return this.sum; }

  setDelayTime(seconds) {
    this.params.delayTime = seconds;
    const t = this.ctx.currentTime;
    this.dL.delayTime.setTargetAtTime(seconds, t, 0.08);
    this.dR.delayTime.setTargetAtTime(seconds, t, 0.08);
  }

  setDelayDivision(bpm, div) {
    this.setDelayTime((60 / bpm) * div);
  }

  setFeedback(v) {
    const fb = Math.min(0.9, Math.max(0, v));
    this.params.delayFeedback = fb;
    const g = Math.sqrt(fb);
    const t = this.ctx.currentTime;
    this.fbL.gain.setTargetAtTime(g, t, 0.05);
    this.fbR.gain.setTargetAtTime(g, t, 0.05);
  }

  setDelayTone(freq) {
    this.params.delayTone = freq;
    const t = this.ctx.currentTime;
    this.toneL.frequency.setTargetAtTime(freq, t, 0.05);
    this.toneR.frequency.setTargetAtTime(freq, t, 0.05);
  }

  setDelayMix(v) {
    this.params.delayMix = v;
    this.delayReturn.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  setDelaySend(v) {
    const send = Math.max(0, Math.min(2, v));
    this.params.delaySend = send;
    this.delayIn.gain.setTargetAtTime(send, this.ctx.currentTime, 0.05);
  }

  setReverbSend(v) {
    const send = Math.max(0, Math.min(2, v));
    this.params.reverbSend = send;
    this.verbIn.gain.setTargetAtTime(send, this.ctx.currentTime, 0.05);
  }

  // Audition one return by ducking the dry bus. Purely a monitoring aid.
  setAudition(target) {
    this.audition = target || null;
    this.dry.gain.setTargetAtTime(this.audition ? 0.03 : 1, this.ctx.currentTime, 0.05);
  }

  setDelayTape(on) {
    this.params.delayTape = !!on;
    const curve = makeTapeCurve(!!on);
    this.tapeL.curve = curve;
    this.tapeR.curve = curve;
    const t = this.ctx.currentTime;
    const wow = 0.003 * Math.max(0, Math.min(1, this.params.tapeWow));
    const flutter = 0.0004 * Math.max(0, Math.min(1, this.params.tapeFlutter));
    this.wowGain.gain.setTargetAtTime(on ? wow : 0, t, 0.2);
    this.flutterGain.gain.setTargetAtTime(on ? flutter : 0, t, 0.2);
  }

  setTapeWow(v) {
    this.params.tapeWow = Math.max(0, Math.min(1, v));
    if (this.params.delayTape) {
      this.wowGain.gain.setTargetAtTime(0.003 * this.params.tapeWow, this.ctx.currentTime, 0.1);
    }
  }

  setTapeFlutter(v) {
    this.params.tapeFlutter = Math.max(0, Math.min(1, v));
    if (this.params.delayTape) {
      this.flutterGain.gain.setTargetAtTime(0.0004 * this.params.tapeFlutter, this.ctx.currentTime, 0.1);
    }
  }

  setSpringMod(v) {
    this.params.springMod = Math.max(0, Math.min(1, v));
    this.springLfoGain.gain.setTargetAtTime(this.params.springMod * 0.0012, this.ctx.currentTime, 0.1);
  }

  setSpringDrive(v) {
    this.params.springDrive = Math.max(0, Math.min(1, v));
    this.springShaper.curve = makeSpringDriveCurve(this.params.springDrive);
  }

  setReverbSize(seconds) {
    this.params.reverbSize = seconds;
    clearTimeout(this._rebuildTimer);
    this._rebuildTimer = setTimeout(() => {
      this.convolver.buffer = makeImpulse(this.ctx, seconds, 2.1, this.params.reverbDamp, 0.5);
    }, 90);
  }

  setReverbDamp(v) {
    this.params.reverbDamp = v;
    this.verbDamp.frequency.setTargetAtTime(1600 + (1 - v) * 9000, this.ctx.currentTime, 0.05);
  }

  setReverbMix(v) {
    this.params.reverbMix = v;
    this.verbReturn.gain.setTargetAtTime(v * 0.85, this.ctx.currentTime, 0.05);
  }

  setReverbMode(mode) {
    if (!['plate', 'spring', 'both'].includes(mode)) mode = 'plate';
    this.params.reverbMode = mode;
    const gains = mode === 'spring' ? [0, 1] : mode === 'both' ? [0.72, 0.72] : [1, 0];
    const t = this.ctx.currentTime;
    this.convGain.gain.setTargetAtTime(gains[0], t, 0.04);
    this.springGain.gain.setTargetAtTime(gains[1], t, 0.04);
  }

  setFilter(freq) {
    this.params.filter = freq;
    this.masterFilter.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.04);
  }

  setDrive(amount) {
    this.params.drive = amount;
    this.shaper.curve = makeDriveCurve(amount);
  }

  setMaster(v) {
    this.params.master = v;
    this.masterGain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03);
  }

  // Called on each beat by the engine. Tape mode exaggerates it.
  wobble(amount) {
    if (amount <= 0) return;
    const t = this.ctx.currentTime;
    const base = this.params.delayTime;
    const scale = this.params.delayTape ? 3 : 0.6;
    const jitter = (Math.random() - 0.5) * amount * 0.006 * scale;
    this.dL.delayTime.setTargetAtTime(base + jitter, t, 0.02);
    this.dR.delayTime.setTargetAtTime(base - jitter, t, 0.02);
  }
}
