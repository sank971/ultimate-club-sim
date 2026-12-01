import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { Loader2, Shield } from "lucide-react";
import { createWorld, claimClub } from "@/lib/world.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";

export const Route = createFileRoute("/_authenticated/onboarding")({
  head: () => ({
    meta: [
      { title: "Nouveau monde — Matchday" },
      { name: "description", content: "Créez votre univers et choisissez votre club." },
    ],
  }),
  component: OnboardingPage,
});

interface ClubOption {
  id: string;
  name: string;
  short_name: string;
  primary_color: string;
  secondary_color: string;
  reputation: number;
}

function OnboardingPage() {
  const navigate = useNavigate();
  const createWorldFn = useServerFn(createWorld);
  const claimClubFn = useServerFn(claimClub);

  const [step, setStep] = useState<"world" | "club">("world");
  const [worldName, setWorldName] = useState("");
  const [managerName, setManagerName] = useState("");
  const [worldId, setWorldId] = useState<string | null>(null);
  const [clubs, setClubs] = useState<ClubOption[]>([]);
  const [busy, setBusy] = useState(false);

  const handleCreateWorld = async () => {
    if (worldName.trim().length < 3) {
      toast.error("Nom de monde trop court (3 caractères min).");
      return;
    }
    setBusy(true);
    try {
      const result = await createWorldFn({ data: { worldName: worldName.trim() } });
      setWorldId(result.worldId);
      setClubs([...result.clubs].sort((a, b) => b.reputation - a.reputation));
      setStep("club");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erreur lors de la création du monde.");
    } finally {
      setBusy(false);
    }
  };

  const handleClaim = async (clubId: string) => {
    if (!worldId) return;
    if (managerName.trim().length < 2) {
      toast.error("Indiquez votre nom de manager.");
      return;
    }
    setBusy(true);
    try {
      await claimClubFn({
        data: { worldId, clubId, managerName: managerName.trim() },
      });
      toast.success("Vous êtes le nouveau manager !");
      navigate({ to: "/club" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Impossible de prendre ce club.");
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border">
        <div className="mx-auto flex h-16 max-w-7xl items-center px-4">
          <Link to="/" className="font-display text-lg font-bold tracking-[0.08em]">
            MATCH<span className="text-primary">DAY</span>
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-10 sm:py-14">
        <div className="animate-in-up">
          {step === "world" && (
            <div className="mt-10 space-y-6">
              <div>
                <h1 className="font-display text-2xl font-semibold text-foreground">
                  Créez votre monde
                </h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  Une ligue de 16 clubs fictifs, un effectif de 350 joueurs et une saison de 30
                  journées.
                </p>
              </div>
              <Card className="max-w-2xl">
                <CardContent className="space-y-3 p-5 sm:p-6">
                  <Input
                    placeholder="Nom du monde (ex. Ma Carrière)"
                    value={worldName}
                    onChange={(e) => setWorldName(e.target.value)}
                    maxLength={40}
                    className="bg-transparent"
                  />
                  <Button onClick={handleCreateWorld} disabled={busy} className="font-semibold">
                    {busy && <Loader2 className="animate-spin" />}
                    Générer le monde
                  </Button>
                </CardContent>
              </Card>
            </div>
          )}

          {step === "club" && (
            <div className="mt-10 space-y-6">
              <div>
                <h1 className="font-display text-2xl font-semibold text-foreground">
                  Choisissez votre club
                </h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  La réputation détermine la qualité de l'effectif et les objectifs du conseil.
                </p>
              </div>
              <Input
                placeholder="Votre nom de manager"
                value={managerName}
                onChange={(e) => setManagerName(e.target.value)}
                maxLength={40}
                className="max-w-xs bg-card"
              />
              <div className="grid gap-3 sm:grid-cols-2">
                {clubs.map((club) => (
                  <Card
                    key={club.id}
                    className="group cursor-pointer border-border transition-colors hover:border-primary/40"
                    onClick={() => !busy && handleClaim(club.id)}
                  >
                    <CardContent className="flex items-center gap-4 p-4">
                      <div
                        className="flex size-11 shrink-0 items-center justify-center rounded-md font-display text-sm font-bold"
                        style={{
                          backgroundColor: club.primary_color,
                          color: club.secondary_color,
                        }}
                      >
                        {club.short_name}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-foreground">{club.name}</p>
                        <div className="mt-1 flex items-center gap-2">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                            <div
                              className="h-full rounded-full bg-accent"
                              style={{ width: `${club.reputation}%` }}
                            />
                          </div>
                          <span className="font-mono text-xs text-muted-foreground">
                            {club.reputation}
                          </span>
                        </div>
                      </div>
                      <Shield className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-primary" />
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
