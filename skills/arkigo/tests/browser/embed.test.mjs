import assert from 'node:assert/strict';
import { test } from 'node:test';
import { join } from 'node:path';
import { writeFileSync, readFileSync } from 'node:fs';
import { workspace } from '../core/helpers.mjs';
import { add } from '../e2e/helpers.mjs';
import { engines } from './helpers.mjs';

for (const name of process.env.ARKIGO_BROWSERS?.split(',') ?? Object.keys(engines)) {
  test(name + ': sandboxed srcdoc navigates specs, evidence, decisions and backlinks without a server', async t => {
    const area = workspace(t);
    area.init('--no-rules');
    writeFileSync(join(area.assets, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
    area.change([
      add('sales', 'module', '销售'),
      ...Array.from({ length: 24 }, (_, i) => add('stock-' + i, 'entity', '库存条目 ' + i, {}, 'sales')),
      add('policy', 'spec', '预订规格', { description: '提交 **[[order|订单]]**', constraints: ['库存充足'] },
        'sales', { notes: [{ type: 'image', path: 'icon.svg' }] }),
      add('order', 'entity', '订单模型', { ownership: '销售' }, 'sales'),
      add('api', 'interface', '下单接口', { signature: 'POST /orders' }, 'sales'),
      add('choice', 'decision', '确认方式', { question: '是否立即确认？' }, 'sales'),
      add('policy.test', 'acceptance', '预订验收', { when: '确认预订', then: ['扣减库存'] }, 'policy'),
      { op: 'verify', id: 'policy.test', status: 'passed' },
      { op: 'link', relation: { from: 'policy', to: 'api', type: 'calls' } },
      { op: 'link', relation: { from: 'choice', to: 'policy', type: 'blocks' } },
    ]);
    area.json(['render', '--editor', 'cursor']);
    const before = readFileSync(area.page);
    const html = area.run(['render', '--embed']).stdout;
    assert.deepEqual(readFileSync(area.page), before);
    assert.ok(!html.includes(area.root));
    const browser = await engines[name].launch();
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (/^(https?|file):/.test(request.url())) errors.push(request.url()); });
    await page.setContent('<iframe width="1120" height="760" sandbox="allow-scripts"></iframe>');
    await page.locator('iframe').evaluate((frame, srcdoc) => { frame.srcdoc = srcdoc; }, html);
    const frame = page.frameLocator('iframe');
    const sales = frame.locator('.graph-card[data-id="sales"]');
    await sales.waitFor();
    // The call stays within sales. Acceptance and decision annotations never create root lines.
    assert.equal(await frame.locator('#world .graph-edge').count(), 0);
    await sales.dblclick();
    await frame.locator('.graph-edge[data-from="policy"][data-to="api"]').waitFor({ state: 'attached' });
    await frame.locator('#search-open').click();
    const input = frame.getByRole('searchbox');
    await input.fill('库存条目');
    assert.equal(await frame.locator('.search-result').count(), 24);
    const field = frame.locator('.search-field');
    const box = await field.boundingBox();
    assert.equal(await field.evaluate(el => getComputedStyle(el).outlineWidth), '2px');
    assert.equal(await input.evaluate(el => getComputedStyle(el).outlineStyle), 'none');
    assert.ok(await frame.locator('.search-scroll').evaluate(el => {
      el.scrollTop = el.scrollHeight;
      return el.scrollTop > 0;
    }));
    assert.deepEqual(await field.boundingBox(), box);
    await input.fill('不存在的条目');
    assert.ok(await frame.locator('.search-empty').isVisible());
    await input.fill('');
    await frame.locator('[data-mode="inventory"]').click();
    await frame.getByLabel('对象类型').selectOption('spec');
    await frame.getByRole('button', { name: '预订规格' }).click();
    const detail = frame.locator('#detail');
    assert.match(await detail.innerText(), /库存充足.*预订验收.*通过/s);
    const width = await detail.locator('img').evaluate(async img => { await img.decode(); return img.naturalWidth; });
    assert.equal(width, 10);
    await detail.locator('a.inline-reference').click();
    assert.equal(await frame.locator('#detail-title').innerText(), '订单模型');
    await detail.locator('[data-field="incoming"] a').click();
    assert.equal(await frame.locator('#detail-title').innerText(), '预订规格');
    await detail.locator('a[href="#/map/api"]').click();
    assert.match(await detail.innerText(), /POST \/orders/);
    await detail.locator('a[href="#/map/policy"]').click();
    await detail.locator('a[href="#/map/choice"]').click();
    assert.match(await detail.innerText(), /是否立即确认/);
    assert.deepEqual(errors, []);
  });
}
