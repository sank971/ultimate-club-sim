ALTER TABLE public.players ADD COLUMN IF NOT EXISTS popularity integer NOT NULL DEFAULT 50;

UPDATE public.players
SET popularity = greatest(15, least(90, round(12 + overall * 0.7)));