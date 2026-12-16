import { existsSync, mkdirSync } from 'node:fs';
import { project } from '../lib/paths.mjs';
import { withLock } from '../lib/io.mjs';
import { fail } from '../lib/errors.mjs';
import { normalizeDesign, revision } from '../lib/design.mjs';
import { checkDestination, requireCurrent } from '../lib/store.mjs';
import { merge, readPacket } from '../lib/exchange.mjs';
import { loadDesign } from '../lib/validate.mjs';
import { changedIds, changesBetween } from '../lib/changes.mjs';
import { publish } from '../lib/history.mjs';
import { regeneratePage } from '../lib/render-page.mjs';
import { initialize, ruleEntries } from './init.mjs';

export const flags = { input: 1, ancestor: 1, base: 1, 'dry-run': 0, 'no-rules': 0, by: 1, reason: 1 };

export default async function importCommand(options) {
  if (!options.input || options.ancestor === '-' || options.ancestor === '' ||
    [options.by, options.reason].some(value => value !== undefined && !value.trim())) {
    fail('INVALID_ARGUMENT', 'Use import --input <file|-> [--base <rev>] [--ancestor <file>].');
  }
  const locations = project(options, false, true);
  const incoming = readPacket(options.input, locations);
  const ancestor = options.ancestor && readPacket(options.ancestor, locations);
  const dry = Boolean(options['dry-run']);
  const apply = async () => {
    requireCurrent(locations);
    const before = existsSync(locations.design) ? normalizeDesign(loadDesign(locations)) : null;
    if (!before) checkDestination(locations);
    const base = before && revision(before);
    if ((options.base !== undefined && options.base !== base) || (!before && ancestor)) {
      fail('BASE_CONFLICT', 'Local design does not match the expected revision.', 3, { rev: base });
    }
    const after = ancestor ? merge(ancestor, before, incoming, locations) : incoming;
    const rev = revision(after);
    if (before && !ancestor && !options.base && rev !== base) {
      fail('BASE_REQUIRED', 'Replacing a design requires --base or --ancestor.', 3, { rev: base });
    }
    const changes = before ? changesBetween(before, after) : [];
    if (before && (before.title !== after.title || before.id !== after.id)) {
      changes.unshift({ op: 'project', before: { id: before.id, title: before.title } });
    }
    const result = { ok: true, base, rev, history: null,
      changed: before ? changedIds(changes) : after.objects.map(item => item.id) };
    if (dry) return { ...result, dryRun: true };
    if (!before) initialize(locations, after, options['no-rules'] ? [] : ruleEntries(locations));
    else if (changes.length) {
      result.history = publish(locations, before, after, {
        rev, base, changes, now: new Date().toISOString(), by: options.by ?? 'arkigo',
        reason: options.reason ?? (ancestor ? '合并设计' : '导入设计'),
      });
    }
    if (rev !== base || !existsSync(locations.page)) {
      result.page = await regeneratePage(locations, { design: after, rev });
    }
    return result;
  };
  if (dry && !existsSync(locations.dir)) return apply();
  mkdirSync(locations.dir, { recursive: true });
  return withLock(locations.dir, apply);
}
