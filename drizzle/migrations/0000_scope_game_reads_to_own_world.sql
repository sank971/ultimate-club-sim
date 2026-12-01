CREATE OR REPLACE FUNCTION public.my_world_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT world_id FROM public.clubs WHERE manager_id = auth.uid()
$$;
CREATE OR REPLACE FUNCTION public.my_club_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id FROM public.clubs WHERE manager_id = auth.uid()
$$;
REVOKE EXECUTE ON FUNCTION public.my_world_ids() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.my_club_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_world_ids() TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_club_ids() TO authenticated;

DROP POLICY IF EXISTS "Offers readable" ON public.transfer_offers;
CREATE POLICY "Offers readable" ON public.transfer_offers FOR SELECT TO authenticated
  USING (from_club_id IN (SELECT public.my_club_ids()) OR to_club_id IN (SELECT public.my_club_ids()));

DROP POLICY IF EXISTS "Transfers readable" ON public.transfers;
CREATE POLICY "Transfers readable" ON public.transfers FOR SELECT TO authenticated
  USING (world_id IN (SELECT public.my_world_ids()));

DROP POLICY IF EXISTS "Worlds readable by players" ON public.game_worlds;
CREATE POLICY "Worlds readable by players" ON public.game_worlds FOR SELECT TO authenticated
  USING (id IN (SELECT public.my_world_ids()));

DROP POLICY IF EXISTS "Finances readable" ON public.club_finances;
CREATE POLICY "Finances readable" ON public.club_finances FOR SELECT TO authenticated
  USING (club_id IN (SELECT public.my_club_ids()));

DROP POLICY IF EXISTS "Lineups readable" ON public.lineups;
CREATE POLICY "Lineups readable" ON public.lineups FOR SELECT TO authenticated
  USING (club_id IN (SELECT c.id FROM public.clubs c WHERE c.world_id IN (SELECT public.my_world_ids())));

DROP POLICY IF EXISTS "Tactics readable" ON public.tactics;
CREATE POLICY "Tactics readable" ON public.tactics FOR SELECT TO authenticated
  USING (club_id IN (SELECT c.id FROM public.clubs c WHERE c.world_id IN (SELECT public.my_world_ids())));

DROP POLICY IF EXISTS "Contracts readable" ON public.player_contracts;
CREATE POLICY "Contracts readable" ON public.player_contracts FOR SELECT TO authenticated
  USING (club_id IN (SELECT c.id FROM public.clubs c WHERE c.world_id IN (SELECT public.my_world_ids())));

DROP POLICY IF EXISTS "Injuries readable" ON public.player_injuries;
CREATE POLICY "Injuries readable" ON public.player_injuries FOR SELECT TO authenticated
  USING (player_id IN (SELECT p.id FROM public.players p WHERE p.world_id IN (SELECT public.my_world_ids())));

DROP POLICY IF EXISTS "Hidden attributes readable" ON public.player_hidden_attributes;
CREATE POLICY "Hidden attributes readable" ON public.player_hidden_attributes FOR SELECT TO authenticated
  USING (player_id IN (SELECT p.id FROM public.players p WHERE p.world_id IN (SELECT public.my_world_ids())));

DROP POLICY IF EXISTS "Profiles visible to players" ON public.profiles;
CREATE POLICY "Profiles visible to players" ON public.profiles FOR SELECT TO authenticated
  USING (id = auth.uid());