// Simulation d'une journée de championnat : construit les équipes à partir
// des compositions et tactiques stockées, lance le moteur déterministe et
// persiste résultats, événements, statistiques et classement.

import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json, Tables } from "@/integrations/supabase/types";
import {
  simulateMatch,
  type EnginePlayer,
  type EngineTeam,
} from "@/engine/match-engine";
import type { GeneratedPlayerAttributes } from "@/engine/player-generator";
import {
  DEFAULT_TACTIC,
  type PositionCode,
  type TacticSettings,
} from "@/engine/positions";
import { buildAutoLineup, type LineupSlotAssignment } from "@/engine/lineup";
import { clamp, mulberry32, hashSeed } from "@/engine/rng";
import { processMatchdayFinances, type ClubFinanceDelta } from "./finances.server";
import { generateIncomingOffers } from "./transfers.server";
import { applyWeeklyTraining, type TrainingEffectsSummary } from "./training.server";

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
}

export interface MatchdaySummary {
  matchday: number;
  worldDate: string;
  seasonComplete: boolean;
  results: MatchResultSummary[];
  userResult: MatchResultSummary | null;
  userFinances: ClubFinanceDelta | null;
  incomingOffers: number;
  training: TrainingEffectsSummary;
}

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

const INJURY_TYPES = ["Élongation", "Entorse légère", "Contusion", "Contracture"];

export async function simulateNextMatchday(
  admin: Admin,
  userId: string,
): Promise<MatchdaySummary> {
  // 1. Club de l'utilisateur + monde + saison.
  const { data: userClub } = await admin
    .from("clubs")
    .select("id, name, short_name, world_id")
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

  const { data: season } = await admin
    .from("seasons")
    .select("id, current_matchday, status")
    .eq("world_id", world.id)
    .eq("status", "in_progress")
    .single();
  if (!season) throw new Error("Aucune saison en cours.");

  const matchday = season.current_matchday + 1;

  // 2. Matchs de la journée.
  const { data: fixtures } = await admin
    .from("matches")
    .select(
      "*, home:clubs!matches_home_club_id_fkey(name, short_name), away:clubs!matches_away_club_id_fkey(name, short_name)",
    )
    .eq("season_id", season.id)
    .eq("matchday", matchday)
    .eq("status", "scheduled");
  if (!fixtures || fixtures.length === 0) {
    throw new Error("La saison est terminée. La suite arrive bientôt !");
  }

  // 3. Données des clubs concernés.
  const clubIds = [...new Set(fixtures.flatMap((f) => [f.home_club_id, f.away_club_id]))];

  const [{ data: tactics }, { data: lineups }, { data: players }] = await Promise.all([
    admin.from("tactics").select("*").in("club_id", clubIds),
    admin.from("lineups").select("*").in("club_id", clubIds),
    admin.from("players").select("*").eq("world_id", world.id).in("club_id", clubIds),
  ]);

  const playerIds = (players ?? []).map((p) => p.id);
  const { data: attrRows } = await admin
    .from("player_attributes")
    .select("*")
    .in("player_id", playerIds);

  const attrByPlayer = new Map(
    (attrRows ?? []).map((a) => {
      const { player_id, ...rest } = a;
      return [player_id, rest as GeneratedPlayerAttributes];
    }),
  );

  const squadByClub = new Map<string, SquadEntry[]>();
  for (const p of players ?? []) {
    const attrsFor = attrByPlayer.get(p.id);
    if (!attrsFor || !p.club_id) continue;
    const list = squadByClub.get(p.club_id) ?? [];
    list.push({ row: p, attrs: attrsFor });
    squadByClub.set(p.club_id, list);
  }

  const tacticByClub = new Map((tactics ?? []).map((t) => [t.club_id, t]));
  const lineupByClub = new Map((lineups ?? []).map((l) => [l.club_id, l]));

  // 4. Simulation des matchs.
  const results: MatchResultSummary[] = [];
  const fitnessRng = mulberry32(hashSeed(`${season.id}:${matchday}:fitness`));

  for (const fixture of fixtures) {
    const homeName = (fixture.home as { name: string; short_name: string } | null) ?? {
      name: "?",
      short_name: "?",
    };
    const awayName = (fixture.away as { name: string; short_name: string } | null) ?? {
      name: "?",
      short_name: "?",
    };

    const homeTeam = buildEngineTeam(
      fixture.home_club_id,
      true,
      toTacticSettings(tacticByClub.get(fixture.home_club_id) ?? null),
      lineupByClub.get(fixture.home_club_id)?.slots ?? null,
      squadByClub.get(fixture.home_club_id) ?? [],
    );
    const awayTeam = buildEngineTeam(
      fixture.away_club_id,
      false,
      toTacticSettings(tacticByClub.get(fixture.away_club_id) ?? null),
      lineupByClub.get(fixture.away_club_id)?.slots ?? null,
      squadByClub.get(fixture.away_club_id) ?? [],
    );
    if (homeTeam.players.length < 11 || awayTeam.players.length < 11) {
      throw new Error("Composition incomplète pour un club de la journée.");
    }

    const result = simulateMatch(homeTeam, awayTeam, `${fixture.id}`);

    // 5a. Match.
    const { error: matchErr } = await admin
      .from("matches")
      .update({
        status: "played",
        home_score: result.homeScore,
        away_score: result.awayScore,
        home_xg: result.homeXg,
        away_xg: result.awayXg,
        possession_home: result.possessionHome,
        stats: result.stats as unknown as Json,
        played_at: fixture.scheduled_date,
      })
      .eq("id", fixture.id);
    if (matchErr) throw new Error(`Match: ${matchErr.message}`);

    // 5b. Événements.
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

    // 5c. Statistiques joueurs + blessures + forme/condition.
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
        await admin.from("player_injuries").insert({
          player_id: e.playerId,
          type: INJURY_TYPES[Math.floor(fitnessRng() * INJURY_TYPES.length)]!,
          severity: "minor",
          occurred_on: fixture.scheduled_date,
          return_date: addDays(fixture.scheduled_date, 7),
        });
      }
    }

    for (const [playerId, s] of Object.entries(result.stats)) {
      const entry = squadByClub
        .get(clubOf.get(playerId)?.clubId ?? "")
        ?.find((x) => x.row.id === playerId);
      if (!entry) continue;
      const newCondition = clamp(
        entry.row.condition - 6 - Math.round(fitnessRng() * 8),
        30,
        100,
      );
      const newForm = clamp(
        Math.round(entry.row.form * 0.6 + s.rating * 10 * 0.4),
        1,
        99,
      );
      await admin
        .from("players")
        .update({ condition: newCondition, form: newForm })
        .eq("id", playerId);
    }

    // 5d. Classement.
    await applyResultToStandings(
      admin,
      season.id,
      fixture.home_club_id,
      fixture.away_club_id,
      result.homeScore,
      result.awayScore,
    );

    results.push({
      matchId: fixture.id,
      matchday,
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
    });
  }

  // 6. Avancer le monde.
  const newDate = addDays(world.game_date, 7);
  await admin.from("seasons").update({ current_matchday: matchday }).eq("id", season.id);
  await admin.from("game_worlds").update({ game_date: newDate }).eq("id", world.id);

  // 6b. Finances hebdomadaires : salaires de tous les clubs + billetterie des
  // clubs recevants cette journée.
  const financeDeltas = await processMatchdayFinances(admin, {
    seasonId: season.id,
    clubIds,
    homeMatches: fixtures.map((f) => ({
      homeClubId: f.home_club_id,
      opponentName: ((f.away as { name: string } | null)?.name) ?? "Adversaire",
    })),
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

  // 7. News + notification.
  const scoreLines = results.map((r) => `${r.homeShort} ${r.homeScore}-${r.awayScore} ${r.awayShort}`);
  await admin.from("news").insert({
    world_id: world.id,
    season_id: season.id,
    type: "matchday",
    title: `Journée ${matchday} — les résultats`,
    body: scoreLines.join("\n"),
    data: { matchday, results } as unknown as Json,
  });

  const userResult =
    results.find((r) => r.homeClubId === userClub.id || r.awayClubId === userClub.id) ??
    null;
  if (userResult) {
    const isHome = userResult.homeClubId === userClub.id;
    const my = isHome ? userResult.homeScore : userResult.awayScore;
    const opp = isHome ? userResult.awayScore : userResult.homeScore;
    const opponent = isHome ? userResult.awayName : userResult.homeName;
    const outcome = my > opp ? "Victoire" : my < opp ? "Défaite" : "Match nul";
    await admin.from("notifications").insert({
      user_id: userId,
      world_id: world.id,
      club_id: userClub.id,
      type: "match_result",
      title: `${outcome} ${my}-${opp} contre ${opponent}`,
      body: `Journée ${matchday} du championnat.`,
    });
  }

  const { count: remaining } = await admin
    .from("matches")
    .select("id", { count: "exact", head: true })
    .eq("season_id", season.id)
    .eq("status", "scheduled");

  return {
    matchday,
    worldDate: newDate,
    seasonComplete: (remaining ?? 0) === 0,
    results,
    userResult,
    userFinances,
    incomingOffers,
    training,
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
