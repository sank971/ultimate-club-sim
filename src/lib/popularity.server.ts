// Ventes hebdomadaires de maillots et récupération naturelle de fatigue :
// exécuté après chaque journée simulée. La popularité elle-même est mise à
// jour match par match dans matchday.server.ts.

import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import { estimateWeeklyShirtSales } from "@/engine/popularity";

type Admin = typeof supabaseAdmin;

/** Récupération naturelle hebdomadaire de la fatigue (tous les joueurs). */
export const WEEKLY_FATIGUE_RECOVERY = 3;

export interface ClubShirtSales {
  clubId: string;
  shirts: number;
  revenue: number;
  topSeller: string | null;
}

/**
 * Calcule et crédite les ventes de maillots de chaque club du monde, puis
 * applique la récupération hebdomadaire de fatigue à tous les joueurs.
 */
export async function processWeeklyShirtSales(
  admin: Admin,
  params: { worldId: string; seasonId: string; gameDate: string; clubIds: string[] },
): Promise<ClubShirtSales[]> {
  const { worldId, seasonId, gameDate, clubIds } = params;

  const [{ data: clubs }, { data: players }] = await Promise.all([
    admin.from("clubs").select("id, balance, supporters").in("id", clubIds),
    admin
      .from("players")
      .select("id, club_id, first_name, last_name, popularity, fatigue")
      .eq("world_id", worldId)
      .in("club_id", clubIds),
  ]);

  const rows: {
    club_id: string;
    season_id: string;
    category: string;
    amount: number;
    description: string;
    occurred_on: string;
  }[] = [];
  const results: ClubShirtSales[] = [];

  for (const club of clubs ?? []) {
    const squad = (players ?? []).filter((p) => p.club_id === club.id);
    if (squad.length === 0) continue;
    const { shirts, revenue } = estimateWeeklyShirtSales(
      club.supporters,
      squad.map((p) => p.popularity),
    );
    if (revenue <= 0) continue;
    const top = [...squad].sort((a, b) => b.popularity - a.popularity)[0];
    await admin
      .from("clubs")
      .update({ balance: club.balance + revenue })
      .eq("id", club.id);
    rows.push({
      club_id: club.id,
      season_id: seasonId,
      category: "shirt_sales",
      amount: revenue,
      description: `Boutique — ${shirts} maillots vendus cette semaine`,
      occurred_on: gameDate,
    });
    results.push({
      clubId: club.id,
      shirts,
      revenue,
      topSeller: top ? `${top.first_name} ${top.last_name}` : null,
    });
  }

  if (rows.length > 0) {
    const { error } = await admin.from("club_finances").insert(rows);
    if (error) throw new Error(`Maillots: ${error.message}`);
  }

  // Récupération naturelle de la fatigue, regroupée par nouvelle valeur
  // pour limiter le nombre de requêtes.
  const byNewValue = new Map<number, string[]>();
  for (const p of players ?? []) {
    if (p.fatigue <= 0) continue;
    const next = Math.max(0, p.fatigue - WEEKLY_FATIGUE_RECOVERY);
    const list = byNewValue.get(next) ?? [];
    list.push(p.id);
    byNewValue.set(next, list);
  }
  for (const [value, ids] of byNewValue) {
    await admin.from("players").update({ fatigue: value }).in("id", ids);
  }

  return results;
}
