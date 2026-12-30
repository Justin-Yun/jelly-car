// Finds personal info in files: the search ZIP, any email address
// other than the GitHub noreply one, and any extra terms listed in
// config.local.json under "piiTerms" (name, street, phone...). That file is
// gitignored, so the terms themselves are never committed.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from './config.ts';

export const EMAIL = /[\w.+-]+@(?!users\.noreply\.github\.com)[\w-]+\.(com|net|org|io|edu|us)\b/i;
// Photos and other binary files can't be read as text.
const BINARY = /\.(jpe?g|png|heic|heif|webp|gif|mp4|mov|pdf)$/i;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function piiTerms(root: string): string[] {
  const f = join(root, "dev", "config.local.json");
  if (!existsSync(f)) return [];
  const raw = JSON.parse(readFileSync(f, 'utf8')) as { piiTerms?: unknown };
  return Array.isArray(raw.piiTerms) ? raw.piiTerms.filter((t): t is string => typeof t === 'string' && t.trim().length >= 3) : [];
}

const onDisk = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : '');

/** `read` gives a file's text: the copy on disk unless told otherwise. */
export function findPii(root: string, files: string[], read = (f: string) => onDisk(join(root, f))): string[] {
  const { zip } = loadConfig(root);
  // Whole-number match only, so a price or id that contains the digits isn't a hit.
  const zipRe = zip ? new RegExp(`(?<![\\d])${zip}(?![\\d])`) : null;
  const terms = piiTerms(root).map((t) => new RegExp(`\\b${escapeRe(t.trim())}\\b`, 'i'));
  const hits: string[] = [];
  for (const f of files) {
    if (BINARY.test(f)) continue;
    read(f).split('\n').forEach((line, i) => {
      if (zipRe && zipRe.test(line)) hits.push(`${f}:${i + 1}: search ZIP`);
      if (EMAIL.test(line)) hits.push(`${f}:${i + 1}: email address`);
      if (terms.some((re) => re.test(line))) hits.push(`${f}:${i + 1}: personal term from config.local.json`);
    });
  }
  return hits;
}
