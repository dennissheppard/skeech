# Round-Robin Tournament Implementation Plan

## Overview

This document outlines the implementation plan for adding **Round-Robin tournaments** as an alternative to the current single-elimination bracket format.

### What is Round-Robin?

- **Round-Robin**: Every player plays against every other player exactly once
- **Winner Determination**: Player with the most wins (or best record) wins the tournament
- **Tiebreakers**: Head-to-head record, point differential, total points scored, etc.
- **Use Case**: Better for smaller groups (4-8 players) where you want everyone to play multiple matches

### Current vs. Round-Robin

| Feature | Current (Bracket) | Round-Robin |
|---------|------------------|-------------|
| Format | Single-elimination | Everyone plays everyone |
| Matches per player | log₂(n) matches (3-4 for 8 players) | n-1 matches (7 for 8 players) |
| One loss and out | Yes | No - play all matches |
| Duration | Shorter (parallel rounds) | Longer (more total matches) |
| Fairness | Bracket seeding matters | Everyone plays same opponents |
| UI | Bracket tree visualization | Standings table |

---

## 1. Database Schema Changes

### 1.1 Add Tournament Type Column

**Migration**: `migrations/0005_add_round_robin.sql`

```sql
-- Add tournament_type column to tournaments table
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'tournament_type') THEN
        CREATE TYPE public.tournament_type AS ENUM ('bracket', 'round_robin');
    END IF;
END$$;

ALTER TABLE public.tournaments
    ADD COLUMN IF NOT EXISTS tournament_type public.tournament_type NOT NULL DEFAULT 'bracket';

COMMENT ON COLUMN public.tournaments.tournament_type IS 'Type of tournament: bracket (single-elimination) or round_robin (everyone plays everyone)';

-- Add round_robin_data column for round-robin specific state
ALTER TABLE public.tournaments
    ADD COLUMN IF NOT EXISTS round_robin_data jsonb;

COMMENT ON COLUMN public.tournaments.round_robin_data IS 'Round-robin schedule, standings, and tiebreaker data';

-- Create index for efficient tournament type queries
CREATE INDEX IF NOT EXISTS idx_tournaments_type ON public.tournaments(tournament_type);
```

### 1.2 Round-Robin Data Structure

The `round_robin_data` JSONB column will store:

```typescript
type RoundRobinData = {
  // Match schedule: all pairings generated at tournament start
  schedule: Array<{
    matchIndex: number;           // Unique match identifier (1-based)
    round: number;                // Which "round" of play (for grouping/display)
    playerA: {
      userId: string;
      seed: number;
    };
    playerB: {
      userId: string;
      seed: number;
    };
    result?: {
      aScore: number;
      bScore: number;
      winnerUserId: string;
      completedAt: string;        // ISO timestamp
    } | null;
  }>;

  // Current standings (recalculated after each match)
  standings: Array<{
    userId: string;
    wins: number;
    losses: number;
    pointsFor: number;            // Total points scored
    pointsAgainst: number;        // Total points allowed
    pointDifferential: number;    // pointsFor - pointsAgainst
    matchesPlayed: number;
    rank: number;                 // 1-based ranking
  }>;

  // Tiebreaker configuration
  tiebreakers: Array<'wins' | 'head_to_head' | 'point_differential' | 'points_for'>;

  // Metadata
  generatedAt: string;
  completedMatchCount: number;
  totalMatchCount: number;
};
```

---

## 2. Match Scheduling Algorithm

### 2.1 Round-Robin Pairing Generator

Create `src/tournaments/RoundRobinScheduler.ts`:

```typescript
/**
 * Generates a round-robin schedule where every player plays every other player once.
 * Uses the "circle method" for fair scheduling.
 *
 * @param players - Array of player objects with userId and seed
 * @returns Array of matches organized by rounds
 */
export function generateRoundRobinSchedule(
  players: Array<{ userId: string; seed: number }>
): Array<{ matchIndex: number; round: number; playerA: any; playerB: any }> {
  const n = players.length;
  if (n < 2) throw new Error('Need at least 2 players for round-robin');

  const matches: Array<any> = [];
  let matchIndex = 1;

  // For odd number of players, add a "BYE" placeholder
  const roster = [...players];
  if (n % 2 === 1) {
    roster.push({ userId: 'BYE', seed: 0 });
  }

  const numPlayers = roster.length;
  const numRounds = numPlayers - 1;
  const matchesPerRound = numPlayers / 2;

  // Circle method: fix one player, rotate others
  for (let round = 0; round < numRounds; round++) {
    for (let match = 0; match < matchesPerRound; match++) {
      let home = (round + match) % (numPlayers - 1);
      let away = (numPlayers - 1 - match + round) % (numPlayers - 1);

      // Last player (index numPlayers-1) always stays fixed
      if (match === 0) {
        away = numPlayers - 1;
      }

      const playerA = roster[home];
      const playerB = roster[away];

      // Skip BYE matches
      if (playerA.userId === 'BYE' || playerB.userId === 'BYE') continue;

      matches.push({
        matchIndex: matchIndex++,
        round: round + 1,
        playerA: { userId: playerA.userId, seed: playerA.seed },
        playerB: { userId: playerB.userId, seed: playerB.seed },
        result: null
      });
    }
  }

  return matches;
}
```

### 2.2 Why Circle Method?

The circle method ensures:
- **Fairness**: Each player has roughly equal home/away balance
- **No consecutive matches**: Players don't play back-to-back if possible
- **Parallel play**: Multiple matches can happen simultaneously per round

**Example for 4 players**:
```
Round 1: (1 vs 4), (2 vs 3)
Round 2: (1 vs 3), (4 vs 2)
Round 3: (1 vs 2), (3 vs 4)
```

---

## 3. Standings Calculation & Tiebreakers

### 3.1 Standings Calculator

Create `src/tournaments/RoundRobinStandings.ts`:

```typescript
export type StandingsEntry = {
  userId: string;
  wins: number;
  losses: number;
  pointsFor: number;
  pointsAgainst: number;
  pointDifferential: number;
  matchesPlayed: number;
  rank: number;
};

export type TiebreakerRule = 'wins' | 'head_to_head' | 'point_differential' | 'points_for';

/**
 * Calculates current standings from completed matches
 */
export function calculateStandings(
  players: Array<{ userId: string; seed: number }>,
  matches: Array<{ playerA: any; playerB: any; result?: any }>,
  tiebreakers: TiebreakerRule[] = ['wins', 'head_to_head', 'point_differential', 'points_for']
): StandingsEntry[] {
  // Initialize standings for all players
  const standings = new Map<string, StandingsEntry>();
  for (const p of players) {
    standings.set(p.userId, {
      userId: p.userId,
      wins: 0,
      losses: 0,
      pointsFor: 0,
      pointsAgainst: 0,
      pointDifferential: 0,
      matchesPlayed: 0,
      rank: 0
    });
  }

  // Process completed matches
  for (const match of matches) {
    if (!match.result) continue;

    const { playerA, playerB, result } = match;
    const aEntry = standings.get(playerA.userId)!;
    const bEntry = standings.get(playerB.userId)!;

    aEntry.matchesPlayed++;
    bEntry.matchesPlayed++;
    aEntry.pointsFor += result.aScore;
    aEntry.pointsAgainst += result.bScore;
    bEntry.pointsFor += result.bScore;
    bEntry.pointsAgainst += result.aScore;

    if (result.winnerUserId === playerA.userId) {
      aEntry.wins++;
      bEntry.losses++;
    } else {
      bEntry.wins++;
      aEntry.losses++;
    }

    aEntry.pointDifferential = aEntry.pointsFor - aEntry.pointsAgainst;
    bEntry.pointDifferential = bEntry.pointsFor - bEntry.pointsAgainst;
  }

  // Sort by tiebreakers
  const sorted = Array.from(standings.values()).sort((a, b) => {
    for (const rule of tiebreakers) {
      if (rule === 'wins') {
        if (b.wins !== a.wins) return b.wins - a.wins;
      } else if (rule === 'point_differential') {
        if (b.pointDifferential !== a.pointDifferential) {
          return b.pointDifferential - a.pointDifferential;
        }
      } else if (rule === 'points_for') {
        if (b.pointsFor !== a.pointsFor) return b.pointsFor - a.pointsFor;
      } else if (rule === 'head_to_head') {
        // Head-to-head: if only 2 players tied, check their direct matchup
        const headToHead = resolveHeadToHead(a.userId, b.userId, matches);
        if (headToHead !== 0) return headToHead;
      }
    }
    return 0;
  });

  // Assign ranks
  sorted.forEach((entry, idx) => {
    entry.rank = idx + 1;
  });

  return sorted;
}

/**
 * Resolves head-to-head between two players
 * Returns: negative if A > B, positive if B > A, 0 if no direct result or tied
 */
function resolveHeadToHead(
  userIdA: string,
  userIdB: string,
  matches: Array<any>
): number {
  const h2h = matches.find(m =>
    (m.playerA.userId === userIdA && m.playerB.userId === userIdB) ||
    (m.playerA.userId === userIdB && m.playerB.userId === userIdA)
  );

  if (!h2h?.result) return 0;

  if (h2h.result.winnerUserId === userIdA) return -1;
  if (h2h.result.winnerUserId === userIdB) return 1;
  return 0;
}
```

### 3.2 Tiebreaker Priority

Standard tiebreaker order:
1. **Wins** - Most wins wins
2. **Head-to-head** - Direct matchup result (only for 2-player ties)
3. **Point differential** - (Points scored - Points allowed)
4. **Total points** - Most points scored

---

## 4. UI Changes - Standings View

### 4.1 Create StandingsView Component

Create `src/tournaments/StandingsView.ts`:

```typescript
export type StandingsViewEntry = {
  userId: string;
  userName: string;
  rank: number;
  wins: number;
  losses: number;
  pointsFor: number;
  pointsAgainst: number;
  pointDifferential: number;
  matchesPlayed: number;
  isCurrentUser?: boolean;
};

export class StandingsView {
  private root!: HTMLDivElement;

  public mount(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'tourney-standings-viewport';
    parent.appendChild(this.root);
  }

  public render(
    standings: StandingsViewEntry[],
    totalMatches: number,
    currentUserId?: string
  ) {
    const html = `
      <div class="tourney-standings-container">
        <div class="tourney-standings-header">
          <div class="tourney-standings-title">Standings</div>
          <div class="tourney-standings-subtitle">
            ${standings[0]?.matchesPlayed || 0} of ${totalMatches} matches completed
          </div>
        </div>

        <table class="tourney-standings-table">
          <thead>
            <tr>
              <th>Rank</th>
              <th>Player</th>
              <th>W-L</th>
              <th>PF</th>
              <th>PA</th>
              <th>Diff</th>
            </tr>
          </thead>
          <tbody>
            ${standings.map(entry => `
              <tr class="${entry.userId === currentUserId ? 'current-user' : ''}">
                <td class="rank-col">${entry.rank}</td>
                <td class="name-col">${entry.userName}</td>
                <td class="record-col">${entry.wins}-${entry.losses}</td>
                <td class="pf-col">${entry.pointsFor}</td>
                <td class="pa-col">${entry.pointsAgainst}</td>
                <td class="diff-col ${entry.pointDifferential >= 0 ? 'positive' : 'negative'}">
                  ${entry.pointDifferential >= 0 ? '+' : ''}${entry.pointDifferential}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>

        ${this.renderLegend()}
      </div>
    `;

    this.root.innerHTML = html;
  }

  private renderLegend(): string {
    return `
      <div class="tourney-standings-legend">
        <div class="legend-item"><strong>W-L:</strong> Win-Loss Record</div>
        <div class="legend-item"><strong>PF:</strong> Points For (scored)</div>
        <div class="legend-item"><strong>PA:</strong> Points Against (allowed)</div>
        <div class="legend-item"><strong>Diff:</strong> Point Differential (PF - PA)</div>
      </div>
    `;
  }

  public destroy() {
    if (this.root?.parentElement) {
      this.root.parentElement.removeChild(this.root);
    }
  }
}
```

### 4.2 CSS Styling

Add to `src/Renderer.css`:

```css
/* Round-Robin Standings Table */
.tourney-standings-viewport {
  width: 100%;
  height: 100%;
  overflow-y: auto;
  padding: 20px;
  box-sizing: border-box;
}

.tourney-standings-container {
  max-width: 800px;
  margin: 0 auto;
}

.tourney-standings-header {
  text-align: center;
  margin-bottom: 30px;
}

.tourney-standings-title {
  font-size: 28px;
  font-weight: bold;
  color: #333;
  margin-bottom: 8px;
}

.tourney-standings-subtitle {
  font-size: 16px;
  color: #666;
}

.tourney-standings-table {
  width: 100%;
  border-collapse: collapse;
  background: white;
  border-radius: 8px;
  overflow: hidden;
  box-shadow: 0 2px 8px rgba(0,0,0,0.1);
}

.tourney-standings-table thead {
  background: #2c3e50;
  color: white;
}

.tourney-standings-table th {
  padding: 12px 16px;
  text-align: left;
  font-weight: 600;
  font-size: 14px;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.tourney-standings-table td {
  padding: 12px 16px;
  border-bottom: 1px solid #ecf0f1;
}

.tourney-standings-table tbody tr:hover {
  background: #f8f9fa;
}

.tourney-standings-table tbody tr.current-user {
  background: #e3f2fd;
  font-weight: 600;
}

.tourney-standings-table tbody tr.current-user:hover {
  background: #bbdefb;
}

.rank-col {
  font-weight: bold;
  color: #2c3e50;
  text-align: center;
  width: 60px;
}

.name-col {
  font-weight: 500;
  color: #333;
  width: 200px;
}

.record-col {
  text-align: center;
  font-weight: 600;
  color: #27ae60;
  width: 80px;
}

.pf-col, .pa-col, .diff-col {
  text-align: center;
  width: 80px;
}

.diff-col.positive {
  color: #27ae60;
  font-weight: 600;
}

.diff-col.negative {
  color: #e74c3c;
  font-weight: 600;
}

.tourney-standings-legend {
  margin-top: 20px;
  padding: 16px;
  background: #f8f9fa;
  border-radius: 8px;
  font-size: 14px;
  color: #666;
}

.tourney-standings-legend .legend-item {
  margin-bottom: 4px;
}

.tourney-standings-legend strong {
  color: #333;
  margin-right: 4px;
}
```

---

## 5. Controller Logic Updates

### 5.1 Extend TournamentLobbyController

Modify `src/tournaments/TournamentLobbyController.ts`:

```typescript
// Add to constructor dependencies
private tournamentType: 'bracket' | 'round_robin' = 'bracket';
private roundRobinData: any = null;
private standingsView: StandingsView | null = null;

// New method: Open tournament and detect type
public async open(tournamentId: string, currentUserId: string) {
  // ... existing code ...

  const t = await this.deps.getTournamentById(tournamentId);
  this.tournamentType = t?.tournament_type || 'bracket';

  if (this.tournamentType === 'round_robin') {
    this.roundRobinData = t?.round_robin_data || null;
    // Show round-robin UI instead of bracket
    await this.openRoundRobin(t);
  } else {
    // Existing bracket logic
    await this.openBracket(t);
  }
}

// New method: Handle round-robin tournament display
private async openRoundRobin(tournament: any) {
  const players = await this.loadPlayers();

  if (tournament.status === 'registration') {
    // Show player list with Start button
    this.view.show({
      tournamentName: this.name,
      isCreator: this.isCreator,
      players,
      code: this.joinCode,
      status: 'registration'
    });
    return;
  }

  // Tournament started - show standings
  const rrData = this.roundRobinData;
  if (!rrData) throw new Error('Round-robin data missing');

  const standings = rrData.standings || [];
  const resolver = await this.buildNameResolver(null);

  // Convert to view model
  const standingsVM = standings.map((s: any) => ({
    ...s,
    userName: resolver(s.userId),
    isCurrentUser: s.userId === this.currentUserId
  }));

  // Mount standings view
  this.standingsView = new StandingsView();
  const standingsHost = document.getElementById('tourneyStandings');
  if (standingsHost) {
    this.standingsView.mount(standingsHost);
    this.standingsView.render(
      standingsVM,
      rrData.totalMatchCount,
      this.currentUserId
    );
  }
}
```

### 5.2 Add Repository Methods

Add to `src/data.ts` (SupabaseRepo class):

```typescript
/**
 * Starts a round-robin tournament by generating the match schedule
 */
async startRoundRobinTournament(tournamentId: string): Promise<any> {
  const players = await this.listTournamentPlayers(tournamentId);
  players.sort((a, b) => (a.seed ?? 0) - (b.seed ?? 0));

  const seededPlayers = players.filter(p => (p.seed ?? 0) > 0);

  // Generate round-robin schedule
  const schedule = generateRoundRobinSchedule(
    seededPlayers.map(p => ({ userId: p.user_id, seed: p.seed! }))
  );

  // Initialize empty standings
  const standings = seededPlayers.map(p => ({
    userId: p.user_id,
    wins: 0,
    losses: 0,
    pointsFor: 0,
    pointsAgainst: 0,
    pointDifferential: 0,
    matchesPlayed: 0,
    rank: 0
  }));

  const roundRobinData = {
    schedule,
    standings,
    tiebreakers: ['wins', 'head_to_head', 'point_differential', 'points_for'],
    generatedAt: new Date().toISOString(),
    completedMatchCount: 0,
    totalMatchCount: schedule.length
  };

  const { data, error } = await sb
    .from('tournaments')
    .update({
      status: 'in_progress',
      started_at: new Date().toISOString(),
      round_robin_data: roundRobinData
    })
    .eq('id', tournamentId)
    .select('*')
    .single();

  if (error) throw error;
  return data;
}

/**
 * Records a round-robin match result and updates standings
 */
async recordRoundRobinMatchResult(params: {
  tournamentId: string;
  matchIndex: number;
  aScore: number;
  bScore: number;
  winnerUserId: string;
}): Promise<any> {
  const { tournamentId, matchIndex, aScore, bScore, winnerUserId } = params;

  const t = await this.getTournamentById(tournamentId);
  if (!t || !t.round_robin_data) throw new Error('Round-robin tournament not found');

  const rrData = { ...t.round_robin_data };

  // Find and update match
  const match = rrData.schedule.find((m: any) => m.matchIndex === matchIndex);
  if (!match) throw new Error('Match not found in schedule');

  match.result = {
    aScore,
    bScore,
    winnerUserId,
    completedAt: new Date().toISOString()
  };

  rrData.completedMatchCount = (rrData.completedMatchCount || 0) + 1;

  // Recalculate standings
  const players = await this.listTournamentPlayers(tournamentId);
  rrData.standings = calculateStandings(
    players.map(p => ({ userId: p.user_id, seed: p.seed! })),
    rrData.schedule,
    rrData.tiebreakers
  );

  // Check if tournament is complete
  const isComplete = rrData.completedMatchCount >= rrData.totalMatchCount;

  const update: any = {
    round_robin_data: rrData
  };

  if (isComplete) {
    update.status = 'completed';
    update.completed_at = new Date().toISOString();

    // Set final placements in tournament_players
    for (let i = 0; i < rrData.standings.length; i++) {
      const standing = rrData.standings[i];
      await sb
        .from('tournament_players')
        .update({ placement: standing.rank })
        .eq('tournament_id', tournamentId)
        .eq('user_id', standing.userId);
    }
  }

  const { data, error } = await sb
    .from('tournaments')
    .update(update)
    .eq('id', tournamentId)
    .select('*')
    .single();

  if (error) throw error;
  return data;
}
```

---

## 6. Tournament Creation UI

### 6.1 Add Tournament Type Selection

Modify the tournament creation modal to include type selection:

```typescript
// In Renderer.tsx or tournament creation modal
showCreateTournamentModal(currentUser: IUser, onCreate: (name: string, maxPlayers: number, type: 'bracket' | 'round_robin') => void) {
  const html = `
    <div class="modal-backdrop">
      <div class="modal-content">
        <h2>Create Tournament</h2>

        <label>Tournament Name</label>
        <input type="text" id="tourneyName" placeholder="My Awesome Tournament" />

        <label>Max Players</label>
        <input type="number" id="tourneyMaxPlayers" min="2" max="16" value="8" />

        <label>Tournament Type</label>
        <select id="tourneyType">
          <option value="bracket">Bracket (Single Elimination)</option>
          <option value="round_robin">Round-Robin (Everyone plays everyone)</option>
        </select>

        <div class="tourney-type-info" id="tourneyTypeInfo">
          <strong>Bracket:</strong> Fast, players eliminated after one loss. Best for larger groups.
        </div>

        <div class="modal-actions">
          <button id="tourneyCreateBtn">Create</button>
          <button id="tourneyCancelBtn">Cancel</button>
        </div>
      </div>
    </div>
  `;

  // Add event listener to show different info based on selection
  const typeSelect = document.getElementById('tourneyType');
  typeSelect?.addEventListener('change', (e) => {
    const info = document.getElementById('tourneyTypeInfo');
    const type = (e.target as HTMLSelectElement).value;

    if (type === 'bracket') {
      info.innerHTML = '<strong>Bracket:</strong> Fast, players eliminated after one loss. Best for larger groups.';
    } else {
      info.innerHTML = '<strong>Round-Robin:</strong> Everyone plays everyone once. Best for 4-8 players.';
    }
  });
}
```

### 6.2 Update Tournament Creation Logic

```typescript
async createTournament(name: string, maxPlayers: number, type: 'bracket' | 'round_robin') {
  const joinCode = this.randomSix();
  const { data, error } = await sb.from('tournaments').insert({
    name,
    join_code: joinCode,
    creator_id: this.currentUser.id,
    max_players: maxPlayers,
    status: 'registration',
    tournament_type: type  // NEW: Add type
  }).select('*').single();

  if (error) throw error;
  return data;
}
```

---

## 7. Match Coordination

### 7.1 Starting Matches

Round-robin matches are coordinated the same way as bracket matches, but selection comes from the schedule instead of bracket tree:

```typescript
// In TournamentLobbyController.ts
private async handleMatchClick(info: { matchIndex: number }) {
  if (this.tournamentType === 'round_robin') {
    const match = this.roundRobinData.schedule.find((m: any) => m.matchIndex === info.matchIndex);
    if (!match) return;

    // Check if user is one of the players
    const isPlayerA = match.playerA.userId === this.currentUserId;
    const isPlayerB = match.playerB.userId === this.currentUserId;

    if (!isPlayerA && !isPlayerB) {
      // Observer mode
      await this.observeRoundRobinMatch(match);
      return;
    }

    // Player mode
    const opponentId = isPlayerA ? match.playerB.userId : match.playerA.userId;
    await this.deps.showStartMatchModal({
      meId: this.currentUserId,
      opponentId,
      title: `Round-Robin Match ${match.matchIndex}`,
      tournamentId: this.tournamentId,
      round: match.round,
      matchIndex: match.matchIndex
    });
  }
}
```

### 7.2 Recording Results

When a round-robin match completes, call `recordRoundRobinMatchResult` instead of `recordTournamentMatchResult`.

---

## 8. Integration Points

### 8.1 Files to Modify

| File | Changes |
|------|---------|
| `migrations/0005_add_round_robin.sql` | **NEW** - Add tournament_type and round_robin_data columns |
| `src/data.ts` | Add `startRoundRobinTournament()`, `recordRoundRobinMatchResult()` |
| `src/tournaments/RoundRobinScheduler.ts` | **NEW** - Schedule generation algorithm |
| `src/tournaments/RoundRobinStandings.ts` | **NEW** - Standings calculation and tiebreakers |
| `src/tournaments/StandingsView.ts` | **NEW** - Standings table UI component |
| `src/tournaments/TournamentLobbyController.ts` | Add round-robin logic branches throughout |
| `src/tournaments/TournamentLobbyView.ts` | Add standings host element to template |
| `src/Renderer.tsx` | Update tournament creation modal |
| `src/Renderer.css` | Add standings table styles |
| `src/index.tsx` | Update `finishGameSave()` to call correct result recording method |

### 8.2 Conditional Logic Pattern

Throughout the controller, use this pattern:

```typescript
if (this.tournamentType === 'bracket') {
  // Existing bracket logic
} else if (this.tournamentType === 'round_robin') {
  // New round-robin logic
}
```

---

## 9. Testing Checklist

### 9.1 Round-Robin Functionality

- [ ] Create round-robin tournament (2, 4, 5, 8 players)
- [ ] Verify schedule generation (all pairings present, no duplicates)
- [ ] Start tournament and verify standings initialize correctly
- [ ] Play matches and verify standings update after each result
- [ ] Test tiebreaker scenarios (equal wins, head-to-head)
- [ ] Verify tournament completes when all matches done
- [ ] Test with odd number of players (BYE handling)
- [ ] Observer mode for non-participants

### 9.2 Regression Testing

- [ ] Existing bracket tournaments still work
- [ ] Switching between bracket and standings view
- [ ] Tournament leave/rejoin
- [ ] Realtime updates via Supabase channels
- [ ] Tournament awards and stats tracking

### 9.3 Edge Cases

- [ ] Concurrent match completion (race conditions)
- [ ] Tournament abandoned mid-way
- [ ] Player disconnects during match
- [ ] Tiebreaker with 3+ players at same record

---

## 10. Future Enhancements

### 10.1 Phase 2 Features

1. **Double Round-Robin**: Each player plays every other player twice
2. **Swiss System**: Hybrid format where players with similar records face each other
3. **Group Stage + Bracket**: Round-robin groups, then top N advance to bracket
4. **Custom Tiebreaker Configuration**: Let tournament creator choose tiebreaker order
5. **Live Match Feed**: Show ongoing matches with live scores on standings page
6. **Match History**: Show completed match results with expandable details

### 10.2 UI Enhancements

1. **Schedule View**: Calendar-style view showing all upcoming matches
2. **Match Cards**: Click match to see detailed box score
3. **Player Profile**: Click player in standings to see their match history
4. **Animated Standings Updates**: Smooth transitions when rankings change
5. **Export Standings**: Download as CSV or share image

### 10.3 Performance Optimizations

1. **Lazy Load Matches**: Only fetch match details when clicked
2. **Optimistic Updates**: Update UI before server response
3. **Standings Caching**: Cache standings calculation for 30s
4. **Batch Match Recording**: Allow recording multiple match results at once

---

## 11. Implementation Order

Recommended order of implementation for a future developer:

### Step 1: Database (1 day)
1. Create migration file
2. Run migration on dev environment
3. Test column additions and JSONB operations

### Step 2: Core Logic (2 days)
1. Implement `RoundRobinScheduler.ts`
2. Implement `RoundRobinStandings.ts`
3. Add unit tests for both

### Step 3: Repository Layer (1 day)
1. Add `startRoundRobinTournament()`
2. Add `recordRoundRobinMatchResult()`
3. Test with mock data

### Step 4: UI Components (2 days)
1. Create `StandingsView.ts`
2. Add CSS styling
3. Test rendering with mock standings

### Step 5: Controller Integration (2 days)
1. Update `TournamentLobbyController` with type detection
2. Add round-robin branches
3. Wire up match clicks and result recording

### Step 6: Creation Flow (1 day)
1. Update tournament creation modal
2. Add type selection dropdown
3. Test end-to-end tournament creation

### Step 7: Testing & Polish (2 days)
1. Manual testing of all flows
2. Fix bugs and edge cases
3. Add loading states and error handling

**Total Estimated Time: 11 days**

---

## 12. Questions for Product Owner

Before implementation, clarify:

1. **Match Ordering**: Should matches be suggested in round order, or can players pick any unplayed match?
2. **Parallel Play**: Can multiple matches happen simultaneously, or must they be sequential?
3. **Incomplete Tournaments**: What happens if a round-robin tournament is never finished?
4. **Tiebreaker Visibility**: Should we show tiebreaker info in the standings table?
5. **Match Rematch**: Should players be able to replay completed matches (for practice)?
6. **Forfeit Handling**: If a player forfeits, do they get 0 points or is the match counted as a loss?
7. **Max Player Limit**: What's the reasonable max for round-robin? (8 players = 28 matches, 10 = 45 matches)

---

## Summary

This plan provides a complete blueprint for adding round-robin tournaments to the Skeech game. The architecture parallels the existing bracket system while introducing new components (scheduler, standings calculator, standings view) that are self-contained and testable.

The key design decisions:
- **Additive, not replacement**: Bracket tournaments remain unchanged
- **Type detection**: Controller branches on `tournament_type` column
- **Schedule pre-generation**: All matches generated at start, not on-demand
- **Standings recalculation**: After each match, fully recalculate standings (simple, correct, fast enough for <16 players)
- **Parallel structure**: Round-robin data in separate JSONB column, doesn't interfere with bracket_data

Good luck with the implementation! 🎯
