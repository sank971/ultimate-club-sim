// Fonction RPC de lecture des finances du club géré.

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { estimateWeeklyShirtSales } from "@/engine/popularity";

export const getFinances = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: club } = await context.supabase
      .from("clubs")
      .select(
        "id, name, balance, transfer_budget, wage_budget, reputation, supporters, game_worlds(game_date), stadium:stadiums(name, capacity, ticket_price)",
      )
      .eq("manager_id", context.userId)
      .maybeSingle();
    if (!club) return null;

    const [{ data: contracts }, { data: entries }, { data: players }] = await Promise.all([
      context.supabase.from("player_contracts").select("weekly_wage").eq("club_id", club.id),
      context.supabase
        .from("club_finances")
        .select("id, category, amount, description, occurred_on, created_at")
        .eq("club_id", club.id)
        .order("occurred_on", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(150),
      context.supabase
        .from("players")
        .select("id, first_name, last_name, popularity")
        .eq("club_id", club.id)
        .order("popularity", { ascending: false }),
    ]);

    const stadium = Array.isArray(club.stadium)
      ? (club.stadium[0] ?? null)
      : (club.stadium ?? null);

    return {
      club: {
        id: club.id,
        name: club.name,
        balance: club.balance,
        transfer_budget: club.transfer_budget,
        wage_budget: club.wage_budget,
        reputation: club.reputation,
        supporters: club.supporters,
      },
      gameDate: (club.game_worlds as { game_date: string } | null)?.game_date ?? "2026-08-01",
      stadium,
      wageBill: (contracts ?? []).reduce((sum, c) => sum + c.weekly_wage, 0),
      boutique: {
        ...estimateWeeklyShirtSales(
          club.supporters,
          (players ?? []).map((player) => player.popularity),
        ),
        topSellers: (players ?? []).slice(0, 5),
      },
      entries: entries ?? [],
    };
  });
