// ── voice synthesis ─────────────────────────────────────────────
// Every voice is built from native WebAudio nodes and torn down when
// it ends. Drums are synthesized; melodic lanes follow the scale.
import { clamp } from './rng.js';

export class VoiceKit {
  constructor(ctx) {
    this.ctx = ctx;
    this.noise = this._makeNoise(2.0);
    this.drive = this._makeSoftClip(1.6);
  }

  _makeNoise(seconds) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      last = last * 0.62 + w * 0.38;
      d[i] = last;
    }
    return buf;
  }

  _makeSoftClip(k) {
    const n = 1024;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * k);
    }
    return curve;
  }

  _noiseSource() {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.playbackRate.value = 0.9 + Math.random() * 0.2;
    return s;
  }

  _env(gainNode, t, peak, attack, decay, hold = 0) {
    const g = gainNode.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(0.0001, t);
    g.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    if (hold > 0) {
      g.setValueAtTime(Math.max(0.0002, peak), t + attack + hold);
    }
    g.exponentialRampToValueAtTime(0.0001, t + attack + hold + decay);
  }

  _laneWave(lane, fallback = 'sawtooth') {
    const w = lane?.wave;
    if (w === 'saw' || w === 'sawtooth') return 'sawtooth';
    if (w === 'sine' || w === 'triangle' || w === 'square') return w;
    return fallback;
  }

  _laneEnv(g, t, peak, lane = {}, fb = {}) {
    const a = clamp(lane.attack ?? fb.a ?? 0.005, 0.001, 2);
    const d = clamp(lane.decay ?? fb.d ?? 0.15, 0.01, 2);
    const s = clamp(lane.sustain ?? fb.s ?? 0.6, 0, 1);
    const h = clamp(lane.hold ?? fb.h ?? 0.18, 0, 4);
    const r = clamp(lane.release ?? fb.r ?? 0.25, 0.01, 3);
    const p = Math.max(0.0002, peak);
    const sus = Math.max(0.0002, peak * s);
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(p, t + a);
    g.gain.exponentialRampToValueAtTime(sus, t + a + d);
    g.gain.setValueAtTime(sus, t + a + d + h);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d + h + r);
    return a + d + h + r;
  }

  // ── public ──────────────────────────────────────────────────
  trigger(sound, dest, time, vel, freq, lane) {
    const v = Math.max(0.02, Math.min(1, vel));
    const tune = Math.pow(2, (lane?.tune || 0) / 12);
    switch (sound) {
      case 'kick':    return this.kick(dest, time, v, tune, lane);
      case 'sub':     return this.sub(dest, time, v, freq, lane);
      case 'hat':     return this.hat(dest, time, v, false, lane);
      case 'shaker':  return this.hat(dest, time, v * 0.7, true, lane);
      case 'rim':     return this.rim(dest, time, v, tune, lane);
      case 'snare':   return this.snare(dest, time, v, tune, lane);
      case 'bass':    return this.bass(dest, time, v, freq, lane);
      case 'stab':    return this.stab(dest, time, v, freq, lane);
      case 'pad':     return this.pad(dest, time, v, freq, lane);
      case 'blip':    return this.blip(dest, time, v, freq, lane);
      case 'synth':   return this.synth(dest, time, v, freq, lane);
      case 'texture': return this.texture(dest, time, v, freq);
      case 'click':   return this.click(dest, time, v, tune, lane);
      default:        return this.blip(dest, time, v, freq);
    }
  }

  // ── drums ───────────────────────────────────────────────────
  kick(dest, t, v, tune = 1, lane = {}) {
    const c = this.ctx;
    const p = tune * Math.pow(2, (lane.drumPitch || 0) / 12);
    const dec = clamp(lane.drumDecay ?? 1, 0.15, 4);
    const tone = clamp(lane.drumTone ?? 1, 0.2, 3);
    const noise = clamp(lane.drumNoise ?? 1, 0, 1);

    const o = c.createOscillator();
    o.type = 'sine';
    const g = c.createGain();
    o.frequency.setValueAtTime(150 * p, t);
    o.frequency.exponentialRampToValueAtTime(44 * p, t + 0.10);
    this._env(g, t, v * 0.95, 0.004, 0.42 * dec);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + 0.55 * dec + 0.1);
    o.onended = () => g.disconnect();

    // transient click
    const n = this._noiseSource();
    const nf = c.createBiquadFilter();
    nf.type = 'highpass';
    nf.frequency.value = 1600 * tone;
    const ng = c.createGain();
    this._env(ng, t, v * 0.28 * noise, 0.001, 0.03 * dec);
    n.connect(nf).connect(ng).connect(dest);
    n.start(t);
    n.stop(t + 0.06 * dec + 0.02);
    n.onended = () => { nf.disconnect(); ng.disconnect(); };
  }

  sub(dest, t, v, freq, lane = {}) {
    const c = this.ctx;
    const wave = this._laneWave(lane, 'sine');
    const cutoff = clamp(lane.cutoff ?? 600, 80, 16000);
    const reso = clamp(lane.reso ?? 1, 0.1, 20);

    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    f.Q.value = reso;

    const o = c.createOscillator();
    o.type = wave;
    o.frequency.setValueAtTime(freq, t);
    const g = c.createGain();
    const dur = this._laneEnv(g, t, v * 0.8, lane, { a: 0.012, d: 0.7, s: 0.4, h: 0.05, r: 0.3 });
    o.connect(f).connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);

    // a touch of second harmonic for definition on small speakers
    const o2 = c.createOscillator();
    o2.type = 'triangle';
    o2.frequency.value = freq * 2;
    const g2 = c.createGain();
    this._env(g2, t, v * 0.12, 0.008, 0.35);
    o2.connect(g2).connect(f);
    o2.start(t);
    o2.stop(t + 0.5);

    o.onended = () => { try { f.disconnect(); g.disconnect(); g2.disconnect(); } catch { /* */ } };
  }

  hat(dest, t, v, isShaker, lane = {}) {
    const c = this.ctx;
    const tone = clamp(lane.drumTone ?? 1, 0.2, 3);
    const dec = clamp(lane.drumDecay ?? 1, 0.15, 4);
    const noise = clamp(lane.drumNoise ?? 1, 0, 1);

    const n = this._noiseSource();
    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = (isShaker ? 3800 : 7200) * tone;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = (isShaker ? 6200 : 10500) * tone;
    bp.Q.value = isShaker ? 1.4 : 0.7;
    const g = c.createGain();
    this._env(g, t, v * 0.5 * noise, isShaker ? 0.008 : 0.002, (isShaker ? 0.16 : 0.07) * dec);
    n.connect(hp).connect(bp).connect(g).connect(dest);
    n.start(t);
    n.stop(t + 0.28 * dec + 0.05);
    n.onended = () => { hp.disconnect(); bp.disconnect(); g.disconnect(); };
  }

  rim(dest, t, v, tune = 1, lane = {}) {
    const c = this.ctx;
    const p = tune * Math.pow(2, (lane.drumPitch || 0) / 12);
    const dec = clamp(lane.drumDecay ?? 1, 0.15, 4);
    const tone = clamp(lane.drumTone ?? 1, 0.2, 3);
    const noise = clamp(lane.drumNoise ?? 1, 0, 1);

    const g = c.createGain();
    this._env(g, t, v * 0.34, 0.001, 0.09 * dec);
    g.connect(dest);
    [1760, 2480, 3170].forEach((f, i) => {
      const o = c.createOscillator();
      o.type = i === 0 ? 'square' : 'sine';
      o.frequency.value = f * p * (0.98 + i * 0.01);
      const og = c.createGain();
      og.gain.value = 0.5 / (i + 1);
      o.connect(og).connect(g);
      o.start(t);
      o.stop(t + 0.12 * dec + 0.03);
    });
    const n = this._noiseSource();
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3200 * tone;
    bp.Q.value = 3;
    const ng = c.createGain();
    this._env(ng, t, v * 0.4 * noise, 0.001, 0.05 * dec);
    n.connect(bp).connect(ng).connect(dest);
    n.start(t); n.stop(t + 0.08 * dec + 0.03);
    n.onended = () => { bp.disconnect(); ng.disconnect(); g.disconnect(); };
  }

  snare(dest, t, v, tune = 1, lane = {}) {
    const c = this.ctx;
    const p = tune * Math.pow(2, (lane.drumPitch || 0) / 12);
    const dec = clamp(lane.drumDecay ?? 1, 0.15, 4);
    const tone = clamp(lane.drumTone ?? 1, 0.2, 3);
    const noise = clamp(lane.drumNoise ?? 1, 0, 1);

    const n = this._noiseSource();
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1900 * p * tone;
    bp.Q.value = 0.9;
    const g = c.createGain();
    this._env(g, t, v * 0.5 * noise, 0.002, 0.19 * dec);
    n.connect(bp).connect(g).connect(dest);
    n.start(t); n.stop(t + 0.3 * dec + 0.05);
    n.onended = () => { bp.disconnect(); g.disconnect(); };

    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(210 * p, t);
    o.frequency.exponentialRampToValueAtTime(150 * p, t + 0.1);
    const og = c.createGain();
    this._env(og, t, v * 0.3, 0.002, 0.12 * dec);
    o.connect(og).connect(dest);
    o.start(t); o.stop(t + 0.2 * dec + 0.05);
    o.onended = () => og.disconnect();
  }

  // ── tonal / editable ────────────────────────────────────────
  bass(dest, t, v, freq, lane = {}) {
    const c = this.ctx;
    const wave = this._laneWave(lane, 'sawtooth');
    const det = clamp(lane.detune ?? 6, 0, 50);
    const base = clamp(lane.cutoff ?? 900, 80, 16000);
    const reso = clamp(lane.reso ?? 5, 0.1, 20);
    const decay = clamp(lane.decay ?? 0.36, 0.01, 2);

    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = reso;
    f.frequency.setValueAtTime(Math.min(18000, base * 2.4), t);
    f.frequency.exponentialRampToValueAtTime(Math.max(80, base * 0.55), t + decay);

    const g = c.createGain();
    const dur = this._laneEnv(g, t, v * 0.55, lane, { a: 0.005, d: 0.36, s: 0.35, h: 0.1, r: 0.2 });

    const oscs = [];
    for (const d of [-det, det]) {
      const o = c.createOscillator();
      o.type = wave;
      o.frequency.value = freq;
      o.detune.value = d;
      o.connect(f);
      o.start(t); o.stop(t + dur + 0.05);
      oscs.push(o);
    }

    const sq = c.createOscillator();
    sq.type = 'square';
    sq.frequency.value = freq / 2;
    const sqg = c.createGain();
    sqg.gain.value = 0.22;
    sq.connect(sqg).connect(f);
    sq.start(t); sq.stop(t + dur + 0.05);

    f.connect(g).connect(dest);
    oscs[0].onended = () => { try { f.disconnect(); g.disconnect(); sqg.disconnect(); } catch { /* */ } };
  }

  stab(dest, t, v, freq, lane = {}) {
    const c = this.ctx;
    const wave = this._laneWave(lane, 'sawtooth');
    const det = clamp(lane.detune ?? 8, 0, 50);
    const cutoff = clamp(lane.cutoff ?? 2500, 80, 16000);
    const reso = clamp(lane.reso ?? 3, 0.1, 20);

    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = reso;
    f.frequency.value = cutoff;

    const g = c.createGain();
    const dur = this._laneEnv(g, t, v * 0.34, lane, { a: 0.006, d: 0.5, s: 0.25, h: 0.08, r: 0.3 });

    const intervals = [0, 3, 7, 12];
    const oscs = [];
    intervals.forEach((semi, i) => {
      for (const d of [-det, det]) {
        const o = c.createOscillator();
        o.type = wave;
        o.frequency.value = freq * Math.pow(2, semi / 12);
        o.detune.value = d;
        const og = c.createGain();
        og.gain.value = (0.34 / (intervals.length * 2)) * (i === 0 ? 1.5 : 1);
        o.connect(og).connect(f);
        o.start(t); o.stop(t + dur + 0.05);
        oscs.push(o);
      }
    });

    f.connect(g).connect(dest);
    oscs[0].onended = () => { try { f.disconnect(); g.disconnect(); } catch { /* */ } };
  }

  pad(dest, t, v, freq, lane = {}) {
    const c = this.ctx;
    const wave = this._laneWave(lane, 'sawtooth');
    const det = clamp(lane.detune ?? 10, 0, 50);
    const cutoff = clamp(lane.cutoff ?? 1800, 80, 16000);
    const reso = clamp(lane.reso ?? 1.2, 0.1, 20);

    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = reso;
    f.frequency.value = cutoff;

    const g = c.createGain();
    const dur = this._laneEnv(g, t, v * 0.2, lane, { a: 0.7, d: 0.8, s: 0.7, h: 0.8, r: 1.2 });

    const intervals = [0, 7, 12, 15];
    const oscs = [];
    intervals.forEach((semi, i) => {
      const o = c.createOscillator();
      o.type = wave;
      o.frequency.value = freq * Math.pow(2, semi / 12);
      o.detune.value = (Math.random() - 0.5) * det * 1.5;
      const og = c.createGain();
      og.gain.value = i === 0 ? 0.35 : 0.25;
      o.connect(og).connect(f);
      o.start(t); o.stop(t + dur + 0.05);
      oscs.push(o);
    });

    f.connect(g).connect(dest);
    oscs[0].onended = () => { try { f.disconnect(); g.disconnect(); } catch { /* */ } };
  }

  blip(dest, t, v, freq, lane = {}) {
    const c = this.ctx;
    const wave = this._laneWave(lane, 'sine');
    const cutoff = clamp(lane.cutoff ?? 6000, 80, 16000);
    const reso = clamp(lane.reso ?? 1, 0.1, 20);

    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = reso;
    f.frequency.value = cutoff;

    const o = c.createOscillator();
    o.type = wave;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 1.5, t + 0.06);

    const mod = c.createOscillator();
    mod.type = 'sine';
    mod.frequency.value = freq * 3.1;
    const modg = c.createGain();
    modg.gain.value = freq * 0.9;
    mod.connect(modg).connect(o.frequency);

    const g = c.createGain();
    const dur = this._laneEnv(g, t, v * 0.32, lane, { a: 0.002, d: 0.25, s: 0.2, h: 0.05, r: 0.2 });

    o.connect(f).connect(g).connect(dest);
    o.start(t); o.stop(t + dur + 0.05);
    mod.start(t); mod.stop(t + dur + 0.05);
    o.onended = () => { try { modg.disconnect(); f.disconnect(); g.disconnect(); } catch { /* */ } };
  }

  // ── editable synth ──────────────────────────────────────────
  synth(dest, t, v, freq, lane = {}) {
    const c = this.ctx;
    const wave = lane.wave || 'saw';
    const attack = clamp(lane.attack ?? 0.005, 0.001, 2);
    const decay = clamp(lane.decay ?? 0.15, 0.01, 2);
    const sustain = clamp(lane.sustain ?? 0.6, 0, 1);
    const release = clamp(lane.release ?? 0.25, 0.01, 3);
    const hold = clamp(lane.hold ?? 0.18, 0.02, 4);
    const cutoff = clamp(lane.cutoff ?? 2200, 80, 16000);
    const reso = clamp(lane.reso ?? 1.5, 0.1, 20);
    const detune = clamp(lane.detune ?? 8, 0, 50);

    const filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    filter.Q.value = reso;

    const g = c.createGain();
    const peak = Math.max(0.001, v * 0.42);
    const sus = Math.max(0.001, peak * sustain);
    const end = t + attack + decay + hold + release;

    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(sus, t + attack + decay);
    g.gain.setValueAtTime(sus, t + attack + decay + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, end);

    filter.connect(g).connect(dest);

    const stopAt = end + 0.06;
    const nodes = [];
    if (wave === 'noise') {
      const n = this._noiseSource();
      n.connect(filter);
      n.start(t);
      n.stop(stopAt);
      nodes.push(n);
    } else {
      for (const d of [-detune, detune]) {
        const o = c.createOscillator();
        o.type = wave;
        o.frequency.value = freq;
        o.detune.value = d;
        o.connect(filter);
        o.start(t);
        o.stop(stopAt);
        nodes.push(o);
      }
      const sub = c.createOscillator();
      sub.type = 'triangle';
      sub.frequency.value = freq / 2;
      const subGain = c.createGain();
      subGain.gain.value = 0.22;
      sub.connect(subGain).connect(filter);
      sub.start(t);
      sub.stop(stopAt);
      nodes.push(sub, subGain);
    }

    const first = nodes[0];
    if (first) {
      first.onended = () => {
        try { filter.disconnect(); g.disconnect(); } catch { /* */ }
        for (const n of nodes) { try { n.disconnect(); } catch { /* */ } }
      };
    }
  }

  texture(dest, t, v, freq) {    const c = this.ctx;
    const n = this._noiseSource();
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 8;
    bp.frequency.setValueAtTime(freq * 2, t);
    bp.frequency.exponentialRampToValueAtTime(freq * 5, t + 1.6);

    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v * 0.22, t + 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);

    n.connect(bp).connect(g).connect(dest);
    n.start(t); n.stop(t + 2.3);
    n.onended = () => { bp.disconnect(); g.disconnect(); };
  }

  click(dest, t, v, tune = 1, lane = {}) {
    const c = this.ctx;
    const p = tune * Math.pow(2, (lane.drumPitch || 0) / 12);
    const dec = clamp(lane.drumDecay ?? 1, 0.15, 4);
    const tone = clamp(lane.drumTone ?? 1, 0.2, 3);
    const noise = clamp(lane.drumNoise ?? 1, 0, 1);

    const n = this._noiseSource();
    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2600 * p * tone;
    const g = c.createGain();
    this._env(g, t, v * 0.35 * noise, 0.001, 0.02 * dec);
    n.connect(hp).connect(g).connect(dest);
    n.start(t); n.stop(t + 0.04 * dec + 0.02);
    n.onended = () => { hp.disconnect(); g.disconnect(); };
  }
}
