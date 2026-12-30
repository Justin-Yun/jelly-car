// Pluggable sources. Add a site: create a Source (see browser-file.ts) and
// list it here.
//   type "browser": Claude collects in a real browser, writes an incoming file.
//   type "fetch":   a plain Node fetch (none work today: every site blocks it).
// Manual listings (dev/data/ioniq5/manual-listings.json) are not a source here:
// build.ts reads them directly so the scraper can never touch them.
import { browserFileSource, type Source } from './browser-file.ts';

export const SOURCES: Source[] = [
  browserFileSource('autotrader'),
  browserFileSource('autotempest'),
  browserFileSource('dealersite'),
];
