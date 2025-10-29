# Tournament Feature

## Overview

A tournament system allowing groups of players to compete in single-elimination bracket competitions with automatic matchmaking, real-time bracket updates, and comprehensive statistics tracking.

**Bracket System**: Flexible player count with first-round byes
- Accepts any number of players (minimum 4)
- Rounds up to next power of 2 for bracket slots (e.g., 10 players → 16-slot bracket)
- Top seeds receive first-round byes: `numByes = nextPowerOf2 - playerCount`
- Seeding: Players assigned to seeds #1 through #entrants, remaining slots are byes
- Standard single-elimination advancement

**Access**: Tournament button on lobby screen bottom bar

## Feature List

### Database Schema

- [ ] `tournaments` table
  - `id`: uuid (primary key)
  - `name`: string (tournament display name, e.g., "Claude's 2025 SkrollrDerby")
  - `join_code`: string (6-character alphanumeric code for joining)
  - `creator_id`: uuid (FK to users table)
  - `max_players`: int (actual player count, not bracket size)
  - `status`: enum ('registration' | 'in_progress' | 'completed')
  - `bracket_data`: jsonb (tree structure, current round, match results)
  - `created_at`: timestamp
  - `started_at`: timestamp
  - `completed_at`: timestamp

- [ ] `tournament_players` table
  - `tournament_id`: uuid (FK to tournaments)
  - `user_id`: uuid (FK to users)
  - `seed`: int (bracket position 1-N)
  - `placement`: int (final rank: 1st, 2nd, 3rd, etc.)
  - `stats`: jsonb (games_played, ppr, total_points, apollo13s)
  - `joined_at`: timestamp

- [ ] Extend `games` table with tournament fields
  - `tournament_id`: uuid (nullable, FK to tournaments)
  - `tournament_round`: int (nullable, e.g., 1=quarters, 2=semis, 3=finals)
  - `tournament_match`: int (nullable, position in round)

### Tournament Creation Flow

- [ ] Add "Tournament" button to lobby screen bottom bar
- [ ] Tournament entry screen with two options:
  - "Start Tournament" button
  - "Join Tournament" text input field
- [ ] Tournament creation form
  - Tournament name input field
  - Submit button to generate join code
- [ ] Generate 6-character alphanumeric join code (use nanoid or similar)
- [ ] Create tournament record in database with 'registration' status
- [ ] Display join code prominently for sharing

### Tournament Registration Flow

- [ ] Join code input screen
  - Text field for code entry
  - Validation and error handling for invalid codes
- [ ] Join tournament action
  - Verify tournament exists and is in 'registration' status
  - Add player to tournament_players table
  - Assign next available seed number
- [ ] Registration lobby view
  - List of current players (real-time updates)
  - Player count display
  - "Start Tournament" button (creator only)
  - "Leave Tournament" button
- [ ] Real-time sync of player joins/leaves using Supabase channels
- [ ] Tournament start action (creator only)
  - Calculate bracket size (next power of 2)
  - Generate bracket structure with byes
  - Update tournament status to 'in_progress'
  - Assign first-round matches

### Bracket Management

- [ ] Bracket generation algorithm
  - Calculate `bracketSize = nextPowerOf2(playerCount)`
  - Calculate `numByes = bracketSize - playerCount`
  - Assign players to seeds 1 through playerCount
  - Assign byes to remaining seeds
  - Generate bracket tree structure (stored in bracket_data jsonb)
- [ ] Match advancement logic
  - Detect game completion
  - Advance winner to next round
  - Auto-advance players with bye matchups
  - Update bracket_data with results
- [ ] Current match detection
  - Identify which match player should play next
  - Handle waiting state when opponent still playing previous round
- [ ] Tournament completion detection
  - Detect final match completion
  - Calculate final placements (1st, 2nd, 3rd, etc.)
  - Update tournament status to 'completed'
  - Save placement and stats to tournament_players

### Bracket Visualization

- [ ] Bracket screen component
  - Visual tree rendering of all matches
  - Display player names in each matchup
  - Show match results (scores)
  - Indicate bye matchups
  - Highlight current round
  - Highlight user's current match (gold border)
- [ ] Bracket navigation
  - Tap match to view details
  - Tap completed match to spectate (using existing multiplayer spectate)
  - Auto-scroll to user's current match
- [ ] Responsive bracket layout for mobile screens
- [ ] Real-time bracket updates as matches complete

### In-Tournament Game Flow

- [ ] Automatic matchmaking for tournament games
  - When user's match is ready, show "Your match is ready" notification
  - Auto-pair with opponent using existing multiplayer system
  - Link game to tournament via tournament_id, tournament_round, tournament_match
- [ ] Tournament game settings
  - Standard multiplayer rules
  - Track all stats for tournament aggregation
- [ ] Mid-game disconnect handling
  - Auto-forfeit after 5 minutes of inactivity
  - Award win to present player
  - Advance bracket automatically

### Tournament Statistics

- [ ] Per-tournament stats tracking
  - Games played
  - Points per round (PPR)
  - Total points scored
  - Apollo 13 count
  - Win-loss record
- [ ] Stats aggregation from linked games
- [ ] Final standings display after tournament completion
  - Podium animation for top 3
  - Full leaderboard with stats
  - Sortable by different metrics

### Player Profile Integration

- [ ] Tournament history section on user profile
  - List of tournaments participated in
  - Display placement (1st, 2nd, 3rd, etc.)
  - Show tournament name and date
  - Format: "3rd place in Claude's 2025 SkrollrDerby"
- [ ] Tournament stats summary
  - Total tournaments played
  - Best placement
  - Average placement
  - Tournament wins

### Tournament Manager Component

- [ ] TournamentManager class (similar to LobbyManager pattern)
  - Tournament creation and code generation
  - Player registration/removal
  - Bracket generation and advancement
  - Match coordination
  - Real-time status sync via Supabase channels
- [ ] Tournament state management
  - Active tournament context
  - Current match tracking
  - Bracket state updates
- [ ] Message types for tournament events
  - Player joined/left
  - Tournament started
  - Match completed
  - Round advanced
  - Tournament completed

### Edge Case Handling

- [ ] Tournament abandonment handling
  - Creator leaves during registration → designate new creator
  - Creator leaves during tournament → continue with remaining players
  - Multiple players leave → tournament cancellation threshold (e.g., <50% remain)
- [ ] Long-running tournament persistence
  - Save all state to database
  - Resume tournament after app restart
  - Handle tournaments spanning hours/days
- [ ] Network issues during tournament
  - Reconnection handling
  - State recovery from database
  - Forfeit rules for extended disconnects

### UI Components

- [ ] TournamentButton component (lobby bottom bar)
- [ ] TournamentEntryScreen component
- [ ] TournamentCreationForm component
- [ ] TournamentLobby component (registration phase)
- [ ] BracketVisualization component
- [ ] TournamentMatchCard component
- [ ] TournamentStandingsScreen component
- [ ] TournamentHistoryWidget component (for profile)

### Future Enhancements (Post-V1)

- [ ] Seeding options (random vs. by player ELO/rating)
- [ ] Best-of-3 finals
- [ ] Spectator chat per tournament
- [ ] Tournament badges ("Champion" badge on profile)
- [ ] Tournament leaderboards ("Most Apollo 13s in a tournament")
- [ ] Scheduled tournaments with notifications
- [ ] Swiss system format option (non-elimination)
- [ ] Double-elimination bracket option

## Technical Notes

**Estimated Implementation**: ~1,000 lines of new code, 2-3 days focused work

**Key Dependencies**:
- Reuse existing LobbyManager pattern for real-time sync
- Leverage existing multiplayer game infrastructure
- Use existing SupabaseRepo patterns for database operations

