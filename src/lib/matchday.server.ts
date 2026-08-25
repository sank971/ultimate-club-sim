// Simulation d'une journée : championnat + tour de coupe éventuel. Construit
// les équipes à partir des compositions et tactiques stockées, lance le moteur
// déterministe et persiste résultats, événements, statistiques et classement.
// Quand le championnat est terminé, déclenche le passage à la saison suivante.

import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json, Tables } from "@/integrations/supabase/types";
import { simulateMatch, type EnginePlayer, type EngineTeam } from "@/engine/match-engine";
import type { GeneratedPlayerAttributes } from "@/engine/player-generator";
import { DEFAULT_TACTIC, type PositionCode, type TacticSettings } from "@/engine/positions";
import { buildAutoLineup, type LineupSlotAssignment } from "@/engine/lineup";
import { clamp, mulberry32, hashSeed } from "@/engine/rng";
import { matchPopularityDelta } from "@/engine/popularity";
import { processMatchdayFinances, type ClubFinanceDelta } from "./finances.server";
import { processWeeklyShirtSales, type ClubShirtSales } from "./popularity.server";
import { generateIncomingOffers } from "./transfers.server";
import { applyWeeklyTraining, type TrainingEffectsSummary } from "./training.server";
import { processAcademyWeekly } from "./academy.server";
import {
  findDueCupRound,
  prepareCupRound,
  simulatePenaltyShootout,
  cupWinnerId,
  type CupFixtureRow,
} from "./cup.server";
import {
  findDueContinentalRound,
  prepareContinentalRound,
  CONTINENTAL_NAME,
} from "./continental.server";
import { rolloverSeason, type RolloverSummary } from "./season.server";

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

function lineupStrength(team: EngineTeam): number {
  return (
    team.players.reduce((total, player) => {
      const fitness = player.condition * 0.006 + player.form * 0.004;
      return total + player.overall * (0.72 + fitness * 0.28);
    }, 0) / team.players.length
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
  results: MatchResultSummary[];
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
}

function buildEngineTeam(
  clubId: string,
  home: boolean,
  tactic: TacticSettings,
  slotsJson: Json | null,
  squad: SquadEntry[],
): EngineTeam {
  const autoSlots = (): LineupSlotAssignment[] =>
    buildAutoLineup(
      squad.map((s) => ({
        playerId: s.row.id,
        primary: s.row.primary_position as PositionCode,
        secondary: (s.row.secondary_positions ?? []) as PositionCode[],
        overall: s.row.overall,
        condition: s.row.condition,
        form: s.row.form,
      })),
      tactic.formation,
    ).starters;

  let slots: LineupSlotAssignment[] | null = null;
  if (Array.isArray(slotsJson) && slotsJson.length === 11) {
    slots = slotsJson as unknown as LineupSlotAssignment[];
  }

  const byId = new Map(squad.map((s) => [s.row.id, s]));
  const resolve = (list: LineupSlotAssignment[]): EnginePlayer[] => {
    const players: EnginePlayer[] = [];
    for (const slot of list) {
      const entry = byId.get(slot.playerId);
      if (!entry) continue;
      players.push({
        playerId: entry.row.id,
        name: `${entry.row.first_name} ${entry.row.last_name}`,
        slot: slot.slotPos,
        primary: entry.row.primary_position as PositionCode,
        secondary: (entry.row.secondary_positions ?? []) as PositionCode[],
        overall: entry.row.overall,
        condition: entry.row.condition,
        form: entry.row.form,
        attrs: entry.attrs,
      });
    }
    return players;
  };

  // Si la composition stockée est périmée (joueur vendu ou blessé), on retombe
  // sur la composition automatique.
  let players = slots ? resolve(slots) : [];
  if (players.length < 11) {
    players = resolve(autoSlots());
  }
  return { clubId, tactic, players, home };
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const INJURIES = [
  { type: "Contusion", severity: "minor", minDays: 2, maxDays: 5 },
  { type: "Contracture", severity: "minor", minDays: 5, maxDays: 10 },
  { type: "Élongation", severity: "moderate", minDays: 12, maxDays: 21 },
  { type: "Entorse", severity: "moderate", minDays: 21, maxDays: 42 },
] as const;

function drawInjury(rng: () => number) {
  const injury = INJURIES[Math.floor(rng() * INJURIES.length)]!;
  const days = injury.minDays + Math.floor(rng() * (injury.maxDays - injury.minDays + 1));
  return { ...injury, days };
}

/** Données pré-chargées partagées par tous les matchs de la journée. */
interface FixtureContext {
  squadByClub: Map<string, SquadEntry[]>;
  tacticByClub: Map<string, TacticRow>;
  lineupByClub: Map<string, Tables<"lineups">>;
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

  const homeTeam = buildEngineTeam(
    fixture.home_club_id,
    true,
    toTacticSettings(ctx.tacticByClub.get(fixture.home_club_id) ?? null),
    ctx.lineupByClub.get(fixture.home_club_id)?.slots ?? null,
    ctx.squadByClub.get(fixture.home_club_id) ?? [],
  );
  const awayTeam = buildEngineTeam(
    fixture.away_club_id,
    false,
    toTacticSettings(ctx.tacticByClub.get(fixture.away_club_id) ?? null),
    ctx.lineupByClub.get(fixture.away_club_id)?.slots ?? null,
    ctx.squadByClub.get(fixture.away_club_id) ?? [],
  );
  if (homeTeam.players.length < 11 || awayTeam.players.length < 11) {
    throw new Error("Composition incomplète pour un club de la journée.");
  }

  const result = simulateMatch(homeTeam, awayTeam, `${fixture.id}`);
  const homeStrength = lineupStrength(homeTeam);
  const awayStrength = lineupStrength(awayTeam);

  // Tirs au but en cas d'égalité en coupe.
  let penalties: { home: number; away: number } | undefined;
  let statsPayload: Record<string, unknown> = { ...result.stats };
  if (opts.knockout && result.homeScore === result.awayScore) {
    penalties = simulatePenaltyShootout(mulberry32(hashSeed(`${fixture.id}:penalties`)));
    statsPayload = { ...statsPayload, _penalties: penalties };
    result.events.push({
      minute: 120,
      type: "goal",
      clubId: penalties.home > penalties.away ? fixture.home_club_id : fixture.away_club_id,
      playerId: null,
      secondaryPlayerId: null,
      detail: `Tirs au but : ${penalties.home} - ${penalties.away}`,
    });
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

  // Statistiques joueurs + blessures + forme/condition.
  const clubOf = new Map<string, { clubId: string; slot: string }>();
  for (const p of homeTeam.players)
    clubOf.set(p.playerId, { clubId: fixture.home_club_id, slot: p.slot });
  for (const p of awayTeam.players)
    clubOf.set(p.playerId, { clubId: fixture.away_club_id, slot: p.slot });

  const { error: mpErr } = await admin.from("match_players").insert(
    Object.entries(result.stats).map(([playerId, s]) => ({
      match_id: fixture.id,
      player_id: playerId,
      club_id: clubOf.get(playerId)?.clubId ?? fixture.home_club_id,
      is_starter: true,
      position: clubOf.get(playerId)?.slot ?? "SUB",
      minutes: 90,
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

  for (const e of result.events) {
    if (e.type === "injury" && e.playerId) {
      const injury = drawInjury(ctx.fitnessRng);
      await admin.from("player_injuries").insert({
        player_id: e.playerId,
        type: injury.type,
        severity: injury.severity,
        occurred_on: fixture.scheduled_date,
        return_date: addDays(fixture.scheduled_date, injury.days),
      });

      // Il ne peut pas être réaligné dans une autre compétition le même jour.
      for (const [clubId, squad] of ctx.squadByClub) {
        const available = squad.filter((entry) => entry.row.id !== e.playerId);
        if (available.length !== squad.length) ctx.squadByClub.set(clubId, available);
      }
    }
  }

  for (const [playerId, s] of Object.entries(result.stats)) {
    const entry = ctx.squadByClub
      .get(clubOf.get(playerId)?.clubId ?? "")
      ?.find((x) => x.row.id === playerId);
    if (!entry) continue;
    const newCondition = clamp(entry.row.condition - 6 - Math.round(ctx.fitnessRng() * 8), 30, 100);
    const newForm = clamp(Math.round(entry.row.form * 0.6 + s.rating * 10 * 0.4), 1, 99);
    // Popularité : les grosses notes et les buts font vendre des maillots.
    const newPopularity = clamp(entry.row.popularity + matchPopularityDelta(s), 1, 99);
    await admin
      .from("players")
      .update({
        condition: newCondition,
        form: newForm,
        popularity: newPopularity,
      })
      .eq("id", playerId);
  }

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
    standoutPlayers: [
      ...homeTeam.players.map((player) => ({ player, clubId: homeTeam.clubId })),
      ...awayTeam.players.map((player) => ({ player, clubId: awayTeam.clubId })),
    ]
      .map(({ player, clubId }) => ({
        name: player.name,
        clubId,
        rating: result.stats[player.playerId]?.rating ?? 0,
        goals: result.stats[player.playerId]?.goals ?? 0,
        assists: result.stats[player.playerId]?.assists ?? 0,
      }))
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
  return summary;
}

export async function simulateNextMatchday(
  admin: Admin,
  userId: string,
): Promise<PlayMatchdayResult> {
  // 1. Club de l'utilisateur + monde + saison de championnat.
  const { data: userClub } = await admin
    .from("clubs")
    .select("id, name, short_name, reputation, world_id")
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

  const { data: seasonRows } = await admin
    .from("seasons")
    .select("id, label, started_on, current_matchday, status, competition:competitions!inner(type)")
    .eq("world_id", world.id)
    .eq("status", "in_progress")
    .eq("competition.type", "league");
  const season = seasonRows?.[0];
  if (!season) throw new Error("Aucune saison en cours.");

  const matchday = season.current_matchday + 1;

  // 2. Matchs de championnat de la journée.
  const { data: fixtures } = await admin
    .from("matches")
    .select(
      "*, home:clubs!matches_home_club_id_fkey(name, short_name), away:clubs!matches_away_club_id_fkey(name, short_name)",
    )
    .eq("season_id", season.id)
    .eq("matchday", matchday)
    .eq("status", "scheduled");
  if (!fixtures || fixtures.length === 0) {
    // Championnat terminé : on passe à la saison suivante.
    return rolloverSeason(admin, userId);
  }

  // 3. Données des clubs (les 16 jouent chaque journée de championnat).
  const clubIds = [...new Set(fixtures.flatMap((f) => [f.home_club_id, f.away_club_id]))];

  const [{ data: tactics }, { data: lineups }, { data: players }] = await Promise.all([
    admin.from("tactics").select("*").in("club_id", clubIds),
    admin.from("lineups").select("*").in("club_id", clubIds),
    admin.from("players").select("*").eq("world_id", world.id).in("club_id", clubIds),
  ]);

  const playerIds = (players ?? []).map((p) => p.id);
  const [{ data: attrRows }, { data: activeInjuries }] = await Promise.all([
    admin.from("player_attributes").select("*").in("player_id", playerIds),
    admin
      .from("player_injuries")
      .select("player_id")
      .in("player_id", playerIds)
      .gte("return_date", world.game_date),
  ]);
  const injuredPlayerIds = new Set((activeInjuries ?? []).map((injury) => injury.player_id));

  const attrByPlayer = new Map(
    (attrRows ?? []).map((a) => {
      const { player_id, ...rest } = a;
      return [player_id, rest as GeneratedPlayerAttributes];
    }),
  );

  const squadByClub = new Map<string, SquadEntry[]>();
  for (const p of players ?? []) {
    if (injuredPlayerIds.has(p.id)) continue;
    const attrsFor = attrByPlayer.get(p.id);
    if (!attrsFor || !p.club_id) continue;
    const list = squadByClub.get(p.club_id) ?? [];
    list.push({ row: p, attrs: attrsFor });
    squadByClub.set(p.club_id, list);
  }

  const ctx: FixtureContext = {
    squadByClub,
    tacticByClub: new Map((tactics ?? []).map((t) => [t.club_id, t])),
    lineupByClub: new Map((lineups ?? []).map((l) => [l.club_id, l])),
    fitnessRng: mulberry32(hashSeed(`${season.id}:${matchday}:fitness`)),
  };

  // 4. Journée de championnat.
  const results: MatchResultSummary[] = [];
  for (const fixture of fixtures) {
    results.push(
      await playFixture(admin, fixture as FixtureLike, ctx, {
        knockout: false,
        leagueSeasonId: season.id,
      }),
    );
  }

  // 5. Tour de coupe éventuel (journées 5, 12, 19 et 26).
  let cupRoundLabel: string | null = null;
  const cupResults: MatchResultSummary[] = [];
  let cupFixtures: CupFixtureRow[] = [];
  const due = await findDueCupRound(admin, {
    worldId: world.id,
    leagueLabel: season.label,
    leagueStartedOn: season.started_on ?? world.game_date,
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
    for (const cf of cupFixtures) {
      cupResults.push(await playFixture(admin, cf, ctx, { knockout: true, leagueSeasonId: null }));
    }
    await admin.from("seasons").update({ current_matchday: due.round }).eq("id", due.cupSeasonId);
  }

  // 5b. Tour continental éventuel (journées 3, 10, 17, 22 et 28).
  let continentalRoundLabel: string | null = null;
  let continentalRound = 0;
  const continentalResults: MatchResultSummary[] = [];
  let continentalFixtures: CupFixtureRow[] = [];
  const dueContinental = await findDueContinentalRound(admin, {
    worldId: world.id,
    leagueLabel: season.label,
    leagueStartedOn: season.started_on ?? world.game_date,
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

  // 6. Avancer le monde.
  const newDate = addDays(world.game_date, 7);
  await admin.from("seasons").update({ current_matchday: matchday }).eq("id", season.id);
  await admin.from("game_worlds").update({ game_date: newDate }).eq("id", world.id);

  // 6b. Finances hebdomadaires : salaires + billetterie (championnat, coupe et
  // continentale, un seul match à domicile compté par club).
  const homeClubsSeen = new Set(fixtures.map((f) => f.home_club_id));
  const financeDeltas = await processMatchdayFinances(admin, {
    seasonId: season.id,
    clubIds,
    homeMatches: [
      ...fixtures.map((f) => ({
        homeClubId: f.home_club_id,
        opponentName: (f.away as { name: string } | null)?.name ?? "Adversaire",
      })),
      ...cupFixtures
        .filter((cf) => !homeClubsSeen.has(cf.home_club_id))
        .map((cf) => {
          homeClubsSeen.add(cf.home_club_id);
          return {
            homeClubId: cf.home_club_id,
            opponentName: cf.away?.name ?? "Adversaire",
          };
        }),
      ...continentalFixtures
        .filter((cf) => !homeClubsSeen.has(cf.home_club_id))
        .map((cf) => {
          homeClubsSeen.add(cf.home_club_id);
          return {
            homeClubId: cf.home_club_id,
            opponentName: cf.away?.name ?? "Adversaire",
          };
        }),
    ],
    date: world.game_date,
    rng: mulberry32(hashSeed(`${season.id}:${matchday}:finances`)),
  });
  const userFinances = financeDeltas.find((d) => d.clubId === userClub.id) ?? null;

  // 6c. Les clubs IA peuvent cibler les joueurs du club géré.
  const incomingOffers = await generateIncomingOffers(admin, {
    userClubId: userClub.id,
    worldId: world.id,
    seasonId: season.id,
    gameDate: newDate,
    rng: mulberry32(hashSeed(`${season.id}:${matchday}:incoming`)),
  });

  // 6d. Entraînement hebdomadaire des joueurs ayant un programme.
  const training = await applyWeeklyTraining(admin, {
    worldId: world.id,
    gameDate: newDate,
    rng: mulberry32(hashSeed(`${season.id}:${matchday}:training`)),
  });

  // 6e. Centre de formation : détection de prospects et croissance naturelle.
  const academyIntake = await processAcademyWeekly(admin, {
    worldId: world.id,
    clubId: userClub.id,
    clubReputation: userClub.reputation,
    gameDate: newDate,
    rng: mulberry32(hashSeed(`${season.id}:${matchday}:academy`)),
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

  // 6f. Boutique : ventes hebdomadaires de maillots (fonction de la
  // popularité) + récupération naturelle de la fatigue.
  const shirtSalesAll = await processWeeklyShirtSales(admin, {
    worldId: world.id,
    seasonId: season.id,
    gameDate: newDate,
    clubIds,
  });
  const userShirtSales = shirtSalesAll.find((s) => s.clubId === userClub.id) ?? null;

  // 7. News + notifications.
  const scoreLines = results.map(
    (r) => `${r.homeShort} ${r.homeScore}-${r.awayScore} ${r.awayShort}`,
  );
  await admin.from("news").insert({
    world_id: world.id,
    season_id: season.id,
    type: "matchday",
    title: `Journée ${matchday} — les résultats`,
    body: scoreLines.join("\n"),
    data: { matchday, results } as unknown as Json,
  });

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
      season_id: season.id,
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
      body: `Journée ${matchday} du championnat.`,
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
    .eq("season_id", season.id)
    .eq("status", "scheduled");

  return {
    kind: "matchday",
    matchday,
    worldDate: newDate,
    seasonComplete: (remaining ?? 0) === 0,
    results,
    userResult,
    cupRoundLabel,
    cupResults,
    userCupResult,
    continentalRoundLabel,
    continentalResults,
    userContinentalResult,
    userFinances,
    incomingOffers,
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
