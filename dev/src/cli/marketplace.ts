// npm run marketplace: merge dev/data/ioniq5/incoming/marketplace.json (written by
// Claude after browsing Marketplace in your own browser) into
// dev/data/ioniq5/manual-listings.json, then rebuild. Stays on this computer.
// Adds and updates only; never deletes. Stores no seller names or contacts.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Listing } from '../types.ts';
import { fnv1a } from '../lib/ids.ts';
import { checkListing } from '../lib/criteria.ts';
import { build } from './build.ts';
import { localDate } from './update.ts';

interface Found {
  url: string; price: number | null; miles: number | null; year: number | null;
  title?: string; location?: string; distanceMiles?: number | null; color?: string | null; notes?: string[];
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const inFile = join(root, 'dev', 'data', 'ioniq5', 'incoming', 'marketplace.json');
const outFile = join(root, 'dev', 'data', 'ioniq5', 'manual-listings.json');
if (!existsSync(inFile)) {
  console.error('No dev/data/ioniq5/incoming/marketplace.json. Collect first (see the Marketplace prompt in dev/docs/collecting.md).');
  process.exit(1);
}
const incoming = JSON.parse(readFileSync(inFile, 'utf8')) as { collectedAt?: string; records: Found[] };
const date = incoming.collectedAt ?? localDate();
const listings: Listing[] = existsSync(outFile) ? JSON.parse(readFileSync(outFile, 'utf8')) : [];
let added = 0, updated = 0, skipped = 0;

// Same item, different URL spellings (www./m., trailing slash) → one id.
const canonical = (raw: string): string | null => {
  const clean = raw.split(/[?#]/)[0];
  if (!/^https?:\/\//i.test(clean)) return null;
  const item = clean.match(/\/marketplace\/item\/(\d+)/);
  return item ? `https://www.facebook.com/marketplace/item/${item[1]}/` : clean;
};

for (const f of incoming.records) {
  const url = typeof f.url === 'string' ? canonical(f.url) : null;
  if (!url) { skipped++; console.log(`  skipped: missing or non-http URL`); continue; }
  const check = checkListing({ title: f.title ?? `Hyundai Ioniq 5 Limited`, vin: null, year: f.year, miles: f.miles, distanceMiles: f.distanceMiles ?? null, price: f.price, source: 'facebook-marketplace', url, sources: [] });
  if (!check.ok) { skipped++; console.log(`  skipped ${url}: ${check.reason}`); continue; }
  const id = `facebook-marketplace:${fnv1a(url)}`;
  const notes = ['verify title and accident history', ...check.notes.filter((n) => n !== 'verify history'),
    ...(f.location ? [`location: ${f.location}`] : []), ...(f.notes ?? [])];
  const ex = listings.find((l) => l.id === id || (l.url && canonical(l.url) === url));
  if (ex) {
    ex.priceHistory ??= [];
    ex.notes ??= [];
    ex.sources ??= [];
    if (typeof f.price === 'number' && f.price !== ex.price) {
      ex.priceHistory.push({ date, price: f.price });
      ex.price = f.price;
      const first = ex.priceHistory[0]?.price;
      ex.priceDrop = typeof first === 'number' && first > f.price ? first - f.price : false;
    }
    const src = ex.sources.find((s) => s.name === 'facebook-marketplace');
    if (src) { src.price = ex.price; src.lastSeen = date; }
    else ex.sources.push({ name: 'facebook-marketplace', url, price: ex.price, lastSeen: date });
    if (f.miles != null) ex.miles = f.miles;
    if (!ex.lastSeen || date > ex.lastSeen) ex.lastSeen = date;
    ex.notes = [...new Set([...ex.notes, ...notes])];
    updated++;
  } else {
    listings.push({
      id, vin: null, year: f.year, trim: 'Limited', price: f.price, miles: f.miles, certified: 'Used',
      seller: 'Private seller', sellerType: 'private', sellerAddress: null, sellerPhone: null,
      distanceMiles: f.distanceMiles ?? null, color: f.color ?? null, source: 'facebook-marketplace', url,
      sources: [{ name: 'facebook-marketplace', url, price: f.price, lastSeen: date }],
      accidentReported: null, titleStatus: 'unknown', historyVerified: false, priceDrop: false,
      firstSeen: date, lastSeen: date, notes, priceHistory: typeof f.price === 'number' ? [{ date, price: f.price }] : [],
      dedupedBy: null,
    });
    added++;
  }
}

writeFileSync(outFile, JSON.stringify(listings, null, 2) + '\n');
const done = join(root, 'dev', 'data', 'ioniq5', 'incoming', 'processed');
mkdirSync(done, { recursive: true });
renameSync(inFile, join(done, `marketplace-${date}-${Date.now()}.json`));
await build({ root });
console.log(`Marketplace: +${added} new, ${updated} updated, ${skipped} skipped. Saved on this computer only.`);
