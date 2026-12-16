export { strings, references } from '../../assets/references.mjs';

const token = /(?<!\\)(\x60[^\x60\n]+\x60|\*\*[^*\n]+\*\*|\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\])/gu;

export function* inline(value) {
  let offset = 0;
  for (const match of value.matchAll(token)) {
    const [, text, ref, label] = match;
    const at = match.index;
    if (at > offset) yield { kind: 'text', text: value.slice(offset, at) };
    if (ref !== undefined) yield { kind: 'ref', ref, text: label ?? ref };
    else if (text.startsWith('**')) yield { kind: 'bold', text: text.slice(2, -2) };
    else yield { kind: 'code', text: text.slice(1, -1) };
    offset = at + text.length;
  }
  if (offset < value.length) yield { kind: 'text', text: value.slice(offset) };
}
