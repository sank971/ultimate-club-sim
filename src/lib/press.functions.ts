import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { answerPressInterview as savePressInterview, getPressRoom as loadPressRoom } from "./press.server";

export const getPressRoom = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return loadPressRoom(supabaseAdmin, context.userId);
  });

export const answerPressInterview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => {
    const value = input as { matchId?: string; phase?: string; choice?: string };
    const phase = value.phase;
    if (
      !value.matchId ||
      !value.choice ||
      (phase !== "pre_match" && phase !== "post_match")
    ) {
      throw new Error("matchId, phase et choice requis");
    }
    return {
      matchId: value.matchId,
      phase: phase as "pre_match" | "post_match",
      choice: value.choice,
    };
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return savePressInterview(supabaseAdmin, context.userId, data);
  });
