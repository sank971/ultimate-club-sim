// Fonctions serveur : simulation de journée et lectures de championnat.

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { simulateNextMatchday } from "./matchday.server";

export const playMatchday = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return simulateNextMatchday(supabaseAdmin, context.userId);
  });

async function getUserContext(supabase: unknown, userId: string) {
  const { data: club } = await (
    supabase as ReturnType<
      typeof import("@/integrations/supabase/client.server").supabaseAdmin.from
    > extends never
      ? never
      : {
          from: (t: string) => unknown;
        }
  )
    // Placeholder — remplacé ci-dessous.
    ;
  return club;
}
void getUserContext;

export const getSeasonOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: club } = await context.supabase
      .from("clubs")
      .select("id, world_id")
      .eq("manager_id", context.userId)
      .maybeSingle();
    if (!club) return null;

    const { data: season } = await context.supabase
      .from("seasons")
      .select("id, label, current_matchday, status")
      .eq("world_id", club.world_id)
      .order("started_on", { ascending: false })
      .limit(1)
      .single();
    if (!season) return null;

    const [{ data: standings }, { data: matches }] = await Promise.all([
      context.supabase
        .from("standings")
        .select(
          "*, club:clubs!standings_club_id_fkey(name, short_name, primary_color, secondary_color)",
        )
        .eq("season_id", season.id)
        .order("points", { ascending: false })
        .order("goals_for", { ascending: false }),
      context.supabase
        .from("matches")
        .select(
          "id, matchday, scheduled_date, status, home_score, away_score, home_xg, away_xg, possession_home, home_club_id, away_club_id, home:clubs!matches_home_club_id_fkey(name, short_name, primary_color), away:clubs!matches_away_club_id_fkey(name, short_name, primary_color)",
        )
        .eq("season_id", season.id)
        .order("matchday", { ascending: true }),
    ]);

    return { season, clubId: club.id, standings: standings ?? [], matches: matches ?? [] };
  });

export const getMatchDetail = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => {
    const v = input as { matchId?: string };
    if (!v.matchId) throw new Error("matchId requis");
    return { matchId: v.matchId };
  })
  .handler(async ({ data, context }) => {
    const { data: match } = await context.supabase
      .from("matches")
      .select(
        "*, home:clubs!matches_home_club_id_fkey(name, short_name, primary_color), away:clubs!matches_away_club_id_fkey(name, short_name, primary_color)",
      )
      .eq("id", data.matchId)
      .single();
    if (!match) throw new Error("Match introuvable");

    const { data: events } = await context.supabase
      .from("match_events")
      .select("*")
      .eq("match_id", data.matchId)
      .order("minute", { ascending: true });

    const { data: playerStats } = await context.supabase
      .from("match_players")
      .select("*, player:players!match_players_player_id_fkey(first_name, last_name)")
      .eq("match_id", data.matchId);

    return { match, events: events ?? [], playerStats: playerStats ?? [] };
  });

export const getSquad = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: club } = await context.supabase
      .from("clubs")
      .select("id, game_worlds(game_date)")
      .eq("manager_id", context.userId)
      .maybeSingle();
    if (!club) return null;

    const [{ data: players }, { data: contracts }, { data: injuries }] =
      await Promise.all([
        context.supabase
          .from("players")
          .select("*, attrs:player_attributes(*)")
          .eq("club_id", club.id)
          .order("overall", { ascending: false }),
        context.supabase
          .from("player_contracts")
          .select("player_id, weekly_wage, end_date, squad_status")
          .eq("club_id", club.id),
        context.supabase
          .from("player_injuries")
          .select("player_id, type, severity, return_date")
          .in(
            "player_id",
            (
              await context.supabase
                .from("players")
                .select("id")
                .eq("club_id", club.id)
            ).data?.map((p) => p.id) ?? ["00000000-0000-0000-0000-000000000000"],
          ),
      ]);

    return {
      gameDate: (club.game_worlds as { game_date: string } | null)?.game_date ?? null,
      players: players ?? [],
      contracts: contracts ?? [],
      injuries: injuries ?? [],
    };
  });
