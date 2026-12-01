// Évolution de fin de saison, pour tous les joueurs du monde (clubs IA
// compris) : progression des jeunes vers leur potentiel, plateau, puis déclin
// physique avec l'âge, et départ à la retraite des vétérans.
//
// L'entraînement hebdomadaire (engine/training.ts) reste un bonus pour les
// joueurs suivis par un manager humain.

import type { RNG } from "./rng";
import { clamp, clampStat, gaussian } from "./rng";
import type { PositionCode } from "./positions";
import type { GeneratedPlayerAttributes } from "./player-generator";
import { computeOverall, KEY_ATTRIBUTES } from "./player-generator";

type AttrKey = keyof GeneratedPlayerAttributes;

const PHYSICAL: readonly AttrKey[] = [
  "pace",
  "acceleration",
  "stamina",
  "agility",
  "jumping",
  "strength",
];
const MENTAL: readonly AttrKey[] = [
  "anticipation",
  "composure",
  "concentration",
  "decisions",
  "leadership",
  "positioning",
  "vision",
];
const GK_ONLY: readonly AttrKey[] = [
  "diving",
  "handling",
  "kicking",
  "one_on_ones",
  "reflexes",
  "gk_positioning",
];

export interface SeasonDevelopmentInput {
  /** Âge à la fin de la saison. */
  age: number;
  position: PositionCode;
  overall: number;
  potential: number;
  professionalism: number;
  /** Minutes jouées dans la saison (le temps de jeu accélère la progression). */
  minutesPlayed: number;
  attrs: GeneratedPlayerAttributes;
}

export interface SeasonDevelopmentResult {
  attrs: GeneratedPlayerAttributes;
  overall: number;
  /** Variation de chaque attribut modifié. */
  changes: Partial<Record<AttrKey, number>>;
}

/** Variation d'overall visée pour la saison écoulée. */
export function targetOverallChange(rng: RNG, input: SeasonDevelopmentInput): number {
  // Les gardiens progressent et déclinent environ deux ans plus tard.
  const age = input.position === "GK" ? input.age - 2 : input.age;
  const gap = Math.max(0, input.potential - input.overall);
  const prof = 0.7 + input.professionalism / 150;
  const playtime = 0.75 + 0.5 * Math.min(1, input.minutesPlayed / 2000);
  const noise = gaussian(rng); // écart-type ~0,5

  if (age <= 23) {
    const rate = age <= 19 ? 0.3 : age <= 21 ? 0.28 : 0.2;
    return clamp(gap * rate * prof * playtime + noise * 1.6, -1, gap + 1);
  }
  if (age <= 27) {
    return clamp(gap * 0.15 * prof * playtime + noise * 1.2, -1.5, gap + 1);
  }
  // Déclin : le professionnalisme le ralentit.
  const slowdown = 1.3 - (input.professionalism / 100) * 0.6;
  const base = age <= 29 ? -0.2 : age <= 31 ? -1.2 : age <= 33 ? -2.3 : -3.5;
  return Math.min(0.5, base * slowdown + noise * 1.4);
}

function weightedKey(rng: RNG, keys: AttrKey[], weights: number[]): AttrKey {
  const total = weights.reduce((a, b) => a + b, 0);
  let roll = rng() * total;
  for (let i = 0; i < keys.length; i++) {
    roll -= weights[i]!;
    if (roll <= 0) return keys[i]!;
  }
  return keys[keys.length - 1]!;
}

/**
 * Applique une saison d'évolution aux attributs. La progression renforce
 * surtout les attributs clés du poste (les plus faibles d'abord) ; le déclin
 * touche d'abord le physique, ce qui pénalise davantage les profils rapides.
 * Les vétérans gagnent encore un peu en lecture du jeu.
 */
export function applySeasonDevelopment(
  rng: RNG,
  input: SeasonDevelopmentInput,
): SeasonDevelopmentResult {
  const attrs: GeneratedPlayerAttributes = { ...input.attrs };
  const changes: Partial<Record<AttrKey, number>> = {};
  const isGk = input.position === "GK";
  const keys = KEY_ATTRIBUTES[input.position];
  const bump = (k: AttrKey, delta: number) => {
    const before = attrs[k];
    const after = clampStat(before + delta);
    if (after === before) return false;
    attrs[k] = after;
    changes[k] = (changes[k] ?? 0) + (after - before);
    return true;
  };

  const delta = targetOverallChange(rng, input);
  const relevant = (Object.keys(attrs) as AttrKey[]).filter((k) => isGk || !GK_ONLY.includes(k));

  if (delta > 0) {
    // Points nécessaires pour que la moyenne des attributs clés monte de delta.
    let points = Math.round(delta * keys.length);
    let guard = 0;
    while (points > 0 && guard++ < 400) {
      const k = weightedKey(
        rng,
        [...keys],
        keys.map((key) => Math.max(5, 100 - attrs[key])),
      );
      if (bump(k, 1)) points--;
    }
    // Progression secondaire (environ un tiers) sur le reste du profil.
    let extra = Math.round(delta * keys.length * 0.35);
    const others = relevant.filter((k) => !keys.includes(k));
    while (extra-- > 0 && others.length > 0) {
      bump(others[Math.floor(rng() * others.length)]!, 1);
    }
  } else if (delta < 0) {
    let points = Math.round(-delta * keys.length * 1.25);
    const weights = relevant.map((k) =>
      PHYSICAL.includes(k) ? 3 : keys.includes(k) ? 1.4 : MENTAL.includes(k) ? 0.3 : 0.6,
    );
    let guard = 0;
    while (points > 0 && guard++ < 400) {
      if (bump(weightedKey(rng, relevant, weights), -1)) points--;
    }
  }

  // L'expérience : un peu de lecture du jeu entre 24 et 32 ans.
  if (input.age >= 24 && input.age <= 32 && rng() < 0.6) {
    bump(MENTAL[Math.floor(rng() * MENTAL.length)]!, 1);
  }

  return { attrs, overall: computeOverall(input.position, attrs), changes };
}

/** Probabilité de prendre sa retraite à l'issue de la saison. */
export function retirementChance(age: number, position: PositionCode, overall: number): number {
  const a = position === "GK" ? age - 2 : age;
  const base =
    a <= 32 ? 0 : a === 33 ? 0.05 : a === 34 ? 0.15 : a === 35 ? 0.35 : a === 36 ? 0.6 : 0.85;
  return base * (overall >= 75 ? 0.6 : 1);
}
