import type { PublicCar, PublicData } from '../types.ts';

type SortKey = 'score' | 'price' | 'miles' | 'year';
interface Filters { cpo: boolean; price: number | null; miles: number | null }

(() => {
  const DATA = JSON.parse(document.getElementById('data')!.textContent!) as PublicData;
  const cars = DATA.cars;
  // Prefixed so nothing else in this browser's storage collides.
  const K = 'jellypublic:';
  const store = {
    get<T>(k: string, d: T): T { try { const v = localStorage.getItem(K + k); return v == null ? d : JSON.parse(v) as T; } catch { return d; } },
    set(k: string, v: unknown): void { try { localStorage.setItem(K + k, JSON.stringify(v)); } catch { /* storage off */ } },
  };
  const linkTo = (url: string, cls: string, inner: string) => `<a${cls ? ` class="${cls}"` : ''} href="${esc(url)}" target="_blank" rel="noopener noreferrer">${inner}</a>`;

  const state = {
    sort: { key: 'score' as SortKey, dir: -1 },
    filters: store.get<Filters>('filters', { cpo: false, price: null, miles: null }),
    // Not saved: the keys can change between visits.
    compare: [] as string[],
    showAll: store.get<boolean>('showAll', false),
  };

  const byKey: Record<string, PublicCar> = Object.fromEntries(cars.map((c) => [c.key, c]));


  function badges(c: PublicCar) {
    const b: string[] = [];
    if (c.certified && !c.why.includes('CPO')) b.push(`<span class="badge gold">${icon('shield')}CPO</span>`);
    if (c.priceDrop && !/drop/.test(c.why)) b.push(`<span class="badge gold">${icon('down')}${typeof c.priceDrop === 'number' ? '−' + money(c.priceDrop) : 'Price drop'}</span>`);
    if (c.score >= GREAT && state.sort.key !== 'score') b.push(`<span class="badge gold">${icon('score')}Great deal</span>`);
    if (!c.historyVerified) b.push(`<span class="badge warn">${icon('alert')}Unverified history</span>`);
    for (const note of c.notes) {
      // "Unverified history" already says it.
      if (note === 'verify history' && !c.historyVerified) continue;
      b.push(`<span class="badge warn">${icon('alert')}${esc(note.charAt(0).toUpperCase() + note.slice(1))}</span>`);
    }
    if (c.possibleDuplicate) b.push(`<span class="badge" title="Matched to another site by miles and price, not VIN">${icon('dup')}Possible duplicate</span>`);
    return b.join('');
  }

  function visible(): PublicCar[] {
    const f = state.filters;
    const { key, dir } = state.sort;
    return cars.filter((c) => {
      if (f.cpo && !c.certified) return false;
      if (f.price && (c.price == null || c.price > f.price)) return false;
      if (f.miles && (c.miles == null || c.miles > f.miles)) return false;
      return true;
    }).sort((a, b) => {
      if (key === 'score' && isNewer(a) !== isNewer(b)) return isNewer(a) ? -1 : 1;
      const av = a[key];
      const bv = b[key];
      if (av === bv) return b.score - a.score;
      // A missing value goes last, whichever way the sort runs.
      if (av == null || bv == null) return av == null ? 1 : -1;
      return (av > bv ? 1 : -1) * dir;
    });
  }

  const SORTS: Array<[string, SortKey, string]> = [['Score', 'score', 'score'], ['Price', 'price', 'tag'], ['Miles', 'miles', 'gauge'], ['Year', 'year', 'calendar']];
  function renderHead() {
    $('#thead').innerHTML = `<span>Sort by</span>` + SORTS.map(([label, key, ic]) => {
      const on = state.sort.key === key;
      return `<button class="chip-btn" data-sort="${key}" aria-pressed="${on}">${icon(ic)}${label}${on ? (state.sort.dir < 0 ? ' ↓' : ' ↑') : ''}</button>`;
    }).join('');
  }

  function renderRow(c: PublicCar) {
    const buttons = c.links.map((k) => {
      const dealer = k.label === 'Dealer site';
      return linkTo(k.url, `btn sm${dealer ? ' primary' : ''}`, icon(dealer ? 'store' : 'out') + esc(k.label));
    }).join('');
    return `<article class="card row" data-key="${esc(c.key)}">
      <div class="card-top">
        <input type="checkbox" class="compare-box" data-compare="${esc(c.key)}" ${state.compare.includes(c.key) ? 'checked' : ''} aria-label="Compare the ${esc(c.year)} at ${esc(c.dealer)}, ${money(c.price)}">
        <div class="who"><span class="what-title">${icon('store')} <span class="name">${esc(c.dealer)}</span></span><span class="cell-sub">${c.color ? esc(c.color) + ', ' : ''}${c.certified ? 'Hyundai Certified' : 'Used'}</span></div>
        <span class="link-btns">${buttons}</span>
      </div>
      <div class="card-hero">
        <div><div class="price">${money(c.price)}</div><span class="cell-sub">asking price</span></div>
        <div class="score"><span class="cell-sub">Deal score</span><div class="score-line">${meter(c.score)}<span class="score-num">${c.score}</span></div></div>
      </div>
      <dl class="kv">
        <div><dt>Miles</dt><dd>${kmi(c.miles)}</dd></div>
        <div><dt>Year</dt><dd>${esc(c.year ?? '—')}</dd></div>
      </dl>
      <div class="chips">${whyHtml(c.why)}${badges(c)}</div>
    </article>`;
  }

  function renderTop() {
    const best = [...cars].sort(byDeal)[0];
    if (!best) { $('#topdeal').innerHTML = ''; return; }
    const link = best.links[0];
    $('#topdeal').innerHTML = `<div class="topdeal card">
      <div><div class="label">Top deal right now</div>${meter(best.score, true)}<span class="big-score">${best.score}</span></div>
      <div><div class="what">${money(best.price)}, ${kmi(best.miles)}, ${esc(best.year ?? '—')} ${esc(best.color ?? '')}</div>
        <div class="why">${esc(best.dealer)}. ${esc(best.why)}</div></div>
      <div>${link ? linkTo(link.url, 'btn primary', icon('out') + 'Open listing') : ''}</div>
    </div>`;
  }

  // 2025+ and great 2024 deals lead; everything else waits behind one button.
  function renderRows() {
    if (!cars.length) {
      $('#rows').innerHTML = `<div class="empty">No deals right now. Check back in a day or two.</div>`;
      return;
    }
    const rows = visible();
    if (!rows.length) {
      $('#rows').innerHTML = `<div class="empty">No listings match these filters. Clear a filter to see more.</div>`;
      return;
    }
    const shown = rows.filter((c) => state.showAll || tierOf(c) === 'newer' || tierOf(c) === 'great');
    const groups = TIERS.map((t) => ({ ...t, rows: shown.filter((c) => tierOf(c) === t.key) })).filter((g) => g.rows.length);
    const head = (g: (typeof groups)[number]) => `<div class="tier-head tier-${g.key}"><span>${icon(g.icon)}<strong>${g.label}</strong> <span class="tier-note">${g.note}</span></span></div>`;
    let html = state.sort.key === 'score' ? groups.map((g) => head(g) + g.rows.map(renderRow).join('')).join('') : shown.map(renderRow).join('');
    if (!shown.length) html = `<div class="empty">${icon('help')} No great 2024 deals (score ${GREAT}+) match right now.</div>`;
    if (!rows.some(isNewer)) html = `<div class="cap-note">${icon('spark')} No ${NEWER} or newer cars match right now. They go here first when one shows up.</div>` + html;
    if (rows.some((c) => tierOf(c) === 'good' || tierOf(c) === 'rest')) {
      html += `<div class="show-more"><button class="btn" id="toggle-all">${icon(state.showAll ? 'x' : 'plus')}${state.showAll ? 'Show top picks only' : 'Show more'}</button></div>`;
    }
    $('#rows').innerHTML = html;
  }



  function openCompare() {
    const [a, b] = state.compare.map((key) => byKey[key]);
    if (!a || !b) return;
    const lower = (k: 'price' | 'miles' | 'year'): [boolean, boolean] => {
      const av = a[k]; const bv = b[k];
      return av == null || bv == null || av === bv ? [false, false] : [av < bv, bv < av];
    };
    const [aOlder, bOlder] = lower('year');
    const wins = (x: boolean, y: boolean): [boolean, boolean] => [x && !y, y && !x];
    const score = (c: PublicCar) => `${meter(c.score)} <span class="score-num">${c.score}</span>`;
    const history = (c: PublicCar) => (c.historyVerified ? 'Clean, no accidents' : 'Unverified');
    const open = (c: PublicCar) => (c.links[0] ? linkTo(c.links[0].url, '', icon('out') + 'Open') : '—');
    const rows: Array<[string, string, string, [boolean, boolean]]> = [
      ['Score', score(a), score(b), [false, false]],
      ['Price', money(a.price), money(b.price), lower('price')],
      ['Miles', kmi(a.miles), kmi(b.miles), lower('miles')],
      ['Year', esc(a.year ?? '—'), esc(b.year ?? '—'), [bOlder, aOlder]],
      ['Certified?', a.certified ? 'Hyundai Certified' : 'Used', b.certified ? 'Hyundai Certified' : 'Used', wins(a.certified, b.certified)],
      ['History', history(a), history(b), wins(a.historyVerified, b.historyVerified)],
      ['Color', esc(a.color ?? '—'), esc(b.color ?? '—'), [false, false]],
      ['Dealer', esc(a.dealer), esc(b.dealer), [false, false]],
      ['Listing', open(a), open(b), [false, false]],
    ];
    const [w, o] = a.score >= b.score ? [a, b] : [b, a];
    const diffs = priceMilesDiffs(w, o);
    const label = (c: PublicCar) => `${money(c.price)} ${esc(c.color ?? '')} at ${esc(c.dealer)}`;
    $('#compare-body').innerHTML = `
      <div class="cmp-summary">Better deal: <strong>${label(w)}</strong> (${w.score} vs ${o.score})${diffs.length ? `. It is ${diffs.join(', ')}.` : '.'}</div>
      <table class="cmp"><thead><tr><th></th><th>${label(a)}</th><th>${label(b)}</th></tr></thead><tbody>
      ${rows.map(([k, va, vb, [ba, bb]]) => `<tr><th>${k}</th><td class="${ba ? 'better' : ''}">${va}</td><td class="${bb ? 'better' : ''}">${vb}</td></tr>`).join('')}
      </tbody></table>`;
    $<HTMLDialogElement>('#compare-dialog').showModal();
  }

  // --- Events ---
  document.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('#toggle-all')) {
      state.showAll = !state.showAll;
      store.set('showAll', state.showAll);
      renderRows();
      return;
    }
    const sortBtn = t.closest<HTMLElement>('[data-sort]');
    if (sortBtn) {
      const key = sortBtn.dataset.sort as SortKey;
      state.sort = state.sort.key === key ? { key, dir: -state.sort.dir } : { key, dir: key === 'score' || key === 'year' ? -1 : 1 };
      renderHead(); renderRows();
    }
  });
  document.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    const key = t.dataset.compare;
    if (!key) return;
    if (t.checked) {
      if (state.compare.length >= 2) { t.checked = false; toast('Uncheck one to compare a different pair.'); return; }
      state.compare.push(key);
    } else state.compare = state.compare.filter((x) => x !== key);
    renderCompareBar(state.compare.length);
  });
  const syncFilters = () => {
    state.filters = {
      cpo: $<HTMLInputElement>('#f-cpo').checked,
      price: Number($<HTMLInputElement>('#f-price').value) || null, miles: Number($<HTMLInputElement>('#f-miles').value) || null,
    };
    store.set('filters', state.filters);
    renderRows();
  };
  $('#f-cpo').addEventListener('change', syncFilters);
  ['#f-price', '#f-miles'].forEach((s) => $(s).addEventListener('input', syncFilters));
  $<HTMLInputElement>('#f-cpo').checked = !!state.filters.cpo;
  $<HTMLInputElement>('#f-price').value = String(state.filters.price ?? '');
  $<HTMLInputElement>('#f-miles').value = String(state.filters.miles ?? '');
  $('#filter-toggle').addEventListener('click', (e) => {
    const open = $('#filters').classList.toggle('open');
    (e.currentTarget as HTMLElement).setAttribute('aria-expanded', String(open));
  });

  $('#compare-open').addEventListener('click', openCompare);
  $('#compare-clear').addEventListener('click', () => { state.compare = []; renderRows(); renderCompareBar(state.compare.length); });
  $('#compare-close').addEventListener('click', () => $<HTMLDialogElement>('#compare-dialog').close());

  $('#theme-toggle').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    store.set('theme', next);
    syncThemeButton();
  });
  syncThemeButton();

  $('#updated').textContent = DATA.updatedOn ? `Updated ${fmtDate(DATA.updatedOn)}` : '';
  renderHead(); renderTop(); renderRows(); renderCompareBar(state.compare.length);
})();

export {};
