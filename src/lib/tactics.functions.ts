// Fonctions serveur : lecture et sauvegarde de la tactique et de la composition.

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { FORMATION_NAMES, ALL_POSITIONS } from "@/engine/positions";
import type { TacticSettings, PositionCode } from "@/engine/positions";
import type { LineupSlotAssignment } from "@/engine/lineup";
import type { Json } from "@/integrations/supabase/types";
import { loadSuspendedPlayers } from "./discipline.server";

export interface SaveTacticsPayload {
  tactic: TacticSettings;
  slots: LineupSlotAssignment[];
  bench: string[];
  captainId: string;
}

export const getTacticsSetup = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: club } = await context.supabase
      .from("clubs")
      .select("id, name, world_id, game_worlds(game_date)")
      .eq("manager_id", context.userId)
      .maybeSingle();
    if (!club) return null;

    const [{ data: players }, { data: tactic }, { data: lineup }] =
      await Promise.all([
        context.supabase
          .from("players")
          .select(
            "id, first_name, last_name, birth_date, primary_position, secondary_positions, overall, condition, form, fatigue, market_value",
          )
          .eq("club_id", club.id)
          .order("overall", { ascending: false }),
        context.supabase
          .from("tactics")
          .select("*")
          .eq("club_id", club.id)
          .maybeSingle(),
        context.supabase
          .from("lineups")
          .select("*")
          .eq("club_id", club.id)
          .maybeSingle(),
      ]);

    const { data: injuries } = await context.supabase
      .from("player_injuries")
      .select("player_id, type, return_date")
      .in(
        "player_id",
        (players ?? []).map((p) => p.id).length > 0
          ? (players ?? []).map((p) => p.id)
          : ["00000000-0000-0000-0000-000000000000"],
      );

    // Joueurs suspendus pour la prochaine journée (cartons du tour précédent).
    const gameDate = (club.game_worlds as { game_date: string } | null)?.game_date ?? null;
    let suspendedIds: string[] = [];
    if (gameDate) {
      const { data: season } = await context.supabase
        .from("seasons")
        .select("id, current_matchday, competition:competitions!inner(type)")
        .eq("world_id", club.world_id)
        .eq("status", "in_progress")
        .eq("competition.type", "league")
        .limit(1)
        .maybeSingle();
      if (season) {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const suspended = await loadSuspendedPlayers(supabaseAdmin, {
          worldId: club.world_id,
          leagueSeasonId: season.id,
          lastMatchday: season.current_matchday,
          gameDate,
        });
        const squadIds = new Set((players ?? []).map((p) => p.id));
        suspendedIds = [...suspended].filter((id) => squadIds.has(id));
      }
    }

    return {
      clubId: club.id,
      clubName: club.name,
      gameDate,
      players: players ?? [],
      tactic: tactic ?? null,
      lineup: lineup ?? null,
      injuries: injuries ?? [],
      suspendedIds,
    };
  });

export const saveTacticsSetup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => {
    const v = input as Partial<SaveTacticsPayload>;
    const t = v.tactic;
    if (!t || typeof t !== "object") throw new Error("Tactique invalide.");
    if (!FORMATION_NAMES.includes(t.formation))
      throw new Error("Formation inconnue.");
    const enumChecks: [string, string[]][] = [
      [t.mentality, ["defensive", "balanced", "attacking"]],
      [t.pressing, ["low", "medium", "high"]],
      [t.tempo, ["slow", "normal", "fast"]],
      [t.width, ["narrow", "normal", "wide"]],
      [t.defensive_line, ["deep", "medium", "high"]],
      [t.build_up, ["short", "mixed", "long"]],
      [t.passing_style, ["short", "mixed", "direct"]],
    ];
    for (const [value, allowed] of enumChecks) {
      if (!allowed.includes(value)) throw new Error("Réglage tactique invalide.");
    }
    if (!Array.isArray(v.slots) || v.slots.length !== 11)
      throw new Error("Il faut exactement 11 titulaires.");
    const seen = new Set<string>();
    for (const s of v.slots) {
      if (!s || typeof s.playerId !== "string" || typeof s.slotKey !== "string")
        throw new Error("Composition invalide.");
      if (!ALL_POSITIONS.includes(s.slotPos as PositionCode))
        throw new Error("Poste invalide.");
      if (seen.has(s.playerId)) throw new Error("Joueur en double.");
      seen.add(s.playerId);
    }
    const captainId = v.captainId;
    if (typeof captainId !== "string" || !seen.has(captainId))
      throw new Error("Le capitaine doit faire partie du onze titulaire.");
    const bench = Array.isArray(v.bench)
      ? v.bench.filter((b): b is string => typeof b === "string" && !seen.has(b)).slice(0, 7)
      : [];
    return {
      tactic: {
        formation: t.formation,
        mentality: t.mentality,
        pressing: t.pressing,
        tempo: t.tempo,
        width: t.width,
        defensive_line: t.defensive_line,
        build_up: t.build_up,
        passing_style: t.passing_style,
        counter_attack: Boolean(t.counter_attack),
      } as TacticSettings,
      slots: v.slots.map((s) => ({
        slotKey: s.slotKey,
        slotPos: s.slotPos,
        playerId: s.playerId,
        compatibility: typeof s.compatibility === "number" ? s.compatibility : 1,
      })),
      bench,
      captainId,
    };
  })
  .handler(async ({ data, context }) => {
    // Vérifie que l'utilisateur gère bien un club.
    const { data: club } = await context.supabase
      .from("clubs")
      .select("id")
      .eq("manager_id", context.userId)
      .maybeSingle();
    if (!club) throw new Error("Aucun club géré.");

    // Vérifie que tous les joueurs appartiennent au club de l'utilisateur.
    const playerIds = [...data.slots.map((s) => s.playerId), ...data.bench];
    const { data: owned } = await context.supabase
      .from("players")
      .select("id")
      .eq("club_id", club.id)
      .in("id", playerIds);
    if ((owned ?? []).length !== playerIds.length)
      throw new Error("Un joueur ne fait pas partie de votre effectif.");

    const { supabaseAdmin } = await import(
      "@/integrations/supabase/client.server"
    );

    const t = data.tactic;
    const { error: tacticErr } = await supabaseAdmin.from("tactics").upsert(
      {
        club_id: club.id,
        formation: t.formation,
        mentality: t.mentality,
        pressing: t.pressing,
        tempo: t.tempo,
        width: t.width,
        defensive_line: t.defensive_line,
        build_up: t.build_up,
        passing_style: t.passing_style,
        counter_attack: t.counter_attack,
      },
      { onConflict: "club_id" },
    );
    if (tacticErr) throw new Error(`Tactique: ${tacticErr.message}`);

    const { error: lineupErr } = await supabaseAdmin.from("lineups").upsert(
      {
        club_id: club.id,
        formation: t.formation,
        slots: data.slots as unknown as Json,
        bench: data.bench as unknown as Json,
        captain_id: data.captainId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "club_id" },
    );
    if (lineupErr) throw new Error(`Composition: ${lineupErr.message}`);

    return { ok: true };
  });
