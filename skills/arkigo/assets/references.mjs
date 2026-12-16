import { parseInline } from './inline.mjs';

function* targetsIn(tokens) {
  for (const token of tokens) {
    if (token.kind === 'reference') yield token.target;
    if (token.kind === 'strong') yield* targetsIn(token.children);
  }
}

export function* strings(value, path = '') {
  if (typeof value === 'string') yield { value, path };
  else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      yield* strings(child, path + '/' + key.replaceAll('~', '~0').replaceAll('/', '~1'));
    }
  }
}

export function* references(item) {
  for (const [value, base] of [[item.body, '/body'], [item.notes, '/notes']]) {
    for (const field of strings(value, base)) {
      if (!field.value.includes('[[')) continue;
      for (const ref of targetsIn(parseInline(field.value))) yield { ref, path: field.path };
    }
  }
  if (item.type === 'flow') {
    for (const [i, step] of (item.body?.steps ?? []).entries()) {
      if (step.actor) yield { ref: step.actor, path: '/body/steps/' + i + '/actor' };
    }
  }
}

// Keep prose links separate from authored relations and inferred acceptance targets.
export function referenceIndex(design) {
  const outgoing = new Map(), incoming = new Map(), links = [];
  function add(map, source, target) {
    if (!map.has(source)) map.set(source, new Set());
    map.get(source).add(target);
  }
  for (const item of design.objects) {
    for (const { ref: to, path } of references(item)) {
      const step = /^\/body\/steps\/(\d+)\//.exec(path);
      const from = step ? item.id + '#' + item.body.steps[step[1]].id : item.id;
      links.push({ from, to, path });
      add(outgoing, from, to);
      add(incoming, to, from);
      if (step) add(outgoing, item.id, to);
      if (to.includes('#')) add(incoming, to.split('#')[0], from);
    }
  }
  return { outgoing, incoming, links };
}
