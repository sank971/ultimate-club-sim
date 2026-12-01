// Logique serveur du centre d'entraînement : application des effets
// hebdomadaires après chaque journée simulée.

import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  weeklyTraining,
  isTrainingFocus,
  isTrainingIntensity,
} from "@/engine/training";
import { computeMarketValue, computeOverall } from "@/engine/player-generator";
import type { GeneratedPlayerAttributes } from "@/engine/player-generator";
import type { PositionCode } from "@/engine/positions";
import type { RNG } from "@/engine/rng";
import { drawInjury } from "@/engine/injuries";
import { injuryInsertRow } from "./injuries.server";
import type { Database } from "@/integrations/supabase/types";

type Admin = typeof supabaseAdmin;
type AttrUpdate = Database["public"]["Tables"]["player_attributes"]["Update"];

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

export interface TrainingEffectsSummary {
  improved: string[];
  injuries: string[];
}

/**
 * Applique une semaine d'entraînement à tous les joueurs du monde ayant un
 * programme (clubs gérés uniquement). Met à jour attributs, overall, valeur
 * marchande, fatigue et éventuelles blessures.
 */
export async function applyWeeklyTraining(
  admin: Admin,
  params: { worldId: string; gameDate: string; rng: RNG },
): Promise<TrainingEffectsSummary> {
  const { worldId, gameDate, rng } = params;
  const summary: TrainingEffectsSummary = { improved: [], injuries: [] };

  const { data: rows } = await admin
    .from("player_training")
    .select("player_id, focus, intensity");
  if (!rows?.length) return summary;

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
    const result = weeklyTraining(rng, {
      age,
      overall: player.overall,
      potential: hid.potential,
      professionalism: hid.professionalism,
      injuryResistance: hid.injury_resistance,
      isGK: player.primary_position === "GK",
      focus: row.focus,
      intensity: row.intensity,
    });

    const name = `${player.first_name} ${player.last_name}`;
    const bumpEntries = Object.entries(result.bumps);
    let newOverall = player.overall;
    let newMarketValue = player.market_value;

    if (bumpEntries.length > 0) {
      const merged: Record<string, unknown> = { ...attrRow };
      delete merged["player_id"];
      const oldAttrs = attrRow as unknown as Record<string, number>;
      for (const [attr, inc] of bumpEntries) {
        merged[attr] = Math.min(99, ((merged[attr] as number) ?? 0) + inc);
      }
      await admin
        .from("player_attributes")
        .update(merged as AttrUpdate)
        .eq("player_id", player.id);

      newOverall = computeOverall(
        player.primary_position as PositionCode,
        merged as unknown as GeneratedPlayerAttributes,
      );

      // Journal de progression : un enregistrement par attribut gagné, plus
      // l'évolution du général le cas échéant.
      const progressRows = bumpEntries.map(([attr, inc]) => ({
        player_id: player.id,
        occurred_on: gameDate,
        attribute: attr,
        old_value: oldAttrs[attr] ?? 0,
        new_value: Math.min(99, (oldAttrs[attr] ?? 0) + inc),
        focus: row.focus,
      }));
      if (newOverall !== player.overall) {
        newMarketValue = computeMarketValue(newOverall, age, hid.potential);
        progressRows.push({
          player_id: player.id,
          occurred_on: gameDate,
          attribute: "overall",
          old_value: player.overall,
          new_value: newOverall,
          focus: row.focus,
        });
      }
      await admin.from("player_progress").insert(progressRows);
      summary.improved.push(name);
    }

    if (result.fatigueDelta > 0 || newOverall !== player.overall) {
      await admin
        .from("players")
        .update({
          fatigue: Math.min(100, player.fatigue + result.fatigueDelta),
          overall: newOverall,
          market_value: newMarketValue,
        })
        .eq("id", player.id);
    }

    if (result.injuryDays > 0) {
      // Lésion de surcharge tirée dans le catalogue (type et gravité réels).
      const drawn = drawInjury(rng, "overuse", {
        age,
        injuryResistance: hid.injury_resistance,
        fatigue: player.fatigue + result.fatigueDelta,
        condition: 100,
      });
      await admin.from("player_injuries").insert(injuryInsertRow(player.id, drawn, gameDate));
      summary.injuries.push(name);
    }
  }

  return summary;
}
