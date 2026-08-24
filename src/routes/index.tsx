import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, CalendarRange, LineChart, Swords, Users } from "lucide-react";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Matchday — Jeu de gestion de football" },
      {
        name: "description",
        content:
          "Prenez en main un club fictif dans un monde persistant : tactique, matchs simulés avec xG, transferts et carrière de manager.",
      },
      { property: "og:title", content: "Matchday — Jeu de gestion de football" },
      {
        property: "og:description",
        content:
          "Gérez votre club : effectif, tactique, moteur de match avec xG, mercato et monde persistant.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Landing,
});

const FEATURES = [
  {
    icon: Swords,
    title: "Moteur de match crédible",
    text: "Simulation par phases avec xG, possession, cartons et notes joueurs.",
  },
  {
    icon: Users,
    title: "Joueurs fictifs profonds",
    text: "30 attributs visibles et des traits cachés : potentiel, régularité, mental.",
  },
  {
    icon: CalendarRange,
    title: "Monde persistant",
    text: "Un championnat de 16 clubs qui évolue semaine après semaine.",
  },
  {
    icon: LineChart,
    title: "Carrière de manager",
    text: "Objectifs du conseil, finances, morale : chaque décision compte.",
  },
];

function Landing() {
  return (
    <div className="relative min-h-screen overflow-hidden bg-background">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.06]"
        style={{
          backgroundImage:
            "linear-gradient(oklch(0.78 0.148 215) 1px, transparent 1px), linear-gradient(90deg, oklch(0.78 0.148 215) 1px, transparent 1px)",
          backgroundSize: "72px 72px",
        }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -top-40 left-1/2 h-96 w-[42rem] -translate-x-1/2 rounded-full bg-primary/20 blur-[120px]"
      />

      <main className="relative z-10 mx-auto flex min-h-screen max-w-5xl flex-col items-center justify-center px-6 py-16 text-center">
        <p className="animate-in-up font-mono text-xs tracking-[0.3em] text-accent">
          FOOTBALL MANAGEMENT
        </p>
        <h1
          className="mt-4 animate-in-up font-display text-5xl font-bold tracking-tight text-foreground text-glow-primary sm:text-7xl"
          style={{ animationDelay: "80ms" }}
        >
          MATCH<span className="text-primary">DAY</span>
        </h1>
        <p
          className="mt-6 max-w-xl animate-in-up text-lg text-muted-foreground"
          style={{ animationDelay: "160ms" }}
        >
          Prenez les rênes d'un club fictif. Composez votre onze, réglez votre tactique,
          vivez les matchs et bâtissez une dynastie.
        </p>
        <div className="mt-10 animate-in-up" style={{ animationDelay: "240ms" }}>
          <Button asChild size="lg" className="glow-primary font-display font-semibold">
            <Link to="/auth">
              Devenir manager
              <ArrowRight />
            </Link>
          </Button>
        </div>

        <div className="mt-20 grid w-full gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f, i) => (
            <div
              key={f.title}
              className="animate-in-up rounded-lg border border-border bg-card/60 p-5 text-left backdrop-blur"
              style={{ animationDelay: `${320 + i * 80}ms` }}
            >
              <f.icon className="size-5 text-accent" />
              <h2 className="mt-3 font-display text-sm font-semibold text-foreground">
                {f.title}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {f.text}
              </p>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
