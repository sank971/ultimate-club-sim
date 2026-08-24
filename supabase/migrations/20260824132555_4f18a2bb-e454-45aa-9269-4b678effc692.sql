-- Journal de progression des joueurs (gains d'attributs hebdomadaires)
CREATE TABLE public.player_progress (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  occurred_on date NOT NULL,
  attribute text NOT NULL,
  old_value integer NOT NULL,
  new_value integer NOT NULL,
  focus text NOT NULL DEFAULT 'balanced',
  created_at timestamp with time zone NOT NULL DEFAULT now()
);
CREATE INDEX idx_player_progress_player ON public.player_progress(player_id, occurred_on DESC);
GRANT SELECT ON public.player_progress TO authenticated;
GRANT ALL ON public.player_progress TO service_role;
ALTER TABLE public.player_progress ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Managers can view own players progress" ON public.player_progress
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.players p
    JOIN public.clubs c ON c.id = p.club_id
    WHERE p.id = player_progress.player_id AND c.manager_id = auth.uid()
  ));

-- Centre de formation : jeunes prospects par club
CREATE TABLE public.academy_prospects (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  world_id uuid NOT NULL REFERENCES public.game_worlds(id) ON DELETE CASCADE,
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  first_name text NOT NULL,
  last_name text NOT NULL,
  birth_date date NOT NULL,
  nationality text NOT NULL,
  primary_position text NOT NULL,
  overall integer NOT NULL,
  potential integer NOT NULL,
  status text NOT NULL DEFAULT 'available',
  promoted_player_id uuid REFERENCES public.players(id),
  promoted_on date,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);
CREATE INDEX idx_academy_prospects_club ON public.academy_prospects(club_id, status);
GRANT SELECT ON public.academy_prospects TO authenticated;
GRANT ALL ON public.academy_prospects TO service_role;
ALTER TABLE public.academy_prospects ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Managers can view own academy prospects" ON public.academy_prospects
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.clubs c
    WHERE c.id = academy_prospects.club_id AND c.manager_id = auth.uid()
  ));