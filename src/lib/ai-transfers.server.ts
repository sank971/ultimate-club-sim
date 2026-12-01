// Mercato entre clubs IA : pendant les fenêtres de transferts, chaque semaine,
// des clubs IA renforcent leur poste le plus faible en achetant à d'autres
// clubs IA. Le monde vit sans le manager : les forts recrutent, les petits
// vendent, les jeunes de deuxième division montent en Élite.

import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import { computeDemand, expectedRoleFromRank } from "@/engine/contracts";
import { positionGroup, type PositionCode } from "@/engine/positions";
import { getTransferWindowStatus } from "@/engine/transfer-window";
import { fetchAllRows } from "./pagination.server";
import { AI_MIN_SQUAD, computeAskingPrice, executeTransfer } from "./transfers.server";

type Admin = typeof supabaseAdmin;

/** Nombre maximal de transferts entre clubs IA par semaine. */
const MAX_DEALS_PER_WEEK = 3;
const AI_MAX_SQUAD = 26;

/** Profondeur souhaitée à chaque poste (n-ième meilleur joueur évalué). */
const DEPTH: Partial<Record<PositionCode, number>> = {
  GK: 1,
  CB: 2,
  RB: 1,
  LB: 1,
  DM: 1,
  CM: 2,
  RW: 1,
  LW: 1,
  ST: 1,
};

const ATTEMPT_CHANCE: Record<string, number> = { buyer: 0.45, balanced: 0.25, seller: 0.12 };
const SLOTS_BY_GROUP: Record<string, number> = { GK: 1, DEF: 4, MID: 3, ATT: 3 };

interface MarketPlayer {
  id: string;
  world_id: string;
  club_id: string;
  first_name: string;
  last_name: string;
  primary_position: string;
  secondary_positions: string[];
  overall: number;
  birth_date: string;
  market_value: number;
  morale: number;
  squad_status: string;
  weekly_wage: number;
  potential: number;
  ambition: number;
  loyalty: number;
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

function playsAt(p: MarketPlayer, pos: PositionCode): boolean {
  return p.primary_position === pos || p.secondary_positions.includes(pos);
}

/** Qualité au poste : n-ième meilleur joueur capable d'y jouer. */
function depthQuality(squad: MarketPlayer[], pos: PositionCode, depth: number): number {
  const sorted = squad
    .filter((p) => playsAt(p, pos))
    .map((p) => (p.primary_position === pos ? p.overall : p.overall - 4))
    .sort((a, b) => b - a);
  return sorted[depth - 1] ?? 40;
}

export interface AiTransferSummary {
  deals: Array<{ player: string; from: string; to: string; fee: number }>;
}

export async function runAiTransferMarket(
  admin: Admin,
  params: {
    worldId: string;
    gameDate: string;
    seasonId: string | null;
    rng: () => number;
  },
): Promise<AiTransferSummary> {
  const { worldId, gameDate, seasonId, rng } = params;
  const summary: AiTransferSummary = { deals: [] };
  if (!getTransferWindowStatus(gameDate).isOpen) return summary;

  const [{ data: clubs }, rows] = await Promise.all([
    admin
      .from("clubs")
      .select("id, name, reputation, ai_profile, balance, transfer_budget, manager_id")
      .eq("world_id", worldId),
    fetchAllRows((from, to) =>
      admin
        .from("players")
        .select(
          "id, world_id, club_id, first_name, last_name, primary_position, secondary_positions, overall, birth_date, market_value, morale, contract:player_contracts(squad_status, weekly_wage), hidden:player_hidden_attributes(potential, ambition, loyalty)",
        )
        .eq("world_id", worldId)
        .not("club_id", "is", null)
        .order("id")
        .range(from, to),
    ),
  ]);
  if (!clubs?.length) return summary;

  const players: MarketPlayer[] = rows.flatMap((r) => {
    if (!r.club_id) return [];
    const contract = (Array.isArray(r.contract) ? r.contract[0] : r.contract) as
      { squad_status: string; weekly_wage: number } | null | undefined;
    const hidden = (Array.isArray(r.hidden) ? r.hidden[0] : r.hidden) as
      { potential: number; ambition: number; loyalty: number } | null | undefined;
    return [
      {
        id: r.id,
        world_id: r.world_id,
        club_id: r.club_id,
        first_name: r.first_name,
        last_name: r.last_name,
        primary_position: r.primary_position,
        secondary_positions: r.secondary_positions ?? [],
        overall: r.overall,
        birth_date: r.birth_date,
        market_value: r.market_value,
        morale: r.morale,
        squad_status: contract?.squad_status ?? "rotation",
        weekly_wage: contract?.weekly_wage ?? 0,
        potential: hidden?.potential ?? r.overall,
        ambition: hidden?.ambition ?? 50,
        loyalty: hidden?.loyalty ?? 50,
      },
    ];
  });
  const squadOf = (clubId: string) => players.filter((p) => p.club_id === clubId);
  const clubById = new Map(clubs.map((c) => [c.id, { ...c }]));
  const aiClubs = clubs.filter((c) => c.manager_id === null);

  // Ordre de passage aléatoire (déterministe).
  const order = [...aiClubs];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }

  for (const buyerRow of order) {
    if (summary.deals.length >= MAX_DEALS_PER_WEEK) break;
    const buyer = clubById.get(buyerRow.id)!;
    if (rng() >= (ATTEMPT_CHANCE[buyer.ai_profile] ?? 0.2)) continue;
    if (buyer.transfer_budget < 300_000) continue;
    const squad = squadOf(buyer.id);
    if (squad.length >= AI_MAX_SQUAD) continue;

    // Poste le plus faible au regard du niveau du onze.
    const top11 = [...squad].sort((a, b) => b.overall - a.overall).slice(0, 11);
    const level = top11.reduce((a, p) => a + p.overall, 0) / Math.max(top11.length, 1);
    let need: { pos: PositionCode; quality: number; gap: number } | null = null;
    for (const [pos, depth] of Object.entries(DEPTH) as [PositionCode, number][]) {
      const quality = depthQuality(squad, pos, depth);
      const gap = level - quality;
      if (!need || gap > need.gap) need = { pos, quality, gap };
    }
    if (!need || need.gap < 1.5) continue;

    // Cibles : joueurs de clubs IA, nettement meilleurs à ce poste, abordables
    // et prêts à rejoindre le projet.
    let best: { target: MarketPlayer; fee: number; score: number } | null = null;
    for (const target of players) {
      if (target.club_id === buyer.id || target.primary_position !== need.pos) continue;
      const seller = clubById.get(target.club_id);
      if (!seller || seller.manager_id !== null) continue;
      if (target.overall < need.quality + 2) continue;
      if (ageAt(target.birth_date, gameDate) > 31) continue;
      const sellerSquad = squadOf(seller.id);
      if (sellerSquad.length <= AI_MIN_SQUAD) continue;
      if (
        target.primary_position === "GK" &&
        sellerSquad.filter((p) => p.primary_position === "GK").length <= 2
      ) {
        continue;
      }
      const fee = computeAskingPrice(target.market_value, target.squad_status, seller.ai_profile);
      if (fee > buyer.transfer_budget * 0.9) continue;
      const group = positionGroup(target.primary_position as PositionCode);
      const better = squad.filter(
        (p) =>
          positionGroup(p.primary_position as PositionCode) === group && p.overall > target.overall,
      ).length;
      const demand = computeDemand({
        overall: target.overall,
        potential: target.potential,
        age: ageAt(target.birth_date, gameDate),
        marketValue: target.market_value,
        currentWage: target.weekly_wage,
        morale: target.morale,
        ambition: target.ambition,
        loyalty: target.loyalty,
        clubReputation: buyer.reputation,
        expectedRole: expectedRoleFromRank(better, SLOTS_BY_GROUP[group] ?? 3),
        renewal: false,
      });
      if ("refuses" in demand) continue;
      const score =
        (target.overall - need.quality) / Math.sqrt(fee / 1_000_000 + 0.5) + rng() * 0.3;
      if (!best || score > best.score) best = { target, fee, score };
    }
    if (!best) continue;

    const { target, fee } = best;
    const seller = clubById.get(target.club_id)!;
    const group = positionGroup(target.primary_position as PositionCode);
    const better = squad.filter(
      (p) =>
        positionGroup(p.primary_position as PositionCode) === group && p.overall > target.overall,
    ).length;
    const role = expectedRoleFromRank(better, SLOTS_BY_GROUP[group] ?? 3);
    const demand = computeDemand({
      overall: target.overall,
      potential: target.potential,
      age: ageAt(target.birth_date, gameDate),
      marketValue: target.market_value,
      currentWage: target.weekly_wage,
      morale: target.morale,
      ambition: target.ambition,
      loyalty: target.loyalty,
      clubReputation: buyer.reputation,
      expectedRole: role,
      renewal: false,
    });
    if ("refuses" in demand) continue;

    await executeTransfer(admin, {
      player: target,
      sellerClub: seller,
      buyerClub: buyer,
      amount: fee,
      previousWage: target.weekly_wage,
      gameDate,
      seasonId,
      terms: {
        weeklyWage: demand.weeklyWage,
        years: demand.years,
        squadStatus: role,
        signingBonus: 0,
      },
    });

    // Mise à jour de l'état en mémoire pour les clubs suivants.
    buyer.balance -= fee;
    buyer.transfer_budget -= fee;
    seller.balance += fee;
    seller.transfer_budget += Math.round(fee * 0.7);
    target.club_id = buyer.id;
    target.weekly_wage = demand.weeklyWage;
    summary.deals.push({
      player: `${target.first_name} ${target.last_name}`,
      from: seller.name,
      to: buyer.name,
      fee,
    });
  }
  return summary;
}
