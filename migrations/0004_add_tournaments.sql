-- Migration: Add tournaments and tournament_players tables; extend games with tournament fields
-- Timestamp: 2025-10-29

-- Notes:
-- - Uses public.users as the users table for FKs (adjust if your project uses auth.users instead).
-- - Idempotent: uses DO blocks to check constraint existence before adding.

-- 1) Create ENUM type for tournament status
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'tournament_status') THEN
        CREATE TYPE public.tournament_status AS ENUM ('registration', 'in_progress', 'completed');
    END IF;
END$$;

-- 2) Create tournaments table
CREATE TABLE IF NOT EXISTS public.tournaments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    join_code text NOT NULL,
    creator_id uuid NOT NULL,
    max_players integer NOT NULL CHECK (max_players > 0),
    status public.tournament_status NOT NULL DEFAULT 'registration',
    bracket_data jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    started_at timestamptz,
    completed_at timestamptz,
    CONSTRAINT tournaments_join_code_len CHECK (char_length(join_code) = 6)
);

-- Uniqueness and lookup optimization for join_code
CREATE UNIQUE INDEX IF NOT EXISTS uq_tournaments_join_code ON public.tournaments (join_code);

-- FK: tournament creator -> public.users(id)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_tournaments_creator'
    ) THEN
        ALTER TABLE public.tournaments
            ADD CONSTRAINT fk_tournaments_creator
            FOREIGN KEY (creator_id) REFERENCES public.users(id) ON DELETE RESTRICT;
    END IF;
END$$;

-- 3) Create tournament_players table
CREATE TABLE IF NOT EXISTS public.tournament_players (
    tournament_id uuid NOT NULL,
    user_id uuid NOT NULL,
    seed integer,
    placement integer,
    stats jsonb,
    joined_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tournament_id, user_id),
    CONSTRAINT uq_tournament_seed UNIQUE (tournament_id, seed)
);

-- FKs for tournament_players
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_tp_tournament'
    ) THEN
        ALTER TABLE public.tournament_players
            ADD CONSTRAINT fk_tp_tournament
            FOREIGN KEY (tournament_id) REFERENCES public.tournaments(id) ON DELETE CASCADE;
    END IF;
END$$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_tp_user'
    ) THEN
        ALTER TABLE public.tournament_players
            ADD CONSTRAINT fk_tp_user
            FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
    END IF;
END$$;

-- Helpful indexes
CREATE INDEX IF NOT EXISTS idx_tp_user ON public.tournament_players(user_id);

-- 4) Extend games table with tournament fields
ALTER TABLE public.games
    ADD COLUMN IF NOT EXISTS tournament_id uuid,
    ADD COLUMN IF NOT EXISTS tournament_round integer,
    ADD COLUMN IF NOT EXISTS tournament_match integer;

-- FK on games.tournament_id -> tournaments(id)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_games_tournament'
    ) THEN
        ALTER TABLE public.games
            ADD CONSTRAINT fk_games_tournament
            FOREIGN KEY (tournament_id) REFERENCES public.tournaments(id) ON DELETE SET NULL;
    END IF;
END$$;

-- Optional: indexes to speed lookups by tournament context
CREATE INDEX IF NOT EXISTS idx_games_tournament_id ON public.games(tournament_id);
CREATE INDEX IF NOT EXISTS idx_games_tournament_round_match ON public.games(tournament_id, tournament_round, tournament_match);

-- Comments for documentation
COMMENT ON TABLE public.tournaments IS 'Tournaments configuration and lifecycle';
COMMENT ON COLUMN public.tournaments.join_code IS '6-character alphanumeric join code';
COMMENT ON COLUMN public.tournaments.bracket_data IS 'Bracket tree, current round, and match results';

COMMENT ON TABLE public.tournament_players IS 'Players participating in tournaments including seeding and results';
COMMENT ON COLUMN public.tournament_players.stats IS 'JSONB stats: games_played, ppr, total_points, apollo13s';

COMMENT ON COLUMN public.games.tournament_id IS 'Nullable reference to tournaments.id when the game is part of a tournament';
COMMENT ON COLUMN public.games.tournament_round IS 'Nullable round number within the tournament (1=first round)';
COMMENT ON COLUMN public.games.tournament_match IS 'Nullable match position within the round';

-- End of migration

