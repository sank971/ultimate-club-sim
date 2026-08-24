// Passage à la saison suivante : bilan (champion, primes, objectifs du
// conseil), renouvellement des contrats expirés, remise en forme des joueurs,
// puis création de la nouvelle saison (calendrier, classement, budgets).

import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import { mulberry32, hashSeed } from "@/engine/rng";
import { generateRoundRobin } from "@/engine/schedule";
import { cupWinnerId, CUP_NAME } from "./cup.server";
import { CONTINENTAL_NAME } from "./continental.server";
import { computeSeasonAwards, AWARD_LABELS, type SeasonAwardResult } from "./awards.server";

type Admin = typeof supabaseAdmin;

export interface RolloverSummary {
  kind: "rollover";
  previousLabel: string;
  newLabel: string;
  newSeasonNumber: number;
  newGameDate: string;
  championName: string;
  cupWinnerName: string | null;
  continentalWinnerName: string | null;
  awards: SeasonAwardResult[];
  userRank: number;
  userPrize: number;
  objectiveMet: boolean;
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "2026/27" -> { label: "2027/28", start: "2027-08-01" } */
function nextSeasonLabel(label: string): { label: string; start: string } {
  const startYear = Number(label.slice(0, 4)) + 1;
  return {
    label: `${startYear}/${String((startYear + 1) % 100).padStart(2, "0")}`,
    start: `${startYear}-08-01`,
  };
}

function objectiveMetFor(objective: string, rank: number): boolean {
  if (objective === "title") return rank === 1;
  if (objective === "top_half") return rank <= 8;
  return rank <= 13; // avoid_relegation : ne pas finir dans les 3 derniers
}

export async function rolloverSeason(
  admin: Admin,
  userId: string,
): Promise<RolloverSummary> {
  // 1. Contexte : club géré, monde, saison de championnat terminée.
  const { data: userClub } = await admin
    .from("clubs")
    .select("id, name, board_objective, world_id")
    .eq("manager_id", userId)
    .maybeSingle();
  if (!userClub) throw new Error("Aucun club géré.");

  const { data: world } = await admin
    .from("game_worlds")
    .select("id, game_date, season_number")
    .eq("id", userClub.world_id)
    .single();
  if (!world) throw new Error("Monde introuvable.");

  const { data: leagueSeasons } = await admin
    .from("seasons")
    .select("id, label, competition:competitions!inner(id, type)")
    .eq("world_id", world.id)
    .eq("status", "in_progress")
    .eq("competition.type", "league");
  const leagueSeason = leagueSeasons?.[0];
  if (!leagueSeason) throw new Error("Aucune saison en cours.");

  const { count: remaining } = await admin
    .from("matches")
    .select("id", { count: "exact", head: true })
    .eq("season_id", leagueSeason.id)
    .eq("status", "scheduled");
  if ((remaining ?? 0) > 0) throw new Error("La saison n'est pas terminée.");

  const leagueCompetitionId = (leagueSeason.competition as { id: string }).id;
  const { label: newLabel, start: newStart } = nextSeasonLabel(leagueSeason.label);
  const newSeasonNumber = world.season_number + 1;

  // 2. Classement final + primes de classement pour tous les clubs.
  const [{ data: standings }, { data: clubs }] = await Promise.all([
    admin
      .from("standings")
      .select("club_id, points, goals_for, goals_against, club:clubs!standings_club_id_fkey(name)")
      .eq("season_id", leagueSeason.id)
      .order("points", { ascending: false })
      .order("goals_for", { ascending: false }),
    admin
      .from("clubs")
      .select("id, name, balance, supporters, reputation, board_objective, transfer_budget")
      .eq("world_id", world.id),
  ]);
  if (!standings || standings.length === 0) throw new Error("Classement introuvable.");

  const clubById = new Map((clubs ?? []).map((c) => [c.id, c]));
  const rankByClub = new Map(standings.map((s, i) => [s.club_id, i + 1]));
  const championName =
    (standings[0]!.club as { name: string } | null)?.name ?? "Inconnu";

  const financeRows: {
    club_id: string;
    season_id: string;
    category: string;
    amount: number;
    description: string;
    occurred_on: string;
  }[] = [];

  for (const club of clubs ?? []) {
    const rank = rankByClub.get(club.id) ?? 16;
    const prize = 2_000_000 + (16 - rank) * 500_000;
    const sponsor = club.reputation * 80_000;
    const met = objectiveMetFor(club.board_objective, rank);
    const supporters = Math.max(
      1000,
      Math.round(club.supporters * (met ? 1.05 : 0.95)),
    );
    await admin
      .from("clubs")
      .update({
        balance: club.balance + prize + sponsor,
        transfer_budget: club.transfer_budget + club.reputation * 40_000,
        supporters,
      })
      .eq("id", club.id);
    financeRows.push(
      {
        club_id: club.id,
        season_id: leagueSeason.id,
        category: "prize",
        amount: prize,
        description: `Prime de classement — ${rank}e de ${leagueSeason.label}`,
        occurred_on: world.game_date,
      },
      {
        club_id: club.id,
        season_id: leagueSeason.id,
        category: "sponsor",
        amount: sponsor,
        description: `Contrat sponsor — saison ${newLabel}`,
        occurred_on: world.game_date,
      },
    );
  }

  // 3. Vainqueur de la coupe (si la finale a été jouée).
  let cupWinnerName: string | null = null;
  const { data: cupComp } = await admin
    .from("competitions")
    .select("id")
    .eq("world_id", world.id)
    .eq("type", "cup")
    .maybeSingle();
  let cupSeasonId: string | null = null;
  if (cupComp) {
    const { data: cupSeason } = await admin
      .from("seasons")
      .select("id")
      .eq("competition_id", cupComp.id)
      .eq("label", leagueSeason.label)
      .maybeSingle();
    cupSeasonId = cupSeason?.id ?? null;
    if (cupSeasonId) {
      const { data: finalMatch } = await admin
        .from("matches")
        .select("home_club_id, away_club_id, home_score, away_score, stats")
        .eq("season_id", cupSeasonId)
        .eq("matchday", 4)
        .eq("status", "played")
        .maybeSingle();
      const winnerId = finalMatch ? cupWinnerId(finalMatch) : null;
      if (winnerId) {
        cupWinnerName = clubById.get(winnerId)?.name ?? null;
        const winner = clubById.get(winnerId);
        if (winner) {
          await admin
            .from("clubs")
            .update({ balance: winner.balance + 3_000_000 })
            .eq("id", winnerId);
          financeRows.push({
            club_id: winnerId,
            season_id: cupSeasonId,
            category: "prize",
            amount: 3_000_000,
            description: `Victoire en ${CUP_NAME}`,
            occurred_on: world.game_date,
          });
        }
      }
    }
  }

  // 3b. Vainqueur de la coupe continentale (finale = tour 5).
  let continentalWinnerName: string | null = null;
  const { data: contComp } = await admin
    .from("competitions")
    .select("id")
    .eq("world_id", world.id)
    .eq("type", "continental")
    .maybeSingle();
  let continentalSeasonId: string | null = null;
  if (contComp) {
    const { data: contSeason } = await admin
      .from("seasons")
      .select("id")
      .eq("competition_id", contComp.id)
      .eq("label", leagueSeason.label)
      .maybeSingle();
    continentalSeasonId = contSeason?.id ?? null;
    if (continentalSeasonId) {
      const { data: finalMatch } = await admin
        .from("matches")
        .select("home_club_id, away_club_id, home_score, away_score, stats")
        .eq("season_id", continentalSeasonId)
        .eq("matchday", 5)
        .eq("status", "played")
        .maybeSingle();
      const winnerId = finalMatch ? cupWinnerId(finalMatch) : null;
      if (winnerId) {
        continentalWinnerName = clubById.get(winnerId)?.name ?? null;
        const winner = clubById.get(winnerId);
        if (winner) {
          await admin
            .from("clubs")
            .update({ balance: winner.balance + 5_000_000 })
            .eq("id", winnerId);
          financeRows.push({
            club_id: winnerId,
            season_id: continentalSeasonId,
            category: "prize",
            amount: 5_000_000,
            description: `Victoire en ${CONTINENTAL_NAME}`,
            occurred_on: world.game_date,
          });
        }
      }
    }
  }

  if (financeRows.length > 0) {
    const { error } = await admin.from("club_finances").insert(financeRows);
    if (error) throw new Error(`Finances de fin de saison: ${error.message}`);
  }

  // 3c. Récompenses individuelles de la saison écoulée.
  const awards = await computeSeasonAwards(admin, {
    worldId: world.id,
    leagueSeasonId: leagueSeason.id,
    leagueLabel: leagueSeason.label,
    seasonEndDate: world.game_date,
  });
  for (const award of awards) {
    const value =
      award.category === "top_scorer"
        ? `${award.statValue} buts`
        : award.category === "top_assists"
          ? `${award.statValue} passes`
          : `${(award.statValue / 100).toFixed(2).replace(".", ",")} de moyenne`;
    await admin.from("news").insert({
      world_id: world.id,
      season_id: leagueSeason.id,
      type: "award",
      title: `${AWARD_LABELS[award.category] ?? award.category} : ${award.playerName}`,
      body: `${award.playerName} (${award.clubName}) remporte le trophée « ${AWARD_LABELS[award.category] ?? award.category} » de la saison ${leagueSeason.label} avec ${value}.`,
      data: {
        category: award.category,
        playerId: award.playerId,
        clubId: award.clubId,
        statValue: award.statValue,
      } as unknown as Json,
    });
  }

  // 4. Clôture des saisons écoulées + expiration des offres en attente.
  await admin.from("seasons").update({ status: "completed" }).eq("id", leagueSeason.id);
  if (cupSeasonId) {
    await admin.from("seasons").update({ status: "completed" }).eq("id", cupSeasonId);
  }
  if (continentalSeasonId) {
    await admin
      .from("seasons")
      .update({ status: "completed" })
      .eq("id", continentalSeasonId);
  }
  await admin
    .from("transfer_offers")
    .update({ status: "rejected", responded_at: new Date().toISOString() })
    .eq("world_id", world.id)
    .eq("status", "pending");

  // 5. Joueurs : remise en forme + renouvellement des contrats expirés.
  await admin
    .from("players")
    .update({ condition: 100, fatigue: 0 })
    .eq("world_id", world.id);

  const { data: expiring } = await admin
    .from("player_contracts")
    .select("id, weekly_wage")
    .lt("end_date", newStart)
    .in("club_id", (clubs ?? []).map((c) => c.id));
  const renewYear = Number(newStart.slice(0, 4)) + 2;
  for (const contract of expiring ?? []) {
    await admin
      .from("player_contracts")
      .update({
        end_date: `${renewYear}-06-30`,
        weekly_wage: Math.round(contract.weekly_wage * 1.08),
      })
      .eq("id", contract.id);
  }

  // 6. Nouvelle saison de championnat.
  await admin
    .from("game_worlds")
    .update({ season_number: newSeasonNumber, game_date: newStart })
    .eq("id", world.id);

  const { data: newSeason, error: seasonErr } = await admin
    .from("seasons")
    .insert({
      world_id: world.id,
      competition_id: leagueCompetitionId,
      label: newLabel,
      status: "in_progress",
      current_matchday: 0,
      started_on: newStart,
    })
    .select("id")
    .single();
  if (seasonErr || !newSeason) throw new Error(`Nouvelle saison: ${seasonErr?.message}`);

  const clubIds = (clubs ?? []).map((c) => c.id);
  await admin.from("standings").insert(clubIds.map((id) => ({ season_id: newSeason.id, club_id: id })));

  const fixtures = generateRoundRobin(
    mulberry32(hashSeed(`${world.id}:season:${newSeasonNumber}`)),
    clubIds.length,
  );
  const matchRows = fixtures.map((f) => ({
    world_id: world.id,
    season_id: newSeason.id,
    competition_id: leagueCompetitionId,
    matchday: f.matchday,
    home_club_id: clubIds[f.homeIndex]!,
    away_club_id: clubIds[f.awayIndex]!,
    scheduled_date: addDays(newStart, 7 + (f.matchday - 1) * 7),
    status: "scheduled",
  }));
  for (let i = 0; i < matchRows.length; i += 200) {
    const { error } = await admin.from("matches").insert(matchRows.slice(i, i + 200));
    if (error) throw new Error(`Calendrier: ${error.message}`);
  }

  // 7. News + notification de bilan.
  const userRank = rankByClub.get(userClub.id) ?? 16;
  const userPrize = 2_000_000 + (16 - userRank) * 500_000;
  const objectiveMet = objectiveMetFor(userClub.board_objective, userRank);

  await admin.from("news").insert({
    world_id: world.id,
    season_id: leagueSeason.id,
    type: "season_end",
    title: `${championName} champion de ${leagueSeason.label} !`,
    body:
      `La saison ${leagueSeason.label} s'achève. ${championName} remporte le titre.` +
      (cupWinnerName ? ` ${cupWinnerName} soulève la ${CUP_NAME}.` : "") +
      (continentalWinnerName
        ? ` ${continentalWinnerName} triomphe en ${CONTINENTAL_NAME}.`
        : "") +
      ` Rendez-vous le 1er août pour la saison ${newLabel}.`,
    data: {
      label: leagueSeason.label,
      champion: championName,
      cupWinner: cupWinnerName,
      continentalWinner: continentalWinnerName,
      finalStandings: standings.map((s, i) => ({
        rank: i + 1,
        clubId: s.club_id,
        points: s.points,
      })),
    } as unknown as Json,
  });

  await admin.from("notifications").insert({
    user_id: userId,
    world_id: world.id,
    club_id: userClub.id,
    type: "season_end",
    title: `Bilan de saison : ${userRank}e — objectif ${objectiveMet ? "atteint" : "manqué"}`,
    body: `Prime de classement : ${userPrize.toLocaleString("fr-FR")} €. La saison ${newLabel} démarre le 1er août.`,
  });

  const userAwards = awards.filter((a) => a.clubId === userClub.id);
  for (const award of userAwards) {
    await admin.from("notifications").insert({
      user_id: userId,
      world_id: world.id,
      club_id: userClub.id,
      type: "award",
      title: `${award.playerName} remporte le trophée « ${AWARD_LABELS[award.category] ?? award.category} » !`,
      body: `Récompense individuelle de la saison ${leagueSeason.label}.`,
    });
  }

  return {
    kind: "rollover",
    previousLabel: leagueSeason.label,
    newLabel,
    newSeasonNumber,
    newGameDate: newStart,
    championName,
    cupWinnerName,
    continentalWinnerName,
    awards,
    userRank,
    userPrize,
    objectiveMet,
  };
}
