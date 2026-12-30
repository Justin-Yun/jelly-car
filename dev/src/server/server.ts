// npm start: serves the page at http://127.0.0.1:5177 and saves marks to a local file.
// - Listens on 127.0.0.1 only (not reachable from other machines), unless --lan.
// - `npm start -- --lan` (opt-in) also serves your home network: only
//   192.168.x.x and 100.64-127.x.x (Tailscale) are let in
//   (`--lan-any` adds 10.x, 172.16-31.x, 169.254.x). Plain HTTP, so never on
//   public Wi-Fi. Other devices open the printed ?key= link once (then a
//   session cookie).
// - Every API call needs the per-run token injected into the page, and the
//   Host header must be this server, so other websites can't change your marks.
// - After any change it waits a few seconds, then rebuilds the page. It never uses git.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';
import { execFile } from 'node:child_process';
import { build } from '../cli/build.ts';
import { isMark, setFav, setMark } from '../lib/marks.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const LAN_ANY = process.argv.includes('--lan-any');
const LAN = LAN_ANY || process.argv.includes('--lan');
const HOST = '127.0.0.1';
const LISTEN = LAN ? '0.0.0.0' : HOST;
const PORT = Number(process.env.PORT ?? 5177);
const TOKEN = randomBytes(24).toString('hex');
const REBUILD_DELAY_MS = 4000;

// IPv4 addresses of this Mac on the local network (Wi-Fi, Ethernet, Tailscale).
function lanAddresses(): string[] {
  return Object.values(networkInterfaces()).flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal && isPrivateIp(a.address))
    .map((a) => a!.address);
}

// Who may connect in LAN mode. Default: loopback, home Wi-Fi (192.168/16) and
// Tailscale (100.64/10, encrypted). --lan-any also allows 10/8, 172.16/12 and
// 169.254/16, which cafés and hotels use too. Nothing public, ever.
function isPrivateIp(raw: string): boolean {
  const ip = raw.replace(/^::ffff:/, '');
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n))) return false;
  if (p[0] === 127 || (p[0] === 192 && p[1] === 168) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127)) return true;
  return LAN_ANY && (p[0] === 10 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 169 && p[1] === 254));
}
// This Mac: loopback, or the Mac opening its own LAN address.
function isThisMac(req: IncomingMessage): boolean {
  const ip = (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
  return /^127\./.test(ip) || ip === '::1' || (LAN && lanAddresses().includes(ip));
}
const safeEq = (a: unknown, b: string) => typeof a === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const cookieKey = (req: IncomingMessage) => (req.headers.cookie ?? '').match(/(?:^|;\s*)jelly_key=([0-9a-f]+)/)?.[1];

interface SaveResult { ok: boolean; message: string; at: string }
const sync = { pending: false, syncing: false, last: null as SaveResult | null, timer: undefined as NodeJS.Timeout | undefined };
const status = () => ({ pending: sync.pending, syncing: sync.syncing, last: sync.last });

// Marks are in their file at once; the page that shows them is rebuilt a moment later.
function scheduleRebuild() {
  sync.pending = true;
  clearTimeout(sync.timer);
  sync.timer = setTimeout(() => void rebuild(), REBUILD_DELAY_MS);
}

let running = 0;
// Never throws: a failed build is reported in sync.last instead of crashing the
// server. Overlapping calls are counted so "syncing" stays true until the last one finishes.
async function rebuild() {
  clearTimeout(sync.timer);
  sync.pending = false;
  running++;
  sync.syncing = true;
  const at = () => new Date().toISOString();
  try {
    await build({ root: ROOT });
    sync.last = { ok: true, message: 'Saved on this computer.', at: at() };
  } catch (err) {
    sync.last = { ok: false, message: `Rebuild failed: ${(err as Error).message}`, at: at() };
  } finally {
    running--;
    sync.syncing = running > 0;
  }
  console.log(`[save] ${sync.last.message}`);
}

function send(res: ServerResponse, code: number, body: unknown, type = 'application/json', extra: Record<string, string> = {}) {
  res.writeHead(code, {
    ...extra,
    'content-type': type,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 10_000) throw new Error('body too large');
  }
  return JSON.parse(raw || '{}');
}

const server = createServer(async (req, res) => {
  try {
    const local = isThisMac(req);
    if (!local && !(LAN && isPrivateIp(req.socket.remoteAddress ?? ''))) return send(res, 403, { error: 'not allowed' });
    const allowedHosts = [`${HOST}:${PORT}`, `localhost:${PORT}`, ...(LAN ? lanAddresses().map((a) => `${a}:${PORT}`) : [])];
    if (!allowedHosts.includes(req.headers.host ?? '')) return send(res, 421, { error: 'wrong host' });
    const url = new URL(req.url ?? '/', `http://${req.headers.host}`);

    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      // Other devices need the key from the link printed in the terminal once;
      // a session cookie (this run only) then lets reloads work without it.
      const keyed = safeEq(url.searchParams.get('key'), TOKEN) || safeEq(cookieKey(req), TOKEN);
      if (!local && !keyed) {
        return send(res, 403, '<p>🔑 Open the newest link printed in the Mac\'s terminal (it has <code>?key=</code>).</p>', 'text/html; charset=utf-8');
      }
      const html = readFileSync(join(ROOT, "dev", "index.html"), 'utf8')
        .replace('</head>', `<meta name="jelly-server" content="${TOKEN}">\n</head>`);
      const cookie: Record<string, string> = local ? {} : { 'set-cookie': `jelly_key=${TOKEN}; HttpOnly; SameSite=Strict; Path=/` };
      return send(res, 200, html, 'text/html; charset=utf-8', cookie);
    }

    if (!url.pathname.startsWith('/api/')) return send(res, 404, { error: 'not found' });
    if (!safeEq(req.headers['x-jelly-token'], TOKEN)) return send(res, 403, { error: 'bad token' });

    if (req.method === 'GET' && url.pathname === '/api/status') return send(res, 200, status());

    if (req.method === 'PUT' && url.pathname === '/api/marks') {
      const body = (await readJson(req)) as { id?: unknown; mark?: unknown };
      if (typeof body.id !== 'string' || !/^[\w.:-]{1,80}$/.test(body.id) || !isMark(body.mark)) {
        return send(res, 400, { error: 'expected { id, mark }' });
      }
      if (setMark(ROOT, body.id, body.mark)) scheduleRebuild();
      return send(res, 200, status());
    }

    if (req.method === 'PUT' && url.pathname === '/api/favs') {
      const body = (await readJson(req)) as { id?: unknown; fav?: unknown };
      if (typeof body.id !== 'string' || !/^[\w.:-]{1,80}$/.test(body.id) || typeof body.fav !== 'boolean') {
        return send(res, 400, { error: 'expected { id, fav }' });
      }
      if (setFav(ROOT, body.id, body.fav)) scheduleRebuild();
      return send(res, 200, status());
    }

    if (req.method === 'POST' && url.pathname === '/api/sync') {
      await rebuild();
      return send(res, 200, status());
    }

    return send(res, 404, { error: 'not found' });
  } catch (err) {
    return send(res, 500, { error: (err as Error).message });
  }
});

await build({ root: ROOT });
server.listen(PORT, LISTEN, () => {
  const url = `http://${HOST}:${PORT}/`;
  console.log(`jelly-car running at ${url}  (Ctrl+C to stop)`);
  if (LAN) {
    console.log(`📱 On your ${LAN_ANY ? 'network' : 'home Wi-Fi or Tailscale'} (new key each start).`);
    console.log('   ⚠️  Not on café or hotel Wi-Fi: this is plain HTTP.');
    for (const a of lanAddresses()) console.log(`   http://${a}:${PORT}/?key=${TOKEN}`);
  }
  console.log('Marks and stars are saved on this computer only.');
  if (!process.argv.includes('--no-open')) execFile('open', [url], () => undefined);
});

// Finish a pending rebuild before exiting.
process.on('SIGINT', async () => {
  while (running > 0) await new Promise((r) => setTimeout(r, 200));
  if (sync.pending) { console.log('[save] rebuilding before exit…'); await rebuild(); }
  process.exit(0);
});
