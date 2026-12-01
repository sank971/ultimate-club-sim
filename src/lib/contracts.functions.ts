// Fonctions serveur : négociation de contrat (prolongation ou recrue) et
// traitements médicaux. Fichier mince : la logique vit dans *.server.ts.

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isSquadRole, type ContractTerms } from "@/engine/contracts";
import { TREATMENTS, type TreatmentId } from "@/engine/injuries";
import { getContractDemands, proposeContract } from "./contracts.server";
import { treatInjury } from "./injuries.server";

function parseTarget(input: unknown): { playerId: string; offerId: string | null } {
  const v = input as { playerId?: unknown; offerId?: unknown };
  if (typeof v.playerId !== "string") throw new Error("playerId requis");
  return {
    playerId: v.playerId,
    offerId: typeof v.offerId === "string" && v.offerId.length > 0 ? v.offerId : null,
  };
}

/** Exigences du joueur avant négociation. */
export const getContractNegotiation = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(parseTarget)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return getContractDemands(supabaseAdmin, context.userId, data);
  });

/** Proposition de contrat : le joueur accepte, demande plus ou refuse. */
export const submitContractProposal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => {
    const target = parseTarget(input);
    const t = (input as { terms?: Partial<ContractTerms> }).terms;
    if (
      !t ||
      typeof t.weeklyWage !== "number" ||
      typeof t.years !== "number" ||
      typeof t.role !== "string" ||
      !isSquadRole(t.role)
    ) {
      throw new Error("Proposition de contrat invalide");
    }
    return {
      ...target,
      terms: {
        weeklyWage: t.weeklyWage,
        years: t.years,
        role: t.role,
        signingBonus: typeof t.signingBonus === "number" ? t.signingBonus : 0,
      } satisfies ContractTerms,
    };
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return proposeContract(supabaseAdmin, context.userId, data);
  });

/** Traitement médical d'un joueur blessé du club géré. */
export const applyInjuryTreatment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => {
    const v = input as { injuryId?: unknown; treatment?: unknown };
    if (typeof v.injuryId !== "string") throw new Error("injuryId requis");
    if (typeof v.treatment !== "string" || !(v.treatment in TREATMENTS)) {
      throw new Error("Traitement inconnu");
    }
    return { injuryId: v.injuryId, treatment: v.treatment as TreatmentId };
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return treatInjury(supabaseAdmin, context.userId, data);
  });
