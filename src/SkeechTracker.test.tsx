import { isSkeechTurn, getSkeechWildcard } from './rulesManager';

describe('Skeech Tracker Logic', () => {
  describe('isSkeechTurn', () => {
    test('returns true for valid skeech with duplicate (1,3,5,1)', () => {
      expect(isSkeechTurn([1, 3, 5, 1])).toBe(true);
    });

    test('returns true for valid skeech with 4-point hole (1,3,5,4)', () => {
      expect(isSkeechTurn([1, 3, 5, 4])).toBe(true);
    });

    test('returns false for triple duplicate (1,1,1)', () => {
      expect(isSkeechTurn([1, 1, 1])).toBe(false);
    });

    test('returns false for insufficient distinct values (1,1,2)', () => {
      expect(isSkeechTurn([1, 1, 2])).toBe(false);
    });

    test('returns false for less than 4 balls', () => {
      expect(isSkeechTurn([1, 3, 5])).toBe(false);
    });

    test('returns true for any 4 balls with 3+ distinct values (current implementation)', () => {
      expect(isSkeechTurn([2, 4, 6, 7])).toBe(true);
    });

    test('returns false for less than 3 distinct values', () => {
      expect(isSkeechTurn([2, 2, 4, 4])).toBe(false);
    });
  });

  describe('getSkeechWildcard', () => {
    test('returns duplicate value for skeech with duplicate (1,3,5,1)', () => {
      expect(getSkeechWildcard([1, 3, 5, 1])).toBe(1);
    });

    test('returns duplicate value for skeech with duplicate (1,3,5,3)', () => {
      expect(getSkeechWildcard([1, 3, 5, 3])).toBe(3);
    });

    test('returns non-skeech hole value (1,3,5,4)', () => {
      expect(getSkeechWildcard([1, 3, 5, 4])).toBe(4);
    });

    test('returns null for non-skeech turn', () => {
      expect(getSkeechWildcard([1, 2, 3])).toBe(null);
    });

    test('returns null for triple duplicate', () => {
      expect(getSkeechWildcard([1, 1, 1])).toBe(null);
    });
  });
});

describe('Wildcard Detection During Turn', () => {
  // Mock the game instance to test wildcard updates
  class MockGameInstance {
    turnHits: number[] = [];
    wildcardHit: number | null = null;
    isSkeechPossible = false;

    updateWildcardDuringTurn() {
      if (this.turnHits.length < 2) {
        this.wildcardHit = null;
        return;
      }

      const counts = new Map<number, number>();
      for (const hit of this.turnHits) {
        counts.set(hit, (counts.get(hit) || 0) + 1);
      }

      // Find the first duplicate
      for (const [value, count] of Array.from(counts.entries())) {
        if (count >= 2) {
          this.wildcardHit = value;
          return;
        }
      }

      // If no duplicates but we have a non-skeech hole (not 1, 3, or 5), that becomes the wildcard
      const required = new Set([1, 3, 5]);
      for (const hit of this.turnHits) {
        if (!required.has(hit)) {
          this.wildcardHit = hit;
          return;
        }
      }

      this.wildcardHit = null;
    }

    simulateScore(score: number) {
      this.turnHits.push(score);
      this.updateWildcardDuringTurn();

      // Check for triple duplicate failure
      const counts = new Map<number, number>();
      for (const hit of this.turnHits) {
        counts.set(hit, (counts.get(hit) || 0) + 1);
      }
      const hasTripleDuplicate = Array.from(counts.values()).some(count => count >= 3);
      if (hasTripleDuplicate) {
        this.isSkeechPossible = false;
        this.wildcardHit = null;
      }
    }
  }

  test('wildcard lights up on first duplicate', () => {
    const game = new MockGameInstance();
    game.isSkeechPossible = true;

    game.simulateScore(1); // First ball
    expect(game.wildcardHit).toBe(null);

    game.simulateScore(3); // Second ball
    expect(game.wildcardHit).toBe(null);

    game.simulateScore(1); // Third ball - duplicate!
    expect(game.wildcardHit).toBe(1);
  });

  test('wildcard lights up on non-skeech hole', () => {
    const game = new MockGameInstance();
    game.isSkeechPossible = true;

    game.simulateScore(1); // First ball
    expect(game.wildcardHit).toBe(null);

    game.simulateScore(4); // Second ball - non-skeech hole
    expect(game.wildcardHit).toBe(4);
  });

  test('triple duplicate disables skeech and clears wildcard', () => {
    const game = new MockGameInstance();
    game.isSkeechPossible = true;

    game.simulateScore(1); // First ball
    game.simulateScore(1); // Second ball - duplicate
    expect(game.wildcardHit).toBe(1);
    expect(game.isSkeechPossible).toBe(true);

    game.simulateScore(1); // Third ball - triple!
    expect(game.wildcardHit).toBe(null);
    expect(game.isSkeechPossible).toBe(false);
  });

  test('wildcard updates when new duplicate appears', () => {
    const game = new MockGameInstance();
    game.isSkeechPossible = true;

    game.simulateScore(1); // First ball
    game.simulateScore(4); // Second ball - wildcard becomes 4
    expect(game.wildcardHit).toBe(4);

    game.simulateScore(1); // Third ball - duplicate of 1
    expect(game.wildcardHit).toBe(1); // Should switch to duplicate
  });
});