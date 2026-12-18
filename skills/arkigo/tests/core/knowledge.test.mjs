import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { workspace } from './helpers.mjs';

const source = { kind: 'conversation', ref: '门店负责人确认扫码核销流程' };
const lesson = { op: 'learn', id: 'retry', title: '重复核销保护', parent: 'pickup', when: '网络重试',
  cause: '店员可能重复提交', action: '复用首次核销结果', verify: '并发提交两次只扣一次库存',
  sources: [{ kind: 'doc', ref: '门店验收记录' }] };

test('capture is incremental, cannot silently confirm or replace, and rejects unsafe entries atomically', t => {
  const area = workspace(t);
  area.save();
  const { rev } = area.change([lesson]);
  const duplicate = area.change([{ ...lesson, id: 'again', action: '  ' + lesson.action }]);
  assert.deepEqual(duplicate.learned, [{ requested: 'again', id: lesson.id }]);
  assert.equal(duplicate.rev, rev);
  assert.equal(duplicate.history, null);
  area.change([{ ...lesson, sources: [...lesson.sources, source] }]);
  const query = () => area.json(['query', '--id', 'retry']).items[0].value;
  assert.equal(query().sources.length, 2);
  assert.equal(query().status, 'proposed');
  assert.doesNotMatch(area.run(['context', '--task', '重复核销']).stdout, /复用首次/);
  for (const op of [{ op: 'accept', id: 'retry' }, { ...lesson, action: '覆盖' },
    { op: 'update', id: 'retry', set: { status: 'accepted' } }]) {
    assert.equal(area.change([op], { code: 1 }).code, 'OP_INVALID');
  }
  for (const cause of ['secret=sample-value', '临时目录', 'Bearer sample-value', '/tmp/xyz', '本地 localhost:8787']) {
    const rejected = area.change([{ op: 'retire', id: 'pickup' }, { ...lesson, cause }], { code: 1 });
    assert.equal(rejected.code, 'UNSAFE_CAPTURE');
    assert.ok(!JSON.stringify(rejected).includes(cause));
  }
  assert.equal(area.json(['query', '--id', 'pickup']).state, 'current');
  area.change([{ op: 'confirm-lesson', id: 'retry', source }]);
  assert.equal(area.json(['query', '--type', 'lesson', '--state', 'current', '--origin', 'ai']).total, 1);
  assert.match(area.run(['context', 'pickup']).stdout, /并发提交两次/);
});

test('conflicts, review flags, disappearing sources and supersession never instruct either context', t => {
  const area = workspace(t);
  area.save();
  const add = (id, title) => ({ op: 'add', object: { id, type: 'decision', title: '核销策略', parent: 'pickup',
    status: 'accepted', origin: 'user', summary: '', sources: [source],
    body: { question: '核销多少次？', options: [{ title }], chosen: 0, rationale: '用户明确要求' } } });
  area.change([add('a', '旧策略甲'), add('b', '新策略乙')]);
  const both = () => [['pickup'], ['--task', '核销策略']].map(args => area.run(['context', ...args]).stdout);
  for (const text of both()) {
    assert.match(text, /冲突/);
    assert.doesNotMatch(text, /旧策略甲|新策略乙/);
  }
  const change = area.change([{ op: 'supersede', id: 'b', previous: 'a' }]);
  for (const text of both()) {
    assert.match(text, /新策略乙/);
    assert.doesNotMatch(text, /旧策略甲/);
  }
  assert.equal(area.json(['query', '--id', 'a']).replacedBy, 'b');
  assert.equal(area.json(['history', '--id', 'a']).total, 2);
  const prior = area.json(['history', '--id', 'a', '--show', change.rev]);
  assert.equal(prior.changes.find(row => row.id === 'a').before.status, 'accepted');
  for (const state of ['pending', 'stale', 'current']) {
    area.change([{ op: 'review', id: 'b', state, reason: '核对门店制度' }]);
    assert.equal(area.json(['query', '--id', 'b']).state, state);
    for (const text of both()) assert.equal(text.includes('新策略乙'), state === 'current');
  }
  area.change([{ op: 'update', id: 'b', set: { sources: [{ kind: 'file', ref: 'missing.md' }] } }]);
  assert.equal(area.json(['query', '--id', 'b']).state, 'stale');
  for (const text of both()) assert.doesNotMatch(text, /新策略乙/);
  assert.match(area.run(['context', '--task', 'xyzzy']).stdout, /未找到/);
});

test('graph follows typed paths through cycles, steps and code evidence with scoped UTF-8 output', t => {
  const area = workspace(t);
  area.save();
  writeFileSync(join(area.root, 'pickup.js'), 'export const limit = 1;');
  const edge = (from, to) => ({ op: 'link', relation: { from, to, type: 'depends_on' } });
  area.change([edge('checkout', 'pickup'), edge('pickup', 'one-pickup'), edge('one-pickup', 'checkout'),
    { op: 'implement', id: 'one-pickup', status: 'implemented', evidence: [{ path: 'pickup.js' }] }]);
  const trace = (...args) => area.json(['query', '--trace', 'checkout', '--via', 'depends_on', ...args]).items;
  const rows = trace('--direction', 'out');
  assert.equal(new Set(rows.map(row => row.id)).size, rows.length);
  const rule = rows.find(row => row.id === 'one-pickup');
  assert.equal(rule.depth, 2);
  assert.equal(rule.evidence[0].state, 'ok');
  assert.equal(trace('--direction', 'in', '--depth', '1', '--type', 'rule')[0].id, 'one-pickup');
  const steps = area.json(['query', '--trace', 'place-order', '--via', 'calls', '--type', 'interface']);
  assert.ok(steps.items.some(x => x.path[0].from === 'place-order#place' && x.id === 'create-order'));
  const task = () => area.run(['context', '--task', '重复核销', '--under', 'pickup', '--max-bytes', '1024']).stdout;
  assert.ok(Buffer.byteLength(task()) <= 1024);
  assert.match(task(), /省略/);
  assert.doesNotMatch(task(), /原子校验库存/);
  assert.match(readFileSync(join(area.dir, 'index.html'), 'utf8').slice(0, 100), /doctype/);
});
