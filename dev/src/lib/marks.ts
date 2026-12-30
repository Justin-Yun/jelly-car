// Your marks (Active? / Not interested) and stars, kept in a local file so they survive
// browsers, devices and refreshes. Scripts never change a mark on their own.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Mark, MarksFile } from '../types.ts';

export const MARKS: readonly Mark[] = ['unchecked', 'yes', 'no', 'skip'];
export const marksPath = (root: string) => join(root, 'dev', 'data', 'ioniq5', 'owner-marks.json');
export const isMark = (v: unknown): v is Mark => typeof v === 'string' && (MARKS as readonly string[]).includes(v);

function readFile(root: string): { marks: Record<string, Mark>; favs: string[] } {
  const f = marksPath(root);
  if (!existsSync(f)) return { marks: {}, favs: [] };
  const data = JSON.parse(readFileSync(f, 'utf8')) as Partial<MarksFile>;
  const marks: Record<string, Mark> = {};
  for (const [id, m] of Object.entries(data.marks ?? {})) if (isMark(m)) marks[id] = m;
  const favs = (Array.isArray(data.favs) ? data.favs : []).filter((x): x is string => typeof x === 'string');
  return { marks, favs };
}

function writeFile(root: string, marks: Record<string, Mark>, favs: string[]) {
  const sorted = Object.fromEntries(Object.entries(marks).sort(([a], [b]) => a.localeCompare(b)));
  mkdirSync(dirname(marksPath(root)), { recursive: true });
  writeFileSync(marksPath(root), JSON.stringify({ version: 1, marks: sorted, favs: [...new Set(favs)].sort() }, null, 2) + '\n');
}

export const readMarks = (root: string): Record<string, Mark> => readFile(root).marks;
export const readFavs = (root: string): string[] => readFile(root).favs;

/** Sets one mark ("unchecked" removes it). Returns true if the file changed. */
export function setMark(root: string, id: string, mark: Mark): boolean {
  const { marks, favs } = readFile(root);
  if ((marks[id] ?? 'unchecked') === mark) return false;
  if (mark === 'unchecked') delete marks[id]; else marks[id] = mark;
  writeFile(root, marks, favs);
  return true;
}

/** Stars or unstars one listing. Returns true if the file changed. */
export function setFav(root: string, id: string, fav: boolean): boolean {
  const { marks, favs } = readFile(root);
  if (favs.includes(id) === fav) return false;
  writeFile(root, marks, fav ? [...favs, id] : favs.filter((x) => x !== id));
  return true;
}
