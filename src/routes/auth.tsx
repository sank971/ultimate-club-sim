import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { lovable } from "@/integrations/lovable";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Connexion — Matchday" },
      { name: "description", content: "Connectez-vous pour prendre en main votre club." },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN") navigate({ to: "/onboarding" });
    });
    return () => subscription.unsubscribe();
  }, [navigate]);

  const signIn = async () => {
    setLoading(true);
    setError(null);
    const result = await lovable.auth.signInWithOAuth("google", {
      redirect_uri: window.location.origin,
    });
    if (result.error) {
      setError("La connexion a échoué. Réessayez.");
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            "linear-gradient(oklch(0.78 0.148 215) 1px, transparent 1px), linear-gradient(90deg, oklch(0.78 0.148 215) 1px, transparent 1px)",
          backgroundSize: "64px 64px",
        }}
      />
      <div className="relative z-10 w-full max-w-sm space-y-8 px-6 text-center animate-in-up">
        <div>
          <p className="font-display text-4xl font-bold tracking-tight text-foreground">
            MATCH<span className="text-primary">DAY</span>
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Votre carrière de manager commence ici.
          </p>
        </div>
        <Button
          size="lg"
          className="w-full font-semibold"
          onClick={signIn}
          disabled={loading}
        >
          {loading ? "Connexion…" : "Continuer avec Google"}
        </Button>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <p className="text-xs text-muted-foreground">
          En continuant, vous acceptez de diriger un club fictif dans un monde persistant.
        </p>
      </div>
    </div>
  );
}
