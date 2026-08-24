// Fonctions serveur de lecture du détail d'un joueur.

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getPlayerDetail = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => {
    const v = input as { playerId?: string };
    if (!v.playerId) throw new Error("playerId requis");
    return { playerId: v.playerId };
  })
  .handler(async ({ data, context }) => {
    const { data: player, error } = await context.supabase
      .from("players")
      .select(
        "*, attrs:player_attributes(*), hidden:player_hidden_attributes(*), club:clubs!players_club_id_fkey(id, name, short_name, primary_color, secondary_color, manager_id, reputation)",
      )
      .eq("id", data.playerId)
      .single();
    if (error || !player) throw new Error("Joueur introuvable");

    const [
      { data: contract },
      { data: injuries },
      { data: matchRows },
      { data: transferRows },
      { data: world },
      { data: progressRows },
    ] = await Promise.all([
      context.supabase
        .from("player_contracts")
        .select("*")
        .eq("player_id", data.playerId)
        .maybeSingle(),
      context.supabase
        .from("player_injuries")
        .select("*")
        .eq("player_id", data.playerId),
      context.supabase
        .from("match_players")
        .select(
          "*, match:matches!match_players_match_id_fkey(matchday, scheduled_date, status, home_score, away_score, home:clubs!matches_home_club_id_fkey(short_name), away:clubs!matches_away_club_id_fkey(short_name))",
        )
        .eq("player_id", data.playerId),
      context.supabase
        .from("transfers")
        .select(
          "*, fromClub:clubs!transfers_from_club_id_fkey(name), toClub:clubs!transfers_to_club_id_fkey(name)",
        )
        .eq("player_id", data.playerId)
        .order("occurred_on", { ascending: false }),
      context.supabase
        .from("game_worlds")
        .select("game_date")
        .eq("id", player.world_id)
        .single(),
      context.supabase
        .from("player_progress")
        .select("*")
        .eq("player_id", data.playerId)
        .order("occurred_on", { ascending: false })
        .order("id", { ascending: false })
        .limit(40),
    ]);

    const played = (matchRows ?? []).filter(
      (row) => row.match && (row.match as { status?: string }).status === "played",
    );
    const goals = played.reduce((acc, row) => acc + (row.goals ?? 0), 0);
    const assists = played.reduce((acc, row) => acc + (row.assists ?? 0), 0);
    const minutes = played.reduce((acc, row) => acc + (row.minutes ?? 0), 0);
    const rated = played.filter((row) => row.rating != null);
    const avgRating =
      rated.length > 0
        ? rated.reduce((acc, row) => acc + Number(row.rating), 0) / rated.length
        : null;

    const recentMatches = [...played]
      .sort((a, b) => {
        const da = (a.match as { scheduled_date?: string })?.scheduled_date ?? "";
        const db = (b.match as { scheduled_date?: string })?.scheduled_date ?? "";
        return db.localeCompare(da);
      })
      .slice(0, 8);

    const club = player.club as { manager_id?: string | null } | null;

    return {
      player,
      contract: contract ?? null,
      injuries: injuries ?? [],
      gameDate: world?.game_date ?? "2026-08-01",
      isOwnClub: club?.manager_id === context.userId,
      seasonStats: {
        apps: played.length,
        goals,
        assists,
        minutes,
        avgRating,
      },
      recentMatches,
      transfers: transferRows ?? [],
      progress: progressRows ?? [],
    };
  });
