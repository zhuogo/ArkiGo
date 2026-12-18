import { referenceIndex } from '../../assets/references.mjs';
import { ownerId } from './design.mjs';
import { fail } from './errors.mjs';

const kinds = ['governed_by', 'verifies', 'blocks', 'depends_on', 'calls', 'reads', 'writes',
  'uses', 'relates', 'reference', 'parent', 'supersedes', 'conflicts'];

// Breadth first, so each object gets one shortest explanation even with multiple seeds and cycles.
export function trace(model, seeds, { depth = 3, direction = 'both', via, allow = () => true } = {}) {
  const selected = via?.split(',') ?? kinds;
  if (!/^(?:[1-9]|1[0-2])$/.test(depth) || !['both', 'in', 'out'].includes(direction) ||
      selected.some(kind => !kinds.includes(kind))) {
    fail('INVALID_ARGUMENT', 'Expected depth 1–12, direction in/out/both and known edge types.');
  }
  const adjacency = new Map();
  function add(edge) {
    if (!selected.includes(edge.type)) return;
    const a = ownerId(edge.from), b = ownerId(edge.to);
    for (const [source, id, dir] of [[a, b, 'out'], [b, a, 'in']]) {
      if (direction !== 'both' && direction !== dir) continue;
      if (!adjacency.has(source)) adjacency.set(source, []);
      adjacency.get(source).push({ id, edge: { ...edge, direction: dir } });
    }
  }
  for (const rel of model.acceptance.relations) {
    const kind = rel.type === 'relates' && (rel.label === '取代' ? 'supersedes' : rel.label === '冲突' ? 'conflicts' : null);
    add(kind ? { ...rel, type: kind } : rel);
  }
  for (const ref of referenceIndex(model.design).links) add({ ...ref, type: 'reference' });
  for (const item of model.design.objects) if (item.parent) add({ from: item.id, type: 'parent', to: item.parent });
  const queue = seeds.map(id => ({ id, path: [] })), seen = new Set(seeds);
  for (const row of queue) {
    if (row.path.length >= depth) continue;
    for (const { id, edge } of adjacency.get(row.id) ?? []) {
      if (seen.has(id) || !allow(row, id, edge)) continue;
      seen.add(id);
      queue.push({ id, path: [...row.path, edge] });
    }
  }
  return queue;
}
