// Pure parser for one AutoTempest result (browser-safe; see parse-autotrader.ts).
// Phase 1 is dealers only: Facebook, eBay, Craigslist and dealer-less items
// are skipped so no private seller's details are ever stored.
import type { IncomingRecord } from '../types.ts';

export interface AutotempestRaw {
  siteCode: string; title: string; priceText: string; mileageText: string; cityText: string;
  distanceText: string; dealerText: string; href: string; imageUrl: string; detailsText: string;
  far: boolean; // listed under "Beyond 60 mi."
}

const PRIVATE_SITES = new Set(['fbm', 'fb', 'eb', 'cl', 'craigslist', 'ebay', 'facebook']);
const HOST_NAMES: Record<string, string> = { 'cars.com': 'cars.com', 'cargurus.com': 'cargurus', 'autotrader.com': 'autotrader', 'carvana.com': 'carvana', 'truecar.com': 'truecar' };
const atInt2 = (s: string | null | undefined): number | null => (s == null ? null : parseInt(String(s).replace(/[^\d]/g, ''), 10) || null);
const stripQuery = (u: string): string | null => (u ? u.split(/[?#]/)[0] : null);
const hostOf = (u: string | null) => (u || '').replace(/^https?:\/\/(www\.)?/, '').split('/')[0];

export function parseAutotempestItem(raw: AutotempestRaw): IncomingRecord | { skip: string } {
  const dealer = (raw.dealerText || '').trim();
  if (PRIVATE_SITES.has(raw.siteCode) || !dealer) return { skip: 'private' };
  const dist = (raw.distanceText || '').match(/([\d,]+(?:\.\d+)?)\s*mi/)?.[1]; // "(40 mi. from ...)" or "40.5 mi away"
  const distanceMiles = dist == null ? null : Math.round(parseFloat(dist.replace(/,/g, '')));
  const miles = atInt2(raw.mileageText);
  // Some nearby dealers show a city but no distance: keep those (checkListing adds "verify distance").
  if (raw.far) return { skip: 'far' };
  // Under 300 miles = a new car.
  if (miles != null && miles < 300) return { skip: 'new' };
  const title = (raw.title || '').replace(/\s+/g, ' ').trim();
  const ym = title.match(/^(\d{4})\s+Hyundai\s+IONIQ\s*5\s*(.*)$/i);
  const vin = ((raw.imageUrl || '').match(/\/([A-HJ-NPR-Z0-9]{17})_/) || [])[1] ?? null;
  const url = stripQuery(raw.href);
  const price = atInt2(raw.priceText);
  const name = HOST_NAMES[hostOf(url)] ?? 'autotempest';
  const certified = /\bcertified\b/i.test(raw.detailsText || '') && /hyundai/i.test(dealer) ? 'Hyundai Certified' : 'Used';
  return {
    title, vin, year: ym ? parseInt(ym[1], 10) : null, trim: ym ? ym[2] || null : null,
    price, miles, certified, condition: 'used',
    seller: dealer, sellerType: 'dealer', sellerAddress: null, sellerPhone: null,
    distanceMiles, color: null, source: name, url,
    sources: [{ name, url, listingId: null, price }],
    vhr: null, badges: { priceDrop: false }, notes: [], dedupedBy: null,
  };
}
