import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { lovable } from "@/integrations/lovable";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Connexion ou inscription | Matchday" },
      {
        name: "description",
        content: "Connectez-vous ou créez un compte Matchday pour démarrer votre carrière de manager.",
      },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN") navigate({ to: "/onboarding" });
    });

    let active = true;
    void supabase.auth.getUser().then(({ data, error }) => {
      if (!active || error || !data.user) return;
      navigate({ to: "/onboarding" });
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [navigate]);

  const signInWithGoogle = async () => {
    setLoading(true);
    setError(null);
    setMessage(null);
    const result = await lovable.auth.signInWithOAuth("google", {
      redirect_uri: window.location.origin,
    });
    if (result.error) {
      setError("La connexion a échoué. Réessayez.");
      setLoading(false);
    }
  };

  const handleEmailAuth = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        if (!data.session) {
          setMessage("Vérifiez votre boîte e-mail pour confirmer votre inscription.");
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : "L’authentification a échoué.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-sm space-y-7 rounded-lg border border-border bg-card p-6 text-center shadow-sm animate-in-up sm:p-8">
        <div>
          <p className="font-display text-3xl font-bold tracking-[0.08em] text-foreground">
            MATCH<span className="text-primary">DAY</span>
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Votre carrière de manager commence ici.
          </p>
        </div>
        <form className="space-y-3 text-left" onSubmit={handleEmailAuth}>
          <label className="block space-y-1.5 text-sm font-medium">
            Adresse e-mail
            <Input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={loading}
            />
          </label>
          <label className="block space-y-1.5 text-sm font-medium">
            Mot de passe
            <Input
              type="password"
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              minLength={6}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={loading}
            />
          </label>
          <Button size="lg" className="w-full font-semibold" type="submit" disabled={loading}>
            {loading
              ? "Patientez…"
              : mode === "signup"
                ? "Créer un compte"
                : "Se connecter par e-mail"}
          </Button>
        </form>

        <Button
          variant="link"
          className="w-full"
          onClick={() => {
            setMode(mode === "signin" ? "signup" : "signin");
            setError(null);
            setMessage(null);
          }}
          disabled={loading}
        >
          {mode === "signin" ? "Créer un compte par e-mail" : "Déjà un compte ? Se connecter"}
        </Button>

        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span className="h-px flex-1 bg-border" />
          ou
          <span className="h-px flex-1 bg-border" />
        </div>

        <Button
          size="lg"
          variant="outline"
          className="w-full font-semibold"
          onClick={signInWithGoogle}
          disabled={loading}
        >
          Continuer avec Google
        </Button>

        {error && <p className="text-sm text-destructive">{error}</p>}
        {message && (
          <p role="status" className="text-sm text-muted-foreground">
            {message}
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          En continuant, vous acceptez de diriger un club fictif dans un monde persistant.
        </p>
      </div>
    </div>
  );
}
