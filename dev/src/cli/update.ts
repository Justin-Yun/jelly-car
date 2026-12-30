// npm run update: read collected files → dedupe → filter → merge into
// dev/data/ioniq5/listings.json → rebuild both pages → commit and push the public one.
// Never deletes listings. Pass --no-sync to skip the git step.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingRecord, ListingsFile } from '../types.ts';
import { SOURCES } from '../sources/index.ts';
import type { Source } from '../sources/browser-file.ts';
import { dedupe, findMatch } from '../lib/dedupe.ts';
import { checkListing, MIN_SCORE, PREFERRED_YEAR } from '../lib/criteria.ts';
import { median, scoreListing } from '../lib/score.ts';
import { mergeInto } from '../lib/merge.ts';
import { syncToGit } from '../lib/git-sync.ts';
import { build, buildPublic } from './build.ts';

export const localDate = (d = new Date()) => d.toLocaleDateString('en-CA');
const HISTORY_REASONS = new Set(['accident', 'title']);

interface Rejected { vin?: string; title?: string | null; reason: string; url?: string | null }

export async function runUpdate({ root, today = localDate(), sources = SOURCES }: { root: string; today?: string; sources?: Source[] }) {
  const file = join(root, 'dev', 'data', 'ioniq5', 'listings.json');
  // No file yet on a first run.
  const data: ListingsFile = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { meta: { updatedAt: null, sources: {}, rejectedVins: [] }, listings: [] };
  data.meta.rejectedVins ??= [];
  const results = [];
  for (const s of sources) results.push({ name: s.name, ...(await s.collect({ root, today })) });

  const batch = dedupe(results.flatMap((r) => r.records));
  const accepted: IncomingRecord[] = [];
  const rejected: Rejected[] = [];
  const overPrice: IncomingRecord[] = [];
  for (const rec of batch) {
    const vin = rec.vin?.toUpperCase();
    if (vin && data.meta.rejectedVins.includes(vin)) { rejected.push({ vin, title: rec.title, reason: 'previously rejected' }); continue; }
    const check = checkListing(rec);
    if (!check.ok) {
      rejected.push({ vin, title: rec.title, reason: check.reason!, url: rec.url });
      if (check.reason === 'price') overPrice.push(rec);
      if (vin && HISTORY_REASONS.has(check.reason!)) {
        data.meta.rejectedVins.push(vin);
        const row = data.listings.find((l) => l.vin === vin);
        if (row) {
          if (check.reason === 'accident') row.accidentReported = true;
          if (check.reason === 'title') row.titleStatus = 'branded';
          row.notes = [...new Set([...row.notes, `${check.reason} reported in history`])];
        }
      }
      continue;
    }
    accepted.push({ ...rec, notes: [...new Set([...(rec.notes ?? []), ...check.notes])] });
  }

  // Keep only Good or better, scored against the whole batch's median price.
  const marketMedian = median(accepted.map((r) => r.price));
  const kept: IncomingRecord[] = [];
  for (const rec of accepted) {
    const { score } = scoreListing({
      price: rec.price ?? null, miles: rec.miles ?? null, certified: rec.certified ?? 'Used',
      year: rec.year ?? null,
    }, marketMedian);
    // A stored car that now scores under Good is still for sale: keep refreshing it (never freeze or delete).
    // A 2025+ car is kept at any score: the median is mostly 2024s, so a fair 2025 looks overpriced.
    if (score >= MIN_SCORE || (rec.year ?? 0) >= PREFERRED_YEAR || findMatch(rec, data.listings)) kept.push(rec);
    else rejected.push({ vin: rec.vin?.toUpperCase(), title: rec.title, reason: `below good (score ${score})`, url: rec.url });
  }
  if (marketMedian != null) data.meta.marketMedian = marketMedian;

  const { listings, added, updated } = mergeInto(data.listings, kept, today);
  data.listings = listings;
  // A stored car whose price rose past the cap is still for sale: refresh its
  // price and date (never delete) and say why it no longer qualifies.
  const seen = overPrice.filter((r) => findMatch(r, data.listings));
  if (seen.length) {
    const r = mergeInto(data.listings, seen, today);
    data.listings = r.listings;
    for (const rec of seen) {
      const m = findMatch(rec, data.listings);
      if (m) data.listings[m.index].notes = [...new Set([...data.listings[m.index].notes, 'price now over $35k'])];
    }
  }
  const anyNew = results.some((r) => r.status !== 'stale');
  if (anyNew) data.meta.updatedAt = new Date().toISOString();
  for (const r of results) {
    const prev = data.meta.sources[r.name];
    data.meta.sources[r.name] = r.status === 'stale' && prev
      ? { ...prev, status: 'stale', message: r.message }
      : { status: r.status, collectedAt: r.collectedAt, count: r.records.length, message: r.message };
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n');

  const logDir = join(root, "dev", "logs");
  mkdirSync(logDir, { recursive: true });
  const lines = [
    `${new Date().toISOString()} update: +${added} new, ${updated} updated, ${rejected.length} rejected`,
    ...results.map((r) => `  ${r.name}: ${r.status} (${r.message})`),
    ...rejected.map((r) => `  rejected ${r.vin ?? '-'} ${r.title ?? ''}: ${r.reason}`),
  ];
  appendFileSync(join(logDir, 'update.log'), lines.join('\n') + '\n');
  for (const r of results) {
    if (r.file && existsSync(r.file)) {
      const dir = join(root, 'dev', 'data', 'ioniq5', 'incoming', 'processed');
      mkdirSync(dir, { recursive: true });
      renameSync(r.file, join(dir, `${basename(r.file, '.json')}-${today}-${Date.now()}.json`));
    }
  }
  await build({ root });
  await buildPublic({ root });
  return { added, updated, rejected, anyNew, log: lines };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  const r = await runUpdate({ root });
  console.log(r.log.join('\n'));
  if (!process.argv.includes('--no-sync')) {
    const s = await syncToGit(root);
    console.log(s.message);
    if (!s.ok) process.exitCode = 1;
  }
}
