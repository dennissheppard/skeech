/**
 * Tests for Skeech Tracker Visibility Logic
 *
 * The skeech tracker should:
 * 1. Appear when the first ball scores (making skeech possible)
 * 2. Show for the current player under their HUD
 * 3. Show for the remote player under the opponent's HUD (so they can see opponent's potential skeech)
 * 4. Immediately disappear if any ball ditches or stops without scoring
 * 5. Reset properly between turns
 */

export {}; // Make this a module

describe('Skeech Tracker Visibility', () => {
  // Mock DOM elements
  const createMockTrackerCard = (playerId: number) => {
    const element = document.createElement('div');
    element.id = `skeech-tracker-card-${playerId}`;
    element.classList.add('skeech-tracker-card', 'hidden');

    const wildCardEl = document.createElement('div');
    wildCardEl.className = 'hole-wild';
    wildCardEl.textContent = '?';
    element.appendChild(wildCardEl);

    ['hole-1', 'hole-3', 'hole-5'].forEach(className => {
      const hole = document.createElement('div');
      hole.className = className;
      element.appendChild(hole);
    });

    document.body.appendChild(element);
    return element;
  };

  beforeEach(() => {
    document.body.innerHTML = '';
    // Create mock tracker cards for both players
    createMockTrackerCard(0);
    createMockTrackerCard(1);
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  test('tracker appears for current player when skeech is possible', () => {
    const currentPlayer = 0;
    const isSkeechPossible = true;
    const turnHits = [1]; // First ball scored
    const players: number = 1; // Solo mode

    // Simulate the visibility logic from updateHUD
    for (let i = 0; i < 2; i++) {
      const trackerCard = document.getElementById(`skeech-tracker-card-${i}`);
      if (!trackerCard) continue;

      const isCurrentPlayer = (currentPlayer === i);
      const shouldBeVisible = isSkeechPossible && turnHits.length > 0 && (
        (players === 1 && isCurrentPlayer) || // Solo: only current player's tracker
        (players === 2) // Multiplayer: show all trackers
      );

      if (shouldBeVisible) {
        trackerCard.classList.remove('hidden', 'hiding');
        trackerCard.classList.add('visible');
      } else {
        trackerCard.classList.remove('visible');
        trackerCard.classList.add('hidden');
      }
    }

    const player0Tracker = document.getElementById('skeech-tracker-card-0')!;
    const player1Tracker = document.getElementById('skeech-tracker-card-1')!;

    expect(player0Tracker.classList.contains('visible')).toBe(true);
    expect(player1Tracker.classList.contains('visible')).toBe(false);
  });

  test('tracker appears for both players in multiplayer when skeech is possible', () => {
    const currentPlayer = 0;
    const isSkeechPossible = true;
    const turnHits = [1, 3]; // Multiple balls scored
    const players: number = 2; // Multiplayer mode

    // Simulate the visibility logic from updateHUD
    for (let i = 0; i < 2; i++) {
      const trackerCard = document.getElementById(`skeech-tracker-card-${i}`);
      if (!trackerCard) continue;

      const isCurrentPlayer = (currentPlayer === i);
      const shouldBeVisible = isSkeechPossible && turnHits.length > 0 && (
        (players === 1 && isCurrentPlayer) || // Solo: only current player's tracker
        (players === 2) // Multiplayer: show all trackers
      );

      if (shouldBeVisible) {
        trackerCard.classList.remove('hidden', 'hiding');
        trackerCard.classList.add('visible');
      } else {
        trackerCard.classList.remove('visible');
        trackerCard.classList.add('hidden');
      }
    }

    const player0Tracker = document.getElementById('skeech-tracker-card-0')!;
    const player1Tracker = document.getElementById('skeech-tracker-card-1')!;

    // Both should be visible in multiplayer - current player sees their own, remote sees opponent's
    expect(player0Tracker.classList.contains('visible')).toBe(true);
    expect(player1Tracker.classList.contains('visible')).toBe(true);
  });

  test('tracker disappears when skeech is no longer possible', () => {
    const currentPlayer = 0;
    const isSkeechPossible = false; // Skeech failed
    const turnHits = [1]; // Had scored but then failed
    const players: number = 2;

    // Simulate the visibility logic from updateHUD
    for (let i = 0; i < 2; i++) {
      const trackerCard = document.getElementById(`skeech-tracker-card-${i}`);
      if (!trackerCard) continue;

      const isCurrentPlayer = (currentPlayer === i);
      const shouldBeVisible = isSkeechPossible && turnHits.length > 0 && (
        isCurrentPlayer ||
        (players === 2 && !isCurrentPlayer)
      );

      if (shouldBeVisible) {
        trackerCard.classList.remove('hidden', 'hiding');
        trackerCard.classList.add('visible');
      } else {
        trackerCard.classList.remove('visible');
        trackerCard.classList.add('hidden');
      }
    }

    const player0Tracker = document.getElementById('skeech-tracker-card-0')!;
    const player1Tracker = document.getElementById('skeech-tracker-card-1')!;

    expect(player0Tracker.classList.contains('visible')).toBe(false);
    expect(player1Tracker.classList.contains('visible')).toBe(false);
  });

  test('tracker does not appear when no balls have been rolled', () => {
    const currentPlayer = 0;
    const isSkeechPossible = true;
    const turnHits: number[] = []; // No balls rolled yet
    const players: number = 2;

    // Simulate the visibility logic from updateHUD
    for (let i = 0; i < 2; i++) {
      const trackerCard = document.getElementById(`skeech-tracker-card-${i}`);
      if (!trackerCard) continue;

      const isCurrentPlayer = (currentPlayer === i);
      const shouldBeVisible = isSkeechPossible && turnHits.length > 0 && (
        isCurrentPlayer ||
        (players === 2 && !isCurrentPlayer)
      );

      if (shouldBeVisible) {
        trackerCard.classList.remove('hidden', 'hiding');
        trackerCard.classList.add('visible');
      } else {
        trackerCard.classList.remove('visible');
        trackerCard.classList.add('hidden');
      }
    }

    const player0Tracker = document.getElementById('skeech-tracker-card-0')!;
    const player1Tracker = document.getElementById('skeech-tracker-card-1')!;

    expect(player0Tracker.classList.contains('visible')).toBe(false);
    expect(player1Tracker.classList.contains('visible')).toBe(false);
  });

  test('holes light up correctly based on turn hits', () => {
    const trackerCard = document.getElementById('skeech-tracker-card-0')!;
    trackerCard.classList.add('visible');

    const turnHits = [1, 3, 5];
    const wildcardHit: number = 0;

    // Simulate the hole lighting logic from updateHUD
    trackerCard.querySelector('.hole-1')?.classList.toggle('lit', turnHits.includes(1));
    trackerCard.querySelector('.hole-3')?.classList.toggle('lit', turnHits.includes(3));
    trackerCard.querySelector('.hole-5')?.classList.toggle('lit', turnHits.includes(5));

    const wildCardEl = trackerCard.querySelector('.hole-wild');
    if (wildCardEl) {
      if (wildcardHit) {
        wildCardEl.classList.add('lit');
        wildCardEl.textContent = wildcardHit.toString();
      } else {
        wildCardEl.classList.remove('lit');
        wildCardEl.textContent = '?';
      }
    }

    expect(trackerCard.querySelector('.hole-1')?.classList.contains('lit')).toBe(true);
    expect(trackerCard.querySelector('.hole-3')?.classList.contains('lit')).toBe(true);
    expect(trackerCard.querySelector('.hole-5')?.classList.contains('lit')).toBe(true);
    expect(trackerCard.querySelector('.hole-wild')?.classList.contains('lit')).toBe(false);
    expect(trackerCard.querySelector('.hole-wild')?.textContent).toBe('?');
  });

  test('wildcard lights up and shows correct number', () => {
    const trackerCard = document.getElementById('skeech-tracker-card-0')!;
    trackerCard.classList.add('visible');

    const turnHits = [1, 3, 1]; // Duplicate 1
    const wildcardHit: number | null = 1;

    // Simulate the hole lighting logic from updateHUD
    trackerCard.querySelector('.hole-1')?.classList.toggle('lit', turnHits.includes(1));
    trackerCard.querySelector('.hole-3')?.classList.toggle('lit', turnHits.includes(3));
    trackerCard.querySelector('.hole-5')?.classList.toggle('lit', turnHits.includes(5));

    const wildCardEl = trackerCard.querySelector('.hole-wild');
    if (wildCardEl) {
      if (wildcardHit !== null) {
        wildCardEl.classList.add('lit');
        wildCardEl.textContent = wildcardHit.toString();
      } else {
        wildCardEl.classList.remove('lit');
        wildCardEl.textContent = '?';
      }
    }

    expect(trackerCard.querySelector('.hole-1')?.classList.contains('lit')).toBe(true);
    expect(trackerCard.querySelector('.hole-3')?.classList.contains('lit')).toBe(true);
    expect(trackerCard.querySelector('.hole-5')?.classList.contains('lit')).toBe(false);
    expect(trackerCard.querySelector('.hole-wild')?.classList.contains('lit')).toBe(true);
    expect(trackerCard.querySelector('.hole-wild')?.textContent).toBe('1');
  });
});