// Match en direct : le manager suit son match minute par minute et décide
// (remplacements, permutations, consignes, formation) ou laisse son adjoint
// gérer. Le serveur rejoue le match à chaque avancée : ce qui est vu ici est
// exactement ce qui sera enregistré.

import { useCallback, useEffect, useMemo, useState } from "react";
import { animated, to, useSpring } from "@react-spring/web";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FastForward, Pause, Play, Radio, SkipForward, UserCog, X } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ThreeMatchBall } from "@/components/ThreeMatchBall";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  advanceLiveMatchFn,
  getLiveMatchState,
  startLiveMatchFn,
} from "@/lib/live-match.functions";
import { playMatchday } from "@/lib/matchday.functions";
import type { EngineEvent, LivePlayerState, LiveSideState } from "@/engine/match-engine";
import { FORMATIONS, FORMATION_NAMES, type TacticSettings } from "@/engine/positions";

export const Route = createFileRoute("/_authenticated/direct")({
  head: () => ({
    meta: [
      { title: "Match en direct — Matchday" },
      {
        name: "description",
        content: "Vivez votre match minute par minute : changements, consignes et rotations.",
      },
    ],
  }),
  component: LiveMatchPage,
});

type LiveView = Awaited<ReturnType<typeof getLiveMatchState>>;
type WeekMatch = NonNullable<LiveView["week"]>[number];

type Action =
  | { kind: "substitution"; outId: string; inId: string }
  | { kind: "tactic"; tactic: Partial<TacticSettings> }
  | { kind: "swap"; playerA: string; playerB: string }
  | { kind: "mode"; mode: "auto" | "manual" };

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

const TACTIC_FIELDS: Array<{
  key: Exclude<keyof TacticSettings, "formation" | "counter_attack">;
  label: string;
  options: Array<[string, string]>;
}> = [
  {
    key: "mentality",
    label: "Mentalité",
    options: [
      ["defensive", "Défensive"],
      ["balanced", "Équilibrée"],
      ["attacking", "Offensive"],
    ],
  },
  {
    key: "pressing",
    label: "Pressing",
    options: [
      ["low", "Bas"],
      ["medium", "Moyen"],
      ["high", "Haut"],
    ],
  },
  {
    key: "tempo",
    label: "Tempo",
    options: [
      ["slow", "Lent"],
      ["normal", "Normal"],
      ["fast", "Rapide"],
    ],
  },
  {
    key: "defensive_line",
    label: "Ligne défensive",
    options: [
      ["deep", "Basse"],
      ["medium", "Médiane"],
      ["high", "Haute"],
    ],
  },
  {
    key: "width",
    label: "Largeur",
    options: [
      ["narrow", "Resserrée"],
      ["normal", "Normale"],
      ["wide", "Large"],
    ],
  },
];

const SPEEDS = [1, 2, 4] as const;

/** Libellé de minute d'un tick (« 45+2' », « 90+3' »). */
function tickLabel(tick: number, halfTimeTick: number): string {
  if (tick <= 0) return "0'";
  if (tick <= halfTimeTick) return tick <= 45 ? `${tick}'` : `45+${tick - 45}'`;
  const minute = 45 + (tick - halfTimeTick);
  return minute <= 90 ? `${minute}'` : `90+${minute - 90}'`;
}

function conditionTone(value: number): string {
  return value >= 75 ? "bg-success" : value >= 60 ? "bg-warning" : "bg-destructive";
}

function LiveMatchPage() {
  const fetchState = useServerFn(getLiveMatchState);
  const start = useServerFn(startLiveMatchFn);
  const advance = useServerFn(advanceLiveMatchFn);
  const playDay = useServerFn(playMatchday);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  // Match de la semaine affiché (null : le prochain à jouer).
  const [selectedFixture, setSelectedFixture] = useState<string | null>(null);
  const { data, isLoading, error } = useQuery({
    queryKey: ["live-match", selectedFixture],
    queryFn: () => fetchState({ data: { fixtureId: selectedFixture } }),
  });

  const [view, setView] = useState<LiveView | null>(null);
  const [displayTick, setDisplayTick] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [autoPause, setAutoPause] = useState(true);
  const [queue, setQueue] = useState<Action[]>([]);
  const [busy, setBusy] = useState(false);
  const [validating, setValidating] = useState(false);
  const [weekInfo, setWeekInfo] = useState<{ week: WeekMatch[]; nextFixtureId: string | null }>({
    week: [],
    nextFixtureId: null,
  });

  useEffect(() => {
    if (!data) return;
    setView(data);
    setDisplayTick(data.state?.tick ?? 0);
    setQueue([]);
    setWeekInfo({ week: data.week ?? [], nextFixtureId: data.nextFixtureId ?? null });
  }, [data]);

  /** Met à jour le programme de la semaine sans toucher à l'affichage du match. */
  const refreshWeek = useCallback(
    async (fixtureId: string) => {
      try {
        const fresh = await fetchState({ data: { fixtureId } });
        setWeekInfo({ week: fresh.week ?? [], nextFixtureId: fresh.nextFixtureId ?? null });
      } catch {
        // Le programme sera rafraîchi au prochain chargement.
      }
    },
    [fetchState],
  );

  const state = view?.state;
  const committed = state?.tick ?? 0;
  const halfTimeTick = state?.halfTimeTick ?? 45;
  const finished = view?.status === "finished";
  const isLive = view?.status === "live" || view?.status === "finished";

  const step = useCallback(
    async (ticks: number, jump = false) => {
      const fixtureId = view?.fixture?.id;
      if (busy || !fixtureId) return;
      setBusy(true);
      try {
        const next = await advance({ data: { fixtureId, ticks, actions: queue } });
        setQueue([]);
        for (const message of next.messages ?? []) toast.warning(message);
        setView(next);
        if (jump) setDisplayTick(next.state?.tick ?? 0);
        if (next.status === "finished") void refreshWeek(fixtureId);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Le direct est interrompu");
        setPlaying(false);
      } finally {
        setBusy(false);
      }
    },
    [advance, busy, queue, view, refreshWeek],
  );

  // Horloge : on révèle le match minute par minute, en demandant la suite au
  // serveur quand l'affichage rattrape la dernière minute jouée.
  useEffect(() => {
    if (!playing || !isLive || !state) return;
    const catchingUp = displayTick < committed;
    const timer = setTimeout(
      () => {
        if (catchingUp) {
          const next = displayTick + 1;
          setDisplayTick(next);
          if (autoPause && shouldPause(view?.events ?? [], next, halfTimeTick, view?.userClubId)) {
            setPlaying(false);
          }
        } else if (!finished) {
          void step(speed);
        } else {
          setPlaying(false);
        }
      },
      catchingUp ? 1100 / speed : 0,
    );
    return () => clearTimeout(timer);
  }, [
    playing,
    isLive,
    state,
    displayTick,
    committed,
    finished,
    speed,
    autoPause,
    halfTimeTick,
    view,
    step,
  ]);

  const kickOff = async (mode: "auto" | "manual") => {
    const fixtureId = view?.fixture?.id;
    if (!fixtureId) return;
    setBusy(true);
    try {
      const res = await start({ data: { fixtureId, mode } });
      setView(res);
      setDisplayTick(res.state?.tick ?? 0);
      setPlaying(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Coup d'envoi impossible");
    } finally {
      setBusy(false);
    }
  };

  /** L'adjoint joue ce match d'un trait (pour enchaîner sur la coupe). */
  const simulateQuickly = async () => {
    const fixtureId = view?.fixture?.id;
    if (!fixtureId) return;
    setBusy(true);
    try {
      await start({ data: { fixtureId, mode: "auto" } });
      const res = await advance({ data: { fixtureId, ticks: 120, actions: [] } });
      setView(res);
      setDisplayTick(res.state?.tick ?? 0);
      await refreshWeek(fixtureId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Simulation impossible");
    } finally {
      setBusy(false);
    }
  };

  const playNextMatch = () => {
    setPlaying(false);
    setSelectedFixture(weekInfo.nextFixtureId);
  };

  const validateMatchday = async () => {
    setValidating(true);
    try {
      const res = await playDay();
      if (res.kind === "matchday") {
        toast.success(`Journée ${res.matchday} jouée : retrouvez tous les résultats.`);
      }
      await queryClient.invalidateQueries();
      navigate({ to: "/club" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Journée impossible à jouer");
    } finally {
      setValidating(false);
    }
  };

  if (isLoading || (!view && !error)) {
    return (
      <AppShell>
        <p className="animate-pulse text-muted-foreground">Préparation du match…</p>
      </AppShell>
    );
  }
  if (error || !view) {
    return (
      <AppShell>
        <p className="text-destructive">
          {error instanceof Error ? error.message : "Direct indisponible."}
        </p>
      </AppShell>
    );
  }
  if (view.status === "none" || !view.fixture || !state) {
    return (
      <AppShell>
        <Card className="mx-auto max-w-xl border-border bg-card/70">
          <CardContent className="space-y-3 py-8 text-center">
            <Radio className="mx-auto size-8 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">{view.reason ?? "Aucun match à venir."}</p>
            <Button asChild variant="outline">
              <Link to="/club">Retour au club</Link>
            </Button>
          </CardContent>
        </Card>
      </AppShell>
    );
  }

  const fixture = view.fixture;
  const userSide = view.userSide ?? "home";
  const mine = state[userSide];
  const theirs = state[userSide === "home" ? "away" : "home"];
  const events = (view.events ?? []).filter((e) => (e.tick ?? 0) <= displayTick);
  const score = (clubId: string) =>
    events.filter((e) => (e.type === "goal" || e.type === "penalty_goal") && e.clubId === clubId)
      .length;

  const nextMatch = weekInfo.week.find((m) => m.fixtureId === weekInfo.nextFixtureId) ?? null;
  const showFinal = finished && displayTick >= committed;

  return (
    <AppShell>
      <WeekBar
        week={weekInfo.week}
        currentId={fixture.id}
        onSelect={(id) => {
          setPlaying(false);
          setSelectedFixture(id);
        }}
      />
      <ScoreBoard
        fixture={fixture}
        penalties={showFinal ? view.penalties : undefined}
        homeScore={view.status === "ready" ? 0 : score(fixture.home.id)}
        awayScore={view.status === "ready" ? 0 : score(fixture.away.id)}
        clock={view.status === "ready" ? "Avant-match" : tickLabel(displayTick, halfTimeTick)}
        progress={state.totalTicks > 0 ? displayTick / state.totalTicks : 0}
        live={isLive && !(finished && displayTick >= committed)}
      />
      <MatchPitchScene
        key={fixture.id}
        home={state.home}
        away={state.away}
        homeName={fixture.home.name}
        awayName={fixture.away.name}
        homeColor={fixture.home.color}
        awayColor={fixture.away.color}
        homeId={fixture.home.id}
        userSide={userSide}
        events={events}
        tick={displayTick}
        halfTimeTick={halfTimeTick}
        phase={view.status}
        possessionHome={state.possessionHome}
      />

      {view.status === "ready" ? (
        <PreMatch
          home={state.home}
          away={state.away}
          homeName={fixture.home.name}
          awayName={fixture.away.name}
          busy={busy}
          knockout={fixture.knockout}
          onStart={kickOff}
          onQuickSim={
            fixture.kind === "league" && weekInfo.nextFixtureId ? simulateQuickly : undefined
          }
        />
      ) : (
        <>
          <Controls
            playing={playing}
            busy={busy}
            speed={speed}
            autoPause={autoPause}
            finished={finished && displayTick >= committed}
            canJumpToHalf={committed < halfTimeTick}
            onToggle={() => setPlaying((p) => !p)}
            onSpeed={setSpeed}
            onAutoPause={setAutoPause}
            onJumpHalf={() => void step(halfTimeTick - committed, true)}
            onJumpEnd={() => void step(120, true)}
          />

          {showFinal ? (
            <FinalPanel
              mine={mine}
              validating={validating}
              onValidate={validateMatchday}
              nextLabel={nextMatch ? `${nextMatch.competition} — ${nextMatch.roundLabel}` : null}
              onNext={playNextMatch}
              events={events}
              halfTimeTick={halfTimeTick}
              homeId={fixture.home.id}
              homeColor={fixture.home.color}
              awayColor={fixture.away.color}
            />
          ) : (
            <div className="grid gap-6 lg:grid-cols-[1.25fr_1fr]">
              <ManagerPanel
                mine={mine}
                theirs={theirs}
                queue={queue}
                nextLabel={tickLabel(committed + 1, halfTimeTick)}
                possessionMine={
                  userSide === "home" ? state.possessionHome : 100 - state.possessionHome
                }
                onQueue={(action) => setQueue((q) => [...q, action])}
                onUnqueue={(index) => setQueue((q) => q.filter((_, i) => i !== index))}
              />
              <EventFeed
                events={events}
                halfTimeTick={halfTimeTick}
                homeId={fixture.home.id}
                homeColor={fixture.home.color}
                awayColor={fixture.away.color}
              />
            </div>
          )}
        </>
      )}
    </AppShell>
  );
}

/** Pause automatique sur les temps forts et à la mi-temps. */
function shouldPause(
  events: EngineEvent[],
  tick: number,
  halfTimeTick: number,
  userClubId: string | null | undefined,
): boolean {
  if (tick === halfTimeTick) return true;
  return events.some(
    (e) =>
      e.tick === tick &&
      (e.type === "goal" ||
        e.type === "penalty_goal" ||
        e.type === "red_card" ||
        (e.type === "injury" && e.clubId === userClubId)),
  );
}

function WeekBar({
  week,
  currentId,
  onSelect,
}: {
  week: WeekMatch[];
  currentId: string;
  onSelect: (fixtureId: string) => void;
}) {
  if (week.length < 2) return null;
  return (
    <div className="mb-4 flex flex-wrap gap-2">
      {week.map((m) => (
        <button
          key={m.fixtureId}
          type="button"
          onClick={() => m.fixtureId !== currentId && onSelect(m.fixtureId)}
          className={`rounded-md border px-3 py-1.5 text-left text-xs transition-colors ${
            m.fixtureId === currentId
              ? "border-primary bg-primary/10"
              : "border-border bg-card/70 hover:bg-secondary/60"
          }`}
        >
          <span className="font-medium text-foreground">
            {m.competition} · {m.roundLabel}
          </span>
          <span className="ml-2 text-muted-foreground">
            {m.home ? "vs" : "à"} {m.opponent}
          </span>
          <span className="ml-2 font-mono">
            {m.status === "finished" ? m.score : m.status === "live" ? "en cours" : "à jouer"}
          </span>
        </button>
      ))}
    </div>
  );
}

type ShotOutcome = "goal" | "saved" | "off-target" | "blocked";

function shotOutcome(event: EngineEvent): ShotOutcome | null {
  if (event.type === "goal" || event.type === "penalty_goal") return "goal";
  if (event.type === "shot_saved") return "saved";
  if (event.type === "shot_blocked") return "blocked";
  if (event.type === "shot_off_target") return "off-target";
  if (event.type === "penalty_missed")
    return event.detail?.includes("arrêté") ? "saved" : "off-target";
  return null;
}

function ScoreBoard({
  fixture,
  penalties,
  homeScore,
  awayScore,
  clock,
  progress,
  live,
}: {
  fixture: NonNullable<LiveView["fixture"]>;
  penalties: { home: number; away: number } | undefined;
  homeScore: number;
  awayScore: number;
  clock: string;
  progress: number;
  live: boolean;
}) {
  return (
    <Card
      className={`matchday-live-score mb-6 animate-in-up overflow-hidden border-border bg-card/70 ${
        live ? "matchday-live-score--active" : ""
      }`}
    >
      <CardContent className="py-5">
        <p className="mb-3 text-center font-mono text-[11px] tracking-[0.25em] text-muted-foreground">
          {fixture.competition.toUpperCase()} · {fixture.roundLabel.toUpperCase()}
          {live && (
            <span className="ml-2 inline-flex items-center gap-1 text-destructive">
              <span className="size-1.5 animate-pulse rounded-full bg-destructive" /> DIRECT
            </span>
          )}
        </p>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4">
          <ClubName name={fixture.home.name} color={fixture.home.color} align="right" />
          <div className="text-center">
            <p className="font-display text-4xl font-bold tabular-nums">
              {homeScore} – {awayScore}
            </p>
            {penalties && (
              <p className="font-mono text-xs text-muted-foreground">
                {penalties.home} – {penalties.away} aux tirs au but
              </p>
            )}
            <p className="mt-1 font-mono text-sm text-accent">{clock}</p>
          </div>
          <ClubName name={fixture.away.name} color={fixture.away.color} align="left" />
        </div>
        <div className="mt-4 h-1 overflow-hidden rounded-full bg-secondary">
          <div
            className="h-full bg-primary transition-all"
            style={{ width: `${Math.min(100, progress * 100)}%` }}
          />
        </div>
      </CardContent>
    </Card>
  );
}

function MatchPitchScene({
  home,
  away,
  homeName,
  awayName,
  homeColor,
  awayColor,
  homeId,
  userSide,
  events,
  tick,
  halfTimeTick,
  phase,
  possessionHome,
}: {
  home: LiveSideState;
  away: LiveSideState;
  homeName: string;
  awayName: string;
  homeColor: string;
  awayColor: string;
  homeId: string;
  userSide: "home" | "away";
  events: EngineEvent[];
  tick: number;
  halfTimeTick: number;
  phase: "ready" | "live" | "finished";
  possessionHome: number;
}) {
  const lastEvent = events[events.length - 1];
  const latestShot = lastEvent ? (shotOutcome(lastEvent) ? lastEvent : null) : null;
  const [animatedShot, setAnimatedShot] = useState<EngineEvent | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [ballSprings, ballApi] = useSpring(
    () => ({
      x: 50,
      y: 50,
      height: 0,
      rotation: 0,
      scale: 1,
      config: { mass: 0.65, tension: 210, friction: 28, precision: 0.1 },
    }),
    [],
  );

  useEffect(() => {
    if (latestShot) setAnimatedShot(latestShot);
  }, [latestShot]);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = () => setReducedMotion(preference.matches);
    updatePreference();
    preference.addEventListener("change", updatePreference);
    return () => preference.removeEventListener("change", updatePreference);
  }, []);

  const isHomeAttack =
    (animatedShot ?? lastEvent)?.clubId === homeId || (!lastEvent && possessionHome >= 50);
  const activeShotOutcome = animatedShot ? shotOutcome(animatedShot) : null;
  const restingShotOutcome = lastEvent ? shotOutcome(lastEvent) : null;
  const pendingShot = latestShot !== null && latestShot !== animatedShot;
  const outcomeEvent = animatedShot ?? (restingShotOutcome && lastEvent ? lastEvent : null);
  const targetOutcome = outcomeEvent ? shotOutcome(outcomeEvent) : null;
  const pointForEvent = (event: EngineEvent | null) => {
    if (!event) return null;
    const isHome = event.clubId === homeId;
    const side = isHome ? home : away;
    const player = event.playerId
      ? placePlayers(side).find(({ player }) => player.playerId === event.playerId)
      : null;
    return player ? { x: isHome ? player.x : 100 - player.x, y: player.y } : null;
  };
  const attackStart = isHomeAttack ? 63 : 37;
  const shooterPoint = (outcomeEvent && pointForEvent(outcomeEvent)) ?? { x: attackStart, y: 50 };
  const keeperSide = isHomeAttack ? away : home;
  const keeperPosition = placePlayers(keeperSide).find(({ player }) => player.slot === "GK");
  const keeperPoint = keeperPosition
    ? {
        x: isHomeAttack ? 100 - keeperPosition.x : keeperPosition.x,
        y: keeperPosition.y,
      }
    : { x: isHomeAttack ? 97 : 3, y: 50 };
  const blockerPoint = outcomeEvent?.secondaryPlayerId
    ? pointForEvent({
        ...outcomeEvent,
        clubId: isHomeAttack ? away.clubId : home.clubId,
        playerId: outcomeEvent.secondaryPlayerId,
      })
    : null;
  const blockerX = blockerPoint?.x;
  const blockerY = blockerPoint?.y;
  const missSide =
    [...(outcomeEvent?.playerId ?? "")].reduce(
      (sum, character) => sum + character.charCodeAt(0),
      0,
    ) %
      2 ===
    0;
  const targetPoint = (() => {
    if (targetOutcome === "goal") return { x: isHomeAttack ? 99 : 1, y: 50 };
    if (targetOutcome === "saved") return keeperPoint;
    if (targetOutcome === "off-target")
      return { x: isHomeAttack ? 102 : -2, y: missSide ? 34 : 66 };
    if (targetOutcome === "blocked") {
      const hitPoint = blockerPoint ?? { x: isHomeAttack ? 78 : 22, y: 50 };
      return {
        x: isHomeAttack ? Math.max(2, hitPoint.x - 6) : Math.min(98, hitPoint.x + 6),
        y: hitPoint.y + (missSide ? -3 : 3),
      };
    }
    if (lastEvent) return pointForEvent(lastEvent) ?? { x: attackStart, y: 50 };
    return { x: 50, y: 50 };
  })();
  const shotKey = animatedShot
    ? `${animatedShot.tick ?? animatedShot.minute}-${animatedShot.type}-${animatedShot.playerId ?? ""}-${animatedShot.detail ?? ""}`
    : "live";
  useEffect(() => {
    if (pendingShot) return;

    let active = true;
    const flightConfig = {
      mass: 0.65,
      tension: 210,
      friction: 28,
      precision: 0.1,
      immediate: reducedMotion,
    };

    if (activeShotOutcome) {
      const spin = ballSprings.rotation.get();
      const flight = ballApi.start({
        to: async (next) => {
          await next({
            x: shooterPoint.x,
            y: shooterPoint.y,
            height: 5,
            rotation: spin + 220,
            scale: 1.08,
            config: flightConfig,
          });
          if (activeShotOutcome === "blocked" && blockerX !== undefined && blockerY !== undefined) {
            await next({
              x: blockerX,
              y: blockerY,
              height: 11,
              rotation: spin + 540,
              scale: 1.14,
              config: { ...flightConfig, mass: 0.45, tension: 260 },
            });
          }
          await next({
            x: targetPoint.x,
            y: targetPoint.y,
            height: activeShotOutcome === "goal" ? 0 : activeShotOutcome === "off-target" ? 8 : 3,
            rotation: spin + (activeShotOutcome === "blocked" ? 820 : 720),
            scale: activeShotOutcome === "goal" ? 0.84 : 0.92,
            config: flightConfig,
          });
          await next({
            x: targetPoint.x,
            y: targetPoint.y,
            height: 0,
            rotation: spin + (activeShotOutcome === "blocked" ? 880 : 780),
            scale: 1,
            config: { ...flightConfig, mass: 0.45, tension: 240 },
          });
        },
        immediate: reducedMotion,
      });
      void Promise.all(flight).then((results) => {
        if (
          !active ||
          results.some((result) => result.finished === false || result.cancelled === true)
        )
          return;
        setAnimatedShot((current) => (current === animatedShot ? null : current));
      });
      return () => {
        active = false;
      };
    }

    void ballApi.start({
      x: targetPoint.x,
      y: targetPoint.y,
      height: 0,
      scale: 1,
      config: flightConfig,
      immediate: reducedMotion,
    });
    return () => {
      active = false;
    };
  }, [
    activeShotOutcome,
    animatedShot,
    ballApi,
    ballSprings.rotation,
    blockerX,
    blockerY,
    pendingShot,
    reducedMotion,
    shooterPoint.x,
    shooterPoint.y,
    targetPoint.x,
    targetPoint.y,
  ]);
  const phaseLabel =
    phase === "ready"
      ? "Avant-match"
      : phase === "finished"
        ? "Coup de sifflet final"
        : "En direct";
  const phaseDetail = lastEvent
    ? `${tickLabel(lastEvent.tick ?? lastEvent.minute, halfTimeTick)} · ${lastEvent.detail ?? "Temps fort"}`
    : phase === "ready"
      ? "Les deux équipes prennent place sur le terrain."
      : "La rencontre vient de commencer.";

  return (
    <section
      aria-label="Vue tactique animée du match"
      className="matchday-live-scene mb-6 overflow-hidden rounded-xl border border-border bg-card/70"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
        <div>
          <p className="font-mono text-[10px] font-semibold tracking-[0.2em] text-accent">
            VUE TACTIQUE 3D
          </p>
          <p className="mt-1 text-xs text-muted-foreground">{phaseDetail}</p>
        </div>
        <span
          className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 font-mono text-[10px] uppercase tracking-wider ${
            phase === "live"
              ? "border-destructive/30 bg-destructive/10 text-destructive"
              : "border-border bg-secondary/60 text-muted-foreground"
          }`}
        >
          <span
            className={
              phase === "live"
                ? "matchday-live-scene-dot"
                : "size-1.5 rounded-full bg-muted-foreground"
            }
          />
          {phaseLabel} {phase !== "ready" && `· ${tickLabel(tick, halfTimeTick)}`}
        </span>
      </div>

      <div className="matchday-stadium">
        <div className="matchday-stadium-lights" aria-hidden />
        <div
          className="matchday-pitch-camera"
          role="img"
          aria-label={`Terrain en perspective : ${homeName} contre ${awayName}. Formations ${home.tactic.formation} et ${away.tactic.formation}.`}
        >
          <div className="matchday-pitch-plane">
            <div className="matchday-pitch-stripes" aria-hidden />
            <div className="matchday-pitch-markings" aria-hidden>
              <span className="matchday-pitch-outline" />
              <span className="matchday-pitch-halfway" />
              <span className="matchday-pitch-center-circle" />
              <span className="matchday-pitch-center-spot" />
              <span className="matchday-pitch-box matchday-pitch-box--left" />
              <span className="matchday-pitch-box matchday-pitch-box--right" />
              <span
                key={`left-${shotKey}`}
                className={`matchday-pitch-goal matchday-pitch-goal--left ${
                  activeShotOutcome === "goal" && !isHomeAttack ? "matchday-pitch-goal--scored" : ""
                }`}
              />
              <span
                key={`right-${shotKey}`}
                className={`matchday-pitch-goal matchday-pitch-goal--right ${
                  activeShotOutcome === "goal" && isHomeAttack ? "matchday-pitch-goal--scored" : ""
                }`}
              />
            </div>
            {[home, away].flatMap((side, sideIndex) =>
              placePlayers(side).map(({ player, x, y }, index) => {
                const isHome = sideIndex === 0;
                const color = isHome ? homeColor : awayColor;
                const isManager =
                  (isHome && userSide === "home") || (!isHome && userSide === "away");
                return (
                  <span
                    key={player.playerId}
                    title={`${player.name} · ${player.slot} · condition ${Math.round(player.condition)} %`}
                    aria-hidden
                    className={`matchday-live-player ${isManager ? "matchday-live-player--manager" : ""}`}
                    style={{
                      left: `${isHome ? x : 100 - x}%`,
                      top: `${y}%`,
                      animationDelay: `${(index + sideIndex * 3) * 55}ms`,
                    }}
                  >
                    <span className="matchday-live-shirt" style={{ backgroundColor: color }}>
                      {player.slot}
                    </span>
                    <span className="matchday-live-player-name">
                      {player.name.split(" ").slice(-1)[0]}
                    </span>
                  </span>
                );
              }),
            )}
            <animated.span
              aria-hidden
              className={`matchday-live-ball ${
                activeShotOutcome
                  ? `matchday-live-ball--flight matchday-live-ball--${activeShotOutcome}`
                  : ""
              }`}
              style={{
                left: ballSprings.x.to((x) => `${x}%`),
                top: ballSprings.y.to((y) => `${y}%`),
                transform: to(
                  [ballSprings.height, ballSprings.rotation, ballSprings.scale],
                  (height, rotation, scale) =>
                    `translate(-50%, -50%) translateZ(${26 + height}px) rotate(${rotation}deg) scale(${scale})`,
                ),
              }}
            >
              <ThreeMatchBall />
            </animated.span>
            {activeShotOutcome && (
              <span
                key={`pulse-${shotKey}`}
                aria-hidden
                className={`matchday-live-shot-pulse matchday-live-shot-pulse--${activeShotOutcome}`}
                style={{ left: `${targetPoint.x}%`, top: `${targetPoint.y}%` }}
              />
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-xs sm:px-5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: homeColor }} />
          <span
            className={
              userSide === "home"
                ? "truncate font-semibold text-foreground"
                : "truncate text-muted-foreground"
            }
          >
            {homeName}
          </span>
          <span className="px-1 text-muted-foreground">—</span>
          <span
            className={
              userSide === "away"
                ? "truncate font-semibold text-foreground"
                : "truncate text-muted-foreground"
            }
          >
            {awayName}
          </span>
          <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: awayColor }} />
        </div>
        <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
          {home.tactic.formation} · {away.tactic.formation}
        </span>
      </div>
    </section>
  );
}

function ClubName({
  name,
  color,
  align,
}: {
  name: string;
  color: string;
  align: "left" | "right";
}) {
  return (
    <div
      className={`flex items-center gap-2 font-display text-lg font-semibold ${
        align === "right" ? "justify-end text-right" : "justify-start"
      }`}
    >
      {align === "left" && (
        <span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: color }} />
      )}
      <span className="truncate">{name}</span>
      {align === "right" && (
        <span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: color }} />
      )}
    </div>
  );
}

function PreMatch({
  home,
  away,
  homeName,
  awayName,
  busy,
  knockout,
  onStart,
  onQuickSim,
}: {
  home: LiveSideState;
  away: LiveSideState;
  homeName: string;
  awayName: string;
  busy: boolean;
  knockout: boolean;
  onStart: (mode: "auto" | "manual") => void;
  /** Présent quand un match de coupe suit : l'adjoint joue celui-ci d'un trait. */
  onQuickSim: (() => void) | undefined;
}) {
  return (
    <div className="space-y-6">
      <div className="grid gap-6 md:grid-cols-2">
        {[
          { side: home, name: homeName },
          { side: away, name: awayName },
        ].map(({ side, name }) => (
          <Card key={side.clubId} className="border-border bg-card/70">
            <CardHeader>
              <CardTitle className="font-mono text-xs tracking-[0.25em] text-accent">
                {name.toUpperCase()} · {side.tactic.formation}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              {side.onPitch.map((p) => (
                <div key={p.playerId} className="flex items-center gap-2">
                  <span className="w-8 font-mono text-[11px] text-accent">{p.slot}</span>
                  <span className="flex-1 truncate">{p.name}</span>
                  <span className="font-mono text-xs text-muted-foreground">{p.overall}</span>
                </div>
              ))}
              <p className="pt-2 text-xs text-muted-foreground">
                Banc : {side.bench.map((p) => p.name).join(", ") || "—"}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>
      <Card className="border-border bg-card/70">
        <CardContent className="flex flex-col items-center gap-4 py-6 text-center">
          <p className="max-w-2xl text-sm text-muted-foreground">
            Votre composition et vos consignes de l'écran Tactique sont utilisées. Choisissez qui
            dirige : vous à chaque minute, ou votre adjoint (changements de fraîcheur et consignes
            selon le score). Vous pourrez reprendre la main à tout moment.
          </p>
          {knockout && (
            <p className="text-xs text-warning">
              Élimination directe : en cas d'égalité, la qualification se joue aux tirs au but.
            </p>
          )}
          {onQuickSim && (
            <p className="text-xs text-muted-foreground">
              Un match de coupe suit cette semaine : il se joue après celui-ci, avec la fraîcheur et
              les absents qui en résultent.
            </p>
          )}
          <div className="flex flex-wrap justify-center gap-3">
            <Button disabled={busy} onClick={() => onStart("manual")}>
              <UserCog className="size-4" /> Je dirige le match
            </Button>
            <Button disabled={busy} variant="outline" onClick={() => onStart("auto")}>
              L'adjoint gère
            </Button>
            {onQuickSim && (
              <Button disabled={busy} variant="outline" onClick={onQuickSim}>
                Laisser l'adjoint jouer ce match
              </Button>
            )}
            <Button asChild variant="ghost">
              <Link to="/tactique">Modifier la composition</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function Controls({
  playing,
  busy,
  speed,
  autoPause,
  finished,
  canJumpToHalf,
  onToggle,
  onSpeed,
  onAutoPause,
  onJumpHalf,
  onJumpEnd,
}: {
  playing: boolean;
  busy: boolean;
  speed: (typeof SPEEDS)[number];
  autoPause: boolean;
  finished: boolean;
  canJumpToHalf: boolean;
  onToggle: () => void;
  onSpeed: (speed: (typeof SPEEDS)[number]) => void;
  onAutoPause: (value: boolean) => void;
  onJumpHalf: () => void;
  onJumpEnd: () => void;
}) {
  if (finished) return null;
  return (
    <div className="mb-6 flex flex-wrap items-center gap-2">
      <Button size="sm" onClick={onToggle}>
        {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
        {playing ? "Pause" : "Reprendre"}
      </Button>
      {SPEEDS.map((s) => (
        <Button
          key={s}
          size="sm"
          variant={speed === s ? "secondary" : "ghost"}
          onClick={() => onSpeed(s)}
        >
          {s}×
        </Button>
      ))}
      {canJumpToHalf && (
        <Button size="sm" variant="outline" disabled={busy} onClick={onJumpHalf}>
          <FastForward className="size-4" /> Mi-temps
        </Button>
      )}
      <Button size="sm" variant="outline" disabled={busy} onClick={onJumpEnd}>
        <SkipForward className="size-4" /> Fin du match
      </Button>
      <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
        <Switch checked={autoPause} onCheckedChange={onAutoPause} />
        Pause sur les temps forts
      </label>
    </div>
  );
}

function ManagerPanel({
  mine,
  theirs,
  queue,
  nextLabel,
  possessionMine,
  onQueue,
  onUnqueue,
}: {
  mine: LiveSideState;
  theirs: LiveSideState;
  queue: Action[];
  nextLabel: string;
  possessionMine: number;
  onQueue: (action: Action) => void;
  onUnqueue: (index: number) => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [draft, setDraft] = useState<TacticSettings>(mine.tactic);
  const tacticKey = JSON.stringify(mine.tactic);
  useEffect(() => {
    setDraft(JSON.parse(tacticKey) as TacticSettings);
  }, [tacticKey]);

  const queuedOut = new Set(queue.flatMap((a) => (a.kind === "substitution" ? [a.outId] : [])));
  const queuedIn = new Set(queue.flatMap((a) => (a.kind === "substitution" ? [a.inId] : [])));
  const subsLeft = mine.subsLeft - queuedOut.size;
  const pendingMode = [...queue].reverse().find((a) => a.kind === "mode");
  const manual =
    pendingMode && pendingMode.kind === "mode" ? pendingMode.mode === "manual" : mine.manual;
  const nameOf = (id: string) =>
    [...mine.onPitch, ...mine.bench].find((p) => p.playerId === id)?.name ?? "?";

  const pickPitch = (id: string) => {
    if (!picked) return setPicked(id);
    if (picked === id) return setPicked(null);
    const pickedOnPitch = mine.onPitch.some((p) => p.playerId === picked);
    if (pickedOnPitch) {
      onQueue({ kind: "swap", playerA: picked, playerB: id });
    } else if (subsLeft > 0) {
      onQueue({ kind: "substitution", outId: id, inId: picked });
    }
    setPicked(null);
  };
  const pickBench = (id: string) => {
    if (queuedIn.has(id)) return;
    if (!picked) return setPicked(id);
    if (picked === id) return setPicked(null);
    const pickedOnPitch = mine.onPitch.some((p) => p.playerId === picked);
    if (pickedOnPitch && subsLeft > 0 && !queuedOut.has(picked)) {
      onQueue({ kind: "substitution", outId: picked, inId: id });
      setPicked(null);
    } else {
      setPicked(id);
    }
  };

  const tacticChanges = (Object.keys(draft) as Array<keyof TacticSettings>).filter(
    (key) => draft[key] !== mine.tactic[key],
  );
  const applyTactic = () => {
    const change: Partial<TacticSettings> = {};
    for (const key of tacticChanges) Object.assign(change, { [key]: draft[key] });
    if (tacticChanges.length > 0) onQueue({ kind: "tactic", tactic: change });
  };

  return (
    <div className="space-y-6">
      <Card className="border-border bg-card/70">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="font-mono text-xs tracking-[0.25em] text-accent">
            VOTRE ÉQUIPE · {mine.tactic.formation}
          </CardTitle>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <Switch
              checked={!manual}
              onCheckedChange={(auto) => onQueue({ kind: "mode", mode: auto ? "auto" : "manual" })}
            />
            L'adjoint gère
          </label>
        </CardHeader>
        <CardContent className="space-y-4">
          <MiniPitch side={mine} picked={picked} queuedOut={queuedOut} onPick={pickPitch} />
          <p className="text-xs text-muted-foreground">
            Touchez un joueur puis un remplaçant pour le remplacer, ou un autre joueur pour permuter
            leurs postes. Changements restants : {Math.max(0, subsLeft)}.
          </p>
          <div>
            <p className="mb-2 font-mono text-[10px] tracking-widest text-muted-foreground">
              REMPLAÇANTS
            </p>
            <div className="flex flex-wrap gap-2">
              {mine.bench.length === 0 && (
                <span className="text-xs text-muted-foreground">Banc vide</span>
              )}
              {mine.bench.map((p) => (
                <button
                  key={p.playerId}
                  type="button"
                  disabled={queuedIn.has(p.playerId)}
                  onClick={() => pickBench(p.playerId)}
                  className={`rounded-md border px-2 py-1 text-left text-xs transition-colors ${
                    picked === p.playerId
                      ? "border-primary bg-primary/15"
                      : "border-border bg-background/40 hover:bg-secondary/60"
                  } disabled:opacity-40`}
                >
                  <span className="font-mono text-accent">{p.primary}</span> {p.name}{" "}
                  <span className="text-muted-foreground">{p.overall}</span>
                </button>
              ))}
            </div>
          </div>
          {queue.length > 0 && (
            <div className="rounded-md border border-primary/40 bg-primary/5 p-3 text-xs">
              <p className="mb-1 font-medium text-foreground">
                Décisions appliquées à la {nextLabel}
              </p>
              <ul className="space-y-1">
                {queue.map((action, i) => (
                  <li key={i} className="flex items-center gap-2">
                    <span className="flex-1">{describeAction(action, nameOf)}</span>
                    <button
                      type="button"
                      className="text-muted-foreground hover:text-foreground"
                      onClick={() => onUnqueue(i)}
                      aria-label="Annuler"
                    >
                      <X className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="border-border bg-card/70">
        <CardHeader>
          <CardTitle className="font-mono text-xs tracking-[0.25em] text-accent">
            CONSIGNES
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground">Formation</span>
              <Select
                value={draft.formation}
                onValueChange={(v) => setDraft((d) => ({ ...d, formation: v }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FORMATION_NAMES.map((f) => (
                    <SelectItem key={f} value={f}>
                      {f}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            {TACTIC_FIELDS.map((field) => (
              <label key={field.key} className="space-y-1 text-xs">
                <span className="text-muted-foreground">{field.label}</span>
                <Select
                  value={draft[field.key]}
                  onValueChange={(v) => setDraft((d) => ({ ...d, [field.key]: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {field.options.map(([value, label]) => (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <Switch
                checked={draft.counter_attack}
                onCheckedChange={(v) => setDraft((d) => ({ ...d, counter_attack: v }))}
              />
              Contre-attaque
            </label>
            <Button
              size="sm"
              className="ml-auto"
              disabled={tacticChanges.length === 0}
              onClick={applyTactic}
            >
              Donner les consignes
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="border-border bg-card/70">
        <CardContent className="grid grid-cols-3 gap-3 py-4 text-center text-xs">
          <Stat label="Possession" value={`${possessionMine} %`} />
          <Stat
            label="Tirs (cadrés)"
            value={`${mine.shots} (${mine.shotsOnTarget}) – ${theirs.shots} (${theirs.shotsOnTarget})`}
          />
          <Stat label="xG" value={`${mine.xg.toFixed(2)} – ${theirs.xg.toFixed(2)}`} />
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="font-medium text-foreground">{value}</p>
      <p className="mt-1 font-mono text-[10px] tracking-widest text-muted-foreground">
        {label.toUpperCase()}
      </p>
    </div>
  );
}

function describeAction(action: Action, nameOf: (id: string) => string): string {
  switch (action.kind) {
    case "substitution":
      return `🔁 ${nameOf(action.inId)} remplace ${nameOf(action.outId)}`;
    case "swap":
      return `↔️ ${nameOf(action.playerA)} et ${nameOf(action.playerB)} permutent`;
    case "mode":
      return action.mode === "auto" ? "🤝 L'adjoint reprend la main" : "🎛️ Vous reprenez la main";
    case "tactic":
      return `📋 Nouvelles consignes (${Object.values(action.tactic).map(String).join(", ")})`;
  }
}

/** Terrain : les joueurs à leur poste dans la formation en cours. */
function MiniPitch({
  side,
  picked,
  queuedOut,
  onPick,
}: {
  side: LiveSideState;
  picked: string | null;
  queuedOut: Set<string>;
  onPick: (playerId: string) => void;
}) {
  const placed = useMemo(() => placePlayers(side), [side]);
  return (
    <div className="relative aspect-[16/10] w-full overflow-hidden rounded-md border border-success/30 bg-success/10">
      <div className="pointer-events-none absolute inset-y-2 left-1/2 w-px bg-success/30" />
      <div className="pointer-events-none absolute left-1/2 top-1/2 size-16 -translate-x-1/2 -translate-y-1/2 rounded-full border border-success/30" />
      {placed.map(({ player, x, y }) => (
        <button
          key={player.playerId}
          type="button"
          onClick={() => onPick(player.playerId)}
          className="absolute flex w-20 -translate-x-1/2 -translate-y-1/2 flex-col items-center"
          style={{ left: `${x}%`, top: `${y}%` }}
        >
          <span
            className={`flex size-8 items-center justify-center rounded-full border-2 font-mono text-[10px] font-bold ${
              picked === player.playerId
                ? "border-primary bg-primary text-primary-foreground"
                : queuedOut.has(player.playerId)
                  ? "border-warning bg-background/80 text-warning"
                  : "border-foreground/40 bg-background/90 text-foreground"
            }`}
          >
            {player.slot}
          </span>
          <span className="mt-0.5 max-w-20 truncate rounded bg-background/80 px-1 text-[10px] leading-tight">
            {player.name.split(" ").slice(-1)[0]}
            {player.yellowCards > 0 && " 🟨"}
          </span>
          <span className="mt-0.5 h-1 w-10 overflow-hidden rounded-full bg-secondary">
            <span
              className={`block h-full ${conditionTone(player.condition)}`}
              style={{ width: `${player.condition}%` }}
            />
          </span>
          <span className="font-mono text-[9px] text-muted-foreground">
            {player.rating.toFixed(1)}
          </span>
        </button>
      ))}
    </div>
  );
}

function placePlayers(
  side: LiveSideState,
): Array<{ player: LivePlayerState; x: number; y: number }> {
  const slots = [...(FORMATIONS[side.tactic.formation] ?? FORMATIONS["4-4-2"]!)];
  const out: Array<{ player: LivePlayerState; x: number; y: number }> = [];
  const free = [...side.onPitch];
  for (const slot of slots) {
    const index = free.findIndex((p) => p.slot === slot.pos);
    if (index === -1) continue;
    out.push({ player: free.splice(index, 1)[0]!, x: slot.x, y: slot.y });
  }
  // Joueurs hors schéma (poste exotique) : alignés sur la ligne du milieu.
  free.forEach((player, i) => out.push({ player, x: 50, y: 15 + i * 20 }));
  return out;
}

function EventFeed({
  events,
  halfTimeTick,
  homeId,
  homeColor,
  awayColor,
}: {
  events: EngineEvent[];
  halfTimeTick: number;
  homeId: string;
  homeColor: string;
  awayColor: string;
}) {
  const shown = [...events].reverse();
  return (
    <Card className="border-border bg-card/70">
      <CardHeader>
        <CardTitle className="font-mono text-xs tracking-[0.25em] text-accent">
          FIL DU MATCH
        </CardTitle>
      </CardHeader>
      <CardContent>
        {shown.length === 0 ? (
          <p className="text-sm text-muted-foreground">Coup d'envoi imminent…</p>
        ) : (
          <ul className="max-h-[560px] space-y-1.5 overflow-y-auto pr-1">
            {shown.map((e, i) => (
              <li
                key={`${e.tick}-${i}`}
                className={`flex items-baseline gap-2 border-l-2 pl-2 text-sm ${
                  e.type === "goal" || e.type === "penalty_goal" ? "font-semibold" : ""
                }`}
                style={{ borderColor: e.clubId === homeId ? homeColor : awayColor }}
              >
                <span className="w-12 shrink-0 font-mono text-xs text-muted-foreground">
                  {tickLabel(e.tick ?? e.minute, halfTimeTick)}
                </span>
                <span>{EVENT_ICONS[e.type] ?? "•"}</span>
                <span className="text-foreground/90">{e.detail}</span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function FinalPanel({
  mine,
  validating,
  onValidate,
  nextLabel,
  onNext,
  events,
  halfTimeTick,
  homeId,
  homeColor,
  awayColor,
}: {
  mine: LiveSideState;
  validating: boolean;
  onValidate: () => void;
  /** Match suivant de la semaine (coupe) encore jouable en direct. */
  nextLabel: string | null;
  onNext: () => void;
  events: EngineEvent[];
  halfTimeTick: number;
  homeId: string;
  homeColor: string;
  awayColor: string;
}) {
  const best = [...mine.onPitch].sort((a, b) => b.rating - a.rating).slice(0, 3);
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1.25fr]">
      <Card className="border-border bg-card/70">
        <CardHeader>
          <CardTitle className="font-mono text-xs tracking-[0.25em] text-accent">
            COUP DE SIFFLET FINAL
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1 text-sm">
            <p className="text-xs text-muted-foreground">Meilleurs joueurs sur le terrain</p>
            {best.map((p) => (
              <div key={p.playerId} className="flex items-center gap-2">
                <span className="flex-1">{p.name}</span>
                <Badge variant="secondary" className="font-mono">
                  {p.rating.toFixed(1)}
                </Badge>
              </div>
            ))}
          </div>
          {nextLabel ? (
            <>
              <p className="text-xs text-muted-foreground">
                Le résultat est définitif. Place au match suivant de la semaine ({nextLabel}) ; si
                vous validez maintenant, l'adjoint le jouera.
              </p>
              <Button className="w-full" disabled={validating} onClick={onNext}>
                Jouer {nextLabel} en direct
              </Button>
              <Button
                className="w-full"
                variant="outline"
                disabled={validating}
                onClick={onValidate}
              >
                {validating ? "Simulation de la journée…" : "Valider et jouer la journée"}
              </Button>
            </>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                Le résultat est définitif. Validez pour jouer le reste de la journée (autres matchs,
                finances, entraînement).
              </p>
              <Button className="w-full" disabled={validating} onClick={onValidate}>
                {validating ? "Simulation de la journée…" : "Valider et jouer la journée"}
              </Button>
            </>
          )}
        </CardContent>
      </Card>
      <EventFeed
        events={events}
        halfTimeTick={halfTimeTick}
        homeId={homeId}
        homeColor={homeColor}
        awayColor={awayColor}
      />
    </div>
  );
}
