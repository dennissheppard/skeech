-- Migration: Add profile_image_url to the users table
-- Timestamp: 2025-09-29

-- Instructions:
-- 1. Navigate to the SQL Editor in your Supabase project dashboard.
-- 2. Paste the entire content of this script into the editor.
-- 3. Click "RUN" to apply the changes.

-- 1. Add the profile_image_url column to the public.users table
ALTER TABLE public.users
ADD COLUMN profile_image_url TEXT;

-- End of migration.
