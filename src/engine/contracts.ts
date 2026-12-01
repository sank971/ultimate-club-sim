// Négociation de contrat : exigences d'un joueur (salaire, durée, statut) et
// réponse à une proposition. Pur et déterministe.
//
// Le joueur raisonne sur :
//  - sa valeur (salaire de marché) et son salaire actuel ;
//  - le niveau du club (un joueur trop fort pour le projet exige une prime,
//    voire refuse s'il est ambitieux) ;
//  - le temps de jeu promis (statut) au regard de sa place réelle dans
//    l'effectif ;
//  - la durée (les jeunes à fort potentiel veulent des contrats courts, les
//    trentenaires de la sécurité) ;
//  - pour une prolongation : son moral et sa fidélité.

import { clamp } from "./rng";

export type SquadRole = "starter" | "rotation" | "reserve";

export const SQUAD_ROLES: readonly SquadRole[] = ["starter", "rotation", "reserve"];

export const ROLE_LABELS: Record<SquadRole, string> = {
  starter: "Titulaire",
  rotation: "Rotation",
  reserve: "Remplaçant",
};

export function isSquadRole(value: string): value is SquadRole {
  return (SQUAD_ROLES as readonly string[]).includes(value);
}

/** Salaire hebdomadaire de marché pour une valeur donnée. */
export function marketWage(marketValue: number): number {
  return Math.max(500, Math.round((marketValue * 0.15) / 52 / 100) * 100);
}

/** Niveau de jeu (échelle overall) d'un club selon sa réputation. */
export function clubLevel(reputation: number): number {
  return 45 + reputation * 0.4;
}

export interface NegotiationContext {
  overall: number;
  potential: number;
  age: number;
  marketValue: number;
  /** Salaire actuel (0 pour un joueur sans contrat). */
  currentWage: number;
  morale: number;
  ambition: number;
  loyalty: number;
  /** Réputation du club qui propose le contrat. */
  clubReputation: number;
  /** Statut que mérite le joueur au vu de l'effectif du club. */
  expectedRole: SquadRole;
  /** Prolongation (même club) ou arrivée. */
  renewal: boolean;
}

export interface ContractTerms {
  weeklyWage: number;
  years: number;
  role: SquadRole;
  /** Prime à la signature, versée une fois. */
  signingBonus: number;
}

export interface Demand {
  weeklyWage: number;
  years: number;
  role: SquadRole;
}

export type NegotiationRefusal = { refuses: true; reason: string };

export const MIN_YEARS = 1;
export const MAX_YEARS = 5;

/** Durée souhaitée par le joueur. */
export function preferredYears(age: number, overall: number, potential: number): number {
  if (age <= 23) return potential - overall >= 8 ? 3 : 4;
  if (age <= 28) return 4;
  if (age <= 30) return 3;
  if (age <= 32) return 3;
  return 2;
}

/** Prime exigée selon l'écart au niveau du club (positif : joueur trop fort). */
function projectFactor(ctx: NegotiationContext): number {
  const gap = ctx.overall - clubLevel(ctx.clubReputation);
  if (gap <= 0) return Math.max(0.9, 1 + gap * 0.01); // rejoindre plus grand : petit rabais
  return 1 + gap * 0.03 * (ctx.ambition / 60);
}

/**
 * Exigences de départ du joueur, ou refus de discuter (projet trop modeste
 * pour un joueur ambitieux, ou moral au plus bas pour une prolongation).
 */
export function computeDemand(ctx: NegotiationContext): Demand | NegotiationRefusal {
  const gap = ctx.overall - clubLevel(ctx.clubReputation);
  if (!ctx.renewal && gap > 12 && ctx.ambition > 55) {
    return { refuses: true, reason: "le projet sportif du club ne l'intéresse pas" };
  }
  if (ctx.renewal && ctx.morale < 25) {
    return { refuses: true, reason: "son moral est trop bas pour envisager de prolonger" };
  }
  if (ctx.renewal && gap > 18 && ctx.ambition > 70) {
    return { refuses: true, reason: "il se sent trop fort pour le club et veut partir" };
  }

  const anchor = ctx.currentWage * (ctx.renewal ? 1.05 : 1.15);
  let wage = Math.max(marketWage(ctx.marketValue), anchor) * projectFactor(ctx);
  if (ctx.renewal) {
    wage *= 1 + Math.max(0, 55 - ctx.morale) * 0.01; // un joueur mécontent coûte plus cher
    wage *= 1 - (ctx.loyalty - 50) / 500; // la fidélité se paie moins cher
    if (ctx.age >= 31) wage *= 0.95; // la sécurité de l'emploi compte davantage
  }
  return {
    weeklyWage: roundWage(wage),
    years: preferredYears(ctx.age, ctx.overall, ctx.potential),
    role: ctx.expectedRole,
  };
}

function roundWage(wage: number): number {
  return Math.max(500, Math.round(wage / 100) * 100);
}

function roleIndex(role: SquadRole): number {
  return SQUAD_ROLES.indexOf(role);
}

/** Salaire requis pour une durée et un statut donnés. */
export function requiredWage(
  demand: Demand,
  ctx: NegotiationContext,
  terms: ContractTerms,
): number {
  const yearsOff = terms.years - demand.years;
  // Trop court pour un trentenaire, trop long pour un jeune qui veut rester libre.
  const yearsPenalty =
    yearsOff < 0
      ? 1 + -yearsOff * (ctx.age >= 30 ? 0.08 : 0.04)
      : 1 + yearsOff * (ctx.age <= 23 ? 0.05 : 0.02);
  const roleGap = roleIndex(terms.role) - roleIndex(demand.role); // > 0 : statut moindre
  const rolePenalty = roleGap > 0 ? 1 + roleGap * 0.12 * (ctx.ambition / 55) : 1 + roleGap * 0.03;
  return roundWage(demand.weeklyWage * yearsPenalty * rolePenalty);
}

export type NegotiationDecision = "accepted" | "countered" | "rejected" | "refused";

export interface NegotiationResult {
  decision: NegotiationDecision;
  /** Salaire demandé pour la durée et le statut proposés. */
  askedWage: number;
  demand: Demand | null;
  message: string;
}

/** Réponse du joueur à une proposition. */
export function evaluateOffer(
  ctx: NegotiationContext,
  terms: ContractTerms,
  playerName: string,
): NegotiationResult {
  const demand = computeDemand(ctx);
  if ("refuses" in demand) {
    return {
      decision: "refused",
      askedWage: 0,
      demand: null,
      message: `${playerName} refuse de négocier : ${demand.reason}.`,
    };
  }
  const roleGap = roleIndex(terms.role) - roleIndex(demand.role);
  if (roleGap >= 2 && ctx.ambition > 70) {
    return {
      decision: "rejected",
      askedWage: 0,
      demand,
      message: `${playerName} refuse un rôle de ${ROLE_LABELS[terms.role].toLowerCase()} : il veut jouer.`,
    };
  }
  const years = clamp(Math.round(terms.years), MIN_YEARS, MAX_YEARS);
  const asked = requiredWage(demand, ctx, { ...terms, years });
  // La prime à la signature compte, étalée sur la durée du contrat.
  const value = terms.weeklyWage + terms.signingBonus / (52 * years);
  if (value >= asked * 0.98) {
    return {
      decision: "accepted",
      askedWage: asked,
      demand,
      message: `${playerName} accepte : ${years} an${years > 1 ? "s" : ""}, ${ROLE_LABELS[terms.role].toLowerCase()}.`,
    };
  }
  if (value >= asked * 0.85) {
    return {
      decision: "countered",
      askedWage: asked,
      demand,
      message: `${playerName} demande ${formatWage(asked)} par semaine pour ces conditions.`,
    };
  }
  return {
    decision: "rejected",
    askedWage: asked,
    demand,
    message: `${playerName} juge la proposition très insuffisante (il attend environ ${formatWage(asked)} par semaine).`,
  };
}

function formatWage(value: number): string {
  return `${new Intl.NumberFormat("fr-FR").format(value)} €`;
}

/** Statut mérité selon le rang du joueur à son poste dans l'effectif. */
export function expectedRoleFromRank(rank: number, slots: number): SquadRole {
  if (rank < slots) return "starter";
  if (rank < slots * 2) return "rotation";
  return "reserve";
}
