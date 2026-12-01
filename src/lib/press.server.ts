import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Tables } from "@/integrations/supabase/types";

type Admin = typeof supabaseAdmin;
type Phase = "pre_match" | "post_match";
type Prediction = "victory" | "draw" | "defeat";
type Outcome = Prediction;

interface PressOption {
  id: string;
  label: string;
  impact: string;
  prediction: Prediction | null;
  reputationDelta: number;
  motivationBoost: number;
}

interface PressMatch {
  id: string;
  scheduled_date: string;
  matchday: number;
  status: string;
  home_score: number | null;
  away_score: number | null;
  home_club_id: string;
  away_club_id: string;
  stats: Tables<"matches">["stats"];
  home: { name: string; short_name: string } | null;
  away: { name: string; short_name: string } | null;
  competition: { name: string; type: string } | null;
}

function outcomeForClub(match: PressMatch, clubId: string): Outcome {
  const isHome = match.home_club_id === clubId;
  const homeScore = match.home_score ?? 0;
  const awayScore = match.away_score ?? 0;
  if (homeScore !== awayScore) {
    const won = isHome ? homeScore > awayScore : awayScore > homeScore;
    return won ? "victory" : "defeat";
  }

  const penalties = (match.stats as { _penalties?: { home: number; away: number } } | null)
    ?._penalties;
  if (penalties && penalties.home !== penalties.away) {
    const won = isHome ? penalties.home > penalties.away : penalties.away > penalties.home;
    return won ? "victory" : "defeat";
  }
  return "draw";
}

function resultLabel(outcome: Outcome): string {
  return outcome === "victory" ? "victoire" : outcome === "defeat" ? "défaite" : "match nul";
}

function preMatchOptions(): PressOption[] {
  return [
    {
      id: "victory",
      label: "Nous allons chercher la victoire.",
      impact: "+3 % de motivation pour ce match · +2 réputation si le pronostic est juste",
      prediction: "victory",
      reputationDelta: 0,
      motivationBoost: 3,
    },
    {
      id: "draw",
      label: "Un match nul serait déjà un bon résultat.",
      impact: "+2 % de motivation pour ce match · +2 réputation si le pronostic est juste",
      prediction: "draw",
      reputationDelta: 0,
      motivationBoost: 2,
    },
    {
      id: "defeat",
      label: "Nous sommes outsiders, mais nous allons nous battre.",
      impact: "+1 % de motivation pour ce match · +2 réputation si le pronostic est juste",
      prediction: "defeat",
      reputationDelta: 0,
      motivationBoost: 1,
    },
  ];
}

function postMatchOptions(outcome: Outcome, hasNextMatch: boolean): PressOption[] {
  const nextMatchImpact = (boost: number) =>
    hasNextMatch ? `+${boost} % de motivation au prochain match` : "Aucun prochain match programmé";
  return [
    {
      id: "support",
      label: "Je protège le groupe et je le remobilise.",
      impact: nextMatchImpact(3),
      prediction: null,
      reputationDelta: hasNextMatch ? 0 : 1,
      motivationBoost: hasNextMatch ? 3 : 0,
    },
    {
      id: "responsibility",
      label: "Je prends la responsabilité du résultat.",
      impact: `+2 réputation${hasNextMatch ? " · +1 % au prochain match" : ""}`,
      prediction: null,
      reputationDelta: 2,
      motivationBoost: hasNextMatch ? 1 : 0,
    },
    {
      id: "demand",
      label: outcome === "victory" ? "Nous devons rester exigeants." : "J'exige une réaction.",
      impact: `${outcome === "defeat" ? "−1" : "+1"} réputation${hasNextMatch ? " · +2 % au prochain match" : ""}`,
      prediction: null,
      reputationDelta: outcome === "defeat" ? -1 : 1,
      motivationBoost: hasNextMatch ? 2 : 0,
    },
  ];
}

function opponentName(match: PressMatch, clubId: string): string {
  return match.home_club_id === clubId
    ? (match.away?.name ?? "Adversaire")
    : (match.home?.name ?? "Adversaire");
}

function matchLabel(match: PressMatch): string {
  return `${match.competition?.name ?? "Match"} · J${match.matchday} · ${match.scheduled_date}`;
}

async function loadPressRoom(admin: Admin, userId: string) {
  const { data: club, error: clubError } = await admin
    .from("clubs")
    .select("id, world_id, manager_reputation")
    .eq("manager_id", userId)
    .maybeSingle();
  if (clubError) throw new Error(`Club géré: ${clubError.message}`);
  if (!club) return null;

  const { data: rawMatches, error: matchesError } = await admin
    .from("matches")
    .select(
      "id, scheduled_date, matchday, status, home_score, away_score, home_club_id, away_club_id, stats, home:clubs!matches_home_club_id_fkey(name, short_name), away:clubs!matches_away_club_id_fkey(name, short_name), competition:competitions(name, type)",
    )
    .eq("world_id", club.world_id)
    .or(`home_club_id.eq.${club.id},away_club_id.eq.${club.id}`)
    .order("scheduled_date", { ascending: false })
    .limit(100);
  if (matchesError) throw new Error(`Calendrier presse: ${matchesError.message}`);

  const matches = (rawMatches ?? []) as unknown as PressMatch[];
  const played = matches.filter((match) => match.status === "played");
  const scheduled = matches
    .filter((match) => match.status === "scheduled")
    .sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date));

  if (played.length > 0) {
    const { data: postRows, error: postError } = await admin
      .from("press_interviews")
      .select("match_id")
      .eq("club_id", club.id)
      .eq("phase", "post_match")
      .in(
        "match_id",
        played.map((match) => match.id),
      );
    if (postError) throw new Error(`Interviews d'après-match: ${postError.message}`);
    const answered = new Set((postRows ?? []).map((row) => row.match_id));
    const pendingPost = played.find((match) => !answered.has(match.id));

    if (pendingPost) {
      const { data: preRow, error: preError } = await admin
        .from("press_interviews")
        .select("prediction, prediction_correct, reputation_delta")
        .eq("club_id", club.id)
        .eq("match_id", pendingPost.id)
        .eq("phase", "pre_match")
        .maybeSingle();
      if (preError) throw new Error(`Pronostic d'avant-match: ${preError.message}`);

      const outcome = outcomeForClub(pendingPost, club.id);
      const opponent = opponentName(pendingPost, club.id);
      const nextMatch = scheduled[0] ?? null;
      return {
        clubId: club.id,
        worldId: club.world_id,
        managerReputation: club.manager_reputation,
        interview: {
          matchId: pendingPost.id,
          phase: "post_match" as const,
          phaseLabel: "Après-match",
          matchLabel: matchLabel(pendingPost),
          opponent,
          score: `${pendingPost.home_score ?? 0} – ${pendingPost.away_score ?? 0}`,
          prompt: `Que répondez-vous après ce ${resultLabel(outcome)} contre ${opponent} ?`,
          answered: false,
          selectedChoice: null,
          prediction: preRow?.prediction ?? null,
          predictionCorrect: preRow?.prediction_correct ?? null,
          predictionDelta: preRow?.reputation_delta ?? null,
          motivationBoost: null,
          hasNextMatch: nextMatch != null,
          options: postMatchOptions(outcome, nextMatch != null),
        },
        nextMatchId: nextMatch?.id ?? null,
      };
    }
  }

  const nextMatch = scheduled[0];
  if (!nextMatch) {
    return {
      clubId: club.id,
      worldId: club.world_id,
      managerReputation: club.manager_reputation,
      interview: null,
    };
  }

  const { data: preRow, error: preError } = await admin
    .from("press_interviews")
    .select("choice, prediction, prediction_correct, reputation_delta, motivation_boost")
    .eq("club_id", club.id)
    .eq("match_id", nextMatch.id)
    .eq("phase", "pre_match")
    .maybeSingle();
  if (preError) throw new Error(`Interview d'avant-match: ${preError.message}`);

  const opponent = opponentName(nextMatch, club.id);
  const isAnswered = preRow != null;
  return {
    clubId: club.id,
    worldId: club.world_id,
    managerReputation: club.manager_reputation,
    interview: {
      matchId: nextMatch.id,
      phase: "pre_match" as const,
      phaseLabel: "Avant-match",
      matchLabel: matchLabel(nextMatch),
      opponent,
      score: null,
      prompt: `Quel est votre pronostic pour le match contre ${opponent} ?`,
      answered: isAnswered,
      selectedChoice: preRow?.choice ?? null,
      prediction: preRow?.prediction ?? null,
      predictionCorrect: preRow?.prediction_correct ?? null,
      predictionDelta: preRow?.reputation_delta ?? null,
      hasNextMatch: true,
      options: preMatchOptions(),
      motivationBoost: preRow?.motivation_boost ?? null,
    },
    nextMatchId: nextMatch.id,
  };
}

export async function getPressRoom(admin: Admin, userId: string) {
  return loadPressRoom(admin, userId);
}

export async function answerPressInterview(
  admin: Admin,
  userId: string,
  params: { matchId: string; phase: Phase; choice: string },
): Promise<{ message: string; reputation: number }> {
  const pressRoom = await loadPressRoom(admin, userId);
  const interview = pressRoom?.interview;
  if (
    !pressRoom ||
    !interview ||
    interview.matchId !== params.matchId ||
    interview.phase !== params.phase
  ) {
    throw new Error("Cette interview n'est plus disponible.");
  }
  if (interview.answered) throw new Error("Vous avez déjà répondu à cette interview.");

  const option = interview.options.find((item) => item.id === params.choice);
  if (!option) throw new Error("Réponse d'interview invalide.");

  const reputationDelta = params.phase === "pre_match" ? 0 : option.reputationDelta;
  const reputation = Math.max(
    0,
    Math.min(100, pressRoom.managerReputation + reputationDelta),
  );
  const appliedDelta = reputation - pressRoom.managerReputation;
  const motivationBoost = option.motivationBoost;
  const { data: inserted, error: insertError } = await admin
    .from("press_interviews")
    .insert({
      world_id: pressRoom.worldId,
      club_id: pressRoom.clubId,
      match_id: params.matchId,
      phase: params.phase,
      choice: option.id,
      prediction: params.phase === "pre_match" ? option.prediction : null,
      reputation_delta: appliedDelta,
      motivation_boost: motivationBoost,
      boost_match_id:
        motivationBoost > 0
          ? params.phase === "pre_match"
            ? params.matchId
            : pressRoom.nextMatchId
          : null,
    })
    .select("id")
    .single();
  if (insertError || !inserted) {
    throw new Error(`Enregistrement de la réponse impossible: ${insertError?.message}`);
  }

  if (appliedDelta !== 0) {
    const { error: reputationError } = await admin
      .from("clubs")
      .update({ manager_reputation: reputation })
      .eq("id", pressRoom.clubId);
    if (reputationError) {
      const { error: rollbackError } = await admin
        .from("press_interviews")
        .delete()
        .eq("id", inserted.id);
      if (rollbackError) {
        throw new Error(
          `Réputation non mise à jour (${reputationError.message}) et réponse conservée (${rollbackError.message}).`,
        );
      }
      throw new Error(`Mise à jour de la réputation impossible: ${reputationError.message}`);
    }
  }

  const boostText =
    motivationBoost > 0
      ? `Boost de motivation de ${motivationBoost} % appliqué${params.phase === "pre_match" ? " à ce match" : " au prochain match"}.`
      : "Aucun prochain match n'est programmé pour appliquer un boost.";
  const reputationText =
    params.phase === "pre_match"
      ? "Votre réputation évoluera selon le résultat du pronostic."
      : `Réputation ${appliedDelta >= 0 ? "+" : ""}${appliedDelta}.`;
  return {
    message: `${reputationText} ${boostText}`,
    reputation,
  };
}
