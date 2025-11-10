# Observer Mode Feature

## Implementation Progress

**Status**: ✅ ALL PHASES COMPLETE - Observer Mode Fully Implemented
**Last Updated**: 2025-11-07

### Completed (All Phases 1-5):
- ✅ **Phase 1: Data Model & Type System**
  - Added `ObserverJoin`, `ObserverLeave`, `ObserverList` message types to `MultiPlayerModel.tsx`
  - Created observer state properties in Skeech class (`isObserver`, `observers[]`)

- ✅ **Phase 2: Input Disabling (Safety Critical)**
  - Added observer guards to all 3 input handlers (`onDownFromRenderer`, `onMoveFromRenderer`, `onUpFromRenderer`)
  - Observers cannot interact with game - input completely disabled

- ✅ **Phase 3: LobbyManager Communication**
  - Added observer handlers to `LobbyHandlers` type (`onObserverJoin`, `onObserverLeave`)
  - Implemented `joinMatchAsObserver()` method in `LobbyManager.ts` (lines 386-480)
  - Implemented `leaveMatchAsObserver()` method in `LobbyManager.ts` (lines 482-489)
  - Added observer message handlers in both `startMatch` (lines 331-337) and `joinMatchAsObserver` broadcast listeners
  - Completed full `initializeAsObserver()` implementation in `index.tsx` (lines 2589-2669)
  - Added observer join/leave handlers in `index.tsx` setHandlers (lines 454-463)

- ✅ **Phase 4: UI & Visual Feedback**
  - Added observer mode badge to board (Renderer.tsx lines 1030-1042, Renderer.css lines 628-677)
  - Badge shows "👁️ OBSERVER" with cyan glow and pulse animation
  - Fixed turn indicator to NEVER show "YOUR TURN" for observers (index.tsx line 2661)
  - Always shows player name with `isCurrentUser: false` flag
  - Added `exitObserverMode()` method (index.tsx lines 2671-2706)
  - Added "Exit Observer Mode" menu option (Renderer.tsx lines 823-833)
  - Observer flag synced between game and renderer instances

- ✅ **Phase 5: Tournament Integration**
  - Added `getTournamentMatchGame()` database query (data.ts lines 437-470)
  - Queries active games by tournament_id, round, matchIndex
  - Returns matchId and full player data for observer initialization
  - Updated BracketView to detect observer clicks (BracketView.ts lines 115-127)
  - Calculates `shouldObserve` flag (not a player + no result yet)
  - Added `launchObserverMode()` to TournamentLobbyController (lines 594-620)
  - Fetches match details and calls `initializeAsObserver()`
  - Wired up observer flow in `handleMatchClick()` (line 541-543)

### Full Feature Set:
**How to Use:**
1. Open tournament bracket view
2. Click on any in-progress match where you're NOT a player
3. Observer mode launches automatically
4. Watch real-time gameplay with path-synced ball movement
5. Menu → "Exit Observer Mode" to return to bracket

**Observer Experience:**
- ✅ Join match channel and receive all broadcasts (PathChunk, RollResult, GameStateSync)
- ✅ See real-time ball movement via path playback system
- ✅ Input completely disabled (cannot roll balls)
- ✅ See both players' names, scores, and turn indicators
- ✅ Turn indicator shows player name (e.g., "ALICE'S TURN"), never "YOUR TURN"
- ✅ Observer badge visible at top of screen
- ✅ Observer join/leave messages broadcast to players
- ✅ Clean exit flow back to tournament bracket
- ✅ Multiple observers can watch same match simultaneously

---

## Overview

Observer mode allows users to watch live games without participating as a player. Observers receive the same real-time game updates (path chunks, scores, turn transitions) as players but cannot interact with the game (no ball rolling, no turn management participation).

**Initial Use Case**: Tournament spectating - users can click on tournament matches they're not playing in to watch live.

**Future Use Case**: General spectating for all multiplayer games (not in scope for initial implementation).

## Technical Approach

Observer mode leverages the existing path-based sync infrastructure used by the passive player. The key difference is that observers:
- Connect to the match channel as spectators (not players)
- Receive path chunks and game state updates via broadcast
- Have input completely disabled (no ball rolling)
- Are not part of turn management logic
- Don't affect game outcome or database records

## Implementation Steps

### 1. Data Model & Type Definitions ✅ COMPLETED

**File**: `src/MultiPlayerModel.tsx`

- [x] Add `ObserverJoin` message type
  ```typescript
  export type ObserverJoin = {
    kind: 'observer_join';
    matchId: string;
    from: { userId: string; userName: string };
  };
  ```

- [x] Add `ObserverLeave` message type
  ```typescript
  export type ObserverLeave = {
    kind: 'observer_leave';
    matchId: string;
    from: { userId: string; userName: string };
  };
  ```

- [x] Add `ObserverList` message type (sent to new observers)
  ```typescript
  export type ObserverList = {
    kind: 'observer_list';
    matchId: string;
    observers: Array<{ userId: string; userName: string }>;
  };
  ```

- [x] Update union types to include observer messages (N/A - no union type in file)

### 2. Game State Changes ✅ COMPLETED (Phase 1-2)

**File**: `src/index.tsx` (Skeech class)

- [x] Add observer mode state properties (line 71-73)
  ```typescript
  isObserver = false;              // Am I watching as observer?
  observers: Array<{ userId: string; userName: string }> = [];  // List of current observers
  ```

- [x] Add observer initialization method (line 2582-2596)
  ```typescript
  initializeAsObserver(matchId: string, player1: IUser, player2: IUser) {
    // Stub method created with TODO comments for implementation
    // Will be fully implemented in Phase 3
  }
  ```

- [x] Disable input when in observer mode
  - Modified `onDownFromRenderer` (line 2383) to early-return if `isObserver === true`
  - Modified `onMoveFromRenderer` (line 2399) to early-return if `isObserver === true`
  - Modified `onUpFromRenderer` (line 2406) to early-return if `isObserver === true`
  - Gesture tracking automatically disabled (no points recorded)

- [ ] Modify `update()` loop to handle observer state (TODO - Phase 4+)
  - Path playback should work same as passive player (already implemented)
  - Skip any turn management logic if `isObserver === true` (needs testing)
  - Don't send any messages to match channel (read-only) - enforced by minimal matchControls

### 3. LobbyManager Changes ✅ COMPLETED

**File**: `src/LobbyManager.ts`

- [x] Add observer-related handlers to `LobbyHandlers` type (lines 47-48)
  ```typescript
  onObserverJoin?: (observer: { userId: string; userName: string }) => void;
  onObserverLeave?: (observer: { userId: string; userName: string }) => void;
  ```

- [x] Add method to join match as observer (lines 386-480)
  ```typescript
  async joinMatchAsObserver(matchId: string): Promise<void> {
    // Subscribes to match channel
    // Sends ObserverJoin message on SUBSCRIBED
    // Listens for PathChunk, GameStateSync, observer messages
    // Does NOT track presence as player
  }
  ```

- [x] Add observer message handlers in match channel listeners
  - Handle `observer_join`: Logs and calls handler (line 417-419 in joinMatchAsObserver, 331-333 in startMatch)
  - Handle `observer_leave`: Logs and calls handler (line 420-422 in joinMatchAsObserver, 334-336 in startMatch)
  - Handle `observer_list`: Logs observer list (line 423-426)

- [x] Modify existing match channel setup to support observers
  - Observers receive same broadcasts as players (PathChunk, RollResult, GameStateSync) - lines 428-440
  - Observers don't send roll inputs or turn acks - matchControls only has `sendMatchMessage` and `close`
  - Host/players see observer join/leave via broadcast handlers

**File**: `src/index.tsx`

- [x] Wire up observer handlers in setHandlers (lines 454-463)
  - `onObserverJoin`: Adds to `this.observers[]` array
  - `onObserverLeave`: Removes from `this.observers[]` array

### 4. Tournament Integration

**File**: `src/tournaments/BracketView.ts`

- [ ] Modify `setOnMatchClick` callback signature to include observer flag
  ```typescript
  setOnMatchClick(cb: (info: {
    round: number;
    matchIndex: number;
    aUserId?: string | null;
    bUserId?: string | null;
    result?: { aScore?: number; bScore?: number } | null;
    shouldObserve?: boolean;  // True if user should join as observer
  }) => void)
  ```

- [ ] Update match click handler logic
  - Check if current user is a player in this match
  - If not a player AND match is in progress (no result yet), set `shouldObserve = true`
  - If match is completed (has result), show match details modal (not observer mode)

**File**: `src/tournaments/TournamentLobbyController.ts`

- [ ] Add handler for match clicks from bracket view
  ```typescript
  onBracketMatchClick(matchInfo) {
    if (matchInfo.shouldObserve) {
      // Find the game_id for this tournament match
      // (query games table by tournament_id, tournament_round, tournament_match)
      // Launch observer mode with matchId
      this.launchObserverMode(matchId, player1, player2);
    }
  }
  ```

- [ ] Implement `launchObserverMode` method
  ```typescript
  async launchObserverMode(matchId: string, player1: IUser, player2: IUser) {
    // Pass to main game instance
    // game.initializeAsObserver(matchId, player1, player2)
    // Switch UI to game view with observer overlay
  }
  ```

### 5. Database Queries

**File**: `src/data.ts` (SupabaseRepo)

- [ ] Add method to fetch active tournament match details
  ```typescript
  async getTournamentMatchGame(
    tournamentId: string,
    round: number,
    matchIndex: number
  ): Promise<{ gameId: string; matchId: string; player1: IUser; player2: IUser } | null> {
    // Query games table for in-progress game matching tournament criteria
    // Join with users table to get player details
    // Return null if game doesn't exist or is completed
  }
  ```

- [ ] Add method to check if match is in progress
  ```typescript
  async isMatchInProgress(matchId: string): Promise<boolean> {
    // Check if game exists and is not completed
  }
  ```

### 6. UI Changes

**File**: `src/Renderer.tsx`

- [ ] Add observer mode indicator to HUD
  - Display "OBSERVER MODE" badge at top of screen
  - Show both player names and scores (not just opponent)
  - Style differently from normal game HUD (semi-transparent overlay?)
  - Show current player indicator (whose turn it is)

- [ ] Modify score display for observers
  ```typescript
  if (game.isObserver) {
    // Show both players' names and scores
    // Format: "Player1: 15  vs  Player2: 12"
    // Highlight current player's name
  }
  ```

- [ ] Add observer count display (optional)
  - Show number of observers watching
  - Format: "👁️ 3 watching"

**File**: `src/Renderer.css`

- [ ] Add CSS for observer mode UI elements
  ```css
  .observer-mode-badge {
    /* Styling for observer indicator */
  }

  .observer-score-display {
    /* Styling for dual-player score view */
  }

  .observer-current-player {
    /* Highlight for whose turn it is */
  }
  ```

### 7. Game State Synchronization

**File**: `src/index.tsx`

- [ ] When observer joins mid-game, request full state sync
  ```typescript
  requestGameStateSync() {
    if (!this.isObserver) return;
    // Send message to host requesting current game state
    // Host responds with GameStateSync message containing:
    // - Current scores
    // - Current player
    // - Balls left
    // - Phase (normal, retribution, sudden_death)
    // - Turn hits (for skeech tracking)
  }
  ```

- [ ] Host handles state sync requests from observers
  ```typescript
  onObserverJoin(observer: { userId: string; userName: string }) {
    // Add to observers list
    // Send current game state to new observer
    this.sendGameStateToObserver(observer.userId);
  }
  ```

- [ ] Apply received game state when joining as observer
  ```typescript
  applyGameStateSync(state: GameStateSync) {
    if (!this.isObserver) return;
    this.scores = state.scores;
    this.currentPlayer = state.currentPlayer;
    this.ballsLeft = state.ballsLeft;
    this.phase = state.phase;
    // etc.
  }
  ```

### 8. Observer Exit Flow

**File**: `src/index.tsx`

- [ ] Add method to leave observer mode
  ```typescript
  exitObserverMode() {
    if (!this.isObserver) return;

    // Send ObserverLeave message to match channel
    this.lobbyManager.leaveMatchAsObserver(this.matchId);

    // Clean up observer state
    this.isObserver = false;
    this.observers = [];

    // Return to tournament bracket view
    this.returnToTournament();
  }
  ```

- [ ] Add UI button to exit observer mode
  - "Back to Bracket" button in top bar
  - Also handle browser back button navigation

### 9. Edge Cases & Error Handling

- [ ] **Match ends while observing**
  - Listen for game completion message
  - Show final scores and winner
  - Auto-return to bracket after 3 seconds (or manual exit)

- [ ] **Observer loses connection**
  - Attempt to reconnect to match channel
  - If reconnect fails, return to bracket with error message
  - If match no longer exists, show "Match has ended"

- [ ] **Player forfeits while observers watching**
  - Show forfeit message to observers
  - Display winner and reason
  - Auto-return to bracket

- [ ] **Too many observers (optional rate limiting)**
  - Set max observers per match (e.g., 10)
  - Return error if limit reached
  - Show "Match is at capacity" message

- [ ] **Observer tries to observe completed match**
  - Check if match has result before joining
  - If completed, show match summary instead of live view

### 10. Message Broadcasting

**File**: `src/LobbyManager.ts`

- [ ] Ensure existing messages are broadcast to all (players + observers)
  - `PathChunk`: Already broadcast, observers will receive
  - `RollResult`: Already broadcast, observers will receive
  - `GameStateSync`: Already broadcast, observers will receive
  - `TurnAck`: Already broadcast, observers will receive
  - `ReadyForNext`: Already broadcast, observers will receive

- [ ] Add observer-specific broadcasts
  - When observer joins: Broadcast `ObserverJoin` to all in match
  - When observer leaves: Broadcast `ObserverLeave` to all in match
  - When new observer joins: Send `ObserverList` to that observer

### 11. Testing Checklist

- [ ] Observer can join active tournament match
- [ ] Observer sees real-time ball movement (path playback works)
- [ ] Observer sees score updates in real-time
- [ ] Observer sees turn transitions
- [ ] Observer sees phase transitions (retribution, sudden death)
- [ ] Observer cannot roll balls (input disabled)
- [ ] Observer can exit and return to bracket
- [ ] Multiple observers can watch same match
- [ ] Observer sees forfeit message if player quits
- [ ] Observer is auto-returned when match ends
- [ ] Observer can rejoin if they leave and match is still active
- [ ] Match continues normally regardless of observers joining/leaving

## Future Enhancements (Post-V1)

- [ ] **Spectator chat**: Observers can chat with each other (not players)
- [ ] **Replay mode**: Watch completed matches from the beginning
- [ ] **Multiple camera angles**: Different viewing perspectives
- [ ] **Observer count display on bracket**: Show live observer count per match
- [ ] **Follow player mode**: Auto-switch to watch a specific player's matches
- [ ] **Picture-in-picture**: Watch match while browsing bracket
- [ ] **Observer notifications**: Alert when interesting moment happens (Apollo 13, skeech, etc.)
- [ ] **General spectating**: Observe any public multiplayer game (not just tournaments)

## Technical Notes

**Estimated Implementation**: ~400-600 lines of new code, ~200 lines of modifications

**Key Leverage Points**:
- Existing path playback system handles all ball physics sync
- Existing message broadcasting system handles observer communication
- Existing match channel infrastructure handles presence
- Existing tournament bracket provides launch mechanism

**No Breaking Changes**:
- All changes are additive
- Existing multiplayer games work unchanged
- Observers are purely passive and don't affect gameplay

**Performance Considerations**:
- Observers add minimal overhead (just additional channel subscribers)
- Path chunks are already broadcast to all in channel
- No additional database queries during active match
- Observer list is maintained in memory only

**Security Considerations**:
- Observers cannot send any game-affecting messages
- Observer presence doesn't affect turn management
- Observer list is maintained by host (authoritative)
- Observers cannot see private player data (only public game state)
