ALTER TABLE public.clubs
  ADD COLUMN manager_reputation int NOT NULL DEFAULT 50
  CHECK (manager_reputation BETWEEN 0 AND 100);

CREATE TABLE public.press_interviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id uuid NOT NULL REFERENCES public.game_worlds(id) ON DELETE CASCADE,
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  phase text NOT NULL CHECK (phase IN ('pre_match', 'post_match')),
  choice text NOT NULL,
  prediction text CHECK (prediction IN ('victory', 'draw', 'defeat')),
  prediction_correct boolean,
  reputation_delta int NOT NULL DEFAULT 0,
  motivation_boost int NOT NULL DEFAULT 0 CHECK (motivation_boost BETWEEN 0 AND 5),
  boost_match_id uuid REFERENCES public.matches(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (club_id, match_id, phase)
);

CREATE INDEX idx_press_interviews_club_created
  ON public.press_interviews(club_id, created_at DESC);
CREATE INDEX idx_press_interviews_boost_match
  ON public.press_interviews(boost_match_id)
  WHERE boost_match_id IS NOT NULL;

GRANT SELECT ON public.press_interviews TO authenticated;
GRANT ALL ON public.press_interviews TO service_role;
ALTER TABLE public.press_interviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Managers read own press interviews"
  ON public.press_interviews
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.clubs
      WHERE clubs.id = press_interviews.club_id
        AND clubs.manager_id = auth.uid()
    )
  );

INSERT INTO public.press_interviews (world_id, club_id, match_id, phase, choice)
SELECT DISTINCT matches.world_id, clubs.id, matches.id, 'post_match', 'legacy'
FROM public.matches
JOIN public.clubs
  ON clubs.id IN (matches.home_club_id, matches.away_club_id)
WHERE matches.status = 'played'
  AND clubs.manager_id IS NOT NULL
ON CONFLICT (club_id, match_id, phase) DO NOTHING;
