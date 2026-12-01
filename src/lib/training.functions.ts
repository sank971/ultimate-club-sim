// Fonctions RPC du centre d'entraînement : lecture et sauvegarde des
// programmes individuels des joueurs du club géré.

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isTrainingFocus, isTrainingIntensity } from "@/engine/training";

interface TrainingEntry {
  playerId: string;
  focus: string;
  intensity: string;
}

export const getTrainingSetup = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: club } = await context.supabase
      .from("clubs")
      .select("id, name, game_worlds(game_date)")
      .eq("manager_id", context.userId)
      .maybeSingle();
    if (!club) return null;

    const gameDate =
      (club.game_worlds as { game_date: string } | null)?.game_date ?? "2026-08-01";

    const { data: players } = await context.supabase
      .from("players")
      .select("id, first_name, last_name, birth_date, primary_position, overall, form, fatigue, hidden:player_hidden_attributes(potential)")
      .eq("club_id", club.id)
      .order("overall", { ascending: false });

    const ids = (players ?? []).map((p) => p.id);
    const { data: training } = ids.length
      ? await context.supabase
          .from("player_training")
          .select("player_id, focus, intensity")
          .in("player_id", ids)
      : { data: [] };

    const progressFrom = new Date(`${gameDate}T00:00:00Z`);
    progressFrom.setUTCDate(progressFrom.getUTCDate() - 28);
    const progressFromDate = progressFrom.toISOString().slice(0, 10);
    const { data: progress, error: progressError } = ids.length
      ? await context.supabase
          .from("player_progress")
          .select("player_id, attribute, old_value, new_value, occurred_on")
          .in("player_id", ids)
          .gte("occurred_on", progressFromDate)
          .lte("occurred_on", gameDate)
          .order("occurred_on", { ascending: false })
      : { data: [], error: null };
    if (progressError) throw new Error(`Progression des joueurs: ${progressError.message}`);

    const trainingByPlayer = new Map(
      (training ?? []).map((t) => [t.player_id, { focus: t.focus, intensity: t.intensity }]),
    );
    const progressByPlayer = new Map<
      string,
      NonNullable<typeof progress>[number][]
    >();
    for (const entry of progress ?? []) {
      const entries = progressByPlayer.get(entry.player_id) ?? [];
      entries.push(entry);
      progressByPlayer.set(entry.player_id, entries);
    }

    return {
      gameDate,
      players: (players ?? []).map((p) => ({
        ...p,
        potential: (p.hidden as { potential: number } | null)?.potential ?? null,
        focus: trainingByPlayer.get(p.id)?.focus ?? "balanced",
        intensity: trainingByPlayer.get(p.id)?.intensity ?? "normal",
        progress: progressByPlayer.get(p.id) ?? [],
      })),
    };
  });

export const saveTrainingSetup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => {
    const v = input as { entries?: TrainingEntry[] };
    if (!Array.isArray(v.entries)) throw new Error("entries requis");
    const entries = v.entries
      .filter(
        (e) =>
          typeof e?.playerId === "string" &&
          isTrainingFocus(e.focus) &&
          isTrainingIntensity(e.intensity),
      )
      .slice(0, 60);
    return { entries };
  })
  .handler(async ({ data, context }) => {
    const { data: club } = await context.supabase
      .from("clubs")
      .select("id")
      .eq("manager_id", context.userId)
      .maybeSingle();
    if (!club) throw new Error("Aucun club géré");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Sécurité : on ne retient que les joueurs appartenant au club géré.
    const playerIds = data.entries.map((e) => e.playerId);
    const { data: owned } = await supabaseAdmin
      .from("players")
      .select("id")
      .eq("club_id", club.id)
      .in("id", playerIds);
    const ownedIds = new Set((owned ?? []).map((p) => p.id));

    const rows = data.entries
      .filter((e) => ownedIds.has(e.playerId))
      .map((e) => ({
        player_id: e.playerId,
        focus: e.focus,
        intensity: e.intensity,
        updated_at: new Date().toISOString(),
      }));

    if (rows.length > 0) {
      const { error } = await supabaseAdmin
        .from("player_training")
        .upsert(rows, { onConflict: "player_id" });
      if (error) throw new Error(`Entraînement: ${error.message}`);
    }
    return { ok: true, saved: rows.length };
  });
