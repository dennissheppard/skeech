// Detect a SKEECH within a single turn: 3 distinct point buckets hit and the 4th in any bucket
export function isSkeechTurn(hits: number[]): boolean {
  if (hits.length < 4) return false;
  const counts = new Map<number, number>();
  for (const h of hits) counts.set(h, (counts.get(h) || 0) + 1);
  const distinct = Array.from(counts.keys());
  return distinct.length >= 3 && hits.length >= 4;
}

