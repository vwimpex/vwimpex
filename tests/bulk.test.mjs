// Tests for the Bulk Upload page's logic (static/admin/bulk/core.js + publish.js).   run: node --test tests/bulk.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const bulk = path.join(root, 'static/admin/bulk');
// the files are plain browser scripts: run them as the page does
for (const f of ['vendor/xlsx.full.min.js', 'vendor/js-yaml.min.js', 'core.js', 'publish.js']) vm.runInThisContext(fs.readFileSync(path.join(bulk, f), 'utf8'), { filename: f });
const RULES = JSON.parse(fs.readFileSync(path.join(bulk, 'rules.json'), 'utf8'));
const { XLSX, jsyaml, VWBulk, VWPublish } = globalThis;
const B = VWBulk.create(RULES, XLSX, jsyaml);
const bytes = (s) => new TextEncoder().encode(s);

const META = {
  categories: [
    { slug: 'special-bearings', name: 'Special Bearings', subs: [['cam-follower', 'Cam Followers', ['Cam Follower', 'Cam Followers']]] },
    { slug: 'power-transmission', name: 'Power Transmission', subs: [] },
  ],
  brands: { sit: ['SIT', 1, 0, 1], ghost: ['GHOST', 1, 1, 0] },
  brandSlugs: ['sit', 'ghost'], cms: [], redirects: [],
};
const site = () => {
  const s = B.siteFrom(META);
  B.addBrand(s, 'sit', { p: [['onsite-1', 'old-onsite-1', 'special-bearings']], taken: ['sit-special-bearings-ab1'] });
  return s;
};
const HEAD = 'BRAND,PART NO,CATEGORY,SUB CATEGORY,MRP,WIDTH,WIDTH MEASURE UNITS';
const check = (csv, s = site(), parents) => B.check(B.parse('t.csv', bytes(csv)), s, parents);
const codes = (result, level) => [...result.file, ...result.rows.flatMap((r) => r.found)].filter((f) => f.level === level).map((f) => f.code).filter((c) => c !== 'column_missing').sort();

test('files are refused by content, size and type', () => {
  const refused = (name, data, re) => assert.throws(() => B.parse(name, data), re);
  refused('a.txt', bytes('BRAND,PART NO\n'), /only \.xlsx and \.csv/);
  refused('a.csv', bytes('%PDF-1.7\n'), /not a CSV/);
  refused('a.xlsx', bytes('%PDF-1.7\n'), /not a readable Excel/);
  refused('a.xlsx', bytes(HEAD), /not a readable Excel/);
  refused('a.csv', bytes('<html></html>'), /HTML or XML/);
  refused('a.csv', new Uint8Array(RULES.maxBytes + 1).fill(97), /limit is 10 MB/);
  refused('a.csv', bytes('hello,world\n1,2\n'), /no header row/);
});

test('xlsx: header on row 3, d and D differ, numbers are read', () => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Price list'], [], ['Make', 'Bearing No', 'Main Category', 'Type', 'd', 'D', 'Rate'], ['SIT', 'CD 2', 'Special Bearings', 'Cam Follower', 12, 30.5, '1,250']]), 'S');
  const r = B.check(B.parse('t.xlsx', new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }))), site());
  assert.equal(r.counts.ERROR, 0);
  assert.deepEqual([r.rows[0].rec.di, r.rows[0].rec.do, r.rows[0].rec.price, r.rows[0].slug, r.rows[0].status], ['12 mm', '30.5 mm', 1250, 'sit-special-bearings-cd-2', 'new']);
});

test('errors: duplicates, empty, not a number, hsn, moq, url', () => {
  const r = check(`${HEAD},HSN,MOQ,Datasheet
SIT,A,Special Bearings,Cam Follower,1,,,,,
SIT, a ,Special Bearings,Cam Follower,1,,,,,
,B,Nope,Cam Follower,x,wide,cm,12,1.5,file.pdf`);
  assert.deepEqual(codes(r, 'ERROR'), ['bad_hsn', 'bad_url', 'brand_empty', 'category_unknown', 'duplicate_part', 'not_a_number', 'not_a_number', 'not_whole', 'unit_unknown']);
  assert.deepEqual(r.rows.map((x) => x.status), ['new', 'error', 'error']);
});

test('update, new brand, taken slug, new sub-category with a chosen parent', () => {
  const csv = `${HEAD}
SIT,ONSITE-1,Special Bearings,Cam Follower,0,,
SIT,AB1,Special Bearings,Cam Follower,5,,
NewCo,N1,Special Bearings,Timing Pulleys,5,,
NewCo,N2,Special Bearings,Timing Pulleys,5,,`;
  const s = site();
  const r = check(csv, s);
  assert.deepEqual(r.rows.map((x) => [x.status, x.slug]), [['update', 'old-onsite-1'], ['new', 'sit-special-bearings-ab1-2'], ['new', 'newco-special-bearings-n1'], ['new', 'newco-special-bearings-n2']]);
  assert.equal(r.subs.length, 1);
  assert.deepEqual([r.subs[0].slug, r.subs[0].parent, r.subs[0].rows], ['timing-pulleys', 'special-bearings', [4, 5]]);
  const moved = check(csv, s, { [r.subs[0].key]: 'power-transmission' });
  assert.equal(moved.rows[2].slug, 'newco-power-transmission-n1');
  assert.equal(moved.rows[2].rec.cat, 'power-transmission');
});

test('an update keeps every value the sheet does not give', () => {
  const base = B.fromCatalog({ brand: 'SIT', part: 'ONSITE-1', cat: 'special-bearings', sub: 'cam-follower', w: '9 mm', price: '50', lm: '2020-01-01', unlisted: true });
  const r = check(`${HEAD}\nsit,onsite-1,Special Bearings,Cam Follower,,12,MM`);
  const fm = B.front(r.rows[0].rec, r.rows[0].slug, base);
  assert.deepEqual([fm.title, fm.w, fm.price, fm.unlisted, fm.moq, fm.name], ['SIT - ONSITE-1', '12 mm', 50, true, undefined, undefined]);
});

test('markdown: values survive the round trip', () => {
  const fm = { entry_type: 'product', title: 'A - "B": #1', slug: 'a-b', part: '007', price: 0.5, desc: 'line 1\nline 2 <b>' };
  assert.deepEqual(B.readMarkdown(B.markdown(fm)).fm, fm);
});

test('adding a sub-category to the real category file', () => {
  const src = fs.readFileSync(path.join(root, 'data/categories/special-bearings.yaml'), 'utf8');
  const out = B.addSubcategories(src, [{ name: 'Test: Pulleys', slug: 'test-pulleys' }]);
  const a = jsyaml.load(src), b = jsyaml.load(out);
  assert.deepEqual(b.subcategories, [...a.subcategories, { name: 'Test: Pulleys', slug: 'test-pulleys' }]);
  assert.ok(out.startsWith(src.trimEnd()), 'the rest of the file is untouched');
  assert.equal(B.addSubcategories(out, [{ name: 'x', slug: 'test-pulleys' }]), out);
  assert.equal(jsyaml.load(B.addSubcategories('name: X\nsubcategories: []\nweight: 1\n', [{ name: 'Y', slug: 'y' }])).subcategories.length, 1);
});

test('the pdata shard is the one build_pdata.py writes', () => {
  const py = execFileSync('python3', ['-c', 'import sys;sys.argv=["x"];h=0x811c9dc5\nfor b in "skf-ball-bearings-6205".encode(): h=((h^b)*0x01000193)&0xffffffff\nprint("%03x"%(h%4096))']).toString().trim();
  assert.equal(B.pdataShard('skf-ball-bearings-6205'), py);
});

test('same result as scripts/import_sheet.py on the same sheet', () => {
  const csv = `${HEAD},Cage,Seal,HSN,GST,d,Wt,Availability,Name
SIT,ONSITE-1,Special Bearings,Cam Follower,"1,250",7/8 inch,,Brass,n/a,84821010,18%,12,0,1,"SIT ONSITE-1 HTD PULLEY FOR V BELTS & BARS"
NewCo,.N1,special-bearings,TIMING PULLEYS & BARS,0,.5,,,,12,x,,abc,0,
SIT,AB1,Special Bearings,Cam Follower,10,10,cm,,,,,"1,5",2,0,
SIT,  Q  1,Special Bearings,CAM FOLLOWER,10,10,,,,,,,,2 WEEKS,SIT Q 1 (NEW) O'RING
`;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vwbulk-'));
  fs.writeFileSync(path.join(tmp, 'p.csv'), csv);
  const stub = `
import json,sys
sys.path.insert(0, ${JSON.stringify(path.join(root, 'scripts'))})
import import_sheet as imp
from bulk_site import cat_maps, norm
M=json.loads(${JSON.stringify(JSON.stringify(META))})
catmap,submap=cat_maps(M['categories'])
site={'catmap':catmap,'submap':submap,'brands':{k:{'title':v[0],'page':bool(v[1]),'hidden':bool(v[2])} for k,v in M['brands'].items()},'brand_slugs':set(M['brandSlugs']),
      'parts':{('sit','onsite-1'):[{'slug':'old-onsite-1','cat':'special-bearings','cms':False,'rec':None}]},'slugs':{'old-onsite-1','sit-special-bearings-ab1'}}
imp.check(sys.argv[1], out_root=sys.argv[2], site=site)
`;
  execFileSync('python3', ['-c', stub, path.join(tmp, 'p.csv'), tmp]);
  const summary = JSON.parse(fs.readFileSync(path.join(tmp, 'imports/reports/p-summary.json'), 'utf8'));
  const r = check(csv);
  assert.deepEqual(r.counts, summary.counts);
  for (const level of Object.keys(r.counts)) {
    const by = {};
    for (const f of [...r.file, ...r.rows.flatMap((x) => x.found)]) if (f.level === level) by[f.code] = (by[f.code] || 0) + 1;
    assert.deepEqual(by, summary.by_code[level], level);
  }
  const dir = path.join(tmp, 'imports/staging/p/content/product');
  const good = r.rows.filter((x) => x.status !== 'error');
  assert.deepEqual(fs.readdirSync(dir).sort(), good.map((x) => x.slug + '.md').sort());
  for (const x of good) assert.equal(B.markdown(B.front(x.rec, x.slug, null)), fs.readFileSync(path.join(dir, x.slug + '.md'), 'utf8'));
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('the template is served and recognised', () => {
  const a = fs.readFileSync(path.join(root, 'templates/product-import-template.xlsx'));
  const served = fs.readFileSync(path.join(bulk, 'product-import-template.xlsx'));
  const p = B.parse('t.xlsx', new Uint8Array(served));
  assert.deepEqual(Object.keys(p.cols).sort(), Object.keys(B.FIELDS).sort());
  assert.equal(a.length, served.length);
});

test('ALL CAPS names become title case; brand, part, "&" and codes stay', () => {
  assert.equal(B.titleCase('TIMING PULLEYS & BARS'), 'Timing Pulleys & Bars');
  assert.equal(B.titleCase('HTD PULLEYS FOR V BELTS'), 'HTD Pulleys for V Belts');
  assert.equal(B.titleCase('SIT PBD34L075 TIMING PULLEY', ['SIT', 'PBD34L075']), 'SIT PBD34L075 Timing Pulley');
  assert.equal(B.titleCase('Cam followers XL'), 'Cam followers XL');
  const r = check(`BRAND,PART NO,CATEGORY,SUB CATEGORY,Availability\nSIT,PBD34L075,SPECIAL BEARINGS,TIMING PULLEYS & BARS,1\nSIT,X2,SPECIAL BEARINGS,TIMING PULLEYS & BARS,0\nSIT,X3,SPECIAL BEARINGS,TIMING PULLEYS & BARS,2 weeks`);
  assert.equal(B.front(r.rows[0].rec, r.rows[0].slug).name, 'SIT PBD34L075 Timing Pulleys & Bars');
  assert.equal(r.subs[0].name, 'Timing Pulleys & Bars');
  assert.equal(r.subs[0].slug, 'timing-pulleys-bars');
  assert.deepEqual(r.rows.map((x) => x.rec.availability), ['In stock', 'On request', '2 weeks']);
  assert.match(B.addSubcategories('name: X\nsubcategories: []\n', r.subs), /name: Timing Pulleys & Bars/);
});

test('warning text for a size without a unit', () => {
  const r = check(`${HEAD}\nSIT,Z,Special Bearings,Cam Follower,1,21,`);
  assert.ok(r.rows[0].found.some((f) => f.message === 'Width (21) has no unit - MM assumed'));
});

// ---------- publishing through Git Gateway (fake API) ----------
function fakeGitHub(files, { branches = ['main'] } = {}) {
  const calls = [];
  const fetch = async (url, o) => {
    const u = url.replace('/.netlify/git/github', ''), method = o.method || 'GET', body = o.body && JSON.parse(o.body);
    calls.push({ method, u, body });
    const ok = (x) => ({ ok: true, status: 200, json: async () => x });
    const no = () => ({ ok: false, status: 404, json: async () => ({}) });
    if (u.startsWith('/branches/')) return branches.includes(decodeURIComponent(u.slice(10))) ? ok({ commit: { sha: 'c0', commit: { tree: { sha: 't-root' } } } }) : no();
    if (u === '/git/trees/t-root') return ok({ tree: [{ path: 'content', sha: 't-content' }] });
    if (u === '/git/trees/t-content') return ok({ tree: [{ path: 'product', sha: 't-product' }] });
    if (u === '/git/trees/t-product') return ok({ tree: Object.keys(files).filter((f) => f.startsWith('content/product/')).map((f) => ({ path: f.slice(16) })) });
    if (u.startsWith('/contents/')) { const f = decodeURIComponent(u.slice(10).split('?')[0]); return f in files ? ok({ content: Buffer.from(files[f]).toString('base64') }) : no(); }
    if (u === '/git/trees') return ok({ sha: 't' + calls.length });
    if (u === '/git/commits') return ok({ sha: 'c' + calls.length });
    if (u.startsWith('/git/refs')) return ok({});
    return no();
  };
  return { fetch, calls };
}
const CATFILE = 'name: Special Bearings\nslug: special-bearings\nsubcategories:\n- name: Cam Follower\n  slug: cam-follower\n';
const run = async ({ csv, files = {}, rules = RULES, branch = 'main', branches }) => {
  const s = site(), result = check(csv, s);
  const gh = fakeGitHub({ 'data/categories/special-bearings.yaml': CATFILE, ...files }, { branches });
  const backend = VWPublish.gateway({ branch, token: async () => 'tok', fetch: gh.fetch });
  const out = await VWPublish.publish({ B, rules, backend, items: result.rows, subs: result.subs, site: s, fileName: 's.csv', catalogRecord: async () => ({ brand: 'SIT', part: 'ONSITE-1', cat: 'special-bearings', w: '9 mm' }) });
  return { out, calls: gh.calls };
};
const SHEET = `${HEAD}
SIT,ONSITE-1,Special Bearings,Cam Follower,5,,
NewCo,N1,Special Bearings,Timing Pulleys,5,,`;

test('publish: one commit with products, new brand and category; the branch moves once', async () => {
  const { out, calls } = await run({ csv: SHEET });
  const trees = calls.filter((c) => c.u === '/git/trees' && c.method === 'POST');
  assert.equal(trees.length, 1);
  assert.deepEqual(trees[0].body.tree.map((x) => x.path), ['content/brand/newco.md', 'data/categories/special-bearings.yaml', 'content/product/old-onsite-1.md', 'content/product/newco-special-bearings-n1.md']);
  assert.match(trees[0].body.tree[2].content, /w: "9 mm"/);
  assert.equal(calls.find((c) => c.u === '/git/commits').body.message, 'Bulk upload: s.csv (2 products)');
  assert.deepEqual(calls.filter((c) => c.method === 'PATCH').map((c) => [c.u, c.body.force]), [['/git/refs/heads/main', false]]);
  assert.deepEqual([out.created, out.updated, out.commits], [1, 1, 1]);
});

test('publish: parts of commitSize, still one branch update; a missing test branch is created', async () => {
  const { calls } = await run({ csv: SHEET, rules: { ...RULES, commitSize: 1 }, branch: 'bulk-test' });
  assert.deepEqual(calls.filter((c) => c.u === '/git/commits').map((c) => c.body.message), ['Bulk upload: s.csv (1 products) part 1/2', 'Bulk upload: s.csv (1 products) part 2/2']);
  assert.equal(calls.filter((c) => c.method === 'PATCH').length, 0);
  assert.equal(calls.at(-1).body.ref, 'refs/heads/bulk-test');
});

test('publish is blocked over the limit and nothing is written', async () => {
  const s = site(), result = check(SHEET, s);
  const gh = fakeGitHub({ 'content/product/a.md': '---\n---\n', 'content/product/b.md': '---\n---\n' });
  const backend = VWPublish.gateway({ branch: 'main', token: async () => 't', fetch: gh.fetch });
  await assert.rejects(VWPublish.publish({ B, rules: { ...RULES, maxCmsProducts: 3 }, backend, items: result.rows, subs: result.subs, site: s, fileName: 'x' }), /2 CMS products exist and this would add 2; the safe limit is 3/);
  assert.equal(gh.calls.filter((c) => c.method !== 'GET').length, 0);
});
