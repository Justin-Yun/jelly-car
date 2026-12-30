// Turns a browser-side .ts file into plain JS by stripping type annotations
// (Node's built-in stripper; no extra dependency). Browser files must use
// erasable TypeScript only and no runtime imports.
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

export function browserJs(file: string): string {
  return stripTypeScriptTypes(readFileSync(file, 'utf8'))
    .replace(/^\s*import\s[^;]*;\s*$/gm, '')
    .replace(/^export \{\};?\s*$/gm, '')
    .replace(/^export /gm, '');
}
