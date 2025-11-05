# Notification System Design

## Overview
A toast notification system that displays slide-in notifications from the top-right of the screen to alert players when it's their turn in matches they're not currently viewing.

**V1 Scope:**
- Real-time turn notifications
- No history/persistence
- Auto-fade after timeout
- Manual dismissal (swipe or tap away)
- Tap to navigate to match
- Multiple notification queueing

## Features

### Core Features

#### 1. Toast Notification Display
- **Position**: Top-right corner of screen, below any header/nav
- **Animation**: Slide down from above viewport
- **Styling**:
  - Compact card design (~300px width, auto height)
  - Semi-transparent background with blur effect
  - Clear contrast against game board
  - Avatar/username of opponent (if available)
  - Match context: "Your turn vs [opponent]"
  - Visual indicator (e.g., pulsing dot or icon)

#### 2. Auto-Dismissal
- **Timeout**: 5 seconds default (configurable)
- **Animation**: Fade out + slide up
- **Behavior**: Timer pauses on hover (desktop)

#### 3. Manual Dismissal
- **Swipe**: Swipe right to dismiss (mobile/touch)
- **Tap X**: Close button in top-right of toast
- **Tap Away**: Click outside toast (optional)
- **Animation**: Smooth slide-right for swipe, fade for button

#### 4. Tap to Navigate
- **Action**: Tap anywhere on toast body (except close button)
- **Behavior**: Navigate to the match
- **State**: Dismiss toast immediately on tap
- **Feedback**: Brief highlight/press animation

#### 5. Notification Queue
- **Stacking**: Max 3 visible notifications simultaneously
- **Positioning**: Stack vertically with 12px gap
- **Overflow**: Additional notifications queued, shown as count badge
- **Priority**: FIFO queue by default

### Integration Features

#### 6. Turn Detection
- **Listener**: Subscribe to Supabase Realtime channels for all user's active matches
- **Trigger**: Notification fires when:
  - Turn changes to current user
  - User is NOT currently viewing that match
  - User's app is in foreground/active
- **Debounce**: Prevent duplicate notifications within 30 seconds for same match

#### 7. Match Context
- **Data Included**:
  - Match ID
  - Opponent username
  - Current score (optional)
  - Match phase (Normal/Retribution/Sudden Death)
  - Avatar URL (if available)

## Architecture

### Component Structure

```
src/notifications/
├── NotificationToast.tsx         # Individual toast component
├── NotificationContainer.tsx     # Container for multiple toasts
├── NotificationManager.tsx       # Context provider + queue logic
├── useNotifications.tsx          # Hook for adding notifications
├── NotificationListener.tsx      # Supabase listener integration
└── types.ts                      # TypeScript interfaces
```

### Data Types

```typescript
interface Notification {
  id: string;                    // Unique ID (UUID)
  type: 'turn' | 'info' | 'error';  // Future-proofing for other notification types
  matchId: string;               // Match to navigate to
  opponentName: string;
  opponentAvatar?: string;
  matchPhase?: string;
  score?: [number, number];
  timestamp: number;             // Creation time
  duration?: number;             // Auto-dismiss timeout (ms)
}

interface NotificationConfig {
  maxVisible: number;            // Default: 3
  defaultDuration: number;       // Default: 5000ms
  stackDirection: 'up' | 'down'; // Default: 'down'
  position: {
    top?: string;
    right?: string;
    bottom?: string;
    left?: string;
  };
}
```

### State Management

```typescript
interface NotificationState {
  visible: Notification[];       // Currently displayed toasts
  queue: Notification[];         // Overflow queue
  config: NotificationConfig;
}
```

## Implementation Plan

### Phase 1: Core Toast Component (2-3 hours)

**File**: `src/notifications/NotificationToast.tsx`

1. **Create base component**
   - Props: `notification`, `onDismiss`, `onTap`
   - Layout: Avatar | Content | Close button
   - Styling: CSS module or styled-components

2. **Implement animations**
   - Entry: Slide down from `translateY(-100%)` to `translateY(0)`
   - Exit: Fade + slide up OR slide right (depending on dismiss method)
   - Use CSS transitions or Framer Motion library
   - Duration: 300ms entry, 200ms exit

3. **Add interactions**
   - Auto-dismiss timer with `useEffect`
   - Hover to pause timer
   - Click handler for navigation
   - Close button handler
   - Swipe gesture detection (consider `react-use-gesture` library)

**Deliverables:**
- `NotificationToast.tsx` component
- `NotificationToast.module.css` styles
- Unit tests for timer/dismissal logic

### Phase 2: Notification Manager (2-3 hours)

**Files**:
- `src/notifications/NotificationManager.tsx`
- `src/notifications/useNotifications.tsx`
- `src/notifications/types.ts`

1. **Create NotificationContext**
   - State: `visible`, `queue`, `config`
   - Actions: `addNotification`, `removeNotification`, `clearAll`
   - Provider component wraps app

2. **Implement queue logic**
   - `addNotification`: Add to queue or visible based on limit
   - Auto-promote from queue when visible item dismissed
   - Deduplication: Check for duplicate `matchId` in visible + queue

3. **Create useNotifications hook**
   - Exposes: `addNotification`, `removeNotification`, `clearAll`
   - Usage: `const { addNotification } = useNotifications();`

**Deliverables:**
- Context provider
- Custom hook
- Type definitions
- Queue management logic

### Phase 3: Container & Positioning (1-2 hours)

**File**: `src/notifications/NotificationContainer.tsx`

1. **Create container component**
   - Portal to render outside main React tree (use `ReactDOM.createPortal`)
   - Fixed positioning: top-right corner
   - Stack multiple toasts with gap
   - Z-index management

2. **Responsive positioning**
   - Desktop: 24px from top, 24px from right
   - Mobile: 12px from top, 12px from right
   - Account for safe areas (iOS notch, etc.)

3. **Accessibility**
   - ARIA live region for screen readers
   - Keyboard navigation (Tab to close button, Enter to dismiss)
   - Focus trap when notification appears (optional)

**Deliverables:**
- Container component with portal
- Responsive positioning
- ARIA attributes

### Phase 4: Supabase Integration (2-3 hours)

**File**: `src/notifications/NotificationListener.tsx`

1. **Create listener component**
   - Subscribe to Supabase Realtime channels
   - Listen for turn changes across all user's active matches
   - Filter: Only notify if user is NOT viewing that match

2. **Turn detection logic**
   - Query active matches on mount
   - Subscribe to each match's channel
   - Handle `turn_change` broadcast
   - Debounce duplicate events

3. **Integration with LobbyManager**
   - Hook into existing `LobbyManager.ts` infrastructure
   - Reuse channel subscriptions if possible
   - Add notification trigger to turn change handler

4. **Current match detection**
   - Compare notification `matchId` with active game state
   - Only show notification if user is on different screen/match

**Deliverables:**
- Listener component
- Supabase channel subscriptions
- Turn detection logic
- Integration with existing multiplayer system

### Phase 5: Navigation Integration (1 hour)

1. **Add navigation handler**
   - Use React Router (or app's routing solution)
   - Navigate to `/match/:matchId` on tap
   - Pass any necessary state (e.g., comeback from notification)

2. **Match loading**
   - Ensure match data loads when navigating from notification
   - Handle edge cases (match ended, opponent left, etc.)
   - Show loading state if needed

**Deliverables:**
- Navigation handler
- Route integration
- Error handling

### Phase 6: Polish & Testing (2-3 hours)

1. **Visual polish**
   - Smooth animations
   - Hover/tap states
   - Loading states
   - Error states (failed to load match)

2. **Sound effects** (optional)
   - Subtle notification sound
   - Respect user's sound preferences
   - Mute option

3. **Testing**
   - Unit tests for queue logic
   - Integration tests for Supabase listener
   - Manual testing across devices
   - Test multiple simultaneous notifications
   - Test rapid-fire notifications

4. **Performance**
   - Debounce rapid events
   - Clean up timers on unmount
   - Optimize re-renders

**Deliverables:**
- Polished animations
- Test coverage
- Performance optimizations

## Configuration

### Environment Variables
No new environment variables needed (reuses existing Supabase config).

### Runtime Configuration

```typescript
// src/notifications/config.ts
export const NOTIFICATION_CONFIG: NotificationConfig = {
  maxVisible: 3,
  defaultDuration: 5000,      // 5 seconds
  stackDirection: 'down',
  position: {
    top: '24px',
    right: '24px',
  },
};
```

## Future Enhancements (Post-V1)

1. **Notification History**
   - Drawer/modal to view past notifications
   - Persist to localStorage
   - Clear all history

2. **Notification Preferences**
   - Settings page for notification types
   - Enable/disable sound
   - Adjust timeout duration
   - Desktop notifications (browser API)

3. **Rich Notifications**
   - Show last move/score change
   - Preview of board state
   - Quick actions (e.g., "Decline rematch")

4. **Notification Types**
   - Match invites
   - Match completed
   - Opponent forfeited
   - Achievement unlocked
   - Friend online

5. **Smart Batching**
   - Combine multiple updates from same match
   - Summary notification: "3 matches waiting"

## Integration Points

### Files to Modify

1. **src/index.tsx** (or main app component)
   - Wrap app with `<NotificationProvider>`
   - Add `<NotificationContainer>` to render tree
   - Add `<NotificationListener>` to start listening

2. **src/LobbyManager.ts**
   - Add notification trigger when turn changes
   - Pass match context to notification
   - Check if user is viewing current match

3. **src/data.ts** (optional)
   - Add query for user's active matches
   - Add subscription helper for match channels

### Dependencies to Add

```json
{
  "uuid": "^9.0.0",                    // Generate notification IDs
  "react-use-gesture": "^10.3.0"       // Swipe gesture detection (optional)
}
```


## Performance Considerations

- **Debouncing**: Prevent duplicate notifications within 30s
- **Cleanup**: Clear timers on unmount
- **Memoization**: Memo notification components to prevent re-renders
- **Portal**: Render outside main tree to avoid layout thrashing
- **Lazy animations**: Use `will-change` CSS sparingly

## Security Considerations

- **XSS Protection**: Sanitize opponent names (use `textContent`, not `innerHTML`)
- **Match ID Validation**: Verify user has access to match before navigating
- **Rate Limiting**: Limit notification creation to prevent spam

## Success Metrics

- Notification appears within 500ms of turn change
- Animations are 60fps smooth
- User can dismiss within 1 tap/swipe
- Zero duplicate notifications for same match
- Works on mobile and desktop

## Timeline Estimate

**Total: 12-16 hours**

- Phase 1: 2-3 hours
- Phase 2: 2-3 hours
- Phase 3: 1-2 hours
- Phase 4: 2-3 hours
- Phase 5: 1 hour
- Phase 6: 2-3 hours
- Buffer: 2 hours (debugging, edge cases)

## Open Questions

1. **Notification persistence across page refreshes?**
   - V1: No persistence
   - Future: Save to localStorage

2. **What happens if opponent leaves match?**
   - Show "Match cancelled" notification?
   - Or just silently remove from active matches?

3. **Multi-device handling?**
   - If user is playing on phone and desktop, show on both?
   - Or detect and suppress?

4. **Notification sound?**
   - V1: Optional, off by default
   - Respect browser/OS notification settings

5. **Desktop push notifications?**
   - V1: No
   - Future: Use browser Notification API for background notifications
