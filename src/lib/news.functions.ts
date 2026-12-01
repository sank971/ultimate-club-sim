// Lecture du centre de news et des récompenses individuelles du monde géré.

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const NEWS_TYPE_LABELS: Record<string, string> = {
  matchday: "Championnat",
  cup: "Coupe",
  continental: "Ligue Continentale",
  transfer: "Transferts",
  award: "Récompenses",
  season_end: "Bilan de saison",
  academy: "Formation",
  retirement: "Retraites",
  promotion: "Montées et descentes",
};

export const getNewsFeed = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: club } = await context.supabase
      .from("clubs")
      .select("id, world_id")
      .eq("manager_id", context.userId)
      .maybeSingle();
    if (!club) return null;

    const { data: news } = await context.supabase
      .from("news")
      .select("id, type, title, body, created_at, season_id")
      .eq("world_id", club.world_id)
      .order("created_at", { ascending: false })
      .limit(100);

    return { clubId: club.id, items: news ?? [] };
  });

export const getSeasonAwards = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: club } = await context.supabase
      .from("clubs")
      .select("id, world_id")
      .eq("manager_id", context.userId)
      .maybeSingle();
    if (!club) return null;

    const { data: awards } = await context.supabase
      .from("season_awards")
      .select(
        "id, category, stat_value, season_id, club_id, player:players(first_name, last_name), club:clubs!season_awards_club_id_fkey(name), season:seasons(label)",
      )
      .eq("world_id", club.world_id)
      .order("created_at", { ascending: false });

    return { clubId: club.id, awards: awards ?? [] };
  });
