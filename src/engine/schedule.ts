// Génération de calendriers : round-robin aller-retour (méthode du cercle).

import type { RNG } from "./rng";

export interface Fixture {
  matchday: number;
  homeIndex: number;
  awayIndex: number;
}

/**
 * Génère un calendrier aller-retour pour `teamCount` équipes (nombre pair).
 * Retourne 2 * (teamCount - 1) journées.
 */
export function generateRoundRobin(rng: RNG, teamCount: number): Fixture[] {
  if (teamCount % 2 !== 0) {
    throw new Error("Le nombre d'équipes doit être pair.");
  }
  const n = teamCount;
  const rounds = n - 1;
  const teams = Array.from({ length: n }, (_, i) => i);

  // Mélange initial pour varier les calendriers.
  for (let i = teams.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [teams[i], teams[j]] = [teams[j]!, teams[i]!];
  }

  const firstLeg: Fixture[] = [];
  const ring = teams.slice(1); // teams[0] fixe, les autres tournent.

  for (let round = 0; round < rounds; round++) {
    const current = [teams[0]!, ...ring];
    for (let i = 0; i < n / 2; i++) {
      const a = current[i]!;
      const b = current[n - 1 - i]!;
      // Alterne domicile/extérieur pour l'équipe fixe.
      const homeFirst = round % 2 === 0 ? i % 2 === 0 : i % 2 === 1;
      firstLeg.push({
        matchday: round + 1,
        homeIndex: homeFirst ? a : b,
        awayIndex: homeFirst ? b : a,
      });
    }
    // Rotation du cercle.
    ring.unshift(ring.pop()!);
  }

  // Matchs retour : inversion domicile/extérieur, journées décalées.
  const secondLeg: Fixture[] = firstLeg.map((f) => ({
    matchday: f.matchday + rounds,
    homeIndex: f.awayIndex,
    awayIndex: f.homeIndex,
  }));

  return [...firstLeg, ...secondLeg].sort((a, b) => a.matchday - b.matchday);
}
