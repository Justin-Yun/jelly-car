// Runner for the Autotrader search tab (bundle.ts prepends the parser).
// Reads the cards on the current results page, then loads each listing page
// one at a time (same-origin, the tab's own session). Stops at the first
// non-200 or block page and never retries.
import type { IncomingRecord } from '../types.ts';
import { parseAutotraderCard, parseAutotraderListing, toAutotraderRecord } from './parse-autotrader.ts';

export async function run() {
  const collectedAt = new Date().toLocaleDateString('en-CA');
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const cards = [...document.querySelectorAll<HTMLElement>('[data-cmp="inventoryListing"]')].filter((c) => /^\d+$/.test(c.id));
  const matches = (document.body.innerText.match(/(\d+) Matches/) || [])[1];
  const records: IncomingRecord[] = [];
  const skipped: Array<{ id: string; reason: string }> = [];
  for (const c of cards) {
    const card = parseAutotraderCard(c.innerText);
    if (card.sellerType === 'private') { skipped.push({ id: c.id, reason: 'private' }); continue; }
    const res = await fetch(`/cars-for-sale/vehicle/${c.id}`);
    const detail = res.ok ? parseAutotraderListing(await res.text()) : { blocked: true };
    if (detail.blocked) {
      return { collectedAt, source: 'autotrader', blocked: `listing ${c.id}: HTTP ${res.status} or block page`, records, skipped };
    }
    records.push(toAutotraderRecord(c.id, card, detail));
    await sleep(1500);
  }
  const more = matches && Number(matches) > cards.length ? `page shows ${cards.length} of ${matches}; open the next page (&firstRecord=25) and run again` : null;
  return { collectedAt, source: 'autotrader', blocked: null, records, skipped, more };
}
