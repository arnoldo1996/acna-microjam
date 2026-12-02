// ── offline render to WAV ───────────────────────────────────────
// Rebuilds the whole instrument inside an OfflineAudioContext. No
// timers: the export is a deterministic function of the project plus
// the current macro positions.

import { DubFX, makeImpulse } from './fx.js';
import { VoiceKit } from './voices.js';
import { laneNoteFrequency, applyScene } from './project.js';
import { ModEngine } from './mod.js';
import { SCALES, isProcessAlgorithm, evolveProcessLane } from './music.js';
import { seedRng, clamp } from './rng.js';

const WORKLET_URL = new URL('../worklets/granular-processor.js', import.meta.url);

function applyFx(fx, project, opts) {
  const fp = opts.fxParams || {};
  const bpm = project.bpm;

  const frac = (v, d) => (v == null ? d : v > 1 ? v / 100 : v);
  const freq = (v, d) => (v == null ? d : v < 20 ? v * 1000 : v);

  fx.masterGain.gain.value = project.master;
  fx.setDrive(frac(fp.drive, 0.18));

  const filterFreq = freq(fp.filter, 12000);
  fx.masterFilter.frequency.value = filterFreq;
  fx.params.filter = filterFreq;

  const dt = (60 / bpm) * (opts.delayDivision ?? 0.75);
  fx.params.delayTime = dt;
  fx.dL.delayTime.value = dt;
  fx.dR.delayTime.value = dt;

  const fbFrac = frac(fp.delayFeedback, 0.52);
  fx.params.delayFeedback = fbFrac;
  const fb = Math.sqrt(clamp(fbFrac, 0, 0.9));
  fx.fbL.gain.value = fb;
  fx.fbR.gain.value = fb;

  const tone = freq(fp.delayTone, 2600);
  fx.toneL.frequency.value = tone;
  fx.toneR.frequency.value = tone;
  fx.delayReturn.gain.value = frac(fp.delayMix, 0.9);
  fx.delayIn.gain.value = frac(fp.delaySend, 1);
  fx.setTapeWow(frac(fp.tapeWow, 0.6));
  fx.setTapeFlutter(frac(fp.tapeFlutter, 0.5));
  fx.setDelayTape(!!fp.delayTape);

  const mode = fp.reverbMode || 'plate';
  const gains = mode === 'spring' ? [0, 1] : mode === 'both' ? [0.72, 0.72] : [1, 0];
  fx.convGain.gain.value = gains[0];
  fx.springGain.gain.value = gains[1];

  const damp = clamp(frac(fp.reverbDamp, 0.62), 0, 1);
  fx.verbReturn.gain.value = frac(fp.reverbMix, 0.95) * 0.85;
  fx.verbIn.gain.value = frac(fp.reverbSend, 1);
  fx.setSpringMod(frac(fp.springMod, 0.4));
  fx.setSpringDrive(frac(fp.springDrive, 0.3));
  fx.verbDamp.frequency.value = 1600 + (1 - damp) * 9000;
  fx.convolver.buffer = makeImpulse(
    fx.ctx,
    Math.max(0.2, fp.reverbSize ?? 3.2),
    2.1,
    damp,
    0.5
  );
}

function advanceScene(work) {
  const scenes = work.scenes || [];
  if (!scenes.length) return;
  const order = work.chainOrder && work.chainOrder.length
    ? work.chainOrder
    : scenes.map((_, i) => i);
  const cur = order.indexOf(work.scene);
  for (let k = 1; k <= order.length; k++) {
    const idx = order[(cur + k + order.length) % order.length];
    if (scenes[idx] && scenes[idx].chainOn !== false) {
      applyScene(work, idx);
      return;
    }
  }
}

export async function renderProject(project, opts = {}) {
  const bars = Math.max(1, Math.round(opts.bars ?? 32));
  const tail = opts.tail ?? 4;
  const sampleRate = opts.sampleRate ?? 48000;
  const stepDur = 60 / project.bpm / 4;
  const totalSteps = bars * 16;
  const duration = totalSteps * stepDur + tail;

  const work = structuredClone(project);
  const sceneLen = Math.max(1, work.sceneBars || 8) * 16;

  const macros = Object.assign(
    { freeze: 0, throw: 0, scatter: 0, tide: 0.35, erode: 0, bloom: 0 },
    opts.macros || {}
  );

  const ctx = new OfflineAudioContext(2, Math.ceil(duration * sampleRate), sampleRate);
  const fx = new DubFX(ctx);
  fx.out.connect(ctx.destination);
  applyFx(fx, project, opts);

  const voices = new VoiceKit(ctx);

  const routes = work.lanes.map(lane => {
    const input = ctx.createGain();
    const panner = ctx.createStereoPanner();
    const sendA = ctx.createGain();
    const sendB = ctx.createGain();
    input.connect(panner);
    panner.connect(fx.dry);
    panner.connect(sendA).connect(fx.delayIn);
    panner.connect(sendB).connect(fx.verbIn);
    panner.pan.value = lane.pan || 0;
    sendA.gain.value = lane.sendA ?? 0.1;
    sendB.gain.value = lane.sendB ?? 0.1;
    return { input, panner, sendA, sendB };
  });

  const textures = (opts.textures || []).filter(t => t.channels && t.channels.length);
  const textureMap = new Map(textures.map(t => [t.id, t]));
  const activeId = opts.activeTextureId && textureMap.has(opts.activeTextureId)
    ? opts.activeTextureId
    : (textures[0]?.id || null);
  const grainParams = opts.grainParams || {};
  const events = [];

  const referenced = new Set();
  if (activeId) referenced.add(activeId);
  for (const lane of work.lanes) {
    if ((lane.sound === 'grain' || lane.sound === 'clip') &&
        lane.sampleId && lane.sampleId !== 'live' && textureMap.has(lane.sampleId)) {
      referenced.add(lane.sampleId);
    }
  }
  const bank = [...referenced].map(id => ({ id, channels: textureMap.get(id).channels }));

  const clipBuffers = new Map();
  const getClipBuffer = (id, reverse = false) => {
    if (!id || !textureMap.has(id)) return null;
    const key = `${id}:${reverse ? 'r' : 'f'}`;
    let buf = clipBuffers.get(key);
    if (!buf) {
      const tex = textureMap.get(id);
      const len = tex.channels[0].length;
      buf = ctx.createBuffer(tex.channels.length, len, ctx.sampleRate);
      for (let c = 0; c < tex.channels.length; c++) {
        const data = buf.getChannelData(c);
        if (reverse) {
          const srcd = tex.channels[c];
          for (let i = 0; i < len; i++) data[i] = srcd[len - 1 - i];
        } else {
          data.set(tex.channels[c]);
        }
      }
      clipBuffers.set(key, buf);
    }
    return buf;
  };
  const renderClipVoices = new Map();

  const mod = new ModEngine(work);
  const rng = seedRng(`${work.seed}:render`);
  const barDur = (60 / work.bpm) * 4;
  let tidePhase = 0;
  let tideWave = 0;
  let frozenPos = null;

  const swingOff = (step) => (step % 2 === 0 ? 0 : (work.swing / 100) * stepDur * 0.5);

  let songIndex = 0;
  let songPos = 0;
  let songStarted = false;
  const applySongEntry = (i) => {
    const song = work.song;
    if (!song || !song.length) return;
    const idx = ((i % song.length) + song.length) % song.length;
    const entry = song[idx];
    songIndex = idx;
    songPos = 0;
    songStarted = true;
    if (work.scenes?.[entry.scene]) applyScene(work, entry.scene);
  };

  for (let step = 0; step < totalSteps; step++) {
    if (work.songMode && work.song && work.song.length) {
      if (!songStarted) {
        applySongEntry(0);
      } else {
        const entry = work.song[songIndex];
        const len = Math.max(1, entry.bars || 8) * 16;
        songPos++;
        if (songPos >= len) applySongEntry(songIndex + 1);
      }
    } else if (work.chain && step > 0 && step % sceneLen === 0) {
      advanceScene(work);
    }

    mod.tick(stepDur, step, work.bpm);
    const modScale = 0.35 + macros.tide * 1.2;
    const modState = mod.compute(work.lanes.length, modScale);

    tidePhase = (tidePhase + stepDur / (barDur * 16)) % 1;
    tideWave = Math.sin(tidePhase * Math.PI * 2);

    if (macros.freeze > 0.25) {
      if (frozenPos == null) frozenPos = 0.15 + Math.random() * 0.7;
    } else {
      frozenPos = null;
    }

    const time = step * stepDur + swingOff(step);
    const at = Math.max(0, time);
    const g = modState.glob || {};

    // Global modulation: filter, delay feedback, per-lane sends.
    let filter = fx.params.filter * (1 + (g.filter || 0) * 0.9 + tideWave * macros.tide * 0.35
      + macros.bloom * 0.6 - macros.erode * 0.45);
    fx.masterFilter.frequency.setTargetAtTime(clamp(filter, 200, 20000), at, 0.02);

    let fb = clamp(fx.params.delayFeedback + (g.delayFeedback || 0) + macros.throw * 0.2, 0, 0.88);
    const fbGain = Math.sqrt(fb);
    fx.fbL.gain.setTargetAtTime(fbGain, at, 0.02);
    fx.fbR.gain.setTargetAtTime(fbGain, at, 0.02);

    work.lanes.forEach((lane, i) => {
      const r = routes[i];
      if (!r) return;
      const m = modState.lanes[i] || {};
      const a = clamp((lane.sendA ?? 0.1) + (m.sendA || 0) + macros.throw * 0.7
        + (tideWave * 0.5 + 0.5) * macros.tide * 0.25, 0, 1);
      const b = clamp((lane.sendB ?? 0.1) + (m.sendB || 0) + macros.bloom * 0.3
        + (-tideWave * 0.5 + 0.5) * macros.tide * 0.3, 0, 1);
      r.sendA.gain.setTargetAtTime(a, at, 0.02);
      r.sendB.gain.setTargetAtTime(b, at, 0.02);
    });

    const anySolo = work.lanes.some(l => l.solo);
    const scaleLen = SCALES[work.scale].length;

    for (const lane of work.lanes) {
      if (lane.mute || (anySolo && !lane.solo)) continue;

      const clock = Math.max(1, lane.clock || 1);
      const phaseStep = step + (lane.phase || 0);
      if (phaseStep % clock !== 0) continue;
      const laneStep = Math.floor(phaseStep / clock);
      const pos = ((laneStep % lane.length) + lane.length) % lane.length;
      const laneTime = time - swingOff(step) + swingOff(laneStep);

      // Process sequencers advance at the top of each cycle.
      if (laneStep % lane.length === 0 && isProcessAlgorithm(lane.algorithm)) {
        evolveProcessLane(lane, rng, scaleLen);
      }

      const stepVel = lane.steps[pos];
      if (!(stepVel > 0)) continue;

      const m = modState.lanes[lane.id] || {};
      let prob = (lane.prob ?? 1) + (m.probability || 0) * 0.5
        + macros.bloom * 0.15 - macros.erode * 0.25;
      prob = clamp(prob, 0, 1);
      if (prob < 1 && rng() > prob) continue;

      const vel = Math.max(0.03, Math.min(1, stepVel * lane.gain * (0.86 + rng() * 0.28)));
      const ratchet = Math.max(1, Math.min(4, lane.ratchet ?? 1));
      const timing = ((lane.timing ?? 0) + (m.timing || 0) * 30) / 1000;
      const freq = laneNoteFrequency(lane, pos, work);

      for (let r = 0; r < ratchet; r++) {
        const t = laneTime + timing + (r * stepDur) / ratchet;
        const v = vel * (1 - r * 0.14);

        if (lane.sound === 'grain') {
          const sid = lane.sampleId === 'live'
            ? activeId
            : (lane.sampleId && textureMap.has(lane.sampleId) ? lane.sampleId : activeId);
          if (!sid) continue;
          const degree = lane.notes[pos] ?? 0;
          let size = (grainParams.size || 0.06) * (lane.grainSize ?? 1)
            * (1 + (m.grainSize || 0) * 0.9 - macros.erode * 0.4 + macros.scatter * 0.15);
          size = clamp(size, 0.008, 0.4);

          let p = clamp(lane.grainPos ?? 0.5, 0, 1)
            + (rng() * 2 - 1) * 0.22 * (lane.grainSpread ?? 0.6)
            + (m.grainPos || 0) * 0.45;
          if (frozenPos != null) p = frozenPos;
          p = clamp(p, 0.02, 0.97);

          const semis = (degree - 3) + (lane.grainPitch ?? 0) + (m.grainPitch || 0) + (grainParams.pitch || 0);
          const pitch = clamp(Math.pow(2, semis / 12), 0.4, 2.4);

          let count = (2 + v * 8) * (grainParams.count || 1)
            * (1 + (m.grainCount || 0) + macros.scatter * 1.5) * (lane.grainDensity ?? 0.7);
          count = Math.round(clamp(count, 1, 40));

          events.push({
            time: t,
            sampleId: sid,
            pos: p,
            size,
            count,
            pitch,
            spread: clamp((grainParams.spread || 0.07) * (lane.grainSpread ?? 1) + macros.scatter * 0.12, 0, 0.6),
            duration: (grainParams.scatter || 0.3) * (lane.grainScatter ?? 1) * (1 + macros.scatter * 0.8),
            pan: clamp((lane.pan || 0) + (m.pan || 0) * 0.8, -1, 1),
            panSpread: 0.6,
            amp: 0.58 * lane.gain * v * (grainParams.amp ?? 1.2),
            jitter: clamp((lane.grainJitter ?? 0.08) + macros.scatter * 0.1, 0, 0.6),
            reverseProb: clamp((lane.grainReverse ?? 0.15) + macros.scatter * 0.15, 0, 0.9)
          });
        } else if (lane.sound === 'clip') {
          const cid = lane.sampleId && textureMap.has(lane.sampleId) ? lane.sampleId : activeId;
          const reverse = !!lane.clipReverse;
          const cb = getClipBuffer(cid, reverse);
          if (cb) {
            const rate = clamp(Math.pow(2, ((lane.octave || 0) * 12 + (lane.tune || 0)) / 12), 0.25, 4);
            const startF = clamp(lane.clipStart ?? 0, 0, 0.999);
            const endF = clamp(lane.clipEnd ?? 1, startF + 0.001, 1);
            const gate = clamp(lane.clipGate ?? 0.6, 0.02, 8);
            const fade = clamp(lane.clipFade ?? 0.03, 0.002, 0.5);
            const slice = cb.duration * (endF - startF);
            const outDur = Math.min(gate, slice / rate);
            if (outDur > 0.01) {
              const offset = reverse ? cb.duration * (1 - endF) : cb.duration * startF;
              const loopEnd = reverse ? cb.duration * (1 - startF) : cb.duration * endF;

              const prev = renderClipVoices.get(lane.id);
              if (prev) {
                try {
                  prev.g.gain.setTargetAtTime(0.0001, t, 0.006);
                  prev.src.stop(t + 0.03);
                } catch { /* */ }
              }

              const src = ctx.createBufferSource();
              src.buffer = cb;
              src.playbackRate.value = rate;
              src.loop = !!lane.clipLoop;
              src.loopStart = offset;
              src.loopEnd = Math.max(offset + 0.005, loopEnd);

              const g = ctx.createGain();
              const peak = Math.max(0.001, Math.min(1, v * 0.9));
              const end = t + outDur;
              const attack = Math.min(0.008, outDur * 0.3);
              g.gain.setValueAtTime(0.0001, t);
              g.gain.linearRampToValueAtTime(peak, t + attack);
              g.gain.setValueAtTime(peak, Math.max(t + attack, end - fade));
              g.gain.linearRampToValueAtTime(0.0001, end);

              src.connect(g).connect(routes[lane.id].input);
              src.start(t, offset);
              src.stop(end + 0.02);
              renderClipVoices.set(lane.id, { src, g, end });
            }
          }
        } else {
          voices.trigger(lane.sound, routes[lane.id].input, t, v, freq, lane);
        }
      }
    }
  }

  if (activeId && events.length) {
    await ctx.audioWorklet.addModule(WORKLET_URL);
    const node = new AudioWorkletNode(ctx, 'granular-processor', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      processorOptions: {
        bank,
        events
      }
    });
    const grainIndex = work.lanes.findIndex(l => l.sound === 'grain');
    node.connect(grainIndex >= 0 ? routes[grainIndex].input : fx.dry);
  }

  const buffer = await ctx.startRendering();

  let peak = 0;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < data.length; i++) {
      const a = Math.abs(data[i]);
      if (a > peak) peak = a;
    }
  }
  if (peak > 0.99) {
    const scale = 0.96 / peak;
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < data.length; i++) data[i] *= scale;
    }
  }

  return buffer;
}

export function encodeWav(buffer) {
  const numCh = buffer.numberOfChannels;
  const len = buffer.length;
  const sr = buffer.sampleRate;
  const bytes = 44 + len * numCh * 2;
  const ab = new ArrayBuffer(bytes);
  const view = new DataView(ab);

  const str = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF');
  view.setUint32(4, bytes - 8, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numCh, true);
  view.setUint32(24, sr, true);
  view.setUint32(28, sr * numCh * 2, true);
  view.setUint16(32, numCh * 2, true);
  view.setUint16(34, 16, true);
  str(36, 'data');
  view.setUint32(40, len * numCh * 2, true);

  const channels = [];
  for (let ch = 0; ch < numCh; ch++) channels.push(buffer.getChannelData(ch));

  let offset = 44;
  for (let i = 0; i < len; i++) {
    for (let ch = 0; ch < numCh; ch++) {
      const s = Math.max(-1, Math.min(1, channels[ch][i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([ab], { type: 'audio/wav' });
}
