// Page script for index.html. build.ts strips the types and inlines it, so
// keep to erasable TypeScript with type-only imports.
// Two modes:
//   file mode   - opened from disk. Marks live in this browser only.
//   server mode - opened via `npm start`. Marks save to dev/data/ioniq5/owner-marks.json
//                 on this computer and the server rebuilds the page.
import type { Listing, Mark, PageData, ScoreParts, ScoredListing } from '../types.ts';

type SortKey = 'score' | 'price' | 'miles' | 'distanceMiles' | 'year' | 'lastSeen';
interface Filters { hide: boolean; cpo: boolean; price: number | null; miles: number | null }
interface SyncResult { ok: boolean; message: string; at: string }
interface SyncState { pending: boolean; syncing: boolean; last: SyncResult | null }

(() => {
  const DATA = JSON.parse(document.getElementById('data')!.textContent!) as PageData;
  const S = DATA.sections.ioniq5;
  const TOKEN = document.querySelector<HTMLMetaElement>('meta[name="jelly-server"]')?.content ?? null;
  const SERVER = TOKEN !== null;
  // LAN links carry ?key=; the server swaps it for a session cookie, so drop it from the address bar and history.
  if (new URLSearchParams(location.search).has('key')) history.replaceState(null, '', location.pathname + location.hash);
  const K = 'cartracker:v1:';
  const store = {
    get<T>(k: string, d: T): T { try { const v = localStorage.getItem(K + k); return v == null ? d : JSON.parse(v) as T; } catch { return d; } },
    set(k: string, v: unknown): void { try { localStorage.setItem(K + k, JSON.stringify(v)); } catch { /* storage off */ } },
  };
  const today = new Date().toLocaleDateString('en-CA');
  const fmtTime = (d: string) => new Date(d).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const SOURCE_NAMES: Record<string, string> = { autotrader: 'Autotrader', autotempest: 'AutoTempest', dealersite: 'Dealer site', 'cars.com': 'Cars.com', cargurus: 'CarGurus', 'facebook-marketplace': 'Marketplace', manual: 'Manual' };
  const srcName = (n: string) => SOURCE_NAMES[n] ?? n;
  // Two links per car: the dealership's own page first (freshest), then one other source.
  // Links from sites that no longer show the car (`old`) are used only when nothing newer exists.
  const OTHER_ORDER = ['autotempest', 'cars.com', 'cargurus', 'autotrader'];
  function listingLinks(l: Listing): { dealer: string | null; other: { name: string; url: string } | null } {
    const valid = (l.sources || []).filter((s) => s.url && /^https?:\/\//i.test(s.url));
    const current = valid.filter((s) => !s.old);
    const srcs = current.length ? current : valid;
    const dealer = srcs.find((s) => s.name === 'dealersite')?.url ?? null;
    const rest = srcs.filter((s) => s.name !== 'dealersite').sort((a, b) => (OTHER_ORDER.indexOf(a.name) + 1 || 99) - (OTHER_ORDER.indexOf(b.name) + 1 || 99));
    return { dealer, other: rest[0] ? { name: rest[0].name, url: rest[0].url as string } : null };
  }
  const primaryUrl = (l: Listing) => { const k = listingLinks(l); return k.dealer ?? k.other?.url ?? l.url ?? '#'; };
  function linkButtons(l: Listing): string {
    const k = listingLinks(l);
    const dealerBtn = k.dealer ? `<a class="btn sm primary" href="${esc(k.dealer)}" target="_blank" rel="noopener noreferrer" title="The dealership's own page (most up to date)">${icon('store')}Dealer site</a>` : '';
    const otherBtn = k.other ? `<a class="btn sm" href="${esc(k.other.url)}" target="_blank" rel="noopener noreferrer" title="Open on ${esc(srcName(k.other.name))}">${icon('out')}${esc(srcName(k.other.name))}</a>` : '';
    return dealerBtn + otherBtn || `<a class="btn sm" href="${esc(l.url ?? '#')}" target="_blank" rel="noopener noreferrer" title="Open the listing">${icon('out')}Listing</a>`;
  }

  // Visit tracking: "new" = first seen after your previous visit day.
  let lastVisit = store.get<string | null>('lastVisit', null);
  let prevVisit = store.get<string | null>('prevVisit', null);
  if (lastVisit !== today) { prevVisit = lastVisit; lastVisit = today; store.set('prevVisit', prevVisit); store.set('lastVisit', lastVisit); }
  const isNew = (l: ScoredListing) => !!(prevVisit && l.firstSeen && l.firstSeen > prevVisit);

  // Marks: the file (owner-marks.json) is the truth in server mode. In file
  // mode, marks set in this browser sit on top of the file's.
  const localMarks = store.get<Record<string, Mark>>('active', {});
  // Browser stars: id -> true (starred) or false (unstarred over the file's copy).
  const localFavs = store.get<Record<string, boolean>>('favMap', {});
  const initialFavs = new Set<string>(S.favs);
  if (!SERVER) for (const [id, on] of Object.entries(localFavs)) { if (on) initialFavs.add(id); else initialFavs.delete(id); }
  const state = {
    sort: { key: 'score' as SortKey, dir: -1 },
    filters: store.get<Filters>('filters', { hide: false, cpo: false, price: null, miles: null }),
    active: (SERVER ? { ...S.marks } : { ...S.marks, ...localMarks }) as Record<string, Mark>,
    favs: initialFavs,
    compare: store.get<string[]>('compare', []),
    showAll: store.get<boolean>('showAll', false),
    sync: null as SyncState | null,
  };

  // Favorites (starred) are never trimmed by the 20-listing cap. When the list
  // is over the cap, the last non-favorites in the current sort order drop off instead.
  const MAX_LISTINGS = 20;
  const isFav = (l: ScoredListing) => state.favs.has(l.id);
  function capList(rows: ScoredListing[]): ScoredListing[] {
    let room = Math.max(0, MAX_LISTINGS - rows.filter(isFav).length);
    return rows.filter((l) => isFav(l) || room-- > 0);
  }
  const capNote = (shown: number, total: number) => (shown < total ? `<div class="cap-note">${icon('star')} Showing ${shown} of ${total}. Starred listings always stay.</div>` : '');
  const activeOf = (id: string): Mark => state.active[id] ?? 'unchecked';
  const isSold = (l: ScoredListing) => activeOf(l.id) === 'no';
  const isOut = (l: ScoredListing) => activeOf(l.id) === 'no' || activeOf(l.id) === 'skip';
  const byId: Record<string, ScoredListing> = Object.fromEntries(S.listings.map((l) => [l.id, l]));
  state.compare = state.compare.filter((id) => byId[id]);

  function badges(l: ScoredListing) {
    const b: string[] = [];
    const w = l.why || '';
    if (activeOf(l.id) === 'skip') b.push(`<span class="badge">${icon('x')}Not interested</span>`);
    if (l.certified === 'Hyundai Certified' && !w.includes('CPO')) b.push(`<span class="badge gold">${icon('shield')}CPO</span>`);
    if (l.priceDrop && !/drop/.test(w)) b.push(`<span class="badge gold">${icon('down')}${typeof l.priceDrop === 'number' ? '−' + money(l.priceDrop) : 'Drop'}</span>`);
    if (isNew(l)) b.push(`<span class="badge gold">${icon('spark')}New</span>`);
    if (l.score >= GREAT && state.sort.key !== 'score') b.push(`<span class="badge gold">${icon('score')}Great deal</span>`);
    if (l.accidentReported) b.push(`<span class="badge warn">${icon('alert')}Accident</span>`);
    else if (!l.historyVerified) b.push(`<span class="badge warn">${icon('alert')}Unverified history</span>`);
    if (l.dedupedBy === 'miles') b.push(`<span class="badge" title="Matched to another site by miles and price, not VIN">${icon('dup')}Possible duplicate</span>`);
    return b.join('');
  }

  // Gone = missing from every site's latest run. Kept in the data, hidden here.
  const dealers = S.listings.filter((l) => l.sellerType === 'dealer' && !l.gone);
  const goneCount = S.listings.filter((l) => l.sellerType === 'dealer' && l.gone).length;
  const market = S.listings.filter((l) => l.sellerType === 'private');

  function visible(): ScoredListing[] {
    const f = state.filters;
    return dealers.filter((l) => {
      if (f.hide && (isOut(l) || l.accidentReported)) return false;
      if (f.cpo && l.certified !== 'Hyundai Certified') return false;
      if (f.price && (l.price ?? 0) > f.price) return false;
      if (f.miles && (l.miles ?? 0) > f.miles) return false;
      return true;
    }).sort((a, b) => {
      const k = state.sort.key;
      if (k === 'score' && isNewer(a) !== isNewer(b)) return isNewer(a) ? -1 : 1;
      const fallback = state.sort.dir > 0 ? Infinity : -Infinity;
      const av = a[k] ?? fallback;
      const bv = b[k] ?? fallback;
      if (av === bv) return (b.score ?? 0) - (a.score ?? 0);
      return (av > bv ? 1 : -1) * state.sort.dir;
    });
  }

  const SORTS: Array<[string, SortKey, string]> = [
    ['Score', 'score', 'score'], ['Price', 'price', 'tag'], ['Miles', 'miles', 'gauge'], ['Away', 'distanceMiles', 'pin'], ['Year', 'year', 'calendar'], ['Seen', 'lastSeen', 'clock'],
  ];
  function renderHead() {
    $('#thead').innerHTML = `<span>Sort by</span>` + SORTS.map(([label, key, ic]) => {
      const on = state.sort.key === key;
      return `<button class="chip-btn" data-sort="${key}" aria-pressed="${on}">${icon(ic)}${esc(label)}${on ? (state.sort.dir < 0 ? ' ↓' : ' ↑') : ''}</button>`;
    }).join('');
  }

  const MARK_OPTIONS: Array<[Mark, string]> = [['unchecked', '? Unchecked'], ['yes', '✓ Yes, still for sale'], ['no', '✕ No - sold or gone'], ['skip', '⊘ Not interested']];

  function renderRow(l: ScoredListing) {
    const act = activeOf(l.id);
    const checked = state.compare.includes(l.id);
    const sellerIcon = l.sellerType === 'private' ? 'user' : 'store';
    const history = (l.priceHistory || []).map((p) => `${fmtDate(p.date)} ${money(p.price)}`).join(' → ');
    const sources = (l.sources || []).map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(srcName(s.name))}${typeof s.price === 'number' ? ' ' + money(s.price) : ''}</a>${s.old ? ` (last seen ${fmtDate(s.lastSeen ?? null)})` : ''}`).join(', ');
    const cls = `card row${act === 'no' ? ' sold' : ''}${act === 'skip' ? ' skipped' : ''}${l.accidentReported ? ' flagged' : ''}`;
    return `<article class="${cls}" data-id="${esc(l.id)}">
      <div class="card-top">
        <input type="checkbox" class="compare-box" data-compare="${esc(l.id)}" ${checked ? 'checked' : ''} aria-label="Compare this ${esc(l.year)} listing">
        <div class="who"><span class="what-title"><button class="fav-btn${isFav(l) ? ' on' : ''}" data-fav="${esc(l.id)}" aria-pressed="${isFav(l)}" aria-label="${isFav(l) ? 'Unstar' : 'Star'} this listing" title="Star to keep this listing on the page">${icon('star')}</button>${icon(sellerIcon)} <span class="name">${esc(l.seller ?? 'Unknown dealer')}</span></span><span class="cell-sub">${esc(l.color ?? '')}${l.color ? ', ' : ''}${esc(l.certified)}</span></div>
        <span class="link-btns">${linkButtons(l)}</span>
      </div>
      <div class="card-hero">
        <div><div class="price">${money(l.price)}</div><span class="cell-sub">asking price</span></div>
        <div class="score"><span class="cell-sub">Deal score</span><div class="score-line">${meter(l.score)}<span class="score-num">${l.score}</span></div></div>
      </div>
      <dl class="kv">
        <div><dt>Miles</dt><dd>${kmi(l.miles)}</dd></div>
        <div><dt>Away</dt><dd>${l.distanceMiles != null ? l.distanceMiles + ' mi' : '—'}</dd></div>
        <div><dt>Year</dt><dd>${esc(l.year)}</dd></div>
        <div><dt>Last seen</dt><dd>${fmtDate(l.lastSeen)}</dd></div>
      </dl>
      <div class="chips">${whyHtml(l.why)}${badges(l)}</div>
      <div class="card-foot"><label><span class="cell-sub">Still for sale?</span> <select class="active-select" data-active="${esc(l.id)}" aria-label="Still active?">
        ${MARK_OPTIONS.map(([v, label]) => `<option value="${v}" ${act === v ? 'selected' : ''}>${label}</option>`).join('')}
      </select></label></div>
      <details class="more"><summary>VIN, notes, history</summary>
        <dl class="more-grid">
          <div><dt>VIN</dt><dd>${esc(l.vin ?? 'not listed')}</dd></div>
          <div><dt>Notes</dt><dd>${(l.notes || []).length ? l.notes.map(esc).join('<br>') : '—'}</dd></div>
          <div><dt>Price history</dt><dd>${history || '—'}</dd></div>
          <div><dt>Found on</dt><dd>${sources || '—'}</dd></div>
          <div><dt>Seller</dt><dd>${esc(l.seller ?? '—')}${l.sellerAddress ? '<br>' + esc(l.sellerAddress) : ''}${l.sellerPhone ? `<br><a href="tel:${esc(l.sellerPhone.replace(/\D/g, ''))}">${esc(l.sellerPhone)}</a>` : ''}</dd></div>
          <div><dt>Seen</dt><dd>First ${fmtDate(l.firstSeen)}, last ${fmtDate(l.lastSeen)}</dd></div>
          <div><dt>Score points</dt><dd>${scoreBreakdown(l)}</dd></div>
        </dl>
      </details>
    </article>`;
  }

  const PART_LABELS: Record<keyof ScoreParts, [string, number]> = { price: ['Price', 45], miles: ['Miles', 25], certified: ['CPO', 15], year: ['2025+', 5] };
  const scoreBreakdown = (l: ScoredListing) => (Object.keys(PART_LABELS) as Array<keyof ScoreParts>)
    .map((k) => `${PART_LABELS[k][0]} ${Math.round((l.scoreParts?.[k] ?? 0) * 10) / 10}/${PART_LABELS[k][1]}`).join(', ');

  // Marketplace section: private sellers only, best score first.
  function renderMarket() {
    $('#dealer-count').textContent = String(dealers.length);
    $('#market-count').textContent = String(market.length);
    const all = [...market].sort(byDeal);
    const rows = capList(all);
    $('#m-rows').innerHTML = rows.length ? rows.map(renderRow).join('') + capNote(rows.length, all.length)
      : `<div class="empty">${icon('help')} No Marketplace Ioniqs yet. Paste the Marketplace refresh prompt from dev/docs/collecting.md into a Claude session to collect them.</div>`;
  }

  function renderTop() {
    const best = dealers.filter((l) => !isOut(l) && !l.accidentReported).sort(byDeal)[0];
    if (!best) { $('#topdeal').innerHTML = ''; return; }
    $('#topdeal').innerHTML = `<div class="topdeal card">
      <div><div class="label">Top deal right now</div>${meter(best.score, true)}<span class="big-score">${best.score}</span></div>
      <div><div class="what">${money(best.price)}, ${kmi(best.miles)}, ${esc(best.year)} ${esc(best.color ?? '')}</div>
        <div class="why">${esc(best.seller ?? '')}${best.distanceMiles != null ? `, ${best.distanceMiles} mi away` : ''}. ${esc(best.why)}</div></div>
      <div><a class="btn primary" href="${esc(primaryUrl(best))}" target="_blank" rel="noopener noreferrer">${icon('out')}Open listing</a></div>
    </div>`;
  }

  function renderStatus() {
    const newCount = dealers.filter(isNew).length;
    const unchecked = dealers.filter((l) => activeOf(l.id) === 'unchecked').length;
    const upd = S.meta.updatedAt || DATA.builtAt;
    const open = dealers.filter((l) => !isOut(l) && !l.accidentReported);
    const great = open.filter((l) => tierOf(l) === 'great').length;
    const newer = open.filter(isNewer).length;
    $('#status').innerHTML = `<div class="stat-cards">
      <div class="stat-card hl">${icon('score')}<b>${newer}</b><span>${NEWER} or newer, plus ${great} great 2024 deal${great === 1 ? '' : 's'}</span></div>
      <div class="stat-card">${icon('spark')}<b>${newCount}</b><span>new since your last visit</span></div>
      <div class="stat-card">${icon('help')}<b>${unchecked}</b><span>not checked yet</span></div>
      <div class="stat-card">${icon('clock')}<b>${fmtDate(upd)}</b><span>updated ${fmtTime(upd)}</span></div></div>`;
  }

  function renderSources() {
    const entries = Object.entries(S.meta.sources || {});
    $('#sources').innerHTML = entries.length ? entries.map(([name, s]) => {
      const okish = s.status === 'ok' || s.status === 'stale';
      return `<li><span class="${s.status === 'ok' ? 'st-ok' : okish ? '' : 'st-bad'}">${icon(s.status === 'ok' ? 'check' : okish ? 'clock' : 'alert')}</span>
        <span><strong>${esc(srcName(name))}</strong>: ${esc(s.status === 'stale' ? 'not refreshed this run' : s.status)}${s.collectedAt ? `, collected ${fmtDate(s.collectedAt)}` : ''}${typeof s.count === 'number' ? `, ${s.count} found` : ''}</span></li>`;
    }).join('') + (goneCount ? `<li>${icon('x')}<span><strong>${goneCount} gone</strong>: not on any site in the latest run, so hidden from the list.</span></li>` : '')
      : `<li>${icon('help')}<span>No collection run yet. Seed data only.</span></li>`;
  }

  // 2025+ and great 2024 deals lead; everything else waits behind one button.
  function renderRows() {
    const rows = visible();
    if (!rows.length) {
      $('#rows').innerHTML = `<div class="empty">No listings match these filters. Clear a filter to see more.</div>`;
      return;
    }
    const pool = rows.filter((l) => state.showAll || tierOf(l) === 'newer' || tierOf(l) === 'great' || isFav(l));
    const shown = capList(pool);
    const groups = TIERS.map((t) => (t.key === 'newer' ? { ...t, note: 'your first choice, any score' } : t)).map((t) => ({ ...t, rows: shown.filter((l) => tierOf(l) === t.key) })).filter((g) => g.rows.length);
    const head = (g: (typeof groups)[number]) => `<div class="tier-head tier-${g.key}"><span>${icon(g.icon)}<strong>${g.label}</strong> <span class="count">${g.rows.length}</span><span class="tier-note">${g.note}</span></span></div>`;
    let html = state.sort.key === 'score' ? groups.map((g) => head(g) + g.rows.map(renderRow).join('')).join('') : shown.map(renderRow).join('');
    const hidden = rows.length - pool.length;
    if (!pool.length) html = `<div class="empty">${icon('help')} No great 2024 deals (score ${GREAT}+) match right now.</div>`;
    if (!rows.some(isNewer)) html = `<div class="cap-note">${icon('spark')} No ${NEWER} or newer cars match right now. They go here first when one shows up.</div>` + html;
    html += capNote(shown.length, pool.length);
    if (hidden) {
      html += `<div class="show-more"><button class="btn" id="toggle-all">${icon(state.showAll ? 'x' : 'plus')}${state.showAll ? 'Show top picks only' : `Show ${hidden} more 2024s`}</button></div>`;
    }
    $('#rows').innerHTML = html;
  }

  // Sync indicator in the header.
  function renderSync() {
    const el = $('#sync');
    if (!SERVER) {
      el.innerHTML = `<span class="sync-off" title="Marks stay in this browser. Run npm start to save them to a file.">${icon('alert')}Not saving</span>`;
      return;
    }
    const s = state.sync;
    let text = `${icon('clock')}Connecting…`;
    let cls = '';
    if (s?.syncing || s?.pending) text = `${icon('upload')}Saving…`;
    else if (s?.last && !s.last.ok) { text = `${icon('alert')}Save failed`; cls = 'sync-bad'; }
    else if (s?.last) text = `${icon('check')}Saved ${fmtTime(s.last.at)}`;
    else if (s) text = `${icon('check')}Up to date`;
    el.innerHTML = `<span class="${cls}" title="${esc(s?.last?.message ?? '')}">${text}</span><button class="btn sync-now" id="sync-now" title="Save on this computer now (it also saves by itself a few seconds after each change)">${icon('upload')}<span class="long">Save</span></button>`;
  }

  const SOURCE_NOTES = {
    ioniq5: `${icon('shield')} Dealers: history checked`,
    market: `${icon('alert')} Private sellers: verify title and accidents`,
  };
  function showSection(go: string) {
    // Anything else (such as a tab saved by an older version) opens Dealerships.
    const target = go === 'market' ? 'market' : 'ioniq5';
    $('#tab-ioniq5').setAttribute('aria-selected', String(target === 'ioniq5'));
    $('#tab-market').setAttribute('aria-selected', String(target === 'market'));
    $('#source-note').innerHTML = SOURCE_NOTES[target];
    document.querySelectorAll<HTMLElement>('main > section').forEach((sec) => { sec.hidden = sec.id !== target; });
    store.set('section', target);
  }

  function render() { renderHead(); renderTop(); renderStatus(); renderSources(); renderRows(); renderMarket(); renderCompareBar(state.compare.length); renderSync(); }
  const rerenderLists = () => { renderTop(); renderStatus(); renderRows(); renderMarket(); };

  // --- Server API (server mode only) ---
  async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const res = await fetch(path, {
      method,
      headers: { 'content-type': 'application/json', 'x-jelly-token': TOKEN ?? '' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    return res.json() as Promise<T>;
  }
  let pollTimer = 0;
  async function refreshSync() {
    try {
      state.sync = await api<SyncState>('/api/status');
    } catch (err) {
      state.sync = { pending: false, syncing: false, last: { ok: false, message: `Server not reachable: ${(err as Error).message}`, at: new Date().toISOString() } };
    }
    renderSync();
    clearTimeout(pollTimer);
    if (state.sync.pending || state.sync.syncing) pollTimer = window.setTimeout(refreshSync, 1500);
  }
  async function saveFav(id: string, fav: boolean): Promise<boolean> {
    if (!SERVER) { store.set('favMap', { ...store.get<Record<string, boolean>>('favMap', {}), [id]: fav }); return true; }
    try {
      state.sync = await api<SyncState>('/api/favs', 'PUT', { id, fav });
      renderSync();
      refreshSync();
      return true;
    } catch (err) {
      toast(`Could not save: ${(err as Error).message}`);
      return false;
    }
  }
  async function saveMark(id: string, mark: Mark): Promise<boolean> {
    if (!SERVER) { store.set('active', { ...store.get<Record<string, Mark>>('active', {}), [id]: mark }); return true; }
    try {
      state.sync = await api<SyncState>('/api/marks', 'PUT', { id, mark });
      renderSync();
      refreshSync();
      return true;
    } catch (err) {
      toast(`Could not save: ${(err as Error).message}`);
      return false;
    }
  }
  // Move marks saved in this browser (same origin) into the marks file. Marks set while
  // the page was opened as a file live under the file:// origin and can't be
  // seen here: use Export there and Import here.
  async function migrateLocalMarks() {
    const pending = Object.entries(localMarks).filter(([id, m]) => byId[id] && (S.marks[id] ?? 'unchecked') !== m);
    const left: Record<string, Mark> = {};
    let saved = 0;
    for (const [id, m] of pending) {
      if (await saveMark(id, m)) { state.active[id] = m; saved++; } else left[id] = m;
    }
    if (saved) { toast(`Saved ${saved} browser marks on this computer.`); rerenderLists(); }
    store.set('active', left);
    // Same for stars made in this browser: save them to the file, then clear them.
    const leftFavs: Record<string, boolean> = {};
    let stars = 0;
    for (const [id, on] of Object.entries(localFavs)) {
      if (!byId[id] || S.favs.includes(id) === on) continue;
      if (await saveFav(id, on)) { if (on) state.favs.add(id); else state.favs.delete(id); stars++; } else leftFavs[id] = on;
    }
    if (stars) { toast(`Saved ${stars} browser stars on this computer.`); rerenderLists(); }
    store.set('favMap', leftFavs);
  }

  function openCompare() {
    const [a, b] = state.compare.map((id) => byId[id]);
    if (!a || !b) return;
    type NumKey = 'price' | 'miles' | 'distanceMiles' | 'year';
    const lower = (k: NumKey): [boolean, boolean] => {
      const av = a[k]; const bv = b[k];
      return av == null || bv == null || av === bv ? [false, false] : [av < bv, bv < av];
    };
    const higher = (k: NumKey): [boolean, boolean] => { const [x, y] = lower(k); return [y, x]; };
    const rows: Array<[string, string, string, [boolean, boolean]]> = [
      ['Score', `${meter(a.score)} <span class="score-num">${a.score}</span>`, `${meter(b.score)} <span class="score-num">${b.score}</span>`, [false, false]],
      ['Price', money(a.price), money(b.price), lower('price')],
      ['Miles', kmi(a.miles), kmi(b.miles), lower('miles')],
      ['Distance', `${a.distanceMiles ?? '?'} mi`, `${b.distanceMiles ?? '?'} mi`, lower('distanceMiles')],
      ['Year', esc(a.year), esc(b.year), higher('year')],
      ['Certified?', esc(a.certified), esc(b.certified), [a.certified === 'Hyundai Certified' && b.certified !== a.certified, b.certified === 'Hyundai Certified' && b.certified !== a.certified]],
      ['History', a.historyVerified ? 'Clean, no accidents' : 'Unverified', b.historyVerified ? 'Clean, no accidents' : 'Unverified', [a.historyVerified && !b.historyVerified, b.historyVerified && !a.historyVerified]],
      ['Color', esc(a.color ?? '—'), esc(b.color ?? '—'), [false, false]],
      ['Seller', esc(a.seller ?? '—'), esc(b.seller ?? '—'), [false, false]],
      ['Score points', scoreBreakdown(a), scoreBreakdown(b), [false, false]],
      ['Listing', `<a href="${esc(primaryUrl(a))}" target="_blank" rel="noopener noreferrer">${icon('out')}Open</a>`, `<a href="${esc(primaryUrl(b))}" target="_blank" rel="noopener noreferrer">${icon('out')}Open</a>`, [false, false]],
    ];
    const [w, o] = a.score >= b.score ? [a, b] : [b, a];
    const diffs = priceMilesDiffs(w, o);
    if (w.distanceMiles != null && o.distanceMiles != null && w.distanceMiles !== o.distanceMiles) diffs.push(w.distanceMiles < o.distanceMiles ? `${o.distanceMiles - w.distanceMiles} mi closer` : `${w.distanceMiles - o.distanceMiles} mi farther`);
    const label = (l: ScoredListing) => `${money(l.price)} ${esc(l.color ?? '')} at ${esc(l.seller ?? 'dealer')}`;
    $('#compare-body').innerHTML = `
      <div class="cmp-summary">Better deal: <strong>${label(w)}</strong> (${w.score} vs ${o.score})${diffs.length ? `. It is ${diffs.join(', ')}.` : '.'}</div>
      <table class="cmp"><thead><tr><th></th><th>${label(a)}</th><th>${label(b)}</th></tr></thead><tbody>
      ${rows.map(([k, va, vb, [ba, bb]]) => `<tr><th>${k}</th><td class="${ba ? 'better' : ''}">${va}</td><td class="${bb ? 'better' : ''}">${vb}</td></tr>`).join('')}
      </tbody></table>`;
    $<HTMLDialogElement>('#compare-dialog').showModal();
  }

  // Same FNV-1a as dev/src/lib/ids.ts so ids match.
  function fnv1a(s: string) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); }

  function download(name: string, obj: unknown) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2) + '\n'], { type: 'application/json' }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // --- Events ---
  document.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('#sync-now')) {
      api<SyncState>('/api/sync', 'POST').then((s) => { state.sync = s; renderSync(); refreshSync(); }).catch((err) => toast(`Save failed: ${(err as Error).message}`));
      state.sync = { ...(state.sync ?? { pending: false, last: null, branch: '' }), syncing: true };
      renderSync();
      return;
    }
    if (t.closest('#toggle-all')) {
      state.showAll = !state.showAll;
      store.set('showAll', state.showAll);
      renderRows();
      return;
    }
    const sortBtn = t.closest<HTMLElement>('[data-sort]');
    if (sortBtn) {
      const key = sortBtn.dataset.sort as SortKey;
      state.sort = state.sort.key === key ? { key, dir: -state.sort.dir } : { key, dir: key === 'score' || key === 'year' || key === 'lastSeen' ? -1 : 1 };
      renderHead(); renderRows();
      return;
    }
    const favBtn = t.closest<HTMLElement>('[data-fav]');
    if (favBtn) {
      const id = favBtn.dataset.fav!;
      const on = !state.favs.has(id);
      if (on) state.favs.add(id); else state.favs.delete(id);
      saveFav(id, on).then((ok) => { if (!ok) { if (on) state.favs.delete(id); else state.favs.add(id); rerenderLists(); } });
      rerenderLists();
      return;
    }
    const goBtn = t.closest<HTMLElement>('[data-go]');
    if (goBtn) showSection(goBtn.dataset.go!);
  });
  document.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.active) {
      const mark = t.value as Mark;
      state.active[t.dataset.active] = mark;
      saveMark(t.dataset.active, mark);
      rerenderLists();
    } else if (t.dataset.compare) {
      const id = t.dataset.compare;
      if (t.checked) {
        if (state.compare.length >= 2) { t.checked = false; toast('Uncheck one to compare a different pair.'); return; }
        state.compare.push(id);
      } else state.compare = state.compare.filter((x) => x !== id);
      store.set('compare', state.compare);
      renderCompareBar(state.compare.length);
    }
  });
  const syncFilters = () => {
    state.filters = {
      hide: $<HTMLInputElement>('#f-hide').checked, cpo: $<HTMLInputElement>('#f-cpo').checked,
      price: Number($<HTMLInputElement>('#f-price').value) || null, miles: Number($<HTMLInputElement>('#f-miles').value) || null,
    };
    store.set('filters', state.filters);
    renderRows();
  };
  ['#f-hide', '#f-cpo'].forEach((s) => $(s).addEventListener('change', syncFilters));
  ['#f-price', '#f-miles'].forEach((s) => $(s).addEventListener('input', syncFilters));
  $<HTMLInputElement>('#f-hide').checked = !!state.filters.hide;
  $<HTMLInputElement>('#f-cpo').checked = !!state.filters.cpo;
  $<HTMLInputElement>('#f-price').value = String(state.filters.price ?? '');
  $<HTMLInputElement>('#f-miles').value = String(state.filters.miles ?? '');
  $('#filter-toggle').addEventListener('click', (e) => {
    const open = $('#filters').classList.toggle('open');
    (e.currentTarget as HTMLElement).setAttribute('aria-expanded', String(open));
  });

  $('#compare-open').addEventListener('click', openCompare);
  $('#compare-clear').addEventListener('click', () => { state.compare = []; store.set('compare', []); renderRows(); renderMarket(); renderCompareBar(state.compare.length); });
  $('#compare-close').addEventListener('click', () => $<HTMLDialogElement>('#compare-dialog').close());

  $('#export').addEventListener('click', () => { download('ioniq-active-state.json', { version: 1, active: state.active, favs: [...state.favs] }); toast('Marks exported.'); });
  $('#import-file').addEventListener('change', async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text()) as { version?: number; active?: Record<string, Mark>; favs?: unknown };
      if (data.version !== 1 || typeof data.active !== 'object' || !data.active) throw new Error('not a marks file');
      let marks = 0;
      let stars = 0;
      for (const [id, m] of Object.entries(data.active)) {
        if (!byId[id] || !['unchecked', 'yes', 'no', 'skip'].includes(m)) continue;
        state.active[id] = m;
        await saveMark(id, m);
        marks++;
      }
      const favIds = Array.isArray(data.favs) ? data.favs.filter((x): x is string => typeof x === 'string' && !!byId[x]) : [];
      for (const id of favIds) {
        if (state.favs.has(id)) continue;
        state.favs.add(id);
        await saveFav(id, true);
        stars++;
      }
      render();
      const parts = [marks && `${marks} mark${marks > 1 ? 's' : ''}`, stars && `${stars} star${stars > 1 ? 's' : ''}`].filter(Boolean);
      toast(parts.length ? `Imported ${parts.join(', ')}.` : 'Nothing new to import.');
    } catch (err) { toast(`Import failed: ${(err as Error).message}. Pick an ioniq-active-state.json file.`); }
    input.value = '';
  });

  $('#add-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target as HTMLFormElement);
    const num = (k: string) => (f.get(k) ? Number(f.get(k)) : null);
    const url = String(f.get('url')).split(/[?#]/)[0];
    const notes = ['verify title and accident history'];
    if (f.get('location')) notes.push(`location: ${f.get('location')}`);
    if (f.get('notes')) notes.push(String(f.get('notes')));
    const entry = {
      id: `facebook-marketplace:${fnv1a(url)}`, vin: null, year: num('year') ?? 2024, trim: 'Limited',
      price: num('price'), miles: num('miles'), certified: 'Used', seller: 'Private seller', sellerType: 'private',
      sellerAddress: null, sellerPhone: null, distanceMiles: num('distance'), color: f.get('color') || null,
      source: 'facebook-marketplace', url, sources: [{ name: 'facebook-marketplace', url, price: num('price') }],
      accidentReported: null, titleStatus: 'unknown', historyVerified: false, priceDrop: false,
      firstSeen: today, lastSeen: today, notes, priceHistory: [{ date: today, price: num('price') }], dedupedBy: null,
    };
    $<HTMLTextAreaElement>('#add-out').value = JSON.stringify(entry, null, 2);
    download(`manual-listing-${fnv1a(url)}.json`, entry);
    toast('Entry downloaded. Paste it into dev/data/ioniq5/manual-listings.json, then run npm run build.');
  });

  $('#theme-toggle').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    store.set('theme', next);
    syncThemeButton();
  });
  syncThemeButton();

  showSection(store.get<string>('section', 'ioniq5'));
  render();
  if (SERVER) { refreshSync(); migrateLocalMarks(); }
})();

export {};
