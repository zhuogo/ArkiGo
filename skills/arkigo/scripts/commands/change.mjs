import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { objectRevs } from '../lib/store.mjs';
import { publish } from '../lib/history.mjs';
import { fail } from '../lib/errors.mjs';
import { project } from '../lib/paths.mjs';
import { readJson, withLock } from '../lib/io.mjs';
import { loadDesign, assertDesign, prepareDesignValidator, readFormat } from '../lib/validate.mjs';
import { normalizeDesign, indexDesign, serializeDesign, sha256, ownerId } from '../lib/design.mjs';
import { changesBetween, changedIds } from '../lib/changes.mjs';
import { applyDecisions, applyOperations } from '../lib/operations.mjs';
import { warningsFor } from '../lib/warnings.mjs';
import { page } from '../lib/output.mjs';
import { regeneratePage } from '../lib/render-page.mjs';

export const flags = { reason: 1, ops: 1, by: 1, base: 1, 'object-base': 1, 'dry-run': 0, 'from-decisions': 1 };

function input(options) {
  if (!options.reason?.trim() || (options.ops === undefined) === (options['from-decisions'] === undefined)) {
    fail('ARGUMENT_REQUIRED', 'Provide --reason and exactly one of --ops and --from-decisions.');
  }
  if (options.by !== undefined && !options.by.trim()) fail('INVALID_ARGUMENT', '--by needs a name.');
  if (options.base !== undefined && !/^[a-f0-9]{12}$/.test(options.base)) {
    fail('INVALID_ARGUMENT', '--base must be a revision.');
  }
  if (options['from-decisions'] !== undefined) return readFormat(resolve(options['from-decisions']), 'decisions-v1');
  if (options.ops !== '-') return readJson(resolve(options.ops));
  const text = readFileSync(0, 'utf8');
  try { return JSON.parse(text.replace(/^\uFEFF/, '')); }
  catch { fail('INVALID_JSON', 'Standard input is not valid JSON.'); }
}

export default async function change(options) {
  const operations = input(options);
  const expected = options['object-base'] === undefined ? undefined : readJson(options['object-base']);
  if (expected !== undefined && (!expected || Array.isArray(expected) || typeof expected !== 'object' ||
      Object.values(expected).some(value => value !== null &&
        (typeof value !== 'string' || !/^[a-f0-9]{12}$/.test(value))))) {
    fail('INVALID_ARGUMENT', 'Expected a JSON map of object ids to revisions or null.');
  }
  const locations = project(options);
  const by = options.by ?? 'ai';
  prepareDesignValidator();
  return withLock(locations.dir, async () => {
    const before = normalizeDesign(loadDesign(locations));
    const prior = serializeDesign(before);
    const base = sha256(prior).slice(0, 12);
    if (options.base && options.base !== base) {
      fail('BASE_CONFLICT', 'Design revision differs from --base.', 3, { base: options.base, rev: base });
    }

    // Check directly addressed rows before applying operations, including concurrent deletions.
    const current = expected && objectRevs(before);
    const guard = ids => {
      if (!current) return;
      const get = (revs, id) => Object.hasOwn(revs, id) ? revs[id] ?? null : null;
      const conflicts = [...new Set(ids)].filter(id => id && get(current, id) !== get(expected, id));
      if (conflicts.length) fail('OBJECT_CONFLICT', 'Object revisions differ from --object-base.', 3,
        { conflicts: conflicts.sort(), rev: base });
    };
    if (expected && Array.isArray(operations)) guard(operations.map(op =>
      op?.id ?? op?.object?.id ?? (typeof op?.relation?.from === 'string' && ownerId(op.relation.from))));
    const now = new Date().toISOString();
    const learned = [];
    const operationOptions = { root: locations.root, now, by, reason: options.reason, learned };
    let candidate, applied, decisions;
    if (options['from-decisions']) {
      const stale = operations.base !== base;
      const decisionResult = applyDecisions(before, operations.items, operationOptions, stale);
      const { result, comments, skipped, applied: count } = decisionResult;
      candidate = result;
      applied = count;
      decisions = { base: operations.base, stale, comments, skipped };
    } else {
      candidate = applyOperations(before, operations, operationOptions);
      applied = operations.length;
    }
    assertDesign(candidate, locations);
    const after = normalizeDesign(candidate);
    const bytes = serializeDesign(after);
    const rev = sha256(bytes).slice(0, 12);
    const changes = bytes === prior ? [] : changesBetween(before, after);
    // Cascades and verification invalidation may change rows absent from the operation list.
    guard(changes.map(row => row.id ?? ownerId(row.relation.from)));
    const changed = changedIds(changes);
    let history = null;
    const warnings = [];
    if (changes.length) {
      const existing = new Set(warningsFor(before, indexDesign(before), locations.root).map(JSON.stringify));
      for (const warning of warningsFor(after, indexDesign(after), locations.root)) {
        if (!existing.has(JSON.stringify(warning))) warnings.push(warning);
      }
      if (!options['dry-run']) {
        history = publish(locations, before, after, { rev, base, changes, by, now, reason: options.reason });
      }
    }
    const warningPage = page({}, 'warnings', warnings);
    const removed = {
      objects: changes.filter(row => row.op === 'remove').map(row => row.id),
      relations: changes.filter(row => row.op === 'unlink').map(row => row.relation),
    };
    return { ok: true, rev, base, applied, changed, history, warnings: warningPage.warnings,
      ...(history && { page: await regeneratePage(locations, { design: after, rev }) }),
      ...(warningPage.omitted && { warningNextOffset: warningPage.nextOffset, warningsOmitted: true }),
      ...(removed.objects.length && { removed }),
      ...(options['dry-run'] && { dryRun: true }),
      ...(learned.length && { learned }), ...(decisions && { decisions }) };
  });
}
