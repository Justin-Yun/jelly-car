// Merge one run's (deduped, filtered) records into the stored listings.
// Never deletes. Never changes an id once assigned. Notes are kept.
import type { DedupedBy, IncomingRecord, Listing, PricePoint, TitleStatus } from '../types.ts';
import { findMatch, lowestPrice, strongerCertified, strongerDedupe } from './dedupe.ts';
import { listingId } from './ids.ts';

const AUTO_HISTORY_NOTE = 'verify history';

export function historyFields(vhr: string[] | null | undefined): { accidentReported: boolean | null; titleStatus: TitleStatus; historyVerified: boolean } {
  if (!Array.isArray(vhr)) return { accidentReported: null, titleStatus: 'unknown', historyVerified: false };
  return {
    accidentReported: !vhr.includes('NO_ACCIDENTS_REPORTED'),
    titleStatus: vhr.includes('NO_SALVAGE_TITLE') ? 'clean' : 'branded',
    historyVerified: true,
  };
}

function priceDropFor(priceHistory: PricePoint[], price: number | null, badge: boolean | number | undefined): boolean | number {
  const first = priceHistory[0]?.price;
  if (typeof first === 'number' && typeof price === 'number' && first > price) return first - price;
  if (typeof badge === 'number' && badge > 0) return badge;
  return badge === true;
}

function newRecord(rec: IncomingRecord, date: string): Listing {
  const sources = rec.sources.map((s) => ({ ...s, lastSeen: date }));
  const price = lowestPrice(sources) ?? rec.price ?? null;
  const priceHistory: PricePoint[] = typeof price === 'number' ? [{ date, price }] : [];
  return {
    id: listingId({ vin: rec.vin, source: rec.source, url: rec.url, year: rec.year, miles: rec.miles, price: rec.price }),
    vin: rec.vin ?? null, year: rec.year ?? null, trim: rec.trim ?? 'Limited', price, miles: rec.miles ?? null,
    certified: rec.certified ?? 'Used', seller: rec.seller ?? null, sellerType: rec.sellerType ?? 'dealer',
    sellerAddress: rec.sellerAddress ?? null, sellerPhone: rec.sellerPhone ?? null,
    distanceMiles: rec.distanceMiles ?? null, color: rec.color ?? null,
    source: sources[0]?.name ?? rec.source, url: sources[0]?.url ?? rec.url, sources,
    ...historyFields(rec.vhr),
    priceDrop: priceDropFor(priceHistory, price, rec.badges?.priceDrop),
    firstSeen: date, lastSeen: date, notes: [...new Set(rec.notes ?? [])], priceHistory,
    dedupedBy: rec.dedupedBy ?? null,
  };
}

const FILL_KEYS = ['vin', 'sellerAddress', 'sellerPhone', 'color', 'distanceMiles', 'seller', 'year'] as const;

function updateRecord(ex: Listing, rec: IncomingRecord, date: string, how: 'vin' | 'miles'): Listing {
  const l = structuredClone(ex);
  for (const s of rec.sources) {
    const i = l.sources.findIndex((x) => x.name === s.name);
    const entry = { ...(i >= 0 ? l.sources[i] : {}), ...s, lastSeen: date };
    if (i >= 0) l.sources[i] = entry; else l.sources.push(entry);
  }
  const price = lowestPrice(rec.sources) ?? rec.price;
  if (typeof price === 'number' && price !== l.price) {
    l.priceHistory.push({ date, price });
    l.price = price;
  }
  const badge = rec.badges?.priceDrop ?? (typeof l.priceDrop === 'number' ? l.priceDrop : l.priceDrop === true);
  l.priceDrop = priceDropFor(l.priceHistory, l.price, badge);
  if (rec.miles != null) l.miles = rec.miles;
  l.certified = strongerCertified(l.certified, rec.certified);
  if (l.lastSeen == null || date > l.lastSeen) l.lastSeen = date;
  const target = l as unknown as Record<string, unknown>;
  for (const k of FILL_KEYS) if (target[k] == null && rec[k] != null) target[k] = rec[k];
  if (Array.isArray(rec.vhr) && !l.historyVerified) {
    Object.assign(l, historyFields(rec.vhr));
    l.notes = l.notes.filter((n) => n !== AUTO_HISTORY_NOTE);
  }
  const incomingNotes = (rec.notes ?? []).filter((n) => !(l.historyVerified && n === AUTO_HISTORY_NOTE));
  l.notes = [...new Set([...l.notes, ...incomingNotes])];
  const nextHow: DedupedBy = how === 'miles' ? 'miles' : rec.dedupedBy ?? null;
  l.dedupedBy = strongerDedupe(l.dedupedBy, nextHow);
  return l;
}

export function mergeInto(existing: Listing[], incoming: IncomingRecord[], fallbackDate: string): { listings: Listing[]; added: number; updated: number } {
  const listings = existing.map((l) => structuredClone(l));
  let added = 0;
  let updated = 0;
  for (const rec of incoming) {
    const date = rec.collectedAt ?? fallbackDate;
    const m = findMatch(rec, listings);
    if (m) { listings[m.index] = updateRecord(listings[m.index], rec, date, m.how); updated++; }
    else { listings.push(newRecord(rec, date)); added++; }
  }
  return { listings, added, updated };
}
