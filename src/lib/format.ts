// Helpers d'affichage partagés (montants, âges, libellés).

export const formatMoney = (v: number) =>
  new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
    notation: "compact",
  }).format(v);

export function ageAt(birthDate: string, refDate: string): number {
  const birth = new Date(`${birthDate}T00:00:00Z`).getTime();
  const ref = new Date(`${refDate}T00:00:00Z`).getTime();
  return Math.floor((ref - birth) / (365.25 * 24 * 3600 * 1000));
}

export const SQUAD_STATUS_LABELS: Record<string, string> = {
  starter: "Titulaire",
  rotation: "Rotation",
  reserve: "Réserve",
};

export const OFFER_STATUS_LABELS: Record<string, string> = {
  pending: "En attente",
  accepted: "Acceptée",
  rejected: "Refusée",
  countered: "Contre-offre reçue",
  agreed: "Accord — contrat à négocier",
};

export const FINANCE_CATEGORY_LABELS: Record<string, string> = {
  ticketing: "Billetterie",
  wages: "Salaires",
  transfer_in: "Vente de joueur",
  transfer_out: "Achat de joueur",
  shirt_sales: "Ventes de maillots",
  medical: "Soins médicaux",
  signing_bonus: "Prime à la signature",
  prize: "Primes",
  sponsor: "Sponsor",
};
