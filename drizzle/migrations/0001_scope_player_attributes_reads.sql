DROP POLICY IF EXISTS "Attributes readable" ON public.player_attributes;
CREATE POLICY "Attributes readable in own world" ON public.player_attributes
FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.players p WHERE p.id = player_attributes.player_id AND p.world_id IN (SELECT public.my_world_ids())));