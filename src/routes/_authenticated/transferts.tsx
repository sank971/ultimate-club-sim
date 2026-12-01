import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, Wallet, Send, Inbox, CalendarDays, LockKeyhole } from "lucide-react";
import { toast } from "sonner";
import {
  getTransferMarket,
  makeTransferOffer,
  answerCounterOffer,
  answerIncomingOffer,
  counterTransferOffer,
  counterIncomingTransferOffer,
} from "@/lib/transfers.functions";
import { AppShell } from "@/components/AppShell";
import { ContractNegotiationDialog } from "@/components/ContractNegotiationDialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { positionGroup, POSITION_LABELS, type PositionCode } from "@/engine/positions";
import { formatMoney, ageAt, SQUAD_STATUS_LABELS, OFFER_STATUS_LABELS } from "@/lib/format";
import { formatTransferDate } from "@/engine/transfer-window";

export const Route = createFileRoute("/_authenticated/transferts")({
  head: () => ({
    meta: [
      { title: "Transferts — Matchday" },
      { name: "description", content: "Marché des transferts : ciblez, négociez et recrutez." },
    ],
  }),
  component: TransfersPage,
});

type Market = NonNullable<Awaited<ReturnType<typeof getTransferMarket>>>;
type MarketPlayer = Market["players"][number];
type PriceNegotiationTarget = {
  offerId: string;
  playerId: string;
  playerName: string;
  clubName: string;
  side: "buy" | "sell";
  referencePrice: number;
  suggestedAmount: number;
};

function overallTone(overall: number): string {
  if (overall >= 78) return "text-accent border-accent/50";
  if (overall >= 68) return "text-success border-success/50";
  if (overall >= 58) return "text-warning border-warning/50";
  return "text-muted-foreground border-border";
}

function TransfersPage() {
  const fetchMarket = useServerFn(getTransferMarket);
  const sendOffer = useServerFn(makeTransferOffer);
  const answerCounter = useServerFn(answerCounterOffer);
  const answerIncomingFn = useServerFn(answerIncomingOffer);
  const negotiateOutgoing = useServerFn(counterTransferOffer);
  const negotiateIncoming = useServerFn(counterIncomingTransferOffer);
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["transfer-market"],
    queryFn: () => fetchMarket(),
  });

  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("ALL");
  const [sort, setSort] = useState("overall");
  const [offerTarget, setOfferTarget] = useState<MarketPlayer | null>(null);
  const [amount, setAmount] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [priceTarget, setPriceTarget] = useState<PriceNegotiationTarget | null>(null);
  const [counterAmount, setCounterAmount] = useState("");
  const [counterSubmitting, setCounterSubmitting] = useState(false);
  // Indemnité acceptée : reste à négocier le contrat avec le joueur.
  const [negotiation, setNegotiation] = useState<{ playerId: string; offerId: string } | null>(
    null,
  );

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["transfer-market"] });

  const openPriceNegotiation = (target: PriceNegotiationTarget) => {
    setPriceTarget(target);
    setCounterAmount(String(target.suggestedAmount));
  };

  const submitPriceCounter = async () => {
    if (!priceTarget) return;
    const value = Math.round(Number(counterAmount));
    if (!Number.isFinite(value) || value <= 0) {
      toast.error("Montant invalide");
      return;
    }

    setCounterSubmitting(true);
    try {
      const request = {
        data: { offerId: priceTarget.offerId, amount: value },
      };
      const res =
        priceTarget.side === "buy"
          ? await negotiateOutgoing(request)
          : await negotiateIncoming(request);

      if (res.status === "agreed") {
        toast.success(res.message);
        setNegotiation({ playerId: priceTarget.playerId, offerId: priceTarget.offerId });
      } else if (res.status === "accepted") {
        toast.success(res.message);
      } else if (res.status === "countered") {
        toast.warning(res.message);
      } else {
        toast.error(res.message);
      }
      setPriceTarget(null);
      await Promise.all([
        invalidate(),
        queryClient.invalidateQueries({ queryKey: ["squad"] }),
        queryClient.invalidateQueries({ queryKey: ["finances"] }),
        queryClient.invalidateQueries({ queryKey: ["my-club"] }),
        queryClient.invalidateQueries({ queryKey: ["player"] }),
      ]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Contre-proposition impossible");
    } finally {
      setCounterSubmitting(false);
    }
  };

  const submitOffer = async () => {
    if (!offerTarget) return;
    const value = Math.round(Number(amount));
    if (!Number.isFinite(value) || value <= 0) {
      toast.error("Montant invalide");
      return;
    }
    setSubmitting(true);
    try {
      const res = await sendOffer({
        data: { playerId: offerTarget.id, amount: value },
      });
      if (res.status === "accepted") toast.success(res.message);
      else if (res.status === "agreed") {
        toast.success(res.message);
        setNegotiation({ playerId: offerTarget.id, offerId: res.offerId });
      } else if (res.status === "countered") toast.warning(res.message);
      else toast.error(res.message);
      setOfferTarget(null);
      await Promise.all([
        invalidate(),
        queryClient.invalidateQueries({ queryKey: ["player"] }),
      ]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Offre impossible");
    } finally {
      setSubmitting(false);
    }
  };

  const respondCounter = async (offerId: string, accept: boolean, playerId: string) => {
    try {
      const res = await answerCounter({ data: { offerId, accept } });
      if (res.status === "agreed") {
        toast.success(res.message);
        setNegotiation({ playerId, offerId });
      } else if (res.status === "accepted") toast.success(res.message);
      else toast(res.message);
      await Promise.all([
        invalidate(),
        queryClient.invalidateQueries({ queryKey: ["player"] }),
      ]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Réponse impossible");
    }
  };

  const respondIncoming = async (offerId: string, accept: boolean) => {
    try {
      const res = await answerIncomingFn({ data: { offerId, accept } });
      if (res.status === "accepted") toast.success(res.message);
      else toast(res.message);
      await Promise.all([
        invalidate(),
        queryClient.invalidateQueries({ queryKey: ["squad"] }),
        queryClient.invalidateQueries({ queryKey: ["finances"] }),
        queryClient.invalidateQueries({ queryKey: ["my-club"] }),
        queryClient.invalidateQueries({ queryKey: ["player"] }),
      ]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Réponse impossible");
    }
  };

  if (isLoading || !data) {
    return (
      <AppShell>
        <p className="animate-pulse text-muted-foreground">Chargement du marché…</p>
      </AppShell>
    );
  }

  // Offres qui attendent une action : contre-offre ou contrat à négocier.
  const offersToHandle = data.offers.filter(
    (o) => o.status === "countered" || o.status === "agreed",
  ).length;

  const filtered = data.players
    .filter((p) => {
      if (group !== "ALL" && positionGroup(p.primary_position as PositionCode) !== group) {
        return false;
      }
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return `${p.first_name} ${p.last_name}`.toLowerCase().includes(q);
      }
      return true;
    })
    .sort((a, b) => {
      if (sort === "price") return a.askingPrice - b.askingPrice;
      if (sort === "value") return b.market_value - a.market_value;
      return b.overall - a.overall;
    })
    .slice(0, 80);

  return (
    <AppShell>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4 animate-in-up">
        <div>
          <h1 className="font-display text-2xl font-semibold">Centre de transferts</h1>
          <p className="text-sm text-muted-foreground">
            {data.players.length} joueurs approchables dans le championnat
          </p>
        </div>
        <div className="flex gap-3">
          <div className="rounded-md border border-border bg-card/70 px-4 py-2 text-right">
            <p className="font-mono text-[10px] tracking-widest text-muted-foreground">SOLDE</p>
            <p className="font-display font-semibold text-foreground">
              {formatMoney(data.club.balance)}
            </p>
          </div>
          <div className="rounded-md border border-accent/40 bg-card/70 px-4 py-2 text-right">
            <p className="flex items-center gap-1 font-mono text-[10px] tracking-widest text-accent">
              <Wallet className="size-3" /> BUDGET TRANSFERTS
            </p>
            <p className="font-display font-semibold text-accent">
              {formatMoney(data.club.transfer_budget)}
            </p>
          </div>
        </div>
      </div>

      <Card
        className={`mb-4 ${data.transferWindow.isOpen ? "border-success/40 bg-success/5" : "border-warning/40 bg-warning/5"}`}
      >
        <CardContent className="flex items-center gap-3 py-3">
          {data.transferWindow.isOpen ? (
            <CalendarDays className="size-5 shrink-0 text-success" />
          ) : (
            <LockKeyhole className="size-5 shrink-0 text-warning" />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">
              {data.transferWindow.isOpen
                ? `${data.transferWindow.name} ouvert`
                : "Marché des transferts fermé"}
            </p>
            <p className="text-xs text-muted-foreground">
              {data.transferWindow.isOpen
                ? `Vous pouvez négocier jusqu'au ${formatTransferDate(data.transferWindow.closesOn)} inclus.`
                : `La prochaine période ouvre le ${formatTransferDate(data.transferWindow.opensOn)}.`}
            </p>
          </div>
          <Badge variant={data.transferWindow.isOpen ? "default" : "secondary"}>
            {data.transferWindow.isOpen ? "OUVERT" : "FERMÉ"}
          </Badge>
        </CardContent>
      </Card>

      <Tabs defaultValue="market" className="animate-in-up">
        <TabsList>
          <TabsTrigger value="market">Marché</TabsTrigger>
          <TabsTrigger value="offers">
            Mes offres
            {offersToHandle > 0 && (
              <Badge variant="destructive" className="ml-2 text-[10px]">
                {offersToHandle}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="incoming">
            Offres reçues
            {data.incoming.filter((o) => o.status === "pending" || o.status === "countered").length > 0 && (
              <Badge variant="destructive" className="ml-2 text-[10px]">
                {data.incoming.filter((o) => o.status === "pending" || o.status === "countered").length}
              </Badge>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="market" className="mt-4">
          <div className="mb-4 flex flex-wrap gap-3">
            <div className="relative min-w-56 flex-1">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher un joueur…"
                className="pl-9"
              />
            </div>
            <Select value={group} onValueChange={setGroup}>
              <SelectTrigger className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Tous les postes</SelectItem>
                <SelectItem value="GK">Gardiens</SelectItem>
                <SelectItem value="DEF">Défenseurs</SelectItem>
                <SelectItem value="MID">Milieux</SelectItem>
                <SelectItem value="ATT">Attaquants</SelectItem>
              </SelectContent>
            </Select>
            <Select value={sort} onValueChange={setSort}>
              <SelectTrigger className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="overall">Mieux notés</SelectItem>
                <SelectItem value="value">Valeur décroissante</SelectItem>
                <SelectItem value="price">Prix demandé croissant</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="overflow-hidden rounded-lg border border-border">
            {filtered.map((p, i) => (
              <div
                key={p.id}
                className={`grid grid-cols-[2.2rem_1fr_auto] items-center gap-3 px-4 py-2.5 sm:grid-cols-[2.2rem_1.6fr_4rem_5rem_5rem_5rem_5rem_auto] ${
                  i % 2 === 1 ? "bg-card/40" : "bg-card/70"
                }`}
              >
                <span
                  className={`flex size-8 items-center justify-center rounded-md border font-display text-sm font-bold ${overallTone(p.overall)}`}
                >
                  {p.overall}
                </span>
                <div className="min-w-0">
                  <Link
                    to="/joueur/$playerId"
                    params={{ playerId: p.id }}
                    className="block truncate font-medium text-foreground hover:text-accent"
                  >
                    {p.first_name} {p.last_name}
                  </Link>
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span
                      className="inline-block size-2 rounded-full"
                      style={{
                        backgroundColor:
                          (p.club as { primary_color?: string } | null)?.primary_color ?? "#888",
                      }}
                    />
                    {(p.club as { short_name?: string } | null)?.short_name}
                    {" · "}
                    {POSITION_LABELS[p.primary_position as PositionCode] ??
                      p.primary_position} · {ageAt(p.birth_date, data.gameDate)} ans
                  </p>
                </div>
                <span className="hidden text-center text-xs text-muted-foreground sm:block">
                  {p.contract ? (SQUAD_STATUS_LABELS[p.contract.squad_status] ?? "—") : "—"}
                </span>
                <span className="hidden text-right font-mono text-xs text-muted-foreground sm:block">
                  {formatMoney(p.market_value)}
                </span>
                <span className="hidden text-right font-mono text-xs font-semibold text-accent sm:block">
                  {formatMoney(p.askingPrice)}
                </span>
                <span className="hidden text-right font-mono text-xs text-muted-foreground sm:block">
                  {p.contract ? `${formatMoney(p.contract.weekly_wage)}/sem` : "—"}
                </span>
                <span className="hidden text-center font-mono text-xs text-muted-foreground sm:block">
                  {p.form}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!data.transferWindow.isOpen}
                  title={
                    data.transferWindow.isOpen
                      ? "Faire une offre"
                      : "Les offres sont indisponibles hors mercato"
                  }
                  onClick={() => {
                    setOfferTarget(p);
                    setAmount(String(p.askingPrice));
                  }}
                >
                  Offrir
                </Button>
              </div>
            ))}
            {filtered.length === 0 && (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                Aucun joueur ne correspond à votre recherche.
              </p>
            )}
          </div>
          <p className="mt-2 font-mono text-[10px] tracking-widest text-muted-foreground">
            PRIX DEMANDÉ = VALEUR × PROFIL DU CLUB VENDEUR × STATUT DU JOUEUR
          </p>
        </TabsContent>

        <TabsContent value="offers" className="mt-4">
          {data.offers.length === 0 ? (
            <Card className="border-border bg-card/70">
              <CardContent className="py-8 text-center text-sm text-muted-foreground">
                Aucune offre pour le moment. Ciblez un joueur dans l'onglet Marché.
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-2">
              {data.offers.map((o) => {
                const player = o.player as {
                  first_name: string;
                  last_name: string;
                  primary_position: string;
                  overall: number;
                } | null;
                const toClub = o.toClub as { name: string; short_name: string } | null;
                return (
                  <Card key={o.id} className="border-border bg-card/70">
                    <CardContent className="flex flex-wrap items-center gap-3 py-3">
                      <span
                        className={`flex size-8 items-center justify-center rounded-md border font-display text-sm font-bold ${overallTone(player?.overall ?? 0)}`}
                      >
                        {player?.overall ?? "?"}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-foreground">
                          {player ? (
                            <Link
                              to="/joueur/$playerId"
                              params={{ playerId: o.player_id }}
                              className="hover:text-accent"
                            >
                              {player.first_name} {player.last_name}
                            </Link>
                          ) : (
                            "Joueur"
                          )}
                          <span className="ml-2 text-xs text-muted-foreground">
                            → {toClub?.name ?? "?"}
                          </span>
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Offre : <span className="font-mono">{formatMoney(o.amount)}</span>
                          {o.counter_amount != null && o.status === "countered" && (
                            <>
                              {" · "}Contre-offre :{" "}
                              <span className="font-mono text-warning">
                                {formatMoney(o.counter_amount)}
                              </span>
                            </>
                          )}
                        </p>
                      </div>
                      {o.status === "countered" ? (
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            disabled={!data.transferWindow.isOpen}
                            onClick={() => respondCounter(o.id, true, o.player_id)}
                          >
                            Accepter {formatMoney(o.counter_amount!)}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => respondCounter(o.id, false, o.player_id)}
                          >
                            Refuser
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={!data.transferWindow.isOpen}
                            onClick={() =>
                              openPriceNegotiation({
                                offerId: o.id,
                                playerId: o.player_id,
                                playerName: player
                                  ? `${player.first_name} ${player.last_name}`
                                  : "ce joueur",
                                clubName: toClub?.name ?? "le club vendeur",
                                side: "buy",
                                referencePrice: o.counter_amount!,
                                suggestedAmount:
                                  Math.round((o.counter_amount! * 0.95) / 10_000) * 10_000,
                              })
                            }
                          >
                            Négocier
                          </Button>
                        </div>
                      ) : o.status === "agreed" ? (
                        <Button
                          size="sm"
                          disabled={!data.transferWindow.isOpen}
                          onClick={() => setNegotiation({ playerId: o.player_id, offerId: o.id })}
                        >
                          Négocier le contrat
                        </Button>
                      ) : (
                        <Badge
                          variant={
                            o.status === "accepted"
                              ? "default"
                              : o.status === "rejected"
                                ? "destructive"
                                : "secondary"
                          }
                        >
                          {OFFER_STATUS_LABELS[o.status] ?? o.status}
                        </Badge>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="incoming" className="mt-4">
          {data.incoming.length === 0 ? (
            <Card className="border-border bg-card/70">
              <CardContent className="flex flex-col items-center gap-2 py-8 text-center text-sm text-muted-foreground">
                <Inbox className="size-5" />
                Aucune offre reçue. Les clubs IA ciblent parfois vos joueurs après une journée de
                championnat.
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-2">
              {data.incoming.map((o) => {
                const player = o.player as {
                  first_name: string;
                  last_name: string;
                  primary_position: string;
                  overall: number;
                } | null;
                const fromClub = o.fromClub as { name: string; short_name: string } | null;
                return (
                  <Card key={o.id} className="border-border bg-card/70">
                    <CardContent className="flex flex-wrap items-center gap-3 py-3">
                      <span
                        className={`flex size-8 items-center justify-center rounded-md border font-display text-sm font-bold ${overallTone(player?.overall ?? 0)}`}
                      >
                        {player?.overall ?? "?"}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-foreground">
                          {player ? (
                            <Link
                              to="/joueur/$playerId"
                              params={{ playerId: o.player_id }}
                              className="hover:text-accent"
                            >
                              {player.first_name} {player.last_name}
                            </Link>
                          ) : (
                            "Joueur"
                          )}
                          <span className="ml-2 text-xs text-muted-foreground">
                            ← {fromClub?.name ?? "?"}
                          </span>
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Offre :{" "}
                          <span className="font-mono text-accent">{formatMoney(o.amount)}</span>
                          {o.status === "countered" && o.counter_amount != null ? (
                            <>
                              {" · "}Contre-offre du club :{" "}
                              <span className="font-mono text-warning">
                                {formatMoney(o.counter_amount)}
                              </span>
                            </>
                          ) : (
                            " · 70 % reversés au budget transferts en cas de vente"
                          )}
                        </p>
                      </div>
                      {o.status === "pending" ? (
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            disabled={!data.transferWindow.isOpen}
                            onClick={() => respondIncoming(o.id, true)}
                          >
                            Vendre {formatMoney(o.amount)}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={!data.transferWindow.isOpen}
                            onClick={() =>
                              openPriceNegotiation({
                                offerId: o.id,
                                playerId: o.player_id,
                                playerName: player
                                  ? `${player.first_name} ${player.last_name}`
                                  : "ce joueur",
                                clubName: fromClub?.name ?? "le club acheteur",
                                side: "sell",
                                referencePrice: o.amount,
                                suggestedAmount:
                                  Math.round((o.amount * 1.1) / 10_000) * 10_000,
                              })
                            }
                          >
                            Négocier
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => respondIncoming(o.id, false)}
                          >
                            Refuser
                          </Button>
                        </div>
                      ) : o.status === "countered" ? (
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            disabled={!data.transferWindow.isOpen}
                            onClick={() => respondIncoming(o.id, true)}
                          >
                            Accepter {formatMoney(o.counter_amount!)}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => respondIncoming(o.id, false)}
                          >
                            Refuser
                          </Button>
                        </div>
                      ) : (
                        <Badge variant={o.status === "accepted" ? "default" : "destructive"}>
                          {OFFER_STATUS_LABELS[o.status] ?? o.status}
                        </Badge>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <ContractNegotiationDialog
        playerId={negotiation?.playerId ?? null}
        offerId={negotiation?.offerId ?? null}
        open={negotiation != null}
        onOpenChange={(open) => !open && setNegotiation(null)}
        onSigned={() => {
          void Promise.all([
            invalidate(),
            queryClient.invalidateQueries({ queryKey: ["squad"] }),
            queryClient.invalidateQueries({ queryKey: ["finances"] }),
            queryClient.invalidateQueries({ queryKey: ["my-club"] }),
            queryClient.invalidateQueries({ queryKey: ["player"] }),
          ]);
        }}
      />

      {/* Dialogue d'offre */}
      <Dialog open={offerTarget != null} onOpenChange={(open) => !open && setOfferTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="font-display">
              Offre pour {offerTarget?.first_name} {offerTarget?.last_name}
            </DialogTitle>
            <DialogDescription>
              {(offerTarget?.club as { name?: string } | null)?.name} réclame environ{" "}
              <span className="font-mono text-accent">
                {offerTarget ? formatMoney(offerTarget.askingPrice) : "—"}
              </span>
              . Une offre trop faible sera rejetée.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input
              type="number"
              min={0}
              step={10000}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Montant en €"
            />
            {offerTarget && (
              <div className="flex gap-2">
                {[0.9, 1, 1.1].map((f) => (
                  <Button
                    key={f}
                    size="sm"
                    variant="outline"
                    onClick={() => setAmount(String(Math.round(offerTarget.askingPrice * f)))}
                  >
                    {Math.round(f * 100)} %
                  </Button>
                ))}
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              Budget disponible : {formatMoney(data.club.transfer_budget)}
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOfferTarget(null)}>
              Annuler
            </Button>
            <Button onClick={submitOffer} disabled={submitting}>
              <Send className="size-4" />
              {submitting ? "Envoi…" : "Envoyer l'offre"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={priceTarget != null}
        onOpenChange={(open) => !open && setPriceTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="font-display">
              Négocier {priceTarget?.side === "buy" ? "l'achat" : "la vente"} de{" "}
              {priceTarget?.playerName}
            </DialogTitle>
            <DialogDescription>
              {priceTarget?.side === "buy"
                ? `${priceTarget.clubName} réclame `
                : `${priceTarget?.clubName} propose `}
              <span className="font-mono text-accent">
                {priceTarget ? formatMoney(priceTarget.referencePrice) : "—"}
              </span>
              {priceTarget?.side === "buy"
                ? ". Proposez un nouveau prix ; le club vendeur l'acceptera ou la refusera."
                : ". Proposez un nouveau prix ; le club acheteur peut accepter, faire une dernière contre-offre ou refuser."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input
              type="number"
              min={1}
              step={10_000}
              value={counterAmount}
              onChange={(e) => setCounterAmount(e.target.value)}
              placeholder="Montant en €"
            />
            {priceTarget && (
              <p className="text-xs text-muted-foreground">
                {priceTarget.side === "buy"
                  ? `Votre budget transferts : ${formatMoney(data.club.transfer_budget)}`
                  : "Le club acheteur évaluera votre prix selon son budget et son profil."}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPriceTarget(null)}>
              Annuler
            </Button>
            <Button onClick={submitPriceCounter} disabled={counterSubmitting}>
              <Send className="size-4" />
              {counterSubmitting ? "Négociation…" : "Envoyer la contre-offre"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
