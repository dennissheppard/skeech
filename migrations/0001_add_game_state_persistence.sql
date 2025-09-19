-- Migration: Add game state persistence features to the 'games' table.
-- Timestamp: 2025-09-16

-- Instructions:
-- 1. Navigate to the SQL Editor in your Supabase project dashboard.
-- 2. Paste the entire content of this script into the editor.
-- 3. Click "RUN" to apply the changes.

-- 1. Create an ENUM type for game status to ensure data integrity.
CREATE TYPE public.game_status AS ENUM ('active', 'completed', 'forfeited');

-- 2. Alter the 'games' table to add columns for state persistence and tracking.
ALTER TABLE public.games
ADD COLUMN status public.game_status NOT NULL DEFAULT 'active',
ADD COLUMN game_state_json jsonb,
ADD COLUMN last_active_player uuid,
ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

-- 3. Add a foreign key constraint to link 'last_active_player' to the 'users' table.
-- This assumes the standard Supabase 'auth.users' table. If your user table is different, please adjust.
ALTER TABLE public.games
ADD CONSTRAINT fk_last_active_player
FOREIGN KEY (last_active_player)
REFERENCES auth.users(id) ON DELETE SET NULL;

-- 4. Create a trigger function to automatically update the 'updated_at' timestamp on any row modification.
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 5. Apply the trigger to the 'games' table.
-- This trigger will fire before any UPDATE operation on the 'games' table.
CREATE TRIGGER on_games_update
BEFORE UPDATE ON public.games
FOR EACH ROW
EXECUTE PROCEDURE public.handle_updated_at();

-- End of migration.
