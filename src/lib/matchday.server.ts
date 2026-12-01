// Simulation d'une journée : les deux divisions, plus un tour de coupe ou de
// coupe continentale éventuel. Construit les équipes à partir des compositions
// et tactiques stockées, lance le moteur déterministe et persiste résultats,
// événements, statistiques, blessures et classements. Quand les championnats
// sont terminés, déclenche le passage à la saison suivante.

import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json, Tables, TablesInsert } from "@/integrations/supabase/types";
import {
  simulateMatch,
  type EnginePlayer,
  type EngineTeam,
  type MatchResult,
} from "@/engine/match-engine";
import type { GeneratedPlayerAttributes } from "@/engine/player-generator";
import {
  DEFAULT_TACTIC,
  FORMATIONS,
  type PositionCode,
  type TacticSettings,
} from "@/engine/positions";
import {
  buildAutoLineup,
  chooseBestFormation,
  repairLineup,
  type LineupCandidate,
  type LineupSlotAssignment,
} from "@/engine/lineup";
import { aiMatchTactic } from "@/engine/ai-manager";
import { matchFatigueLoad, postMatchForm, postMatchMorale } from "@/engine/fitness";
import { drawInjury } from "@/engine/injuries";
import { clamp, mulberry32, hashSeed } from "@/engine/rng";
import { matchPopularityDelta } from "@/engine/popularity";
import { processMatchdayFinances, type ClubFinanceDelta } from "./finances.server";
import { processWeeklyShirtSales, type ClubShirtSales } from "./popularity.server";
import { generateIncomingOffers } from "./transfers.server";
import { applyWeeklyTraining, type TrainingEffectsSummary } from "./training.server";
import { processAcademyWeekly } from "./academy.server";
import { applyWeeklyRecovery } from "./fitness.server";
import { loadSuspendedPlayers } from "./discipline.server";
import {
  describeInjury,
  injuryInsertRow,
  injuryRiskAt,
  loadWorldInjuries,
  unavailableAt,
} from "./injuries.server";
import { upsertPlayerFields } from "./players.server";
import { runAiTransferMarket } from "./ai-transfers.server";
import { listExpiringContracts } from "./contracts.server";
import { loadLeagueSeasons } from "./divisions.server";
import { fetchAllRows } from "./pagination.server";
import { findDueCupRound, prepareCupRound, cupWinnerId, type CupFixtureRow } from "./cup.server";
import {
  findDueContinentalRound,
  prepareContinentalRound,
  CONTINENTAL_NAME,
} from "./continental.server";
import { rolloverSeason, type RolloverSummary } from "./season.server";
import { matchSeed } from "./match-seed.server";
import {
  liveReplayOptions,
  parseLiveSession,
  type LiveSession,
  type SelectionLite,
} from "./live-session";

type Admin = typeof supabaseAdmin;
type PlayerRow = Tables<"players">;
type TacticRow = Tables<"tactics">;

export interface MatchResultSummary {
  matchId: string;
  matchday: number;
  homeClubId: string;
  awayClubId: string;
  homeName: string;
  awayName: string;
  homeShort: string;
  awayShort: string;
  homeScore: number;
  awayScore: number;
  homeXg: number;
  awayXg: number;
  homeStrength: number;
  awayStrength: number;
  standoutPlayers: Array<{
    name: string;
    clubId: string;
    rating: number;
    goals: number;
    assists: number;
  }>;
  penalties?: { home: number; away: number } | undefined;
  winnerClubId?: string | undefined;
}

/** Niveau du onze : overall pondéré par la condition et la forme. */
function lineupStrength(players: EnginePlayer[]): number {
  if (players.length === 0) return 0;
  return (
    players.reduce((total, player) => {
      const fitness = player.condition * 0.006 + player.form * 0.004;
      return total + player.overall * (0.72 + fitness * 0.28);
    }, 0) / 11
  );
}

function buildManagedMatchCommentary(
  result: MatchResultSummary,
  managedClubId: string,
): { title: string; body: string } {
  const isHome = result.homeClubId === managedClubId;
  const clubName = isHome ? result.homeName : result.awayName;
  const opponent = isHome ? result.awayName : result.homeName;
  const goalsFor = isHome ? result.homeScore : result.awayScore;
  const goalsAgainst = isHome ? result.awayScore : result.homeScore;
  const xgFor = isHome ? result.homeXg : result.awayXg;
  const xgAgainst = isHome ? result.awayXg : result.homeXg;
  const homeExpectedStrength = result.homeStrength + 1.5;
  const strengthGap = homeExpectedStrength - result.awayStrength;
  const favorite =
    Math.abs(strengthGap) < 2 ? null : strengthGap > 0 ? result.homeName : result.awayName;

  const outcome =
    goalsFor > goalsAgainst
      ? `${clubName} s'impose ${goalsFor}-${goalsAgainst}`
      : goalsFor < goalsAgainst
        ? `${clubName} s'incline ${goalsFor}-${goalsAgainst}`
        : `${clubName} concède le nul ${goalsFor}-${goalsAgainst}`;
  const goalGap = Math.abs(goalsFor - goalsAgainst);
  const xgGap = xgFor - xgAgainst;
  const difficulty =
    goalsFor === goalsAgainst
      ? Math.abs(xgGap) < 0.6
        ? "Une rencontre très équilibrée, indécise jusqu'au bout."
        : xgGap > 0
          ? "Un nul frustrant au regard des occasions créées."
          : "Un point obtenu malgré les occasions les plus dangereuses de l'adversaire."
      : goalsFor > goalsAgainst
        ? goalGap >= 3 || xgGap >= 1.4
          ? "Une victoire maîtrisée, construite avec une nette domination dans les occasions."
          : goalGap === 1 && xgGap < 0.35
            ? "Une victoire difficile, arrachée dans un match qui aurait pu basculer."
            : "Un succès disputé, mais globalement mérité."
        : goalGap >= 3 || xgGap <= -1.4
          ? "Une défaite logique après un match largement dominé par l'adversaire."
          : goalGap === 1 && xgGap > -0.35
            ? "Une courte défaite au terme d'un match serré et longtemps indécis."
            : "Une défaite dans une rencontre compliquée, malgré plusieurs opportunités.";
  const favoriteComment = favorite
    ? favorite === clubName
      ? `${clubName} était considéré comme favori avant le coup d'envoi.`
      : `${opponent} partait favori sur le papier : le résultat ${goalsFor >= goalsAgainst ? "constitue donc une belle performance" : "respecte la hiérarchie annoncée"}.`
    : "Aucun favori net ne se détachait avant le coup d'envoi.";
  const standoutComment = result.standoutPlayers.length
    ? `Joueurs phares : ${result.standoutPlayers
        .map((player) => {
          const contributions = [
            player.goals > 0 ? `${player.goals} but${player.goals > 1 ? "s" : ""}` : "",
            player.assists > 0
              ? `${player.assists} passe${player.assists > 1 ? "s" : ""} décisive${player.assists > 1 ? "s" : ""}`
              : "",
          ].filter(Boolean);
          return `${player.name} (${player.rating.toFixed(1).replace(".", ",")}${contributions.length ? `, ${contributions.join(" et ")}` : ""})`;
        })
        .join(" ; ")}.`
    : "Aucun joueur n'est véritablement sorti du lot.";

  return {
    title: `Après-match — ${clubName} ${goalsFor}-${goalsAgainst} ${opponent}`,
    body: `${outcome}. ${difficulty}\n\n${favoriteComment}\n${standoutComment}\nOccasions (xG) : ${xgFor.toFixed(2).replace(".", ",")} à ${xgAgainst.toFixed(2).replace(".", ",")}.`,
  };
}

export interface MatchdaySummary {
  kind: "matchday";
  matchday: number;
  worldDate: string;
  seasonComplete: boolean;
  /** Division du club géré. */
  division: string;
  /** Résultats de la division du club géré. */
  results: MatchResultSummary[];
  /** Résultats des autres divisions. */
  otherDivisions: Array<{ name: string; level: number; results: MatchResultSummary[] }>;
  userResult: MatchResultSummary | null;
  cupRoundLabel: string | null;
  cupResults: MatchResultSummary[];
  userCupResult: { summary: MatchResultSummary; qualified: boolean } | null;
  continentalRoundLabel: string | null;
  continentalResults: MatchResultSummary[];
  userContinentalResult: {
    summary: MatchResultSummary;
    outcome: "qualified" | "eliminated" | "group";
  } | null;
  userFinances: ClubFinanceDelta | null;
  incomingOffers: number;
  /** Transferts conclus entre clubs IA cette semaine. */
  aiTransfers: number;
  /** Blessures du club géré cette semaine (libellés). */
  injuries: string[];
  training: TrainingEffectsSummary;
  academyIntake: string[];
  shirtSales: ClubShirtSales | null;
}

export type PlayMatchdayResult = MatchdaySummary | RolloverSummary;

function toTacticSettings(row: TacticRow | null): TacticSettings {
  if (!row) return DEFAULT_TACTIC;
  return {
    formation: row.formation,
    mentality: row.mentality as TacticSettings["mentality"],
    pressing: row.pressing as TacticSettings["pressing"],
    tempo: row.tempo as TacticSettings["tempo"],
    width: row.width as TacticSettings["width"],
    defensive_line: row.defensive_line as TacticSettings["defensive_line"],
    build_up: row.build_up as TacticSettings["build_up"],
    passing_style: row.passing_style as TacticSettings["passing_style"],
    counter_attack: row.counter_attack,
  };
}

interface SquadEntry {
  row: PlayerRow;
  attrs: GeneratedPlayerAttributes;
  injuryResistance: number;
  /** Multiplicateur de risque de blessure (joueur infiltré encore fragile). */
  injuryRisk: number;
}

interface TeamSelection {
  clubId: string;
  managed: boolean;
  formation: string;
  tactic: TacticSettings;
  starters: LineupSlotAssignment[];
  bench: string[];
  players: EnginePlayer[];
  benchPlayers: EnginePlayer[];
}

function toEnginePlayer(entry: SquadEntry, slot: PositionCode): EnginePlayer {
  return {
    playerId: entry.row.id,
    name: `${entry.row.first_name} ${entry.row.last_name}`,
    slot,
    primary: entry.row.primary_position as PositionCode,
    secondary: (entry.row.secondary_positions ?? []) as PositionCode[],
    overall: entry.row.overall,
    condition: entry.row.condition,
    form: entry.row.form,
    morale: entry.row.morale,
    fatigue: entry.row.fatigue,
    injuryRisk: entry.injuryRisk,
    attrs: entry.attrs,
  };
}

/**
 * Onze et remplaçants d'un club pour le match. Club géré : la composition
 * enregistrée est conservée et seuls les postes vacants (blessé, suspendu,
 * vendu) sont comblés. Club IA : formation la mieux adaptée à l'effectif.
 */
function selectTeam(clubId: string, ctx: FixtureContext): TeamSelection {
  const squad = ctx.squadByClub.get(clubId) ?? [];
  const candidates: LineupCandidate[] = squad.map((s) => ({
    playerId: s.row.id,
    primary: s.row.primary_position as PositionCode,
    secondary: (s.row.secondary_positions ?? []) as PositionCode[],
    overall: s.row.overall,
    condition: s.row.condition,
    form: s.row.form,
    suspended: ctx.suspended.has(s.row.id),
  }));
  const managed = ctx.managedClubIds.has(clubId);
  const tactic = toTacticSettings(ctx.tacticByClub.get(clubId) ?? null);
  let formation = FORMATIONS[tactic.formation] ? tactic.formation : DEFAULT_TACTIC.formation;

  let selection: { starters: LineupSlotAssignment[]; bench: string[] };
  if (managed) {
    const lineup = ctx.lineupByClub.get(clubId);
    const stored = Array.isArray(lineup?.slots)
      ? (lineup.slots as unknown as LineupSlotAssignment[])
      : null;
    const storedBench = Array.isArray(lineup?.bench)
      ? lineup.bench.filter((id): id is string => typeof id === "string")
      : null;
    selection = repairLineup(candidates, formation, stored, storedBench);
  } else {
    formation = chooseBestFormation(candidates.filter((c) => !c.suspended));
    selection = buildAutoLineup(candidates, formation);
  }

  const byId = new Map(squad.map((s) => [s.row.id, s]));
  const players = selection.starters.flatMap((slot) => {
    const entry = byId.get(slot.playerId);
    return entry ? [toEnginePlayer(entry, slot.slotPos)] : [];
  });
  const benchPlayers = selection.bench.flatMap((id) => {
    const entry = byId.get(id);
    return entry ? [toEnginePlayer(entry, entry.row.primary_position as PositionCode)] : [];
  });
  return {
    clubId,
    managed,
    formation,
    tactic: { ...tactic, formation },
    starters: selection.starters,
    bench: selection.bench,
    players,
    benchPlayers,
  };
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function ageAt(birthDate: string, refDate: string): number {
  const birth = new Date(`${birthDate}T00:00:00Z`);
  const ref = new Date(`${refDate}T00:00:00Z`);
  let age = ref.getUTCFullYear() - birth.getUTCFullYear();
  const beforeBirthday =
    ref.getUTCMonth() < birth.getUTCMonth() ||
    (ref.getUTCMonth() === birth.getUTCMonth() && ref.getUTCDate() < birth.getUTCDate());
  if (beforeBirthday) age -= 1;
  return age;
}

/** Données pré-chargées partagées par tous les matchs de la journée. */
export interface FixtureContext {
  squadByClub: Map<string, SquadEntry[]>;
  tacticByClub: Map<string, TacticRow>;
  lineupByClub: Map<string, Tables<"lineups">>;
  /** Clubs dirigés par un manager humain (les autres sont gérés par l'IA). */
  managedClubIds: Set<string>;
  /** Joueurs suspendus pour cette journée. */
  suspended: Set<string>;
  /** Joueurs entrés en jeu cette semaine, toutes compétitions confondues. */
  played: Set<string>;
  /** Dernière composition utilisée par chaque club IA (aperçu adverse). */
  aiSelections: Map<string, SelectionLite>;
  /** Matchs joués en direct par le manager (rejoués à l'identique). */
  liveSessions: Map<string, LiveSession>;
  /** Joueurs modifiés par les matchs, écrits en une fois en fin de journée. */
  dirty: Map<string, PlayerRow>;
  /** Blessures survenues, insérées en une fois en fin de journée. */
  newInjuries: TablesInsert<"player_injuries">[];
  /** Blessés du club géré (libellés pour la notification). */
  userInjuries: string[];
  userClubId: string;
  fitnessRng: () => number;
}

interface FixtureLike {
  id: string;
  matchday: number;
  scheduled_date: string;
  home_club_id: string;
  away_club_id: string;
  home: { name: string; short_name: string } | null;
  away: { name: string; short_name: string } | null;
}

export interface PreparedFixture {
  homeTeam: EngineTeam;
  awayTeam: EngineTeam;
  homeSel: SelectionLite;
  awaySel: SelectionLite;
  homeStrength: number;
  awayStrength: number;
}

function liteSelection(sel: TeamSelection, tactic: TacticSettings): SelectionLite {
  return {
    clubId: sel.clubId,
    managed: sel.managed,
    formation: sel.formation,
    tactic,
    starters: sel.starters,
    bench: sel.bench,
  };
}

/** Onze, remplaçants et plan de jeu des deux équipes d'un match. */
export function prepareFixture(
  fixture: { home_club_id: string; away_club_id: string },
  ctx: FixtureContext,
): PreparedFixture {
  const homeSel = selectTeam(fixture.home_club_id, ctx);
  const awaySel = selectTeam(fixture.away_club_id, ctx);
  if (homeSel.players.length < 7 || awaySel.players.length < 7) {
    throw new Error("Effectif insuffisant pour aligner une équipe lors de cette journée.");
  }
  const homeStrength = lineupStrength(homeSel.players);
  const awayStrength = lineupStrength(awaySel.players);

  // Les clubs IA adaptent leur plan de jeu au rapport de force du jour.
  const homeTactic = homeSel.managed
    ? homeSel.tactic
    : aiMatchTactic(homeSel.formation, homeStrength, awayStrength, true);
  const awayTactic = awaySel.managed
    ? awaySel.tactic
    : aiMatchTactic(awaySel.formation, awayStrength, homeStrength, false);

  return {
    homeTeam: {
      clubId: fixture.home_club_id,
      tactic: homeTactic,
      players: homeSel.players,
      bench: homeSel.benchPlayers,
      home: true,
    },
    awayTeam: {
      clubId: fixture.away_club_id,
      tactic: awayTactic,
      players: awaySel.players,
      bench: awaySel.benchPlayers,
      home: false,
    },
    homeSel: liteSelection(homeSel, homeTactic),
    awaySel: liteSelection(awaySel, awayTactic),
    homeStrength,
    awayStrength,
  };
}

/** Une session en direct n'est rejouable que si tous ses joueurs sont encore là. */
export function liveSessionUsable(session: LiveSession, ctx: FixtureContext): boolean {
  for (const team of [session.home, session.away]) {
    const squad = new Set((ctx.squadByClub.get(team.clubId) ?? []).map((e) => e.row.id));
    const all = [...team.players, ...(team.bench ?? [])];
    if (all.some((p) => !squad.has(p.playerId))) return false;
  }
  return true;
}

/**
 * Équipes d'un match : celles figées par le direct du manager si elles sont
 * encore valables, sinon la sélection du jour.
 */
export function pickFixtureTeams(
  fixture: { id: string; home_club_id: string; away_club_id: string },
  ctx: FixtureContext,
): { prepared: PreparedFixture; live: LiveSession | null } {
  const session = ctx.liveSessions.get(fixture.id) ?? null;
  const live = session && liveSessionUsable(session, ctx) ? session : null;
  const prepared: PreparedFixture = live
    ? {
        homeTeam: live.home,
        awayTeam: live.away,
        homeSel: live.homeSel,
        awaySel: live.awaySel,
        homeStrength: live.homeStrength,
        awayStrength: live.awayStrength,
      }
    : prepareFixture(fixture, ctx);
  return { prepared, live };
}

/** Joueurs des deux clubs, indexés avant toute éviction (blessure, expulsion). */
export function fixtureEntries(
  fixture: { home_club_id: string; away_club_id: string },
  ctx: FixtureContext,
): Map<string, SquadEntry> {
  const entries = new Map<string, SquadEntry>();
  for (const clubId of [fixture.home_club_id, fixture.away_club_id]) {
    for (const entry of ctx.squadByClub.get(clubId) ?? []) entries.set(entry.row.id, entry);
  }
  return entries;
}

/** Simulation d'un match avec la graine secrète du serveur (et le direct éventuel). */
export function simulateFixture(
  fixture: { id: string },
  prepared: PreparedFixture,
  live: LiveSession | null,
  knockout: boolean,
): MatchResult {
  return simulateMatch(prepared.homeTeam, prepared.awayTeam, matchSeed(fixture.id), {
    knockout,
    ...(live ? liveReplayOptions(live) : {}),
  });
}

/**
 * Effets d'un match sur l'état en mémoire des joueurs : blessés et expulsés
 * indisponibles pour la suite de la semaine, condition de fin de match,
 * fatigue, forme, moral et popularité. Un second match dans la même semaine
 * (coupe, continentale) part de cet état.
 */
export function applyFixtureToContext(
  ctx: FixtureContext,
  fixture: { home_club_id: string },
  result: MatchResult,
  entries: Map<string, SquadEntry>,
): void {
  const unavailable = new Set<string>();
  for (const e of result.events) {
    if (e.playerId && (e.type === "red_card" || e.type === "injury")) unavailable.add(e.playerId);
  }
  if (unavailable.size > 0) {
    for (const [clubId, squad] of ctx.squadByClub) {
      const available = squad.filter((entry) => !unavailable.has(entry.row.id));
      if (available.length !== squad.length) ctx.squadByClub.set(clubId, available);
    }
  }

  const penalties = result.penalties;
  const outcomeOf = (clubId: string): "win" | "draw" | "loss" => {
    const isHome = clubId === fixture.home_club_id;
    const goalsFor = isHome ? result.homeScore : result.awayScore;
    const goalsAgainst = isHome ? result.awayScore : result.homeScore;
    if (goalsFor === goalsAgainst) {
      if (!penalties) return "draw";
      const wonShootout = isHome
        ? penalties.home > penalties.away
        : penalties.away > penalties.home;
      return wonShootout ? "win" : "loss";
    }
    return goalsFor > goalsAgainst ? "win" : "loss";
  };
  for (const [playerId, s] of Object.entries(result.stats)) {
    const entry = entries.get(playerId);
    if (!entry) continue;
    const row = entry.row;
    row.condition = clamp(Math.round(s.endCondition), 1, 100);
    row.fatigue = clamp(row.fatigue + matchFatigueLoad(s.minutes), 0, 100);
    row.form = postMatchForm(row.form, s.rating);
    row.morale = postMatchMorale(row.morale, outcomeOf(s.clubId), s.rating);
    // Popularité : les grosses notes et les buts font vendre des maillots.
    row.popularity = clamp(row.popularity + matchPopularityDelta(s), 1, 99);
    ctx.played.add(playerId);
    ctx.dirty.set(playerId, row);
  }
}

/**
 * Simule et persiste un match (championnat ou coupe). Pour la coupe
 * (`knockout`), une égalité est départagée aux tirs au but et le classement
 * n'est pas touché.
 */
async function playFixture(
  admin: Admin,
  fixture: FixtureLike,
  ctx: FixtureContext,
  opts: { knockout: boolean; leagueSeasonId: string | null },
): Promise<MatchResultSummary> {
  const homeName = fixture.home ?? { name: "?", short_name: "?" };
  const awayName = fixture.away ?? { name: "?", short_name: "?" };

  // Match joué en direct : mêmes équipes et mêmes décisions que le direct.
  const { prepared, live } = pickFixtureTeams(fixture, ctx);
  const { homeTeam, awayTeam, homeStrength, awayStrength } = prepared;
  for (const sel of [prepared.homeSel, prepared.awaySel]) {
    if (!sel.managed && !ctx.aiSelections.has(sel.clubId)) ctx.aiSelections.set(sel.clubId, sel);
  }

  let pressRows: Array<
    Pick<
      Tables<"press_interviews">,
      | "id"
      | "phase"
      | "prediction"
      | "prediction_correct"
      | "motivation_boost"
      | "boost_match_id"
    >
  > = [];
  if (
    fixture.home_club_id === ctx.userClubId ||
    fixture.away_club_id === ctx.userClubId
  ) {
    const { data, error } = await admin
      .from("press_interviews")
      .select("id, phase, prediction, prediction_correct, motivation_boost, boost_match_id")
      .eq("club_id", ctx.userClubId)
      .or(`match_id.eq.${fixture.id},boost_match_id.eq.${fixture.id}`);
    if (error) throw new Error(`Préparation des effets presse: ${error.message}`);
    pressRows = data ?? [];
    const motivationBoost = clamp(
      pressRows
        .filter((row) => row.boost_match_id === fixture.id)
        .reduce((total, row) => total + row.motivation_boost, 0),
      0,
      5,
    );
    if (live) {
      // Le direct a figé le bonus de presse au coup d'envoi.
    } else if (fixture.home_club_id === ctx.userClubId) {
      homeTeam.motivationBoost = motivationBoost;
    } else {
      awayTeam.motivationBoost = motivationBoost;
    }
  }

  // Entrées de l'effectif des deux clubs, indexées avant toute éviction
  // (blessure, expulsion) pour pouvoir mettre à jour chaque joueur utilisé.
  const entries = fixtureEntries(fixture, ctx);

  // Graine secrète côté serveur (le moteur est public et déterministe).
  const result = simulateFixture(fixture, prepared, live, opts.knockout);

  // Tirs au but en cas d'égalité en coupe (tireurs et gardiens du moteur).
  const penalties = result.penalties;
  const statsPayload: Record<string, unknown> = { ...result.stats };
  if (penalties) {
    statsPayload["_penalties"] = penalties;
    result.events.push({
      minute: 120,
      type: "goal",
      clubId: penalties.home > penalties.away ? fixture.home_club_id : fixture.away_club_id,
      playerId: null,
      secondaryPlayerId: null,
      detail: `Tirs au but : ${penalties.home} - ${penalties.away}`,
    });
  }

  // Blessures : type et gravité selon le joueur (âge, résistance, fatigue,
  // condition) et les circonstances (choc ou lésion musculaire). Un joueur
  // infiltré qui se blesse rechute plus gravement.
  for (const e of result.events) {
    if (e.type !== "injury" || !e.playerId) continue;
    const entry = entries.get(e.playerId);
    if (!entry) continue;
    const s = result.stats[e.playerId];
    const drawn = drawInjury(
      ctx.fitnessRng,
      e.cause === "contact" ? "contact" : "muscle",
      {
        age: ageAt(entry.row.birth_date, fixture.scheduled_date),
        injuryResistance: entry.injuryResistance,
        fatigue: entry.row.fatigue,
        condition: s?.endCondition ?? entry.row.condition,
      },
      entry.injuryRisk > 1,
    );
    e.detail = `${e.detail ?? "Blessure"} — ${describeInjury(drawn)}`;
    ctx.newInjuries.push(injuryInsertRow(e.playerId, drawn, fixture.scheduled_date));
    if (s?.clubId === ctx.userClubId) {
      ctx.userInjuries.push(
        `${entry.row.first_name} ${entry.row.last_name} : ${describeInjury(drawn)}`,
      );
    }
  }

  const { error: matchErr } = await admin
    .from("matches")
    .update({
      status: "played",
      home_score: result.homeScore,
      away_score: result.awayScore,
      home_xg: result.homeXg,
      away_xg: result.awayXg,
      possession_home: result.possessionHome,
      stats: statsPayload as unknown as Json,
      played_at: fixture.scheduled_date,
    })
    .eq("id", fixture.id);
  if (matchErr) throw new Error(`Match: ${matchErr.message}`);

  if (result.events.length > 0) {
    const { error: evErr } = await admin.from("match_events").insert(
      result.events.map((e) => ({
        match_id: fixture.id,
        minute: e.minute,
        type: e.type,
        club_id: e.clubId,
        player_id: e.playerId,
        secondary_player_id: e.secondaryPlayerId,
        detail: e.detail,
      })),
    );
    if (evErr) throw new Error(`Événements: ${evErr.message}`);
  }

  // Statistiques de tous les joueurs entrés en jeu (titulaires et remplaçants).
  const { error: mpErr } = await admin.from("match_players").insert(
    Object.entries(result.stats).map(([playerId, s]) => ({
      match_id: fixture.id,
      player_id: playerId,
      club_id: s.clubId,
      is_starter: s.started,
      position: s.slot,
      minutes: s.minutes,
      goals: s.goals,
      assists: s.assists,
      shots: s.shots,
      shots_on_target: s.shotsOnTarget,
      key_passes: s.keyPasses,
      tackles: s.tackles,
      saves: s.saves,
      rating: s.rating,
    })),
  );
  if (mpErr) throw new Error(`Stats joueurs: ${mpErr.message}`);

  // Blessés et expulsés indisponibles, état des joueurs pour la suite de la semaine.
  applyFixtureToContext(ctx, fixture, result, entries);

  if (!opts.knockout && opts.leagueSeasonId) {
    await applyResultToStandings(
      admin,
      opts.leagueSeasonId,
      fixture.home_club_id,
      fixture.away_club_id,
      result.homeScore,
      result.awayScore,
    );
  }

  const summary: MatchResultSummary = {
    matchId: fixture.id,
    matchday: fixture.matchday,
    homeClubId: fixture.home_club_id,
    awayClubId: fixture.away_club_id,
    homeName: homeName.name,
    awayName: awayName.name,
    homeShort: homeName.short_name,
    awayShort: awayName.short_name,
    homeScore: result.homeScore,
    awayScore: result.awayScore,
    homeXg: result.homeXg,
    awayXg: result.awayXg,
    homeStrength,
    awayStrength,
    standoutPlayers: Object.entries(result.stats)
      .map(([playerId, s]) => {
        const row = entries.get(playerId)?.row;
        return {
          name: row ? `${row.first_name} ${row.last_name}` : "?",
          clubId: s.clubId,
          rating: s.rating,
          goals: s.goals,
          assists: s.assists,
        };
      })
      .sort((a, b) => b.rating - a.rating || b.goals - a.goals || b.assists - a.assists)
      .slice(0, 2),
    penalties,
  };
  if (opts.knockout) {
    summary.winnerClubId =
      cupWinnerId({
        home_club_id: fixture.home_club_id,
        away_club_id: fixture.away_club_id,
        home_score: result.homeScore,
        away_score: result.awayScore,
        stats: statsPayload,
      }) ?? undefined;
  }

  const forecast = pressRows.find(
    (row) =>
      row.phase === "pre_match" &&
      row.prediction != null &&
      row.prediction_correct == null,
  );
  if (forecast) {
    const isHome = fixture.home_club_id === ctx.userClubId;
    const goalsFor = isHome ? result.homeScore : result.awayScore;
    const goalsAgainst = isHome ? result.awayScore : result.homeScore;
    let outcome: "victory" | "draw" | "defeat";
    if (goalsFor !== goalsAgainst) {
      outcome = goalsFor > goalsAgainst ? "victory" : "defeat";
    } else if (penalties && penalties.home !== penalties.away) {
      const wonShootout = isHome
        ? penalties.home > penalties.away
        : penalties.away > penalties.home;
      outcome = wonShootout ? "victory" : "defeat";
    } else {
      outcome = "draw";
    }

    const predictionCorrect = forecast.prediction === outcome;
    const reputationDelta = predictionCorrect ? 2 : -1;
    const { data: club, error: clubError } = await admin
      .from("clubs")
      .select("manager_reputation")
      .eq("id", ctx.userClubId)
      .single();
    if (clubError || !club) {
      throw new Error(`Réputation du manager: ${clubError?.message ?? "club introuvable"}`);
    }
    const newReputation = clamp(club.manager_reputation + reputationDelta, 0, 100);
    const appliedDelta = newReputation - club.manager_reputation;
    const { error: reputationError } = await admin
      .from("clubs")
      .update({ manager_reputation: newReputation })
      .eq("id", ctx.userClubId);
    if (reputationError) throw new Error(`Pronostic: ${reputationError.message}`);

    const { error: forecastError } = await admin
      .from("press_interviews")
      .update({ prediction_correct: predictionCorrect, reputation_delta: appliedDelta })
      .eq("id", forecast.id)
      .is("prediction_correct", null);
    if (forecastError) {
      const { error: rollbackError } = await admin
        .from("clubs")
        .update({ manager_reputation: club.manager_reputation })
        .eq("id", ctx.userClubId);
      if (rollbackError) {
        throw new Error(
          `Pronostic non enregistré (${forecastError.message}) et réputation non restaurée (${rollbackError.message}).`,
        );
      }
      throw new Error(`Enregistrement du pronostic impossible: ${forecastError.message}`);
    }
  }
  return summary;
}

/**
 * Charge tout ce qu'il faut pour jouer des matchs : effectifs disponibles
 * (blessés exclus, joueurs infiltrés fragiles), suspensions, tactiques et
 * compositions. `onlyClubIds` limite le chargement (match en direct).
 */
export async function buildFixtureContext(
  admin: Admin,
  params: {
    worldId: string;
    gameDate: string;
    /** Date du match : référence des retours de blessure. */
    matchDate: string;
    leagueSeasonId: string;
    lastMatchday: number;
    userClubId: string;
    rngSeed: string;
    onlyClubIds?: string[];
  },
) {
  const { worldId, gameDate, matchDate } = params;
  let clubQuery = admin.from("clubs").select("id, manager_id").eq("world_id", worldId);
  if (params.onlyClubIds) clubQuery = clubQuery.in("id", params.onlyClubIds);
  const { data: clubRows } = await clubQuery;
  const clubIds = (clubRows ?? []).map((c) => c.id);

  const [{ data: tactics }, { data: lineups }, playerRows, injuries, suspended] = await Promise.all(
    [
      admin.from("tactics").select("*").in("club_id", clubIds),
      admin.from("lineups").select("*").in("club_id", clubIds),
      fetchAllRows((from, to) =>
        admin
          .from("players")
          .select(
            "*, attrs:player_attributes(*), hidden:player_hidden_attributes(injury_resistance)",
          )
          .eq("world_id", worldId)
          .in("club_id", clubIds)
          .order("id")
          .range(from, to),
      ),
      loadWorldInjuries(admin, worldId, gameDate),
      // Rouges du tour précédent et accumulation de cartons jaunes.
      loadSuspendedPlayers(admin, {
        worldId,
        leagueSeasonId: params.leagueSeasonId,
        lastMatchday: params.lastMatchday,
        gameDate,
      }),
    ],
  );

  const unavailable = unavailableAt(injuries, matchDate);
  const fragile = injuryRiskAt(injuries, matchDate);
  const attrByPlayer = new Map<string, GeneratedPlayerAttributes>();
  const injuryResistanceById = new Map<string, number>();
  const squadByClub = new Map<string, SquadEntry[]>();
  for (const raw of playerRows) {
    const { attrs: attrsRaw, hidden: hiddenRaw, ...row } = raw;
    const attrsRow = (Array.isArray(attrsRaw) ? attrsRaw[0] : attrsRaw) as
      (GeneratedPlayerAttributes & { player_id: string }) | null | undefined;
    const hidden = (Array.isArray(hiddenRaw) ? hiddenRaw[0] : hiddenRaw) as
      { injury_resistance: number } | null | undefined;
    if (!attrsRow || !row.club_id) continue;
    const { player_id: _playerId, ...attrs } = attrsRow;
    attrByPlayer.set(row.id, attrs as GeneratedPlayerAttributes);
    injuryResistanceById.set(row.id, hidden?.injury_resistance ?? 50);
    if (unavailable.has(row.id)) continue;
    const list = squadByClub.get(row.club_id) ?? [];
    list.push({
      row: row as PlayerRow,
      attrs: attrs as GeneratedPlayerAttributes,
      injuryResistance: hidden?.injury_resistance ?? 50,
      injuryRisk: fragile.get(row.id) ?? 1,
    });
    squadByClub.set(row.club_id, list);
  }

  const ctx: FixtureContext = {
    squadByClub,
    tacticByClub: new Map((tactics ?? []).map((t) => [t.club_id, t])),
    lineupByClub: new Map((lineups ?? []).map((l) => [l.club_id, l])),
    managedClubIds: new Set((clubRows ?? []).filter((c) => c.manager_id !== null).map((c) => c.id)),
    suspended,
    played: new Set<string>(),
    aiSelections: new Map(),
    dirty: new Map(),
    newInjuries: [],
    userInjuries: [],
    liveSessions: new Map(),
    userClubId: params.userClubId,
    fitnessRng: mulberry32(hashSeed(params.rngSeed)),
  };
  return { ctx, clubIds, attrByPlayer, injuryResistanceById, injuries };
}

/** Sessions de direct des matchs de coupe (tirés avant la journée par le direct). */
async function registerLiveSessions(
  admin: Admin,
  ctx: FixtureContext,
  fixtures: Array<{ id: string }>,
): Promise<void> {
  if (fixtures.length === 0) return;
  const { data } = await admin
    .from("matches")
    .select("id, stats")
    .in(
      "id",
      fixtures.map((f) => f.id),
    );
  for (const row of data ?? []) {
    const session = parseLiveSession(row.stats);
    if (session) ctx.liveSessions.set(row.id, session);
  }
}

export async function simulateNextMatchday(
  admin: Admin,
  userId: string,
): Promise<PlayMatchdayResult> {
  // 1. Club de l'utilisateur, monde et saisons de championnat (toutes divisions).
  const { data: userClub } = await admin
    .from("clubs")
    .select("id, name, short_name, reputation, world_id, competition_id")
    .eq("manager_id", userId)
    .maybeSingle();
  if (!userClub) throw new Error("Aucun club géré.");

  const { data: world } = await admin
    .from("game_worlds")
    .select("id, game_date, status")
    .eq("id", userClub.world_id)
    .single();
  if (!world) throw new Error("Monde introuvable.");
  if (world.status !== "active") throw new Error("Ce monde est en pause ou terminé.");

  const leagueSeasons = await loadLeagueSeasons(admin, world.id, { status: "in_progress" });
  if (leagueSeasons.length === 0) throw new Error("Aucune saison en cours.");
  const userSeason =
    leagueSeasons.find((s) => s.competitionId === userClub.competition_id) ?? leagueSeasons[0]!;
  const matchday = userSeason.currentMatchday + 1;

  // 2. Matchs de championnat de la journée, dans chaque division.
  const { data: fixtureRows } = await admin
    .from("matches")
    .select(
      "*, home:clubs!matches_home_club_id_fkey(name, short_name), away:clubs!matches_away_club_id_fkey(name, short_name)",
    )
    .in(
      "season_id",
      leagueSeasons.map((s) => s.seasonId),
    )
    .in("matchday", [...new Set(leagueSeasons.map((s) => s.currentMatchday + 1))])
    .eq("status", "scheduled");
  const fixturesBySeason = new Map<string, FixtureLike[]>();
  for (const f of fixtureRows ?? []) {
    const season = leagueSeasons.find((s) => s.seasonId === f.season_id);
    if (!season || f.matchday !== season.currentMatchday + 1) continue;
    const list = fixturesBySeason.get(season.seasonId) ?? [];
    list.push(f as FixtureLike);
    fixturesBySeason.set(season.seasonId, list);
  }
  const allFixtures = [...fixturesBySeason.values()].flat();
  if (allFixtures.length === 0) {
    // Championnats terminés : on passe à la saison suivante.
    return rolloverSeason(admin, userId);
  }
  // Date des matchs de championnat : référence des disponibilités.
  const matchDate = allFixtures[0]!.scheduled_date;

  // 3. Données de tous les clubs du monde (lectures groupées et paginées).
  const { ctx, clubIds, attrByPlayer, injuryResistanceById, injuries } = await buildFixtureContext(
    admin,
    {
      worldId: world.id,
      gameDate: world.game_date,
      matchDate,
      leagueSeasonId: userSeason.seasonId,
      lastMatchday: userSeason.currentMatchday,
      userClubId: userClub.id,
      rngSeed: `${userSeason.seasonId}:${matchday}:fitness`,
    },
  );
  // Match déjà joué en direct par le manager : rejoué à l'identique.
  for (const fixture of allFixtures) {
    const session = parseLiveSession((fixture as { stats?: unknown }).stats);
    if (session) ctx.liveSessions.set(fixture.id, session);
  }

  // 4. Journée de championnat de chaque division.
  const resultsBySeason = new Map<string, MatchResultSummary[]>();
  const seasonIdByClub = new Map<string, string>();
  for (const season of leagueSeasons) {
    const list: MatchResultSummary[] = [];
    for (const fixture of fixturesBySeason.get(season.seasonId) ?? []) {
      seasonIdByClub.set(fixture.home_club_id, season.seasonId);
      seasonIdByClub.set(fixture.away_club_id, season.seasonId);
      list.push(
        await playFixture(admin, fixture, ctx, {
          knockout: false,
          leagueSeasonId: season.seasonId,
        }),
      );
    }
    resultsBySeason.set(season.seasonId, list);
  }
  const results = resultsBySeason.get(userSeason.seasonId) ?? [];

  // 5. Tour de coupe éventuel (toutes divisions confondues).
  let cupRoundLabel: string | null = null;
  const cupResults: MatchResultSummary[] = [];
  let cupFixtures: CupFixtureRow[] = [];
  const due = await findDueCupRound(admin, {
    worldId: world.id,
    leagueLabel: userSeason.label,
    leagueStartedOn: userSeason.startedOn ?? world.game_date,
    leagueMatchday: matchday,
  });
  if (due) {
    cupRoundLabel = due.label;
    cupFixtures = await prepareCupRound(admin, {
      worldId: world.id,
      cupSeasonId: due.cupSeasonId,
      competitionId: due.competitionId,
      round: due.round,
      date: world.game_date,
    });
    await registerLiveSessions(admin, ctx, cupFixtures);
    for (const cf of cupFixtures) {
      cupResults.push(await playFixture(admin, cf, ctx, { knockout: true, leagueSeasonId: null }));
    }
    await admin.from("seasons").update({ current_matchday: due.round }).eq("id", due.cupSeasonId);
  }

  // 5b. Tour continental éventuel (clubs de l'Élite qualifiés).
  let continentalRoundLabel: string | null = null;
  let continentalRound = 0;
  const continentalResults: MatchResultSummary[] = [];
  let continentalFixtures: CupFixtureRow[] = [];
  const dueContinental = await findDueContinentalRound(admin, {
    worldId: world.id,
    leagueLabel: userSeason.label,
    leagueStartedOn: userSeason.startedOn ?? world.game_date,
    leagueMatchday: matchday,
  });
  if (dueContinental) {
    continentalRoundLabel = dueContinental.label;
    continentalRound = dueContinental.round;
    continentalFixtures = await prepareContinentalRound(admin, {
      worldId: world.id,
      seasonId: dueContinental.seasonId,
      competitionId: dueContinental.competitionId,
      round: dueContinental.round,
      date: world.game_date,
    });
    const knockout = dueContinental.round >= 4;
    await registerLiveSessions(admin, ctx, continentalFixtures);
    for (const cf of continentalFixtures) {
      continentalResults.push(
        await playFixture(admin, cf, ctx, { knockout, leagueSeasonId: null }),
      );
    }
    await admin
      .from("seasons")
      .update({ current_matchday: dueContinental.round })
      .eq("id", dueContinental.seasonId);
  }

  // 5c. Les clubs IA conservent la composition et le plan de jeu utilisés :
  // l'aperçu du prochain adversaire reflète ce qui se joue réellement.
  if (ctx.aiSelections.size > 0) {
    const selections = [...ctx.aiSelections.values()];
    const now = new Date().toISOString();
    await Promise.all([
      admin.from("lineups").upsert(
        selections.map((sel) => ({
          club_id: sel.clubId,
          formation: sel.formation,
          slots: sel.starters as unknown as Json,
          bench: sel.bench as unknown as Json,
          updated_at: now,
        })),
        { onConflict: "club_id" },
      ),
      admin.from("tactics").upsert(
        selections.map((sel) => ({ club_id: sel.clubId, ...sel.tactic })),
        { onConflict: "club_id" },
      ),
    ]);
  }

  // 5d. Écritures groupées : état des joueurs utilisés et nouvelles blessures.
  await upsertPlayerFields(admin, [...ctx.dirty.values()], [
    "condition",
    "fatigue",
    "form",
    "morale",
    "popularity",
  ] as const);
  if (ctx.newInjuries.length > 0) {
    const { error } = await admin.from("player_injuries").insert(ctx.newInjuries);
    if (error) throw new Error(`Blessures: ${error.message}`);
  }

  // 6. Avancer le monde.
  const newDate = addDays(world.game_date, 7);
  for (const season of leagueSeasons) {
    if (!fixturesBySeason.has(season.seasonId)) continue;
    await admin
      .from("seasons")
      .update({ current_matchday: season.currentMatchday + 1 })
      .eq("id", season.seasonId);
  }
  await admin.from("game_worlds").update({ game_date: newDate }).eq("id", world.id);

  // 6b. Finances hebdomadaires : salaires + billetterie (championnat, coupe et
  // continentale, un seul match à domicile compté par club).
  const homeClubsSeen = new Set(allFixtures.map((f) => f.home_club_id));
  const financeDeltas = await processMatchdayFinances(admin, {
    seasonIdByClub,
    defaultSeasonId: userSeason.seasonId,
    clubIds,
    homeMatches: [
      ...allFixtures.map((f) => ({
        homeClubId: f.home_club_id,
        opponentName: f.away?.name ?? "Adversaire",
      })),
      ...[...cupFixtures, ...continentalFixtures]
        .filter((cf) => !homeClubsSeen.has(cf.home_club_id))
        .map((cf) => {
          homeClubsSeen.add(cf.home_club_id);
          return { homeClubId: cf.home_club_id, opponentName: cf.away?.name ?? "Adversaire" };
        }),
    ],
    date: world.game_date,
    rng: mulberry32(hashSeed(`${userSeason.seasonId}:${matchday}:finances`)),
  });
  const userFinances = financeDeltas.find((d) => d.clubId === userClub.id) ?? null;

  // 6c. Mercato : les clubs IA ciblent le club géré et s'échangent des joueurs.
  const incomingOffers = await generateIncomingOffers(admin, {
    userClubId: userClub.id,
    worldId: world.id,
    seasonId: userSeason.seasonId,
    gameDate: newDate,
    rng: mulberry32(hashSeed(`${userSeason.seasonId}:${matchday}:incoming`)),
  });
  const aiMarket = await runAiTransferMarket(admin, {
    worldId: world.id,
    gameDate: newDate,
    seasonId: userSeason.seasonId,
    rng: mulberry32(hashSeed(`${userSeason.seasonId}:${matchday}:ai-market`)),
  });

  // 6d. Entraînement hebdomadaire des joueurs ayant un programme.
  const training = await applyWeeklyTraining(admin, {
    worldId: world.id,
    gameDate: newDate,
    rng: mulberry32(hashSeed(`${userSeason.seasonId}:${matchday}:training`)),
  });

  // 6e. Centre de formation : détection de prospects et croissance naturelle.
  const academyIntake = await processAcademyWeekly(admin, {
    worldId: world.id,
    clubId: userClub.id,
    clubReputation: userClub.reputation,
    gameDate: newDate,
    rng: mulberry32(hashSeed(`${userSeason.seasonId}:${matchday}:academy`)),
  });
  if (academyIntake.length > 0) {
    await admin.from("notifications").insert({
      user_id: userId,
      world_id: world.id,
      club_id: userClub.id,
      type: "academy",
      title:
        academyIntake.length === 1
          ? "Centre de formation : un nouveau prospect"
          : `Centre de formation : ${academyIntake.length} nouveaux prospects`,
      body: `${academyIntake.join(", ")} ${academyIntake.length === 1 ? "rejoint" : "rejoignent"} le centre de formation.`,
    });
  }

  // 6f. Boutique : ventes hebdomadaires de maillots (fonction de la popularité).
  const shirtSalesAll = await processWeeklyShirtSales(admin, {
    worldId: world.id,
    seasonIdByClub,
    defaultSeasonId: userSeason.seasonId,
    gameDate: newDate,
    clubIds,
  });
  const userShirtSales = shirtSalesAll.find((s) => s.clubId === userClub.id) ?? null;

  // 6g. Récupération hebdomadaire (condition, fatigue, moral) et blessures
  // hors match (entraînement, surcharge), après la charge de l'entraînement.
  const recovery = await applyWeeklyRecovery(admin, {
    worldId: world.id,
    clubIds,
    gameDate: newDate,
    played: ctx.played,
    staminaById: new Map([...attrByPlayer].map(([id, a]) => [id, a.stamina])),
    injuryResistanceById,
    unavailable: new Set([
      ...unavailableAt(injuries, newDate),
      ...ctx.newInjuries.map((i) => i.player_id),
    ]),
    userClubId: userClub.id,
    rng: mulberry32(hashSeed(`${userSeason.seasonId}:${matchday}:recovery`)),
  });
  const userInjuries = [...ctx.userInjuries, ...recovery.userInjuries];
  if (userInjuries.length > 0) {
    await admin.from("notifications").insert({
      user_id: userId,
      world_id: world.id,
      club_id: userClub.id,
      type: "injury",
      title:
        userInjuries.length === 1
          ? "Infirmerie : un joueur blessé"
          : `Infirmerie : ${userInjuries.length} joueurs blessés`,
      body: `${userInjuries.join("\n")}\nDes traitements sont proposés depuis la fiche de chaque joueur.`,
    });
  }

  // 6h. À l'ouverture du mercato d'hiver : rappel des contrats qui expirent.
  if (world.game_date.slice(5, 7) === "12" && newDate.slice(5, 7) === "01") {
    const nextSummer = `${newDate.slice(0, 4)}-08-01`;
    const expiring = await listExpiringContracts(admin, userClub.id, nextSummer);
    if (expiring.length > 0) {
      await admin.from("notifications").insert({
        user_id: userId,
        world_id: world.id,
        club_id: userClub.id,
        type: "contract",
        title: `${expiring.length} contrat(s) expirent en fin de saison`,
        body: `${expiring.join(", ")}. Sans prolongation, ils partiront libres à l'intersaison.`,
      });
    }
  }

  // 7. News + notifications.
  for (const season of leagueSeasons) {
    const list = resultsBySeason.get(season.seasonId) ?? [];
    if (list.length === 0) continue;
    await admin.from("news").insert({
      world_id: world.id,
      season_id: season.seasonId,
      type: "matchday",
      title: `${season.name} — Journée ${season.currentMatchday + 1}`,
      body: list
        .map((r) => `${r.homeShort} ${r.homeScore}-${r.awayScore} ${r.awayShort}`)
        .join("\n"),
      data: { matchday: season.currentMatchday + 1, results: list } as unknown as Json,
    });
  }

  if (cupResults.length > 0 && due) {
    await admin.from("news").insert({
      world_id: world.id,
      season_id: due.cupSeasonId,
      type: "cup",
      title: `Coupe — ${due.label}`,
      body: cupResults
        .map((r) => {
          const pens = r.penalties ? ` (${r.penalties.home}-${r.penalties.away} tab)` : "";
          return `${r.homeShort} ${r.homeScore}-${r.awayScore} ${r.awayShort}${pens}`;
        })
        .join("\n"),
      data: { round: due.round, results: cupResults } as unknown as Json,
    });
  }

  if (continentalResults.length > 0 && dueContinental) {
    await admin.from("news").insert({
      world_id: world.id,
      season_id: dueContinental.seasonId,
      type: "continental",
      title: `${CONTINENTAL_NAME} — ${dueContinental.label}`,
      body: continentalResults
        .map((r) => {
          const pens = r.penalties ? ` (${r.penalties.home}-${r.penalties.away} tab)` : "";
          return `${r.homeShort} ${r.homeScore}-${r.awayScore} ${r.awayShort}${pens}`;
        })
        .join("\n"),
      data: {
        round: dueContinental.round,
        results: continentalResults,
      } as unknown as Json,
    });
  }

  const userResult =
    results.find((r) => r.homeClubId === userClub.id || r.awayClubId === userClub.id) ?? null;
  if (userResult) {
    const isHome = userResult.homeClubId === userClub.id;
    const my = isHome ? userResult.homeScore : userResult.awayScore;
    const opp = isHome ? userResult.awayScore : userResult.homeScore;
    const opponent = isHome ? userResult.awayName : userResult.homeName;
    const outcome = my > opp ? "Victoire" : my < opp ? "Défaite" : "Match nul";
    const commentary = buildManagedMatchCommentary(userResult, userClub.id);
    await admin.from("news").insert({
      world_id: world.id,
      season_id: userSeason.seasonId,
      type: "matchday",
      title: commentary.title,
      body: commentary.body,
      data: { matchday, matchId: userResult.matchId, commentary: true } as unknown as Json,
    });
    await admin.from("notifications").insert({
      user_id: userId,
      world_id: world.id,
      club_id: userClub.id,
      type: "match_result",
      title: `${outcome} ${my}-${opp} contre ${opponent}`,
      body: `Journée ${matchday} — ${userSeason.name}.`,
    });
  }

  const userCupMatch =
    cupResults.find((r) => r.homeClubId === userClub.id || r.awayClubId === userClub.id) ?? null;
  let userCupResult: MatchdaySummary["userCupResult"] = null;
  if (userCupMatch && cupRoundLabel) {
    const qualified = userCupMatch.winnerClubId === userClub.id;
    userCupResult = { summary: userCupMatch, qualified };
    const isHome = userCupMatch.homeClubId === userClub.id;
    const my = isHome ? userCupMatch.homeScore : userCupMatch.awayScore;
    const opp = isHome ? userCupMatch.awayScore : userCupMatch.homeScore;
    const opponent = isHome ? userCupMatch.awayName : userCupMatch.homeName;
    await admin.from("notifications").insert({
      user_id: userId,
      world_id: world.id,
      club_id: userClub.id,
      type: "cup_result",
      title: qualified
        ? `Qualification en coupe ! ${my}-${opp} contre ${opponent}`
        : `Élimination en coupe : ${my}-${opp} contre ${opponent}`,
      body: `${cupRoundLabel} de la Coupe de Francie.`,
    });
  }

  const userContinentalMatch =
    continentalResults.find((r) => r.homeClubId === userClub.id || r.awayClubId === userClub.id) ??
    null;
  let userContinentalResult: MatchdaySummary["userContinentalResult"] = null;
  if (userContinentalMatch && continentalRoundLabel) {
    const isKnockout = continentalRound >= 4;
    const qualified = userContinentalMatch.winnerClubId === userClub.id;
    const outcome = isKnockout ? (qualified ? "qualified" : "eliminated") : "group";
    userContinentalResult = { summary: userContinentalMatch, outcome };
    const isHome = userContinentalMatch.homeClubId === userClub.id;
    const my = isHome ? userContinentalMatch.homeScore : userContinentalMatch.awayScore;
    const opp = isHome ? userContinentalMatch.awayScore : userContinentalMatch.homeScore;
    const opponent = isHome ? userContinentalMatch.awayName : userContinentalMatch.homeName;
    let title: string;
    if (outcome === "qualified") {
      title = `Qualification en ${CONTINENTAL_NAME} ! ${my}-${opp} contre ${opponent}`;
    } else if (outcome === "eliminated") {
      title = `Élimination en ${CONTINENTAL_NAME} : ${my}-${opp} contre ${opponent}`;
    } else {
      const label = my > opp ? "Victoire" : my < opp ? "Défaite" : "Match nul";
      title = `${CONTINENTAL_NAME} : ${label} ${my}-${opp} contre ${opponent}`;
    }
    await admin.from("notifications").insert({
      user_id: userId,
      world_id: world.id,
      club_id: userClub.id,
      type: "continental_result",
      title,
      body: `${continentalRoundLabel} de la ${CONTINENTAL_NAME}.`,
    });
  }

  const { count: remaining } = await admin
    .from("matches")
    .select("id", { count: "exact", head: true })
    .in(
      "season_id",
      leagueSeasons.map((s) => s.seasonId),
    )
    .eq("status", "scheduled");

  return {
    kind: "matchday",
    matchday,
    worldDate: newDate,
    seasonComplete: (remaining ?? 0) === 0,
    division: userSeason.name,
    results,
    otherDivisions: leagueSeasons
      .filter((s) => s.seasonId !== userSeason.seasonId)
      .map((s) => ({
        name: s.name,
        level: s.level,
        results: resultsBySeason.get(s.seasonId) ?? [],
      })),
    userResult,
    cupRoundLabel,
    cupResults,
    userCupResult,
    continentalRoundLabel,
    continentalResults,
    userContinentalResult,
    userFinances,
    incomingOffers,
    aiTransfers: aiMarket.deals.length,
    injuries: userInjuries,
    training,
    academyIntake,
    shirtSales: userShirtSales,
  };
}

async function applyResultToStandings(
  admin: Admin,
  seasonId: string,
  homeClubId: string,
  awayClubId: string,
  homeScore: number,
  awayScore: number,
): Promise<void> {
  const { data: rows } = await admin
    .from("standings")
    .select("*")
    .eq("season_id", seasonId)
    .in("club_id", [homeClubId, awayClubId]);
  const home = rows?.find((r) => r.club_id === homeClubId);
  const away = rows?.find((r) => r.club_id === awayClubId);
  if (!home || !away) return;

  const homeWin = homeScore > awayScore;
  const draw = homeScore === awayScore;

  await admin
    .from("standings")
    .update({
      played: home.played + 1,
      won: home.won + (homeWin ? 1 : 0),
      drawn: home.drawn + (draw ? 1 : 0),
      lost: home.lost + (!homeWin && !draw ? 1 : 0),
      goals_for: home.goals_for + homeScore,
      goals_against: home.goals_against + awayScore,
      points: home.points + (homeWin ? 3 : draw ? 1 : 0),
    })
    .eq("id", home.id);

  await admin
    .from("standings")
    .update({
      played: away.played + 1,
      won: away.won + (!homeWin && !draw ? 1 : 0),
      drawn: away.drawn + (draw ? 1 : 0),
      lost: away.lost + (homeWin ? 1 : 0),
      goals_for: away.goals_for + awayScore,
      goals_against: away.goals_against + homeScore,
      points: away.points + (!homeWin && !draw ? 3 : draw ? 1 : 0),
    })
    .eq("id", away.id);
}
