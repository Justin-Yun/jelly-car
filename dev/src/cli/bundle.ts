// Prints the snippet Claude runs inside the site's browser tab:
//   npm run bundle -- autotrader
//   npm run bundle -- autotempest
//   npm run bundle -- dealersite <dealer key from dev/dealers.json>
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDealers } from '../lib/dealers.ts';
import { browserJs } from '../lib/transpile.ts';

const name = process.argv[2];
if (name !== 'autotrader' && name !== 'autotempest' && name !== 'dealersite') {
  console.error('Usage: npm run bundle -- autotrader|autotempest|dealersite <dealer key>');
  process.exit(1);
}
const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'browser');
const parser = browserJs(join(dir, `parse-${name}.ts`));
const runner = browserJs(join(dir, `${name}-run.ts`));
let define = '';
if (name === 'dealersite') {
  const dealers = loadDealers(join(dir, '..', '..', '..'));
  const dealer = dealers.find((d) => d.key === process.argv[3]);
  if (!dealer) {
    console.error(`Unknown dealer. Keys: ${dealers.map((d) => d.key).join(', ')}`);
    process.exit(1);
  }
  define = `const DEALER = ${JSON.stringify(dealer)};\n`;
}
const snippet = `await (async () => {\n${define}${parser}\n${runner}\nreturn await run();\n})()\n`;
// Compact: drop comment-only and blank lines and the padding left by stripped types (cheaper to paste).
process.stdout.write(snippet.split('\n').filter((l) => l.trim() && !l.trim().startsWith('//')).map((l) => l.replace(/ {2,}/g, ' ')).join('\n') + '\n');
