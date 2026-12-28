#!/usr/bin/env node
// Build-time "related products" data for the product page (SEO: rendered as crawlable HTML by Hugo, nothing is fetched in the browser).
//   node scripts/build-related.mjs   → assets/related/<prefix>.json  (+ _split.json)
// Shard = first 2 characters of the normalised part number (3 for prefixes with > SPLIT_OVER records, same idea as static/search).
// Each shard = { <slug>: record }. Record keys (all optional; a missing key = section hidden):
//   a  attributes [clearance cn|c3|c4, bore k|s, seal r|z|o, material, cage p|s|b|'']
//   v  same-brand variants      [slug, part, clr, bore, seal, cage]            (includes the product itself)
//   ob same dims + type, other brands [slug, brand, part, flags]; ob1 = how many are "one per brand"
//   sb selector brands          [slug, brand, part]                            (includes the product itself)
//   ss size series              [slug, num, "d×D×B", part]                     (includes the product itself)
//   cl clearance targets        [cn, c3, c4] each 1 = this product · 0 = none · [slug, part, brand-if-other-brand]
//   sg same bore, heavier       [["d×D×B", "13xx", [[slug, brand, part]...]]...]
//   ot other bearing types      [type, count, slug, brand, part]
//   mt special materials        [material, count, slug, brand, part]
//   ac NILOS accessories        [slug, brand, part, "d×D×B", type]
//   dc part number decoded      [[text, kind, label, note]...]
//   (each shard value is the record as a JSON *string*)
//   n  num · sr series ("12") · ty canonical type name · u unit
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'data/products');
const OUT = path.join(ROOT, 'assets/related');
const CAP = { otherBrands: 20, otherTypes: 12, materials: 6, sameBoreGroups: 5, sameBorePer: 4, sizeSeries: 40, variants: 30, accessories: 6 };
if (process.env.RELATED_CAPS) Object.assign(CAP, JSON.parse(process.env.RELATED_CAPS));
const SPLIT_OVER = 3000;
const PREFERRED = ['skf', 'fag', 'nsk', 'ntn', 'timken'];

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const typeKey = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '').replace(/s$/, '');
const brandRank = (b) => { const i = PREFERRED.indexOf(String(b).toLowerCase()); return i < 0 ? 99 : i; };

// ---------- load ----------
const P = [];
for (const f of fs.readdirSync(SRC).filter((x) => x.endsWith('.json')).sort()) {
  for (const p of JSON.parse(fs.readFileSync(path.join(SRC, f), 'utf8'))) { p._cat = f.slice(0, -5); P.push(p); }
}
// CMS products (content/product/<slug>.md, Decap front matter) – same sections as bulk products; a CMS file replaces the bulk record with the same slug
function frontMatter(txt) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(txt); if (!m) return null;
  const o = {}, lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const k = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(lines[i]); if (!k) continue;
    let v = k[2].trim();
    if (/^[|>][+-]?$/.test(v)) { const buf = []; while (i + 1 < lines.length && /^(\s|$)/.test(lines[i + 1])) buf.push(lines[++i].trim()); v = buf.join('\n').trim(); }
    else if (v.startsWith('"') && v.endsWith('"') && v.length > 1) { try { v = JSON.parse(v); } catch { v = v.slice(1, -1); } }
    else if (v.startsWith("'") && v.endsWith("'") && v.length > 1) v = v.slice(1, -1).replace(/''/g, "'");
    o[k[1]] = v;
  }
  return o;
}
const CMS_DIR = process.env.CMS_DIR || path.join(ROOT, 'content/product');
let cmsCount = 0;
// Products that exist only as a CMS file (not in data/products) are "added" products: see "added products" below.
const added = [];   // [index in P, file name]
if (fs.existsSync(CMS_DIR)) {
  const bySlug = new Map(P.map((p, i) => [p.slug, i]));
  for (const f of fs.readdirSync(CMS_DIR).filter((x) => x.endsWith('.md') && !x.startsWith('_'))) {
    const fm = frontMatter(fs.readFileSync(path.join(CMS_DIR, f), 'utf8'));
    if (!fm || !fm.part) continue;
    const p = { ...fm, slug: fm.slug || f.slice(0, -3), brand: fm.brand || '', _cat: fm.cat || '', subName: fm.subName || fm.title || '' };
    if (bySlug.has(p.slug)) P[bySlug.get(p.slug)] = p; else { bySlug.set(p.slug, P.length); added.push([P.length, f]); P.push(p); }
    cmsCount++;
  }
}
console.log('products', P.length, `(${cmsCount} from CMS files, ${added.length} added)`);

// ---------- added products (docs/deploy-size.md) ----------
// Adding a product must not change the pages of other products (the host re-uploads every changed page). So an added
// product sees the whole catalog and the products added in the same git commit (one Bulk Upload = one commit), but no
// other page lists it. Once it is in data/products it is a normal catalog product.
function batches() {
  const commitOf = new Map();   // file name → commit that added it (newest first, so the first hit wins)
  try {
    const log = execFileSync('git', ['-C', CMS_DIR, 'log', '--no-renames', '--diff-filter=A', '--name-only', '--format=#%H', '--', '.'], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
    let commit = '';
    for (const line of log.split('\n')) {
      if (line.startsWith('#')) commit = line;
      else if (line && !commitOf.has(path.basename(line))) commitOf.set(path.basename(line), commit);
    }
  } catch { /* not a git checkout: all added products form one batch */ }
  const m = new Map();
  for (const [i, f] of added) { const k = commitOf.get(f) || 'uncommitted'; if (!m.has(k)) m.set(k, []); m.get(k).push(i); }
  return [...m.values()];
}
const isAdded = new Set(added.map(([i]) => i));

// ---------- canonical type names (display + "other types") ----------
const rawNames = new Map();   // typeKey → Map(name → count)
for (const p of P.filter((_, i) => !isAdded.has(i))) { const n = (p.subName || '').replace(/\s+/g, ' ').trim(); const k = typeKey(n); if (!rawNames.has(k)) rawNames.set(k, new Map()); const m = rawNames.get(k); m.set(n, (m.get(n) || 0) + 1); }
const tc = (s) => s.toLowerCase().replace(/(^|[\s(\-/])([a-z])/g, (_, a, b) => a + b.toUpperCase());
function canonName(sub) {
  const l = (sub || '').toLowerCase();
  if (/deep\s*groove/.test(l)) return 'Deep Groove Ball Bearing';
  if (/angular\s*contact/.test(l)) return 'Angular Contact Ball Bearing';
  if (/clutch|freewheel|overrunning|one.?way/.test(l)) return 'Freewheel / One-way Clutch';
  if (/self.?align/.test(l) && /ball/.test(l)) return 'Self-Aligning Ball Bearing';
  const k = typeKey(sub); const m = rawNames.get(k);
  const best = m ? [...m.entries()].sort((a, b) => b[1] - a[1])[0][0] : sub;
  return tc(best).replace(/\bBearings\b/, 'Bearing');
}
const canonCache = new Map();
const canonOf = (sub) => { if (!canonCache.has(sub)) canonCache.set(sub, canonName(sub)); return canonCache.get(sub); };

// ---------- per product attributes ----------
function parseDim(v) { const m = /^\s*([0-9]*\.?[0-9]+)\s*([a-zA-Z]*)/.exec(v || ''); return m ? { n: String(parseFloat(m[1])), u: /^in/i.test(m[2]) ? 'in' : 'mm' } : null; }
function attrs(p) {
  const part = String(p.part || '').trim(), U = part.toUpperCase(), sub = String(p.subName || '');
  const num = (/^\d+/.exec(U) || [''])[0];
  const series = num.length >= 4 ? num.slice(0, -2) : '';
  let clr = 'cn';
  if (/(?<![A-Z])C4(?!\d)/.test(U) || /(?:RS1?|Z|ZZ|LLU|LLB)C4/.test(U)) clr = 'c4';
  else if (/(?<![A-Z])C3(?!\d)/.test(U) || /(?:RS1?|Z|ZZ|LLU|LLB)C3/.test(U)) clr = 'c3';
  const tapered = /(?:[-\s/]K(?![A-Z0-9])|(?:^|[-\s/])K[-\s]|\dK(?![A-Z]))/.test(U) || /taper/i.test(p.bore || '');
  const seal = /2RS|LLB|LLU|LLH|VV|RS1|RSL/.test(U) ? 'r' : /2Z|ZZ/.test(U) ? 'z' : 'o';
  const hay = `${sub} ${part}`.toLowerCase();
  let mat = 'steel';
  if (/nitride|si3n4/.test(hay)) mat = 'nitride';
  else if (/ceramic/.test(hay)) mat = 'ceramic';
  else if (/hybrid/.test(hay)) mat = 'hybrid';
  else if (/plastic/.test(hay)) mat = 'plastic';
  else if (/high\s*temp/.test(hay)) mat = 'hightemp';
  else if (/stainless/.test(sub.toLowerCase()) || (/bearing/i.test(sub) && (/^S\d/.test(U) || /INOX|BSS/.test(U)))) mat = 'stainless';
  const cageTxt = `${p.cage || ''} ${p.tech || ''}`;
  const cage = /poly?amide|polymide|nylon/i.test(cageTxt) || /(?:TVH|TN9|TNH|TN\b)/.test(U) ? 'p' : /brass|(?:^|[-\s/])M(?:[-\s/]|$)|\dM(?:[-\s/]|$)/i.test((p.cage || '') + ' ' + U) ? 'b' : /steel/i.test(p.cage || '') ? 's' : '';
  const d = parseDim(p.di), D = parseDim(p.do), B = parseDim(p.w);
  let dk = '', dt = '', u = 'mm';
  if (d && D) {
    u = d.u; dk = `${d.n}|${D.n}|${B ? B.n : ''}|${u}`;
    dt = `${d.n}×${D.n}${B ? '×' + B.n : ''}${u === 'in' ? ' in' : ''}`;
  }
  const suffix = U.slice(num.length).replace(/[^A-Z0-9]/g, '').replace(/C[34](?!\d)/, '');
  return { part, U, num, series, clr, tapered, seal, mat, cage, dk, dt, u, d: d ? +d.n : 0, D: D ? +D.n : 0, suffix, type: typeKey(p.subName || p._cat), canon: canonOf(p.subName || p._cat), brand: p.brand || '' };
}
const A = P.map(attrs);

// ---------- indexes ----------
const indexes = [];
const enter = ([m, keyFn], i) => { const k = keyFn(P[i], A[i]); if (k) { if (!m.has(k)) m.set(k, []); m.get(k).push(i); } };
const leave = ([m, keyFn], i) => { const k = keyFn(P[i], A[i]); if (k) { m.get(k).pop(); if (!m.get(k).length) m.delete(k); } };   // reverse order of enter
const idx = (keyFn) => { const x = [new Map(), keyFn]; indexes.push(x); P.forEach((p, i) => { if (!isAdded.has(i)) enter(x, i); }); return x[0]; };
const byDT = idx((p, a) => a.dk && `${a.dk}|${a.type}`);
const byD = idx((p, a) => a.dk);
const byBNT = idx((p, a) => a.num && `${a.brand}|${a.num}|${a.type}`);
const bySer = idx((p, a) => a.series && `${a.brand}|${a.series}|${a.type}`);
const byTD = idx((p, a) => a.dk && `${a.type}|${a.d}|${a.u}`);
const nilos = idx((p, a) => (a.brand.toUpperCase() === 'NILOS' && /^\d+ /.test(a.U)) ? a.num : '');

// ---------- helpers ----------
const flags = (a) => [a.clr !== 'cn' ? a.clr : '', a.tapered ? 'k' : '', a.seal !== 'o' ? a.seal : '', a.cage === 'p' ? 'p' : '', a.mat !== 'steel' ? a.mat : ''].filter(Boolean).join(' ');
const score = (a, b) => (a.suffix === b.suffix ? 4 : 0) + (a.clr === b.clr ? 2 : 0) + (a.tapered === b.tapered ? 1 : 0) + (a.seal === b.seal ? 1 : 0) + (a.mat === b.mat ? 1 : 0);
const row = (i) => [P[i].slug, P[i].brand, P[i].part];
const rank = (x, y) => brandRank(x.brand) - brandRank(y.brand) || x.brand.localeCompare(y.brand);

const SERIES = {
  self: { 12: 'Self-aligning, light series', 13: 'Self-aligning, medium series', 22: 'Self-aligning, wide light series', 23: 'Self-aligning, wide medium series' },
  deep: { 60: 'Deep groove, extra light series', 62: 'Deep groove, light series', 63: 'Deep groove, medium series', 64: 'Deep groove, heavy series', 16: 'Deep groove, thin series' },
  angular: { 72: 'Angular contact, light series', 73: 'Angular contact, medium series', 70: 'Angular contact, extra light series' },
};
const SUFFIX = [
  [/^K$/, 'k', 'Tapered bore', 'Taper 1:12 – fits tapered shaft or adapter sleeve'], [/^TVH$/, 'cage', 'TVH', 'Glass-fibre reinforced polyamide cage (FAG)'],
  [/^E?TN9$/, 'cage', 'TN9', 'Injection-moulded polyamide 6,6 snap-type cage (SKF)'], [/^M$/, 'cage', 'M', 'Machined brass cage'],
  [/^2RS1?$|^2RSH$/, 'seal', '2RS', 'Rubber seals on both sides'], [/^(2Z|ZZ)$/, 'seal', '2Z', 'Metal shields on both sides'],
  [/^C3$/, 'clr', 'C3', 'Clearance greater than Normal'], [/^C4$/, 'clr', 'C4', 'Clearance greater than C3'],
];
function decode(a, p) {
  if (!a.num) return null;
  const out = [];
  const t = a.type, fam = /selfalign/.test(t) ? 'self' : /deepgroove/.test(t) ? 'deep' : /angularcontact/.test(t) ? 'angular' : '';
  const isBearing = /bearing/i.test(p.subName || '') && a.num.length >= 4 && a.num.length <= 5;
  if (isBearing) {
    const ser = a.num.slice(0, -2), code = a.num.slice(-2), s2 = ser.slice(-2);
    const sl = (SERIES[fam] || {})[s2] || (fam ? `Series ${ser}` : `Dimension series ${ser}`);
    out.push([ser, 'series', 'Series ' + ser, sl]);
    const bc = +code; const bore = bc === 0 ? 10 : bc === 1 ? 12 : bc === 2 ? 15 : bc === 3 ? 17 : bc * 5;
    out.push([code, 'bore', 'Bore code ' + code, `Bore ${bore} mm`]);
  } else return null;
  const rest = a.U.slice(a.num.length).split(/[-\s/]+/).filter(Boolean);
  const seen = new Set();
  for (const tok of rest) {
    if (seen.has(tok)) continue; seen.add(tok);
    let hit = SUFFIX.find((s) => s[0].test(tok));
    let m = /^(.+?)(C[34])$/.exec(tok);
    if (!hit && m) { for (const x of [m[1], m[2]]) { const h = SUFFIX.find((s) => s[0].test(x)); out.push(h ? [x, h[1], h[2], h[3]] : [x, 'other', x, 'Manufacturer suffix']); } continue; }
    out.push(hit ? [tok, hit[1], hit[2], hit[3]] : [tok, 'other', tok, 'Manufacturer suffix']);
  }
  return out;
}

// ---------- one record ----------
function record(i) {
  const p = P[i], a = A[i], r = {};
  r.a = [a.clr, a.tapered ? 'k' : 's', a.seal, a.mat, a.cage];
  r.ty = a.canon; r.u = a.u;
  if (a.num) r.n = a.num;
  if (a.series) r.sr = a.series;
  const dc = decode(a, p); if (dc) r.dc = dc;
  // a) variants
  if (a.num) {
    const g = (byBNT.get(`${a.brand}|${a.num}|${a.type}`) || []).filter((j) => /^\d/.test(P[j].part) && !/^\d/.test(A[j].U.charAt(a.num.length)) ).sort((x, y) => A[x].U.length - A[y].U.length || A[x].U.localeCompare(A[y].U));
    if (g.length > 1) { let v = g.slice(0, CAP.variants); if (!v.includes(i)) v = [...v.slice(0, -1), i]; r.v = v.map((j) => [P[j].slug, P[j].part, A[j].clr, A[j].tapered ? 'k' : 's', A[j].seal, A[j].cage]); }
  }
  if (a.dk) {
    // b) same size, other brands
    const same = (byDT.get(`${a.dk}|${a.type}`) || []).filter((j) => A[j].brand !== a.brand);
    if (same.length) {
      const ord = [...same].sort((x, y) => rank(A[x], A[y]) || score(A[y], a) - score(A[x], a) || A[x].U.length - A[y].U.length);
      // best match per brand (score against this product), then the remaining parts of those brands
      const bestBy = new Map();
      for (const j of same) { const b = A[j].brand, c = bestBy.get(b); if (!c || score(A[j], a) > score(A[c], a) || (score(A[j], a) === score(A[c], a) && A[j].U.length < A[c].U.length)) bestBy.set(b, j); }
      const one = [...bestBy.values()].sort((x, y) => rank(A[x], A[y]));
      const oneSet = new Set(one);
      const more = ord.filter((j) => !oneSet.has(j));
      const ob = [...one, ...more].slice(0, CAP.otherBrands);
      r.ob = ob.map((j) => [...row(j), flags(A[j])]); r.ob1 = Math.min(one.length, ob.length);
      r.sb = [[p.slug, p.brand, p.part], ...one.map(row)].sort((x, y) => brandRank(x[1]) - brandRank(y[1]) || x[1].localeCompare(y[1]));
    }
    // c) size series (same brand + type, one per dims)
    if (a.series && /bearing/i.test(p.subName || '')) {
      const re = new RegExp(`^${a.series}\\d\\d(\\D|$)`);
      const cand = (bySer.get(`${a.brand}|${a.series}|${a.type}`) || []).filter((j) => re.test(A[j].U) && A[j].u === a.u);
      const best = new Map();
      for (const j of cand) { const k = A[j].dk; const c = best.get(k); if (j === i) { best.set(k, j); continue; } if (c === i) continue; if (!c || score(A[j], a) > score(A[c], a) || (score(A[j], a) === score(A[c], a) && A[j].U.length < A[c].U.length)) best.set(k, j); }
      const ss = [...best.values()].sort((x, y) => A[x].d - A[y].d || A[x].D - A[y].D);
      if (ss.length > 1) {
        let cut = ss; if (ss.length > CAP.sizeSeries) { const ci = ss.indexOf(i); const s0 = Math.max(0, Math.min(ci - CAP.sizeSeries / 2, ss.length - CAP.sizeSeries)); cut = ss.slice(s0, s0 + CAP.sizeSeries); }
        r.ss = cut.map((j) => [P[j].slug, A[j].num, A[j].dt.replace(' in', ''), P[j].part]);
      }
    }
    // clearance targets (same dims + type, same material / bore / seal; same brand preferred)
    {
      const pool = byDT.get(`${a.dk}|${a.type}`) || [];
      const cl = ['cn', 'c3', 'c4'].map((c) => {
        if (c === a.clr) return 1;
        let best = null, bs = -1;
        for (const j of pool) {
          const b = A[j]; if (b.clr !== c || b.mat !== a.mat || b.tapered !== a.tapered || b.seal !== a.seal) continue;
          const s = (b.brand === a.brand ? 100 : 0) + (b.suffix === a.suffix ? 10 : 0) + (b.cage === a.cage ? 2 : 0) - b.U.length / 100;
          if (s > bs) { bs = s; best = j; }
        }
        return best === null ? 0 : [P[best].slug, P[best].part, A[best].brand === a.brand ? '' : A[best].brand];
      });
      if (cl.filter(Boolean).length > 1) r.cl = cl;
    }
    // e) other bearing types, f) materials  (same dims)
    const sd = (byD.get(a.dk) || []);
    const types = new Map(), mats = new Map();
    for (const j of sd) {
      const b = A[j]; if (j === i) continue;
      if (b.mat === 'steel') { if (b.canon !== a.canon) { if (!types.has(b.canon)) types.set(b.canon, []); types.get(b.canon).push(j); } }
      else if (b.mat !== a.mat) { if (!mats.has(b.mat)) mats.set(b.mat, []); mats.get(b.mat).push(j); }
    }
    if (types.size) r.ot = [...types.entries()].map(([n, l]) => { l.sort((x, y) => rank(A[x], A[y])); return [n, l.length, P[l[0]].slug, P[l[0]].brand, P[l[0]].part]; }).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, CAP.otherTypes);
    if (mats.size) r.mt = [...mats.entries()].map(([m, l]) => { l.sort((x, y) => (A[x].seal === 'o' ? 0 : 1) - (A[y].seal === 'o' ? 0 : 1) || rank(A[x], A[y])); return [m, l.length, P[l[0]].slug, P[l[0]].brand, P[l[0]].part]; }).sort((x, y) => y[1] - x[1]).slice(0, CAP.materials);
    // d) same bore, heavier
    const tb = (byTD.get(`${a.type}|${a.d}|${a.u}`) || []).filter((j) => A[j].dk !== a.dk && A[j].D > a.D);
    if (tb.length) {
      const groups = new Map();
      for (const j of tb) { const k = A[j].dk; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(j); }
      const out = [...groups.entries()].map(([k, l]) => {
        const seenB = new Set(), pick = [];
        l.sort((x, y) => (A[y].brand === a.brand) - (A[x].brand === a.brand) || rank(A[x], A[y]) || score(A[y], a) - score(A[x], a));
        for (const j of l) { if (pick.length >= CAP.sameBorePer) break; if (seenB.has(A[j].brand)) continue; seenB.add(A[j].brand); pick.push(j); }
        const f = pick[0];
        return [A[f].dt, A[f].series ? A[f].series + 'xx' : '', pick.map(row), A[f].D, A[f].w];
      }).sort((x, y) => x[3] - y[3]).slice(0, CAP.sameBoreGroups).map((g) => g.slice(0, 3));
      if (out.length) r.sg = out;
    }
  }
  // g) accessories
  if (a.num && a.brand.toUpperCase() !== 'NILOS') {
    const n = nilos.get(a.num);
    if (n) r.ac = n.slice(0, CAP.accessories).map((j) => [...row(j), A[j].dt, A[j].canon]);
  }
  return r;
}

// ---------- shard + write ----------
const shardKey = (part, len) => (norm(part) + '____').slice(0, len);
const counts2 = new Map();
P.forEach((p) => { const k = shardKey(p.part, 2); counts2.set(k, (counts2.get(k) || 0) + 1); });
const split = [...counts2.entries()].filter(([, n]) => n > SPLIT_OVER).map(([k]) => k);
const splitSet = new Set(split);
const shards = new Map();
P.forEach((p, i) => { const k2 = shardKey(p.part, 2); const k = splitSet.has(k2) ? shardKey(p.part, 3) : k2; if (!shards.has(k)) shards.set(k, []); shards.get(k).push(i); });

fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
let bytes = 0, recs = 0, maxRec = 0;
// added products first, one batch at a time in the indexes; catalog records are made with the catalog only
const made = new Map();
for (const batch of batches()) {
  for (const i of batch) for (const x of indexes) enter(x, i);
  for (const i of batch) made.set(i, record(i));
  for (const i of [...batch].reverse()) for (const x of indexes) leave(x, i);
}
for (const [k, list] of shards) {
  const obj = {};
  for (const i of list) { const rs = JSON.stringify(made.get(i) || record(i)); maxRec = Math.max(maxRec, rs.length); obj[P[i].slug] = rs; recs++; }   // value = JSON text: Hugo parses one record per page, not the whole shard
  const s = JSON.stringify(obj); bytes += s.length;
  fs.writeFileSync(path.join(OUT, `${k}.json`), s);
}
fs.writeFileSync(path.join(OUT, '_split.json'), JSON.stringify(split));
console.log(`related: ${recs} records, ${shards.size} shards, ${(bytes / 1e6).toFixed(1)} MB, avg ${(bytes / recs).toFixed(0)} B, max record ${maxRec} B, split ${JSON.stringify(split)}`);
