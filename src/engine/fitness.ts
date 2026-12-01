// Condition physique, fatigue accumulée et moral : règles pures appliquées
// après chaque match et chaque semaine.
//
// - La condition (0-100) est l'état du jour : elle baisse pendant le match
//   (moteur) puis remonte pendant la semaine.
// - La fatigue (0-100) est la charge accumulée : chaque match et chaque séance
//   intensive l'augmentent, le repos la fait baisser. Elle freine la
//   récupération de condition et augmente le risque de blessure en match.
// - Le moral (1-99) suit les résultats et le temps de jeu, puis revient
//   doucement vers sa valeur neutre.

import { clamp } from "./rng";

export const NEUTRAL_MORALE = 65;

/** Charge ajoutée à la fatigue par un match, selon le temps de jeu. */
export function matchFatigueLoad(minutes: number): number {
  return Math.round((clamp(minutes, 0, 120) / 90) * 8);
}

/** Forme : moyenne glissante des notes de match. */
export function postMatchForm(form: number, rating: number): number {
  return clamp(Math.round(form * 0.6 + rating * 10 * 0.4), 1, 99);
}

/** Moral après un match : résultat de l'équipe et performance personnelle. */
export function postMatchMorale(
  morale: number,
  outcome: "win" | "draw" | "loss",
  rating: number,
): number {
  const result = outcome === "win" ? 5 : outcome === "draw" ? 1 : -5;
  return clamp(Math.round(morale + result + (rating - 6.6) * 2), 1, 99);
}

export interface WeeklyRecoveryInput {
  condition: number;
  fatigue: number;
  morale: number;
  age: number;
  stamina: number;
  /** A joué au moins un match cette semaine. */
  played: boolean;
  /** Joueur important qui attend du temps de jeu. */
  wantsToPlay: boolean;
}

export interface WeeklyRecoveryResult {
  condition: number;
  fatigue: number;
  morale: number;
}

/**
 * Une semaine de récupération : l'énergie dépensée en match revient en
 * quelques jours chez un joueur frais, mais la charge accumulée (fatigue) et
 * l'âge freinent ce retour. Une semaine sans match fait baisser la charge
 * nettement plus vite : la rotation paie.
 */
export function weeklyRecovery(input: WeeklyRecoveryInput): WeeklyRecoveryResult {
  const recovery = clamp(
    38 + (input.stamina - 60) / 4 - input.fatigue / 4 - Math.max(0, input.age - 30) * 1.5,
    10,
    50,
  );
  const fatigueRecovery = (input.played ? 5 : 9) - (input.age > 30 ? 1 : 0);
  let morale = input.morale + (NEUTRAL_MORALE - input.morale) * 0.12;
  if (!input.played && input.wantsToPlay) morale -= 2;
  return {
    condition: clamp(Math.round(input.condition + recovery), 1, 100),
    fatigue: clamp(Math.round(input.fatigue - fatigueRecovery), 0, 100),
    morale: clamp(Math.round(morale), 1, 99),
  };
}
