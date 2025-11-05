# Tournament Multiview Feature

## Overview

A spectator dashboard that displays up to 8 active tournament games simultaneously in a grid layout. Each mini view shows essential game state (scores, ball count, animations) without full physics simulation, optimized for PC viewing.

**Use Case**: Tournament organizers and participants can monitor all active matches at once from the tournament bracket screen.

**Key Constraints**:
- PC-optimized (not mobile)
- 8 simultaneous games max (2x4 or 3x3 grid)
- Lightweight - no physics, simplified rendering
- Real-time updates via Supabase channels
- Click mini view → navigate to full observer mode (future feature)

## Architecture

### Data Flow

```
Tournament Bracket Screen
  ↓
Launch Multiview (pass array of matchIds)
  ↓
MultiviewScreen component
  ↓
Subscribe to multiple game channels (match:<matchId>)
  ↓
Receive GameStateSync messages
  ↓
Update MiniGameView components
  ↓
Display score lights, ball count, animations
```

### Real-time Synchronization

**Channel Subscription Model:**
- Each game has a Supabase channel: `match:<matchId>`
- Multiview subscribes to all active tournament game channels
- Listen for `RollResult` messages containing `GameStateSync`
- No need for full `PathChunk` subscriptions (no physics playback)

**Message Types Used:**
- `RollResult` - contains `gameState: GameStateSync` with scores, phase, lastRollPts
- `StartRound` - indicates new round starting
- `RoomHello` - detect when players join/leave

**State Management:**
```typescript
type MiniGameState = {
  matchId: string;
  player1: { userId: string; userName: string; score: number };
  player2: { userId: string; userName: string; score: number };
  currentPlayer: 0 | 1;
  ballsLeft: number;
  phase: 'normal' | 'retribution' | 'sudden_death' | 'over';
  lastRollPts: number | null;  // For triggering +1/+3/+5 animation
  round: number;
  suddenDeathScores?: [number, number];
  connected: boolean;  // Connection health indicator
};
```

## Components

### 1. MultiviewScreen (Container)

**Location**: `src/multiview/MultiviewScreen.tsx`

**Responsibilities:**
- Accept array of matchIds from tournament bracket
- Subscribe to all game channels via MultiviewManager
- Manage grid layout (responsive 2x4, 3x3, or 2x3 depending on count)
- Handle click events to navigate to observer view
- Show loading states while connecting

**Props:**
```typescript
interface MultiviewScreenProps {
  matchIds: string[];  // Active tournament games to watch
  tournamentId: string;  // Parent tournament context
  onGameClick: (matchId: string) => void;  // Navigate to observer
  onBack: () => void;  // Return to bracket
}
```

**Layout:**
- CSS Grid with `grid-template-columns: repeat(auto-fit, minmax(350px, 1fr))`
- Max 8 games, gracefully handle 1-8 count
- Sticky header with tournament name and "Back to Bracket" button
- Dark background, game cards on slightly lighter panels

### 2. MiniGameView (Individual Game Card)

**Location**: `src/multiview/MiniGameView.tsx`

**Responsibilities:**
- Display single game's state in compact format
- Render score lights (simplified version)
- Show ball indicator (visual dots for balls left)
- Animate point popups (+1, +3, +5)
- Highlight current player's turn
- Show game phase badge (Normal, Retribution, Sudden Death)

**Visual Design:**
```
┌─────────────────────────────────┐
│ Player1 Name    ●●●●  [Ball ind]│  ← Header with ball count
├─────────────────────────────────┤
│    ⚪ ⚪ ⚪ ⚪ ⚪ ⚪ ⚪           │  ← Score lights row (1-3-5-7-10-15-21)
│    18  ⚪ ⚪ ⚪ ⚪ ⚪  15         │  ← Score values (active = colored)
│                                  │
│         +5 (popup animation)     │  ← Point animation overlay
│                                  │
│ [RETRIBUTION]  Round 4           │  ← Phase badge + round counter
├─────────────────────────────────┤
│ Player2 Name    ●●●○  [Ball ind]│  ← Opponent info
└─────────────────────────────────┘
```

**Key Visual Elements:**
- **Score lights**: Circles colored by point value (1=white, 3=yellow, 5=orange, etc.)
- **Active scores**: Larger + glowing effect
- **Current player**: Gold border highlight on their section
- **Ball indicator**: 4 circles, filled = balls remaining, empty = used
- **Phase badge**: Colored pill (Normal=green, Retribution=orange, Sudden Death=red)
- **Point popup**: Large "+5" text that fades in/out when points scored

**Props:**
```typescript
interface MiniGameViewProps {
  gameState: MiniGameState;
  onClick: () => void;
  isConnected: boolean;
}
```

### 3. MiniScoreLights (Simplified Score Display)

**Location**: `src/multiview/MiniScoreLights.tsx`

**Responsibilities:**
- Render 7 circular score indicators (1-3-5-7-10-15-21)
- Color-code by value (reuse existing color scheme from main game)
- Highlight current scores with glow/pulse effect
- Compact horizontal layout

**Visual Mapping:**
```typescript
const SCORE_COLORS = {
  1: '#E0E0E0',    // Light gray
  3: '#FFE082',    // Yellow
  5: '#FFAB40',    // Orange
  7: '#FF6E40',    // Deep orange
  10: '#E040FB',   // Purple
  15: '#536DFE',   // Blue
  21: '#00E676',   // Green (win)
};
```

**Size:** ~30px diameter circles, 5px gap, total width ~280px

### 4. MiniBallIndicator (Ball Counter)

**Location**: `src/multiview/MiniBallIndicator.tsx`

**Responsibilities:**
- Show 4 circles representing balls in turn
- Fill color for remaining balls, empty/dim for used balls
- Simple, glanceable visual

**Visual:** `●●●○` (3 balls left)

### 5. MiniPointAnimation (Score Popup)

**Location**: `src/multiview/MiniPointAnimation.tsx`

**Responsibilities:**
- Animate "+1", "+3", "+5", etc. when points scored
- Fade in from center, scale up, fade out
- 1.5 second duration
- Positioned over score lights area

**CSS Animation:**
```css
@keyframes pointPopup {
  0% { opacity: 0; transform: scale(0.5); }
  30% { opacity: 1; transform: scale(1.2); }
  70% { opacity: 1; transform: scale(1.2); }
  100% { opacity: 0; transform: scale(1.0); }
}
```

### 6. MultiviewManager (Data Layer)

**Location**: `src/multiview/MultiviewManager.ts`

**Responsibilities:**
- Subscribe to multiple game channels simultaneously
- Parse incoming messages (RollResult, StartRound)
- Maintain state map: `{ [matchId: string]: MiniGameState }`
- Provide state updates via callbacks
- Handle connection health monitoring
- Clean up subscriptions on unmount

**API:**
```typescript
class MultiviewManager {
  private channels: Map<string, RealtimeChannel>;
  private gameStates: Map<string, MiniGameState>;
  private onStateUpdate: (matchId: string, state: MiniGameState) => void;

  constructor(
    repo: RepoAsync,
    matchIds: string[],
    onStateUpdate: (matchId: string, state: MiniGameState) => void
  );

  async subscribeToGames(): Promise<void>;
  unsubscribeAll(): void;
  getGameState(matchId: string): MiniGameState | undefined;
}
```

**Message Handling:**
```typescript
// Listen for roll results
channel.on('broadcast', { event: 'room' }, ({ payload }) => {
  if (payload.kind === 'roll_result') {
    const { gameState, round, ballIndex } = payload;
    this.updateGameState(matchId, {
      scores: gameState.scores,
      currentPlayer: gameState.currentPlayer,
      ballsLeft: gameState.ballsLeft,
      phase: gameState.phase,
      lastRollPts: gameState.lastRollPts,
      round: gameState.round,
      suddenDeathScores: gameState.suddenDeathScores,
    });
  }
});
```

## UI/UX Design Details

### Layout Responsiveness

**Grid Configurations:**
- 1-4 games: 2x2 grid (large cards ~400px wide)
- 5-6 games: 2x3 grid (medium cards ~350px wide)
- 7-8 games: 2x4 grid (compact cards ~320px wide)
- >8 games: Scroll vertically, maintain 4 columns

**Minimum screen width:** 1280px (PC-focused)

### Color Scheme

**Background:** `#1a1a1a` (dark charcoal)
**Card background:** `#2a2a2a` (lighter charcoal)
**Active player highlight:** `#FFD700` (gold border)
**Disconnected indicator:** Red dot in top-right corner

**Phase Badge Colors:**
- Normal: `#4CAF50` (green)
- Retribution: `#FF9800` (orange)
- Sudden Death: `#F44336` (red)
- Over: `#9E9E9E` (gray)

### Animations

**Point Popup:** 1.5s fade in/scale/fade out
**Score Light Pulse:** Subtle glow on active scores (1s loop)
**Current Player Border:** Animated gold gradient border (2s loop)
**Connection Lost:** Fade card to 50% opacity, show "Reconnecting..." overlay

### Interaction States

**Hover:** Card scales up 2%, cursor: pointer
**Click:** Navigate to observer view (future: `/observe/:matchId`)
**Loading:** Skeleton cards with pulsing placeholders
**Error:** Show "Connection lost" message with retry button

## Integration with Tournament Feature

### Entry Point

**From Tournament Bracket Screen:**
```typescript
// TournamentBracketScreen.tsx
const activeGames = getActiveGamesFromBracket(bracket);  // Returns matchId[]

<Button onClick={() => navigateToMultiview(activeGames)}>
  Watch All Games ({activeGames.length})
</Button>
```

### Data Requirements

**Tournament Context:**
- List of active game matchIds
- Player names per match (from tournament_players table)
- Match metadata (round, position in bracket)

**Query:**
```sql
SELECT
  g.match_id,
  g.tournament_round,
  g.tournament_match,
  p1.user_name as player1_name,
  p2.user_name as player2_name
FROM games g
JOIN tournament_players tp1 ON tp1.user_id = g.player1_id
JOIN tournament_players tp2 ON tp2.user_id = g.player2_id
WHERE g.tournament_id = $1
  AND g.status = 'active';
```

### Navigation Flow

```
Tournament Bracket → "Watch All Games" button
  ↓
Multiview Screen (subscribes to all active games)
  ↓
Click game card → Navigate to observer view
  ↓
Observer Screen (full game view, watch-only mode)
  ↓
Back button → Return to multiview
  ↓
Back button → Return to bracket
```

## Technical Implementation

### File Structure

```
src/
  multiview/
    MultiviewScreen.tsx          # Main container
    MiniGameView.tsx             # Individual game card
    MiniScoreLights.tsx          # Score display component
    MiniBallIndicator.tsx        # Ball counter
    MiniPointAnimation.tsx       # Point popup animation
    MultiviewManager.ts          # Real-time subscription manager
    MultiviewModel.tsx           # TypeScript types
    Multiview.css                # Styles
```

### Type Definitions

**Location**: `src/multiview/MultiviewModel.tsx`

```typescript
export type MiniGameState = {
  matchId: string;
  player1: { userId: string; userName: string; score: number };
  player2: { userId: string; userName: string; score: number };
  currentPlayer: 0 | 1;
  ballsLeft: number;
  phase: 'normal' | 'retribution' | 'sudden_death' | 'over';
  lastRollPts: number | null;
  round: number;
  suddenDeathScores?: [number, number];
  connected: boolean;
};

export type MultiviewConfig = {
  maxGames: number;  // 8 default
  refreshInterval: number;  // State refresh fallback (30s)
  connectionTimeout: number;  // Mark disconnected after 10s no messages
};

export type MultiviewMessage = {
  kind: 'state_update';
  matchId: string;
  state: MiniGameState;
};
```

### Supabase Channel Strategy

**Channel Naming:**
- Reuse existing match channels: `match:<matchId>`
- No new channel types needed

**Subscription Pattern:**
```typescript
// Subscribe to multiple channels in parallel
const channels = await Promise.all(
  matchIds.map(matchId =>
    repo.createMatchChannel(`match:${matchId}`)
  )
);

// Listen to each channel
channels.forEach((channel, idx) => {
  const matchId = matchIds[idx];
  channel.on('broadcast', { event: 'room' }, ({ payload }) => {
    handleGameMessage(matchId, payload);
  });
});
```

**Optimization:**
- Only subscribe to active games (status = 'active' in games table)
- Unsubscribe when game completes
- Debounce rapid state updates (max 10 updates/second per game)

### Performance Considerations

**Bandwidth:**
- 8 games × ~5 messages/game/minute = ~40 messages/minute
- Each message ~200 bytes → ~8KB/minute (negligible)

**CPU:**
- No physics simulation (huge savings)
- React renders only on state changes
- CSS animations handled by GPU

**Memory:**
- ~1KB state per game × 8 = 8KB total
- Minimal channel overhead

**Render Optimization:**
- React.memo() on MiniGameView
- Only re-render cards with state changes
- Virtualize list if >8 games in future

## Implementation Steps

### Phase 1: Core Infrastructure (Day 1)

1. **Create type definitions**
   - [ ] Create `src/multiview/MultiviewModel.tsx`
   - [ ] Define `MiniGameState`, `MultiviewConfig`, `MultiviewMessage` types
   - [ ] Export types for use across multiview components

2. **Build MultiviewManager**
   - [ ] Create `src/multiview/MultiviewManager.ts`
   - [ ] Implement constructor with matchId array and callback
   - [ ] Write `subscribeToGames()` - subscribe to all match channels
   - [ ] Write `handleGameMessage()` - parse RollResult messages
   - [ ] Write `updateGameState()` - maintain state map
   - [ ] Write `unsubscribeAll()` - cleanup on unmount
   - [ ] Add connection health monitoring

3. **Test MultiviewManager in isolation**
   - [ ] Create simple test harness
   - [ ] Subscribe to 2-3 active games
   - [ ] Log state updates to console
   - [ ] Verify all messages received correctly

### Phase 2: Visual Components (Day 1-2)

4. **Build MiniScoreLights component**
   - [ ] Create `src/multiview/MiniScoreLights.tsx`
   - [ ] Render 7 circles with score values (1-3-5-7-10-15-21)
   - [ ] Apply color scheme from `SCORE_COLORS`
   - [ ] Highlight active scores (larger + glow)
   - [ ] Add subtle pulse animation for active scores

5. **Build MiniBallIndicator component**
   - [ ] Create `src/multiview/MiniBallIndicator.tsx`
   - [ ] Render 4 circles
   - [ ] Fill/empty based on `ballsLeft` prop
   - [ ] Add simple CSS styling

6. **Build MiniPointAnimation component**
   - [ ] Create `src/multiview/MiniPointAnimation.tsx`
   - [ ] Accept `points` prop (null | number)
   - [ ] Implement fade in/scale/fade out animation
   - [ ] Trigger on prop change (use useEffect)
   - [ ] Auto-clear after 1.5 seconds

7. **Build MiniGameView component**
   - [ ] Create `src/multiview/MiniGameView.tsx`
   - [ ] Layout: header, score lights, phase badge, footer
   - [ ] Render player names and current player highlight
   - [ ] Integrate MiniScoreLights, MiniBallIndicator, MiniPointAnimation
   - [ ] Show phase badge (Normal/Retribution/Sudden Death)
   - [ ] Display round counter
   - [ ] Add click handler prop
   - [ ] Style with card background, hover effect, current player border

8. **Create Multiview.css**
   - [ ] Create `src/multiview/Multiview.css`
   - [ ] Define grid layout styles
   - [ ] Add card styles (background, borders, shadows)
   - [ ] Define color variables for theme
   - [ ] Add animation keyframes (@keyframes pointPopup, scorePulse)
   - [ ] Add hover/active states

### Phase 3: Main Container (Day 2)

9. **Build MultiviewScreen component**
   - [ ] Create `src/multiview/MultiviewScreen.tsx`
   - [ ] Accept `matchIds`, `tournamentId`, `onGameClick`, `onBack` props
   - [ ] Initialize MultiviewManager in useEffect
   - [ ] Store game states in component state (Map or Record)
   - [ ] Render grid of MiniGameView components
   - [ ] Add header with tournament name and back button
   - [ ] Handle loading states (skeleton cards)
   - [ ] Handle empty state (no active games)
   - [ ] Cleanup subscriptions on unmount

10. **Add navigation integration**
    - [ ] Add route to main router: `/tournament/:id/multiview`
    - [ ] Update TournamentBracketScreen with "Watch All Games" button
    - [ ] Pass active game matchIds to MultiviewScreen
    - [ ] Implement `onGameClick` handler (stub for now: alert matchId)
    - [ ] Implement `onBack` handler (navigate to bracket)

### Phase 4: Testing & Polish (Day 2-3)

11. **Integration testing**
    - [ ] Test with 1 game (edge case)
    - [ ] Test with 4 games (2x2 grid)
    - [ ] Test with 8 games (2x4 grid)
    - [ ] Test with >8 games (scroll behavior)
    - [ ] Test connection loss handling (disconnect internet)
    - [ ] Test game completion (verify card updates phase to 'over')

12. **Visual polish**
    - [ ] Fine-tune colors, spacing, typography
    - [ ] Ensure animations are smooth (60fps)
    - [ ] Test on different screen sizes (1280px, 1920px, 2560px)
    - [ ] Add subtle shadows and depth
    - [ ] Ensure current player highlight is obvious

13. **Error handling**
    - [ ] Handle subscription failures gracefully
    - [ ] Show "Reconnecting..." overlay when connection lost
    - [ ] Add retry button for failed connections
    - [ ] Log errors to console for debugging
    - [ ] Show user-friendly error messages

14. **Performance verification**
    - [ ] Profile with React DevTools (check for unnecessary renders)
    - [ ] Verify bandwidth usage (check network tab)
    - [ ] Check CPU usage with 8 active games
    - [ ] Ensure no memory leaks (subscribe/unsubscribe properly)

### Phase 5: Documentation & Handoff (Day 3)

15. **Update CLAUDE.md**
    - [ ] Add multiview section to project architecture
    - [ ] Document component hierarchy
    - [ ] Explain real-time sync strategy
    - [ ] Note performance characteristics

16. **Write developer guide**
    - [ ] How to add new fields to MiniGameView
    - [ ] How to customize animations
    - [ ] How to extend to >8 games
    - [ ] How to integrate with observer mode (future)

17. **Create demo video/screenshots**
    - [ ] Record multiview with 8 active games
    - [ ] Capture animations (point popups, phase changes)
    - [ ] Show connection handling
    - [ ] Document for user onboarding

## Future Enhancements (Post-V1)

### Observer Mode Integration
- Click game card → navigate to `/observe/:matchId`
- Full game view in read-only mode
- No input controls, just spectating
- Back button returns to multiview

### Enhanced Features
- **Pause/Resume**: Freeze specific game cards to focus
- **Pip-out**: Detach single game to floating window
- **Stats Overlay**: Show additional stats on hover (PPR, hit accuracy)
- **Chat Integration**: Mini chat per game visible on hover
- **Highlight Reel**: Mark exciting moments (Apollo 13, Skeech)
- **Sound Indicators**: Subtle audio cues for scores (muted by default)

### Mobile Adaptation
- Vertical scroll list (not grid)
- 2 games max visible
- Swipe to switch between games
- Tap to expand single game to full screen

### Scalability
- Support 16+ games with virtualized list
- Filter games by round (show only Round 1, Round 2, etc.)
- Search/filter by player name
- Sort by score, round, or time remaining

## Technical Notes

**Estimated Effort:** 2-3 days for v1 implementation

**Lines of Code:** ~600-800 LOC
- MultiviewManager: ~200 LOC
- Components: ~300 LOC (split across 5 files)
- Types/Models: ~50 LOC
- CSS: ~200 LOC
- Integration: ~100 LOC

**Dependencies:**
- No new npm packages required
- Reuse existing Supabase client
- Reuse existing color scheme from main game
- Reuse existing font/typography

**Testing Strategy:**
- Manual testing with real tournament games
- Test with different player counts (1, 4, 8 games)
- Test connection edge cases
- Visual regression testing (screenshot comparison)

**Deployment:**
- No database migrations needed
- No backend changes required
- Pure frontend feature
- Deploy with standard build process

## Open Questions

1. **Observer mode priority**: Should we build observer mode in same sprint or stub it?
   - **Recommendation**: Stub with alert() for v1, build observer mode in next sprint

2. **Auto-navigation**: Should multiview auto-navigate when user's game starts?
   - **Recommendation**: Yes, show notification toast + auto-switch after 5s countdown

3. **Spectator counts**: Should we show how many people are watching each game?
   - **Recommendation**: Not for v1, add in future enhancement

4. **Historical games**: Should completed games stay visible with final scores?
   - **Recommendation**: Yes, fade to 50% opacity, mark as "Completed"

5. **Network fallback**: If real-time fails, should we poll REST API?
   - **Recommendation**: Yes, fallback to 5s polling if channel disconnects

## Success Metrics

**v1 Success Criteria:**
- [ ] Display 8 concurrent games without performance issues
- [ ] Score updates appear within 1 second of actual event
- [ ] All animations smooth (no janky frame drops)
- [ ] Connection loss handled gracefully (no crashes)
- [ ] Works on 1280px+ screens (PC/laptop)
- [ ] Tournament organizers use it during first live tournament

**Future Metrics:**
- Average time spent on multiview per session
- Click-through rate to observer mode
- Number of simultaneous viewers per tournament
- User feedback on "usefulness" (survey)
