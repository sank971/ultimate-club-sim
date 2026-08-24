// Logique serveur du centre d'entraînement : lecture/écriture des programmes
// et application des effets hebdomadaires après chaque journée simulée.

import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  weeklyTraining,
  TRAINING_FOCI,
  TRAINING_INTENSITIES,
  type TrainingFocus,
  type TrainingIntensity,
} from "@/engine/training";
import { computeMarketValue, computeOverall } from "@/engine/player-generator";
import type { GeneratedPlayerAttributes } from "@/engine/player-generator";
import type { PositionCode } from "@/engine/positions";
import type { RNG } from "@/engine/rng";

type Admin = typeof supabaseAdmin;

export function isTrainingFocus(v: string): v is TrainingFocus {
  return (TRAINING_FOCI as readonly string[]).includes(v);
}

export function isTrainingIntensity(v: string): v is TrainingIntensity {
  return (TRAINING_INTENSITIES as readonly string[]).includes(v);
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

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export interface TrainingEffectsSummary {
  improved: string[];
  injuries: string[];
}

/**
 * Applique une semaine d'entraînement à tous les joueurs ayant un programme
 * (clubs gérés uniquement). Met à jour attributs, overall, valeur marchande,
 * fatigue et éventuelles blessures.
 */
export async function applyWeeklyTraining(
  admin: Admin,
  params: { worldId: string; gameDate: string; rng: RNG },
): Promise<TrainingEffectsSummary> {
  const { worldId, gameDate, rng } = params;
  const empty: TrainingEffectsSummary = { improved: [], injuries: [] };

  const { data: rows } = await admin
    .from("player_training")
    .select("player_id, focus, intensity");
  if (!rows?.length) return empty;

  const ids = rows.map((r) => r.player_id);
  const [{ data: players }, { data: hidden }, { data: attrs }] = await Promise.all([
    admin
      .from("players")
      .select(
        "id, first_name, last_name, birth_date, primary_position, overall, market_value, fatigue",
      )
      .eq("world_id", worldId)
      .in("id", ids),
    admin
      .from("player_hidden_attributes")
      .select("player_id, potential, professionalism, injury_resistance")
      .in("player_id", ids),
    admin.from("player_attributes").select("*").in("player_id", ids),
  ]);

  const hiddenById = new Map((hidden ?? []).map((h) => [h.player_id, h]));
  const attrsById = new Map((attrs ?? []).map((a) => [a.player_id, a]));

  for (const row of rows) {
    const player = (players ?? []).find((p) => p.id === row.player_id);
    const hid = hiddenById.get(row.player_id);
    const attrRow = attrsById.get(row.player_id);
    if (!player || !hid || !attrRow) continue;
    if (!isTrainingFocus(row.focus) || !isTrainingIntensity(row.intensity)) continue;

    const age = ageAt(player.birth_date, gameDate);
    const isGK = player.primary_position === "GK";
    const result = weeklyTraining(rng, {
      age,
      overall: player.overall,
      potential: hid.potential,
      professionalism: hid.professionalism,
      injuryResistance: hid.injury_resistance,
      isGK,
      focus: row.focus,
      intensity: row.intensity,
    });

    const name = `${player.first_name} ${player.last_name}`;
    const bumpEntries = Object.entries(result.bumps);
    let newOverall = player.overall;
    let newMarketValue = player.market_value;

    if (bumpEntries.length > 0) {
      const merged = { ...attrRow } as unknown as GeneratedPlayerAttributes;
      for (const [attr, inc] of bumpEntries) {
        const key = attr as keyof GeneratedPlayerAttributes;
        merged[key] = Math.min(99, (merged[key] ?? 0) + inc);
      }
      const { player_id: _omit, ...attrUpdate } = { ...attrRow, ...merged };
      await admin.from("player_attributes").update(attrUpdate).eq("player_id", player.id);

      newOverall = computeOverall(player.primary_position as PositionCode, merged);
      if (newOverall !== player.overall) {
        newMarketValue = computeMarketValue(newOverall, age, hid.potential);
      }
      if (!result.injuryDays) {
        // On ne signale la progression que si le joueur n'est pas blessé.
        // (la blessure est déjà notifiée)
      }
      // eslint-disable-next-line no-unused-vars
      void _omit;
      improvedPush(empty, name, result.injuryDays === 0);
    }

    const newFatigue = Math.min(100, player.fatigue + result.fatigueDelta);
    await admin
      .from("players")
      .update({
        fatigue: newFatigue,
        overall: newOverall,
        market_value: newMarketValue,
      })
      .eq("id", player.id);

    if (result.injuryDays > 0) {
      await admin.from("player_injuries").insert({
        player_id: player.id,
        type: "entrainement",
        severity: "legere",
        occurred_on: gameDate,
        return_date: addDays(gameDate, result.injuryDays),
      });
      empty.injuries.push(name);
    }
  }

  return empty;
}

function improvedPush(summary: TrainingEffectsSummary, name: string, ok: boolean) {
  if (ok) summary.improved.push(name);
}
