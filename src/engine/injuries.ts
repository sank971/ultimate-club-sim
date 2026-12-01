// Blessures : catalogue (types, gravité, durées), tirage selon le profil du
// joueur et les circonstances (choc, muscle, surcharge), et traitements
// médicaux qui raccourcissent l'indisponibilité — à un prix, et parfois avec
// un risque.
//
// Stockage (table player_injuries, sans colonne dédiée) :
//  - `type`     : libellé du catalogue, suivi de « · <traitement> » une fois
//                 un traitement appliqué (un seul traitement par blessure) ;
//  - `severity` : degré (minor / moderate / major / severe).

import type { RNG } from "./rng";
import { clamp } from "./rng";

export type InjuryDegree = "minor" | "moderate" | "major" | "severe";
export type InjuryCause = "contact" | "muscle" | "overuse";

export const DEGREE_ORDER: readonly InjuryDegree[] = ["minor", "moderate", "major", "severe"];

export const DEGREE_LABELS: Record<InjuryDegree, string> = {
  minor: "Légère",
  moderate: "Modérée",
  major: "Grave",
  severe: "Très grave",
};

export interface InjuryKind {
  id: string;
  label: string;
  degree: InjuryDegree;
  minDays: number;
  maxDays: number;
  /** Fréquence relative selon les circonstances. */
  weights: Partial<Record<InjuryCause, number>>;
  /** Lésion structurelle (os, ligament, cartilage) : pas d'infiltration. */
  structural: boolean;
  /** Une opération peut accélérer la guérison. */
  surgical: boolean;
}

export const INJURY_CATALOG: readonly InjuryKind[] = [
  // Légères
  k("contusion", "Contusion", "minor", 2, 6, { contact: 30 }),
  k("contracture", "Contracture musculaire", "minor", 3, 8, { muscle: 22, overuse: 10 }),
  k("ankle_sprain_1", "Entorse bénigne de la cheville", "minor", 5, 12, { contact: 14, muscle: 4 }),
  k("back_pain", "Lombalgie", "minor", 4, 9, { overuse: 12, muscle: 4 }),
  // Modérées
  k("hamstring", "Élongation des ischio-jambiers", "moderate", 10, 21, { muscle: 18, overuse: 6 }),
  k("calf", "Élongation du mollet", "moderate", 10, 18, { muscle: 10, overuse: 5 }),
  k("adductor", "Pubalgie", "moderate", 12, 28, { overuse: 12, muscle: 4 }),
  k("ankle_sprain_2", "Entorse de la cheville", "moderate", 18, 35, { contact: 10, muscle: 3 }),
  k("concussion", "Commotion cérébrale", "moderate", 7, 14, { contact: 5 }),
  k("tendinitis", "Tendinite rotulienne", "moderate", 12, 28, { overuse: 10 }),
  // Graves
  k("muscle_tear", "Déchirure musculaire", "major", 28, 49, { muscle: 5, overuse: 3 }),
  k("knee_sprain", "Entorse du genou", "major", 28, 56, { contact: 4, muscle: 1 }),
  k("meniscus", "Lésion du ménisque", "major", 35, 70, { contact: 2.5, muscle: 1.5 }, true, true),
  k("fracture", "Fracture du péroné", "major", 49, 90, { contact: 2.2 }, true, true),
  // Très graves
  k(
    "acl",
    "Rupture des ligaments croisés",
    "severe",
    180,
    260,
    { contact: 0.8, muscle: 0.8 },
    true,
    true,
  ),
  k(
    "achilles",
    "Rupture du tendon d'Achille",
    "severe",
    150,
    210,
    { muscle: 0.4, overuse: 0.4 },
    true,
    true,
  ),
];

function k(
  id: string,
  label: string,
  degree: InjuryDegree,
  minDays: number,
  maxDays: number,
  weights: Partial<Record<InjuryCause, number>>,
  structural = false,
  surgical = false,
): InjuryKind {
  return { id, label, degree, minDays, maxDays, weights, structural, surgical };
}

export interface InjuryProfile {
  age: number;
  /** Attribut caché 1-99 : plus il est haut, moins les blessures sont graves. */
  injuryResistance: number;
  fatigue: number;
  condition: number;
}

export interface DrawnInjury {
  kind: InjuryKind;
  days: number;
}

/**
 * Risque hebdomadaire de blessure hors match (entraînement, surcharge) : la
 * fatigue accumulée, l'âge et une faible résistance l'augmentent.
 */
export function weeklyInjuryChance(profile: InjuryProfile, riskMultiplier = 1): number {
  const veteran = Math.max(0, profile.age - 30);
  return (
    0.0095 *
    (1 + profile.fatigue / 50) *
    (60 / (profile.injuryResistance + 20)) *
    (1 + veteran * 0.05) *
    riskMultiplier
  );
}

/** Fragilité 0,6 (robuste) à 1,6 (fragile). */
function fragility(profile: InjuryProfile): number {
  return clamp(1.6 - profile.injuryResistance / 100, 0.6, 1.6);
}

function kindWeight(kind: InjuryKind, cause: InjuryCause, profile: InjuryProfile): number {
  let w = kind.weights[cause] ?? 0;
  if (w <= 0) return 0;
  const f = fragility(profile);
  const veteran = Math.max(0, profile.age - 30);
  if (kind.degree === "major" || kind.degree === "severe") w *= f * (1 + veteran * 0.06);
  else if (kind.degree === "moderate") w *= 0.75 + f * 0.25;
  // Les lésions musculaires suivent la fatigue et l'état du jour.
  if (cause !== "contact") {
    w *= 1 + profile.fatigue / 80 + Math.max(0, 70 - profile.condition) / 40;
  }
  return w;
}

/**
 * Tire une blessure. `aggravated` : rechute d'un joueur infiltré ou mal
 * remis, la lésion est d'un degré plus grave.
 */
export function drawInjury(
  rng: RNG,
  cause: InjuryCause,
  profile: InjuryProfile,
  aggravated = false,
): DrawnInjury {
  let pool = INJURY_CATALOG.filter((kind) => kindWeight(kind, cause, profile) > 0);
  if (pool.length === 0) pool = [...INJURY_CATALOG];
  let weights = pool.map((kind) => kindWeight(kind, cause, profile));
  if (aggravated) {
    // Rechute : seules les lésions d'au moins « modérée » sont possibles.
    const filtered = pool.filter((kind) => kind.degree !== "minor");
    weights = filtered.map(
      (kind) => kindWeight(kind, cause, profile) * (kind.degree === "moderate" ? 1 : 2),
    );
    pool = filtered;
  }
  const total = weights.reduce((a, b) => a + b, 0);
  let roll = rng() * total;
  let kind = pool[pool.length - 1]!;
  for (let i = 0; i < pool.length; i++) {
    roll -= weights[i]!;
    if (roll <= 0) {
      kind = pool[i]!;
      break;
    }
  }
  const f = fragility(profile);
  const span = kind.maxDays - kind.minDays;
  const base = kind.minDays + Math.round(rng() * span);
  const days = Math.max(
    1,
    Math.round(base * (0.85 + f * 0.15) * (1 + Math.max(0, profile.age - 30) * 0.03)),
  );
  return { kind, days };
}

// ---------------------------------------------------------------------------
// Traitements.
// ---------------------------------------------------------------------------

export type TreatmentId = "physio" | "specialist" | "surgery" | "injection";

export interface Treatment {
  id: TreatmentId;
  label: string;
  description: string;
  /** Coût selon le degré ; absent = traitement non proposé pour ce degré. */
  cost: Partial<Record<InjuryDegree, number>>;
  /** Part du temps de guérison restant économisée. */
  reduction: number;
  /** Probabilité de complication (le temps restant s'allonge au lieu de baisser). */
  complication: number;
  structuralOnly?: boolean;
  nonStructuralOnly?: boolean;
}

export const TREATMENTS: Record<TreatmentId, Treatment> = {
  physio: {
    id: "physio",
    label: "Kinésithérapie intensive",
    description: "Soins quotidiens : récupération environ 20 % plus rapide, sans risque.",
    cost: { minor: 15_000, moderate: 40_000, major: 90_000, severe: 160_000 },
    reduction: 0.2,
    complication: 0,
  },
  specialist: {
    id: "specialist",
    label: "Centre de rééducation spécialisé",
    description: "Prise en charge d'élite : récupération environ 35 % plus rapide.",
    cost: { moderate: 120_000, major: 260_000, severe: 450_000 },
    reduction: 0.35,
    complication: 0,
  },
  surgery: {
    id: "surgery",
    label: "Chirurgie",
    description:
      "Opération réparatrice : environ 30 % de temps gagné, mais 8 % de risque de complication (+25 %).",
    cost: { major: 300_000, severe: 600_000 },
    reduction: 0.3,
    complication: 0.08,
    structuralOnly: true,
  },
  injection: {
    id: "injection",
    label: "Infiltration",
    description:
      "Le joueur rejoue tout de suite, mais reste fragile tant que la lésion n'est pas guérie : risque de rechute plus grave.",
    cost: { minor: 10_000, moderate: 25_000 },
    reduction: 1,
    complication: 0,
    nonStructuralOnly: true,
  },
};

const TREATMENT_SEPARATOR = " · ";

export function parseInjuryType(type: string): { label: string; treatment: TreatmentId | null } {
  const [label, suffix] = type.split(TREATMENT_SEPARATOR);
  const treatment =
    (Object.values(TREATMENTS).find((t) => t.label === suffix)?.id as TreatmentId | undefined) ??
    null;
  return { label: label ?? type, treatment };
}

export function formatInjuryType(label: string, treatment: TreatmentId | null): string {
  return treatment ? `${label}${TREATMENT_SEPARATOR}${TREATMENTS[treatment].label}` : label;
}

export function injuryKindByLabel(label: string): InjuryKind | undefined {
  return INJURY_CATALOG.find((kind) => kind.label === label);
}

/** Degré d'une blessure enregistrée (anciens libellés compris). */
export function normalizeDegree(severity: string): InjuryDegree {
  if ((DEGREE_ORDER as readonly string[]).includes(severity)) return severity as InjuryDegree;
  if (severity === "legere") return "minor";
  return "moderate";
}

export interface TreatmentOption {
  treatment: Treatment;
  cost: number;
}

/** Traitements proposés pour une blessure (aucun si déjà traitée). */
export function availableTreatments(type: string, severity: string): TreatmentOption[] {
  const { label, treatment } = parseInjuryType(type);
  if (treatment) return [];
  const degree = normalizeDegree(severity);
  const kind = injuryKindByLabel(label);
  const structural = kind?.structural ?? false;
  const surgical = kind?.surgical ?? false;
  return Object.values(TREATMENTS).flatMap((t) => {
    const cost = t.cost[degree];
    if (cost == null) return [];
    if (t.structuralOnly && !surgical) return [];
    if (t.nonStructuralOnly && structural) return [];
    return [{ treatment: t, cost }];
  });
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  return Math.round(
    (new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / 86_400_000,
  );
}

export interface TreatmentResult {
  returnDate: string;
  daysSaved: number;
  complication: boolean;
}

/** Nouvelle date de retour après traitement, à partir de la date du jour. */
export function applyTreatment(
  rng: RNG,
  treatmentId: TreatmentId,
  today: string,
  returnDate: string,
): TreatmentResult {
  const treatment = TREATMENTS[treatmentId];
  const remaining = Math.max(0, daysBetween(today, returnDate));
  if (treatment.reduction >= 1) {
    return { returnDate: today, daysSaved: remaining, complication: false };
  }
  const complication = rng() < treatment.complication;
  const factor = complication ? 1.25 : 1 - treatment.reduction;
  const newRemaining = Math.max(0, Math.ceil(remaining * factor));
  return {
    returnDate: addDays(today, newRemaining),
    daysSaved: remaining - newRemaining,
    complication,
  };
}

/**
 * Un joueur infiltré reste fragile jusqu'à la guérison naturelle de sa
 * lésion : son risque de blessure en match est multiplié.
 */
export const INJECTION_RISK_MULTIPLIER = 4;

/** Blessure en cours (retour le plus tardif) parmi l'historique d'un joueur. */
export function activeInjury<T extends { return_date: string }>(
  injuries: readonly T[],
  gameDate: string,
): T | null {
  return (
    [...injuries]
      .filter((i) => i.return_date > gameDate)
      .sort((a, b) => b.return_date.localeCompare(a.return_date))[0] ?? null
  );
}

export function injectionFragileUntil(occurredOn: string, type: string): string | null {
  const { label, treatment } = parseInjuryType(type);
  if (treatment !== "injection") return null;
  const kind = injuryKindByLabel(label);
  return addDays(occurredOn, kind?.maxDays ?? 21);
}
