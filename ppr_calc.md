# PPR Calculation Optimization

## Problem
Previously, PPR (Points Per Roll) was recalculated after **every single roll** by:
1. Fetching ALL games for the player from the database
2. Extracting all roll histories from those games
3. Calculating average
4. Updating the `users.avg_ppr` column

This resulted in excessive database queries (fetching entire game objects) on every roll, creating significant overhead.

## Solution

### Game Start (One-Time Cost)
- Created `getUserRollHistories()` method that efficiently fetches **only roll history arrays** (not full game objects)
- Query: `SELECT p1_roll_history, p2_roll_history FROM games WHERE ...`
- Store complete roll histories in memory: `player1CompleteRollHistory`, `player2CompleteRollHistory`

### During Gameplay (Per Roll)
- Append new roll to in-memory complete history
- Recalculate PPR from complete history (past games + current game)
- **No database fetches** - purely local calculation
- **Reconnection safety**: Re-fetch histories if missing (disconnect scenario)

### Game End
- PPR is already accurate from last roll calculation
- No redundant recalculation needed
- `users.avg_ppr` is updated with final value

### Database Update Optimization
- Combined `game_state_json` + `p1/p2_roll_history` into **single PATCH** per roll
- Reduced from 2 separate database calls to 1

## Results
**Before**: 5+ DB calls per roll (2 PATCHes + 3+ GETs)
**After**: 1 PATCH per roll

**Lobby Display**: Fixed bug where `users.avg_ppr` was used as fallback when player had no games (now correctly shows 0)

## Key Files
- `data.ts`: `getUserRollHistories()`, `calculateUserPPR()`
- `index.tsx`: `matchStart()` (fetch histories), `updatePersistentPPRAfterRoll()` (local calculation)
- `LobbyManager.ts`: Fixed fallback to show 0 for players with no games
