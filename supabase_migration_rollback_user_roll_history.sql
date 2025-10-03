-- ROLLBACK Migration: Remove roll_history column from users table
-- This rolls back the previous migration that added roll_history to users
-- Run this BEFORE applying the new games table migration
-- Date: 2025-01-XX

-- Remove roll_history column from users table
ALTER TABLE users
DROP COLUMN IF EXISTS roll_history;

-- Remove index
DROP INDEX IF EXISTS idx_users_roll_history;

-- Rollback complete
-- Users table is now back to original state
