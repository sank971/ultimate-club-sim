// Page Tactique : terrain interactif, placement des titulaires et réglages.

import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Crown,
  GripVertical,
  HeartPulse,
  Save,
  Shield,
  UserRound,
  Users,
  Wand2,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { getTacticsSetup, saveTacticsSetup } from "@/lib/tactics.functions";
import {
  FORMATIONS,
  FORMATION_NAMES,
  POSITION_LABELS,
  positionCompatibility,
  DEFAULT_TACTIC,
  type PositionCode,
  type TacticSettings,
} from "@/engine/positions";
import { buildAutoLineup, type LineupSlotAssignment } from "@/engine/lineup";
import { calculateLineupRating } from "@/engine/team-rating";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const setupQueryOptions = queryOptions({
  queryKey: ["tactics-setup"],
  queryFn: () => getTacticsSetup(),
});

export const Route = createFileRoute("/_authenticated/tactique")({
  loader: ({ context }) => context.queryClient.ensureQueryData(setupQueryOptions),
  head: () => ({
    meta: [
      { title: "Tactique — MatchDay Manager" },
      {
        name: "description",
        content:
          "Composez votre onze titulaire sur le terrain interactif et réglez mentalité, pressing et style de jeu.",
      },
      { property: "og:title", content: "Tactique — MatchDay Manager" },
      {
        property: "og:description",
        content:
          "Composez votre onze titulaire sur le terrain interactif et réglez mentalité, pressing et style de jeu.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TactiquePage,
});

interface SquadPlayer {
  id: string;
  first_name: string;
  last_name: string;
  primary_position: string;
  secondary_positions: unknown;
  overall: number;
  condition: number;
  form: number;
  fatigue: number;
}

const fatigueTone = (fatigue: number) =>
  fatigue < 30 ? "bg-success" : fatigue < 60 ? "bg-warning" : "bg-destructive";

type AssignMap = Record<string, string | null>;

function TactiquePage() {
  const { data } = useSuspenseQuery(setupQueryOptions);
  if (!data) {
    return (
      <AppShell>
        <p className="text-muted-foreground">Aucun club géré.</p>
      </AppShell>
    );
  }
  return (
    <AppShell>
      <TacticsEditor key={`${data.clubId}:${data.lineup?.updated_at ?? "new"}`} data={data} />
    </AppShell>
  );
}

function TacticsEditor({
  data,
}: {
  data: NonNullable<Awaited<ReturnType<typeof getTacticsSetup>>>;
}) {
  const queryClient = useQueryClient();
  const saveFn = useServerFn(saveTacticsSetup);

  const players = data.players as unknown as SquadPlayer[];
  const playerById = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const injuredIds = useMemo(() => {
    const set = new Set<string>();
    for (const inj of data.injuries) {
      if (!data.gameDate || inj.return_date >= data.gameDate) set.add(inj.player_id);
    }
    return set;
  }, [data.injuries, data.gameDate]);
  const suspendedIds = useMemo(() => new Set(data.suspendedIds), [data.suspendedIds]);

  const initialTactic: TacticSettings = data.tactic
    ? {
        formation: data.tactic.formation,
        mentality: data.tactic.mentality as TacticSettings["mentality"],
        pressing: data.tactic.pressing as TacticSettings["pressing"],
        tempo: data.tactic.tempo as TacticSettings["tempo"],
        width: data.tactic.width as TacticSettings["width"],
        defensive_line: data.tactic.defensive_line as TacticSettings["defensive_line"],
        build_up: data.tactic.build_up as TacticSettings["build_up"],
        passing_style: data.tactic.passing_style as TacticSettings["passing_style"],
        counter_attack: data.tactic.counter_attack,
      }
    : DEFAULT_TACTIC;

  const [tactic, setTactic] = useState<TacticSettings>(initialTactic);
  const [assign, setAssign] = useState<AssignMap>(() => {
    const slots = FORMATIONS[initialTactic.formation] ?? FORMATIONS["4-4-2"]!;
    const map: AssignMap = {};
    for (const s of slots) map[s.key] = null;
    const stored = data.lineup?.slots;
    if (Array.isArray(stored)) {
      for (const s of stored as unknown as LineupSlotAssignment[]) {
        if (s.slotKey in map && playerById.has(s.playerId)) map[s.slotKey] = s.playerId;
      }
    }
    return map;
  });
  const [benchIds, setBenchIds] = useState<string[]>(() => {
    const starters = new Set(
      Array.isArray(data.lineup?.slots)
        ? (data.lineup.slots as unknown as LineupSlotAssignment[]).map((slot) => slot.playerId)
        : [],
    );
    const storedBench = Array.isArray(data.lineup?.bench) ? (data.lineup.bench as string[]) : [];
    const validStored = storedBench.filter((id) => playerById.has(id) && !starters.has(id));
    if (validStored.length > 0) return validStored.slice(0, 7);
    return players
      .filter((player) => !starters.has(player.id))
      .sort((a, b) => b.overall - a.overall)
      .slice(0, 7)
      .map((player) => player.id);
  });
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [captainId, setCaptainId] = useState(() => {
    const savedSlots = Array.isArray(data.lineup?.slots)
      ? (data.lineup.slots as unknown as LineupSlotAssignment[])
      : [];
    const savedCaptainId = data.lineup?.captain_id;
    return savedCaptainId && savedSlots.some((slot) => slot.playerId === savedCaptainId)
      ? savedCaptainId
      : "";
  });

  const slots = FORMATIONS[tactic.formation] ?? FORMATIONS["4-4-2"]!;
  const slotPosByKey = useMemo(() => new Map(slots.map((s) => [s.key, s.pos])), [slots]);

  const assignedIds = useMemo(
    () => new Set(Object.values(assign).filter((v): v is string => !!v)),
    [assign],
  );
  const effectiveBenchIds = useMemo(
    () => benchIds.filter((id) => !assignedIds.has(id)),
    [benchIds, assignedIds],
  );

  const secondaryOf = (p: SquadPlayer): PositionCode[] =>
    Array.isArray(p.secondary_positions) ? (p.secondary_positions as PositionCode[]) : [];

  const compatOf = (slotKey: string): number => {
    const pid = assign[slotKey];
    const pos = slotPosByKey.get(slotKey);
    const p = pid ? playerById.get(pid) : undefined;
    if (!p || !pos) return 0;
    return positionCompatibility(pos, p.primary_position as PositionCode, secondaryOf(p));
  };

  /** Place un joueur sur un slot, avec échange si l'un des deux est déjà placé. */
  const placePlayer = (slotKey: string, playerId: string) => {
    const alreadyStarting = Object.keys(assign).some((key) => assign[key] === playerId);
    const displaced = assign[slotKey];
    if (captainId && captainId === displaced && !alreadyStarting) setCaptainId("");
    setAssign((prev) => {
      const next = { ...prev };
      const previousSlot = Object.keys(next).find((k) => next[k] === playerId);
      const displaced = next[slotKey] ?? null;
      if (previousSlot) next[previousSlot] = displaced;
      next[slotKey] = playerId;
      return next;
    });
    setBenchIds((prev) => prev.filter((id) => id !== playerId));
    setDirty(true);
    setSelectedSlot(null);
  };

  const removeFromStartingEleven = (playerId: string) => {
    setAssign((prev) =>
      Object.fromEntries(
        Object.entries(prev).map(([key, id]) => [key, id === playerId ? null : id]),
      ),
    );
  };

  const moveToBench = (playerId: string) => {
    if (effectiveBenchIds.includes(playerId)) return;
    if (effectiveBenchIds.length >= 7) {
      toast.error("Le banc est complet", {
        description: "Placez d'abord un remplaçant en réserve (7 maximum).",
      });
      return;
    }
    removeFromStartingEleven(playerId);
    if (captainId === playerId) setCaptainId("");
    setBenchIds((prev) => [...prev, playerId]);
    setDirty(true);
    setSelectedSlot(null);
  };

  const moveToReserves = (playerId: string) => {
    removeFromStartingEleven(playerId);
    if (captainId === playerId) setCaptainId("");
    setBenchIds((prev) => prev.filter((id) => id !== playerId));
    setDirty(true);
    setSelectedSlot(null);
  };

  const autoPick = (formation: string) => {
    const auto = buildAutoLineup(
      players.map((p) => ({
        playerId: p.id,
        primary: p.primary_position as PositionCode,
        secondary: secondaryOf(p),
        overall: p.overall,
        condition: p.condition,
        form: p.form,
        injured: injuredIds.has(p.id),
        suspended: suspendedIds.has(p.id),
      })),
      formation,
    );
    const next: AssignMap = {};
    for (const s of FORMATIONS[formation] ?? FORMATIONS["4-4-2"]!) next[s.key] = null;
    for (const a of auto.starters) next[a.slotKey] = a.playerId;
    return next;
  };

  const changeFormation = (formation: string) => {
    setTactic((t) => ({ ...t, formation }));
    // Préserve les joueurs dont le poste existe encore, complète le reste.
    const newSlots = FORMATIONS[formation] ?? FORMATIONS["4-4-2"]!;
    const next: AssignMap = {};
    const used = new Set<string>();
    for (const s of newSlots) {
      const kept = Object.entries(assign).find(
        ([key, pid]) =>
          pid && !used.has(pid) && slotPosByKey.get(key) === s.pos && playerById.has(pid),
      );
      next[s.key] = kept ? kept[1] : null;
      if (kept?.[1]) used.add(kept[1]);
    }
    // Complète les slots vides avec les meilleurs joueurs restants.
    const remaining = players
      .filter((p) => !used.has(p.id) && !injuredIds.has(p.id) && !suspendedIds.has(p.id))
      .sort((a, b) => b.overall - a.overall);
    for (const s of newSlots) {
      if (next[s.key]) continue;
      let best: SquadPlayer | null = null;
      let bestScore = -1;
      for (const p of remaining) {
        if (used.has(p.id)) continue;
        const score =
          p.overall *
          positionCompatibility(s.pos, p.primary_position as PositionCode, secondaryOf(p));
        if (score > bestScore) {
          bestScore = score;
          best = p;
        }
      }
      if (best) {
        next[s.key] = best.id;
        used.add(best.id);
      }
    }
    setAssign(next);
    if (captainId && !Object.values(next).includes(captainId)) setCaptainId("");
    setDirty(true);
    setSelectedSlot(null);
  };

  const onSave = async () => {
    const slotsPayload: LineupSlotAssignment[] = [];
    for (const s of slots) {
      const pid = assign[s.key];
      if (!pid) {
        toast.error("Il manque des titulaires", {
          description: "Chaque poste du terrain doit être occupé.",
        });
        return;
      }
      slotsPayload.push({
        slotKey: s.key,
        slotPos: s.pos,
        playerId: pid,
        compatibility: compatOf(s.key),
      });
    }
    if (!captainId || !slotsPayload.some((slot) => slot.playerId === captainId)) {
      toast.error("Choisissez un capitaine", {
        description: "Le capitaine doit faire partie des titulaires.",
      });
      return;
    }
    const bench = effectiveBenchIds.slice(0, 7);

    setSaving(true);
    try {
      await saveFn({ data: { tactic, slots: slotsPayload, bench, captainId } });
      toast.success("Tactique enregistrée", {
        description: "Elle sera utilisée lors de la prochaine journée.",
      });
      setDirty(false);
      await queryClient.invalidateQueries({ queryKey: ["tactics-setup"] });
    } catch (e) {
      toast.error("Échec de l'enregistrement", {
        description: e instanceof Error ? e.message : "Erreur inconnue",
      });
    } finally {
      setSaving(false);
    }
  };

  const lowCompatCount = slots.filter((s) => {
    const c = compatOf(s.key);
    return assign[s.key] && c < 0.7;
  }).length;
  const lineupRating = calculateLineupRating(
    slots.flatMap((slot) => {
      const playerId = assign[slot.key];
      const player = playerId ? playerById.get(playerId) : undefined;
      return player ? [{ overall: player.overall, compatibility: compatOf(slot.key) }] : [];
    }),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Tactique</h1>
          <p className="text-sm text-muted-foreground">
            {data.clubName} — cliquez sur un poste puis sur un joueur, ou glissez-déposez.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="rounded-md border border-primary/30 bg-primary/10 px-3 py-1.5 text-right">
            <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              Note du onze
            </p>
            <p className="font-display text-lg font-bold leading-none text-primary">
              {lineupRating ?? "—"}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              const next = autoPick(tactic.formation);
              setAssign(next);
              if (captainId && !Object.values(next).includes(captainId)) setCaptainId("");
              setDirty(true);
            }}
          >
            <Wand2 className="size-4" />
            Auto
          </Button>
          <Button size="sm" onClick={onSave} disabled={saving || !dirty}>
            <Save className="size-4" />
            {saving ? "Enregistrement…" : "Enregistrer"}
          </Button>
        </div>
      </div>

      {/* Sélecteur de formation */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          Formation
        </span>
        {FORMATION_NAMES.map((f) => (
          <button
            key={f}
            onClick={() => changeFormation(f)}
            className={`rounded-md border px-3 py-1.5 font-mono text-sm transition-colors ${
              f === tactic.formation
                ? "border-primary bg-primary/15 text-primary"
                : "border-border bg-card text-muted-foreground hover:text-foreground"
            }`}
          >
            {f}
          </button>
        ))}
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">Capitaine</span>
          <Select
            value={captainId || undefined}
            onValueChange={(id) => {
              setCaptainId(id);
              setDirty(true);
            }}
            disabled={assignedIds.size === 0}
          >
            <SelectTrigger className="h-8 w-52">
              <SelectValue placeholder="Choisir un joueur" />
            </SelectTrigger>
            <SelectContent>
              {slots.flatMap((slot) => {
                const id = assign[slot.key];
                const player = id ? playerById.get(id) : undefined;
                return player
                  ? [
                      <SelectItem key={player.id} value={player.id}>
                        {player.first_name} {player.last_name}
                      </SelectItem>,
                    ]
                  : [];
              })}
            </SelectContent>
          </Select>
        </div>
        <div className="ml-auto flex items-center gap-3 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <HeartPulse className="size-3.5 text-destructive" />
            Blessé
          </span>
          <span className="inline-flex items-center gap-1">
            <Crown className="size-3.5 text-accent" />
            Capitaine
          </span>
        </div>
        {lowCompatCount > 0 && (
          <span className="text-xs text-destructive">
            {lowCompatCount} joueur{lowCompatCount > 1 ? "s" : ""} hors poste
          </span>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        {/* Terrain */}
        <div className="relative aspect-[100/64] w-full overflow-hidden rounded-xl border border-border bg-[radial-gradient(ellipse_at_center,hsl(var(--accent)/0.06),transparent_70%)] bg-card">
          {/* Lignes du terrain */}
          <div className="pointer-events-none absolute inset-3 rounded-sm border border-accent/20" />
          <div className="pointer-events-none absolute left-1/2 top-3 bottom-3 w-px bg-accent/20" />
          <div className="pointer-events-none absolute left-1/2 top-1/2 size-20 -translate-x-1/2 -translate-y-1/2 rounded-full border border-accent/20" />
          <div className="pointer-events-none absolute left-3 top-1/2 h-2/5 w-[10%] -translate-y-1/2 border border-l-0 border-accent/20" />
          <div className="pointer-events-none absolute right-3 top-1/2 h-2/5 w-[10%] -translate-y-1/2 border border-r-0 border-accent/20" />

          {slots.map((slot) => {
            const pid = assign[slot.key];
            const p = pid ? playerById.get(pid) : undefined;
            const compat = pid ? compatOf(slot.key) : 0;
            const selected = selectedSlot === slot.key;
            const injured = !!p && injuredIds.has(p.id);
            const captain = !!p && captainId === p.id;
            const ring = !pid
              ? "border-dashed border-muted-foreground/40"
              : compat >= 0.9
                ? "border-accent"
                : compat >= 0.7
                  ? "border-muted-foreground"
                  : "border-destructive";
            return (
              <button
                key={slot.key}
                onClick={() => setSelectedSlot(selected ? null : slot.key)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const dragged = e.dataTransfer.getData("text/player-id");
                  if (dragged && playerById.has(dragged)) placePlayer(slot.key, dragged);
                }}
                className="group absolute -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${slot.x}%`, top: `${slot.y}%` }}
              >
                <div
                  draggable={!!p}
                  onDragStart={(e) => {
                    if (pid) e.dataTransfer.setData("text/player-id", pid);
                  }}
                  className={`relative flex size-12 flex-col items-center justify-center rounded-full border-2 bg-background/90 shadow-lg transition-transform group-hover:scale-105 ${ring} ${
                    injured ? "border-destructive bg-destructive/10" : ""
                  } ${selected ? "scale-110 shadow-primary/40" : ""}`}
                >
                  <span className="text-[9px] font-semibold uppercase leading-none text-muted-foreground">
                    {slot.pos}
                  </span>
                  <span className="font-display text-sm font-bold leading-tight">
                    {p ? p.overall : "—"}
                  </span>
                  {p && (
                    <span
                      className="mt-0.5 h-1 w-8 overflow-hidden rounded-full bg-muted"
                      title={`Fatigue : ${p.fatigue} %`}
                    >
                      <span
                        className={`block h-full rounded-full ${fatigueTone(p.fatigue)}`}
                        style={{ width: `${p.fatigue}%` }}
                      />
                    </span>
                  )}
                  {injured && (
                    <span
                      className="absolute -left-1 -top-1 flex size-4 items-center justify-center rounded-full border border-card bg-destructive text-[9px] font-bold text-white"
                      title="Joueur blessé"
                      aria-label="Blessé"
                    >
                      !
                    </span>
                  )}
                  {captain && (
                    <span
                      className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full border border-card bg-accent text-[9px] font-bold text-accent-foreground"
                      title="Capitaine"
                      aria-label="Capitaine"
                    >
                      C
                    </span>
                  )}
                </div>
                <div
                  className={`mt-1 flex max-w-24 items-center justify-center gap-1 rounded px-1 text-center text-[10px] leading-tight ${
                    p ? "bg-background/80 text-foreground" : "text-muted-foreground"
                  }`}
                >
                  <span className="truncate">{p ? p.last_name : POSITION_LABELS[slot.pos]}</span>
                  {injured && (
                    <span className="shrink-0 rounded bg-destructive/15 px-1 font-semibold text-destructive">
                      BL
                    </span>
                  )}
                  {p && suspendedIds.has(p.id) && (
                    <span className="shrink-0 text-destructive" title="Suspendu">
                      susp.
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Réglages tactiques */}
        <div className="space-y-4 rounded-xl border border-border bg-card p-4">
          <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            Consignes
          </h2>
          <Segmented
            label="Mentalité"
            value={tactic.mentality}
            onChange={(v) => {
              setTactic((t) => ({ ...t, mentality: v }));
              setDirty(true);
            }}
            options={[
              { value: "defensive", label: "Défensive" },
              { value: "balanced", label: "Équilibrée" },
              { value: "attacking", label: "Offensive" },
            ]}
          />
          <Segmented
            label="Pressing"
            value={tactic.pressing}
            onChange={(v) => {
              setTactic((t) => ({ ...t, pressing: v }));
              setDirty(true);
            }}
            options={[
              { value: "low", label: "Faible" },
              { value: "medium", label: "Moyen" },
              { value: "high", label: "Haut" },
            ]}
          />
          <Segmented
            label="Tempo"
            value={tactic.tempo}
            onChange={(v) => {
              setTactic((t) => ({ ...t, tempo: v }));
              setDirty(true);
            }}
            options={[
              { value: "slow", label: "Lent" },
              { value: "normal", label: "Normal" },
              { value: "fast", label: "Rapide" },
            ]}
          />
          <Segmented
            label="Largeur"
            value={tactic.width}
            onChange={(v) => {
              setTactic((t) => ({ ...t, width: v }));
              setDirty(true);
            }}
            options={[
              { value: "narrow", label: "Resserré" },
              { value: "normal", label: "Normal" },
              { value: "wide", label: "Large" },
            ]}
          />
          <Segmented
            label="Ligne défensive"
            value={tactic.defensive_line}
            onChange={(v) => {
              setTactic((t) => ({ ...t, defensive_line: v }));
              setDirty(true);
            }}
            options={[
              { value: "deep", label: "Basse" },
              { value: "medium", label: "Moyenne" },
              { value: "high", label: "Haute" },
            ]}
          />
          <Segmented
            label="Relance"
            value={tactic.build_up}
            onChange={(v) => {
              setTactic((t) => ({ ...t, build_up: v }));
              setDirty(true);
            }}
            options={[
              { value: "short", label: "Courte" },
              { value: "mixed", label: "Mixte" },
              { value: "long", label: "Longue" },
            ]}
          />
          <Segmented
            label="Passes"
            value={tactic.passing_style}
            onChange={(v) => {
              setTactic((t) => ({ ...t, passing_style: v }));
              setDirty(true);
            }}
            options={[
              { value: "short", label: "Courtes" },
              { value: "mixed", label: "Mixtes" },
              { value: "direct", label: "Directes" },
            ]}
          />
          <button
            onClick={() => {
              setTactic((t) => ({ ...t, counter_attack: !t.counter_attack }));
              setDirty(true);
            }}
            className={`w-full rounded-lg border px-3 py-2 text-sm transition-colors ${
              tactic.counter_attack
                ? "border-accent bg-accent/15 text-accent"
                : "border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            Contre-attaque {tactic.counter_attack ? "activée" : "désactivée"}
          </button>
        </div>
      </div>

      {/* Répartition de l'effectif */}
      <div className="rounded-xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div>
            <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-muted-foreground">
              Répartition de l'effectif
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Glissez un joueur vers le terrain, le banc ou la réserve.
            </p>
          </div>
          <div className="text-xs text-muted-foreground">
            {selectedSlot && (
              <span className="text-primary">
                Choisissez un joueur pour {POSITION_LABELS[slotPosByKey.get(selectedSlot) ?? "GK"]}
              </span>
            )}
          </div>
        </div>
        <div className="grid gap-4 p-4 lg:grid-cols-3">
          <PlayerGroup
            title="Titulaires"
            detail={`${assignedIds.size}/11`}
            icon={<Shield className="size-4 text-primary" />}
            players={players.filter((player) => assignedIds.has(player.id))}
            empty="Déposez les joueurs sur le terrain"
            onDrop={() => undefined}
            {...{
              selectedSlot,
              slotPosByKey,
              secondaryOf,
              injuredIds,
              suspendedIds,
              captainId,
              placePlayer,
            }}
          />
          <PlayerGroup
            title="Remplaçants"
            detail={`${effectiveBenchIds.length}/7`}
            icon={<Users className="size-4 text-accent" />}
            players={effectiveBenchIds.flatMap((id) => {
              const player = playerById.get(id);
              return player ? [player] : [];
            })}
            empty="Déposez ici jusqu'à 7 remplaçants"
            onDrop={moveToBench}
            {...{
              selectedSlot,
              slotPosByKey,
              secondaryOf,
              injuredIds,
              suspendedIds,
              captainId,
              placePlayer,
            }}
          />
          <PlayerGroup
            title="Réservistes"
            detail={`${players.length - assignedIds.size - effectiveBenchIds.length}`}
            icon={<UserRound className="size-4 text-muted-foreground" />}
            players={players.filter(
              (player) => !assignedIds.has(player.id) && !effectiveBenchIds.includes(player.id),
            )}
            empty="Aucun joueur en réserve"
            onDrop={moveToReserves}
            {...{
              selectedSlot,
              slotPosByKey,
              secondaryOf,
              injuredIds,
              suspendedIds,
              captainId,
              placePlayer,
            }}
          />
        </div>
      </div>
    </div>
  );
}

function PlayerGroup({
  title,
  detail,
  icon,
  players,
  empty,
  onDrop,
  selectedSlot,
  slotPosByKey,
  secondaryOf,
  injuredIds,
  suspendedIds,
  captainId,
  placePlayer,
}: {
  title: string;
  detail: string;
  icon: React.ReactNode;
  players: SquadPlayer[];
  empty: string;
  onDrop: (playerId: string) => void;
  selectedSlot: string | null;
  slotPosByKey: Map<string, PositionCode>;
  secondaryOf: (player: SquadPlayer) => PositionCode[];
  injuredIds: Set<string>;
  suspendedIds: Set<string>;
  captainId: string;
  placePlayer: (slotKey: string, playerId: string) => void;
}) {
  const targetPos = selectedSlot ? slotPosByKey.get(selectedSlot) : undefined;
  return (
    <section
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        const playerId = event.dataTransfer.getData("text/player-id");
        if (playerId) onDrop(playerId);
      }}
      className="min-h-40 overflow-hidden rounded-lg border border-border bg-background/50"
    >
      <header className="flex items-center gap-2 border-b border-border bg-secondary/30 px-3 py-2">
        {icon}
        <h3 className="flex-1 text-sm font-semibold">{title}</h3>
        <span className="rounded-full bg-background px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
          {detail}
        </span>
      </header>
      {players.length === 0 ? (
        <p className="p-6 text-center text-xs text-muted-foreground">{empty}</p>
      ) : (
        <ul className="divide-y divide-border">
          {players.map((player) => {
            const compatibility = targetPos
              ? positionCompatibility(
                  targetPos,
                  player.primary_position as PositionCode,
                  secondaryOf(player),
                )
              : null;
            return (
              <li key={player.id}>
                <button
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/player-id", player.id);
                  }}
                  onClick={() => {
                    if (selectedSlot) placePlayer(selectedSlot, player.id);
                  }}
                  className="flex w-full cursor-grab items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-secondary/60 active:cursor-grabbing"
                >
                  <GripVertical className="size-4 shrink-0 text-muted-foreground/60" />
                  <span className="w-7 font-mono text-[11px] font-semibold text-accent">
                    {player.primary_position}
                  </span>
                  <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm">
                    <span className="min-w-0 truncate">
                      {player.first_name} {player.last_name}
                    </span>
                    {injuredIds.has(player.id) && (
                      <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-destructive/15 px-1 py-0.5 text-[9px] font-semibold text-destructive">
                        <HeartPulse className="size-3" />
                        Blessé
                      </span>
                    )}
                    {captainId === player.id && (
                      <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-accent/20 px-1 py-0.5 text-[9px] font-semibold text-accent">
                        <Crown className="size-3" />
                        Cap.
                      </span>
                    )}
                    {suspendedIds.has(player.id) && (
                      <span className="ml-1 text-xs text-destructive" title="Suspendu">
                        susp.
                      </span>
                    )}
                  </span>
                  {compatibility !== null && (
                    <span
                      className={
                        compatibility < 0.7
                          ? "text-xs text-destructive"
                          : "text-xs text-muted-foreground"
                      }
                    >
                      {Math.round(compatibility * 100)}%
                    </span>
                  )}
                  <span className="font-display text-sm font-bold">{player.overall}</span>
                  <span
                    className="flex w-14 items-center gap-1.5 font-mono text-[10px] text-muted-foreground"
                    title={`Fatigue : ${player.fatigue} %`}
                  >
                    <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                      <span
                        className={`block h-full rounded-full ${fatigueTone(player.fatigue)}`}
                        style={{ width: `${player.fatigue}%` }}
                      />
                    </span>
                    {player.fatigue}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Segmented<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <div className="space-y-1.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <div className="flex gap-1 rounded-lg border border-border bg-background p-1">
        {options.map((o) => (
          <button
            key={o.value}
            onClick={() => onChange(o.value)}
            className={`flex-1 rounded-md px-2 py-1.5 text-xs transition-colors ${
              o.value === value
                ? "bg-primary/20 text-primary"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
