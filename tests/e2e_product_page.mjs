// Product page browser test: 11 pinned products at desktop (1400), tablet (780) and mobile (390): quantity, quote / WhatsApp /
// email links, currency, size selector, sticky bar, tabs, carousels.
//   npm run test:e2e                      builds the sample site into public-e2e/ (a few minutes) and serves it itself
//   BASE=http://host node tests/e2e_product_page.mjs      tests a site that is already served (DEVSTYLE=1: URLs with a trailing slash)
// Needs playwright:  npm i --no-save playwright && npx playwright install chromium
//   (or PLAYWRIGHT=/path/to/node_modules/playwright, CHROMIUM=/path/to/chrome). It is not in package.json so Netlify never installs it.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
let BASE = process.env.BASE, server = null;
if (!BASE) {
  const run = (cmd, args) => execFileSync(cmd, args, { cwd: root, stdio: 'inherit', env: { ...process.env, HUGO_FORMS: 'netlify', HUGO_PRODUCTS: 'sample' } });
  if (!fs.existsSync(path.join(root, 'assets/related/_split.json'))) run('node', ['--max-old-space-size=4096', 'scripts/build-related.mjs']);
  run('python3', ['scripts/build_admin_stats.py', '.']);
  run('python3', ['scripts/build_hubs.py', '--quiet']);
  fs.rmSync(path.join(root, 'public-e2e'), { recursive: true, force: true });
  console.log('building public-e2e/ …');
  run('hugo', ['--quiet', '--minify', '-d', 'public-e2e']);
  const out = path.join(root, 'public-e2e');
  const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp' };
  server = http.createServer((req, res) => {   // like the host: /x serves x.html
    let file = path.join(out, path.normalize(decodeURIComponent(req.url.split('?')[0])));
    if (file.startsWith(out) && !(fs.existsSync(file) && fs.statSync(file).isFile())) file += '.html';
    if (!file.startsWith(out) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  BASE = `http://127.0.0.1:${server.address().port}`;
}
const pins = ['fag-import-ball-bearings-1200-tvh-c3','skf-ball-bearings-1200-etn9','alwayse-ball-bearings-3016-13','skf-ball-bearings-16','skf-ball-bearings-7200-bep','nilos-sealssnap-rings-1200-av','skf-housings-h-203','zen-bearing-housings-uc203-ce','zen-bearing-housings-sfl203','zen-bearing-housings-sp203','zen-bearing-housings-st203'];
const results = []; const ok = (n, c, d = '') => { results.push([c ? 'PASS' : 'FAIL', n, d]); };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--no-sandbox'] });
for (const [vw, vh, label] of [[1400, 900, 'desktop'], [780, 900, 'tablet'], [390, 844, 'mobile']]) {
  const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, hasTouch: label === 'mobile', permissions: ['clipboard-read', 'clipboard-write'] });
  for (const slug of pins) {
    const page = await ctx.newPage(); const errs = [];
    page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => m.type() === 'error' && !/favicon|fonts\.g|Failed to load resource/.test(m.text()) && errs.push(m.text()));
    await page.goto(`${BASE}${process.env.DEVSTYLE ? '/product/' + slug + '/' : '/product/' + slug + '.html'}`, { waitUntil: 'load' });
    const T = `${label} ${slug.slice(0, 28)}`;
    ok(`${T}: no JS errors`, errs.length === 0, errs.join(' | '));
    ok(`${T}: no horizontal overflow`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), await page.evaluate(() => document.documentElement.scrollWidth + '>' + innerWidth));
    // dimension cards: symbol + value/unit on one line, d and D distinguishable
    const dimTxt = await page.locator('.pd-dims .l').allTextContents();
    if (dimTxt.length) { const em = await page.locator('.pd-dims .l em').evaluateAll((l) => l.map((e) => [e.textContent, getComputedStyle(e).textTransform, getComputedStyle(e).fontStyle]));
      ok(`${T}: dim symbols keep case + italic`, em.every((x) => x[1] === 'none' && x[2] === 'italic') && em.map((x) => x[0]).join('') === ['d', 'D', 'B'].slice(0, em.length).join(''), JSON.stringify(em));
      ok(`${T}: dim value+unit on one line`, await page.locator('.pd-dims .v').evaluateAll((l) => l.every((v) => { const k = [...v.children].map((c) => Math.round(c.getBoundingClientRect().top)); return new Set(k).size === 1 || Math.abs(k[0] - k[1]) < 12; }))); }
    // arrows never cover a card
    for (const c of await page.locator('[data-carousel]').all()) { await c.scrollIntoViewIfNeeded(); const ov = await c.evaluate((e) => { const t = e.querySelector('[data-track]').getBoundingClientRect(); return [...e.querySelectorAll('.pd-arrow')].filter((a) => a.offsetParent).map((a) => { const r = a.getBoundingClientRect(); return !(r.right <= t.left + 1 || r.left >= t.right - 1) ; }); });
      ok(`${T}: carousel arrows don't overlap the cards`, ov.every((x) => !x), JSON.stringify(ov)); }
    // quantity stepper
    const q = page.locator('[data-qty-input]'); await page.locator('[data-qty-inc]').click(); await page.locator('[data-qty-inc]').click();
    ok(`${T}: qty +2 → 3`, (await q.inputValue()) === '3');
    ok(`${T}: quote link has &qty=3`, /&qty=3$/.test(await page.locator('.pd-quote').getAttribute('href')), await page.locator('.pd-quote').getAttribute('href'));
    await page.locator('[data-qty-dec]').click(); await page.locator('[data-qty-dec]').click(); await page.locator('[data-qty-dec]').click();
    ok(`${T}: qty min 1`, (await q.inputValue()) === '1');
    await q.fill('12'); await q.dispatchEvent('change');
    ok(`${T}: typed qty 12 → link`, /&qty=12$/.test(await page.locator('.pd-quote').getAttribute('href')));
    const wa = await page.locator('[data-wa]').getAttribute('href'); ok(`${T}: whatsapp link`, /^https:\/\/wa\.me\/919316231776\?text=/.test(wa) && decodeURIComponent(wa).includes('Qty: 12'), decodeURIComponent(wa));
    const mail = await page.locator('a.pd-ico[href^="mailto:"]').getAttribute('href'); ok(`${T}: mailto subject`, /^mailto:.+\?subject=Enquiry%3A%20/.test(mail), mail);
    // copy
    await page.locator('[data-copy]').click(); const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => 'ERR'));
    ok(`${T}: copy part number`, clip === (await page.locator('[data-copy]').getAttribute('data-copy')), clip);
    // currency
    const hasPrice = await page.locator('.pd-price [data-inr]').count();
    if (hasPrice) {
      const before = await page.locator('.pd-price [data-inr]').first().textContent();
      await page.locator('[data-cur="USD"]').first().click(); const usd = await page.locator('.pd-price [data-inr]').first().textContent();
      ok(`${T}: USD toggle`, usd.startsWith('$') && usd !== before, `${before} → ${usd}`);
      await page.locator('[data-cur="INR"]').first().click(); ok(`${T}: INR toggle back`, (await page.locator('.pd-price [data-inr]').first().textContent()).startsWith('₹'));
    }
    // more sizes
    const tg = page.locator('[data-more-toggle]');
    if (await tg.count()) {
      const more = page.locator('#vs-more-sizes'); ok(`${T}: sizes hidden initially`, await more.isHidden());
      const oneLine = await page.evaluate(() => { const r = document.querySelector('.vs-sizes'); const t = [...r.children].filter((c) => c.offsetParent); const tops = new Set(t.map((c) => Math.round(c.getBoundingClientRect().top))); return tops.size === 1; });
      ok(`${T}: size row on one line`, oneLine);
      await tg.click(); ok(`${T}: +N more opens`, await more.isVisible() && (await tg.getAttribute('aria-expanded')) === 'true');
      await tg.click(); ok(`${T}: +N more closes`, await more.isHidden());
    }
    // sticky bar
    const bar = page.locator('[data-bar]');
    ok(`${T}: bar hidden at top`, !(await bar.evaluate((e) => e.classList.contains('is-on'))));
    await page.evaluate(() => document.querySelector('#specs').scrollIntoView({ behavior: 'instant' })); await page.waitForTimeout(500);
    ok(`${T}: bar shown after buy row scrolled out`, await bar.evaluate((e) => e.classList.contains('is-on')));
    ok(`${T}: bar quote link has qty`, /&qty=12$/.test(await bar.locator('[data-quote]').getAttribute('href')));
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' })); await page.waitForTimeout(500);
    ok(`${T}: bar hides again`, !(await bar.evaluate((e) => e.classList.contains('is-on'))));
    // tab scroll-spy
    const tabs = await page.locator('[data-tabs] a').evaluateAll((l) => l.map((a) => a.getAttribute('href')));
    for (const h of tabs) { await page.evaluate((h) => { const e = document.querySelector(h); scrollTo({ top: e.getBoundingClientRect().top + scrollY - 140, behavior: 'instant' }); }, h); await page.waitForTimeout(400);
      const on = await page.locator('[data-tabs] a.is-on').getAttribute('href'); ok(`${T}: tab active at ${h}`, on === h, on); }
    // carousels
    const cars = page.locator('[data-carousel]'); const n = await cars.count();
    for (let i = 0; i < n; i++) {
      const c = cars.nth(i); await c.scrollIntoViewIfNeeded(); await page.waitForTimeout(150);
      const id = await c.evaluate((e) => e.closest('section').id); const items = await c.locator('[data-track] > li').count();
      const lab = c.locator('xpath=ancestor::section[1]').locator('[data-cpage]'); const hasLab = await lab.count();
      const next = c.locator('[data-next]'), prev = c.locator('[data-prev]');
      const per = await c.evaluate((e) => { const t = e.querySelector('[data-track]'); const li = t.children; return Math.round((t.clientWidth + 1) / (li.length > 1 ? li[1].offsetLeft - li[0].offsetLeft : t.clientWidth)); });
      if (items > per) {
        ok(`${T}: ${id} ${items} items, ${per}/page`, (label === 'desktop' ? per === 5 : label === 'tablet' ? per === 3 : true), 'per=' + per);
        if (hasLab) ok(`${T}: ${id} label`, /^Page 1 of \d+$/.test(await lab.textContent()), await lab.textContent());
        if (label !== 'mobile') ok(`${T}: ${id} prev disabled at start`, await prev.isDisabled());
        if (label !== 'mobile') {
          const exp = Math.ceil(items / per);
          const l0 = await c.evaluate((e) => e.querySelector('[data-track]').scrollLeft);
          await next.click(); await page.waitForTimeout(900);
          const l1 = await c.evaluate((e) => e.querySelector('[data-track]').scrollLeft); const w = await c.evaluate((e) => e.querySelector('[data-track]').clientWidth);
          const endNow = await next.isDisabled(); ok(`${T}: ${id} next moves one page (or to the end)`, l1 > l0 && (endNow || Math.abs((l1 - l0) - w) < w * 0.35), `moved ${l1 - l0} of ${w}`);
          if (hasLab) ok(`${T}: ${id} label page 2`, (await lab.textContent()) === `Page 2 of ${exp}`, await lab.textContent());
          for (let k = 0; k < exp; k++) { if (await next.isDisabled()) break; await next.click(); await page.waitForTimeout(700); }
          ok(`${T}: ${id} next disabled at end`, await next.isDisabled());
          if (hasLab) ok(`${T}: ${id} label last`, (await lab.textContent()) === `Page ${exp} of ${exp}`, await lab.textContent());
          await prev.click(); await page.waitForTimeout(700); ok(`${T}: ${id} prev works`, !(await next.isDisabled()));
        } else ok(`${T}: ${id} arrows hidden on mobile`, !(await next.isVisible()));
      } else ok(`${T}: ${id} ≤ one page → no arrows`, !(await next.isVisible()), `items ${items} per ${per}`);
    }
    // thumbs
    if (await page.locator('[data-thumb="photo"]').count()) { await page.locator('[data-thumb="photo"]').click(); ok(`${T}: thumb → photo pane`, await page.locator('[data-pane="photo"]').isVisible() && await page.locator('[data-pane="ill"]').isHidden()); await page.locator('[data-thumb="ill"]').click(); }
    await page.close();
  }
  await ctx.close();
}
await browser.close();
server?.close();
const f = results.filter((r) => r[0] === 'FAIL'); console.log(`${results.length - f.length}/${results.length} passed`); f.forEach((r) => console.log('FAIL', r[1], r[2]));
process.exit(f.length ? 1 : 0);
