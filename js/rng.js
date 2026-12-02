// ── deterministic seeded randomness ──────────────────────────────
// Every pattern is a pure function of (seed, lane, algorithm), so a
// project can be reproduced exactly from its seed string.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// FNV-1a hash so string seeds are stable.
export function hashSeed(str) {
  let h = 2166136261 >>> 0;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function seedRng(seed, salt = 0) {
  return mulberry32((hashSeed(seed) + Math.imul(salt | 0, 0x9e3779b1)) >>> 0);
}

export const rand = (rng, min, max) => min + rng() * (max - min);
export const randInt = (rng, min, max) => Math.floor(min + rng() * (max - min + 1));
export const pick = (rng, arr) => arr[Math.floor(rng() * arr.length) % arr.length];
export const chance = (rng, p) => rng() < p;
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;

// A small vocabulary of original seed words — mineral, tidal, geological.
const WORDS = [
  'SUBMERGE', 'ABYSSAL', 'HALOCLINE', 'BENTHIC', 'PELAGIC', 'SILT',
  'UMBRA', 'TIDAL', 'MURMUR', 'DRIFT', 'TECTONIC', 'ECHOLINE',
  'SALVAGE', 'CINDER', 'LATTICE', 'GLASSINE', 'CORTEX', 'MANGROVE',
  'STILLPOOL', 'VESSEL', 'FATHOM', 'SEDIMENT', 'ISOBATH', 'BASALT',
  'LANTERN', 'HOLLOW', 'QUARRY', 'TALUS', 'MERIDIAN', 'OBSIDIAN'
];

export function randomSeed() {
  const a = WORDS[Math.floor(Math.random() * WORDS.length)];
  const n = Math.floor(Math.random() * 900 + 100);
  return `${a}-${n}`;
}
