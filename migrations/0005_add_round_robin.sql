-- Migration: Add round-robin metadata to tournaments
-- Timestamp: 2025-11-01

-- 1) Create ENUM type for tournament_type (bracket | round_robin)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'tournament_type') THEN
        CREATE TYPE public.tournament_type AS ENUM ('bracket', 'round_robin');
    END IF;
END$$;

-- 2) Extend tournaments table with type + round_robin_data
ALTER TABLE public.tournaments
    ADD COLUMN IF NOT EXISTS tournament_type public.tournament_type NOT NULL DEFAULT 'bracket',
    ADD COLUMN IF NOT EXISTS round_robin_data jsonb;

-- Comments for documentation
COMMENT ON COLUMN public.tournaments.tournament_type IS 'Tournament format: bracket (single elimination) or round_robin (everyone plays everyone)';
COMMENT ON COLUMN public.tournaments.round_robin_data IS 'Round-robin schedule, standings, tiebreakers, and metadata';

-- 3) Index for quick type filtering
CREATE INDEX IF NOT EXISTS idx_tournaments_type ON public.tournaments(tournament_type);

-- End of migration
