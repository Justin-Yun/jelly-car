import type { Listing, ScoreParts, ScoredListing } from '../types.ts';
import { whyText } from './why.ts';
import { CRITERIA, PREFERRED_YEAR } from './criteria.ts';

export function median(nums: Array<number | null | undefined>): number | null {
  const v = nums.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

type Scorable = Pick<Listing, 'price' | 'miles' | 'certified' | 'year'>;

// The formulas (max 90). Parts stay unrounded; the total is rounded once.
// Distance and price drop are not scored.
export function scoreListing(rec: Scorable, med: number | null): { score: number; parts: ScoreParts } {
  const parts: ScoreParts = {
    price: num(rec.price) && num(med) && med > 0 ? clamp(22.5 + ((med - rec.price) / med) * 225, 0, 45) : 0,
    miles: num(rec.miles) ? Math.max(0, 25 * (1 - rec.miles / CRITERIA.maxMilesExclusive)) : 0,
    certified: rec.certified === 'Hyundai Certified' ? 15 : 0,
    year: rec.year != null && rec.year >= PREFERRED_YEAR ? 5 : 0,
  };
  const score = Math.round(Object.values(parts).reduce((a, b) => a + b, 0));
  return { score, parts };
}

export function scoreAll(listings: Listing[], marketMedian?: number | null): ScoredListing[] {
  const med = marketMedian ?? median(listings.map((l) => l.price));
  return listings.map((l) => {
    const { score, parts } = scoreListing(l, med);
    return { ...l, score, scoreParts: parts, why: whyText(l, parts, med) };
  });
}
