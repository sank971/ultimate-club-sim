// Centre de formation : prospects détectés chaque semaine, croissance
// naturelle et promotion en équipe première.

import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { ArrowUpCircle, GraduationCap, Sparkles, XCircle } from "lucide-react";
import { toast } from "sonner";
import { getAcademy, promoteProspect, releaseProspect } from "@/lib/academy.functions";
import { ageAt } from "@/lib/format";
import { POSITION_LABELS, type PositionCode } from "@/engine/positions";
import { AppShell } from "@/components/AppShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const Route = createFileRoute("/_authenticated/formation")({
  head: () => ({
    meta: [
      { title: "Centre de formation — Matchday" },
      {
        name: "description",
        content:
          "Centre de formation : détectez de jeunes prospects, suivez leur potentiel et promouvez-les en équipe première.",
      },
    ],
  }),
  component: AcademyPage,
});

type Academy = NonNullable<Awaited<ReturnType<typeof getAcademy>>>;
type Prospect = Academy["available"][number];

function AcademyPage() {
  const fetchAcademy = useServerFn(getAcademy);
  const promoteFn = useServerFn(promoteProspect);
  const releaseFn = useServerFn(releaseProspect);
  const queryClient = useQueryClient();

  const { data } = useSuspenseQuery({
    queryKey: ["academy"],
    queryFn: () => fetchAcademy(),
  });

  const promoteMutation = useMutation({
    mutationFn: (prospectId: string) => promoteFn({ data: { prospectId } }),
    onSuccess: async (res) => {
      toast.success(`${res.name} signe en équipe première !`);
      await queryClient.invalidateQueries({ queryKey: ["academy"] });
      await queryClient.invalidateQueries({ queryKey: ["squad"] });
    },
    onError: (e) =>
      toast.error(e instanceof Error ? e.message : "Promotion impossible."),
  });

  const releaseMutation = useMutation({
    mutationFn: (prospectId: string) => releaseFn({ data: { prospectId } }),
    onSuccess: async (res) => {
      toast.info(`${res.name} a quitté le centre de formation.`);
      await queryClient.invalidateQueries({ queryKey: ["academy"] });
    },
    onError: (e) =>
      toast.error(e instanceof Error ? e.message : "Action impossible."),
  });

  if (!data) {
    return (
      <AppShell>
        <p className="text-muted-foreground">Aucun club géré.</p>
      </AppShell>
    );
  }

  const busy = promoteMutation.isPending || releaseMutation.isPending;

  return (
    <AppShell>
      <div className="mb-6 animate-in-up">
        <h1 className="font-display text-2xl font-bold tracking-tight">
          Centre de formation
        </h1>
        <p className="text-sm text-muted-foreground">
          {data.available.length} prospect(s) · nouvelles détections chaque semaine
        </p>
      </div>

      <Card className="mb-4 border-border bg-card">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <GraduationCap className="size-4 text-primary" />
            Comment ça marche
          </CardTitle>
        </CardHeader>
        <CardContent className="text-xs leading-relaxed text-muted-foreground">
          Chaque semaine, vos recruteurs peuvent détecter un jeune de 15 à 17 ans
          (6 prospects maximum). Ils progressent naturellement jusqu'à 19 ans, puis
          c'est l'entraînement en équipe première qui prend le relais. Le{" "}
          <strong>potentiel</strong> est le niveau maximum qu'un joueur peut atteindre
          — les <span className="text-accent">pépites</span> (80+) sont rares, ne les
          laissez pas filer.
        </CardContent>
      </Card>

      {data.available.length === 0 ? (
        <Card className="border-border bg-card">
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Aucun prospect pour le moment — jouez des journées pour alimenter le
            centre de formation.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.available.map((p) => (
            <ProspectCard
              key={p.id}
              prospect={p}
              gameDate={data.gameDate}
              busy={busy}
              onPromote={() => promoteMutation.mutate(p.id)}
              onRelease={() => releaseMutation.mutate(p.id)}
            />
          ))}
        </div>
      )}

      {data.promoted.length > 0 && (
        <section className="mt-8 animate-in-up">
          <h2 className="mb-3 font-mono text-xs tracking-[0.25em] text-accent">
            PROMUS EN ÉQUIPE PREMIÈRE
          </h2>
          <div className="overflow-hidden rounded-lg border border-border">
            {data.promoted.map((p, i) => (
              <div
                key={p.id}
                className={`flex items-center justify-between px-4 py-2.5 text-sm ${
                  i % 2 === 1 ? "bg-card/40" : "bg-card/70"
                }`}
              >
                <span className="text-foreground">
                  {p.first_name} {p.last_name}
                  <span className="ml-2 text-xs text-muted-foreground">
                    {p.primary_position} · promu le {p.promoted_on}
                  </span>
                </span>
                {p.promoted_player_id && (
                  <Button variant="ghost" size="sm" asChild>
                    <Link to="/joueur/$playerId" params={{ playerId: p.promoted_player_id }}>
                      Voir la fiche
                    </Link>
                  </Button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </AppShell>
  );
}

function ProspectCard({
  prospect: p,
  gameDate,
  busy,
  onPromote,
  onRelease,
}: {
  prospect: Prospect;
  gameDate: string;
  busy: boolean;
  onPromote: () => void;
  onRelease: () => void;
}) {
  const isGem = p.potential >= 80;
  return (
    <Card className="animate-in-up border-border bg-card/70">
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="truncate font-medium text-foreground">
                {p.first_name} {p.last_name}
              </p>
              {isGem && (
                <Badge className="border-accent/40 bg-accent/15 text-[10px] text-accent">
                  <Sparkles className="mr-1 size-3" />
                  Pépite
                </Badge>
              )}
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {POSITION_LABELS[p.primary_position as PositionCode] ?? p.primary_position}
              {" · "}
              {ageAt(p.birth_date, gameDate)} ans · {p.nationality}
            </p>
          </div>
          <span className="flex size-10 shrink-0 items-center justify-center rounded-md border border-border font-display text-lg font-bold text-foreground">
            {p.overall}
          </span>
        </div>

        <div className="mt-3">
          <div className="flex items-center justify-between font-mono text-[10px] tracking-widest text-muted-foreground">
            <span>POTENTIEL</span>
            <span className="text-accent">
              {p.overall} → {p.potential}
            </span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-accent transition-all"
              style={{ width: `${Math.min(100, (p.overall / p.potential) * 100)}%` }}
            />
          </div>
        </div>

        <div className="mt-4 flex gap-2">
          <Button size="sm" className="flex-1" disabled={busy} onClick={onPromote}>
            <ArrowUpCircle className="mr-1 size-4" />
            Promouvoir
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={onRelease}>
            <XCircle className="mr-1 size-4" />
            Libérer
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
