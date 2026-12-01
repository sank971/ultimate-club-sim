// En-tête commun des pages authentifiées : navigation principale + déconnexion.

import { Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { LogOut } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { NotificationsBell } from "@/components/NotificationsBell";

const NAV_ITEMS = [
  { to: "/club", label: "Club" },
  { to: "/effectif", label: "Effectif" },
  { to: "/tactique", label: "Tactique" },
  { to: "/entrainement", label: "Entraînement" },
  { to: "/formation", label: "Formation" },
  { to: "/matchs", label: "Matchs" },
  { to: "/direct", label: "Direct" },
  { to: "/transferts", label: "Transferts" },
  { to: "/finances", label: "Finances" },
  { to: "/news", label: "Actualités" },
] as const;

export function AppShell({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const handleSignOut = async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  };

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-20 border-b border-border bg-background">
        <div className="mx-auto flex min-h-16 max-w-7xl items-center gap-3 px-4">
          <Link
            to="/club"
            className="shrink-0 font-display text-base font-bold tracking-[0.08em] sm:text-lg"
          >
            MATCH<span className="text-primary">DAY</span>
          </Link>
          <nav className="app-nav flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
            {NAV_ITEMS.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className="shrink-0 rounded-sm px-2.5 py-2 text-xs text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground sm:text-sm"
                activeProps={{ className: "bg-primary/10 text-primary" }}
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="flex shrink-0 items-center gap-1">
            <NotificationsBell />
            <Button variant="ghost" size="sm" onClick={handleSignOut}>
              <LogOut className="size-4" />
              <span className="hidden sm:inline">Quitter</span>
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-8">{children}</main>
    </div>
  );
}
