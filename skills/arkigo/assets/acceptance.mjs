// Shared by the CLI and the offline page. Derived links never change the saved design or its revision.
export const implementable = new Set(['module', 'spec', 'flow', 'rule', 'entity', 'interface', 'screen']);

export function acceptanceIndex(design, objects) {
  const relations = [...design.relations], targets = new Map(), unlinked = new Set();
  for (const edge of relations) {
    if (edge.type !== 'verifies') continue;
    if (!targets.has(edge.from)) targets.set(edge.from, []);
    targets.get(edge.from).push(edge);
  }
  for (const item of objects.values()) {
    if (item.type !== 'acceptance' || targets.has(item.id)) continue;
    const parent = objects.get(item.parent);
    // A conflicting qualified ID is a reason to ask for an explicit link, never a target by itself.
    const prefix = String(item.id).split('.').slice(0, -1).join('.');
    const named = objects.get(prefix);
    if (!implementable.has(parent?.type) || (implementable.has(named?.type) && named !== parent)) {
      unlinked.add(item.id);
      continue;
    }
    const edge = { from: item.id, type: 'verifies', to: parent.id, inferred: true };
    targets.set(item.id, [edge]);
    relations.push(edge);
  }
  const byTarget = new Map();
  for (const [id, edges] of targets) {
    for (const { to } of edges) {
      const owner = to.split('#')[0];
      if (!byTarget.has(owner)) byTarget.set(owner, new Set());
      byTarget.get(owner).add(id);
    }
  }
  function related(ids) {
    const result = new Set();
    for (const id of ids) {
      if (objects.get(id)?.type === 'acceptance') result.add(id);
      for (const check of byTarget.get(id) ?? []) result.add(check);
    }
    return result;
  }
  return { relations, targets, unlinked, related };
}

export function descendants(index, id) {
  const ids = new Set(), pending = [id];
  while (pending.length) {
    const current = pending.pop();
    if (ids.has(current)) continue;
    ids.add(current);
    for (const child of index.children.get(current) ?? []) pending.push(child.id);
  }
  return ids;
}
