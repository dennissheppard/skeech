# Game Boxscore Reconstruction

## Overview

Reconstruct complete game history from player roll histories (`p1_roll_history` and `p2_roll_history`) stored in the database. This allows displaying a round-by-round scoring summary similar to a baseball inning-by-inning boxscore.

## Key Insight

Phase transitions are **deterministic** based on scores:
- **Normal → Retribution**: When P1 reaches 21 (P2 gets one turn to tie)
- **Retribution → Sudden Death**: When P2 also reaches 21
- **Sudden Death ends**: When one player scores more in a round (SD scores reset each round)

## Data Structure

```typescript
interface RoundSummary {
  phase: 'normal' | 'retribution' | 'sudden_death';
  round: number;
  suddenDeathRound?: number;
  p1Rolls?: number[];
  p2Rolls?: number[];
  p1Points: number;
  p2Points: number;
  p1CumulativeScore: number;
  p2CumulativeScore: number;
  p1Skeech?: boolean;
  p2Skeech?: boolean;
  busts?: Array<{ player: 1 | 2; from: number; to: number }>;
  winner?: 1 | 2;
}
```

## Algorithm

### Core Reconstruction Logic

```typescript
function reconstructGame(p1Rolls: number[], p2Rolls: number[]): RoundSummary[] {
  const summaries: RoundSummary[] = [];
  let p1Idx = 0, p2Idx = 0;
  let p1Score = 0, p2Score = 0;
  let phase: 'normal' | 'retribution' | 'sudden_death' = 'normal';
  let round = 1;
  let sdRound = 0;

  while (p1Idx < p1Rolls.length || p2Idx < p2Rolls.length) {
    if (phase === 'normal') {
      // P1's turn (4 balls or remaining)
      const p1Turn = p1Rolls.slice(p1Idx, p1Idx + 4);
      p1Idx += p1Turn.length;
      const p1Points = sum(p1Turn);
      const p1IsSkeech = isSkeech(p1Turn);

      // Skeech sets total to 21, otherwise add points
      if (p1IsSkeech) {
        p1Score = 21;
      } else {
        p1Score += p1Points;
      }

      const p1Busted = p1Score > 21;
      if (p1Busted) p1Score = 15;

      // P2's turn (4 balls or remaining)
      const p2Turn = p2Rolls.slice(p2Idx, p2Idx + 4);
      p2Idx += p2Turn.length;
      const p2Points = sum(p2Turn);
      const p2IsSkeech = isSkeech(p2Turn);

      // Skeech sets total to 21, otherwise add points
      if (p2IsSkeech) {
        p2Score = 21;
      } else {
        p2Score += p2Points;
      }

      const p2Busted = p2Score > 21;
      if (p2Busted) p2Score = 15;

      summaries.push({
        phase: 'normal',
        round,
        p1Rolls: p1Turn,
        p2Rolls: p2Turn,
        p1Points,
        p2Points,
        p1CumulativeScore: p1Score,
        p2CumulativeScore: p2Score,
        p1Skeech: p1IsSkeech,
        p2Skeech: p2IsSkeech,
        busts: [
          ...(p1Busted ? [{ player: 1 as const, from: p1Score + p1Points, to: 15 }] : []),
          ...(p2Busted ? [{ player: 2 as const, from: p2Score + p2Points, to: 15 }] : [])
        ]
      });

      // Check for phase transition
      if (p1Score === 21 && p2Score < 21) {
        phase = 'retribution';
      } else if (p1Score === 21 && p2Score === 21) {
        phase = 'sudden_death';
        sdRound = 1;
      }

      round++;

    } else if (phase === 'retribution') {
      // P2 gets one turn to tie
      const p2Turn = p2Rolls.slice(p2Idx, p2Idx + 4);
      p2Idx += p2Turn.length;
      const p2Points = sum(p2Turn);
      const p2IsSkeech = isSkeech(p2Turn);

      // Skeech sets total to 21, otherwise add points
      if (p2IsSkeech) {
        p2Score = 21;
      } else {
        p2Score += p2Points;
      }

      const p2Busted = p2Score > 21;
      if (p2Busted) p2Score = 15;

      summaries.push({
        phase: 'retribution',
        round,
        p2Rolls: p2Turn,
        p1Points: 0,
        p2Points,
        p1CumulativeScore: p1Score,
        p2CumulativeScore: p2Score,
        p2Skeech: p2IsSkeech,
        busts: p2Busted ? [{ player: 2, from: p2Score + p2Points, to: 15 }] : [],
        winner: p2Score === 21 ? undefined : 1
      });

      if (p2Score === 21) {
        phase = 'sudden_death';
        sdRound = 1;
      }

      round++;

    } else { // sudden_death
      // Both players play, then compare (SD scores reset each round)
      const p1Turn = p1Rolls.slice(p1Idx, p1Idx + 4);
      p1Idx += p1Turn.length;
      const p1IsSkeech = isSkeech(p1Turn);
      const p1SDPoints = p1IsSkeech ? 21 : sum(p1Turn); // Skeech in SD = 21 points

      const p2Turn = p2Rolls.slice(p2Idx, p2Idx + 4);
      p2Idx += p2Turn.length;
      const p2IsSkeech = isSkeech(p2Turn);
      const p2SDPoints = p2IsSkeech ? 21 : sum(p2Turn); // Skeech in SD = 21 points

      summaries.push({
        phase: 'sudden_death',
        round,
        suddenDeathRound: sdRound,
        p1Rolls: p1Turn,
        p2Rolls: p2Turn,
        p1Points: p1SDPoints,
        p2Points: p2SDPoints,
        p1CumulativeScore: p1Score, // Still 21
        p2CumulativeScore: p2Score, // Still 21
        p1Skeech: p1IsSkeech,
        p2Skeech: p2IsSkeech,
        winner: p1SDPoints > p2SDPoints ? 1 : p2SDPoints > p1SDPoints ? 2 : undefined
      });

      // Check for winner (or tie → continue)
      if (p1SDPoints !== p2SDPoints) {
        break; // Game over
      }

      sdRound++;
    }
  }

  return summaries;
}
```

## Display Format

### Baseball-Style Boxscore

Rounds as x-axis (like innings), totals on right end cap:

```
         R1   R2*  Ret  SD1  SD2  | Total
Player1  8    12   -    4    2    |  21
Player2  12   -    9    0    5    |  ̶2̶1̶  5  ← WINNER
```

**Display Rules:**
- Normal rounds: Show points scored that round
- Skeech rounds: Add `*` after round score (e.g., `12*`)
- Retribution: Show `-` for player who didn't play
- Sudden Death: Show SD round score (resets each round)
- Total column for SD: Show ~~21~~ (strikethrough) with SD score for that round
- Skeech in SD: Round score becomes 21 (instant win)

### Example Output

For roll histories:
```
p1: [5, 5, 5, 5, 0, 1, 0, 0, 0, 0, 1, 1, 1, 1]
p2: [3, 3, 3, 3, 3, 3, 3, 0, 0, 0, 0, 0, 5]
```

Reconstructed boxscore:
```
         R1   R2   Ret  SD1  SD2  | Total
Player1  20    1    -    2    2   |  ̶2̶1̶  2
Player2  12    -    9    0    5   |  ̶2̶1̶  5  ← WINNER
```

Breakdown:
- **R1**: P1 scores 8, P2 scores 12
- **R2**: P1 scores 12* (skeech!) → total set to 21, enters retribution
  - Rolls: [5, 3, 3, 1] (all non-zero, 3 distinct: 5,3,1)
- **Ret**: P2 scores 9 → reaches 21, enters sudden death
- **SD1**: P1 scores 4, P2 scores 0 → tied, continue
- **SD2**: P1 scores 2, P2 scores 5 → P2 wins!

## Edge Cases

### 1. Busts
Detected when cumulative score > 21 after a turn. Display with annotation:
```
         R1   R2   R3   | Total
Player1  25→15 6    -   |  21
         ^^^^ bust!
```

### 2. Variable Final Turn Length
Game can end mid-turn (e.g., P2 wins with 1 ball in sudden death). The algorithm handles this by using `slice(idx, idx + 4)` which returns remaining rolls if fewer than 4 exist.

### 3. Skeeches
**Requirements:** All 4 balls rolled, all 4 non-zero, 3+ distinct values.

**Key:** Skeech affects the **total** (set to 21), not the round score (sum of balls).

Example:
```
         R1   R2*  | Total
Player1  8    12   |  21
              ^^ skeech! (scored 12 this round, total set to 21)
```

Detection logic:
```typescript
function isSkeech(rolls: number[]): boolean {
  // Must be exactly 4 balls
  if (rolls.length !== 4) return false;

  // All 4 must be non-zero
  if (rolls.some(r => r === 0)) return false;

  // 3+ must be distinct
  const distinct = new Set(rolls);
  return distinct.size >= 3;
}
```

**Implementation:** When reconstructing, check each 4-ball turn for skeech pattern. If detected, mark the round (e.g., `isSkeech: true`) and ensure cumulative total is set to 21 (not incremented by round score).

## Implementation Notes

### Assumptions
1. **Fixed turn length**: Each turn is 4 balls (except final turn if game ends early)
2. **Alternating turns**: In normal phase, P1 and P2 alternate
3. **Deterministic phases**: Phase transitions occur exactly when scores reach thresholds

### No Additional DB Changes Required
Everything needed is already in `p1_roll_history` and `p2_roll_history` arrays.

### Rendering Considerations
- Clicking any completed match, whether tournament or multiplayer, should show a popup with the game summary
- Use fixed-width columns for alignment
- Use CSS `text-decoration: line-through` for strikethrough totals in SD
- Consider showing all 4 roll details on hover/click
- Highlight winner's row
- Show bust annotations inline or as tooltips


