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