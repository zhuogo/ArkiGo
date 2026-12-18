import { lessonTitle, lessonOf, reviewTitles, knowledgeIndex } from '../../assets/knowledge.mjs';
import { evidenceFor } from './evidence.mjs';
import { ordered } from './design.mjs';
import { fail } from './errors.mjs';
import { strings } from './inline.mjs';

export function knowledgeFor(model) {
  const cache = new Map();
  return knowledgeIndex(model.design, item => evidenceFor(item, model.locations.root, cache));
}

const invalid = message => fail('OP_INVALID', message, 1);
const nonempty = value => typeof value === 'string' && value.trim();
const normalize = value => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const sensitive = /(?:api[-_ ]?key|access[-_ ]?key|token|password|secret|密码|密钥|口令|令牌|authorization|cookie)\s*["']?\s*[:=：]\s*\S|bearer\s+\S+|-----BEGIN [\w ]*PRIVATE KEY|\b(?:sk-|gh[pousr]_|github_pat_|AKIA|xox[baprs]-)[\w-]{8,}|:\/\/[^/\s:]+:[^/\s@]+@/i;
const transient = /\/(?:private\/)?tmp\/|[a-z]:\\(?:temp|users)\\|localhost:\d+|127\.0\.0\.1:\d+|临时(?:路径|目录|端口|文件|会话)|(?:session|task|dispatch)[_-]id\s*[:=]|仅(?:本次|这次)|TODO\b/i;

export function checkCapture(value) {
  for (const { value: field } of strings(value)) {
    const normalized = field.normalize('NFKC');
    if (sensitive.test(normalized) || transient.test(normalized)) {
      fail('UNSAFE_CAPTURE', 'Remove temporary details and secrets before recording knowledge.', 1);
    }
  }
}

function mergeSources(item, sources) {
  if (!Array.isArray(sources) || !sources.length || sources.some(s => !nonempty(s?.ref))) {
    invalid('Provide at least one source with a reference.');
  }
  const key = source => JSON.stringify(ordered(source));
  const seen = new Set((item.sources ?? []).map(key));
  for (const source of sources) {
    if (!seen.has(key(source))) (item.sources ??= []).push(structuredClone(source));
    seen.add(key(source));
  }
}

export function learn(design, op) {
  const { id, title, parent, when, cause, action, verify, origin = 'ai', sources } = op;
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(id) || !['user', 'ai', 'doc', 'code'].includes(origin)) {
    invalid('Invalid lesson id or origin.');
  }
  if (![id, title, parent, when, cause, action, verify].every(nonempty)) invalid('Incomplete lesson.');
  const same = item => lessonOf(item) && item.parent === parent &&
    normalize(item.body.when) === normalize(when) && normalize(item.body.constraint) === normalize(action);
  const existing = design.objects.find(item => item.id === id) ?? design.objects.find(item =>
    item.status !== 'retired' && same(item) && normalize(item.body.rationale) === normalize(cause)
      && normalize(lessonOf(item).text) === normalize(verify));
  if (existing) {
    if (!same(existing) || normalize(existing.body.rationale) !== normalize(cause) ||
        normalize(lessonOf(existing).text) !== normalize(verify) || existing.status === 'retired') {
      invalid('Lesson differs or has retired. Propose a replacement under a new id.');
    }
    mergeSources(existing, sources);
    return existing.id;
  }
  const item = { id, parent, type: 'rule', title, summary: title, origin, status: 'proposed',
    body: { when, rationale: cause, constraint: action }, notes: [{ type: 'text', title: lessonTitle, text: verify }] };
  mergeSources(item, sources);
  design.objects.push(item);
  return id;
}

export function review(item, { state, reason }) {
  if (!['current', 'pending', 'stale'].includes(state) || !nonempty(reason)) invalid('Expected review state and reason.');
  item.notes = (item.notes ?? []).filter(note => !Object.values(reviewTitles).includes(note.title));
  if (state !== 'current') item.notes.push({ type: 'callout', tone: 'warn', title: reviewTitles[state], text: reason });
}

export function confirmLesson(item, source) {
  if (!lessonOf(item) || item.status !== 'proposed' || source?.kind !== 'conversation') {
    invalid('Confirm a proposed lesson with the user’s conversation reference.');
  }
  mergeSources(item, [source]);
  item.status = 'accepted';
}

export function supersede(design, item, id) {
  const prior = design.objects.find(row => row.id === id);
  if (!prior || prior === item || prior.type !== item.type || prior.status !== 'accepted' ||
      item.status !== 'accepted' || (item.type === 'decision' && item.body.chosen == null)) {
    invalid('Expected two distinct accepted objects of the same type and a resolved replacement.');
  }
  prior.status = 'retired';
  design.relations.push({ from: item.id, type: 'relates', label: '取代', to: id });
}

export function validateKnowledge(design, objects, issue) {
  for (const item of design.objects) {
    const lesson = lessonOf(item);
    if (lesson && (![item.body.when, item.body.rationale, item.body.constraint, lesson.text].every(nonempty)
        || !item.sources?.length || (item.status === 'accepted' && !item.sources.some(s => s.kind === 'conversation')))) {
      issue('LESSON_INVALID', item.id, '/notes', 'Incomplete lesson or missing user confirmation.');
    }
  }
  const next = new Map();
  for (const { from, to, type, label } of design.relations) {
    if (type !== 'relates' || !['取代', '冲突'].includes(label)) continue;
    if (from === to || !objects.has(from) || !objects.has(to)) {
      issue('KNOWLEDGE_ENDPOINT', from, '/relations', 'Knowledge links require distinct objects.');
    } else if (label === '取代') {
      if (objects.get(to).status !== 'retired' || next.has(to) || objects.get(from).status === 'proposed' ||
          objects.get(to).type !== objects.get(from).type) {
        issue('REPLACEMENT_INVALID', from, '/relations', 'Use supersede to retire the previous object.');
      }
      next.set(to, from);
    }
  }
  const visited = new Set();
  for (const start of next.keys()) {
    const chain = new Set();
    for (let id = start; next.has(id) && !visited.has(id); id = next.get(id)) {
      if (chain.has(id)) {
        issue('REPLACEMENT_CYCLE', id, '/relations', 'Replacement chain has a cycle.');
        break;
      }
      chain.add(id);
    }
    for (const id of chain) visited.add(id);
  }
}
