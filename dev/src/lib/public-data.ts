// The only data the public page gets. Each field is copied by name (never spread
// a listing): addresses or distances would show roughly where you live.
import type { PublicCar, PublicData, ScoredListing } from '../types.ts';

const ALLOWED_NOTES = new Set(['verify miles', 'verify history', 'verify price', 'price now over $35k']);
// Same link rule as listingLinks() in page/app.ts, which can't be imported here.
const OTHER_ORDER = ['autotempest', 'cars.com', 'cargurus', 'autotrader'];
const SOURCE_NAMES: Record<string, string> = { autotrader: 'Autotrader', autotempest: 'AutoTempest', 'cars.com': 'Cars.com', cargurus: 'CarGurus' };

function links(l: ScoredListing): PublicCar['links'] {
  const valid = l.sources.flatMap((s) => (s.url && /^https?:\/\//i.test(s.url) ? [{ name: s.name, url: s.url, old: s.old }] : []));
  const current = valid.filter((s) => !s.old);
  const srcs = current.length ? current : valid;
  const dealer = srcs.find((s) => s.name === 'dealersite');
  const rank = (name: string) => OTHER_ORDER.indexOf(name) + 1 || 99;
  const other = srcs.filter((s) => s.name !== 'dealersite').sort((a, b) => rank(a.name) - rank(b.name))[0];
  return [
    ...(dealer ? [{ label: 'Dealer site', url: dealer.url }] : []),
    ...(other ? [{ label: SOURCE_NAMES[other.name] ?? 'Listing', url: other.url }] : []),
  ];
}

export function toPublicData(listings: ScoredListing[], updatedAt: string | null): PublicData {
  const cars = listings
    .filter((l) => l.sellerType === 'dealer' && !l.gone && !l.accidentReported && l.titleStatus !== 'branded')
    .sort((a, b) => b.score - a.score)
    .map((l, i): PublicCar => ({
      key: `c${i + 1}`,
      year: l.year,
      price: l.price,
      miles: l.miles,
      certified: l.certified === 'Hyundai Certified',
      dealer: l.seller ?? 'Unknown dealer',
      color: l.color,
      score: l.score,
      why: l.why,
      priceDrop: l.priceDrop,
      historyVerified: l.historyVerified,
      possibleDuplicate: l.dedupedBy === 'miles',
      notes: l.notes.filter((n) => ALLOWED_NOTES.has(n)),
      links: links(l),
    }));
  return { updatedOn: updatedAt ? new Date(updatedAt).toLocaleDateString('en-CA') : null, cars };
}
