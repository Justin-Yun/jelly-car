// npm run pii-check [-- --all]: fails if staged (or all tracked) files contain
// your search ZIP, a non-noreply email address or one of your piiTerms.
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findPii } from '../lib/pii.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const all = process.argv.includes('--all');
const files = execFileSync('git', all ? ['ls-files'] : ['diff', '--cached', '--name-only', '--diff-filter=ACM'], { encoding: 'utf8', cwd: root })
  .split('\n').filter(Boolean);
const hits = findPii(root, files);
if (hits.length) {
  console.error('PII check failed:\n' + hits.join('\n'));
  process.exit(1);
}
console.log(`PII check passed (${files.length} files).`);
