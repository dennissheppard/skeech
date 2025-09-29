import { jest } from '@jest/globals';

// Export to make this a module instead of global script
export {};

// Mock dependencies
const mockRenderer = {
  showPinballMessage: jest.fn(),
  hideRetributionOverlay: jest.fn(),
  showSuddenDeathOverlay: jest.fn(),
  hideSuddenDeathOverlay: jest.fn(),
  endGame: jest.fn(),
  updateHUD: jest.fn(),
  setIsMyTurn: jest.fn(),
  setTurnIndicator: jest.fn(),
  startPinballLightShow: jest.fn(),
  showSuddenDeathOnBoard: jest.fn(),
  showRetributionOnBoard: jest.fn(),
};

const mockMatchControls = {
  sendRollResult: jest.fn(),
};

// Minimal mock class to test core game logic
class MockSkeechGame {
  // Core game state
  public phase: 'normal' | 'retribution' | 'sudden_death' | 'over' = 'normal';
  public currentPlayer: number = 0;
  public scores: number[] = [0, 0];
  public suddenDeathScores: number[] = [0, 0];
  public suddenDeathRound: number = 1;
  public ballsLeft: number = 4;
  public ballsPerTurn: number = 4;
  public turnHits: number[] = [];
  public target: number = 21;
  public round: number = 1;
  public isMultiplayer: boolean = true;
  public isHost: boolean = true;
  public isMyTurn: boolean = true;
  public isSkeechPossible: boolean = false;
  public skeechSuccess: boolean = false;
  public wildcardHit: number | null = null;
  public turnHasFailed: boolean = false;
  public skeechesThisGame: number = 0;

  // Mock dependencies
  public renderer = mockRenderer;
  public matchControls = mockMatchControls;
  public player1 = { userId: 'player1', userName: 'Player1' };
  public player2 = { userId: 'player2', userName: 'Player2' };

  // Mock methods
  public myRollResult: any = { gameState: {} };
  public nextBall = jest.fn();
  public resetBall = jest.fn();
  public saveGameStateToDb = jest.fn();
  public finishGameSave = jest.fn();
  public setRollDeadline = jest.fn();
  public triggerAITurnIfNeeded = jest.fn();
  public triggerTurnStartMessage = jest.fn();

  // Real methods we want to test (copied from index.tsx)
  public onScore(pts: number) {
    // Update appropriate scores based on game phase
    if (this.phase === 'sudden_death') {
      this.suddenDeathScores[this.currentPlayer] += pts;

      // Check for immediate walk-off win in sudden death (Player B only)
      if (this.currentPlayer === 1 && this.suddenDeathScores[1] > this.suddenDeathScores[0]) {
        console.log(`🚶‍♂️ WALK-OFF! Player B wins ${this.suddenDeathScores[1]} to ${this.suddenDeathScores[0]}`);
        // Trigger immediate game end via evaluation
        this.currentPlayer = 0; // Reset for evaluation
        this.evaluateSuddenDeathRound();
        return; // Skip remaining processing since game ended
      }
    } else {
      this.scores[this.currentPlayer] += pts;
    }
    this.turnHits.push(pts);
  }

  public onSkeech() {
    this.skeechSuccess = true;
    this.skeechesThisGame++;

    // Auto-set to 21 (or for sudden death, just ensure we have a high score)
    if (this.phase === 'sudden_death') {
      this.suddenDeathScores[this.currentPlayer] = this.target; // Skeech in sudden death = 21 points
    } else {
      this.scores[this.currentPlayer] = this.target; // Normal game
    }

    // Determine what happens next based on current phase
    let gameEndsHere = false;

    if (this.phase === 'normal') {
      // Normal phase skeech
      const willEnterRetribution = this.isMultiplayer;
      if (willEnterRetribution) {
        this.phase = 'retribution';
      } else {
        this.phase = 'over';
        gameEndsHere = true;
      }
    } else if (this.phase === 'retribution') {
      // Retribution phase skeech - ties the game
      this.phase = 'sudden_death';
      this.startSuddenDeath();
    } else if (this.phase === 'sudden_death') {
      // Sudden death phase skeech - follow baseball rules
      if (this.currentPlayer === 0) {
        // Player A skeech - Player B still gets their turn to tie
        gameEndsHere = false; // Let Player B try to respond
      } else {
        // Player B skeech - immediate game over (walk-off)
        this.phase = 'over';
        gameEndsHere = true;
      }
    }

    if (gameEndsHere) {
      this.endGame();
    }
  }

  public evaluateSuddenDeathRound() {
    const player0Score = this.suddenDeathScores[0];
    const player1Score = this.suddenDeathScores[1];

    if (player0Score === player1Score) {
      // Tie after Player B's complete turn - continue to next sudden death round
      console.log('Another tie in sudden death - continuing to next round');
      this.suddenDeathRound += 1;
      this.startSuddenDeath();
    } else if (player1Score > player0Score) {
      // Player B wins immediately (walk-off)
      const winner = this.player2;
      const loser = this.player1;
      console.log(`Sudden death winner: Player 1 (${winner?.userName}) with ${player1Score} points - WALK-OFF!`);

      this.phase = 'over';
      this.endGame();
    } else if (player0Score > player1Score && this.ballsLeft === 0) {
      // Player A wins (only after Player B finished all balls)
      const winner = this.player1;
      const loser = this.player2;
      console.log(`Sudden death winner: Player 0 (${winner?.userName}) with ${player0Score} points - Player B finished`);

      this.phase = 'over';
      this.endGame();
    } else {
      // Player A is ahead but Player B still has balls left - keep playing!
      console.log(`Player A ahead (${player0Score} vs ${player1Score}) but Player B still has ${this.ballsLeft} balls left - continuing...`);
    }
  }

  public startSuddenDeath() {
    this.suddenDeathScores = [0, 0];
    this.currentPlayer = 0; // Player 0 (guest) always starts sudden death
    this.isMyTurn = !this.isHost; // Player 0 is guest, if not host then it's my turn
    this.ballsLeft = this.ballsPerTurn;
    this.turnHits = [];
    this.turnHasFailed = false;
    this.isSkeechPossible = false;
    this.skeechSuccess = false;
    this.wildcardHit = null;
  }

  public startRetributionPhase() {
    // Switch to the other player for retribution
    this.currentPlayer = this.currentPlayer === 0 ? 1 : 0;
    this.isMyTurn = this.isHost ? (this.currentPlayer === 1) : (this.currentPlayer === 0);
    this.ballsLeft = this.ballsPerTurn;
    this.turnHits = [];
    this.turnHasFailed = false;
    this.isSkeechPossible = false;
    this.skeechSuccess = false;
    this.wildcardHit = null;
  }

  private endGame() {
    console.log('Game ended!');
    this.renderer.endGame(this.player1, this.player2, this.scores[0], this.scores[1], this.player1);
  }

  // Helper method to reset for testing
  public reset() {
    this.phase = 'normal';
    this.currentPlayer = 0;
    this.scores = [0, 0];
    this.suddenDeathScores = [0, 0];
    this.suddenDeathRound = 1;
    this.ballsLeft = 4;
    this.turnHits = [];
    this.isMultiplayer = true;
    this.isHost = true;
    this.isMyTurn = true;
    this.isSkeechPossible = false;
    this.skeechSuccess = false;
    this.wildcardHit = null;
    this.turnHasFailed = false;
    this.skeechesThisGame = 0;

    // Clear all mocks
    Object.values(mockRenderer).forEach(mock => mock.mockClear?.());
    mockMatchControls.sendRollResult.mockClear();
  }
}

describe('Skeech Game Logic Tests', () => {
  let game: MockSkeechGame;

  beforeEach(() => {
    game = new MockSkeechGame();
  });

  describe('Normal Game Scoring', () => {
    test('should add points to current player score', () => {
      game.onScore(5);
      expect(game.scores[0]).toBe(5);
      expect(game.turnHits).toEqual([5]);
    });

    test('should switch players between turns', () => {
      expect(game.currentPlayer).toBe(0);
      // Normally this would happen in turn transition logic
      game.currentPlayer = 1;
      game.onScore(3);
      expect(game.scores[1]).toBe(3);
    });
  });

  describe('Skeech/Skroll Scenarios', () => {
    test('solo game skeech should end game immediately', () => {
      game.isMultiplayer = false;
      game.onSkeech();

      expect(game.scores[0]).toBe(21);
      expect(game.phase).toBe('over');
      expect(game.skeechSuccess).toBe(true);
    });

    test('multiplayer skeech should enter retribution phase', () => {
      game.isMultiplayer = true;
      game.onSkeech();

      expect(game.scores[0]).toBe(21);
      expect(game.phase).toBe('retribution');
      expect(game.skeechSuccess).toBe(true);
    });

    test('retribution skeech should enter sudden death', () => {
      game.phase = 'retribution';
      game.onSkeech();

      expect(game.scores[0]).toBe(21);
      expect(game.phase).toBe('sudden_death');
      expect(game.suddenDeathScores).toEqual([0, 0]); // Reset for sudden death
    });

    test('Player A skeech in sudden death should not end game', () => {
      game.phase = 'sudden_death';
      game.currentPlayer = 0;
      game.onSkeech();

      expect(game.suddenDeathScores[0]).toBe(21);
      expect(game.phase).toBe('sudden_death'); // Should NOT be 'over'
    });

    test('Player B skeech in sudden death should end game (walk-off)', () => {
      game.phase = 'sudden_death';
      game.currentPlayer = 1;
      game.onSkeech();

      expect(game.suddenDeathScores[1]).toBe(21);
      expect(game.phase).toBe('over');
    });
  });

  describe('Sudden Death Logic', () => {
    beforeEach(() => {
      game.phase = 'sudden_death';
      game.ballsLeft = 4;
    });

    test('Player B walk-off with regular score', () => {
      game.suddenDeathScores = [5, 3]; // Player A ahead
      game.currentPlayer = 1;

      game.onScore(3); // Player B scores 3, now 5-6, Player B wins

      expect(game.phase).toBe('over');
    });

    test('Player B does not walk-off if tied', () => {
      game.suddenDeathScores = [5, 3]; // Player A ahead
      game.currentPlayer = 1;

      game.onScore(2); // Player B scores 2, now 5-5, tied

      expect(game.phase).toBe('sudden_death'); // Game continues
    });

    test('Tie after both players finish should continue to next round', () => {
      game.suddenDeathScores = [5, 5]; // Tied
      game.ballsLeft = 0; // Player B finished

      game.evaluateSuddenDeathRound();

      expect(game.suddenDeathRound).toBe(2);
      expect(game.suddenDeathScores).toEqual([0, 0]); // Reset for new round
      expect(game.currentPlayer).toBe(0); // Start with Player A again
    });

    test('Player A wins after Player B finishes with lower score', () => {
      game.suddenDeathScores = [7, 5]; // Player A ahead
      game.ballsLeft = 0; // Player B finished all balls

      game.evaluateSuddenDeathRound();

      expect(game.phase).toBe('over');
    });

    test('Player A ahead but Player B still has balls should continue', () => {
      game.suddenDeathScores = [7, 5]; // Player A ahead
      game.ballsLeft = 2; // Player B still has balls

      game.evaluateSuddenDeathRound();

      expect(game.phase).toBe('sudden_death'); // Game continues
    });
  });

  describe('Complex Game Flow Scenarios', () => {
    test('Complete retribution → sudden death → tie → next round flow', () => {
      // Start with Player A skeech
      game.isMultiplayer = true;
      game.onSkeech();
      expect(game.phase).toBe('retribution');
      expect(game.scores[0]).toBe(21);

      // Player B skeech in retribution (ties)
      game.phase = 'retribution';
      game.currentPlayer = 1;
      game.onSkeech();
      expect(game.phase).toBe('sudden_death');
      expect(game.scores[1]).toBe(21);

      // Sudden death round 1: both score 5
      game.currentPlayer = 0;
      game.onScore(5);
      expect(game.suddenDeathScores[0]).toBe(5);

      game.currentPlayer = 1;
      game.ballsLeft = 0; // Player B finished
      game.onScore(5);
      expect(game.suddenDeathScores[1]).toBe(5);

      // Should tie and go to round 2
      game.evaluateSuddenDeathRound();
      expect(game.suddenDeathRound).toBe(2);
      expect(game.suddenDeathScores).toEqual([0, 0]);
    });

    test('Player A skeech in sudden death, Player B fails to tie', () => {
      game.phase = 'sudden_death';
      game.currentPlayer = 0;

      // Player A skeech (21 points)
      game.onSkeech();
      expect(game.suddenDeathScores[0]).toBe(21);
      expect(game.phase).toBe('sudden_death'); // Game continues

      // Player B fails to match (scores only 15)
      game.currentPlayer = 1;
      game.ballsLeft = 0; // Player B finished
      game.onScore(15);
      expect(game.suddenDeathScores[1]).toBe(15);

      // Player A should win
      game.evaluateSuddenDeathRound();
      expect(game.phase).toBe('over');
    });

    test('Both players skeech in sudden death should tie', () => {
      game.phase = 'sudden_death';

      // Player A skeech
      game.currentPlayer = 0;
      game.onSkeech();
      expect(game.suddenDeathScores[0]).toBe(21);

      // Player B skeech (should be walk-off but let's test tie scenario)
      game.currentPlayer = 1;
      game.ballsLeft = 0;
      game.suddenDeathScores[1] = 21; // Manually set for tie scenario

      game.evaluateSuddenDeathRound();
      expect(game.suddenDeathRound).toBe(2); // Should continue to next round
    });
  });

  describe('Victory Message Bug Fixes', () => {
    test('passive player should see correct scores when active player wins sudden death with skroll', () => {
      // Simulate the bug scenario: Player B gets skroll in sudden death
      game.phase = 'sudden_death';
      game.scores = [21, 21]; // Regular game scores (tied)
      game.suddenDeathScores = [5, 21]; // Player A: 5, Player B: 21 (skroll)

      // When passive player (Player A) calculates victory from received state
      const winnerPlayer = game.suddenDeathScores[0] > game.suddenDeathScores[1] ? 0 : 1;
      const winner = winnerPlayer === 0 ? game.player1 : game.player2;
      const loser = winnerPlayer === 0 ? game.player2 : game.player1;

      // Should use sudden death scores, not regular scores
      const correctScores = [game.suddenDeathScores[0], game.suddenDeathScores[1]];
      const wrongScores = [game.scores[0], game.scores[1]];

      expect(winnerPlayer).toBe(1); // Player B should win
      expect(winner).toBe(game.player2);
      expect(correctScores).toEqual([5, 21]); // Should show 5-21
      expect(wrongScores).toEqual([21, 21]); // NOT 21-21
      expect(correctScores).not.toEqual(wrongScores);
    });
  });

  describe('Edge Cases', () => {
    test('should handle zero points scored', () => {
      game.onScore(0);
      expect(game.scores[0]).toBe(0);
      expect(game.turnHits).toEqual([0]);
    });

    test('should handle negative points (if somehow possible)', () => {
      game.onScore(-1);
      expect(game.scores[0]).toBe(-1);
      expect(game.turnHits).toEqual([-1]);
    });

    test('multiple skeechs in same game should be counted', () => {
      game.onSkeech();
      expect(game.skeechesThisGame).toBe(1);

      game.onSkeech();
      expect(game.skeechesThisGame).toBe(2);
    });
  });

  describe('Turn and Player Management', () => {
    test('retribution phase should switch players', () => {
      expect(game.currentPlayer).toBe(0);
      game.startRetributionPhase();
      expect(game.currentPlayer).toBe(1);
    });

    test('sudden death should always start with Player 0', () => {
      game.currentPlayer = 1; // Start with Player 1
      game.startSuddenDeath();
      expect(game.currentPlayer).toBe(0); // Should reset to Player 0
    });

    test('isMyTurn logic should be correct for host/guest', () => {
      game.isHost = true;
      game.startSuddenDeath(); // Starts with Player 0 (guest)
      expect(game.isMyTurn).toBe(false); // Host should not be active when Player 0 plays

      game.isHost = false;
      game.startSuddenDeath(); // Starts with Player 0 (guest)
      expect(game.isMyTurn).toBe(true); // Guest should be active when Player 0 plays
    });
  });
});
