// Runner for the AutoTempest results tab (bundle.ts prepends the parser).
// Waits until the result count stops changing (sources load one by one),
// then reads every result. Reads only; makes no extra requests.
// AutoTempest serves one of two layouts: classic (retired after 2027-01-03)
// and the new results page. Both are read into the same AutotempestRaw.
import type { IncomingRecord } from '../types.ts';
import { parseAutotempestItem, type AutotempestRaw } from './parse-autotempest.ts';

const CLASSIC = 'li.result-list-item';
const CARD = '[data-result-card]';
const BEYOND = /beyond \d+\s*mi/i;
const clean = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

function readClassic(li: Element): AutotempestRaw {
  const txt = (sel: string) => clean(li.querySelector(sel));
  return {
    siteCode: li.querySelector<HTMLElement>('section.search-result')?.dataset.backendSitecode ?? '',
    title: txt('h2 .listing-title a.source-link') || txt('h2'),
    priceText: txt('.label--price'),
    mileageText: txt('.mileage'),
    cityText: txt('.city'),
    distanceText: txt('.distance'),
    dealerText: txt('.dealerName'),
    href: li.querySelector<HTMLAnchorElement>('a.listing-link')?.href ?? '',
    imageUrl: li.querySelector<HTMLElement>('.image')?.dataset.img ?? '',
    detailsText: txt('.details'),
    far: !!li.closest('#extended-results') || BEYOND.test(clean(li)),
  };
}

// New layout: class names are "<build hash>_<name>", so match the name after the hash.
function readCard(card: Element): AutotempestRaw {
  const byName = (name: string) =>
    [...card.querySelectorAll(`[class*="_${name}"]`)].find((e) => [...e.classList].some((c) => c.endsWith(`_${name}`)));
  const link = card.querySelector<HTMLAnchorElement>('a[class*="_cardLink"]') ?? card.querySelector<HTMLAnchorElement>('h2 a, h3 a');
  const img = card.querySelector<HTMLImageElement>('img[data-img]') ?? card.querySelector<HTMLImageElement>('img');
  return {
    siteCode: (card.closest('[id]')?.id ?? '').split('-')[0], // the grid cell's id: "cm-<listing id>"
    title: clean(link),
    priceText: clean(byName('price')),
    mileageText: clean(byName('priceMileage')),
    cityText: clean(byName('locationName')),
    distanceText: clean(byName('distance')), // absent on "Beyond 60 mi." cards
    dealerText: clean(byName('dealerChip')), // absent on private sellers and Carvana
    href: link?.href ?? '',
    imageUrl: img?.dataset.img ?? img?.src ?? '',
    detailsText: clean(byName('descriptionWrap')),
    far: BEYOND.test(clean(card)),
  };
}

export async function run() {
  const collectedAt = new Date().toLocaleDateString('en-CA');
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const fail = (blocked: string) => ({ collectedAt, source: 'autotempest', blocked, layout: null, records: [], skipped: 0 });
  let last = -1;
  let same = 0; // a slow source can pause the count, so wait for three equal reads in a row
  for (let waited = 0; waited < 30000; waited += 3000) {
    const n = document.querySelectorAll(`${CLASSIC}, ${CARD}`).length;
    same = n === last && n > 0 ? same + 1 : 0;
    if (same === 2) break;
    last = n;
    await sleep(3000);
  }
  if (/captcha|verify you are human/i.test(document.body.innerText.slice(0, 3000))) return fail('challenge page');

  const raws = new Map<string, AutotempestRaw>();
  const layout = document.querySelector(CARD) ? 'new' : 'classic';
  if (layout === 'new') {
    // Rows are positioned by a virtual list, so read while scrolling in case only nearby rows are in the page.
    const harvest = () => {
      for (const card of document.querySelectorAll(CARD)) {
        const raw = readCard(card);
        const key = card.closest('[id]')?.id || raw.href;
        if (key) raws.set(key, raw);
      }
    };
    window.scrollTo({ top: 0, behavior: 'instant' });
    for (let i = 0; i < 150; i++) { // a narrow window makes ~90 cards about 75 screens tall
      harvest();
      const before = window.scrollY;
      window.scrollBy({ top: window.innerHeight, behavior: 'instant' });
      await sleep(100);
      if (window.scrollY === before) break;
    }
    harvest();
  } else {
    [...document.querySelectorAll(CLASSIC)].forEach((li, i) => raws.set(String(i), readClassic(li)));
  }
  // An empty "ok" run would make the page hide every AutoTempest car as gone, so report it as blocked.
  if (!raws.size) return fail('no results read: the page layout may have changed');
  // Same if a field can't be read on any card (its class was renamed): don't save half-read cars.
  const fields = ['title', 'priceText', 'mileageText', 'distanceText', 'dealerText', 'href', 'imageUrl'] as const;
  const unread = fields.filter((f) => ![...raws.values()].some((r) => r[f]));
  if (unread.length) return fail(`could not read ${unread.join(', ')}: the page layout may have changed`);

  const records: IncomingRecord[] = [];
  let skipped = 0;
  for (const raw of raws.values()) {
    const r = parseAutotempestItem(raw);
    if ('skip' in r) skipped++;
    else if (/limited/i.test(r.title ?? '')) records.push(r);
  }
  return { collectedAt, source: 'autotempest', blocked: null, layout, records, skipped };
}
