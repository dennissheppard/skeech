-- Fix RLS policies for user_preferences table
-- Since this app doesn't use Supabase auth, we need to disable RLS or create permissive policies

-- Option 1: Disable RLS entirely (simpler, appropriate for this app's auth model)
ALTER TABLE user_preferences DISABLE ROW LEVEL SECURITY;

-- Option 2: Alternative - Create permissive policies that allow all operations
-- (Uncomment if you prefer this approach instead)
-- DROP POLICY IF EXISTS "Users can view own preferences" ON user_preferences;
-- DROP POLICY IF EXISTS "Users can insert own preferences" ON user_preferences;
-- DROP POLICY IF EXISTS "Users can update own preferences" ON user_preferences;
--
-- CREATE POLICY "Allow all operations on user_preferences" ON user_preferences
--   FOR ALL USING (true) WITH CHECK (true);