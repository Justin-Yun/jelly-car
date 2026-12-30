import type { IncomingRecord } from '../types.ts';
import { lowestPrice } from './dedupe.ts';

// The search rules. Every source is filtered the same way.
export const CRITERIA = { minYear: 2024, maxMilesExclusive: 30000, maxDistance: 60, maxPriceExclusive: 35000 };

// Only "Good" (score 35+) or better is stored. Keep in sync with GOOD in dev/src/page/app.ts.
export const MIN_SCORE = 35;

// This year or newer comes first. An older car has to be a Great deal to show by default.
// Keep in sync with NEWER in dev/src/page/app.ts.
export const PREFERRED_YEAR = 2025;

export type RejectReason = 'trim' | 'year' | 'miles' | 'distance' | 'condition' | 'title' | 'accident' | 'price';
export interface CheckResult { ok: boolean; reason: RejectReason | null; notes: string[] }

export function checkListing(rec: IncomingRecord): CheckResult {
  const notes: string[] = [];
  const fail = (reason: RejectReason): CheckResult => ({ ok: false, reason, notes: [] });
  const title = rec.title ?? `Hyundai Ioniq 5 ${rec.trim ?? ''}`;
  if (!/ioniq\s*5/i.test(title) || !/limited/i.test(title)) return fail('trim');
  if (!(rec.year != null && rec.year >= CRITERIA.minYear)) return fail('year');
  if (rec.miles != null && !(rec.miles < CRITERIA.maxMilesExclusive)) return fail('miles');
  // Hand-picked dealers (dealer-site scan only) are exempt from the radius.
  const handPicked = rec.source === 'dealersite' && rec.notes?.includes('owner-picked dealer');
  if (!handPicked && rec.distanceMiles != null && rec.distanceMiles > CRITERIA.maxDistance) return fail('distance');
  // Listed price only; fees and tax are checked by hand (dev/docs/deal-criteria.md).
  // Cheapest source price counts, same as the stored price.
  const price = lowestPrice(rec.sources ?? []) ?? rec.price;
  if (price != null && !(price < CRITERIA.maxPriceExclusive)) return fail('price');
  if (rec.condition === 'new') return fail('condition');
  if (Array.isArray(rec.vhr)) {
    if (!rec.vhr.includes('NO_SALVAGE_TITLE')) return fail('title');
    if (!rec.vhr.includes('NO_ACCIDENTS_REPORTED')) return fail('accident');
  } else {
    notes.push('verify history');
  }
  if (rec.miles == null) notes.push('verify miles');
  if (rec.distanceMiles == null) notes.push('verify distance');
  if (price == null) notes.push('verify price');
  return { ok: true, reason: null, notes };
}
