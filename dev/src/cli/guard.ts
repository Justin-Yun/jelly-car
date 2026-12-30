// Git hook guardrails (installed via core.hooksPath = .githooks).
//   pre-commit: refuse private files, files with personal info, and a public
//               page that fails its safety check.
//   pre-push:   only this project's own repo and its main branch; no force
//               pushes, deletes or tags; and no commit that ever held a
//               private file, since old commits become public too.
// Fails closed: if a check can't run, the commit or push is blocked.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findPii } from '../lib/pii.ts';
import { checkPublicPage } from '../lib/public-check.ts';
import { isPublicPath } from '../lib/public-paths.ts';

// Any account name: the exact address is compared with origin below.
const ALLOWED_REPO = /^(?:https:\/\/github\.com\/|git@github\.com:)([\w-]+)\/jelly-car(?:\.git)?$/;
const ZERO = /^0+$/;
const PAGE = 'docs/index.html';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
// Replace refs can show other commits than the ones a push really sends.
const env = { ...process.env, GIT_NO_REPLACE_OBJECTS: '1' };
const raw = (args: string[]) => execFileSync('git', args, { timeout: 30_000, cwd: root, env, maxBuffer: 64 * 1024 * 1024 });
const git = (args: string[]) => raw(args).toString('utf8').trim();
const paths = (args: string[]) => raw(args).toString('utf8').split('\0').filter(Boolean);
const fail = (msg: string): never => { console.error(`\n[guard] BLOCKED: ${msg}\n`); process.exit(1); };

function preCommit() {
  // Everything but deletions. A rename counts as a new file.
  const files = paths(['diff', '--cached', '--name-only', '--no-renames', '--diff-filter=d', '-z']);
  const secret = files.filter((f) => !isPublicPath(f));
  if (secret.length) fail(`private file staged (not on the list in dev/src/lib/public-paths.ts):\n  ${secret.join('\n  ')}`);
  // What is staged counts, not the copy on disk.
  const staged = (f: string) => raw(['show', `:${f}`]);
  const hits = findPii(root, files, (f) => staged(f).toString('utf8'));
  if (hits.length) fail(`personal info in staged files:\n  ${hits.join('\n  ')}`);
  if (files.includes(PAGE)) {
    const reasons = checkPublicPage(root, staged(PAGE));
    if (reasons.length) fail(`${PAGE} is not safe to publish: ${reasons.join(', ')}`);
  }
}

function prePush(remoteName: string, url: string) {
  if (remoteName !== 'origin' || !ALLOWED_REPO.test(url) || url !== git(['remote', 'get-url', '--push', 'origin'])) {
    fail(`pushing to "${remoteName}" (${url}). Only this project's own repo (origin) is allowed.`);
  }
  // stdin lines: <local ref> <local sha> <remote ref> <remote sha>
  const lines = readFileSync(0, 'utf8').split('\n').filter(Boolean);
  for (const line of lines) {
    const [localRef, localSha, remoteRef, remoteSha] = line.split(' ');
    if (ZERO.test(localSha)) fail(`deleting ${remoteRef} on GitHub is not allowed.`);
    if (remoteRef !== 'refs/heads/main') fail(`pushing ${remoteRef} is not allowed. Only branch main.`);
    const isNew = ZERO.test(remoteSha);
    if (!isNew) {
      try { git(['merge-base', '--is-ancestor', remoteSha, localSha]); }
      catch { fail(`${localRef} -> ${remoteRef} would rewrite history (force push). Not allowed.`); }
    }
    // Every file of every commit being sent, so merges and renames can't hide one.
    for (const commit of git(['rev-list', localSha, ...(isNew ? [] : [`^${remoteSha}`])]).split('\n').filter(Boolean)) {
      const secret = paths(['ls-tree', '-r', '--name-only', '--full-tree', '-z', commit]).find((f) => !isPublicPath(f));
      if (secret) fail(`commit ${commit.slice(0, 7)} holds a private file (${secret}). Pushing it would publish it, even if a later commit removed it.`);
    }
  }
}

const [hook, ...args] = process.argv.slice(2);
try {
  if (hook === 'pre-commit') preCommit();
  else if (hook === 'pre-push') prePush(args[0] ?? '', args[1] ?? '');
  else fail(`unknown hook "${hook}"`);
} catch (err) {
  fail(`the check could not run: ${(err as Error).message}`);
}
