// 32-bit FNV-1a over UTF-16 code units. The page's Add listing form uses an
// identical copy so ids match between Node and the browser.
export function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export interface IdInput {
  vin?: string | null;
  source: string;
  url?: string | null;
  year?: number | null;
  miles?: number | null;
  price?: number | null;
}

export function listingId({ vin, source, url, year, miles, price }: IdInput): string {
  if (vin && vin.length === 17) return vin.toUpperCase();
  const key = url || `${year}|${miles}|${price}`;
  return `${source}:${fnv1a(key)}`;
}
