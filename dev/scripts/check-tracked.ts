// Dev-only check: nothing tracked by git is private or says who or where the owner is.
// Run from dev/: node --experimental-strip-types --no-warnings scripts/check-tracked.ts
// Put the words "made up" in a comment on a line whose distance is invented.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findPii } from '../src/lib/pii.ts';
import { isPublicPath } from '../src/lib/public-paths.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const RULES: Array<[string, RegExp]> = [
  ['phone number', /(?<!\d)\(?\d{3}\)?[-. ]\d{3}[-. ]\d{4}(?!\d)/],
  ['local file path', /\/Users\//],
  ['distance', /distanceMiles\W{1,4}\d(?!.*\bmade up\b)/],
];
const lineProblems = (line: string) => RULES.filter(([, re]) => re.test(line)).map(([what]) => what);

// The rules themselves. Samples are put together here so this file passes its own check.
const miles = 'distanceMiles';
for (const [line, what] of [
  [['(555)', '010-0100'].join(' '), 'phone number'], [['555', '010', '0100'].join('.'), 'phone number'],
  [['', 'Users', 'x'].join('/'), 'local file path'],
  [`"${miles}": 40,`, 'distance'], [`${miles}: 40 }`, 'distance'], [`${miles}, 40)`, 'distance'],
] as const) assert.deepEqual(lineProblems(line), [what], line);
for (const line of [`${miles}: 40, // made up`, `${miles}: null`, 'maxDistance: 60', '2026-12-28', '$31,100, 16k mi'])
  assert.deepEqual(lineProblems(line), [], line);
for (const path of ['README.md', '.gitignore', '.githooks/pre-push', 'docs/index.html', 'dev/dealers.json', 'dev/src/lib/pii.ts', 'dev/docs/collecting.md', 'dev/package-lock.json'])
  assert.ok(isPublicPath(path), path);
for (const path of ['CLAUDE.md', '.claude/settings.json', '.env', 'dev/.env.local', 'dev/config.local.json', 'dev/data/ioniq5/listings.json', 'dev/index.html', 'dev/public/index.html', 'dev/public-site/x', 'dev/docs/superpowers/x.md', 'dev/logs/update.log', 'dev/src/x.pem', 'docs/CNAME', 'old-notes/x.md'])
  assert.ok(!isPublicPath(path), path);

const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
// What git holds, not the copy on disk.
const text = (f: string) => execFileSync('git', ['show', `:${f}`], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const problems = [
  ...files.filter((f) => !isPublicPath(f)).map((f) => `${f}: private file is tracked`),
  ...findPii(root, files, text),
  ...files.flatMap((f) => text(f).split('\n')
    .flatMap((line, i) => lineProblems(line).map((what) => `${f}:${i + 1}: ${what}`))),
];
assert.deepEqual(problems, []);

console.log(`tracked files OK (${files.length})`);
