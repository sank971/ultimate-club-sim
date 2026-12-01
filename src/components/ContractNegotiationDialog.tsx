// Négociation de contrat : prolongation d'un joueur du club ou contrat d'une
// recrue (offre « agreed »). Le joueur annonce ses exigences ; le manager
// propose salaire, durée, statut et prime, et le joueur accepte, demande plus
// ou refuse.

import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { getContractNegotiation, submitContractProposal } from "@/lib/contracts.functions";
import { ROLE_LABELS, SQUAD_ROLES, type SquadRole } from "@/engine/contracts";
import { formatMoney } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface Props {
  playerId: string | null;
  /** Offre de transfert dont l'indemnité est acceptée (recrue). */
  offerId?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Appelé quand le joueur a signé. */
  onSigned?: () => void;
}

export function ContractNegotiationDialog({
  playerId,
  offerId = null,
  open,
  onOpenChange,
  onSigned,
}: Props) {
  const fetchDemands = useServerFn(getContractNegotiation);
  const propose = useServerFn(submitContractProposal);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["contract-negotiation", playerId, offerId],
    queryFn: () => fetchDemands({ data: { playerId: playerId!, offerId } }),
    enabled: open && !!playerId,
  });

  const [years, setYears] = useState(3);
  const [role, setRole] = useState<SquadRole>("rotation");
  const [wage, setWage] = useState("");
  const [bonus, setBonus] = useState("0");
  const [lastAnswer, setLastAnswer] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Point de départ : les exigences du joueur.
  useEffect(() => {
    if (!data?.demand) return;
    setYears(data.demand.years);
    setRole(data.demand.role);
    setWage(String(data.demand.weeklyWage));
    setBonus("0");
    setLastAnswer(null);
  }, [data]);

  const wageValue = Math.round(Number(wage) || 0);
  const bonusValue = Math.round(Number(bonus) || 0);
  const projectedBill = data ? data.wageBill + wageValue : 0;
  const overBudget = data ? projectedBill > data.wageBudget : false;

  const submit = async () => {
    if (!playerId) return;
    setSubmitting(true);
    try {
      const res = await propose({
        data: {
          playerId,
          offerId,
          terms: { weeklyWage: wageValue, years, role, signingBonus: bonusValue },
        },
      });
      setLastAnswer(res.message);
      if (res.decision === "accepted") {
        toast.success(res.message);
        onOpenChange(false);
        onSigned?.();
      } else if (res.decision === "countered") {
        toast.warning(res.message);
        if (res.askedWage > 0) setWage(String(res.askedWage));
      } else {
        toast.error(res.message);
        await refetch();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Proposition impossible");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display">
            {data?.mode === "transfer" ? "Contrat de la recrue" : "Prolongation de contrat"}
            {data ? ` — ${data.playerName}` : ""}
          </DialogTitle>
          <DialogDescription>
            Le joueur juge salaire, durée, statut promis et prime à la signature. Une offre trop
            basse peut le vexer.
          </DialogDescription>
        </DialogHeader>

        {isLoading || !data ? (
          <p className="py-6 text-sm text-muted-foreground">
            {error instanceof Error ? error.message : "Le joueur étudie votre approche…"}
          </p>
        ) : data.refusal ? (
          <p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
            {data.playerName} refuse de négocier : {data.refusal}.
          </p>
        ) : (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-2 rounded-md border border-border bg-secondary/30 p-3 text-xs">
              <span className="text-muted-foreground">Ses exigences</span>
              <span className="text-right font-mono">
                {formatMoney(data.demand!.weeklyWage)}/sem · {data.demand!.years} an
                {data.demand!.years > 1 ? "s" : ""} · {ROLE_LABELS[data.demand!.role]}
              </span>
              <span className="text-muted-foreground">Contrat actuel</span>
              <span className="text-right font-mono">
                {data.currentWage > 0
                  ? `${formatMoney(data.currentWage)}/sem${data.currentEnd ? ` · fin ${data.currentEnd.slice(0, 4)}` : ""}`
                  : "—"}
              </span>
              <span className="text-muted-foreground">Salaire de marché</span>
              <span className="text-right font-mono">{formatMoney(data.marketWage)}/sem</span>
              {data.fee != null && (
                <>
                  <span className="text-muted-foreground">Indemnité convenue</span>
                  <span className="text-right font-mono">{formatMoney(data.fee)}</span>
                </>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-xs text-muted-foreground">Durée</span>
                <Select value={String(years)} onValueChange={(v) => setYears(Number(v))}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[1, 2, 3, 4, 5].map((y) => (
                      <SelectItem key={y} value={String(y)}>
                        {y} an{y > 1 ? "s" : ""}
                        {data.wageByYears[y] ? ` (≈ ${formatMoney(data.wageByYears[y]!)})` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="space-y-1">
                <span className="text-xs text-muted-foreground">Statut promis</span>
                <Select value={role} onValueChange={(v) => setRole(v as SquadRole)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SQUAD_ROLES.map((r) => (
                      <SelectItem key={r} value={r}>
                        {ROLE_LABELS[r]}
                        {r === data.expectedRole ? " (mérité)" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="space-y-1">
                <span className="text-xs text-muted-foreground">Salaire hebdomadaire (€)</span>
                <Input
                  type="number"
                  min={500}
                  step={100}
                  value={wage}
                  onChange={(e) => setWage(e.target.value)}
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-muted-foreground">Prime à la signature (€)</span>
                <Input
                  type="number"
                  min={0}
                  step={10000}
                  value={bonus}
                  onChange={(e) => setBonus(e.target.value)}
                />
              </label>
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Masse salariale après signature</span>
              <Badge variant={overBudget ? "destructive" : "secondary"} className="font-mono">
                {formatMoney(projectedBill)} / {formatMoney(data.wageBudget)}
              </Badge>
            </div>
            {lastAnswer && <p className="text-xs text-muted-foreground">{lastAnswer}</p>}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Fermer
          </Button>
          <Button
            disabled={submitting || !data || !!data.refusal || wageValue < 500 || overBudget}
            onClick={submit}
          >
            {submitting ? "Discussion…" : "Proposer"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
