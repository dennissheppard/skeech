// Simple turn logic test to debug the multiplayer issue
// Run with: node debug-turn-test.js

console.log('=== Turn Logic Debug Test ===\n');

// Mock the turn logic from index.tsx
function testTurnLogic(scenario) {
  console.log(`\n--- Scenario: ${scenario.name} ---`);
  
  // Initial state
  let isHost = scenario.isHost;
  let currentPlayer = scenario.initialCurrentPlayer;
  let ballsLeft = scenario.initialBallsLeft;
  
  console.log('Before roll result:', { isHost, currentPlayer, ballsLeft });
  
  // Simulate receiving opponent roll result
  let rollResult = {
    gameState: {
      ballsLeft: scenario.rollResultBallsLeft,
      currentPlayer: scenario.rollResultCurrentPlayer,
      scores: [0, 0],
      round: 1,
      turnHits: []
    }
  };
  
  console.log('Roll result received:', rollResult.gameState);
  
  // Apply the same logic as onOpponentRollResult
  ballsLeft = rollResult.gameState.ballsLeft;
  currentPlayer = rollResult.gameState.currentPlayer;
  
  // Calculate isMyTurn using the same logic as the code
  let isMyTurn = (isHost && currentPlayer === 1) || (!isHost && currentPlayer === 0);
  
  console.log('After sync:', { isHost, currentPlayer, ballsLeft, isMyTurn });
  
  // Check turn end condition - after turn transition, ballsLeft becomes 4 (ballsPerTurn)
  let ballsPerTurn = 4;
  let isTurnEnd = rollResult.gameState.ballsLeft === ballsPerTurn && isMyTurn;
  let shouldNotify = isTurnEnd;
  
  console.log('Turn end check:', { isTurnEnd, shouldNotify });
  
  return shouldNotify;
}

// Test scenarios
const scenarios = [
  {
    name: "Guest finishes turn, Host should be notified",
    isHost: true,
    initialCurrentPlayer: 0,
    initialBallsLeft: 1,
    rollResultBallsLeft: 4,  // Reset to ballsPerTurn after turn transition
    rollResultCurrentPlayer: 1,  // Should switch to Host's turn
    expectedNotify: true
  },
  {
    name: "Guest finishes turn, Guest should NOT be notified", 
    isHost: false,
    initialCurrentPlayer: 0,
    initialBallsLeft: 1,
    rollResultBallsLeft: 4,  // Reset to ballsPerTurn after turn transition
    rollResultCurrentPlayer: 1,  // Should switch to Host's turn
    expectedNotify: false
  },
  {
    name: "Host finishes turn, Guest should be notified",
    isHost: false,
    initialCurrentPlayer: 1,
    initialBallsLeft: 1,
    rollResultBallsLeft: 4,  // Reset to ballsPerTurn after turn transition
    rollResultCurrentPlayer: 0,  // Should switch to Guest's turn
    expectedNotify: true
  },
  {
    name: "Host finishes turn, Host should NOT be notified",
    isHost: true,
    initialCurrentPlayer: 1,
    initialBallsLeft: 1,
    rollResultBallsLeft: 4,  // Reset to ballsPerTurn after turn transition
    rollResultCurrentPlayer: 0,  // Should switch to Guest's turn
    expectedNotify: false
  }
];

// Run tests
let passed = 0;
let failed = 0;

scenarios.forEach(scenario => {
  let result = testTurnLogic(scenario);
  let success = result === scenario.expectedNotify;
  
  console.log(`Expected: ${scenario.expectedNotify}, Got: ${result} - ${success ? '✅ PASS' : '❌ FAIL'}`);
  
  if (success) passed++;
  else failed++;
});

console.log(`\n=== Results ===`);
console.log(`Passed: ${passed}`);
console.log(`Failed: ${failed}`);

if (failed > 0) {
  console.log('\n🔍 The issue appears to be in the turn logic calculation.');
  console.log('Check the isMyTurn formula or the rollResult.currentPlayer values.');
}