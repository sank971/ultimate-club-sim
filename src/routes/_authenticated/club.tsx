import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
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
import { getSeasonOverview, playMatchday } from "@/lib/matchday.functions";
import { getNewsFeed, NEWS_TYPE_LABELS } from "@/lib/news.functions";
import { AppShell } from "@/components/AppShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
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
  const fetchNews = useServerFn(getNewsFeed);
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
  const { data: news, isLoading: isNewsLoading } = useQuery({
    queryKey: ["news-feed"],
    queryFn: () => fetchNews(),
    enabled: !!club,
    refetchInterval: 30_000,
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
        queryClient.invalidateQueries({ queryKey: ["my-club"] }),
        queryClient.invalidateQueries({ queryKey: ["squad"] }),
        queryClient.invalidateQueries({ queryKey: ["finances"] }),
        queryClient.invalidateQueries({ queryKey: ["transfer-market"] }),
        queryClient.invalidateQueries({ queryKey: ["notifications"] }),
        queryClient.invalidateQueries({ queryKey: ["training"] }),
        queryClient.invalidateQueries({ queryKey: ["academy"] }),
        queryClient.invalidateQueries({ queryKey: ["news-feed"] }),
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
  const myStanding = overview?.standings.find((s) => s.club_id === club.id);
  const rank = overview?.standings.findIndex((s) => s.club_id === club.id);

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

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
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
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card className="animate-in-up">
          <CardHeader>
            <CardTitle className="font-display text-base">Prochain match</CardTitle>
          </CardHeader>
          <CardContent>
            {nextMatch ? (
              <>
                <div className="flex items-center justify-between gap-3">
                  <span className="font-medium">
                    {(nextMatch.home as { name: string } | null)?.name}
                  </span>
                  <span className="shrink-0 font-mono text-xs text-muted-foreground">
                    J{nextMatch.matchday} ·{" "}
                    {new Date(`${nextMatch.scheduled_date}T00:00:00Z`).toLocaleDateString("fr-FR", {
                      day: "numeric",
                      month: "short",
                      timeZone: "UTC",
                    })}
                  </span>
                  <span className="text-right font-medium">
                    {(nextMatch.away as { name: string } | null)?.name}
                  </span>
                </div>
                {overview.nextOpponent && <OpponentLineup opponent={overview.nextOpponent} />}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Plus de match programmé cette saison.</p>
            )}
            {myStanding && (
              <p className="mt-4 border-t border-border pt-3 text-sm text-muted-foreground">
                Vous êtes{" "}
                <span className="font-semibold text-accent">
                  {typeof rank === "number" && rank >= 0 ? `${rank + 1}e` : "—"}
                </span>{" "}
                avec {myStanding.points} points ({myStanding.won}V {myStanding.drawn}N{" "}
                {myStanding.lost}D)
              </p>
            )}
          </CardContent>
        </Card>

        <Card className="animate-in-up">
          <CardHeader>
            <CardTitle className="font-display text-base">Classement</CardTitle>
          </CardHeader>
          <CardContent className="p-0 pb-2">
            <table className="w-full text-sm">
              <tbody>
                {(overview?.standings ?? []).slice(0, 8).map((s, i) => {
                  const c = s.club as {
                    name: string;
                    short_name: string;
                  } | null;
                  const isMe = s.club_id === club.id;
                  return (
                    <tr key={s.id} className={isMe ? "bg-primary/10 font-semibold" : undefined}>
                      <td className="py-1.5 pl-4 font-mono text-xs text-muted-foreground">
                        {i + 1}
                      </td>
                      <td className="py-1.5">{c?.short_name}</td>
                      <td className="py-1.5 text-center font-mono text-xs text-muted-foreground">
                        {s.played}
                      </td>
                      <td className="py-1.5 pr-4 text-right font-mono font-semibold">{s.points}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </CardContent>
        </Card>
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

type NextOpponent = NonNullable<
  NonNullable<Awaited<ReturnType<typeof getSeasonOverview>>>["nextOpponent"]
>;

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
