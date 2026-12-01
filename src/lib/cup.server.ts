// Coupe nationale à élimination directe ouverte à tous les clubs du monde :
// 4 tours pour 16 clubs (8es → finale), 5 tours pour 32 clubs (16es → finale).
// Les tours sont programmés sur des journées de championnat fixes et joués en
// même temps que la journée. En cas d'égalité, tirs au but.

import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import { mulberry32, hashSeed } from "@/engine/rng";

type Admin = typeof supabaseAdmin;

/** Journée de championnat déclenchant chaque tour, selon le nombre de tours
 * (évite les journées de coupe continentale : 3, 10, 17, 22, 28). */
const ROUND_SCHEDULES: Record<number, Record<number, number>> = {
  4: { 1: 5, 2: 12, 3: 19, 4: 26 },
  5: { 1: 5, 2: 9, 3: 13, 4: 19, 5: 26 },
};

const LABELS_FROM_FINAL = [
  "Finale",
  "Demi-finales",
  "Quarts de finale",
  "8es de finale",
  "16es de finale",
  "32es de finale",
];

/** Nombre de tours pour un nombre de participants. */
export function cupRoundCount(participants: number): number {
  return Math.max(1, Math.ceil(Math.log2(Math.max(2, participants))));
}

/** Libellés des tours (1 = premier tour) pour une coupe de `totalRounds` tours. */
export function cupRoundLabels(totalRounds: number): Record<number, string> {
  const labels: Record<number, string> = {};
  for (let round = 1; round <= totalRounds; round++) {
    labels[round] = LABELS_FROM_FINAL[totalRounds - round] ?? `Tour ${round}`;
  }
  return labels;
}

/** Libellés d'une coupe à 16 clubs (compatibilité). */
export const CUP_ROUND_LABELS = cupRoundLabels(4);

/** Nombre de tours d'une saison de coupe (tirage déjà fait ou clubs du monde). */
export async function cupSeasonRounds(
  admin: Admin,
  cupSeasonId: string,
  worldId: string,
): Promise<number> {
  const { count: firstRound } = await admin
    .from("matches")
    .select("id", { count: "exact", head: true })
    .eq("season_id", cupSeasonId)
    .eq("matchday", 1);
  if ((firstRound ?? 0) > 0) return cupRoundCount((firstRound ?? 0) * 2);
  const { count: clubs } = await admin
    .from("clubs")
    .select("id", { count: "exact", head: true })
    .eq("world_id", worldId);
  return cupRoundCount(clubs ?? 16);
}

export const CUP_NAME = "Coupe de Francie";

export interface PenaltyShootout {
  home: number;
  away: number;
}

/** Séance de tirs au but : 5 tirs chacun (~74 % de réussite) puis mort subite. */
export function simulatePenaltyShootout(rng: () => number): PenaltyShootout {
  let home = 0;
  let away = 0;
  for (let i = 0; i < 5; i++) {
    if (rng() < 0.74) home++;
    if (rng() < 0.74) away++;
  }
  while (home === away) {
    if (rng() < 0.74) home++;
    if (rng() < 0.74) away++;
  }
  return { home, away };
}

interface CupMatchRow {
  home_club_id: string;
  away_club_id: string;
  home_score: number | null;
  away_score: number | null;
  stats: unknown;
}

/** Vainqueur d'un match de coupe (score, puis tirs au but stockés dans stats). */
export function cupWinnerId(match: CupMatchRow): string | null {
  if (match.home_score == null || match.away_score == null) return null;
  if (match.home_score > match.away_score) return match.home_club_id;
  if (match.away_score > match.home_score) return match.away_club_id;
  const pens = (match.stats as { _penalties?: PenaltyShootout } | null)?._penalties;
  if (!pens) return null;
  return pens.home > pens.away ? match.home_club_id : match.away_club_id;
}

/** Retrouve (ou crée) la compétition coupe du monde et sa saison `label`. */
async function ensureCupSeason(
  admin: Admin,
  worldId: string,
  label: string,
  startedOn: string,
): Promise<{ cupSeasonId: string; competitionId: string }> {
  const { data: comps } = await admin
    .from("competitions")
    .select("id")
    .eq("world_id", worldId)
    .eq("type", "cup");

  let competitionId = comps?.[0]?.id ?? null;
  if (!competitionId) {
    const { data: country } = await admin
      .from("countries")
      .select("id")
      .eq("world_id", worldId)
      .limit(1)
      .maybeSingle();
    const { data: comp, error } = await admin
      .from("competitions")
      .insert({
        world_id: worldId,
        country_id: country?.id ?? null,
        name: CUP_NAME,
        short_name: "Coupe",
        type: "cup",
        level: 1,
      })
      .select("id")
      .single();
    if (error || !comp) throw new Error(`Coupe: ${error?.message}`);
    competitionId = comp.id;
  }

  const { data: seasons } = await admin
    .from("seasons")
    .select("id")
    .eq("competition_id", competitionId)
    .eq("label", label);
  if (seasons?.[0]) return { cupSeasonId: seasons[0].id, competitionId };

  const { data: season, error } = await admin
    .from("seasons")
    .insert({
      world_id: worldId,
      competition_id: competitionId,
      label,
      status: "in_progress",
      current_matchday: 0,
      started_on: startedOn,
    })
    .select("id")
    .single();
  if (error || !season) throw new Error(`Saison de coupe: ${error?.message}`);
  return { cupSeasonId: season.id, competitionId };
}

export interface DueCupRound {
  cupSeasonId: string;
  competitionId: string;
  round: number;
  label: string;
}

/**
 * Détermine le tour de coupe à jouer pour une journée de championnat donnée.
 * Un tour est dû si sa journée planifiée est atteinte et qu'aucun de ses matchs
 * n'a encore été joué (permet le rattrapage pour les mondes déjà avancés).
 */
export async function findDueCupRound(
  admin: Admin,
  params: {
    worldId: string;
    leagueLabel: string;
    leagueStartedOn: string;
    leagueMatchday: number;
  },
): Promise<DueCupRound | null> {
  const { cupSeasonId, competitionId } = await ensureCupSeason(
    admin,
    params.worldId,
    params.leagueLabel,
    params.leagueStartedOn,
  );

  const totalRounds = await cupSeasonRounds(admin, cupSeasonId, params.worldId);
  const schedule = ROUND_SCHEDULES[totalRounds] ?? ROUND_SCHEDULES[4]!;
  const labels = cupRoundLabels(totalRounds);
  for (let round = 1; round <= totalRounds; round++) {
    if ((schedule[round] ?? 99) > params.leagueMatchday) break;
    const { count } = await admin
      .from("matches")
      .select("id", { count: "exact", head: true })
      .eq("season_id", cupSeasonId)
      .eq("matchday", round)
      .eq("status", "played");
    if ((count ?? 0) === 0) {
      return { cupSeasonId, competitionId, round, label: labels[round]! };
    }
  }
  return null;
}

export interface CupFixtureRow {
  id: string;
  matchday: number;
  scheduled_date: string;
  home_club_id: string;
  away_club_id: string;
  home: { name: string; short_name: string } | null;
  away: { name: string; short_name: string } | null;
}

const FIXTURE_SELECT =
  "id, matchday, scheduled_date, home_club_id, away_club_id, " +
  "home:clubs!matches_home_club_id_fkey(name, short_name), " +
  "away:clubs!matches_away_club_id_fkey(name, short_name)";

/**
 * Prépare les matchs d'un tour de coupe : tirage au sort (tour 1) ou
 * qualifiés du tour précédent, puis insertion. Retourne les matchs à jouer.
 */
export async function prepareCupRound(
  admin: Admin,
  params: {
    worldId: string;
    cupSeasonId: string;
    competitionId: string;
    round: number;
    date: string;
  },
): Promise<CupFixtureRow[]> {
  const { worldId, cupSeasonId, competitionId, round, date } = params;

  const { data: existing } = await admin
    .from("matches")
    .select(FIXTURE_SELECT)
    .eq("season_id", cupSeasonId)
    .eq("matchday", round)
    .eq("status", "scheduled");
  if (existing && existing.length > 0) return existing as unknown as CupFixtureRow[];

  // Participants du tour.
  let clubIds: string[] = [];
  if (round === 1) {
    const { data: clubs } = await admin
      .from("clubs")
      .select("id")
      .eq("world_id", worldId);
    clubIds = (clubs ?? []).map((c) => c.id);
  } else {
    const { data: prevMatches } = await admin
      .from("matches")
      .select("home_club_id, away_club_id, home_score, away_score, stats")
      .eq("season_id", cupSeasonId)
      .eq("matchday", round - 1)
      .eq("status", "played")
      .order("id", { ascending: true });
    clubIds = (prevMatches ?? [])
      .map((m) => cupWinnerId(m))
      .filter((id): id is string => !!id);
  }
  if (clubIds.length < 2) return [];

  // Tirage au sort déterministe.
  const rng = mulberry32(hashSeed(`${cupSeasonId}:draw:${round}`));
  const pool = [...clubIds];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }

  const rows = [];
  for (let i = 0; i + 1 < pool.length; i += 2) {
    rows.push({
      world_id: worldId,
      season_id: cupSeasonId,
      competition_id: competitionId,
      matchday: round,
      home_club_id: pool[i]!,
      away_club_id: pool[i + 1]!,
      scheduled_date: date,
      status: "scheduled",
    });
  }
  const { error } = await admin.from("matches").insert(rows);
  if (error) throw new Error(`Tirage de coupe: ${error.message}`);

  const { data: fixtures } = await admin
    .from("matches")
    .select(FIXTURE_SELECT)
    .eq("season_id", cupSeasonId)
    .eq("matchday", round)
    .eq("status", "scheduled");
  return (fixtures ?? []) as unknown as CupFixtureRow[];
}
