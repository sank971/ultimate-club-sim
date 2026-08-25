import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Crosshair } from "lucide-react";
import { getPlayerDetail } from "@/lib/player.functions";
import { AppShell } from "@/components/AppShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { POSITION_LABELS, type PositionCode } from "@/engine/positions";
import { formatMoney, ageAt, SQUAD_STATUS_LABELS } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/joueur/$playerId")({
  head: () => ({
    meta: [
      { title: "Joueur — Matchday" },
      {
        name: "description",
        content: "Fiche détaillée du joueur : attributs, statistiques et carrière.",
      },
    ],
  }),
  component: PlayerPage,
});

type Detail = NonNullable<Awaited<ReturnType<typeof getPlayerDetail>>>;
type Attrs = NonNullable<Detail["player"]["attrs"]>;

const ATTR_GROUPS: { label: string; keys: { key: keyof Attrs; label: string }[] }[] = [
  {
    label: "Technique",
    keys: [
      { key: "finishing", label: "Finition" },
      { key: "passing", label: "Passes" },
      { key: "first_touch", label: "Contrôle" },
      { key: "dribbling", label: "Dribble" },
      { key: "crossing", label: "Centres" },
      { key: "free_kicks", label: "Coups francs" },
      { key: "technique", label: "Technique" },
    ],
  },
  {
    label: "Physique",
    keys: [
      { key: "pace", label: "Vitesse" },
      { key: "acceleration", label: "Accélération" },
      { key: "stamina", label: "Endurance" },
      { key: "strength", label: "Force" },
      { key: "jumping", label: "Détente" },
      { key: "agility", label: "Agilité" },
    ],
  },
  {
    label: "Mental",
    keys: [
      { key: "vision", label: "Vision" },
      { key: "positioning", label: "Placement" },
      { key: "anticipation", label: "Anticipation" },
      { key: "composure", label: "Sang-froid" },
      { key: "aggression", label: "Agressivité" },
      { key: "decisions", label: "Décisions" },
      { key: "concentration", label: "Concentration" },
      { key: "leadership", label: "Leadership" },
    ],
  },
];

const GK_GROUP = {
  label: "Gardien",
  keys: [
    { key: "reflexes", label: "Réflexes" },
    { key: "diving", label: "Plongeons" },
    { key: "handling", label: "Prise de balle" },
    { key: "gk_positioning", label: "Placement" },
    { key: "aerial_ability", label: "Jeu aérien" },
    { key: "kicking", label: "Dégagements" },
    { key: "one_on_ones", label: "Un contre un" },
  ] as { key: keyof Attrs; label: string }[],
};

const ATTRIBUTE_LABELS = Object.fromEntries(
  [...ATTR_GROUPS, GK_GROUP].flatMap((group) => group.keys.map(({ key, label }) => [key, label])),
) as Record<string, string>;

const formatProgressDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

function barTone(v: number): string {
  if (v >= 75) return "bg-accent";
  if (v >= 60) return "bg-success";
  if (v >= 45) return "bg-warning";
  return "bg-muted-foreground";
}

function RadarChart({ axes }: { axes: { label: string; value: number }[] }) {
  const size = 280;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = 92;
  const angleAt = (i: number) => (Math.PI * 2 * i) / axes.length - Math.PI / 2;
  const pt = (i: number, r: number) => [
    cx + Math.cos(angleAt(i)) * r,
    cy + Math.sin(angleAt(i)) * r,
  ];
  const ring = (f: number) =>
    axes
      .map((_, i) =>
        pt(i, maxR * f)
          .map((n) => n.toFixed(1))
          .join(","),
      )
      .join(" ");
  const data = axes
    .map((a, i) =>
      pt(i, (Math.min(a.value, 99) / 100) * maxR)
        .map((n) => n.toFixed(1))
        .join(","),
    )
    .join(" ");

  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="mx-auto w-full max-w-72">
      {[0.25, 0.5, 0.75, 1].map((f) => (
        <polygon
          key={f}
          points={ring(f)}
          fill="none"
          className="stroke-border"
          strokeWidth={f === 1 ? 1.5 : 1}
        />
      ))}
      {axes.map((_, i) => {
        const [x, y] = pt(i, maxR);
        return (
          <line key={i} x1={cx} y1={cy} x2={x} y2={y} className="stroke-border" strokeWidth={1} />
        );
      })}
      <polygon points={data} className="fill-accent/25 stroke-accent" strokeWidth={2} />
      {axes.map((a, i) => {
        const [x, y] = pt(i, (Math.min(a.value, 99) / 100) * maxR);
        return <circle key={`p-${i}`} cx={x} cy={y} r={3} className="fill-accent" />;
      })}
      {axes.map((a, i) => {
        const [x, y] = pt(i, maxR + 20);
        return (
          <text
            key={`l-${i}`}
            x={x}
            y={y}
            textAnchor="middle"
            dominantBaseline="middle"
            className="fill-muted-foreground font-mono text-[10px]"
          >
            {a.label}
          </text>
        );
      })}
    </svg>
  );
}

function PlayerPage() {
  const { playerId } = Route.useParams();
  const fetchDetail = useServerFn(getPlayerDetail);
  const { data, isLoading } = useQuery({
    queryKey: ["player", playerId],
    queryFn: () => fetchDetail({ data: { playerId } }),
  });

  if (isLoading || !data) {
    return (
      <AppShell>
        <p className="animate-pulse text-muted-foreground">Chargement de la fiche joueur…</p>
      </AppShell>
    );
  }

  const {
    player,
    contract,
    injuries,
    seasonStats,
    recentMatches,
    transfers,
    progress,
    gameDate,
    isOwnClub,
  } = data;
  const attrs = player.attrs as Attrs | null;
  const hidden = player.hidden as { potential?: number } | null;
  const club = player.club as {
    name: string;
    short_name: string;
    primary_color: string;
    reputation: number;
  } | null;
  const isGk = player.primary_position === "GK";
  const age = ageAt(player.birth_date, gameDate);

  const radarAxes = isGk
    ? [
        { label: "RÉF", value: attrs?.reflexes ?? 0 },
        { label: "PLO", value: attrs?.diving ?? 0 },
        { label: "CAP", value: attrs?.handling ?? 0 },
        { label: "PLA", value: attrs?.gk_positioning ?? 0 },
        { label: "AÉR", value: attrs?.aerial_ability ?? 0 },
        { label: "DEG", value: attrs?.kicking ?? 0 },
        { label: "1V1", value: attrs?.one_on_ones ?? 0 },
      ]
    : [
        { label: "VIT", value: attrs?.pace ?? 0 },
        { label: "TIR", value: attrs?.finishing ?? 0 },
        { label: "PAS", value: attrs?.passing ?? 0 },
        { label: "DRI", value: attrs?.dribbling ?? 0 },
        { label: "DEF", value: attrs?.tackling ?? 0 },
        { label: "PHY", value: attrs?.strength ?? 0 },
        { label: "TEC", value: attrs?.technique ?? 0 },
      ];

  const groups = isGk ? [...ATTR_GROUPS, GK_GROUP] : ATTR_GROUPS;

  return (
    <AppShell>
      <Button variant="ghost" size="sm" asChild className="mb-4">
        <Link to={isOwnClub ? "/effectif" : "/transferts"}>
          <ArrowLeft className="size-4" /> Retour
        </Link>
      </Button>

      {/* En-tête */}
      <Card className="mb-6 animate-in-up border-border bg-card/70">
        <CardContent className="flex flex-wrap items-center gap-5 py-5">
          <span className="flex size-16 items-center justify-center rounded-xl border border-accent/50 font-display text-3xl font-bold text-accent">
            {player.overall}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl font-semibold">
                {player.first_name} {player.last_name}
              </h1>
              {injuries.length > 0 && (
                <Badge variant="destructive">
                  <Crosshair className="mr-1 size-3" />
                  Blessé — retour {injuries[0]!.return_date}
                </Badge>
              )}
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              {POSITION_LABELS[player.primary_position as PositionCode] ?? player.primary_position}
              {(player.secondary_positions as string[]).length > 0 &&
                ` · aussi ${(player.secondary_positions as string[])
                  .map((s) => POSITION_LABELS[s as PositionCode] ?? s)
                  .join(", ")}`}
              {" · "}
              {age} ans · {player.nationality} · {player.height_cm} cm ·{" "}
              {player.preferred_foot === "left" ? "Gaucher" : "Droitier"}
            </p>
            <p className="mt-1 flex items-center gap-2 text-sm">
              <span
                className="inline-block size-2.5 rounded-full"
                style={{ backgroundColor: club?.primary_color ?? "#888" }}
              />
              <span className="text-foreground">{club?.name ?? "Sans club"}</span>
              {hidden?.potential != null && (
                <span className="text-muted-foreground">
                  · Potentiel <span className="font-mono text-accent">{hidden.potential}</span>
                </span>
              )}
            </p>
          </div>
          <div className="text-right">
            <p className="font-mono text-xs tracking-widest text-muted-foreground">VALEUR</p>
            <p className="font-display text-xl font-semibold text-accent">
              {formatMoney(player.market_value)}
            </p>
            {!isOwnClub && (
              <Button size="sm" asChild className="mt-2">
                <Link to="/transferts">Recruter</Link>
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Radar */}
        <Card className="animate-in-up border-border bg-card/70">
          <CardHeader>
            <CardTitle className="font-mono text-xs tracking-[0.25em] text-accent">
              PROFIL
            </CardTitle>
          </CardHeader>
          <CardContent>
            <RadarChart axes={radarAxes} />
            <div className="mt-4 grid grid-cols-2 gap-3 text-center sm:grid-cols-4">
              {[
                { label: "Forme", value: player.form },
                { label: "Condition", value: player.condition },
                { label: "Moral", value: player.morale },
                { label: "Popularité", value: player.popularity },
              ].map((s) => (
                <div key={s.label}>
                  <p className="font-mono text-[10px] tracking-widest text-muted-foreground">
                    {s.label.toUpperCase()}
                  </p>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className={`h-full rounded-full ${barTone(s.value)}`}
                      style={{ width: `${s.value}%` }}
                    />
                  </div>
                  <p className="mt-1 font-mono text-xs text-foreground">{s.value}</p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Stats saison + contrat */}
        <div className="space-y-6">
          <Card className="animate-in-up border-border bg-card/70">
            <CardHeader>
              <CardTitle className="font-mono text-xs tracking-[0.25em] text-accent">
                SAISON EN COURS
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-5 gap-3 text-center">
              {[
                { label: "Matchs", value: seasonStats.apps },
                { label: "Buts", value: seasonStats.goals },
                { label: "Passes D.", value: seasonStats.assists },
                { label: "Minutes", value: seasonStats.minutes },
                {
                  label: "Note moy.",
                  value: seasonStats.avgRating != null ? seasonStats.avgRating.toFixed(1) : "—",
                },
              ].map((s) => (
                <div
                  key={s.label}
                  className="rounded-md border border-border bg-background/40 py-3"
                >
                  <p className="font-display text-xl font-semibold text-foreground">{s.value}</p>
                  <p className="mt-1 font-mono text-[10px] tracking-widest text-muted-foreground">
                    {s.label.toUpperCase()}
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card className="animate-in-up border-border bg-card/70">
            <CardHeader>
              <CardTitle className="font-mono text-xs tracking-[0.25em] text-accent">
                CONTRAT
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-3 gap-3 text-center">
              {[
                {
                  label: "Salaire",
                  value: contract ? `${formatMoney(contract.weekly_wage)}/sem` : "—",
                },
                { label: "Échéance", value: contract ? contract.end_date : "—" },
                {
                  label: "Statut",
                  value: contract
                    ? (SQUAD_STATUS_LABELS[contract.squad_status] ?? contract.squad_status)
                    : "—",
                },
              ].map((s) => (
                <div
                  key={s.label}
                  className="rounded-md border border-border bg-background/40 py-3"
                >
                  <p className="text-sm font-medium text-foreground">{s.value}</p>
                  <p className="mt-1 font-mono text-[10px] tracking-widest text-muted-foreground">
                    {s.label.toUpperCase()}
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>

      {hidden?.potential != null && (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <Card className="animate-in-up border-border bg-card/70">
            <CardHeader>
              <CardTitle className="font-mono text-xs tracking-[0.25em] text-accent">
                POTENTIEL
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="mb-3 flex items-end justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">Niveau actuel</p>
                  <p className="font-display text-3xl font-semibold">{player.overall}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm text-muted-foreground">Potentiel</p>
                  <p className="font-display text-3xl font-semibold text-accent">
                    {hidden.potential}
                  </p>
                </div>
              </div>
              <div className="h-3 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-accent transition-all"
                  style={{
                    width: `${Math.min(100, (player.overall / Math.max(hidden.potential, 1)) * 100)}%`,
                  }}
                />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Marge de progression estimée : {Math.max(0, hidden.potential - player.overall)}{" "}
                points
              </p>
            </CardContent>
          </Card>

          <Card className="animate-in-up border-border bg-card/70">
            <CardHeader>
              <CardTitle className="font-mono text-xs tracking-[0.25em] text-accent">
                PROGRESSION
              </CardTitle>
            </CardHeader>
            <CardContent>
              {progress.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Aucun gain enregistré pour le moment.
                </p>
              ) : (
                <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                  {progress.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-3 rounded-md border border-border bg-background/40 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">
                          {entry.attribute === "overall"
                            ? "Note générale"
                            : (ATTRIBUTE_LABELS[entry.attribute] ?? entry.attribute)}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {formatProgressDate(entry.occurred_on)}
                        </p>
                      </div>
                      <p className="shrink-0 font-mono text-sm">
                        <span className="text-muted-foreground">{entry.old_value}</span>
                        <span className="mx-1.5">→</span>
                        <span className="font-semibold text-success">{entry.new_value}</span>
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Attributs */}
      {attrs && (
        <Card className="mt-6 animate-in-up border-border bg-card/70">
          <CardHeader>
            <CardTitle className="font-mono text-xs tracking-[0.25em] text-accent">
              ATTRIBUTS
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
            {groups.map((group) => (
              <div key={group.label}>
                <h3 className="mb-2 font-mono text-[11px] tracking-widest text-muted-foreground">
                  {group.label.toUpperCase()}
                </h3>
                <div className="space-y-1.5">
                  {group.keys.map(({ key, label }) => {
                    const value = Number(attrs[key] ?? 0);
                    return (
                      <div
                        key={key}
                        className="grid grid-cols-[6.5rem_1fr_2rem] items-center gap-2"
                      >
                        <span className="truncate text-xs text-muted-foreground">{label}</span>
                        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                          <div
                            className={`h-full rounded-full ${barTone(value)}`}
                            style={{ width: `${value}%` }}
                          />
                        </div>
                        <span className="text-right font-mono text-xs text-foreground">
                          {value}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Derniers matchs + carrière */}
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card className="animate-in-up border-border bg-card/70">
          <CardHeader>
            <CardTitle className="font-mono text-xs tracking-[0.25em] text-accent">
              DERNIERS MATCHS
            </CardTitle>
          </CardHeader>
          <CardContent>
            {recentMatches.length === 0 ? (
              <p className="text-sm text-muted-foreground">Aucun match joué cette saison.</p>
            ) : (
              <div className="space-y-2">
                {recentMatches.map((row) => {
                  const m = row.match as {
                    matchday: number;
                    scheduled_date: string;
                    home_score: number | null;
                    away_score: number | null;
                    home: { short_name: string } | null;
                    away: { short_name: string } | null;
                  } | null;
                  return (
                    <div
                      key={row.id}
                      className="flex items-center justify-between rounded-md border border-border bg-background/40 px-3 py-2 text-sm"
                    >
                      <span className="text-muted-foreground">
                        J{m?.matchday} · {m?.home?.short_name} {m?.home_score}–{m?.away_score}{" "}
                        {m?.away?.short_name}
                      </span>
                      <span className="flex items-center gap-3 font-mono text-xs">
                        {row.goals > 0 && <span className="text-accent">⚽ {row.goals}</span>}
                        {row.assists > 0 && <span className="text-success">🅰 {row.assists}</span>}
                        {row.rating != null && (
                          <span className="text-foreground">{Number(row.rating).toFixed(1)}</span>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="animate-in-up border-border bg-card/70">
          <CardHeader>
            <CardTitle className="font-mono text-xs tracking-[0.25em] text-accent">
              CARRIÈRE
            </CardTitle>
          </CardHeader>
          <CardContent>
            {transfers.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Aucun transfert enregistré — joueur formé au club.
              </p>
            ) : (
              <div className="space-y-2">
                {transfers.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between rounded-md border border-border bg-background/40 px-3 py-2 text-sm"
                  >
                    <span className="text-muted-foreground">
                      {t.occurred_on} · {(t.fromClub as { name: string } | null)?.name ?? "—"} →{" "}
                      {(t.toClub as { name: string } | null)?.name ?? "—"}
                    </span>
                    <span className="font-mono text-xs text-accent">{formatMoney(t.fee)}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
