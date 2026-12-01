// Entraîneur IA : formation adaptée à l'effectif et plan de jeu adapté au
// rapport de force du jour (les clubs sans manager humain).

import type { TacticSettings } from "./positions";
import { DEFAULT_TACTIC } from "./positions";

/**
 * Plan de jeu d'un club IA. `ownStrength` et `oppStrength` sont les niveaux
 * moyens des onze (overall pondéré par la forme physique).
 */
export function aiMatchTactic(
  formation: string,
  ownStrength: number,
  oppStrength: number,
  home: boolean,
): TacticSettings {
  const gap = ownStrength - oppStrength + (home ? 1.5 : -1.5);
  const base: TacticSettings = { ...DEFAULT_TACTIC, formation };

  if (gap <= -5) {
    // Gros outsider : bloc bas et contres rapides.
    return {
      ...base,
      mentality: "defensive",
      pressing: "low",
      defensive_line: "deep",
      build_up: "long",
      passing_style: "direct",
      counter_attack: true,
    };
  }
  if (gap <= -2) {
    return { ...base, defensive_line: "deep", counter_attack: true };
  }
  if (gap >= 5) {
    // Grand favori : confisquer le ballon et étouffer l'adversaire.
    return {
      ...base,
      mentality: "attacking",
      pressing: "high",
      defensive_line: "high",
      build_up: "short",
      passing_style: "short",
    };
  }
  if (gap >= 2) {
    return { ...base, mentality: "attacking", pressing: "high" };
  }
  return base;
}
