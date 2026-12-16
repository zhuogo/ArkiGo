import { storeEntries } from './store.mjs';
import { projectPath } from './paths.mjs';
import { writeBatch } from './io.mjs';
import { readdirSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { readFormat } from './validate.mjs';

const pattern = /^\d{8}-\d{6}-\d{3}-[a-f0-9]{12}\.json$/;

export function historyFiles(dir) {
  try { return readdirSync(dir).filter(file => pattern.test(file)).sort().reverse(); }
  catch (error) { if (error.code !== 'ENOENT') throw error; return []; }
}

export const readHistory = (dir, file) => readFormat(join(dir, file), 'change-v1');

function recordPath(history, result, now) {
  let time = Date.parse(now);
  while (true) {
    const at = new Date(time).toISOString();
    const stamp = at.replace(/[:\-]/g, '').replace(/[T.]/g, '-').slice(0, -1);
    const path = join(history, stamp + '-' + result + '.json');
    if (!existsSync(path)) return { path, at };
    time++;
  }
}

export function publish(locations, before, after, { rev, base, changes, by, reason, now }) {
  mkdirSync(locations.history, { recursive: true });
  const { path, at } = recordPath(locations.history, rev, now);
  const record = { format: 'arkigo-change/1', at, by, reason, base, result: rev, changes };
  writeBatch([
    ...storeEntries(locations, after, before),
    { path, bytes: JSON.stringify(record, null, 2) + '\n', create: true },
  ]);
  return projectPath(locations.root, path);
}
