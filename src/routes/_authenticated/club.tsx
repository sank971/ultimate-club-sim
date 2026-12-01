import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  ArrowRight,
  CalendarDays,
  Coins,
  Gauge,
  Landmark,
  Loader2,
  Newspaper,
  Play,
  Trophy,
  Users,
} from "lucide-react";
import { getMyClub } from "@/lib/world.functions";
import {
  getClubCalendar,
  getContinentalOverview,
  getCupOverview,
  getSeasonOverview,
  playMatchday,
} from "@/lib/matchday.functions";
import { answerPressInterview, getPressRoom } from "@/lib/press.functions";
import { getNewsFeed, NEWS_TYPE_LABELS } from "@/lib/news.functions";
import { AppShell } from "@/components/AppShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from "@/components/ui/carousel";
import { FORMATIONS } from "@/engine/positions";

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

const formatMoney = (v: number) =>
  new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
    notation: "compact",
  }).format(v);

function ClubDashboard() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fetchClub = useServerFn(getMyClub);
  const fetchOverview = useServerFn(getSeasonOverview);
  const fetchCalendar = useServerFn(getClubCalendar);
  const fetchNews = useServerFn(getNewsFeed);
  const fetchCup = useServerFn(getCupOverview);
  const fetchContinental = useServerFn(getContinentalOverview);
  const playFn = useServerFn(playMatchday);
  const [playing, setPlaying] = useState(false);

  const { data: club, isLoading } = useQuery({
    queryKey: ["my-club"],
    queryFn: () => fetchClub(),
  });
  const { data: overview } = useQuery({
    queryKey: ["season-overview"],
    queryFn: () => fetchOverview(),
    enabled: !!club,
  });
  const { data: calendar, isLoading: isCalendarLoading } = useQuery({
    queryKey: ["club-calendar"],
    queryFn: () => fetchCalendar(),
    enabled: !!club,
  });
  const { data: news, isLoading: isNewsLoading } = useQuery({
    queryKey: ["news-feed"],
    queryFn: () => fetchNews(),
    enabled: !!club,
    refetchInterval: 30_000,
  });
  const { data: cup } = useQuery({
    queryKey: ["cup-overview"],
    queryFn: () => fetchCup(),
    enabled: !!club,
  });
  const { data: continental } = useQuery({
    queryKey: ["continental-overview"],
    queryFn: () => fetchContinental(),
    enabled: !!club,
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
    season_number: number;
  } | null;

  const handlePlay = async () => {
    setPlaying(true);
    try {
      const summary = await playFn();
      if (summary.kind === "rollover") {
        toast.success(
          `Saison ${summary.previousLabel} terminée : ${summary.championName} champion ! Vous finissez ${summary.userRank}e (objectif ${summary.objectiveMet ? "atteint" : "manqué"}, prime ${formatMoney(summary.userPrize)}).`,
          { duration: 8000 },
        );
        if (summary.continentalWinnerName) {
          toast.success(`${summary.continentalWinnerName} remporte la Ligue Continentale !`, {
            duration: 6000,
          });
        }
        const AWARD_LABELS: Record<string, string> = {
          top_scorer: "Meilleur buteur",
          top_assists: "Meilleur passeur",
          best_player: "Joueur de la saison",
          best_young: "Meilleur espoir",
        };
        for (const award of summary.awards) {
          toast.info(
            `${AWARD_LABELS[award.category] ?? award.category} : ${award.playerName} (${award.clubName})`,
            { duration: 6000 },
          );
        }
        toast.info(`La saison ${summary.newLabel} démarre. Bonne chance !`);
      } else {
        const r = summary.userResult;
        if (r) {
          const isHome = r.homeClubId === club.id;
          const my = isHome ? r.homeScore : r.awayScore;
          const opp = isHome ? r.awayScore : r.homeScore;
          const opponent = isHome ? r.awayShort : r.homeShort;
          toast.success(`Journée ${summary.matchday} : ${my}-${opp} contre ${opponent}`);
        } else {
          toast.success(`Journée ${summary.matchday} simulée`);
        }
        if (summary.userCupResult) {
          const c = summary.userCupResult.summary;
          const isHome = c.homeClubId === club.id;
          const my = isHome ? c.homeScore : c.awayScore;
          const opp = isHome ? c.awayScore : c.homeScore;
          const opponent = isHome ? c.awayShort : c.homeShort;
          const pens = c.penalties
            ? ` (${isHome ? c.penalties.home : c.penalties.away}-${isHome ? c.penalties.away : c.penalties.home} tab)`
            : "";
          if (summary.userCupResult.qualified) {
            toast.success(
              `Coupe (${summary.cupRoundLabel}) : qualification ${my}-${opp}${pens} contre ${opponent} !`,
            );
          } else {
            toast.error(
              `Coupe (${summary.cupRoundLabel}) : élimination ${my}-${opp}${pens} contre ${opponent}.`,
            );
          }
        }
        if (summary.userContinentalResult) {
          const c = summary.userContinentalResult.summary;
          const isHome = c.homeClubId === club.id;
          const my = isHome ? c.homeScore : c.awayScore;
          const opp = isHome ? c.awayScore : c.homeScore;
          const opponent = isHome ? c.awayShort : c.homeShort;
          const outcome = summary.userContinentalResult.outcome;
          if (outcome === "qualified") {
            toast.success(
              `Ligue Continentale (${summary.continentalRoundLabel}) : qualification ${my}-${opp} contre ${opponent} !`,
            );
          } else if (outcome === "eliminated") {
            toast.error(
              `Ligue Continentale (${summary.continentalRoundLabel}) : élimination ${my}-${opp} contre ${opponent}.`,
            );
          } else {
            toast.info(
              `Ligue Continentale (${summary.continentalRoundLabel}) : ${my}-${opp} contre ${opponent}.`,
            );
          }
        }
        if (summary.userFinances) {
          const f = summary.userFinances;
          toast.info(
            `Semaine : ${f.ticketing > 0 ? `+${formatMoney(f.ticketing)} billetterie · ` : ""}−${formatMoney(f.wages)} salaires`,
          );
        }
        if (summary.shirtSales) {
          const sales = summary.shirtSales;
          toast.success(
            `Boutique : +${formatMoney(sales.revenue)} (${sales.shirts} maillots${sales.topSeller ? `, ${sales.topSeller} en tête` : ""})`,
          );
        }
        if (summary.incomingOffers > 0) {
          toast.info(
            `${summary.incomingOffers} offre(s) reçue(s) pour vos joueurs — onglet Transferts`,
          );
        }
        if (summary.training.improved.length > 0 || summary.training.injuries.length > 0) {
          const parts: string[] = [];
          if (summary.training.improved.length > 0) {
            parts.push(
              `${summary.training.improved.length} joueur(s) progressent à l'entraînement`,
            );
          }
          if (summary.training.injuries.length > 0) {
            parts.push(`blessure à l'entraînement : ${summary.training.injuries.join(", ")}`);
          }
          toast.info(`Entraînement : ${parts.join(" · ")}`);
        }
        if (summary.academyIntake.length > 0) {
          toast.success(
            summary.academyIntake.length === 1
              ? `${summary.academyIntake[0]} rejoint votre centre de formation !`
              : `${summary.academyIntake.length} nouveaux prospects rejoignent votre centre de formation : ${summary.academyIntake.join(", ")}.`,
            { duration: 6000 },
          );
        }
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["season-overview"] }),
        queryClient.invalidateQueries({ queryKey: ["club-calendar"] }),
        queryClient.invalidateQueries({ queryKey: ["my-club"] }),
        queryClient.invalidateQueries({ queryKey: ["squad"] }),
        queryClient.invalidateQueries({ queryKey: ["finances"] }),
        queryClient.invalidateQueries({ queryKey: ["transfer-market"] }),
        queryClient.invalidateQueries({ queryKey: ["notifications"] }),
        queryClient.invalidateQueries({ queryKey: ["training"] }),
        queryClient.invalidateQueries({ queryKey: ["academy"] }),
        queryClient.invalidateQueries({ queryKey: ["news-feed"] }),
        queryClient.invalidateQueries({ queryKey: ["press-room"] }),
      ]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Simulation impossible.");
    } finally {
      setPlaying(false);
    }
  };

  const nextMatch = overview?.matches.find(
    (m) => m.status === "scheduled" && (m.home_club_id === club.id || m.away_club_id === club.id),
  );
  const lastMatch = calendar?.matches
    .filter((match) => match.status === "played")
    .sort((a, b) => b.scheduled_date.localeCompare(a.scheduled_date))[0];
  const lastHome = lastMatch?.home as { name: string; short_name: string } | null | undefined;
  const lastAway = lastMatch?.away as { name: string; short_name: string } | null | undefined;
  const lastIsHome = lastMatch?.home_club_id === club.id;
  const lastGoalsFor = lastMatch
    ? lastIsHome
      ? lastMatch.home_score
      : lastMatch.away_score
    : null;
  const lastGoalsAgainst = lastMatch
    ? lastIsHome
      ? lastMatch.away_score
      : lastMatch.home_score
    : null;
  const lastResult =
    lastGoalsFor == null || lastGoalsAgainst == null
      ? null
      : lastGoalsFor > lastGoalsAgainst
        ? "Victoire"
        : lastGoalsFor < lastGoalsAgainst
          ? "Défaite"
          : "Nul";

  const standingSummary = (clubId: string) => {
    const standing = overview?.standings.find((item) => item.club_id === clubId);
    const position = overview?.standings.findIndex((item) => item.club_id === clubId) ?? -1;
    if (!standing || position < 0) return "Classement indisponible";
    const rankLabel = position === 0 ? "1er" : `${position + 1}e`;
    return `${rankLabel} · ${standing.won} V ${standing.drawn} N ${standing.lost} D`;
  };

  return (
    <AppShell>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 animate-in-up">
        <div className="flex items-center gap-3">
          <div
            className="flex size-12 items-center justify-center rounded-md font-display text-base font-bold"
            style={{ backgroundColor: club.primary_color, color: club.secondary_color }}
          >
            {club.short_name}
          </div>
          <div>
            <h1 className="font-display text-xl font-semibold">{club.name}</h1>
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <CalendarDays className="size-3" />
              {world &&
                new Date(`${world.game_date}T00:00:00Z`).toLocaleDateString("fr-FR", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                  timeZone: "UTC",
                })}
              {" · "}Saison {world?.season_number}
            </p>
          </div>
        </div>
        <Button onClick={handlePlay} disabled={playing} className="glow-primary font-semibold">
          {playing ? <Loader2 className="animate-spin" /> : <Play />}
          {playing ? "Simulation…" : "Jouer la journée"}
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard
          icon={<Gauge className="size-4 text-primary" />}
          label="Note globale de l'effectif"
          value={club.squad_rating?.toString() ?? "—"}
        />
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
        <StatCard
          icon={<Newspaper className="size-4 text-primary" />}
          label="Réputation manager"
          value={`${club.manager_reputation}/100`}
        />
      </div>

      <PressRoomCard />

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card className="animate-in-up">
          <CardHeader>
            <CardTitle className="font-display text-base">Matchs</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="mb-5 rounded-md border border-border bg-secondary/40 p-3">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs font-semibold text-muted-foreground">Dernier match</p>
                {lastResult && (
                  <span
                    className={`rounded-sm px-2 py-1 text-[10px] font-semibold ${
                      lastResult === "Victoire"
                        ? "bg-success/10 text-success"
                        : lastResult === "Défaite"
                          ? "bg-destructive/10 text-destructive"
                          : "bg-secondary text-muted-foreground"
                    }`}
                  >
                    {lastResult}
                  </span>
                )}
              </div>
              {lastMatch ? (
                <>
                  <div className="mt-2 flex items-center justify-between gap-3">
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">
                      {lastHome?.name ?? "Domicile"}
                    </span>
                    <span className="shrink-0 font-mono text-lg font-semibold">
                      {lastMatch.home_score ?? "—"} – {lastMatch.away_score ?? "—"}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-right text-sm font-medium">
                      {lastAway?.name ?? "Extérieur"}
                    </span>
                  </div>
                  <p className="mt-2 text-[11px] text-muted-foreground">
                    {lastMatch.competition
                      ? (lastMatch.competition as { name?: string } | null)?.name
                      : "Match"}{" "}
                    ·{" "}
                    {new Date(`${lastMatch.scheduled_date}T00:00:00Z`).toLocaleDateString("fr-FR", {
                      day: "numeric",
                      month: "short",
                      timeZone: "UTC",
                    })}
                  </p>
                </>
              ) : (
                <p className="mt-2 text-sm text-muted-foreground">
                  {isCalendarLoading
                    ? "Chargement du calendrier…"
                    : "Aucun match joué pour le moment."}
                </p>
              )}
            </div>
            {nextMatch ? (
              <>
                <p className="mb-2 text-xs font-semibold text-muted-foreground">Prochain match</p>
                <div className="rounded-md border border-border p-3">
                  <div className="mb-3 flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>Journée {nextMatch.matchday}</span>
                    <span>
                      {new Date(`${nextMatch.scheduled_date}T00:00:00Z`).toLocaleDateString(
                        "fr-FR",
                        {
                          day: "numeric",
                          month: "short",
                          timeZone: "UTC",
                        },
                      )}
                    </span>
                  </div>
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">
                        {(nextMatch.home as { name: string } | null)?.name ?? "Domicile"}
                      </p>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {standingSummary(nextMatch.home_club_id)}
                      </p>
                    </div>
                    <span className="font-mono text-xs text-muted-foreground">VS</span>
                    <div className="min-w-0 text-right">
                      <p className="truncate text-sm font-semibold">
                        {(nextMatch.away as { name: string } | null)?.name ?? "Extérieur"}
                      </p>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {standingSummary(nextMatch.away_club_id)}
                      </p>
                    </div>
                  </div>
                </div>
                {overview?.nextOpponent && <OpponentLineup opponent={overview?.nextOpponent} />}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Plus de match programmé cette saison.</p>
            )}
          </CardContent>
        </Card>

        <StandingsSlider overview={overview} cup={cup} continental={continental} clubId={club.id} />
      </div>

      <Card className="mt-4 animate-in-up">
        <CardHeader className="flex-row items-center justify-between gap-4 space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2 font-display text-base">
              <Newspaper className="size-4 text-primary" />
              Dernières actualités
            </CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              Les derniers événements de votre monde
            </p>
          </div>
          <Button asChild variant="ghost" size="sm">
            <Link to="/news">
              Toutes les news
              <ArrowRight />
            </Link>
          </Button>
        </CardHeader>
        <CardContent>
          {isNewsLoading ? (
            <p className="animate-pulse text-sm text-muted-foreground">
              Chargement des actualités…
            </p>
          ) : news?.items.length ? (
            <div className="divide-y divide-border">
              {news.items.slice(0, 3).map((item) => (
                <article
                  key={item.id}
                  className="grid gap-2 py-3 first:pt-0 last:pb-0 sm:grid-cols-[8rem_1fr_auto] sm:items-center"
                >
                  <span className="w-fit rounded-full border border-border bg-secondary px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {NEWS_TYPE_LABELS[item.type] ?? item.type}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">{item.title}</p>
                    {item.body && (
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">{item.body}</p>
                    )}
                  </div>
                  <time className="flex items-center gap-1 whitespace-nowrap font-mono text-[11px] text-muted-foreground">
                    <CalendarDays className="size-3" />
                    {new Date(item.created_at).toLocaleDateString("fr-FR", {
                      day: "numeric",
                      month: "short",
                      timeZone: "UTC",
                    })}
                  </time>
                </article>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Aucune actualité pour l'instant — jouez votre première journée !
            </p>
          )}
        </CardContent>
      </Card>
    </AppShell>
  );
}

function PressRoomCard() {
  const queryClient = useQueryClient();
  const fetchPressRoom = useServerFn(getPressRoom);
  const answerInterview = useServerFn(answerPressInterview);
  const [submitting, setSubmitting] = useState(false);
  const { data, isLoading, error } = useQuery({
    queryKey: ["press-room"],
    queryFn: () => fetchPressRoom(),
  });

  const answer = async (choice: string) => {
    if (!data?.interview || data.interview.answered) return;
    setSubmitting(true);
    try {
      const result = await answerInterview({
        data: {
          matchId: data.interview.matchId,
          phase: data.interview.phase,
          choice,
        },
      });
      toast.success(result.message);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["press-room"] }),
        queryClient.invalidateQueries({ queryKey: ["my-club"] }),
      ]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Réponse impossible.");
    } finally {
      setSubmitting(false);
    }
  };

  if (isLoading) return null;
  if (error) {
    return (
      <Card className="mt-4 border-destructive/40 bg-card/70">
        <CardContent className="py-4 text-sm text-destructive">
          Impossible de charger les interviews :{" "}
          {error instanceof Error ? error.message : "erreur inconnue"}
        </CardContent>
      </Card>
    );
  }
  if (!data) return null;

  const interview = data.interview;
  const selectedOption = interview?.options.find(
    (option) => option.id === interview.selectedChoice,
  );
  const predictionLabel =
    interview?.prediction === "victory"
      ? "victoire"
      : interview?.prediction === "defeat"
        ? "défaite"
        : "match nul";

  return (
    <Card className="mt-4 animate-in-up border-primary/30 bg-card/70">
      <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2 font-display text-base">
            <Newspaper className="size-4 text-primary" />
            Conférence de presse
          </CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            Réputation du manager · {data.managerReputation}/100
          </p>
        </div>
        {interview && (
          <span className="rounded-full bg-secondary px-2.5 py-1 font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
            {interview.phaseLabel}
          </span>
        )}
      </CardHeader>
      <CardContent>
        {!interview ? (
          <p className="text-sm text-muted-foreground">
            Aucune interview prévue pour le moment.
          </p>
        ) : (
          <div className="space-y-3">
            <div>
              <p className="text-xs text-muted-foreground">{interview.matchLabel}</p>
              {interview.score && (
                <p className="mt-1 font-mono text-sm font-semibold">
                  {interview.score} contre {interview.opponent}
                </p>
              )}
              <p className="mt-2 text-sm font-medium">{interview.prompt}</p>
            </div>

            {interview.phase === "post_match" &&
              interview.prediction &&
              interview.predictionCorrect != null && (
                <p className="rounded-md border border-border bg-background/40 px-3 py-2 text-xs text-muted-foreground">
                  Votre pronostic de {predictionLabel} était{" "}
                  {interview.predictionCorrect ? "juste" : "incorrect"}
                  {interview.predictionDelta != null
                    ? ` : réputation ${interview.predictionDelta >= 0 ? "+" : ""}${interview.predictionDelta}.`
                    : "."}
                </p>
              )}

            {interview.answered ? (
              <p className="rounded-md border border-success/30 bg-success/5 px-3 py-2 text-sm text-success">
                Réponse enregistrée : {selectedOption?.label ?? "votre pronostic"}
                {interview.motivationBoost
                  ? ` · +${interview.motivationBoost} % de motivation appliqué à ce match`
                  : ""}
              </p>
            ) : (
              <div className="grid gap-2 md:grid-cols-3">
                {interview.options.map((option) => (
                  <Button
                    key={option.id}
                    variant="outline"
                    className="h-auto min-h-20 flex-col items-start whitespace-normal p-3 text-left"
                    disabled={submitting}
                    onClick={() => answer(option.id)}
                  >
                    <span className="text-sm font-medium">{option.label}</span>
                    <span className="mt-1 text-xs font-normal text-muted-foreground">
                      {option.impact}
                    </span>
                  </Button>
                ))}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

type NextOpponent = NonNullable<
  NonNullable<Awaited<ReturnType<typeof getSeasonOverview>>>["nextOpponent"]
>;

type SeasonOverview = NonNullable<Awaited<ReturnType<typeof getSeasonOverview>>>;
type CupOverview = Awaited<ReturnType<typeof getCupOverview>>;
type ContinentalOverview = Awaited<ReturnType<typeof getContinentalOverview>>;

function StandingsSlider({
  overview,
  cup,
  continental,
  clubId,
}: {
  overview: SeasonOverview | null | undefined;
  cup: CupOverview | undefined;
  continental: ContinentalOverview | undefined;
  clubId: string;
}) {
  const latestCupRound = cup?.matches.reduce(
    (latest, match) => Math.max(latest, match.matchday),
    0,
  );
  const cupMatches = cup?.matches.filter((match) => match.matchday === latestCupRound) ?? [];
  const competition = overview?.season.competition as { name?: string } | null;

  return (
    <Card className="overflow-hidden animate-in-up">
      <Carousel opts={{ loop: true }} className="h-full">
        <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
          <div>
            <CardTitle className="font-display text-base">Classements</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">Championnat et coupes</p>
          </div>
          <div className="flex gap-1">
            <CarouselPrevious className="static size-8 translate-y-0" variant="ghost" />
            <CarouselNext className="static size-8 translate-y-0" variant="ghost" />
          </div>
        </CardHeader>
        <CarouselContent className="ml-0">
          <CarouselItem className="pl-0">
            <div className="border-y border-border bg-secondary/35 px-4 py-2">
              <p className="font-display text-sm font-semibold text-accent">
                {competition?.name ?? "Championnat"}
              </p>
              <p className="text-[11px] text-muted-foreground">
                Saison {overview?.season.label ?? "—"}
              </p>
            </div>
            <div className="max-h-72 overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-card text-[10px] uppercase text-muted-foreground">
                  <tr>
                    <th className="py-1 pl-4 text-left">#</th>
                    <th className="text-left">Club</th>
                    <th>J</th>
                    <th className="pr-4 text-right">Pts</th>
                  </tr>
                </thead>
                <tbody>
                  {(overview?.standings ?? []).map((standing, index, standings) => {
                    const team = standing.club as { short_name: string } | null;
                    const isMe = standing.club_id === clubId;
                    const zone = getLeagueZone(index, standings.length);
                    return (
                      <tr
                        key={standing.id}
                        className={isMe ? "bg-primary/10 font-semibold" : undefined}
                      >
                        <td className="relative py-1.5 pl-4 font-mono text-xs text-muted-foreground">
                          <span
                            className={`absolute inset-y-1 left-0 w-1 rounded-r ${zone.color}`}
                            aria-hidden="true"
                          />
                          {index + 1}
                        </td>
                        <td className="py-1.5">{team?.short_name}</td>
                        <td className="py-1.5 text-center font-mono text-xs text-muted-foreground">
                          {standing.played}
                        </td>
                        <td className="py-1.5 pr-4 text-right font-mono font-semibold">
                          {standing.points}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <ZoneLegend />
          </CarouselItem>

          <CarouselItem className="pl-0">
            <CompetitionSlide title="Coupe de Francie" subtitle={cup?.season.label}>
              {!cup ? (
                <EmptyCompetition>La coupe démarrera à la journée 5.</EmptyCompetition>
              ) : cupMatches.length === 0 ? (
                <EmptyCompetition>Le tirage du premier tour est à venir.</EmptyCompetition>
              ) : (
                <div className="divide-y divide-border">
                  <p className="px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {(latestCupRound != null ? cup.roundLabels[latestCupRound] : undefined) ??
                      `Tour ${latestCupRound}`}
                  </p>
                  {cupMatches.map((match) => (
                    <CompactCupMatch key={match.id} match={match} clubId={clubId} />
                  ))}
                </div>
              )}
            </CompetitionSlide>
          </CarouselItem>

          <CarouselItem className="pl-0">
            <CompetitionSlide
              title={continental?.name ?? "Ligue Continentale"}
              subtitle={
                continental && "exists" in continental && continental.exists
                  ? continental.season.label
                  : undefined
              }
            >
              {!continental || !("exists" in continental) || !continental.exists ? (
                <EmptyCompetition>
                  La compétition continentale démarrera à la journée 3.
                </EmptyCompetition>
              ) : (
                <div className="grid grid-cols-2 gap-3 p-3">
                  {continental.groupTables.map((group) => (
                    <div
                      key={group.groupName}
                      className="overflow-hidden rounded-md border border-border"
                    >
                      <p className="bg-secondary px-2 py-1 text-xs font-semibold">
                        Groupe {group.groupName}
                      </p>
                      {group.table.map((row, index) => {
                        const team = group.clubs.find((candidate) => candidate.id === row.clubId);
                        return (
                          <div
                            key={row.clubId}
                            className={`grid grid-cols-[1rem_1fr_auto] gap-1 px-2 py-1 text-xs ${row.clubId === clubId ? "bg-primary/10 font-semibold" : ""}`}
                          >
                            <span>{index + 1}</span>
                            <span>{team?.short_name}</span>
                            <strong>{row.points}</strong>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}
            </CompetitionSlide>
          </CarouselItem>
        </CarouselContent>
      </Carousel>
    </Card>
  );
}

function getLeagueZone(index: number, total: number) {
  if (index === 0) return { color: "bg-success" };
  if (index <= 3) return { color: "bg-primary" };
  if (index >= total - 3) return { color: "bg-destructive" };
  return { color: "bg-transparent" };
}

function ZoneLegend() {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 border-t border-border px-4 py-2 text-[10px] text-muted-foreground">
      <LegendDot color="bg-success" label="Promotion / titre" />
      <LegendDot color="bg-primary" label="Barrages / Europe" />
      <LegendDot color="bg-destructive" label="Relégation" />
    </div>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1">
      <span className={`size-2 rounded-full ${color}`} />
      {label}
    </span>
  );
}

function CompetitionSlide({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div>
      <div className="border-y border-border bg-secondary/35 px-4 py-2">
        <p className="font-display text-sm font-semibold text-accent">{title}</p>
        <p className="text-[11px] text-muted-foreground">
          {subtitle ? `Saison ${subtitle}` : "Classement de la coupe"}
        </p>
      </div>
      {children}
    </div>
  );
}

function EmptyCompetition({ children }: { children: ReactNode }) {
  return <p className="px-4 py-12 text-center text-sm text-muted-foreground">{children}</p>;
}

function CompactCupMatch({
  match,
  clubId,
}: {
  match: NonNullable<CupOverview>["matches"][number];
  clubId: string;
}) {
  const home = match.home as { short_name: string } | null;
  const away = match.away as { short_name: string } | null;
  const highlight = match.home_club_id === clubId || match.away_club_id === clubId;
  const score = match.status === "played" ? `${match.home_score} – ${match.away_score}` : "À venir";
  return (
    <div
      className={`grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 py-2 text-sm ${highlight ? "bg-primary/10 font-semibold" : ""}`}
    >
      <span>{home?.short_name}</span>
      <span className="font-mono text-xs text-muted-foreground">{score}</span>
      <span className="text-right">{away?.short_name}</span>
    </div>
  );
}

function OpponentLineup({ opponent }: { opponent: NextOpponent }) {
  const formationSlots = FORMATIONS[opponent.formation] ?? FORMATIONS["4-4-2"]!;
  const starterBySlot = new Map(opponent.starters.map((starter) => [starter.slotKey, starter]));

  return (
    <div className="mt-4 border-t border-border pt-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
            Composition adverse
          </p>
          <p className="font-mono text-xs text-muted-foreground">{opponent.formation}</p>
        </div>
        <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-1.5 text-right">
          <p className="text-[9px] font-medium uppercase tracking-wider text-muted-foreground">
            Note globale
          </p>
          <p className="font-display text-lg font-bold leading-none text-destructive">
            {opponent.squadRating ?? "—"}
          </p>
        </div>
      </div>

      <div className="relative aspect-[100/64] w-full overflow-hidden rounded-lg border border-emerald-400/25 bg-emerald-950/35">
        <div className="pointer-events-none absolute inset-2 rounded-sm border border-white/20" />
        <div className="pointer-events-none absolute bottom-2 left-1/2 top-2 w-px bg-white/20" />
        <div className="pointer-events-none absolute left-1/2 top-1/2 size-14 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/20" />
        <div className="pointer-events-none absolute left-2 top-1/2 h-2/5 w-[11%] -translate-y-1/2 border border-l-0 border-white/20" />
        <div className="pointer-events-none absolute right-2 top-1/2 h-2/5 w-[11%] -translate-y-1/2 border border-r-0 border-white/20" />

        {formationSlots.map((slot) => {
          const player = starterBySlot.get(slot.key);
          return (
            <div
              key={slot.key}
              className="absolute w-16 -translate-x-1/2 -translate-y-1/2 text-center"
              style={{ left: `${slot.x}%`, top: `${slot.y}%` }}
              title={
                player
                  ? `${player.firstName} ${player.lastName} — niveau ${player.overall}, moyenne ${player.averageRating?.toFixed(1) ?? "non noté"}`
                  : slot.pos
              }
            >
              <div className="mx-auto flex size-8 items-center justify-center rounded-full border border-white/35 bg-background/95 shadow-md">
                <span className="font-display text-xs font-bold">{player?.overall ?? "—"}</span>
              </div>
              <p className="mt-0.5 truncate text-[9px] font-medium leading-none text-white">
                {player?.lastName ?? slot.pos}
              </p>
              <p className="mt-0.5 font-mono text-[8px] leading-none text-white/65">
                Moy. {player?.averageRating?.toFixed(1) ?? "—"}
              </p>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-[10px] text-muted-foreground">
        Le nombre dans le cercle indique la note du joueur · « Moy. » sa note moyenne par match.
      </p>
    </div>
  );
}

function StatCard({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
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
