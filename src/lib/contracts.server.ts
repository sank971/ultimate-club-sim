// Contrats : négociation (prolongation d'un joueur du club, ou contrat d'une
// recrue une fois l'indemnité acceptée par son club), plafond de masse
// salariale, et fin de contrat en intersaison (départs libres, prolongations
// des clubs IA).

import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  computeDemand,
  evaluateOffer,
  expectedRoleFromRank,
  marketWage,
  preferredYears,
  requiredWage,
  ROLE_LABELS,
  MAX_YEARS,
  MIN_YEARS,
  type ContractTerms,
  type Demand,
  type NegotiationContext,
  type NegotiationDecision,
  type SquadRole,
} from "@/engine/contracts";
import { positionGroup, type PositionCode } from "@/engine/positions";
import { assertTransferWindowOpen } from "@/engine/transfer-window";
import { contractEndDate } from "./divisions.server";
import { executeTransfer } from "./transfers.server";

type Admin = typeof supabaseAdmin;

/** Titulaires attendus par ligne dans un onze type. */
const SLOTS_BY_GROUP: Record<string, number> = { GK: 1, DEF: 4, MID: 3, ATT: 3 };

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

/** Statut mérité par un joueur dans un effectif (lui compris ou non). */
export function expectedRoleInSquad(
  player: { id: string; overall: number; primary_position: string },
  squad: { id: string; overall: number; primary_position: string }[],
): SquadRole {
  const group = positionGroup(player.primary_position as PositionCode);
  const better = squad.filter(
    (p) =>
      p.id !== player.id &&
      positionGroup(p.primary_position as PositionCode) === group &&
      p.overall > player.overall,
  ).length;
  return expectedRoleFromRank(better, SLOTS_BY_GROUP[group] ?? 3);
}

interface NegotiationSetup {
  ctx: NegotiationContext;
  playerName: string;
  player: {
    id: string;
    world_id: string;
    club_id: string | null;
    first_name: string;
    last_name: string;
    market_value: number;
    morale: number;
  };
  currentWage: number;
  currentEnd: string | null;
  currentRole: string | null;
  gameDate: string;
  wageBill: number;
  wageBudget: number;
  targetClub: { id: string; name: string; balance: number; reputation: number };
}

async function loadSetup(
  admin: Admin,
  params: { playerId: string; targetClubId: string; renewal: boolean },
): Promise<NegotiationSetup> {
  const { playerId, targetClubId, renewal } = params;
  const [{ data: player }, { data: hidden }, { data: contract }, { data: club }] =
    await Promise.all([
      admin
        .from("players")
        .select(
          "id, world_id, club_id, first_name, last_name, birth_date, overall, primary_position, market_value, morale",
        )
        .eq("id", playerId)
        .single(),
      admin
        .from("player_hidden_attributes")
        .select("potential, ambition, loyalty")
        .eq("player_id", playerId)
        .maybeSingle(),
      admin
        .from("player_contracts")
        .select("weekly_wage, end_date, squad_status")
        .eq("player_id", playerId)
        .maybeSingle(),
      admin
        .from("clubs")
        .select("id, name, balance, reputation, wage_budget, world_id")
        .eq("id", targetClubId)
        .single(),
    ]);
  if (!player || !club) throw new Error("Joueur ou club introuvable");

  const [{ data: world }, { data: squad }, { data: wages }] = await Promise.all([
    admin.from("game_worlds").select("game_date").eq("id", club.world_id).single(),
    admin.from("players").select("id, overall, primary_position").eq("club_id", targetClubId),
    admin.from("player_contracts").select("weekly_wage").eq("club_id", targetClubId),
  ]);
  const gameDate = world?.game_date ?? "2026-08-01";
  const currentWage = contract?.weekly_wage ?? 0;

  return {
    ctx: {
      overall: player.overall,
      potential: hidden?.potential ?? player.overall,
      age: ageAt(player.birth_date, gameDate),
      marketValue: player.market_value,
      currentWage,
      morale: player.morale,
      ambition: hidden?.ambition ?? 50,
      loyalty: hidden?.loyalty ?? 50,
      clubReputation: club.reputation,
      expectedRole: expectedRoleInSquad(player, squad ?? []),
      renewal,
    },
    playerName: `${player.first_name} ${player.last_name}`,
    player,
    currentWage,
    currentEnd: contract?.end_date ?? null,
    currentRole: contract?.squad_status ?? null,
    gameDate,
    wageBill: (wages ?? []).reduce((acc, c) => acc + c.weekly_wage, 0),
    wageBudget: club.wage_budget,
    targetClub: {
      id: club.id,
      name: club.name,
      balance: club.balance,
      reputation: club.reputation,
    },
  };
}

async function loadUserClub(admin: Admin, userId: string) {
  const { data: club } = await admin
    .from("clubs")
    .select("id, name, world_id")
    .eq("manager_id", userId)
    .maybeSingle();
  if (!club) throw new Error("Aucun club géré");
  return club;
}

/** Résout le contexte : prolongation (joueur du club) ou recrue (offre « agreed »). */
async function resolveMode(admin: Admin, userId: string, playerId: string, offerId: string | null) {
  const userClub = await loadUserClub(admin, userId);
  if (offerId) {
    const { data: offer } = await admin
      .from("transfer_offers")
      .select("id, player_id, from_club_id, to_club_id, amount, status")
      .eq("id", offerId)
      .single();
    if (!offer || offer.from_club_id !== userClub.id || offer.player_id !== playerId) {
      throw new Error("Offre introuvable");
    }
    if (offer.status !== "agreed") {
      throw new Error("Aucun accord sur l'indemnité : le contrat ne peut pas être négocié");
    }
    return { userClub, offer, renewal: false };
  }
  const { data: player } = await admin
    .from("players")
    .select("club_id")
    .eq("id", playerId)
    .single();
  if (!player || player.club_id !== userClub.id) {
    throw new Error("Seuls les joueurs de votre effectif peuvent être prolongés");
  }
  return { userClub, offer: null, renewal: true };
}

export interface ContractDemandsView {
  mode: "renewal" | "transfer";
  playerName: string;
  currentWage: number;
  currentEnd: string | null;
  currentRole: string | null;
  marketWage: number;
  expectedRole: SquadRole;
  /** Exigences, ou motif de refus de négocier. */
  demand: Demand | null;
  refusal: string | null;
  /** Salaire demandé pour chaque durée possible au statut attendu. */
  wageByYears: Record<number, number>;
  wageBill: number;
  wageBudget: number;
  balance: number;
  fee: number | null;
}

export async function getContractDemands(
  admin: Admin,
  userId: string,
  params: { playerId: string; offerId: string | null },
): Promise<ContractDemandsView> {
  const { userClub, offer, renewal } = await resolveMode(
    admin,
    userId,
    params.playerId,
    params.offerId,
  );
  const setup = await loadSetup(admin, {
    playerId: params.playerId,
    targetClubId: userClub.id,
    renewal,
  });
  const demand = computeDemand(setup.ctx);
  const refused = "refuses" in demand;
  const wageByYears: Record<number, number> = {};
  if (!refused) {
    for (let years = MIN_YEARS; years <= MAX_YEARS; years++) {
      wageByYears[years] = requiredWage(demand, setup.ctx, {
        weeklyWage: 0,
        years,
        role: demand.role,
        signingBonus: 0,
      });
    }
  }
  return {
    mode: renewal ? "renewal" : "transfer",
    playerName: setup.playerName,
    currentWage: setup.currentWage,
    currentEnd: setup.currentEnd,
    currentRole: setup.currentRole,
    marketWage: marketWage(setup.ctx.marketValue),
    expectedRole: setup.ctx.expectedRole,
    demand: refused ? null : demand,
    refusal: refused ? demand.reason : null,
    wageByYears,
    // Pour une prolongation, le salaire actuel quitte la masse salariale.
    wageBill: setup.wageBill - (renewal ? setup.currentWage : 0),
    wageBudget: setup.wageBudget,
    balance: setup.targetClub.balance,
    fee: offer?.amount ?? null,
  };
}

export interface ContractOutcome {
  decision: NegotiationDecision;
  askedWage: number;
  message: string;
}

export async function proposeContract(
  admin: Admin,
  userId: string,
  params: { playerId: string; offerId: string | null; terms: ContractTerms },
): Promise<ContractOutcome> {
  const { userClub, offer, renewal } = await resolveMode(
    admin,
    userId,
    params.playerId,
    params.offerId,
  );
  const setup = await loadSetup(admin, {
    playerId: params.playerId,
    targetClubId: userClub.id,
    renewal,
  });
  const terms: ContractTerms = {
    weeklyWage: Math.max(500, Math.round(params.terms.weeklyWage / 100) * 100),
    years: Math.min(MAX_YEARS, Math.max(MIN_YEARS, Math.round(params.terms.years))),
    role: params.terms.role,
    signingBonus: Math.max(0, Math.round(params.terms.signingBonus / 1000) * 1000),
  };
  if (!renewal) assertTransferWindowOpen(setup.gameDate);

  // Le conseil fait respecter la masse salariale autorisée.
  const newBill = setup.wageBill - (renewal ? setup.currentWage : 0) + terms.weeklyWage;
  if (newBill > setup.wageBudget) {
    throw new Error(
      `Le conseil refuse : la masse salariale atteindrait ${fmt(newBill)}/sem pour ${fmt(setup.wageBudget)}/sem autorisés.`,
    );
  }
  if (terms.signingBonus > setup.targetClub.balance) {
    throw new Error("Trésorerie insuffisante pour la prime à la signature");
  }

  const result = evaluateOffer(setup.ctx, terms, setup.playerName);

  if (result.decision !== "accepted") {
    if (renewal && result.decision === "rejected") {
      // Une proposition jugée insultante entame le moral.
      await admin
        .from("players")
        .update({ morale: Math.max(1, setup.player.morale - 3) })
        .eq("id", setup.player.id);
    }
    if (!renewal && offer && result.decision === "refused") {
      await admin
        .from("transfer_offers")
        .update({ status: "rejected", responded_at: new Date().toISOString() })
        .eq("id", offer.id);
    }
    return { decision: result.decision, askedWage: result.askedWage, message: result.message };
  }

  if (renewal) {
    await admin
      .from("player_contracts")
      .update({
        weekly_wage: terms.weeklyWage,
        end_date: contractEndDate(setup.gameDate, terms.years),
        squad_status: terms.role,
      })
      .eq("player_id", setup.player.id);
    await admin
      .from("players")
      .update({ morale: Math.min(99, setup.player.morale + 6) })
      .eq("id", setup.player.id);
    if (terms.signingBonus > 0) {
      await admin
        .from("clubs")
        .update({ balance: setup.targetClub.balance - terms.signingBonus })
        .eq("id", userClub.id);
      await admin.from("club_finances").insert({
        club_id: userClub.id,
        season_id: null,
        category: "signing_bonus",
        amount: -terms.signingBonus,
        description: `Prime de prolongation — ${setup.playerName}`,
        occurred_on: setup.gameDate,
      });
    }
    return {
      decision: "accepted",
      askedWage: result.askedWage,
      message: `${setup.playerName} prolonge jusqu'en ${contractEndDate(setup.gameDate, terms.years).slice(0, 4)} (${ROLE_LABELS[terms.role].toLowerCase()}, ${fmt(terms.weeklyWage)}/sem).`,
    };
  }

  // Recrue : l'indemnité est déjà acceptée, le transfert est finalisé.
  if (!offer) throw new Error("Offre introuvable");
  const [{ data: seller }, { data: buyer }, { data: player }, { data: season }] = await Promise.all(
    [
      admin
        .from("clubs")
        .select("id, name, balance, transfer_budget, manager_id")
        .eq("id", offer.to_club_id)
        .single(),
      admin
        .from("clubs")
        .select("id, name, balance, transfer_budget, manager_id")
        .eq("id", userClub.id)
        .single(),
      admin
        .from("players")
        .select("id, first_name, last_name, market_value, world_id, club_id")
        .eq("id", setup.player.id)
        .single(),
      admin
        .from("seasons")
        .select("id")
        .eq("world_id", userClub.world_id)
        .order("started_on", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ],
  );
  if (!seller || !buyer || !player) throw new Error("Transfert introuvable");
  if (player.club_id !== seller.id) throw new Error("Ce joueur n'appartient plus au club vendeur");
  if (seller.manager_id) throw new Error("Ce joueur appartient au club d'un autre manager : vente impossible sans son accord.");
  if (offer.amount > buyer.transfer_budget) {
    throw new Error("Budget transferts insuffisant pour finaliser ce transfert");
  }
  await executeTransfer(admin, {
    player,
    sellerClub: seller,
    buyerClub: buyer,
    amount: offer.amount,
    previousWage: setup.currentWage,
    gameDate: setup.gameDate,
    seasonId: season?.id ?? null,
    terms: {
      weeklyWage: terms.weeklyWage,
      years: terms.years,
      squadStatus: terms.role,
      signingBonus: terms.signingBonus,
    },
  });
  await admin
    .from("transfer_offers")
    .update({ status: "accepted", responded_at: new Date().toISOString() })
    .eq("id", offer.id);
  return {
    decision: "accepted",
    askedWage: result.askedWage,
    message: `${setup.playerName} signe ${terms.years} an${terms.years > 1 ? "s" : ""} pour ${fmt(terms.weeklyWage)}/sem !`,
  };
}

function fmt(value: number): string {
  return `${new Intl.NumberFormat("fr-FR").format(value)} €`;
}

// ---------------------------------------------------------------------------
// Intersaison : contrats arrivés à échéance.
// ---------------------------------------------------------------------------

export interface ContractExpirySummary {
  /** Joueurs du club géré partis libres. */
  userDepartures: Array<{ name: string; toClub: string }>;
  aiRenewals: number;
  aiDepartures: number;
}

/**
 * Contrats expirant avant la nouvelle saison :
 * - club géré : le joueur non prolongé part libre vers un club IA ;
 * - club IA : prolongation automatique au prix du marché, sauf pour les
 *   vétérans de faible niveau qui partent (retraite gérée ailleurs).
 */
export async function processContractExpiries(
  admin: Admin,
  params: {
    worldId: string;
    newSeasonStart: string;
    userClubId: string;
    seasonId: string | null;
    rng: () => number;
  },
): Promise<ContractExpirySummary> {
  const { worldId, newSeasonStart, userClubId, seasonId, rng } = params;
  const summary: ContractExpirySummary = { userDepartures: [], aiRenewals: 0, aiDepartures: 0 };

  const [{ data: clubs }, { data: expiring }] = await Promise.all([
    admin
      .from("clubs")
      .select("id, name, reputation, manager_id, balance, transfer_budget")
      .eq("world_id", worldId),
    admin
      .from("player_contracts")
      .select(
        "id, player_id, club_id, weekly_wage, player:players!inner(id, world_id, first_name, last_name, birth_date, overall, primary_position, market_value, club_id)",
      )
      .eq("player.world_id", worldId)
      .lt("end_date", newSeasonStart),
  ]);
  const clubById = new Map((clubs ?? []).map((c) => [c.id, c]));
  const aiClubs = (clubs ?? []).filter((c) => c.manager_id === null);
  if (!expiring?.length) return summary;

  // Effectifs par club pour trouver une destination aux joueurs libres.
  const { data: squads } = await admin
    .from("players")
    .select("id, club_id, overall, primary_position")
    .eq("world_id", worldId)
    .not("club_id", "is", null);
  const squadByClub = new Map<
    string,
    { id: string; overall: number; primary_position: string }[]
  >();
  for (const p of squads ?? []) {
    if (!p.club_id) continue;
    const list = squadByClub.get(p.club_id) ?? [];
    list.push(p);
    squadByClub.set(p.club_id, list);
  }

  for (const row of expiring) {
    const player = row.player as {
      id: string;
      world_id: string;
      first_name: string;
      last_name: string;
      birth_date: string;
      overall: number;
      primary_position: string;
      market_value: number;
      club_id: string | null;
    };
    const club = clubById.get(row.club_id);
    if (!club || player.club_id !== row.club_id) continue;
    const age = ageAt(player.birth_date, newSeasonStart);
    const wage = marketWage(player.market_value);

    if (club.manager_id === null) {
      // Club IA : prolongation au prix du marché.
      await admin
        .from("player_contracts")
        .update({
          weekly_wage: Math.max(wage, Math.round(row.weekly_wage * 1.03)),
          end_date: contractEndDate(
            newSeasonStart,
            preferredYears(age, player.overall, player.overall),
          ),
        })
        .eq("id", row.id);
      summary.aiRenewals++;
      continue;
    }

    // Club géré : le joueur part libre. Destination : le club IA où il serait
    // le plus utile, parmi ceux dont le niveau lui convient.
    const candidates = aiClubs
      .filter((c) => c.reputation * 0.4 + 45 >= player.overall - 10)
      .map((c) => {
        const squad = squadByClub.get(c.id) ?? [];
        const role = expectedRoleInSquad(player, squad);
        const score =
          (role === "starter" ? 3 : role === "rotation" ? 1.5 : 0.5) +
          c.reputation / 50 -
          squad.length / 20 +
          rng() * 0.5;
        return { club: c, score };
      })
      .sort((a, b) => b.score - a.score);
    const destination = candidates[0]?.club ?? aiClubs[Math.floor(rng() * aiClubs.length)];
    if (!destination) continue;

    await admin.from("player_contracts").delete().eq("id", row.id);
    await admin.from("player_training").delete().eq("player_id", player.id);
    await admin.from("players").update({ club_id: destination.id, morale: 70 }).eq("id", player.id);
    await admin.from("player_contracts").insert({
      player_id: player.id,
      club_id: destination.id,
      weekly_wage: Math.max(wage, row.weekly_wage),
      start_date: newSeasonStart,
      end_date: contractEndDate(
        newSeasonStart,
        preferredYears(age, player.overall, player.overall),
      ),
      squad_status: "rotation",
    });
    await admin.from("transfers").insert({
      world_id: worldId,
      season_id: seasonId,
      player_id: player.id,
      from_club_id: club.id,
      to_club_id: destination.id,
      fee: 0,
      occurred_on: newSeasonStart,
    });
    const name = `${player.first_name} ${player.last_name}`;
    await admin.from("news").insert({
      world_id: worldId,
      season_id: seasonId,
      type: "transfer",
      title: `${name} quitte ${club.name} libre`,
      body: `En fin de contrat, ${name} s'engage avec ${destination.name}.`,
    });
    const squad = squadByClub.get(destination.id) ?? [];
    squad.push({
      id: player.id,
      overall: player.overall,
      primary_position: player.primary_position,
    });
    squadByClub.set(destination.id, squad);
    if (club.id === userClubId) summary.userDepartures.push({ name, toClub: destination.name });
    else summary.aiDepartures++;
  }
  return summary;
}

/** Joueurs du club dont le contrat expire avant `before` (alerte du manager). */
export async function listExpiringContracts(
  admin: Admin,
  clubId: string,
  before: string,
): Promise<string[]> {
  const { data } = await admin
    .from("player_contracts")
    .select("end_date, player:players!inner(first_name, last_name, overall)")
    .eq("club_id", clubId)
    .lt("end_date", before);
  return (data ?? [])
    .map((row) => row.player as { first_name: string; last_name: string; overall: number })
    .sort((a, b) => b.overall - a.overall)
    .map((p) => `${p.first_name} ${p.last_name} (${p.overall})`);
}
