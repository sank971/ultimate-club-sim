// Générateur pseudo-aléatoire déterministe (mulberry32).
// Le moteur de jeu doit être reproductible : même graine => même résultat.

export type RNG = () => number;

export function mulberry32(seed: number): RNG {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function rngFromString(input: string): RNG {
  return mulberry32(hashSeed(input));
}

export function pick<T>(rng: RNG, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)]!;
}

export function randInt(rng: RNG, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

export function chance(rng: RNG, probability: number): boolean {
  return rng() < probability;
}

/** Distribution approximativement gaussienne centrée sur 0, écart-type 1. */
export function gaussian(rng: RNG): number {
  return (rng() + rng() + rng() + rng() - 2) / 1.15;
}

/** Valeur entière bornée entre 1 et 100. */
export function clampStat(v: number): number {
  return Math.max(1, Math.min(99, Math.round(v)));
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/** Tirage pondéré : weights[i] associé à items[i]. */
export function weightedPick<T>(rng: RNG, items: readonly T[], weights: readonly number[]): T {
  const total = weights.reduce((a, b) => a + b, 0);
  let roll = rng() * total;
  for (let i = 0; i < items.length; i++) {
    roll -= weights[i]!;
    if (roll <= 0) return items[i]!;
  }
  return items[items.length - 1]!;
}
