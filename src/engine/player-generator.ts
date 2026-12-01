// Génération déterministe de joueurs fictifs (attributs visibles + cachés).

import type { RNG } from "./rng";
import { gaussian, clampStat, randInt, pick, chance } from "./rng";
import type { PositionCode } from "./positions";
import { positionGroup } from "./positions";
import { NATIONALITIES, generatePlayerName, type Nationality } from "./names";

export interface GeneratedPlayerAttributes {
  acceleration: number;
  agility: number;
  pace: number;
  stamina: number;
  strength: number;
  jumping: number;
  aerial_ability: number;
  crossing: number;
  dribbling: number;
  finishing: number;
  first_touch: number;
  free_kicks: number;
  passing: number;
  penalties: number;
  tackling: number;
  technique: number;
  vision: number;
  aggression: number;
  anticipation: number;
  composure: number;
  concentration: number;
  decisions: number;
  leadership: number;
  positioning: number;
  diving: number;
  handling: number;
  kicking: number;
  one_on_ones: number;
  reflexes: number;
  gk_positioning: number;
}

export interface GeneratedPlayer {
  first_name: string;
  last_name: string;
  birth_date: string; // ISO date
  nationality: string;
  preferred_foot: string;
  height_cm: number;
  weight_kg: number;
  primary_position: PositionCode;
  secondary_positions: PositionCode[];
  overall: number;
  market_value: number;
  morale: number;
  condition: number;
  fatigue: number;
  form: number;
  attributes: GeneratedPlayerAttributes;
  hidden: {
    potential: number;
    consistency: number;
    big_matches: number;
    injury_resistance: number;
    professionalism: number;
    ambition: number;
    loyalty: number;
    adaptability: number;
  };
}

/** Attributs clés par poste, utilisés pour le calcul de l'overall. */
export const KEY_ATTRIBUTES: Record<PositionCode, (keyof GeneratedPlayerAttributes)[]> = {
  GK: ["reflexes", "diving", "handling", "one_on_ones", "gk_positioning", "kicking", "aerial_ability"],
  RB: ["pace", "stamina", "tackling", "crossing", "positioning", "anticipation"],
  CB: ["strength", "tackling", "positioning", "aerial_ability", "jumping", "anticipation", "concentration"],
  LB: ["pace", "stamina", "tackling", "crossing", "positioning", "anticipation"],
  DM: ["tackling", "positioning", "passing", "stamina", "anticipation", "decisions", "strength"],
  RM: ["pace", "crossing", "dribbling", "stamina", "passing", "first_touch"],
  CM: ["passing", "vision", "stamina", "first_touch", "decisions", "technique", "tackling"],
  LM: ["pace", "crossing", "dribbling", "stamina", "passing", "first_touch"],
  AM: ["vision", "passing", "technique", "dribbling", "finishing", "first_touch", "decisions"],
  RW: ["pace", "acceleration", "dribbling", "finishing", "crossing", "technique", "agility"],
  LW: ["pace", "acceleration", "dribbling", "finishing", "crossing", "technique", "agility"],
  ST: ["finishing", "composure", "positioning", "pace", "strength", "first_touch", "technique", "aerial_ability"],
};

const ALL_ATTRS = [
  "acceleration", "agility", "pace", "stamina", "strength", "jumping",
  "aerial_ability", "crossing", "dribbling", "finishing", "first_touch",
  "free_kicks", "passing", "penalties", "tackling", "technique", "vision",
  "aggression", "anticipation", "composure", "concentration", "decisions",
  "leadership", "positioning", "diving", "handling", "kicking",
  "one_on_ones", "reflexes", "gk_positioning",
] as const;

const GK_ATTRS: readonly string[] = [
  "diving", "handling", "kicking", "one_on_ones", "reflexes", "gk_positioning",
];

function ageFromQuality(rng: RNG): number {
  // Distribution réaliste : pic entre 22 et 28 ans.
  const roll = rng();
  if (roll < 0.15) return randInt(rng, 17, 20);
  if (roll < 0.55) return randInt(rng, 21, 26);
  if (roll < 0.85) return randInt(rng, 27, 31);
  return randInt(rng, 32, 36);
}

function birthDateFromAge(rng: RNG, age: number, refDate: string): string {
  const ref = new Date(refDate);
  const year = ref.getUTCFullYear() - age;
  const month = Math.floor(rng() * 12);
  const day = 1 + Math.floor(rng() * 28);
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function computeOverall(
  position: PositionCode,
  attrs: GeneratedPlayerAttributes,
): number {
  const keys = KEY_ATTRIBUTES[position];
  const sum = keys.reduce((acc, k) => acc + attrs[k], 0);
  return clampStat(sum / keys.length);
}

export function computeMarketValue(
  overall: number,
  age: number,
  potential: number,
): number {
  // Courbe de valeur : exponentielle sur l'overall, bonus jeunesse/potentiel.
  const base = Math.pow(Math.max(overall - 40, 1), 2.6) * 900;
  let ageFactor = 1;
  if (age <= 21) ageFactor = 1.5;
  else if (age <= 24) ageFactor = 1.25;
  else if (age <= 28) ageFactor = 1;
  else if (age <= 31) ageFactor = 0.65;
  else ageFactor = 0.35;
  const potentialBonus = Math.max(potential - overall, 0) * 0.06 + 1;
  return Math.round((base * ageFactor * potentialBonus) / 10_000) * 10_000;
}

export function generatePlayer(
  rng: RNG,
  position: PositionCode,
  quality: number, // 40-90 : niveau moyen visé
  refDate: string,
  /** Âge imposé (jeunes recrues) ; sinon tiré selon une distribution réaliste. */
  forcedAge?: number,
): GeneratedPlayer {
  const nationality: Nationality = chance(rng, 0.55)
    ? "France"
    : pick(rng, NATIONALITIES);
  const { firstName, lastName } = generatePlayerName(rng, nationality);
  const age = forcedAge ?? ageFromQuality(rng);

  // Potentiel : >= overall, plus haut pour les jeunes.
  const potential =
    age <= 21
      ? clampStat(quality + 5 + gaussian(rng) * 6)
      : age <= 25
        ? clampStat(quality + 2 + gaussian(rng) * 4)
        : clampStat(quality + gaussian(rng) * 2);

  const attrs = {} as GeneratedPlayerAttributes;
  const keys = new Set<string>(KEY_ATTRIBUTES[position]);
  const isGk = position === "GK";

  for (const attr of ALL_ATTRS) {
    const attrIsGk = GK_ATTRS.includes(attr);
    if (isGk !== attrIsGk && (isGk || attrIsGk)) {
      // Attributs GB pour les joueurs de champ (et inversement) : très bas.
      attrs[attr as keyof GeneratedPlayerAttributes] = clampStat(
        15 + gaussian(rng) * 5,
      );
      continue;
    }
    const spread = keys.has(attr as keyof GeneratedPlayerAttributes) ? 6 : 11;
    const bonus = keys.has(attr as keyof GeneratedPlayerAttributes) ? 6 : -6;
    attrs[attr as keyof GeneratedPlayerAttributes] = clampStat(
      quality + bonus + gaussian(rng) * spread,
    );
  }

  const overall = computeOverall(position, attrs);
  const group = positionGroup(position);

  // Postes secondaires plausibles.
  const secondaries: PositionCode[] = [];
  if (rng() < 0.4) {
    const candidates = (Object.keys({
      GK: 1, RB: 1, CB: 1, LB: 1, DM: 1, RM: 1, CM: 1, LM: 1, AM: 1, RW: 1, LW: 1, ST: 1,
    }) as PositionCode[]).filter(
      (p) => p !== position && positionGroup(p) === group,
    );
    if (candidates.length > 0) secondaries.push(pick(rng, candidates));
  }

  return {
    first_name: firstName,
    last_name: lastName,
    birth_date: birthDateFromAge(rng, age, refDate),
    nationality,
    preferred_foot: chance(rng, 0.72) ? "right" : chance(rng, 0.7) ? "left" : "both",
    height_cm: isGk ? randInt(rng, 185, 198) : randInt(rng, 168, 195),
    weight_kg: randInt(rng, 62, 92),
    primary_position: position,
    secondary_positions: secondaries,
    overall,
    market_value: computeMarketValue(overall, age, potential),
    morale: randInt(rng, 55, 80),
    condition: randInt(rng, 80, 100),
    fatigue: 0,
    form: 50,
    attributes: attrs,
    hidden: {
      potential,
      consistency: clampStat(50 + gaussian(rng) * 18),
      big_matches: clampStat(50 + gaussian(rng) * 18),
      injury_resistance: clampStat(50 + gaussian(rng) * 18),
      professionalism: clampStat(50 + gaussian(rng) * 18),
      ambition: clampStat(50 + gaussian(rng) * 18),
      loyalty: clampStat(50 + gaussian(rng) * 18),
      adaptability: clampStat(50 + gaussian(rng) * 18),
    },
  };
}

/** Composition standard d'un effectif de 22 joueurs. */
export const SQUAD_TEMPLATE: PositionCode[] = [
  "GK", "GK", "GK",
  "RB", "RB", "CB", "CB", "CB", "CB", "LB", "LB",
  "DM", "DM", "CM", "CM", "CM", "AM",
  "RW", "LW", "ST", "ST", "ST",
];

export function generateSquad(
  rng: RNG,
  teamQuality: number,
  refDate: string,
): GeneratedPlayer[] {
  return SQUAD_TEMPLATE.map((pos) => {
    // Légère variation de qualité autour du niveau de l'équipe.
    const q = clampStat(teamQuality + gaussian(rng) * 5);
    return generatePlayer(rng, pos, q, refDate);
  });
}
