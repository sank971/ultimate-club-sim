// Coupe continentale type "Ligue des Champions" : 8 clubs qualifiés (top 8 de
// la saison précédente ; top 8 de réputation en saison 1), répartis en 2
// groupes de 4. Trois journées de groupe (round-robin simple), puis
// demi-finales (1er A vs 2e B) et finale. Les tours sont joués sur des
// journées de championnat fixes (3, 10, 17, 22, 28).

import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import { mulberry32, hashSeed } from "@/engine/rng";
import type { CupFixtureRow } from "./cup.server";

type Admin = typeof supabaseAdmin;

export const CONTINENTAL_NAME = "Ligue Continentale";

export const CONTINENTAL_ROUND_LABELS: Record<number, string> = {
  1: "Groupes — J1",
  2: "Groupes — J2",
  3: "Groupes — J3",
  4: "Demi-finales",
  5: "Finale",
};

/** Journée de championnat déclenchant chaque tour. */
const ROUND_SCHEDULE: Record<number, number> = { 1: 3, 2: 10, 3: 17, 4: 22, 5: 28 };

const FIXTURE_SELECT =
  "id, matchday, scheduled_date, home_club_id, away_club_id, " +
  "home:clubs!matches_home_club_id_fkey(name, short_name), " +
  "away:clubs!matches_away_club_id_fkey(name, short_name)";

/** Retrouve (ou crée) la compétition continentale et sa saison `label`. */
async function ensureContinentalSeason(
  admin: Admin,
  worldId: string,
  label: string,
  startedOn: string,
): Promise<{ seasonId: string; competitionId: string }> {
  const { data: comps } = await admin
    .from("competitions")
    .select("id")
    .eq("world_id", worldId)
    .eq("type", "continental");

  let competitionId = comps?.[0]?.id ?? null;
  if (!competitionId) {
    const { data: comp, error } = await admin
      .from("competitions")
      .insert({
        world_id: worldId,
        country_id: null,
        name: CONTINENTAL_NAME,
        short_name: "LC",
        type: "continental",
        level: 0,
      })
      .select("id")
      .single();
    if (error || !comp) throw new Error(`Continentale: ${error?.message}`);
    competitionId = comp.id;
  }

  const { data: seasons } = await admin
    .from("seasons")
    .select("id")
    .eq("competition_id", competitionId)
    .eq("label", label);
  if (seasons?.[0]) return { seasonId: seasons[0].id, competitionId };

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
  if (error || !season) throw new Error(`Saison continentale: ${error?.message}`);
  return { seasonId: season.id, competitionId };
}

/**
 * Garantit l'affectation des 8 qualifiés aux groupes A et B.
 * Qualifiés : top 8 du classement final de la saison précédente ; à défaut
 * (première saison du monde), top 8 par réputation. Répartition serpentine :
 * rangs 1/4/5/8 en groupe A, rangs 2/3/6/7 en groupe B.
 */
async function ensureGroups(
  admin: Admin,
  params: { worldId: string; seasonId: string; leagueLabel: string },
): Promise<Map<string, "A" | "B">> {
  const { worldId, seasonId, leagueLabel } = params;
  const { data: existing } = await admin
    .from("season_groups")
    .select("club_id, group_label")
    .eq("season_id", seasonId);
  if (existing && existing.length > 0) {
    return new Map(existing.map((g) => [g.club_id, g.group_label as "A" | "B"]));
  }

  // Saison de championnat précédente (label N-1).
  const prevStartYear = Number(leagueLabel.slice(0, 4)) - 1;
  const prevLabel = `${prevStartYear}/${String((prevStartYear + 1) % 100).padStart(2, "0")}`;
  // Seule l'Élite (niveau 1) qualifie pour la coupe continentale.
  const { data: prevSeasons } = await admin
    .from("seasons")
    .select("id, competition:competitions!inner(type, level)")
    .eq("world_id", worldId)
    .eq("label", prevLabel)
    .eq("competition.type", "league")
    .eq("competition.level", 1);

  let ranked: string[] = [];
  if (prevSeasons?.[0]) {
    const { data: standings } = await admin
      .from("standings")
      .select("club_id")
      .eq("season_id", prevSeasons[0].id)
      .order("points", { ascending: false })
      .order("goals_for", { ascending: false });
    ranked = (standings ?? []).map((s) => s.club_id);
  }
  if (ranked.length < 8) {
    const { data: clubs } = await admin
      .from("clubs")
      .select("id, competition:competitions!inner(level)")
      .eq("world_id", worldId)
      .eq("competition.level", 1)
      .order("reputation", { ascending: false });
    ranked = (clubs ?? []).map((c) => c.id);
  }

  const seeds = ranked.slice(0, 8);
  if (seeds.length < 8) throw new Error("Pas assez de clubs pour la coupe continentale.");

  // Brassage déterministe des têtes de série pour varier les groupes.
  const rng = mulberry32(hashSeed(`${seasonId}:seeds`));
  const pool = [...seeds];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }

  const rows = pool.map((clubId, i) => ({
    season_id: seasonId,
    club_id: clubId,
    // Serpentin : indices 0,3,4,7 -> A ; 1,2,5,6 -> B.
    group_label: i % 4 === 0 || i % 4 === 3 ? "A" : "B",
  }));
  const { error } = await admin.from("season_groups").insert(rows);
  if (error) throw new Error(`Groupes continentaux: ${error.message}`);
  return new Map(rows.map((g) => [g.club_id, g.group_label as "A" | "B"]));
}

export interface DueContinentalRound {
  seasonId: string;
  competitionId: string;
  round: number;
  label: string;
}

/** Tour continental dû pour une journée de championnat donnée. */
export async function findDueContinentalRound(
  admin: Admin,
  params: {
    worldId: string;
    leagueLabel: string;
    leagueStartedOn: string;
    leagueMatchday: number;
  },
): Promise<DueContinentalRound | null> {
  const { seasonId, competitionId } = await ensureContinentalSeason(
    admin,
    params.worldId,
    params.leagueLabel,
    params.leagueStartedOn,
  );
  await ensureGroups(admin, {
    worldId: params.worldId,
    seasonId,
    leagueLabel: params.leagueLabel,
  });

  for (let round = 1; round <= 5; round++) {
    if (ROUND_SCHEDULE[round]! > params.leagueMatchday) break;
    const { count } = await admin
      .from("matches")
      .select("id", { count: "exact", head: true })
      .eq("season_id", seasonId)
      .eq("matchday", round)
      .eq("status", "played");
    if ((count ?? 0) === 0) {
      return {
        seasonId,
        competitionId,
        round,
        label: CONTINENTAL_ROUND_LABELS[round]!,
      };
    }
  }
  return null;
}

interface GroupMatchRow {
  home_club_id: string;
  away_club_id: string;
  home_score: number | null;
  away_score: number | null;
}

export interface GroupStandingRow {
  clubId: string;
  played: number;
  points: number;
  goalsFor: number;
  goalsAgainst: number;
}

/** Classement d'un groupe à partir des matchs de groupe joués. */
export function computeGroupStandings(
  groupClubIds: string[],
  matches: GroupMatchRow[],
): GroupStandingRow[] {
  const table = new Map<string, GroupStandingRow>(
    groupClubIds.map((id) => [
      id,
      { clubId: id, played: 0, points: 0, goalsFor: 0, goalsAgainst: 0 },
    ]),
  );
  for (const m of matches) {
    if (m.home_score == null || m.away_score == null) continue;
    const home = table.get(m.home_club_id);
    const away = table.get(m.away_club_id);
    if (!home || !away) continue;
    home.played++;
    away.played++;
    home.goalsFor += m.home_score;
    home.goalsAgainst += m.away_score;
    away.goalsFor += m.away_score;
    away.goalsAgainst += m.home_score;
    if (m.home_score > m.away_score) home.points += 3;
    else if (m.home_score < m.away_score) away.points += 3;
    else {
      home.points++;
      away.points++;
    }
  }
  return [...table.values()].sort(
    (a, b) =>
      b.points - a.points ||
      b.goalsFor - b.goalsAgainst - (a.goalsFor - a.goalsAgainst) ||
      b.goalsFor - a.goalsFor,
  );
}

/**
 * Prépare les matchs d'un tour continental : round-robin de groupe (tours 1-3),
 * demi-finales croisées (tour 4) et finale (tour 5).
 */
export async function prepareContinentalRound(
  admin: Admin,
  params: {
    worldId: string;
    seasonId: string;
    competitionId: string;
    round: number;
    date: string;
  },
): Promise<CupFixtureRow[]> {
  const { worldId, seasonId, competitionId, round, date } = params;

  const { data: existing } = await admin
    .from("matches")
    .select(FIXTURE_SELECT)
    .eq("season_id", seasonId)
    .eq("matchday", round)
    .eq("status", "scheduled");
  if (existing && existing.length > 0) return existing as unknown as CupFixtureRow[];

  const { data: groupRows } = await admin
    .from("season_groups")
    .select("club_id, group_label")
    .eq("season_id", seasonId);
  const groups = new Map((groupRows ?? []).map((g) => [g.club_id, g.group_label]));
  const groupA = (groupRows ?? []).filter((g) => g.group_label === "A").map((g) => g.club_id);
  const groupB = (groupRows ?? []).filter((g) => g.group_label === "B").map((g) => g.club_id);

  const rows: {
    world_id: string;
    season_id: string;
    competition_id: string;
    matchday: number;
    home_club_id: string;
    away_club_id: string;
    scheduled_date: string;
    status: string;
  }[] = [];

  if (round >= 1 && round <= 3) {
    // Round-robin : chaque paire se rencontre une fois sur les 3 journées.
    const PAIRINGS: [number, number][][] = [
      [
        [0, 1],
        [2, 3],
      ],
      [
        [2, 0],
        [3, 1],
      ],
      [
        [0, 3],
        [1, 2],
      ],
    ];
    for (const group of [groupA, groupB]) {
      for (const [h, a] of PAIRINGS[round - 1]!) {
        rows.push({
          world_id: worldId,
          season_id: seasonId,
          competition_id: competitionId,
          matchday: round,
          home_club_id: group[h]!,
          away_club_id: group[a]!,
          scheduled_date: date,
          status: "scheduled",
        });
      }
    }
  } else if (round === 4) {
    const { data: groupMatches } = await admin
      .from("matches")
      .select("home_club_id, away_club_id, home_score, away_score")
      .eq("season_id", seasonId)
      .lte("matchday", 3)
      .eq("status", "played");
    const gm = (groupMatches ?? []) as GroupMatchRow[];
    const standA = computeGroupStandings(groupA, gm);
    const standB = computeGroupStandings(groupB, gm);
    if (standA.length < 2 || standB.length < 2) return [];
    // 1er A reçoit 2e B ; 1er B reçoit 2e A.
    rows.push(
      {
        world_id: worldId,
        season_id: seasonId,
        competition_id: competitionId,
        matchday: 4,
        home_club_id: standA[0]!.clubId,
        away_club_id: standB[1]!.clubId,
        scheduled_date: date,
        status: "scheduled",
      },
      {
        world_id: worldId,
        season_id: seasonId,
        competition_id: competitionId,
        matchday: 4,
        home_club_id: standB[0]!.clubId,
        away_club_id: standA[1]!.clubId,
        scheduled_date: date,
        status: "scheduled",
      },
    );
  } else {
    // Finale : vainqueurs des demi-finales (ordre d'insertion stable).
    const { data: semis } = await admin
      .from("matches")
      .select("home_club_id, away_club_id, home_score, away_score, stats")
      .eq("season_id", seasonId)
      .eq("matchday", 4)
      .eq("status", "played")
      .order("id", { ascending: true });
    const winners = (semis ?? [])
      .map((m) => {
        if (m.home_score == null || m.away_score == null) return null;
        if (m.home_score > m.away_score) return m.home_club_id;
        if (m.away_score > m.home_score) return m.away_club_id;
        const pens = (m.stats as { _penalties?: { home: number; away: number } } | null)
          ?._penalties;
        return pens ? (pens.home > pens.away ? m.home_club_id : m.away_club_id) : null;
      })
      .filter((id): id is string => !!id);
    if (winners.length < 2) return [];
    rows.push({
      world_id: worldId,
      season_id: seasonId,
      competition_id: competitionId,
      matchday: 5,
      home_club_id: winners[0]!,
      away_club_id: winners[1]!,
      scheduled_date: date,
      status: "scheduled",
    });
  }

  if (rows.length > 0) {
    const { error } = await admin.from("matches").insert(rows);
    if (error) throw new Error(`Tirage continental: ${error.message}`);
  }

  const { data: fixtures } = await admin
    .from("matches")
    .select(FIXTURE_SELECT)
    .eq("season_id", seasonId)
    .eq("matchday", round)
    .eq("status", "scheduled");
  return (fixtures ?? []) as unknown as CupFixtureRow[];
}

/** Groupe d'un club pour une saison continentale donnée. */
export function groupOf(groups: Map<string, string>, clubId: string): string | null {
  return groups.get(clubId) ?? null;
}
