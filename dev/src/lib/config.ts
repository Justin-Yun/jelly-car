import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Config {
  zip: string | null;
  radiusMiles: number;
  urls: { autotrader: string | null; autotempest: string | null };
}

/** Reads KEY=value lines from .env (gitignored: personal info, e.g. your ZIP). */
export function loadEnv(root: string): Record<string, string> {
  const file = join(root, '.env');
  if (!existsSync(file)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/i.exec(line);
    if (m && !line.trim().startsWith('#')) out[m[1]!] = m[2]!.replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

// Personal info comes from .env (ZIP), then config.local.json (also gitignored:
// radius, search URLs, piiTerms). Missing files are fine: build, update and
// the server don't need them.
export function loadConfig(root: string): Config {
  const file = join(root, "dev", "config.local.json");
  const raw = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const zip: string | null = loadEnv(root).ZIP ?? raw.zip ?? null;
  const radiusMiles: number = raw.radiusMiles ?? 60;
  const fill = (u?: string) => (u ? u.replaceAll('{zip}', zip ?? '').replaceAll('{radius}', String(radiusMiles)) : null);
  return { zip, radiusMiles, urls: { autotrader: fill(raw.urls?.autotrader), autotempest: fill(raw.urls?.autotempest) } };
}
