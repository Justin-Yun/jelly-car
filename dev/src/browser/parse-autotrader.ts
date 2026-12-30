// Pure parsers for Autotrader. Browser-safe: bundle.ts strips types and
// inlines this file into the snippet Claude runs inside the Autotrader tab.
// No runtime imports allowed here (type-only imports are fine).
import type { IncomingRecord } from '../types.ts';

export interface AutotraderCard {
  title: string | null; year: number | null; trim: string | null; miles: number | null; price: number | null;
  certified: 'Hyundai Certified' | 'Used'; otherCertified: boolean; condition: 'used' | 'new';
  seller: string | null; sellerType: 'dealer' | 'private'; sellerPhone: string | null;
  distanceMiles: number | null; priceDrop: boolean | number;
}
export interface AutotraderDetail {
  blocked: boolean; vin?: string | null; color?: string | null; vhr?: string[] | null; seller?: string | null;
  miles?: number | null; sellerAddress?: string | null; sellerPhone?: string | null;
}

const atInt = (s: string | null | undefined): number | null => (s == null ? null : parseInt(String(s).replace(/[^\d]/g, ''), 10));
const fmtPhone = (d: string | null): string | null => (d && d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : d || null);

export function parseAutotraderCard(text: string): AutotraderCard {
  const t = text.replace(/\s+/g, ' ');
  const tm = t.match(/(\d{4}) Hyundai (Ioniq 5|IONIQ 5)\s+(.+?) (\d+(?:\.\d+)?)K mi/i);
  const price = atInt((t.match(/\b\d{2,3},\d{3}\b/) || [])[0]);
  const sellerM = t.match(/\d{2,3},\d{3}(?: Dealer Fees Included| No Additional Dealer Fees)? (.+?) (\d+) mi\. away/);
  const rawSeller = sellerM ? sellerM[1].trim() : null;
  const dropAmt = t.match(/Price Drop -\$([\d,]+)/);
  const isPrivate = /\bPrivate Seller\b/i.test(t);
  const certified = /Hyundai Certified/.test(t) ? 'Hyundai Certified' : 'Used';
  return {
    title: tm ? `${tm[1]} Hyundai ${tm[2]} ${tm[3]}` : null,
    year: tm ? parseInt(tm[1], 10) : null,
    trim: tm ? tm[3] : null,
    miles: tm ? Math.round(parseFloat(tm[4]) * 1000) : null,
    price,
    certified,
    otherCertified: certified !== 'Hyundai Certified' && /\bCertified\b/.test(t),
    condition: /^(?:.*? )?New \d{4} /.test(t) ? 'new' : 'used',
    seller: isPrivate || rawSeller === 'Dealer' ? null : rawSeller,
    sellerType: isPrivate ? 'private' : 'dealer',
    sellerPhone: (t.match(/\(\d{3}\) \d{3}-\d{4}/) || [])[0] || null,
    distanceMiles: sellerM ? parseInt(sellerM[2], 10) : atInt((t.match(/(\d+) mi\. away/) || [])[1]),
    priceDrop: dropAmt ? atInt(dropAmt[1]) ?? true : /Price Drop/.test(t),
  };
}

export function parseAutotraderListing(raw: string): AutotraderDetail {
  if (/akamai-block|page unavailable|captcha/i.test(raw.slice(0, 5000))) return { blocked: true };
  const h = raw.replace(/\\"/g, '"');
  const m = (re: RegExp): string | null => (h.match(re) || [])[1] ?? null;
  const vhrRaw = m(/"vhrPreview":\[([^\]]*)\]/);
  const addr = h.match(/"PostalAddress"[^}]*\}/);
  let sellerAddress: string | null = null;
  if (addr) {
    const a = (k: string) => (addr[0].match(new RegExp(`"${k}":"([^"]*)"`)) || [])[1];
    sellerAddress = `${a('streetAddress')}, ${a('addressLocality')}, ${a('addressRegion')} ${a('postalCode')}`;
  }
  return {
    blocked: false,
    vin: m(/"vin":"([A-HJ-NPR-Z0-9]{17})"/),
    color: m(/"exteriorColor":"([^"]+)"/),
    vhr: vhrRaw == null ? null : (vhrRaw.match(/"([A-Z_]+)"/g) || []).map((s) => s.replace(/"/g, '')),
    seller: m(/"ownerName":"([^"]+)"/),
    miles: atInt(m(/"mileageFromOdometer":\{[^}]*?"value":"([\d,]+)"/)),
    sellerAddress,
    sellerPhone: fmtPhone(m(/"telephone":"(\d{10})"/)),
  };
}

export function toAutotraderRecord(listingId: string, card: AutotraderCard, detail: AutotraderDetail): IncomingRecord {
  const url = `https://www.autotrader.com/cars-for-sale/vehicle/${listingId}`;
  const dealer = card.sellerType === 'dealer';
  return {
    title: card.title, vin: detail.vin ?? null, year: card.year, trim: card.trim, price: card.price,
    miles: detail.miles ?? card.miles, certified: card.certified, condition: card.condition,
    seller: dealer ? detail.seller ?? card.seller : 'Private seller', sellerType: card.sellerType,
    sellerAddress: dealer ? detail.sellerAddress ?? null : null,
    sellerPhone: dealer ? detail.sellerPhone ?? card.sellerPhone : null,
    distanceMiles: card.distanceMiles, color: detail.color ?? null, source: 'autotrader', url,
    sources: [{ name: 'autotrader', url, listingId, price: card.price }],
    vhr: detail.vhr ?? null, badges: { priceDrop: card.priceDrop },
    notes: card.otherCertified ? ['certified (non-Hyundai program)'] : [], dedupedBy: null,
  };
}
