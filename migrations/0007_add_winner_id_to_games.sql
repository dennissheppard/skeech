-- Migration: Add winner_id to games table as single source of truth for winners
-- Timestamp: 2025-01-27

-- Instructions:
-- 1. Navigate to the SQL Editor in your Supabase project dashboard.
-- 2. Paste the entire content of this script into the editor.
-- 3. Click "RUN" to apply the changes.

-- Add winner_id column to games table
-- This is the canonical way to determine who won a game (completed or forfeited)
-- Replaces the need to parse scores and sudden death state
ALTER TABLE public.games
ADD COLUMN winner_id uuid REFERENCES public.users(id);

-- Add comment to explain the field
COMMENT ON COLUMN public.games.winner_id IS 'User ID of the winner. Set for all completed and forfeited games. Single source of truth for determining winners.';

-- Add check constraint to ensure winner_id is set for finished games
-- (Can't enforce NOT NULL because active games don't have winners yet)
-- ALTER TABLE public.games
-- ADD CONSTRAINT games_winner_required_when_finished
-- CHECK (
--   (status = 'active' AND winner_id IS NULL) OR
--   (status IN ('completed', 'forfeited') AND winner_id IS NOT NULL)
-- );

-- Create index on winner_id for fast leaderboard queries
CREATE INDEX idx_games_winner_id ON public.games(winner_id)
WHERE status IN ('completed', 'forfeited');

-- Create composite index for efficient W-L queries
CREATE INDEX idx_games_status_winner ON public.games(status, winner_id)
WHERE status IN ('completed', 'forfeited') AND is_solo_game = false;
