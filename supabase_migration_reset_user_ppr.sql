-- Migration: Reset all user avgPPR to 0
-- Reason: PPR is now calculated from games table roll histories,
--         not from user table. This clears old incorrect values.

UPDATE users
SET avg_ppr = 0;
