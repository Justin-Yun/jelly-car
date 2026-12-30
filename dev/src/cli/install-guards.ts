// npm run guards: installs the git hooks in .githooks/ and points git at them.
// Run it yourself once per clone (Claude is not allowed to write .githooks/).
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const dir = join(root, '.githooks');
const run = 'node --experimental-strip-types --no-warnings=ExperimentalWarning dev/src/cli/guard.ts';
const hooks: Record<string, string> = {
  'pre-commit': `#!/bin/sh\n# Blocks commits with private files or personal info. See dev/src/cli/guard.ts.\nexec ${run} pre-commit\n`,
  'pre-push': `#!/bin/sh\n# Push only main, only to this project's own repo, and never a private file. See dev/src/cli/guard.ts.\nexec ${run} pre-push "$@"\n`,
};

mkdirSync(dir, { recursive: true });
for (const [name, body] of Object.entries(hooks)) {
  writeFileSync(join(dir, name), body);
  chmodSync(join(dir, name), 0o755);
}
execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { cwd: root });
console.log('Guards installed: pre-commit (no private files or personal info) and pre-push (own repo, main only, clean history).');
