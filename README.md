# Fable Football Club

## État du projet — 24 août 2026

La boucle hebdomadaire inclut désormais l'entraînement individuel et le centre de
formation. Le potentiel est visible depuis l'effectif, le centre d'entraînement et
la fiche joueur. Cette dernière présente également la marge de potentiel et
l'historique daté des gains d'attributs. Après une journée simulée, le tableau de
bord signale les nouveaux prospects et rafraîchit les données du centre de
formation.

## Moteur v2 et logique de saison — décembre 2026

- **Match** (`src/engine/match-engine.ts`) : simulation minute par minute à partir
  des attributs (lignes attaque / création / récupération / défense pondérées par
  poste), usure physique en match, remplacements (fraîcheur, blessure, gardien
  exclu), cartons et expulsions (une équipe à dix est pénalisée), penalties, coups
  de pied arrêtés, tirs au but avec les vrais tireurs. Chaque réglage tactique a un
  coût, et certains se répondent (contre-attaque contre ligne haute, jeu direct
  contre pressing haut). Cibles de calibrage : ~2,7 buts, ~24 tirs, ~3,8 jaunes,
  ~0,15 rouge et ~0,35 penalty par match ; domicile ~46/28/26.
- **IA** (`src/engine/ai-manager.ts`, `src/engine/lineup.ts`) : formation adaptée à
  l'effectif, plan de jeu selon le rapport de force ; la composition utilisée est
  enregistrée pour l'aperçu du prochain adversaire.
- **Semaine** (`src/engine/fitness.ts`, `src/lib/fitness.server.ts`) : la condition
  remonte chaque semaine, freinée par la fatigue accumulée (matchs, entraînement
  intensif) et l'âge ; le moral suit résultats et temps de jeu.
- **Discipline** (`src/lib/discipline.server.ts`) : rouge = un match de suspension,
  un match tous les 5 jaunes en championnat ; affiché dans l'écran Tactique.
- **Intersaison** (`src/engine/development.ts`, `src/lib/development.server.ts`) :
  progression des jeunes vers leur potentiel (plus rapide avec du temps de jeu),
  déclin physique des vétérans, retraites, jeunes recrues pour compléter les
  effectifs IA ; réputation et objectifs du conseil recalculés.
- Les lectures de statistiques de saison sont paginées (`fetchAllRows`) : l'API
  plafonne chaque réponse à 1 000 lignes.
- **Divisions** (`src/lib/divisions.server.ts`) : Élite et National (16 clubs
  chacun), 3 montées / 3 descentes ; un monde ancien reçoit le National à sa
  prochaine intersaison. Coupe ouverte aux 32 clubs (5 tours), Ligue
  Continentale réservée à l'Élite.
- **Mercato IA** (`src/lib/ai-transfers.server.ts`) : pendant les fenêtres, les
  clubs IA renforcent leur poste le plus faible (3 transferts max par semaine).
- **Contrats** (`src/engine/contracts.ts`, `src/lib/contracts.server.ts`) :
  exigences du joueur (salaire, durée, statut, prime), réponse accepte /
  contre-proposition / refus, plafond de masse salariale. Un transfert se fait
  en deux temps : indemnité acceptée (`agreed`), puis contrat. Un joueur du club
  géré non prolongé part libre à l'intersaison.
- **Match en direct** (page `/direct`, `src/lib/live-match.server.ts`) : le
  manager suit ses matchs de la semaine minute par minute — championnat, puis
  coupe ou Ligue Continentale (tirage fait dès l'ouverture du direct, tirs au
  but en cas d'égalité). Le match de coupe se joue après le championnat : ses
  équipes partent de l'état des joueurs à l'issue de ce match, rejoué en
  mémoire avec les mêmes fonctions que la journée. Il dirige lui-même
  (remplacements, permutations, consignes, formation) ou laisse l'adjoint gérer
  (changements de fraîcheur, consignes selon le score) et reprend la main quand
  il veut. Le serveur fait autorité : la session (équipes figées + décisions
  horodatées) est stockée dans `matches.stats._live` et chaque avancée rejoue le
  match avec une graine secrète (`match-seed.server.ts`) ; à la validation de la
  journée, le match est rejoué à l'identique. Variable d'environnement
  optionnelle : `LIVE_MATCH_SECRET` (sinon dérivée de la clé de service).
- **Blessures** (`src/engine/injuries.ts`, `src/lib/injuries.server.ts`) :
  16 types en 4 degrés (légère → très grave), tirés selon l'âge, la résistance,
  la fatigue et les circonstances (choc, muscle, surcharge) ; traitements
  (kiné, centre spécialisé, chirurgie, infiltration risquée). Cible : ~19
  blessures par club et par saison, ~1,2 joueur indisponible en moyenne.

Prompt — Création d'un jeu de gestion de football type Soccer Manager

Je veux créer une application web de gestion de club de football inspirée de Soccer Manager et Football Manager, mais avec son propre univers, ses propres joueurs fictifs et un système multijoueur évolutif.

L'objectif est de construire un jeu accessible depuis navigateur, responsive mobile, avec un univers footballistique persistant, des saisons, championnats, transferts, finances, tactiques, progression des joueurs et matchs simulés.

Le projet doit être conçu dès le départ pour pouvoir évoluer vers un véritable jeu multijoueur.

1. Principe général

Le joueur devient manager d'un club de football.

Il doit gérer :

son effectif ;

les compositions ;

les tactiques ;

les entraînements ;

les transferts ;

les contrats ;

les finances ;

le staff ;

le recrutement ;

le centre de formation ;

les infrastructures ;

les matchs ;

les objectifs du club.

Créer un système de saisons avec :

plusieurs pays ;

plusieurs divisions ;

championnats ;

coupes nationales ;

compétitions continentales ;

promotions ;

relégations ;

qualifications européennes ;

calendrier automatique.

Les clubs sans manager humain sont contrôlés par une IA.

2. Univers persistant

Créer la structure :

Monde → Pays → Compétitions → Saisons → Clubs → Joueurs

Chaque monde possède sa propre base de joueurs et son propre historique.

Prévoir notamment :

saison actuelle ;

historique des saisons ;

champions précédents ;

classements ;

palmarès ;

records ;

statistiques historiques des clubs ;

statistiques historiques des joueurs ;

historique des transferts.

Les saisons doivent pouvoir être automatiquement clôturées puis renouvelées.

3. Clubs

Chaque club possède :

nom ;

nom court ;

logo ;

couleurs ;

pays ;

championnat ;

réputation ;

budget ;

masse salariale ;

valeur du club ;

stade ;

supporters ;

objectifs ;

effectif ;

staff ;

centre d'entraînement ;

centre de formation.

Ajouter une page complète du club avec :

informations ;

effectif ;

calendrier ;

résultats ;

classement ;

statistiques ;

finances ;

historique ;

trophées.

4. Joueurs

Les joueurs sont fictifs et générés automatiquement.

Chaque joueur possède :

Identité

prénom ;

nom ;

date de naissance ;

âge ;

nationalité ;

taille ;

poids ;

pied préféré ;

poste principal ;

postes secondaires.

Niveau

Créer une note générale de 1 à 100.

Ne pas utiliser uniquement cette note dans les simulations : le moteur doit utiliser les caractéristiques individuelles.

Caractéristiques techniques

Par exemple :

finition ;

passe ;

contrôle ;

dribble ;

centres ;

coups francs ;

penalties ;

tacles ;

technique.

Physiques

vitesse ;

accélération ;

endurance ;

puissance ;

détente ;

agilité.

Mentales

vision ;

placement ;

anticipation ;

sang-froid ;

agressivité ;

décisions ;

concentration ;

leadership.

Gardien

Créer des statistiques spécifiques :

réflexes ;

plongeon ;

prises de balle ;

placement ;

jeu aérien ;

jeu au pied ;

un contre un.

5. Caractéristiques cachées

Ajouter des caractéristiques partiellement ou totalement cachées :

potentiel ;

professionnalisme ;

ambition ;

régularité ;

matchs importants ;

loyauté ;

résistance aux blessures ;

adaptabilité.

Ces valeurs doivent influencer la carrière du joueur.

Un joueur très talentueux mais peu professionnel doit par exemple progresser moins facilement.

6. Valeur des joueurs

Créer un système dynamique de valeur marchande.

La valeur doit dépendre notamment de :

âge ;

niveau ;

potentiel ;

poste ;

performances ;

temps de jeu ;

réputation ;

durée du contrat ;

championnat ;

rareté du profil.

Ne pas simplement utiliser :

valeur = note × coefficient

Créer une véritable formule évolutive.

7. Contrats

Chaque joueur possède :

club ;

salaire ;

date de début ;

date de fin ;

primes ;

statut dans l'effectif.

Statuts possibles :

joueur clé ;

titulaire ;

rotation ;

remplaçant ;

jeune.

Les joueurs doivent pouvoir :

demander une augmentation ;

demander une prolongation ;

refuser une prolongation ;

demander davantage de temps de jeu ;

demander un transfert ;

refuser un transfert.

8. Moral et satisfaction

Créer un système de moral de 0 à 100.

Le moral est influencé par :

résultats ;

temps de jeu ;

salaire ;

rôle ;

performances ;

relation avec le manager ;

trophées ;

demandes refusées.

Le moral doit légèrement influencer les performances.

9. Fatigue et blessures

Créer :

condition physique : 0-100

et

fatigue : 0-100

Les matchs et entraînements augmentent la fatigue.

La récupération dépend de :

âge ;

endurance ;

staff médical ;

infrastructures ;

calendrier.

Créer un système de blessures avec :

type ;

gravité ;

durée ;

date estimée de retour.

Le risque doit augmenter avec la fatigue.

10. Progression des joueurs

Créer un système de progression dynamique.

La progression dépend de :

âge ;

potentiel ;

entraînement ;

temps de jeu ;

performances ;

professionnalisme ;

qualité du staff ;

infrastructures.

Les jeunes progressent généralement plus rapidement.

Les joueurs vieillissants peuvent régresser.

La progression ne doit pas être totalement prévisible.

11. Centre de formation

Chaque club possède une académie.

Créer régulièrement de nouveaux jeunes joueurs.

Leur qualité dépend de :

niveau du centre ;

réputation ;

recrutement des jeunes ;

pays ;

hasard contrôlé.

Créer quelques joueurs exceptionnellement rares.

Éviter qu'un joueur puisse savoir immédiatement avec certitude qu'un jeune deviendra une superstar.

12. Scouting

Créer des recruteurs.

Chaque recruteur possède :

niveau ;

spécialités ;

connaissance de certains pays ;

vitesse d'analyse.

Avant scouting, certaines informations sont inconnues ou approximatives.

Après observation, afficher progressivement :

caractéristiques ;

potentiel estimé ;

valeur ;

personnalité ;

compatibilité tactique.

13. Marché des transferts

Créer un véritable marché.

Permettre :

offre directe ;

négociation ;

contre-offre ;

prêt ;

prêt avec option d'achat ;

bonus ;

pourcentage à la revente.

Une offre contient par exemple :

montant fixe ;

bonus ;

échéancier ;

pourcentage revente.

Les clubs IA doivent déterminer s'ils acceptent selon :

valeur du joueur ;

importance ;

contrat restant ;

situation financière ;

remplaçants disponibles ;

intérêt du joueur.

14. Enchères multijoueur

Plusieurs managers peuvent faire des offres sur le même joueur.

Afficher :

intérêt des clubs ;

statut de négociation ;

date limite éventuelle.

Ne pas forcément révéler le montant exact des offres concurrentes.

15. Agents

Créer éventuellement des agents associés aux joueurs.

Les agents influencent :

salaire demandé ;

prime de signature ;

prolongations ;

volonté de transfert.

16. Tactiques

Créer un éditeur tactique.

Formations :

4-4-2 ;

4-3-3 ;

4-2-3-1 ;

3-5-2 ;

5-3-2 ;

etc.

Permettre de définir :

mentalité ;

pressing ;

rythme ;

largeur ;

ligne défensive ;

construction ;

passes ;

contre-attaque.

Ajouter des rôles individuels.

Exemples :

gardien libéro ;

latéral offensif ;

défenseur relanceur ;

sentinelle ;

box-to-box ;

meneur de jeu ;

ailier intérieur ;

faux neuf ;

attaquant pivot.

17. Composition

Créer une interface visuelle de terrain.

Permettre le drag & drop des joueurs.

Afficher directement :

poste ;

note ;

condition ;

fatigue ;

moral.

Prévoir :

Titulaire

Remplaçants

Réserves

Signaler lorsqu'un joueur est utilisé hors de son poste.

18. Moteur de match

Créer un moteur de simulation indépendant de l'interface.

Ne jamais déterminer simplement le gagnant avec la note générale des équipes.

Le moteur doit prendre en compte :

caractéristiques des joueurs ;

postes ;

tactiques ;

opposition tactique ;

condition ;

fatigue ;

moral ;

forme ;

avantage domicile ;

événements aléatoires contrôlés.

Simuler le match par séquences.

Exemple :

possession → construction → progression → duel → occasion → tir → résultat

Chaque action doit déterminer quels joueurs interviennent.

19. Expected Goals

Calculer une valeur xG pour les occasions.

Le résultat du tir dépend notamment de :

position ;

distance ;

angle ;

finition ;

sang-froid ;

pression défensive ;

gardien.

Ainsi :

xG équipe A : 2,14

xG équipe B : 0,83

Le score pourrait malgré tout être 1-1.

Conserver une part réaliste d'incertitude.

20. Événements de match

Créer :

buts ;

tirs ;

arrêts ;

corners ;

fautes ;

cartons jaunes ;

cartons rouges ;

blessures ;

hors-jeu ;

changements.

Enregistrer chaque événement avec la minute.

21. Match Live

Créer une interface permettant de suivre le match.

Afficher :

Score

Chronomètre

Possession

Tirs

Tirs cadrés

xG

Corners

Cartons

Événements

Le match peut être simulé rapidement côté serveur mais présenté progressivement côté utilisateur.

Permettre plusieurs vitesses :

x1 / x2 / x4 / résultat immédiat

22. Notes de match

Après le match, attribuer une note aux joueurs.

Par exemple :

6.0 → mauvais

7.0 → bon

8.0 → excellent

9+ → exceptionnel

Afficher :

buts ;

passes décisives ;

tirs ;

passes ;

interceptions ;

arrêts ;

duels ;

distance parcourue.

23. Championnat

Créer automatiquement :

calendrier ;

journées ;

matchs ;

classement.

Classement avec :

MJ ;

V ;

N ;

D ;

BP ;

BC ;

différence ;

points.

Gérer les règles propres aux compétitions via des paramètres configurables.

24. Finances

Créer une véritable comptabilité du club.

Revenus

billetterie ;

sponsors ;

télévision ;

merchandising ;

compétitions ;

transferts.

Dépenses

salaires ;

transferts ;

staff ;

infrastructures ;

scouting ;

académie.

Afficher :

solde ;

revenus mensuels ;

dépenses mensuelles ;

masse salariale ;

budget transferts ;

prévisions financières.

25. Stade

Chaque club possède un stade avec :

capacité ;

affluence moyenne ;

qualité ;

prix des billets.

Permettre des améliorations :

agrandissement ;

loges ;

pelouse ;

installations commerciales.

26. Infrastructures

Créer plusieurs niveaux pour :

centre d'entraînement ;

centre médical ;

centre de formation ;

scouting ;

stade.

Chaque amélioration possède :

coût ;

durée ;

niveau maximum ;

effets.

27. Staff

Créer :

entraîneurs ;

préparateurs physiques ;

recruteurs ;

médecins ;

responsables formation.

Chaque membre possède des compétences et un salaire.

28. IA des clubs

Les clubs sans joueur humain doivent fonctionner automatiquement.

Ils doivent :

sélectionner leur équipe ;

choisir une tactique ;

acheter ;

vendre ;

renouveler les contrats ;

recruter ;

gérer leur budget ;

remplacer les joueurs blessés ;

développer leurs jeunes.

L'IA doit avoir différents profils.

Exemples :

Club formateur

Club dépensier

Club vendeur

Club prudent

Club ambitieux

29. Actualités

Créer un fil d'actualité dynamique.

Exemples :

Transfert

Madrid FC recrute Lucas Ferreira pour 32 M€.

Blessure

Thomas Martin sera absent environ trois semaines.

Performance

Un triplé de Ferreira permet à Marseille de prendre la tête.

Les informations doivent provenir des événements réellement enregistrés dans le jeu.

Une IA générative peut reformuler ces données pour produire des articles plus naturels, mais elle ne doit jamais inventer de résultats ou de transferts inexistants.

30. Dashboard principal

Créer un Dashboard moderne affichant :

prochain match ;

dernier résultat ;

classement ;

forme récente ;

condition de l'effectif ;

joueurs blessés ;

messages importants ;

finances ;

transferts ;

actualités.

L'utilisateur doit immédiatement comprendre la situation de son club.

31. Statistiques avancées

Créer des classements :

meilleurs buteurs ;

meilleurs passeurs ;

meilleures notes ;

clean sheets ;

xG ;

xA ;

tirs ;

interceptions ;

possession ;

cartons.

Conserver les statistiques saison par saison.

32. Records

Enregistrer automatiquement :

meilleur buteur historique ;

plus gros transfert ;

plus jeune buteur ;

plus grosse victoire ;

série de victoires ;

série sans défaite ;

record de points.

33. Multijoueur

Prévoir l'architecture pour que plusieurs utilisateurs puissent appartenir au même monde.

Un utilisateur contrôle un club.

Empêcher deux utilisateurs de contrôler simultanément le même club sauf fonctionnalité spécifique prévue ultérieurement.

Les interactions entre managers doivent principalement concerner :

transferts ;

prêts ;

compétitions ;

classements ;

confrontations.

34. Vitesse des saisons

Rendre la vitesse configurable.

Exemple recommandé pour le mode principal :

1 journée de championnat par jour réel.

Prévoir éventuellement des mondes :

Rapide

Normal

Long terme

Le moteur doit pouvoir simuler automatiquement les matchs des clubs dont le manager est absent.

35. Notifications

Créer des notifications pour :

offre reçue ;

offre acceptée ;

offre refusée ;

blessure ;

suspension ;

contrat bientôt terminé ;

joueur mécontent ;

prochain match ;

résultat ;

jeune prometteur détecté.

36. Base de données

Utiliser PostgreSQL/Supabase.

Créer une architecture relationnelle propre.

Prévoir au minimum des tables pour :

users

game_worlds

countries

competitions

seasons

clubs

stadiums

club_finances

players

player_attributes

player_contracts

player_injuries

player_development

staff

scouts

scouting_reports

tactics

lineups

matches

match_players

match_events

competition_standings

transfers

transfer_offers

loans

training

club_facilities

youth_academies

news

notifications

historical_records

Ajouter les relations, index, contraintes, clés étrangères et politiques RLS nécessaires.

37. Architecture du moteur

Séparer impérativement :

Interface

React / Next.js

Base de données

Supabase / PostgreSQL

Logique métier

Services TypeScript

Moteur de match

Module indépendant.

Exemple :

MatchEngine

avec :

initializeMatch()

calculateTeamStrength()

simulatePossession()

simulateAction()

createChance()

calculateXG()

simulateShot()

processGoal()

processFoul()

processInjury()

processSubstitution()

finishMatch()

Le moteur doit être testable indépendamment de l'interface.

38. Sécurité

Un utilisateur ne doit jamais pouvoir modifier directement :

argent ;

statistiques ;

résultats ;

caractéristiques ;

valeur des joueurs ;

transferts validés.

Toutes les opérations critiques doivent être validées côté serveur.

Utiliser Supabase RLS et des fonctions serveur pour les actions sensibles.

39. Interface

Créer une interface moderne inspirée des applications sportives professionnelles.

Navigation principale :

Accueil

Équipe

Tactiques

Entraînement

Transferts

Scouting

Compétitions

Finances

Club

Ajouter une barre supérieure avec :

nom du club ;

budget ;

date du jeu ;

notifications ;

prochain match.

L'interface doit fonctionner parfaitement sur ordinateur et mobile.

40. Direction artistique

Utiliser une interface sportive premium, moderne et relativement sombre.

Éviter de copier visuellement Soccer Manager ou Football Manager.

Créer notre propre identité graphique.

Utiliser :

cartes ;

graphiques ;

tableaux ;

terrain tactique ;

statistiques ;

badges ;

avatars générés.

41. MVP

Ne pas développer toutes les fonctionnalités simultanément.

Construire d'abord un MVP réellement jouable.

Phase 1

Créer :

authentification ;

monde ;

championnat ;

clubs ;

joueurs ;

effectifs ;

tactiques ;

compositions ;

calendrier ;

moteur de match V1 ;

résultats ;

classement ;

statistiques ;

transferts simples ;

dashboard.

À la fin de cette phase, je dois pouvoir :

créer un compte → choisir un club → gérer mon équipe → faire une composition → jouer une saison → effectuer des transferts → consulter le classement.

42. Phase 2

Ajouter ensuite :

scouting ;

entraînement avancé ;

progression ;

contrats ;

moral ;

blessures ;

académie ;

staff ;

infrastructures ;

finances avancées ;

négociations avancées.

43. Phase 3

Ajouter :

multijoueur massif ;

plusieurs pays ;

compétitions continentales ;

marché international ;

agents ;

médias ;

records historiques ;

événements dynamiques ;

IA avancée des clubs.

44. Exigence importante

Ne pas créer une simple démo avec des données statiques.

Chaque fonctionnalité doit utiliser les véritables données de la base.

Par exemple :

composition → moteur de match → événements → résultat → statistiques joueurs → classement → finances → historique

Toutes ces fonctionnalités doivent être connectées entre elles.

Privilégier une architecture propre, modulaire et évolutive plutôt que de coder rapidement des fonctionnalités difficiles à maintenir.

Commencer par analyser le projet, proposer l'architecture de la base de données et l'organisation du code, puis construire le MVP étape par étape sans tenter de générer l'intégralité du jeu en une seule fois.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://ultimate-club-sim.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/791ee6ed-2aba-4f1a-b387-c19bfe9f12cd).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
