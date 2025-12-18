## Development Commands

- **Start development server**: `npm start` (runs on http://localhost:3000)
- **Build for production**: `npm run build` (outputs to `build/` folder)
- **Run tests**: `npm test` (interactive watch mode)
- **Type checking**: Uses TypeScript with strict mode enabled


## Project Architecture

This is a **TypeScript tabletop ball game** with real-time multiplayer capabilities using Supabase for backend services.

### Core Game Components

- **index.tsx**: Main game logic class 
  - Game state management and turn logic
  - Multiplayer message handling
  - Physics callbacks and scoring
  - Handler wiring with implementations at bottom
- **BoardModel.tsx**: Game board geometry, dimensions, hole positions, and chevron patterns
- **PhysicsEngine.tsx**: Ball physics simulation including:
  - Ball movement with friction, spin, and tilt mechanics
  - Hole interaction logic (rimming, sinking, bouncing, pop effects)
  - Collision detection and velocity calculations
  - Apollo 13 orbit detection
- **WorldSpace.tsx**: Coordinate system transformation between screen space and game world space
- **Renderer.tsx**: Canvas-based rendering system for the game visuals

### Data Layer

- **data.ts**: Supabase client configuration and database repository classes
- **SupabaseRepo**: Handles user management, game records, and statistics
- **IUser.tsx**: User interface definitions
- **MultiPlayerModel.tsx**: Type definitions for real-time multiplayer messages
- **LobbyManager.ts**: Manages multiplayer lobbies, invites, and match coordination using Supabase Realtime

### Network Error Handling

The app uses a **fetch interceptor pattern** to gracefully handle network/connection errors globally, similar to Angular's HTTP interceptors or Axios interceptors.

**Architecture** (`SupabaseInterceptor.ts`):
- Wraps `window.fetch` at the global level
- Intercepts all Supabase network requests
- Detects connection failures before they become runtime errors
- Shows user-friendly modal on network issues

**Key Features:**
- **Automatic detection**: Identifies network errors (offline, timeout, failed fetch, etc.)
- **Modal deduplication**: Prevents modal spam - only shows one modal at a time
- **Scoped to Supabase**: Only intercepts requests to `REACT_APP_SUPA_URL`, doesn't interfere with other APIs
- **Zero boilerplate**: New database calls automatically get error handling without wrapping
- **Error re-throwing**: Errors are re-thrown after modal display so app can handle them if needed

**How It Works:**
```typescript
// Global fetch wrapper installed at app init
window.fetch = async function(...args) {
  try {
    const response = await originalFetch.apply(this, args);

    // Check if Supabase request failed
    if (isSupabaseRequest && !response.ok) {
      // Handle error details
    }

    return response;
  } catch (error) {
    // Catch network failures (offline, timeout, etc.)
    if (isSupabaseRequest && isNetworkError(error)) {
      showConnectionError(); // Show modal
    }
    throw error; // Re-throw for app handling
  }
}
```

**Initialization** (two-phase):
```typescript
// Phase 1: Install interceptor BEFORE Supabase client creation (in data.ts)
// CRITICAL: Must happen before createClient() so client uses wrapped fetch
installFetchInterceptorEarly();
export const sb = createClient(url, anon);

// Phase 2: Set renderer for modal display (in index.tsx init())
async init() {
  // Set renderer so interceptor can show modals
  initSupabaseInterceptor(this.renderer);
  // ... rest of init
}
```

**Critical Timing Requirement:**
- The fetch wrapper MUST be installed BEFORE `createClient()` is called
- When Supabase client is created, it captures a reference to `window.fetch`
- If we wrap fetch after the client is created, the client still uses the unwrapped version
- Solution: `data.ts` calls `installFetchInterceptorEarly()` before creating client
- Renderer is set later via `initSupabaseInterceptor()` when available

**Error Detection Patterns:**
- `TypeError` with "fetch" in message
- "failed to fetch", "network", "offline"
- Timeouts, connection refused, DNS errors
- Supabase-specific error codes

**Benefits:**
- ✅ Single point of failure handling (no per-call wrapping)
- ✅ Maintainable - new code automatically protected
- ✅ User-friendly - shows "Connection Issue" modal instead of runtime error
- ✅ Non-intrusive - errors still propagate for app-specific handling
- ✅ Works for all Supabase operations: queries, mutations, realtime, storage

**Important Notes:**
- Modal shows once per connection issue, not per failed call
- User can dismiss modal - it will re-show on next error after dismissal
- Does NOT cache/retry failed requests - shows modal and lets app handle it
- Errors are re-thrown for calling code to handle if needed
- **Browser error suppression**: Uses global `unhandledrejection` handler to suppress browser's ugly error overlay for network errors we've already shown a modal for (tracked via WeakSet)

### Widget System

The game uses a modular widget system for displaying dynamic UI panels on left/right sides.

**Architecture:**
- **widgetConfig.ts**: Registry of all widgets, panel configurations
- **WidgetManager.tsx**: Handles widget lifecycle, timing, and state-based triggering
- **Widget Components**: Reusable UI components (stats, jokes, speed gun, test controls)

**Key Patterns:**
- **Triggered widgets**: Show based on game state predicates (e.g., show test controls only in test mode)
- **Timed widgets**: Rotate through on a timer
- **Panel predicates**: Control entire panel visibility based on game state
- **fetchData callbacks**: Async data loading for widgets

**Adding a new widget:**
1. Create component in `src/widgets/YourWidget.tsx`
2. Register in `WIDGET_REGISTRY` in `widgetConfig.ts`
3. Add to `timedWidgets` or `triggeredWidgets` in panel config

### Key Architecture Patterns

- Game state management through React hooks and context
- Canvas-based 2D rendering with device pixel ratio scaling
- Real-time multiplayer using Supabase channels for presence and broadcasting
- Physics simulation runs at 60fps independent of render loop
- Coordinate transformations handle different screen sizes and orientations

### Environment Configuration

Uses environment variables for Supabase connection:
- `REACT_APP_SUPA_URL`: Supabase project URL
- `REACT_APP_SUPA_KEY`: Supabase anonymous key

### Database Schema

Users table tracks player statistics including wins, losses, points, and averages.
Games table records match results for both solo and multiplayer games.

## Game Rules Reference

The official Skeech rules are documented in `game_rules.md`. Key points that affect code logic:

**Skeech Scoring:**
- Skeech (3+ distinct point buckets in one turn) sets score to 21
- ❌ **WRONG**: Treating skeech as a separate win condition
- ✅ **CORRECT**: Skeech is just a scoring mechanism that sets score to 21
- After skeech sets score to 21, normal win/phase transition logic applies

**Multiplayer Phases:**
1. **Normal**: Play until someone reaches 21
2. **Retribution**: Opponent gets one turn to tie (reach 21)
3. **Sudden Death**: If tied, play rounds until someone scores higher

**Busting:**
- Score > 21 → reset to 15, continue turn with remaining balls

**The Rule**: Only check `scores[0] >= 21` or `scores[1] >= 21` for win conditions. This single check handles all paths to 21 (traditional scoring or skeech).

## Development Notes

- Built with Create React App and TypeScript, but it's not React-y AT ALL!!!
- Uses canvas for high-performance 2D game rendering
- Physics calculations are scaled based on screen dimensions
- Multiplayer uses Supabase Realtime for low-latency communication


## Multiplayer Ball Synchronization

### Path-Based Sync Solution
Multiplayer uses **authoritative path playback** to eliminate physics divergence jitter.

**Active Player (Rolling):**
- Records ball path at 60fps (position, velocity, spin, timestamp)
- Sends path in batches with shrinking intervals
- Configurable via `PATH_BATCH_CONFIG` in MultiPlayerModel.tsx

**Passive Player (Watching):**
- Receives path chunks over network
- Interpolates ball position between snapshots for smooth 60fps playback
- **No physics simulation** - pure playback of authoritative path
- ~1 second delay before ball starts (trade-off for smooth sync)

### Implementation Details

**Key Files:**
- `MultiPlayerModel.tsx`: Types (`BallSnapshot`, `PathChunk`, `PATH_BATCH_CONFIG`)
- `LobbyManager.ts`: Message routing for path chunks
- `index.tsx`: Recording, batching, and playback logic

**Recording (Active Player):**
- `startPathBatching()`: Schedules first batch after `INITIAL_DELAY`
- `sendPathBatch()`: Sends accumulated snapshots, schedules next with shrinking interval
- Path recording happens in `update()` loop during `ball.rolling`

**Playback (Passive Player):**
- `handlePathChunk()`: Accumulates received snapshots, starts playback on first chunk
- `updatePathPlayback()`: Interpolates ball position between snapshots each frame
- `handlePathPlaybackComplete()`: Triggers sink animations and ball reset when done

**Tunable Constants:**
```typescript
PATH_BATCH_CONFIG = {
  INITIAL_DELAY: 1.0,      // Seconds before first batch (try 1.0-2.0)
  INTERVAL_SHRINK: 0.2,    // Reduction per interval
  MIN_BUFFER: 0.2,         // Minimum runway buffer
}
```

### Benefits
- ✅ Eliminates physics divergence jitter completely
- ✅ Smooth interpolated playback
- ✅ Resilient to network hiccups (overlapping batches provide runway)
- ✅ Low bandwidth (2-4 messages per roll vs 30+ with old sync)
- ✅ Easily tunable timing via config constants

### Trade-offs
- **~1 second delay**: Passive player sees ball start ~1 second after active player

## Tournament System

The game includes a multi-player tournament feature with bracket generation, real-time updates, and automatic advancement.

### Database Schema

**Tables** (via `migrations/0004_add_tournaments.sql`):
- `tournaments`: Stores tournament metadata
  - `id`, `name`, `join_code` (unique 6-char), `creator_id`
  - `max_players`, `status` ('registration' | 'in_progress' | 'completed')
  - `bracket_data` (JSONB) - full bracket tree + results
  - Timestamps: `created_at`, `started_at`, `completed_at`
- `tournament_players`: Many-to-many join table
  - Composite PK (`tournament_id`, `user_id`)
  - `seed` (seeding order), `placement` (final ranking), `stats` (JSONB)
- `games`: Extended with tournament tracking fields
  - `tournament_id`, `tournament_round`, `tournament_match` (all nullable)

### Architecture

**View-Controller Pattern:**
- `TournamentLobbyView.ts` - DOM-only rendering (registration UI, player list)
- `TournamentLobbyController.ts` - Business logic, loads data, manages state
- `BracketView.ts` - Pannable/zoomable bracket visualization
  - Ctrl+Wheel zoom, drag pan, pinch gestures
  - Automatic vertical centering between rounds
  - Highlights current user's match
  - Shows "Final (SD)" label if championship went to Sudden Death

**Key Repository Methods** (`data.ts`):
- `createTournament()`, `joinTournamentByCode()`, `leaveTournament()`
- `startTournamentWithBracket()` - Builds bracket tree, assigns Round 1 pairings (1 vs S, 2 vs S-1, etc.)
- `applyBracketAutoAdvances()` - Handles byes by auto-advancing winners
- `recordTournamentMatchResult()` - Records winner, advances bracket, completes tournament if final match

### Tournament Flow

**Registration Phase:**
1. Creator starts tournament → generates 6-char join code
2. Players join via code or "Your Tournaments" list
3. Host clicks "Start" → bracket generated with seeding

**Match Flow:**
- Deterministic match IDs: `uuidv5(${tournamentId}:${round}:${matchIndex}, uuidv5.URL)`
- Click-to-start per player (no auto-popup):
  1. Player clicks bracket match → sees intro modal → clicks ready
  2. Both players ready → tournament UI hidden, game board shown
  3. On completion → `recordTournamentMatchResult()` called
  4. Bracket auto-refreshes to show updated results

**Bracket Generation:**
- Standard single-elimination seeding (1 vs lowest, 2 vs second-lowest, etc.)
- Byes marked with `autoAdvances` and propagated to next round
- Round titles: "Round N" → "Semi-Finals" (2 matches) → "Championship" (1 match)

**Guardrails:**
- Ignore lobby auto-show while bracket/match active
- Ignore duplicate `match_found` broadcasts if already in match
- Modal z-index increased to display above bracket

### Integration Points

- `index.tsx` → `finishGameSave()`: Checks for tournament fields, records results, refreshes bracket
- `LobbyManager.ts`: Handles tournament match coordination messages
- Tournament controller hides main lobby underneath, restores on destroy

## Physics System

### Overview
The game models a flat wooden board with steel marble and holes (not raised rims like arcade skeeball).

### Key Physics Behaviors

#### Back-Edge Lip Pop
Fast balls that enter holes and hit the back edge "pop up" (visual effect simulated by growing/shrinking ball size) rather than bouncing backward in 2D.

**Implementation** (PhysicsEngine.tsx):
- Triggers when ball is deep inside hole (`d < holeR * 0.55`) and exiting fast (`speed > dropSpeed * 1.3`)
- Ball "bounces" with animation showing vertical pop (grows 60% larger at peak)
- Lands with ~10% energy retained + random scatter
- Ball continues moving during bounce animation (not frozen)
- Cooldown prevents rapid repeated pops

#### Rimming Physics (Collision-Based Model)
Ball drops into hole depression, continues with forward momentum. If trajectory takes it to the rim edge, ball makes physical contact with the curved wall and is redirected into circular motion.

**Implementation:**
```typescript
// Rim contact detection
const rimRadius = holeR * 0.90;  // Where rim edge is located
const distanceFromRim = Math.abs(d - rimRadius);
const inContactWithRim = distanceFromRim < holeR * 0.08;  // Tight tolerance
const hasOrbitalVelocity = Math.abs(v_t) > 50;  // Need tangential speed

if (inContactWithRim && hasOrbitalVelocity) {
  // Normal force: keeps ball on circular path
  const correctionFactor = 0.3;  // Pull ball back to rim radius
  const radiusError = d - rimRadius;
  let newRadial = v_r - radiusError * correctionFactor / dt;

  // Friction: slows tangential velocity
  const tangentialFriction = 1 - (this.rimFriction * dt);  // rimFriction = 0.3
  const newTangential = v_t * tangentialFriction;

  // Reconstruct velocity
  b.vel.x = urx * newRadial + utx * newTangential;
  b.vel.y = ury * newRadial + uty * newTangential;
}
```