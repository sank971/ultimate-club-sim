import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownRight, ArrowUpRight, Coins, Landmark, Ticket, Wallet, Shirt } from "lucide-react";
import { getFinances } from "@/lib/finances.functions";
import { AppShell } from "@/components/AppShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatMoney, FINANCE_CATEGORY_LABELS } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/finances")({
  head: () => ({
    meta: [
      { title: "Finances — Matchday" },
      {
        name: "description",
        content: "Trésorerie, masse salariale, billetterie et opérations du club.",
      },
    ],
  }),
  component: FinancesPage,
});

const CATEGORY_VARIANTS: Record<string, string> = {
  ticketing: "text-accent border-accent/50",
  transfer_in: "text-success border-success/50",
  wages: "text-warning border-warning/50",
  transfer_out: "text-destructive border-destructive/50",
  shirt_sales: "text-primary border-primary/50",
};

function FinancesPage() {
  const fetchFinances = useServerFn(getFinances);
  const [category, setCategory] = useState("ALL");

  const { data, isLoading } = useQuery({
    queryKey: ["finances"],
    queryFn: () => fetchFinances(),
  });

  if (isLoading || !data) {
    return (
      <AppShell>
        <p className="animate-pulse text-muted-foreground">Chargement des finances…</p>
      </AppShell>
    );
  }

  const totals = new Map<string, number>();
  for (const e of data.entries) {
    totals.set(e.category, (totals.get(e.category) ?? 0) + e.amount);
  }
  const ticketingTotal = totals.get("ticketing") ?? 0;
  const wageRatio = data.club.wage_budget > 0 ? data.wageBill / data.club.wage_budget : 0;

  const filtered = data.entries.filter((e) => category === "ALL" || e.category === category);

  return (
    <AppShell>
      <div className="mb-6 animate-in-up">
        <h1 className="font-display text-2xl font-semibold">Finances</h1>
        <p className="text-sm text-muted-foreground">
          {data.club.name} · salaires débités et billetterie encaissée à chaque journée
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="animate-in-up">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Landmark className="size-4 text-success" />
              Trésorerie
            </div>
            <p className="mt-2 font-display text-lg font-semibold">
              {formatMoney(data.club.balance)}
            </p>
          </CardContent>
        </Card>
        <Card className="animate-in-up">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Wallet className="size-4 text-accent" />
              Budget transferts
            </div>
            <p className="mt-2 font-display text-lg font-semibold text-accent">
              {formatMoney(data.club.transfer_budget)}
            </p>
          </CardContent>
        </Card>
        <Card className="animate-in-up">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Coins className="size-4 text-warning" />
              Masse salariale / sem
            </div>
            <p className="mt-2 font-display text-lg font-semibold">{formatMoney(data.wageBill)}</p>
            <p
              className={`mt-0.5 font-mono text-[10px] ${
                wageRatio > 1 ? "text-destructive" : "text-muted-foreground"
              }`}
            >
              {Math.round(wageRatio * 100)} % du budget salaires (
              {formatMoney(data.club.wage_budget)}/sem)
            </p>
          </CardContent>
        </Card>
        <Card className="animate-in-up">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Ticket className="size-4 text-primary" />
              Billetterie cumulée
            </div>
            <p className="mt-2 font-display text-lg font-semibold">{formatMoney(ticketingTotal)}</p>
            {data.stadium && (
              <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                {data.stadium.name} · {new Intl.NumberFormat("fr-FR").format(data.stadium.capacity)}{" "}
                places · {formatMoney(Number(data.stadium.ticket_price))}/billet
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4 animate-in-up border-primary/30">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 font-display text-base">
            <Shirt className="size-4 text-primary" />
            Boutique du club
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_2fr]">
          <div className="rounded-lg border border-border bg-card/50 p-3">
            <p className="text-xs text-muted-foreground">Estimation hebdomadaire</p>
            <p className="mt-1 font-display text-xl font-semibold text-success">
              +{formatMoney(data.boutique.revenue)}
            </p>
            <p className="font-mono text-[10px] text-muted-foreground">
              {new Intl.NumberFormat("fr-FR").format(data.boutique.shirts)} maillots estimés
            </p>
          </div>
          <div>
            <p className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Top 5 des vendeurs
            </p>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {data.boutique.topSellers.map((player, index) => (
                <div
                  key={player.id}
                  className="flex items-center gap-2 rounded-md bg-secondary/40 px-2.5 py-1.5 text-sm"
                >
                  <span className="w-4 font-mono text-[10px] text-primary">{index + 1}</span>
                  <span className="min-w-0 flex-1 truncate">
                    {player.first_name} {player.last_name}
                  </span>
                  <span className="font-mono text-xs text-muted-foreground">
                    {player.popularity} pop.
                  </span>
                </div>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="mt-4 animate-in-up">
        <CardHeader className="pb-2">
          <CardTitle className="font-display text-base">Synthèse de la saison</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[...totals.entries()].map(([cat, total]) => (
            <div
              key={cat}
              className="flex items-center justify-between rounded-md border border-border bg-card/50 px-3 py-2"
            >
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                {total >= 0 ? (
                  <ArrowUpRight className="size-3.5 text-success" />
                ) : (
                  <ArrowDownRight className="size-3.5 text-destructive" />
                )}
                {FINANCE_CATEGORY_LABELS[cat] ?? cat}
              </span>
              <span
                className={`font-mono text-sm font-semibold ${
                  total >= 0 ? "text-success" : "text-destructive"
                }`}
              >
                {total >= 0 ? "+" : "−"}
                {formatMoney(Math.abs(total))}
              </span>
            </div>
          ))}
          {totals.size === 0 && (
            <p className="text-sm text-muted-foreground">
              Aucune opération pour le moment — jouez une première journée.
            </p>
          )}
        </CardContent>
      </Card>

      <div className="mt-6 mb-3 flex items-center justify-between animate-in-up">
        <h2 className="font-display text-base font-semibold">Opérations récentes</h2>
        <Select value={category} onValueChange={setCategory}>
          <SelectTrigger className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Toutes les catégories</SelectItem>
            <SelectItem value="ticketing">Billetterie</SelectItem>
            <SelectItem value="wages">Salaires</SelectItem>
            <SelectItem value="transfer_in">Ventes de joueurs</SelectItem>
            <SelectItem value="transfer_out">Achats de joueurs</SelectItem>
            <SelectItem value="shirt_sales">Ventes de maillots</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="overflow-hidden rounded-lg border border-border animate-in-up">
        {filtered.map((e, i) => (
          <div
            key={e.id}
            className={`grid grid-cols-[auto_1fr_auto] items-center gap-3 px-4 py-2.5 ${
              i % 2 === 1 ? "bg-card/40" : "bg-card/70"
            }`}
          >
            <Badge
              variant="outline"
              className={`text-[10px] ${CATEGORY_VARIANTS[e.category] ?? ""}`}
            >
              {FINANCE_CATEGORY_LABELS[e.category] ?? e.category}
            </Badge>
            <div className="min-w-0">
              <p className="truncate text-sm text-foreground">{e.description}</p>
              <p className="font-mono text-[10px] text-muted-foreground">
                {new Date(`${e.occurred_on}T00:00:00Z`).toLocaleDateString("fr-FR", {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                  timeZone: "UTC",
                })}
              </p>
            </div>
            <span
              className={`font-mono text-sm font-semibold ${
                e.amount >= 0 ? "text-success" : "text-destructive"
              }`}
            >
              {e.amount >= 0 ? "+" : "−"}
              {formatMoney(Math.abs(e.amount))}
            </span>
          </div>
        ))}
        {filtered.length === 0 && (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">
            Aucune opération dans cette catégorie.
          </p>
        )}
      </div>
    </AppShell>
  );
}
