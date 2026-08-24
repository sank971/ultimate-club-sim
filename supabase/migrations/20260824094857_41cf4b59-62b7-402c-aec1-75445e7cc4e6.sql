CREATE TABLE public.profiles (
  id uuid PRIMARY KEY,
  display_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Profiles visible to players" ON public.profiles FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users insert own profile" ON public.profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);
CREATE POLICY "Users update own profile" ON public.profiles FOR UPDATE TO authenticated USING (auth.uid() = id);

CREATE TABLE public.game_worlds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text UNIQUE NOT NULL,
  status text NOT NULL DEFAULT 'active',
  game_date date NOT NULL,
  season_number int NOT NULL DEFAULT 1,
  speed text NOT NULL DEFAULT 'normal',
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.game_worlds TO authenticated;
GRANT ALL ON public.game_worlds TO service_role;
ALTER TABLE public.game_worlds ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Worlds readable by players" ON public.game_worlds FOR SELECT TO authenticated USING (true);

CREATE TABLE public.countries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id uuid NOT NULL REFERENCES public.game_worlds(id) ON DELETE CASCADE,
  name text NOT NULL,
  code text NOT NULL,
  coefficient int NOT NULL DEFAULT 50
);
GRANT SELECT ON public.countries TO authenticated;
GRANT ALL ON public.countries TO service_role;
ALTER TABLE public.countries ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Countries readable" ON public.countries FOR SELECT TO authenticated USING (true);

CREATE TABLE public.competitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id uuid NOT NULL REFERENCES public.game_worlds(id) ON DELETE CASCADE,
  country_id uuid REFERENCES public.countries(id) ON DELETE SET NULL,
  name text NOT NULL,
  short_name text NOT NULL,
  type text NOT NULL DEFAULT 'league',
  level int NOT NULL DEFAULT 1
);
GRANT SELECT ON public.competitions TO authenticated;
GRANT ALL ON public.competitions TO service_role;
ALTER TABLE public.competitions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Competitions readable" ON public.competitions FOR SELECT TO authenticated USING (true);

CREATE TABLE public.seasons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id uuid NOT NULL REFERENCES public.game_worlds(id) ON DELETE CASCADE,
  competition_id uuid NOT NULL REFERENCES public.competitions(id) ON DELETE CASCADE,
  label text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  current_matchday int NOT NULL DEFAULT 1,
  started_on date,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.seasons TO authenticated;
GRANT ALL ON public.seasons TO service_role;
ALTER TABLE public.seasons ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Seasons readable" ON public.seasons FOR SELECT TO authenticated USING (true);

CREATE TABLE public.clubs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id uuid NOT NULL REFERENCES public.game_worlds(id) ON DELETE CASCADE,
  competition_id uuid NOT NULL REFERENCES public.competitions(id) ON DELETE CASCADE,
  name text NOT NULL,
  short_name text NOT NULL,
  slug text NOT NULL,
  primary_color text NOT NULL DEFAULT '#ff3e3e',
  secondary_color text NOT NULL DEFAULT '#0d0f1a',
  reputation int NOT NULL DEFAULT 50,
  balance bigint NOT NULL DEFAULT 10000000,
  transfer_budget bigint NOT NULL DEFAULT 5000000,
  wage_budget bigint NOT NULL DEFAULT 500000,
  supporters int NOT NULL DEFAULT 10000,
  board_objective text NOT NULL DEFAULT 'midtable',
  ai_profile text NOT NULL DEFAULT 'balanced',
  manager_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (world_id, slug)
);
CREATE INDEX idx_clubs_world ON public.clubs(world_id);
CREATE INDEX idx_clubs_manager ON public.clubs(manager_id);
GRANT SELECT ON public.clubs TO authenticated;
GRANT ALL ON public.clubs TO service_role;
ALTER TABLE public.clubs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Clubs readable" ON public.clubs FOR SELECT TO authenticated USING (true);

CREATE TABLE public.stadiums (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  club_id uuid NOT NULL UNIQUE REFERENCES public.clubs(id) ON DELETE CASCADE,
  name text NOT NULL,
  capacity int NOT NULL DEFAULT 20000,
  quality int NOT NULL DEFAULT 50,
  ticket_price numeric NOT NULL DEFAULT 25
);
GRANT SELECT ON public.stadiums TO authenticated;
GRANT ALL ON public.stadiums TO service_role;
ALTER TABLE public.stadiums ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Stadiums readable" ON public.stadiums FOR SELECT TO authenticated USING (true);

CREATE TABLE public.club_finances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  season_id uuid REFERENCES public.seasons(id) ON DELETE SET NULL,
  category text NOT NULL,
  amount bigint NOT NULL,
  description text,
  occurred_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_club_finances_club ON public.club_finances(club_id);
GRANT SELECT ON public.club_finances TO authenticated;
GRANT ALL ON public.club_finances TO service_role;
ALTER TABLE public.club_finances ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Finances readable" ON public.club_finances FOR SELECT TO authenticated USING (true);

CREATE TABLE public.players (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id uuid NOT NULL REFERENCES public.game_worlds(id) ON DELETE CASCADE,
  club_id uuid REFERENCES public.clubs(id) ON DELETE SET NULL,
  first_name text NOT NULL,
  last_name text NOT NULL,
  birth_date date NOT NULL,
  nationality text NOT NULL DEFAULT 'France',
  height_cm int NOT NULL DEFAULT 180,
  weight_kg int NOT NULL DEFAULT 75,
  preferred_foot text NOT NULL DEFAULT 'right',
  primary_position text NOT NULL,
  secondary_positions text[] NOT NULL DEFAULT '{}',
  overall int NOT NULL DEFAULT 60,
  morale int NOT NULL DEFAULT 75,
  condition int NOT NULL DEFAULT 100,
  fatigue int NOT NULL DEFAULT 0,
  form int NOT NULL DEFAULT 50,
  market_value bigint NOT NULL DEFAULT 500000,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_players_club ON public.players(club_id);
CREATE INDEX idx_players_world ON public.players(world_id);
GRANT SELECT ON public.players TO authenticated;
GRANT ALL ON public.players TO service_role;
ALTER TABLE public.players ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Players readable" ON public.players FOR SELECT TO authenticated USING (true);

CREATE TABLE public.player_attributes (
  player_id uuid PRIMARY KEY REFERENCES public.players(id) ON DELETE CASCADE,
  finishing int NOT NULL DEFAULT 50,
  passing int NOT NULL DEFAULT 50,
  first_touch int NOT NULL DEFAULT 50,
  dribbling int NOT NULL DEFAULT 50,
  crossing int NOT NULL DEFAULT 50,
  free_kicks int NOT NULL DEFAULT 40,
  penalties int NOT NULL DEFAULT 40,
  tackling int NOT NULL DEFAULT 50,
  technique int NOT NULL DEFAULT 50,
  pace int NOT NULL DEFAULT 50,
  acceleration int NOT NULL DEFAULT 50,
  stamina int NOT NULL DEFAULT 50,
  strength int NOT NULL DEFAULT 50,
  jumping int NOT NULL DEFAULT 50,
  agility int NOT NULL DEFAULT 50,
  vision int NOT NULL DEFAULT 50,
  positioning int NOT NULL DEFAULT 50,
  anticipation int NOT NULL DEFAULT 50,
  composure int NOT NULL DEFAULT 50,
  aggression int NOT NULL DEFAULT 50,
  decisions int NOT NULL DEFAULT 50,
  concentration int NOT NULL DEFAULT 50,
  leadership int NOT NULL DEFAULT 50,
  reflexes int NOT NULL DEFAULT 50,
  diving int NOT NULL DEFAULT 50,
  handling int NOT NULL DEFAULT 50,
  gk_positioning int NOT NULL DEFAULT 50,
  aerial_ability int NOT NULL DEFAULT 50,
  kicking int NOT NULL DEFAULT 50,
  one_on_ones int NOT NULL DEFAULT 50
);
GRANT SELECT ON public.player_attributes TO authenticated;
GRANT ALL ON public.player_attributes TO service_role;
ALTER TABLE public.player_attributes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Attributes readable" ON public.player_attributes FOR SELECT TO authenticated USING (true);

CREATE TABLE public.player_hidden_attributes (
  player_id uuid PRIMARY KEY REFERENCES public.players(id) ON DELETE CASCADE,
  potential int NOT NULL DEFAULT 70,
  professionalism int NOT NULL DEFAULT 50,
  ambition int NOT NULL DEFAULT 50,
  consistency int NOT NULL DEFAULT 50,
  big_matches int NOT NULL DEFAULT 50,
  loyalty int NOT NULL DEFAULT 50,
  injury_resistance int NOT NULL DEFAULT 50,
  adaptability int NOT NULL DEFAULT 50
);
GRANT SELECT ON public.player_hidden_attributes TO authenticated;
GRANT ALL ON public.player_hidden_attributes TO service_role;
ALTER TABLE public.player_hidden_attributes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Hidden attributes readable" ON public.player_hidden_attributes FOR SELECT TO authenticated USING (true);

CREATE TABLE public.player_contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  weekly_wage bigint NOT NULL DEFAULT 5000,
  start_date date NOT NULL,
  end_date date NOT NULL,
  squad_status text NOT NULL DEFAULT 'rotation',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_contracts_club ON public.player_contracts(club_id);
CREATE INDEX idx_contracts_player ON public.player_contracts(player_id);
GRANT SELECT ON public.player_contracts TO authenticated;
GRANT ALL ON public.player_contracts TO service_role;
ALTER TABLE public.player_contracts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Contracts readable" ON public.player_contracts FOR SELECT TO authenticated USING (true);

CREATE TABLE public.player_injuries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  type text NOT NULL,
  severity text NOT NULL DEFAULT 'minor',
  occurred_on date NOT NULL,
  return_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_injuries_player ON public.player_injuries(player_id);
GRANT SELECT ON public.player_injuries TO authenticated;
GRANT ALL ON public.player_injuries TO service_role;
ALTER TABLE public.player_injuries ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Injuries readable" ON public.player_injuries FOR SELECT TO authenticated USING (true);

CREATE TABLE public.tactics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  club_id uuid NOT NULL UNIQUE REFERENCES public.clubs(id) ON DELETE CASCADE,
  formation text NOT NULL DEFAULT '4-4-2',
  mentality text NOT NULL DEFAULT 'balanced',
  pressing text NOT NULL DEFAULT 'medium',
  tempo text NOT NULL DEFAULT 'normal',
  width text NOT NULL DEFAULT 'normal',
  defensive_line text NOT NULL DEFAULT 'medium',
  build_up text NOT NULL DEFAULT 'mixed',
  passing_style text NOT NULL DEFAULT 'mixed',
  counter_attack boolean NOT NULL DEFAULT false
);
GRANT SELECT ON public.tactics TO authenticated;
GRANT ALL ON public.tactics TO service_role;
ALTER TABLE public.tactics ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Tactics readable" ON public.tactics FOR SELECT TO authenticated USING (true);

CREATE TABLE public.lineups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  club_id uuid NOT NULL UNIQUE REFERENCES public.clubs(id) ON DELETE CASCADE,
  formation text NOT NULL DEFAULT '4-4-2',
  slots jsonb NOT NULL DEFAULT '[]',
  bench jsonb NOT NULL DEFAULT '[]',
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.lineups TO authenticated;
GRANT ALL ON public.lineups TO service_role;
ALTER TABLE public.lineups ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Lineups readable" ON public.lineups FOR SELECT TO authenticated USING (true);

CREATE TABLE public.matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id uuid NOT NULL REFERENCES public.game_worlds(id) ON DELETE CASCADE,
  season_id uuid NOT NULL REFERENCES public.seasons(id) ON DELETE CASCADE,
  competition_id uuid NOT NULL REFERENCES public.competitions(id) ON DELETE CASCADE,
  matchday int NOT NULL,
  scheduled_date date NOT NULL,
  home_club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  away_club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  home_score int,
  away_score int,
  home_xg numeric,
  away_xg numeric,
  possession_home int,
  status text NOT NULL DEFAULT 'scheduled',
  stats jsonb,
  played_at timestamptz
);
CREATE INDEX idx_matches_season ON public.matches(season_id, matchday);
CREATE INDEX idx_matches_world_date ON public.matches(world_id, scheduled_date);
CREATE INDEX idx_matches_home ON public.matches(home_club_id);
CREATE INDEX idx_matches_away ON public.matches(away_club_id);
GRANT SELECT ON public.matches TO authenticated;
GRANT ALL ON public.matches TO service_role;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Matches readable" ON public.matches FOR SELECT TO authenticated USING (true);

CREATE TABLE public.match_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  minute int NOT NULL,
  type text NOT NULL,
  club_id uuid REFERENCES public.clubs(id) ON DELETE SET NULL,
  player_id uuid REFERENCES public.players(id) ON DELETE SET NULL,
  secondary_player_id uuid REFERENCES public.players(id) ON DELETE SET NULL,
  detail text
);
CREATE INDEX idx_match_events_match ON public.match_events(match_id);
GRANT SELECT ON public.match_events TO authenticated;
GRANT ALL ON public.match_events TO service_role;
ALTER TABLE public.match_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Match events readable" ON public.match_events FOR SELECT TO authenticated USING (true);

CREATE TABLE public.match_players (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  position text NOT NULL,
  is_starter boolean NOT NULL DEFAULT true,
  rating numeric,
  goals int NOT NULL DEFAULT 0,
  assists int NOT NULL DEFAULT 0,
  shots int NOT NULL DEFAULT 0,
  shots_on_target int NOT NULL DEFAULT 0,
  key_passes int NOT NULL DEFAULT 0,
  tackles int NOT NULL DEFAULT 0,
  saves int NOT NULL DEFAULT 0,
  minutes int NOT NULL DEFAULT 0
);
CREATE INDEX idx_match_players_match ON public.match_players(match_id);
CREATE INDEX idx_match_players_player ON public.match_players(player_id);
GRANT SELECT ON public.match_players TO authenticated;
GRANT ALL ON public.match_players TO service_role;
ALTER TABLE public.match_players ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Match players readable" ON public.match_players FOR SELECT TO authenticated USING (true);

CREATE TABLE public.standings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  season_id uuid NOT NULL REFERENCES public.seasons(id) ON DELETE CASCADE,
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  played int NOT NULL DEFAULT 0,
  won int NOT NULL DEFAULT 0,
  drawn int NOT NULL DEFAULT 0,
  lost int NOT NULL DEFAULT 0,
  goals_for int NOT NULL DEFAULT 0,
  goals_against int NOT NULL DEFAULT 0,
  points int NOT NULL DEFAULT 0,
  UNIQUE (season_id, club_id)
);
CREATE INDEX idx_standings_season ON public.standings(season_id);
GRANT SELECT ON public.standings TO authenticated;
GRANT ALL ON public.standings TO service_role;
ALTER TABLE public.standings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Standings readable" ON public.standings FOR SELECT TO authenticated USING (true);

CREATE TABLE public.transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id uuid NOT NULL REFERENCES public.game_worlds(id) ON DELETE CASCADE,
  season_id uuid REFERENCES public.seasons(id) ON DELETE SET NULL,
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  from_club_id uuid REFERENCES public.clubs(id) ON DELETE SET NULL,
  to_club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  fee bigint NOT NULL DEFAULT 0,
  occurred_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_transfers_world ON public.transfers(world_id);
GRANT SELECT ON public.transfers TO authenticated;
GRANT ALL ON public.transfers TO service_role;
ALTER TABLE public.transfers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Transfers readable" ON public.transfers FOR SELECT TO authenticated USING (true);

CREATE TABLE public.transfer_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id uuid NOT NULL REFERENCES public.game_worlds(id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  from_club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  to_club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  amount bigint NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  counter_amount bigint,
  responded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_offers_player ON public.transfer_offers(player_id);
CREATE INDEX idx_offers_from ON public.transfer_offers(from_club_id);
GRANT SELECT ON public.transfer_offers TO authenticated;
GRANT ALL ON public.transfer_offers TO service_role;
ALTER TABLE public.transfer_offers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Offers readable" ON public.transfer_offers FOR SELECT TO authenticated USING (true);

CREATE TABLE public.news (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id uuid NOT NULL REFERENCES public.game_worlds(id) ON DELETE CASCADE,
  season_id uuid REFERENCES public.seasons(id) ON DELETE SET NULL,
  type text NOT NULL,
  title text NOT NULL,
  body text,
  data jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_news_world ON public.news(world_id, created_at DESC);
GRANT SELECT ON public.news TO authenticated;
GRANT ALL ON public.news TO service_role;
ALTER TABLE public.news ENABLE ROW LEVEL SECURITY;
CREATE POLICY "News readable" ON public.news FOR SELECT TO authenticated USING (true);

CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  club_id uuid REFERENCES public.clubs(id) ON DELETE CASCADE,
  world_id uuid REFERENCES public.game_worlds(id) ON DELETE CASCADE,
  type text NOT NULL,
  title text NOT NULL,
  body text,
  read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_notifications_user ON public.notifications(user_id, read);
GRANT SELECT, UPDATE ON public.notifications TO authenticated;
GRANT ALL ON public.notifications TO service_role;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read own notifications" ON public.notifications FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users update own notifications" ON public.notifications FOR UPDATE TO authenticated USING (auth.uid() = user_id);