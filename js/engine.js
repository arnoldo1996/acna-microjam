// ── transport, routing, scheduling ─────────────────────────────
import { VoiceKit } from './voices.js';
import { DubFX } from './fx.js';
import { Granular } from './granular.js';
import { Capture } from './capture.js';
import { MidiOut } from './midi.js';
import { laneNoteFrequency, applyScene, captureScene } from './project.js';
import { mutateSteps, mutateNotes, SCALES, isProcessAlgorithm, evolveProcessLane } from './music.js';
import { ModEngine } from './mod.js';
import { clamp } from './rng.js';

export class Engine {
  constructor(project) {
    this.project = project;
    this.ctx = null;
    this.fx = null;
    this.voices = null;
    this.granular = null;
    this.midi = new MidiOut();
    this.laneRoutes = [];
    this.playing = false;
    this.globalStep = 0;
    this.visualStep = 0;
    this.nextStepTime = 0;
    this.lookahead = 0.12;
    this.timer = null;
    this.timeline = [];
    this.delayDivision = 0.75;
    this.ready = false;
    this.recorder = null;
    this.dirty = false;
    this.autoCycle = 0;
    this.pendingScene = null;
    this.sceneVersion = 0;
    this.grainParams = { size: 0.09, spread: 0.05, count: 1.0, scatter: 0.15, pitch: 0, amp: 1.2 };

    this.mod = new ModEngine(project);
    this.modState = { lanes: [], glob: { filter: 0, delayFeedback: 0 } };
    this.macro = { freeze: 0, throw: 0, scatter: 0, tide: 0.35, erode: 0, bloom: 0 };
    this.macroTarget = { ...this.macro };
    this.tidePhase = 0;
    this.tideWave = 0;
    this.frozenPos = null;
    this.log = [];
    this.logVersion = 0;
    this.midiLearn = null;
    this.midiAssignments = {};
    this.midiVersion = 0;
    this.clipBuffers = new Map();
    this.clipVoices = new Map();
    this.inputStream = null;
    this.inputSource = null;
    this.inputGain = null;
    this.inputAnalyser = null;
    this.songIndex = 0;
    this.songPos = 0;
    this.songStarted = false;
    this.songVersion = 0;
    this.midi.onCC = (msg) => this._handleCC(msg);
  }

  // ── lifecycle ─────────────────────────────────────────────
  ensure() {
    if (this.ready) return Promise.resolve();
    if (this._ensurePromise) return this._ensurePromise;
    this._ensurePromise = this._init();
    return this._ensurePromise;
  }

  async _init() {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx = ctx;
    await ctx.resume();

    this.fx = new DubFX(ctx);
    this.capture = new Capture(ctx);
    let captureReady = false;
    try {
      await this.capture.init();
      captureReady = true;
    } catch (err) {
      console.warn('Master capture unavailable', err);
    }
    if (captureReady) {
      this.fx.out.connect(this.capture.node);
      this.capture.node.connect(ctx.destination);
    } else {
      this.fx.out.connect(ctx.destination);
    }

    this.voices = new VoiceKit(ctx);
    this.granular = new Granular(ctx);
    await this.granular.init();

    this._buildLanes();
    this._applyMix();
    this.ready = true;
  }

  _buildLanes() {
    this.laneRoutes = this.project.lanes.map(() => {
      const input = this.ctx.createGain();
      const panner = this.ctx.createStereoPanner();
      const sendA = this.ctx.createGain();
      const sendB = this.ctx.createGain();
      const sendC = this.ctx.createGain();

      input.connect(panner);
      panner.connect(this.fx.dry);
      panner.connect(sendA).connect(this.fx.delayIn);
      panner.connect(sendB).connect(this.fx.verbIn);
      panner.connect(sendC);
      if (this.granular.node) sendC.connect(this.granular.node);

      return { input, panner, sendA, sendB, sendC };
    });

    const grainIndex = this.project.lanes.findIndex(l => l.sound === 'grain');
    if (grainIndex >= 0 && this.granular.node) {
      this.granular.node.connect(this.laneRoutes[grainIndex].input);
    } else if (this.granular.node) {
      this.granular.node.connect(this.fx.dry);
    }

    if (this.granular.node) {
      this._grainAnalyser = this.ctx.createAnalyser();
      this._grainAnalyser.fftSize = 256;
      this.granular.node.connect(this._grainAnalyser);
    }
  }

  _applyMix() {
    if (!this.ctx) return;
    const anySolo = this.project.lanes.some(l => l.solo);
    this.project.lanes.forEach((lane, i) => {
      const r = this.laneRoutes[i];
      if (!r) return;
      const audible = !lane.mute && (!anySolo || lane.solo);
      r.input.gain.setTargetAtTime(audible ? 1 : 0, this.ctx.currentTime, 0.01);
      r.panner.pan.setTargetAtTime(lane.pan || 0, this.ctx.currentTime, 0.02);
      r.sendA.gain.setTargetAtTime(lane.sendA ?? 0.1, this.ctx.currentTime, 0.02);
      r.sendB.gain.setTargetAtTime(lane.sendB ?? 0.1, this.ctx.currentTime, 0.02);
      if (r.sendC) r.sendC.gain.setTargetAtTime(lane.sendC ?? 0, this.ctx.currentTime, 0.02);
    });
    this.fx.setMaster(this.project.master);
    this.fx.setDelayDivision(this.project.bpm, this.delayDivision);
  }

  async rebuild() {
    if (!this.ctx) return;
    for (const r of this.laneRoutes) {
      try { r.input.disconnect(); r.panner.disconnect(); r.sendA.disconnect(); r.sendB.disconnect(); r.sendC.disconnect(); } catch { /* */ }
    }
    try { this.granular.node.disconnect(); } catch { /* */ }
    this.laneRoutes = [];
    this._buildLanes();
    this._applyMix();
  }

  // ── transport ─────────────────────────────────────────────
  get stepDur() { return 60 / this.project.bpm / 4; }

  swingOffset(step) {
    if (step % 2 === 0) return 0;
    return (this.project.swing / 100) * this.stepDur * 0.5;
  }

  async toggle() {
    if (this.playing) this.stop();
    else await this.start();
  }

  async start() {
    await this.ensure();
    if (this.playing) return;
    await this.ctx.resume();
    this.playing = true;
    this.globalStep = 0;
    this.visualStep = 0;
    this.pendingScene = null;
    this.songStarted = false;
    this.songPos = 0;
    this.songIndex = 0;
    this.timeline = [];
    this.nextStepTime = this.ctx.currentTime + 0.08;
    this._tick();
    this.timer = setInterval(() => this._tick(), 25);
    if (this.midi.clockOn) this.midi.startClock(this.project.bpm);
    this.logEvent('transport start');
  }

  stop() {
    this.playing = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.timeline = [];
    this.globalStep = 0;
    this.visualStep = 0;
    this.pendingScene = null;
    if (this.granular) this.granular.clear();
    if (this.midi) this.midi.stopClock();
    this.logEvent('transport stop');
  }

  _tick() {
    if (!this.playing || !this.ctx) return;
    const now = this.ctx.currentTime;
    while (this.nextStepTime < now + this.lookahead) {
      const step = this.globalStep;
      const time = this.nextStepTime + this.swingOffset(step);
      this._scheduleStep(step, time);
      this.timeline.push({ step, time });
      if (this.timeline.length > 240) this.timeline.splice(0, 60);
      this.globalStep++;
      this.nextStepTime += this.stepDur;
    }
  }

  _scheduleStep(step, time) {
    const project = this.project;
    const scaleLen = SCALES[project.scale].length;

    this._advanceModulation(step);

    // Explicit song list takes precedence over the chain.
    if (project.songMode && project.song && project.song.length) {
      if (!this.songStarted) {
        this._enterSongEntry(0);
      } else {
        const entry = project.song[this.songIndex] || project.song[0];
        const len = Math.max(1, entry.bars || 8) * 16;
        this.songPos++;
        if (this.songPos >= len) this._enterSongEntry(this.songIndex + 1);
      }
    }

    // Scene changes land on bar lines.
    let sceneChanged = false;
    if (!project.songMode && step % 16 === 0 && this.pendingScene != null) {
      applyScene(project, this.pendingScene);
      this.pendingScene = null;
      this.sceneVersion++;
      this.dirty = true;
      sceneChanged = true;
      this._applyMix();
    }
    if (!sceneChanged && !project.songMode && project.chain && step > 0) {
      const sceneLen = Math.max(1, project.sceneBars || 8) * 16;
      if (step % sceneLen === 0) this.advanceScene();
    }

    const anySolo = project.lanes.some(l => l.solo);
    for (const lane of project.lanes) {
      const audible = !lane.mute && (!anySolo || lane.solo);
      if (!audible) continue;

      // Per-lane clock: a lane only ticks on its own subdivision, and its
      // phase chooses where that subdivision lands.
      const clock = Math.max(1, lane.clock || 1);
      const phaseStep = step + (lane.phase || 0);
      if (phaseStep % clock !== 0) continue;
      const laneStep = Math.floor(phaseStep / clock);
      const pos = ((laneStep % lane.length) + lane.length) % lane.length;

      // Swing follows the lane's own clock, not the global grid.
      const laneTime = (time - this.swingOffset(step)) + this.swingOffset(laneStep);

      const stepVel = lane.steps[pos];
      if (stepVel > 0) {
        const m = this.modState.lanes[lane.id] || {};
        let prob = (lane.prob ?? 1) + (m.probability || 0) * 0.5
          + this.macro.bloom * 0.15 - this.macro.erode * 0.25;
        prob = clamp(prob, 0, 1);

        if (prob < 1 && Math.random() > prob) {
          // probability gate: this step simply does not fire
        } else {
          const humanize = 0.86 + Math.random() * 0.28;
          const vel = Math.max(0.03, Math.min(1, stepVel * lane.gain * humanize));
          const ratchet = Math.max(1, Math.min(4, lane.ratchet ?? 1));
          const timing = ((lane.timing ?? 0) + (m.timing || 0) * 30) / 1000;
          for (let r = 0; r < ratchet; r++) {
            const t = laneTime + timing + (r * this.stepDur) / ratchet;
            this._fire(lane, pos, t, vel * (1 - r * 0.14), m);
          }
        }
      }

      // End of this lane's own cycle: process sequencers advance, static
      // patterns mutate.
      if ((laneStep + 1) % lane.length === 0) {
        if (isProcessAlgorithm(lane.algorithm)) {
          if (evolveProcessLane(lane, Math.random, scaleLen)) {
            this.dirty = true;
            this.logEvent(`${lane.name.toLowerCase()} · ${lane.algorithm} evolved`);
          }
        } else {
          const mutChance = lane.mutation * (1 + this.macro.erode * 3);
          if (mutChance > 0 && Math.random() < mutChance) {
            const amount = lane.mutation * (1 + this.macro.erode * 2);
            mutateSteps(lane.steps, lane.length, amount, Math.random);
            mutateNotes(lane.notes, lane.length, amount * 0.6, Math.random, scaleLen, 2);
          }
        }
      }
    }

    if (step % 4 === 0) this.fx.wobble(0.5);

    if (project.auto && step > 0 && step % 128 === 0) this._autoEvolve();
  }

  _fire(lane, pos, time, vel, m = {}) {
    const freq = laneNoteFrequency(lane, pos, this.project);
    if (lane.sound === 'grain') {
      this._triggerGrain(lane, pos, time, vel, m);
    } else if (lane.sound === 'clip') {
      this._playClip(lane, time, vel);
    } else {
      this.voices.trigger(lane.sound, this.laneRoutes[lane.id].input, time, vel, freq, lane);
    }

    if (this.midi.notesOn && this.midi.ready && this.ctx) {
      const note = Math.max(0, Math.min(127, Math.round(69 + 12 * Math.log2(freq / 440))));
      const channel = (lane.id % 15) + 1;
      const at = performance.now() + (time - this.ctx.currentTime) * 1000;
      this.midi.noteOn(channel, note, Math.round(vel * 127), at);
      this.midi.noteOff(channel, note, at + this.stepDur * 900);
    }
  }

  _autoEvolve() {
    const lanes = this.project.lanes;
    const scaleLen = SCALES[this.project.scale].length;
    const edits = 2 + Math.floor(Math.random() * 2);
    for (let k = 0; k < edits; k++) {
      const lane = lanes[Math.floor(Math.random() * lanes.length)];
      mutateSteps(lane.steps, lane.length, 0.16 + Math.random() * 0.22, Math.random);
      mutateNotes(lane.notes, lane.length, 0.18, Math.random, scaleLen, 2);
    }
    this.autoCycle++;
    this.dirty = true;
    this.logEvent('auto-evolve pass');
  }

  _triggerGrain(lane, pos, time, vel, m = {}) {
    if (!this.granular || !this.granular.ready) return;
    const sid = lane.sampleId === 'live'
      ? 'live'
      : (lane.sampleId || this.granular.activeId);
    if (!sid) return;
    if (sid !== 'live' && !this.granular.textures.some(t => t.id === sid)) return;

    const gp = this.grainParams;
    const degree = lane.notes[pos] ?? 0;
    const ld = lane.grainDensity ?? 0.7;
    const lsz = lane.grainSize ?? 1;
    const lsp = lane.grainSpread ?? 1;
    const lsc = lane.grainScatter ?? 1;

    let size = gp.size * lsz
      * (1 + (m.grainSize || 0) * 0.9 - this.macro.erode * 0.4 + this.macro.scatter * 0.15);
    size = clamp(size, 0.008, 0.4);
    if (this.macro.freeze > 0.25) size = Math.min(0.3, size * 1.25);

    let p = clamp(lane.grainPos ?? 0.5, 0, 1)
      + (Math.random() * 2 - 1) * 0.22 * (lane.grainSpread ?? 0.6)
      + (m.grainPos || 0) * 0.45;
    if (this.frozenPos != null) p = this.frozenPos;
    p = clamp(p, 0.02, 0.97);

    const semis = (degree - 3) + (lane.grainPitch ?? 0) + (m.grainPitch || 0) + gp.pitch;
    const pitch = clamp(Math.pow(2, semis / 12), 0.4, 2.4);

    let count = (2 + vel * 8) * gp.count
      * (1 + (m.grainCount || 0) + this.macro.scatter * 1.5) * ld;
    count = Math.round(clamp(count, 1, 40));

    const pan = clamp((lane.pan || 0) + (m.pan || 0) * 0.8, -1, 1);
    const duration = gp.scatter * lsc * (1 + this.macro.scatter * 0.8);

    this.granular.note({
      time,
      sampleId: sid,
      pos: p,
      size,
      count,
      pitch,
      spread: clamp(gp.spread * lsp + this.macro.scatter * 0.12, 0, 0.6),
      duration,
      pan,
      panSpread: 0.6,
      amp: 0.58 * lane.gain * vel * (gp.amp ?? 1.2),
      jitter: clamp((lane.grainJitter ?? 0.08) + this.macro.scatter * 0.1, 0, 0.6),
      reverseProb: clamp((lane.grainReverse ?? 0.15) + this.macro.scatter * 0.15, 0, 0.9)
    });

    if (!lane._grainTrail) lane._grainTrail = [];
    lane._grainTrail.push({ pos: p, time: performance.now() });
    if (lane._grainTrail.length > 48) lane._grainTrail.shift();

    this.onGrain?.({ pan, count, size, pitch });
  }

  _clipBuffer(tex, reverse = false) {
    if (!tex || !tex.channels || !tex.channels.length) return null;
    const key = `${tex.id}:${reverse ? 'r' : 'f'}`;
    let buf = this.clipBuffers.get(key);
    if (!buf) {
      const channels = tex.channels;
      const len = channels[0].length;
      buf = this.ctx.createBuffer(channels.length, len, this.ctx.sampleRate);
      for (let c = 0; c < channels.length; c++) {
        const data = buf.getChannelData(c);
        if (reverse) {
          const srcd = channels[c];
          for (let i = 0; i < len; i++) data[i] = srcd[len - 1 - i];
        } else {
          data.set(channels[c]);
        }
      }
      this.clipBuffers.set(key, buf);
    }
    return buf;
  }

  _playClip(lane, time, vel) {
    if (!this.granular || !this.granular.ready) return;
    const tex = (lane.sampleId && this.granular.textures.find(t => t.id === lane.sampleId))
      || this.granular.active;
    if (!tex) return;

    const reverse = !!lane.clipReverse;
    const buf = this._clipBuffer(tex, reverse);
    if (!buf || !buf.duration) return;

    const rate = clamp(Math.pow(2, ((lane.octave || 0) * 12 + (lane.tune || 0)) / 12), 0.25, 4);
    const startF = clamp(lane.clipStart ?? 0, 0, 0.999);
    const endF = clamp(lane.clipEnd ?? 1, startF + 0.001, 1);
    const gate = clamp(lane.clipGate ?? 0.6, 0.02, 8);
    const fade = clamp(lane.clipFade ?? 0.03, 0.002, 0.5);

    const bufDur = buf.duration;
    const slice = bufDur * (endF - startF);
    const outDur = Math.min(gate, slice / rate);
    if (outDur <= 0.01) return;

    const offset = reverse ? bufDur * (1 - endF) : bufDur * startF;
    const loopEnd = reverse ? bufDur * (1 - startF) : bufDur * endF;

    // Clip lanes are monophonic: a new hit fades the previous one.
    const prev = this.clipVoices.get(lane.id);
    if (prev) {
      try {
        prev.g.gain.setTargetAtTime(0.0001, time, 0.006);
        prev.src.stop(time + 0.03);
      } catch { /* already stopped */ }
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    src.loop = !!lane.clipLoop;
    src.loopStart = offset;
    src.loopEnd = Math.max(offset + 0.005, loopEnd);

    const g = this.ctx.createGain();
    const peak = Math.max(0.001, Math.min(1, vel * 0.9));
    const end = time + outDur;
    const attack = Math.min(0.008, outDur * 0.3);

    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(peak, time + attack);
    g.gain.setValueAtTime(peak, Math.max(time + attack, end - fade));
    g.gain.linearRampToValueAtTime(0.0001, end);

    src.connect(g).connect(this.laneRoutes[lane.id].input);
    src.start(time, offset);
    src.stop(end + 0.02);

    this.clipVoices.set(lane.id, { src, g, end });
    src.onended = () => {
      const voice = this.clipVoices.get(lane.id);
      if (voice && voice.src === src) this.clipVoices.delete(lane.id);
      try { g.disconnect(); } catch { /* */ }
    };
  }

  async testLane(lane) {
    await this.ensure();
    await this.ctx.resume();
    const idx = lane.steps ? lane.steps.findIndex(v => v > 0) : -1;
    const pos = idx >= 0 ? idx : 0;
    const m = (this.modState.lanes && this.modState.lanes[lane.id]) || {};
    this._fire(lane, pos, this.ctx.currentTime + 0.04, 0.85, m);
  }

  // ── live input ────────────────────────────────────────────
  async enableInput() {
    await this.ensure();
    if (this.inputStream) return true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Audio input is not supported in this browser');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    });
    this.inputStream = stream;
    this.inputSource = this.ctx.createMediaStreamSource(stream);
    this.inputGain = this.ctx.createGain();
    this.inputGain.gain.value = 1;
    this.inputSource.connect(this.inputGain).connect(this.granular.node);
    this.inputAnalyser = this.ctx.createAnalyser();
    this.inputAnalyser.fftSize = 256;
    this.inputGain.connect(this.inputAnalyser);
    this.logEvent('live input enabled');
    return true;
  }

  disableInput() {
    if (this.inputStream) {
      try { this.inputStream.getTracks().forEach(t => t.stop()); } catch { /* */ }
    }
    try { this.inputSource?.disconnect(); } catch { /* */ }
    try { this.inputGain?.disconnect(); } catch { /* */ }
    this.inputStream = null;
    this.inputSource = null;
    this.inputGain = null;
    this.inputAnalyser = null;
    this.logEvent('live input disabled');
  }

  // ── song sections ─────────────────────────────────────────
  setSongMode(on) {
    this.project.songMode = !!on;
    this.songStarted = false;
    this.songPos = 0;
    this.songIndex = 0;
    this.songVersion++;
    this.logEvent(on ? 'song follow on' : 'song follow off');
  }

  _enterSongEntry(index) {
    const song = this.project.song || [];
    if (!song.length) return;
    const i = ((index % song.length) + song.length) % song.length;
    const entry = song[i];
    this.songIndex = i;
    this.songPos = 0;
    this.songStarted = true;
    this.songVersion++;
    if (this.project.scenes?.[entry.scene]) {
      applyScene(this.project, entry.scene);
      this.sceneVersion++;
      this.dirty = true;
      this._applyMix();
    }
    this.logEvent(`song · scene ${entry.scene + 1} · ${entry.bars} bars`);
  }

  // ── modulation, tide, macros ──────────────────────────────
  _advanceModulation(step) {
    const dt = this.stepDur;
    this.mod.tick(dt, step, this.project.bpm);
    this._smoothMacros();

    const scale = 0.35 + this.macro.tide * 1.2;
    this.modState = this.mod.compute(this.project.lanes.length, scale);

    const barDur = (60 / this.project.bpm) * 4;
    this.tidePhase = (this.tidePhase + dt / (barDur * 16)) % 1;
    this.tideWave = Math.sin(this.tidePhase * Math.PI * 2);

    if (this.macro.freeze > 0.25) {
      if (this.frozenPos == null) this.frozenPos = 0.15 + Math.random() * 0.7;
    } else {
      this.frozenPos = null;
    }

    if (step % 4 === 0) this._applyAudioMod();
  }

  _smoothMacros() {
    for (const key of Object.keys(this.macro)) {
      this.macro[key] += (this.macroTarget[key] - this.macro[key]) * 0.12;
    }
  }

  _applyAudioMod() {
    const fx = this.fx;
    if (!fx || !this.ctx) return;
    const t = this.ctx.currentTime;
    const g = this.modState.glob || {};
    const tide = this.macro.tide;
    const wave = this.tideWave;

    const baseFilter = fx.params.filter || 12000;
    let filter = baseFilter * (1 + (g.filter || 0) * 0.9 + wave * tide * 0.35
      + this.macro.bloom * 0.6 - this.macro.erode * 0.45);
    filter = clamp(filter, 200, 20000);
    fx.masterFilter.frequency.setTargetAtTime(filter, t, 0.06);

    const baseFb = fx.params.delayFeedback ?? 0.52;
    let fb = baseFb + (g.delayFeedback || 0) + this.macro.throw * 0.2;
    fb = clamp(fb, 0, 0.88);
    const gs = Math.sqrt(fb);
    fx.fbL.gain.setTargetAtTime(gs, t, 0.05);
    fx.fbR.gain.setTargetAtTime(gs, t, 0.05);

    this.project.lanes.forEach((lane, i) => {
      const r = this.laneRoutes[i];
      if (!r) return;
      const m = this.modState.lanes[i] || {};
      const baseA = lane.sendA ?? 0.1;
      const baseB = lane.sendB ?? 0.1;
      const a = clamp(baseA + (m.sendA || 0) + this.macro.throw * 0.7
        + (wave * 0.5 + 0.5) * tide * 0.25, 0, 1);
      const b = clamp(baseB + (m.sendB || 0) + this.macro.bloom * 0.3
        + (-wave * 0.5 + 0.5) * tide * 0.3, 0, 1);
      r.sendA.gain.setTargetAtTime(a, t, 0.08);
      r.sendB.gain.setTargetAtTime(b, t, 0.08);
      if (r.sendC) {
        const cSend = clamp((lane.sendC ?? 0) + (m.grainSend || 0), 0, 1);
        r.sendC.gain.setTargetAtTime(cSend, t, 0.08);
      }
    });
  }

  setMacro(name, value) {
    if (name in this.macroTarget) this.macroTarget[name] = clamp(value, 0, 1);
  }

  logEvent(text) {
    this.log.push({ t: Date.now(), text });
    if (this.log.length > 120) this.log.shift();
    this.logVersion++;
  }

  // ── scenes ────────────────────────────────────────────────
  recallScene(index, quantize = true) {
    if (!this.project.scenes?.[index]) return false;
    if (this.playing && quantize) {
      this.pendingScene = index;
      this.sceneVersion++;
      this.logEvent(`scene ${index + 1} queued`);
      return true;
    }
    applyScene(this.project, index);
    this.sceneVersion++;
    this.dirty = true;
    this._applyMix();
    this.logEvent(`scene ${index + 1} recalled`);
    return true;
  }

  storeScene(index) {
    this.project.scenes[index] = captureScene(this.project, index);
    this.sceneVersion++;
    this.dirty = true;
    this.logEvent(`scene ${index + 1} stored`);
    return true;
  }

  advanceScene() {
    const scenes = this.project.scenes || [];
    if (!scenes.length) return;
    const order = this.project.chainOrder && this.project.chainOrder.length
      ? this.project.chainOrder
      : scenes.map((_, i) => i);
    const cur = order.indexOf(this.project.scene);
    for (let k = 1; k <= order.length; k++) {
      const idx = order[(cur + k + order.length) % order.length];
      if (scenes[idx] && scenes[idx].chainOn !== false) {
        applyScene(this.project, idx);
        this.sceneVersion++;
        this.dirty = true;
        this._applyMix();
        this.logEvent(`scene ${idx + 1} chained`);
        return;
      }
    }
  }

  // ── MIDI ──────────────────────────────────────────────────
  async enableMidi() {
    return this.midi.enable();
  }

  setMidiOutput(id) {
    this.midi.select(id);
  }

  setMidiClock(on) {
    this.midi.clockOn = !!on;
    if (on && this.playing) this.midi.startClock(this.project.bpm);
    else if (!on) this.midi.stopClock();
  }

  setMidiNotes(on) {
    this.midi.notesOn = !!on;
  }

  startMidiLearn(name) {
    if (!Object.prototype.hasOwnProperty.call(this.macroTarget, name)) return;
    this.midiLearn = name;
    this.midiVersion++;
    this.logEvent(`midi learn · ${name}`);
  }

  cancelMidiLearn() {
    this.midiLearn = null;
    this.midiVersion++;
  }

  _handleCC({ channel, cc, value }) {
    if (this.midiLearn) {
      const name = this.midiLearn;
      this.midiAssignments[name] = { channel, cc };
      this.midiLearn = null;
      this.midiVersion++;
      this.logEvent(`midi map · ${name} ← ch${channel} cc${cc}`);
      return;
    }
    for (const [name, map] of Object.entries(this.midiAssignments)) {
      if (map.channel === channel && map.cc === cc) this.setMacro(name, value);
    }
  }

  // The step audible right now (for the playhead).
  currentStepAt(now) {
    if (!this.timeline.length) return 0;
    let s = this.visualStep;
    while (this.timeline.length && this.timeline[0].time <= now) {
      s = this.timeline.shift().step;
    }
    this.visualStep = s;
    return s;
  }

  // ── live parameter updates ────────────────────────────────
  setBpm(bpm) {
    this.project.bpm = bpm;
    if (this.fx) this.fx.setDelayDivision(bpm, this.delayDivision);
    if (this.midi) this.midi.setBpm(bpm);
  }

  setSwing(v) { this.project.swing = v; }

  setDelayDivision(div) {
    this.delayDivision = div;
    if (this.fx) this.fx.setDelayDivision(this.project.bpm, div);
  }

  setMaster(v) {
    this.project.master = v;
    if (this.fx) this.fx.setMaster(v);
  }

  applyMix() {
    this._applyMix();
  }

  // ── recording ─────────────────────────────────────────────
  startRecording() {
    if (!this.ctx || this.recorder) return false;
    this.mediaDest = this.ctx.createMediaStreamDestination();
    this.fx.out.connect(this.mediaDest);
    const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'];
    const mimeType = types.find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
    this.recorder = new MediaRecorder(this.mediaDest.stream, mimeType ? { mimeType } : undefined);
    this._chunks = [];
    this.recorder.ondataavailable = (e) => { if (e.data.size) this._chunks.push(e.data); };
    this.recorder.start();
    return true;
  }

  stopRecording() {
    return new Promise((resolve) => {
      if (!this.recorder) return resolve(null);
      const rec = this.recorder;
      rec.onstop = () => {
        const blob = new Blob(this._chunks, { type: rec.mimeType || 'audio/webm' });
        try { this.fx.out.disconnect(this.mediaDest); } catch { /* */ }
        this.recorder = null;
        resolve(blob);
      };
      rec.stop();
    });
  }

  get analyser() { return this.fx ? this.fx.analyser : null; }

  get grainAnalyser() { return this._grainAnalyser || null; }

  // ── resampling ────────────────────────────────────────────
  // Record the master for N bars and feed it back into the grain bank.
  async resample(bars = 4) {
    await this.ensure();
    if (!this.capture || !this.capture.ready) throw new Error('Capture is unavailable in this browser');
    const seconds = (60 / this.project.bpm) * 4 * Math.max(1, bars);
    this.capture.start(seconds);
    await new Promise((resolve) => setTimeout(resolve, (seconds + 0.25) * 1000));
    const data = await this.capture.stop();
    if (!data || !data.channels || !data.channels.length) throw new Error('Nothing captured');
    const tex = this.granular.addSample(`RESAMPLE ${bars}B`, data.channels);
    this.dirty = true;
    this.logEvent(`resampled ${bars} bar${bars === 1 ? '' : 's'} → grain bank`);
    return tex;
  }
}
