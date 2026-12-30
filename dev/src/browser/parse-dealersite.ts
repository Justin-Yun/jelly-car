// Pure parser for a Hyundai dealer's own used-inventory page. Browser-safe:
// bundle.ts strips types and inlines this file into the snippet Claude runs in
// the dealer's tab. No runtime imports allowed here (type-only imports are fine).
// Reads schema.org Vehicle/Car/Product JSON-LD (most dealer platforms embed it),
// and falls back to cards that show a 17-character VIN.
import type { Dealer, IncomingRecord } from '../types.ts';

// First number in the text, decimals kept then rounded: "31798.00" is 31798, "$31,798" is 31798.
const dsNum = (s: unknown): number | null => {
  const n = parseFloat((String(s ?? '').replace(/,/g, '').match(/\d+(?:\.\d+)?/) || [])[0] ?? '');
  return Number.isFinite(n) ? Math.round(n) : null;
};
// A price under $5,000 is "call for price", a deposit or a savings amount, never the car's price.
const dsPrice = (v: unknown): number | null => { const n = dsNum(v); return n != null && n >= 5000 && n <= 250000 ? n : null; };
const dsMilesN = (v: unknown): number | null => { const n = dsNum(v); return n != null && n <= 250000 ? n : null; };
const VIN_RE = /\b[A-HJ-NPR-Z0-9]{17}\b/;
// Some sites put the VIN only in the car's link, often lowercase: ".../ioniq-5-limited-km8krddf5ru294937/".
// VINs end in digits, which rules out long words and page ids.
export const dsVinFromHref = (href: string): string | null =>
  (href.match(/(?<![a-z0-9])[a-hj-npr-z0-9]{13}\d{4}(?![a-z0-9])/i) || [])[0]?.toUpperCase() ?? null;
const dsAbs = (href: string, base: string): string | null => {
  try { const u = new URL(href, base); if (u.protocol !== 'https:' && u.protocol !== 'http:') return null; u.search = ''; u.hash = ''; return u.toString(); } catch { return null; }
};
const dsFirst = (v: any): any => (Array.isArray(v) ? v[0] : v);
// Cards often say "12,596 mi" or "Mileage 12,596".
const dsMiles = (raw: string): number | null => {
  // EV driving range ("303 mi range", "Range: 303 mi") is not mileage.
  const t = raw.replace(/range\W{0,3}[\d,]{2,4}\s*(?:mi\b|miles)/gi, ' ').replace(/[\d,]{2,4}\s*(?:mi\b|miles)\s*(?:of\s+)?range/gi, ' ');
  return dsMilesN((t.match(/(?:mileage|odometer)\D{0,6}([\d,]{3,7})/i) || t.match(/([\d,]{3,7})\s*(?:mi\b|miles)/i) || [])[1]);
};
// The price on a card: the number after a "...Price" label (last one wins: "Was Price $40,000 ... Price $33,000"), else the first $ amount of $5,000 or more.
const dsCardPrice = (t: string): number | null => {
  const labeled = [...t.matchAll(/price\s*:?\s*\$\s?([\d,]{4,8})/gi)].map((m) => dsPrice(m[1])).filter((n): n is number => n != null);
  if (labeled.length) return labeled[labeled.length - 1];
  for (const m of t.matchAll(/\$\s?([\d,]{4,8})/g)) { const n = dsPrice(m[1]); if (n != null) return n; }
  return null;
};

// Bot checks: the tab title, or short body text with the usual wording.
// A long normal page that merely mentions reCAPTCHA is not a challenge.
export function dsIsChallenge(title: string, bodyText: string): boolean {
  if (/just a moment|attention required|access denied|security check/i.test(title)) return true;
  return bodyText.length < 1500 && /captcha|verify(?:ing)? you are human|checking your browser|security verification|review the security of your connection|unusual traffic|access denied/i.test(bodyText);
}
// "13 vehicles" style result counts; marketing like "5,000 cars sold" is ignored.
export function dsTotalFromText(text: string): number {
  const nums = [...text.matchAll(/\b([\d,]{1,6})\s+(?:vehicles|results|matches)\b(?!\s+(?:sold|served))/gi)].map((m) => Number(m[1].replace(/,/g, '')) || 0);
  return Math.max(0, ...nums);
}
// How many vehicle nodes the page's JSON-LD holds (an ItemList counts each car).
export function dsVehicleCount(blocks: string[]): number { return dsVehicleNodes(blocks).length; }

// Every JSON-LD node (also inside @graph and arrays) that looks like a vehicle.
function dsVehicleNodes(blocks: string[]): any[] {
  const out: any[] = [];
  const visit = (n: any, depth = 0) => {
    if (!n || typeof n !== 'object' || depth > 6) return;
    if (Array.isArray(n)) { n.forEach((x) => visit(x, depth + 1)); return; }
    const t = [n['@type']].flat().join(' ');
    if (/\b(Vehicle|Car|Product)\b/.test(t) && (n.vehicleIdentificationNumber || n.productID || n.name)) { out.push(n); return; }
    // @graph, ItemList > itemListElement > item, and similar wrappers.
    for (const v of Object.values(n)) visit(v, depth + 1);
  };
  for (const b of blocks) { try { visit(JSON.parse(b)); } catch { /* not JSON: skip */ } }
  return out;
}

function dsRecord(f: { name: string; model: string; trim: string; year: number | null; vin: string | null; price: number | null; miles: number | null; color: string | null; url: string | null; certified: boolean; isNew: boolean }, dealer: Dealer): IncomingRecord | null {
  // Trim and model come from the name/model/trim fields only, never the description.
  const id = `${f.name} ${f.model} ${f.trim}`;
  if (!/ioniq\s*5/i.test(id) || !/\blimited\b/i.test(id)) return null;
  let title = (f.name || `${f.year ?? ''} Hyundai IONIQ 5`).replace(/\s+/g, ' ').trim();
  if (!/\blimited\b/i.test(title)) title += ' Limited'; // checkListing reads the trim from the title
  return {
    title, vin: f.vin, year: f.year, trim: 'Limited', price: f.price, miles: f.miles,
    certified: f.certified ? 'Hyundai Certified' : 'Used', condition: f.isNew ? 'new' : 'used',
    seller: dealer.name, sellerType: 'dealer', sellerAddress: null, sellerPhone: null,
    distanceMiles: dealer.distanceMiles, color: f.color, source: 'dealersite', url: f.url,
    sources: [{ name: 'dealersite', url: f.url, listingId: f.vin, price: f.price }],
    vhr: null, badges: { priceDrop: false },
    notes: dealer.skipDistanceCheck ? ['owner-picked dealer'] : [], dedupedBy: null,
  };
}

export function parseDealerVehicles(jsonLdBlocks: string[], cards: { text: string; href: string; vin?: string | null }[], dealer: Dealer, pageUrl: string): IncomingRecord[] {
  const found = new Map<string, IncomingRecord>();
  const add = (rec: IncomingRecord | null) => {
    if (!rec) return;
    const key = rec.vin ?? rec.url;
    if (!key) return;
    const have = found.get(key);
    if (!have) { found.set(key, rec); return; }
    // Same car again (another link on its card): keep the first, but fill in a missing link.
    if (!have.url && rec.url) { have.url = rec.url; have.sources[0].url = rec.url; }
  };
  const cardFor = (vin: string | null, url: string | null) =>
    cards.find((c) => (vin && (c.vin === vin || c.href.toLowerCase().includes(vin.toLowerCase()) || c.text.includes(vin))) || (url && dsAbs(c.href, pageUrl) === url));

  for (const n of dsVehicleNodes(jsonLdBlocks)) {
    const offer = dsFirst(n.offers);
    const vin = String(n.vehicleIdentificationNumber ?? n.productID ?? '').toUpperCase();
    const url = dsAbs(String(n.url ?? offer?.url ?? ''), pageUrl);
    const card = cardFor(vin || null, url);
    const name = String(n.name ?? '');
    add(dsRecord({
      name, model: String(n.model?.name ?? n.model ?? ''), trim: String(n.vehicleConfiguration ?? n.trim ?? ''),
      year: dsNum(n.vehicleModelDate ?? n.modelDate) ?? dsNum((name.match(/\b(20\d{2})\b/) || [])[1]),
      vin: VIN_RE.test(vin) ? vin : null,
      price: dsPrice(offer?.price ?? offer?.lowPrice),
      miles: dsMilesN(n.mileageFromOdometer?.value ?? n.mileageFromOdometer) ?? (card ? dsMiles(card.text) : null),
      color: n.color ? String(n.color) : null, url,
      certified: /certified|\bcpo\b/i.test(`${name} ${offer?.description ?? ''} ${card?.text ?? ''}`),
      isNew: /NewCondition/i.test(String(n.itemCondition ?? offer?.itemCondition ?? '')),
    }, dealer));
  }

  // Fallback: cards with a VIN that JSON-LD didn't cover.
  for (const c of cards) {
    const t = c.text.replace(/\s+/g, ' ');
    const vin = (c.vin && VIN_RE.test(c.vin) ? c.vin.toUpperCase() : null) ?? (t.match(VIN_RE) || [])[0] ?? dsVinFromHref(c.href);
    if (!vin || found.get(vin)?.url) continue;
    // One trim word (plus AWD/RWD) right after the model, so "SEL Limited Time Special" is not a Limited.
    const tm = t.match(/\b(20\d{2})\s+Hyundai\s+(IONIQ\s*5)\s+([A-Za-z]+)(?:\s+(?:AWD|RWD|2WD|4WD))?(?=\s*(?:VIN|Mileage|\$|\d))/i);
    const strict = t.match(/\b(20\d{2})\s+Hyundai\s+(IONIQ\s*5)\s+(Limited)\b/i);
    const m = tm ?? strict;
    const url = dsAbs(c.href, pageUrl); // Planet marks certified cars only in the link ("/cpo/")
    add(dsRecord({
      name: m ? `${m[1]} Hyundai ${m[2]} ${m[3]}` : '', model: m ? m[2] : '', trim: m ? m[3] : '',
      year: m ? parseInt(m[1], 10) : null, vin,
      price: dsCardPrice(t), miles: dsMiles(t),
      color: null, url, certified: /certified|\bcpo\b/i.test(`${t} ${url ?? ''}`), isNew: /\bnew\s+20\d{2}\b/i.test(t) && !/\bused\b/i.test(t),
    }, dealer));
  }
  return [...found.values()];
}
