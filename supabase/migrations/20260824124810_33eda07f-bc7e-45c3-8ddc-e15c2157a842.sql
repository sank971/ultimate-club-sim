CREATE TABLE public.season_awards (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  world_id UUID NOT NULL REFERENCES public.game_worlds(id),
  season_id UUID NOT NULL REFERENCES public.seasons(id),
  category TEXT NOT NULL,
  player_id UUID NOT NULL REFERENCES public.players(id),
  club_id UUID NOT NULL REFERENCES public.clubs(id),
  stat_value INTEGER NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);
GRANT SELECT ON public.season_awards TO authenticated;
GRANT ALL ON public.season_awards TO service_role;
ALTER TABLE public.season_awards ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Les managers voient les recompenses de leur monde" ON public.season_awards FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.clubs c WHERE c.world_id = season_awards.world_id AND c.manager_id = auth.uid()));

CREATE TABLE public.season_groups (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  season_id UUID NOT NULL REFERENCES public.seasons(id),
  club_id UUID NOT NULL REFERENCES public.clubs(id),
  group_label TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE (season_id, club_id)
);
GRANT SELECT ON public.season_groups TO authenticated;
GRANT ALL ON public.season_groups TO service_role;
ALTER TABLE public.season_groups ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Les managers voient les groupes de leur monde" ON public.season_groups FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.seasons s JOIN public.clubs c ON c.world_id = s.world_id WHERE s.id = season_groups.season_id AND c.manager_id = auth.uid()));