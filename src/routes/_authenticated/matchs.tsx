import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Globe2, Trophy } from "lucide-react";
import {
  getClubCalendar,
  getSeasonOverview,
  getCupOverview,
  getContinentalOverview,
  getMatchDetail,
} from "@/lib/matchday.functions";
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
type CupOverview = NonNullable<Awaited<ReturnType<typeof getCupOverview>>>;
type CupMatchRow = CupOverview["matches"][number];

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
  substitution: "🔁",
  tactic_change: "📋",
};

function MatchesPage() {
  const [tab, setTab] = useState<"calendar" | "league" | "cup" | "continental">("calendar");

  return (
    <AppShell>
      <div className="mb-6 flex items-center gap-2 animate-in-up">
        <Button
          variant={tab === "calendar" ? "default" : "outline"}
          size="sm"
          onClick={() => setTab("calendar")}
        >
          <CalendarDays className="size-4" />
          Mon calendrier
        </Button>
        <Button
          variant={tab === "league" ? "default" : "outline"}
          size="sm"
          onClick={() => setTab("league")}
        >
          Championnat
        </Button>
        <Button
          variant={tab === "cup" ? "default" : "outline"}
          size="sm"
          onClick={() => setTab("cup")}
        >
          <Trophy className="size-4" />
          Coupe de Francie
        </Button>
        <Button
          variant={tab === "continental" ? "default" : "outline"}
          size="sm"
          onClick={() => setTab("continental")}
        >
          <Globe2 className="size-4" />
          Ligue Continentale
        </Button>
      </div>
      {tab === "calendar" ? (
        <ClubCalendarView />
      ) : tab === "league" ? (
        <LeagueView />
      ) : tab === "cup" ? (
        <CupView />
      ) : (
        <ContinentalView />
      )}
    </AppShell>
  );
}

type ClubCalendar = NonNullable<Awaited<ReturnType<typeof getClubCalendar>>>;
type CalendarMatch = ClubCalendar["matches"][number];

function ClubCalendarView() {
  const fetchCalendar = useServerFn(getClubCalendar);
  const { data, isLoading } = useQuery({
    queryKey: ["club-calendar"],
    queryFn: () => fetchCalendar(),
  });
  const [openMatchId, setOpenMatchId] = useState<string | null>(null);

  if (isLoading || !data) {
    return <p className="animate-pulse text-muted-foreground">Chargement du calendrier…</p>;
  }

  const played = data.matches.filter((match) => match.status === "played").reverse();
  const upcoming = data.matches.filter((match) => match.status !== "played");

  return (
    <>
      <div className="mb-6 animate-in-up">
        <h1 className="font-display text-2xl font-semibold">Calendrier de mon équipe</h1>
        <p className="text-sm text-muted-foreground">
          {data.seasonLabel ?? "Saison en cours"} · Toutes compétitions
        </p>
      </div>

      {data.matches.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          Aucun match n'est encore programmé.
        </p>
      ) : (
        <div className="grid gap-8 lg:grid-cols-2">
          <CalendarSection title="Matchs passés" count={played.length} empty="Aucun match joué.">
            {played.map((match) => (
              <CalendarMatchCard
                key={match.id}
                match={match}
                clubId={data.clubId}
                open={openMatchId === match.id}
                onToggle={() => setOpenMatchId(openMatchId === match.id ? null : match.id)}
              />
            ))}
          </CalendarSection>
          <CalendarSection title="À venir" count={upcoming.length} empty="Aucun match à venir.">
            {upcoming.map((match) => (
              <CalendarMatchCard
                key={match.id}
                match={match}
                clubId={data.clubId}
                open={false}
                onToggle={() => undefined}
              />
            ))}
          </CalendarSection>
        </div>
      )}
    </>
  );
}

function CalendarSection({
  title,
  count,
  empty,
  children,
}: {
  title: string;
  count: number;
  empty: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-accent">
          {title}
        </h2>
        <span className="rounded-full bg-secondary px-2 py-0.5 font-mono text-xs text-muted-foreground">
          {count}
        </span>
      </div>
      <div className="space-y-2">
        {count ? children : <p className="text-sm text-muted-foreground">{empty}</p>}
      </div>
    </section>
  );
}

function CalendarMatchCard({
  match,
  clubId,
  open,
  onToggle,
}: {
  match: CalendarMatch;
  clubId: string;
  open: boolean;
  onToggle: () => void;
}) {
  const home = match.home as { name: string; short_name: string } | null;
  const away = match.away as { name: string; short_name: string } | null;
  const competition = match.competition as { name: string; type: string } | null;
  const played = match.status === "played";
  const isHome = match.home_club_id === clubId;
  const opponent = isHome ? away : home;
  const clubScore = isHome ? match.home_score : match.away_score;
  const opponentScore = isHome ? match.away_score : match.home_score;
  const result =
    played && clubScore != null && opponentScore != null
      ? clubScore > opponentScore
        ? "Victoire"
        : clubScore < opponentScore
          ? "Défaite"
          : "Nul"
      : null;
  const resultClass =
    result === "Victoire"
      ? "bg-emerald-500/15 text-emerald-400"
      : result === "Défaite"
        ? "bg-destructive/15 text-destructive"
        : "bg-secondary text-muted-foreground";
  const date = new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(`${match.scheduled_date}T12:00:00`));

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card/70 animate-in-up">
      <button className="w-full p-4 text-left" disabled={!played} onClick={onToggle}>
        <div className="mb-3 flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            {date} · {competition?.name ?? "Compétition"}
          </span>
          <span className="shrink-0">{isHome ? "Domicile" : "Extérieur"}</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="min-w-0 flex-1 truncate font-semibold">
            {opponent?.name ?? "Adversaire"}
          </span>
          {played ? (
            <>
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${resultClass}`}>
                {result}
              </span>
              <span className="font-display text-lg font-bold">
                {clubScore} - {opponentScore}
              </span>
              <ChevronDown
                className={`size-4 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
              />
            </>
          ) : (
            <span className="rounded-full bg-primary/15 px-2.5 py-1 text-xs font-semibold text-primary">
              À venir
            </span>
          )}
        </div>
      </button>
      {open && played && <MatchDetail matchId={match.id} />}
    </div>
  );
}

function LeagueView() {
  const fetchOverview = useServerFn(getSeasonOverview);
  const { data, isLoading } = useQuery({
    queryKey: ["season-overview"],
    queryFn: () => fetchOverview(),
  });
  const [selectedMatchday, setSelectedMatchday] = useState<number | null>(null);
  const [openMatchId, setOpenMatchId] = useState<string | null>(null);

  if (isLoading || !data) {
    return <p className="animate-pulse text-muted-foreground">Chargement des matchs…</p>;
  }

  const maxMatchday = Math.max(...data.matches.map((m) => m.matchday), 1);
  const matchday = selectedMatchday ?? Math.max(data.season.current_matchday, 1);
  const dayMatches = data.matches.filter((m) => m.matchday === matchday);

  return (
    <>
      <div className="mb-6 flex items-center justify-between animate-in-up">
        <div>
          <h1 className="font-display text-2xl font-semibold">Championnat</h1>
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
            userClubId={data.clubId}
            highlight={m.home_club_id === data.clubId || m.away_club_id === data.clubId}
            open={openMatchId === m.id}
            onToggle={() => setOpenMatchId(openMatchId === m.id ? null : m.id)}
          />
        ))}
      </div>
    </>
  );
}

type ContinentalOverview = NonNullable<Awaited<ReturnType<typeof getContinentalOverview>>>;
type ContinentalMatchRow = Extract<ContinentalOverview, { exists: true }>["matches"][number];

function ContinentalView() {
  const fetchContinental = useServerFn(getContinentalOverview);
  const { data, isLoading } = useQuery({
    queryKey: ["continental-overview"],
    queryFn: () => fetchContinental(),
  });
  const [openMatchId, setOpenMatchId] = useState<string | null>(null);

  if (isLoading) {
    return (
      <p className="animate-pulse text-muted-foreground">Chargement de la Ligue Continentale…</p>
    );
  }
  if (!data || !data.exists) {
    return (
      <p className="text-sm text-muted-foreground">
        La Ligue Continentale démarre à la journée 3 du championnat. Les 8 meilleurs clubs de la
        saison précédente sont qualifiés.
      </p>
    );
  }

  const winnerClub = data.winnerId
    ? (() => {
        const final = data.matches.find((m) => m.matchday === 5 && m.status === "played");
        const side = final
          ? final.home_club_id === data.winnerId
            ? final.home
            : final.away
          : null;
        return (side as { name: string } | null)?.name ?? null;
      })()
    : null;

  const knockoutRounds = [...new Set(data.knockout.map((m) => m.matchday))].sort((a, b) => a - b);

  return (
    <>
      <div className="mb-6 animate-in-up">
        <h1 className="font-display text-2xl font-semibold">{data.name}</h1>
        <p className="text-sm text-muted-foreground">
          {data.season.label}
          {data.userQualified ? " · Votre club est qualifié" : " · Votre club n'est pas qualifié"}
        </p>
      </div>

      {winnerClub && (
        <div className="mb-6 rounded-lg border border-warning/50 bg-warning/10 px-4 py-3 animate-in-up">
          <p className="flex items-center gap-2 font-display font-semibold text-warning">
            <Trophy className="size-4" />
            {winnerClub} remporte la {data.name} !
          </p>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {data.groupTables.map((group) => (
          <div
            key={group.groupName}
            className="overflow-hidden rounded-lg border border-border bg-card/70 animate-in-up"
          >
            <h2 className="border-b border-border px-4 py-2 font-display text-sm font-semibold uppercase tracking-wider text-accent">
              Groupe {group.groupName}
            </h2>
            <table className="w-full text-sm">
              <tbody>
                {group.table.map((row, i) => {
                  const c = group.clubs.find((cl) => cl.id === row.clubId);
                  const isMe = row.clubId === data.clubId;
                  const qualified = i < 2;
                  return (
                    <tr
                      key={row.clubId}
                      className={isMe ? "bg-primary/10 font-semibold" : undefined}
                    >
                      <td
                        className={`py-1.5 pl-4 font-mono text-xs ${
                          qualified ? "text-accent" : "text-muted-foreground"
                        }`}
                      >
                        {i + 1}
                      </td>
                      <td className="py-1.5">{c?.short_name ?? "—"}</td>
                      <td className="py-1.5 text-center font-mono text-xs text-muted-foreground">
                        {row.played}
                      </td>
                      <td className="py-1.5 text-center font-mono text-xs text-muted-foreground">
                        {row.goalsFor}:{row.goalsAgainst}
                      </td>
                      <td className="py-1.5 pr-4 text-right font-mono font-semibold">
                        {row.points}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}
      </div>

      {knockoutRounds.length > 0 && (
        <div className="mt-6">
          {knockoutRounds.map((round) => (
            <div key={round} className="mb-6">
              <h2 className="mb-2 font-display text-sm font-semibold uppercase tracking-wider text-accent">
                {data.roundLabels[round] ?? `Tour ${round}`}
              </h2>
              <div className="space-y-2">
                {data.knockout
                  .filter((m) => m.matchday === round)
                  .map((m) => (
                    <CupMatchCard
                      key={m.id}
                      match={m as unknown as CupMatchRow}
                      userClubId={data.clubId}
                      highlight={m.home_club_id === data.clubId || m.away_club_id === data.clubId}
                      open={openMatchId === m.id}
                      onToggle={() => setOpenMatchId(openMatchId === m.id ? null : m.id)}
                    />
                  ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function CupView() {
  const fetchCup = useServerFn(getCupOverview);
  const { data, isLoading } = useQuery({
    queryKey: ["cup-overview"],
    queryFn: () => fetchCup(),
  });
  const [openMatchId, setOpenMatchId] = useState<string | null>(null);

  if (isLoading) {
    return <p className="animate-pulse text-muted-foreground">Chargement de la coupe…</p>;
  }
  if (!data) {
    return (
      <p className="text-sm text-muted-foreground">
        La Coupe de Francie démarre à la journée 5 du championnat.
      </p>
    );
  }

  const rounds = [...new Set(data.matches.map((m) => m.matchday))].sort((a, b) => b - a);
  const winnerClub = data.winnerId
    ? (() => {
        const final = data.matches.find((m) => m.matchday === 4 && m.status === "played");
        const side = final
          ? final.home_club_id === data.winnerId
            ? final.home
            : final.away
          : null;
        return (side as { name: string } | null)?.name ?? null;
      })()
    : null;

  return (
    <>
      <div className="mb-6 animate-in-up">
        <h1 className="font-display text-2xl font-semibold">Coupe de Francie</h1>
        <p className="text-sm text-muted-foreground">
          {data.season.label}
          {data.userEliminated && !winnerClub && " · Votre club est éliminé"}
        </p>
      </div>

      {winnerClub && (
        <div className="mb-6 rounded-lg border border-warning/50 bg-warning/10 px-4 py-3 animate-in-up">
          <p className="flex items-center gap-2 font-display font-semibold text-warning">
            <Trophy className="size-4" />
            {winnerClub} remporte la Coupe de Francie !
          </p>
        </div>
      )}

      {rounds.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Le tirage du premier tour aura lieu à la journée 5 du championnat.
        </p>
      ) : (
        rounds.map((round) => {
          const roundMatches = data.matches.filter((m) => m.matchday === round);
          return (
            <div key={round} className="mb-6">
              <h2 className="mb-2 font-display text-sm font-semibold uppercase tracking-wider text-accent">
                {data.roundLabels[round] ?? `Tour ${round}`}
              </h2>
              <div className="space-y-2">
                {roundMatches.map((m) => (
                  <CupMatchCard
                    key={m.id}
                    match={m}
                    userClubId={data.clubId}
                    highlight={m.home_club_id === data.clubId || m.away_club_id === data.clubId}
                    open={openMatchId === m.id}
                    onToggle={() => setOpenMatchId(openMatchId === m.id ? null : m.id)}
                  />
                ))}
              </div>
            </div>
          );
        })
      )}
    </>
  );
}

function cupWinner(match: CupMatchRow): string | null {
  if (match.status !== "played" || match.home_score == null || match.away_score == null)
    return null;
  if (match.home_score > match.away_score) return match.home_club_id;
  if (match.away_score > match.home_score) return match.away_club_id;
  const pens = (match.stats as { _penalties?: { home: number; away: number } } | null)?._penalties;
  if (!pens) return null;
  return pens.home > pens.away ? match.home_club_id : match.away_club_id;
}

function CupMatchCard({
  match,
  userClubId,
  highlight,
  open,
  onToggle,
}: {
  match: CupMatchRow;
  userClubId: string;
  highlight: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const home = match.home as { name: string; short_name: string } | null;
  const away = match.away as { name: string; short_name: string } | null;
  const played = match.status === "played";
  const winner = cupWinner(match);
  const pens = (match.stats as { _penalties?: { home: number; away: number } } | null)?._penalties;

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
        <span
          className={`flex-1 truncate text-right ${
            match.home_club_id === userClubId
              ? "font-bold text-foreground"
              : played && winner === match.home_club_id
                ? "font-semibold text-foreground"
                : "font-medium text-muted-foreground"
          }`}
        >
          {home?.name}
        </span>
        <span className="w-20 shrink-0 text-center font-display text-lg font-bold">
          {played ? `${match.home_score} - ${match.away_score}` : "—"}
        </span>
        <span
          className={`flex-1 truncate ${
            match.away_club_id === userClubId
              ? "font-bold text-foreground"
              : played && winner === match.away_club_id
                ? "font-semibold text-foreground"
                : "font-medium text-muted-foreground"
          }`}
        >
          {away?.name}
        </span>
        {played && pens && (
          <span className="shrink-0 font-mono text-xs text-accent">
            {pens.home}-{pens.away} tab
          </span>
        )}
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

function MatchCard({
  match,
  userClubId,
  highlight,
  open,
  onToggle,
}: {
  match: MatchRow;
  userClubId: string;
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
        <span
          className={`flex-1 truncate text-right text-foreground ${
            match.home_club_id === userClubId ? "font-bold" : "font-medium"
          }`}
        >
          {home?.name}
        </span>
        <span className="w-16 shrink-0 text-center font-display text-lg font-bold">
          {played ? `${match.home_score} - ${match.away_score}` : "—"}
        </span>
        <span
          className={`flex-1 truncate text-foreground ${
            match.away_club_id === userClubId ? "font-bold" : "font-medium"
          }`}
        >
          {away?.name}
        </span>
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
