// Divisions : création des championnats (clubs, effectifs, contrats, stades,
// compositions) et de leurs saisons (classement, calendrier). Utilisé à la
// création d'un monde et pour ajouter la deuxième division à un monde existant.

import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json, TablesInsert } from "@/integrations/supabase/types";
import { randInt, type RNG } from "@/engine/rng";
import { generateClubNames } from "@/engine/names";
import { generateSquad, type GeneratedPlayer } from "@/engine/player-generator";
import { initialPopularity } from "@/engine/popularity";
import { buildAutoLineup, chooseBestFormation } from "@/engine/lineup";
import { generateRoundRobin } from "@/engine/schedule";
import { DEFAULT_TACTIC } from "@/engine/positions";
import { marketWage } from "@/engine/contracts";

type Admin = typeof supabaseAdmin;

export interface DivisionSpec {
  level: number;
  name: string;
  shortName: string;
  /** Réputations tirées pour les clubs de la division. */
  reputation: [number, number];
}

export const DIVISIONS: readonly DivisionSpec[] = [
  { level: 1, name: "Championnat Élite", shortName: "Élite", reputation: [50, 85] },
  { level: 2, name: "Championnat National", shortName: "National", reputation: [28, 56] },
];

export const CLUBS_PER_DIVISION = 16;
/** Clubs promus et relégués entre les deux divisions chaque saison. */
export const PROMOTION_SPOTS = 3;

/**
 * Objectif du conseil selon le rang de force du club dans sa division
 * (1 = plus fort).
 */
export function objectiveFor(level: number, strengthRank: number): string {
  if (level >= 2) {
    if (strengthRank <= 3) return "promotion";
    if (strengthRank <= 8) return "top_half";
    return "avoid_relegation";
  }
  if (strengthRank <= 2) return "title";
  if (strengthRank <= 7) return "top_half";
  return "avoid_relegation";
}

/** Objectif atteint selon le classement final dans la division. */
export function objectiveMet(objective: string, rank: number): boolean {
  if (objective === "title") return rank === 1;
  if (objective === "promotion") return rank <= PROMOTION_SPOTS;
  if (objective === "top_half") return rank <= 8;
  return rank <= CLUBS_PER_DIVISION - PROMOTION_SPOTS; // ne pas finir dans les 3 derniers
}

export const OBJECTIVE_LABELS: Record<string, string> = {
  title: "jouer le titre",
  promotion: "monter en Élite",
  top_half: "finir dans la première moitié",
  avoid_relegation: "éviter les trois dernières places",
};

export interface CreatedClub {
  id: string;
  name: string;
  short_name: string;
  primary_color: string;
  secondary_color: string;
  reputation: number;
  division: number;
}

export interface LeagueSeasonInfo {
  seasonId: string;
  competitionId: string;
  level: number;
  name: string;
  label: string;
  currentMatchday: number;
  startedOn: string | null;
}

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

/** Fin de contrat au 30 juin, `years` saisons à partir de la saison en cours. */
export function contractEndDate(fromDate: string, years: number): string {
  const year = Number(fromDate.slice(0, 4));
  const month = Number(fromDate.slice(5, 7));
  const seasonEndYear = month >= 7 ? year + 1 : year;
  return `${seasonEndYear + Math.max(1, years) - 1}-06-30`;
}

/** Saisons de championnat du monde (toutes divisions), triées par niveau. */
export async function loadLeagueSeasons(
  admin: Admin,
  worldId: string,
  filter: { status?: string; label?: string } = {},
): Promise<LeagueSeasonInfo[]> {
  let query = admin
    .from("seasons")
    .select(
      "id, label, current_matchday, started_on, competition:competitions!inner(id, type, level, name)",
    )
    .eq("world_id", worldId)
    .eq("competition.type", "league");
  if (filter.status) query = query.eq("status", filter.status);
  if (filter.label) query = query.eq("label", filter.label);
  const { data } = await query;
  return (data ?? [])
    .map((s) => {
      const competition = s.competition as { id: string; level: number; name: string };
      return {
        seasonId: s.id,
        competitionId: competition.id,
        level: competition.level,
        name: competition.name,
        label: s.label,
        currentMatchday: s.current_matchday,
        startedOn: s.started_on,
      };
    })
    .sort((a, b) => a.level - b.level);
}

async function insertChunked<
  T extends
    "players" | "player_attributes" | "player_hidden_attributes" | "player_contracts" | "matches",
>(admin: Admin, table: T, rows: TablesInsert<T>[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 200) {
    // Le client typé ne sait pas résoudre l'union conditionnelle de tables ;
    // les lignes sont correctement typées par l'appelant via TablesInsert<T>.
    const { error } = await admin.from(table).insert(rows.slice(i, i + 200) as never[]);
    if (error) throw new Error(`${table}: ${error.message}`);
  }
}

/**
 * Crée une division complète sans saison : compétition, clubs, stades,
 * tactiques, effectifs de 22 joueurs, contrats, compositions et budgets.
 */
export async function createDivisionClubs(
  admin: Admin,
  params: {
    worldId: string;
    countryId: string | null;
    spec: DivisionSpec;
    startDate: string;
    rng: RNG;
  },
): Promise<{ competitionId: string; clubs: CreatedClub[] }> {
  const { worldId, countryId, spec, startDate, rng } = params;

  const { data: competition, error: compErr } = await admin
    .from("competitions")
    .insert({
      world_id: worldId,
      country_id: countryId,
      name: spec.name,
      short_name: spec.shortName,
      type: "league",
      level: spec.level,
    })
    .select("id")
    .single();
  if (compErr || !competition) throw new Error(`Compétition: ${compErr?.message}`);

  // Noms uniques dans le monde (une division peut s'ajouter à un monde existant).
  const { data: existingClubs } = await admin
    .from("clubs")
    .select("name, short_name")
    .eq("world_id", worldId);
  const clubNames = generateClubNames(rng, CLUBS_PER_DIVISION, {
    names: (existingClubs ?? []).map((c) => c.name),
    shortNames: (existingClubs ?? []).map((c) => c.short_name),
  });
  const [low, high] = spec.reputation;
  const reputations = clubNames.map(() => randInt(rng, low, high)).sort((a, b) => b - a);
  const clubRows = clubNames.map((c, i) => {
    const reputation = reputations[i]!;
    return {
      world_id: worldId,
      competition_id: competition.id,
      name: c.name,
      short_name: c.shortName,
      slug: `${c.slug}-${spec.level}-${i}`,
      primary_color: c.primaryColor,
      secondary_color: c.secondaryColor,
      reputation,
      supporters: Math.round(reputation * reputation * (6 + rng() * 8)),
      balance: reputation * 120_000,
      transfer_budget: reputation * 60_000,
      wage_budget: 0, // recalculé après les contrats
      ai_profile: rng() < 0.4 ? "buyer" : rng() < 0.6 ? "seller" : "balanced",
      board_objective: objectiveFor(spec.level, i + 1),
    };
  });
  const { data: clubs, error: clubsErr } = await admin
    .from("clubs")
    .insert(clubRows)
    .select("id, name, short_name, primary_color, secondary_color, reputation");
  if (clubsErr || !clubs || clubs.length !== clubRows.length) {
    throw new Error(`Clubs: ${clubsErr?.message}`);
  }

  await admin.from("stadiums").insert(
    clubs.map((c) => ({
      club_id: c.id,
      name: `Stade ${c.short_name}`,
      capacity: 6_000 + Math.round((c.reputation / 100) * 30_000),
      quality: randInt(rng, 40, 60 + Math.round(c.reputation / 3)),
      ticket_price: 10 + Math.round(c.reputation / 4),
    })),
  );

  // Effectifs de 22 joueurs, attributs, contrats.
  const allPlayers: TablesInsert<"players">[] = [];
  const generated: GeneratedPlayer[] = [];
  for (const club of clubs) {
    const quality = 45 + Math.round(club.reputation * 0.4);
    for (const p of generateSquad(rng, quality, startDate)) {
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
      start_date: startDate,
      end_date: contractEndDate(startDate, randInt(rng, 1, 5)),
      weekly_wage: marketWage(p.market_value),
      squad_status: i % 22 < 11 ? "starter" : i % 22 < 18 ? "rotation" : "reserve",
    })),
  );

  // Formation adaptée à l'effectif, composition et budget salarial.
  const squadSize = generated.length / clubs.length;
  const lineupRows: TablesInsert<"lineups">[] = [];
  const tacticRows: TablesInsert<"tactics">[] = [];
  for (let c = 0; c < clubs.length; c++) {
    const club = clubs[c]!;
    const squadGen = generated.slice(c * squadSize, (c + 1) * squadSize);
    const squadIds = insertedPlayers.slice(c * squadSize, (c + 1) * squadSize);
    const candidates = squadGen.map((p, i) => ({
      playerId: squadIds[i]!.id,
      primary: p.primary_position,
      secondary: p.secondary_positions,
      overall: p.overall,
      condition: p.condition,
      form: p.form,
    }));
    const formation = chooseBestFormation(candidates);
    const { starters, bench } = buildAutoLineup(candidates, formation);
    lineupRows.push({
      club_id: club.id,
      formation,
      slots: starters as unknown as Json,
      bench: bench as unknown as Json,
    });
    tacticRows.push({ club_id: club.id, ...DEFAULT_TACTIC, formation });
    const wageMass = squadGen.reduce((acc, p) => acc + marketWage(p.market_value), 0);
    await admin
      .from("clubs")
      .update({ wage_budget: Math.round(wageMass * 1.15) })
      .eq("id", club.id);
  }
  await admin.from("lineups").insert(lineupRows);
  await admin.from("tactics").insert(tacticRows);

  return {
    competitionId: competition.id,
    clubs: clubs.map((c) => ({ ...c, division: spec.level })),
  };
}

/** Saison de championnat : classement vierge et calendrier aller-retour. */
export async function createLeagueSeason(
  admin: Admin,
  params: {
    worldId: string;
    competitionId: string;
    label: string;
    startDate: string;
    clubIds: string[];
    rng: RNG;
  },
): Promise<string> {
  const { worldId, competitionId, label, startDate, clubIds, rng } = params;
  const { data: season, error } = await admin
    .from("seasons")
    .insert({
      world_id: worldId,
      competition_id: competitionId,
      label,
      status: "in_progress",
      current_matchday: 0,
      started_on: startDate,
    })
    .select("id")
    .single();
  if (error || !season) throw new Error(`Saison: ${error?.message}`);

  await admin
    .from("standings")
    .insert(clubIds.map((id) => ({ season_id: season.id, club_id: id })));

  const fixtures = generateRoundRobin(rng, clubIds.length);
  await insertChunked(
    admin,
    "matches",
    fixtures.map((f) => ({
      world_id: worldId,
      season_id: season.id,
      competition_id: competitionId,
      matchday: f.matchday,
      home_club_id: clubIds[f.homeIndex]!,
      away_club_id: clubIds[f.awayIndex]!,
      scheduled_date: addDays(startDate, 7 + (f.matchday - 1) * 7),
      status: "scheduled",
    })),
  );
  return season.id;
}

export { slugify };
