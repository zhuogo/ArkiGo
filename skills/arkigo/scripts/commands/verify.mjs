import { readModel, scope } from '../lib/read-model.mjs';
import { designEvidence, gitChanges, needsReview } from '../lib/evidence.mjs';
import { page } from '../lib/output.mjs';
import { CliError } from '../lib/errors.mjs';

export const flags = { under: 1, since: 1 };
export const paging = true;

export default function verify(options) {
  const { locations, design, index, acceptance, rev } = readModel(options);
  const selected = scope(index, options.under, acceptance);
  const changed = options.since === undefined ? null : gitChanges(locations.root, options.since);
  const rows = [], affected = new Set();
  for (const evidence of designEvidence(design, locations.root, selected)) {
    const since = changed ? changed(evidence.path) : undefined;
    if (since) affected.add(evidence.id);
    rows.push({ ...evidence, ...(since !== undefined && { changedSince: since }) });
  }
  for (const item of design.objects) {
    if (item.type !== 'acceptance' || (selected && !selected.has(item.id))) continue;
    rows.push({ id: item.id, of: 'acceptance', state: item.verification?.status ?? 'unknown' });
  }
  const review = row => needsReview(row) || row.state === 'stale';
  const bad = rows.some(review);
  const meta = { ok: !bad, rev,
    ...(bad && { code: 'EVIDENCE_STALE', message: 'Evidence needs review or acceptance needs retesting.' }),
    ...(changed && { since: options.since, changedCount: affected.size }) };
  const selectedRows = changed ? rows.filter(row => row.changedSince || review(row)) : rows;
  const result = page(meta, 'evidence', selectedRows, options);
  if (bad) throw new CliError(meta.code, meta.message, 1, result);
  return result;
}
