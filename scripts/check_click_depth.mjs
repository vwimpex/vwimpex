#!/usr/bin/env node
// Click depth of product pages: breadth-first crawl of the BUILT html, starting at the homepage, following internal <a href> links.
//   node scripts/check_click_depth.mjs <build dir> [--max 4] [--data] [--examples 5]
// Depth = number of clicks from the homepage (home = 0). A /product/<slug> URL counts as soon as ANY crawled page links to it, even when
// that product page is not part of this build (sample builds only build a few product pages but every listing page links all of its products).
// Pages are only followed when they exist in <build dir>. rel="nofollow" links (quote buttons) are not followed.
// Prints: depth distribution of product URLs (max, p95, how many are deeper than --max), listing pages and the deepest examples.
// --data also compares with data/products/*.json: products never linked from a crawled page (listed / unlisted).
// Exit code 1 when a product is deeper than --max (default 4) or --data finds listed products that are not linked anywhere.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const dir = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) || 'public';
const MAXD = +opt('max', 4), EX = +opt('examples', 5), withData = args.includes('--data');
const root = path.resolve(dir);
if (!fs.existsSync(root)) { console.error('no such dir: ' + root); process.exit(2); }

// ---- built pages: URL path -> file
const files = new Map();
(function walk(d, rel) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) { walk(path.join(d, e.name), r); continue; }
    if (!e.name.endsWith('.html')) continue;
    const url = r === 'index.html' ? '/' : e.name === 'index.html' ? '/' + rel : '/' + r.slice(0, -5);
    files.set(url, path.join(d, e.name));
  }
})(root, '');
if (!files.has('/')) { console.error('no index.html in ' + root); process.exit(2); }

const A = /<a\s([^>]*?)>/gi, HREF = /href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i, NOFOLLOW = /rel\s*=\s*["']?[^"'>]*nofollow/i;
const norm = (h, from) => {
  if (!h || /^(mailto:|tel:|javascript:|#)/i.test(h)) return null;
  if (/^https?:\/\//i.test(h)) { if (!/^https?:\/\/(www\.)?vwimpex\.com(?=[/?#]|$)/i.test(h)) return null; h = h.replace(/^https?:\/\/[^/]+/i, '') || '/'; }
  else if (!h.startsWith('/')) h = new URL(h, 'http://x' + (from === '/' ? '/' : from + '/')).pathname;
  h = h.split('#')[0].split('?')[0].replace(/\.html$/, '').replace(/\/index$/, '');
  if (h.length > 1) h = h.replace(/\/+$/, '');
  return h || '/';
};

const depth = new Map([['/', 0]]); let queue = ['/'];
while (queue.length) {
  const next = [];
  for (const u of queue) {
    const f = files.get(u); if (!f) continue;
    const html = fs.readFileSync(f, 'utf8');
    for (const m of html.matchAll(A)) {
      if (NOFOLLOW.test(m[1])) continue;
      const hm = HREF.exec(m[1]); if (!hm) continue;
      const t = norm(hm[1] ?? hm[2] ?? hm[3], u);
      if (t && !depth.has(t)) { depth.set(t, depth.get(u) + 1); next.push(t); }
    }
  }
  queue = next;
}

const pct = (arr, p) => arr.length ? arr[Math.min(arr.length - 1, Math.ceil(arr.length * p) - 1)] : 0;
const kind = (u) => u.startsWith('/product/') ? 'product' : u.startsWith('/products/category/') ? 'category/hub' : u.startsWith('/brand/') ? 'brand' : 'other';
const groups = { product: [], 'category/hub': [], brand: [], other: [] };
for (const [u, d] of depth) groups[kind(u)].push([u, d]);
console.log(`built pages: ${files.size.toLocaleString()}   URLs reached from the homepage: ${depth.size.toLocaleString()}   crawled: ${[...depth.keys()].filter((u) => files.has(u)).length.toLocaleString()}`);
for (const [k, g] of Object.entries(groups)) {
  if (!g.length) continue;
  const ds = g.map((x) => x[1]).sort((a, b) => a - b), dist = {}; ds.forEach((d) => (dist[d] = (dist[d] || 0) + 1));
  console.log(`\n${k}: ${g.length.toLocaleString()} URLs${k === 'product' ? ` (${g.filter(([u]) => files.has(u)).length.toLocaleString()} built in this build)` : ''}   max ${ds[ds.length - 1]}   p95 ${pct(ds, 0.95)}   deeper than ${MAXD}: ${ds.filter((d) => d > MAXD).length.toLocaleString()}`);
  for (const d of Object.keys(dist).sort((a, b) => a - b)) console.log(`  depth ${d}: ${String(dist[d]).padStart(8)}  ${(100 * dist[d] / g.length).toFixed(1).padStart(5)}%`);
  if (k === 'product' || k === 'category/hub') g.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, EX).forEach(([u, d]) => console.log(`  deepest: ${d}  ${u}`));
}
let fail = groups.product.some(([, d]) => d > MAXD);
if (withData) {
  const here = path.dirname(new URL(import.meta.url).pathname), pd = path.join(here, '../data/products');
  let listed = 0, unlisted = 0, missL = 0, missU = 0;
  for (const f of fs.readdirSync(pd).filter((x) => x.endsWith('.json'))) for (const p of JSON.parse(fs.readFileSync(path.join(pd, f), 'utf8'))) {
    const hit = depth.has('/product/' + p.slug);
    if (p.unlisted) { unlisted++; if (!hit) missU++; } else { listed++; if (!hit) missL++; }
  }
  console.log(`\nproducts in data: ${listed.toLocaleString()} listed, ${unlisted.toLocaleString()} unlisted`);
  console.log(`  never linked from a crawled page: listed ${missL.toLocaleString()} · unlisted ${missU.toLocaleString()} (unlisted ones are reachable only through "related" links of built product pages)`);
  if (missL) fail = true;
}
console.log(fail ? `\nFAIL: products deeper than ${MAXD} clicks or unreachable` : `\nOK: every product URL is within ${MAXD} clicks`);
process.exit(fail ? 1 : 0);
