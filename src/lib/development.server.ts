// Fin de saison, côté joueurs : évolution de tout le monde (progression des
// jeunes, déclin des vétérans), retraites, puis jeunes recrues pour que les
// effectifs restent complets. Sans cette étape, le monde se figerait : les
// clubs IA ne progressent jamais et personne ne vieillit vraiment.

import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database, TablesInsert } from "@/integrations/supabase/types";
import { applySeasonDevelopment, retirementChance } from "@/engine/development";
import {
  computeMarketValue,
  generatePlayer,
  SQUAD_TEMPLATE,
  type GeneratedPlayerAttributes,
} from "@/engine/player-generator";
import type { PositionCode } from "@/engine/positions";
import { initialPopularity } from "@/engine/popularity";
import { clampStat, gaussian, randInt, type RNG } from "@/engine/rng";
import { fetchAllRows } from "./pagination.server";
import { upsertPlayerFields } from "./players.server";

type Admin = typeof supabaseAdmin;
type AttrInsert = Database["public"]["Tables"]["player_attributes"]["Insert"];

/** Taille d'effectif visée pour les clubs IA. */
const AI_SQUAD_SIZE = 22;
/** Plancher de sécurité pour un club géré (au-delà, c'est au manager de recruter). */
const MANAGED_MIN_SQUAD = 16;

export interface SeasonDevelopmentSummary {
  retired: Array<{ playerId: string; name: string; clubId: string; age: number; overall: number }>;
  userProgress: Array<{ name: string; from: number; to: number }>;
  youthSigned: number;
  userYouthSigned: string[];
}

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

export function weeklyWageFor(marketValue: number): number {
  return Math.max(500, Math.round((marketValue * 0.15) / 52 / 100) * 100);
}

/** Postes à pourvoir pour revenir au gabarit d'effectif standard. */
function missingPositions(current: PositionCode[], target: number): PositionCode[] {
  const counts = new Map<PositionCode, number>();
  for (const p of current) counts.set(p, (counts.get(p) ?? 0) + 1);
  const missing: PositionCode[] = [];
  for (const pos of SQUAD_TEMPLATE) {
    const have = counts.get(pos) ?? 0;
    if (have > 0) counts.set(pos, have - 1);
    else missing.push(pos);
  }
  const needed = Math.max(0, target - current.length);
  // Priorité aux postes les plus critiques : gardien et défense d'abord.
  const order: PositionCode[] = ["GK", "CB", "RB", "LB", "DM", "CM", "ST", "RW", "LW", "AM"];
  missing.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const result = missing.slice(0, needed);
  while (result.length < needed) result.push(order[result.length % order.length]!);
  return result;
}

export async function processSeasonDevelopment(
  admin: Admin,
  params: {
    worldId: string;
    /** Saisons de championnat écoulées (toutes divisions). */
    leagueSeasonIds: string[];
    seasonEndDate: string;
    newSeasonStart: string;
    userClubId: string;
    rng: RNG;
  },
): Promise<SeasonDevelopmentSummary> {
  const { worldId, leagueSeasonIds, seasonEndDate, newSeasonStart, userClubId, rng } = params;
  const summary: SeasonDevelopmentSummary = {
    retired: [],
    userProgress: [],
    youthSigned: 0,
    userYouthSigned: [],
  };

  const [players, { data: clubs }, minutesRows] = await Promise.all([
    fetchAllRows((from, to) =>
      admin
        .from("players")
        .select(
          "id, world_id, club_id, first_name, last_name, birth_date, primary_position, overall, market_value",
        )
        .eq("world_id", worldId)
        .not("club_id", "is", null)
        .order("id")
        .range(from, to),
    ),
    admin.from("clubs").select("id, reputation, manager_id").eq("world_id", worldId),
    fetchAllRows((from, to) =>
      admin
        .from("match_players")
        .select("player_id, minutes, match:matches!inner(season_id)")
        .in("match.season_id", leagueSeasonIds)
        .order("id")
        .range(from, to),
    ),
  ]);
  if (players.length === 0) return summary;

  const ids = players.map((p) => p.id);
  const [attrRows, hiddenRows] = await Promise.all([
    fetchAllRows((from, to) =>
      admin
        .from("player_attributes")
        .select("*")
        .in("player_id", ids)
        .order("player_id")
        .range(from, to),
    ),
    fetchAllRows((from, to) =>
      admin
        .from("player_hidden_attributes")
        .select("player_id, potential, professionalism")
        .in("player_id", ids)
        .order("player_id")
        .range(from, to),
    ),
  ]);
  const attrsById = new Map(attrRows.map((a) => [a.player_id, a]));
  const hiddenById = new Map(hiddenRows.map((h) => [h.player_id, h]));
  const minutesById = new Map<string, number>();
  for (const row of minutesRows) {
    minutesById.set(row.player_id, (minutesById.get(row.player_id) ?? 0) + row.minutes);
  }

  // 1. Retraites puis évolution des autres joueurs.
  const attrUpserts: AttrInsert[] = [];
  const playerUpdates: Array<(typeof players)[number]> = [];
  const progressRows: TablesInsert<"player_progress">[] = [];
  const remainingByClub = new Map<string, PositionCode[]>();
  for (const p of players) {
    if (!p.club_id) continue;
    const position = p.primary_position as PositionCode;
    const age = ageAt(p.birth_date, seasonEndDate);
    const hidden = hiddenById.get(p.id);
    const attrRow = attrsById.get(p.id);
    const name = `${p.first_name} ${p.last_name}`;

    if (rng() < retirementChance(age, position, p.overall)) {
      summary.retired.push({ playerId: p.id, name, clubId: p.club_id, age, overall: p.overall });
      continue;
    }
    const list = remainingByClub.get(p.club_id) ?? [];
    list.push(position);
    remainingByClub.set(p.club_id, list);
    if (!hidden || !attrRow) continue;

    const { player_id: _ignored, ...attrs } = attrRow;
    const result = applySeasonDevelopment(rng, {
      age,
      position,
      overall: p.overall,
      potential: hidden.potential,
      professionalism: hidden.professionalism,
      minutesPlayed: minutesById.get(p.id) ?? 0,
      attrs: attrs as GeneratedPlayerAttributes,
    });

    if (Object.keys(result.changes).length > 0) {
      attrUpserts.push({ player_id: p.id, ...result.attrs } as AttrInsert);
    }
    // La valeur marchande suit l'âge même sans changement de niveau.
    const marketValue = computeMarketValue(
      result.overall,
      ageAt(p.birth_date, newSeasonStart),
      hidden.potential,
    );
    playerUpdates.push({ ...p, overall: result.overall, market_value: marketValue });
    if (p.club_id === userClubId && result.overall !== p.overall) {
      summary.userProgress.push({ name, from: p.overall, to: result.overall });
      progressRows.push({
        player_id: p.id,
        occurred_on: seasonEndDate,
        attribute: "overall",
        old_value: p.overall,
        new_value: result.overall,
        focus: "saison",
      });
    }
  }
  // Écritures groupées (plusieurs centaines de joueurs).
  for (let i = 0; i < attrUpserts.length; i += 300) {
    const { error } = await admin
      .from("player_attributes")
      .upsert(attrUpserts.slice(i, i + 300), { onConflict: "player_id" });
    if (error) throw new Error(`Attributs: ${error.message}`);
  }
  await upsertPlayerFields(admin, playerUpdates, ["overall", "market_value"] as const);
  if (progressRows.length > 0) await admin.from("player_progress").insert(progressRows);

  // 2. Les retraités quittent leur club (l'historique de match est conservé).
  if (summary.retired.length > 0) {
    const retiredIds = summary.retired.map((r) => r.playerId);
    await admin.from("player_contracts").delete().in("player_id", retiredIds);
    await admin.from("player_training").delete().in("player_id", retiredIds);
    await admin.from("players").update({ club_id: null }).in("id", retiredIds);
  }

  // 3. Jeunes recrues : les clubs IA complètent leur effectif, un club géré
  // n'est complété que sous un plancher de sécurité.
  const newPlayers: TablesInsert<"players">[] = [];
  const newGenerated: ReturnType<typeof generatePlayer>[] = [];
  for (const club of clubs ?? []) {
    const managed = club.manager_id !== null;
    const current = remainingByClub.get(club.id) ?? [];
    const target = managed ? MANAGED_MIN_SQUAD : AI_SQUAD_SIZE;
    for (const position of missingPositions(current, target)) {
      const clubQuality = 45 + club.reputation * 0.4;
      const quality = clampStat(clubQuality - 7 + gaussian(rng) * 6);
      const age = randInt(rng, 17, 19);
      const gen = generatePlayer(rng, position, quality, newSeasonStart, age);
      gen.hidden.potential = clampStat(
        Math.max(gen.overall + 6, clubQuality + randInt(rng, -2, 12)),
      );
      gen.market_value = computeMarketValue(gen.overall, age, gen.hidden.potential);
      newGenerated.push(gen);
      newPlayers.push({
        world_id: worldId,
        club_id: club.id,
        first_name: gen.first_name,
        last_name: gen.last_name,
        birth_date: gen.birth_date,
        nationality: gen.nationality,
        preferred_foot: gen.preferred_foot,
        height_cm: gen.height_cm,
        weight_kg: gen.weight_kg,
        primary_position: gen.primary_position,
        secondary_positions: gen.secondary_positions,
        overall: gen.overall,
        market_value: gen.market_value,
        morale: 70,
        condition: 100,
        fatigue: 0,
        form: 50,
        popularity: Math.round(initialPopularity(gen.overall, club.reputation) * 0.5),
      });
      if (club.id === userClubId) {
        summary.userYouthSigned.push(`${gen.first_name} ${gen.last_name}`);
      }
    }
  }

  if (newPlayers.length > 0) {
    const { data: inserted, error } = await admin.from("players").insert(newPlayers).select("id");
    if (error || !inserted || inserted.length !== newPlayers.length) {
      throw new Error(`Jeunes recrues: ${error?.message ?? "insertion incomplète"}`);
    }
    const contractEnd = `${Number(newSeasonStart.slice(0, 4)) + 3}-06-30`;
    await Promise.all([
      admin
        .from("player_attributes")
        .insert(newGenerated.map((g, i) => ({ player_id: inserted[i]!.id, ...g.attributes }))),
      admin
        .from("player_hidden_attributes")
        .insert(newGenerated.map((g, i) => ({ player_id: inserted[i]!.id, ...g.hidden }))),
      admin.from("player_contracts").insert(
        newGenerated.map((g, i) => ({
          player_id: inserted[i]!.id,
          club_id: newPlayers[i]!.club_id!,
          start_date: newSeasonStart,
          end_date: contractEnd,
          weekly_wage: weeklyWageFor(g.market_value),
          squad_status: "reserve",
        })),
      ),
    ]);
    summary.youthSigned = newPlayers.length;
  }

  return summary;
}
