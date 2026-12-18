import { referenceIndex } from '../../assets/references.mjs';
import { ownerId, descendants, ancestry } from '../lib/design.mjs';
import { evidenceFor } from '../lib/evidence.mjs';
import { getObject, readModel } from '../lib/read-model.mjs';
import { projectPath } from '../lib/paths.mjs';
import { assetFolder, objectMarkdown, prose } from '../lib/markdown.mjs';
import { escapeArg, fieldCommand, fitContext } from '../lib/context-budget.mjs';

import { knowledgeFor } from '../lib/knowledge.mjs';
import { knowledgeLabels } from '../../assets/knowledge.mjs';
import { fail } from '../lib/errors.mjs';
import { taskContext } from '../lib/task-context.mjs';

export const flags = { task: 1, under: 1 };
export const alternative = 'task';
export const positionals = [0, 1];
export const budget = 24000;

const brief = item => '- **' + prose(item.title) + '** (`' + item.id + '`)';
const summarized = item => brief(item) + (item.summary ? ' · ' + prose(item.summary) : '');

export default function context(options, [id]) {
  if ((id === undefined) === (options.task === undefined) || (id && options.under !== undefined)) {
    fail('INVALID_ARGUMENT', 'Provide an id or --task with optional --under.');
  }
  const model = readModel(options);
  const { locations, design, index, acceptance, rev } = model;
  const states = knowledgeFor(model);
  if (id === undefined) return taskContext(options, model, states, options['max-bytes'] ?? budget);
  const inactive = item => states.get(item.id).state !== 'current';
  const caution = item => {
    const info = states.get(item.id);
    return item.id + ' · ' + knowledgeLabels[info.state] + '，不作执行依据。' +
      (info.replacedBy ? '请查 ' + info.replacedBy : '') + (info.conflicts ? '冲突对象 ' + info.conflicts.slice(0, 6).join('、') : '');
  };
  const item = getObject(index, id);
  if (inactive(item) && states.get(id).state !== 'open') {
    return '# 开工材料 · ' + rev + '\n' + caution(item) + '\n查阅原文 query --id ' + id + '\n';
  }
  const dir = projectPath(locations.root, locations.dir);
  const folder = assetFolder(locations.root, locations.assets);
  const target = descendants(index, id);
  const prelude = title => [
    '# 开工材料：' + title, '',
    '这是设计里「' + title + '」（`' + id + '`）及其相关内容，取自设计版本 `' + rev + '`。' +
      '仅采用有效规则和验收；标为未决的问题由用户决定，不要自行选择；这里没有列出的内容见末尾的省略清单。' +
      '写完代码后用 `change` 回写实现情况和验收结果。',
  ].join('\n');
  const query = 'arkigo query --id ' + id;
  const sections = [
    ['目标对象', fieldCommand(id, '')], ['树中位置、项目目标与范围', 'arkigo query --id ' + index.system.id],
    ['直接下级', 'arkigo query --under ' + id], ['相关规则', 'arkigo query --type rule'],
    ['相关验收', 'arkigo query --type acceptance'], ['数据与接口', query], ['双向依赖', query],
    ['未决问题', 'arkigo query --type decision'], ['实现情况与依据', query], ['省略清单', query],
  ];
  const row = (item, text, short = text) => ({ id: item.id, text, short });
  const full = item => inactive(item) && states.get(item.id).state !== 'open'
    ? caution(item) : objectMarkdown(item, { folder });
  const describe = item => inactive(item) ? caution(item) : summarized(item);
  const parts = Array.from({ length: sections.length }, () => []);
  parts[1].push(row(item, ancestry(index, id).map(node => prose(node.title) + ' (`' + node.id + '`)').join(' → ')));
  const overview = {};
  for (const key of ['goals', 'scopeIn', 'scopeOut']) {
    if (index.system.body[key]) overview[key] = index.system.body[key];
  }
  if (Object.keys(overview).length) {
    const { notes, ...system } = index.system;
    parts[1].push(row(system, full({ ...system, body: overview })));
  }
  parts[2] = (index.children.get(id) ?? []).map(child => row(child, describe(child), inactive(child) ? caution(child) : brief(child)));
  const seen = new Set();
  const add = (section, endpoint) => {
    const other = index.objects.get(ownerId(endpoint));
    const key = section + ':' + other.id;
    if (seen.has(key)) return;
    seen.add(key);
    if (inactive(other) && states.get(other.id).state !== 'open') {
      parts[section].push(row(other, caution(other)));
      return;
    }
    const text = section === 6 ? summarized(other) : full(other);
    parts[section].push(row(other, text, section === 6 ? brief(other) : section === 5 ? summarized(other) : text));
  };
  const parents = new Set(ancestry(index, id).map(node => node.id));
  for (const other of design.objects) {
    if (other.id !== id && ['decision', 'rule'].includes(other.type) &&
        (target.has(other.parent) || parents.has(other.parent))) add(other.type === 'decision' && states.get(other.id).state === 'open' ? 7 : 3, other.id);
  }
  for (const relation of design.relations) {
    const { from, to, type } = relation;
    const a = ownerId(from), b = ownerId(to);
    if (type === 'governed_by' && target.has(a)) add(3, to);
    if (['reads', 'writes', 'calls'].includes(type) && a === id) {
      if (['entity', 'interface'].includes(index.objects.get(b).type)) add(5, to);
    }
    if (type === 'calls' && b === id && item.type === 'interface') add(5, to);
    if (type === 'depends_on' && a === id && b !== id) add(6, to);
    if (type === 'depends_on' && b === id && a !== id) add(6, from);
    if (type === 'blocks' && target.has(b)) add(states.get(a).state === 'open' ? 7 : 3, from);
  }
  const references = referenceIndex(design);
  for (const direction of [references.incoming, references.outgoing]) {
    for (const ref of direction.get(id) ?? []) {
      if (ownerId(ref) === id) continue;
      const type = index.objects.get(ownerId(ref)).type;
      add(['entity', 'interface'].includes(type) ? 5 : 6, ref);
    }
  }
  for (const check of acceptance.related(target)) if (check !== id) add(4, check);
  for (const child of index.children.get(id) ?? []) if (child.type === 'interface') add(5, child.id);
  const relevant = new Set([id, ...parts.flat().map(row => row.id)]);
  const cache = new Map();
  for (const id of relevant) {
    const target = index.objects.get(id);
    if (inactive(target) && states.get(target.id).state !== 'open') continue;
    const evidence = evidenceFor(target, locations.root, cache);
    if (!target.implementation && !evidence.length && id !== item.id) continue;
    const state = target.type === 'acceptance' ? target.verification?.status ?? '未验证'
      : target.implementation?.status ?? '未核对';
    const lines = [brief(target) + ' · ' + state];
    if (target.implementation?.note) lines.push('  - ' + prose(target.implementation.note));
    for (const entry of evidence) {
      const status = { missing: '缺失，需复查', changed: '内容已变，需复查', unrecorded: '未记录哈希', ok: '正常' };
      const label = entry.of === 'verification' ? '验收证据 · ' : '';
      const symbol = entry.symbol ? ' · ' + prose(entry.symbol) : '';
      lines.push('  - ' + label + prose(entry.path) + symbol + ' · ' + status[entry.state]);
    }
    parts[8].push(row(target, lines.join('\n')));
  }
  const flags = dir === 'docs/arkigo' ? '' : ' --dir ' + escapeArg(dir);
  for (const section of sections) section[1] += flags;
  return fitContext(prelude(item.title), parts, structuredClone(item), options['max-bytes'] ?? budget, {
    id, sections, renderTarget: full, flags, minimalHeader: prelude([...item.title].slice(0, 35).join('') + '…'),
  });
}
