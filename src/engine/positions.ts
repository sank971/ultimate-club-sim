// Postes, formations et compatibilité tactique.

export type PositionCode =
  | "GK"
  | "RB"
  | "CB"
  | "LB"
  | "DM"
  | "RM"
  | "CM"
  | "LM"
  | "AM"
  | "RW"
  | "LW"
  | "ST";

export const ALL_POSITIONS: PositionCode[] = [
  "GK",
  "RB",
  "CB",
  "LB",
  "DM",
  "RM",
  "CM",
  "LM",
  "AM",
  "RW",
  "LW",
  "ST",
];

export const POSITION_LABELS: Record<PositionCode, string> = {
  GK: "Gardien",
  RB: "Latéral droit",
  CB: "Défenseur central",
  LB: "Latéral gauche",
  DM: "Milieu défensif",
  RM: "Milieu droit",
  CM: "Milieu central",
  LM: "Milieu gauche",
  AM: "Milieu offensif",
  RW: "Ailier droit",
  LW: "Ailier gauche",
  ST: "Attaquant",
};

export type PositionGroup = "GK" | "DEF" | "MID" | "ATT";

export function positionGroup(pos: PositionCode): PositionGroup {
  if (pos === "GK") return "GK";
  if (pos === "RB" || pos === "CB" || pos === "LB") return "DEF";
  if (pos === "DM" || pos === "RM" || pos === "CM" || pos === "LM" || pos === "AM") return "MID";
  return "ATT";
}

/** Compatibilité d'un joueur avec un poste : 1 = poste principal. */
export function positionCompatibility(
  slot: PositionCode,
  primary: PositionCode,
  secondary: PositionCode[],
): number {
  if (slot === primary) return 1;
  if (secondary.includes(slot)) return 0.92;
  const g1 = positionGroup(slot);
  const g2 = positionGroup(primary);
  if (g1 === g2) return 0.8;
  if (g1 === "GK" || g2 === "GK") return 0.35;
  // Adjacences acceptables
  const adjacent: [PositionCode, PositionCode][] = [
    ["RM", "RW"],
    ["LM", "LW"],
    ["CM", "DM"],
    ["CM", "AM"],
    ["AM", "ST"],
    ["RB", "RM"],
    ["LB", "LM"],
  ];
  const isAdjacent = adjacent.some(
    ([a, b]) => (a === slot && b === primary) || (b === slot && a === primary),
  );
  if (isAdjacent) return 0.7;
  return 0.55;
}

export interface FormationSlot {
  key: string;
  pos: PositionCode;
  /** Position sur le terrain : x de 4 (son but, à gauche) à 96 (but adverse, à droite), y de 4 (haut) à 96 (bas). */
  x: number;
  y: number;
}

export const FORMATIONS: Record<string, FormationSlot[]> = {
  "4-4-2": [
    { key: "GK", pos: "GK", x: 7, y: 50 },
    { key: "RB", pos: "RB", x: 26, y: 15 },
    { key: "CB1", pos: "CB", x: 22, y: 38 },
    { key: "CB2", pos: "CB", x: 22, y: 62 },
    { key: "LB", pos: "LB", x: 26, y: 85 },
    { key: "RM", pos: "RM", x: 52, y: 14 },
    { key: "CM1", pos: "CM", x: 46, y: 38 },
    { key: "CM2", pos: "CM", x: 46, y: 62 },
    { key: "LM", pos: "LM", x: 52, y: 86 },
    { key: "ST1", pos: "ST", x: 74, y: 38 },
    { key: "ST2", pos: "ST", x: 74, y: 62 },
  ],
  "4-3-3": [
    { key: "GK", pos: "GK", x: 7, y: 50 },
    { key: "RB", pos: "RB", x: 26, y: 15 },
    { key: "CB1", pos: "CB", x: 22, y: 38 },
    { key: "CB2", pos: "CB", x: 22, y: 62 },
    { key: "LB", pos: "LB", x: 26, y: 85 },
    { key: "DM", pos: "DM", x: 42, y: 50 },
    { key: "CM1", pos: "CM", x: 52, y: 32 },
    { key: "CM2", pos: "CM", x: 52, y: 68 },
    { key: "RW", pos: "RW", x: 74, y: 16 },
    { key: "ST", pos: "ST", x: 80, y: 50 },
    { key: "LW", pos: "LW", x: 74, y: 84 },
  ],
  "4-2-3-1": [
    { key: "GK", pos: "GK", x: 7, y: 50 },
    { key: "RB", pos: "RB", x: 26, y: 15 },
    { key: "CB1", pos: "CB", x: 22, y: 38 },
    { key: "CB2", pos: "CB", x: 22, y: 62 },
    { key: "LB", pos: "LB", x: 26, y: 85 },
    { key: "DM1", pos: "DM", x: 40, y: 38 },
    { key: "DM2", pos: "DM", x: 40, y: 62 },
    { key: "RM", pos: "RM", x: 62, y: 14 },
    { key: "AM", pos: "AM", x: 64, y: 50 },
    { key: "LM", pos: "LM", x: 62, y: 86 },
    { key: "ST", pos: "ST", x: 80, y: 50 },
  ],
  "3-5-2": [
    { key: "GK", pos: "GK", x: 7, y: 50 },
    { key: "CB1", pos: "CB", x: 22, y: 26 },
    { key: "CB2", pos: "CB", x: 18, y: 50 },
    { key: "CB3", pos: "CB", x: 22, y: 74 },
    { key: "RM", pos: "RM", x: 48, y: 12 },
    { key: "CM1", pos: "CM", x: 44, y: 36 },
    { key: "DM", pos: "DM", x: 36, y: 50 },
    { key: "CM2", pos: "CM", x: 44, y: 64 },
    { key: "LM", pos: "LM", x: 48, y: 88 },
    { key: "ST1", pos: "ST", x: 74, y: 38 },
    { key: "ST2", pos: "ST", x: 74, y: 62 },
  ],
  "5-3-2": [
    { key: "GK", pos: "GK", x: 7, y: 50 },
    { key: "RB", pos: "RB", x: 32, y: 10 },
    { key: "CB1", pos: "CB", x: 20, y: 30 },
    { key: "CB2", pos: "CB", x: 16, y: 50 },
    { key: "CB3", pos: "CB", x: 20, y: 70 },
    { key: "LB", pos: "LB", x: 32, y: 90 },
    { key: "CM1", pos: "CM", x: 48, y: 30 },
    { key: "DM", pos: "DM", x: 42, y: 50 },
    { key: "CM2", pos: "CM", x: 48, y: 70 },
    { key: "ST1", pos: "ST", x: 72, y: 38 },
    { key: "ST2", pos: "ST", x: 72, y: 62 },
  ],
};

export const FORMATION_NAMES = Object.keys(FORMATIONS);

export interface TacticSettings {
  formation: string;
  mentality: "defensive" | "balanced" | "attacking";
  pressing: "low" | "medium" | "high";
  tempo: "slow" | "normal" | "fast";
  width: "narrow" | "normal" | "wide";
  defensive_line: "deep" | "medium" | "high";
  build_up: "short" | "mixed" | "long";
  passing_style: "short" | "mixed" | "direct";
  counter_attack: boolean;
}

export const DEFAULT_TACTIC: TacticSettings = {
  formation: "4-4-2",
  mentality: "balanced",
  pressing: "medium",
  tempo: "normal",
  width: "normal",
  defensive_line: "medium",
  build_up: "mixed",
  passing_style: "mixed",
  counter_attack: false,
};
