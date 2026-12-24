#!/usr/bin/env node
// CSS for the first screen of the home, product and listing pages → assets/css/critical-{home,product,list}.css
// (head.html puts it inline and loads the full stylesheet without blocking). Run after changing CSS or a page's top part:
//   hugo -d ~/vwimpex-css && PLAYWRIGHT=… CHROMIUM=… node scripts/build_critical_css.mjs ~/vwimpex-css
// Keeps every rule that matches an element on the first screen at phone or desktop width, or a hidden element (menus, drawers).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

const root = path.resolve(process.argv[2] || 'public');
const out = path.join(path.dirname(new URL(import.meta.url).pathname), '../assets/css');
const first = (dir, n) => fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.html')).sort().slice(0, n).map((f) => `${dir}/${f}`);
const exists = (f) => fs.existsSync(path.join(root, f));
const products = first('product', 4000);
const has = (re) => products.find((f) => re.test(fs.readFileSync(path.join(root, f), 'utf8')));
const GROUPS = {
  home: ['index.html'],
  product: [...new Set([products[0], products[products.length >> 1], has(/data-inr=/), has(/fetchpriority="?high/)].filter(Boolean))],
  list: [first('products/category', 1)[0], ...first('products/category/ball-bearings', 2), first('brand', 1)[0], 'brand/neutral/more.html', 'brand/idc/more.html'].filter((f) => f && exists(f)),
};
const VIEWPORTS = [{ width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1366, height: 900 }];
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.json': 'application/json' };

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
for (const [group, pages] of Object.entries(GROUPS)) {
  const keep = new Set(); let rules = [];
  for (const viewport of VIEWPORTS) {
    const page = await browser.newPage({ viewport });
    await page.route('**/*', (route) => {
      const u = new URL(route.request().url());
      const file = path.join(root, decodeURIComponent(u.pathname));
      if (u.host !== 'site.test' || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.abort();
      let body = fs.readFileSync(file);
      // measure with the full stylesheet, not with an earlier inline critical block
      if (file.endsWith('.html')) body = body.toString().replace(/<style>[\s\S]*?<\/style>/, '').replace(/rel=["']?preload["']? as=["']?style["']?/g, 'rel=stylesheet');
      route.fulfill({ body, contentType: TYPES[path.extname(file)] || 'application/octet-stream' });
    });
    for (const p of pages) {
      await page.goto(`http://site.test/${p}`, { waitUntil: 'load' });
      const r = await page.evaluate(() => {
        const shown = []; const h = innerHeight;
        (function walk(el) {
          const cs = getComputedStyle(el);
          if (el.getBoundingClientRect().top < h) shown.push(el);
          if (cs.display !== 'none') for (const c of el.children) walk(c);
        })(document.documentElement);
        const list = []; const used = []; const sels = [];
        (function scan(rs, wrap) {
          for (const rule of rs) {
            if (rule instanceof CSSStyleRule) {
              // drop states and pseudo-elements; a part that was only that (e.g. "ul > :hover") becomes "*"
              const sel = rule.selectorText.replace(/::?(before|after|placeholder|marker|selection|backdrop|-[a-z-]+)(\([^)]*\))?|:(hover|focus-visible|focus-within|focus|active|visited)/g,
                (m, a, b, c, at, whole) => (at === 0 || /[\s,>+~(]/.test(whole[at - 1]) ? '*' : ''));
              let hit = false; try { hit = shown.some((el) => el.matches(sel)); } catch { hit = true; }
              if (hit) used.push(list.length); else sels.push([list.length, sel]);
              list.push([wrap, rule.cssText]);
            } else if (rule instanceof CSSMediaRule) scan(rule.cssRules, `@media ${rule.conditionText}`);
            else if (rule instanceof CSSSupportsRule) scan(rule.cssRules, `@supports ${rule.conditionText}`);
            else if (rule instanceof CSSFontFaceRule) { used.push(list.length); list.push([wrap, rule.cssText]); }
          }
        })([...document.styleSheets].flatMap((s) => { try { return [...s.cssRules]; } catch { return []; } }), '');
        // a kept rule may float an element that is far down the page (a label on a card): its container must stay positioned
        const hits = used.map((i) => list[i][1].split('{')[0].trim()).filter((t) => !t.startsWith('@'));
        const boxes = [...document.querySelectorAll('body *')].filter((el) => getComputedStyle(el).position === 'absolute' && el.offsetParent && hits.some((t) => { try { return el.matches(t); } catch { return false; } })).map((el) => el.offsetParent);
        for (const [i, sel] of sels) { try { if (boxes.some((el) => el.matches(sel))) used.push(i); } catch { /* not a selector */ } }
        return { list, used };
      });
      if (r.list.length > rules.length) rules = r.list;
      for (const i of r.used) keep.add(JSON.stringify(r.list[i]));
    }
    await page.close();
  }
  // original order; neighbouring rules of one @media block stay together
  let css = '', open = '';
  for (const rule of rules) {
    if (!keep.has(JSON.stringify(rule))) continue;
    const [wrap, text] = rule;
    if (wrap !== open) { if (open) css += '}'; if (wrap) css += `${wrap}{`; open = wrap; }
    css += text.replace(/\s*([{};])\s*/g, '$1').replace(/: /g, ':').replace(/;}/g, '}');
  }
  if (open) css += '}';
  fs.writeFileSync(path.join(out, `critical-${group}.css`), css + '\n');
  console.log(`critical-${group}.css: ${(css.length / 1024).toFixed(1)} KB from ${pages.length} pages`);
}
await browser.close();
