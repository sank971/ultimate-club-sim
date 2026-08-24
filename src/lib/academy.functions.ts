// Fonctions RPC du centre de formation : liste des prospects du club géré,
// promotion en équipe première et libération.

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { promoteProspectToSenior, releaseProspectRecord } from "./academy.server";

export const getAcademy = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: club } = await context.supabase
      .from("clubs")
      .select("id, name, reputation, game_worlds(game_date)")
      .eq("manager_id", context.userId)
      .maybeSingle();
    if (!club) return null;

    const { data: prospects } = await context.supabase
      .from("academy_prospects")
      .select("*")
      .eq("club_id", club.id)
      .order("created_at", { ascending: false });

    const all = prospects ?? [];
    return {
      clubName: club.name,
      gameDate:
        (club.game_worlds as { game_date: string } | null)?.game_date ?? "2026-08-01",
      available: all
        .filter((p) => p.status === "available")
        .sort((a, b) => b.potential - a.potential),
      promoted: all.filter((p) => p.status === "promoted").slice(0, 8),
    };
  });

export const promoteProspect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => {
    const v = input as { prospectId?: string };
    if (!v.prospectId) throw new Error("prospectId requis");
    return { prospectId: v.prospectId };
  })
  .handler(async ({ data, context }) => {
    const { data: club } = await context.supabase
      .from("clubs")
      .select("id, name, game_worlds(game_date)")
      .eq("manager_id", context.userId)
      .maybeSingle();
    if (!club) throw new Error("Aucun club géré");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return promoteProspectToSenior(supabaseAdmin, {
      prospectId: data.prospectId,
      clubId: club.id,
      clubName: club.name,
      userId: context.userId,
      gameDate:
        (club.game_worlds as { game_date: string } | null)?.game_date ?? "2026-08-01",
    });
  });

export const releaseProspect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => {
    const v = input as { prospectId?: string };
    if (!v.prospectId) throw new Error("prospectId requis");
    return { prospectId: v.prospectId };
  })
  .handler(async ({ data, context }) => {
    const { data: club } = await context.supabase
      .from("clubs")
      .select("id")
      .eq("manager_id", context.userId)
      .maybeSingle();
    if (!club) throw new Error("Aucun club géré");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return releaseProspectRecord(supabaseAdmin, {
      prospectId: data.prospectId,
      clubId: club.id,
    });
  });
