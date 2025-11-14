# Round-Robin Tournaments (Implemented)

This is the condensed reference for the round-robin (RR) tournament system: what it does, where code lives, and how to extend/fix it.

Overview
- Format: Every player plays every other player once. Odd players → explicit BYE rows.
- Winner: Most wins. Tiebreakers (v1): Wins → Point Differential → Points For → Seed.
- Forfeits: Record a normal result (21–0). No special forfeit flag.
- Observers: Anyone can watch any RR match from the schedule.

Schema
- Migration: `migrations/0005_add_round_robin.sql`
  - Adds `public.tournaments.tournament_type` enum: `'bracket' | 'round_robin'` (default `'bracket'`).
  - Adds `public.tournaments.round_robin_data jsonb`.
  - Index: `idx_tournaments_type` on `tournament_type`.

round_robin_data (compact shape)
- `schedule`: `{ matchIndex, round, playerA{userId,seed}, playerB{userId,seed}, result|null }[]`.
  - BYE entries use `userId === 'BYE'` and are kept in the schedule (non-clickable to start).
- `standings`: `{ userId, wins, losses, pointsFor, pointsAgainst, pointDifferential, matchesPlayed, rank }[]`.
- `tiebreakers`: `['wins','point_differential','points_for','seed']`.
- `completedMatchCount`, `totalMatchCount`, `generatedAt`.

Core logic
- Scheduler `src/tournaments/RoundRobinScheduler.ts`
  - `generateRoundRobinSchedule(players)` uses the circle method to create balanced rounds.
  - Exports `BYE_USER_ID = 'BYE'`.
- Standings `src/tournaments/RoundRobinStandings.ts`
  - `calculateStandings(players, schedule, tiebreakers)` recomputes standings after each result.
  - Sort order (v1) matches the tiebreakers above. Head‑to‑head is out of scope for v1.

Repository (Supabase)
- File: `src/data.ts`
  - `startRoundRobinTournament(tournamentId)`
    - Loads seeded players, generates schedule, initializes empty standings, sets `status = in_progress`, persists `round_robin_data`.
  - `recordRoundRobinMatchResult({ tournamentId, matchIndex, aScore, bScore, winnerUserId })`
    - Writes the match result, increments `completedMatchCount`, recalculates `standings`.
    - When complete, sets `status = completed`, stamps `completed_at`, and writes placements to `tournament_players`.
  - Concurrency note: JSONB updates are last‑write‑wins. For heavy concurrency, move to a server RPC/trigger or a normalized `tournament_matches` table.

Controller & UI
- Controller: `src/tournaments/TournamentLobbyController.ts`
  - Detects `tournament_type` and branches RR vs. bracket.
  - RR view uses a small toggle: left = Schedule, right = Standings.
  - Methods to know: `showRoundRobinLobby()`, `renderRoundRobinView('schedule'|'standings')`, `handleRoundRobinMatchClick()`.
- Views:
  - `src/tournaments/RoundRobinScheduleView.ts`: Grouped by round; rows clickable unless BYE/completed. Non‑participants click → observer mode.
  - `src/tournaments/StandingsView.ts`: DOM‑only standings table (W‑L, PF, PA, Diff).
  - Styles in `src/Renderer.css` (standings + schedule blocks).
- Creation flow:
  - `src/Renderer.tsx`: Create modal includes a Bracket | Round‑Robin pill toggle (centered). Selected type passes through to repo.
  - `src/index.tsx`: forwards `type` to `createTournament`.
  - `src/data.ts`: persists `tournament_type` and initializes `round_robin_data`.

Finish/Results
- `src/index.tsx:finishGameSave()` fetches the tournament row and switches recorder:
  - Bracket → `recordTournamentMatchResult`
  - Round‑robin → `recordRoundRobinMatchResult`
  - Sudden‑death scores override 21–21 when present.

Conventions & choices
- BYE sentinel: use `'BYE'` as `userId`. BYE rows remain in schedule for clarity.
- Seeds: Lower seed number is higher priority (used as the final tiebreaker).
- RR data is isolated in `round_robin_data`; bracket flows remain unchanged.

Extension ideas
- Add head‑to‑head tiebreakers (incl. mini‑league for multi‑way ties) inside `calculateStandings()`.
- Normalize results into `tournament_matches` for atomic writes; keep JSONB as a cache.
- Realtime: add a channel/subscription to push `round_robin_data` updates (currently polling).

Quick file map
- Schema: `migrations/0005_add_round_robin.sql`
- Repo: `src/data.ts` (start/record RR, create tournament with type)
- Scheduler: `src/tournaments/RoundRobinScheduler.ts`
- Standings: `src/tournaments/RoundRobinStandings.ts`
- Views: `src/tournaments/RoundRobinScheduleView.ts`, `src/tournaments/StandingsView.ts`
- Controller: `src/tournaments/TournamentLobbyController.ts`, `src/tournaments/TournamentLobbyView.ts`
- UI entry & styles: `src/Renderer.tsx`, `src/Renderer.css`
- Game result routing: `src/index.tsx`

