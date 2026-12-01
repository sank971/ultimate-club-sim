// Récompenses individuelles de fin de saison : meilleur buteur, meilleur
// passeur, meilleur joueur (note moyenne) et meilleur espoir (≤ 21 ans).
// Calculées à partir des statistiques de match de la saison de championnat,
// puis persistées dans season_awards et annoncées dans les news.

import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import { fetchAllRows } from "./pagination.server";

type Admin = typeof supabaseAdmin;

export const AWARD_LABELS: Record<string, string> = {
  top_scorer: "Meilleur buteur",
  top_assists: "Meilleur passeur",
  best_player: "Joueur de la saison",
  best_young: "Meilleur espoir",
};

export interface SeasonAwardResult {
  category: string;
  playerId: string;
  playerName: string;
  clubId: string;
  clubName: string;
  statValue: number;
}

const MIN_MATCHES_RATING = 10;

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

/**
 * Calcule et persiste les récompenses de la saison de championnat terminée.
 * Retourne la liste des lauréats (vide si déjà calculée).
 */
export async function computeSeasonAwards(
  admin: Admin,
  params: { worldId: string; leagueSeasonId: string; leagueLabel: string; seasonEndDate: string },
): Promise<SeasonAwardResult[]> {
  const { worldId, leagueSeasonId, seasonEndDate } = params;

  const { count: alreadyDone } = await admin
    .from("season_awards")
    .select("id", { count: "exact", head: true })
    .eq("season_id", leagueSeasonId);
  if ((alreadyDone ?? 0) > 0) return [];

  // Stats joueurs de la saison (via le match -> saison), lues en entier : une
  // saison dépasse le plafond de 1 000 lignes par réponse de l'API.
  const mp = await fetchAllRows((from, to) =>
    admin
      .from("match_players")
      .select("player_id, club_id, goals, assists, rating, match:matches!inner(season_id)")
      .eq("match.season_id", leagueSeasonId)
      .order("id")
      .range(from, to),
  );
  if (mp.length === 0) return [];

  interface Agg {
    clubId: string;
    matches: number;
    goals: number;
    assists: number;
    ratingSum: number;
    ratingCount: number;
  }
  const agg = new Map<string, Agg>();
  for (const row of mp) {
    const a = agg.get(row.player_id) ?? {
      clubId: row.club_id,
      matches: 0,
      goals: 0,
      assists: 0,
      ratingSum: 0,
      ratingCount: 0,
    };
    a.matches++;
    a.goals += row.goals;
    a.assists += row.assists;
    if (row.rating != null) {
      a.ratingSum += Number(row.rating);
      a.ratingCount++;
    }
    agg.set(row.player_id, a);
  }

  const playerIds = [...agg.keys()];
  const [{ data: players }, { data: clubs }] = await Promise.all([
    admin
      .from("players")
      .select("id, first_name, last_name, birth_date")
      .in("id", playerIds),
    admin.from("clubs").select("id, name").eq("world_id", worldId),
  ]);
  const playerById = new Map((players ?? []).map((p) => [p.id, p]));
  const clubNameById = new Map((clubs ?? []).map((c) => [c.id, c.name]));

  const entries = [...agg.entries()].map(([playerId, a]) => ({
    playerId,
    ...a,
    avgRating: a.ratingCount > 0 ? a.ratingSum / a.ratingCount : 0,
  }));

  const results: SeasonAwardResult[] = [];
  const push = (category: string, playerId: string, statValue: number) => {
    const a = agg.get(playerId);
    const p = playerById.get(playerId);
    if (!a || !p) return;
    results.push({
      category,
      playerId,
      playerName: `${p.first_name} ${p.last_name}`,
      clubId: a.clubId,
      clubName: clubNameById.get(a.clubId) ?? "?",
      statValue,
    });
  };

  // Meilleur buteur (départage : passes).
  const scorer = [...entries].sort(
    (a, b) => b.goals - a.goals || b.assists - a.assists,
  )[0];
  if (scorer && scorer.goals > 0) push("top_scorer", scorer.playerId, scorer.goals);

  // Meilleur passeur (départage : buts).
  const passer = [...entries].sort(
    (a, b) => b.assists - a.assists || b.goals - a.goals,
  )[0];
  if (passer && passer.assists > 0) push("top_assists", passer.playerId, passer.assists);

  // Meilleur joueur : meilleure note moyenne, minimum de matchs joués.
  const rated = entries.filter((e) => e.ratingCount >= MIN_MATCHES_RATING);
  const best = [...rated].sort((a, b) => b.avgRating - a.avgRating)[0];
  if (best) push("best_player", best.playerId, Math.round(best.avgRating * 100));

  // Meilleur espoir : ≤ 21 ans en fin de saison, meilleure note moyenne.
  const bestYoung = rated
    .filter((e) => {
      const p = playerById.get(e.playerId);
      return p ? ageAt(p.birth_date, seasonEndDate) <= 21 : false;
    })
    .sort((a, b) => b.avgRating - a.avgRating)[0];
  if (bestYoung) {
    push("best_young", bestYoung.playerId, Math.round(bestYoung.avgRating * 100));
  }

  if (results.length > 0) {
    const { error } = await admin.from("season_awards").insert(
      results.map((r) => ({
        world_id: worldId,
        season_id: leagueSeasonId,
        category: r.category,
        player_id: r.playerId,
        club_id: r.clubId,
        stat_value: r.statValue,
      })),
    );
    if (error) throw new Error(`Récompenses: ${error.message}`);
  }
  return results;
}
