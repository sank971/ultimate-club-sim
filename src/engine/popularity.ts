// Popularité des joueurs et ventes de maillots. Pur et déterministe :
// la popularité évolue avec les performances en match et alimente les
// revenus hebdomadaires de la boutique de chaque club.

import { clamp } from "./rng";

/** Marge du club par maillot vendu (€). */
export const SHIRT_MARGIN_EUR = 35;

/**
 * Variation de popularité après un match, basée sur la note et les faits
 * marquants (buts, passes décisives, arrêts). Bornée entre -4 et +6.
 */
export function matchPopularityDelta(stats: {
  rating: number;
  goals: number;
  assists: number;
  saves: number;
}): number {
  const raw =
    (stats.rating - 6.5) * 2 +
    stats.goals * 2 +
    stats.assists * 1.2 +
    stats.saves * 0.3;
  return clamp(Math.round(raw), -4, 6);
}

/**
 * Popularité initiale à la génération : fonction du niveau du joueur et de
 * la réputation du club (les stars des gros clubs sont déjà des icônes).
 */
export function initialPopularity(overall: number, reputation: number): number {
  return clamp(Math.round(overall * 0.55 + reputation * 0.25), 15, 92);
}

export interface ShirtSalesEstimate {
  shirts: number;
  revenue: number;
}

/**
 * Estimation hebdomadaire des ventes de maillots d'un club. L'attraction est
 * la somme des popularités de l'effectif, les véritables stars
 * (popularité > 75) comptant double.
 */
export function estimateWeeklyShirtSales(
  supporters: number,
  popularities: readonly number[],
): ShirtSalesEstimate {
  let appeal = 0;
  for (const pop of popularities) {
    appeal += pop + Math.max(0, pop - 75) * 2;
  }
  const shirts = Math.round((supporters * appeal) / 120000);
  return { shirts, revenue: shirts * SHIRT_MARGIN_EUR };
}
