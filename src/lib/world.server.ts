// Logique serveur de création de monde : génération complète d'un univers
// (pays, compétition, saison, 16 clubs, joueurs, contrats, stades, calendrier).
// Toutes les écritures passent par le client admin (RLS contournée) après
// vérification de l'appelant dans les fonctions RPC.

import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json, TablesInsert } from "@/integrations/supabase/types";
import { mulberry32, hashSeed, randInt } from "@/engine/rng";
import { generateClubNames, NATIONALITIES } from "@/engine/names";
import { generateSquad, type GeneratedPlayer } from "@/engine/player-generator";
import { initialPopularity } from "@/engine/popularity";
import { buildAutoLineup } from "@/engine/lineup";
import { generateRoundRobin } from "@/engine/schedule";
import { DEFAULT_TACTIC } from "@/engine/positions";

type Admin = typeof supabaseAdmin;

export const WORLD_START_DATE = "2026-08-01";
const CLUB_COUNT = 16;

function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function weeklyWageFor(marketValue: number): number {
  return Math.max(500, Math.round((marketValue * 0.15) / 52 / 100) * 100);
}

function contractEnd(startDate: string, years: number): string {
  // Les contrats se terminent toujours un 30 juin.
  const startYear = Number(startDate.slice(0, 4));
  return `${startYear + years}-06-30`;
}

export interface CreatedWorldSummary {
  worldId: string;
  seasonId: string;
  clubs: {
    id: string;
    name: string;
    short_name: string;
    primary_color: string;
    secondary_color: string;
    reputation: number;
  }[];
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
    // 2. Pays + compétition + saison
    const { data: country, error: countryErr } = await admin
      .from("countries")
      .insert({ world_id: worldId, name: "Francie", code: "FRA", coefficient: 50 })
      .select("id")
      .single();
    if (countryErr || !country) throw new Error(`Pays: ${countryErr?.message}`);

    const { data: competition, error: compErr } = await admin
      .from("competitions")
      .insert({
        world_id: worldId,
        country_id: country.id,
        name: "Championnat Élite",
        short_name: "Élite",
        type: "league",
        level: 1,
      })
      .select("id")
      .single();
    if (compErr || !competition) throw new Error(`Compétition: ${compErr?.message}`);

    const { data: season, error: seasonErr } = await admin
      .from("seasons")
      .insert({
        world_id: worldId,
        competition_id: competition.id,
        label: "2026/27",
        status: "in_progress",
        current_matchday: 0,
        started_on: WORLD_START_DATE,
      })
      .select("id")
      .single();
    if (seasonErr || !season) throw new Error(`Saison: ${seasonErr?.message}`);
    const seasonId = season.id;

    // 3. Clubs
    const clubNames = generateClubNames(rng, CLUB_COUNT);
    const reputations = Array.from({ length: CLUB_COUNT }, () => randInt(rng, 35, 85)).sort(
      (a, b) => b - a,
    );
    const clubRows = clubNames.map((c, i) => {
      const reputation = reputations[i]!;
      return {
        world_id: worldId,
        competition_id: competition.id,
        name: c.name,
        short_name: c.shortName,
        slug: `${c.slug}-${i}`,
        primary_color: c.primaryColor,
        secondary_color: c.secondaryColor,
        reputation,
        supporters: Math.round(reputation * reputation * (6 + rng() * 8)),
        balance: reputation * 120_000,
        transfer_budget: reputation * 60_000,
        wage_budget: 0, // recalculé après les contrats
        ai_profile: rng() < 0.4 ? "buyer" : rng() < 0.6 ? "seller" : "balanced",
        board_objective:
          reputation >= 70 ? "title" : reputation >= 55 ? "top_half" : "avoid_relegation",
      };
    });
    const { data: clubs, error: clubsErr } = await admin
      .from("clubs")
      .insert(clubRows)
      .select("id, name, short_name, primary_color, secondary_color, reputation");
    if (clubsErr || !clubs || clubs.length !== CLUB_COUNT) {
      throw new Error(`Clubs: ${clubsErr?.message}`);
    }

    // 4. Stades + tactiques
    await admin.from("stadiums").insert(
      clubs.map((c) => ({
        club_id: c.id,
        name: `Stade ${c.short_name}`,
        capacity: 6_000 + Math.round((c.reputation / 100) * 30_000),
        quality: randInt(rng, 40, 60 + Math.round(c.reputation / 3)),
        ticket_price: 10 + Math.round(c.reputation / 4),
      })),
    );
    await admin.from("tactics").insert(
      clubs.map((c) => ({ club_id: c.id, ...DEFAULT_TACTIC })),
    );

    // 5. Joueurs (22 par club) + attributs + contrats
    const allPlayers: TablesInsert<"players">[] = [];
    const generated: GeneratedPlayer[] = [];
    for (const club of clubs) {
      const quality = 45 + Math.round(club.reputation * 0.4);
      const squad = generateSquad(rng, quality, WORLD_START_DATE);
      for (const p of squad) {
        generated.push(p);
        allPlayers.push({
          world_id: worldId,
          club_id: club.id,
          first_name: p.first_name,
          last_name: p.last_name,
          birth_date: p.birth_date,
          nationality: p.nationality,
          preferred_foot: p.preferred_foot,
          height_cm: p.height_cm,
          weight_kg: p.weight_kg,
          primary_position: p.primary_position,
          secondary_positions: p.secondary_positions,
          overall: p.overall,
          market_value: p.market_value,
          morale: p.morale,
          condition: p.condition,
          fatigue: p.fatigue,
          form: p.form,
          popularity: initialPopularity(p.overall, club.reputation),
        });
      }
    }

    // Insertion par lots de 200.
    const insertedPlayers: { id: string }[] = [];
    for (let i = 0; i < allPlayers.length; i += 200) {
      const { data, error } = await admin
        .from("players")
        .insert(allPlayers.slice(i, i + 200))
        .select("id");
      if (error || !data) throw new Error(`Joueurs: ${error?.message}`);
      insertedPlayers.push(...data);
    }
    if (insertedPlayers.length !== generated.length) {
      throw new Error("Joueurs: nombre inséré incohérent");
    }

    await insertChunked(
      admin,
      "player_attributes",
      generated.map((p, i) => ({ player_id: insertedPlayers[i]!.id, ...p.attributes })),
    );
    await insertChunked(
      admin,
      "player_hidden_attributes",
      generated.map((p, i) => ({ player_id: insertedPlayers[i]!.id, ...p.hidden })),
    );
    await insertChunked(
      admin,
      "player_contracts",
      generated.map((p, i) => ({
        player_id: insertedPlayers[i]!.id,
        club_id: allPlayers[i]!.club_id!,
        start_date: WORLD_START_DATE,
        end_date: contractEnd(WORLD_START_DATE, randInt(rng, 1, 5)),
        weekly_wage: weeklyWageFor(p.market_value),
        squad_status: i % 22 < 11 ? "starter" : i % 22 < 18 ? "rotation" : "reserve",
      })),
    );

    // 6. Compositions automatiques + budgets salaires
    for (let c = 0; c < clubs.length; c++) {
      const club = clubs[c]!;
      const squadGen = generated.slice(c * 22, c * 22 + 22);
      const squadIds = insertedPlayers.slice(c * 22, c * 22 + 22);
      const candidates = squadGen.map((p, i) => ({
        playerId: squadIds[i]!.id,
        primary: p.primary_position,
        secondary: p.secondary_positions,
        overall: p.overall,
        condition: p.condition,
        form: p.form,
      }));
      const { starters, bench } = buildAutoLineup(candidates, DEFAULT_TACTIC.formation);
      await admin.from("lineups").insert({
        club_id: club.id,
        formation: DEFAULT_TACTIC.formation,
        slots: starters as unknown as Json,
        bench: bench as unknown as Json,
      });

      const wageMass = squadGen.reduce((acc, p) => acc + weeklyWageFor(p.market_value), 0);
      await admin
        .from("clubs")
        .update({ wage_budget: Math.round(wageMass * 1.15) })
        .eq("id", club.id);
    }

    // 7. Calendrier (aller-retour, une journée par semaine)
    const fixtures = generateRoundRobin(rng, CLUB_COUNT);
    await insertChunked(
      admin,
      "matches",
      fixtures.map((f) => ({
        world_id: worldId,
        season_id: seasonId,
        competition_id: competition.id,
        matchday: f.matchday,
        home_club_id: clubs[f.homeIndex]!.id,
        away_club_id: clubs[f.awayIndex]!.id,
        scheduled_date: addDays(WORLD_START_DATE, 7 + (f.matchday - 1) * 7),
        status: "scheduled",
      })),
    );

    // 8. Classement initial
    await admin.from("standings").insert(
      clubs.map((c) => ({ season_id: seasonId, club_id: c.id })),
    );

    return { worldId, seasonId, clubs };
  } catch (error) {
    // Nettoyage en cas d'échec partiel.
    await admin.from("game_worlds").delete().eq("id", worldId);
    throw error;
  }
}

async function insertChunked<
  T extends
    | "players"
    | "player_attributes"
    | "player_hidden_attributes"
    | "player_contracts"
    | "matches",
>(admin: Admin, table: T, rows: TablesInsert<T>[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 200) {
    // Le client typé ne sait pas résoudre l'union conditionnelle de tables ;
    // les lignes sont correctement typées par l'appelant via TablesInsert<T>.
    const { error } = await admin.from(table).insert(rows.slice(i, i + 200) as never[]);
    if (error) throw new Error(`${table}: ${error.message}`);
  }
}

/** Nationalités utilisées par la génération — réexport pour usage serveur. */
export { NATIONALITIES };
