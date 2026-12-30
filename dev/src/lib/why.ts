import type { Listing, ScoreParts } from '../types.ts';

// Short, scannable reason text: biggest point-earner first, at most 4 pieces.
const money = (n: number) => (n >= 1000 ? `$${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : `$${Math.round(n).toLocaleString('en-US')}`);

type WhyInput = Pick<Listing, 'price' | 'miles' | 'year'>;

export function whyText(rec: WhyInput, parts: ScoreParts, med: number | null): string {
  const pieces: Array<[number, string]> = [];
  if (typeof rec.price === 'number' && typeof med === 'number' && med > 0) {
    const diff = med - rec.price;
    const text = Math.abs(diff) <= med * 0.01 ? 'Near median price'
      : diff > 0 ? `${money(diff)} under median` : `${money(-diff)} over median`;
    pieces.push([parts.price, text]);
  }
  if (typeof rec.miles === 'number') {
    pieces.push([parts.miles, rec.miles >= 1000 ? `${(Math.round(rec.miles / 100) / 10).toString().replace(/\.0$/, '')}k mi` : `${rec.miles} mi`]);
  }
  if (parts.certified) pieces.push([parts.certified, 'Hyundai CPO']);
  if (parts.year) pieces.push([parts.year, `${rec.year} model`]);
  return pieces
    .map((p, i) => [p[0], p[1], i] as const)
    .sort((a, b) => b[0] - a[0] || a[2] - b[2])
    .slice(0, 4)
    .map((p) => p[1])
    .join('; ');
}
