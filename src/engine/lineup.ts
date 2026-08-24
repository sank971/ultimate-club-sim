// Sélection automatique de onze titulaire (clubs IA et composition par défaut).

import type { PositionCode } from "./positions";
import { FORMATIONS, positionCompatibility } from "./positions";

export interface LineupCandidate {
  playerId: string;
  primary: PositionCode;
  secondary: PositionCode[];
  overall: number;
  condition: number;
  form: number;
  injured?: boolean;
  suspended?: boolean;
}

export interface LineupSlotAssignment {
  slotKey: string;
  slotPos: PositionCode;
  playerId: string;
  /** Efficacité du joueur à ce poste (0-1). */
  compatibility: number;
}

/**
 * Choix glouton : pour chaque slot (postes les plus rares d'abord), prend le
 * meilleur joueur disponible selon overall * compatibilité * état physique.
 */
export function buildAutoLineup(
  players: LineupCandidate[],
  formation: string,
): { starters: LineupSlotAssignment[]; bench: string[] } {
  const slots = FORMATIONS[formation] ?? FORMATIONS["4-4-2"]!;
  const available = players.filter((p) => !p.injured && !p.suspended);
  const used = new Set<string>();

  const score = (p: LineupCandidate, slotPos: PositionCode): number => {
    const compat = positionCompatibility(slotPos, p.primary, p.secondary);
    const fitness = (p.condition / 100) * 0.7 + (p.form / 100) * 0.3;
    return p.overall * compat * (0.75 + fitness * 0.25);
  };

  // Ordonne les slots par rareté : gardien d'abord, puis postes avec peu de
  // candidats naturels.
  const orderedSlots = [...slots].sort((a, b) => {
    if (a.pos === "GK") return -1;
    if (b.pos === "GK") return 1;
    const countFor = (pos: PositionCode) =>
      available.filter((p) => p.primary === pos).length;
    return countFor(a.pos) - countFor(b.pos);
  });

  const starters: LineupSlotAssignment[] = [];
  for (const slot of orderedSlots) {
    let best: LineupCandidate | null = null;
    let bestScore = -1;
    for (const p of available) {
      if (used.has(p.playerId)) continue;
      const s = score(p, slot.pos);
      if (s > bestScore) {
        bestScore = s;
        best = p;
      }
    }
    if (best) {
      used.add(best.playerId);
      starters.push({
        slotKey: slot.key,
        slotPos: slot.pos,
        playerId: best.playerId,
        compatibility: positionCompatibility(slot.pos, best.primary, best.secondary),
      });
    }
  }

  const bench = available
    .filter((p) => !used.has(p.playerId))
    .sort((a, b) => b.overall - a.overall)
    .slice(0, 7)
    .map((p) => p.playerId);

  // Remet les titulaires dans l'ordre du terrain (GK -> ST).
  starters.sort(
    (a, b) =>
      slots.findIndex((s) => s.key === a.slotKey) -
      slots.findIndex((s) => s.key === b.slotKey),
  );

  return { starters, bench };
}
