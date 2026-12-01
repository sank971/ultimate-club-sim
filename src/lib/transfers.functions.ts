// Fonctions RPC du mercato : lecture du marché et gestion des offres.

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  computeAskingPrice,
  submitOffer,
  answerCounter,
  answerIncoming,
  counterTransferOffer as negotiateOutgoingOffer,
  counterIncomingOffer as negotiateIncomingOffer,
} from "./transfers.server";
import { getTransferWindowStatus } from "@/engine/transfer-window";

export const getTransferMarket = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: club } = await context.supabase
      .from("clubs")
      .select("id, name, world_id, balance, transfer_budget, game_worlds(game_date)")
      .eq("manager_id", context.userId)
      .maybeSingle();
    if (!club) return null;

    const [{ data: players }, { data: offers }, { data: incoming }] = await Promise.all([
      context.supabase
        .from("players")
        .select(
          "id, first_name, last_name, birth_date, nationality, primary_position, secondary_positions, overall, form, market_value, club:clubs!players_club_id_fkey(id, name, short_name, primary_color, ai_profile, reputation), contracts:player_contracts(weekly_wage, squad_status, end_date)",
        )
        .eq("world_id", club.world_id)
        .not("club_id", "is", null)
        .neq("club_id", club.id)
        .order("overall", { ascending: false }),
      context.supabase
        .from("transfer_offers")
        .select(
          "*, player:players!transfer_offers_player_id_fkey(first_name, last_name, primary_position, overall), toClub:clubs!transfer_offers_to_club_id_fkey(name, short_name)",
        )
        .eq("from_club_id", club.id)
        .order("created_at", { ascending: false }),
      context.supabase
        .from("transfer_offers")
        .select(
          "*, player:players!transfer_offers_player_id_fkey(first_name, last_name, primary_position, overall), fromClub:clubs!transfer_offers_from_club_id_fkey(name, short_name)",
        )
        .eq("to_club_id", club.id)
        .order("created_at", { ascending: false }),
    ]);

    const market = (players ?? []).map((p) => {
      const contract = Array.isArray(p.contracts) ? p.contracts[0] : null;
      const seller = p.club as { ai_profile?: string } | null;
      return {
        ...p,
        contracts: undefined,
        contract,
        askingPrice: computeAskingPrice(
          p.market_value,
          contract?.squad_status ?? "rotation",
          seller?.ai_profile ?? "balanced",
        ),
      };
    });

    const gameDate = (club.game_worlds as { game_date: string } | null)?.game_date ?? "2026-08-01";

    return {
      club: {
        id: club.id,
        name: club.name,
        balance: club.balance,
        transfer_budget: club.transfer_budget,
      },
      gameDate,
      transferWindow: getTransferWindowStatus(gameDate),
      players: market,
      offers: offers ?? [],
      incoming: incoming ?? [],
    };
  });

export const makeTransferOffer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => {
    const v = input as { playerId?: string; amount?: number };
    if (!v.playerId || typeof v.amount !== "number") {
      throw new Error("playerId et amount requis");
    }
    return { playerId: v.playerId, amount: Math.round(v.amount) };
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return submitOffer(supabaseAdmin, context.userId, data.playerId, data.amount);
  });

export const answerCounterOffer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => {
    const v = input as { offerId?: string; accept?: boolean };
    if (!v.offerId || typeof v.accept !== "boolean") {
      throw new Error("offerId et accept requis");
    }
    return { offerId: v.offerId, accept: v.accept };
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return answerCounter(supabaseAdmin, context.userId, data.offerId, data.accept);
  });

export const counterTransferOffer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => {
    const v = input as { offerId?: string; amount?: number };
    if (!v.offerId || typeof v.amount !== "number" || !Number.isFinite(v.amount)) {
      throw new Error("offerId et montant valide requis");
    }
    return { offerId: v.offerId, amount: Math.round(v.amount) };
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return negotiateOutgoingOffer(
      supabaseAdmin,
      context.userId,
      data.offerId,
      data.amount,
    );
  });

export const answerIncomingOffer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => {
    const v = input as { offerId?: string; accept?: boolean };
    if (!v.offerId || typeof v.accept !== "boolean") {
      throw new Error("offerId et accept requis");
    }
    return { offerId: v.offerId, accept: v.accept };
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return answerIncoming(supabaseAdmin, context.userId, data.offerId, data.accept);
  });

export const counterIncomingTransferOffer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => {
    const v = input as { offerId?: string; amount?: number };
    if (!v.offerId || typeof v.amount !== "number" || !Number.isFinite(v.amount)) {
      throw new Error("offerId et montant valide requis");
    }
    return { offerId: v.offerId, amount: Math.round(v.amount) };
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return negotiateIncomingOffer(
      supabaseAdmin,
      context.userId,
      data.offerId,
      data.amount,
    );
  });
