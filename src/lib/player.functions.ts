// Fonctions serveur de lecture du détail d'un joueur.

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { computeDemand, expectedRoleFromRank, type Demand } from "@/engine/contracts";
import { positionGroup, type PositionCode } from "@/engine/positions";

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
      { data: offerRows, error: offersError },
      { data: world },
      { data: progressRows },
      { data: seasonRows },
      { data: userClub, error: userClubError },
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
          "*, club:clubs!match_players_club_id_fkey(name, short_name), match:matches!match_players_match_id_fkey(matchday, scheduled_date, status, season_id, home_score, away_score, home:clubs!matches_home_club_id_fkey(short_name), away:clubs!matches_away_club_id_fkey(short_name), season:seasons!matches_season_id_fkey(label, started_on))",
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
        .from("transfer_offers")
        .select(
          "id, amount, counter_amount, status, created_at, fromClub:clubs!transfer_offers_from_club_id_fkey(name, short_name), toClub:clubs!transfer_offers_to_club_id_fkey(name, short_name)",
        )
        .eq("player_id", data.playerId)
        .order("created_at", { ascending: false })
        .limit(8),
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
      context.supabase
        .from("seasons")
        .select("id, label")
        .eq("world_id", player.world_id)
        .order("started_on", { ascending: false }),
      context.supabase
        .from("clubs")
        .select("id, name, world_id, reputation")
        .eq("manager_id", context.userId)
        .eq("world_id", player.world_id)
        .maybeSingle(),
    ]);
    if (userClubError) throw new Error(`Club géré: ${userClubError.message}`);
    if (offersError) throw new Error(`Offres de transfert: ${offersError.message}`);

    let contractOutlook: {
      clubName: string;
      mode: "renewal" | "signing";
      demand: Demand | null;
      refusal: string | null;
    } | null = null;
    if (userClub && userClub.world_id === player.world_id) {
      const { data: squad, error: squadError } = await context.supabase
        .from("players")
        .select("id, overall, primary_position")
        .eq("club_id", userClub.id);
      if (squadError) throw new Error(`Effectif du club: ${squadError.message}`);

      const group = positionGroup(player.primary_position as PositionCode);
      const betterPlayers = (squad ?? []).filter(
        (member) =>
          member.id !== player.id &&
          positionGroup(member.primary_position as PositionCode) === group &&
          member.overall > player.overall,
      ).length;
      const slotsByGroup: Record<string, number> = { GK: 1, DEF: 4, MID: 3, ATT: 3 };
      const hidden = player.hidden as {
        potential?: number;
        ambition?: number;
        loyalty?: number;
      } | null;
      const decision = computeDemand({
        overall: player.overall,
        potential: hidden?.potential ?? player.overall,
        age: ageAt(player.birth_date, world?.game_date ?? "2026-08-01"),
        marketValue: player.market_value,
        currentWage: contract?.weekly_wage ?? 0,
        morale: player.morale,
        ambition: hidden?.ambition ?? 50,
        loyalty: hidden?.loyalty ?? 50,
        clubReputation: userClub.reputation,
        expectedRole: expectedRoleFromRank(betterPlayers, slotsByGroup[group] ?? 3),
        renewal: player.club_id === userClub.id,
      });
      const refuses = "refuses" in decision;
      contractOutlook = {
        clubName: userClub.name,
        mode: player.club_id === userClub.id ? "renewal" : "signing",
        demand: refuses ? null : decision,
        refusal: refuses ? decision.reason : null,
      };
    }

    const played = (matchRows ?? []).filter(
      (row) =>
        row.minutes > 0 &&
        row.match &&
        (row.match as { status?: string }).status === "played",
    );
    const currentSeasonLabel = seasonRows?.[0]?.label;
    const currentSeasonIds = new Set(
      (seasonRows ?? [])
        .filter((season) => season.label === currentSeasonLabel)
        .map((season) => season.id),
    );
    const currentSeasonPlayed = played.filter((row) => {
      const match = row.match as { season_id?: string } | null;
      return !!match?.season_id && currentSeasonIds.has(match.season_id);
    });
    const summarize = (rows: typeof played) => {
      const rated = rows.filter((row) => row.rating != null);
      return {
        apps: rows.length,
        goals: rows.reduce((total, row) => total + row.goals, 0),
        assists: rows.reduce((total, row) => total + row.assists, 0),
        minutes: rows.reduce((total, row) => total + row.minutes, 0),
        avgRating:
          rated.length > 0
            ? rated.reduce((total, row) => total + Number(row.rating), 0) / rated.length
            : null,
      };
    };
    const seasonStats = summarize(currentSeasonPlayed);
    const careerStats = summarize(played);

    type CareerSeason = {
      seasonId: string;
      label: string;
      startedOn: string;
      clubId: string;
      clubName: string;
      apps: number;
      goals: number;
      assists: number;
      minutes: number;
      ratingTotal: number;
      ratedMatches: number;
    };
    const careerBySeasonClub = new Map<string, CareerSeason>();
    for (const row of played) {
      const match = row.match as {
        season_id?: string;
        scheduled_date?: string;
        season?: { label?: string; started_on?: string | null } | null;
      } | null;
      const club = row.club as { name?: string } | null;
      if (!match?.season_id || !match.season?.label || !club?.name) continue;

      const key = `${match.season_id}:${row.club_id}`;
      const season = careerBySeasonClub.get(key) ?? {
        seasonId: match.season_id,
        label: match.season.label,
        startedOn: match.season.started_on ?? match.scheduled_date ?? "",
        clubId: row.club_id,
        clubName: club.name,
        apps: 0,
        goals: 0,
        assists: 0,
        minutes: 0,
        ratingTotal: 0,
        ratedMatches: 0,
      };
      season.apps += 1;
      season.goals += row.goals;
      season.assists += row.assists;
      season.minutes += row.minutes;
      if (row.rating != null) {
        season.ratingTotal += Number(row.rating);
        season.ratedMatches += 1;
      }
      careerBySeasonClub.set(key, season);
    }
    const careerSeasons = [...careerBySeasonClub.values()]
      .map(({ ratingTotal, ratedMatches, ...season }) => ({
        ...season,
        avgRating: ratedMatches > 0 ? ratingTotal / ratedMatches : null,
      }))
      .sort((a, b) => b.startedOn.localeCompare(a.startedOn) || a.clubName.localeCompare(b.clubName));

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
      seasonStats,
      careerStats,
      careerSeasons,
      currentSeasonLabel,
      contractOutlook,
      recentMatches,
      transfers: transferRows ?? [],
      playerOffers: offerRows ?? [],
      progress: progressRows ?? [],
    };
  });
