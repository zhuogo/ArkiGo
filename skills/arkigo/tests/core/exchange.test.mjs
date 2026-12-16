import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalizeDesign, revision } from '../../scripts/lib/design.mjs';
import { item, shop, workspace } from './helpers.mjs';

const send = (area, value, args = [], code = 0) => area.json(['import', '--input', '-', '--no-rules', ...args],
  { input: JSON.stringify(value), code });
const get = area => area.json(['export', 'json']);
const update = (id, title) => ({ op: 'update', id, set: { title } });
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const modified = path => statSync(path, { bigint: true }).mtimeNs;

test('migrate preserves the complete design, history, rules and assets, then retires the single file', t => {
  const area = workspace(t);
  const legacy = shop();
  item(legacy, 'cart').notes = [{ type: 'image', path: 'cart.png' }];
  item(legacy, 'cart').group = '';
  mkdirSync(area.assets, { recursive: true });
  mkdirSync(area.history);
  writeFileSync(join(area.assets, 'cart.png'), 'image');
  writeFileSync(join(area.history, 'keep'), 'previous');
  writeFileSync(area.legacy, JSON.stringify(legacy));
  const rules = join(area.root, 'AGENTS.md');
  writeFileSync(rules, 'before\n<!-- arkigo:start -->old<!-- arkigo:end -->\nafter');
  assert.equal(area.json(['query'], { code: 2 }).code, 'MIGRATION_REQUIRED');
  assert.equal(area.json(['migrate', '--dry-run']).required, true);
  assert.equal(existsSync(area.design), false);
  const result = area.json(['migrate']);
  assert.equal(result.migrated, true);
  assert.equal(result.rev, revision(legacy));
  assert.equal(result.page.ok, true);
  assert.equal(existsSync(area.legacy), false);
  assert.equal(readFileSync(join(area.history, 'keep'), 'utf8'), 'previous');
  assert.equal(readFileSync(join(area.assets, 'cart.png'), 'utf8'), 'image');
  assert.match(readFileSync(rules, 'utf8'), /^before.*project\.json.*objects\/.*after$/s);
  assert.equal(read(join(area.objects, 'cart.json')).object.group, '');
  assert.equal(readdirSync(area.objects).length, legacy.objects.length);
  assert.deepEqual(get(area).design, normalizeDesign(legacy));
  assert.equal(area.json(['migrate']).migrated, false);
  assert.deepEqual(readdirSync(area.history), ['keep']);
  const row = read(join(area.objects, 'place-order.json'));
  assert.ok(row.relations.some(edge => edge.from.startsWith('place-order#')));
  row.relations.push({ from: 'cart', to: 'order', type: 'reads' });
  writeFileSync(join(area.objects, 'place-order.json'), JSON.stringify(row));
  assert.equal(area.json(['check'], { code: 1 }).code, 'INVALID_RECORD');
});

test('invalid migration and conflicting source trees preserve the old and unrelated bytes', t => {
  const area = workspace(t);
  mkdirSync(area.dir, { recursive: true });
  const design = shop();
  design.relations[0].to = 'missing';
  writeFileSync(area.legacy, JSON.stringify(design));
  assert.equal(area.json(['migrate'], { code: 1 }).errors[0].code, 'RELATION_ENDPOINT_NOT_FOUND');
  assert.deepEqual(read(area.legacy), design);
  assert.equal(existsSync(area.design), false);
  mkdirSync(area.objects);
  writeFileSync(join(area.objects, 'existing.json'), 'mine');
  assert.equal(area.json(['migrate'], { code: 2 }).code, 'DESIGN_EXISTS');
  assert.equal(readFileSync(join(area.objects, 'existing.json'), 'utf8'), 'mine');
});

test('canonical packets round trip, reject corrupt versions and require explicit replacement', t => {
  const source = workspace(t), target = workspace(t);
  source.save();
  const exported = get(source);
  assert.deepEqual(source.json(['version']).formats, ['arkigo/2']);
  assert.deepEqual(Object.keys(exported).sort(), ['design', 'objectRevs', 'ok', 'rev']);
  assert.equal(exported.objectRevs.cart, source.json(['query', '--id', 'cart']).objectRev);
  assert.equal(send(target, exported, ['--dry-run']).rev, exported.rev);
  assert.equal(existsSync(target.dir), false);
  assert.equal(send(target, exported).rev, exported.rev);
  assert.deepEqual(get(target), exported);
  assert.equal(send(target, exported).history, null);
  assert.equal(existsSync(join(target.root, 'AGENTS.md')), false);
  target.put('packet.json', exported);
  assert.equal(target.json(['diff', 'packet.json']).total, 0);
  assert.equal(send(target, { ...exported.design, format: 'arkigo/8' }, [], 1).code, 'UNSUPPORTED_FORMAT');
  assert.equal(send(target, { ...exported, rev: '000000000000' }, [], 1).code, 'REV_MISMATCH');
  assert.equal(send(target, { ...exported, objectRevs: {} }, [], 1).code, 'REV_MISMATCH');
  const edited = { ...exported.design, title: '替换项目', id: 'new-shop' };
  assert.equal(send(target, edited, [], 3).code, 'BASE_REQUIRED');
  assert.equal(send(target, edited, ['--base', '000000000000'], 3).code, 'BASE_CONFLICT');
  assert.deepEqual(get(target), exported);
  const replaced = send(target, edited, ['--base', exported.rev]);
  assert.equal(get(target).design.id, edited.id);
  assert.equal(target.json(['history', '--show', replaced.rev]).changes[0].op, 'project');
});

test('independent edits leave other records untouched and stale per-object writes conflict', t => {
  const area = workspace(t);
  area.save();
  const initial = get(area);
  const cart = join(area.objects, 'cart.json');
  const untouched = [area.design, cart].map(modified);
  area.put('baseline.json', initial.objectRevs);
  const args = ['--object-base', 'baseline.json'];
  area.change([update('order', '订单模型')], {}, args);
  assert.deepEqual([area.design, cart].map(modified), untouched);
  area.change([update('cart', '下单前确认购物车')], {}, args);
  const before = get(area);
  const result = area.change([update('cart', '其他购物车'), update('shop', '商店')], { code: 3 }, args);
  assert.deepEqual(result.conflicts, ['cart']);
  assert.deepEqual(get(area), before);
  assert.equal(readdirSync(area.history).length, 2);
});

test('three-way merge handles disjoint edits, replay, outgoing edges, delete/edit and broken links', t => {
  const area = workspace(t);
  area.save();
  const original = get(area);
  area.put('base.json', original);
  const args = ['--ancestor', 'base.json'];
  area.change([update('order', '订单模型')]);
  const remote = structuredClone(original.design);
  item(remote, 'cart').title = '购物车页面';
  const merged = send(area, remote, args);
  const current = get(area);
  assert.equal(item(current.design, 'order').title, '订单模型');
  assert.equal(item(current.design, 'cart').title, '购物车页面');
  assert.equal(send(area, remote, args).history, null);
  assert.equal(merged.rev, current.rev);
  remote.relations.push({ from: 'order', type: 'depends_on', to: 'cart' });
  assert.deepEqual(send(area, remote, args, 3).conflicts, ['order']);
  assert.deepEqual(get(area), current);

  const minimal = workspace(t);
  minimal.init();
  const spec = { id: 'spec', type: 'spec', parent: 'shop', title: '规格', status: 'accepted',
    summary: '', origin: 'user', body: {} };
  minimal.change([{ op: 'add', object: spec }]);
  const base = get(minimal);
  minimal.put('base.json', base);
  minimal.change([{ op: 'remove', id: 'spec' }]);
  const other = structuredClone(base.design);
  item(other, 'spec').title = '新规格';
  assert.deepEqual(send(minimal, other, args, 3).conflicts, ['spec']);
  const broken = structuredClone(base.design);
  item(broken, 'shop').body.goals = ['[[spec]]'];
  assert.equal(send(minimal, broken, args, 3).code, 'MERGE_INVALID');
  assert.equal(get(minimal).design.objects.length, 1);
});

test('spec body, implicit acceptance, reference paths, Markdown and stale results share one model', t => {
  const area = workspace(t);
  area.save();
  const spec = { id: 'policy', type: 'spec', parent: 'checkout', title: '结算规格', status: 'accepted',
    summary: '结算条件', origin: 'user', body: { goals: ['下单'], constraints: ['**[[order]]** 与 [[create-order]]'] } };
  const check = { ...spec, id: 'policy.test', parent: 'policy', type: 'acceptance', title: '允许结算',
    body: { when: '买家确认', then: ['提交成功'] } };
  area.change([{ op: 'add', object: spec }, { op: 'add', object: check },
    { op: 'verify', id: check.id, status: 'passed' }]);
  const links = area.json(['query', '--id', 'order']).items.filter(row => row.role === 'reference');
  assert.ok(links.some(row => row.value.from === 'policy' && row.value.path === '/body/constraints/0'));
  assert.match(area.run(['context', 'policy']).stdout, /允许结算.*创建订单接口/s);
  assert.match(area.run(['export', 'md']).stdout, /需求规格.*结算规格/s);
  const op = constraints => ({ op: 'update', id: 'policy', set: { 'body.constraints': constraints } });
  assert.equal(area.change([op(['**[[gone]]**'])], { code: 1 }).errors[0].code, 'REFERENCE_NOT_FOUND');
  area.change([op(['新条件'])]);
  assert.equal(item(get(area).design, check.id).verification.status, 'stale');
});
