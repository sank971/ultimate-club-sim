// Moteur de match déterministe v1 : simulation par phases avec xG.
//
// Entrées : deux équipes (11 titulaires + poste joué), leurs tactiques, une graine.
// Sorties : score, xG, possession, événements, statistiques et notes joueurs.

import type { RNG } from "./rng";
import { rngFromString, gaussian, chance, clamp, weightedPick } from "./rng";
import type { PositionCode, TacticSettings } from "./positions";
import { positionCompatibility, positionGroup } from "./positions";
import type { GeneratedPlayerAttributes } from "./player-generator";

export interface EnginePlayer {
  playerId: string;
  name: string;
  slot: PositionCode;
  primary: PositionCode;
  secondary: PositionCode[];
  overall: number;
  condition: number;
  form: number;
  attrs: GeneratedPlayerAttributes;
}

export interface EngineTeam {
  clubId: string;
  tactic: TacticSettings;
  players: EnginePlayer[];
  home: boolean;
}

export interface EngineEvent {
  minute: number;
  type:
    | "goal"
    | "penalty_goal"
    | "penalty_missed"
    | "shot_saved"
    | "shot_off_target"
    | "shot_blocked"
    | "yellow_card"
    | "red_card"
    | "injury";
  clubId: string;
  playerId: string | null;
  secondaryPlayerId: string | null;
  detail: string | null;
  xg?: number;
}

export interface EnginePlayerStats {
  goals: number;
  assists: number;
  shots: number;
  shotsOnTarget: number;
  keyPasses: number;
  tackles: number;
  saves: number;
  rating: number;
}

export interface MatchResult {
  homeScore: number;
  awayScore: number;
  homeXg: number;
  awayXg: number;
  possessionHome: number;
  events: EngineEvent[];
  stats: Record<string, EnginePlayerStats>;
}

interface TeamStrength {
  attack: number;
  midfield: number;
  defense: number;
  keeper: number;
  setPieces: number;
}

function avg(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length;
}

function effectiveness(p: EnginePlayer): number {
  const compat = positionCompatibility(p.slot, p.primary, p.secondary);
  const fitness = (p.condition / 100) * 0.6 + (p.form / 100) * 0.4;
  return compat * (0.72 + fitness * 0.28);
}

function lineStrength(players: EnginePlayer[], group: "DEF" | "MID" | "ATT"): number {
  const line = players.filter((p) => positionGroup(p.slot) === group);
  return avg(line.map((p) => p.overall * effectiveness(p)));
}

function teamStrength(team: EngineTeam): TeamStrength {
  const gk = team.players.find((p) => p.slot === "GK");
  const t = team.tactic;
  let attack = lineStrength(team.players, "ATT");
  let midfield = lineStrength(team.players, "MID");
  let defense = lineStrength(team.players, "DEF");

  // Ajustements tactiques.
  if (t.mentality === "attacking") {
    attack *= 1.1;
    defense *= 0.93;
  } else if (t.mentality === "defensive") {
    attack *= 0.92;
    defense *= 1.09;
  }
  if (t.pressing === "high") midfield *= 1.05;
  if (t.pressing === "low") midfield *= 0.96;
  if (t.width === "wide") attack *= 1.03;
  if (t.tempo === "fast") attack *= 1.02;
  if (t.defensive_line === "high") defense *= 0.97;

  const keeper = gk
    ? avg([
        gk.attrs.reflexes,
        gk.attrs.diving,
        gk.attrs.handling,
        gk.attrs.one_on_ones,
        gk.attrs.gk_positioning,
      ]) * effectiveness(gk)
    : 50;

  const setPieces = avg(team.players.map((p) => p.attrs.free_kicks));

  return { attack, midfield, defense, keeper, setPieces };
}

function emptyStats(): EnginePlayerStats {
  return {
    goals: 0,
    assists: 0,
    shots: 0,
    shotsOnTarget: 0,
    keyPasses: 0,
    tackles: 0,
    saves: 0,
    rating: 6,
  };
}

function pickShooter(rng: RNG, players: EnginePlayer[]): EnginePlayer {
  const weights = players.map((p) => {
    const g = positionGroup(p.slot);
    const base = g === "ATT" ? 4 : g === "MID" ? 1.6 : g === "DEF" ? 0.35 : 0.02;
    return base * (0.5 + p.attrs.finishing / 100) * (0.5 + p.attrs.positioning / 100);
  });
  return weightedPick(rng, players, weights);
}

function pickAssister(rng: RNG, players: EnginePlayer[], excludeId: string): EnginePlayer | null {
  const candidates = players.filter((p) => p.playerId !== excludeId);
  if (candidates.length === 0) return null;
  const weights = candidates.map((p) => {
    const g = positionGroup(p.slot);
    const base = g === "ATT" ? 2.4 : g === "MID" ? 2.6 : g === "DEF" ? 0.5 : 0.05;
    return base * (0.4 + p.attrs.vision / 100) * (0.4 + p.attrs.passing / 100);
  });
  return weightedPick(rng, candidates, weights);
}

/** xG d'une occasion selon le tireur, la défense adverse et la qualité de l'occasion. */
function chanceXg(rng: RNG, shooter: EnginePlayer, oppDefense: number, big: boolean): number {
  const base = big ? 0.52 : 0.22;
  const quality = 0.65 + (shooter.attrs.finishing / 100) * 0.5;
  const defensivePressure = clamp(1.25 - oppDefense / 140, 0.6, 1.15);
  return clamp(base * quality * defensivePressure * (0.7 + rng() * 0.6), 0.02, 0.85);
}

export function simulateMatch(home: EngineTeam, away: EngineTeam, seed: string): MatchResult {
  const rng: RNG = rngFromString(seed);
  const hs = teamStrength(home);
  const as = teamStrength(away);

  // Avantage domicile.
  hs.attack *= 1.05;
  hs.midfield *= 1.05;

  const events: EngineEvent[] = [];
  const stats: Record<string, EnginePlayerStats> = {};
  for (const p of [...home.players, ...away.players]) stats[p.playerId] = emptyStats();

  // Possession : bataille des milieux + style de passe.
  const midTotal = hs.midfield + as.midfield;
  let possessionHome = clamp(
    50 + ((hs.midfield - as.midfield) / midTotal) * 90 + gaussian(rng) * 4,
    28,
    72,
  );
  if (home.tactic.passing_style === "short") possessionHome += 2;
  if (away.tactic.passing_style === "short") possessionHome -= 2;
  if (home.tactic.counter_attack) possessionHome -= 4;
  if (away.tactic.counter_attack) possessionHome += 4;
  possessionHome = Math.round(clamp(possessionHome, 25, 75));

  let homeScore = 0;
  let awayScore = 0;
  let homeXg = 0;
  let awayXg = 0;

  const PHASES = 15; // 6 minutes par phase
  const usedMinutes = new Set<number>();
  const minuteForPhase = (phase: number): number => {
    let minute = phase * 6 + 1 + Math.floor(rng() * 6);
    while (usedMinutes.has(minute)) minute = Math.min(minute + 1, 90);
    usedMinutes.add(minute);
    return minute;
  };

  for (let phase = 0; phase < PHASES; phase++) {
    const isHomePhase = rng() * 100 < possessionHome;
    const [attacking, defending, atkStr, defStr, oppKeeper] = isHomePhase
      ? ([home, away, hs, as, as.keeper] as const)
      : ([away, home, as, hs, hs.keeper] as const);

    // Probabilité de créer une occasion sur cette phase.
    const creation =
      (atkStr.attack + atkStr.midfield * 0.6) / (defStr.defense + defStr.midfield * 0.5 + 1);
    const chanceProb = clamp(0.34 + creation * 0.24, 0.14, 0.65);

    if (!chance(rng, chanceProb)) {
      // Occasionnellement : carton ou blessure sur phase sans occasion.
      if (chance(rng, 0.05)) {
        const minute = minuteForPhase(phase);
        const offender = defending.players[Math.floor(rng() * defending.players.length)]!;
        const s = stats[offender.playerId]!;
        s.tackles += 1;
        if (chance(rng, 0.12)) {
          events.push({
            minute,
            type: "red_card",
            clubId: defending.clubId,
            playerId: offender.playerId,
            secondaryPlayerId: null,
            detail: `${offender.name} écope d'un carton rouge`,
          });
          s.rating -= 2;
        } else {
          events.push({
            minute,
            type: "yellow_card",
            clubId: defending.clubId,
            playerId: offender.playerId,
            secondaryPlayerId: null,
            detail: `Carton jaune pour ${offender.name}`,
          });
          s.rating -= 0.2;
        }
      }
      continue;
    }

    const minute = minuteForPhase(phase);
    const shooter = pickShooter(rng, attacking.players);
    const big = chance(rng, 0.22);
    const xg = chanceXg(rng, shooter, defStr.defense, big);
    const shooterStats = stats[shooter.playerId]!;
    shooterStats.shots += 1;

    // Conversion : compare xG, sang-froid et niveau du gardien.
    const keeperFactor = clamp(oppKeeper / 75, 0.55, 1.25);
    const goalProb = clamp(
      (xg / keeperFactor) * (0.75 + (shooter.attrs.composure / 100) * 0.4),
      0.01,
      0.9,
    );

    if (chance(rng, goalProb)) {
      const assister = chance(rng, 0.62)
        ? pickAssister(rng, attacking.players, shooter.playerId)
        : null;
      if (attacking === home) homeScore += 1;
      else awayScore += 1;
      if (attacking === home) homeXg += xg;
      else awayXg += xg;
      shooterStats.goals += 1;
      shooterStats.shotsOnTarget += 1;
      shooterStats.rating += 1.1;
      let secondaryId: string | null = null;
      if (assister) {
        secondaryId = assister.playerId;
        const a = stats[assister.playerId]!;
        a.assists += 1;
        a.keyPasses += 1;
        a.rating += 0.7;
      }
      events.push({
        minute,
        type: "goal",
        clubId: attacking.clubId,
        playerId: shooter.playerId,
        secondaryPlayerId: secondaryId,
        detail: assister
          ? `But de ${shooter.name} (passe : ${assister.name})`
          : `But de ${shooter.name}`,
        xg: Math.round(xg * 100) / 100,
      });
    } else {
      if (attacking === home) homeXg += xg;
      else awayXg += xg;
      const onTarget = chance(rng, 0.42 + (shooter.attrs.technique / 100) * 0.2);
      if (onTarget) {
        shooterStats.shotsOnTarget += 1;
        shooterStats.rating += 0.15;
        const gk = defending.players.find((p) => p.slot === "GK");
        if (gk) {
          const gkStats = stats[gk.playerId]!;
          gkStats.saves += 1;
          gkStats.rating += 0.3;
        }
        events.push({
          minute,
          type: "shot_saved",
          clubId: attacking.clubId,
          playerId: shooter.playerId,
          secondaryPlayerId: null,
          detail: `Frappe de ${shooter.name} repoussée par le gardien`,
          xg: Math.round(xg * 100) / 100,
        });
      } else if (chance(rng, 0.35)) {
        shooterStats.rating -= 0.05;
        const blocker = defending.players[Math.floor(rng() * defending.players.length)]!;
        const b = stats[blocker.playerId]!;
        b.tackles += 1;
        b.rating += 0.15;
        events.push({
          minute,
          type: "shot_blocked",
          clubId: attacking.clubId,
          playerId: shooter.playerId,
          secondaryPlayerId: blocker.playerId,
          detail: `Tir de ${shooter.name} contré par ${blocker.name}`,
          xg: Math.round(xg * 100) / 100,
        });
      } else {
        shooterStats.rating -= 0.1;
        events.push({
          minute,
          type: "shot_off_target",
          clubId: attacking.clubId,
          playerId: shooter.playerId,
          secondaryPlayerId: null,
          detail: `${shooter.name} manque le cadre`,
          xg: Math.round(xg * 100) / 100,
        });
      }
    }

    // Passe clé même sans but pour le dernier passeur occasionnellement.
    if (chance(rng, 0.3)) {
      const creator = pickAssister(rng, attacking.players, shooter.playerId);
      if (creator) stats[creator.playerId]!.keyPasses += 1;
    }
  }

  // Blessures aléatoires légères (rare).
  for (const team of [home, away]) {
    if (chance(rng, 0.08)) {
      const victim = team.players[Math.floor(rng() * team.players.length)]!;
      events.push({
        minute: 10 + Math.floor(rng() * 80),
        type: "injury",
        clubId: team.clubId,
        playerId: victim.playerId,
        secondaryPlayerId: null,
        detail: `${victim.name} se blesse`,
      });
      stats[victim.playerId]!.rating -= 0.5;
    }
  }

  // Normalisation des notes entre 4 et 9.5, un chiffre après la virgule.
  for (const id of Object.keys(stats)) {
    const s = stats[id]!;
    s.rating = Math.round(clamp(s.rating, 4, 9.5) * 10) / 10;
  }

  return {
    homeScore,
    awayScore,
    homeXg: Math.round(homeXg * 100) / 100,
    awayXg: Math.round(awayXg * 100) / 100,
    possessionHome,
    events: events.sort((a, b) => a.minute - b.minute),
    stats,
  };
}
