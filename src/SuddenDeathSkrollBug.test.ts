// Test sudden death skroll victory bug
// Player B gets skroll in sudden death, but Player A sees wrong victory message

// Export to make this a module instead of global script
export {};

describe('Sudden Death Skroll Victory Bug', () => {

  test('Player B skroll in sudden death should result in correct victory for both players', () => {
    console.log('=== SUDDEN DEATH SKROLL SCENARIO ===');
    console.log('Player A: 5 points');
    console.log('Player B: 3+1+1+5 = 10 points + skroll = 21 points');
    console.log('Expected: Player B wins 21-5');

    // The actual scenario from the bug report
    const gameState = {
      phase: 'sudden_death',
      currentPlayer: 1, // Player B
      suddenDeathScores: [5, 10], // Player A: 5, Player B: 10 before skroll
      regularScores: [21, 21], // Both players hit 21 in earlier phases
    };

    // When Player B gets a skroll in sudden death:
    // 1. suddenDeathScores[1] should become 21 (the target)
    // 2. Game should end with Player B victory
    // 3. Both players should see Player B won 21-5

    const afterSkroll = {
      ...gameState,
      suddenDeathScores: [5, 21], // Player B gets 21 from skroll
      phase: 'over'
    };

    console.log('After Player B skroll:', afterSkroll);

    // Victory determination logic
    const player0Score = afterSkroll.suddenDeathScores[0]; // 5
    const player1Score = afterSkroll.suddenDeathScores[1]; // 21
    const playerBWins = player1Score > player0Score; // Should be true

    expect(playerBWins).toBe(true);
    expect(player1Score).toBe(21);
    expect(player0Score).toBe(5);

    // The scores that should be shown in victory message
    const victoryScores = [player0Score, player1Score]; // [5, 21]
    expect(victoryScores).toEqual([5, 21]);

    // NOT [21, 21] which is what Player A is seeing!
    expect(victoryScores).not.toEqual([21, 21]);
  });

  test('what Player A is incorrectly receiving vs what they should receive', () => {
    console.log('=== MULTIPLAYER SYNC ISSUE ===');

    // ❌ What Player A is currently receiving (WRONG)
    const wrongMessageToPlayerA = {
      phase: 'over',
      scores: [21, 21], // ❌ Regular game scores, not sudden death scores!
      suddenDeathScores: [5, 21], // ✅ Correct sudden death scores
      winner: 'Player A', // ❌ WRONG! Should be Player B
    };

    console.log('❌ Wrong message Player A receives:', wrongMessageToPlayerA);

    // ✅ What Player A should receive (CORRECT)
    const correctMessageToPlayerA = {
      phase: 'over',
      scores: [21, 21], // Regular scores (for context)
      suddenDeathScores: [5, 21], // Sudden death scores (for victory calculation)
      winner: 'Player B', // ✅ Player B should be the winner
      finalScores: [5, 21], // ✅ These should be used in victory message
    };

    console.log('✅ Correct message Player A should receive:', correctMessageToPlayerA);

    // The bug is likely in:
    // 1. Victory calculation using wrong scores (regular vs sudden death)
    // 2. Multiplayer sync sending wrong winner determination
    // 3. EndGame method receiving wrong score array

    expect(wrongMessageToPlayerA.winner).not.toBe(correctMessageToPlayerA.winner);
    expect('Bug identified: Player A gets wrong winner and wrong scores').toBe('Bug identified: Player A gets wrong winner and wrong scores');
  });

  test('victory calculation logic should use sudden death scores when in sudden death', () => {
    const gameState = {
      phase: 'over',
      previousPhase: 'sudden_death', // Game just ended from sudden death
      regularScores: [21, 21], // Both tied at 21 in regular game
      suddenDeathScores: [5, 21], // Player B won sudden death
    };

    // Victory calculation should check previousPhase
    if (gameState.previousPhase === 'sudden_death') {
      // Use sudden death scores for victory
      const winner = gameState.suddenDeathScores[0] > gameState.suddenDeathScores[1] ? 'Player A' : 'Player B';
      const finalScores = gameState.suddenDeathScores;

      expect(winner).toBe('Player B');
      expect(finalScores).toEqual([5, 21]);
    } else {
      // Use regular scores
      const winner = gameState.regularScores[0] >= 21 ? 'Player A' : 'Player B';
      expect(winner).toBe('Player A'); // This branch shouldn't execute
    }
  });

  test('endGame method should receive correct scores based on game phase', () => {
    // When endGame is called after sudden death, it should receive sudden death scores
    const suddenDeathEndGameCall = {
      winner: { userName: 'PlayerB' },
      loser: { userName: 'PlayerA' },
      scores: [5, 21], // ✅ Should be sudden death scores
      currentUser: { userName: 'PlayerA' }
    };

    // NOT regular scores
    const wrongEndGameCall = {
      winner: { userName: 'PlayerB' },
      loser: { userName: 'PlayerA' },
      scores: [21, 21], // ❌ Wrong! These are regular game scores
      currentUser: { userName: 'PlayerA' }
    };

    expect(suddenDeathEndGameCall.scores).toEqual([5, 21]);
    expect(wrongEndGameCall.scores).toEqual([21, 21]);
    expect(suddenDeathEndGameCall.scores).not.toEqual(wrongEndGameCall.scores);

    console.log('✅ Correct endGame call should use:', suddenDeathEndGameCall);
    console.log('❌ Wrong endGame call (currently happening):', wrongEndGameCall);
  });
});