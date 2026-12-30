// A browser source: reads dev/data/ioniq5/incoming/<name>.json, written by Claude
// after running the extractor in a real browser tab (see dev/docs/collecting.md).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { IncomingRecord, SourceStatus } from '../types.ts';

export interface CollectResult {
  status: SourceStatus['status'];
  collectedAt: string | null;
  records: IncomingRecord[];
  message: string;
  file?: string;
}

export interface Source {
  name: string;
  type: 'browser' | 'fetch';
  collect(ctx: { root: string; today: string }): Promise<CollectResult>;
}

export const incomingPath = (root: string, name: string) => join(root, 'dev', 'data', 'ioniq5', 'incoming', `${name}.json`);

export function browserFileSource(name: string): Source {
  return {
    name,
    type: 'browser',
    async collect({ root, today }) {
      const file = incomingPath(root, name);
      if (!existsSync(file)) return { status: 'stale', collectedAt: null, records: [], message: 'no new collection' };
      const data = JSON.parse(readFileSync(file, 'utf8')) as { collectedAt?: string; blocked?: string | null; records?: IncomingRecord[] };
      const collectedAt = data.collectedAt ?? today;
      const records = (data.records ?? []).map((r) => ({ ...r, collectedAt }));
      if (data.blocked) return { status: 'blocked', collectedAt, records, message: `blocked: ${data.blocked}`, file };
      const ageDays = (Date.parse(today) - Date.parse(collectedAt)) / 86400000;
      const message = ageDays > 1 ? `warning: collected ${collectedAt}, ${Math.round(ageDays)} days old` : `${records.length} listings`;
      return { status: 'ok', collectedAt, records, message, file };
    },
  };
}
