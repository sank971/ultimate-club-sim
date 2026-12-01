// Graine des matchs : dérivée de l'identifiant du match et d'un secret
// serveur. Le moteur est déterministe et son code est public : sans secret,
// un joueur pourrait rejouer son match à l'avance (avec telle ou telle
// composition, ou telle décision en direct) avant de s'engager.

import { hashSeed } from "@/engine/rng";

export function matchSeed(fixtureId: string): string {
  const secret = process.env["LIVE_MATCH_SECRET"] ?? process.env["SUPABASE_SERVICE_ROLE_KEY"] ?? "";
  if (!secret) return fixtureId;
  return `${fixtureId}:${hashSeed(`${secret}:${fixtureId}`).toString(36)}`;
}
