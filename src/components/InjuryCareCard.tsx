// Infirmerie : blessure en cours d'un joueur (type, gravité, retour prévu) et
// traitements possibles pour réduire l'indisponibilité.

import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { HeartPulse } from "lucide-react";
import { applyInjuryTreatment } from "@/lib/contracts.functions";
import {
  availableTreatments,
  DEGREE_LABELS,
  normalizeDegree,
  parseInjuryType,
  TREATMENTS,
  type InjuryDegree,
} from "@/engine/injuries";
import { formatMoney } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export interface InjuryLike {
  id: string;
  type: string;
  severity: string;
  occurred_on: string;
  return_date: string;
}

const DEGREE_TONE: Record<InjuryDegree, string> = {
  minor: "border-warning/50 text-warning",
  moderate: "border-orange-400/60 text-orange-400",
  major: "border-destructive/60 text-destructive",
  severe: "border-destructive bg-destructive/15 text-destructive",
};

function daysBetween(from: string, to: string): number {
  return Math.max(
    0,
    Math.round(
      (new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) /
        86_400_000,
    ),
  );
}

export function InjuryCareCard({
  injury,
  gameDate,
  canTreat,
  onTreated,
}: {
  injury: InjuryLike;
  gameDate: string;
  canTreat: boolean;
  onTreated?: () => void;
}) {
  const treat = useServerFn(applyInjuryTreatment);
  const [pending, setPending] = useState<string | null>(null);
  const { label, treatment } = parseInjuryType(injury.type);
  const degree = normalizeDegree(injury.severity);
  const remaining = daysBetween(gameDate, injury.return_date);
  const options = availableTreatments(injury.type, injury.severity);

  const apply = async (id: string) => {
    setPending(id);
    try {
      const res = await treat({ data: { injuryId: injury.id, treatment: id } });
      if (res.complication) toast.warning(res.message);
      else toast.success(res.message);
      onTreated?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Traitement impossible");
    } finally {
      setPending(null);
    }
  };

  return (
    <div className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <HeartPulse className="size-4 text-destructive" />
        <span className="font-medium text-foreground">{label}</span>
        <Badge variant="outline" className={DEGREE_TONE[degree]}>
          {DEGREE_LABELS[degree]}
        </Badge>
        <span className="ml-auto font-mono text-xs text-muted-foreground">
          retour le {injury.return_date} · {remaining} j
        </span>
      </div>
      {treatment ? (
        <p className="text-xs text-muted-foreground">
          Traitement suivi : {TREATMENTS[treatment].label}.
        </p>
      ) : canTreat && options.length > 0 ? (
        <ul className="space-y-2">
          {options.map(({ treatment: t, cost }) => (
            <li key={t.id} className="flex items-start gap-3 text-xs">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-foreground">{t.label}</p>
                <p className="text-muted-foreground">{t.description}</p>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={pending !== null}
                onClick={() => apply(t.id)}
              >
                {pending === t.id ? "…" : formatMoney(cost)}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
