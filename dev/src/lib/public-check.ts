// Last gate before the public page is committed: any reason returned means "do not
// publish". Reasons name the kind of problem, never the matched text.
import { loadConfig } from './config.ts';
import { EMAIL, piiTerms } from './pii.ts';

const RULES: Array<[string, RegExp]> = [
  ['email address', EMAIL],
  // "14 mi" alone is mileage; a following away/closer/from/drive/radius (or "within") makes it a distance.
  ['distance from home', /distance|owner-picked|(?<![a-z])(?:mi|miles?)\.?[\s-]*(?:away|closer|from|drive|radius)\b|\bwithin\s+[\d,.]+[\s-]*k?[\s-]*(?:mi|miles?)\b/i],
  ['Marketplace or Facebook text', /marketplace|facebook/i],
  ['GitHub text', /github/i],
  ['local file path', /\/Users\/|file:\/\//],
  ['secret name', /ghp_|github_pat_|[A-Z0-9]_TOKEN(?![A-Za-z0-9])/],
];

// Listing links may hold "index.html" and the like, so they are set aside first.
// ".htm" isn't listed: dealer sites use it, this project doesn't.
const LINK = /https?:\/\/[^\s"'<>\\]+/gi;
const FILE_NAME = /[\w-]+\.(?:ts|css|json|html|md)(?![\w-])/i;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Like \b, but also works when a term starts or ends with punctuation.
const wholeWord = (term: string) => new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRe(term)}(?![\\p{L}\\p{N}_])`, 'iu');

export function checkPublicHtml(html: string, opts: { zip: string | null; terms: string[] }): string[] {
  const reasons = RULES.filter(([, re]) => re.test(html)).map(([reason]) => reason);
  if (FILE_NAME.test(html.replace(LINK, ''))) reasons.push('project file name');
  // Whole-number match, so a price or id that contains the digits isn't a hit.
  if (!opts.zip) reasons.push('no search ZIP to check for: set ZIP in .env');
  else if (new RegExp(`(?<!\\d)${escapeRe(opts.zip)}(?!\\d)`).test(html)) reasons.push('search ZIP');
  const terms = opts.terms.map((t) => t.trim()).filter(Boolean);
  if (terms.some((t) => wholeWord(t).test(html))) reasons.push('personal term from config.local.json');
  return reasons;
}

/** The same check on a page's raw bytes, with this computer's own ZIP and terms. */
export function checkPublicPage(root: string, page: Buffer): string[] {
  const html = page.toString('utf8');
  // A browser could read other encodings as words the rules never saw.
  if (page.includes(0) || !Buffer.from(html, 'utf8').equals(page)) return ['not plain UTF-8 text'];
  return checkPublicHtml(html, { zip: loadConfig(root).zip, terms: piiTerms(root) });
}
