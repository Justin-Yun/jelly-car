// npm run build: score every listing (scraped + manual), apply the saved
// marks, and inline everything into dev/index.html so it opens from disk.
// Also builds docs/index.html, the read-only list that is safe to publish.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Listing, ListingsFile, PageData } from '../types.ts';
import { scoreAll, median } from '../lib/score.ts';
import { isGone, isOldSource } from '../lib/gone.ts';
import { listingId } from '../lib/ids.ts';
import { readFavs, readMarks } from '../lib/marks.ts';
import { browserJs } from '../lib/transpile.ts';
import { toPublicData } from '../lib/public-data.ts';

const readJson = <T>(f: string, fallback: T): T => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) as T : fallback);

// Only http(s) links reach the page (blocks javascript: and similar).
const safeUrl = (u: string | null | undefined): string | null => (u && /^https?:\/\//i.test(u) ? u : null);

// Manual (Marketplace / private) entries: force the no-PII, unverified shape.
function normalizeManual(r: Partial<Listing>): Listing {
  const source = r.source ?? 'facebook-marketplace';
  const notes = [...new Set([...(r.notes ?? []), 'verify title and accident history'])];
  return {
    certified: 'Used', trim: 'Limited', sellerAddress: null, sellerPhone: null, color: null,
    distanceMiles: null, priceDrop: false, priceHistory: [], dedupedBy: null,
    year: null, price: null, miles: null,
    ...r,
    id: r.id ?? listingId({ source, url: r.url, year: r.year, miles: r.miles, price: r.price }),
    vin: r.vin ?? null,
    source,
    sources: r.sources ?? [{ name: source, url: r.url ?? null, price: r.price ?? null }],
    url: safeUrl(r.url),
    seller: 'Private seller', sellerType: 'private',
    accidentReported: null, titleStatus: 'unknown', historyVerified: false,
    firstSeen: r.firstSeen ?? r.lastSeen ?? null, lastSeen: r.lastSeen ?? r.firstSeen ?? null,
    notes,
  };
}

// Compiles src/page/tailwind.css (utilities used in the templates and page scripts) to a
// string. Needs `npm install` in dev/; without it the page still builds, minus utilities.
function tailwindCss(root: string): string {
  const bin = join(root, 'dev', 'node_modules', '.bin', 'tailwindcss');
  if (!existsSync(bin)) { console.warn('Tailwind not installed (run npm install in dev/); building without utilities.'); return ''; }
  const dir = mkdtempSync(join(tmpdir(), 'jelly-tw-'));
  try {
    const out = join(dir, 'out.css');
    execFileSync(bin, ['-i', join(root, 'dev', 'src', 'page', 'tailwind.css'), '-o', out, '--minify'], { stdio: 'pipe', cwd: join(root, 'dev') });
    return readFileSync(out, 'utf8').replace(/<\/style/gi, '<\\/style');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// JSON inside <script>: escape < and the two JS line separators.
export function renderHtml(template: string, data: unknown, appJs: string, css = '', baseCss = ''): string {
  const json = JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replaceAll(String.fromCharCode(0x2028), '\\u' + '2028')
    .replaceAll(String.fromCharCode(0x2029), '\\u' + '2029');
  for (const marker of ['<!--BASE-CSS-->', '<!--DATA-->', '<!--APP-->', '<!--TAILWIND-->']) {
    if (!template.includes(marker)) throw new Error(`template is missing ${marker}`);
  }
  return template
    .replace('<!--BASE-CSS-->', () => `<style>\n${baseCss}</style>`)
    .replace('<!--TAILWIND-->', () => `<style>${css}</style>`)
    .replace('<!--DATA-->', () => `<script id="data" type="application/json">${json}</script>`)
    .replace('<!--APP-->', () => `<script>\n${appJs.replace(/<\/script/gi, '<\\/script')}\n</script>`);
}

// Every listing, scored, with the gone and dead-link flags both pages rely on.
function loadListings(root: string) {
  const scraped = readJson<ListingsFile>(join(root, 'dev', 'data', 'ioniq5', 'listings.json'), { meta: { updatedAt: null, sources: {}, rejectedVins: [] }, listings: [] });
  const manual = readJson<Partial<Listing>[]>(join(root, 'dev', 'data', 'ioniq5', 'manual-listings.json'), []).map(normalizeManual);
  const all = [...scraped.listings, ...manual].map((l) => ({
    ...l, url: safeUrl(l.url), sources: (l.sources ?? []).map((s) => ({ ...s, url: safeUrl(s.url) })),
  }));
  const runs = scraped.meta.sources ?? {};
  const listings = scoreAll(all, scraped.meta.marketMedian).map((l) => ({
    ...l, gone: isGone(l, runs),
    sources: l.sources.map((s) => (isOldSource(s, l, runs) ? { ...s, old: true } : s)),
  }));
  return { meta: scraped.meta, median: scraped.meta.marketMedian ?? median(all.map((l) => l.price)), listings };
}

// A page's script with the shared one in front, types stripped, ready to inline.
// Both land on the public page, as base.css does: keep their comments neutral, with
// no file names, private notes or word of how this project works.
export function pageScript(root: string, script: string): string {
  const page = join(root, 'dev', 'src', 'page');
  const js = `${browserJs(join(page, 'shared.ts'))}\n${browserJs(join(page, script))}`;
  try { new Function(js); } catch (err) { throw new Error(`${script} does not parse after type stripping: ${(err as Error).message}`); }
  return js;
}

// Fills src/page/<template> with its data, its script and the shared styles.
function renderPage(root: string, template: string, script: string, data: unknown): string {
  const page = join(root, 'dev', 'src', 'page');
  const baseCss = readFileSync(join(page, 'base.css'), 'utf8');
  return renderHtml(readFileSync(join(page, template), 'utf8'), data, pageScript(root, script), tailwindCss(root), baseCss);
}

export async function build({ root }: { root: string }): Promise<string> {
  const { meta, median: med, listings } = loadListings(root);
  const data: PageData = {
    builtAt: new Date().toISOString(),
    sections: {
      ioniq5: {
        meta: { updatedAt: meta.updatedAt ?? null, sources: meta.sources ?? {} },
        median: med,
        listings,
        marks: readMarks(root),
        favs: readFavs(root),
      },
    },
  };
  const html = renderPage(root, 'template.html', 'app.ts', data);
  writeFileSync(join(root, "dev", "index.html"), html);
  return html;
}

// The read-only page. Its data goes through the allow list in lib/public-data.ts.
// docs/index.html is what GitHub Pages serves.
export async function buildPublic({ root }: { root: string }): Promise<string> {
  const { meta, listings } = loadListings(root);
  const html = renderPage(root, 'public.html', 'public.ts', toPublicData(listings, meta.updatedAt ?? null));
  mkdirSync(join(root, 'docs'), { recursive: true });
  writeFileSync(join(root, 'docs', 'index.html'), html);
  return html;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  await build({ root });
  await buildPublic({ root });
  console.log('Built dev/index.html and docs/index.html');
}
