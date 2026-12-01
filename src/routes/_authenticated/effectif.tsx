import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { positionGroup, POSITION_LABELS, type PositionCode } from "@/engine/positions";
import { getSquad } from "@/lib/matchday.functions";
import { AppShell } from "@/components/AppShell";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_authenticated/effectif")({
  head: () => ({
    meta: [
      { title: "Effectif — Matchday" },
      {
        name: "description",
        content: "Votre effectif détaillé : statistiques de saison, attributs, forme et contrats.",
      },
    ],
  }),
  component: SquadPage,
});

type SquadData = NonNullable<Awaited<ReturnType<typeof getSquad>>>;

const GROUP_ORDER: { group: "GK" | "DEF" | "MID" | "ATT"; label: string }[] = [
  { group: "GK", label: "Gardiens" },
  { group: "DEF", label: "Défenseurs" },
  { group: "MID", label: "Milieux" },
  { group: "ATT", label: "Attaquants" },
];

function ageAt(birthDate: string, refDate: string): number {
  const birth = new Date(`${birthDate}T00:00:00Z`).getTime();
  const ref = new Date(`${refDate}T00:00:00Z`).getTime();
  return Math.floor((ref - birth) / (365.25 * 24 * 3600 * 1000));
}

function overallTone(overall: number): string {
  if (overall >= 78) return "text-accent border-accent/50";
  if (overall >= 68) return "text-success border-success/50";
  if (overall >= 58) return "text-warning border-warning/50";
  return "text-muted-foreground border-border";
}

const formatMoney = (v: number) =>
  new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
    notation: "compact",
  }).format(v);

const formatRating = (v: number | null) => (v === null ? "—" : v.toFixed(1).replace(".", ","));

function SquadPage() {
  const fetchSquad = useServerFn(getSquad);
  const { data, isLoading } = useQuery({
    queryKey: ["squad"],
    queryFn: () => fetchSquad(),
  });

  if (isLoading || !data) {
    return (
      <AppShell>
        <p className="animate-pulse text-muted-foreground">Chargement de l'effectif…</p>
      </AppShell>
    );
  }

  const contractByPlayer = new Map(data.contracts.map((c) => [c.player_id, c]));
  const injuriesByPlayer = new Map(data.injuries.map((i) => [i.player_id, i]));
  const refDate = data.gameDate ?? "2026-08-01";

  return (
    <AppShell>
      <div className="mb-6 animate-in-up">
        <h1 className="font-display text-2xl font-semibold">Effectif</h1>
        <p className="text-sm text-muted-foreground">{data.players.length} joueurs sous contrat</p>
      </div>

      <div className="space-y-8">
        {GROUP_ORDER.map(({ group, label }) => {
          const players = data.players.filter(
            (p) => positionGroup(p.primary_position as PositionCode) === group,
          );
          if (players.length === 0) return null;
          return (
            <section key={group} className="animate-in-up">
              <h2 className="mb-3 font-mono text-xs tracking-[0.25em] text-accent">
                {label.toUpperCase()}
              </h2>
              <div className="overflow-hidden rounded-lg border border-border">
                <div className="hidden grid-cols-[2.2rem_minmax(10rem,1.7fr)_3rem_4rem_5rem_3.4rem_3.4rem_3rem_3rem_5rem] items-center gap-3 border-b border-border bg-secondary/50 px-4 py-2 text-[10px] uppercase tracking-wide text-muted-foreground lg:grid">
                  <span className="text-center">Niv. / Pot.</span>
                  <span>Joueur</span>
                  <span className="text-center">Forme</span>
                  <span>État</span>
                  <span className="text-right">Valeur</span>
                  <span className="text-right">Moy.</span>
                  <span className="text-center">Matchs</span>
                  <span className="text-center">Buts</span>
                  <span className="text-center" title="Passes décisives">
                    PD
                  </span>
                  <span className="text-right">Salaire</span>
                </div>
                {players.map((p, i) => (
                  <PlayerRow
                    key={p.id}
                    player={p}
                    age={ageAt(p.birth_date, refDate)}
                    contract={contractByPlayer.get(p.id)}
                    injury={injuriesByPlayer.get(p.id)}
                    striped={i % 2 === 1}
                  />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </AppShell>
  );
}

function PlayerRow({
  player,
  age,
  contract,
  injury,
  striped,
}: {
  player: SquadData["players"][number];
  age: number;
  contract: SquadData["contracts"][number] | undefined;
  injury: SquadData["injuries"][number] | undefined;
  striped: boolean;
}) {
  return (
    <Link
      to="/joueur/$playerId"
      params={{ playerId: player.id }}
      className={`grid grid-cols-[2.2rem_1fr_auto] items-center gap-3 px-4 py-3 transition-colors hover:bg-secondary/60 sm:grid-cols-[2.2rem_1.6fr_3rem_4rem_5rem_5rem] lg:grid-cols-[2.2rem_minmax(10rem,1.7fr)_3rem_4rem_5rem_3.4rem_3.4rem_3rem_3rem_5rem] ${
        striped ? "bg-card/40" : "bg-card/70"
      }`}
    >
      <div className="text-center">
        <span
          className={`flex size-8 items-center justify-center rounded-md border font-display text-sm font-bold ${overallTone(player.overall)}`}
        >
          {player.overall}
        </span>
        <span className="mt-0.5 block font-mono text-[9px] leading-none text-accent">
          POT {(player.hidden as { potential?: number } | null)?.potential ?? "—"}
        </span>
      </div>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <p className="truncate font-medium text-foreground">
            {player.first_name} {player.last_name}
          </p>
          {injury && (
            <Badge variant="destructive" className="text-[10px]">
              Blessé
            </Badge>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          {POSITION_LABELS[player.primary_position as PositionCode] ?? player.primary_position}
          {" · "}
          {age} ans
          {contract && ` · fin ${contract.end_date.slice(0, 4)}`}
        </p>
        <p className="mt-1 text-[10px] font-mono text-muted-foreground lg:hidden">
          Moy. {formatRating(player.stats.averageRating)} · {player.stats.appearances} MJ ·{" "}
          {player.stats.goals} buts · {player.stats.assists} passes D
        </p>
      </div>
      <span className="hidden text-center font-mono text-sm text-muted-foreground sm:block">
        {player.form}
      </span>
      <div className="hidden sm:block">
        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-success"
            style={{ width: `${player.condition}%` }}
          />
        </div>
      </div>
      <span className="hidden text-right font-mono text-xs text-accent sm:block">
        {formatMoney(player.market_value)}
      </span>
      <span className="hidden text-right font-mono text-xs text-foreground lg:block">
        {formatRating(player.stats.averageRating)}
      </span>
      <span
        className="hidden text-center font-mono text-xs text-foreground lg:block"
        title={`${player.stats.appearances} matchs joués`}
      >
        {player.stats.appearances}
      </span>
      <span className="hidden text-center font-mono text-xs text-foreground lg:block" title="Buts">
        {player.stats.goals}
      </span>
      <span
        className="hidden text-center font-mono text-xs text-foreground lg:block"
        title="Passes décisives"
      >
        {player.stats.assists}
      </span>
      <span className="text-right font-mono text-xs text-muted-foreground">
        {contract ? `${formatMoney(contract.weekly_wage)}/sem` : "—"}
      </span>
    </Link>
  );
}
