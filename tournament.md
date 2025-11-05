# Tournament System Overview

This document summarizes the tournament feature as implemented: schema, UI/UX, bracket logic, match launch flow, advancement, results/awards, and helpful references. It’s intended as a quick handoff so we can resume work in a new thread without losing context.

## Database and Migrations

- Tables (via `migrations/0004_add_tournaments.sql`)
  - `tournaments`
    - `id uuid PK`
    - `name text`
    - `join_code text` (unique, 6-char)
    - `creator_id uuid` (FK -> `public.users(id)`)
    - `max_players int`, `status enum('registration'|'in_progress'|'completed')`
    - `bracket_data jsonb` (full bracket tree + results)
    - `created_at`, `started_at`, `completed_at`
  - `tournament_players`
    - Composite PK (`tournament_id`, `user_id`)
    - `seed int`, `placement int`, `stats jsonb`, `joined_at timestamptz`
  - `games` extended with tournament fields
    - `tournament_id uuid` (nullable)
    - `tournament_round int` (nullable)
    - `tournament_match int` (nullable)

- Data helpers (Supabase repo in `src/data.ts`)
  - `createTournament({ name, creatorId, maxPlayers, joinCode })`
  - `getTournamentByJoinCode(code)`
  - `joinTournamentByCode(userId, code)` (idempotent, assigns next seed)
  - `getTournamentById(id)`
  - `listTournamentPlayers(tournamentId)`
  - `leaveTournament(tournamentId, userId)`
  - `startTournament(tournamentId)`
  - `startTournamentWithBracket(tournamentId)`
    - Builds bracket tree, round 1 pairings `(1 vs S), (2 vs S-1), ...`
    - Populates `bracket_data.rounds` and `autoAdvances` for byes
    - Sets status `in_progress`, `started_at`
  - `applyBracketAutoAdvances(tournamentId)`
    - Propagates bye winners into next round slots and clears `autoAdvances`
  - `recordTournamentMatchResult({ tournamentId, round, matchIndex, aScore, bScore, winnerUserId })`
    - Writes `result` and places winner in next round slot (or completes tournament)
  - `getGameById(gameId)`

## UI Architecture (Separation)

- Tournament Lobby View (`src/tournaments/TournamentLobbyView.ts`)
  - DOM-only view; separate from logic
  - Registration: players list, host-only actions (Start/Cancel), Back to Lobby
  - In-progress: switches to Bracket view

- Tournament Lobby Controller (`src/tournaments/TournamentLobbyController.ts`)
  - Loads tournament + players + realtime subscription to `tournament_players`
  - Determines host (`creator_id`)
  - For in-progress: renders bracket with name resolver (user names)
  - Hides the main lobby underneath and restores on destroy
  - Methods
    - `open(tournamentId, currentUserId)` / `destroy()` / `refresh()`
    - `showBracket(bracketData, currentRound, currentUserId, resolver, focus)`
    - `handleMatchClick`: For your unstarted match, opens start modal flow; else no-op
    - `makeMatchTitle(round)`: Round N / Semi-final / Championship

- Bracket View (`src/tournaments/BracketView.ts`)
  - DOM-only, pannable and zoomable (Ctrl+Wheel, drag pan, pinch)
  - Columns per round (left -> right). Match boxes show player names + score
  - Bye matches indicated; highlights current user’s match
  - Titles: Round N, Semi-Finals (2 matches), Championship (1 match)
  - Absolute-position layout so next-round boxes are vertically centered between source matches
  - API: `mount(parent)`, `render(data, currentRound, currentUserId, resolveName)`, `focusRound(round)`, `focusMatch(round, matchIndex)`, `setOnMatchClick(cb)`
  - Final label shows sudden death: if a completed match went to Sudden Death, the final label reads `Final (SD)`

## Tournament Flow (Start + Ready)

- Deterministic matchId per bracket match:
  - v5 UUID from `${tournamentId}:${round}:${matchIndex}` (namespace `uuidv5.URL`)
  - Ensures both clients use the same UUID and avoids DB UUID errors

- Click-to-start per player (no auto pop on opponent):
  - When Player A clicks bracket match:
    - We broadcast a `match_found` (only once, by the lower userId)
    - Store the message locally for both sides
    - Show intro for Player A with tournament title; upon click, mark ready + broadcast `player_ready`
  - When Player B clicks the same match:
    - Finds stored `match_found` and shows intro; upon click, marks ready + broadcast `player_ready`
  - When both ready, `startMatch` is called on both clients
  - We hide/destroy tournament UI, hide lobby, set presence to `in_match`, then show the board

- Guardrails
  - Ignore lobby auto-show while bracket or a match is active
  - Ignore `match_found` broadcasts if already in a match (prevents re-opening over board)
  - Modal overlay z-index increased so it displays above the bracket

## Bracket Advancement on Game Completion

- In `src/index.tsx`, `finishGameSave()` (multiplayer):
  - After updating `games` row to `completed`, we
    - `getGameById(matchId)`
    - If `tournament_id`/`tournament_round`/`tournament_match` present:
      - Compute winner `userId`, call `recordTournamentMatchResult(...)`
      - If a tournament view is open, call its `refresh()` to re-render bracket

## Join/Start UX (Entry)

- Tournament Entry Modal (`RendererTemplates.tournamentEntry`)
  - Start Tournament (creator flow)
  - Join by code (auto-lookup after 6 chars, subtle error if not found)
  - “Your Tournaments” list to re-enter lobbies without a code

- After Start Tournament
  - Creates tournament (status `registration`), shows shareable code with copy button + toast
  - From there, host can switch to bracket once status is `in_progress`

## Important Decisions / Behaviors

- Name Resolver:
  - Before rendering bracket, controller fetches participant names and passes a `resolveName(userId)` to BracketView. Bracket shows names (not IDs).

- Starting Player:
  - Currently random in the direct match flow; could be made deterministic for tournaments (e.g., lower seed starts). Supported via `startingPlayerId` opt in `startDirectMatch`.

- Byes:
  - Bracket generation marks `autoAdvances` and can propagate to the next round via `applyBracketAutoAdvances()`.

- Prevent UI collisions:
  - Tournament view hidden on match start
  - Lobby auto-show is gated
  - Incoming `match_found` is stored (not auto modal)

## Known Gaps / Next Steps

1) Bracket lines
  - Optional: add SVG connectors between matches for visual clarity

## Quick API Reference

- Start bracket
  - `await repo.startTournamentWithBracket(tournamentId)`
  - Optionally: `await repo.applyBracketAutoAdvances(tournamentId)`

- On game finish (tournament-only)
  - `await repo.recordTournamentMatchResult({ tournamentId, round, matchIndex, aScore, bScore, winnerUserId })`
  - `controller.refresh()` to re-render bracket

- Deterministic Match ID (per match)
  - `uuidv5(`${tournamentId}:${round}:${matchIndex}`, uuidv5.URL)`




