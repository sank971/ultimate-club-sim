ALTER TABLE public.lineups
  ADD COLUMN captain_id uuid REFERENCES public.players(id) ON DELETE SET NULL;
