// Blessures côté serveur : lecture des indisponibilités du monde, risque des
// joueurs infiltrés, enregistrement des nouvelles blessures et traitements
// médicaux décidés par le manager.

import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { TablesInsert } from "@/integrations/supabase/types";
import {
  applyTreatment,
  availableTreatments,
  DEGREE_LABELS,
  formatInjuryType,
  INJECTION_RISK_MULTIPLIER,
  injectionFragileUntil,
  normalizeDegree,
  parseInjuryType,
  TREATMENTS,
  type DrawnInjury,
  type TreatmentId,
} from "@/engine/injuries";
import { hashSeed, mulberry32 } from "@/engine/rng";
import { fetchAllRows } from "./pagination.server";

type Admin = typeof supabaseAdmin;

export interface InjuryRow {
  id: string;
  player_id: string;
  type: string;
  severity: string;
  occurred_on: string;
  return_date: string;
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Blessures utiles du monde : en cours à `refDate`, ou guéries récemment
 * (une infiltration rend le joueur fragile au-delà de sa date de retour).
 */
export async function loadWorldInjuries(
  admin: Admin,
  worldId: string,
  refDate: string,
): Promise<InjuryRow[]> {
  const rows = await fetchAllRows((from, to) =>
    admin
      .from("player_injuries")
      .select(
        "id, player_id, type, severity, occurred_on, return_date, player:players!inner(world_id)",
      )
      .eq("player.world_id", worldId)
      .gte("return_date", addDays(refDate, -60))
      .order("id")
      .range(from, to),
  );
  return rows.map(({ player: _player, ...row }) => row);
}

/** Joueurs indisponibles pour un match joué à `matchDate` (retour le jour même possible). */
export function unavailableAt(injuries: InjuryRow[], matchDate: string): Set<string> {
  return new Set(injuries.filter((i) => i.return_date > matchDate).map((i) => i.player_id));
}

/** Multiplicateur de risque de blessure (joueurs infiltrés encore fragiles). */
export function injuryRiskAt(injuries: InjuryRow[], date: string): Map<string, number> {
  const risk = new Map<string, number>();
  for (const injury of injuries) {
    const fragileUntil = injectionFragileUntil(injury.occurred_on, injury.type);
    if (fragileUntil && fragileUntil >= date && injury.return_date <= date) {
      risk.set(injury.player_id, INJECTION_RISK_MULTIPLIER);
    }
  }
  return risk;
}

/** Libellé lisible de la durée d'indisponibilité. */
export function describeDuration(days: number): string {
  if (days < 7) return `${days} j`;
  if (days < 60) return `~${Math.round(days / 7)} sem.`;
  return `~${Math.round(days / 30)} mois`;
}

export function describeInjury(drawn: DrawnInjury): string {
  return `${drawn.kind.label} (${DEGREE_LABELS[drawn.kind.degree].toLowerCase()}, ${describeDuration(drawn.days)})`;
}

export function injuryInsertRow(
  playerId: string,
  drawn: DrawnInjury,
  occurredOn: string,
): TablesInsert<"player_injuries"> {
  return {
    player_id: playerId,
    type: drawn.kind.label,
    severity: drawn.kind.degree,
    occurred_on: occurredOn,
    return_date: addDays(occurredOn, drawn.days),
  };
}

// ---------------------------------------------------------------------------
// Traitements.
// ---------------------------------------------------------------------------

export interface TreatmentView {
  id: TreatmentId;
  label: string;
  description: string;
  cost: number;
}

export interface InjuryView {
  id: string;
  label: string;
  degree: string;
  degreeLabel: string;
  occurredOn: string;
  returnDate: string;
  treatment: string | null;
  options: TreatmentView[];
}

/** Blessure en cours d'un joueur, avec les traitements encore possibles. */
export function injuryView(injury: InjuryRow): InjuryView {
  const { label, treatment } = parseInjuryType(injury.type);
  const degree = normalizeDegree(injury.severity);
  return {
    id: injury.id,
    label,
    degree,
    degreeLabel: DEGREE_LABELS[degree],
    occurredOn: injury.occurred_on,
    returnDate: injury.return_date,
    treatment: treatment ? TREATMENTS[treatment].label : null,
    options: availableTreatments(injury.type, injury.severity).map(({ treatment: t, cost }) => ({
      id: t.id,
      label: t.label,
      description: t.description,
      cost,
    })),
  };
}

export interface TreatmentOutcome {
  message: string;
  returnDate: string;
  cost: number;
  complication: boolean;
}

export async function treatInjury(
  admin: Admin,
  userId: string,
  params: { injuryId: string; treatment: TreatmentId },
): Promise<TreatmentOutcome> {
  const { data: club } = await admin
    .from("clubs")
    .select("id, balance, world_id")
    .eq("manager_id", userId)
    .maybeSingle();
  if (!club) throw new Error("Aucun club géré");

  const { data: injury } = await admin
    .from("player_injuries")
    .select("id, player_id, type, severity, occurred_on, return_date")
    .eq("id", params.injuryId)
    .single();
  if (!injury) throw new Error("Blessure introuvable");
  const [{ data: player }, { data: world }] = await Promise.all([
    admin
      .from("players")
      .select("id, club_id, first_name, last_name")
      .eq("id", injury.player_id)
      .single(),
    admin.from("game_worlds").select("game_date").eq("id", club.world_id).single(),
  ]);
  if (!player || player.club_id !== club.id) {
    throw new Error("Ce joueur ne fait pas partie de votre effectif");
  }
  const today = world?.game_date ?? injury.occurred_on;
  if (injury.return_date <= today) throw new Error("Ce joueur est déjà rétabli");

  const option = availableTreatments(injury.type, injury.severity).find(
    (o) => o.treatment.id === params.treatment,
  );
  if (!option) throw new Error("Ce traitement n'est pas possible pour cette blessure");
  if (option.cost > club.balance) throw new Error("Trésorerie insuffisante pour ce traitement");

  const rng = mulberry32(hashSeed(`${injury.id}:${params.treatment}`));
  const result = applyTreatment(rng, params.treatment, today, injury.return_date);
  const { label } = parseInjuryType(injury.type);

  await admin
    .from("player_injuries")
    .update({
      type: formatInjuryType(label, params.treatment),
      return_date: result.returnDate,
    })
    .eq("id", injury.id);
  await admin
    .from("clubs")
    .update({ balance: club.balance - option.cost })
    .eq("id", club.id);
  await admin.from("club_finances").insert({
    club_id: club.id,
    season_id: null,
    category: "medical",
    amount: -option.cost,
    description: `${option.treatment.label} — ${player.first_name} ${player.last_name}`,
    occurred_on: today,
  });

  const name = `${player.first_name} ${player.last_name}`;
  const message =
    params.treatment === "injection"
      ? `${name} est infiltré et disponible immédiatement — attention au risque de rechute.`
      : result.complication
        ? `Complication pour ${name} : retour repoussé au ${result.returnDate}.`
        : `${option.treatment.label} pour ${name} : retour avancé au ${result.returnDate} (${result.daysSaved} j gagnés).`;
  return {
    message,
    returnDate: result.returnDate,
    cost: option.cost,
    complication: result.complication,
  };
}
