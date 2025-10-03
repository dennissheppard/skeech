# Stats System Refactor - Game-Level Roll Tracking

## Overview
This refactor moves roll history tracking from the **users table** to the **games table**. This enables per-game roll tracking, game resume, future roll log widgets, and accurate PPR calculation.

## Database Migrations

### Step 1: Rollback Previous Migration (if already applied)
If you already ran the user roll_history migration, run this first:

```sql
-- File: supabase_migration_rollback_user_roll_history.sql
ALTER TABLE users DROP COLUMN IF EXISTS roll_history;
DROP INDEX IF EXISTS idx_users_roll_history;
```

### Step 2: Apply New Games Table Migration
```sql
-- File: supabase_migration_add_game_roll_history.sql
ALTER TABLE games
ADD COLUMN IF NOT EXISTS p1_roll_history jsonb DEFAULT '[]'::jsonb,
ADD COLUMN IF NOT EXISTS p2_roll_history jsonb DEFAULT '[]'::jsonb;
```

## Architecture

### Data Flow

#### During Gameplay:
```
Roll ball → Score 5 points
  ↓
Add to player.current_game_rolls: [5]
  ↓
recalcAverages(player) → Update live PPR
  ↓
Display updated stats to both players
```

#### After Game Completion:
```
Game ends → finishGameSave()
  ↓
Save to games table:
  p1_roll_history: [1, 3, 5, 0, ...]
  p2_roll_history: [5, 3, 1, 0, ...]
  ↓
Clear player.current_game_rolls = []
```

#### Loading Stats:
```
Query all completed games for user
  ↓
Aggregate p1_roll_history + p2_roll_history
  ↓
Calculate PPR = sum(rolls) / count(rolls)
```

### Schema

**IUser:**
```typescript
{
  current_game_rolls: number[] // Temporary, not saved to DB
  avgPPR: number                // Calculated from game histories
}
```

**IGame:**
```typescript
{
  p1_roll_history: number[]  // Saved to DB
  p2_roll_history: number[]  // Saved to DB
}
```

## Benefits

### ✅ Game-Specific Tracking
- Each game has its own complete roll log
- Can view roll-by-roll history of any completed game
- Supports game replay feature (V2)

### ✅ Multiple Active Games
- User can have multiple games in progress
- Each tracks separately in `current_game_rolls`
- No data mixing or confusion

### ✅ Game Resume Support
When loading an active game:
```typescript
// Load game
const game = await repo.getGame(gameId);

// Rehydrate roll history
player1.current_game_rolls = game.p1_roll_history || [];
player2.current_game_rolls = game.p2_roll_history || [];

// Live stats work immediately
recalcAverages(player1);
```

### ✅ Accurate PPR Calculation
```typescript
// Get user's roll history across all completed games
const games = await getCompletedGames(userId);
const allRolls = games.flatMap(g => {
  if (g.p1_user_id === userId) return g.p1_roll_history;
  if (g.p2_user_id === userId) return g.p2_roll_history;
});

const avgPPR = sum(allRolls) / allRolls.length;
```

### ✅ Future: Roll Log Widget (V2)
```typescript
// Display in sidebar during game
player.current_game_rolls = [0, 3, 1, 5, 5, 0, 0, 0, 3, 3, 1]

// Format as:
R1: 0, 3, 1, 5
R2: 5, 0, 0, 0
R3: 3, 3, 1
```

## Key Code Changes

### 1. finishGameSave() - Save roll histories to game
```typescript
const finalState: Partial<IGame> = {
  // ... other fields
  p1_roll_history: this.player1?.current_game_rolls || [],
  p2_roll_history: this.player2?.current_game_rolls || [],
};
```

### 2. statsManager.tsx - Live PPR from current game
```typescript
// During game: calculate from current_game_rolls
const currentGameRolls = u.current_game_rolls || [];
if (currentGameRolls.length > 0) {
  u.avgPPR = sum(currentGameRolls) / currentGameRolls.length;
}
// Otherwise preserve existing avgPPR from DB
```

### 3. TODO: Load stats from game table
You'll need to add a function to calculate PPR from completed games:
```typescript
async function calculateUserPPR(userId: string): Promise<number> {
  const games = await repo.listCompletedGamesByUser(userId);
  const allRolls: number[] = [];

  games.forEach(g => {
    if (g.p1_user_id === userId && g.p1_roll_history) {
      allRolls.push(...g.p1_roll_history);
    }
    if (g.p2_user_id === userId && g.p2_roll_history) {
      allRolls.push(...g.p2_roll_history);
    }
  });

  return allRolls.length > 0
    ? allRolls.reduce((a, b) => a + b) / allRolls.length
    : 0;
}
```

## Testing Checklist

- [ ] Run both migrations in Supabase
- [ ] Start new multiplayer game
- [ ] Verify current_game_rolls updates live during game
- [ ] Complete game
- [ ] Verify p1_roll_history and p2_roll_history saved to games table
- [ ] Verify stats are accurate (PPR based on actual rolls)
- [ ] Start another game with same user
- [ ] Verify multiple games don't interfere with each other
- [ ] Test game resume (if applicable)

## Notes

- Solo and AI games: Still tracked, but don't count toward stats
- Only multiplayer games: Count toward wins/losses/stats
- Live updates: Work for both players during game
- Database: JSONB arrays are efficient and indexable
- Future-proof: Supports game replay and roll log widgets
