// Dev-only checks for the public page's data allow list, its safety check and the sync.
// Run from dev/: node --experimental-strip-types --no-warnings scripts/check-public.ts
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { buildPublic, pageScript, renderHtml } from '../src/cli/build.ts';
import { syncToGit } from '../src/lib/git-sync.ts';
import { toPublicData } from '../src/lib/public-data.ts';
import { checkPublicHtml, checkPublicPage } from '../src/lib/public-check.ts';
import type { ScoredListing } from '../src/types.ts';

const PHONE = ['555', '010', '0100'].join('-');
// A full private listing: every private field is filled, so a leak would show.
const car = (over: Partial<ScoredListing> = {}): ScoredListing => ({
  id: 'x1', vin: 'KM8KRDDF7RU298228', year: 2024, trim: 'Limited', price: 31100, miles: 16000,
  certified: 'Hyundai Certified', seller: 'Mountain Hyundai', sellerType: 'dealer',
  sellerAddress: '1 Main St, Denver', sellerPhone: PHONE, distanceMiles: 40, color: 'Abyss Black', // made up
  source: 'dealersite', url: 'https://x.test/car',
  sources: [{ name: 'dealersite', url: 'https://x.test/car', price: 31100 }],
  accidentReported: false, titleStatus: 'clean', historyVerified: true, priceDrop: false,
  firstSeen: '2026-12-01', lastSeen: '2026-12-28',
  notes: ['verify distance', 'owner-picked dealer', 'verify miles'], priceHistory: [], dedupedBy: null,
  score: 70, scoreParts: { price: 30, miles: 12, certified: 15, year: 0 }, why: '16k mi; Hyundai CPO',
  ...over,
});

const d = toPublicData([car()], '2026-12-28T18:54:32.334Z');
assert.deepEqual(Object.keys(d).sort(), ['cars', 'updatedOn']);
assert.equal(d.updatedOn, '2026-12-28');
assert.deepEqual(Object.keys(d.cars[0]!).sort(), ['certified', 'color', 'dealer', 'historyVerified', 'key', 'links', 'miles', 'notes', 'possibleDuplicate', 'price', 'priceDrop', 'score', 'why', 'year']);
assert.deepEqual(d.cars[0]!.notes, ['verify miles']);
assert.equal(toPublicData([car({ gone: true })], null).cars.length, 0);
assert.equal(toPublicData([car({ accidentReported: true })], null).cars.length, 0);
assert.equal(toPublicData([car({ sellerType: 'private' })], null).cars.length, 0);
assert.deepEqual(toPublicData([car({ url: 'javascript:alert(1)', sources: [] })], null).cars[0]!.links, []);

// Keys follow score order; "Dealer site" first, then one other source; current links beat old ones.
const two = toPublicData([car({ score: 10 }), car({ score: 90, sources: [
  { name: 'autotrader', url: 'https://x.test/at', price: null },
  { name: 'cars.com', url: 'https://x.test/cars', price: null },
  { name: 'autotempest', url: 'https://x.test/old', price: null, old: true },
  { name: 'dealersite', url: 'https://x.test/dealer', price: null },
] })], null);
assert.deepEqual(two.cars.map((c) => [c.key, c.score]), [['c1', 90], ['c2', 10]]);
assert.deepEqual(two.cars[0]!.links, [{ label: 'Dealer site', url: 'https://x.test/dealer' }, { label: 'Cars.com', url: 'https://x.test/cars' }]);
assert.deepEqual(toPublicData([car({ sources: [{ name: 'autotrader', url: 'https://x.test/at', price: null, old: true }] })], null).cars[0]!.links, [{ label: 'Autotrader', url: 'https://x.test/at' }]);

const ok = { zip: '00000', terms: ['Testname'] };
assert.deepEqual(checkPublicHtml('<p>$31,100, 16k mi</p>', ok), []);
for (const bad of ['zip 00000', ['a', 'example.com'].join('@'), 'by Testname', '40 mi away', 'within 60 mi', '40 mi closer', '"distanceMiles":40', 'Marketplace', 'facebook.com', 'github.com/x', ['', 'Users', 'x'].join('/'), 'API_TOKEN', 'x = NETLIFY_AUTH_TOKEN;', 'ghp_abc123']) // distances made up
  assert.equal(checkPublicHtml(bad, ok).length, 1, bad);
assert.ok(checkPublicHtml('github_pat_abc123', ok).includes('secret name'));
assert.equal(checkPublicHtml('<p>fine</p>', { zip: '00000', terms: [] }).length, 0); // personal terms are optional
assert.equal(checkPublicHtml('<p>fine</p>', { zip: null, terms: ['Testname'] }).length, 1); // no ZIP to look for

// Reasons name the kind of problem, never the matched text; regex characters in a term are literal.
assert.ok(!checkPublicHtml('zip 00000 by Testname', ok).join(' ').match(/00000|Testname/));
assert.equal(checkPublicHtml('call (555) Test.Name', { zip: '00000', terms: ['(555) Test.Name'] }).length, 1);
assert.deepEqual(checkPublicHtml('TestXName', { zip: '00000', terms: ['Test.Name'] }), []);

// Names of files in this project never ship. Listing links may hold look-alikes.
for (const name of ['build.ts', 'app.ts', 'base.css', 'listings.json', 'public/index.html'])
  assert.deepEqual(checkPublicHtml(`/* see ${name}. */`, ok), ['project file name'], name);
const links = [
  'https://www.arapahoehyundai.com/used/Hyundai/2024-Hyundai-IONIQ-5-in-denver-86573703ac18439c9c4970964ebeee2e.htm',
  'https://www.example-dealer.com/used-inventory/index.htm?model=IONIQ+5',
  'https://www.example-dealer.com/cars/index.html',
];
assert.deepEqual(links.filter((url) => checkPublicHtml(`{"url":"${url}"}`, ok).length !== 0), []);

// Distance wordings the sources use (dummy ZIP differs from ok.zip, so one reason each).
const far = ['40 mi. away', '(40 mi. from 11111-area)', '40 mi. from 11111', '40 miles from you', '40 mi drive', '60-mile radius', 'nearby 40 mi from home'];
assert.deepEqual(far.filter((s) => checkPublicHtml(s, ok).length !== 1), []);
// Mileage and ordinary page text stay publishable.
const fine = ['40 mi', '16k mi', 'Under 30,000 mi', '25 at 0 mi, falls to 0 at 30,000', '$1.8k under median; 16k mi'];
assert.deepEqual(fine.filter((s) => checkPublicHtml(s, ok).length !== 0), []);

// A branded title is never published (its warning would be stripped).
assert.equal(toPublicData([car({ titleStatus: 'branded' })], null).cars.length, 0);

// Values, not just key names: no private value survives.
const json = JSON.stringify(d);
for (const secret of ['1 Main St', PHONE, 'verify distance', 'owner-picked', 'distanceMiles'])
  assert.ok(!json.includes(secret), secret);

// --- The page itself ---
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const pageDir = join(root, 'dev', 'src', 'page');

const hostile = '</script><img src=x onerror=alert(1)>';
const template = readFileSync(join(pageDir, 'public.html'), 'utf8');
const pageJs = pageScript(root, 'public.ts');
assert.ok(!renderHtml(template, toPublicData([car({ seller: hostile })], null), pageJs).includes('<img src=x'));

// Runs the page script against a stand-in DOM and returns what it wrote.
function run(cars: ScoredListing[]) {
  const data = JSON.stringify(toPublicData(cars, '2026-12-28T18:00:00Z'));
  const els = new Map<string, any>();
  const on = new Map<string, () => void>();
  const el = (sel: string) => els.get(sel) ?? els.set(sel, {
    innerHTML: '', textContent: '', value: '', checked: false, hidden: false, title: '',
    addEventListener: (type: string, fn: () => void) => { on.set(`${sel} ${type}`, fn); }, setAttribute() {}, getAttribute: () => '',
  }).get(sel);
  let click: (e: unknown) => void = () => {};
  const document = {
    documentElement: { dataset: { theme: 'dark' } }, getElementById: () => ({ textContent: data }), querySelector: el,
    addEventListener: (type: string, fn: (e: unknown) => void) => { if (type === 'click') click = fn; },
  };
  runInNewContext(pageJs, { document, localStorage: { getItem: () => null, setItem() {} }, window: { setTimeout }, clearTimeout });
  return {
    html: (sel: string): string => el(sel).innerHTML,
    order: (): string[] => [...el('#rows').innerHTML.matchAll(/data-key="(c\d+)"/g)].map((m: RegExpMatchArray) => m[1]!),
    limit: (sel: string, value: string) => { el(sel).value = value; on.get(`${sel} input`)!(); },
    sort: (key: string) => click({ target: { closest: (s: string) => (s === '[data-sort]' ? { dataset: { sort: key } } : null) } }),
  };
}

const bad = run([car({ seller: hostile, color: hostile, why: hostile })]);
for (const sel of ['#rows', '#topdeal']) assert.ok(bad.html(sel).includes('&lt;img') && !bad.html(sel).includes('<img'), sel);

const none = run([]);
assert.ok(none.html('#rows').includes('No deals right now. Check back in a day or two.'));
assert.equal(none.html('#topdeal'), '');

// c2 has no price or miles: it shows a dash and stays last whichever way the sort runs.
const gaps = run([car({ score: 80, price: 30000, miles: 9000 }), car({ score: 70, price: null, miles: null }), car({ score: 60, price: 20000, miles: 20000 })]);
assert.ok(gaps.html('#rows').includes('<div class="price">—</div>') && gaps.html('#rows').includes('<dd>—</dd>'));
for (const [key, first, second] of [['price', ['c3', 'c1', 'c2'], ['c1', 'c3', 'c2']], ['miles', ['c1', 'c3', 'c2'], ['c3', 'c1', 'c2']]] as const) {
  gaps.sort(key); assert.deepEqual(gaps.order(), [...first], key);
  gaps.sort(key); assert.deepEqual(gaps.order(), [...second], `${key} reversed`);
}

// With a limit set, a car whose value is unknown is left out.
for (const [sel, high] of [['#f-price', '50000'], ['#f-miles', '50000']] as const) {
  gaps.limit(sel, high);
  assert.deepEqual(gaps.order().sort(), ['c1', 'c3'], sel);
  gaps.limit(sel, '');
  assert.equal(gaps.order().length, 3, sel);
}

// A 2024 under 50 waits behind "Show more", which never says how many.
const waiting = run([car({ score: 70 }), car({ score: 40 }), car({ score: 10 })]);
assert.deepEqual(waiting.order(), ['c1']);
assert.match(waiting.html('#rows'), /Show more<\/button>/);

const built = await buildPublic({ root });
assert.ok(built.includes('name="robots" content="noindex'));
assert.equal(readFileSync(join(root, 'docs', 'index.html'), 'utf8'), built);
assert.deepEqual(checkPublicPage(root, Buffer.from(built)), []);

// --- Sync: "GitHub" is a local bare repo in a temp folder, nothing leaves this computer ---
const tmp = mkdtempSync(join(tmpdir(), 'jelly-sync-'));
try {
  for (const k of Object.keys(process.env)) if (k.startsWith('GIT_')) delete process.env[k];
  Object.assign(process.env, {
    GIT_CONFIG_GLOBAL: '/dev/null', GIT_CEILING_DIRECTORIES: tmp,
    GIT_AUTHOR_NAME: 'Someone', GIT_AUTHOR_EMAIL: 'someone@users.noreply.github.com',
    GIT_COMMITTER_NAME: 'Someone', GIT_COMMITTER_EMAIL: 'someone@users.noreply.github.com',
  });
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
  const bare = join(tmp, 'public.git');
  const work = join(tmp, 'work');
  const put = (text: string | Buffer, dir = work) => writeFileSync(join(dir, 'docs', 'index.html'), text);
  git(tmp, 'init', '-q', '--bare', '-b', 'main', bare);
  git(tmp, 'clone', '-q', bare, work);
  git(work, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  for (const d of ['docs', 'dev/data']) mkdirSync(join(work, d), { recursive: true });
  writeFileSync(join(work, '.env'), 'ZIP=00000\n');
  writeFileSync(join(work, 'dev', 'data', 'listings.json'), '{}');

  put('<p>one</p>');
  const first = await syncToGit(work);
  assert.ok(first.ok, first.message);
  assert.equal(git(bare, 'log', '--format=%s', '--name-only', 'main'), 'Update deals\n\ndocs/index.html');
  assert.equal(git(bare, 'show', 'main:docs/index.html'), '<p>one</p>');
  const again = await syncToGit(work);
  assert.ok(again.ok, again.message);
  assert.equal(git(bare, 'rev-list', '--count', 'main'), '1');

  // Refused: no commit, nothing staged, no push, even with an earlier commit waiting to go.
  git(work, 'commit', '-q', '--allow-empty', '-m', 'waiting');
  const state = () => [git(work, 'rev-parse', 'HEAD'), git(work, 'diff', '--cached', '--name-only'), git(bare, 'rev-parse', 'main')].join();
  const before = state();
  const refuses = async (why: RegExp): Promise<string> => {
    const r = await syncToGit(work);
    assert.ok(!r.ok, r.message);
    assert.match(r.message, /^Not synced: /);
    assert.match(r.message, why);
    assert.ok(!r.message.includes(tmp), r.message);
    assert.equal(state(), before);
    return r.message;
  };
  put('<p>40 mi away</p>');
  await refuses(/distance from home/);
  put(`<p>${'0'.repeat(5)}</p>`);
  assert.ok(!(await refuses(/search ZIP/)).includes('00000'));
  // Other encodings would hide words from the rules.
  put(Buffer.from('40 mi away', 'utf16le'));
  await refuses(/UTF-8/);
  rmSync(join(work, 'docs', 'index.html'));
  await refuses(/could not be checked/);
  put('<p>two</p>');
  writeFileSync(join(work, 'dev', 'config.local.json'), '{ broken');
  await refuses(/could not be checked/);
  rmSync(join(work, 'dev', 'config.local.json'));
  rmSync(join(work, '.env'));
  await refuses(/ZIP/);
  writeFileSync(join(work, '.env'), 'ZIP=00000\n');
  git(work, 'switch', '-q', '-c', 'topic');
  await refuses(/branch "topic"/);
  git(work, 'switch', '-q', 'main');

  // Two harmless pages can merge into one that isn't: it is checked again before the push.
  const page = (top: string, bottom: string) => `${top}${'\n'.repeat(9)}${bottom}\n`;
  put(page('a', 'b'));
  assert.ok((await syncToGit(work)).ok);
  const other = join(tmp, 'other');
  git(tmp, 'clone', '-q', bare, other);
  put(page('40 mi', 'b'), other);
  git(other, 'commit', '-q', '-a', '-m', 'theirs');
  git(other, 'push', '-q', 'origin', 'main');
  const theirs = git(bare, 'rev-parse', 'main');
  put(page('a', 'away'));
  const merged = await syncToGit(work);
  assert.ok(!merged.ok, merged.message);
  assert.match(merged.message, /distance from home/);
  assert.equal(git(bare, 'rev-parse', 'main'), theirs);
  // The next build replaces the page, and the sync goes through again.
  put(page('c', 'd'));
  const later = await syncToGit(work);
  assert.ok(later.ok, later.message);
  assert.equal(git(bare, 'show', 'main:docs/index.html'), page('c', 'd').trim());
  assert.equal(git(work, 'ls-files'), 'docs/index.html');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log('public checks passed');
