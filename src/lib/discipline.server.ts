// Discipline : suspensions dérivées des cartons déjà enregistrés.
// - Un carton rouge (direct ou second avertissement) suspend le joueur pour
//   le tour suivant, toutes compétitions confondues.
// - Chaque 5e carton jaune en championnat entraîne un match de suspension.
//
// Les matchs du tour précédent sont : la journée de championnat précédente,
// et les matchs de coupe / coupe continentale datés de la semaine précédente
// (ils sont programmés à la date du monde, une semaine avant la journée de
// championnat jouée le même tour).

import type { supabaseAdmin } from "@/integrations/supabase/client.server";

type Admin = typeof supabaseAdmin;

export const YELLOW_CARDS_PER_BAN = 5;

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function loadSuspendedPlayers(
  admin: Admin,
  params: {
    worldId: string;
    leagueSeasonId: string;
    /** Dernière journée de championnat jouée (0 en début de saison). */
    lastMatchday: number;
    /** Date du monde avant la simulation du tour à venir. */
    gameDate: string;
  },
): Promise<Set<string>> {
  const { worldId, leagueSeasonId, lastMatchday, gameDate } = params;
  const suspended = new Set<string>();
  if (lastMatchday <= 0) return suspended;

  // Toutes les divisions jouent la même journée : on prend les saisons de
  // championnat du même millésime que celle fournie.
  const { data: current } = await admin
    .from("seasons")
    .select("label")
    .eq("id", leagueSeasonId)
    .maybeSingle();
  const { data: siblings } = await admin
    .from("seasons")
    .select("id, competition:competitions!inner(type)")
    .eq("world_id", worldId)
    .eq("label", current?.label ?? "")
    .eq("competition.type", "league");
  const leagueIds = [...new Set([leagueSeasonId, ...(siblings ?? []).map((s) => s.id)])];

  const [{ data: leagueCards }, { data: otherReds }] = await Promise.all([
    admin
      .from("match_events")
      .select("player_id, type, match:matches!inner(season_id, matchday)")
      .in("type", ["red_card", "yellow_card"])
      .in("match.season_id", leagueIds)
      .eq("match.matchday", lastMatchday),
    admin
      .from("match_events")
      .select("player_id, match:matches!inner(world_id, season_id, scheduled_date)")
      .eq("type", "red_card")
      .eq("match.world_id", worldId)
      .not("match.season_id", "in", `(${leagueIds.join(",")})`)
      .eq("match.scheduled_date", addDays(gameDate, -7)),
  ]);

  const booked = new Set<string>();
  for (const e of leagueCards ?? []) {
    if (!e.player_id) continue;
    if (e.type === "red_card") suspended.add(e.player_id);
    else booked.add(e.player_id);
  }
  for (const e of otherReds ?? []) {
    if (e.player_id) suspended.add(e.player_id);
  }

  // Accumulation : le joueur averti la semaine passée atteint-il un multiple
  // de 5 cartons jaunes en championnat ?
  const candidates = [...booked].filter((id) => !suspended.has(id));
  if (candidates.length > 0) {
    const { data: yellows } = await admin
      .from("match_events")
      .select("player_id, match:matches!inner(season_id)")
      .eq("type", "yellow_card")
      .in("match.season_id", leagueIds)
      .in("player_id", candidates);
    const counts = new Map<string, number>();
    for (const y of yellows ?? []) {
      if (y.player_id) counts.set(y.player_id, (counts.get(y.player_id) ?? 0) + 1);
    }
    for (const [id, count] of counts) {
      if (count % YELLOW_CARDS_PER_BAN === 0) suspended.add(id);
    }
  }
  return suspended;
}
