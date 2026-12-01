import { createFileRoute, Link } from "@tanstack/react-router";
import { animated, to, useSpring } from "@react-spring/web";
import {
  ArrowDownRight,
  ArrowRight,
  ChartNoAxesCombined,
  ClipboardList,
  Goal,
  Shield,
  Users,
} from "lucide-react";
import { useEffect, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { ThreeMatchBall } from "@/components/ThreeMatchBall";
import { Button } from "@/components/ui/button";

const SITE_URL = "https://ultimate-club-sim.lovable.app";
const PAGE_TITLE = "Matchday | Jeu de gestion de football en ligne";
const PAGE_DESCRIPTION =
  "Matchday est un jeu de gestion de football en ligne : choisissez un club fictif, composez votre équipe, préparez vos tactiques et vivez chaque match simulé.";
const SOCIAL_IMAGE = `${SITE_URL}/og-matchday.png`;

const FAQ = [
  {
    question: "Qu’est-ce que Matchday ?",
    answer:
      "Matchday est un jeu de gestion de football dans lequel vous dirigez un club fictif et construisez votre carrière de manager au fil des saisons.",
  },
  {
    question: "Que peut-on gérer dans le jeu ?",
    answer:
      "Vous pouvez choisir votre club, composer votre équipe, définir vos tactiques, développer vos joueurs, suivre les transferts et gérer la vie sportive et financière du club.",
  },
  {
    question: "Comment commencer une carrière ?",
    answer:
      "Créez un compte, démarrez un monde de jeu, choisissez un club et prenez vos premières décisions de manager depuis le tableau de bord.",
  },
  {
    question: "Comment les matchs sont-ils joués ?",
    answer:
      "Les rencontres sont simulées à partir des équipes et de leurs choix tactiques. Vous pouvez ensuite consulter le score, les événements et les statistiques du match.",
  },
];

const STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: SITE_URL,
      name: "Matchday",
      description: PAGE_DESCRIPTION,
      inLanguage: "fr-FR",
    },
    {
      "@type": "VideoGame",
      "@id": `${SITE_URL}/#game`,
      name: "Matchday",
      url: SITE_URL,
      description: PAGE_DESCRIPTION,
      applicationCategory: "GameApplication",
      gamePlatform: "Navigateur web",
      genre: ["Jeu de gestion de football", "Simulation sportive"],
      inLanguage: "fr-FR",
    },
    {
      "@type": "FAQPage",
      "@id": `${SITE_URL}/#faq`,
      mainEntity: FAQ.map(({ question, answer }) => ({
        "@type": "Question",
        name: question,
        acceptedAnswer: {
          "@type": "Answer",
          text: answer,
        },
      })),
    },
  ],
};

const HOME_POSITIONS = [
  { number: "9", left: "24%", top: "50%" },
  { number: "11", left: "31%", top: "23%" },
  { number: "7", left: "31%", top: "77%" },
  { number: "10", left: "42%", top: "50%" },
  { number: "8", left: "52%", top: "30%" },
  { number: "6", left: "52%", top: "70%" },
  { number: "3", left: "66%", top: "20%" },
  { number: "4", left: "68%", top: "40%" },
  { number: "5", left: "68%", top: "60%" },
  { number: "2", left: "66%", top: "80%" },
  { number: "1", left: "88%", top: "50%" },
];

const AWAY_POSITIONS = [
  { left: "76%", top: "50%" },
  { left: "69%", top: "24%" },
  { left: "69%", top: "76%" },
  { left: "59%", top: "50%" },
  { left: "49%", top: "35%" },
  { left: "49%", top: "65%" },
  { left: "37%", top: "20%" },
  { left: "35%", top: "40%" },
  { left: "35%", top: "60%" },
  { left: "37%", top: "80%" },
  { left: "12%", top: "50%" },
];

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: PAGE_TITLE },
      { name: "description", content: PAGE_DESCRIPTION },
      { name: "robots", content: "index,follow,max-image-preview:large" },
      { property: "og:title", content: PAGE_TITLE },
      { property: "og:description", content: PAGE_DESCRIPTION },
      { property: "og:type", content: "website" },
      { property: "og:url", content: `${SITE_URL}/` },
      { property: "og:site_name", content: "Matchday" },
      { property: "og:locale", content: "fr_FR" },
      { property: "og:image", content: SOCIAL_IMAGE },
      { property: "og:image:alt", content: "Matchday, jeu de gestion de football" },
      { property: "og:image:type", content: "image/png" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: PAGE_TITLE },
      { name: "twitter:description", content: PAGE_DESCRIPTION },
      { name: "twitter:image", content: SOCIAL_IMAGE },
      { name: "twitter:image:alt", content: "Matchday, jeu de gestion de football" },
    ],
    links: [{ rel: "canonical", href: `${SITE_URL}/` }],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify(STRUCTURED_DATA),
      },
    ],
  }),
  component: Landing,
});

function Landing() {
  return (
    <div className="min-h-screen overflow-hidden bg-background">
      <a
        href="#contenu"
        className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Aller au contenu
      </a>

      <header className="relative z-20 border-b border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex min-h-[72px] max-w-7xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link
            to="/"
            className="flex items-center gap-2 font-display text-base font-bold tracking-[0.08em] sm:text-lg"
            aria-label="Matchday, accueil"
          >
            <span className="flex size-8 items-center justify-center rounded-md bg-primary font-mono text-sm text-primary-foreground">
              M
            </span>
            MATCH<span className="-ml-2 text-primary">DAY</span>
          </Link>

          <nav
            aria-label="Navigation principale"
            className="hidden items-center gap-7 text-sm text-muted-foreground md:flex"
          >
            <a className="transition-colors hover:text-foreground" href="#le-jeu">
              Le jeu
            </a>
            <a className="transition-colors hover:text-foreground" href="#fonctionnalites">
              Fonctionnalités
            </a>
            <a className="transition-colors hover:text-foreground" href="#questions">
              Questions
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
              <Link to="/auth">Connexion</Link>
            </Button>
            <Button asChild size="sm">
              <Link to="/auth">
                Créer mon compte
                <ArrowRight />
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <main id="contenu">
        <section
          id="le-jeu"
          className="matchday-hero relative isolate border-b border-border bg-gradient-to-br from-background via-background to-secondary/70"
        >
          <div className="mx-auto grid min-h-[620px] max-w-7xl items-center gap-12 px-5 py-16 sm:px-8 sm:py-20 lg:grid-cols-[1fr_0.95fr] lg:gap-10 lg:py-24">
            <div className="matchday-hero-copy max-w-2xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-3 py-1.5 text-[10px] font-semibold tracking-[0.12em] text-primary sm:text-xs">
                <span className="size-1.5 rounded-full bg-primary" />
                JEU DE GESTION DE FOOTBALL
              </div>
              <h1 className="mt-6 font-display text-4xl font-semibold leading-[1.05] tracking-tight text-foreground sm:text-6xl lg:text-5xl xl:text-6xl">
                Un club.
                <span className="block text-primary">Mille décisions.</span>
              </h1>
              <p className="mt-6 max-w-xl text-base leading-7 text-muted-foreground sm:text-lg sm:leading-8">
                Recrutez, composez votre équipe et préparez chaque match. Dans Matchday, votre
                vision de manager façonne toute une carrière.
              </p>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                <Button asChild size="lg" className="h-12 px-6 font-display font-semibold">
                  <Link to="/auth">
                    Lancer ma carrière
                    <ArrowRight />
                  </Link>
                </Button>
                <a
                  href="#fonctionnalites"
                  className="inline-flex h-12 items-center justify-center gap-2 px-4 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                  Explorer le jeu
                  <ArrowDownRight className="size-4" />
                </a>
              </div>

              <div className="mt-10 flex flex-wrap gap-x-6 gap-y-3 border-t border-border pt-5 text-xs text-muted-foreground sm:gap-x-8">
                <span className="inline-flex items-center gap-2">
                  <Users className="size-4 text-primary" />
                  Des clubs et joueurs fictifs
                </span>
                <span className="inline-flex items-center gap-2">
                  <Goal className="size-4 text-primary" />
                  Des matchs simulés
                </span>
                <span className="inline-flex items-center gap-2">
                  <Shield className="size-4 text-primary" />
                  Vos choix, votre carrière
                </span>
              </div>
            </div>

            <div className="matchday-showcase-wrap mx-auto w-full max-w-[560px] lg:ml-auto">
              <MatchPreview />
            </div>
          </div>
        </section>

        <section
          id="fonctionnalites"
          aria-labelledby="features-title"
          className="border-b border-border bg-secondary/25 px-5 py-20 sm:px-8 sm:py-24"
        >
          <div className="mx-auto max-w-7xl">
            <div className="mb-10 grid gap-5 sm:mb-14 sm:grid-cols-[1fr_0.7fr] sm:items-end">
              <div>
                <p className="font-mono text-[10px] tracking-[0.22em] text-accent sm:text-xs">
                  LE QUOTIDIEN D’UN MANAGER
                </p>
                <h2
                  id="features-title"
                  className="mt-3 max-w-2xl font-display text-3xl font-semibold tracking-tight text-foreground sm:text-5xl"
                >
                  Le match se gagne aussi avant le coup d’envoi.
                </h2>
              </div>
              <p className="max-w-md text-sm leading-6 text-muted-foreground sm:text-base">
                Construisez votre projet sportif étape par étape : chaque décision nourrit la
                suivante.
              </p>
            </div>

            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              <FeatureCard
                icon={<Users className="size-5" />}
                number="01"
                title="Façonnez l’effectif"
                text="Suivez les profils, développez les joueurs et construisez un groupe à votre image."
              />
              <FeatureCard
                icon={<ClipboardList className="size-5" />}
                number="02"
                title="Préparez votre plan"
                text="Choisissez votre formation, répartissez les rôles et adaptez votre approche."
              />
              <FeatureCard
                icon={<Goal className="size-5" />}
                number="03"
                title="Vivez le match"
                text="Suivez une simulation avec son score, ses événements et ses statistiques."
              />
              <FeatureCard
                icon={<ChartNoAxesCombined className="size-5" />}
                number="04"
                title="Faites grandir le club"
                text="Pilotez les transferts, les finances et les ambitions au fil de votre carrière."
              />
            </div>
          </div>
        </section>

        <section
          id="parcours"
          aria-labelledby="journey-title"
          className="px-5 py-20 sm:px-8 sm:py-24"
        >
          <div className="mx-auto max-w-7xl">
            <div className="max-w-2xl">
              <p className="font-mono text-[10px] tracking-[0.22em] text-primary sm:text-xs">
                DE LA PREMIÈRE DÉCISION À LA SAISON
              </p>
              <h2
                id="journey-title"
                className="mt-3 font-display text-3xl font-semibold tracking-tight text-foreground sm:text-5xl"
              >
                Une carrière construite match après match.
              </h2>
            </div>

            <ol className="mt-10 grid gap-0 border-y border-border md:grid-cols-3">
              <JourneyStep
                number="01"
                title="Créez votre monde"
                text="Inscrivez-vous, lancez une partie et choisissez le club que vous allez diriger."
              />
              <JourneyStep
                number="02"
                title="Préparez votre équipe"
                text="Organisez votre effectif, choisissez vos titulaires et réglez votre tactique."
              />
              <JourneyStep
                number="03"
                title="Jouez la journée"
                text="Lancez les matchs, analysez les résultats et ajustez votre projet pour la suite."
              />
            </ol>
          </div>
        </section>

        <section
          id="questions"
          aria-labelledby="faq-title"
          className="border-y border-border bg-secondary/25 px-5 py-20 sm:px-8 sm:py-24"
        >
          <div className="mx-auto grid max-w-7xl gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20">
            <div>
              <p className="font-mono text-[10px] tracking-[0.22em] text-accent sm:text-xs">
                AVANT DE PRENDRE LES RÊNES
              </p>
              <h2
                id="faq-title"
                className="mt-3 font-display text-3xl font-semibold tracking-tight text-foreground sm:text-4xl"
              >
                Questions fréquentes
              </h2>
              <p className="mt-4 max-w-sm text-sm leading-6 text-muted-foreground">
                L’essentiel pour comprendre le jeu et commencer votre carrière.
              </p>
            </div>
            <div className="divide-y divide-border border-y border-border">
              {FAQ.map(({ question, answer }) => (
                <details key={question} className="group py-5">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-display text-base font-semibold text-foreground marker:hidden">
                    {question}
                    <span
                      aria-hidden
                      className="flex size-7 shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground transition-transform group-open:rotate-45"
                    >
                      +
                    </span>
                  </summary>
                  <p className="max-w-2xl pt-3 pr-10 text-sm leading-6 text-muted-foreground">
                    {answer}
                  </p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="px-5 py-16 sm:px-8 sm:py-24">
          <div className="relative mx-auto flex max-w-7xl flex-col items-start justify-between gap-8 overflow-hidden rounded-xl border border-primary/25 bg-card px-7 py-10 sm:flex-row sm:items-center sm:px-12 sm:py-14">
            <div className="relative">
              <p className="font-mono text-[10px] tracking-[0.22em] text-primary sm:text-xs">
                LE PROCHAIN MATCH APPROCHE
              </p>
              <h2 className="mt-3 max-w-2xl font-display text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                Votre club vous attend.
              </h2>
              <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">
                Prenez vos premières décisions et donnez le coup d’envoi à votre carrière.
              </p>
            </div>
            <Button asChild size="lg" className="relative shrink-0 font-display font-semibold">
              <Link to="/auth">
                Créer mon compte
                <ArrowRight />
              </Link>
            </Button>
          </div>
        </section>
      </main>

      <footer className="border-t border-border px-5 py-7 sm:px-8">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>
            <span className="font-display font-bold tracking-[0.12em] text-foreground">
              MATCH<span className="text-primary">DAY</span>
            </span>{" "}
            — Jeu de gestion de football.
          </p>
          <nav aria-label="Navigation de pied de page" className="flex flex-wrap gap-x-5 gap-y-2">
            <a className="transition-colors hover:text-foreground" href="#fonctionnalites">
              Le jeu
            </a>
            <a className="transition-colors hover:text-foreground" href="#questions">
              Questions
            </a>
            <Link to="/auth" className="transition-colors hover:text-foreground">
              Connexion / Inscription
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}

function MatchPreview() {
  const [reducedMotion, setReducedMotion] = useState(false);
  const [cardSpring, cardApi] = useSpring(
    () => ({
      from: { opacity: 0, rise: 18, rotateX: 0, rotateY: 0, lift: 0, scale: 0.985 },
      to: { opacity: 1, rise: 0, rotateX: 0, rotateY: 0, lift: 0, scale: 1 },
      config: { mass: 0.85, tension: 170, friction: 25, precision: 0.1 },
    }),
    [],
  );
  const [ballSpring, ballApi] = useSpring(
    () => ({
      x: 38,
      y: 56,
      height: 0,
      rotation: 0,
      scale: 0.9,
      config: { mass: 0.58, tension: 165, friction: 25, precision: 0.1 },
    }),
    [],
  );

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = () => {
      const reduced = preference.matches;
      setReducedMotion(reduced);
      if (reduced) {
        cardApi.stop(true);
        cardApi.set({ opacity: 1, rise: 0, rotateX: 0, rotateY: 0, lift: 0, scale: 1 });
        ballApi.stop(true);
        ballApi.set({ x: 56, y: 50, height: 0, rotation: 0, scale: 1 });
      }
    };
    updatePreference();
    preference.addEventListener("change", updatePreference);
    return () => preference.removeEventListener("change", updatePreference);
  }, [ballApi, cardApi]);

  useEffect(() => {
    if (reducedMotion) return;
    let active = true;
    const route = [
      { x: 54, y: 48, height: 3, scale: 0.96 },
      { x: 75, y: 46, height: 10, scale: 1.08 },
      { x: 94, y: 50, height: 0, scale: 0.84 },
      { x: 55, y: 52, height: 2, scale: 1 },
    ];
    const moveBall = async () => {
      let step = 0;
      while (active) {
        const next = route[step % route.length]!;
        const results = await Promise.all(
          ballApi.start({
            ...next,
            rotation: ballSpring.rotation.get() + 240,
            config: { mass: 0.58, tension: 165, friction: 25, precision: 0.1 },
          }),
        );
        if (!active || results.some((result) => result.cancelled)) return;
        step += 1;
      }
    };
    void moveBall();
    return () => {
      active = false;
      ballApi.stop();
    };
  }, [ballApi, ballSpring.rotation, reducedMotion]);

  const handlePointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType === "touch" || reducedMotion) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width - 0.5;
    const y = (event.clientY - bounds.top) / bounds.height - 0.5;
    cardApi.start({
      rotateX: -y * 5,
      rotateY: x * 8,
      lift: 2,
      scale: 1.008,
      config: { mass: 0.75, tension: 210, friction: 27, precision: 0.1 },
    });
  };

  const handlePointerLeave = () => {
    cardApi.start({
      rotateX: 0,
      rotateY: 0,
      lift: 0,
      scale: 1,
      immediate: reducedMotion,
      config: { mass: 0.75, tension: 210, friction: 27, precision: 0.1 },
    });
  };

  return (
    <animated.article
      aria-label="Exemple visuel d’un résumé de match simulé"
      className="matchday-showcase overflow-hidden rounded-xl border border-border bg-card shadow-2xl shadow-black/20"
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      style={{
        opacity: cardSpring.opacity,
        transform: to(
          [
            cardSpring.rise,
            cardSpring.lift,
            cardSpring.rotateX,
            cardSpring.rotateY,
            cardSpring.scale,
          ],
          (rise, lift, rotateX, rotateY, scale) =>
            `translateY(${rise - lift}px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) scale(${scale})`,
        ),
      }}
    >
      <div className="flex items-center justify-between border-b border-border px-4 py-4 sm:px-6">
        <div>
          <p className="flex items-center gap-2 text-[10px] font-semibold tracking-[0.18em] text-accent">
            <span aria-hidden className="matchday-live-dot" />
            EXEMPLE DE MATCH SIMULÉ
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Championnat · Journée 12</p>
        </div>
        <span className="matchday-clock rounded-full border border-primary/25 bg-primary/10 px-2.5 py-1 text-[10px] font-medium text-primary">
          78e minute
        </span>
      </div>

      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 py-6 sm:gap-5 sm:px-7 sm:py-8">
        <div className="flex flex-col items-center gap-2 text-center">
          <span className="matchday-team-badge matchday-team-badge--home flex size-12 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 font-display text-sm font-bold text-primary sm:size-14 sm:text-base">
            NF
          </span>
          <span className="text-[10px] font-semibold tracking-[0.12em] text-foreground sm:text-xs">
            NORDHAVN
          </span>
        </div>
        <div className="text-center">
          <div className="matchday-scoreline font-mono text-4xl font-semibold tracking-[0.1em] text-foreground sm:text-5xl">
            2<span className="px-2 text-muted-foreground/50">:</span>1
          </div>
          <p className="mt-1 text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
            Score actuel
          </p>
        </div>
        <div className="flex flex-col items-center gap-2 text-center">
          <span className="matchday-team-badge matchday-team-badge--away flex size-12 items-center justify-center rounded-lg border border-accent/30 bg-accent/10 font-display text-sm font-bold text-accent sm:size-14 sm:text-base">
            PA
          </span>
          <span className="text-[10px] font-semibold tracking-[0.12em] text-foreground sm:text-xs">
            PORT AZUR
          </span>
        </div>
      </div>

      <div className="mx-4 grid grid-cols-3 divide-x divide-border rounded-lg border border-border bg-secondary/60 py-3 text-center sm:mx-6">
        <div>
          <p className="font-mono text-sm font-semibold text-foreground">58%</p>
          <p className="mt-1 text-[9px] tracking-wide text-muted-foreground">POSSESSION</p>
          <div
            aria-hidden
            className="matchday-stat-meter matchday-stat-meter--possession mx-3 mt-2"
          >
            <span style={{ width: "58%" }} />
          </div>
        </div>
        <div>
          <p className="font-mono text-sm font-semibold text-foreground">1,84</p>
          <p className="mt-1 text-[9px] tracking-wide text-muted-foreground">xG</p>
          <div aria-hidden className="matchday-stat-meter matchday-stat-meter--xg mx-3 mt-2">
            <span style={{ width: "72%" }} />
          </div>
        </div>
        <div>
          <p className="font-mono text-sm font-semibold text-foreground">12</p>
          <p className="mt-1 text-[9px] tracking-wide text-muted-foreground">TIRS</p>
          <div aria-hidden className="matchday-stat-meter matchday-stat-meter--shots mx-3 mt-2">
            <span style={{ width: "48%" }} />
          </div>
        </div>
      </div>

      <div className="px-4 pb-4 pt-5 sm:px-6 sm:pb-6">
        <div className="flex items-center justify-between">
          <p className="text-[10px] font-semibold tracking-[0.16em] text-muted-foreground">
            ORGANISATION TACTIQUE
          </p>
          <p className="font-mono text-[10px] text-accent">4 — 3 — 3</p>
        </div>
        <div
          role="img"
          aria-label="Exemple de formation 4-3-3 sur le terrain"
          className="matchday-pitch-stage relative mt-3 aspect-[1.9] overflow-hidden rounded-lg border border-white/15 bg-pitch"
        >
          <div className="matchday-pitch-surface absolute inset-0">
            <div
              aria-hidden
              className="absolute inset-0 opacity-40"
              style={{
                backgroundImage:
                  "repeating-linear-gradient(90deg, transparent 0, transparent 10%, rgba(255,255,255,0.035) 10%, rgba(255,255,255,0.035) 20%)",
              }}
            />
            <div className="absolute inset-[5%] rounded-lg border border-white/25" />
            <div className="absolute bottom-[5%] left-1/2 top-[5%] border-l border-white/25" />
            <div className="absolute left-1/2 top-1/2 size-[23%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/25" />
            <div className="absolute bottom-[25%] left-[5%] top-[25%] w-[13%] border border-l-0 border-white/25" />
            <div className="absolute bottom-[25%] right-[5%] top-[25%] w-[13%] border border-r-0 border-white/25" />
            {AWAY_POSITIONS.map((player, index) => (
              <span
                key={`away-${index}`}
                aria-hidden
                className="matchday-player matchday-player--away absolute size-2 rounded-full bg-accent sm:size-2.5"
                style={{ left: player.left, top: player.top, animationDelay: `${index * 90}ms` }}
              />
            ))}
            {HOME_POSITIONS.map((player, index) => (
              <span
                key={`home-${player.number}`}
                aria-hidden
                className="matchday-player matchday-player--home absolute flex size-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/40 bg-primary font-mono text-[7px] font-bold text-primary-foreground sm:size-[18px] sm:text-[8px]"
                style={{
                  left: player.left,
                  top: player.top,
                  animationDelay: `${index * 110}ms`,
                }}
              >
                {player.number}
              </span>
            ))}
          </div>
          <animated.span
            aria-hidden
            className="matchday-preview-ball"
            style={{
              left: ballSpring.x.to((x) => `${x}%`),
              top: ballSpring.y.to((y) => `${y}%`),
              transform: to(
                [ballSpring.height, ballSpring.rotation, ballSpring.scale],
                (height, rotation, scale) =>
                  `translate(-50%, -50%) translateZ(${26 + height}px) rotate(${rotation}deg) scale(${scale})`,
              ),
            }}
          >
            <ThreeMatchBall />
          </animated.span>
        </div>
        <div className="mt-3 flex items-center justify-between text-[9px] text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="size-1.5 rounded-full bg-primary" />
            Nordhavn
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-1.5 rounded-full bg-accent" />
            Port Azur
          </span>
        </div>
      </div>
    </animated.article>
  );
}

function FeatureCard({
  icon,
  number,
  title,
  text,
}: {
  icon: ReactNode;
  number: string;
  title: string;
  text: string;
}) {
  return (
    <article className="matchday-feature-card group rounded-lg border border-border bg-background/60 p-5 sm:p-6">
      <div className="flex items-center justify-between">
        <span className="matchday-feature-icon flex size-10 items-center justify-center rounded-md border border-primary/20 bg-primary/10 text-primary">
          {icon}
        </span>
        <span className="font-mono text-xs text-muted-foreground">{number}</span>
      </div>
      <h3 className="mt-6 font-display text-lg font-semibold text-foreground">{title}</h3>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">{text}</p>
    </article>
  );
}

function JourneyStep({ number, title, text }: { number: string; title: string; text: string }) {
  return (
    <li className="border-b border-border py-6 first:pt-6 last:border-b-0 md:border-b-0 md:border-r md:px-7 md:first:pl-0 md:last:border-r-0 md:last:pr-0">
      <p className="font-mono text-xs text-primary">{number}</p>
      <h3 className="mt-3 font-display text-lg font-semibold text-foreground">{title}</h3>
      <p className="mt-2 max-w-sm text-sm leading-6 text-muted-foreground">{text}</p>
    </li>
  );
}
