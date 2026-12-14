/** Acceptance tests for the distributable offline file. No server or network. */
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import axe from 'axe-core';
import { members } from './members.mjs';

const browser = await chromium.launch({
  executablePath: process.env.KEEPCSV_CHROMIUM || undefined,
});
const temp = await mkdtemp(join(tmpdir(), 'keepcsv-ui-'));
const errors = [];
const requests = [];
async function open(locale, width, height) {
  const page = await browser.newPage({
    locale,
    viewport: { width, height },
    offline: true,
    acceptDownloads: true,
  });
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text());
  });
  page.on('request', (request) => {
    if (/^https?:/i.test(request.url())) requests.push(request.url());
  });
  // The test loads the release HTML as a document fixture. No file:// permission is needed.
  await page.setContent(await readFile(new URL('../index.html', import.meta.url), 'utf8'));
  await page.waitForSelector('#result:not([hidden]), #problem:not([hidden])');
  assert.ok(
    await page.isVisible('#result'),
    JSON.stringify({ errors, alert: await page.textContent('#message') }),
  );
  return page;
}
async function a11y(page) {
  await page.evaluate(axe.source);
  const failures = await page.evaluate(async () => {
    const audit = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
    return audit.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]);
  });
  assert.deepEqual(failures, []);
}
async function widthCheck(page) {
  const metrics = await page.evaluate(() => ({
    body: document.documentElement.scrollWidth,
    view: document.documentElement.clientWidth,
    clipped: [...document.querySelectorAll('button,h1,h2,.btn')]
      .filter((n) => n.offsetWidth && n.scrollWidth > n.clientWidth + 1)
      .map((n) => n.textContent),
  }));
  assert.ok(metrics.body <= metrics.view, JSON.stringify(metrics));
  assert.deepEqual(metrics.clipped, []);
}
async function sampleShot(page, name) {
  if (process.env.KEEPCSV_SHOTS)
    await page.screenshot({ path: join(process.env.KEEPCSV_SHOTS, name + '.png'), fullPage: true });
}
async function download(page, selector, filename) {
  const pending = page.waitForEvent('download');
  await page.click(selector);
  const item = await pending;
  assert.equal(item.suggestedFilename(), filename);
  const path = join(temp, filename);
  await item.saveAs(path);
  return readFile(path);
}
async function load(page, name, buffer) {
  await page.setInputFiles('#file', { name, mimeType: 'text/csv', buffer: Buffer.from(buffer) });
  await page.waitForSelector('#result:not([hidden]),#problem:not([hidden])');
}
try {
  const page = await open('en-US', 1440, 900);
  await widthCheck(page);
  assert.match(await page.textContent('#dimensions'), /5 rows × 5 columns/);
  assert.equal(await page.textContent('#value'), '000284');
  await sampleShot(page, 'desktop');
  await a11y(page);
  const sample = await download(page, '#download', 'orders.xlsx');
  assert.match(members(sample).get('xl/worksheets/sheet1.xml'), />000284<\/t>/);
  const csv = await download(page, '#sample-download', 'orders.csv');
  assert.match(csv.toString(), /782945160203847261/);
  await page.focus('#scroll');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.textContent('#value'), '782945160203847261');
  await page.click('#details');
  assert.match(await page.textContent('#breakdown'), /A2/);
  await page.keyboard.press('Escape');
  await page.click('#zh');
  await page.waitForSelector('#grid td');
  assert.equal(await page.getAttribute('html', 'lang'), 'zh-CN');
  await sampleShot(page, 'desktop-zh');
  await a11y(page);
  await page.click('#paste');
  await page.fill(
    '#text-input',
    '姓名\t订单号\t备注\n甲\t000086\t=1+1\n乙\t123456789012345678\t<img src=x>',
  );
  await page.click('#apply');
  await page.waitForSelector('#result:not([hidden])');
  assert.equal(await page.inputValue('#delimiter'), 'auto');
  assert.match(await page.textContent('#dimensions'), /3 行 × 3 列/);
  assert.equal(await page.locator('#grid img').count(), 0);
  assert.match(await page.textContent('#grid'), /<img src=x>/);
  assert.equal(await page.textContent('#filename'), 'pasted.csv');
  const file = await download(page, '#download', 'pasted.xlsx');

  const worksheet = members(file).get('xl/worksheets/sheet1.xml');
  for (const literal of [
    '>000086</t>',
    '>123456789012345678</t>',
    '>=1+1</t>',
    '&lt;img src=x&gt;',
  ])
    assert.ok(worksheet.includes(literal));
  assert.doesNotMatch(worksheet, /<f[ >]/);
  await page.click('#paste');
  assert.match(await page.inputValue('#text-input'), /000086/);
  await page.keyboard.press('Escape');
  await page.uncheck('#header');
  await page.waitForSelector('#grid td');
  assert.equal(await page.locator('#grid .header-row').count(), 0);
  await page.click('#en');
  assert.match(await page.textContent('#grid'), /000086/);
  await load(page, 'unclosed.csv', 'a,b\n1,"unclosed');
  assert.ok(await page.isHidden('#download'));
  assert.equal(await page.getAttribute('#download', 'href'), null);
  assert.match(await page.textContent('#message'), /B2/);
  await load(page, 'single.csv', '007');
  assert.equal(await page.textContent('#dimensions'), '1 row × 1 column');
  assert.match(await page.textContent('#hint-count'), /^1 value may/);
  await load(page, 'empty.csv', '');
  assert.match(await page.textContent('#message'), /No records/);
  await load(page, 'orders.xlsx', 'PK');
  assert.match(await page.textContent('#message'), /plain-text/);
  await load(page, 'gb.csv', [0xd6, 0xd0, 44, 48, 49]);
  assert.match(await page.textContent('#message'), /GB18030/);
  await page.selectOption('#encoding', 'gb18030');
  await page.waitForSelector('#grid td');
  assert.match(await page.textContent('#grid'), /中/);
  await load(page, 'uneven.csv', 'a,b\n1\n');
  assert.match(await page.textContent('#notice'), /Row 2/);
  await load(page, 'wide.csv', ('0123,'.repeat(26) + 'OK\n').repeat(101));
  assert.equal(await page.locator('#grid tbody tr').count(), 100);
  assert.equal(await page.locator('#grid tbody td').count(), 2400);
  assert.match(await page.textContent('#dimensions'), /101 rows × 27 columns/);
  assert.ok(await page.isVisible('#limited'));
  const wide = await download(page, '#download', 'wide.xlsx');
  assert.match(members(wide).get('xl/worksheets/sheet1.xml'), /r="AA101"[^>]*><is><t[^>]*>OK<\/t>/);
  await page.selectOption('#delimiter', 'tab');
  await page.waitForSelector('#grid td');
  assert.match(await page.textContent('#dimensions'), /101 rows × 1 column/);
  await page.evaluate(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(['code|value\n070|17'], 'dragged.csv'));
    document.dispatchEvent(new DragEvent('drop', { dataTransfer }));
  });
  await page.waitForSelector('#grid td');
  assert.equal(await page.textContent('#filename'), 'dragged.csv');
  assert.equal(await page.textContent('#value'), '070');
  await page.click('#reset');
  await page.waitForSelector('#grid td');
  assert.equal(await page.textContent('#filename'), '');
  assert.equal(await page.isChecked('#header'), true);
  await page.click('#paste');
  assert.equal(await page.inputValue('#text-input'), '');
  await page.keyboard.press('Escape');
  await page.click('#help');
  assert.equal(await page.isVisible('#help-dialog'), true);
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([new Uint8Array(32 * 1024 * 1024 + 1)], 'large.csv'));
    document.dispatchEvent(new DragEvent('drop', { dataTransfer }));
  });
  assert.match(await page.textContent('#message'), /32 MiB/);
  await page.close();

  for (const w of [320, 390, 600, 680, 800, 900, 1080, 1200]) {
    const phone = await open('zh-CN', w, 844);
    await widthCheck(phone);
    if (w === 390) await sampleShot(phone, 'mobile-zh');
    await phone.click('#en');
    await phone.waitForSelector('#grid td');
    await widthCheck(phone);
    if (w === 390) await sampleShot(phone, 'mobile');
    await load(phone, 'x'.repeat(172) + '.csv', 'SKU,Name\n001,Item');
    await widthCheck(phone);
    await phone.close();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  console.log(
    'Offline browser checks passed. Both languages, 9 widths, input, recovery, XLSX downloads, no network requests.',
  );
} finally {
  await browser.close();
  await rm(temp, { force: true, recursive: true });
  if (errors.length) console.error(errors.slice(0, 4));
}
