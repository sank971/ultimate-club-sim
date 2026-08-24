// Centre d'entraînement : effets hebdomadaires déterministes appliqués
// après chaque journée simulée. Pur et sans accès base de données.

import type { RNG } from "./rng";
import { clamp } from "./rng";

export type TrainingFocus =
  | "balanced"
  | "technical"
  | "physical"
  | "mental"
  | "attacking"
  | "defending"
  | "goalkeeping";

export type TrainingIntensity = "light" | "normal" | "intense";

export const TRAINING_FOCI: readonly TrainingFocus[] = [
  "balanced",
  "technical",
  "physical",
  "mental",
  "attacking",
  "defending",
  "goalkeeping",
];

export const TRAINING_INTENSITIES: readonly TrainingIntensity[] = [
  "light",
  "normal",
  "intense",
];

export function isTrainingFocus(v: string): v is TrainingFocus {
  return (TRAINING_FOCI as readonly string[]).includes(v);
}

export function isTrainingIntensity(v: string): v is TrainingIntensity {
  return (TRAINING_INTENSITIES as readonly string[]).includes(v);
}

/** Attributs travaillés par axe d'entraînement (colonnes player_attributes). */
export const FOCUS_ATTRIBUTES: Record<TrainingFocus, readonly string[]> = {
  balanced: ["technique", "passing", "stamina", "decisions", "first_touch"],
  technical: ["technique", "first_touch", "passing", "dribbling", "crossing"],
  physical: ["pace", "acceleration", "stamina", "strength", "jumping", "agility"],
  mental: ["vision", "positioning", "anticipation", "composure", "decisions", "concentration"],
  attacking: ["finishing", "free_kicks", "penalties", "technique", "composure"],
  defending: ["tackling", "positioning", "anticipation", "concentration", "strength"],
  goalkeeping: [
    "reflexes",
    "diving",
    "handling",
    "gk_positioning",
    "aerial_ability",
    "kicking",
    "one_on_ones",
  ],
};

export interface TrainingWeeklyInput {
  age: number;
  overall: number;
  potential: number; // 1-99 (caché)
  professionalism: number; // 1-99 (caché)
  injuryResistance: number; // 1-99 (caché)
  isGK: boolean;
  focus: TrainingFocus;
  intensity: TrainingIntensity;
}

export interface TrainingWeeklyResult {
  /** Attribut -> incrément (toujours +1 par attribut touché). */
  bumps: Record<string, number>;
  fatigueDelta: number;
  /** 0 = pas de blessure, sinon durée en jours. */
  injuryDays: number;
}

/**
 * Calcule les effets d'une semaine d'entraînement pour un joueur.
 * La progression dépend de l'âge, de la marge de potentiel et du
 * professionnalisme ; l'intensité accélère la progression mais ajoute
 * de la fatigue et un risque de blessure.
 */
export function weeklyTraining(rng: RNG, input: TrainingWeeklyInput): TrainingWeeklyResult {
  const intensityFactor =
    input.intensity === "light" ? 0.6 : input.intensity === "intense" ? 1.3 : 1;
  const fatigueDelta = input.intensity === "intense" ? 5 : input.intensity === "normal" ? 2 : 0;

  // Blessure à l'entraînement : rare en léger, notable en intensif.
  const baseRisk =
    input.intensity === "intense" ? 0.02 : input.intensity === "normal" ? 0.005 : 0.001;
  const risk = baseRisk * (60 / (input.injuryResistance + 20));
  let injuryDays = 0;
  if (rng() < risk) {
    injuryDays = 3 + Math.floor(rng() * 8); // 3 à 10 jours
  }

  const ageFactor =
    input.age <= 20
      ? 0.4
      : input.age <= 23
        ? 0.3
        : input.age <= 26
          ? 0.18
          : input.age <= 29
            ? 0.08
            : 0.03;
  const gapFactor = clamp((input.potential - input.overall) / 12, 0, 1);
  const profFactor = 0.6 + input.professionalism / 125;
  const probability = ageFactor * gapFactor * profFactor * intensityFactor;

  const bumps: Record<string, number> = {};
  if (probability > 0 && rng() < probability) {
    // Un gardien de but envoyé sur un axe de terrain (et inversement) retombe
    // sur un travail équilibré.
    const focus =
      (input.focus === "goalkeeping") !== input.isGK ? "balanced" : input.focus;
    const group = FOCUS_ATTRIBUTES[focus];
    const count = input.intensity === "intense" && rng() < 0.4 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const attr = group[Math.floor(rng() * group.length)]!;
      bumps[attr] = (bumps[attr] ?? 0) + 1;
    }
  }

  return { bumps, fatigueDelta, injuryDays };
}
