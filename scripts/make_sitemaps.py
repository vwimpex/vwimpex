#!/usr/bin/env python3
"""Sitemaps, generated AFTER the Hugo build from the built folder (so only pages that really exist are listed).
usage: python3 scripts/make_sitemaps.py <built_dir> [--base https://vwimpex.com] [--include-noindex]
  --include-noindex: TEST/preview builds (Netlify, HUGO_NOINDEX=true): list pages although they carry noindex
Writes into <built_dir>:
  sitemap-main.xml                         sitemap index (this exact URL is submitted in Search Console); each <sitemap> has the max lastmod of its file
  sitemaps/products-<category>-<n>.xml     products, grouped by category, max 10,000 URLs per file
  sitemaps/categories.xml                  /products/category/<cat> and /<cat>/<sub>
  sitemaps/brands.xml                      /brands and /brand/<slug>
  sitemaps/hubs.xml                        listing hubs (data/catalog/hubs.json): /products/category/<cat>/<sub>/brand/<brand>[/<size>]
  sitemaps/pages.xml                       home + info pages
Rules: only URLs whose built file exists, whose <link rel=canonical> is the URL itself and that carry no noindex.
 No changefreq / priority. <lastmod> is a real change date (never the build date), details in docs/sitemap-lastmod.md:
  catalog product = data/catalog/lastmod-state.json (the date moves only when the record's hash changes, scripts/lastmod_state.py);
                    a record that was edited without updating the state file gets its data file's last git commit date (and a warning)
  CMS product     = last git commit of content/product/<slug>.md
  category / sub-category / brand / hub page = newest date of its products (none: last git commit of its source file)
  other page      = last git commit of content/<page>.md.   When no real date is known, <lastmod> is left out.
 Launch switch (once): data/catalog/meta.json "launchDate" (YYYY-MM-DD, "" = off). When set, no lastmod is older than it.
Utility pages are left out (not search landing pages): getQuote (robots Disallow), signin, signup, search, thank-you, 404."""
import os, sys, re, json, glob, html, subprocess, collections, datetime, concurrent.futures as cf
from xml.sax.saxutils import escape
import yaml
HERE = os.path.dirname(os.path.abspath(__file__)); SITE = os.path.join(HERE, '..'); sys.path.insert(0, HERE)
import lastmod_state
MAX = 10000
SKIP = {'getQuote', 'signin', 'signup', 'search', 'thank-you', '404'}
out = next(a for a in sys.argv[1:] if not a.startswith('--'))
base = sys.argv[sys.argv.index('--base') + 1] if '--base' in sys.argv else None
if not base:
    m = re.search(r'^baseURL\s*=\s*"([^"]+)"', open(SITE + '/config/_default/hugo.toml').read(), re.M); base = m.group(1)
base = base.rstrip('/')
INCL = '--include-noindex' in sys.argv
norm = lambda s: re.sub(r'[^a-z0-9]', '', (s or '').lower())
CANON = re.compile(rb'<link[^>]*?rel=["\']?canonical["\']?[^>]*?href=["\']?([^"\' >]+)|<link[^>]*?href=["\']?([^"\' >]+)["\']?[^>]*?rel=["\']?canonical')
NOINDEX = re.compile(rb'<meta[^>]*name=["\']?robots["\']?[^>]*noindex', re.I)
def inspect(path):
    """-> (canonical url or None, noindex) from the first 16 KB of a built page"""
    try: head = open(path, 'rb').read(16384)
    except OSError: return None, False
    m = CANON.search(head)
    return (html.unescape((m.group(1) or m.group(2)).decode()) if m else None), bool(NOINDEX.search(head))

# ---------- git dates of source files ----------
dirty = {l[3:] for l in subprocess.run(['git', '-C', SITE, 'status', '--porcelain', '-uall'], capture_output=True, text=True).stdout.splitlines()}
def file_date(rel):
    p = os.path.join(SITE, rel)
    if not os.path.exists(p): return None
    if rel in dirty: return datetime.date.fromtimestamp(os.path.getmtime(p)).isoformat()   # uncommitted edit
    d = subprocess.run(['git', '-C', SITE, 'log', '-1', '--format=%cs', '--', rel], capture_output=True, text=True).stdout.strip()
    return d or None
mx = lambda *ds: max((d for d in ds if d), default=None)
LAUNCH = json.load(open(SITE + '/data/catalog/meta.json')).get('launchDate')
if LAUNCH and (not re.fullmatch(r'\d{4}-\d{2}-\d{2}', LAUNCH) or LAUNCH > datetime.date.today().isoformat()):
    sys.exit(f'meta.json launchDate must be YYYY-MM-DD and not in the future, got {LAUNCH!r}')
if subprocess.run(['git', '-C', SITE, 'rev-parse', '--is-shallow-repository'], capture_output=True, text=True).stdout.strip() == 'true':
    print('WARNING: shallow git clone: file dates (CMS products, pages) may all show the last commit', file=sys.stderr)

# ---------- products ----------
state = lastmod_state.load(SITE)
# CMS products: a file wins over the catalog record with the same slug, its date is the file's last git commit
cms = {}
for f in glob.glob(SITE + '/content/product/*.md'):
    if f.endswith('_index.md'): continue
    fm = yaml.safe_load(open(f, encoding='utf-8').read().split('---')[1]) or {}
    if fm.get('draft'): continue
    slug = fm.get('slug') or os.path.basename(f)[:-3]
    cms[slug] = dict(fm, slug=slug, lm=file_date(os.path.relpath(f, SITE)))
recs = []; stale = 0; datadate = {}
for f in sorted(glob.glob(SITE + '/data/products/*.json')):
    cat = os.path.basename(f)[:-5]
    for p in json.load(open(f)):
        if p['slug'] in cms: continue
        st = state.get(p['slug'])
        if st and st[0] == lastmod_state.rec_hash(p): lm = st[1]
        else:   # record changed (or new) but the state file was not updated: the data file's own date
            if cat not in datadate: datadate[cat] = file_date(os.path.relpath(f, SITE))
            lm = datadate[cat]; stale += 1
        recs.append((cat, p, lm))
recs += [(p.get('cat') or 'other', p, p['lm']) for p in cms.values()]
print(f'{len(recs)} product records ({len(cms)} from the CMS); checking built pages in {out}/product ...')
def check(r):
    c, noidx = inspect(f"{out}/product/{r[1]['slug']}.html")
    return r, c, noidx
stats = collections.Counter(); prod = collections.defaultdict(list)
with cf.ThreadPoolExecutor(16) as ex:
    for (cat, p, lm), c, noidx in ex.map(check, recs, chunksize=500):
        url = f"{base}/product/{p['slug']}"
        if c is None: stats['skipped: no built page'] += 1; continue
        if c != url: stats['skipped: canonical is another URL'] += 1; continue
        if noidx and not INCL: stats['skipped: noindex'] += 1; continue
        if not lm: stats['product without a date (lastmod left out)'] += 1
        prod[cat].append((p.get('id') or 10**9, p['slug'], lm))
if stale: stats['catalog records newer than lastmod-state.json (data file date used; run scripts/lastmod_state.py)'] = stale

# newest product date per category / sub-category / brand / hub (from ALL records, not only the built product pages:
# a sample build still lists every product on its category, brand and hub pages)
newest_cat, newest_sub, newest_brand, newest_hub, newest_more = {}, {}, {}, {}, {}
def put(d, k, lm): d[k] = mx(d.get(k), lm)
H = json.load(open(SITE + '/data/catalog/hubs.json')) if os.path.exists(SITE + '/data/catalog/hubs.json') else {}
hubs = H.get('hubs', {})
by_pair = {(h['cat'], h['sub'], h['bkey']): hid for hid, h in hubs.items() if 'parent' not in h}
by_slug = {sl: hid for hid, h in hubs.items() for sl in h.get('slugs', ())}
more_of = {sl: b for b, ls in H.get('more', {}).items() for sl in ls}
for cat, p, lm in recs:
    if p['slug'] in more_of: put(newest_more, more_of[p['slug']], lm)
    put(newest_brand, norm(p.get('brand')), lm)
    if p.get('unlisted'): continue
    put(newest_cat, cat, lm)
    if p.get('sub'): put(newest_sub, (cat, p['sub']), lm)
    for hid in (by_pair.get((cat, p.get('sub'), norm(p.get('brand')))), by_slug.get(p['slug'])):
        if hid: put(newest_hub, hid, lm)

files = []   # (name, [(url, lastmod)])
for cat in sorted(prod):
    rows = sorted(prod[cat])   # by id: new products are appended, so only the last file of a category changes
    for n, i in enumerate(range(0, len(rows), MAX), 1):
        files.append((f'sitemaps/products-{cat}-{n}.xml', [(f'{base}/product/{s}', lm) for _, s, lm in rows[i:i + MAX]]))

# ---------- categories / brands / pages (scanned from the built folder) ----------
catsrc = {}; subsrc = {}
for f in glob.glob(SITE + '/data/categories/*.yaml'):
    c = yaml.safe_load(open(f)); d = file_date(os.path.relpath(f, SITE)); catsrc[c['slug']] = d
    for s in c['subcategories']: subsrc[(c['slug'], s['slug'])] = d
brandsrc = {}
for f in glob.glob(SITE + '/content/brand/*.md'):
    if f.endswith('_index.md'): continue
    fm = yaml.safe_load(open(f).read().split('---')[1])
    if fm.get('draft'): continue   # hidden brand: no page, not in the sitemap
    brandsrc[fm.get('slug') or os.path.basename(f)[:-3]] = (norm(fm['title']), file_date(os.path.relpath(f, SITE)))
def walk():
    for root, dirs, fs in os.walk(out):
        rel = os.path.relpath(root, out)
        if rel == '.': dirs[:] = [d for d in dirs if d not in ('product', 'pdata', 'sitemaps')]
        dirs[:] = [d for d in dirs if d not in ('css', 'js', 'images', 'data', 'search', 'admin', 'fonts')]
        for f in fs:
            if f.endswith('.html'): yield os.path.join(root, f)
cat_rows, brand_rows, page_rows, hub_rows = [], [], [], []
for path in sorted(walk()):
    rel = os.path.relpath(path, out)
    if re.search(r'(^|/)page/\d+\.html$', rel): continue   # pages 2..N of a listing: self-canonical but not sitemap material
    c, noidx = inspect(path)
    if rel[:-5].split('/')[-1] in SKIP and rel.count('/') == 0: continue
    if (noidx and not INCL) or not c: stats['skipped: noindex or no canonical (non-product page)'] += 1; continue
    if not c.startswith(base):
        stats['skipped: canonical on another host'] += 1; continue
    u = c; pth = u[len(base):] or '/'
    if rel.startswith('product/') or pth.endswith('/index'): continue
    parts = [x for x in pth.split('/') if x]
    if parts[:2] == ['products', 'category'] and len(parts) in (3, 4):
        cat = parts[2]; sub = parts[3] if len(parts) == 4 else None
        lm = (newest_sub.get((cat, sub)) or subsrc.get((cat, sub))) if sub else (newest_cat.get(cat) or catsrc.get(cat))
        cat_rows.append((u, lm))
    elif parts[:2] == ['products', 'category'] and len(parts) in (6, 7) and parts[4] == 'brand':
        hid = '/'.join(parts[2:])
        if hid not in hubs: stats['skipped: hub page not in hubs.json ' + pth] += 1; continue
        hub_rows.append((u, newest_hub.get(hid) or subsrc.get((parts[2], parts[3]))))
    elif parts[:1] == ['brand'] and len(parts) == 2:
        key, d = brandsrc.get(parts[1], (None, None)); brand_rows.append((u, newest_brand.get(key) or d))
    elif parts[:1] == ['brand'] and len(parts) == 3 and parts[2] == 'more':
        brand_rows.append((u, newest_more.get(parts[1])))
    elif parts == ['brands']:
        brand_rows.append((u, None))   # date filled below (newest brand)
    elif len(parts) <= 1:
        src = 'content/_index.md' if not parts else f'content/{parts[0]}.md'
        page_rows.append((u if parts else base + '/', file_date(src)))
    else: stats['skipped: unclassified ' + pth] += 1
b_new = mx(*[lm for _, lm in brand_rows]) or file_date('content/brands.md')
brand_rows = [(u, b_new if u.endswith('/brands') else lm) for u, lm in brand_rows]
for name, rows in (('sitemaps/pages.xml', page_rows), ('sitemaps/categories.xml', cat_rows), ('sitemaps/hubs.xml', hub_rows), ('sitemaps/brands.xml', brand_rows)):
    if rows: files.append((name, sorted(rows)))

# ---------- write ----------
os.makedirs(out + '/sitemaps', exist_ok=True)
for f in glob.glob(out + '/sitemaps/*.xml') + glob.glob(out + '/sitemap*.xml*'): os.remove(f)
index = []; report = []; perfile = []; alldates = collections.Counter(); total = 0
if LAUNCH: files = [(n, [(u, mx(lm, LAUNCH)) for u, lm in rows]) for n, rows in files]   # launch switch: nothing older than the launch
for name, rows in files:
    assert len(rows) <= MAX and len({u for u, _ in rows}) == len(rows), name
    with open(f'{out}/{name}', 'w', encoding='utf-8') as fh:
        fh.write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n')
        fh.writelines(f'<url><loc>{escape(u)}</loc>' + (f'<lastmod>{lm}</lastmod>' if lm else '') + '</url>\n' for u, lm in rows)
        fh.write('</urlset>\n')
    m = mx(*[lm for _, lm in rows]); index.append((f'{base}/{name}', m)); report.append((name, len(rows), m)); total += len(rows)
    d = collections.Counter(lm or '(none)' for _, lm in rows); alldates.update(d); perfile.append((name, d))
with open(out + '/sitemap-main.xml', 'w') as fh:
    fh.write('<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n')
    fh.writelines(f'<sitemap><loc>{escape(u)}</loc>' + (f'<lastmod>{m}</lastmod>' if m else '') + '</sitemap>\n' for u, m in index)
    fh.write('</sitemapindex>\n')
w = max((len(n) for n, _, _ in report), default=0)
print('\nURLs per file:'); [print(f'  {n:<{w}}  {c:>6}  max lastmod {m}') for n, c, m in report]
print(f'total: {total} URLs in {len(files)} files + sitemap-main.xml')
print('lastmod distribution per file:'); [print(f'  {n:<{w}}  ' + '  '.join(f'{k}: {v}' for k, v in sorted(d.items()))) for n, d in perfile]
print('lastmod distribution, all files:'); [print(f'  {d}  {c:>7}  {100*c/max(total, 1):5.1f}%') for d, c in sorted(alldates.items())]
if stats: print('not listed / warnings:'); [print(f'  {c:>7}  {k}') for k, c in sorted(stats.items())]
