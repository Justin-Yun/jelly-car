// Commits the public page and pushes it. Used by `npm run update`. Only ever pushes
// SYNC_BRANCH, only commits SYNC_FILES, and only after the page passes its safety check.
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { checkPublicPage } from './public-check.ts';

const run = promisify(execFile);

export const SYNC_BRANCH = 'main';
export const SYNC_FILES = ['docs/index.html'];

export interface SyncResult { ok: boolean; message: string }

// Never prompt for credentials (a prompt would hang); give up after 60s.
const git = async (root: string, args: string[]) =>
  (await run('git', args, {
    cwd: root, timeout: 60_000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_SSH_COMMAND: 'ssh -o BatchMode=yes' },
  })).stdout.trim();

// Why the page may not go out, or null. A check that crashes counts as a no.
function pageProblem(root: string): string | null {
  try {
    const reasons = SYNC_FILES.flatMap((f) => checkPublicPage(root, readFileSync(join(root, f))));
    return reasons.length ? `the public page has a problem (${reasons.join(', ')})` : null;
  } catch {
    return 'the public page could not be checked';
  }
}

/** Commit the public page if it changed, and push. */
export async function syncToGit(root: string): Promise<SyncResult> {
  const no = (message: string): SyncResult => ({ ok: false, message });
  try {
    const branch = await git(root, ['branch', '--show-current']);
    if (branch !== SYNC_BRANCH) return no(`Not synced: on branch "${branch}", sync only pushes ${SYNC_BRANCH}.`);
    const problem = pageProblem(root);
    if (problem) return no(`Not synced: ${problem}. Nothing was committed or pushed.`);

    if (await git(root, ['status', '--porcelain', '--', ...SYNC_FILES])) {
      await git(root, ['add', '--', ...SYNC_FILES]);
      await git(root, ['commit', '-q', '-m', 'Update deals', '--', ...SYNC_FILES]);
    }

    // Pick up commits made elsewhere (another session, GitHub) before pushing.
    let remoteExists = true;
    try { await git(root, ['fetch', '-q', 'origin', SYNC_BRANCH]); } catch { remoteExists = false; }
    if (remoteExists && Number(await git(root, ['rev-list', '--count', `HEAD..origin/${SYNC_BRANCH}`]))) {
      try {
        await git(root, ['rebase', '-q', '--autostash', `origin/${SYNC_BRANCH}`]);
      } catch {
        await git(root, ['rebase', '--abort']).catch(() => undefined);
        return no(`Not pushed: ${SYNC_BRANCH} on GitHub has changes that conflict. Run "git pull --rebase" and fix the conflict.`);
      }
      // The two versions were merged into a page nobody has checked yet.
      const merged = pageProblem(root);
      if (merged) return no(`Not pushed: after merging changes from GitHub, ${merged}. Run "npm run update" again.`);
    }
    const ahead = remoteExists ? Number(await git(root, ['rev-list', '--count', `origin/${SYNC_BRANCH}..HEAD`])) : 1;
    if (!ahead) return { ok: true, message: 'Public page already up to date.' };
    await git(root, ['push', '-q', 'origin', SYNC_BRANCH]);
    return { ok: true, message: `Public page pushed to ${SYNC_BRANCH}.` };
  } catch (err) {
    const text = err instanceof Error ? err.message.split('\n').slice(-3).join(' ').trim() : String(err);
    return no(`Sync failed (your data is safe on this computer, the next update tries again): ${text}`);
  }
}
