// ── modulation: sources, routes, and a slow structural tide ──────
import { clamp } from './rng.js';

export const MOD_SOURCES = [
  { id: 'lfo1', name: 'LFO 1' },
  { id: 'lfo2', name: 'LFO 2' },
  { id: 'walk', name: 'RAND WALK' },
  { id: 'sh', name: 'SAMPLE&HOLD' },
  { id: 'tide', name: 'TIDE' }
];

export const MOD_DESTS = [
  { id: 'probability', name: 'PROBABILITY', range: 0.5 },
  { id: 'grainSize', name: 'GRAIN SIZE', range: 0.9 },
  { id: 'grainPos', name: 'GRAIN POS', range: 0.45 },
  { id: 'grainPitch', name: 'GRAIN PITCH', range: 12 },
  { id: 'grainCount', name: 'GRAIN DENSITY', range: 1.2 },
  { id: 'timing', name: 'TIMING', range: 30 },
  { id: 'pan', name: 'GRAIN PAN', range: 0.8 },
  { id: 'sendA', name: 'DELAY SEND', range: 0.7 },
  { id: 'sendB', name: 'VERB SEND', range: 0.7 },
  { id: 'grainSend', name: 'GRAIN SEND', range: 0.8 },
  { id: 'filter', name: 'FILTER', range: 0.9, global: true },
  { id: 'delayFeedback', name: 'DELAY FB', range: 0.25, global: true }
];

export const MOD_SHAPES = ['sine', 'triangle', 'saw', 'square'];

export const MOD_LFO_RATES = [
  { v: 0.0625, label: '1/16 BAR' },
  { v: 0.125, label: '1/8 BAR' },
  { v: 0.25, label: '1/4 BAR' },
  { v: 0.5, label: '1/2 BAR' },
  { v: 1, label: '1 BAR' },
  { v: 2, label: '2 / BAR' },
  { v: 4, label: '4 / BAR' },
  { v: 8, label: '8 / BAR' }
];

export function defaultMod() {
  return {
    lfo1: { rate: 2, shape: 'sine' },
    lfo2: { rate: 0.5, shape: 'triangle' },
    walk: { rate: 8 },
    sh: { rate: 4 },
    routes: [
      { id: 'r1', source: 'lfo1', dest: 'sendB', lane: -1, depth: 0.35, enabled: true },
      { id: 'r2', source: 'lfo2', dest: 'grainSize', lane: -1, depth: 0.5, enabled: true },
      { id: 'r3', source: 'walk', dest: 'grainPos', lane: -1, depth: 0.65, enabled: true },
      { id: 'r4', source: 'sh', dest: 'filter', lane: -1, depth: 0.3, enabled: true },
      { id: 'r5', source: 'tide', dest: 'probability', lane: -1, depth: 0.2, enabled: true }
    ]
  };
}

function shapeValue(phase, shape) {
  const x = phase - Math.floor(phase);
  switch (shape) {
    case 'triangle': return 1 - 4 * Math.abs(x - 0.5);
    case 'saw': return x * 2 - 1;
    case 'square': return x < 0.5 ? 1 : -1;
    default: return Math.sin(x * Math.PI * 2);
  }
}

export class ModEngine {
  constructor(project) {
    this.project = project;
    this.phase = { lfo1: 0, lfo2: 0, tide: 0 };
    this.walkValue = 0;
    this.shValue = 0;
  }

  get cfg() { return this.project.mod || defaultMod(); }

  tick(dt, step, bpm) {
    const cfg = this.cfg;
    const barDur = (60 / bpm) * 4;
    const lfo1Dur = barDur / Math.max(0.01, cfg.lfo1.rate);
    const lfo2Dur = barDur / Math.max(0.01, cfg.lfo2.rate);
    this.phase.lfo1 = (this.phase.lfo1 + dt / lfo1Dur) % 1;
    this.phase.lfo2 = (this.phase.lfo2 + dt / lfo2Dur) % 1;
    this.phase.tide = (this.phase.tide + dt / (barDur * 8)) % 1;

    const walkEvery = Math.max(1, Math.round(cfg.walk.rate));
    if (step % walkEvery === 0) {
      this.walkValue = clamp(this.walkValue + (Math.random() * 2 - 1) * 0.4, -1, 1);
    }
    const shEvery = Math.max(1, Math.round(cfg.sh.rate * 16));
    if (step % shEvery === 0) {
      this.shValue = Math.random() * 2 - 1;
    }
  }

  value(id) {
    const cfg = this.cfg;
    switch (id) {
      case 'lfo1': return shapeValue(this.phase.lfo1, cfg.lfo1.shape);
      case 'lfo2': return shapeValue(this.phase.lfo2, cfg.lfo2.shape);
      case 'walk': return this.walkValue;
      case 'sh': return this.shValue;
      case 'tide': return Math.sin(this.phase.tide * Math.PI * 2);
      default: return 0;
    }
  }

  // Returns per-lane offsets plus global offsets, with every route
  // already summed. `scale` is the system-wide modulation depth.
  compute(laneCount, scale = 1) {
    const lanes = Array.from({ length: laneCount }, () => ({}));
    const glob = { filter: 0, delayFeedback: 0 };
    const cfg = this.cfg;

    for (const route of cfg.routes || []) {
      if (!route.enabled) continue;
      const dest = MOD_DESTS.find(d => d.id === route.dest);
      if (!dest) continue;
      const amount = this.value(route.source) * (route.depth || 0) * scale;

      if (dest.global) {
        glob[dest.id] = (glob[dest.id] || 0) + amount;
        continue;
      }
      if (route.lane === -1) {
        for (const lane of lanes) lane[dest.id] = (lane[dest.id] || 0) + amount;
      } else if (lanes[route.lane]) {
        lanes[route.lane][dest.id] = (lanes[route.lane][dest.id] || 0) + amount;
      }
    }

    return { lanes, glob };
  }
}
