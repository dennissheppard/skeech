import React, { useEffect, useRef } from 'react';

interface SkeechTrackerProps {
  playerIndex: number;
  turnHits: number[];
  isSkeechPossible: boolean;
  isSkeechSuccess: boolean;
  wildcardHit: number | null;
  currentPlayer: number;
  playerCount: number;
}

const SkeechTrackerWidget: React.FC<SkeechTrackerProps> = ({ 
  playerIndex,
  turnHits,
  isSkeechPossible,
  isSkeechSuccess,
  wildcardHit,
  currentPlayer,
  playerCount
}) => {
  const trackerRef = useRef<HTMLDivElement>(null);

  const skeechTrackerTemplate = () => `
    <div class="skeech-tracker-label">Skeech-Tracker</div>
    <div class="skeech-tracker">
      <div class="skeech-pyramid-row top-row">
        <div class="skeech-tracker-hole hole-5" data-hole="5"></div>
      </div>
      <div class="skeech-pyramid-row middle-row">
        <div class="skeech-tracker-hole hole-3" data-hole="3"></div>
        <div class="skeech-tracker-hole hole-3" data-hole="3"></div>
      </div>
      <div class="skeech-pyramid-row bottom-row">
        <div class="skeech-tracker-hole hole-1" data-hole="1"></div>
        <div class="skeech-tracker-hole hole-1" data-hole="1"></div>
      </div>
    </div>
  `;

  useEffect(() => {
    if (!trackerRef.current) return;

    const trackerCard = trackerRef.current;

    // This logic is moved from Renderer.tsx's updateHUD method
    const isCurrentPlayerTracker = (currentPlayer === playerIndex);
    const shouldBeVisible = false; // Hardcoded to false as it was in Renderer.tsx

    const isCurrentlyVisible = trackerCard.classList.contains('visible');

    if (shouldBeVisible) {
        trackerCard.classList.remove('hidden', 'hiding');
        trackerCard.classList.add('visible');

        const hits = turnHits;
        const allHoles = trackerCard.querySelectorAll('.skeech-tracker-hole');
        const tracker = trackerCard.querySelector('.skeech-tracker');

        const requiredHits = [1, 3, 5].filter(val => hits.includes(val));
        const totalLit = requiredHits.length + (wildcardHit ? 1 : 0);

        allHoles.forEach(hole => {
            hole.classList.remove('lit', 'dim', 'bright', 'blazing', 'next-up', 'wildcard');
        });
        tracker?.classList.remove('jackpot-ready');

        let brightnessLevel = 'dim';
        if (totalLit >= 2) brightnessLevel = 'bright';
        if (totalLit >= 3) brightnessLevel = 'blazing';

        [1, 3, 5].forEach(val => {
            const holesOfType = trackerCard.querySelectorAll(`.hole-${val}`);
            const wasHit = hits.includes(val);

            if (wasHit) {
                holesOfType.forEach(hole => {
                    hole.classList.add('lit', brightnessLevel);
                });
            }
        });

        if (wildcardHit !== null) {
            const wildcardHoles = trackerCard.querySelectorAll(`.hole-${wildcardHit}`);
            const hitCount = hits.filter(hit => hit === wildcardHit).length;

            if (hitCount >= 2 && wildcardHoles.length >= 2) {
                wildcardHoles[1].classList.add('wildcard');
            }
        }

        if (totalLit === 3) {
            tracker?.classList.add('jackpot-ready');

            [1, 3, 5].forEach(val => {
                if (!hits.includes(val)) {
                    const holesOfType = trackerCard.querySelectorAll(`.hole-${val}`);
                    holesOfType.forEach(hole => {
                        if (!hole.classList.contains('lit')) {
                            hole.classList.add('next-up');
                        }
                    });
                }
            });
        }

        if (isSkeechSuccess) {
            trackerCard.classList.add('success');
        }

    } else if (isCurrentlyVisible) {
        trackerCard.classList.remove('visible');
        trackerCard.classList.add('hiding');
        trackerCard.addEventListener('animationend', () => {
            trackerCard.classList.add('hidden');
            trackerCard.classList.remove('hiding', 'success');
            trackerCard.querySelectorAll('.lit').forEach(el => el.classList.remove('lit'));
        }, { once: true });
    }

  }, [turnHits, isSkeechPossible, isSkeechSuccess, wildcardHit, currentPlayer, playerCount, playerIndex]);

  return (
    <div 
      id={`skeech-tracker-card-${playerIndex}`}
      className="skeech-tracker-card hidden"
      ref={trackerRef}
      dangerouslySetInnerHTML={{ __html: skeechTrackerTemplate() }}
    />
  );
};

export default SkeechTrackerWidget;
