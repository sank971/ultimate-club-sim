export interface TransferWindowStatus {
  isOpen: boolean;
  name: "Mercato estival" | "Mercato hivernal" | null;
  opensOn: string;
  closesOn: string;
}

/**
 * The two registration periods used by every competition in a game world.
 * End dates are inclusive from the player's point of view.
 */
export function getTransferWindowStatus(gameDate: string): TransferWindowStatus {
  const year = Number(gameDate.slice(0, 4));
  const winterStart = `${year}-01-01`;
  const winterEnd = `${year}-01-31`;
  const summerStart = `${year}-07-01`;
  const summerEnd = `${year}-08-31`;

  if (gameDate >= winterStart && gameDate <= winterEnd) {
    return {
      isOpen: true,
      name: "Mercato hivernal",
      opensOn: winterStart,
      closesOn: winterEnd,
    };
  }
  if (gameDate >= summerStart && gameDate <= summerEnd) {
    return {
      isOpen: true,
      name: "Mercato estival",
      opensOn: summerStart,
      closesOn: summerEnd,
    };
  }

  const nextStart = gameDate < summerStart ? summerStart : `${year + 1}-01-01`;
  const nextEnd = gameDate < summerStart ? summerEnd : `${year + 1}-01-31`;
  return {
    isOpen: false,
    name: null,
    opensOn: nextStart,
    closesOn: nextEnd,
  };
}

export function assertTransferWindowOpen(gameDate: string): void {
  const window = getTransferWindowStatus(gameDate);
  if (!window.isOpen) {
    throw new Error(
      `Le marché des transferts est fermé. Le prochain mercato ouvre le ${formatTransferDate(window.opensOn)}.`,
    );
  }
}

export function formatTransferDate(date: string): string {
  return new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}
