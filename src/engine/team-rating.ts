/** Calcule une note d'équipe arrondie à partir des notes individuelles. */
export function calculateSquadRating(overalls: number[]): number | null {
  if (overalls.length === 0) return null;
  return Math.round(overalls.reduce((total, overall) => total + overall, 0) / overalls.length);
}

/**
 * La note du onze tient compte du niveau de chaque titulaire et de son
 * adéquation au poste. Un poste vide ne produit pas une note trompeuse.
 */
export function calculateLineupRating(
  players: Array<{ overall: number; compatibility: number }>,
  expectedPlayers = 11,
): number | null {
  if (players.length !== expectedPlayers) return null;
  return Math.round(
    players.reduce(
      (total, player) => total + player.overall * Math.max(0, Math.min(1, player.compatibility)),
      0,
    ) / expectedPlayers,
  );
}
