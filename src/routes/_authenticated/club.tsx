import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { CalendarDays, Coins, Landmark, Trophy, Users } from "lucide-react";
import { getMyClub } from "@/lib/world.functions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const Route = createFileRoute("/_authenticated/club")({
  head: () => ({
    meta: [
      { title: "Mon club — Matchday" },
      { name: "description", content: "Tableau de bord de votre club." },
    ],
  }),
  component: ClubDashboard,
});

const OBJECTIVE_LABELS: Record<string, string> = {
  title: "Viser le titre",
  top_half: "Terminer dans la première moitié",
  avoid_relegation: "Assurer le maintien",
};

function ClubDashboard() {
  const navigate = useNavigate();
  const fetchClub = useServerFn(getMyClub);
  const { data: club, isLoading } = useQuery({
    queryKey: ["my-club"],
    queryFn: () => fetchClub(),
  });

  useEffect(() => {
    if (!isLoading && !club) navigate({ to: "/onboarding" });
  }, [club, isLoading, navigate]);

  if (isLoading || !club) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <p className="animate-pulse text-muted-foreground">Chargement du club…</p>
      </div>
    );
  }

  const world = club.game_worlds as {
    name: string;
    game_date: string;
    status: string;
    season_number: number;
  } | null;

  const formatMoney = (v: number) =>
    new Intl.NumberFormat("fr-FR", {
      style: "currency",
      currency: "EUR",
      maximumFractionDigits: 0,
      notation: v >= 1_000_000 ? "compact" : "standard",
    }).format(v);

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-card/50">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4">
          <div className="flex items-center gap-3">
            <div
              className="flex size-10 items-center justify-center rounded-md font-display text-sm font-bold"
              style={{ backgroundColor: club.primary_color, color: club.secondary_color }}
            >
              {club.short_name}
            </div>
            <div>
              <h1 className="font-display text-lg font-semibold text-foreground">
                {club.name}
              </h1>
              <p className="text-xs text-muted-foreground">
                {world?.name} · Saison {world?.season_number}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <CalendarDays className="size-4" />
            {world &&
              new Date(`${world.game_date}T00:00:00Z`).toLocaleDateString("fr-FR", {
                day: "numeric",
                month: "long",
                year: "numeric",
                timeZone: "UTC",
              })}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            icon={<Trophy className="size-4 text-accent" />}
            label="Objectif du conseil"
            value={OBJECTIVE_LABELS[club.board_objective] ?? club.board_objective}
          />
          <StatCard
            icon={<Coins className="size-4 text-warning" />}
            label="Budget transferts"
            value={formatMoney(club.transfer_budget)}
          />
          <StatCard
            icon={<Landmark className="size-4 text-success" />}
            label="Trésorerie"
            value={formatMoney(club.balance)}
          />
          <StatCard
            icon={<Users className="size-4 text-primary" />}
            label="Supporters"
            value={new Intl.NumberFormat("fr-FR").format(club.supporters)}
          />
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="font-display">Prochaines étapes</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            <p>
              Votre club est prêt. Le championnat démarre — la simulation des journées,
              l'effectif détaillé, la tactique et le mercato arrivent dans les prochaines
              versions.
            </p>
            <p>
              <Link to="/" className="text-accent underline-offset-4 hover:underline">
                Retour à l'accueil
              </Link>
            </p>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <Card className="animate-in-up">
      <CardContent className="p-4">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {icon}
          {label}
        </div>
        <p className="mt-2 font-display text-lg font-semibold text-foreground">{value}</p>
      </CardContent>
    </Card>
  );
}
