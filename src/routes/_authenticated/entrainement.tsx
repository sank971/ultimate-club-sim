// Centre d'entraînement : programme individuel (axe + intensité) pour
// chaque joueur de l'effectif. Les effets sont appliqués à chaque journée.

import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Dumbbell, Save } from "lucide-react";
import { toast } from "sonner";
import { getTrainingSetup, saveTrainingSetup } from "@/lib/training.functions";
import { ageAt } from "@/lib/format";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const Route = createFileRoute("/_authenticated/entrainement")({
  head: () => ({
    meta: [
      { title: "Entraînement — MATCHDAY" },
      {
        name: "description",
        content:
          "Programmes d'entraînement individuels : axe de travail et intensité pour chaque joueur.",
      },
    ],
  }),
  component: TrainingPage,
});

const FOCUS_LABELS: Record<string, string> = {
  balanced: "Équilibré",
  technical: "Technique",
  physical: "Physique",
  mental: "Mental",
  attacking: "Offensif",
  defending: "Défensif",
  goalkeeping: "Gardien",
};

const INTENSITY_LABELS: Record<string, string> = {
  light: "Léger",
  normal: "Normal",
  intense: "Intensif",
};

const FOCUS_ORDER = [
  "balanced",
  "technical",
  "physical",
  "mental",
  "attacking",
  "defending",
  "goalkeeping",
] as const;

const POSITION_ORDER = ["GK", "RB", "CB", "LB", "DM", "RM", "CM", "LM", "AM", "RW", "LW", "ST"];

type PlayerSetup = {
  id: string;
  first_name: string;
  last_name: string;
  birth_date: string;
  primary_position: string;
  overall: number;
  potential: number | null;
  form: number;
  fatigue: number;
  focus: string;
  intensity: string;
  progress: {
    attribute: string;
    old_value: number;
    new_value: number;
  }[];
};

function ProgressionCell({ progress }: { progress: PlayerSetup["progress"] }) {
  const overallDelta = progress
    .filter((entry) => entry.attribute === "overall")
    .reduce((total, entry) => total + entry.new_value - entry.old_value, 0);
  const attributeDelta = progress
    .filter((entry) => entry.attribute !== "overall")
    .reduce((total, entry) => total + entry.new_value - entry.old_value, 0);

  if (overallDelta === 0 && attributeDelta === 0) {
    return <span className="text-xs text-muted-foreground">—</span>;
  }

  const deltaLabel = (delta: number) => `${delta > 0 ? "+" : ""}${delta}`;
  const deltaTone = (delta: number) =>
    delta > 0 ? "text-success" : delta < 0 ? "text-destructive" : "text-muted-foreground";

  return (
    <div className="flex flex-wrap gap-x-2 gap-y-1 text-xs font-semibold">
      {overallDelta !== 0 && (
        <span className={deltaTone(overallDelta)} title="Évolution de la note générale">
          Gén. {deltaLabel(overallDelta)}
        </span>
      )}
      {attributeDelta !== 0 && (
        <span
          className={deltaTone(attributeDelta)}
          title="Total des points d'attribut gagnés ou perdus"
        >
          Attributs {deltaLabel(attributeDelta)}
        </span>
      )}
    </div>
  );
}

function TrainingPage() {
  const fetchSetup = useServerFn(getTrainingSetup);
  const saveSetup = useServerFn(saveTrainingSetup);
  const queryClient = useQueryClient();

  const { data } = useSuspenseQuery({
    queryKey: ["training"],
    queryFn: () => fetchSetup(),
  });

  const [edits, setEdits] = useState<Record<string, { focus: string; intensity: string }>>({});

  const saveMutation = useMutation({
    mutationFn: saveSetup,
    onSuccess: async (res) => {
      toast.success(`Programme enregistré (${res.saved} joueurs)`);
      setEdits({});
      await queryClient.invalidateQueries({ queryKey: ["training"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Enregistrement impossible."),
  });

  if (!data) {
    return (
      <AppShell>
        <p className="text-muted-foreground">Aucun club géré.</p>
      </AppShell>
    );
  }

  const players = [...data.players].sort(
    (a, b) =>
      POSITION_ORDER.indexOf(a.primary_position) - POSITION_ORDER.indexOf(b.primary_position) ||
      b.overall - a.overall,
  ) as PlayerSetup[];

  const current = (p: PlayerSetup) => edits[p.id] ?? { focus: p.focus, intensity: p.intensity };
  const dirty = Object.keys(edits).length > 0;

  const setAll = (patch: { focus?: string; intensity?: string }) => {
    setEdits((prev) => {
      const next = { ...prev };
      for (const p of players) {
        const cur = next[p.id] ?? { focus: p.focus, intensity: p.intensity };
        let focus = patch.focus ?? cur.focus;
        // L'axe Gardien n'est valable que pour les gardiens.
        if (focus === "goalkeeping" && p.primary_position !== "GK") focus = "balanced";
        next[p.id] = { focus, intensity: patch.intensity ?? cur.intensity };
      }
      return next;
    });
  };

  const handleSave = () => {
    saveMutation.mutate({
      data: {
        entries: players.map((p) => ({
          playerId: p.id,
          focus: current(p).focus,
          intensity: current(p).intensity,
        })),
      },
    });
  };

  return (
    <AppShell>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Centre d'entraînement</h1>
          <p className="text-sm text-muted-foreground">
            {players.length} joueurs · effets appliqués après chaque journée
          </p>
        </div>
        <Button onClick={handleSave} disabled={!dirty || saveMutation.isPending}>
          <Save className="mr-2 size-4" />
          {saveMutation.isPending ? "Enregistrement…" : "Enregistrer"}
        </Button>
      </div>

      <Card className="mb-4 border-border bg-card">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Dumbbell className="size-4 text-primary" />
            Comment ça marche
          </CardTitle>
        </CardHeader>
        <CardContent className="text-xs leading-relaxed text-muted-foreground">
          Chaque semaine, un joueur peut progresser sur les attributs de son axe. Les jeunes avec
          une marge de progression apprennent plus vite. L'intensité <strong>Intensif</strong>{" "}
          accélère la progression (+30 %) mais ajoute 5 points de fatigue et un risque de blessure ;{" "}
          <strong>Léger</strong> préserve l'organisme. Valeurs indicatives par joueur : axe adapté
          au poste recommandé.
        </CardContent>
      </Card>

      <div className="mb-3 flex flex-wrap gap-2 text-xs">
        <span className="self-center text-muted-foreground">Actions rapides :</span>
        <Button variant="outline" size="sm" onClick={() => setAll({ focus: "balanced" })}>
          Tous en Équilibré
        </Button>
        <Button variant="outline" size="sm" onClick={() => setAll({ intensity: "normal" })}>
          Intensité Normale partout
        </Button>
        <Button variant="outline" size="sm" onClick={() => setAll({ intensity: "light" })}>
          Intensité Légère partout
        </Button>
      </div>

      <Card className="border-border bg-card">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground uppercase">
                  <th className="px-4 py-2.5">Joueur</th>
                  <th className="px-2 py-2.5">Pos</th>
                  <th className="px-2 py-2.5">Âge</th>
                  <th className="px-2 py-2.5">Ovr</th>
                  <th className="px-2 py-2.5">Pot</th>
                  <th className="px-2 py-2.5">Fatigue</th>
                  <th className="px-2 py-2.5">Axe de travail</th>
                  <th className="px-4 py-2.5">Intensité</th>
                  <th
                    className="px-4 py-2.5"
                    title="Gains enregistrés sur les quatre dernières semaines de jeu"
                  >
                    Progression (4 sem.)
                  </th>
                </tr>
              </thead>
              <tbody>
                {players.map((p) => {
                  const cur = current(p);
                  const isGk = p.primary_position === "GK";
                  const edited = !!edits[p.id];
                  return (
                    <tr
                      key={p.id}
                      className={`border-b border-border/50 last:border-0 ${
                        edited ? "bg-primary/5" : ""
                      }`}
                    >
                      <td className="px-4 py-2">
                        <Link
                          to="/joueur/$playerId"
                          params={{ playerId: p.id }}
                          className="font-medium hover:text-primary"
                        >
                          {p.first_name} {p.last_name}
                        </Link>
                      </td>
                      <td className="px-2 py-2 text-muted-foreground">{p.primary_position}</td>
                      <td className="px-2 py-2 text-muted-foreground">
                        {ageAt(p.birth_date, data.gameDate)}
                      </td>
                      <td className="px-2 py-2">
                        <span className="inline-flex w-8 justify-center rounded bg-secondary px-1 py-0.5 text-xs font-bold">
                          {p.overall}
                        </span>
                      </td>
                      <td className="px-2 py-2 font-mono text-xs font-semibold text-accent">
                        {p.potential ?? "—"}
                      </td>
                      <td className="px-2 py-2">
                        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-secondary">
                          <div
                            className="h-full rounded-full bg-primary transition-all"
                            style={{ width: `${p.fatigue}%` }}
                          />
                        </div>
                      </td>
                      <td className="px-2 py-2">
                        <select
                          className="rounded-md border border-border bg-secondary px-2 py-1 text-xs outline-none focus:border-primary"
                          value={cur.focus}
                          onChange={(e) =>
                            setEdits((prev) => ({
                              ...prev,
                              [p.id]: { ...cur, focus: e.target.value },
                            }))
                          }
                        >
                          {FOCUS_ORDER.filter((f) => f !== "goalkeeping" || isGk).map((f) => (
                            <option key={f} value={f}>
                              {FOCUS_LABELS[f]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-2">
                        <select
                          className="rounded-md border border-border bg-secondary px-2 py-1 text-xs outline-none focus:border-primary"
                          value={cur.intensity}
                          onChange={(e) =>
                            setEdits((prev) => ({
                              ...prev,
                              [p.id]: { ...cur, intensity: e.target.value },
                            }))
                          }
                        >
                          {Object.entries(INTENSITY_LABELS).map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-2">
                        <ProgressionCell progress={p.progress} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </AppShell>
  );
}
