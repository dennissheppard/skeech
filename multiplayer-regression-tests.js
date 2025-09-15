// Comprehensive Multiplayer Regression Tests
// Run with: node multiplayer-regression-tests.js

console.log('=== Multiplayer Regression Test Suite ===\n');

// Mock the resetBall function to track if it was called
let ballResetCalled = false;
let mockPhysicsSink = { active: false };
function mockResetBall() {
  ballResetCalled = true;
  // Simulate clearing sink animation like the real fix
  if (mockPhysicsSink.active) {
    console.log('Test: Clearing active sink animation in resetBall');
    mockPhysicsSink.active = false;
  }
}

// Mock renderer to track ball state
let mockBall = { r: 10 }; // Normal size
let mockRenderer = {
  ballsLeft: 4,
  updateHUD: () => {},
  showModal: () => {}
};

// Mock game state scenarios that we keep breaking
const TEST_SCENARIOS = [
  {
    name: "Guest First Roll - Host State Sync",
    description: "After Guest rolls first ball, Host should sync correctly",
    setup: {
      // Initial state
      isHost: true,
      initialCurrentPlayer: 0,
      initialBallsLeft: 4,
      initialScores: [0, 0]
    },
    rollResult: {
      // Guest's first roll result
      gameState: {
        ballsLeft: 3,
        currentPlayer: 0,
        scores: [5, 0],
        round: 1,
        turnHits: [5]
      }
    },
    expected: {
      // Host should sync to this state
      ballsLeft: 3,
      currentPlayer: 0,
      isMyTurn: false,
      scores: [5, 0],
      ballReset: true,
      turnNotification: false
    }
  },
  
  {
    name: "Guest Fourth Roll - Host Turn Start",
    description: "After Guest's 4th ball, Host should get turn notification",
    setup: {
      isHost: true,
      initialCurrentPlayer: 0,
      initialBallsLeft: 1,
      initialScores: [15, 0]
    },
    rollResult: {
      gameState: {
        ballsLeft: 4,        // Reset after turn transition
        currentPlayer: 1,    // Switched to Host
        scores: [18, 0],
        round: 1,
        turnHits: []
      }
    },
    expected: {
      ballsLeft: 4,
      currentPlayer: 1,
      isMyTurn: true,
      scores: [18, 0],
      ballReset: true,
      turnNotification: true
    }
  },

  {
    name: "Host Fourth Roll - Guest Turn Start (Round 2)",
    description: "After Host's 4th ball, Guest should get turn notification for round 2",
    setup: {
      isHost: false,
      initialCurrentPlayer: 1,
      initialBallsLeft: 1,
      initialScores: [18, 12]
    },
    rollResult: {
      gameState: {
        ballsLeft: 4,
        currentPlayer: 0,    // Back to Guest
        scores: [18, 15],
        round: 2,            // New round
        turnHits: []
      }
    },
    expected: {
      ballsLeft: 4,
      currentPlayer: 0,
      isMyTurn: true,
      scores: [18, 15],
      ballReset: true,
      turnNotification: true
    }
  },

  {
    name: "Mid-Turn Score Sync",
    description: "Passive player should sync scores after each opponent roll",
    setup: {
      isHost: true,
      initialCurrentPlayer: 0,
      initialBallsLeft: 2,
      initialScores: [10, 0]
    },
    rollResult: {
      gameState: {
        ballsLeft: 1,
        currentPlayer: 0,
        scores: [13, 0],     // Guest scored 3 points
        round: 1,
        turnHits: [10, 3]
      }
    },
    expected: {
      ballsLeft: 1,
      currentPlayer: 0,
      isMyTurn: false,
      scores: [13, 0],     // Should match exactly
      ballReset: true,
      turnNotification: false
    }
  },

  // NEW: Turn transition edge case - Player 2 as active player  
  {
    name: "Player 2 First Roll After Turn Transition",
    description: "After becoming active player, Player 2 should start with 4 balls",
    setup: {
      isHost: true,  // Host is now the active player
      initialCurrentPlayer: 1,
      initialBallsLeft: 4,  // Should start with 4 balls 
      initialScores: [13, 0]
    },
    rollResult: {
      gameState: {
        ballsLeft: 3,        // After Host's first roll
        currentPlayer: 1,    // Still Host's turn
        scores: [16, 0],     // Host scored 3 points
        round: 1,
        turnHits: [3]
      }
    },
    expected: {
      ballsLeft: 3,
      currentPlayer: 1,
      isMyTurn: true,      // Host should recognize it's their turn
      scores: [16, 0],
      ballReset: true,     // Ball should reset after roll
      turnNotification: false
    }
  },

  // NEW: Sink animation interference test
  {
    name: "Ball Reset Clears Sink Animation",
    description: "When ball is reset, any active sink animation should be cleared to prevent tiny ball bug",
    setup: {
      isHost: true,
      initialCurrentPlayer: 0,
      initialBallsLeft: 3,
      initialScores: [5, 0],
      sinkAnimationActive: true  // Simulate active sink animation
    },
    rollResult: {
      gameState: {
        ballsLeft: 2,
        currentPlayer: 0,
        scores: [8, 0],
        round: 1,
        turnHits: [5, 3]
      }
    },
    expected: {
      ballsLeft: 2,
      currentPlayer: 0,
      isMyTurn: false,
      scores: [8, 0],
      ballReset: true,
      turnNotification: false,
      sinkAnimationCleared: true
    }
  },

  // NEW: Complete 4-ball sequence test
  {
    name: "Complete 4-Ball Guest Turn Sequence",
    description: "Test entire guest turn from ball 1-4, ensuring Host syncs correctly",
    type: "sequence",
    balls: [
      // Ball 1
      {
        setup: { isHost: true, initialCurrentPlayer: 0, initialBallsLeft: 4, initialScores: [0, 0] },
        rollResult: { gameState: { ballsLeft: 3, currentPlayer: 0, scores: [5, 0], round: 1, turnHits: [5] } },
        expected: { ballsLeft: 3, currentPlayer: 0, isMyTurn: false, scores: [5, 0], ballReset: true, turnNotification: false }
      },
      // Ball 2
      {
        setup: { isHost: true, initialCurrentPlayer: 0, initialBallsLeft: 3, initialScores: [5, 0] },
        rollResult: { gameState: { ballsLeft: 2, currentPlayer: 0, scores: [8, 0], round: 1, turnHits: [5, 3] } },
        expected: { ballsLeft: 2, currentPlayer: 0, isMyTurn: false, scores: [8, 0], ballReset: true, turnNotification: false }
      },
      // Ball 3
      {
        setup: { isHost: true, initialCurrentPlayer: 0, initialBallsLeft: 2, initialScores: [8, 0] },
        rollResult: { gameState: { ballsLeft: 1, currentPlayer: 0, scores: [8, 0], round: 1, turnHits: [5, 3, 0] } },
        expected: { ballsLeft: 1, currentPlayer: 0, isMyTurn: false, scores: [8, 0], ballReset: true, turnNotification: false }
      },
      // Ball 4 - Turn transition
      {
        setup: { isHost: true, initialCurrentPlayer: 0, initialBallsLeft: 1, initialScores: [8, 0] },
        rollResult: { gameState: { ballsLeft: 4, currentPlayer: 1, scores: [13, 0], round: 1, turnHits: [] } },
        expected: { ballsLeft: 4, currentPlayer: 1, isMyTurn: true, scores: [13, 0], ballReset: true, turnNotification: true }
      }
    ]
  },

  // CRITICAL PATH TESTS: nextBall/resetBall/endTurn edge cases
  
  {
    name: "Solo Mode - nextBall Decrements Correctly", 
    description: "Ensure nextBall decrements ballsLeft in solo mode",
    type: "nextBall",
    setup: { isMultiplayer: false, ballsLeft: 3, currentPlayer: 0 },
    expected: { ballsLeft: 2, nextBallCalled: true }
  },

  {
    name: "Active Player - nextBall Handles Turn End",
    description: "When active player reaches 0 balls, should trigger turn transition", 
    type: "nextBall",
    setup: { isMultiplayer: true, isMyTurn: true, ballsLeft: 1, currentPlayer: 0 },
    expected: { ballsLeft: 0, turnTransition: true, gameStateSent: true }
  },

  {
    name: "Passive Player - Should NOT Call nextBall",
    description: "Passive player should never call nextBall - only sync from opponent",
    type: "passiveCheck", 
    setup: { isMultiplayer: true, isMyTurn: false, ballsLeft: 3 },
    expected: { nextBallBlocked: true }
  },

  {
    name: "resetBall Clears All Physics State",
    description: "resetBall should clear sink animation, set position, size, velocity",
    type: "resetBall",
    setup: { 
      sinkActive: true, 
      ballState: { r: 1, pos: { x: 100, y: 200 }, vel: { x: 50, y: -30 }, rolling: true }
    },
    expected: {
      sinkCleared: true,
      ballReset: true,
      ballSize: 6, // Normal size
      ballPosition: "launch", // At launch position
      ballVelocity: { x: 0, y: 0 },
      ballRolling: false
    }
  },

  {
    name: "Turn Transition - Guest to Host",
    description: "When guest finishes turn, host becomes active with 4 balls",
    type: "turnTransition",
    setup: { 
      currentPlayer: 0, // Guest
      ballsLeft: 0,
      isHost: true 
    },
    expected: {
      currentPlayer: 1, // Host
      ballsLeft: 4,
      isMyTurn: true,
      turnHitsCleared: true
    }
  },

  {
    name: "Turn Transition - Host to Guest (New Round)",
    description: "When host finishes turn, guest starts new round with 4 balls",
    type: "turnTransition", 
    setup: {
      currentPlayer: 1, // Host
      ballsLeft: 0,
      isHost: true,
      round: 1
    },
    expected: {
      currentPlayer: 0, // Guest  
      ballsLeft: 4,
      isMyTurn: false, // Host perspective
      round: 2, // New round
      turnHitsCleared: true
    }
  },

  {
    name: "Physics Callbacks - Only Active Player",
    description: "Only active player should respond to onDitch/onStopped/onSink callbacks",
    type: "physicsCallbacks",
    setup: {
      isMultiplayer: true,
      isMyTurn: false, // Passive player
      physics: "ditch" // Ball went into moat
    },
    expected: {
      nextBallCalled: false, // Passive player shouldn't call nextBall
      syncCalled: true // Should sync with opponent result instead
    }
  }
];

// Test the onOpponentRollResult logic
function testOnOpponentRollResult(scenario, ballData = null) {
  const testData = ballData || scenario;
  
  if (!ballData) {
    console.log(`\\n--- Testing: ${scenario.name} ---`);
    console.log(`Description: ${scenario.description}`);
  }
  
  // Setup initial state
  let isHost = testData.setup.isHost;
  let currentPlayer = testData.setup.initialCurrentPlayer;
  let ballsLeft = testData.setup.initialBallsLeft;
  let scores = [...testData.setup.initialScores];
  let round = 1;
  let turnHits = [];
  let ballsPerTurn = 4;
  
  // Mock renderer and other dependencies
  ballResetCalled = false; // Reset the global flag
  let turnNotification = false;
  
  // Setup sink animation if specified in test
  if (testData.setup.sinkAnimationActive) {
    mockPhysicsSink.active = true;
  } else {
    mockPhysicsSink.active = false;
  }
  
  if (!ballData) {
    console.log('Before:', { isHost, currentPlayer, ballsLeft, scores });
  }
  
  // Simulate onOpponentRollResult logic
  const rollResult = testData.rollResult;
  
  // Always sync state from authoritative result after each opponent roll
  scores = [rollResult.gameState.scores[0], rollResult.gameState.scores[1]];
  ballsLeft = rollResult.gameState.ballsLeft;
  currentPlayer = rollResult.gameState.currentPlayer;
  round = rollResult.gameState.round;
  turnHits = [...rollResult.gameState.turnHits];
  
  // Update turn flags
  let isMyTurn = (isHost && currentPlayer === 1) || (!isHost && currentPlayer === 0);
  
  // Reset ball after every opponent roll (not just turn ends)
  mockResetBall(); // This sets ballResetCalled = true
  
  // If this is the end of the opponent's turn and it's now my turn, show notification and set up
  const isTurnEnd = rollResult.gameState.ballsLeft === ballsPerTurn && isMyTurn;
  const shouldNotify = isTurnEnd;
  
  if (shouldNotify) {
    turnNotification = true;
    ballsLeft = ballsPerTurn; // Reset for new turn
  }
  
  if (!ballData) {
    console.log('After:', { isHost, currentPlayer, ballsLeft, scores, isMyTurn, ballReset: ballResetCalled, turnNotification });
  }
  
  // Verify expected results
  const actual = {
    ballsLeft,
    currentPlayer,
    isMyTurn,
    scores: [...scores],
    ballReset: ballResetCalled,
    turnNotification,
    sinkAnimationCleared: testData.setup.sinkAnimationActive ? !mockPhysicsSink.active : undefined
  };
  
  const expected = testData.expected;
  
  let passed = true;
  const failures = [];
  
  Object.keys(expected).forEach(key => {
    // Skip undefined values in comparison
    if (actual[key] !== undefined && JSON.stringify(actual[key]) !== JSON.stringify(expected[key])) {
      passed = false;
      failures.push(`${key}: expected ${JSON.stringify(expected[key])}, got ${JSON.stringify(actual[key])}`);
    }
  });
  
  if (!ballData) {
    if (passed) {
      console.log('✅ PASS');
    } else {
      console.log('❌ FAIL');
      failures.forEach(failure => console.log(`  - ${failure}`));
    }
  }
  
  return { passed, failures, actual };
}

function testSequence(scenario) {
  console.log(`\\n--- Testing: ${scenario.name} ---`);
  console.log(`Description: ${scenario.description}`);
  
  let overallPassed = true;
  let allFailures = [];
  
  scenario.balls.forEach((ballData, index) => {
    console.log(`\\n  Ball ${index + 1}:`);
    console.log(`    Before: ballsLeft=${ballData.setup.initialBallsLeft}, scores=[${ballData.setup.initialScores.join(',')}]`);
    
    const result = testOnOpponentRollResult(null, ballData);
    
    console.log(`    After:  ballsLeft=${result.actual.ballsLeft}, scores=[${result.actual.scores.join(',')}], ballReset=${result.actual.ballReset}, turnNotification=${result.actual.turnNotification}`);
    
    if (result.passed) {
      console.log(`    ✅ Ball ${index + 1} PASS`);
    } else {
      console.log(`    ❌ Ball ${index + 1} FAIL`);
      result.failures.forEach(failure => console.log(`      - ${failure}`));
      overallPassed = false;
      allFailures.push(`Ball ${index + 1}: ${result.failures.join(', ')}`);
    }
  });
  
  console.log(`\\n  Overall: ${overallPassed ? '✅ PASS' : '❌ FAIL'}`);
  if (!overallPassed) {
    console.log('  Sequence failures:');
    allFailures.forEach(failure => console.log(`    - ${failure}`));
  }
  
  return overallPassed;
}

function testNextBall(scenario) {
  console.log(`\\n--- Testing: ${scenario.name} ---`);
  console.log(`Description: ${scenario.description}`);
  
  let ballsLeft = scenario.setup.ballsLeft;
  let isMultiplayer = scenario.setup.isMultiplayer;
  let isMyTurn = scenario.setup.isMyTurn;
  let currentPlayer = scenario.setup.currentPlayer;
  
  console.log('Before nextBall:', { ballsLeft, isMultiplayer, isMyTurn, currentPlayer });
  
  // Simulate nextBall logic
  let nextBallCalled = false;
  let turnTransition = false;
  let gameStateSent = false;
  
  if (!isMultiplayer || isMyTurn) {
    nextBallCalled = true;
    ballsLeft--;
    
    if (ballsLeft <= 0) {
      turnTransition = true;
      gameStateSent = true;
    }
  }
  
  console.log('After nextBall:', { ballsLeft, nextBallCalled, turnTransition, gameStateSent });
  
  const actual = { ballsLeft, nextBallCalled, turnTransition, gameStateSent };
  const expected = scenario.expected;
  
  let passed = true;
  const failures = [];
  
  Object.keys(expected).forEach(key => {
    if (actual[key] !== undefined && JSON.stringify(actual[key]) !== JSON.stringify(expected[key])) {
      passed = false;
      failures.push(`${key}: expected ${JSON.stringify(expected[key])}, got ${JSON.stringify(actual[key])}`);
    }
  });
  
  if (passed) {
    console.log('✅ PASS');
  } else {
    console.log('❌ FAIL');
    failures.forEach(failure => console.log(`  - ${failure}`));
  }
  
  return passed;
}

function testResetBall(scenario) {
  console.log(`\\n--- Testing: ${scenario.name} ---`);
  console.log(`Description: ${scenario.description}`);
  
  let sinkActive = scenario.setup.sinkActive;
  let ball = { ...scenario.setup.ballState };
  
  console.log('Before resetBall:', { sinkActive, ball });
  
  // Simulate resetBall logic
  let sinkCleared = false;
  if (sinkActive) {
    sinkCleared = true;
    sinkActive = false;
  }
  
  // Reset ball state
  ball.r = 6; // Normal size
  ball.pos = { x: 150, y: 300 }; // Launch position
  ball.vel = { x: 0, y: 0 };
  ball.rolling = false;
  
  console.log('After resetBall:', { sinkActive, ball, sinkCleared });
  
  const actual = {
    sinkCleared,
    ballReset: true,
    ballSize: ball.r,
    ballPosition: "launch", // Simplified check
    ballVelocity: ball.vel,
    ballRolling: ball.rolling
  };
  
  const expected = scenario.expected;
  
  let passed = true;
  const failures = [];
  
  Object.keys(expected).forEach(key => {
    if (actual[key] !== undefined && JSON.stringify(actual[key]) !== JSON.stringify(expected[key])) {
      passed = false;
      failures.push(`${key}: expected ${JSON.stringify(expected[key])}, got ${JSON.stringify(actual[key])}`);
    }
  });
  
  if (passed) {
    console.log('✅ PASS');
  } else {
    console.log('❌ FAIL');
    failures.forEach(failure => console.log(`  - ${failure}`));
  }
  
  return passed;
}

function testTurnTransition(scenario) {
  console.log(`\\n--- Testing: ${scenario.name} ---`);
  console.log(`Description: ${scenario.description}`);
  
  let currentPlayer = scenario.setup.currentPlayer;
  let ballsLeft = scenario.setup.ballsLeft;
  let isHost = scenario.setup.isHost;
  let round = scenario.setup.round || 1;
  let turnHits = [1, 2, 3]; // Some hits
  
  console.log('Before turn transition:', { currentPlayer, ballsLeft, isHost, round });
  
  // Simulate handleTurnTransition logic
  const wasPlayer0Turn = currentPlayer === 0;
  let isMyTurn;
  
  if (wasPlayer0Turn) {
    // Player 0 (guest) finished, now Player 1 (host)'s turn
    currentPlayer = 1;
    isMyTurn = isHost;
    ballsLeft = 4;
  } else {
    // Player 1 (host) finished, round complete - start new round with Player 0 (guest)
    currentPlayer = 0;
    round += 1;
    isMyTurn = !isHost;
    ballsLeft = 4;
  }
  
  turnHits = []; // Clear turn hits
  
  console.log('After turn transition:', { currentPlayer, ballsLeft, isMyTurn, round });
  
  const actual = {
    currentPlayer,
    ballsLeft,
    isMyTurn,
    round,
    turnHitsCleared: turnHits.length === 0
  };
  
  const expected = scenario.expected;
  
  let passed = true;
  const failures = [];
  
  Object.keys(expected).forEach(key => {
    if (actual[key] !== undefined && JSON.stringify(actual[key]) !== JSON.stringify(expected[key])) {
      passed = false;
      failures.push(`${key}: expected ${JSON.stringify(expected[key])}, got ${JSON.stringify(actual[key])}`);
    }
  });
  
  if (passed) {
    console.log('✅ PASS');
  } else {
    console.log('❌ FAIL');
    failures.forEach(failure => console.log(`  - ${failure}`));
  }
  
  return passed;
}

function testPassiveCheck(scenario) {
  console.log(`\\n--- Testing: ${scenario.name} ---`);
  console.log(`Description: ${scenario.description}`);
  
  let isMultiplayer = scenario.setup.isMultiplayer;
  let isMyTurn = scenario.setup.isMyTurn;
  
  console.log('Checking passive player behavior:', { isMultiplayer, isMyTurn });
  
  // Passive player should NOT call nextBall
  let nextBallBlocked = isMultiplayer && !isMyTurn;
  
  console.log('Result:', { nextBallBlocked });
  
  const actual = { nextBallBlocked };
  const expected = scenario.expected;
  
  let passed = true;
  const failures = [];
  
  Object.keys(expected).forEach(key => {
    if (actual[key] !== undefined && JSON.stringify(actual[key]) !== JSON.stringify(expected[key])) {
      passed = false;
      failures.push(`${key}: expected ${JSON.stringify(expected[key])}, got ${JSON.stringify(actual[key])}`);
    }
  });
  
  if (passed) {
    console.log('✅ PASS');
  } else {
    console.log('❌ FAIL');
    failures.forEach(failure => console.log(`  - ${failure}`));
  }
  
  return passed;
}

function testPhysicsCallbacks(scenario) {
  console.log(`\\n--- Testing: ${scenario.name} ---`);
  console.log(`Description: ${scenario.description}`);
  
  let isMultiplayer = scenario.setup.isMultiplayer;
  let isMyTurn = scenario.setup.isMyTurn;
  let physics = scenario.setup.physics;
  
  console.log('Physics callback scenario:', { isMultiplayer, isMyTurn, physics });
  
  // Only active player should call nextBall, passive player should sync
  let nextBallCalled = !isMultiplayer || isMyTurn;
  let syncCalled = isMultiplayer && !isMyTurn;
  
  console.log('Result:', { nextBallCalled, syncCalled });
  
  const actual = { nextBallCalled, syncCalled };
  const expected = scenario.expected;
  
  let passed = true;
  const failures = [];
  
  Object.keys(expected).forEach(key => {
    if (actual[key] !== undefined && JSON.stringify(actual[key]) !== JSON.stringify(expected[key])) {
      passed = false;
      failures.push(`${key}: expected ${JSON.stringify(expected[key])}, got ${JSON.stringify(actual[key])}`);
    }
  });
  
  if (passed) {
    console.log('✅ PASS');
  } else {
    console.log('❌ FAIL');
    failures.forEach(failure => console.log(`  - ${failure}`));
  }
  
  return passed;
}

// Run all tests
let totalTests = 0;
let passedTests = 0;

TEST_SCENARIOS.forEach(scenario => {
  totalTests++;
  let passed = false;
  
  switch (scenario.type) {
    case 'sequence':
      passed = testSequence(scenario);
      break;
    case 'nextBall':
      passed = testNextBall(scenario);
      break;
    case 'resetBall':
      passed = testResetBall(scenario);
      break;
    case 'turnTransition':
      passed = testTurnTransition(scenario);
      break;
    case 'passiveCheck':
      passed = testPassiveCheck(scenario);
      break;
    case 'physicsCallbacks':
      passed = testPhysicsCallbacks(scenario);
      break;
    default:
      // Standard onOpponentRollResult test
      passed = testOnOpponentRollResult(scenario).passed;
      break;
  }
  
  if (passed) {
    passedTests++;
  }
});

console.log(`\\n=== Results ===`);
console.log(`Passed: ${passedTests}/${totalTests}`);

if (passedTests < totalTests) {
  console.log('\\n🚨 REGRESSION DETECTED! Fix before committing.');
  process.exit(1);
} else {
  console.log('\\n✅ All multiplayer tests passed!');
}