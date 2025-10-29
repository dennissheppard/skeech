# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Development Commands

- **Start development server**: `npm start` (runs on http://localhost:3000)
- **Build for production**: `npm run build` (outputs to `build/` folder)
- **Run tests**: `npm test` (interactive watch mode)
- **Type checking**: Uses TypeScript with strict mode enabled

### Critical Multiplayer Testing

**🚨 MUST RUN before making ANY multiplayer changes:**
```bash
npm run test:multiplayer
```

This runs 14 comprehensive regression tests covering:
- Ball reset and physics state management
- Turn transitions between players
- State synchronization between host/guest
- Edge cases in nextBall/resetBall/endTurn logic

**Expected output:** `Passed: 14/14 ✅ All multiplayer tests passed!`

**If tests fail:** 🚨 DO NOT COMMIT - fix the regression first!

See `MULTIPLAYER_WORKFLOW.md` for detailed debugging checklists and common regression patterns.

## Project Architecture

This is a **React TypeScript skeeball game** with real-time multiplayer capabilities using Supabase for backend services.

### Core Game Components

- **index.tsx**: Main game logic class (~2468 lines)
  - Game state management and turn logic
  - Multiplayer message handling
  - Physics callbacks and scoring
  - Handler wiring (~122-244) with implementations at bottom (~2150-2470)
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

- Built with Create React App and TypeScript
- Uses canvas for high-performance 2D game rendering
- Physics calculations are scaled based on screen dimensions
- Multiplayer uses Supabase Realtime for low-latency communication

## Refactoring Guidelines

### Handler Extraction Pattern
- **What**: Move complex handler implementations from inline (top of file) to private methods (bottom of file)
- **Why**: Improved readability - handler wiring section becomes clean single-line calls
- **Example Handlers**: `handleForgetUser()`, `handleLobbyInvite()`, `handleOpponentRoll()`, etc.

### Shared Logic Extraction
- Extract duplicate logic patterns to shared methods
- Example: `handleReached21(method: 'skeech' | 'traditional')` consolidates phase transition logic
- Single source of truth for phase transitions (normal → retribution → sudden_death → over)

### Do's
- ✅ Extract handlers to private methods at bottom of file
- ✅ Extract duplicate logic patterns to shared methods
- ✅ Use helper methods for repetitive patterns (setTimeout, state sync, message display)
- ✅ Remove obvious/redundant comments
- ✅ Target large methods for extraction (especially anything over 100 lines)

### Don'ts
- ❌ Don't create complex manager hierarchies (learned from failed 2024 refactor that added 1000+ lines)
- ❌ Don't treat skeech as a separate win condition (it's just a way to reach 21)
- ❌ Don't break working functionality without clear size reduction benefits
- ❌ Don't add section comments for navigation (VSCode outline is sufficient)

### Philosophy
- **Aggressive elimination over complex abstraction**
- **Pragmatic refactoring**: Improve readability without introducing bugs
- **Single source of truth**: One check for win conditions, one handler for phase transitions
- **Keep it simple**: Stay in one class unless there's compelling reason to split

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

### Critical Timing Fixes

**Ball snap-back on first chunk:**
- **Cause**: `handleOpponentRoll` was starting ball with physics, then first path chunk snapped it back
- **Fix**: Set `ball.rolling = false` in `handleOpponentRoll`, only start on first chunk arrival

**Missing sink animations:**
- **Cause**: Passive player doesn't run physics, so `physics.sink` animation never triggered
- **Fix**: Manually start sink animation in `handlePathPlaybackComplete()` with proper duration

**Turn transitions cutting off playback:**
- **Cause**: `handleOpponentRollResult` immediately applied phase transitions that called `resetBall()`
- **Fix**: Defer phase transitions with `pendingPhaseTransition` flags, apply in `handlePathPlaybackComplete()` after sink animation

**Sequence on Passive Player:**
1. `handleOpponentRoll()` → ball sits at start position
2. First `PathChunk` arrives → `ball.rolling = true`, playback starts
3. `RollResult` arrives → stored in `pendingRollResult`, transitions deferred
4. Path playback finishes → `handlePathPlaybackComplete()` triggered
5. Sink animation plays (280-350ms)
6. Phase transitions applied (if any)
7. Ball reset, `ReadyForNext` sent to active player

### Benefits
- ✅ Eliminates physics divergence jitter completely
- ✅ Smooth interpolated playback
- ✅ Resilient to network hiccups (overlapping batches provide runway)
- ✅ Low bandwidth (2-4 messages per roll vs 30+ with old sync)
- ✅ Easily tunable timing via config constants

### Trade-offs
- **~1 second delay**: Passive player sees ball start ~1 second after active player
- **Rim hugging visuals**: Path playback doesn't trigger rim interaction visuals (ball follows correct path but may not look like it's "hugging" rim)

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

**Physics Parameters:**
- `rimRadius = holeR * 0.90` - where rim edge is located
- `contactThreshold = holeR * 0.08` - how close to count as "in contact"
- `hasOrbitalVelocity = Math.abs(v_t) > 50` - minimum tangential speed
- `rimFriction = 0.3` - friction coefficient during contact
- `correctionFactor = 0.3` - how strongly to enforce rim radius

#### Apollo 13 Detection
**Definition**: Full orbit around a hole (≥270° cumulative rotation), named after Apollo 13's lunar trajectory.

**Tracking approach:**
- **Cumulative rotation**: Frame-to-frame angle deltas accumulated (not start-to-end position change)
- **Gap detection**: Resets cumulative rotation if ball leaves rim zone for 2+ frames
- **Global frame counter**: Distinguishes continuous rimming from escape-and-reenter
- **Detection criteria**: 270° rotation + 30+ consecutive rimming frames

**Why cumulative rotation?**
- Position angle can change 150° with minimal actual curve (ball going nearly straight)
- Frame-to-frame deltas accurately measure arc traveled around hole
- Allows fast orbits (20-30° per frame) without false resets

### Test Mode Infrastructure
**Keyboard shortcut**: Press `Z` to toggle automated ball rolling for physics testing

**Features:**
- Auto-rolls balls continuously with realistic human velocity distributions
- Minimal spin (±0.05) - human players can't add much spin via swipe
- Tracks Apollo 13 count, total rolls, max orbit frames
- Test Controls Widget provides UI sliders for speed, vx, vy, spin, tiltX
- Logs progress every 50 rolls

**Velocity Distributions:**
- 5% very light (180-250 px/s)
- 10% light (250-350 px/s)
- 65% average (350-550 px/s) - main range
- 15% hard (550-630 px/s)
- 5% very hard (630-880 px/s)

### Common Physics Bugs & Solutions

**Bug**: Balls orbit but always escape (0 sinks from rimming)
- **Cause**: Friction too low, balls maintain speed and fly off tangentially
- **Fix**: Increase `rimFriction` + add capture-during-rimming logic

**Bug**: Balls skip over rim without curving
- **Cause**: Contact forces too weak when ball hits rim edge
- **Fix**: Increase `correctionFactor` for stronger orbital redirection

**Bug**: False Apollo 13 detections (claims 270° rotation on 90° visual turn)
- **Cause**: Measuring position angle change instead of arc traveled
- **Fix**: Cumulative frame-to-frame deltas + gap detection

**Bug**: Apollo 13 count >> total rolls
- **Cause**: Counting detection flag every frame instead of once per orbit
- **Fix**: Edge-triggered detection using `lastOrbitFrames === -1` sentinel

**Bug**: Ball "rims" but cumulative rotation resets unexpectedly
- **Cause**: Ball briefly leaves rim zone (gap), treated as separate orbit
- **Fix**: Track `globalFrameCount` to detect multi-frame gaps vs single-frame noise
