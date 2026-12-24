#!/usr/bin/env node
// Scans BUILT html and fails if an internal link, the canonical or a JSON-LD url is not exactly the URL a built page is served at.
//   node scripts/check-internal-links.mjs <build dir> [--pages slug,slug | --pins] [--scope main|all] [--limit N] [--strict]
// Real URL of a built file:  x/index.html → /x/   ·   x.html → /x   (hugo uglyURLs + clean URLs, as the host serves it)   ·   index.html → /
//  - href equals a real URL                         → ok
//  - href is the other form of a real URL (missing/extra trailing slash, ".html") → FAIL (it would redirect)
//  - href points to a page that is not in this build (sample builds) → only checked for the right form; --strict also fails on it
//  - canonical must equal the page's own real URL; JSON-LD "url" / "item" values are checked like links
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith('--') && !/^\d+$/.test(a) && !args[args.indexOf(a) - 1]?.startsWith('--') ) || 'public';
const opt = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const scope = opt('scope', 'main'), strict = args.includes('--strict'), limit = +opt('limit', 0) || 0;
const root = path.resolve(dir);
if (!fs.existsSync(root)) { console.error('no such dir: ' + root); process.exit(2); }

// ---- real URLs of every built page
const real = new Set(); let dirStyle = false;
(function walk(d, rel) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) { walk(path.join(d, e.name), r); continue; }
    if (!e.name.endsWith('.html')) continue;
    if (r === 'index.html') real.add('/');
    else if (e.name === 'index.html') { real.add('/' + rel + '/'); if (rel.startsWith('product/')) dirStyle = true; }
    else real.add('/' + r.slice(0, -5));
  }
})(root, '');
console.log(`${real.size} built pages · URL style: ${dirStyle ? 'folders, trailing slash (hugo server)' : 'no trailing slash (production)'}`);

// ---- pages to scan
let pages = [...real].filter((u) => u.startsWith('/product/'));
const pick = opt('pages', null);
if (typeof pick === 'string') { const set = new Set(pick.split(',')); pages = pages.filter((u) => set.has(u.replace(/^\/product\//, '').replace(/\/$/, ''))); }
else if (args.includes('--pins')) {
  const pins = new Set(JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), '../data/catalog/sample_pins.json'), 'utf8')));
  pages = pages.filter((u) => pins.has(u.replace(/^\/product\//, '').replace(/\/$/, '')));
}
if (limit) pages = pages.slice(0, limit);

const fileOf = (u) => (u.endsWith('/') ? u + 'index.html' : u + '.html');
const IGNORE = /\.(css|js|png|jpe?g|webp|svg|ico|xml|json|pdf|woff2?|txt|gif|avif)$|^\/(admin|images|css|js|uploads|static)(\/|$)/;
const fails = []; let checked = 0, skipped = 0;
const origin = (u) => u.replace(/^https?:\/\/[^/]+/, '');
function check(page, kind, raw) {
  let u = raw.trim();
  if (/^https?:\/\//.test(u)) { if (!/^https?:\/\/(vwimpex\.com|localhost(:\d+)?)(\/|$)/.test(u)) return; u = origin(u) || '/'; }
  if (!u.startsWith('/') || u.startsWith('//')) return;
  u = u.split('#')[0].split('?')[0];
  if (!u || IGNORE.test(u)) return;
  checked++;
  if (real.has(u)) return;
  const alts = u.endsWith('/') ? [u.slice(0, -1)] : u.endsWith('.html') ? [u.slice(0, -5), u.slice(0, -5) + '/'] : [u + '/'];
  const alt = alts.find((a) => real.has(a));
  if (alt) return fails.push([page, kind, raw, `redirects: the page is served at ${alt}`]);
  const wantSlash = dirStyle;
  const bad = u.endsWith('.html') || (wantSlash !== u.endsWith('/') && u !== '/');
  if (bad) return fails.push([page, kind, raw, `wrong form (this build serves ${wantSlash ? 'folders with a trailing slash' : 'URLs without a trailing slash'})`]);
  if (strict) return fails.push([page, kind, raw, 'target page is not in this build']);
  skipped++;
}
function walkLd(page, v) {
  if (Array.isArray(v)) return v.forEach((x) => walkLd(page, x));
  if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if ((k === 'url' || k === 'item' || k === '@id') && typeof x === 'string') check(page, 'json-ld ' + k, x); else walkLd(page, x); }
}
// old-site URLs that redirect to another product (data/catalog/redirects.json): their page is only a redirect
const redirects = (() => { try { return JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), '../data/catalog/redirects.json'), 'utf8')); } catch { return {}; } })();
const slugOf = (u) => u.replace(/^\/product\//, '').replace(/\/$/, '');
let redirected = 0;
for (const page of pages) {
  const html = fs.readFileSync(path.join(root, fileOf(page)), 'utf8');
  const to = redirects[slugOf(page)];
  const refresh = to && /<meta[^>]*http-equiv=["']?refresh["']?[^>]*url=([^"'\s>]+)/i.exec(html);
  if (refresh) {   // passes only if it points to its target and the target page is in the build
    redirected++; checked++;
    const u = origin(refresh[1]);
    if (slugOf(u) !== to || !u.startsWith('/product/')) fails.push([page, 'redirect', refresh[1], `redirects.json says /product/${to}`]);
    else if (!real.has(u)) fails.push([page, 'redirect', refresh[1], 'the target page is not in this build']);
    continue;
  }
  const can = /<link[^>]*rel=["']?canonical["']?[^>]*href=["']?([^"'\s>]+)/.exec(html) || /<link[^>]*href=["']?([^"'\s>]+)["']?[^>]*rel=["']?canonical/.exec(html);
  if (!can) fails.push([page, 'canonical', '(none)', 'missing canonical']);
  else { const c = origin(can[1]) || '/'; if (c !== page) fails.push([page, 'canonical', can[1], `must be this page's own URL ${page}`]); }
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)) { try { walkLd(page, JSON.parse(m[1])); } catch { fails.push([page, 'json-ld', '', 'invalid JSON']); } }
  let body = html;
  if (scope === 'main') { const a = html.indexOf('<main'), b = html.indexOf('</main>'); if (a >= 0 && b > a) body = html.slice(a, b); }
  for (const m of body.matchAll(/\shref=(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) check(page, 'href', m[1] ?? m[2] ?? m[3] ?? '');
}
console.log(`${pages.length} pages (${redirected} redirects) · ${checked} URLs checked · ${skipped} point to pages not in this build (form OK) · ${fails.length} FAIL`);
const seen = new Set();
for (const f of fails) { const k = f[1] + f[2] + f[3]; if (seen.has(k) && fails.length > 40) continue; seen.add(k); console.log(`FAIL ${f[0]} ${f[1]} ${f[2]} → ${f[3]}`); if (seen.size > 40) { console.log('…'); break; } }
process.exit(fails.length ? 1 : 0);
