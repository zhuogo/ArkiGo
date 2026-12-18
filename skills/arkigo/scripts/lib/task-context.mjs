import { knowledgeLabels, lessonOf } from '../../assets/knowledge.mjs';
import { ancestry, compare } from './design.mjs';
import { evidenceFor } from './evidence.mjs';
import { fail } from './errors.mjs';
import { strings } from './inline.mjs';
import { prose } from './markdown.mjs';
import { bytes } from './output.mjs';
import { scope } from './read-model.mjs';
import { trace } from './trace.mjs';

function terms(task) {
  const words = new Set();
  for (const word of task.normalize('NFKC').toLowerCase().match(/[\p{Script=Han}]+|[a-z0-9_.-]+/gu) ?? []) {
    if (/^[a-z0-9]/.test(word)) {
      if (!['the', 'and', 'for', 'to', 'add', 'fix', 'a'].includes(word)) words.add(word);
    } else {
      for (let i = 1; i < word.length; i++) {
        const pair = word.slice(i - 1, i + 1);
        if (!['实现', '修改', '增加', '新增', '支持', '优化', '修复', '需要', '一个', '功能'].includes(pair)) words.add(pair);
      }
    }
  }
  return [...words];
}

function score(item, words) {
  const title = (item.id + ' ' + item.title).normalize('NFKC').toLowerCase();
  const body = [...strings([item.summary, item.body, item.implementation?.evidence])].map(x => x.value)
    .join(' ').normalize('NFKC').toLowerCase();
  return words.reduce((n, word) => n + (title.includes(word) ? 5 : body.includes(word) ? 1 : 0), 0);
}

function describe(item) {
  const b = item.body;
  if (item.type === 'decision') {
    const chosen = b.options[b.chosen];
    return ['决定', [b.question, chosen.title, chosen.detail, '原因 ' + (b.rationale || '未记录'), b.decidedBy, b.decidedAt]];
  }
  if (item.type === 'rule') {
    const lesson = lessonOf(item);
    return [lesson ? '经验' : '规范', [b.when, b.constraint, ...(b.exceptions ?? []).map(x => '例外 ' + x),
      b.rationale && '原因 ' + b.rationale, lesson && '验证 ' + lesson.text]];
  }
  if (item.type === 'acceptance') return ['验收', [...(b.given ?? []), b.when, ...b.then,
    item.verification?.status ?? '未验证', item.verification?.note]];
  if (item.type === 'spec') return ['规格', [item.summary, b.description, ...b.constraints ?? []]];
  return ['依赖与目标', [item.summary, b.signature, ...b.responsibilities ?? []]];
}

export function taskContext(options, model, states, max) {
  const { index, design, rev, locations, acceptance } = model;
  if (!options.task.trim() || options.task.length > 4096) fail('INVALID_ARGUMENT', 'Expected a task of 1–4096 characters.');
  const allowed = scope(index, options.under, acceptance);
  const words = terms(options.task);
  const matches = design.objects.filter(item => !allowed || allowed.has(item.id))
    .map(item => ({ id: item.id, score: score(item, words) })).filter(x => x.score)
    .sort((a, b) => b.score - a.score || compare(a.id, b.id));
  const header = '# 任务开工材料 · ' + rev + '\n';
  if (!matches.length) return header + '未找到可靠匹配，请用 query --search 核对项目用词或调整 --under 范围。\n';
  const seeds = matches.filter(x => x.score >= matches[0].score / 2).slice(0, 6).map(x => x.id);
  const ancestors = new Set(seeds.flatMap(id => ancestry(index, id).map(item => item.id)));
  const rows = trace(model, seeds, {
    allow(row, id, edge) {
      const target = index.objects.get(id);
      const inherited = ['rule', 'decision'].includes(target.type) && ancestors.has(target.parent);
      if (allowed && !allowed.has(id) && !ancestors.has(id) && !inherited &&
          !['governed_by', 'blocks', 'supersedes', 'conflicts'].includes(edge.type)) return false;
      if (edge.type === 'parent') {
        if (edge.direction === 'out') return ancestors.has(id);
        return seeds.includes(row.id) || inherited ||
          (ancestors.has(row.id) && row.id !== index.system.id && target.type === 'acceptance');
      }
      if (row.id === index.system.id && !seeds.includes(row.id)) return false;
      if (row.path.length && !['governed_by', 'verifies', 'blocks', 'supersedes', 'conflicts'].includes(edge.type)) return false;
      if (row.path.length && edge.direction === 'in' && !['verifies', 'blocks', 'supersedes'].includes(edge.type)) return false;
      return true;
    },
  });
  const scores = new Map(matches.map(x => [x.id, x.score]));
  const cache = new Map(), entries = [], warnings = [];
  for (const { id, path } of rows) {
    const item = index.objects.get(id);
    const { state, replacedBy, conflicts } = states.get(id);
    if (state !== 'current') {
      warnings.push(id + ' ' + knowledgeLabels[state] + (replacedBy ? ' → ' + replacedBy : '') +
        (conflicts ? ' ↔ ' + conflicts.join(',') : ''));
      continue;
    }
    if (item.type === 'system' && !seeds.includes(id)) continue;
    const [label, values] = describe(item);
    const route = path.map(edge => (edge.direction === 'in' ? edge.to : edge.from) + ' ' + edge.type + (edge.when ? '(' + edge.when + ')' : '')).join(' → ');
    const sources = (item.sources ?? []).map(s => s.ref + (s.symbol ? ' ' + s.symbol : ''));
    const evidence = evidenceFor(item, locations.root, cache).filter(row => row.of !== 'source')
      .map(row => row.path + (row.symbol ? ' ' + row.symbol : '') + ' ' + row.state);
    const origin = { user: '用户', doc: '文档', code: '代码', ai: 'AI 推断' }[item.origin];
    const text = '- **' + label + '** ' + id + ' · ' + prose(item.title) + ' · 范围 ' + (item.parent ?? id) +
      ' · ' + prose(route || '任务命中') + '\n  ' + values.filter(Boolean).map(prose).join(' · ') +
      '\n  来源 ' + origin + ' · ' + [...sources, ...evidence].map(prose).join(' · ') +
      (!sources.length ? ' （出处未登记）' : '') + '\n';
    const priority = ({ decision: 30, rule: 24, acceptance: 20, spec: 10 })[item.type] ?? 0;
    entries.push({ id, text, rank: priority + (scores.get(id) ?? 0) - path.length * 4 });
  }
  entries.sort((a, b) => b.rank - a.rank || compare(a.id, b.id));
  const included = new Set(rows.map(row => row.id));
  const extra = matches.filter(x => !included.has(x.id));
  const matched = seeds.join('、');
  let output = header + '匹配 ' + (bytes(matched) > max / 5 ? seeds[0] + ' 等' : matched) + '。按项目用词推测范围，请核对' +
    (seeds.length > 1 ? '或用 --under 缩小范围' : '') + '。完成后用 change 回写。\n';
  warnings.sort((a, b) => Number(b.includes('冲突')) - Number(a.includes('冲突')));
  if (warnings.length) output += '待核对，不作指令（' + warnings.length + '）' +
    (bytes(warnings.join('、')) <= max / 4 ? warnings.join('、') : warnings[0].slice(0, 68) + '…') + '\n';
  const dropped = [];
  let used = bytes(output);
  for (const entry of entries) {
    if (used + bytes(entry.text) + 210 > max) dropped.push(entry.id);
    else {
      output += entry.text;
      used += bytes(entry.text);
    }
  }
  if (extra.length || dropped.length) output += '省略 ' + (extra.length + dropped.length) +
    ' 项，补读 query --id ' + (dropped[0] ?? extra[0].id) + ' 或提高 --max-bytes。\n';
  return output;
}
