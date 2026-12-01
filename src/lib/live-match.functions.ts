// Fonctions serveur du match en direct. Fichier mince : la logique vit dans
// live-match.server.ts.

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { FORMATION_NAMES, type TacticSettings } from "@/engine/positions";
import {
  advanceLiveMatch,
  getLiveMatch,
  startLiveMatch,
  type LiveAction,
} from "./live-match.server";

const TACTIC_VALUES: Record<string, readonly string[]> = {
  mentality: ["defensive", "balanced", "attacking"],
  pressing: ["low", "medium", "high"],
  tempo: ["slow", "normal", "fast"],
  width: ["narrow", "normal", "wide"],
  defensive_line: ["deep", "medium", "high"],
  build_up: ["short", "mixed", "long"],
  passing_style: ["short", "mixed", "direct"],
};

function parseTactic(input: unknown): Partial<TacticSettings> {
  if (!input || typeof input !== "object") throw new Error("Consignes invalides");
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (key === "formation") {
      if (typeof value !== "string" || !FORMATION_NAMES.includes(value)) {
        throw new Error("Formation inconnue");
      }
      out[key] = value;
    } else if (key === "counter_attack") {
      if (typeof value !== "boolean") throw new Error("Consigne invalide");
      out[key] = value;
    } else if (TACTIC_VALUES[key]) {
      if (typeof value !== "string" || !TACTIC_VALUES[key]!.includes(value)) {
        throw new Error("Consigne invalide");
      }
      out[key] = value;
    } else {
      throw new Error(`Consigne inconnue : ${key}`);
    }
  }
  return out as Partial<TacticSettings>;
}

function parseAction(input: unknown): LiveAction {
  const v = (input ?? {}) as Record<string, unknown>;
  const str = (key: string) => {
    const value = v[key];
    if (typeof value !== "string" || value.length === 0) throw new Error("Décision invalide");
    return value;
  };
  switch (v["kind"]) {
    case "substitution":
      return { kind: "substitution", outId: str("outId"), inId: str("inId") };
    case "swap":
      return { kind: "swap", playerA: str("playerA"), playerB: str("playerB") };
    case "mode":
      if (v["mode"] !== "auto" && v["mode"] !== "manual") throw new Error("Mode invalide");
      return { kind: "mode", mode: v["mode"] };
    case "tactic":
      return { kind: "tactic", tactic: parseTactic(v["tactic"]) };
    default:
      throw new Error("Décision inconnue");
  }
}

function parseFixtureId(input: unknown): string {
  const id = (input as { fixtureId?: unknown } | undefined)?.fixtureId;
  if (typeof id !== "string" || id.length === 0) throw new Error("Match requis");
  return id;
}

/** État du direct ; `fixtureId` choisit un match de la semaine (sinon le prochain). */
export const getLiveMatchState = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown): { fixtureId: string | null } => {
    const id = (input as { fixtureId?: unknown } | undefined)?.fixtureId;
    return { fixtureId: typeof id === "string" && id.length > 0 ? id : null };
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return getLiveMatch(supabaseAdmin, context.userId, data.fixtureId);
  });

export const startLiveMatchFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input): { fixtureId: string; mode: "auto" | "manual" } => {
    const mode = (input as { mode?: unknown }).mode;
    if (mode !== "auto" && mode !== "manual") throw new Error("Mode invalide");
    return { fixtureId: parseFixtureId(input), mode };
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return startLiveMatch(supabaseAdmin, context.userId, data);
  });

export const advanceLiveMatchFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => {
    const v = input as { ticks?: unknown; actions?: unknown };
    if (typeof v.ticks !== "number" || !Number.isFinite(v.ticks)) {
      throw new Error("Durée invalide");
    }
    const actions = Array.isArray(v.actions) ? v.actions.slice(0, 10).map(parseAction) : [];
    return { fixtureId: parseFixtureId(input), ticks: v.ticks, actions };
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return advanceLiveMatch(supabaseAdmin, context.userId, data);
  });
