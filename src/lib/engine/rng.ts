import type { Rng } from '@/lib/types';

/** Deterministic PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a 32-bit hash of a string. */
export function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** FNV-1a 32-bit hash / 2^32, in [0, 1). */
export function hash01(s: string): number {
  return hash32(s) / 4294967296;
}

export function randInt(rng: Rng, n: number): number {
  return Math.min(n - 1, Math.floor(rng() * n));
}

/** Fisher-Yates; returns a new array. */
export function shuffle<T>(arr: readonly T[], rng: Rng): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(rng, i + 1);
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a;
}

export function pick<T>(arr: readonly T[], rng: Rng): T {
  if (arr.length === 0) throw new Error('pick from empty array');
  return arr[randInt(rng, arr.length)];
}

/**
 * A fair draw from a list that is the same every time for the same key. Steps inside the game clock
 * use this, never Math.random: the state is re-derived on every request, and all copies must agree.
 */
export function draw<T>(key: string, arr: readonly T[]): T {
  return pick(arr, mulberry32(hash32(key)));
}
