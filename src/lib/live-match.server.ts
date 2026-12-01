// Match en direct : le manager suit ses matchs de la semaine minute par
// minute (championnat, puis coupe ou Ligue Continentale) et décide
// (remplacements, consignes, formation, permutations), ou laisse son adjoint
// gérer et reprend la main quand il veut.
//
// Le serveur fait autorité : la session (équipes figées au coup d'envoi +
// décisions horodatées) est stockée avec le match, et chaque avancée rejoue
// le match depuis le coup d'envoi avec la graine secrète du serveur. On ne
// peut ni revenir en arrière, ni connaître la suite à l'avance. À la fin de
// la journée, chaque match est rejoué à l'identique (matchday.server.ts).
//
// Ordre de la semaine : le match de coupe se joue après le championnat. Ses
// équipes sont figées à partir de l'état des joueurs à l'issue de ce match
// (condition, blessés, expulsés), exactement comme lors de la journée.

import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import {
  simulateMatch,
  type EngineEvent,
  type EngineTeam,
  type LiveState,
  type MatchIntervention,
  type MatchResult,
} from "@/engine/match-engine";
import type { TacticSettings } from "@/engine/positions";
import { clamp } from "@/engine/rng";
import { loadLeagueSeasons, type LeagueSeasonInfo } from "./divisions.server";
import {
  applyFixtureToContext,
  buildFixtureContext,
  fixtureEntries,
  pickFixtureTeams,
  prepareFixture,
  simulateFixture,
  type PreparedFixture,
} from "./matchday.server";
import { findDueCupRound, prepareCupRound, CUP_NAME } from "./cup.server";
import {
  findDueContinentalRound,
  prepareContinentalRound,
  CONTINENTAL_NAME,
} from "./continental.server";
import { matchSeed } from "./match-seed.server";
import { parseLiveSession, type LiveMatchKind, type LiveSession } from "./live-session";

type Admin = typeof supabaseAdmin;

/** Décision du manager (le tick et le club sont fixés par le serveur). */
export type LiveAction =
  | { kind: "substitution"; outId: string; inId: string }
  | { kind: "tactic"; tactic: Partial<TacticSettings> }
  | { kind: "swap"; playerA: string; playerB: string }
  | { kind: "mode"; mode: "auto" | "manual" };

export interface LiveClubInfo {
  id: string;
  name: string;
  shortName: string;
  color: string;
}

/** Un match de la semaine du manager. */
export interface WeekMatch {
  fixtureId: string;
  kind: LiveMatchKind;
  competition: string;
  roundLabel: string;
  opponent: string;
  home: boolean;
  status: "pending" | "live" | "finished";
  /** Score final du point de vue du manager (« 2-1 », « 1-1 (4-3 tab) »). */
  score: string | null;
}

export interface LiveMatchView {
  status: "none" | "ready" | "live" | "finished";
  /** Pourquoi aucun match n'est jouable en direct. */
  reason?: string;
  fixture?: {
    id: string;
    kind: LiveMatchKind;
    competition: string;
    roundLabel: string;
    knockout: boolean;
    date: string;
    home: LiveClubInfo;
    away: LiveClubInfo;
  };
  userClubId: string | null;
  userSide?: "home" | "away";
  /** État au dernier tick joué (avant le coup d'envoi pour « ready »). */
  state?: LiveState;
  events?: EngineEvent[];
  /** Tirs au but d'un match à élimination directe terminé à égalité. */
  penalties?: { home: number; away: number };
  /** Matchs de la semaine (championnat puis coupe). */
  week?: WeekMatch[];
  /** Prochain match de la semaine encore jouable en direct. */
  nextFixtureId?: string | null;
  /** Décisions refusées lors de la dernière avancée. */
  messages?: string[];
}

interface FixtureRow {
  id: string;
  matchday: number;
  scheduled_date: string;
  home_club_id: string;
  away_club_id: string;
  status: string;
  stats: unknown;
  home: { name: string; short_name: string; primary_color: string } | null;
  away: { name: string; short_name: string; primary_color: string } | null;
}

const FIXTURE_SELECT =
  "id, matchday, scheduled_date, home_club_id, away_club_id, status, stats, " +
  "home:clubs!matches_home_club_id_fkey(name, short_name, primary_color), " +
  "away:clubs!matches_away_club_id_fkey(name, short_name, primary_color)";

interface WeekItem {
  kind: LiveMatchKind;
  fixture: FixtureRow;
  competition: string;
  roundLabel: string;
  knockout: boolean;
  session: LiveSession | null;
}

interface Week {
  club: { id: string; world_id: string; competition_id: string };
  world: { id: string; game_date: string };
  season: LeagueSeasonInfo;
  leagueSeasons: LeagueSeasonInfo[];
  items: WeekItem[];
}

async function loadUserClub(admin: Admin, userId: string) {
  const { data: club } = await admin
    .from("clubs")
    .select("id, world_id, competition_id")
    .eq("manager_id", userId)
    .maybeSingle();
  if (!club) throw new Error("Aucun club géré.");
  return club;
}

async function loadFixture(admin: Admin, fixtureId: string): Promise<FixtureRow | null> {
  const { data } = await admin
    .from("matches")
    .select(FIXTURE_SELECT)
    .eq("id", fixtureId)
    .maybeSingle();
  return (data as unknown as FixtureRow | null) ?? null;
}

/**
 * Matchs de la semaine du manager : championnat, puis coupe ou Ligue
 * Continentale si un tour est programmé (le tirage est fait dès maintenant ;
 * la journée réutilisera ces matchs).
 */
async function loadWeek(
  admin: Admin,
  userId: string,
): Promise<Week | { none: string; clubId: string }> {
  const club = await loadUserClub(admin, userId);
  const { data: world } = await admin
    .from("game_worlds")
    .select("id, game_date, status")
    .eq("id", club.world_id)
    .single();
  if (!world) throw new Error("Monde introuvable.");
  if (world.status !== "active") return { none: "Ce monde est en pause.", clubId: club.id };

  const leagueSeasons = await loadLeagueSeasons(admin, world.id, { status: "in_progress" });
  const season = leagueSeasons.find((s) => s.competitionId === club.competition_id);
  const none = {
    none: "Aucun match de championnat à venir : la saison est terminée.",
    clubId: club.id,
  };
  if (!season) return none;
  const matchday = season.currentMatchday + 1;
  const { data: leagueRow } = await admin
    .from("matches")
    .select(FIXTURE_SELECT)
    .eq("season_id", season.seasonId)
    .eq("matchday", matchday)
    .eq("status", "scheduled")
    .or(`home_club_id.eq.${club.id},away_club_id.eq.${club.id}`)
    .maybeSingle();
  const league = leagueRow as unknown as FixtureRow | null;
  if (!league) return none;

  const items: WeekItem[] = [
    {
      kind: "league",
      fixture: league,
      competition: season.name,
      roundLabel: `Journée ${matchday}`,
      knockout: false,
      session: parseLiveSession(league.stats),
    },
  ];
  const mine = (f: { home_club_id: string; away_club_id: string }) =>
    f.home_club_id === club.id || f.away_club_id === club.id;
  const params = {
    worldId: world.id,
    leagueLabel: season.label,
    leagueStartedOn: season.startedOn ?? world.game_date,
    leagueMatchday: matchday,
  };

  const dueCup = await findDueCupRound(admin, params);
  if (dueCup) {
    const fixtures = await prepareCupRound(admin, {
      worldId: world.id,
      cupSeasonId: dueCup.cupSeasonId,
      competitionId: dueCup.competitionId,
      round: dueCup.round,
      date: world.game_date,
    });
    const cupFixture = fixtures.find(mine);
    const row = cupFixture ? await loadFixture(admin, cupFixture.id) : null;
    if (row && row.status === "scheduled") {
      items.push({
        kind: "cup",
        fixture: row,
        competition: CUP_NAME,
        roundLabel: dueCup.label,
        knockout: true,
        session: parseLiveSession(row.stats),
      });
    }
  }

  const dueContinental = await findDueContinentalRound(admin, params);
  if (dueContinental) {
    const fixtures = await prepareContinentalRound(admin, {
      worldId: world.id,
      seasonId: dueContinental.seasonId,
      competitionId: dueContinental.competitionId,
      round: dueContinental.round,
      date: world.game_date,
    });
    const contFixture = fixtures.find(mine);
    const row = contFixture ? await loadFixture(admin, contFixture.id) : null;
    if (row && row.status === "scheduled") {
      items.push({
        kind: "continental",
        fixture: row,
        competition: CONTINENTAL_NAME,
        roundLabel: dueContinental.label,
        knockout: dueContinental.round >= 4,
        session: parseLiveSession(row.stats),
      });
    }
  }

  return { club, world, season, leagueSeasons, items };
}

function clubInfo(id: string, row: FixtureRow["home"]): LiveClubInfo {
  return {
    id,
    name: row?.name ?? "?",
    shortName: row?.short_name ?? "?",
    color: row?.primary_color ?? "#888888",
  };
}

function baseView(
  fixture: FixtureRow,
  info: { kind: LiveMatchKind; competition: string; roundLabel: string; knockout: boolean },
  userClubId: string,
): Omit<LiveMatchView, "status"> {
  return {
    fixture: {
      id: fixture.id,
      kind: info.kind,
      competition: info.competition,
      roundLabel: info.roundLabel,
      knockout: info.knockout,
      date: fixture.scheduled_date,
      home: clubInfo(fixture.home_club_id, fixture.home),
      away: clubInfo(fixture.away_club_id, fixture.away),
    },
    userClubId,
    userSide: fixture.home_club_id === userClubId ? "home" : "away",
  };
}

/** Rejoue la session jusqu'au tick demandé, avec d'éventuelles nouvelles décisions. */
function replay(
  fixtureId: string,
  session: LiveSession,
  stopAfterTick: number,
  extra: MatchIntervention[] = [],
): MatchResult {
  return simulateMatch(session.home, session.away, matchSeed(fixtureId), {
    knockout: session.knockout,
    interventions: [...session.interventions, ...extra],
    manualClubIds: session.mode === "manual" ? [session.userClubId] : [],
    stopAfterTick,
  });
}

function viewFromResult(
  base: Omit<LiveMatchView, "status">,
  result: MatchResult,
  messages: string[] = [],
): LiveMatchView {
  const view: LiveMatchView = {
    ...base,
    status: result.live.finished ? "finished" : "live",
    state: result.live,
    events: result.events,
    messages,
  };
  if (result.penalties) view.penalties = result.penalties;
  return view;
}

async function saveSession(admin: Admin, fixture: FixtureRow, session: LiveSession) {
  const stats = (fixture.stats as Record<string, unknown> | null) ?? {};
  const { error } = await admin
    .from("matches")
    .update({ stats: { ...stats, _live: session } as unknown as Json })
    .eq("id", fixture.id)
    .eq("status", "scheduled");
  if (error) throw new Error(`Match en direct: ${error.message}`);
}

/**
 * Équipes figées au coup d'envoi, comme la journée les alignerait. Pour un
 * match de coupe, les matchs de championnat des deux clubs sont d'abord joués
 * en mémoire (le direct du manager compris) : condition, blessés et expulsés
 * sont ceux de la journée.
 */
async function teamsForFixture(admin: Admin, week: Week, item: WeekItem): Promise<PreparedFixture> {
  const { fixture } = item;
  const clubIds = [fixture.home_club_id, fixture.away_club_id];
  const leagueDate = week.items[0]!.fixture.scheduled_date;

  let leagueFixtures: FixtureRow[] = [];
  if (item.kind !== "league") {
    const ids = clubIds.join(",");
    const { data } = await admin
      .from("matches")
      .select(FIXTURE_SELECT)
      .in(
        "season_id",
        week.leagueSeasons.map((s) => s.seasonId),
      )
      .eq("matchday", week.season.currentMatchday + 1)
      .eq("status", "scheduled")
      .or(`home_club_id.in.(${ids}),away_club_id.in.(${ids})`);
    leagueFixtures = (data as unknown as FixtureRow[] | null) ?? [];
  }
  const involved = [
    ...new Set([...clubIds, ...leagueFixtures.flatMap((f) => [f.home_club_id, f.away_club_id])]),
  ];
  const { ctx } = await buildFixtureContext(admin, {
    worldId: week.world.id,
    gameDate: week.world.game_date,
    matchDate: leagueDate,
    leagueSeasonId: week.season.seasonId,
    lastMatchday: week.season.currentMatchday,
    userClubId: week.club.id,
    rngSeed: `live:${fixture.id}`,
    onlyClubIds: involved,
  });
  for (const league of leagueFixtures) {
    const session = parseLiveSession(league.stats);
    if (session) ctx.liveSessions.set(league.id, session);
    const { prepared, live } = pickFixtureTeams(league, ctx);
    const entries = fixtureEntries(league, ctx);
    const result = simulateFixture(league, prepared, live, false);
    applyFixtureToContext(ctx, league, result, entries);
  }
  const prepared = prepareFixture(fixture, ctx);

  // Bonus de motivation des conférences de presse (comme pour la journée).
  const { data: press } = await admin
    .from("press_interviews")
    .select("motivation_boost")
    .eq("club_id", week.club.id)
    .eq("boost_match_id", fixture.id);
  const boost = clamp(
    (press ?? []).reduce((total, row) => total + row.motivation_boost, 0),
    0,
    5,
  );
  const userTeam: EngineTeam =
    fixture.home_club_id === week.club.id ? prepared.homeTeam : prepared.awayTeam;
  userTeam.motivationBoost = boost;
  return prepared;
}

function weekSummary(week: Week): WeekMatch[] {
  return week.items.map((item) => {
    const home = item.fixture.home_club_id === week.club.id;
    const opponent = (home ? item.fixture.away : item.fixture.home)?.name ?? "?";
    let status: WeekMatch["status"] = "pending";
    let score: string | null = null;
    if (item.session) {
      status = item.session.finished ? "finished" : "live";
      if (item.session.finished) {
        const r = replay(item.fixture.id, item.session, item.session.committedTick);
        const mine = home ? r.homeScore : r.awayScore;
        const theirs = home ? r.awayScore : r.homeScore;
        const pens = r.penalties
          ? ` (${home ? r.penalties.home : r.penalties.away}-${home ? r.penalties.away : r.penalties.home} tab)`
          : "";
        score = `${mine}-${theirs}${pens}`;
      }
    }
    return {
      fixtureId: item.fixture.id,
      kind: item.kind,
      competition: item.competition,
      roundLabel: item.roundLabel,
      opponent,
      home,
      status,
      score,
    };
  });
}

/** Un match de coupe ne se joue qu'une fois celui de championnat terminé. */
function playable(week: Week, item: WeekItem): boolean {
  return item.kind === "league" || week.items[0]!.session?.finished === true;
}

export async function getLiveMatch(
  admin: Admin,
  userId: string,
  fixtureId: string | null = null,
): Promise<LiveMatchView> {
  const week = await loadWeek(admin, userId);
  if ("none" in week) return { status: "none", userClubId: week.clubId, reason: week.none };

  // Match affiché : celui demandé s'il est jouable, sinon le premier non terminé.
  const requested = week.items.find((i) => i.fixture.id === fixtureId && playable(week, i));
  const current =
    requested ??
    week.items.find((i) => !i.session?.finished && playable(week, i)) ??
    week.items[week.items.length - 1]!;
  const index = week.items.indexOf(current);
  const next = week.items.slice(index + 1).find((i) => !i.session?.finished)?.fixture.id ?? null;
  const extras = { week: weekSummary(week), nextFixtureId: next };
  const base = baseView(current.fixture, current, week.club.id);

  if (current.session) {
    const result = replay(current.fixture.id, current.session, current.session.committedTick);
    return { ...viewFromResult(base, result), ...extras };
  }
  // Avant le coup d'envoi : compositions probables (sans démarrer le direct).
  const prepared = await teamsForFixture(admin, week, current);
  const preview = simulateMatch(prepared.homeTeam, prepared.awayTeam, "preview", {
    stopAfterTick: 0,
  });
  return { ...base, ...extras, status: "ready", state: preview.live, events: [] };
}

export async function startLiveMatch(
  admin: Admin,
  userId: string,
  params: { fixtureId: string; mode: "auto" | "manual" },
): Promise<LiveMatchView> {
  const week = await loadWeek(admin, userId);
  if ("none" in week) throw new Error(week.none);
  const item = week.items.find((i) => i.fixture.id === params.fixtureId);
  if (!item) throw new Error("Ce match ne se joue pas cette semaine.");
  if (!playable(week, item)) {
    throw new Error(
      "Jouez d'abord votre match de championnat (ou laissez l'adjoint le jouer) : la coupe se dispute après.",
    );
  }
  const base = baseView(item.fixture, item, week.club.id);
  if (item.session) {
    return viewFromResult(base, replay(item.fixture.id, item.session, item.session.committedTick));
  }

  const prepared = await teamsForFixture(admin, week, item);
  const session: LiveSession = {
    version: 1,
    kind: item.kind,
    knockout: item.knockout,
    competition: item.competition,
    roundLabel: item.roundLabel,
    mode: params.mode,
    userClubId: week.club.id,
    committedTick: 0,
    finished: false,
    interventions: [],
    home: prepared.homeTeam,
    away: prepared.awayTeam,
    homeSel: prepared.homeSel,
    awaySel: prepared.awaySel,
    homeStrength: prepared.homeStrength,
    awayStrength: prepared.awayStrength,
    startedAt: new Date().toISOString(),
  };
  await saveSession(admin, item.fixture, session);
  return viewFromResult(base, replay(item.fixture.id, session, 0));
}

/**
 * Fait avancer le direct de `ticks` minutes. Les décisions envoyées
 * s'appliquent à la minute qui suit la dernière minute jouée.
 */
export async function advanceLiveMatch(
  admin: Admin,
  userId: string,
  params: { fixtureId: string; ticks: number; actions: LiveAction[] },
): Promise<LiveMatchView> {
  const club = await loadUserClub(admin, userId);
  const fixture = await loadFixture(admin, params.fixtureId);
  if (
    !fixture ||
    fixture.status !== "scheduled" ||
    (fixture.home_club_id !== club.id && fixture.away_club_id !== club.id)
  ) {
    throw new Error("Aucun match en direct.");
  }
  const session = parseLiveSession(fixture.stats);
  if (!session) throw new Error("Le direct n'a pas commencé.");
  const base = baseView(fixture, session, club.id);
  if (session.finished) {
    return viewFromResult(base, replay(fixture.id, session, session.committedTick));
  }

  const previous = session.committedTick;
  const newInterventions: MatchIntervention[] = params.actions.map(
    (action) =>
      ({ ...action, tick: previous + 1, clubId: session.userClubId }) as MatchIntervention,
  );
  const target = previous + clamp(Math.round(params.ticks), 1, 120);
  const result = replay(fixture.id, session, target, newInterventions);

  // Les décisions refusées (joueur déjà sorti, plus de changement...) ne
  // sont pas conservées.
  const refused = result.rejected.filter((r) => r.intervention.tick > previous);
  const refusedSet = new Set(refused.map((r) => r.intervention));
  session.interventions = [...session.interventions, ...newInterventions].filter(
    (iv) => !refusedSet.has(iv),
  );
  session.committedTick = result.live.tick;
  session.finished = result.live.finished;
  await saveSession(admin, fixture, session);
  return viewFromResult(
    base,
    result,
    refused.map((r) => r.reason),
  );
}
