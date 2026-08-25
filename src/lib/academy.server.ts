// Centre de formation : détection hebdomadaire de jeunes prospects,
// croissance naturelle et promotion vers l'équipe première.

import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  generatePlayer,
  computeOverall,
  computeMarketValue,
} from "@/engine/player-generator";
import type { PositionCode } from "@/engine/positions";
import {
  clampStat,
  gaussian,
  hashSeed,
  mulberry32,
  pick,
  randInt,
  type RNG,
} from "@/engine/rng";

type Admin = typeof supabaseAdmin;

const MAX_AVAILABLE = 6;
const INTAKE_CHANCE = 0.55;
const GROWTH_CHANCE = 0.4;

const PROSPECT_POSITIONS: readonly PositionCode[] = [
  "GK",
  "RB",
  "CB",
  "LB",
  "DM",
  "CM",
  "AM",
  "RW",
  "LW",
  "ST",
];

function birthDateForAge(rng: RNG, age: number, refDate: string): string {
  const ref = new Date(`${refDate}T00:00:00Z`);
  const year = ref.getUTCFullYear() - age;
  const month = String(1 + Math.floor(rng() * 12)).padStart(2, "0");
  const day = String(1 + Math.floor(rng() * 28)).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addYears(date: string, years: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d.toISOString().slice(0, 10);
}

function ageAt(birthDate: string, refDate: string): number {
  const birth = new Date(`${birthDate}T00:00:00Z`);
  const ref = new Date(`${refDate}T00:00:00Z`);
  let age = ref.getUTCFullYear() - birth.getUTCFullYear();
  const beforeBirthday =
    ref.getUTCMonth() < birth.getUTCMonth() ||
    (ref.getUTCMonth() === birth.getUTCMonth() && ref.getUTCDate() < birth.getUTCDate());
  return beforeBirthday ? age - 1 : age;
}

/**
 * Semaine de centre de formation pour le club géré : chance de détecter un
 * nouveau prospect (15-17 ans) et croissance naturelle des prospects
 * existants vers leur potentiel. Retourne les noms des nouveaux arrivants.
 */
export async function processAcademyWeekly(
  admin: Admin,
  params: {
    worldId: string;
    clubId: string;
    clubReputation: number;
    gameDate: string;
    rng: RNG;
  },
): Promise<string[]> {
  const { worldId, clubId, clubReputation, gameDate, rng } = params;
  const { data: rows } = await admin
    .from("academy_prospects")
    .select("*")
    .eq("club_id", clubId)
    .eq("status", "available");
  const available = rows ?? [];
  const newcomers: string[] = [];

  if (available.length < MAX_AVAILABLE && rng() < INTAKE_CHANCE) {
    const position = pick(rng, PROSPECT_POSITIONS);
    // La réputation du club influence le niveau brut des jeunes détectés.
    const quality = clampStat(40 + clubReputation * 0.15 + gaussian(rng) * 4);
    const gen = generatePlayer(rng, position, quality, gameDate);
    const age = randInt(rng, 15, 17);
    let potential = clampStat(gen.overall + randInt(rng, 8, 22));
    if (rng() < 0.08) potential = clampStat(Math.max(potential + 10, 70)); // pépite rare
    const { error } = await admin.from("academy_prospects").insert({
      world_id: worldId,
      club_id: clubId,
      first_name: gen.first_name,
      last_name: gen.last_name,
      birth_date: birthDateForAge(rng, age, gameDate),
      nationality: gen.nationality,
      primary_position: position,
      overall: gen.overall,
      potential,
    });
    if (!error) newcomers.push(`${gen.first_name} ${gen.last_name}`);
  }

  // Croissance naturelle : +1 de général possible chaque semaine jusqu'à 19 ans.
  for (const p of available) {
    if (p.overall >= p.potential) continue;
    if (ageAt(p.birth_date, gameDate) > 19) continue;
    if (rng() < GROWTH_CHANCE) {
      await admin
        .from("academy_prospects")
        .update({ overall: Math.min(p.potential, p.overall + 1) })
        .eq("id", p.id);
    }
  }

  return newcomers;
}

/**
 * Promeut un prospect en équipe première : crée le joueur complet (attributs
 * régénérés autour de son général, potentiel conservé), un contrat jeune de
 * 3 ans, puis marque le prospect comme promu.
 */
export async function promoteProspectToSenior(
  admin: Admin,
  params: {
    prospectId: string;
    clubId: string;
    clubName: string;
    userId: string;
    gameDate: string;
  },
): Promise<{ playerId: string; name: string }> {
  const { prospectId, clubId, clubName, userId, gameDate } = params;
  const { data: prospect } = await admin
    .from("academy_prospects")
    .select("*")
    .eq("id", prospectId)
    .eq("club_id", clubId)
    .maybeSingle();
  if (!prospect || prospect.status !== "available") {
    throw new Error("Prospect introuvable ou déjà traité.");
  }

  const rng = mulberry32(hashSeed(`promote:${prospect.id}`));
  const position = prospect.primary_position as PositionCode;
  const gen = generatePlayer(rng, position, prospect.overall, gameDate);
  const overall = computeOverall(position, gen.attributes);
  const age = ageAt(prospect.birth_date, gameDate);
  const marketValue = computeMarketValue(overall, age, prospect.potential);

  const { data: player, error } = await admin
    .from("players")
    .insert({
      world_id: prospect.world_id,
      club_id: clubId,
      first_name: prospect.first_name,
      last_name: prospect.last_name,
      birth_date: prospect.birth_date,
      nationality: prospect.nationality,
      height_cm: gen.height_cm,
      weight_kg: gen.weight_kg,
      preferred_foot: gen.preferred_foot,
      primary_position: position,
      secondary_positions: gen.secondary_positions,
      overall,
      morale: 70,
      condition: 95,
      fatigue: 0,
      form: 50,
      // Un jeune promu du centre est encore inconnu du public.
      popularity: 12,
      market_value: marketValue,
    })
    .select("id")
    .single();
  if (error || !player) throw new Error(`Promotion: ${error?.message ?? "échec"}`);

  await admin
    .from("player_attributes")
    .insert({ player_id: player.id, ...gen.attributes });
  await admin.from("player_hidden_attributes").insert({
    player_id: player.id,
    ...gen.hidden,
    potential: prospect.potential,
  });

  const weeklyWage = Math.round((800 + overall * 55) / 100) * 100;
  await admin.from("player_contracts").insert({
    player_id: player.id,
    club_id: clubId,
    weekly_wage: weeklyWage,
    start_date: gameDate,
    end_date: addYears(gameDate, 3),
    squad_status: "reserve",
  });

  await admin
    .from("academy_prospects")
    .update({ status: "promoted", promoted_player_id: player.id, promoted_on: gameDate })
    .eq("id", prospect.id);

  const name = `${prospect.first_name} ${prospect.last_name}`;
  await admin.from("news").insert({
    world_id: prospect.world_id,
    type: "academy",
    title: `${name} signe professionnel à ${clubName}`,
    body: `Produit du centre de formation, ${name} (${position}, ${age} ans) intègre l'effectif professionnel avec un potentiel estimé à ${prospect.potential}.`,
    data: { prospectId: prospect.id, playerId: player.id },
  });
  await admin.from("notifications").insert({
    user_id: userId,
    world_id: prospect.world_id,
    club_id: clubId,
    type: "academy",
    title: `${name} rejoint votre effectif`,
    body: `Contrat de 3 ans · ${new Intl.NumberFormat("fr-FR").format(weeklyWage)} €/sem.`,
  });

  return { playerId: player.id, name };
}

/** Libère un prospect du centre de formation (définitif). */
export async function releaseProspectRecord(
  admin: Admin,
  params: { prospectId: string; clubId: string },
): Promise<{ name: string }> {
  const { prospectId, clubId } = params;
  const { data: prospect } = await admin
    .from("academy_prospects")
    .select("id, first_name, last_name, status")
    .eq("id", prospectId)
    .eq("club_id", clubId)
    .maybeSingle();
  if (!prospect || prospect.status !== "available") {
    throw new Error("Prospect introuvable ou déjà traité.");
  }
  await admin
    .from("academy_prospects")
    .update({ status: "released" })
    .eq("id", prospect.id);
  return { name: `${prospect.first_name} ${prospect.last_name}` };
}
