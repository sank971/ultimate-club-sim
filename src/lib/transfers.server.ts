// Logique serveur du mercato : évaluation IA des offres et exécution
// complète d'un transfert (contrat, finances, historique, news).
// Toutes les écritures passent par le client admin après vérification
// de l'appelant dans les fonctions RPC.

import type { supabaseAdmin } from "@/integrations/supabase/client.server";

type Admin = typeof supabaseAdmin;

export function computeAskingPrice(
  marketValue: number,
  squadStatus: string,
  aiProfile: string,
): number {
  const profileFactor = aiProfile === "seller" ? 1.15 : aiProfile === "buyer" ? 1.6 : 1.35;
  const statusFactor =
    squadStatus === "starter" ? 1.2 : squadStatus === "reserve" ? 0.85 : 1;
  return Math.max(50_000, Math.round((marketValue * profileFactor * statusFactor) / 10_000) * 10_000);
}

function contractEndFrom(startDate: string, years: number): string {
  const startYear = Number(startDate.slice(0, 4));
  return `${startYear + years}-06-30`;
}

export interface OfferOutcome {
  offerId: string;
  status: "accepted" | "rejected" | "countered";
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

async function executeTransfer(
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
  },
): Promise<void> {
  const { player, sellerClub, buyerClub, amount, previousWage, gameDate, seasonId } = params;

  const { error: moveErr } = await admin
    .from("players")
    .update({ club_id: buyerClub.id, morale: 80 })
    .eq("id", player.id);
  if (moveErr) throw new Error(`Transfert: ${moveErr.message}`);

  await admin.from("player_contracts").delete().eq("player_id", player.id);
  const newWage = Math.max(500, Math.round((previousWage * 1.1) / 100) * 100);
  const { error: contractErr } = await admin.from("player_contracts").insert({
    player_id: player.id,
    club_id: buyerClub.id,
    weekly_wage: newWage,
    start_date: gameDate,
    end_date: contractEndFrom(gameDate, 3),
    squad_status: "rotation",
  });
  if (contractErr) throw new Error(`Contrat: ${contractErr.message}`);

  await admin
    .from("clubs")
    .update({
      balance: buyerClub.balance - amount,
      transfer_budget: buyerClub.transfer_budget - amount,
    })
    .eq("id", buyerClub.id);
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
    .select("id, name, balance, transfer_budget, ai_profile")
    .eq("id", player.club_id)
    .single();
  if (!sellerClub) throw new Error("Club vendeur introuvable");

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

  let status: OfferOutcome["status"];
  let counterAmount: number | null = null;
  if (amount >= asking) {
    status = "accepted";
  } else if (amount >= asking * 0.8) {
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
  if (status === "accepted") {
    await executeTransfer(admin, {
      player,
      sellerClub,
      buyerClub,
      amount,
      previousWage: contract?.weekly_wage ?? 5000,
      gameDate,
      seasonId,
    });
    message = `${sellerClub.name} accepte votre offre : ${playerName} signe dans votre club !`;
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
  const { buyerClub, gameDate, seasonId } = await loadContext(admin, userId);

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
    .select("id, name, balance, transfer_budget, ai_profile")
    .eq("id", offer.to_club_id)
    .single();
  if (!player || !sellerClub) throw new Error("Joueur ou club introuvable");

  const playerName = `${player.first_name} ${player.last_name}`;

  if (!accept) {
    await admin
      .from("transfer_offers")
      .update({ status: "rejected", responded_at: new Date().toISOString() })
      .eq("id", offer.id);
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

  const { data: contract } = await admin
    .from("player_contracts")
    .select("weekly_wage")
    .eq("player_id", player.id)
    .maybeSingle();

  await executeTransfer(admin, {
    player,
    sellerClub,
    buyerClub,
    amount: offer.counter_amount,
    previousWage: contract?.weekly_wage ?? 5000,
    gameDate,
    seasonId,
  });

  await admin
    .from("transfer_offers")
    .update({
      status: "accepted",
      amount: offer.counter_amount,
      responded_at: new Date().toISOString(),
    })
    .eq("id", offer.id);

  return {
    offerId: offer.id,
    status: "accepted",
    askingPrice: offer.counter_amount,
    counterAmount: null,
    playerName,
    sellerName: sellerClub.name,
    message: `${playerName} signe dans votre club pour ${(offer.counter_amount / 1_000_000).toFixed(1)} M€ !`,
  };
}
