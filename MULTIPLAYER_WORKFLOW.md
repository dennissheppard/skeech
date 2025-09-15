# Multiplayer Development Workflow

## 🚨 CRITICAL: Always Run Tests Before Touching Multiplayer Code

### Before Making ANY Changes to Multiplayer Logic:
```bash
npm run test:multiplayer
```
**This must pass before you start working!**

### After Making Changes to Multiplayer Logic:
```bash
npm run test:multiplayer
```
**This must pass before committing!**

## Key Files That Affect Multiplayer:
- `src/index.tsx` - Main game logic, especially:
  - `onOpponentRollResult()` - State sync logic
  - `syncWithOpponentResult()` - Visual effects only
  - `nextBall()` - Turn transitions
  - `handleTurnTransition()` - Player switching

## Common Regressions We Keep Hitting:
1. **Ball reset not working** - Passive player's ball doesn't reset after opponent rolls
2. **Wrong ball count** - Player starts turn with 3 balls instead of 4
3. **Score sync issues** - Opponent's scores get mixed up with your own
4. **Turn notifications** - Player doesn't get notified when it's their turn
5. **Duplicate state processing** - Same roll processed multiple times

## Debugging Checklist:
When multiplayer breaks, check these in order:

### 1. Ball Reset Issues
- [ ] Is `resetBall()` called after every opponent roll?
- [ ] Is `resetBall()` called only once per roll (not duplicated)?

### 2. State Sync Issues  
- [ ] Is state synced in `onOpponentRollResult` for every roll?
- [ ] Is `syncWithOpponentResult` only handling visual effects?
- [ ] Are scores copied correctly: `[rollResult.gameState.scores[0], rollResult.gameState.scores[1]]`?

### 3. Turn Transition Issues
- [ ] Is `currentPlayer` updated correctly?
- [ ] Is `isMyTurn` calculated correctly: `(isHost && currentPlayer === 1) || (!isHost && currentPlayer === 0)`?
- [ ] Is turn detection using the right condition: `rollResult.gameState.ballsLeft === this.ballsPerTurn && this.isMyTurn`?

### 4. Ball Count Issues
- [ ] Is `ballsLeft` synced from authoritative result?
- [ ] After turn transition, is `ballsLeft` reset to `this.ballsPerTurn` (4)?

## Testing Strategy:
1. **Unit Tests** - `npm run test:multiplayer` covers the core logic
2. **Manual Testing** - Test these scenarios:
   - Guest rolls 1 ball → Host should see score update and ball reset
   - Guest finishes 4 balls → Host should get turn notification
   - Host rolls during their turn → Guest should see updates
   - Host finishes 4 balls → Guest should start round 2

## Code Review Checklist:
Before merging multiplayer changes, verify:
- [ ] All regression tests pass
- [ ] No duplicate state sync logic
- [ ] Ball reset happens after every roll
- [ ] Turn transitions work in both directions
- [ ] Scores stay separate between players

## Emergency Recovery:
If you break multiplayer and can't fix it quickly:
1. Revert to last working commit
2. Re-apply changes incrementally
3. Run tests after each small change
4. Identify exactly which change broke it

## Future Improvements:
- Add integration tests that simulate actual multiplayer games
- Add automated pre-commit hooks
- Consider state machine for turn logic to make it more predictable