import { isDeepStrictEqual as equal } from 'node:util';
import { fail } from './errors.mjs';
import { readJson } from './io.mjs';
import { normalizeDesign, revision } from './design.mjs';
import { assertDesign, validateDesign } from './validate.mjs';
import { checkFormat, records, objectRevs } from './store.mjs';
import { standards } from './operations.mjs';

export function readPacket(path, locations) {
  const value = readJson(path === '-' ? 0 : path);
  const wrapped = value && Object.hasOwn(value, 'design');
  const design = wrapped ? value.design : value;
  if (design?.format !== undefined) checkFormat(design);
  assertDesign(design, locations);
  if (wrapped && (value.rev !== revision(design) || value.ok === false ||
      (Object.hasOwn(value, 'objectRevs') && !equal(value.objectRevs, objectRevs(design))))) {
    fail('REV_MISMATCH', 'Design or object revisions do not match their contents.', 1);
  }
  return normalizeDesign(design);
}

export function merge(ancestor, local, incoming, locations) {
  const conflicts = [];
  function choose(id, base, left, right) {
    if (equal(left, base)) return right;
    if (equal(right, base) || equal(left, right)) return left;
    conflicts.push(id);
  }
  const title = choose('$project', ancestor.title, local.title, incoming.title);
  if (local.id !== ancestor.id || incoming.id !== ancestor.id) {
    fail('PROJECT_CONFLICT', 'Three-way merge requires the same project id.', 3);
  }
  const [base, left, right] = [ancestor, local, incoming].map(records);
  const rows = [];
  for (const id of new Set([...base.keys(), ...left.keys(), ...right.keys()])) {
    const row = choose(id, base.get(id), left.get(id), right.get(id));
    if (row) rows.push(row);
  }
  if (conflicts.length) fail('OBJECT_CONFLICT', 'Resolve divergent records before importing.', 3, {
    rev: revision(local), conflicts: conflicts.sort(),
  });
  const result = normalizeDesign({ ...local, title, objects: rows.map(row => row.object),
    relations: rows.flatMap(row => row.relations) });
  const errors = validateDesign(result, locations);
  if (errors.length) fail('MERGE_INVALID', 'Independent edits break design constraints.', 3, {
    rev: revision(local), conflicts: [...new Set(errors.map(row => row.id).filter(Boolean))], errors,
  });
  // A check from either side is valid only against the standard it actually tested.
  const localCase = standards(local), incomingCase = standards(incoming), mergedCase = standards(result);
  for (const { id, verification } of result.objects) {
    if (!verification) continue;
    const tested = (side, standard) => equal(side.get(id)?.object.verification, verification)
      && standard(id) === mergedCase(id);
    if (!tested(left, localCase) && !tested(right, incomingCase)) verification.status = 'stale';
  }
  return result;
}
