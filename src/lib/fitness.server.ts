// Récupération hebdomadaire de tous les joueurs du monde (condition, fatigue
// accumulée, moral) et blessures hors match (entraînement, surcharge). Règles
// pures dans engine/fitness.ts et engine/injuries.ts.

import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { TablesInsert } from "@/integrations/supabase/types";
import { weeklyRecovery } from "@/engine/fitness";
import { drawInjury, weeklyInjuryChance } from "@/engine/injuries";
import type { RNG } from "@/engine/rng";
import { fetchAllRows } from "./pagination.server";
import { describeInjury, injuryInsertRow } from "./injuries.server";
import { upsertPlayerFields } from "./players.server";

type Admin = typeof supabaseAdmin;

/** Nombre de titulaires « naturels » qui attendent du temps de jeu. */
const KEY_PLAYERS_PER_CLUB = 13;

/**
 * Exécute des requêtes avec une concurrence limitée (évite des centaines
 * d'allers-retours séquentiels sans saturer la base).
 */
export async function runConcurrently(
  tasks: Array<() => PromiseLike<unknown>>,
  concurrency = 12,
): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const task = tasks[next++]!;
      await task();
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, worker));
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

export interface WeeklyRecoverySummary {
  /** Blessures hors match du club géré (libellés). */
  userInjuries: string[];
}

export async function applyWeeklyRecovery(
  admin: Admin,
  params: {
    worldId: string;
    clubIds: string[];
    gameDate: string;
    /** Joueurs entrés en jeu cette semaine. */
    played: Set<string>;
    staminaById: Map<string, number>;
    injuryResistanceById: Map<string, number>;
    /** Joueurs déjà blessés (pas de nouvelle blessure possible). */
    unavailable: Set<string>;
    userClubId: string;
    rng: RNG;
  },
): Promise<WeeklyRecoverySummary> {
  const { worldId, gameDate, played, staminaById, injuryResistanceById, unavailable, rng } = params;
  const clubIds = new Set(params.clubIds);
  const summary: WeeklyRecoverySummary = { userInjuries: [] };
  const players = (
    await fetchAllRows((from, to) =>
      admin
        .from("players")
        .select(
          "id, world_id, first_name, last_name, birth_date, primary_position, club_id, overall, condition, fatigue, morale",
        )
        .eq("world_id", worldId)
        .not("club_id", "is", null)
        .order("id")
        .range(from, to),
    )
  ).filter((p) => p.club_id && clubIds.has(p.club_id));
  if (players.length === 0) return summary;

  // Les meilleurs joueurs de chaque effectif veulent jouer : rester sur le
  // banc entame leur moral.
  const keyPlayers = new Set<string>();
  const byClub = new Map<string, typeof players>();
  for (const p of players) {
    const list = byClub.get(p.club_id!) ?? [];
    list.push(p);
    byClub.set(p.club_id!, list);
  }
  for (const list of byClub.values()) {
    const best = [...list].sort((a, b) => b.overall - a.overall).slice(0, KEY_PLAYERS_PER_CLUB);
    for (const p of best) keyPlayers.add(p.id);
  }

  const changed: typeof players = [];
  const newInjuries: TablesInsert<"player_injuries">[] = [];
  for (const p of players) {
    const age = ageAt(p.birth_date, gameDate);
    const next = weeklyRecovery({
      condition: p.condition,
      fatigue: p.fatigue,
      morale: p.morale,
      age,
      stamina: staminaById.get(p.id) ?? 60,
      played: played.has(p.id),
      wantsToPlay: keyPlayers.has(p.id),
    });
    if (next.condition !== p.condition || next.fatigue !== p.fatigue || next.morale !== p.morale) {
      changed.push({ ...p, ...next });
    }

    // Blessure hors match : surcharge, entraînement.
    if (unavailable.has(p.id)) continue;
    const profile = {
      age,
      injuryResistance: injuryResistanceById.get(p.id) ?? 50,
      fatigue: next.fatigue,
      condition: next.condition,
    };
    if (rng() < weeklyInjuryChance(profile)) {
      const drawn = drawInjury(rng, "overuse", profile);
      newInjuries.push(injuryInsertRow(p.id, drawn, gameDate));
      if (p.club_id === params.userClubId) {
        summary.userInjuries.push(`${p.first_name} ${p.last_name} : ${describeInjury(drawn)}`);
      }
    }
  }

  await upsertPlayerFields(admin, changed, ["condition", "fatigue", "morale"] as const);
  if (newInjuries.length > 0) {
    const { error } = await admin.from("player_injuries").insert(newInjuries);
    if (error) throw new Error(`Blessures: ${error.message}`);
  }
  return summary;
}
