// Centre de news : fil chronologique des événements du monde + palmarès
// des récompenses individuelles.

import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { CalendarDays, Medal, Newspaper, Trophy } from "lucide-react";
import { getNewsFeed, getSeasonAwards, NEWS_TYPE_LABELS } from "@/lib/news.functions";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const Route = createFileRoute("/_authenticated/news")({
  head: () => ({
    meta: [
      { title: "News — Matchday" },
      { name: "description", content: "Toute l'actualité de votre monde de jeu." },
    ],
  }),
  component: NewsPage,
});

const TYPE_STYLES: Record<string, string> = {
  matchday: "border-accent/40 bg-accent/10 text-accent",
  cup: "border-warning/40 bg-warning/10 text-warning",
  continental: "border-accent/40 bg-accent/10 text-accent",
  transfer: "border-primary/40 bg-primary/10 text-primary",
  award: "border-warning/40 bg-warning/10 text-warning",
  season_end: "border-success/40 bg-success/10 text-success",
  academy: "border-success/40 bg-success/10 text-success",
  retirement: "border-muted-foreground/40 bg-muted/40 text-muted-foreground",
  promotion: "border-success/40 bg-success/10 text-success",
};

const AWARD_LABELS: Record<string, string> = {
  top_scorer: "Meilleur buteur",
  top_assists: "Meilleur passeur",
  best_player: "Joueur de la saison",
  best_young: "Meilleur espoir",
};

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

function NewsPage() {
  const [tab, setTab] = useState<"feed" | "awards">("feed");
  return (
    <AppShell>
      <div className="mb-6 flex items-center gap-2 animate-in-up">
        <Button
          variant={tab === "feed" ? "default" : "outline"}
          size="sm"
          onClick={() => setTab("feed")}
        >
          <Newspaper className="size-4" />
          Actualités
        </Button>
        <Button
          variant={tab === "awards" ? "default" : "outline"}
          size="sm"
          onClick={() => setTab("awards")}
        >
          <Medal className="size-4" />
          Récompenses
        </Button>
      </div>
      {tab === "feed" ? <NewsFeed /> : <AwardsView />}
    </AppShell>
  );
}

function NewsFeed() {
  const fetchNews = useServerFn(getNewsFeed);
  const { data, isLoading } = useQuery({
    queryKey: ["news-feed"],
    queryFn: () => fetchNews(),
    refetchInterval: 30_000,
  });

  if (isLoading || !data) {
    return <p className="animate-pulse text-muted-foreground">Chargement des news…</p>;
  }

  if (data.items.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Aucune actualité pour l'instant — jouez votre première journée !
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {data.items.map((item) => (
        <Card key={item.id} className="animate-in-up">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-3">
              <span
                className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
                  TYPE_STYLES[item.type] ?? "border-border text-muted-foreground"
                }`}
              >
                {NEWS_TYPE_LABELS[item.type] ?? item.type}
              </span>
              <span className="flex items-center gap-1 font-mono text-xs text-muted-foreground">
                <CalendarDays className="size-3" />
                {fmtDate(item.created_at)}
              </span>
            </div>
            <CardTitle className="font-display text-base">{item.title}</CardTitle>
          </CardHeader>
          {item.body && (
            <CardContent>
              <p className="whitespace-pre-line text-sm text-muted-foreground">
                {item.body}
              </p>
            </CardContent>
          )}
        </Card>
      ))}
    </div>
  );
}

function AwardsView() {
  const fetchAwards = useServerFn(getSeasonAwards);
  const { data, isLoading } = useQuery({
    queryKey: ["season-awards"],
    queryFn: () => fetchAwards(),
  });

  if (isLoading || !data) {
    return <p className="animate-pulse text-muted-foreground">Chargement des trophées…</p>;
  }

  if (data.awards.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Les récompenses individuelles sont décernées en fin de saison.
      </p>
    );
  }

  const bySeason = new Map<string, typeof data.awards>();
  for (const award of data.awards) {
    const label = (award.season as { label: string } | null)?.label ?? "Saison";
    const list = bySeason.get(label) ?? [];
    list.push(award);
    bySeason.set(label, list);
  }

  return (
    <div className="space-y-6">
      {[...bySeason.entries()].map(([label, awards]) => (
        <div key={label}>
          <h2 className="mb-3 flex items-center gap-2 font-display text-sm font-semibold uppercase tracking-wider text-accent">
            <Trophy className="size-4" />
            Saison {label}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {awards.map((award) => {
              const player = award.player as {
                first_name: string;
                last_name: string;
              } | null;
              const awardClub = award.club as { name: string } | null;
              const isMine = award.club_id === data.clubId;
              const statLabel =
                award.category === "top_scorer"
                  ? `${award.stat_value} buts`
                  : award.category === "top_assists"
                    ? `${award.stat_value} passes`
                    : `${(award.stat_value / 100).toFixed(2).replace(".", ",")} de moyenne`;
              return (
                <Card
                  key={award.id}
                  className={`animate-in-up ${isMine ? "border-primary/50 glow-primary" : ""}`}
                >
                  <CardContent className="p-4">
                    <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-warning">
                      <Medal className="size-3.5" />
                      {AWARD_LABELS[award.category] ?? award.category}
                    </p>
                    <p className="mt-2 font-display text-base font-semibold">
                      {player ? `${player.first_name} ${player.last_name}` : "—"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {awardClub?.name} · {statLabel}
                    </p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
