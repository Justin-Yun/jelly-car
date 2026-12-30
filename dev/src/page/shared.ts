export type Tier = 'newer' | 'great' | 'good' | 'rest';
type Ranked = { year: number | null; score: number };

export const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
export const icon = (id: string, cls = 'sm') => `<svg class="icon ${cls}" aria-hidden="true"><use href="#i-${id}"/></svg>`;
export const money = (n: number | null) => (typeof n === 'number' ? '$' + n.toLocaleString('en-US') : '—');
export const kmi = (n: number | null) => (typeof n === 'number' ? (n >= 1000 ? (Math.round(n / 100) / 10).toString().replace(/\.0$/, '') + 'k' : n) + ' mi' : '—');
export const fmtDate = (d: string | null) => (d ? new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—');

// 2025 or newer leads at any score; a 2024 has to be a Great deal to show by default.
export const NEWER = 2025;
export const GREAT = 50;
export const GOOD = 35;
export const TIERS: Array<{ key: Tier; label: string; icon: string; note: string }> = [
  { key: 'newer', label: `${NEWER} or newer`, icon: 'spark', note: 'first choice, any score' },
  { key: 'great', label: 'Great deals on a 2024', icon: 'score', note: `score ${GREAT}+` },
  { key: 'good', label: 'Good 2024s', icon: 'check', note: `score ${GOOD}-${GREAT - 1}` },
  { key: 'rest', label: 'The rest', icon: 'help', note: `under ${GOOD}: pricier or unverified` },
];
export const isNewer = (l: Ranked) => (l.year ?? 0) >= NEWER;
export const byDeal = (a: Ranked, b: Ranked) => Number(isNewer(b)) - Number(isNewer(a)) || b.score - a.score;
export const tierOf = (l: Ranked): Tier => (isNewer(l) ? 'newer' : l.score >= GREAT ? 'great' : l.score >= GOOD ? 'good' : 'rest');

// Score as a thick progress bar: green = great, yellow = good, gray = the rest.
export function meter(score: number, big = false) {
  const n = Math.max(0, Math.min(90, Math.round(score ?? 0)));
  const t = n >= GREAT ? 'great' : n >= GOOD ? 'good' : 'rest';
  return `<span class="bar ${t}${big ? ' big' : ''}" role="img" aria-label="Deal score ${n} of 90"><i style="width:${Math.round((n / 90) * 100)}%"></i></span>`;
}

const WHY_ICON: Array<[RegExp, string]> = [[/median/, 'tag'], [/ mi$/, 'gauge'], [/CPO/, 'shield'], [/drop/, 'down'], [/model/, 'spark']];
export const whyHtml = (why: string) => (why || '').split('; ').filter(Boolean).map((p, i) => {
  const ic = WHY_ICON.find(([re]) => re.test(p))?.[1] ?? 'check';
  return `<span class="chip${i === 0 ? ' lead' : ''}">${icon(ic)}${esc(p)}</span>`;
}).join('');

export function renderCompareBar(picked: number) {
  $('#comparebar').hidden = picked === 0;
  $('#compare-count').textContent = picked === 1 ? '1 picked. Pick one more.' : `${picked} picked`;
  $<HTMLButtonElement>('#compare-open').disabled = picked < 2;
}

type Compared = { price: number | null; miles: number | null };
// "$500 cheaper", "8k fewer miles": how the better-scoring car differs.
export function priceMilesDiffs(w: Compared, o: Compared): string[] {
  const diffs: string[] = [];
  if (w.price != null && o.price != null && w.price !== o.price) diffs.push(w.price < o.price ? `${money(o.price - w.price)} cheaper` : `${money(w.price - o.price)} more`);
  if (w.miles != null && o.miles != null && w.miles !== o.miles) diffs.push(w.miles < o.miles ? `${kmi(o.miles - w.miles).replace(' mi', '')} fewer miles` : `${kmi(w.miles - o.miles).replace(' mi', '')} more miles`);
  return diffs;
}

let toastTimer = 0;
export function toast(msg: string) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = window.setTimeout(() => { t.hidden = true; }, 2600);
}

export function syncThemeButton() {
  const dark = document.documentElement.dataset.theme === 'dark';
  const b = $('#theme-toggle');
  b.innerHTML = icon(dark ? 'sun' : 'moon', '');
  b.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
  b.title = b.getAttribute('aria-label') ?? '';
}
