import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { getSeasonOverview, getMatchDetail } from "@/lib/matchday.functions";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/matchs")({
  head: () => ({
    meta: [
      { title: "Matchs — Matchday" },
      { name: "description", content: "Calendrier, résultats et détails des matchs." },
    ],
  }),
  component: MatchesPage,
});

type Overview = NonNullable<Awaited<ReturnType<typeof getSeasonOverview>>>;
type MatchRow = Overview["matches"][number];

const EVENT_ICONS: Record<string, string> = {
  goal: "⚽",
  penalty_goal: "⚽",
  penalty_missed: "❌",
  shot_saved: "🧤",
  shot_off_target: "🎯",
  shot_blocked: "🛡️",
  yellow_card: "🟨",
  red_card: "🟥",
  injury: "🩹",
};

function MatchesPage() {
  const fetchOverview = useServerFn(getSeasonOverview);
  const { data, isLoading } = useQuery({
    queryKey: ["season-overview"],
    queryFn: () => fetchOverview(),
  });
  const [selectedMatchday, setSelectedMatchday] = useState<number | null>(null);
  const [openMatchId, setOpenMatchId] = useState<string | null>(null);

  if (isLoading || !data) {
    return (
      <AppShell>
        <p className="animate-pulse text-muted-foreground">Chargement des matchs…</p>
      </AppShell>
    );
  }

  const maxMatchday = Math.max(...data.matches.map((m) => m.matchday), 1);
  const matchday = selectedMatchday ?? Math.max(data.season.current_matchday, 1);
  const dayMatches = data.matches.filter((m) => m.matchday === matchday);

  return (
    <AppShell>
      <div className="mb-6 flex items-center justify-between animate-in-up">
        <div>
          <h1 className="font-display text-2xl font-semibold">Matchs</h1>
          <p className="text-sm text-muted-foreground">
            {data.season.label} · Journée {data.season.current_matchday} jouée
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            disabled={matchday <= 1}
            onClick={() => setSelectedMatchday(matchday - 1)}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <span className="w-24 text-center font-mono text-sm">J{matchday}</span>
          <Button
            variant="outline"
            size="icon"
            disabled={matchday >= maxMatchday}
            onClick={() => setSelectedMatchday(matchday + 1)}
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>
      </div>

      <div className="space-y-2">
        {dayMatches.map((m) => (
          <MatchCard
            key={m.id}
            match={m}
            highlight={m.home_club_id === data.clubId || m.away_club_id === data.clubId}
            open={openMatchId === m.id}
            onToggle={() => setOpenMatchId(openMatchId === m.id ? null : m.id)}
          />
        ))}
      </div>
    </AppShell>
  );
}

function MatchCard({
  match,
  highlight,
  open,
  onToggle,
}: {
  match: MatchRow;
  highlight: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const home = match.home as { name: string; short_name: string } | null;
  const away = match.away as { name: string; short_name: string } | null;
  const played = match.status === "played";

  return (
    <div
      className={`overflow-hidden rounded-lg border animate-in-up ${
        highlight ? "border-primary/50 glow-primary" : "border-border"
      } bg-card/70`}
    >
      <button
        className="flex w-full items-center gap-3 px-4 py-3 text-left"
        onClick={onToggle}
        disabled={!played}
      >
        <span className="flex-1 truncate text-right font-medium text-foreground">
          {home?.name}
        </span>
        <span className="w-16 shrink-0 text-center font-display text-lg font-bold">
          {played ? `${match.home_score} - ${match.away_score}` : "—"}
        </span>
        <span className="flex-1 truncate font-medium text-foreground">{away?.name}</span>
        {played && (
          <ChevronDown
            className={`size-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
          />
        )}
      </button>
      {open && played && <MatchDetail matchId={match.id} />}
    </div>
  );
}

function MatchDetail({ matchId }: { matchId: string }) {
  const fetchDetail = useServerFn(getMatchDetail);
  const { data } = useQuery({
    queryKey: ["match-detail", matchId],
    queryFn: () => fetchDetail({ data: { matchId } }),
  });

  if (!data) {
    return <p className="px-4 pb-3 text-xs text-muted-foreground">Chargement…</p>;
  }

  const { match, events } = data;
  return (
    <div className="border-t border-border px-4 py-3">
      <div className="mb-3 flex gap-6 font-mono text-xs text-muted-foreground">
        <span>
          xG : <span className="text-accent">{match.home_xg ?? "—"}</span> /{" "}
          <span className="text-accent">{match.away_xg ?? "—"}</span>
        </span>
        <span>
          Possession : {match.possession_home ?? "—"}% /{" "}
          {match.possession_home != null ? 100 - match.possession_home : "—"}%
        </span>
      </div>
      {events.length === 0 ? (
        <p className="text-xs text-muted-foreground">Aucun événement notable.</p>
      ) : (
        <ul className="space-y-1">
          {events.map((e) => (
            <li key={e.id} className="flex items-baseline gap-2 text-sm">
              <span className="w-8 shrink-0 text-right font-mono text-xs text-muted-foreground">
                {e.minute}'
              </span>
              <span>{EVENT_ICONS[e.type] ?? "•"}</span>
              <span className="text-foreground/90">{e.detail}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
