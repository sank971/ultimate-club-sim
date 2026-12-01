// Passage à la saison suivante : bilan de chaque division (champion, primes,
// objectifs du conseil), coupes, récompenses, évolution des joueurs, fins de
// contrat, montées et descentes entre l'Élite et le National, réputation,
// objectifs et budgets, puis création des nouvelles saisons. Un monde créé
// avec une seule division reçoit ici sa deuxième division.

import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import { mulberry32, hashSeed } from "@/engine/rng";
import { cupWinnerId, cupSeasonRounds, CUP_NAME } from "./cup.server";
import { CONTINENTAL_NAME } from "./continental.server";
import { computeSeasonAwards, AWARD_LABELS, type SeasonAwardResult } from "./awards.server";
import { processSeasonDevelopment, type SeasonDevelopmentSummary } from "./development.server";
import {
  listExpiringContracts,
  processContractExpiries,
  type ContractExpirySummary,
} from "./contracts.server";
import {
  CLUBS_PER_DIVISION,
  DIVISIONS,
  OBJECTIVE_LABELS,
  PROMOTION_SPOTS,
  createDivisionClubs,
  createLeagueSeason,
  loadLeagueSeasons,
  objectiveFor,
  objectiveMet,
} from "./divisions.server";

type Admin = typeof supabaseAdmin;

export interface DivisionOutcome {
  name: string;
  level: number;
  champion: string;
  promoted: string[];
  relegated: string[];
}

export interface RolloverSummary {
  kind: "rollover";
  previousLabel: string;
  newLabel: string;
  newSeasonNumber: number;
  newGameDate: string;
  /** Champion de l'Élite. */
  championName: string;
  cupWinnerName: string | null;
  continentalWinnerName: string | null;
  awards: SeasonAwardResult[];
  /** Rang du club géré dans sa division. */
  userRank: number;
  userPrize: number;
  objectiveMet: boolean;
  userDivision: string;
  userMovement: "promoted" | "relegated" | null;
  divisions: DivisionOutcome[];
  development: SeasonDevelopmentSummary;
  contracts: ContractExpirySummary;
  newObjective: string;
  secondDivisionCreated: boolean;
}

/** "2026/27" -> { label: "2027/28", start: "2027-08-01" } */
function nextSeasonLabel(label: string): { label: string; start: string } {
  const startYear = Number(label.slice(0, 4)) + 1;
  return {
    label: `${startYear}/${String((startYear + 1) % 100).padStart(2, "0")}`,
    start: `${startYear}-08-01`,
  };
}

/** Prime de classement selon la division et le rang. */
function leaguePrize(level: number, rank: number): number {
  return level <= 1 ? 2_000_000 + (16 - rank) * 500_000 : 600_000 + (16 - rank) * 150_000;
}

interface FinanceRow {
  club_id: string;
  season_id: string;
  category: string;
  amount: number;
  description: string;
  occurred_on: string;
}

export async function rolloverSeason(admin: Admin, userId: string): Promise<RolloverSummary> {
  // 1. Contexte : club géré, monde, saisons de championnat terminées.
  const { data: userClub } = await admin
    .from("clubs")
    .select("id, name, board_objective, world_id, competition_id")
    .eq("manager_id", userId)
    .maybeSingle();
  if (!userClub) throw new Error("Aucun club géré.");

  const { data: world } = await admin
    .from("game_worlds")
    .select("id, game_date, season_number")
    .eq("id", userClub.world_id)
    .single();
  if (!world) throw new Error("Monde introuvable.");

  const leagueSeasons = await loadLeagueSeasons(admin, world.id, { status: "in_progress" });
  if (leagueSeasons.length === 0) throw new Error("Aucune saison en cours.");
  const { count: remaining } = await admin
    .from("matches")
    .select("id", { count: "exact", head: true })
    .in(
      "season_id",
      leagueSeasons.map((s) => s.seasonId),
    )
    .eq("status", "scheduled");
  if ((remaining ?? 0) > 0) throw new Error("La saison n'est pas terminée.");

  const previousLabel = leagueSeasons[0]!.label;
  const { label: newLabel, start: newStart } = nextSeasonLabel(previousLabel);
  const newSeasonNumber = world.season_number + 1;
  const elite = leagueSeasons.find((s) => s.level === 1) ?? leagueSeasons[0]!;
  const national = leagueSeasons.find((s) => s.level === 2) ?? null;

  // 2. Classements finaux (points, différence de buts, buts marqués).
  const rankByClub = new Map<string, number>();
  const levelByClub = new Map<string, number>();
  const seasonByClub = new Map<string, string>();
  const rankedBySeason = new Map<string, string[]>();
  for (const season of leagueSeasons) {
    const { data: rows } = await admin
      .from("standings")
      .select("club_id, points, goals_for, goals_against")
      .eq("season_id", season.seasonId);
    const ranked = [...(rows ?? [])]
      .sort(
        (a, b) =>
          b.points - a.points ||
          b.goals_for - b.goals_against - (a.goals_for - a.goals_against) ||
          b.goals_for - a.goals_for,
      )
      .map((r) => r.club_id);
    rankedBySeason.set(season.seasonId, ranked);
    ranked.forEach((clubId, i) => {
      rankByClub.set(clubId, i + 1);
      levelByClub.set(clubId, season.level);
      seasonByClub.set(clubId, season.seasonId);
    });
  }

  const { data: clubs } = await admin
    .from("clubs")
    .select(
      "id, name, balance, supporters, reputation, board_objective, transfer_budget, competition_id, manager_id",
    )
    .eq("world_id", world.id);
  const clubById = new Map((clubs ?? []).map((c) => [c.id, { ...c }]));
  const nameOf = (id: string | undefined) => (id ? (clubById.get(id)?.name ?? "?") : "?");
  const championName = nameOf(rankedBySeason.get(elite.seasonId)?.[0]);

  // 3. Primes de classement, sponsor, supporters et budget selon l'objectif.
  const financeRows: FinanceRow[] = [];
  const metByClub = new Map<string, boolean>();
  for (const club of clubById.values()) {
    const rank = rankByClub.get(club.id) ?? CLUBS_PER_DIVISION;
    const level = levelByClub.get(club.id) ?? 1;
    const seasonId = seasonByClub.get(club.id) ?? elite.seasonId;
    const prize = leaguePrize(level, rank);
    const sponsor = club.reputation * 80_000;
    const met = objectiveMet(club.board_objective, rank);
    metByClub.set(club.id, met);
    club.balance += prize + sponsor;
    club.transfer_budget += Math.round(club.reputation * 40_000 * (met ? 1.25 : 0.75));
    club.supporters = Math.max(1000, Math.round(club.supporters * (met ? 1.05 : 0.95)));
    const division = leagueSeasons.find((s) => s.seasonId === seasonId)?.name ?? "championnat";
    financeRows.push(
      {
        club_id: club.id,
        season_id: seasonId,
        category: "prize",
        amount: prize,
        description: `Prime de classement — ${rank}e de ${division} ${previousLabel}`,
        occurred_on: world.game_date,
      },
      {
        club_id: club.id,
        season_id: seasonId,
        category: "sponsor",
        amount: sponsor,
        description: `Contrat sponsor — saison ${newLabel}`,
        occurred_on: world.game_date,
      },
    );
  }

  // 4. Coupes : vainqueurs et primes.
  const findCupFinal = async (type: "cup" | "continental") => {
    const { data: comp } = await admin
      .from("competitions")
      .select("id")
      .eq("world_id", world.id)
      .eq("type", type)
      .maybeSingle();
    if (!comp) return { seasonId: null, winnerId: null };
    const { data: cupSeason } = await admin
      .from("seasons")
      .select("id")
      .eq("competition_id", comp.id)
      .eq("label", previousLabel)
      .maybeSingle();
    if (!cupSeason) return { seasonId: null, winnerId: null };
    const finalRound = type === "cup" ? await cupSeasonRounds(admin, cupSeason.id, world.id) : 5;
    const { data: finalMatch } = await admin
      .from("matches")
      .select("home_club_id, away_club_id, home_score, away_score, stats")
      .eq("season_id", cupSeason.id)
      .eq("matchday", finalRound)
      .eq("status", "played")
      .maybeSingle();
    return { seasonId: cupSeason.id, winnerId: finalMatch ? cupWinnerId(finalMatch) : null };
  };
  const cup = await findCupFinal("cup");
  const continental = await findCupFinal("continental");
  for (const [result, prize, label] of [
    [cup, 3_000_000, CUP_NAME],
    [continental, 5_000_000, CONTINENTAL_NAME],
  ] as const) {
    const winner = result.winnerId ? clubById.get(result.winnerId) : undefined;
    if (!winner || !result.seasonId) continue;
    winner.balance += prize;
    financeRows.push({
      club_id: winner.id,
      season_id: result.seasonId,
      category: "prize",
      amount: prize,
      description: `Victoire en ${label}`,
      occurred_on: world.game_date,
    });
  }
  const cupWinnerName = cup.winnerId ? nameOf(cup.winnerId) : null;
  const continentalWinnerName = continental.winnerId ? nameOf(continental.winnerId) : null;

  if (financeRows.length > 0) {
    const { error } = await admin.from("club_finances").insert(financeRows);
    if (error) throw new Error(`Finances de fin de saison: ${error.message}`);
  }

  // 5. Récompenses individuelles (Élite).
  const awards = await computeSeasonAwards(admin, {
    worldId: world.id,
    leagueSeasonId: elite.seasonId,
    leagueLabel: previousLabel,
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
      season_id: elite.seasonId,
      type: "award",
      title: `${AWARD_LABELS[award.category] ?? award.category} : ${award.playerName}`,
      body: `${award.playerName} (${award.clubName}) remporte le trophée « ${AWARD_LABELS[award.category] ?? award.category} » de la saison ${previousLabel} avec ${value}.`,
      data: {
        category: award.category,
        playerId: award.playerId,
        clubId: award.clubId,
        statValue: award.statValue,
      } as unknown as Json,
    });
  }

  // 6. Clôture des saisons écoulées et des négociations en cours.
  const closedSeasonIds = [
    ...leagueSeasons.map((s) => s.seasonId),
    ...[cup.seasonId, continental.seasonId].filter((id): id is string => !!id),
  ];
  await admin.from("seasons").update({ status: "completed" }).in("id", closedSeasonIds);
  await admin
    .from("transfer_offers")
    .update({ status: "rejected", responded_at: new Date().toISOString() })
    .eq("world_id", world.id)
    .in("status", ["pending", "countered", "agreed"]);

  // 7. Évolution de tous les joueurs, retraites et jeunes recrues (avant les
  // fins de contrat : les retraités n'en ont plus).
  const development = await processSeasonDevelopment(admin, {
    worldId: world.id,
    leagueSeasonIds: leagueSeasons.map((s) => s.seasonId),
    seasonEndDate: world.game_date,
    newSeasonStart: newStart,
    userClubId: userClub.id,
    rng: mulberry32(hashSeed(`${world.id}:development:${newSeasonNumber}`)),
  });

  // 8. Contrats arrivés à échéance : départs libres du club géré,
  // prolongations côté IA.
  const contracts = await processContractExpiries(admin, {
    worldId: world.id,
    newSeasonStart: newStart,
    userClubId: userClub.id,
    seasonId: elite.seasonId,
    rng: mulberry32(hashSeed(`${world.id}:contracts:${newSeasonNumber}`)),
  });

  // 9. Montées et descentes (ou création du National pour un monde ancien).
  const divisions: DivisionOutcome[] = [];
  const movement = new Map<string, "promoted" | "relegated">();
  let secondDivisionCreated = false;
  const eliteRanked = rankedBySeason.get(elite.seasonId) ?? [];
  if (national) {
    const nationalRanked = rankedBySeason.get(national.seasonId) ?? [];
    const relegated = eliteRanked.slice(-PROMOTION_SPOTS);
    const promoted = nationalRanked.slice(0, PROMOTION_SPOTS);
    for (const id of relegated) {
      movement.set(id, "relegated");
      clubById.get(id)!.competition_id = national.competitionId;
    }
    for (const id of promoted) {
      movement.set(id, "promoted");
      clubById.get(id)!.competition_id = elite.competitionId;
    }
    divisions.push(
      {
        name: elite.name,
        level: 1,
        champion: championName,
        promoted: [],
        relegated: relegated.map(nameOf),
      },
      {
        name: national.name,
        level: 2,
        champion: nameOf(nationalRanked[0]),
        promoted: promoted.map(nameOf),
        relegated: [],
      },
    );
  } else {
    const { data: eliteComp } = await admin
      .from("competitions")
      .select("country_id")
      .eq("id", elite.competitionId)
      .single();
    const created = await createDivisionClubs(admin, {
      worldId: world.id,
      countryId: eliteComp?.country_id ?? null,
      spec: DIVISIONS[1]!,
      startDate: newStart,
      rng: mulberry32(hashSeed(`${world.id}:national:${newSeasonNumber}`)),
    });
    secondDivisionCreated = true;
    divisions.push({
      name: elite.name,
      level: 1,
      champion: championName,
      promoted: [],
      relegated: [],
    });
    for (const c of created.clubs) {
      clubById.set(c.id, {
        id: c.id,
        name: c.name,
        balance: c.reputation * 120_000,
        supporters: 0,
        reputation: c.reputation,
        board_objective: "top_half",
        transfer_budget: c.reputation * 60_000,
        competition_id: created.competitionId,
        manager_id: null,
      });
      levelByClub.set(c.id, 2);
    }
  }

  // 10. Réputation (résultat contre rang attendu, montée, descente), objectifs
  // du conseil selon la force de l'effectif dans la nouvelle division, et
  // masse salariale autorisée.
  const [{ data: squadRows }, { data: wageRows }] = await Promise.all([
    admin
      .from("players")
      .select("club_id, overall")
      .eq("world_id", world.id)
      .not("club_id", "is", null),
    admin
      .from("player_contracts")
      .select("club_id, weekly_wage, club:clubs!inner(world_id)")
      .eq("club.world_id", world.id),
  ]);
  const overallsByClub = new Map<string, number[]>();
  for (const row of squadRows ?? []) {
    if (!row.club_id) continue;
    const list = overallsByClub.get(row.club_id) ?? [];
    list.push(row.overall);
    overallsByClub.set(row.club_id, list);
  }
  const wageBill = new Map<string, number>();
  for (const row of wageRows ?? []) {
    wageBill.set(row.club_id, (wageBill.get(row.club_id) ?? 0) + row.weekly_wage);
  }
  const strengthOf = (id: string) => {
    const top = [...(overallsByClub.get(id) ?? [])].sort((a, b) => b - a).slice(0, 16);
    return top.reduce((a, b) => a + b, 0) / Math.max(top.length, 1);
  };
  const levelOfCompetition = new Map(leagueSeasons.map((s) => [s.competitionId, s.level]));
  const levelNow = (club: { competition_id: string; id: string }) =>
    levelOfCompetition.get(club.competition_id) ?? levelByClub.get(club.id) ?? 2;
  const strengthRank = new Map<string, number>();
  for (const level of [1, 2]) {
    [...clubById.values()]
      .filter((c) => levelNow(c) === level)
      .sort((a, b) => strengthOf(b.id) - strengthOf(a.id))
      .forEach((c, i) => strengthRank.set(c.id, i + 1));
  }
  const expectedRank = new Map<string, number>();
  for (const season of leagueSeasons) {
    const ids = rankedBySeason.get(season.seasonId) ?? [];
    [...ids]
      .sort((a, b) => (clubById.get(b)?.reputation ?? 0) - (clubById.get(a)?.reputation ?? 0))
      .forEach((id, i) => expectedRank.set(id, i + 1));
  }
  const winners = new Set([cup.winnerId, continental.winnerId].filter((id): id is string => !!id));

  let newObjective = userClub.board_objective;
  for (const club of clubById.values()) {
    const rank = rankByClub.get(club.id);
    const move = movement.get(club.id) ?? null;
    let delta = 0;
    if (rank) {
      delta += Math.max(
        -4,
        Math.min(4, Math.round(((expectedRank.get(club.id) ?? rank) - rank) * 0.6)),
      );
      if (rank === 1) delta += levelByClub.get(club.id) === 1 ? 2 : 1;
    }
    if (winners.has(club.id)) delta += 1;
    if (move === "promoted") delta += 4;
    if (move === "relegated") delta -= 5;
    const objective = objectiveFor(levelNow(club), strengthRank.get(club.id) ?? CLUBS_PER_DIVISION);
    if (club.id === userClub.id) newObjective = objective;
    const met = metByClub.get(club.id) ?? true;
    const bill = wageBill.get(club.id) ?? 0;
    const wageBudget = Math.round(
      bill * (met ? 1.15 : 1.05) * (move === "promoted" ? 1.2 : move === "relegated" ? 0.9 : 1),
    );
    // Un club tout juste créé (nouveau National) garde ses finances initiales.
    const fresh = !rank;
    const patch = {
      reputation: Math.max(20, Math.min(95, club.reputation + delta)),
      board_objective: objective,
      competition_id: club.competition_id,
      ...(fresh
        ? {}
        : {
            balance: club.balance,
            transfer_budget: club.transfer_budget,
            supporters: Math.round(
              club.supporters * (move === "promoted" ? 1.1 : move === "relegated" ? 0.9 : 1),
            ),
            wage_budget: Math.max(wageBudget, 1),
          }),
    };
    await admin.from("clubs").update(patch).eq("id", club.id);
  }

  // 11. Joueurs reposés pour la reprise.
  await admin.from("players").update({ condition: 100, fatigue: 0 }).eq("world_id", world.id);

  // 12. Nouvelles saisons de championnat (une par division).
  const competitions = [
    { competitionId: elite.competitionId, level: 1 },
    ...(national
      ? [{ competitionId: national.competitionId, level: 2 }]
      : [...clubById.values()]
          .filter((c) => levelByClub.get(c.id) === 2)
          .slice(0, 1)
          .map((c) => ({ competitionId: c.competition_id, level: 2 }))),
  ];
  for (const comp of competitions) {
    const clubIds = [...clubById.values()]
      .filter((c) => c.competition_id === comp.competitionId)
      .map((c) => c.id);
    if (clubIds.length < 2) continue;
    await createLeagueSeason(admin, {
      worldId: world.id,
      competitionId: comp.competitionId,
      label: newLabel,
      startDate: newStart,
      clubIds,
      rng: mulberry32(hashSeed(`${world.id}:season:${newSeasonNumber}:${comp.level}`)),
    });
  }
  await admin
    .from("game_worlds")
    .update({ season_number: newSeasonNumber, game_date: newStart })
    .eq("id", world.id);

  // 13. News : champions, montées et descentes, retraites marquantes.
  const nationalOutcome = divisions.find((d) => d.level === 2);
  await admin.from("news").insert({
    world_id: world.id,
    season_id: elite.seasonId,
    type: "season_end",
    title: `${championName} champion de ${previousLabel} !`,
    body:
      `La saison ${previousLabel} s'achève. ${championName} remporte l'${elite.name}.` +
      (nationalOutcome
        ? ` ${nationalOutcome.champion} est champion du ${nationalOutcome.name}.`
        : "") +
      (cupWinnerName ? ` ${cupWinnerName} soulève la ${CUP_NAME}.` : "") +
      (continentalWinnerName ? ` ${continentalWinnerName} triomphe en ${CONTINENTAL_NAME}.` : "") +
      ` Rendez-vous le 1er août pour la saison ${newLabel}.`,
    data: {
      label: previousLabel,
      champion: championName,
      cupWinner: cupWinnerName,
      continentalWinner: continentalWinnerName,
      finalStandings: eliteRanked.map((clubId, i) => ({ rank: i + 1, clubId })),
    } as unknown as Json,
  });
  if (nationalOutcome && nationalOutcome.promoted.length > 0) {
    const relegated = divisions.find((d) => d.level === 1)?.relegated ?? [];
    await admin.from("news").insert({
      world_id: world.id,
      season_id: elite.seasonId,
      type: "promotion",
      title: `Montées et descentes : ${nationalOutcome.promoted.join(", ")} en ${elite.name}`,
      body: `Promus en ${elite.name} : ${nationalOutcome.promoted.join(", ")}. Relégués en ${nationalOutcome.name} : ${relegated.join(", ")}.`,
    });
  }
  if (secondDivisionCreated) {
    await admin.from("news").insert({
      world_id: world.id,
      season_id: elite.seasonId,
      type: "promotion",
      title: `Naissance du ${DIVISIONS[1]!.name}`,
      body: `Une deuxième division de ${CLUBS_PER_DIVISION} clubs voit le jour. Dès la fin de la saison ${newLabel}, les ${PROMOTION_SPOTS} derniers de l'${elite.name} descendront et les ${PROMOTION_SPOTS} premiers du ${DIVISIONS[1]!.name} monteront.`,
    });
  }
  for (const r of development.retired.filter((x) => x.overall >= 72)) {
    await admin.from("news").insert({
      world_id: world.id,
      season_id: elite.seasonId,
      type: "retirement",
      title: `${r.name} raccroche les crampons`,
      body: `À ${r.age} ans, ${r.name} (${nameOf(r.clubId)}) met un terme à sa carrière.`,
      data: { playerId: r.playerId, clubId: r.clubId } as unknown as Json,
    });
  }

  // 14. Bilan du manager.
  const userRank = rankByClub.get(userClub.id) ?? CLUBS_PER_DIVISION;
  const userLevel = levelByClub.get(userClub.id) ?? 1;
  const userPrize = leaguePrize(userLevel, userRank);
  const objectiveMetUser = metByClub.get(userClub.id) ?? false;
  const userMovement = movement.get(userClub.id) ?? null;
  const userDivision =
    leagueSeasons.find((s) => s.competitionId === userClub.competition_id)?.name ?? elite.name;
  await admin.from("notifications").insert({
    user_id: userId,
    world_id: world.id,
    club_id: userClub.id,
    type: "season_end",
    title:
      userMovement === "promoted"
        ? `Promotion ! ${userClub.name} monte en ${elite.name}`
        : userMovement === "relegated"
          ? `Relégation : ${userClub.name} descend en ${national?.name ?? "deuxième division"}`
          : `Bilan de saison : ${userRank}e — objectif ${objectiveMetUser ? "atteint" : "manqué"}`,
    body: `${userRank}e de ${userDivision}, objectif ${objectiveMetUser ? "atteint" : "manqué"}. Prime de classement : ${userPrize.toLocaleString("fr-FR")} €. La saison ${newLabel} démarre le 1er août.`,
  });

  const userRetired = development.retired.filter((r) => r.clubId === userClub.id);
  const risers = [...development.userProgress]
    .filter((p) => p.to > p.from)
    .sort((a, b) => b.to - b.from - (a.to - a.from))
    .slice(0, 3);
  const fallers = development.userProgress.filter((p) => p.to < p.from);
  const expiringNext = await listExpiringContracts(
    admin,
    userClub.id,
    `${Number(newStart.slice(0, 4)) + 1}-08-01`,
  );
  const lines = [
    `Nouvel objectif du conseil : ${OBJECTIVE_LABELS[newObjective] ?? newObjective}.`,
    risers.length
      ? `Progressions : ${risers.map((p) => `${p.name} (${p.from} → ${p.to})`).join(", ")}.`
      : "",
    fallers.length ? `${fallers.length} joueur(s) en déclin physique avec l'âge.` : "",
    userRetired.length
      ? `Retraite : ${userRetired.map((r) => `${r.name} (${r.age} ans)`).join(", ")}.`
      : "",
    contracts.userDepartures.length
      ? `Fin de contrat : ${contracts.userDepartures.map((d) => `${d.name} → ${d.toClub}`).join(", ")}.`
      : "",
    development.userYouthSigned.length
      ? `Effectif trop court : ${development.userYouthSigned.join(", ")} intègre(nt) le groupe.`
      : "",
    expiringNext.length
      ? `Contrats expirant en fin de saison prochaine : ${expiringNext.join(", ")}.`
      : "",
  ].filter(Boolean);
  await admin.from("notifications").insert({
    user_id: userId,
    world_id: world.id,
    club_id: userClub.id,
    type: "season_end",
    title: "Intersaison : évolution de l'effectif",
    body: lines.join("\n"),
  });
  for (const award of awards.filter((a) => a.clubId === userClub.id)) {
    await admin.from("notifications").insert({
      user_id: userId,
      world_id: world.id,
      club_id: userClub.id,
      type: "award",
      title: `${award.playerName} remporte le trophée « ${AWARD_LABELS[award.category] ?? award.category} » !`,
      body: `Récompense individuelle de la saison ${previousLabel}.`,
    });
  }

  return {
    kind: "rollover",
    previousLabel,
    newLabel,
    newSeasonNumber,
    newGameDate: newStart,
    championName,
    cupWinnerName,
    continentalWinnerName,
    awards,
    userRank,
    userPrize,
    objectiveMet: objectiveMetUser,
    userDivision,
    userMovement,
    divisions,
    development,
    contracts,
    newObjective,
    secondDivisionCreated,
  };
}
