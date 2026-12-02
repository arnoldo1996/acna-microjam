// â”€â”€ project model, defaults, scenes, save / load â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
import { SCALES, generateSteps, generateNotes, mutateSteps, mutateNotes } from './music.js';
import { seedRng } from './rng.js';
import { defaultMod, MOD_SOURCES, MOD_DESTS } from './mod.js';

export const LANE_COLORS = [
  '#a3501e', '#8a3a6a', '#7a8b4a', '#3c5a9a', '#c98a2e',
  '#2e7d74', '#8e2f3c', '#6f8f7a', '#4a7d8a', '#8a847a'
];

export const SOUNDS = [
  'kick', 'sub', 'hat', 'shaker', 'rim', 'snare',
  'bass', 'stab', 'pad', 'blip', 'synth', 'grain', 'clip', 'texture', 'click'
];

export const SOUND_LABELS = {
  kick: 'KICK', sub: 'SUB', hat: 'HAT', shaker: 'SHAKER', rim: 'RIM',
  snare: 'SNARE', bass: 'BASS', stab: 'STAB', pad: 'PAD', blip: 'BLIP',
  synth: 'SYNTH', grain: 'GRAIN', clip: 'SAMPLE', texture: 'TEXTURE', click: 'CLICK'
};

export const soundLabel = (sound) => SOUND_LABELS[sound] || String(sound || '').toUpperCase();

export const MELODIC_SOUNDS = new Set(['sub', 'bass', 'stab', 'pad', 'blip']);

// Per-voice starting points so the curated engines keep their character
// while every parameter remains editable.
const VOICE_PRESETS = {
  kick:  { drumPitch: 0, drumDecay: 1.0, drumTone: 1.0, drumNoise: 1.0 },
  snare: { drumPitch: 0, drumDecay: 1.0, drumTone: 1.0, drumNoise: 1.0 },
  hat:   { drumPitch: 0, drumDecay: 1.0, drumTone: 1.0, drumNoise: 1.0 },
  shaker:{ drumPitch: 0, drumDecay: 1.0, drumTone: 1.0, drumNoise: 1.0 },
  rim:   { drumPitch: 0, drumDecay: 1.0, drumTone: 1.0, drumNoise: 1.0 },
  click: { drumPitch: 0, drumDecay: 1.0, drumTone: 1.0, drumNoise: 1.0 },
  sub:   { wave: 'sine',     attack: 0.012, decay: 0.70, sustain: 0.40, hold: 0.05, release: 0.30, cutoff: 600,  reso: 1.0, detune: 0 },
  bass:  { wave: 'saw',      attack: 0.005, decay: 0.36, sustain: 0.35, hold: 0.10, release: 0.20, cutoff: 900,  reso: 5.0, detune: 6 },
  stab:  { wave: 'saw',      attack: 0.006, decay: 0.50, sustain: 0.25, hold: 0.08, release: 0.30, cutoff: 2500, reso: 3.0, detune: 8 },
  pad:   { wave: 'saw',      attack: 0.70, decay: 0.80, sustain: 0.70, hold: 0.80, release: 1.20, cutoff: 1800, reso: 1.2, detune: 10 },
  blip:  { wave: 'sine',     attack: 0.002, decay: 0.25, sustain: 0.20, hold: 0.05, release: 0.20, cutoff: 6000, reso: 1.0, detune: 0 },
  grain: { grainDensity: 0.45, grainSize: 1.5, grainSpread: 0.6, grainScatter: 0.6, grainPos: 0.5, grainPitch: 0, grainReverse: 0.15, grainJitter: 0.08 },
  synth: { wave: 'saw',      attack: 0.005, decay: 0.15, sustain: 0.60, hold: 0.18, release: 0.25, cutoff: 2200, reso: 1.5, detune: 8 }
};

export const SCENE_COUNT = 8;
export const SCENE_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

const LANE_DEFS = [
  { name: 'KICK',    sound: 'kick',    length: 16, density: 0.26, mutation: 0.05, algorithm: 'euclid',     gain: 1.00, sendA: 0.03, sendB: 0.03, octave: -1 },
  { name: 'SUB',     sound: 'sub',     length: 16, density: 0.16, mutation: 0.04, algorithm: 'markov',     gain: 0.85, sendA: 0.02, sendB: 0.06, octave: -1 },
  { name: 'HAT',     sound: 'hat',     length: 16, density: 0.46, mutation: 0.10, algorithm: 'stochastic', gain: 0.55, sendA: 0.14, sendB: 0.10, octave: 1 },
  { name: 'SHAKER',  sound: 'shaker',  length: 12, density: 0.42, mutation: 0.12, algorithm: 'euclid',     gain: 0.42, sendA: 0.20, sendB: 0.14, octave: 1 },
  { name: 'RIM',     sound: 'rim',     length: 16, density: 0.14, mutation: 0.08, algorithm: 'sparse',     gain: 0.60, sendA: 0.34, sendB: 0.20, octave: 0 },
  { name: 'BASS',    sound: 'bass',    length: 16, density: 0.20, mutation: 0.07, algorithm: 'markov',     gain: 0.80, sendA: 0.05, sendB: 0.08, octave: -1 },
  { name: 'STAB',    sound: 'stab',    length: 24, density: 0.16, mutation: 0.06, algorithm: 'sparse',     gain: 0.62, sendA: 0.46, sendB: 0.34, octave: 0 },
  { name: 'PAD',     sound: 'pad',     length: 32, density: 0.11, mutation: 0.05, algorithm: 'wave',       gain: 0.50, sendA: 0.20, sendB: 0.58, octave: 0 },
  { name: 'GRAIN',   sound: 'grain',   length: 16, density: 0.30, mutation: 0.15, algorithm: 'stochastic', gain: 0.85, sendA: 0.22, sendB: 0.28, octave: 1, sampleId: 'tex-tonal' },
  { name: 'TEXTURE', sound: 'texture', length: 32, density: 0.09, mutation: 0.05, algorithm: 'drift',      gain: 0.45, sendA: 0.28, sendB: 0.52, octave: 0 }
];

export function makeDefaultProject() {
  const project = {
    name: 'MICROJAM',
    bpm: 118,
    swing: 16,
    rootMidi: 45,          // A2
    rootName: 'A',
    scale: 'dorian',
    master: 0.78,
    seed: 'SUBMERGE',
    epoch: 0,
    auto: false,
    chain: false,
    sceneBars: 8,
    scene: 0,
    chainOrder: [0, 1, 2, 3, 4, 5, 6, 7],
    songMode: false,
    song: [],
    lanes: [],
    scenes: [],
    mod: defaultMod()
  };

  project.lanes = LANE_DEFS.map((def, i) => makeLane(def, i, project));
  initScenes(project);
  return project;
}

export function makeLane(def, index, project) {
  const lane = {
    id: index,
    name: soundLabel(def.sound),
    sound: def.sound,
    color: LANE_COLORS[index % LANE_COLORS.length],
    length: def.length,
    density: def.density,
    mutation: def.mutation,
    algorithm: def.algorithm,
    gain: def.gain,
    pan: 0,
    sendA: def.sendA ?? 0.1,
    sendB: def.sendB ?? 0.1,
    sendC: 0,
    sampleId: def.sampleId ?? null,
    octave: def.octave ?? 0,
    tune: 0,
    prob: 1,
    ratchet: 1,
    timing: 0,
    clock: 1,
    phase: 0,
    rule: 30,
    flip: 0.12,
    refract: 2,
    wave: 'saw',
    attack: 0.005,
    decay: 0.15,
    sustain: 0.6,
    release: 0.25,
    hold: 0.18,
    cutoff: 2200,
    reso: 1.5,
    detune: 8,
    clipStart: 0,
    clipEnd: 1,
    clipGate: 0.6,
    clipFade: 0.03,
    clipLoop: false,
    clipReverse: false,
    grainDensity: 0.7,
    grainSize: 1,
    grainSpread: 1,
    grainScatter: 1,
    grainPos: 0.5,
    grainPitch: 0,
    grainReverse: 0.15,
    grainJitter: 0.08,
    drumPitch: 0,
    drumDecay: 1,
    drumTone: 1,
    drumNoise: 1,
    mute: false,
    solo: false,
    steps: new Float32Array(64),
    notes: new Array(64).fill(0)
  };
  Object.assign(lane, VOICE_PRESETS[def.sound] || {});
  regenerateLane(lane, project);
  return lane;
}

// Rebuild a lane's steps + notes from seed, lane index and its params.
export function regenerateLane(lane, project, seedOverride) {
  const seed = seedOverride ?? project.seed;
  const epoch = project.epoch || 0;
  const rng = seedRng(`${seed}:${epoch}:${lane.id}:${lane.algorithm}:${lane.density.toFixed(2)}`);
  lane.steps = generateSteps(lane.algorithm, rng, lane.length, lane.density, {
    rule: lane.rule,
    flip: lane.flip,
    refract: lane.refract
  });
  const scaleLen = SCALES[project.scale].length;
  lane.notes = generateNotes(rng, lane.length, lane.steps, scaleLen, 2);
  return lane;
}

export function regenerateAll(project, seed) {
  if (seed != null) project.seed = seed;
  for (const lane of project.lanes) regenerateLane(lane, project);
}

export function laneNoteFrequency(lane, pos, project) {
  const scale = SCALES[project.scale];
  const degree = lane.notes[pos] ?? 0;
  const semis = scale[((degree % scale.length) + scale.length) % scale.length]
    + Math.floor(degree / scale.length) * 12;
  const midi = project.rootMidi + semis + lane.octave * 12 + lane.tune;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// â”€â”€ scenes / arrangement â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// A scene is a snapshot of everything that shapes a lane's performance
// except its voice assignment and identity. Recalling one is how you
// move a live set between sections; chaining them makes an arrangement.

export function laneSnapshot(lane) {
  return {
    steps: Array.from(lane.steps),
    notes: [...lane.notes],
    length: lane.length,
    density: lane.density,
    mutation: lane.mutation,
    algorithm: lane.algorithm,
    gain: lane.gain,
    pan: lane.pan,
    sendA: lane.sendA,
    sendB: lane.sendB,
    sendC: lane.sendC,
    sampleId: lane.sampleId,
    octave: lane.octave,
    tune: lane.tune,
    prob: lane.prob,
    ratchet: lane.ratchet,
    timing: lane.timing,
    clock: lane.clock,
    phase: lane.phase,
    rule: lane.rule,
    flip: lane.flip,
    refract: lane.refract,
    wave: lane.wave,
    attack: lane.attack,
    decay: lane.decay,
    sustain: lane.sustain,
    release: lane.release,
    hold: lane.hold,
    cutoff: lane.cutoff,
    reso: lane.reso,
    detune: lane.detune,
    clipStart: lane.clipStart,
    clipEnd: lane.clipEnd,
    clipGate: lane.clipGate,
    clipFade: lane.clipFade,
    clipLoop: lane.clipLoop,
    clipReverse: lane.clipReverse,
    grainDensity: lane.grainDensity,
    grainSize: lane.grainSize,
    grainSpread: lane.grainSpread,
    grainScatter: lane.grainScatter,
    grainPos: lane.grainPos,
    grainPitch: lane.grainPitch,
    grainReverse: lane.grainReverse,
    grainJitter: lane.grainJitter,
    drumPitch: lane.drumPitch,
    drumDecay: lane.drumDecay,
    drumTone: lane.drumTone,
    drumNoise: lane.drumNoise,
    mute: lane.mute
  };
}

export function captureScene(project, index) {
  return {
    name: project.scenes?.[index]?.name || `SCENE ${SCENE_LETTERS[index] || index + 1}`,
    chainOn: project.scenes?.[index]?.chainOn !== false,
    lanes: project.lanes.map(laneSnapshot)
  };
}

export function applyScene(project, index) {
  const scene = project.scenes?.[index];
  if (!scene) return false;
  scene.lanes.forEach((s, i) => {
    const lane = project.lanes[i];
    if (!lane) return;
    lane.steps = Float32Array.from(s.steps);
    lane.notes = [...s.notes];
    lane.length = s.length;
    lane.density = s.density;
    lane.mutation = s.mutation;
    lane.algorithm = s.algorithm;
    lane.gain = s.gain;
    lane.pan = s.pan ?? 0;
    lane.sendA = s.sendA ?? 0.1;
    lane.sendB = s.sendB ?? 0.1;
    lane.sendC = s.sendC ?? 0;
    lane.sampleId = s.sampleId ?? null;
    lane.octave = s.octave ?? 0;
    lane.tune = s.tune ?? 0;
    lane.prob = s.prob ?? 1;
    lane.ratchet = s.ratchet ?? 1;
    lane.timing = s.timing ?? 0;
    lane.clock = s.clock ?? 1;
    lane.phase = s.phase ?? 0;
    lane.rule = s.rule ?? 30;
    lane.flip = s.flip ?? 0.12;
    lane.refract = s.refract ?? 2;
    lane.wave = s.wave ?? 'saw';
    lane.attack = s.attack ?? 0.005;
    lane.decay = s.decay ?? 0.15;
    lane.sustain = s.sustain ?? 0.6;
    lane.release = s.release ?? 0.25;
    lane.hold = s.hold ?? 0.18;
    lane.cutoff = s.cutoff ?? 2200;
    lane.reso = s.reso ?? 1.5;
    lane.detune = s.detune ?? 8;
    lane.clipStart = s.clipStart ?? 0;
    lane.clipEnd = s.clipEnd ?? 1;
    lane.clipGate = s.clipGate ?? 0.6;
    lane.clipFade = s.clipFade ?? 0.03;
    lane.clipLoop = !!s.clipLoop;
    lane.clipReverse = !!s.clipReverse;
    lane.grainDensity = s.grainDensity ?? 0.7;
    lane.grainSize = s.grainSize ?? 1;
    lane.grainSpread = s.grainSpread ?? 1;
    lane.grainScatter = s.grainScatter ?? 1;
    lane.grainPos = s.grainPos ?? 0.5;
    lane.grainPitch = s.grainPitch ?? 0;
    lane.grainReverse = s.grainReverse ?? 0.15;
    lane.grainJitter = s.grainJitter ?? 0.08;
    lane.drumPitch = s.drumPitch ?? 0;
    lane.drumDecay = s.drumDecay ?? 1;
    lane.drumTone = s.drumTone ?? 1;
    lane.drumNoise = s.drumNoise ?? 1;
    lane.mute = !!s.mute;
  });
  project.scene = index;
  return true;
}

function makeSceneVariant(project, index) {
  const rng = seedRng(`${project.seed}:scene:${index}`);
  const lanes = project.lanes.map(lane => {
    const snap = laneSnapshot(lane);
    const steps = Float32Array.from(snap.steps);
    const notes = [...snap.notes];
    mutateSteps(steps, snap.length, 0.22 + rng() * 0.25, rng);
    mutateNotes(notes, snap.length, 0.28, rng, SCALES[project.scale].length, 2);
    return { ...snap, steps: Array.from(steps), notes };
  });
  return { name: `SCENE ${SCENE_LETTERS[index]}`, chainOn: true, lanes };
}

export function initScenes(project) {
  project.scenes = new Array(SCENE_COUNT).fill(null);
  project.scene = 0;
  project.scenes[0] = captureScene(project, 0);
  for (let i = 1; i < 4; i++) project.scenes[i] = makeSceneVariant(project, i);
  return project.scenes;
}

// â”€â”€ serialisation â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
export function serializeProject(project) {
  return JSON.stringify({
    v: 2,
    ...project,
    lanes: project.lanes.map(l => ({
      ...l,
      steps: Array.from(l.steps),
      notes: Array.from(l.notes)
    }))
  }, null, 2);
}

export function hydrateProject(data) {
  const project = {
    name: data.name ?? 'UNTITLED',
    bpm: Number(data.bpm) || 118,
    swing: Number(data.swing) || 0,
    rootMidi: Number(data.rootMidi) || 45,
    rootName: data.rootName ?? 'A',
    scale: SCALES[data.scale] ? data.scale : 'dorian',
    master: Number(data.master) || 0.78,
    seed: data.seed ?? 'SUBMERGE',
    epoch: Number(data.epoch) || 0,
    auto: !!data.auto,
    chain: !!data.chain,
    sceneBars: Number(data.sceneBars) || 8,
    scene: Number(data.scene) || 0,
    chainOrder: [],
    songMode: !!data.songMode,
    song: [],
    lanes: [],
    scenes: [],
    mod: defaultMod()
  };

  project.lanes = (data.lanes ?? []).slice(0, 12).map((l, i) => ({
    id: i,
    name: l.name ?? `LANE ${i + 1}`,
    sound: SOUNDS.includes(l.sound) ? l.sound : 'blip',
    color: l.color ?? LANE_COLORS[i % LANE_COLORS.length],
    length: Math.max(1, Math.min(64, Number(l.length) || 16)),
    density: Number(l.density) || 0.2,
    mutation: Number(l.mutation) || 0,
    algorithm: l.algorithm ?? 'euclid',
    gain: Number(l.gain) || 0.7,
    pan: Number(l.pan) || 0,
    sendA: Number(l.sendA) || 0,
    sendB: Number(l.sendB) || 0,
    sendC: Number(l.sendC) || 0,
    sampleId: l.sampleId || null,
    octave: Number(l.octave) || 0,
    tune: Number(l.tune) || 0,
    prob: l.prob == null ? 1 : Number(l.prob),
    ratchet: Math.max(1, Math.min(4, Number(l.ratchet) || 1)),
    timing: Number(l.timing) || 0,
    clock: Math.max(1, Math.min(8, Number(l.clock) || 1)),
    phase: Math.max(0, Math.min(63, Number(l.phase) || 0)),
    rule: Math.max(0, Math.min(255, Number(l.rule) ?? 30)),
    flip: l.flip == null ? 0.12 : Number(l.flip),
    refract: Math.max(1, Math.min(16, Number(l.refract) || 2)),
    wave: ['sine', 'triangle', 'saw', 'square', 'noise'].includes(l.wave) ? l.wave : 'saw',
    attack: l.attack == null ? 0.005 : Number(l.attack),
    decay: l.decay == null ? 0.15 : Number(l.decay),
    sustain: l.sustain == null ? 0.6 : Number(l.sustain),
    release: l.release == null ? 0.25 : Number(l.release),
    hold: l.hold == null ? 0.18 : Number(l.hold),
    cutoff: l.cutoff == null ? 2200 : Number(l.cutoff),
    reso: l.reso == null ? 1.5 : Number(l.reso),
    detune: l.detune == null ? 8 : Number(l.detune),
    clipStart: l.clipStart == null ? 0 : Number(l.clipStart),
    clipEnd: l.clipEnd == null ? 1 : Number(l.clipEnd),
    clipGate: l.clipGate == null ? 0.6 : Number(l.clipGate),
    clipFade: l.clipFade == null ? 0.03 : Number(l.clipFade),
    clipLoop: !!l.clipLoop,
    clipReverse: !!l.clipReverse,
    grainDensity: l.grainDensity == null ? 0.7 : Number(l.grainDensity),
    grainSize: l.grainSize == null ? 1 : Number(l.grainSize),
    grainSpread: l.grainSpread == null ? 1 : Number(l.grainSpread),
    grainScatter: l.grainScatter == null ? 1 : Number(l.grainScatter),
    grainPos: l.grainPos == null ? 0.5 : Number(l.grainPos),
    grainPitch: Number(l.grainPitch) || 0,
    grainReverse: l.grainReverse == null ? 0.15 : Number(l.grainReverse),
    grainJitter: l.grainJitter == null ? 0.08 : Number(l.grainJitter),
    drumPitch: Number(l.drumPitch) || 0,
    drumDecay: l.drumDecay == null ? 1 : Number(l.drumDecay),
    drumTone: l.drumTone == null ? 1 : Number(l.drumTone),
    drumNoise: l.drumNoise == null ? 1 : Number(l.drumNoise),
    mute: !!l.mute,
    solo: !!l.solo,
    steps: Float32Array.from(l.steps ?? new Array(64).fill(0)),
    notes: Array.from(l.notes ?? new Array(64).fill(0))
  }));

  while (project.lanes.length < 10) {
    project.lanes.push(makeLane(LANE_DEFS[project.lanes.length], project.lanes.length, project));
  }

  // Lane names always reflect the selected sound.
  project.lanes.forEach(lane => { lane.name = soundLabel(lane.sound); });

  if (Array.isArray(data.scenes) && data.scenes.length) {
    project.scenes = new Array(SCENE_COUNT).fill(null);
    data.scenes.slice(0, SCENE_COUNT).forEach((s, i) => {
      if (!s) return;
      project.scenes[i] = {
        name: s.name || `SCENE ${SCENE_LETTERS[i]}`,
        chainOn: s.chainOn !== false,
        lanes: (s.lanes ?? []).map(l => ({
          ...l,
          steps: Array.from(l.steps ?? []),
          notes: Array.from(l.notes ?? [])
        }))
      };
    });
  } else {
    initScenes(project);
  }
  project.scene = Math.max(0, Math.min(SCENE_COUNT - 1, project.scene));

  // Chain order: keep valid entries, then append missing slots.
  const rawOrder = Array.isArray(data.chainOrder) ? data.chainOrder : [];
  const order = [];
  for (const n of rawOrder) {
    const v = Number(n);
    if (Number.isInteger(v) && v >= 0 && v < SCENE_COUNT && !order.includes(v)) order.push(v);
  }
  for (let i = 0; i < SCENE_COUNT; i++) if (!order.includes(i)) order.push(i);
  project.chainOrder = order;

  // Explicit song sections.
  const rawSong = Array.isArray(data.song) ? data.song : [];
  project.song = rawSong
    .filter(e => e && Number.isInteger(Number(e.scene)) && Number(e.scene) >= 0 && Number(e.scene) < SCENE_COUNT)
    .map(e => ({
      scene: Number(e.scene),
      bars: Math.max(1, Math.min(64, Number(e.bars) || 8))
    }));

  // modulation (global, not part of scene snapshots)
  const baseMod = defaultMod();
  const m = data.mod || {};
  project.mod = {
    lfo1: { ...baseMod.lfo1, ...(m.lfo1 || {}) },
    lfo2: { ...baseMod.lfo2, ...(m.lfo2 || {}) },
    walk: { ...baseMod.walk, ...(m.walk || {}) },
    sh: { ...baseMod.sh, ...(m.sh || {}) },
    routes: Array.isArray(m.routes)
      ? m.routes
          .filter(r => r && MOD_SOURCES.some(s => s.id === r.source) && MOD_DESTS.some(d => d.id === r.dest))
          .map((r, i) => ({
            id: r.id || `r${i}`,
            source: r.source,
            dest: r.dest,
            lane: Number.isFinite(Number(r.lane)) ? Number(r.lane) : -1,
            depth: Number(r.depth) || 0,
            enabled: r.enabled !== false
          }))
      : baseMod.routes
  };

  return project;
}

