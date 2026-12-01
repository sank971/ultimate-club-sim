// Logique serveur de création de monde : génération complète d'un univers
// (pays, deux divisions de 16 clubs, joueurs, contrats, stades, calendriers).
// Toutes les écritures passent par le client admin (RLS contournée) après
// vérification de l'appelant dans les fonctions RPC.

import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import { mulberry32, hashSeed } from "@/engine/rng";
import { NATIONALITIES } from "@/engine/names";
import {
  DIVISIONS,
  createDivisionClubs,
  createLeagueSeason,
  slugify,
  type CreatedClub,
} from "./divisions.server";

type Admin = typeof supabaseAdmin;

export const WORLD_START_DATE = "2026-08-01";
const FIRST_SEASON_LABEL = "2026/27";

export interface CreatedWorldSummary {
  worldId: string;
  seasonId: string;
  /** Clubs des deux divisions (Élite d'abord), réputation décroissante. */
  clubs: CreatedClub[];
}

export async function generateWorld(
  admin: Admin,
  managerId: string,
  worldName: string,
): Promise<CreatedWorldSummary> {
  const seed = hashSeed(`${worldName}:${managerId}:${WORLD_START_DATE}`);
  const rng = mulberry32(seed);

  // 1. Monde
  const slug = `${slugify(worldName)}-${seed.toString(36).slice(0, 6)}`;
  const { data: world, error: worldErr } = await admin
    .from("game_worlds")
    .insert({
      name: worldName,
      slug,
      game_date: WORLD_START_DATE,
      season_number: 1,
      speed: "normal",
      status: "active",
    })
    .select("id")
    .single();
  if (worldErr || !world) throw new Error(`Création du monde impossible: ${worldErr?.message}`);
  const worldId = world.id;

  try {
    // 2. Pays
    const { data: country, error: countryErr } = await admin
      .from("countries")
      .insert({ world_id: worldId, name: "Francie", code: "FRA", coefficient: 50 })
      .select("id")
      .single();
    if (countryErr || !country) throw new Error(`Pays: ${countryErr?.message}`);

    // 3. Divisions : clubs, effectifs, puis saison et calendrier.
    const clubs: CreatedClub[] = [];
    let eliteSeasonId = "";
    for (const spec of DIVISIONS) {
      const division = await createDivisionClubs(admin, {
        worldId,
        countryId: country.id,
        spec,
        startDate: WORLD_START_DATE,
        rng,
      });
      const seasonId = await createLeagueSeason(admin, {
        worldId,
        competitionId: division.competitionId,
        label: FIRST_SEASON_LABEL,
        startDate: WORLD_START_DATE,
        clubIds: division.clubs.map((c) => c.id),
        rng,
      });
      if (spec.level === 1) eliteSeasonId = seasonId;
      clubs.push(...division.clubs);
    }

    return { worldId, seasonId: eliteSeasonId, clubs };
  } catch (error) {
    // Nettoyage en cas d'échec partiel.
    await admin.from("game_worlds").delete().eq("id", worldId);
    throw error;
  }
}

/** Nationalités utilisées par la génération — réexport pour usage serveur. */
export { NATIONALITIES };
