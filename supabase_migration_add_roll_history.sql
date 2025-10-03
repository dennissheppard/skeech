-- Migration: Add roll_history column to users and games tables
-- This column tracks individual roll scores for accurate PPR calculation
-- Date: 2025-01-XX

-- Add roll_history column to users table
-- JSONB type allows flexible array storage and indexing
ALTER TABLE users
ADD COLUMN IF NOT EXISTS roll_history jsonb DEFAULT '[]'::jsonb;

-- Add roll history columns to games table (for game replay feature in future)
ALTER TABLE games
ADD COLUMN IF NOT EXISTS p1_roll_history jsonb DEFAULT '[]'::jsonb,
ADD COLUMN IF NOT EXISTS p2_roll_history jsonb DEFAULT '[]'::jsonb;

-- Create index for better query performance on roll_history
CREATE INDEX IF NOT EXISTS idx_users_roll_history ON users USING gin(roll_history);

-- Comment the columns for documentation
COMMENT ON COLUMN users.roll_history IS 'Array of individual roll scores [1, 3, 5, 0, ...] for accurate PPR calculation';
COMMENT ON COLUMN games.p1_roll_history IS 'Player 1 individual roll values for game replay';
COMMENT ON COLUMN games.p2_roll_history IS 'Player 2 individual roll values for game replay';

-- Migration complete
-- All existing users will have roll_history initialized to empty array []
-- Future multiplayer games will populate this field automatically
