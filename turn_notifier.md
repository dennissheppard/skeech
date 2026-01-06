# Turn Notification System Implementation Plan

## Overview
Implement browser push notifications to alert players when it's their turn in multiplayer games, but only if they are not currently in the specific game lobby.

## User Requirements
- **Trigger**: Notify when it becomes the player's turn in multiplayer
- **Presence Check**: Only send if player is not in the specific game lobby
- **Delivery**: Browser push notifications (PWA/Service Worker)
- **User Control**: Simple on/off toggle in settings

---

## Architecture Components

### 1. PWA Setup
- **Manifest file** (`public/manifest.json`)
- **Service Worker** (`public/service-worker.js`)
- **HTTPS requirement** (already met via Supabase hosting)

### 2. Database Schema
Add notification preferences to `users` table:
```sql
ALTER TABLE users
ADD COLUMN turn_notifications_enabled BOOLEAN DEFAULT true;
```

### 3. Notification State Tracking
Store push subscription data per user:
```sql
CREATE TABLE push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  keys JSONB NOT NULL, -- {p256dh, auth}
  created_at TIMESTAMPTZ DEFAULT now(),
  last_used_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(user_id, endpoint)
);
```

### 4. Presence Detection Logic
Track which game lobby each user is currently in:
- Use existing Supabase Realtime presence in `LobbyManager.ts`
- Check `this.matchControls?.presenceChannel` to see if opponent is in the current match room
- If opponent is NOT in the match room → send notification

---

## Implementation Steps

### Phase 1: PWA Infrastructure Setup

#### Step 1.1: Create/Update PWA Manifest
**File**: `public/manifest.json`

```json
{
  "name": "SkrollRollr",
  "short_name": "SkrollRollr",
  "description": "Tabletop ball game with real-time multiplayer",
  "start_url": "/",
  "display": "standalone",
  "background_color": "#ffffff",
  "theme_color": "#000000",
  "icons": [
    {
      "src": "/icon-192.png",
      "sizes": "192x192",
      "type": "image/png"
    },
    {
      "src": "/icon-512.png",
      "sizes": "512x512",
      "type": "image/png"
    }
  ]
}
```

**Action Items**:
- Create icon assets (192x192 and 512x512)
- Link manifest in `public/index.html`: `<link rel="manifest" href="/manifest.json">`

#### Step 1.2: Create Service Worker
**File**: `public/service-worker.js`

```javascript
// Service Worker for push notifications
self.addEventListener('push', function(event) {
  const data = event.data ? event.data.json() : {};
  const title = data.title || 'Your turn!';
  const options = {
    body: data.body || 'It\'s your turn to roll in SkrollRollr',
    icon: '/icon-192.png',
    badge: '/badge-72.png',
    tag: data.matchId || 'turn-notification',
    data: {
      matchId: data.matchId,
      url: data.url || '/'
    },
    requireInteraction: true,
    vibrate: [200, 100, 200]
  };

  event.waitUntil(
    self.registration.showNotification(title, options)
  );
});

self.addEventListener('notificationclick', function(event) {
  event.notification.close();
  const matchId = event.notification.data.matchId;
  const url = matchId ? `/?match=${matchId}` : '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then(function(clientList) {
        // If app is already open, focus and navigate
        for (let client of clientList) {
          if (client.url.includes(self.location.origin) && 'focus' in client) {
            client.focus();
            client.postMessage({ type: 'NAVIGATE_TO_MATCH', matchId });
            return;
          }
        }
        // Otherwise open new window
        if (clients.openWindow) {
          return clients.openWindow(url);
        }
      })
  );
});
```

**Action Items**:
- Create badge icon (72x72)
- Register service worker in `src/index.tsx` init method

#### Step 1.3: Register Service Worker
**File**: `src/index.tsx`

Add to `init()` method:
```typescript
async init() {
  // ... existing init code ...

  // Register service worker for push notifications
  if ('serviceWorker' in navigator && 'PushManager' in window) {
    try {
      const registration = await navigator.serviceWorker.register('/service-worker.js');
      console.log('[Push] Service Worker registered:', registration);
      this.serviceWorkerRegistration = registration;
    } catch (error) {
      console.error('[Push] Service Worker registration failed:', error);
    }
  }

  // ... rest of init ...
}
```

Add property to class:
```typescript
private serviceWorkerRegistration?: ServiceWorkerRegistration;
```

---

### Phase 2: Database Schema & Repository

#### Step 2.1: Add Migration
**File**: `migrations/0007_add_push_notifications.sql`

```sql
-- Add notification preference to users table
ALTER TABLE users
ADD COLUMN IF NOT EXISTS turn_notifications_enabled BOOLEAN DEFAULT true;

-- Create push subscriptions table
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  keys JSONB NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  last_used_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(user_id, endpoint)
);

-- Index for fast user lookup
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_id ON push_subscriptions(user_id);
```

#### Step 2.2: Add Repository Methods
**File**: `src/data.ts`

Add to `SupabaseRepo` class:

```typescript
// Push subscription management
async savePushSubscription(userId: string, subscription: PushSubscription): Promise<void> {
  const subJSON = subscription.toJSON();
  await this.sb.from('push_subscriptions').upsert({
    user_id: userId,
    endpoint: subJSON.endpoint!,
    keys: subJSON.keys!,
    last_used_at: new Date().toISOString()
  });
}

async removePushSubscription(userId: string, endpoint: string): Promise<void> {
  await this.sb.from('push_subscriptions')
    .delete()
    .eq('user_id', userId)
    .eq('endpoint', endpoint);
}

async getPushSubscription(userId: string): Promise<any | null> {
  const { data } = await this.sb.from('push_subscriptions')
    .select('*')
    .eq('user_id', userId)
    .order('last_used_at', { ascending: false })
    .limit(1)
    .single();
  return data;
}

async updateUserNotificationPreference(userId: string, enabled: boolean): Promise<void> {
  await this.sb.from('users')
    .update({ turn_notifications_enabled: enabled })
    .eq('id', userId);
}

async getUserNotificationPreference(userId: string): Promise<boolean> {
  const { data } = await this.sb.from('users')
    .select('turn_notifications_enabled')
    .eq('id', userId)
    .single();
  return data?.turn_notifications_enabled ?? true;
}
```

---

### Phase 3: Notification Permission & Subscription

#### Step 3.1: Create Notification Manager
**File**: `src/NotificationManager.ts`

```typescript
export class NotificationManager {
  private registration?: ServiceWorkerRegistration;
  private subscription?: PushSubscription;

  constructor(private repo: any, private userId: string) {}

  async init(registration: ServiceWorkerRegistration) {
    this.registration = registration;

    // Check if already subscribed
    this.subscription = await registration.pushManager.getSubscription();

    if (this.subscription) {
      console.log('[Push] Already subscribed');
      // Update last_used_at in database
      await this.repo.savePushSubscription(this.userId, this.subscription);
    }
  }

  async requestPermission(): Promise<boolean> {
    if (!('Notification' in window)) {
      console.warn('[Push] Notifications not supported');
      return false;
    }

    if (Notification.permission === 'granted') {
      return true;
    }

    if (Notification.permission === 'denied') {
      console.warn('[Push] Notification permission denied');
      return false;
    }

    const result = await Notification.requestPermission();
    return result === 'granted';
  }

  async subscribe(): Promise<boolean> {
    if (!this.registration) {
      console.error('[Push] Service worker not registered');
      return false;
    }

    const hasPermission = await this.requestPermission();
    if (!hasPermission) return false;

    try {
      // Get VAPID public key from environment
      const vapidPublicKey = process.env.REACT_APP_VAPID_PUBLIC_KEY;
      if (!vapidPublicKey) {
        console.error('[Push] VAPID public key not configured');
        return false;
      }

      const subscription = await this.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: this.urlBase64ToUint8Array(vapidPublicKey)
      });

      this.subscription = subscription;

      // Save to database
      await this.repo.savePushSubscription(this.userId, subscription);
      console.log('[Push] Successfully subscribed');
      return true;
    } catch (error) {
      console.error('[Push] Subscription failed:', error);
      return false;
    }
  }

  async unsubscribe(): Promise<void> {
    if (!this.subscription) return;

    const endpoint = this.subscription.endpoint;
    await this.subscription.unsubscribe();
    await this.repo.removePushSubscription(this.userId, endpoint);
    this.subscription = undefined;
    console.log('[Push] Unsubscribed');
  }

  isSubscribed(): boolean {
    return !!this.subscription && Notification.permission === 'granted';
  }

  private urlBase64ToUint8Array(base64String: string): Uint8Array {
    const padding = '='.repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding)
      .replace(/\-/g, '+')
      .replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }
}
```

#### Step 3.2: Add to IUser Interface
**File**: `src/IUser.tsx`

```typescript
export interface IUser {
  // ... existing fields ...
  turn_notifications_enabled?: boolean;
}
```

---

### Phase 4: Settings UI

#### Step 4.1: Add Toggle to Settings Menu
**File**: `src/Renderer.tsx`

Add to settings panel creation:

```typescript
private createSettingsPanel(): HTMLDivElement {
  // ... existing settings code ...

  // Notification toggle
  const notifRow = document.createElement('div');
  notifRow.className = 'settings-row';

  const notifLabel = document.createElement('label');
  notifLabel.textContent = 'Turn Notifications';
  notifLabel.htmlFor = 'turn-notifications-toggle';

  const notifToggle = document.createElement('input');
  notifToggle.type = 'checkbox';
  notifToggle.id = 'turn-notifications-toggle';
  notifToggle.checked = this.notificationsEnabled;

  notifToggle.addEventListener('change', async () => {
    this.notificationsEnabled = notifToggle.checked;
    if (this.handlers.onNotificationToggle) {
      await this.handlers.onNotificationToggle(notifToggle.checked);
    }
  });

  notifRow.appendChild(notifLabel);
  notifRow.appendChild(notifToggle);
  panel.appendChild(notifRow);

  // ... rest of settings ...
}
```

Add properties:
```typescript
private notificationsEnabled: boolean = true;
public handlers: {
  // ... existing handlers ...
  onNotificationToggle?: (enabled: boolean) => Promise<void>;
}
```

#### Step 4.2: Wire Handler in index.tsx
**File**: `src/index.tsx`

```typescript
async init() {
  // ... existing init ...

  // Initialize notification manager
  if (this.serviceWorkerRegistration) {
    this.notificationManager = new NotificationManager(this.repo, this.currentUser.id);
    await this.notificationManager.init(this.serviceWorkerRegistration);
  }

  // Wire notification toggle handler
  this.renderer.handlers.onNotificationToggle = async (enabled: boolean) => {
    await this.handleNotificationToggle(enabled);
  };

  // Load user preference
  const notifEnabled = await this.repo.getUserNotificationPreference(this.currentUser.id);
  this.currentUser.turn_notifications_enabled = notifEnabled;
  this.renderer.notificationsEnabled = notifEnabled;
}

private async handleNotificationToggle(enabled: boolean): Promise<void> {
  if (enabled) {
    // Subscribe to push
    const success = await this.notificationManager?.subscribe();
    if (!success) {
      console.error('[Push] Failed to subscribe');
      // Revert toggle UI
      this.renderer.notificationsEnabled = false;
      return;
    }
  } else {
    // Unsubscribe from push
    await this.notificationManager?.unsubscribe();
  }

  // Save preference
  await this.repo.updateUserNotificationPreference(this.currentUser.id, enabled);
  this.currentUser.turn_notifications_enabled = enabled;
}
```

Add property:
```typescript
private notificationManager?: NotificationManager;
```

---

### Phase 5: Presence Detection & Notification Trigger

#### Step 5.1: Check Opponent Presence
**File**: `src/index.tsx`

Add helper method:
```typescript
private isOpponentInGameRoom(): boolean {
  if (!this.matchControls?.presenceChannel) return false;

  const opponentId = this.currentPlayer === 0 ? this.player2?.id : this.player1?.id;
  if (!opponentId) return false;

  // Check presence state
  const state = this.matchControls.presenceChannel.presenceState();
  const opponentPresence = state[opponentId];

  return !!opponentPresence && opponentPresence.length > 0;
}
```

#### Step 5.2: Trigger Notification on Turn Change
**File**: `src/index.tsx`

Modify the turn transition logic in `nextBall()` when `ballsLeft` reaches 0:

```typescript
async nextBall() {
  // ... existing code ...

  if (left <= 0) {
    // Turn is ending, next player will start
    const nextPlayer = this.currentPlayer === 0 ? 1 : 0;
    const nextPlayerId = nextPlayer === 0 ? this.player1?.id : this.player2?.id;

    // Check if opponent is NOT in the game room
    const opponentPresent = this.isOpponentInGameRoom();

    if (!opponentPresent && nextPlayerId) {
      // Send notification to next player
      await this.sendTurnNotification(nextPlayerId);
    }

    // ... rest of turn transition logic ...
  }
}
```

#### Step 5.3: Implement Notification Sending
**File**: `src/index.tsx`

```typescript
private async sendTurnNotification(recipientUserId: string): Promise<void> {
  try {
    // Check if recipient has notifications enabled
    const enabled = await this.repo.getUserNotificationPreference(recipientUserId);
    if (!enabled) {
      console.log('[Push] Recipient has notifications disabled');
      return;
    }

    // Get recipient's push subscription
    const subscription = await this.repo.getPushSubscription(recipientUserId);
    if (!subscription) {
      console.log('[Push] No subscription found for recipient');
      return;
    }

    const currentPlayerName = this.currentPlayer === 0
      ? this.player1?.userName
      : this.player2?.userName;

    // Call Supabase Edge Function to send push
    const { error } = await this.repo.sb.functions.invoke('send-push-notification', {
      body: {
        subscription: {
          endpoint: subscription.endpoint,
          keys: subscription.keys
        },
        notification: {
          title: 'Your Turn!',
          body: `${currentPlayerName} finished their turn. It's your turn to roll!`,
          matchId: this.currentMatchId,
          url: `/?match=${this.currentMatchId}`
        }
      }
    });

    if (error) {
      console.error('[Push] Failed to send notification:', error);
    } else {
      console.log('[Push] Notification sent to:', recipientUserId);
    }
  } catch (error) {
    console.error('[Push] Error sending notification:', error);
  }
}
```

---

### Phase 6: Backend Push Service (Supabase Edge Function)

#### Step 6.1: Create Edge Function
**File**: `supabase/functions/send-push-notification/index.ts`

```typescript
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY')!;
const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY')!;

serve(async (req) => {
  try {
    const { subscription, notification } = await req.json();

    // Use web-push or similar library to send notification
    // For now, using fetch directly to web push endpoint
    const response = await fetch(subscription.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'TTL': '86400',
        // Add VAPID headers for authorization
        // ... (implement VAPID signature generation)
      },
      body: JSON.stringify({
        title: notification.title,
        body: notification.body,
        data: {
          matchId: notification.matchId,
          url: notification.url
        }
      })
    });

    if (!response.ok) {
      throw new Error(`Push service responded with ${response.status}`);
    }

    return new Response(JSON.stringify({ success: true }), {
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (error) {
    console.error('Push error:', error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
});
```

**Action Items**:
- Generate VAPID keys using `npx web-push generate-vapid-keys`
- Add VAPID keys to Supabase environment variables
- Deploy edge function: `supabase functions deploy send-push-notification`
- Consider using existing web-push library (may need Deno-compatible version)

---

### Phase 7: Handle Notification Click

#### Step 7.1: Listen for Service Worker Messages
**File**: `src/index.tsx`

Add to `init()`:
```typescript
async init() {
  // ... existing init ...

  // Listen for messages from service worker (notification clicks)
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data.type === 'NAVIGATE_TO_MATCH') {
        const matchId = event.data.matchId;
        this.handleNotificationClick(matchId);
      }
    });
  }
}

private async handleNotificationClick(matchId: string): Promise<void> {
  console.log('[Push] Notification clicked, navigating to match:', matchId);

  // If not in a game, load the match
  if (!this.isMultiplayer || this.currentMatchId !== matchId) {
    // Load and join the match
    await this.loadAndJoinMatch(matchId);
  }

  // Bring app to foreground (already handled by service worker)
}
```

---

### Phase 8: Testing & Edge Cases

#### Test Scenarios
1. **Basic flow**:
   - Player A makes their turn → Player B receives notification
   - Click notification → app opens to correct match

2. **Presence detection**:
   - Player B is in the game room → no notification sent
   - Player B is in app but different screen → notification sent
   - Player B is offline → notification sent (will appear when they return)

3. **Permission states**:
   - First visit → prompt for permission
   - Permission denied → toggle shows error
   - Permission granted → notifications work

4. **Edge cases**:
   - Multiple games active → correct match ID in notification
   - Notification arrives while in different match → can switch
   - Tournament matches → notifications for scheduled matches
   - Stale notifications → ignore notifications older than X minutes

5. **Browser compatibility**:
   - Chrome (desktop & mobile)
   - Firefox (desktop & mobile)
   - Safari (limited support - test graceful degradation)
   - Edge

#### Edge Case Handling

**Stale Notifications**:
Add timestamp to notification data and ignore old ones:
```typescript
// In service worker
if (data.timestamp && Date.now() - data.timestamp > 5 * 60 * 1000) {
  // Notification is older than 5 minutes, don't show
  return;
}
```

**Multiple Subscriptions**:
Clean up old subscriptions:
```typescript
// In NotificationManager.init()
const existingSubscriptions = await this.repo.getPushSubscriptions(this.userId);
if (existingSubscriptions.length > 1) {
  // Keep only the most recent, delete others
  // ...
}
```

---

## Environment Variables

Add to `.env`:
```
REACT_APP_VAPID_PUBLIC_KEY=<your-public-key>
```

Add to Supabase Edge Function secrets:
```
VAPID_PUBLIC_KEY=<your-public-key>
VAPID_PRIVATE_KEY=<your-private-key>
```

---

## Rollout Plan

### Phase 1: MVP (Core Functionality)
- [ ] PWA manifest & service worker setup
- [ ] Database schema & migrations
- [ ] Notification permission request
- [ ] Simple on/off toggle in settings
- [ ] Turn notification trigger on turn change
- [ ] Edge function for sending push

### Phase 2: Polish
- [ ] Notification click handling
- [ ] Icon assets (192, 512, badge)
- [ ] Better presence detection
- [ ] Stale notification handling
- [ ] Browser compatibility testing

### Phase 3: Future Enhancements (Optional)
- [ ] Tournament match ready notifications
- [ ] Email fallback for denied permissions
- [ ] Granular notification preferences
- [ ] Notification history/inbox
- [ ] Sound customization
- [ ] Do Not Disturb mode

---

## Security Considerations

1. **VAPID Keys**: Store securely in environment variables, never commit to repo
2. **Rate Limiting**: Prevent notification spam (max 1 per turn per match)
3. **Authorization**: Edge function should verify user permissions before sending
4. **Subscription Validation**: Clean up invalid/expired subscriptions periodically

---

## Browser Support

| Browser | Desktop | Mobile | Notes |
|---------|---------|--------|-------|
| Chrome  | ✅ Full | ✅ Full | Best support |
| Firefox | ✅ Full | ✅ Full | Good support |
| Safari  | ⚠️ Limited | ⚠️ Limited | iOS 16.4+ only, requires Add to Home Screen |
| Edge    | ✅ Full | ✅ Full | Chromium-based |

**Safari Notes**:
- Push notifications require PWA to be added to home screen
- May need separate implementation for Safari
- Consider showing explanatory message for Safari users

---

## Success Metrics

- Notification delivery rate (sent vs received)
- Click-through rate (notifications clicked vs shown)
- User opt-in rate (% of users enabling notifications)
- Average time to rejoin game after notification
- Error rate (failed sends, invalid subscriptions)

---

## References

- [Web Push Protocol (RFC 8030)](https://datatracker.ietf.org/doc/html/rfc8030)
- [Push API - MDN](https://developer.mozilla.org/en-US/docs/Web/API/Push_API)
- [Service Worker API - MDN](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API)
- [web-push library (Node.js)](https://github.com/web-push-libs/web-push)
- [VAPID spec](https://datatracker.ietf.org/doc/html/rfc8292)
