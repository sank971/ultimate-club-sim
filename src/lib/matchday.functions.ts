// Fonctions serveur : simulation de journée et lectures de championnat,
// coupe nationale et coupe continentale.

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { simulateNextMatchday } from "./matchday.server";
import { cupRoundCount, cupRoundLabels } from "./cup.server";
import {
  computeGroupStandings,
  CONTINENTAL_ROUND_LABELS,
  CONTINENTAL_NAME,
} from "./continental.server";
import { calculateSquadRating } from "@/engine/team-rating";
import type { LineupSlotAssignment } from "@/engine/lineup";

const GROUP_NAMES = ["A", "B"];

export const playMatchday = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return simulateNextMatchday(supabaseAdmin, context.userId);
  });

export const getSeasonOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: club } = await context.supabase
      .from("clubs")
      .select("id, world_id, competition_id")
      .eq("manager_id", context.userId)
      .maybeSingle();
    if (!club) return null;

    // Championnat de la division du club géré (Élite ou National).
    const { data: seasonRows } = await context.supabase
      .from("seasons")
      .select(
        "id, label, current_matchday, status, competition:competitions!inner(type, name, level)",
      )
      .eq("world_id", club.world_id)
      .eq("competition_id", club.competition_id)
      .order("started_on", { ascending: false })
      .limit(1);
    const season = seasonRows?.[0];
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

    const allMatches = matches ?? [];
    const nextMatch = allMatches.find(
      (match) =>
        match.status === "scheduled" &&
        (match.home_club_id === club.id || match.away_club_id === club.id),
    );

    let nextOpponent = null;
    if (nextMatch) {
      const opponentId =
        nextMatch.home_club_id === club.id ? nextMatch.away_club_id : nextMatch.home_club_id;
      const [{ data: tactic }, { data: lineup }, { data: players }, { data: ratings }] =
        await Promise.all([
          context.supabase
            .from("tactics")
            .select("formation")
            .eq("club_id", opponentId)
            .maybeSingle(),
          context.supabase.from("lineups").select("slots").eq("club_id", opponentId).maybeSingle(),
          context.supabase
            .from("players")
            .select("id, first_name, last_name, overall")
            .eq("club_id", opponentId),
          context.supabase
            .from("match_players")
            .select("player_id, rating")
            .eq("club_id", opponentId),
        ]);

      const ratingTotals = new Map<string, { total: number; count: number }>();
      for (const row of ratings ?? []) {
        if (row.rating == null) continue;
        const current = ratingTotals.get(row.player_id) ?? { total: 0, count: 0 };
        current.total += Number(row.rating);
        current.count += 1;
        ratingTotals.set(row.player_id, current);
      }
      const playerById = new Map((players ?? []).map((player) => [player.id, player]));
      const slots = Array.isArray(lineup?.slots)
        ? (lineup.slots as unknown as LineupSlotAssignment[])
        : [];

      nextOpponent = {
        clubId: opponentId,
        formation: tactic?.formation ?? "4-4-2",
        squadRating: calculateSquadRating((players ?? []).map((player) => player.overall)),
        starters: slots.flatMap((slot) => {
          const player = playerById.get(slot.playerId);
          if (!player) return [];
          const rating = ratingTotals.get(player.id);
          return [
            {
              slotKey: slot.slotKey,
              playerId: player.id,
              firstName: player.first_name,
              lastName: player.last_name,
              overall: player.overall,
              averageRating: rating?.count ? rating.total / rating.count : null,
            },
          ];
        }),
      };
    }

    return {
      season,
      clubId: club.id,
      standings: standings ?? [],
      matches: allMatches,
      nextOpponent,
    };
  });

// Calendrier transversal du club : championnat et coupes de la saison en cours.
export const getClubCalendar = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: club } = await context.supabase
      .from("clubs")
      .select("id, world_id")
      .eq("manager_id", context.userId)
      .maybeSingle();
    if (!club) return null;

    const { data: seasonRows } = await context.supabase
      .from("seasons")
      .select("id, label")
      .eq("world_id", club.world_id)
      .order("started_on", { ascending: false });
    if (!seasonRows?.length) return { clubId: club.id, seasonLabel: null, matches: [] };

    // Plusieurs compétitions partagent le même libellé de saison. Ne conserver
    // que ce millésime évite de mélanger les calendriers des saisons précédentes.
    const seasonLabel = seasonRows[0]!.label;
    const seasonIds = seasonRows
      .filter((season) => season.label === seasonLabel)
      .map((season) => season.id);

    const { data: matches } = await context.supabase
      .from("matches")
      .select(
        "id, matchday, scheduled_date, status, home_score, away_score, home_club_id, away_club_id, competition:competitions(name, type), home:clubs!matches_home_club_id_fkey(name, short_name, primary_color), away:clubs!matches_away_club_id_fkey(name, short_name, primary_color)",
      )
      .in("season_id", seasonIds)
      .or(`home_club_id.eq.${club.id},away_club_id.eq.${club.id}`)
      .order("scheduled_date", { ascending: true });

    return { clubId: club.id, seasonLabel, matches: matches ?? [] };
  });

export const getCupOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: club } = await context.supabase
      .from("clubs")
      .select("id, world_id")
      .eq("manager_id", context.userId)
      .maybeSingle();
    if (!club) return null;

    const { data: cupSeasonRows } = await context.supabase
      .from("seasons")
      .select("id, label, current_matchday, status, competition:competitions!inner(type)")
      .eq("world_id", club.world_id)
      .eq("competition.type", "cup")
      .order("started_on", { ascending: false })
      .limit(1);
    const cupSeason = cupSeasonRows?.[0];
    if (!cupSeason) return null;

    const { data: matches } = await context.supabase
      .from("matches")
      .select(
        "id, matchday, scheduled_date, status, home_score, away_score, stats, home_club_id, away_club_id, home:clubs!matches_home_club_id_fkey(name, short_name, primary_color), away:clubs!matches_away_club_id_fkey(name, short_name, primary_color)",
      )
      .eq("season_id", cupSeason.id)
      .order("matchday", { ascending: true });

    // Clubs encore en lice : vainqueurs du dernier tour joué.
    const played = (matches ?? []).filter((m) => m.status === "played");
    const maxPlayedRound = played.reduce((acc, m) => Math.max(acc, m.matchday), 0);
    const lastRoundMatches = played.filter((m) => m.matchday === maxPlayedRound);
    const aliveIds = lastRoundMatches
      .map((m) => {
        if (m.home_score == null || m.away_score == null) return null;
        if (m.home_score > m.away_score) return m.home_club_id;
        if (m.away_score > m.home_score) return m.away_club_id;
        const pens = (m.stats as { _penalties?: { home: number; away: number } } | null)
          ?._penalties;
        if (!pens) return null;
        return pens.home > pens.away ? m.home_club_id : m.away_club_id;
      })
      .filter((id): id is string => !!id);

    // 4 tours pour 16 clubs, 5 pour 32 : déduit du premier tour.
    const firstRoundMatches = (matches ?? []).filter((m) => m.matchday === 1).length;
    const totalRounds = firstRoundMatches > 0 ? cupRoundCount(firstRoundMatches * 2) : 4;
    const winnerId = maxPlayedRound === totalRounds && aliveIds.length === 1 ? aliveIds[0]! : null;

    return {
      season: { id: cupSeason.id, label: cupSeason.label, status: cupSeason.status },
      clubId: club.id,
      roundLabels: cupRoundLabels(totalRounds),
      matches: matches ?? [],
      aliveIds,
      winnerId,
      userEliminated: maxPlayedRound > 0 && !aliveIds.includes(club.id) && winnerId !== club.id,
    };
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

export const getContinentalOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: club } = await context.supabase
      .from("clubs")
      .select("id, world_id")
      .eq("manager_id", context.userId)
      .maybeSingle();
    if (!club) return null;

    const { data: seasonRows } = await context.supabase
      .from("seasons")
      .select("id, label, status, competition:competitions!inner(type)")
      .eq("world_id", club.world_id)
      .eq("competition.type", "continental")
      .order("started_on", { ascending: false })
      .limit(1);
    const season = seasonRows?.[0];
    if (!season) {
      return { name: CONTINENTAL_NAME, exists: false as const, clubId: club.id };
    }

    const [{ data: matches }, { data: groups }] = await Promise.all([
      context.supabase
        .from("matches")
        .select(
          "id, matchday, scheduled_date, status, home_score, away_score, home_xg, away_xg, stats, home_club_id, away_club_id, home:clubs!matches_home_club_id_fkey(name, short_name, primary_color), away:clubs!matches_away_club_id_fkey(name, short_name, primary_color)",
        )
        .eq("season_id", season.id)
        .order("matchday", { ascending: true })
        .order("id", { ascending: true }),
      context.supabase
        .from("season_groups")
        .select("group_label, club:clubs(id, name, short_name, primary_color)")
        .eq("season_id", season.id),
    ]);

    const allMatches = matches ?? [];
    const played = allMatches.filter((m) => m.status === "played");
    const maxPlayedRound = played.reduce((acc, m) => Math.max(acc, m.matchday), 0);

    const groupTables = GROUP_NAMES.map((g) => {
      const clubs = (groups ?? [])
        .filter((gr) => gr.group_label === g)
        .map((gr) => gr.club)
        .filter((c): c is NonNullable<typeof c> => !!c);
      return {
        groupName: g,
        clubs,
        table: computeGroupStandings(
          clubs.map((c) => c.id),
          allMatches.filter((m) => m.matchday <= 3),
        ),
      };
    });

    const knockout = allMatches.filter((m) => m.matchday >= 4);

    let winnerId: string | null = null;
    const finalMatch = knockout.find((m) => m.matchday === 5 && m.status === "played");
    if (finalMatch) {
      const pens = (finalMatch.stats as { _penalties?: { home: number; away: number } } | null)
        ?._penalties;
      winnerId =
        finalMatch.home_score === finalMatch.away_score && pens
          ? pens.home > pens.away
            ? finalMatch.home_club_id
            : finalMatch.away_club_id
          : (finalMatch.home_score ?? 0) > (finalMatch.away_score ?? 0)
            ? finalMatch.home_club_id
            : finalMatch.away_club_id;
    }

    return {
      name: CONTINENTAL_NAME,
      exists: true as const,
      clubId: club.id,
      season: { id: season.id, label: season.label, status: season.status },
      roundLabels: CONTINENTAL_ROUND_LABELS,
      groupTables,
      knockout,
      matches: allMatches,
      winnerId,
      qualifiedIds: (groups ?? []).map((g) => g.club?.id).filter(Boolean) as string[],
      userQualified: (groups ?? []).some((g) => g.club?.id === club.id),
      maxPlayedRound,
    };
  });

export const getSquad = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: club } = await context.supabase
      .from("clubs")
      .select("id, world_id, game_worlds(game_date)")
      .eq("manager_id", context.userId)
      .maybeSingle();
    if (!club) return null;

    const [
      { data: players },
      { data: contracts },
      { data: injuries },
      { data: seasonRows, error: seasonsError },
    ] = await Promise.all([
      context.supabase
        .from("players")
        .select("*, attrs:player_attributes(*), hidden:player_hidden_attributes(potential)")
        .eq("club_id", club.id)
        .order("overall", { ascending: false }),
      context.supabase
        .from("player_contracts")
        .select("player_id, weekly_wage, end_date, squad_status")
        .eq("club_id", club.id),
      context.supabase
        .from("player_injuries")
        .select("player_id, type, severity, return_date")
        .gt(
          "return_date",
          (club.game_worlds as { game_date: string } | null)?.game_date ?? "1900-01-01",
        )
        .in(
          "player_id",
          (await context.supabase.from("players").select("id").eq("club_id", club.id)).data?.map(
            (p) => p.id,
          ) ?? ["00000000-0000-0000-0000-000000000000"],
        ),
      context.supabase
        .from("seasons")
        .select("id, label")
        .eq("world_id", club.world_id)
        .order("started_on", { ascending: false }),
    ]);
    if (seasonsError) throw new Error(`Saisons du monde: ${seasonsError.message}`);

    const currentSeasonLabel = seasonRows?.[0]?.label;
    const currentSeasonIds =
      seasonRows
        ?.filter((season) => season.label === currentSeasonLabel)
        .map((season) => season.id) ?? [];
    let matchStats: {
      player_id: string;
      minutes: number;
      rating: number | null;
      goals: number;
      assists: number;
    }[] = [];

    if (currentSeasonIds.length > 0) {
      const { data: playedMatches, error: matchesError } = await context.supabase
        .from("matches")
        .select("id")
        .in("season_id", currentSeasonIds)
        .eq("status", "played")
        .or(`home_club_id.eq.${club.id},away_club_id.eq.${club.id}`);
      if (matchesError) throw new Error(`Matchs joués: ${matchesError.message}`);

      const matchIds = (playedMatches ?? []).map((match) => match.id);
      if (matchIds.length > 0) {
        const { data, error: statsError } = await context.supabase
          .from("match_players")
          .select("player_id, minutes, rating, goals, assists")
          .eq("club_id", club.id)
          .in("match_id", matchIds);
        if (statsError) throw new Error(`Statistiques des joueurs: ${statsError.message}`);
        matchStats = data ?? [];
      }
    }

    const statsByPlayer = new Map<
      string,
      {
        appearances: number;
        goals: number;
        assists: number;
        ratingTotal: number;
        ratedMatches: number;
      }
    >();
    for (const row of matchStats) {
      if (row.minutes <= 0) continue;
      const stats = statsByPlayer.get(row.player_id) ?? {
        appearances: 0,
        goals: 0,
        assists: 0,
        ratingTotal: 0,
        ratedMatches: 0,
      };
      stats.appearances += 1;
      stats.goals += row.goals;
      stats.assists += row.assists;
      if (row.rating !== null) {
        stats.ratingTotal += row.rating;
        stats.ratedMatches += 1;
      }
      statsByPlayer.set(row.player_id, stats);
    }

    return {
      gameDate: (club.game_worlds as { game_date: string } | null)?.game_date ?? null,
      players: (players ?? []).map((player) => {
        const stats = statsByPlayer.get(player.id);
        return {
          ...player,
          stats: {
            appearances: stats?.appearances ?? 0,
            goals: stats?.goals ?? 0,
            assists: stats?.assists ?? 0,
            averageRating:
              stats && stats.ratedMatches > 0 ? stats.ratingTotal / stats.ratedMatches : null,
          },
        };
      }),
      contracts: contracts ?? [],
      injuries: injuries ?? [],
    };
  });
