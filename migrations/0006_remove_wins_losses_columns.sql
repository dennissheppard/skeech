-- Migration: Remove wins and losses columns from users table
-- These stats will now be calculated on-the-fly from the games table
-- to avoid sync issues and provide flexibility for different game type filters

-- Drop the wins and losses columns
ALTER TABLE users DROP COLUMN IF EXISTS wins;
ALTER TABLE users DROP COLUMN IF EXISTS losses;
ALTER TABLE users DROP COLUMN IF EXISTS games_played;

-- Note: We keep other aggregated stats like points_total, rolls_total, etc.
-- because those are used for PPR calculation and other metrics that are consistent
-- across all game types. W-L varies by game type (multiplayer vs tournament),
-- so it's better calculated on demand.
