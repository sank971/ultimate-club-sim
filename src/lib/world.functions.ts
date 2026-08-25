// Fonctions serveur liées au monde de jeu (création, choix de club, état).
// Fichier mince : toute la logique vit dans world.server.ts.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { generateWorld } from "./world.server";
import { calculateSquadRating } from "@/engine/team-rating";

export const createWorld = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ worldName: z.string().min(3).max(40) }).parse(input))
  .handler(async ({ data, context }) => {
    // Un seul club géré par utilisateur pour le MVP.
    const { data: existing } = await context.supabase
      .from("clubs")
      .select("id")
      .eq("manager_id", context.userId)
      .limit(1);
    if (existing && existing.length > 0) {
      throw new Error("Vous gérez déjà un club dans un monde existant.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return generateWorld(supabaseAdmin, context.userId, data.worldName);
  });

export const claimClub = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z
      .object({
        worldId: z.string().uuid(),
        clubId: z.string().uuid(),
        managerName: z.string().min(2).max(40),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: club } = await supabaseAdmin
      .from("clubs")
      .select("id, name, world_id, manager_id")
      .eq("id", data.clubId)
      .eq("world_id", data.worldId)
      .single();
    if (!club) throw new Error("Club introuvable.");
    if (club.manager_id) throw new Error("Ce club est déjà entraîné.");

    const { error } = await supabaseAdmin
      .from("clubs")
      .update({ manager_id: context.userId })
      .eq("id", data.clubId);
    if (error) throw new Error(error.message);

    await supabaseAdmin
      .from("profiles")
      .upsert({ id: context.userId, display_name: data.managerName });

    await supabaseAdmin.from("notifications").insert({
      user_id: context.userId,
      world_id: data.worldId,
      club_id: data.clubId,
      type: "welcome",
      title: `Bienvenue à ${club.name}`,
      body: "Le conseil d'administration vous souhaite la bienvenue. Bonne saison !",
    });

    return { clubId: club.id, worldId: club.world_id };
  });

export const getMyClub = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("clubs")
      .select("*, game_worlds(name, game_date, status, season_number)")
      .eq("manager_id", context.userId)
      .maybeSingle();
    if (!data) return null;

    const { data: players } = await context.supabase
      .from("players")
      .select("overall")
      .eq("club_id", data.id);

    return {
      ...data,
      squad_rating: calculateSquadRating((players ?? []).map((player) => player.overall)),
    };
  });
