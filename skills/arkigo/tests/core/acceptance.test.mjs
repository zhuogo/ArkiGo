import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { item, shop, workspace } from './helpers.mjs';

const id = 'stock-acceptance';
const update = (id, set) => ({ op: 'update', id, set });
const verify = (status, evidence = []) => ({ op: 'verify', id, status, note: '实测 149', evidence });
const result = area => area.json(['query', '--field', id, '/verification']).items[0].value;
const strict = (area, under) => area.json(['check', '--strict', '--under', under], { code: 1 }).warnings;

test('a previous pass cannot satisfy a higher threshold, including in previews, history and Markdown', t => {
  const area = workspace(t);
  area.save();
  const threshold = value => update(id, { 'body.then': ['成功数至少 ' + value] });
  const run = threshold => verify(149 >= threshold ? 'passed' : 'failed');
  area.change([threshold(100), run(100)]);
  const first = result(area);
  assert.equal(first.status, 'passed');
  area.change([update(id, { title: '批量操作', order: 100, summary: '调整说明', 'body.then': [' 成功数至少 100 '] })]);
  assert.deepEqual(result(area), first);
  const preview = area.change([threshold(150)], {}, ['--dry-run']);
  assert.equal(preview.warnings[0].code, 'VERIFICATION_STALE');
  assert.deepEqual(result(area), first);
  const change = area.change([threshold(150)]);
  assert.equal(change.rev, preview.rev);
  assert.deepEqual(result(area), { ...first, status: 'stale' });
  assert.deepEqual(area.json(['history', '--show', change.rev]).changes[0].before.verification, first);
  assert.equal(strict(area, id)[0].code, 'VERIFICATION_STALE');
  for (const args of [['context', 'checkout'], ['context', id], ['export', 'md', '--under', 'stock-limit']]) {
    const text = area.run(args).stdout;
    assert.match(text, /150.*待复验.*实测 149.*"status": "stale"/s);
    assert.doesNotMatch(text, /"status": "passed"/);
  }
  const check = area.json(['verify', '--under', id], { code: 1 });
  assert.deepEqual(check.evidence, [{ id, of: 'acceptance', state: 'stale' }]);
  area.change([run(150)]);
  assert.equal(result(area).status, 'failed');
  assert.equal(area.json(['check', '--strict', '--under', id]).total, 0);
  assert.equal(area.change([verify('stale')], { code: 1 }).code, 'OP_INVALID');
});

test('case and linked rule changes respect operation order and do not revive obsolete results', t => {
  const area = workspace(t);
  area.save();
  for (const op of [
    update(id, { 'body.given': ['余量 1'] }), update(id, { 'body.when': '两人同时下单' }),
    update('stock-limit', { 'body.constraint': '每批至少 150 件' }),
    update('stock-limit', { 'body.exceptions': ['退货'] }),
    { op: 'link', relation: { from: id, type: 'verifies', to: 'pickup' } },
  ]) {
    const change = area.change([verify('passed'), op]);
    assert.ok(change.changed.includes(id));
    assert.equal(result(area).status, 'stale');
  }
  area.change([update(id, { 'body.given': [] }), verify('failed')]);
  assert.equal(result(area).status, 'failed');
  area.change([update(id, { 'body.when': '再次提交' })]);
  assert.equal(result(area).status, 'stale');
  area.change([update(id, { 'body.when': '两人同时下单' })]);
  assert.equal(result(area).status, 'stale');
});

test('legacy parent links work without rewriting, explicit cross-module and step links are scoped once', t => {
  const area = workspace(t);
  const design = shop();
  design.relations = design.relations.filter(row => row.from !== id);
  area.save(design);
  const original = readFileSync(join(area.objects, id + '.json'));
  const relations = () => area.json(['query', '--id', id]).items.filter(row => row.role === 'relation');
  assert.deepEqual(relations().map(row => row.value), [{ from: id, to: 'checkout', type: 'verifies', inferred: true }]);
  assert.match(area.run(['context', 'checkout']).stdout, /## 相关验收.*不创建订单/s);
  assert.deepEqual(readFileSync(join(area.objects, id + '.json')), original);
  area.change([verify('passed'), { op: 'link', relation: { from: id, to: 'checkout', type: 'verifies' } }]);
  assert.equal(result(area).status, 'passed');
  assert.equal(relations().length, 1);
  area.change([{ op: 'move', id, parent: 'shop' },
    ...['place-order#inspect', 'stock-limit'].map(to => ({ op: 'link', relation: { from: id, to, type: 'verifies' } }))]);
  for (const under of ['place-order', 'stock-limit', 'checkout', id]) {
    assert.ok(strict(area, under).some(row => row.id === id && row.code === 'VERIFICATION_STALE'));
    const matches = area.json(['query', '--type', 'acceptance', '--under', under]).items;
    assert.equal(matches.filter(row => row.id === id).length, 1);
    const rows = area.json(['verify', '--under', under], { code: 1 }).evidence;
    assert.equal(rows.filter(row => row.id === id).length, 1);
    assert.equal(area.run(['context', under]).stdout.split('<a id="' + id + '">').length, 2);
  }
});

test('ambiguous and orphaned acceptances request a target, explicit links prevail', t => {
  const area = workspace(t);
  const design = shop();
  design.relations = design.relations.filter(row => row.from !== id);
  item(design, id).parent = 'shop';
  const other = 'pickup.check';
  design.objects.push({ ...item(design, id), id: other, parent: 'checkout' });
  area.save(design);
  for (const check of [id, other]) {
    assert.equal(strict(area, check)[0].code, 'ACCEPTANCE_UNLINKED');
    area.change([{ op: 'link', relation: { from: check, to: 'pickup', type: 'verifies' } }]);
    assert.equal(area.json(['check', '--strict', '--under', check]).total, 0);
  }
});

test('only verification file references are checked, even when selected via another object', t => {
  const area = workspace(t);
  area.save();
  const path = 'test.log';
  const evidence = [{ kind: 'file', ref: path, symbol: 'case1' }, { kind: 'doc', ref: 'manual.md' },
    { kind: 'url', ref: 'https://example.org/report' }, { kind: 'conversation', ref: '用户确认' }];
  const change = area.change([verify('passed', evidence)]);
  assert.equal(change.warnings[0].code, 'VERIFICATION_EVIDENCE_MISSING');
  for (const under of [id, 'stock-limit', 'checkout']) {
    assert.ok(strict(area, under).some(row => row.id === id && row.message.includes('test.log#case1')));
    const rows = area.json(['verify', '--under', under], { code: 1 }).evidence;
    assert.deepEqual(rows.filter(row => row.of === 'verification'),
      [{ id, of: 'verification', path, symbol: 'case1', state: 'missing' }]);
  }
  area.put(path, 'done');
  assert.equal(area.json(['check', '--strict', '--under', id]).total, 0);
  assert.equal(area.json(['verify', '--under', id]).evidence[0].state, 'ok');
  rmSync(join(area.root, path));
  assert.match(area.run(['context', id]).stdout, /验收证据.*缺失/);
  assert.equal(result(area).status, 'passed');
  assert.equal(area.change([verify('passed', [{ kind: 'file', ref: '../escape' }])], { code: 1 })
    .errors[0].code, 'EVIDENCE_PATH_INVALID');
});
