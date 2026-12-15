import { acceptanceIndex } from '../../assets/acceptance.mjs';
import { indexDesign, descendants, revision } from './design.mjs';
import { project } from './paths.mjs';
import { loadDesign } from './validate.mjs';
import { fail } from './errors.mjs';

export function readModel(options) {
  const locations = project(options);
  const design = loadDesign(locations);
  const index = indexDesign(design);
  const acceptance = acceptanceIndex(design, index.objects);
  return { locations, design, index, acceptance, rev: revision(design) };
}

export function getObject(index, id) {
  const item = index.objects.get(id);
  if (!item) fail('OBJECT_NOT_FOUND', 'Object does not exist.', 1, { id });
  return item;
}

export function scope(index, under, acceptance) {
  if (under === undefined) return undefined;
  getObject(index, under);
  const ids = descendants(index, under);
  for (const id of acceptance.related(ids)) ids.add(id);
  return ids;
}
