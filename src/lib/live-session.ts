// Session de match en direct, stockée dans matches.stats._live tant que le
// match n'est pas validé. Elle fige les deux équipes au coup d'envoi et
// enregistre les décisions du manager : à la fin de la journée, le match est
// rejoué à l'identique (même graine serveur, mêmes équipes, mêmes décisions).

import type { EngineTeam, MatchIntervention, SimulateOptions } from "@/engine/match-engine";
import type { LineupSlotAssignment } from "@/engine/lineup";
import type { TacticSettings } from "@/engine/positions";

/** Composition retenue pour un club (aperçu du prochain adversaire des clubs IA). */
export interface SelectionLite {
  clubId: string;
  managed: boolean;
  formation: string;
  tactic: TacticSettings;
  starters: LineupSlotAssignment[];
  bench: string[];
}

export type LiveMatchKind = "league" | "cup" | "continental";

export interface LiveSession {
  version: 1;
  kind: LiveMatchKind;
  /** Match à élimination directe : tirs au but en cas d'égalité. */
  knockout: boolean;
  /** Compétition et tour, pour l'affichage (« Coupe de Francie », « Quarts de finale »). */
  competition: string;
  roundLabel: string;
  /** Mode choisi au coup d'envoi (les changements de mode sont des décisions). */
  mode: "auto" | "manual";
  userClubId: string;
  /** Dernier tick déjà joué : toute nouvelle décision s'applique après. */
  committedTick: number;
  finished: boolean;
  interventions: MatchIntervention[];
  home: EngineTeam;
  away: EngineTeam;
  homeSel: SelectionLite;
  awaySel: SelectionLite;
  homeStrength: number;
  awayStrength: number;
  startedAt: string;
}

export function parseLiveSession(stats: unknown): LiveSession | null {
  const live = (stats as { _live?: unknown } | null | undefined)?._live as
    Partial<LiveSession> | undefined;
  if (!live || live.version !== 1 || !live.home || !live.away || !live.userClubId) return null;
  return {
    ...(live as LiveSession),
    kind: live.kind ?? "league",
    knockout: live.knockout ?? false,
    competition: live.competition ?? "Championnat",
    roundLabel: live.roundLabel ?? "",
  };
}

/**
 * Options du moteur pour rejouer une session. Un direct abandonné en cours
 * de route est terminé par l'adjoint à partir du dernier tick joué.
 */
export function liveReplayOptions(
  session: LiveSession,
): Pick<SimulateOptions, "interventions" | "manualClubIds"> {
  const interventions: MatchIntervention[] = [...session.interventions];
  if (!session.finished) {
    interventions.push({
      tick: session.committedTick + 1,
      clubId: session.userClubId,
      kind: "mode",
      mode: "auto",
    });
  }
  return {
    interventions,
    manualClubIds: session.mode === "manual" ? [session.userClubId] : [],
  };
}
