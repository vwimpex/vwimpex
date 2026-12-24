// Browser test of the Bulk Upload flow in LOCAL mode (nothing goes to GitHub).
// Needs: `hugo server` on :1313, `npx decap-server` on :8081, python3 scripts/build_bulk_index.py run once, playwright.
//   node tests/e2e_bulk.mjs            (PLAYWRIGHT=/path/to/node_modules/playwright if it is not installed here; SHOTS=dir for screenshots)
// It writes TESTBRAND files into the working tree and removes them again at the end.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const BASE = process.env.BASE || 'http://localhost:1313';
const shots = process.env.SHOTS || null;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vwe2e-'));
const catFile = path.join(root, 'data/categories/special-bearings.yaml');
const catBefore = fs.readFileSync(catFile, 'utf8');
const productDir = path.join(root, 'content/product'), brandFile = path.join(root, 'content/brand/testbrand.md');
const testFiles = () => fs.readdirSync(productDir).filter((f) => f.startsWith('testbrand-'));
assert.equal(testFiles().length, 0, 'TESTBRAND files exist already');
assert.ok(!fs.existsSync(brandFile), 'content/brand/testbrand.md exists already');

const sheet = (name, fixed) => {
  const rows = ['BRAND,PART NO,CATEGORY,SUB CATEGORY,MRP,ID,OD,WIDTH,GST,Availability,MOQ,HSN,PDF Link,DISCOUNT 1'];
  for (let i = 1; i <= 10; i++) {
    const price = i === 7 && !fixed ? 'ten' : 100 * i;
    rows.push(`TESTBRAND,TBX-${100 + i},SPECIAL BEARINGS,TEST PULLEYS & BARS,${price},${10 + i},${30 + i},9,12,1,5,84821010,https://example.com/tbx-${100 + i}.pdf,7`);
  }
  const p = path.join(tmp, name);
  fs.writeFileSync(p, rows.join('\n') + '\n');
  return p;
};

const step = (s) => console.log('ok  ' + s);
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
page.setDefaultTimeout(150000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const trace = [], t0 = Date.now();   // printed when a step fails
const note = (s) => trace.push(`${((Date.now() - t0) / 1000).toFixed(1)}s ${s}`);
page.on('request', (r) => { if (r.url().includes(':8081')) note('-> ' + (r.postData() || '').slice(0, 90)); });
page.on('response', (r) => { if (r.url().includes(':8081')) note('<- ' + r.status() + ' ' + (r.request().postData() || '').slice(0, 60)); });
page.on('framenavigated', (f) => { if (f === page.mainFrame()) note('navigated ' + f.url()); });
const shot = async (n) => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };
const until = async (fn, what, ms = 240000) => {
  const end = Date.now() + ms;
  for (;;) { try { if (await fn()) return; } catch (e) {} if (Date.now() > end) throw new Error('timed out: ' + what); await new Promise((r) => setTimeout(r, 1000)); }
};

try {
  await page.goto(BASE + '/admin/dashboard.html');
  assert.equal(await page.locator('a[href="/admin/bulk/"]').count(), 2);
  await page.click('.vwd-actions a[href="/admin/bulk/"]');
  await page.locator('#s-upload').waitFor();
  assert.match(await page.textContent('#mode'), /Local mode/);
  await shot('1-upload'); step('dashboard links, local mode, upload screen');

  const fake = path.join(tmp, 'fake.xlsx');
  fs.writeFileSync(fake, '%PDF-1.7\nnot a workbook');
  await page.setInputFiles('#file', fake);
  await until(async () => (await page.textContent('#upload-msg')).includes('File refused'), 'refusal');
  step('a renamed PDF is refused');

  await page.setInputFiles('#file', sheet('test-bad.csv', false));
  await page.locator('#check[open]').waitFor();
  assert.match(await page.textContent('#check-sum'), /10 rows · 1 errors/);
  assert.match(await page.textContent('#check-body .vwb-ERROR'), /Row 8: MRP "ten" is not a number/);
  assert.ok(await page.locator('#b-continue').isDisabled());
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#b-report')]);
  assert.equal(dl.suggestedFilename(), 'test-bad-report.xlsx');
  await shot('2-check-error'); step('error shown with its row, Continue disabled, report downloads');

  await page.click('#check [data-restart]');
  await page.setInputFiles('#file', sheet('test-ok.csv', true));
  await page.locator('#check[open]').waitFor();
  assert.match(await page.textContent('#check-sum'), /10 rows · 0 errors/);
  assert.equal(await page.inputValue('#check-body select'), 'special-bearings');
  const popup = await page.locator('#check-body').innerText();
  assert.equal(popup.match(/Test Pulleys & Bars/g).length, 1, 'new sub-category must be listed once');
  assert.match(popup, /Width \(9\) has no unit - MM assumed/);
  await shot('2-check-ok');
  await page.click('#b-continue');
  assert.match(await page.textContent('#preview-sum'), /10 new · 0 update · 0 error/);
  assert.equal((await page.locator('#rows tr .vwb-size').first().innerText()).trim(), '11 × 31 × 9 mm');
  await page.locator('[data-one]').first().click();
  const frame = page.frameLocator('.vwb-frame');
  await frame.locator('h1.pd-title').waitFor();
  const parts = async (root) => {   // what a product page says, read the same way from the preview and from the built page
    const get = async (sel) => (await root.locator(sel).allTextContents()).map((t) => t.replace(/\s+/g, ' ').trim());
    return { h1: await get('h1.pd-title'), sub: await get('.pd-sub'), dims: await get('.pd-dims li'), price: (await get('.pd-price')).map((t) => t.replace(/ /g, '')),   // blocks: spaces between them do not show
      tiles: await get('.pd-tiles li'), specs: await get('.pd-cards dl > div') };
  };
  const previewed = await parts(frame);
  assert.deepEqual(previewed.h1, ['TESTBRAND TBX-101 Test Pulleys & Bars']);
  await shot('3-preview-one');
  await page.click('#b-close');
  await shot('3-preview'); step('fixed sheet: preview, one product preview');

  await page.click('#b-approve-all');
  await until(async () => !(await page.locator('#b-publish').isDisabled()), 'publish button');
  assert.match(await page.textContent('#facts'), /CMS products now0.*Safe limit2,000.*This sheet adds10.*Test Pulleys & Bars \(in Special Bearings\)/);
  await shot('5-publish');
  await page.click('#b-publish');
  await page.locator('#s-done:not([hidden]), #block:not([hidden])').first().waitFor({ timeout: 300000 });
  assert.match(await page.textContent('#done-sum'), /10 products published: 10 new, 0 updated · 1 new brand/);
  await shot('6-done'); step('published 10 products through decap-server');

  assert.equal(testFiles().length, 10);
  assert.ok(fs.existsSync(brandFile));
  assert.match(fs.readFileSync(catFile, 'utf8'), /- name: Test Pulleys & Bars\n  slug: test-pulleys-bars\n$/);

  const slug = 'testbrand-special-bearings-tbx-101';
  await until(async () => (await (await fetch(`${BASE}/product/${slug}/`)).text()).includes('TESTBRAND TBX-101 Test Pulleys &amp; Bars'), 'product page', 900000);
  await page.goto(`${BASE}/product/${slug}/`);
  assert.equal((await page.textContent('h1.pd-title')).trim(), 'TESTBRAND TBX-101 Test Pulleys & Bars');
  const main = await page.textContent('main');
  for (const t of ['incl. 12% GST', 'In stock', 'Minimum order', '84821010', 'Download datasheet']) assert.ok(main.includes(t), 'page lacks ' + t);
  assert.ok(!/discount/i.test(main), 'discount must not show');
  assert.deepEqual(await parts(page), previewed, 'the preview differs from the built product page');
  step('the preview matches the built page');
  await shot('7-product'); step('new product page: H1, GST %, availability, MOQ, datasheet; no discount');
  for (const [url, text] of [['/products/category/special-bearings/test-pulleys-bars/', 'TBX-110'], ['/brand/testbrand/', 'TESTBRAND']]) {
    await until(async () => (await (await fetch(BASE + url)).text()).includes(text), url);
  }
  step('new sub-category page and brand page');

  // hugo server rebuilds after the files change: reload until the rebuild has landed
  const searched = (q, ok) => until(async () => { await page.goto(`${BASE}/search/?q=${encodeURIComponent(q)}`); await page.locator('[data-s-status]:not(:empty)').waitFor({ timeout: 20000 }); return ok(); }, 'search ' + q, 420000);
  await searched('TBX-107', async () => (await page.locator('[data-s-products] a.browser-name[href*="tbx-107"]').count()) === 1);
  await searched('testbrand tbx-10', async () => /9 parts found/.test(await page.textContent('[data-s-status]')));
  await page.goto(`${BASE}/search?q=6205`);
  await until(async () => (await page.locator('[data-s-products] a.browser-name').count()) > 10, 'catalog search');
  await shot('8-search'); step('search finds the new products by part number; catalog search still works');

  await page.goto(`${BASE}/admin/#/collections/products/entries/${slug}`);
  const login = page.getByRole('button', { name: /login/i });
  await Promise.race([login.waitFor({ timeout: 150000 }).then(() => login.click()), page.getByLabel(/^Description/).waitFor({ timeout: 150000 })]).catch(() => {});
  const desc = page.getByLabel(/^Description/);
  await desc.waitFor({ timeout: 240000 });
  assert.equal(await page.getByLabel(/^Product title/).inputValue(), 'TESTBRAND - TBX-101');
  assert.equal(await page.getByLabel(/^GST %/).inputValue(), '12');
  assert.match(await page.textContent('body'), /TESTBRAND/);
  await desc.fill('Edited in Manage Products');
  await shot('9-cms-edit');
  await page.getByRole('button', { name: /^Publish/ }).first().click();
  await page.getByRole('menuitem', { name: /^Publish now/ }).click();
  const file = path.join(productDir, slug + '.md');
  await until(async () => fs.readFileSync(file, 'utf8').includes('Edited in Manage Products'), 'CMS save');
  const saved = fs.readFileSync(file, 'utf8');
  for (const t of ['TBX-101', 'gst:', 'availability:', 'disc1:', 'subName:']) assert.ok(saved.includes(t), 'CMS save lost ' + t);
  step('edited and saved as a normal CMS product');

  execFileSync('python3', ['scripts/build_admin_stats.py', '.'], { cwd: root });
  await until(async () => {   // reload until hugo server has picked up the new stats.json
    await page.goto(BASE + '/admin/dashboard.html');
    await page.locator('#vwd-stats .vwd-stat').first().waitFor({ timeout: 20000 });
    return /10\s*CMS products/.test(await page.textContent('#vwd-stats'));
  }, 'dashboard count', 900000);
  await shot('10-dashboard'); step('dashboard counts 10 CMS products (locally after build_admin_stats.py)');

  // the same sheet again = updates, not duplicates (the site index is older than the files)
  await page.goto(BASE + '/admin/bulk/');
  await page.locator('#s-upload').waitFor();
  await page.setInputFiles('#file', sheet('test-again.csv', true));
  await page.locator('#check[open]').waitFor();
  await page.click('#b-continue');
  assert.match(await page.textContent('#preview-sum'), /0 new · 10 update/);
  step('uploading again gives 10 updates');
  assert.deepEqual(errors, [], 'page errors');
  console.log('ALL PASSED');
} catch (e) {
  console.log(trace.slice(-30).join('\n'));
  console.log('page:', await page.evaluate(() => ['publish-msg', 'block', 'upload-msg'].map((i) => i + '=' + (document.getElementById(i) || {}).textContent).join(' | ')).catch(() => '?'));
  throw e;
} finally {
  await browser.close();
  for (const f of testFiles()) fs.rmSync(path.join(productDir, f));
  fs.rmSync(brandFile, { force: true });
  fs.writeFileSync(catFile, catBefore);
  fs.rmSync(tmp, { recursive: true, force: true });
  execFileSync('python3', ['scripts/build_admin_stats.py', '.'], { cwd: root });
}
