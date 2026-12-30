import type { DedupedBy, IncomingRecord, SourceRef } from '../types.ts';

// Decide whether two records are the same car. A complete list matters
// more than perfect accuracy, so the fallback match is loose.
type Comparable = { vin?: string | null; year: number | null; miles: number | null; price: number | null };
type Match = 'vin' | 'miles';

const hasVin = (r: Comparable) => typeof r.vin === 'string' && r.vin.length === 17;
const RANK: Record<string, number> = { vin: 2, miles: 1 };

export function sameCar(a: Comparable, b: Comparable): Match | null {
  if (hasVin(a) && hasVin(b)) return a.vin!.toUpperCase() === b.vin!.toUpperCase() ? 'vin' : null;
  if (a.year !== b.year || a.miles == null || b.miles == null || a.price == null || b.price == null) return null;
  return Math.abs(a.miles - b.miles) <= 100 && Math.abs(a.price - b.price) <= 1500 ? 'miles' : null;
}

// Best candidate: a VIN match wins, else the closest mileage, then price.
export function findMatch(rec: Comparable, candidates: Comparable[]): { index: number; how: Match } | null {
  let best: { index: number; how: Match; d: [number, number] } | null = null;
  for (let i = 0; i < candidates.length; i++) {
    const how = sameCar(rec, candidates[i]);
    if (how === 'vin') return { index: i, how };
    if (how === 'miles') {
      const d: [number, number] = [Math.abs(rec.miles! - candidates[i].miles!), Math.abs(rec.price! - candidates[i].price!)];
      if (!best || d[0] < best.d[0] || (d[0] === best.d[0] && d[1] < best.d[1])) best = { index: i, how, d };
    }
  }
  return best && { index: best.index, how: best.how };
}

export const lowestPrice = (sources: SourceRef[]): number | null => {
  const p = sources.map((s) => s.price).filter((x): x is number => typeof x === 'number');
  return p.length ? Math.min(...p) : null;
};

export const strongerDedupe = (a: DedupedBy | undefined, b: DedupedBy | undefined): DedupedBy =>
  ((RANK[b ?? ''] ?? 0) > (RANK[a ?? ''] ?? 0) ? b ?? null : a ?? null);

// "Used" often only means a site didn't mention certification, so "Hyundai Certified" from any source wins.
export const strongerCertified = <T extends string | undefined>(a: T, b: string | undefined): T | 'Hyundai Certified' =>
  (b === 'Hyundai Certified' ? b : a);

// Merge `other` into `primary` (both from the same collection run).
export function combine(primary: IncomingRecord, other: IncomingRecord, how: Match): IncomingRecord {
  const out: Record<string, unknown> = { ...primary };
  for (const [k, v] of Object.entries(other)) if (out[k] == null && v != null) out[k] = v;
  const merged = out as unknown as IncomingRecord;
  const names = new Set(primary.sources.map((s) => s.name));
  merged.sources = [...primary.sources, ...other.sources.filter((s) => !names.has(s.name))];
  merged.vhr = primary.vhr ?? other.vhr ?? null;
  merged.certified = strongerCertified(merged.certified, other.certified);
  merged.notes = [...new Set([...(primary.notes ?? []), ...(other.notes ?? [])])];
  merged.price = lowestPrice(merged.sources) ?? merged.price;
  merged.dedupedBy = strongerDedupe(primary.dedupedBy, how);
  return merged;
}

export function dedupe(records: IncomingRecord[]): IncomingRecord[] {
  const out: IncomingRecord[] = [];
  for (const r of records) {
    const m = findMatch(r, out);
    if (m) out[m.index] = combine(out[m.index], r, m.how);
    else out.push({ ...r, price: lowestPrice(r.sources ?? []) ?? r.price });
  }
  return out;
}
