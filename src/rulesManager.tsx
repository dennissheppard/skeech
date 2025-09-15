// Detect a SKEECH within a single turn: 3 distinct point buckets hit and the 4th in any bucket
export function isSkeechTurn(hits: number[]): boolean {
  if (hits.length < 4) return false;
  const counts = new Map<number, number>();
  for (const h of hits) counts.set(h, (counts.get(h) || 0) + 1);
  const distinct = Array.from(counts.keys());
  return distinct.length >= 3 && hits.length >= 4;
}

export function getSkeechWildcard(hits: number[]): number | null {
    if (hits.length !== 4) return null;

    const required = new Set([1, 3, 5]);
    const uniqueHits = new Set(hits);

    // Check if all required scores are present
    for (const r of required) {
        if (!uniqueHits.has(r)) return null;
    }

    // If we have 1, 3, 5 and one other ball, find the "other"
    if (uniqueHits.size === 3) { // e.g., [1, 3, 5, 1] -> unique is {1, 3, 5}
        const counts = new Map<number, number>();
        for (const h of hits) {
            if (required.has(h)) {
                counts.set(h, (counts.get(h) || 0) + 1);
            }
        }
        for (const [num, count] of counts.entries()) {
            if (count === 2) return num;
        }
    }
    
    if (uniqueHits.size === 4) { // e.g., [1, 3, 5, 4]
        for (const h of uniqueHits) {
            if (!required.has(h)) return h;
        }
    }

    return null;
}