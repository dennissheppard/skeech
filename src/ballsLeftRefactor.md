# BallsLeft Management Refactor Suggestions

## Current Issues

Based on the bug analysis, the main issues with `ballsLeft` management are:

1. **Too Many Places Setting ballsLeft**: Found 17+ locations where `ballsLeft` is assigned
2. **Race Conditions**: Sync vs reset timing issues between active/passive players
3. **Order Dependencies**: Roll results sent before phase setup completes
4. **Scattered Logic**: No central authority for ball count management

## Root Cause of Current Bug

**Sequence that caused the bug**:
1. Player scores 21 with `ballsLeft = 2`
2. `phase = 'retribution'` is set
3. `sendRollResult()` called with old `ballsLeft = 2` ❌
4. `startRetributionPhase()` called, sets `ballsLeft = 4`
5. Passive player receives roll result with `ballsLeft = 2` and overwrites their correct value

**Fix Applied**: Reordered to call phase setup BEFORE sending roll results.

## Architectural Improvement Options

### Option 1: Ball State Manager (Recommended)

Create a centralized `BallManager` class:

```typescript
class BallManager {
  private ballsPerTurn = 4;
  private ballsRemaining = 4;
  private isValidated = true;

  // Public API
  getCurrentCount(): number { return this.ballsRemaining; }

  startNewTurn(context: string): void {
    this.ballsRemaining = this.ballsPerTurn;
    BallsLeftValidator.validateTurnStart(this.ballsRemaining, context);
  }

  throwBall(): boolean {
    if (this.ballsRemaining <= 0) return false;
    this.ballsRemaining--;
    return true;
  }

  // Sync from network (with validation)
  syncFromNetwork(networkBallsLeft: number, context: string): void {
    // Only sync if we're not in control
    if (this.shouldAcceptNetworkSync(context)) {
      this.ballsRemaining = networkBallsLeft;
      this.validate(context);
    }
  }

  private shouldAcceptNetworkSync(context: string): boolean {
    // Don't sync during our own turn transitions
    return !context.includes('turnStart') && !context.includes('retributionStart');
  }

  private validate(context: string): void {
    const expected = getExpectedBallsLeft(context);
    BallsLeftValidator.validate({
      current: this.ballsRemaining,
      expected,
      context
    });
  }
}
```

### Option 2: Pure Functions Approach

Replace scattered assignments with pure functions:

```typescript
// Pure functions for ballsLeft calculations
export const BallsLeftCalculator = {
  forNewTurn: () => 4,
  forNewGame: () => 4,
  forRetribution: () => 4,
  forSuddenDeath: () => 4,
  afterThrow: (current: number) => Math.max(0, current - 1),

  // Network sync with validation
  syncWithValidation: (
    local: number,
    network: number,
    context: string,
    shouldSync: boolean
  ) => {
    if (!shouldSync) return local;

    const expected = getExpectedBallsLeft(context);
    if (network !== expected) {
      console.warn(`Network ballsLeft ${network} doesn't match expected ${expected} for ${context}`);
    }

    return network;
  }
};
```

### Option 3: State Machine Approach

Model ball count as part of game state machine:

```typescript
type BallState =
  | { type: 'TURN_START'; ballsLeft: 4 }
  | { type: 'BALL_THROWN'; ballsLeft: 1 | 2 | 3 }
  | { type: 'TURN_END'; ballsLeft: 0 }
  | { type: 'RETRIBUTION_START'; ballsLeft: 4 };

function ballStateReducer(state: BallState, action: BallAction): BallState {
  switch (action.type) {
    case 'START_TURN':
      return { type: 'TURN_START', ballsLeft: 4 };
    case 'THROW_BALL':
      return {
        type: state.ballsLeft === 1 ? 'TURN_END' : 'BALL_THROWN',
        ballsLeft: state.ballsLeft - 1
      };
    case 'START_RETRIBUTION':
      return { type: 'RETRIBUTION_START', ballsLeft: 4 };
  }
}
```

## Quick Wins (Minimal Changes)

1. **Add Validation**: Import `BallsLeftValidator` and add validation calls at key points
2. **Centralize Resets**: Create a single `resetBallsForNewTurn()` function
3. **Fix Send Order**: Ensure phase setup happens before `sendRollResult()` (✅ Already done)
4. **Smart Sync Logic**: Improve the passive player sync logic to avoid overwriting fresh resets

## Recommended Implementation Plan

1. **Phase 1** ✅: Fix immediate bug (reorder send timing)
2. **Phase 2**: Add validation to detect future issues
3. **Phase 3**: Refactor to centralized BallManager
4. **Phase 4**: Add comprehensive tests

## Testing Strategy

Add validation calls at these critical points:
- Game initialization
- Turn transitions
- Phase changes (retribution, sudden death)
- Network sync points
- After ball throws

This would catch similar bugs immediately during development.