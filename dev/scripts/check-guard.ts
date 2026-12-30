// Dev-only checks for the git guard, run through the real hooks in throwaway repos.
// "GitHub" is a local bare repo behind a stand-in ssh command: nothing leaves this computer.
// Run from dev/: node --experimental-strip-types --no-warnings scripts/check-guard.ts [more private paths]
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const tmp = mkdtempSync(join(tmpdir(), 'jelly-guard-'));
const ORIGIN = ['git', 'github.com:example-user/jelly-car.git'].join('@');
const LEAKS = ['dev/data/ioniq5/listings.json', 'dev/index.html', 'CLAUDE.md', '.claude/commands/x.md', 'old-notes/x.md', 'dev/src/x.key', ...process.argv.slice(2)];

// No inherited git settings, so the owner's own repo and config are never involved.
const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
const who = { GIT_AUTHOR_NAME: 'Someone', GIT_AUTHOR_EMAIL: 'someone@users.noreply.github.com', GIT_COMMITTER_NAME: 'Someone', GIT_COMMITTER_EMAIL: 'someone@users.noreply.github.com' };

function repo(name: string) {
  const bare = join(tmp, `${name}.git`);
  const work = join(tmp, name);
  const ssh = join(tmp, `${name}.sh`);
  writeFileSync(ssh, `#!/bin/sh\ncase "$*" in\n*git-receive-pack*) exec git-receive-pack '${bare}';;\n*) exec git-upload-pack '${bare}';;\nesac\n`, { mode: 0o755 });
  const env = { ...clean, ...who, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CEILING_DIRECTORIES: tmp, GIT_SSH_COMMAND: ssh, GIT_SSH_VARIANT: 'simple', GIT_TERMINAL_PROMPT: '0' };
  const run = (cwd: string, cmd: string, args: string[], input?: string) => {
    const r = spawnSync(cmd, args, { cwd, env, encoding: 'utf8', input });
    return { ok: r.status === 0, out: `${r.stdout}${r.stderr}`.trim() };
  };
  const git = (...args: string[]) => {
    const r = run(work, 'git', args);
    assert.ok(r.ok, `git ${args.join(' ')}: ${r.out}`);
    return r.out;
  };
  const refused = (why: RegExp, ...args: string[]) => {
    const r = run(work, 'git', args);
    assert.ok(!r.ok, `git ${args.join(' ')} should be refused`);
    assert.match(r.out, /\[guard\] BLOCKED/);
    assert.match(r.out, why);
  };
  const put = (file: string, text: string) => { mkdirSync(dirname(join(work, file)), { recursive: true }); writeFileSync(join(work, file), text); };
  const commit = (file: string, text = 'x\n') => { put(file, text); git('add', '-f', '--', file); git('commit', '-q', '-m', 'x'); };
  const drop = (file: string) => { git('rm', '-q', '--', file); git('commit', '-q', '-m', 'x'); };
  const hook = (h: string) => copyFileSync(join(project, '.githooks', h), join(work, '.git', 'hooks', h));
  const onServer = () => run(bare, 'git', ['for-each-ref', '--format=%(refname) %(objectname)']).out;

  assert.ok(run(tmp, 'git', ['init', '-q', '--bare', '-b', 'main', bare]).ok);
  const cloned = run(tmp, 'git', ['clone', '-q', ORIGIN, work]);
  assert.ok(cloned.ok, cloned.out);
  git('symbolic-ref', 'HEAD', 'refs/heads/main');
  mkdirSync(join(work, '.git', 'hooks'), { recursive: true });
  cpSync(join(project, 'dev', 'src'), join(work, 'dev', 'src'), { recursive: true, filter: (f) => !f.endsWith('.DS_Store') });
  put('.env', 'ZIP=00000\n');
  put('README.md', 'hello\n');
  put('docs/index.html', '<p>fine</p>\n');
  git('add', 'README.md', 'dev/src', 'docs');
  git('commit', '-q', '-m', 'first');
  return { bare, work, run, git, refused, put, commit, drop, hook, onServer };
}

try {
  // --- pre-push: old commits, on a new remote branch and on one that exists ---
  const PRIVATE = /private file/;
  for (const [i, leak] of LEAKS.entries()) {
    const r = repo(`leak${i}`);
    r.hook('pre-push');
    if (i % 2) r.git('push', '-q', 'origin', 'main');
    const before = r.onServer();
    r.commit(leak);
    r.drop(leak);
    r.commit('README.md', 'later\n');
    assert.ok(!r.git('ls-files').split('\n').includes(leak));
    r.refused(PRIVATE, 'push', 'origin', 'main');
    assert.equal(r.onServer(), before, leak);
  }

  // A private file that lives only on a merged side branch.
  const side = repo('side');
  side.hook('pre-push');
  side.git('switch', '-q', '-c', 'topic');
  side.commit('dev/data/x.json');
  side.drop('dev/data/x.json');
  side.git('switch', '-q', 'main');
  side.commit('README.md', 'main moved\n');
  side.git('merge', '-q', '-m', 'merge', 'topic');
  side.refused(PRIVATE, 'push', 'origin', 'main');

  // One that only the merge commit itself added.
  const merge = repo('merge');
  merge.hook('pre-push');
  merge.git('switch', '-q', '-c', 'topic');
  merge.commit('dev/src/a.ts');
  merge.git('switch', '-q', 'main');
  merge.commit('README.md', 'main moved\n');
  merge.git('merge', '-q', '--no-commit', 'topic');
  merge.commit('dev/data/x.json');
  assert.equal(merge.git('log', '-1', '--format=%P').split(' ').length, 2);
  merge.drop('dev/data/x.json');
  merge.refused(PRIVATE, 'push', 'origin', 'main');

  // One that was renamed to a public path.
  const renamed = repo('renamed');
  renamed.hook('pre-push');
  renamed.commit('dev/data/x.json', 'some longer text to follow\n');
  renamed.git('mv', 'dev/data/x.json', 'dev/src/x.json');
  renamed.git('commit', '-q', '-m', 'x');
  renamed.refused(PRIVATE, 'push', 'origin', 'main');

  // --- pre-push: where and how ---
  const r = repo('main-repo');
  r.hook('pre-push');
  r.git('push', '-q', 'origin', 'main');
  r.commit('README.md', 'second\n');
  r.git('push', '-q', 'origin', 'main');
  const pushed = r.onServer();
  assert.equal(pushed, `refs/heads/main ${r.git('rev-parse', 'HEAD')}`);

  r.git('tag', 'v1');
  r.refused(/only branch main/i, 'push', 'origin', 'v1');
  r.refused(/only branch main/i, 'push', 'origin', 'main:other');
  r.refused(/delet/i, 'push', 'origin', ':main');
  r.refused(/only this project/i, 'push', ORIGIN, 'main:main2');
  const other = join(tmp, 'other.git');
  assert.ok(r.run(tmp, 'git', ['init', '-q', '--bare', '-b', 'main', other]).ok);
  r.refused(/only this project/i, 'push', other, 'main');
  const rewritten = r.git('commit-tree', 'HEAD^{tree}', '-p', 'HEAD~1', '-m', 'rewritten');
  r.refused(/rewrite history/i, 'push', '--force-with-lease', 'origin', `${rewritten}:refs/heads/main`);
  assert.equal(r.onServer(), pushed);

  // A check that can't run refuses.
  const guard = (stdin: string) => r.run(r.work, process.execPath, ['--experimental-strip-types', '--no-warnings', 'dev/src/cli/guard.ts', 'pre-push', 'origin', ORIGIN], stdin);
  const zero = '0'.repeat(40);
  assert.ok(guard(`refs/heads/main ${r.git('rev-parse', 'HEAD')} refs/heads/main ${zero}\n`).ok);
  for (const sha of ['1'.repeat(40), 'nonsense']) assert.ok(!guard(`refs/heads/main ${sha} refs/heads/main ${zero}\n`).ok, sha);

  // --- pre-commit ---
  r.hook('pre-commit');
  const refusedCommit = (why: RegExp) => { r.refused(why, 'commit', '-q', '-m', 'x'); r.git('reset', '-q'); };
  for (const leak of [...LEAKS, '.env', 'dev/config.local.json', 'dev/src/.env.local']) {
    if (leak !== '.env') r.put(leak, '{}\n');
    r.git('add', '-f', '--', leak);
    refusedCommit(PRIVATE);
    if (leak !== '.env') rmSync(join(r.work, leak));
  }
  // A rename out of a public folder counts as a new file.
  r.git('mv', 'README.md', 'notes.md');
  refusedCommit(PRIVATE);
  r.git('checkout', '-q', '--', 'README.md');
  rmSync(join(r.work, 'notes.md'));

  r.put('README.md', `mail ${['a', 'example.com'].join('@')}\n`);
  r.git('add', 'README.md');
  r.put('README.md', 'clean copy on disk\n');
  refusedCommit(/personal info/);
  r.git('checkout', '-q', '--', 'README.md');

  // The staged page is what counts, not the copy on disk.
  r.put('docs/index.html', '<p>40 mi away</p>\n');
  r.git('add', 'docs/index.html');
  r.put('docs/index.html', '<p>fine</p>\n');
  refusedCommit(/distance from home/);
  r.commit('docs/index.html', '<p>new page</p>\n');
  r.put('docs/index.html', '<p>newer page</p>\n');
  r.git('add', 'docs/index.html');
  rmSync(join(r.work, '.env'));
  refusedCommit(/ZIP/);
  r.git('checkout', '-q', '--', 'docs/index.html');
  r.put('.env', 'ZIP=00000\n');

  // Ordinary work goes through, and so does taking a private file out of git.
  r.commit('dev/src/new.ts');
  rmSync(join(r.work, '.git', 'hooks', 'pre-commit'));
  r.commit('dev/data/x.json');
  r.hook('pre-commit');
  r.git('rm', '-q', '--cached', 'dev/data/x.json');
  r.git('commit', '-q', '-m', 'x');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log('guard checks passed');
