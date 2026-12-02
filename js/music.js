// ── musical material: scales, rhythms, pattern generators ─────────
import { randInt, pick, chance, clamp } from './rng.js';

export const SCALES = {
  dorian:      [0, 2, 3, 5, 7, 9, 10],
  aeolian:     [0, 2, 3, 5, 7, 8, 10],
  phrygian:    [0, 1, 3, 5, 7, 8, 10],
  minorPent:   [0, 3, 5, 7, 10],
  dubMinor:    [0, 2, 3, 5, 6, 7, 10],
  hirajoshi:   [0, 2, 3, 7, 8],
  wholeTone:   [0, 2, 4, 6, 8, 10],
  lydian:      [0, 2, 4, 6, 7, 9, 11],
  chromatic:   [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
};

export const ROOTS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export const ALGORITHMS = ['euclid', 'stochastic', 'markov', 'wave', 'sparse', 'drift', 'turing', 'ca', 'poisson'];

export const PROCESS_ALGORITHMS = new Set(['turing', 'ca', 'poisson']);

export const isProcessAlgorithm = (a) => PROCESS_ALGORITHMS.has(a);

// scale degree (may be negative / above an octave) -> semitones
export function scaleToSemitone(scale, degree) {
  const n = scale.length;
  const oct = Math.floor(degree / n);
  const idx = ((degree % n) + n) % n;
  return scale[idx] + oct * 12;
}

export function midiToFreq(m) {
  return 440 * Math.pow(2, (m - 69) / 12);
}

// ── Euclidean rhythm ───────────────────────────────────────────
// Distributes `pulses` as evenly as possible across `steps`.
export function euclid(pulses, steps, rotation = 0) {
  const out = new Array(steps).fill(0);
  const p = clamp(Math.round(pulses), 0, steps);
  if (p === 0) return out;
  if (p === steps) return out.fill(1);
  let bucket = 0;
  for (let i = 0; i < steps; i++) {
    bucket += p;
    if (bucket >= steps) {
      bucket -= steps;
      out[(i + rotation) % steps] = 1;
    }
  }
  return out;
}

// ── pattern generation ─────────────────────────────────────────
// Returns a Float32Array(64) of velocities (0 = silent).

export function generateSteps(algorithm, rng, length, density, opts = {}) {
  const out = new Float32Array(64);
  const len = clamp(length, 1, 64);
  density = clamp(density, 0, 1);

  const put = (i, v) => { if (i >= 0 && i < len) out[i] = v; };
  const accent = () => 0.55 + rng() * 0.45;

  switch (algorithm) {
    case 'euclid': {
      const pulses = clamp(Math.round(density * len), 1, len);
      const rot = randInt(rng, 0, len - 1);
      const shape = euclid(pulses, len, rot);
      for (let i = 0; i < len; i++) if (shape[i]) put(i, i % 4 === 0 ? 1 : accent());
      break;
    }

    case 'stochastic': {
      for (let i = 0; i < len; i++) {
        const posWeight = i % 4 === 0 ? 1.4 : i % 2 === 0 ? 1.0 : 0.72;
        if (rng() < density * posWeight) put(i, accent());
      }
      // guarantee a little life on the downbeat
      if (rng() < 0.7) put(0, 1);
      break;
    }

    case 'markov': {
      let busy = chance(rng, density);
      for (let i = 0; i < len; i++) {
        if (busy) {
          put(i, i % 4 === 0 ? 1 : accent());
          busy = rng() < 0.25 + density * 0.55;
        } else {
          busy = rng() < density * 0.62;
          if (busy) put(i, accent() * 0.85);
        }
      }
      break;
    }

    case 'wave': {
      const cycles = 1 + Math.floor(rng() * 3);
      const phase = rng() * Math.PI * 2;
      for (let i = 0; i < len; i++) {
        const wave = 0.5 + 0.5 * Math.sin(phase + (i / len) * Math.PI * 2 * cycles);
        if (wave > 1 - density && rng() < 0.85) put(i, 0.45 + wave * 0.55);
      }
      break;
    }

    case 'sparse': {
      const pulses = clamp(Math.round(density * len * 0.7), 1, len);
      const shape = euclid(pulses, len, randInt(rng, 0, len - 1));
      for (let i = 0; i < len; i++) {
        if (!shape[i]) continue;
        if (rng() < 0.25) continue;                    // leave gaps
        put(i, chance(rng, 0.2) ? 1 : accent());
        if (chance(rng, 0.12)) put((i + 1) % len, 0.32); // ghost note
      }
      break;
    }

    case 'drift': {
      const pulses = clamp(Math.round(density * len), 1, len);
      let shape = euclid(pulses, len, randInt(rng, 0, len - 1));
      // evolve the euclid by rotating individual hits
      for (let i = 0; i < len; i++) {
        if (!shape[i]) continue;
        const target = chance(rng, 0.22) ? (i + randInt(rng, 1, 3)) % len : i;
        put(target, chance(rng, 0.3) ? 1 : accent());
      }
      break;
    }

    case 'turing': {
      // a shift-register seed: random bits weighted by density
      for (let i = 0; i < len; i++) {
        if (rng() < density) put(i, accent());
      }
      if (rng() < 0.6) put(0, 1);
      break;
    }

    case 'ca': {
      // seed row for a one-dimensional cellular automaton
      for (let i = 0; i < len; i++) {
        if (rng() < density) put(i, accent());
      }
      break;
    }

    case 'poisson': {
      const shape = poissonGenerate(len, density, opts.refract ?? 2, rng);
      for (let i = 0; i < len; i++) if (shape[i] > 0) put(i, shape[i]);
      break;
    }

    default: {
      const pulses = clamp(Math.round(density * len), 1, len);
      euclid(pulses, len).forEach((v, i) => v && put(i, accent()));
    }
  }

  // Never hand back a completely empty lane when density is non-zero.
  if (density > 0) {
    let any = false;
    for (let i = 0; i < len; i++) { if (out[i] > 0) { any = true; break; } }
    if (!any) out[0] = 0.85;
  }

  return out;
}

// Small, musical edit. Occasionally flips a cell or nudges an accent.
export function mutateSteps(steps, length, amount, rng) {
  const len = clamp(length, 1, 64);
  const edits = Math.max(1, Math.round(amount * 10 * rng()));
  for (let e = 0; e < edits; e++) {
    const i = randInt(rng, 0, len - 1);
    if (steps[i] > 0) {
      if (rng() < 0.5) {
        // remove / weaken
        steps[i] = rng() < 0.4 ? 0 : steps[i] * 0.5;
      } else {
        steps[i] = clamp(steps[i] * (0.7 + rng() * 0.6), 0.2, 1);
      }
    } else {
      steps[i] = 0.35 + rng() * 0.65;
      // keep it from getting crowded: clear a neighbour
      if (rng() < 0.5) steps[(i + 1) % len] = 0;
    }
  }
  return steps;
}

// Melodic lanes get a degree per active step (a lazy random walk).
export function generateNotes(rng, length, steps, scaleLen, span = 2) {
  const notes = new Array(64).fill(0);
  const len = clamp(length, 1, 64);
  const max = scaleLen * span - 1;
  let d = randInt(rng, 0, scaleLen - 1);
  for (let i = 0; i < len; i++) {
    if (steps[i] > 0) {
      if (rng() < 0.3) d = clamp(d + pick(rng, [-2, -1, 1, 2]), 0, max);
      notes[i] = d;
    }
  }
  return notes;
}

export function mutateNotes(notes, length, amount, rng, scaleLen, span = 2) {
  const len = clamp(length, 1, 64);
  const max = scaleLen * span - 1;
  const edits = Math.max(1, Math.round(amount * 4));
  for (let e = 0; e < edits; e++) {
    const i = randInt(rng, 0, len - 1);
    notes[i] = clamp((notes[i] || 0) + pick(rng, [-1, 1, 2, -2]), 0, max);
  }
  return notes;
}

// ── process sequencers ─────────────────────────────────────────
// These evolve their pattern over time instead of being static rows.

export function poissonGenerate(length, density, refract, rng) {
  const out = new Float32Array(64);
  const len = clamp(length, 1, 64);
  const lambda = clamp(density, 0.02, 0.9);
  const gapSize = Math.max(0, Math.round(refract ?? 2) - 1);
  let gap = 0;
  for (let i = 0; i < len; i++) {
    if (gap > 0) { gap--; continue; }
    if (rng() < lambda) {
      out[i] = 0.55 + rng() * 0.45;
      gap = gapSize;
    }
  }
  return out;
}

export function turingEvolve(steps, length, flip, rng) {
  const len = clamp(length, 1, 64);
  const out = new Float32Array(64);
  for (let i = 0; i < len; i++) {
    out[(i + 1) % len] = steps[i] || 0;
  }
  const p = clamp(flip ?? 0.12, 0, 1);
  for (let i = 0; i < len; i++) {
    if (rng() < p) out[i] = out[i] > 0 ? 0 : 0.6 + rng() * 0.4;
  }
  return out;
}

export function caEvolve(steps, length, rule, rng) {
  const len = clamp(length, 1, 64);
  const out = new Float32Array(64);
  const r = clamp(Math.round(rule ?? 30), 0, 255);
  for (let i = 0; i < len; i++) {
    const l = steps[(i - 1 + len) % len] > 0 ? 1 : 0;
    const c = steps[i] > 0 ? 1 : 0;
    const rr = steps[(i + 1) % len] > 0 ? 1 : 0;
    const bit = (r >> (l * 4 + c * 2 + rr)) & 1;
    out[i] = bit ? 0.55 + rng() * 0.45 : 0;
  }
  if (rng() < 0.2) {
    const i = Math.floor(rng() * len);
    out[i] = out[i] > 0 ? 0 : 0.7;
  }
  return out;
}

// Give freshly opened steps a scale degree so melodic lanes keep moving.
export function refreshNotes(lane, scaleLen, rng, span = 2) {
  const len = clamp(lane.length, 1, 64);
  const max = scaleLen * span - 1;
  let d = Number.isFinite(lane._noteWalk) ? lane._noteWalk : Math.floor(rng() * scaleLen);
  for (let i = 0; i < len; i++) {
    if (lane.steps[i] > 0) {
      if (rng() < 0.3) d = clamp(d + (rng() < 0.5 ? -1 : 1), 0, max);
      lane.notes[i] = d;
    }
  }
  lane._noteWalk = d;
}

export function evolveProcessLane(lane, rng, scaleLen) {
  if (lane.algorithm === 'turing') {
    lane.steps = turingEvolve(lane.steps, lane.length, lane.flip, rng);
  } else if (lane.algorithm === 'ca') {
    lane.steps = caEvolve(lane.steps, lane.length, lane.rule, rng);
  } else if (lane.algorithm === 'poisson') {
    lane.steps = poissonGenerate(lane.length, lane.density, lane.refract, rng);
  } else {
    return false;
  }
  refreshNotes(lane, scaleLen, rng);
  return true;
}
