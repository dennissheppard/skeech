-- Migration: Add roll history columns to games table
-- This tracks individual roll scores per player for each game
-- Enables: accurate PPR calculation, game replay, roll-by-roll history
-- Date: 2025-01-XX

-- Add roll history columns to games table
-- Each column stores an array of roll scores for that player in this specific game
ALTER TABLE games
ADD COLUMN IF NOT EXISTS p1_roll_history jsonb DEFAULT '[]'::jsonb,
ADD COLUMN IF NOT EXISTS p2_roll_history jsonb DEFAULT '[]'::jsonb;

-- Create indexes for better query performance
CREATE INDEX IF NOT EXISTS idx_games_p1_roll_history ON games USING gin(p1_roll_history);
CREATE INDEX IF NOT EXISTS idx_games_p2_roll_history ON games USING gin(p2_roll_history);

-- Comment the columns for documentation
COMMENT ON COLUMN games.p1_roll_history IS 'Player 1 roll scores [1, 3, 5, 0, ...] for this game - enables game replay and PPR calculation';
COMMENT ON COLUMN games.p2_roll_history IS 'Player 2 roll scores [1, 3, 5, 0, ...] for this game - enables game replay and PPR calculation';

-- Migration complete
-- Roll histories are now tracked per-game, not per-user
-- Benefits:
-- 1. Can resume games with full roll history
-- 2. Can replay any completed game roll-by-roll
-- 3. Can calculate accurate PPR by querying all completed games
-- 4. Supports multiple active games per user simultaneously
