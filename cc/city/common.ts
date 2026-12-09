// Shared deterministic helpers for the City modules. Pure: every value is a function of its seed. No I/O, no randomness.
export function stableHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h;
}

// Returns a value in [0, 1) derived from the seed.
export function unit(seed: string): number {
  return (stableHash(seed) % 10000) / 10000;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
