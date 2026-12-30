// Runner for one Hyundai dealer's used-inventory tab (bundle.ts prepends the parser
// and defines DEALER from dealers.json). Reads only: scrolls so lazy cards load,
// then parses the page's JSON-LD and vehicle cards. Makes no extra requests.
import type { Dealer, IncomingRecord } from '../types.ts';
import { dsIsChallenge, dsTotalFromText, dsVehicleCount, dsVinFromHref, parseDealerVehicles } from './parse-dealersite.ts';

declare const DEALER: Dealer;

async function run(): Promise<{ collectedAt: string; source: 'dealersite'; dealer: string; blocked: string | null; records: IncomingRecord[]; seen: number; more: string | null }> {
  const collectedAt = new Date().toLocaleDateString('en-CA');
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const base = { collectedAt, source: 'dealersite' as const, dealer: DEALER.key };
  const challenged = () => dsIsChallenge(document.title, document.body.innerText);
  if (challenged()) return { ...base, blocked: 'challenge page', records: [], seen: 0, more: null };
  // Lists often render cards lazily (only the ones near the viewport), so scroll
  // in steps and harvest the visible cards each time.
  const blocksNow = () => [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => s.textContent ?? '');
  const cards: { text: string; href: string; vin: string | null }[] = [];
  const seenCards = new Set<string>();
  const harvest = () => {
    for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href]')) {
      // Prefer the real vehicle card over a small inner element whose class also says "vehicle".
      let box: Element | null = null;
      for (const sel of ['[class*="vehicle-card"]', 'article', 'li', '[class*="card"]', '[class*="vehicle"]']) { box = a.closest(sel); if (box) break; }
      const text = ((box as HTMLElement | null)?.innerText ?? box?.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (!box || text.length >= 1500 || !/ioniq/i.test(text)) continue;
      const vin = box.getAttribute('data-vin') ?? box.querySelector('[data-vin]')?.getAttribute('data-vin') ?? null;
      const key = `${vin ?? ''}|${a.href}`;
      if (!seenCards.has(key)) { seenCards.add(key); cards.push({ text, href: a.href, vin }); }
    }
  };
  window.scrollTo(0, 0);
  await sleep(600);
  for (let i = 0; i < 40; i++) {
    harvest();
    const before = window.scrollY;
    window.scrollBy(0, Math.round(window.innerHeight * 0.7));
    await sleep(700);
    if (window.scrollY === before && i > 3) break;
  }
  harvest();
  if (challenged()) return { ...base, blocked: 'challenge page', records: [], seen: 0, more: null };
  const blocks = blocksNow();
  const records = parseDealerVehicles(blocks, cards, DEALER, location.href);
  // How many vehicles the page embeds vs. the total it announces ("1,234 vehicles"): paging shows up as `more`.
  const seen = Math.max(dsVehicleCount(blocks), new Set(cards.map((c) => c.vin ?? dsVinFromHref(c.href)).filter(Boolean)).size);
  const total = dsTotalFromText(document.body.innerText);
  const more = total > seen ? `page embeds ${seen} of ${total} vehicles; search "Ioniq 5" or open the next page and run again` : null;
  return { ...base, blocked: null, records, seen, more };
}
