// Écritures groupées sur la table players : une requête par lot au lieu
// d'une requête par joueur (une journée à deux divisions touche plusieurs
// centaines de joueurs).
//
// L'upsert n'envoie que l'identité du joueur (colonnes obligatoires, jamais
// modifiées par la simulation) et les champs demandés : le club, la valeur ou
// le niveau ne sont pas réécrits par erreur si une autre action les a changés
// entre-temps.

import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Tables, TablesInsert } from "@/integrations/supabase/types";

type Admin = typeof supabaseAdmin;
type PlayerRow = Tables<"players">;

const IDENTITY = [
  "id",
  "world_id",
  "first_name",
  "last_name",
  "birth_date",
  "primary_position",
] as const;

export type PlayerIdentity = Pick<PlayerRow, (typeof IDENTITY)[number]>;

export async function upsertPlayerFields<K extends keyof PlayerRow>(
  admin: Admin,
  rows: Array<PlayerIdentity & Pick<PlayerRow, K>>,
  fields: readonly K[],
): Promise<void> {
  const chunkSize = 300;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const payload = rows.slice(i, i + chunkSize).map((row) => {
      const out: Record<string, unknown> = {};
      for (const key of IDENTITY) out[key] = row[key];
      for (const key of fields) out[key as string] = row[key];
      return out as TablesInsert<"players">;
    });
    const { error } = await admin.from("players").upsert(payload, { onConflict: "id" });
    if (error) throw new Error(`Joueurs: ${error.message}`);
  }
}
