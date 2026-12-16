import { existsSync, lstatSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { fail } from './errors.mjs';
import { readJson } from './io.mjs';
import { normalizeDesign, ownerId, revision, sha256 } from './design.mjs';

const encode = value => JSON.stringify(value, null, 2) + '\n';
const metadata = ({ format, id, title }) => ({ format, id, title });
const rowPath = (locations, id) => join(locations.objects, id + '.json');

export function records(design) {
  const rows = new Map(design.objects.map(object => [object.id, { object, relations: [] }]));
  for (const edge of design.relations) rows.get(ownerId(edge.from)).relations.push(edge);
  return rows;
}

export function objectRevs(design) {
  return Object.fromEntries(Array.from(records(normalizeDesign(design)),
    ([id, row]) => [id, sha256(encode(row)).slice(0, 12)]));
}

export function packet(input) {
  const design = normalizeDesign(input);
  return { ok: true, rev: revision(design), design, objectRevs: objectRevs(design) };
}

export function checkFormat(design) {
  if (design?.format !== 'arkigo/2') {
    fail('UNSUPPORTED_FORMAT', 'Expected an arkigo/2 design.', 1, { format: design?.format });
  }
}

function plainPath(path) {
  if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
    fail('UNSAFE_PATH', 'A design source must not be a symbolic link.');
  }
}

export function checkDestination(locations) {
  const { design, objects, legacy } = locations;
  for (const path of [design, objects, legacy]) plainPath(path);
  if (existsSync(design) || (existsSync(objects) && readdirSync(objects).length)) {
    fail('DESIGN_EXISTS', 'Project or object records already exist.');
  }
}

export function requireCurrent(locations) {
  if (existsSync(locations.legacy)) {
    if (existsSync(locations.design)) fail('AMBIGUOUS_DESIGN', 'Both project.json and design.json exist.', 1);
    fail('MIGRATION_REQUIRED', 'Run arkigo migrate once to split design.json.');
  }
}

export function readStore(locations) {
  requireCurrent(locations);
  plainPath(locations.design);
  plainPath(locations.objects);
  const header = readJson(locations.design);
  checkFormat(header);
  if (!isDeepStrictEqual(header, metadata(header))) fail('INVALID_PROJECT', 'Invalid project.json fields.', 1);
  const objects = [], relations = [];
  for (const file of readdirSync(locations.objects).sort()) {
    if (!file.endsWith('.json')) continue;
    const path = join(locations.objects, file);
    plainPath(path);
    const row = readJson(path);
    const id = row?.object?.id;
    if (!id || file !== id + '.json' || Object.keys(row).length !== 2 || !Array.isArray(row.relations)
      || row.relations.some(edge => typeof edge?.from !== 'string' || ownerId(edge.from) !== id)) {
      fail('INVALID_RECORD', 'Expected a matching object id and only its outgoing relations.', 1, { file });
    }
    objects.push(row.object);
    relations.push(...row.relations);
  }
  return { ...header, objects, relations };
}

// Publish only changed rows. No aggregate revision or membership list is stored in project.json.
export function storeEntries(locations, after, before) {
  plainPath(locations.objects);
  mkdirSync(locations.objects, { recursive: true });
  const entries = [];
  const old = before ? records(before) : new Map();
  for (const [id, row] of records(after)) {
    if (!isDeepStrictEqual(row, old.get(id))) {
      entries.push({ path: rowPath(locations, id), bytes: encode(row), create: !old.has(id) });
    }
    old.delete(id);
  }
  for (const id of old.keys()) entries.push({ path: rowPath(locations, id), remove: true });
  if (!before || before.id !== after.id || before.title !== after.title) {
    entries.push({ path: locations.design, bytes: encode(metadata(after)), create: !before });
  }
  return entries;
}
