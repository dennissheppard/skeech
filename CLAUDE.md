# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Development Commands

- **Start development server**: `npm start` (runs on http://localhost:3000)
- **Build for production**: `npm run build` (outputs to `build/` folder)
- **Run tests**: `npm test` (interactive watch mode)
- **Type checking**: Uses TypeScript with strict mode enabled

## Project Architecture

This is a **React TypeScript skeeball game** with real-time multiplayer capabilities using Supabase for backend services.

### Core Game Components

- **BoardModel.tsx**: Defines game board geometry, dimensions, hole positions, and chevron patterns. Contains the physics layout calculations for the skeeball board.
- **PhysicsEngine.tsx**: Handles ball physics simulation including:
  - Ball movement with friction, spin, and tilt mechanics
  - Hole interaction logic (rimming, sinking, bouncing)
  - Collision detection and velocity calculations
- **WorldSpace.tsx**: Coordinate system transformation between screen space and game world space
- **Renderer.tsx**: Canvas-based rendering system for the game visuals

### Data Layer

- **data.ts**: Supabase client configuration and database repository classes
- **SupabaseRepo**: Handles user management, game records, and statistics
- **IUser.tsx**: User interface definitions
- **MultiPlayerModel.tsx**: Type definitions for real-time multiplayer messages
- **LobbyManager.ts**: Manages multiplayer lobbies, invites, and match coordination using Supabase Realtime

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

## Development Notes

- Built with Create React App and TypeScript
- Uses canvas for high-performance 2D game rendering
- Physics calculations are scaled based on screen dimensions
- Multiplayer uses Supabase Realtime for low-latency communication

## Recent Refactoring (2025)

**Main Game File (index.tsx)**: Successfully reduced from 2643 lines to 2468 lines through strategic refactoring:

### Handler Extraction Pattern
- **What**: Moved complex handler implementations from inline (top of file) to private methods (bottom of file)
- **Why**: Improved readability - handler wiring section is now clean single-line calls
- **Extracted Handlers**:
  - `handleForgetUser()`, `handleUploadProfileImage()`, `handleUsernameChanged()`
  - `handleLobbyInvite()`, `handleOpponentRoll()`, `handleOpponentRollResult()` (252 lines!)
  - `handleOpponentQuit()`, `handleReadyForNext()`, `handleStateSync()`

### Shared Logic Extraction (onScore Refactor)
- **Problem**: Duplicate logic for handling "reached 21" - both skeech and traditional scoring paths had nearly identical code (127 lines duplicated)
- **Solution**: Extracted shared phase transition logic into `handleReached21(method: 'skeech' | 'traditional')` method
- **Impact**: Eliminated massive duplication, single source of truth for phase transitions (normal → retribution → sudden_death → over)
- **Lines Saved**: ~160 lines

### Critical Game Logic Principles

#### Skeech vs Win Conditions
- ❌ **WRONG**: Treating skeech as a separate win condition
- ✅ **CORRECT**: Skeech is a scoring mechanism that sets score to 21
- **The Rule**: Only check `scores[0] >= 21` or `scores[1] >= 21` for win conditions
- **Rationale**: Avoids duplication - one win check handles all paths to 21 (traditional scoring or skeech)

#### Comment Discipline
- Remove obvious comments that just restate what the code does
- Examples of pointless comments removed:
  - `// Update HUD` before `this.renderer.updateHUD(...)`
  - `// In multiplayer, we need to update both cards` before `updatePlayerCards()`
  - `// Check for duplicate hits` before `updateWildcardDuringTurn()`
- **Why**: These add bloat without value; VSCode outline tool provides navigation

### File Organization
- **Handler wiring**: Lines ~122-244 (clean, single-line method calls)
- **Handler implementations**: Lines ~2150-2470 (complex logic organized by category)
- **Current size**: 2468 lines (down from 2643)
- **Target**: Eventually split into 2 files (~1000 lines each) for better tool compatibility (many AI tools have 2000-line limits)

## Refactoring Guidelines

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

## Multiplayer Ball Synchronization (October 2025)

### Problem Solved
The original multiplayer sync used real-time state sync messages (200ms intervals) that fought against local physics divergence, causing visible jitter and snapping as balls went slightly off-path and were constantly corrected.

### Path-Based Sync Solution
Replaced physics-based sync with **authoritative path playback**:

**Active Player (Rolling):**
- Records ball path at 60fps (position, velocity, spin, timestamp)
- Sends path in batches with shrinking intervals:
  - First batch at t=1.0s (snapshots from 0.0-1.0s)
  - Subsequent batches at t=1.8s, t=2.4s, t=2.8s, etc.
  - Final batch when ball stops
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

### Critical Timing Issues Resolved

**Issue 1: Ball snap-back on first chunk**
- **Cause**: `handleOpponentRoll` was starting ball with physics, then first path chunk snapped it back
- **Fix**: Set `ball.rolling = false` in `handleOpponentRoll`, only start on first chunk arrival

**Issue 2: Missing sink animations**
- **Cause**: Passive player doesn't run physics, so `physics.sink` animation never triggered
- **Fix**: Manually start sink animation in `handlePathPlaybackComplete()` with proper duration

**Issue 3: Turn transitions cutting off playback**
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
- ✅ Smooth interpolated playback (buttery smooth)
- ✅ Resilient to network hiccups (overlapping batches provide runway)
- ✅ Low bandwidth (2-4 messages per roll vs 30+ with old sync)
- ✅ Easily tunable timing via config constants

### Known Trade-offs
- **1-second delay**: Passive player sees ball start ~1 second after active player (can reduce to 0.5s via `INITIAL_DELAY`)
- **Rim hugging visuals**: Path playback doesn't trigger rim interaction visuals (ball follows correct path but may not look like it's "hugging" rim). Not yet observed as an issue in practice.

## Physics Tuning: Apollo 13 Orbits & Rimming Behavior (October 16, 2025 - ACTIVE WORK)

### Goal: Realistic Hole Rim Physics
Improve skeeball physics from B- to A- quality by implementing realistic ball-rim interaction. The game models a flat wooden board with steel marble and holes (not raised rims like arcade skeeball).

### CURRENT STATUS (October 18, 2025 - Final Bypass Elimination)

**Recent Work - Comprehensive Hole Interaction Fixes (October 16-18)**:

**Major Fixes Implemented**:

1. **Rimming Depth Threshold** (PhysicsEngine.tsx:330):
   - Changed `tooDeepToRim` from `d < holeR * 0.60` to `d < holeR * 0.75`
   - Prevents balls at 25%+ penetration from rimming (they should sink instead)
   - Fixed bypass cases where balls at 74% penetration were caught by rimming logic

2. **Back-Edge Pop Enhancements** (PhysicsEngine.tsx:707-729):
   - Added `rimmingTooFast` condition for high-speed tangential bypasses
   - Triggers pop when `|v_t| > speedThreshold * 1.2` AND `speed > speedThreshold * 1.2`
   - Catches fast rimming balls (500+ px/s) that can't be controlled
   - Enhanced scatter: ±0.7 radians (~±40°) + random lateral kick (±40 px/s)

3. **Pop Immunity System** (PhysicsEngine.tsx:113-114, 735-737):
   - After popping, ball gets 30 frames (~0.5s) immunity from that hole
   - Prevents immediate re-capture by slow crawling logic
   - Allows balls to scatter away from pop location

4. **Slow Exit Capture** (PhysicsEngine.tsx:707-721):
   - New fallback for balls exiting very slowly (v_r < 60 px/s)
   - Catches rimming balls that lost momentum
   - Applies to balls in 15-50% penetration zone at moderate speed

5. **Path-Based Collision Detection** (PhysicsEngine.tsx:622-654):
   - Checks if ball's PATH crossed through capture zone between frames
   - Prevents tunneling at high speeds (>400 px/s)
   - Increased speed limits to `speedThreshold * 1.45` (~455 px/s for 3pt hole)

**Design Goals (from user)**:
- **≤450 px/s**: Should SINK (possibly with rattle animation later)
- **≥500 px/s**: Should POP (back-edge lip pop)
- **NO BYPASSES**: Unless physically impossible (600+ px/s)
- All balls must have hole interactions: sink, rim, pop, or complete miss

**Known Issue (October 18, 2025)**:
- **White Whale Bug**: Balls rolling at ~391 px/s directly over 5pt hole with minimal offset (vx: 38, vy: -389) are not being detected at all
- No bypass tracking logs, no console output
- Ball visually passes over hole but no collision detection triggered
- Suggests detection radius issue or first-frame `lastBallPos` null problem
- Diagnostic logging added to track all 5pt hole approaches within 5× radius

**Current Status**: 99% complete, investigating detection radius issue for 5pt hole

---

**New Feature - Test Controls UI Widget (October 17)**:

**Purpose**: Provide live UI controls for test mode parameters without code recompilation.

**Implementation**:
- **File**: `src/widgets/TestControlsWidget.tsx` - new widget with sliders for speed, vx, vy, spin
- **Location**: Left panel (only visible in test mode)
- **Controls**:
  - Speed slider (200-700 px/s) - master control that adjusts vy to maintain vector magnitude
  - VX slider (-200 to +200 px/s) - lateral velocity
  - VY slider (-700 to 0 px/s) - upward velocity (negative = up)
  - Spin slider (-0.5 to +0.5)
  - Reset button to restore defaults (455 px/s, vx=0, vy=-455, spin=0)

**Architecture**:
- Widget registered in `widgetConfig.ts` with `fetchData` that reads from `window.skeechApp.testParams`
- `onUpdate` callback writes changes back to `testParams`
- `autoRollTestBall()` (index.tsx:2533) reads from `testParams` instead of hardcoded values
- Panel visibility controlled by `panelPredicate: (gameState) => gameState.testMode === true`

**Testing Flow**:
1. Press `Z` to enable test mode
2. Test controls widget appears in left panel
3. Adjust sliders to set ball parameters (speed/vx/vy/spin)
4. Auto-roller uses these parameters for each roll
5. Tweak values in real-time while testing different holes

**Use Case**: Testing specific hole physics without recompiling:
- Test 3pt hole at exactly 445 px/s straight shot
- Test 5pt hole rim behavior with 400 px/s + lateral spin
- Test back-edge pop threshold at 500 px/s
- Dial in exact bypass edge cases

### Key Physics Behaviors Implemented

#### 1. Back-Edge Lip Pop
**Real-life behavior**: Fast balls that enter holes and hit the back edge "pop up" (visual effect simulated by growing/shrinking ball size) rather than bouncing backward in 2D.

**Implementation** (PhysicsEngine.tsx:355-370):
- Triggers when ball is deep inside hole (`d < holeR * 0.55`) and exiting fast (`speed > dropSpeed * 1.3`)
- Ball "bounces" with animation showing vertical pop (grows 60% larger at peak)
- Lands with ~10% energy retained + random scatter
- Ball continues moving during bounce animation (not frozen)
- Cooldown prevents rapid repeated pops

#### 2. Rimming Physics (COLLISION-BASED MODEL - October 14, 2025)

**Real-life behavior**: Ball drops into hole depression, continues with forward momentum. IF trajectory takes it to the rim edge, ball makes physical contact with the curved wall and is redirected into circular motion.

**Current Implementation** (PhysicsEngine.tsx:217-248):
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

**Known Issues**:
- Contact forces are too weak - balls skip over rim instead of redirecting
- Need stronger normal force to maintain circular motion
- May need velocity-dependent force scaling (faster = stronger redirect)

**Physics Parameters**:
- `rimRadius = holeR * 0.90` - where rim edge is located
- `contactThreshold = holeR * 0.08` - how close to count as "in contact"
- `hasOrbitalVelocity = Math.abs(v_t) > 50` - minimum tangential speed
- `rimFriction = 0.3` - friction coefficient during contact
- `correctionFactor = 0.3` - how strongly to enforce rim radius (TOO LOW)

#### 3. Apollo 13 Detection
**Definition**: Full orbit around a hole (≥270° cumulative rotation), named after Apollo 13's lunar trajectory.

**Tracking approach** (PhysicsEngine.tsx:234-310):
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

**Features** (index.tsx:262-276, 1022-1066):
- Auto-rolls balls continuously with realistic human velocity distributions:
  - 5% very light (180-250 px/s)
  - 10% light (250-350 px/s)
  - 65% average (350-550 px/s) - main range
  - 15% hard (550-630 px/s)
  - 5% very hard (630-880 px/s)
- Minimal spin (±0.05) - human players can't add much spin via swipe
- Tracks Apollo 13 count, total rolls, max orbit frames
- Logs progress every 50 rolls

### Current Physics Parameters (Collision-Based - October 14, 2025 Evening)

**COLLISION-BASED MODEL** - completely rewritten from force-field approach:

```typescript
// Rim behavior (PhysicsEngine.tsx)
rimInnerFrac       = 0.30;  // Inner capture radius
rimOuterFrac       = 1.2;   // Outer zone for detection
rimFriction        = 0.3;   // Friction coefficient for rim contact
rimStraightCos     = 0.94;  // cos(20°) - straight-in threshold (relaxed from 0.989)
rimOrbitMinSpeed   = 30;    // Min speed to orbit

// Rim collision detection (PhysicsEngine.tsx:217-248)
rimRadius = holeR * 0.90;           // Where rim edge is physically located
contactThreshold = holeR * 0.08;     // Distance tolerance for "in contact"
hasOrbitalVelocity = |v_t| > 50;    // Minimum tangential speed to rim

// Contact forces (THESE ARE TOO WEAK - NEED ADJUSTMENT)
correctionFactor = 0.3;              // Pull to rim radius (try 5.0-10.0)
tangentialFriction = 1 - (0.3 * dt); // ~5% loss per second

// Capture during rimming
veryClose: d < holeR * 0.60
slowEnough: speed < dropSpeed * 0.3
minFrames: 90  // ~1.5 seconds before capture eligible
```

**Critical Issue**: `correctionFactor = 0.3` is WAY too low. Balls reach rim but don't get pulled into circular motion strongly enough. Need value more like 5.0-10.0 to create proper orbital redirection.

### Common Physics Bugs & Solutions

**Bug**: Balls orbit but always escape (0 sinks from rimming)
- **Cause**: Friction too low, balls maintain speed and fly off tangentially
- **Fix**: Increase `rimFriction` + add capture-during-rimming logic

**Bug**: Balls can't complete full orbits - always fly off after partial arc (RESOLVED via rewrite)
- **Old Cause**: Friction too HIGH (0.015 at 60fps = ~40% speed loss over 30 frames), centripetal force too strong (0.45)
- **Fix**: Complete rewrite to collision-based physics instead of force-field model

**Bug**: Balls skip over rim without curving (CURRENT ISSUE - October 14, 2025)
- **Cause**: Contact forces too weak when ball hits rim edge
- **Symptoms**: Ball reaches rim (`inContactWithRim = true`), but `correctionFactor = 0.3` doesn't redirect strongly enough
- **Fix**: Increase `correctionFactor` from 0.3 to 5.0-10.0 for stronger orbital redirection
- **Context**: Physics model is now CORRECT (collision vs force-field), just needs stronger forces

**Bug**: False Apollo 13 detections (claims 270° rotation on 90° visual turn)
- **Cause**: Measuring position angle change instead of arc traveled
- **Fix**: Cumulative frame-to-frame deltas + gap detection

**Bug**: Apollo 13 count >> total rolls (e.g., 338 detections from 216 rolls)
- **Cause**: Counting detection flag every frame instead of once per orbit
- **Fix**: Edge-triggered detection using `lastOrbitFrames === -1` sentinel

**Bug**: Ball "rims" but cumulative rotation resets unexpectedly
- **Cause**: Ball briefly leaves rim zone (gap), treated as separate orbit
- **Fix**: Track `globalFrameCount` to detect multi-frame gaps vs single-frame noise

### Philosophy: Prove It Works, Then Dial Back
1. **Start extreme**: Make Apollo 13s happen frequently (4-5%) with exaggerated physics
2. **Verify visually**: Watch balls complete full visible orbits that match detection
3. **Tune conservatively**: Gradually reduce parameters to realistic 0.5-2% Apollo 13 rate
4. **Balance goals**: Some rims should sink (realistic), some escape (also realistic)