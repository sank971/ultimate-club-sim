// Comptabilité hebdomadaire des clubs : à chaque journée simulée, les
// salaires de l'effectif sont débités et les clubs recevants encaissent
// la billetterie (remplissage fonction de la réputation).

import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import { clamp } from "@/engine/rng";

type Admin = typeof supabaseAdmin;

export interface ClubFinanceDelta {
  clubId: string;
  wages: number;
  ticketing: number;
}

export async function processMatchdayFinances(
  admin: Admin,
  params: {
    /** Saison de championnat de chaque club (pour l'écriture comptable). */
    seasonIdByClub: Map<string, string>;
    defaultSeasonId: string;
    clubIds: string[];
    homeMatches: { homeClubId: string; opponentName: string }[];
    date: string;
    rng: () => number;
  },
): Promise<ClubFinanceDelta[]> {
  const { seasonIdByClub, defaultSeasonId, clubIds, homeMatches, date, rng } = params;

  const [{ data: clubs }, { data: stadiums }, { data: contracts }] = await Promise.all([
    admin.from("clubs").select("id, name, balance, reputation").in("id", clubIds),
    admin
      .from("stadiums")
      .select("club_id, capacity, ticket_price")
      .in("club_id", clubIds),
    admin.from("player_contracts").select("club_id, weekly_wage").in("club_id", clubIds),
  ]);

  const stadiumByClub = new Map((stadiums ?? []).map((s) => [s.club_id, s]));
  const homeByClub = new Map(homeMatches.map((m) => [m.homeClubId, m]));

  const wageByClub = new Map<string, number>();
  for (const c of contracts ?? []) {
    wageByClub.set(c.club_id, (wageByClub.get(c.club_id) ?? 0) + c.weekly_wage);
  }

  const deltas: ClubFinanceDelta[] = [];
  const rows: {
    club_id: string;
    season_id: string;
    category: string;
    amount: number;
    description: string;
    occurred_on: string;
  }[] = [];

  for (const club of clubs ?? []) {
    const seasonId = seasonIdByClub.get(club.id) ?? defaultSeasonId;
    const wages = wageByClub.get(club.id) ?? 0;
    let ticketing = 0;
    const homeMatch = homeByClub.get(club.id);
    const stadium = stadiumByClub.get(club.id);
    if (homeMatch && stadium) {
      const fill = clamp(0.55 + club.reputation / 400 + (rng() - 0.5) * 0.2, 0.35, 1);
      const attendance = Math.round(stadium.capacity * fill);
      ticketing = Math.round(attendance * Number(stadium.ticket_price));
    }

    await admin
      .from("clubs")
      .update({ balance: club.balance - wages + ticketing })
      .eq("id", club.id);

    if (wages > 0) {
      rows.push({
        club_id: club.id,
        season_id: seasonId,
        category: "wages",
        amount: -wages,
        description: "Salaires hebdomadaires de l'effectif",
        occurred_on: date,
      });
    }
    if (ticketing > 0 && homeMatch) {
      rows.push({
        club_id: club.id,
        season_id: seasonId,
        category: "ticketing",
        amount: ticketing,
        description: `Billetterie — réception de ${homeMatch.opponentName}`,
        occurred_on: date,
      });
    }
    deltas.push({ clubId: club.id, wages, ticketing });
  }

  if (rows.length > 0) {
    const { error } = await admin.from("club_finances").insert(rows);
    if (error) throw new Error(`Finances: ${error.message}`);
  }
  return deltas;
}
