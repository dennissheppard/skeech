/**
 * Centralized timing constants for debouncing and delays
 * All values in milliseconds
 *
 * Note: Lobby updates happen via Supabase Realtime presence sync, which has a built-in
 * heartbeat of ~15 seconds. We no longer use explicit polling for lobby/game updates.
 */

export const TIMING = {
  // Lobby refresh debounce
  LOBBY_REFRESH_DEBOUNCE: 0.5 * 1000, // 500ms - debounce rapid presence sync events

  // Note: Supabase presence heartbeat (~15s) automatically triggers lobby refreshes
  // No explicit polling needed - see LobbyManager presence sync handler

  // Tournament lobby polling interval
  // TEMP: Set to 5 minutes to debug excessive API calls
  // TODO: Reduce back to ~10-15 seconds after optimizing game data fetching
  TOURNAMENT_POLL_INTERVAL: 5 * 60 * 1000, // 5 minutes (temporary)

  // Add other timing constants here as needed
} as const;

// Helper functions to convert seconds/minutes to milliseconds for readability
export const seconds = (n: number) => n * 1000;
export const minutes = (n: number) => n * 60 * 1000;

// Usage examples:
// setInterval(() => { ... }, TIMING.LOBBY_POLL_INTERVAL);
// setTimeout(() => { ... }, TIMING.LOBBY_REFRESH_DEBOUNCE);
