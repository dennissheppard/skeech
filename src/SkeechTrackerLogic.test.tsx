/**
 * Tests for Skeech Tracker Core Logic
 *
 * These tests focus on the critical logic that could break if inputs change:
 * - Progressive lighting based on total holes lit
 * - Spinning border logic (only when 3 holes are lit)
 * - Wildcard integration in total count
 * - Visibility logic for solo vs multiplayer
 */

export {}; // Make this a module

describe('Skeech Tracker Core Logic', () => {
  // Mock DOM elements for testing
  const createMockTracker = () => {
    const tracker = document.createElement('div');
    tracker.className = 'skeech-tracker';

    const hole1 = document.createElement('div');
    hole1.className = 'skeech-tracker-hole hole-1';
    hole1.textContent = '1';

    const hole3 = document.createElement('div');
    hole3.className = 'skeech-tracker-hole hole-3';
    hole3.textContent = '3';

    const hole5 = document.createElement('div');
    hole5.className = 'skeech-tracker-hole hole-5';
    hole5.textContent = '5';

    const wildcard = document.createElement('div');
    wildcard.className = 'skeech-tracker-hole hole-wild';
    wildcard.textContent = '?';

    tracker.appendChild(hole1);
    tracker.appendChild(hole3);
    tracker.appendChild(hole5);
    tracker.appendChild(wildcard);

    return { tracker, hole1, hole3, hole5, wildcard };
  };

  // Core logic extracted from Renderer for testing
  const applyTrackerLogic = (
    elements: ReturnType<typeof createMockTracker>,
    turnHits: number[],
    wildcardHit: number | null
  ) => {
    const { tracker, hole1, hole3, hole5, wildcard } = elements;

    // Count total lit holes (including wildcard if present)
    const requiredHits = [1, 3, 5].filter(val => turnHits.includes(val));
    const totalLit = requiredHits.length + (wildcardHit ? 1 : 0);

    // Clear all previous classes
    [hole1, hole3, hole5, wildcard].forEach(hole => {
      hole.classList.remove('lit', 'dim', 'bright', 'blazing', 'next-up');
    });
    tracker.classList.remove('jackpot-ready');

    // Apply progressive lighting - all lit holes have same brightness based on total progress
    let brightnessLevel = 'dim';
    if (totalLit >= 2) brightnessLevel = 'bright';
    if (totalLit >= 3) brightnessLevel = 'blazing';

    // Light up all hit holes with current brightness level
    [1, 3, 5].forEach(val => {
      const hole = [hole1, hole3, hole5].find(h => h.textContent === val.toString());
      if (turnHits.includes(val)) {
        hole?.classList.add('lit', brightnessLevel);
      }
    });

    // Handle wildcard
    if (wildcardHit !== null) {
      wildcard.classList.add('lit', brightnessLevel);
      wildcard.textContent = wildcardHit.toString();
    } else {
      wildcard.textContent = '?';
    }

    // Only show spinning borders when 3 holes are lit (waiting for the 4th)
    if (totalLit === 3) {
      tracker.classList.add('jackpot-ready');

      // Find which holes are still unlit and give them the spinning border
      [1, 3, 5].forEach(val => {
        if (!turnHits.includes(val)) {
          const hole = [hole1, hole3, hole5].find(h => h.textContent === val.toString());
          hole?.classList.add('next-up');
        }
      });

      // Add border to wildcard if no wildcard hit yet
      if (!wildcardHit) {
        wildcard.classList.add('next-up');
      }
    }

    return { totalLit, brightnessLevel };
  };

  describe('Progressive Lighting Logic', () => {
    test('1 hole lit = dim brightness', () => {
      const elements = createMockTracker();
      const { brightnessLevel } = applyTrackerLogic(elements, [1], null);

      expect(brightnessLevel).toBe('dim');
      expect(elements.hole1.classList.contains('lit')).toBe(true);
      expect(elements.hole1.classList.contains('dim')).toBe(true);
      expect(elements.hole1.classList.contains('bright')).toBe(false);
    });

    test('2 holes lit = bright brightness', () => {
      const elements = createMockTracker();
      const { brightnessLevel } = applyTrackerLogic(elements, [1, 3], null);

      expect(brightnessLevel).toBe('bright');
      expect(elements.hole1.classList.contains('bright')).toBe(true);
      expect(elements.hole3.classList.contains('bright')).toBe(true);
    });

    test('3 holes lit = blazing brightness', () => {
      const elements = createMockTracker();
      const { brightnessLevel } = applyTrackerLogic(elements, [1, 3, 5], null);

      expect(brightnessLevel).toBe('blazing');
      expect(elements.hole1.classList.contains('blazing')).toBe(true);
      expect(elements.hole3.classList.contains('blazing')).toBe(true);
      expect(elements.hole5.classList.contains('blazing')).toBe(true);
    });

    test('1 hole + wildcard = bright brightness (totalLit = 2)', () => {
      const elements = createMockTracker();
      const { brightnessLevel } = applyTrackerLogic(elements, [1], 4);

      expect(brightnessLevel).toBe('bright');
      expect(elements.hole1.classList.contains('bright')).toBe(true);
      expect(elements.wildcard.classList.contains('bright')).toBe(true);
      expect(elements.wildcard.textContent).toBe('4');
    });

    test('2 holes + wildcard = blazing brightness (totalLit = 3)', () => {
      const elements = createMockTracker();
      const { brightnessLevel } = applyTrackerLogic(elements, [1, 3], 4);

      expect(brightnessLevel).toBe('blazing');
      expect(elements.hole1.classList.contains('blazing')).toBe(true);
      expect(elements.hole3.classList.contains('blazing')).toBe(true);
      expect(elements.wildcard.classList.contains('blazing')).toBe(true);
    });
  });

  describe('Spinning Border Logic', () => {
    test('no borders when less than 3 holes lit', () => {
      const elements = createMockTracker();
      applyTrackerLogic(elements, [1], null);

      expect(elements.tracker.classList.contains('jackpot-ready')).toBe(false);
      expect(elements.hole3.classList.contains('next-up')).toBe(false);
      expect(elements.hole5.classList.contains('next-up')).toBe(false);
      expect(elements.wildcard.classList.contains('next-up')).toBe(false);
    });

    test('borders on unlit holes when exactly 3 holes lit', () => {
      const elements = createMockTracker();
      applyTrackerLogic(elements, [1, 3], null); // 2 holes + no wildcard = 2 total, should be no borders
      expect(elements.tracker.classList.contains('jackpot-ready')).toBe(false);

      // Now 3 holes lit
      applyTrackerLogic(elements, [1, 3, 5], null);
      expect(elements.tracker.classList.contains('jackpot-ready')).toBe(true);
      expect(elements.wildcard.classList.contains('next-up')).toBe(true);
    });

    test('border on missing hole when 2 regular + 1 wildcard', () => {
      const elements = createMockTracker();
      applyTrackerLogic(elements, [1, 3], 4); // totalLit = 3

      expect(elements.tracker.classList.contains('jackpot-ready')).toBe(true);
      expect(elements.hole5.classList.contains('next-up')).toBe(true); // hole 5 still needed
      expect(elements.wildcard.classList.contains('next-up')).toBe(false); // wildcard already lit
    });

    test('border on wildcard when 3 regular holes hit', () => {
      const elements = createMockTracker();
      applyTrackerLogic(elements, [1, 3, 5], null); // totalLit = 3

      expect(elements.tracker.classList.contains('jackpot-ready')).toBe(true);
      expect(elements.wildcard.classList.contains('next-up')).toBe(true); // wildcard needs to be hit
      expect(elements.hole1.classList.contains('next-up')).toBe(false);
      expect(elements.hole3.classList.contains('next-up')).toBe(false);
      expect(elements.hole5.classList.contains('next-up')).toBe(false);
    });

    test('correct border placement for different scenarios', () => {
      const elements = createMockTracker();

      // Scenario: 5, 5, 3 rolled (hole 1 missing)
      applyTrackerLogic(elements, [5, 3], 5);
      expect(elements.hole1.classList.contains('next-up')).toBe(true);
      expect(elements.hole3.classList.contains('next-up')).toBe(false);
      expect(elements.hole5.classList.contains('next-up')).toBe(false);

      // Scenario: 1, 1, 3 rolled (hole 5 missing)
      applyTrackerLogic(elements, [1, 3], 1);
      expect(elements.hole5.classList.contains('next-up')).toBe(true);
      expect(elements.hole1.classList.contains('next-up')).toBe(false);
      expect(elements.hole3.classList.contains('next-up')).toBe(false);
    });
  });

  describe('Wildcard Integration', () => {
    test('wildcard counted in total lit holes', () => {
      const elements = createMockTracker();
      const { totalLit } = applyTrackerLogic(elements, [1], 4);

      expect(totalLit).toBe(2); // 1 regular hole + 1 wildcard
    });

    test('wildcard gets same brightness as other holes', () => {
      const elements = createMockTracker();
      applyTrackerLogic(elements, [1, 3], 4); // totalLit = 3, should be blazing

      expect(elements.hole1.classList.contains('blazing')).toBe(true);
      expect(elements.hole3.classList.contains('blazing')).toBe(true);
      expect(elements.wildcard.classList.contains('blazing')).toBe(true);
    });

    test('wildcard displays correct number', () => {
      const elements = createMockTracker();
      applyTrackerLogic(elements, [1], 4);

      expect(elements.wildcard.textContent).toBe('4');
      expect(elements.wildcard.classList.contains('lit')).toBe(true);
    });

    test('wildcard shows ? when not hit', () => {
      const elements = createMockTracker();
      applyTrackerLogic(elements, [1, 3], null);

      expect(elements.wildcard.textContent).toBe('?');
      expect(elements.wildcard.classList.contains('lit')).toBe(false);
    });
  });

  describe('Edge Cases', () => {
    test('no holes hit = no lighting', () => {
      const elements = createMockTracker();
      const { totalLit, brightnessLevel } = applyTrackerLogic(elements, [], null);

      expect(totalLit).toBe(0);
      expect(brightnessLevel).toBe('dim');
      expect(elements.hole1.classList.contains('lit')).toBe(false);
      expect(elements.tracker.classList.contains('jackpot-ready')).toBe(false);
    });

    test('all 4 holes lit = no borders (skeech complete)', () => {
      const elements = createMockTracker();
      applyTrackerLogic(elements, [1, 3, 5], 4); // totalLit = 4

      expect(elements.tracker.classList.contains('jackpot-ready')).toBe(false);
      expect(elements.hole1.classList.contains('next-up')).toBe(false);
      expect(elements.wildcard.classList.contains('next-up')).toBe(false);
    });

    test('duplicate holes handled correctly', () => {
      const elements = createMockTracker();
      applyTrackerLogic(elements, [1, 1, 3], 1); // duplicate 1s

      expect(elements.hole1.classList.contains('lit')).toBe(true);
      expect(elements.hole3.classList.contains('lit')).toBe(true);
      expect(elements.wildcard.textContent).toBe('1');
    });
  });
});

describe('Visibility Logic Tests', () => {
  // Helper function to test visibility logic
  const shouldTrackerBeVisible = (
    players: number,
    currentPlayer: number,
    trackerIndex: number,
    isSkeechPossible: boolean,
    turnHits: number[]
  ): boolean => {
    return isSkeechPossible && turnHits.length > 0 && (
      (players === 1 && currentPlayer === trackerIndex) ||
      (players === 2 && currentPlayer === trackerIndex)
    );
  };

  test('solo mode - tracker 0 visible when player 0 active', () => {
    const visible = shouldTrackerBeVisible(1, 0, 0, true, [1]);
    expect(visible).toBe(true);
  });

  test('solo mode - tracker 1 not visible when player 0 active', () => {
    const visible = shouldTrackerBeVisible(1, 0, 1, true, [1]);
    expect(visible).toBe(false);
  });

  test('multiplayer - tracker 0 visible when player 0 active', () => {
    const visible = shouldTrackerBeVisible(2, 0, 0, true, [1]);
    expect(visible).toBe(true);
  });

  test('multiplayer - tracker 1 visible when player 1 active', () => {
    const visible = shouldTrackerBeVisible(2, 1, 1, true, [1]);
    expect(visible).toBe(true);
  });

  test('multiplayer - tracker 0 not visible when player 1 active', () => {
    const visible = shouldTrackerBeVisible(2, 1, 0, true, [1]);
    expect(visible).toBe(false);
  });

  test('multiplayer - tracker 1 not visible when player 0 active', () => {
    const visible = shouldTrackerBeVisible(2, 0, 1, true, [1]);
    expect(visible).toBe(false);
  });

  test('no visibility when skeech not possible', () => {
    const visible = shouldTrackerBeVisible(2, 0, 0, false, [1]);
    expect(visible).toBe(false);
  });

  test('no visibility when no hits yet', () => {
    const visible = shouldTrackerBeVisible(2, 0, 0, true, []);
    expect(visible).toBe(false);
  });

  test('visibility requires both skeech possible AND hits', () => {
    expect(shouldTrackerBeVisible(1, 0, 0, true, [])).toBe(false);
    expect(shouldTrackerBeVisible(1, 0, 0, false, [1])).toBe(false);
    expect(shouldTrackerBeVisible(1, 0, 0, true, [1])).toBe(true);
  });
});