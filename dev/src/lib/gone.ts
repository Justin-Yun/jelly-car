import type { Listing, SourceRef, SourceStatus } from '../types.ts';

// Which collection run finds each source's links. AutoTempest brings in
// Cars.com, CarGurus and others; Autotrader and dealer sites have their own runs.
const RUN_OF: Record<string, string> = { autotrader: 'autotrader', dealersite: 'dealersite', marketplace: 'marketplace' };
const runOf = (sourceName: string) => RUN_OF[sourceName] ?? 'autotempest';

/** This site was collected again after it last showed the car. Unknown dates or a blocked run mean "no". */
export function isOldSource(s: SourceRef, l: Pick<Listing, 'sellerType' | 'lastSeen'>, runs: Record<string, SourceStatus>): boolean {
  if (l.sellerType !== 'dealer') return false;
  const run = runs[runOf(s.name)];
  const seen = s.lastSeen ?? l.lastSeen;
  if (!run || !run.collectedAt || !seen) return false;
  if (run.status !== 'ok' && run.status !== 'stale') return false;
  return run.collectedAt > seen;
}

/**
 * A car is "gone" when every site that listed it has been collected again since
 * and none of them saw it, or when a listing page was checked and said sold
 * (`soldOn`, cleared if a site shows the car again on a later date). The listing stays in listings.json (never deleted);
 * the page just hides it. Unknown dates or a blocked run mean "not gone".
 */
export function isGone(l: Pick<Listing, 'sellerType' | 'sources' | 'lastSeen' | 'soldOn'>, runs: Record<string, SourceStatus>): boolean {
  if (l.sellerType !== 'dealer' || !l.sources?.length) return false;
  // Checked by hand or by an agent: the listing page said sold. A later sighting clears it.
  if (l.soldOn && (l.lastSeen ?? '') <= l.soldOn) return true;
  return l.sources.every((s) => isOldSource(s, l, runs));
}
