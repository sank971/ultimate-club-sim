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

/** Un joueur épuisé n'est aligné qu'à défaut d'alternative. */
function exhaustionPenalty(condition: number): number {
  return condition < 60 ? 0.75 : 1;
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
    return p.overall * compat * (0.75 + fitness * 0.25) * exhaustionPenalty(p.condition);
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

  const bench = fillBench(available, used, []);

  // Remet les titulaires dans l'ordre du terrain (GK -> ST).
  starters.sort(
    (a, b) =>
      slots.findIndex((s) => s.key === a.slotKey) -
      slots.findIndex((s) => s.key === b.slotKey),
  );

  return { starters, bench };
}

/**
 * Complète un banc de 7 : un gardien remplaçant d'abord, puis les meilleurs
 * joueurs de champ restants.
 */
function fillBench(available: LineupCandidate[], used: Set<string>, initial: string[]): string[] {
  const bench = initial.slice(0, 7);
  const free = available
    .filter((p) => !used.has(p.playerId) && !bench.includes(p.playerId))
    .sort(
      (a, b) =>
        b.overall * exhaustionPenalty(b.condition) - a.overall * exhaustionPenalty(a.condition),
    );
  const byId = new Map(available.map((p) => [p.playerId, p]));
  const hasKeeper = bench.some((id) => byId.get(id)?.primary === "GK");
  const keeper = hasKeeper ? undefined : free.find((p) => p.primary === "GK");
  if (keeper && bench.length < 7) bench.push(keeper.playerId);
  for (const p of free) {
    if (bench.length >= 7) break;
    if (p.primary === "GK" || bench.includes(p.playerId)) continue;
    bench.push(p.playerId);
  }
  return bench;
}

function lineupValue(players: LineupCandidate[], starters: LineupSlotAssignment[]): number {
  const byId = new Map(players.map((p) => [p.playerId, p]));
  return starters.reduce((total, s) => {
    const p = byId.get(s.playerId);
    if (!p) return total;
    const fitness = (p.condition / 100) * 0.7 + (p.form / 100) * 0.3;
    const penalty = exhaustionPenalty(p.condition);
    return total + p.overall * s.compatibility * (0.75 + fitness * 0.25) * penalty;
  }, 0);
}

/**
 * Formation qui tire le meilleur de l'effectif disponible (clubs IA) : chaque
 * formation est évaluée avec son onze automatique.
 */
export function chooseBestFormation(players: LineupCandidate[]): string {
  let best = "4-3-3";
  let bestValue = -1;
  for (const formation of Object.keys(FORMATIONS)) {
    const { starters } = buildAutoLineup(players, formation);
    const value = starters.length === 11 ? lineupValue(players, starters) : 0;
    if (value > bestValue + 0.01) {
      bestValue = value;
      best = formation;
    }
  }
  return best;
}

/**
 * Répare une composition enregistrée : les titulaires encore disponibles
 * gardent leur poste, seuls les postes vacants (joueur blessé, suspendu ou
 * parti) sont comblés par le meilleur joueur disponible. Le banc enregistré est
 * conservé puis complété jusqu'à 7 remplaçants.
 */
export function repairLineup(
  players: LineupCandidate[],
  formation: string,
  stored: LineupSlotAssignment[] | null,
  storedBench: string[] | null,
): { starters: LineupSlotAssignment[]; bench: string[] } {
  const slots = FORMATIONS[formation] ?? FORMATIONS["4-4-2"]!;
  const available = players.filter((p) => !p.injured && !p.suspended);
  const availableById = new Map(available.map((p) => [p.playerId, p]));
  const storedByKey = new Map((stored ?? []).map((s) => [s.slotKey, s]));

  // Une composition d'une autre formation ne peut pas être réutilisée.
  const sameShape =
    stored !== null && slots.every((slot) => storedByKey.get(slot.key)?.slotPos === slot.pos);
  if (!sameShape) return buildAutoLineup(players, formation);

  const used = new Set<string>();
  const starters: LineupSlotAssignment[] = [];
  const vacant: typeof slots = [];
  for (const slot of slots) {
    const s = storedByKey.get(slot.key);
    const p = s ? availableById.get(s.playerId) : undefined;
    if (p && !used.has(p.playerId)) {
      used.add(p.playerId);
      starters.push({
        slotKey: slot.key,
        slotPos: slot.pos,
        playerId: p.playerId,
        compatibility: positionCompatibility(slot.pos, p.primary, p.secondary),
      });
    } else {
      vacant.push(slot);
    }
  }

  // Les remplaçants désignés sont prioritaires pour combler les vides.
  const benchOrder = new Map((storedBench ?? []).map((id, i) => [id, i]));
  for (const slot of vacant) {
    let best: LineupCandidate | null = null;
    let bestScore = -1;
    for (const p of available) {
      if (used.has(p.playerId)) continue;
      const compat = positionCompatibility(slot.pos, p.primary, p.secondary);
      const fitness = (p.condition / 100) * 0.7 + (p.form / 100) * 0.3;
      const benchBonus = benchOrder.has(p.playerId) ? 1.04 : 1;
      const penalty = benchBonus * exhaustionPenalty(p.condition);
      const score = p.overall * compat * (0.75 + fitness * 0.25) * penalty;
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    if (!best) continue;
    used.add(best.playerId);
    starters.push({
      slotKey: slot.key,
      slotPos: slot.pos,
      playerId: best.playerId,
      compatibility: positionCompatibility(slot.pos, best.primary, best.secondary),
    });
  }

  const bench = fillBench(
    available,
    used,
    (storedBench ?? []).filter((id) => availableById.has(id) && !used.has(id)),
  );

  starters.sort(
    (a, b) =>
      slots.findIndex((s) => s.key === a.slotKey) - slots.findIndex((s) => s.key === b.slotKey),
  );
  return { starters, bench: bench.slice(0, 7) };
}
