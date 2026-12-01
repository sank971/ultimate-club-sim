// Moteur de match déterministe v2 : simulation minute par minute avec xG.
//
// Entrées : deux équipes (11 titulaires + remplaçants), leurs tactiques, une graine.
// Sorties : score, xG, possession, événements, statistiques, notes et condition
// de fin de match de chaque joueur utilisé, tirs au but éventuels.
//
// Principes :
// - les lignes (attaque, création, récupération, défense) sont calculées à
//   partir des attributs individuels pondérés par le rôle de chaque poste ;
// - la condition baisse pendant le match (endurance, pressing, tempo) et réduit
//   l'efficacité : le pressing haut use, les remplacements comptent ;
// - un carton rouge ou une blessure sans remplaçant laisse l'équipe à dix ;
// - chaque réglage tactique a un bénéfice et un coût, et certains se répondent
//   (contre-attaque contre ligne haute, jeu direct contre pressing haut...) ;
// - le score influence le comportement : l'équipe menée pousse en fin de match.

import type { RNG } from "./rng";
import { rngFromString, gaussian, chance, clamp, weightedPick } from "./rng";
import type { PositionCode, TacticSettings } from "./positions";
import { FORMATIONS, positionCompatibility, positionGroup } from "./positions";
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
  /** Moral 1-99 (65 si inconnu). */
  morale?: number;
  /** Fatigue accumulée 0-100 : augmente le risque de blessure. */
  fatigue?: number;
  /** Multiplicateur de risque de blessure (joueur infiltré, mal remis...). */
  injuryRisk?: number;
  attrs: GeneratedPlayerAttributes;
}

export interface EngineTeam {
  clubId: string;
  tactic: TacticSettings;
  /** Onze de départ (le moteur tolère une équipe incomplète). */
  players: EnginePlayer[];
  /** Remplaçants disponibles (7 au maximum sont utilisés). */
  bench?: EnginePlayer[];
  home: boolean;
  /** Boost de motivation temporaire, appliqué uniquement à ce match (0-5 %). */
  motivationBoost?: number;
}

export type EngineEventType =
  | "goal"
  | "penalty_goal"
  | "penalty_missed"
  | "shot_saved"
  | "shot_off_target"
  | "shot_blocked"
  | "yellow_card"
  | "red_card"
  | "injury"
  | "substitution"
  | "tactic_change";

export interface EngineEvent {
  minute: number;
  type: EngineEventType;
  clubId: string;
  playerId: string | null;
  secondaryPlayerId: string | null;
  detail: string | null;
  xg?: number;
  /** Blessure : choc (faute subie) ou lésion musculaire. */
  cause?: "contact" | "muscle";
  /** Rang de la minute jouée (temps additionnel compris) : 1 à totalTicks. */
  tick?: number;
}

export interface EnginePlayerStats {
  clubId: string;
  slot: PositionCode;
  started: boolean;
  minutes: number;
  goals: number;
  assists: number;
  shots: number;
  shotsOnTarget: number;
  keyPasses: number;
  tackles: number;
  saves: number;
  yellowCards: number;
  redCards: number;
  rating: number;
  /** Condition à la sortie du terrain ou au coup de sifflet final. */
  endCondition: number;
}

/** Décision du manager en cours de match, appliquée au début du tick indiqué. */
export type MatchIntervention =
  | { tick: number; clubId: string; kind: "substitution"; outId: string; inId: string }
  | { tick: number; clubId: string; kind: "tactic"; tactic: Partial<TacticSettings> }
  | { tick: number; clubId: string; kind: "swap"; playerA: string; playerB: string }
  | { tick: number; clubId: string; kind: "mode"; mode: "auto" | "manual" };

export interface LivePlayerState {
  playerId: string;
  name: string;
  slot: PositionCode;
  primary: PositionCode;
  overall: number;
  condition: number;
  /** Note provisoire (définitive au coup de sifflet final). */
  rating: number;
  yellowCards: number;
}

export interface LiveSideState {
  clubId: string;
  score: number;
  xg: number;
  shots: number;
  shotsOnTarget: number;
  subsLeft: number;
  /** Changements laissés au manager (sinon l'adjoint décide). */
  manual: boolean;
  tactic: TacticSettings;
  onPitch: LivePlayerState[];
  bench: Array<Omit<LivePlayerState, "slot" | "rating" | "yellowCards">>;
}

/** État du match à un instant donné (match en direct). */
export interface LiveState {
  tick: number;
  totalTicks: number;
  /** Dernier tick de la première mi-temps (temps additionnel compris). */
  halfTimeTick: number;
  finished: boolean;
  possessionHome: number;
  home: LiveSideState;
  away: LiveSideState;
}

export interface MatchResult {
  homeScore: number;
  awayScore: number;
  homeXg: number;
  awayXg: number;
  possessionHome: number;
  events: EngineEvent[];
  /** Statistiques de chaque joueur entré en jeu (titulaires et remplaçants). */
  stats: Record<string, EnginePlayerStats>;
  /** Séance de tirs au but (match à élimination directe terminé à égalité). */
  penalties?: { home: number; away: number };
  /** État au dernier tick simulé (final si le match est terminé). */
  live: LiveState;
  /** Décisions impossibles à appliquer (joueur absent, plus de changement...). */
  rejected: Array<{ intervention: MatchIntervention; reason: string }>;
}

export interface SimulateOptions {
  /** Match à élimination directe : une égalité se règle aux tirs au but. */
  knockout?: boolean;
  /** Décisions du manager pendant le match. */
  interventions?: readonly MatchIntervention[];
  /** Clubs dirigés à la main : ni changements de fraîcheur ni consignes de
   * l'adjoint (les blessés restent remplacés automatiquement). */
  manualClubIds?: readonly string[];
  /** Match en direct : la simulation s'arrête après ce tick (0 = avant le
   * coup d'envoi). Le même tirage aléatoire rejoue exactement le début. */
  stopAfterTick?: number;
}

/** Libellé de minute d'un tick (« 45+2' », « 90+3' »). */
export function tickLabel(tick: number, halfTimeTick: number): string {
  if (tick <= halfTimeTick) return tick <= 45 ? `${tick}'` : `45+${tick - 45}'`;
  const minute = 45 + (tick - halfTimeTick);
  return minute <= 90 ? `${minute}'` : `90+${minute - 90}'`;
}

// ---------------------------------------------------------------------------
// Constantes de calibrage (validées par simulation : ~2,7 buts, ~25 tirs,
// ~3,5 cartons jaunes par match, avantage du terrain ~45/26/29).
// ---------------------------------------------------------------------------

const BASE_ATTACK_RATE = 0.31;
const BASE_BIG_CHANCE = 0.085;
const MAX_SUBS = 5;
const BASE_CARD_RATE = 0.031;
const BASE_INJURY_RATE = 0.00012;
/** Probabilité que le joueur victime d'une faute avertie se blesse. */
const CONTACT_INJURY_CHANCE = 0.085;
const XG_EVENT_THRESHOLD = 0.12;

type Unit = "atk" | "cre" | "mid" | "def";
type UnitValues = Record<Unit, number>;
const UNITS: readonly Unit[] = ["atk", "cre", "mid", "def"];

/** Contribution de chaque poste aux lignes de l'équipe. */
const ROLE_WEIGHTS: Record<PositionCode, UnitValues> = {
  GK: { atk: 0, cre: 0, mid: 0, def: 0 },
  CB: { atk: 0.03, cre: 0.1, mid: 0.15, def: 1 },
  RB: { atk: 0.25, cre: 0.3, mid: 0.3, def: 0.75 },
  LB: { atk: 0.25, cre: 0.3, mid: 0.3, def: 0.75 },
  DM: { atk: 0.1, cre: 0.6, mid: 1, def: 0.45 },
  CM: { atk: 0.3, cre: 1, mid: 0.8, def: 0.2 },
  RM: { atk: 0.6, cre: 0.7, mid: 0.5, def: 0.15 },
  LM: { atk: 0.6, cre: 0.7, mid: 0.5, def: 0.15 },
  AM: { atk: 0.8, cre: 1, mid: 0.3, def: 0.05 },
  RW: { atk: 1, cre: 0.5, mid: 0.15, def: 0.05 },
  LW: { atk: 1, cre: 0.5, mid: 0.15, def: 0.05 },
  ST: { atk: 1, cre: 0.25, mid: 0.1, def: 0.02 },
};

/** Poids de référence (4-4-2 complet) : une formation plus défensive couvre
 * mieux sa défense mais moins son attaque, et un joueur en moins se ressent. */
const REFERENCE_WEIGHTS: UnitValues = (() => {
  const ref: UnitValues = { atk: 0, cre: 0, mid: 0, def: 0 };
  for (const slot of FORMATIONS["4-4-2"] ?? []) {
    for (const u of UNITS) ref[u] += ROLE_WEIGHTS[slot.pos][u];
  }
  return ref;
})();

const WIDE_SLOTS = new Set<PositionCode>(["RB", "LB", "RM", "LM", "RW", "LW"]);

function unitSkills(a: GeneratedPlayerAttributes): UnitValues {
  return {
    atk:
      0.22 * a.finishing +
      0.14 * a.composure +
      0.12 * a.dribbling +
      0.12 * a.first_touch +
      0.1 * a.technique +
      0.1 * a.pace +
      0.08 * a.acceleration +
      0.12 * a.positioning,
    cre:
      0.3 * a.passing +
      0.25 * a.vision +
      0.15 * a.technique +
      0.15 * a.first_touch +
      0.15 * a.decisions,
    mid:
      0.18 * a.tackling +
      0.18 * a.anticipation +
      0.14 * a.positioning +
      0.14 * a.stamina +
      0.14 * a.decisions +
      0.1 * a.strength +
      0.12 * a.first_touch,
    def:
      0.22 * a.tackling +
      0.2 * a.positioning +
      0.16 * a.anticipation +
      0.14 * a.concentration +
      0.1 * a.strength +
      0.1 * a.pace +
      0.08 * a.aerial_ability,
  };
}

function goalkeeping(a: GeneratedPlayerAttributes): number {
  return (a.reflexes + a.diving + a.handling + a.one_on_ones + a.gk_positioning) / 5;
}

function aerial(a: GeneratedPlayerAttributes): number {
  return 0.45 * a.aerial_ability + 0.3 * a.jumping + 0.25 * a.strength;
}

function avg(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length;
}

// ---------------------------------------------------------------------------
// Tactique : bénéfices, coûts et interactions entre les deux plans de jeu.
// ---------------------------------------------------------------------------

interface TacticalMods {
  /** Fréquence de nos attaques. */
  attackRate: number;
  /** Qualité (xG) de nos occasions. */
  chanceQuality: number;
  /** Fréquence des attaques adverses. */
  concedeRate: number;
  /** Qualité (xG) des occasions adverses. */
  concedeQuality: number;
  /** Points de possession. */
  possession: number;
  /** Usure physique. */
  drain: number;
  foulRate: number;
  cornerRate: number;
  /** Part de nos attaques jouées en transition rapide. */
  transition: number;
  longShots: number;
}

function directness(t: TacticSettings): number {
  const v = (x: string) => (x === "short" ? -1 : x === "long" || x === "direct" ? 1 : 0);
  return v(t.build_up) + v(t.passing_style);
}

function tacticalMods(
  own: TacticSettings,
  opp: TacticSettings,
  ownAttackPace: number,
  oppDefencePace: number,
): TacticalMods {
  const m: TacticalMods = {
    attackRate: 1,
    chanceQuality: 1,
    concedeRate: 1,
    concedeQuality: 1,
    possession: 0,
    drain: 1,
    foulRate: 1,
    cornerRate: 1,
    transition: own.counter_attack ? 0.3 : 0.12,
    longShots: 1,
  };
  const dir = directness(own);
  const oppDir = directness(opp);

  // Mentalité : plus d'attaques, mais davantage d'espaces laissés.
  if (own.mentality === "attacking") {
    m.attackRate *= 1.14;
    m.concedeRate *= 1.06;
    m.concedeQuality *= 1.12;
    m.possession += 2;
  } else if (own.mentality === "defensive") {
    m.attackRate *= 0.88;
    m.concedeRate *= 0.92;
    m.concedeQuality *= 0.88;
    m.possession -= 2;
  }

  // Pressing : gêne la relance adverse (sauf jeu long) mais use et fait fauter.
  if (own.pressing === "high") {
    m.possession += 3;
    m.drain *= 1.4;
    m.foulRate *= 1.2;
    m.concedeRate *= oppDir >= 1 ? 1.02 : 0.95;
    if (oppDir <= -1) m.attackRate *= 1.06; // ballons récupérés haut
  } else if (own.pressing === "low") {
    m.possession -= 3;
    m.drain *= 0.85;
    m.foulRate *= 0.85;
    m.concedeRate *= 1.03;
    m.concedeQuality *= 0.93;
  }

  // Ligne défensive : haute = bloc compact mais espace dans le dos.
  if (own.defensive_line === "high") {
    m.concedeRate *= 0.95;
    m.possession += 1;
  } else if (own.defensive_line === "deep") {
    m.concedeRate *= 1.05;
    m.concedeQuality *= 0.85;
    m.attackRate *= 0.96;
    m.possession -= 2;
  }

  // Tempo : plus d'actions, mais moins construites.
  if (own.tempo === "fast") {
    m.attackRate *= 1.1;
    m.chanceQuality *= 0.95;
    m.possession -= 2;
    m.drain *= 1.1;
  } else if (own.tempo === "slow") {
    m.attackRate *= 0.9;
    m.chanceQuality *= 1.06;
    m.possession += 3;
    m.drain *= 0.92;
  }

  // Largeur : centres et corners contre jeu axial plus précis.
  if (own.width === "wide") {
    m.cornerRate *= 1.35;
    m.chanceQuality *= 0.97;
    m.concedeRate *= 1.02;
  } else if (own.width === "narrow") {
    m.cornerRate *= 0.8;
    m.chanceQuality *= 1.03;
    m.attackRate *= 0.96;
    m.concedeRate *= 0.97;
  }

  // Construction : jeu court = possession et précision ; jeu direct = vitesse.
  m.possession -= dir * 2.5;
  m.attackRate *= 1 + dir * 0.03;
  m.chanceQuality *= 1 - dir * 0.025;

  // Contre-attaque : on laisse le ballon, on reste en place et on frappe
  // en transition.
  if (own.counter_attack) {
    m.possession -= 5;
    m.concedeRate *= 0.97;
  }

  // Transitions : elles profitent d'une ligne haute adverse si nos attaquants
  // vont plus vite que leurs défenseurs, et d'un adversaire qui se découvre.
  const paceEdge = clamp(ownAttackPace / Math.max(oppDefencePace, 1), 0.8, 1.3);
  if (opp.defensive_line === "high") m.transition *= 1.6 * paceEdge;
  else if (opp.defensive_line === "deep") m.transition *= 0.6;
  if (opp.mentality === "attacking") m.transition *= 1.25;
  if (opp.pressing === "high" && dir >= 1) m.transition *= 1.2;
  if (dir >= 1) m.transition *= 1.15;
  m.transition = clamp(m.transition, 0.04, 0.6);

  // Face à un bloc bas, on tente davantage de loin.
  if (opp.defensive_line === "deep" || opp.pressing === "low") m.longShots *= 1.4;

  return m;
}

// ---------------------------------------------------------------------------
// État du match.
// ---------------------------------------------------------------------------

interface LivePlayer {
  p: EnginePlayer;
  slot: PositionCode;
  cond: number;
  skills: UnitValues;
  enteredAt: number;
}

interface Side {
  team: EngineTeam;
  /** Consignes en vigueur (modifiables en cours de match). */
  tactic: TacticSettings;
  manual: boolean;
  name: "home" | "away";
  onPitch: LivePlayer[];
  bench: EnginePlayer[];
  subsLeft: number;
  score: number;
  xg: number;
  units: UnitValues;
  keeper: number;
  mods: TacticalMods;
  baseDrain: number;
  aggression: number;
}

interface PlayerTrack {
  stats: EnginePlayerStats;
  conceded: number;
  baseOverall: number;
}

function liveFrom(p: EnginePlayer, slot: PositionCode, minute: number): LivePlayer {
  return {
    p,
    slot,
    cond: clamp(p.condition, 1, 100),
    skills: unitSkills(p.attrs),
    enteredAt: minute,
  };
}

/** Efficacité d'un joueur : adéquation au poste × état physique et mental. */
function effectiveness(lp: LivePlayer): number {
  const compat = positionCompatibility(lp.slot, lp.p.primary, lp.p.secondary);
  const morale = lp.p.morale ?? 65;
  const fit = 0.55 * (lp.cond / 100) + 0.3 * (lp.p.form / 100) + 0.15 * (morale / 100);
  return compat * (0.7 + 0.3 * fit);
}

function recomputeUnits(side: Side): void {
  const units: UnitValues = { atk: 0, cre: 0, mid: 0, def: 0 };
  for (const u of UNITS) {
    let weighted = 0;
    let weights = 0;
    for (const lp of side.onPitch) {
      const w = ROLE_WEIGHTS[lp.slot][u];
      if (w <= 0) continue;
      weighted += w * lp.skills[u] * effectiveness(lp);
      weights += w;
    }
    const average = weights > 0 ? weighted / weights : 20;
    const coverage = weights / REFERENCE_WEIGHTS[u];
    units[u] = average * Math.pow(Math.max(coverage, 0.05), 0.4);
  }
  const home = side.team.home ? 1.015 : 1;
  const motivation = 1 + clamp(side.team.motivationBoost ?? 0, 0, 5) / 100;
  for (const u of UNITS) units[u] *= home * motivation;
  side.units = units;

  const gk = side.onPitch.find((lp) => lp.slot === "GK");
  side.keeper = gk ? goalkeeping(gk.p.attrs) * effectiveness(gk) : 15;
}

function sideFrom(team: EngineTeam, name: "home" | "away", manual: boolean): Side {
  const onPitch = team.players.map((p) => liveFrom(p, p.slot, 0));
  const side: Side = {
    team,
    tactic: { ...team.tactic },
    manual,
    name,
    onPitch,
    bench: (team.bench ?? []).slice(0, 7),
    subsLeft: MAX_SUBS,
    score: 0,
    xg: 0,
    units: { atk: 0, cre: 0, mid: 0, def: 0 },
    keeper: 0,
    mods: tacticalMods(team.tactic, team.tactic, 1, 1),
    baseDrain: 0,
    aggression: avg(onPitch.map((lp) => lp.p.attrs.aggression)),
  };
  ensureKeeper(side);
  recomputeUnits(side);
  return side;
}

/** Sans gardien sur le terrain, le joueur le plus apte prend les gants. */
function ensureKeeper(side: Side): void {
  if (side.onPitch.length === 0 || side.onPitch.some((lp) => lp.slot === "GK")) return;
  const best = [...side.onPitch].sort(
    (a, b) => goalkeeping(b.p.attrs) - goalkeeping(a.p.attrs),
  )[0]!;
  best.slot = "GK";
}

function attackingPace(side: Side): number {
  const fwd = side.onPitch.filter((lp) => ROLE_WEIGHTS[lp.slot].atk >= 0.6);
  return avg(fwd.map((lp) => (lp.p.attrs.pace + lp.p.attrs.acceleration) / 2)) || 50;
}

function defensivePace(side: Side): number {
  const back = side.onPitch.filter((lp) => positionGroup(lp.slot) === "DEF");
  return avg(back.map((lp) => (lp.p.attrs.pace + lp.p.attrs.acceleration) / 2)) || 50;
}

// ---------------------------------------------------------------------------
// Choix des acteurs.
// ---------------------------------------------------------------------------

function pickShooter(rng: RNG, side: Side): LivePlayer {
  const weights = side.onPitch.map((lp) => {
    const a = lp.p.attrs;
    const role = ROLE_WEIGHTS[lp.slot].atk + (lp.slot === "GK" ? 0 : 0.04);
    return role * (0.5 + a.finishing / 100) * (0.5 + a.positioning / 100) * effectiveness(lp);
  });
  return weightedPick(rng, side.onPitch, weights);
}

function pickHeader(rng: RNG, side: Side): LivePlayer {
  const weights = side.onPitch.map((lp) => {
    if (lp.slot === "GK") return 0.001;
    const role = ROLE_WEIGHTS[lp.slot].atk + (lp.slot === "CB" ? 0.45 : 0.1);
    return role * Math.pow(aerial(lp.p.attrs) / 60, 2);
  });
  return weightedPick(rng, side.onPitch, weights);
}

function pickCreator(rng: RNG, side: Side, excludeId: string): LivePlayer | null {
  const candidates = side.onPitch.filter((lp) => lp.p.playerId !== excludeId);
  if (candidates.length === 0) return null;
  const wide = side.tactic.width === "wide";
  const weights = candidates.map((lp) => {
    const a = lp.p.attrs;
    let w = (ROLE_WEIGHTS[lp.slot].cre + 0.02) * (0.4 + a.vision / 100) * (0.4 + a.passing / 100);
    if (WIDE_SLOTS.has(lp.slot)) w *= (wide ? 0.7 : 0.4) + a.crossing / 100;
    return w;
  });
  return weightedPick(rng, candidates, weights);
}

function pickDefender(rng: RNG, side: Side): LivePlayer {
  const weights = side.onPitch.map(
    (lp) => (ROLE_WEIGHTS[lp.slot].def + 0.05) * (0.4 + lp.p.attrs.tackling / 100),
  );
  return weightedPick(rng, side.onPitch, weights);
}

function pickFouler(rng: RNG, side: Side): LivePlayer {
  const weights = side.onPitch.map((lp) => {
    if (lp.slot === "GK") return 0.02;
    const r = ROLE_WEIGHTS[lp.slot];
    return (r.def + r.mid * 0.6 + 0.1) * (0.3 + lp.p.attrs.aggression / 60);
  });
  return weightedPick(rng, side.onPitch, weights);
}

function bestBy(side: Side, score: (lp: LivePlayer) => number): LivePlayer | null {
  let best: LivePlayer | null = null;
  let bestScore = -Infinity;
  for (const lp of side.onPitch) {
    const s = score(lp);
    if (s > bestScore) {
      bestScore = s;
      best = lp;
    }
  }
  return best;
}

function penaltyConversion(taker: EnginePlayer, keeper: number): number {
  const a = taker.attrs;
  return clamp(
    0.6 + (a.penalties - 50) / 250 + (a.composure - 50) / 400 - (keeper - 60) / 300,
    0.5,
    0.92,
  );
}

// ---------------------------------------------------------------------------
// Simulation.
// ---------------------------------------------------------------------------

export function simulateMatch(
  home: EngineTeam,
  away: EngineTeam,
  seed: string,
  options: SimulateOptions = {},
): MatchResult {
  const rng: RNG = rngFromString(seed);
  const manual = new Set(options.manualClubIds ?? []);
  const H = sideFrom(home, "home", manual.has(home.clubId));
  const A = sideFrom(away, "away", manual.has(away.clubId));
  const opponent = (s: Side) => (s === H ? A : H);
  const sideOf = (clubId: string) =>
    clubId === home.clubId ? H : clubId === away.clubId ? A : null;

  const refreshMods = () => {
    H.mods = tacticalMods(H.tactic, A.tactic, attackingPace(H), defensivePace(A));
    A.mods = tacticalMods(A.tactic, H.tactic, attackingPace(A), defensivePace(H));
    for (const s of [H, A]) s.baseDrain = 0.29 * s.mods.drain;
  };
  refreshMods();
  /** Rang de la minute en cours (temps additionnel compris). */
  let clock = 0;

  const events: EngineEvent[] = [];
  const tracks = new Map<string, PlayerTrack>();
  const track = (lp: LivePlayer, side: Side, started: boolean): PlayerTrack => {
    let t = tracks.get(lp.p.playerId);
    if (!t) {
      t = {
        stats: {
          clubId: side.team.clubId,
          slot: lp.slot,
          started,
          minutes: 0,
          goals: 0,
          assists: 0,
          shots: 0,
          shotsOnTarget: 0,
          keyPasses: 0,
          tackles: 0,
          saves: 0,
          yellowCards: 0,
          redCards: 0,
          rating: 6.3,
          endCondition: lp.cond,
        },
        conceded: 0,
        baseOverall: lp.p.overall,
      };
      tracks.set(lp.p.playerId, t);
    }
    return t;
  };
  for (const s of [H, A]) for (const lp of s.onPitch) track(lp, s, true);
  const st = (lp: LivePlayer) => tracks.get(lp.p.playerId)!.stats;

  const push = (
    minute: number,
    type: EngineEventType,
    side: Side,
    playerId: string | null,
    secondaryPlayerId: string | null,
    detail: string,
    xg?: number,
  ) => {
    const e: EngineEvent = {
      minute,
      type,
      clubId: side.team.clubId,
      playerId,
      secondaryPlayerId,
      detail,
    };
    if (xg !== undefined) e.xg = Math.round(xg * 100) / 100;
    e.tick = clock;
    events.push(e);
  };

  /** Fait sortir un joueur (remplacement, blessure ou expulsion). */
  const leave = (side: Side, lp: LivePlayer, minute: number) => {
    const s = st(lp);
    s.minutes = Math.max(0, minute - lp.enteredAt);
    s.endCondition = Math.round(lp.cond);
    side.onPitch = side.onPitch.filter((x) => x !== lp);
  };

  /** Meilleur remplaçant pour un poste donné. */
  const bestSub = (side: Side, slot: PositionCode): EnginePlayer | null => {
    let best: EnginePlayer | null = null;
    let bestScore = -1;
    for (const p of side.bench) {
      const compat = positionCompatibility(slot, p.primary, p.secondary);
      const score = p.overall * compat * (0.7 + 0.3 * (p.condition / 100));
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    return best;
  };

  const substitute = (
    side: Side,
    out: LivePlayer,
    incoming: EnginePlayer,
    minute: number,
    reason: string,
  ) => {
    const slot = out.slot;
    leave(side, out, minute);
    side.bench = side.bench.filter((p) => p.playerId !== incoming.playerId);
    side.subsLeft -= 1;
    const lp = liveFrom(incoming, slot, minute);
    side.onPitch.push(lp);
    track(lp, side, false);
    push(
      minute,
      "substitution",
      side,
      incoming.playerId,
      out.p.playerId,
      `${incoming.name} remplace ${out.p.name}${reason}`,
    );
  };

  /** Remplace un joueur blessé, ou laisse l'équipe à dix. */
  const handleInjury = (
    side: Side,
    lp: LivePlayer,
    minute: number,
    cause: "contact" | "muscle",
  ) => {
    push(
      minute,
      "injury",
      side,
      lp.p.playerId,
      null,
      cause === "contact" ? `${lp.p.name} se blesse sur un choc` : `${lp.p.name} se blesse`,
    );
    events[events.length - 1]!.cause = cause;
    st(lp).rating -= 0.2;
    const sub = side.subsLeft > 0 ? bestSub(side, lp.slot) : null;
    if (sub) substitute(side, lp, sub, minute, " (blessure)");
    else {
      leave(side, lp, minute);
      ensureKeeper(side);
    }
    recomputeUnits(side);
  };

  /** La victime d'une faute peut sortir sur blessure. */
  const contactInjury = (side: Side, minute: number, probability: number) => {
    if (side.onPitch.length === 0) return;
    const victim = pickShooter(rng, side);
    if (chance(rng, probability * (victim.p.injuryRisk ?? 1))) {
      handleInjury(side, victim, minute, "contact");
    }
  };

  /** Expulsion : l'équipe joue à dix ; un gardien exclu est remplacé si possible. */
  const sendOff = (side: Side, lp: LivePlayer, minute: number, detail: string) => {
    const s = st(lp);
    s.redCards += 1;
    s.rating -= 1.5;
    push(minute, "red_card", side, lp.p.playerId, null, detail);
    const wasKeeper = lp.slot === "GK";
    leave(side, lp, minute);
    if (wasKeeper && side.subsLeft > 0) {
      const gk = side.bench.find((p) => p.primary === "GK");
      const outfield = bestBy(side, (x) => (x.slot === "GK" ? -Infinity : -x.p.overall));
      if (gk && outfield) {
        outfield.slot = "GK"; // le remplaçant prend la place dans le but
        substitute(side, outfield, gk, minute, " (gardien expulsé)");
      }
    }
    ensureKeeper(side);
    recomputeUnits(side);
  };

  const book = (side: Side, lp: LivePlayer, minute: number, directRedChance: number) => {
    const s = st(lp);
    // Un joueur déjà averti se retient le plus souvent.
    if (s.yellowCards > 0 && !chance(rng, 0.25)) return;
    if (chance(rng, directRedChance)) {
      sendOff(side, lp, minute, `Carton rouge direct pour ${lp.p.name}`);
      return;
    }
    s.yellowCards += 1;
    s.rating -= 0.3;
    push(minute, "yellow_card", side, lp.p.playerId, null, `Carton jaune pour ${lp.p.name}`);
    if (s.yellowCards >= 2) {
      sendOff(side, lp, minute, `${lp.p.name} est expulsé (second avertissement)`);
    }
  };

  const scoreGoal = (
    side: Side,
    shooter: LivePlayer,
    assister: LivePlayer | null,
    minute: number,
    xg: number,
    type: "goal" | "penalty_goal",
    how: string,
  ) => {
    side.score += 1;
    const s = st(shooter);
    s.goals += 1;
    s.shotsOnTarget += 1;
    s.rating += type === "penalty_goal" ? 0.7 : 1.0;
    if (assister) {
      const a = st(assister);
      a.assists += 1;
      a.keyPasses += 1;
      a.rating += 0.6;
    }
    const def = opponent(side);
    for (const lp of def.onPitch) {
      const t = tracks.get(lp.p.playerId)!;
      t.conceded += 1;
    }
    push(
      minute,
      type,
      side,
      shooter.p.playerId,
      assister?.p.playerId ?? null,
      type === "penalty_goal"
        ? `${shooter.p.name} transforme le penalty`
        : assister
          ? `But de ${shooter.p.name}${how} (passe : ${assister.p.name})`
          : `But de ${shooter.p.name}${how}`,
      xg,
    );
  };

  /** Résout une frappe : but, arrêt, contre ou à côté. */
  const resolveShot = (
    side: Side,
    shooter: LivePlayer,
    assister: LivePlayer | null,
    minute: number,
    xg: number,
    how: string,
  ) => {
    const def = opponent(side);
    side.xg += xg;
    const s = st(shooter);
    s.shots += 1;
    const keeperMod = clamp(Math.pow(68 / Math.max(def.keeper, 1), 1.2), 0.6, 1.7);
    const finish = 0.92 + (shooter.p.attrs.composure / 100) * 0.15;
    const goalProb = clamp(xg * keeperMod * finish, 0.005, 0.95);
    if (chance(rng, goalProb)) {
      scoreGoal(side, shooter, assister, minute, xg, "goal", how);
      return;
    }
    if (assister) st(assister).keyPasses += 1;
    const notable = xg >= XG_EVENT_THRESHOLD;
    const onTarget = chance(
      rng,
      clamp(0.24 + xg * 0.45 + (shooter.p.attrs.technique - 60) / 400, 0.12, 0.7),
    );
    if (onTarget) {
      s.shotsOnTarget += 1;
      s.rating += 0.1;
      const gk = def.onPitch.find((lp) => lp.slot === "GK");
      if (gk) {
        const g = st(gk);
        g.saves += 1;
        g.rating += 0.22 + xg * 0.6;
      }
      if (notable)
        push(
          minute,
          "shot_saved",
          side,
          shooter.p.playerId,
          null,
          `Frappe de ${shooter.p.name} repoussée par le gardien`,
          xg,
        );
    } else if (chance(rng, 0.32)) {
      const blocker = pickDefender(rng, def);
      const b = st(blocker);
      b.tackles += 1;
      b.rating += 0.1;
      if (notable)
        push(
          minute,
          "shot_blocked",
          side,
          shooter.p.playerId,
          blocker.p.playerId,
          `Tir de ${shooter.p.name} contré par ${blocker.p.name}`,
          xg,
        );
    } else {
      s.rating -= 0.05 + (xg > 0.3 ? 0.2 : 0);
      if (notable)
        push(
          minute,
          "shot_off_target",
          side,
          shooter.p.playerId,
          null,
          `${shooter.p.name} manque le cadre`,
          xg,
        );
    }
  };

  const takePenalty = (side: Side, minute: number) => {
    const def = opponent(side);
    const taker = bestBy(side, (lp) => lp.p.attrs.penalties + lp.p.attrs.composure * 0.3);
    if (!taker) return;
    const xg = 0.76;
    side.xg += xg;
    const s = st(taker);
    s.shots += 1;
    if (chance(rng, penaltyConversion(taker.p, def.keeper))) {
      scoreGoal(side, taker, null, minute, xg, "penalty_goal", "");
    } else {
      s.rating -= 0.5;
      const saved = chance(rng, 0.6);
      if (saved) {
        s.shotsOnTarget += 1;
        const gk = def.onPitch.find((lp) => lp.slot === "GK");
        if (gk) {
          const g = st(gk);
          g.saves += 1;
          g.rating += 0.8;
        }
      }
      push(
        minute,
        "penalty_missed",
        side,
        taker.p.playerId,
        null,
        saved ? `Penalty de ${taker.p.name} arrêté` : `${taker.p.name} manque son penalty`,
        xg,
      );
    }
  };

  /** Une attaque placée ou en transition. */
  const attack = (side: Side, minute: number, factors: MinuteFactors) => {
    const def = opponent(side);
    const transition = chance(rng, side.mods.transition);
    const foulMod = def.mods.foulRate * (def.team.home ? 1 : 1.08);
    const roll = rng();
    const pPen = 0.0125 * foulMod;
    const pFreeKick = 0.06 * foulMod;
    const pCorner = 0.22 * side.mods.cornerRate;
    const pShot = 0.62;

    if (roll < pPen) {
      const fouler = pickFouler(rng, def);
      st(fouler).rating -= 0.4;
      if (chance(rng, 0.45)) book(def, fouler, minute, transition ? 0.1 : 0.03);
      contactInjury(side, minute, 0.05);
      takePenalty(side, minute);
      return;
    }
    if (roll < pPen + pFreeKick) {
      const fouler = pickFouler(rng, def);
      if (chance(rng, 0.35)) book(def, fouler, minute, 0.02);
      contactInjury(side, minute, 0.03);
      if (!side.onPitch.length || !def.onPitch.length) return;
      const taker = bestBy(side, (lp) => lp.p.attrs.free_kicks);
      if (taker && chance(rng, 0.5)) {
        const xg = clamp(0.035 + (taker.p.attrs.free_kicks / 100) * 0.05, 0.03, 0.1);
        resolveShot(side, taker, null, minute, xg, " sur coup franc direct");
      } else if (taker) {
        setPieceHeader(side, taker, minute, 0.4);
      }
      return;
    }
    if (roll < pPen + pFreeKick + pCorner) {
      const taker = bestBy(side, (lp) => lp.p.attrs.crossing + lp.p.attrs.free_kicks * 0.3);
      if (taker) setPieceHeader(side, taker, minute, 0.33);
      return;
    }
    if (roll < pPen + pFreeKick + pCorner + pShot) {
      const ratio = factors.ratio;
      const paceEdge = clamp(attackingPace(side) / Math.max(defensivePace(def), 1), 0.8, 1.3);
      const bigProb = clamp(
        BASE_BIG_CHANCE * Math.pow(ratio, 0.8) + (transition ? 0.17 * paceEdge : 0),
        0.03,
        0.4,
      );
      const big = chance(rng, bigProb);
      const base = big ? 0.3 + rng() * 0.3 : 0.025 + Math.pow(rng(), 1.8) * 0.15;
      const shooter = pickShooter(rng, side);
      const shooterFactor = 0.8 + (shooter.skills.atk / 100) * 0.35;
      const defPressure = clamp(
        Math.pow(side.units.atk / Math.max(def.units.def, 1), 0.35),
        0.8,
        1.25,
      );
      const xg = clamp(
        base *
          shooterFactor *
          defPressure *
          side.mods.chanceQuality *
          def.mods.concedeQuality *
          factors.concedeQuality *
          (transition ? 1.08 : 1),
        0.01,
        0.85,
      );
      const assister = chance(rng, 0.78) ? pickCreator(rng, side, shooter.p.playerId) : null;
      resolveShot(side, shooter, assister, minute, xg, transition ? " en contre-attaque" : "");
      return;
    }
    // L'attaque échoue : récupération défensive.
    const defender = pickDefender(rng, def);
    const d = st(defender);
    d.tackles += 1;
    d.rating += 0.06;
  };

  /** Corner ou coup franc indirect : duel aérien dans la surface. */
  const setPieceHeader = (side: Side, taker: LivePlayer, minute: number, shotChance: number) => {
    if (!chance(rng, shotChance)) return;
    const def = opponent(side);
    const header = pickHeader(rng, side);
    const defAerial = avg(
      def.onPitch.filter((lp) => lp.slot !== "GK").map((lp) => aerial(lp.p.attrs)),
    );
    const edge = clamp(aerial(header.p.attrs) / Math.max(defAerial, 1), 0.7, 1.4);
    const xg = clamp((0.04 + rng() * 0.1) * edge, 0.02, 0.3);
    const assister = header.p.playerId !== taker.p.playerId ? taker : null;
    resolveShot(side, header, assister, minute, xg, " de la tête");
  };

  interface MinuteFactors {
    ratio: number;
    concedeQuality: number;
  }

  /** Remplacements de fraîcheur à partir de l'heure de jeu (adjoint). */
  const fatigueSubs = (side: Side, minute: number) => {
    if (side.manual || side.subsLeft <= 0 || side.bench.length === 0) return;
    const threshold = minute >= 75 ? 82 : 78;
    const tired = [...side.onPitch]
      .filter((lp) => lp.cond < threshold && lp.enteredAt === 0)
      .sort((a, b) => a.cond - b.cond);
    let changed = 0;
    for (const lp of tired) {
      if (changed >= 2 || side.subsLeft <= (minute < 75 ? 2 : 0)) break;
      if (!chance(rng, 0.6)) continue; // tous les entraîneurs ne réagissent pas
      const sub = bestSub(side, lp.slot);
      if (!sub) break;
      const current = lp.p.overall * effectiveness(lp);
      const fresh = liveFrom(sub, lp.slot, minute);
      if (sub.overall * effectiveness(fresh) < current * 0.95) continue;
      substitute(side, lp, sub, minute, "");
      changed += 1;
    }
    if (changed > 0) recomputeUnits(side);
  };

  /** Nouvelle formation : chaque joueur prend le poste qui lui convient le
   * mieux ; à dix, c'est un poste offensif qui saute. */
  const reassignFormation = (side: Side, formation: string) => {
    const slots = FORMATIONS[formation];
    if (!slots) return;
    const keeper = side.onPitch.find((lp) => lp.slot === "GK");
    const free = side.onPitch.filter((lp) => lp !== keeper);
    const order: Record<string, number> = { DEF: 0, MID: 1, ATT: 2 };
    const targets = slots
      .filter((slot) => slot.pos !== "GK")
      .sort((a, b) => (order[positionGroup(a.pos)] ?? 3) - (order[positionGroup(b.pos)] ?? 3))
      .slice(0, free.length);
    for (const target of targets) {
      let best = 0;
      let bestScore = -1;
      free.forEach((lp, i) => {
        const score =
          lp.p.overall * positionCompatibility(target.pos, lp.p.primary, lp.p.secondary);
        if (score > bestScore) {
          bestScore = score;
          best = i;
        }
      });
      const chosen = free.splice(best, 1)[0];
      if (chosen) chosen.slot = target.pos;
    }
  };

  const applyTactic = (
    side: Side,
    change: Partial<TacticSettings>,
    minute: number,
    by: "manager" | "assistant",
  ) => {
    const next: TacticSettings = { ...side.tactic, ...change };
    if (!FORMATIONS[next.formation]) next.formation = side.tactic.formation;
    const formationChanged = next.formation !== side.tactic.formation;
    side.tactic = next;
    if (formationChanged) reassignFormation(side, next.formation);
    push(minute, "tactic_change", side, null, null, describeTacticChange(change, by));
    recomputeUnits(side);
    refreshMods();
  };

  // Décisions du manager, appliquées dans l'ordre au début de leur tick.
  const pending = [...(options.interventions ?? [])].sort((a, b) => a.tick - b.tick);
  let nextIntervention = 0;
  const rejected: MatchResult["rejected"] = [];
  const applyInterventions = (minute: number) => {
    while (nextIntervention < pending.length && pending[nextIntervention]!.tick <= clock) {
      const iv = pending[nextIntervention++]!;
      const side = sideOf(iv.clubId);
      const reject = (reason: string) => rejected.push({ intervention: iv, reason });
      if (!side) {
        reject("Club inconnu");
      } else if (iv.kind === "substitution") {
        const out = side.onPitch.find((lp) => lp.p.playerId === iv.outId);
        const incoming = side.bench.find((p) => p.playerId === iv.inId);
        if (!out) reject("Ce joueur n'est plus sur le terrain");
        else if (!incoming) reject("Ce remplaçant n'est pas disponible");
        else if (side.subsLeft <= 0) reject("Plus aucun changement disponible");
        else {
          substitute(side, out, incoming, minute, "");
          recomputeUnits(side);
          refreshMods();
        }
      } else if (iv.kind === "tactic") {
        applyTactic(side, iv.tactic, minute, "manager");
      } else if (iv.kind === "swap") {
        const a = side.onPitch.find((lp) => lp.p.playerId === iv.playerA);
        const b = side.onPitch.find((lp) => lp.p.playerId === iv.playerB);
        if (!a || !b || a === b) reject("Les deux joueurs doivent être sur le terrain");
        else {
          [a.slot, b.slot] = [b.slot, a.slot];
          push(
            minute,
            "tactic_change",
            side,
            a.p.playerId,
            b.p.playerId,
            `${a.p.name} et ${b.p.name} échangent leurs postes`,
          );
          recomputeUnits(side);
          refreshMods();
        }
      } else {
        side.manual = iv.mode === "manual";
      }
    }
  };

  /** L'adjoint adapte les consignes au score en fin de match. */
  const assistantDone = new Set<string>();
  const assistant = (side: Side, minute: number) => {
    if (side.manual || side.onPitch.length === 0) return;
    if (![60, 70, 75, 80, 85].includes(minute)) return;
    const key = `${side.name}:${minute}`;
    if (assistantDone.has(key)) return;
    assistantDone.add(key);
    const diff = side.score - opponent(side).score;
    const t = side.tactic;
    if (diff < 0 && t.mentality !== "attacking") {
      applyTactic(side, { mentality: "attacking", counter_attack: false }, minute, "assistant");
    } else if (diff < 0 && minute >= 80 && (t.tempo !== "fast" || t.pressing !== "high")) {
      applyTactic(side, { tempo: "fast", pressing: "high" }, minute, "assistant");
    } else if (diff === 1 && minute >= 75 && t.mentality !== "defensive") {
      applyTactic(side, { mentality: "defensive", defensive_line: "deep" }, minute, "assistant");
    }
  };

  let possessionSum = 0;
  let possessionMinutes = 0;
  const extra1 = Math.floor(rng() * 4);
  const extra2 = 1 + Math.floor(rng() * 5);
  const timeline: number[] = [];
  for (let m = 1; m <= 45 + extra1; m++) timeline.push(Math.min(m, 45));
  for (let m = 46; m <= 90 + extra2; m++) timeline.push(Math.min(m, 90));

  const stopAt = options.stopAfterTick;
  for (const minute of timeline) {
    if (stopAt !== undefined && clock >= stopAt) break;
    clock += 1;
    applyInterventions(minute);

    // Usure physique et remplacements (à la pause puis toutes les 5 minutes).
    for (const s of [H, A]) {
      for (const lp of s.onPitch) {
        const staminaFactor = 1.45 - lp.p.attrs.stamina / 100;
        lp.cond = Math.max(5, lp.cond - s.baseDrain * staminaFactor);
      }
      if (clock % 5 === 0) recomputeUnits(s);
    }
    if (minute >= 58 && clock % 5 === 0) {
      fatigueSubs(H, minute);
      fatigueSubs(A, minute);
    }
    assistant(H, minute);
    assistant(A, minute);
    if (clock % 15 === 0) refreshMods();

    // Influence du score : l'équipe menée pousse, celle qui mène gère.
    const state = (s: Side) => {
      const diff = s.score - opponent(s).score;
      if (minute < 60 || diff === 0) return { att: 1, poss: 0, concedeQuality: 1, concedeRate: 1 };
      const late = minute >= 80 ? 1.6 : 1;
      return diff < 0
        ? { att: 1 + 0.12 * late, poss: 4 * late, concedeQuality: 1 + 0.06 * late, concedeRate: 1 }
        : {
            att: 1 - 0.08 * late,
            poss: -3 * late,
            concedeQuality: 1,
            concedeRate: 1 + 0.04 * late,
          };
    };
    const hState = state(H);
    const aState = state(A);

    // Possession : bataille de la création et de la récupération.
    const ctrlH = H.units.cre * 0.55 + H.units.mid * 0.45;
    const ctrlA = A.units.cre * 0.55 + A.units.mid * 0.45;
    const possessionHome = clamp(
      50 +
        ((ctrlH - ctrlA) / Math.max(ctrlH + ctrlA, 1)) * 110 +
        H.mods.possession -
        A.mods.possession +
        hState.poss -
        aState.poss +
        1,
      25,
      75,
    );
    possessionSum += possessionHome;
    possessionMinutes += 1;

    const side = rng() * 100 < possessionHome ? H : A;
    const def = opponent(side);
    const own = side === H ? hState : aState;
    const opp = side === H ? aState : hState;

    if (side.onPitch.length > 0 && def.onPitch.length > 0) {
      const ratio =
        (side.units.atk * 0.6 + side.units.cre * 0.4) /
        Math.max(def.units.def * 0.7 + def.units.mid * 0.3, 1);
      const missing = Math.max(0, 11 - side.onPitch.length);
      const defMissing = Math.max(0, 11 - def.onPitch.length);
      const homeEdge = side.team.home ? 1.05 : 0.97;
      // Rendement décroissant : avoir le ballon ne suffit pas à le rendre
      // dangereux (une équipe à 60 % ne crée pas 50 % d'occasions en plus).
      const share = side === H ? possessionHome : 100 - possessionHome;
      const possessionReturn = Math.pow(50 / share, 0.5);
      const pAttack = clamp(
        BASE_ATTACK_RATE *
          Math.pow(ratio, 1.1) *
          side.mods.attackRate *
          def.mods.concedeRate *
          own.att *
          opp.concedeRate *
          homeEdge *
          possessionReturn *
          (1 - 0.12 * missing) *
          (1 + 0.14 * defMissing),
        0.04,
        0.6,
      );
      if (chance(rng, pAttack)) {
        attack(side, minute, { ratio, concedeQuality: opp.concedeQuality });
      } else if (chance(rng, 0.035 * side.mods.longShots)) {
        const shooter = pickShooter(rng, side);
        const xg = clamp(0.015 + (shooter.p.attrs.technique / 100) * 0.035, 0.01, 0.06);
        resolveShot(side, shooter, null, minute, xg, " de loin");
      }
    }

    // Fautes sanctionnées par l'équipe qui défend.
    if (def.onPitch.length > 1) {
      const cardRate =
        BASE_CARD_RATE *
        def.mods.foulRate *
        (0.55 + def.aggression / 110) *
        (minute >= 75 ? 1.15 : 1) *
        (def.team.home ? 1 : 1.08);
      if (chance(rng, cardRate)) {
        book(def, pickFouler(rng, def), minute, 0.01);
        contactInjury(side, minute, CONTACT_INJURY_CHANCE);
      }
    }

    // Blessures : condition basse et fatigue accumulée augmentent le risque.
    for (const s of [H, A]) {
      for (const lp of [...s.onPitch]) {
        const risk =
          BASE_INJURY_RATE *
          (1 + Math.max(0, 70 - lp.cond) / 40) *
          (1 + (lp.p.fatigue ?? 0) / 100) *
          (lp.p.injuryRisk ?? 1);
        if (chance(rng, risk)) handleInjury(s, lp, minute, "muscle");
      }
    }
  }

  const totalTicks = timeline.length;
  const halfTimeTick = 45 + extra1;
  const finished = clock >= totalTicks;
  const endMinute = finished ? 90 : clock === 0 ? 0 : timeline[clock - 1]!;

  // Fin du match (ou arrêt du direct) : minutes et condition des joueurs.
  for (const s of [H, A]) {
    for (const lp of s.onPitch) {
      const t = st(lp);
      t.minutes = Math.max(finished ? 1 : 0, endMinute - lp.enteredAt);
      t.endCondition = Math.round(lp.cond);
    }
  }

  // Tirs au but.
  let penalties: { home: number; away: number } | undefined;
  if (finished && options.knockout && H.score === A.score) {
    penalties = shootout(rng, H, A);
  }

  // Notes finales.
  const resultFor = (s: Side) =>
    s.score > opponent(s).score ? 0.35 : s.score === opponent(s).score ? 0.05 : -0.3;
  const stats: Record<string, EnginePlayerStats> = {};
  for (const s of [H, A]) {
    const teamBonus = resultFor(s);
    const conceded = opponent(s).score;
    for (const [id, t] of tracks) {
      if (t.stats.clubId !== s.team.clubId) continue;
      const r = t.stats;
      const group = positionGroup(r.slot);
      let rating = r.rating + teamBonus;
      rating += r.keyPasses * 0.12 + r.tackles * 0.07;
      rating -= (r.shots - r.shotsOnTarget) * 0.04;
      rating += clamp((t.baseOverall - 65) / 45, -0.35, 0.35);
      if (group === "GK") rating -= t.conceded * 0.35;
      else if (group === "DEF") rating -= t.conceded * 0.15;
      else if (r.slot === "DM") rating -= t.conceded * 0.07;
      if (conceded === 0 && r.minutes >= 60) {
        if (group === "GK") rating += 0.7;
        else if (group === "DEF") rating += 0.4;
      }
      // Part d'aléa du coup de sifflet final (les notes du direct sont provisoires).
      if (finished) rating += gaussian(rng) * 0.5;
      const weight = 0.4 + 0.6 * Math.min(1, r.minutes / 60);
      rating = 6.5 + (rating - 6.5) * weight;
      r.rating = Math.round(clamp(rating, 3, 10) * 10) / 10;
      stats[id] = r;
    }
  }

  const liveSide = (s: Side): LiveSideState => {
    const clubStats = [...tracks.values()].filter((t) => t.stats.clubId === s.team.clubId);
    return {
      clubId: s.team.clubId,
      score: s.score,
      xg: Math.round(s.xg * 100) / 100,
      shots: clubStats.reduce((acc, t) => acc + t.stats.shots, 0),
      shotsOnTarget: clubStats.reduce((acc, t) => acc + t.stats.shotsOnTarget, 0),
      subsLeft: s.subsLeft,
      manual: s.manual,
      tactic: { ...s.tactic },
      onPitch: s.onPitch.map((lp) => {
        const t = st(lp);
        return {
          playerId: lp.p.playerId,
          name: lp.p.name,
          slot: lp.slot,
          primary: lp.p.primary,
          overall: lp.p.overall,
          condition: Math.round(lp.cond),
          rating: t.rating,
          yellowCards: t.yellowCards,
        };
      }),
      bench: s.bench.map((p) => ({
        playerId: p.playerId,
        name: p.name,
        primary: p.primary,
        overall: p.overall,
        condition: Math.round(p.condition),
      })),
    };
  };

  const possessionHome = Math.round(possessionSum / Math.max(possessionMinutes, 1)) || 50;
  const result: MatchResult = {
    homeScore: H.score,
    awayScore: A.score,
    homeXg: Math.round(H.xg * 100) / 100,
    awayXg: Math.round(A.xg * 100) / 100,
    possessionHome,
    events: events.sort((a, b) => (a.tick ?? 0) - (b.tick ?? 0)),
    stats,
    live: {
      tick: clock,
      totalTicks,
      halfTimeTick,
      finished,
      possessionHome,
      home: liveSide(H),
      away: liveSide(A),
    },
    rejected,
  };
  if (penalties) result.penalties = penalties;
  return result;
}

const TACTIC_VALUE_LABELS: Record<string, Record<string, string>> = {
  mentality: {
    defensive: "mentalité défensive",
    balanced: "mentalité équilibrée",
    attacking: "mentalité offensive",
  },
  pressing: { low: "pressing bas", medium: "pressing moyen", high: "pressing haut" },
  tempo: { slow: "tempo lent", normal: "tempo normal", fast: "tempo rapide" },
  width: { narrow: "jeu resserré", normal: "largeur normale", wide: "jeu large" },
  defensive_line: { deep: "bloc bas", medium: "ligne médiane", high: "ligne haute" },
  build_up: { short: "relance courte", mixed: "relance mixte", long: "relance longue" },
  passing_style: { short: "passes courtes", mixed: "passes mixtes", direct: "jeu direct" },
  counter_attack: { true: "contre-attaque", false: "sans contre-attaque" },
};

function describeTacticChange(
  change: Partial<TacticSettings>,
  by: "manager" | "assistant",
): string {
  const parts = Object.entries(change).map(([key, value]) =>
    key === "formation"
      ? `passage en ${String(value)}`
      : (TACTIC_VALUE_LABELS[key]?.[String(value)] ?? `${key} ${String(value)}`),
  );
  const who = by === "assistant" ? "L'adjoint ajuste" : "Consignes de l'entraîneur";
  return `${who} : ${parts.join(", ") || "inchangées"}`;
}

/** Séance de tirs au but : tireurs par ordre d'adresse, puis mort subite. */
function shootout(rng: RNG, home: Side, away: Side): { home: number; away: number } {
  const takers = (s: Side) =>
    [...s.onPitch].sort(
      (a, b) =>
        b.p.attrs.penalties +
        b.p.attrs.composure * 0.3 -
        (a.p.attrs.penalties + a.p.attrs.composure * 0.3),
    );
  const hTakers = takers(home);
  const aTakers = takers(away);
  const kick = (list: LivePlayer[], i: number, keeper: number): boolean => {
    if (list.length === 0) return chance(rng, 0.7);
    return chance(rng, penaltyConversion(list[i % list.length]!.p, keeper));
  };
  let h = 0;
  let a = 0;
  for (let i = 0; i < 5; i++) {
    if (kick(hTakers, i, away.keeper)) h++;
    if (h > a + (5 - i) || a > h + (4 - i)) break; // plus de retour possible
    if (kick(aTakers, i, home.keeper)) a++;
    if (a > h + (4 - i) || h > a + (4 - i)) break;
  }
  let round = 5;
  while (h === a) {
    if (kick(hTakers, round, away.keeper)) h++;
    if (kick(aTakers, round, home.keeper)) a++;
    round++;
  }
  return { home: h, away: a };
}
