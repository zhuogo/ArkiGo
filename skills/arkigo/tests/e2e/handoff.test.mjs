import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { cli } from '../core/helpers.mjs';
import { add, openPage, project } from './helpers.mjs';

test('fresh Git checkouts take a one-sentence task through executable acceptance and offline review', async t => {
  const area = await project(t);
  const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=Tester', '-c', 'user.email=test@example.org',
    '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });
  function save(root) {
    git(root, 'add', '.');
    git(root, 'commit', '-qm', 'Record design and evidence');
  }
  const run = (cwd, args, input) => execFileSync(process.execPath, [cli, ...args],
    { cwd, input: JSON.stringify(input), encoding: 'utf8' });
  git(area.root, 'init', '-q');
  await area.run(['init', '--id', 'shop']);
  const source = { kind: 'conversation', ref: '店主确认已发货订单的风险限额' };
  const accepted = { origin: 'user', status: 'accepted', sources: [source] };
  const decision = (id, title) => [
    add(id, 'decision', '退款门槛', { question: '何时转人工？', options: [{ title }] }, 'refund',
      { origin: 'user', sources: [source] }),
    { op: 'decide', id, chosen: 0, by: '店主', rationale: '防止大额损失' },
  ];
  await area.change([
    add('refund', 'module', '退款审核', { responsibilities: ['判定是否转人工'] }, 'shop', accepted),
    ...decision('previous', '满 500 元转人工'), ...decision('threshold', '超过 200 元转人工'),
    { op: 'supersede', id: 'threshold', previous: 'previous' },
    add('boundary', 'acceptance', '退款边界', { when: '提交已发货订单退款', then: ['200 元自动，201 元转人工'] },
      'refund', accepted),
    { op: 'learn', id: 'edge', title: '阈值测试', parent: 'refund', when: '退款限额变化', cause: '容易混淆等号',
      action: '覆盖相邻金额', verify: '分别执行限额与超额用例', sources: [source] },
  ]);
  await area.change([{ op: 'confirm-lesson', id: 'edge', source }]);
  save(area.root);
  const dev = join(area.temp, 'dev'), reader = join(area.temp, 'reader');
  git(area.temp, 'clone', '-q', area.root, dev);
  assert.match(readFileSync(join(dev, 'AGENTS.md'), 'utf8'), /context --task/);
  const task = ['context', '--task', '为已发货订单实现退款审核'];
  const brief = run(dev, task);
  for (const term of ['超过 200 元转人工', '防止大额损失', '覆盖相邻金额', '店主确认', '201 元转人工']) {
    assert.ok(brief.includes(term), brief);
  }
  assert.doesNotMatch(brief, /500 元/);
  writeFileSync(join(dev, 'review.mjs'), 'export const manual = amount => amount > 200;\n');
  writeFileSync(join(dev, 'boundary.test.mjs'), [
    "import assert from 'node:assert/strict';", "import { manual } from './review.mjs';",
    'assert.equal(manual(200), false);', 'assert.equal(manual(201), true);',
    "console.log('200 auto, 201 manual');",
  ].join('\n'));
  const output = execFileSync(process.execPath, ['boundary.test.mjs'], { cwd: dev, encoding: 'utf8' });
  assert.equal(output.trim(), '200 auto, 201 manual');
  const written = JSON.parse(run(dev, ['change', '--reason', '实现并验证退款边界', '--ops', '-'], [
    { op: 'implement', id: 'refund', status: 'implemented', evidence: [{ path: 'review.mjs', symbol: 'manual' }] },
    { op: 'verify', id: 'boundary', status: 'passed', evidence: [{ kind: 'file', ref: 'boundary.test.mjs' }] },
  ]));
  save(dev);
  git(area.temp, 'clone', '-q', dev, reader);
  const received = run(reader, task);
  for (const term of [written.rev, 'passed', 'review.mjs', 'boundary.test.mjs']) assert.ok(received.includes(term), received);
  assert.equal(JSON.parse(run(reader, ['verify'])).ok, true);
  assert.equal(JSON.parse(run(reader, ['history', '--id', 'threshold'])).total, 1);
  assert.equal(JSON.parse(run(reader, ['render'])).rev, written.rev);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { page, navigate, errors, requests } = await openPage(t, browser, join(reader, 'docs/arkigo/index.html'), '#/map/previous');
  assert.match(await page.locator('#detail').innerText(), /被取代/);
  await navigate('#/map/edge');
  assert.match(await page.locator('#detail').innerText(), /经验 · 有效.*分别执行限额与超额用例/s);
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
});
