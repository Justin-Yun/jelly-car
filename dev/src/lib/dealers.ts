// The dealer list, plus how far away each one is. Distances would show roughly where
// you live, so they come from an optional local file that never enters git.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Dealer } from '../types.ts';

export function loadDealers(root: string): Dealer[] {
  const dealers = JSON.parse(readFileSync(join(root, 'dev', 'dealers.json'), 'utf8')) as Omit<Dealer, 'distanceMiles'>[];
  const file = join(root, 'dev', 'data', 'ioniq5', 'dealer-distances.json');
  const miles: Record<string, unknown> = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  return dealers.map(({ key, name, city, site, usedUrl, ...rest }) => {
    const m = miles[key];
    return { key, name, city, site, usedUrl, distanceMiles: typeof m === 'number' ? m : null, ...rest };
  });
}
