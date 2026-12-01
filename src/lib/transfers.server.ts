// Logique serveur du mercato : évaluation IA des offres et exécution
// complète d'un transfert (contrat, finances, historique, news).
// Toutes les écritures passent par le client admin après vérification
// de l'appelant dans les fonctions RPC.

import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import { assertTransferWindowOpen, getTransferWindowStatus } from "@/engine/transfer-window";
import type { SquadRole } from "@/engine/contracts";
import { contractEndDate } from "./divisions.server";

type Admin = typeof supabaseAdmin;

export function computeAskingPrice(
  marketValue: number,
  squadStatus: string,
  aiProfile: string,
): number {
  const profileFactor = aiProfile === "seller" ? 1.15 : aiProfile === "buyer" ? 1.6 : 1.35;
  const statusFactor = squadStatus === "starter" ? 1.2 : squadStatus === "reserve" ? 0.85 : 1;
  return Math.max(
    50_000,
    Math.round((marketValue * profileFactor * statusFactor) / 10_000) * 10_000,
  );
}

function minimumAcceptablePrice(askingPrice: number, aiProfile: string): number {
  const acceptanceFactor = aiProfile === "seller" ? 0.95 : aiProfile === "buyer" ? 0.85 : 0.9;
  return Math.ceil((askingPrice * acceptanceFactor) / 10_000) * 10_000;
}

function buyerMaximumPrice(offerAmount: number, aiProfile: string, budget: number): number {
  const premium = aiProfile === "buyer" ? 1.2 : aiProfile === "seller" ? 1.05 : 1.1;
  const willingness = Math.floor((offerAmount * premium) / 10_000) * 10_000;
  return Math.min(budget, Math.max(offerAmount, willingness));
}

/** Effectif minimal qu'un club IA accepte de conserver après une vente. */
export const AI_MIN_SQUAD = 18;
/** Effectif minimal d'un club géré pour pouvoir vendre. */
export const MANAGED_MIN_SQUAD = 16;

/**
 * Refus de principe d'un club vendeur : effectif trop court, ou dernier
 * gardien de secours. Retourne le motif, ou null si la vente est possible.
 */
async function sellerRefusal(
  admin: Admin,
  sellerClubId: string,
  playerId: string,
  minSquad: number,
): Promise<string | null> {
  const { data: squad } = await admin
    .from("players")
    .select("id, primary_position")
    .eq("club_id", sellerClubId);
  const players = squad ?? [];
  if (players.length <= minSquad) {
    return `effectif trop juste (${players.length} joueurs, minimum ${minSquad})`;
  }
  const target = players.find((p) => p.id === playerId);
  if (target?.primary_position === "GK") {
    const keepers = players.filter((p) => p.primary_position === "GK").length;
    if (keepers <= 2) return "il ne resterait qu'un seul gardien";
  }
  return null;
}

export interface OfferOutcome {
  offerId: string;
  /** `agreed` : indemnité acceptée, reste à négocier le contrat du joueur. */
  status: "accepted" | "rejected" | "countered" | "agreed";
  askingPrice: number;
  counterAmount: number | null;
  playerName: string;
  sellerName: string;
  message: string;
}

interface PlayerRow {
  id: string;
  first_name: string;
  last_name: string;
  market_value: number;
  world_id: string;
  club_id: string | null;
}

/** Conditions du contrat signé par le joueur transféré. */
export interface TransferContractTerms {
  weeklyWage: number;
  years: number;
  squadStatus: SquadRole;
  signingBonus: number;
}

export async function executeTransfer(
  admin: Admin,
  params: {
    player: PlayerRow;
    sellerClub: { id: string; name: string; balance: number; transfer_budget: number };
    buyerClub: {
      id: string;
      name: string;
      balance: number;
      transfer_budget: number;
      manager_id: string | null;
    };
    amount: number;
    previousWage: number;
    gameDate: string;
    seasonId: string | null;
    /** Conditions négociées ; à défaut, +10 % de salaire sur 3 ans. */
    terms?: TransferContractTerms;
  },
): Promise<void> {
  const { player, sellerClub, buyerClub, amount, previousWage, gameDate, seasonId, terms } = params;

  const { error: moveErr } = await admin
    .from("players")
    .update({ club_id: buyerClub.id, morale: 80 })
    .eq("id", player.id);
  if (moveErr) throw new Error(`Transfert: ${moveErr.message}`);

  // La composition du vendeur référence peut-être le joueur parti : on la
  // réinitialise (le moteur reconstruira un onze automatique).
  await admin.from("lineups").delete().eq("club_id", sellerClub.id);

  // Le programme d'entraînement appartenait à l'ancien club.
  await admin.from("player_training").delete().eq("player_id", player.id);

  await admin.from("player_contracts").delete().eq("player_id", player.id);
  const newWage = terms?.weeklyWage ?? Math.max(500, Math.round((previousWage * 1.1) / 100) * 100);
  const { error: contractErr } = await admin.from("player_contracts").insert({
    player_id: player.id,
    club_id: buyerClub.id,
    weekly_wage: newWage,
    start_date: gameDate,
    end_date: contractEndDate(gameDate, terms?.years ?? 3),
    squad_status: terms?.squadStatus ?? "rotation",
  });
  if (contractErr) throw new Error(`Contrat: ${contractErr.message}`);

  const bonus = terms?.signingBonus ?? 0;
  await admin
    .from("clubs")
    .update({
      balance: buyerClub.balance - amount - bonus,
      transfer_budget: buyerClub.transfer_budget - amount,
    })
    .eq("id", buyerClub.id);
  if (bonus > 0) {
    await admin.from("club_finances").insert({
      club_id: buyerClub.id,
      season_id: seasonId,
      category: "signing_bonus",
      amount: -bonus,
      description: `Prime à la signature — ${player.first_name} ${player.last_name}`,
      occurred_on: gameDate,
    });
  }
  await admin
    .from("clubs")
    .update({
      balance: sellerClub.balance + amount,
      transfer_budget: sellerClub.transfer_budget + Math.round(amount * 0.7),
    })
    .eq("id", sellerClub.id);

  await admin.from("club_finances").insert([
    {
      club_id: buyerClub.id,
      season_id: seasonId,
      category: "transfer_out",
      amount: -amount,
      description: `Transfert de ${player.first_name} ${player.last_name} (${sellerClub.name})`,
      occurred_on: gameDate,
    },
    {
      club_id: sellerClub.id,
      season_id: seasonId,
      category: "transfer_in",
      amount,
      description: `Vente de ${player.first_name} ${player.last_name} (${buyerClub.name})`,
      occurred_on: gameDate,
    },
  ]);

  await admin.from("transfers").insert({
    world_id: player.world_id,
    season_id: seasonId,
    player_id: player.id,
    from_club_id: sellerClub.id,
    to_club_id: buyerClub.id,
    fee: amount,
    occurred_on: gameDate,
  });

  await admin
    .from("players")
    .update({ market_value: Math.round(player.market_value * 1.08) })
    .eq("id", player.id);

  await admin.from("news").insert({
    world_id: player.world_id,
    season_id: seasonId,
    type: "transfer",
    title: `${player.first_name} ${player.last_name} rejoint ${buyerClub.name}`,
    body: `${sellerClub.name} a cédé ${player.first_name} ${player.last_name} à ${buyerClub.name} pour ${(amount / 1_000_000).toFixed(1)} M€.`,
  });

  if (buyerClub.manager_id) {
    await admin.from("notifications").insert({
      user_id: buyerClub.manager_id,
      club_id: buyerClub.id,
      world_id: player.world_id,
      type: "transfer",
      title: "Transfert conclu",
      body: `${player.first_name} ${player.last_name} signe dans votre club pour ${(amount / 1_000_000).toFixed(1)} M€.`,
    });
  }
}

async function loadContext(admin: Admin, userId: string) {
  const { data: buyerClub } = await admin
    .from("clubs")
    .select("id, name, world_id, balance, transfer_budget, manager_id")
    .eq("manager_id", userId)
    .maybeSingle();
  if (!buyerClub) throw new Error("Aucun club géré");

  const [{ data: world }, { data: season }] = await Promise.all([
    admin.from("game_worlds").select("game_date").eq("id", buyerClub.world_id).single(),
    admin
      .from("seasons")
      .select("id")
      .eq("world_id", buyerClub.world_id)
      .order("started_on", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  return {
    buyerClub,
    gameDate: world?.game_date ?? "2026-08-01",
    seasonId: season?.id ?? null,
  };
}

export async function submitOffer(
  admin: Admin,
  userId: string,
  playerId: string,
  amount: number,
): Promise<OfferOutcome> {
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("Montant invalide");
  const { buyerClub, gameDate, seasonId } = await loadContext(admin, userId);
  assertTransferWindowOpen(gameDate);

  if (amount > buyerClub.transfer_budget) {
    throw new Error("Budget transferts insuffisant pour cette offre");
  }

  const { data: player } = await admin
    .from("players")
    .select("id, first_name, last_name, market_value, world_id, club_id")
    .eq("id", playerId)
    .single();
  if (!player || !player.club_id) throw new Error("Joueur introuvable");
  if (player.world_id !== buyerClub.world_id) throw new Error("Joueur hors de votre monde");
  if (player.club_id === buyerClub.id) throw new Error("Ce joueur évolue déjà dans votre club");

  const { data: sellerClub } = await admin
    .from("clubs")
    .select("id, name, balance, transfer_budget, ai_profile, manager_id")
    .eq("id", player.club_id)
    .single();
  if (!sellerClub) throw new Error("Club vendeur introuvable");
  if (sellerClub.manager_id) {
    throw new Error("Ce joueur appartient au club d'un autre manager : vente impossible sans son accord.");
  }

  const { data: contract } = await admin
    .from("player_contracts")
    .select("weekly_wage, squad_status")
    .eq("player_id", player.id)
    .maybeSingle();

  const asking = computeAskingPrice(
    player.market_value,
    contract?.squad_status ?? "rotation",
    sellerClub.ai_profile,
  );

  const refusal = await sellerRefusal(admin, sellerClub.id, player.id, AI_MIN_SQUAD);
  if (refusal) {
    throw new Error(
      `${sellerClub.name} refuse de vendre ${player.first_name} ${player.last_name} : ${refusal}.`,
    );
  }

  let status: OfferOutcome["status"];
  let counterAmount: number | null = null;
  const minimumPrice = minimumAcceptablePrice(asking, sellerClub.ai_profile);
  if (amount >= asking) {
    // Accord entre clubs : il reste à convaincre le joueur (contrat).
    status = "agreed";
  } else if (amount >= minimumPrice) {
    status = "countered";
    counterAmount = asking;
  } else {
    status = "rejected";
  }

  const { data: offer, error: offerErr } = await admin
    .from("transfer_offers")
    .insert({
      world_id: buyerClub.world_id,
      player_id: player.id,
      from_club_id: buyerClub.id,
      to_club_id: sellerClub.id,
      amount,
      status,
      counter_amount: counterAmount,
      responded_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (offerErr || !offer) throw new Error(`Offre: ${offerErr?.message}`);

  const playerName = `${player.first_name} ${player.last_name}`;
  let message: string;
  if (status === "agreed") {
    message = `${sellerClub.name} accepte l'indemnité. Négociez maintenant le contrat de ${playerName}.`;
  } else if (status === "countered") {
    message = `${sellerClub.name} réclame ${(asking / 1_000_000).toFixed(1)} M€ pour ${playerName}.`;
  } else {
    message = `${sellerClub.name} juge votre offre insuffisante pour ${playerName}.`;
  }

  return {
    offerId: offer.id,
    status,
    askingPrice: asking,
    counterAmount,
    playerName,
    sellerName: sellerClub.name,
    message,
  };
}

export async function answerCounter(
  admin: Admin,
  userId: string,
  offerId: string,
  accept: boolean,
): Promise<OfferOutcome> {
  const { buyerClub, gameDate } = await loadContext(admin, userId);
  if (accept) assertTransferWindowOpen(gameDate);

  const { data: offer } = await admin
    .from("transfer_offers")
    .select("*")
    .eq("id", offerId)
    .single();
  if (!offer) throw new Error("Offre introuvable");
  if (offer.from_club_id !== buyerClub.id) throw new Error("Cette offre ne vous appartient pas");
  if (offer.status !== "countered" || offer.counter_amount == null) {
    throw new Error("Cette offre n'attend pas de réponse");
  }

  const { data: player } = await admin
    .from("players")
    .select("id, first_name, last_name, market_value, world_id, club_id")
    .eq("id", offer.player_id)
    .single();
  const { data: sellerClub } = await admin
    .from("clubs")
    .select("id, name, balance, transfer_budget, ai_profile, manager_id")
    .eq("id", offer.to_club_id)
    .single();
  if (!player || !sellerClub) throw new Error("Joueur ou club introuvable");
  if (sellerClub.manager_id) throw new Error("Ce joueur appartient au club d'un autre manager : vente impossible sans son accord.");

  const playerName = `${player.first_name} ${player.last_name}`;

  if (!accept) {
    const { error } = await admin
      .from("transfer_offers")
      .update({ status: "rejected", responded_at: new Date().toISOString() })
      .eq("id", offer.id);
    if (error) throw new Error(`Refus de la contre-offre: ${error.message}`);
    return {
      offerId: offer.id,
      status: "rejected",
      askingPrice: offer.counter_amount,
      counterAmount: null,
      playerName,
      sellerName: sellerClub.name,
      message: `Vous renoncez à ${playerName}.`,
    };
  }

  if (offer.counter_amount > buyerClub.transfer_budget) {
    throw new Error("Budget transferts insuffisant pour accepter la contre-offre");
  }
  if (player.club_id !== sellerClub.id) {
    throw new Error("Ce joueur n'appartient plus au club vendeur");
  }
  const refusal = await sellerRefusal(admin, sellerClub.id, player.id, AI_MIN_SQUAD);
  if (refusal) {
    throw new Error(`${sellerClub.name} ne peut plus vendre ${playerName} : ${refusal}.`);
  }

  // Accord entre clubs au prix demandé : reste le contrat du joueur.
  const { error: updateError } = await admin
    .from("transfer_offers")
    .update({
      status: "agreed",
      amount: offer.counter_amount,
      responded_at: new Date().toISOString(),
    })
    .eq("id", offer.id);
  if (updateError) throw new Error(`Confirmation de la contre-offre: ${updateError.message}`);

  return {
    offerId: offer.id,
    status: "agreed",
    askingPrice: offer.counter_amount,
    counterAmount: null,
    playerName,
    sellerName: sellerClub.name,
    message: `Accord à ${(offer.counter_amount / 1_000_000).toFixed(1)} M€ avec ${sellerClub.name}. Négociez maintenant le contrat de ${playerName}.`,
  };
}

export async function counterTransferOffer(
  admin: Admin,
  userId: string,
  offerId: string,
  amount: number,
): Promise<OfferOutcome> {
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("Montant invalide");
  const { buyerClub, gameDate } = await loadContext(admin, userId);
  assertTransferWindowOpen(gameDate);
  if (amount > buyerClub.transfer_budget) {
    throw new Error("Budget transferts insuffisant pour cette contre-offre");
  }

  const { data: offer } = await admin.from("transfer_offers").select("*").eq("id", offerId).single();
  if (!offer) throw new Error("Offre introuvable");
  if (offer.from_club_id !== buyerClub.id) throw new Error("Cette offre ne vous appartient pas");
  if (offer.status !== "countered" || offer.counter_amount == null) {
    throw new Error("Cette offre n'attend pas de contre-proposition");
  }
  if (amount <= offer.amount) {
    throw new Error("Votre contre-proposition doit dépasser votre offre précédente");
  }

  const [{ data: player }, { data: sellerClub }, { data: contract }] = await Promise.all([
    admin
      .from("players")
      .select("id, first_name, last_name, market_value, world_id, club_id")
      .eq("id", offer.player_id)
      .single(),
    admin
      .from("clubs")
      .select("id, name, balance, transfer_budget, ai_profile, manager_id")
      .eq("id", offer.to_club_id)
      .single(),
    admin
      .from("player_contracts")
      .select("squad_status")
      .eq("player_id", offer.player_id)
      .maybeSingle(),
  ]);
  if (!player || !sellerClub) throw new Error("Joueur ou club vendeur introuvable");
  if (sellerClub.manager_id) throw new Error("Ce joueur appartient au club d'un autre manager : vente impossible sans son accord.");
  if (player.world_id !== buyerClub.world_id || player.club_id !== sellerClub.id) {
    throw new Error("Le joueur n'appartient plus au club vendeur");
  }

  const refusal = await sellerRefusal(admin, sellerClub.id, player.id, AI_MIN_SQUAD);
  if (refusal) {
    throw new Error(`${sellerClub.name} ne peut plus vendre ce joueur : ${refusal}.`);
  }

  const accepted = amount >= minimumAcceptablePrice(offer.counter_amount, sellerClub.ai_profile);
  const { error } = await admin
    .from("transfer_offers")
    .update({
      amount,
      counter_amount: null,
      status: accepted ? "agreed" : "rejected",
      responded_at: new Date().toISOString(),
    })
    .eq("id", offer.id);
  if (error) throw new Error(`Contre-proposition: ${error.message}`);

  const playerName = `${player.first_name} ${player.last_name}`;
  return {
    offerId: offer.id,
    status: accepted ? "agreed" : "rejected",
    askingPrice: offer.counter_amount,
    counterAmount: null,
    playerName,
    sellerName: sellerClub.name,
    message: accepted
      ? `${sellerClub.name} accepte ${(amount / 1_000_000).toFixed(1)} M€ pour ${playerName}. Négociez maintenant son contrat.`
      : `${sellerClub.name} refuse votre contre-proposition pour ${playerName}.`,
  };
}

// ---------------------------------------------------------------------------
// Offres entrantes : les clubs IA ciblent les joueurs du club géré.
// ---------------------------------------------------------------------------

export async function generateIncomingOffers(
  admin: Admin,
  params: {
    userClubId: string;
    worldId: string;
    seasonId: string | null;
    gameDate: string;
    rng: () => number;
  },
): Promise<number> {
  const { userClubId, worldId, gameDate, rng } = params;

  if (!getTransferWindowStatus(gameDate).isOpen) return 0;

  const roll = rng();
  const wanted = roll < 0.45 ? 0 : roll < 0.85 ? 1 : 2;
  if (wanted === 0) return 0;

  const { data: userClub } = await admin
    .from("clubs")
    .select("id, manager_id")
    .eq("id", userClubId)
    .single();
  if (!userClub?.manager_id) return 0;

  const [{ data: squad }, { data: contracts }, { data: pending }, { data: buyers }] =
    await Promise.all([
      admin
        .from("players")
        .select("id, first_name, last_name, market_value, overall, form")
        .eq("club_id", userClubId),
      admin.from("player_contracts").select("player_id, squad_status").eq("club_id", userClubId),
      admin
        .from("transfer_offers")
        .select("player_id")
        .eq("to_club_id", userClubId)
        .eq("status", "pending"),
      admin
        .from("clubs")
        .select("id, name, transfer_budget, ai_profile")
        .eq("world_id", worldId)
        .is("manager_id", null)
        .neq("id", userClubId),
    ]);
  if ((pending ?? []).length >= 3) return 0;

  const squadIds = (squad ?? []).map((p) => p.id);
  const { data: injuries } = squadIds.length
    ? await admin
        .from("player_injuries")
        .select("player_id")
        .gte("return_date", gameDate)
        .in("player_id", squadIds)
    : { data: [] as { player_id: string }[] };

  const injuredIds = new Set((injuries ?? []).map((i) => i.player_id));
  const pendingIds = new Set((pending ?? []).map((o) => o.player_id));
  const statusByPlayer = new Map((contracts ?? []).map((c) => [c.player_id, c.squad_status]));

  // Les clubs IA ne ciblent que les joueurs qu'ils peuvent réellement payer.
  const budgetCap = Math.max(0, ...(buyers ?? []).map((b) => b.transfer_budget));
  const pool = (squad ?? [])
    .filter((p) => !injuredIds.has(p.id) && !pendingIds.has(p.id) && p.overall >= 58)
    .filter(
      (p) =>
        computeAskingPrice(p.market_value, statusByPlayer.get(p.id) ?? "rotation", "balanced") *
          0.85 <=
        budgetCap,
    )
    .sort((a, b) => b.overall * 2 + b.form - (a.overall * 2 + a.form))
    .slice(0, 8);
  if (pool.length === 0) return 0;

  let created = 0;
  for (let i = 0; i < wanted && pool.length > 0; i++) {
    const target = pool.splice(Math.floor(rng() * pool.length), 1)[0]!;
    const basis = computeAskingPrice(
      target.market_value,
      statusByPlayer.get(target.id) ?? "rotation",
      "balanced",
    );
    const amount = Math.max(50_000, Math.round((basis * (0.85 + rng() * 0.45)) / 10_000) * 10_000);

    const eligible = (buyers ?? []).filter((b) => b.transfer_budget >= amount);
    if (eligible.length === 0) continue;
    const aggressive = eligible.filter((b) => b.ai_profile === "buyer");
    const buyerPool = aggressive.length > 0 && rng() < 0.6 ? aggressive : eligible;
    const buyer = buyerPool[Math.floor(rng() * buyerPool.length)]!;

    const { error } = await admin.from("transfer_offers").insert({
      world_id: worldId,
      player_id: target.id,
      from_club_id: buyer.id,
      to_club_id: userClubId,
      amount,
      status: "pending",
    });
    if (error) continue;

    await admin.from("notifications").insert({
      user_id: userClub.manager_id,
      club_id: userClubId,
      world_id: worldId,
      type: "transfer_offer",
      title: `Offre reçue pour ${target.first_name} ${target.last_name}`,
      body: `${buyer.name} propose ${(amount / 1_000_000).toFixed(1)} M€. Répondez depuis le centre de transferts.`,
    });
    created++;
  }
  return created;
}

export async function counterIncomingOffer(
  admin: Admin,
  userId: string,
  offerId: string,
  amount: number,
): Promise<OfferOutcome> {
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("Montant invalide");

  const { data: userClub } = await admin
    .from("clubs")
    .select("id, name, world_id, balance, transfer_budget, manager_id")
    .eq("manager_id", userId)
    .maybeSingle();
  if (!userClub) throw new Error("Aucun club géré");

  const { data: offer } = await admin.from("transfer_offers").select("*").eq("id", offerId).single();
  if (!offer) throw new Error("Offre introuvable");
  if (offer.to_club_id !== userClub.id) throw new Error("Cette offre ne concerne pas votre club");
  if (offer.status !== "pending") throw new Error("Cette offre n'attend plus de réponse");
  if (amount <= offer.amount) {
    throw new Error("Votre contre-proposition doit dépasser l'offre reçue");
  }

  const [
    { data: player },
    { data: buyerClub },
    { data: world },
    { data: season },
    { data: contract },
  ] = await Promise.all([
    admin
      .from("players")
      .select("id, first_name, last_name, market_value, world_id, club_id")
      .eq("id", offer.player_id)
      .single(),
    admin
      .from("clubs")
      .select("id, name, balance, transfer_budget, manager_id, ai_profile")
      .eq("id", offer.from_club_id)
      .single(),
    admin.from("game_worlds").select("game_date").eq("id", offer.world_id).single(),
    admin
      .from("seasons")
      .select("id")
      .eq("world_id", offer.world_id)
      .order("started_on", { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from("player_contracts")
      .select("weekly_wage")
      .eq("player_id", offer.player_id)
      .maybeSingle(),
  ]);
  if (!player || !buyerClub) throw new Error("Joueur ou club acheteur introuvable");
  assertTransferWindowOpen(world?.game_date ?? "2026-08-01");
  if (player.world_id !== userClub.world_id || player.club_id !== userClub.id) {
    throw new Error("Ce joueur n'appartient plus à votre club");
  }
  if (buyerClub.transfer_budget < offer.amount) {
    throw new Error(`${buyerClub.name} ne dispose plus du budget nécessaire.`);
  }

  const refusal = await sellerRefusal(admin, userClub.id, player.id, MANAGED_MIN_SQUAD);
  if (refusal) {
    throw new Error(`Vente impossible : ${refusal}. Recrutez ou promouvez un jeune d'abord.`);
  }

  const maxPrice = buyerMaximumPrice(offer.amount, buyerClub.ai_profile, buyerClub.transfer_budget);
  const playerName = `${player.first_name} ${player.last_name}`;
  const sellerName = buyerClub.name;
  if (amount <= maxPrice) {
    await executeTransfer(admin, {
      player,
      sellerClub: userClub,
      buyerClub,
      amount,
      previousWage: contract?.weekly_wage ?? 5000,
      gameDate: world?.game_date ?? "2026-08-01",
      seasonId: season?.id ?? null,
    });
    const { error } = await admin
      .from("transfer_offers")
      .update({
        amount,
        counter_amount: null,
        status: "accepted",
        responded_at: new Date().toISOString(),
      })
      .eq("id", offer.id);
    if (error) throw new Error(`Mise à jour de l'offre: ${error.message}`);

    return {
      offerId: offer.id,
      status: "accepted",
      askingPrice: amount,
      counterAmount: null,
      playerName,
      sellerName,
      message: `${sellerName} accepte votre prix de ${(amount / 1_000_000).toFixed(1)} M€. ${playerName} est vendu.`,
    };
  }

  if (amount <= maxPrice * 1.15) {
    const { error } = await admin
      .from("transfer_offers")
      .update({ counter_amount: maxPrice, status: "countered", responded_at: new Date().toISOString() })
      .eq("id", offer.id);
    if (error) throw new Error(`Contre-offre du club: ${error.message}`);
    return {
      offerId: offer.id,
      status: "countered",
      askingPrice: amount,
      counterAmount: maxPrice,
      playerName,
      sellerName,
      message: `${sellerName} peut monter jusqu'à ${(maxPrice / 1_000_000).toFixed(1)} M€ pour ${playerName}.`,
    };
  }

  const { error } = await admin
    .from("transfer_offers")
    .update({ status: "rejected", responded_at: new Date().toISOString() })
    .eq("id", offer.id);
  if (error) throw new Error(`Refus de l'offre: ${error.message}`);
  return {
    offerId: offer.id,
    status: "rejected",
    askingPrice: amount,
    counterAmount: null,
    playerName,
    sellerName,
    message: `${sellerName} refuse le montant demandé pour ${playerName}.`,
  };
}

export async function answerIncoming(
  admin: Admin,
  userId: string,
  offerId: string,
  accept: boolean,
): Promise<OfferOutcome> {
  const { data: userClub } = await admin
    .from("clubs")
    .select("id, name, world_id, balance, transfer_budget, manager_id")
    .eq("manager_id", userId)
    .maybeSingle();
  if (!userClub) throw new Error("Aucun club géré");

  const { data: offer } = await admin
    .from("transfer_offers")
    .select("*")
    .eq("id", offerId)
    .single();
  if (!offer) throw new Error("Offre introuvable");
  if (offer.to_club_id !== userClub.id) {
    throw new Error("Cette offre ne concerne pas votre club");
  }
  if (offer.status !== "pending" && offer.status !== "countered") {
    throw new Error("Cette offre a déjà été traitée");
  }

  const [
    { data: player },
    { data: buyerClub },
    { data: world },
    { data: season },
    { data: contract },
  ] = await Promise.all([
    admin
      .from("players")
      .select("id, first_name, last_name, market_value, world_id, club_id")
      .eq("id", offer.player_id)
      .single(),
    admin
      .from("clubs")
      .select("id, name, balance, transfer_budget, manager_id")
      .eq("id", offer.from_club_id)
      .single(),
    admin.from("game_worlds").select("game_date").eq("id", offer.world_id).single(),
    admin
      .from("seasons")
      .select("id")
      .eq("world_id", offer.world_id)
      .order("started_on", { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from("player_contracts")
      .select("weekly_wage")
      .eq("player_id", offer.player_id)
      .maybeSingle(),
  ]);
  if (!player || !buyerClub) throw new Error("Joueur ou club introuvable");

  const playerName = `${player.first_name} ${player.last_name}`;

  const agreedAmount =
    offer.status === "countered" ? offer.counter_amount : offer.amount;
  if (!agreedAmount) throw new Error("Prix de vente introuvable");

  if (!accept) {
    const { error } = await admin
      .from("transfer_offers")
      .update({ status: "rejected", responded_at: new Date().toISOString() })
      .eq("id", offer.id);
    if (error) throw new Error(`Refus de l'offre: ${error.message}`);
    return {
      offerId: offer.id,
      status: "rejected",
      askingPrice: agreedAmount,
      counterAmount: null,
      playerName,
      sellerName: buyerClub.name,
      message: `Vous refusez l'offre de ${buyerClub.name} pour ${playerName}.`,
    };
  }

  assertTransferWindowOpen(world?.game_date ?? "2026-08-01");

  if (player.club_id !== userClub.id) {
    throw new Error("Ce joueur n'appartient plus à votre club");
  }
  const refusal = await sellerRefusal(admin, userClub.id, player.id, MANAGED_MIN_SQUAD);
  if (refusal) {
    throw new Error(`Vente impossible : ${refusal}. Recrutez ou promouvez un jeune d'abord.`);
  }
  if (agreedAmount > buyerClub.transfer_budget) {
    const { error } = await admin
      .from("transfer_offers")
      .update({ status: "rejected", responded_at: new Date().toISOString() })
      .eq("id", offer.id);
    if (error) throw new Error(`Clôture de l'offre: ${error.message}`);
    throw new Error(`${buyerClub.name} a retiré son offre (budget désormais insuffisant)`);
  }

  await executeTransfer(admin, {
    player,
    sellerClub: userClub,
    buyerClub,
    amount: agreedAmount,
    previousWage: contract?.weekly_wage ?? 5000,
    gameDate: world?.game_date ?? "2026-08-01",
    seasonId: season?.id ?? null,
  });

  const { error: updateError } = await admin
    .from("transfer_offers")
    .update({
      amount: agreedAmount,
      counter_amount: null,
      status: "accepted",
      responded_at: new Date().toISOString(),
    })
    .eq("id", offer.id);
  if (updateError) throw new Error(`Confirmation de la vente: ${updateError.message}`);

  await admin.from("notifications").insert({
    user_id: userId,
    club_id: userClub.id,
    world_id: offer.world_id,
    type: "transfer",
    title: "Vente conclue",
    body: `${playerName} rejoint ${buyerClub.name} pour ${(agreedAmount / 1_000_000).toFixed(1)} M€.`,
  });

  return {
    offerId: offer.id,
    status: "accepted",
    askingPrice: agreedAmount,
    counterAmount: null,
    playerName,
    sellerName: buyerClub.name,
    message: `${playerName} est vendu à ${buyerClub.name} pour ${(agreedAmount / 1_000_000).toFixed(1)} M€ !`,
  };
}
