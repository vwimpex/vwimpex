"""Builds data/products/<category>.json from the admin export (+ crawl slugs when available).
usage: build_products.py export.csv site_dir [crawl_slugs.json] [--only=<cat-slug>]
       build_products.py --from-data site_dir      no export: rebuild everything derived (brand lists, search index, lastmod-state) from the
                                                  current data/products + data/catalog/old-site-extra.json "manual" (adds those records if missing)
Both modes also add the records of data/catalog/imports/*.json (approved bulk imports)."""
import csv, sys, json, re, collections, yaml, os
exp, site = sys.argv[1], sys.argv[2]
FROM_DATA = exp == '--from-data'
def _order(d):   # --from-data: remember the row order of existing generated files (slug -> position), so a rebuild only appends new rows
    o = {}
    if FROM_DATA and os.path.isdir(d):
        for f in os.listdir(d):
            if f.endswith('.json'): o[f] = {(r.split('\t', 1)[0] if isinstance(r, str) else r[0]): i for i, r in enumerate(json.load(open(os.path.join(d, f))))}
    return o
def _keep(order, name, rows):
    o = order.get(name)
    return rows if not o else sorted(rows, key=lambda r: o.get(r.split('\t', 1)[0] if isinstance(r, str) else r[0], 1 << 30))
crawl_path = next((a for a in sys.argv[3:] if not a.startswith('--') and os.path.exists(a)), None)
only = next((a.split('=',1)[1] for a in sys.argv[3:] if a.startswith('--only=')), None)
norm = lambda s: re.sub(r'[^a-z0-9]', '', (s or '').lower())
def sl(s):
    s = re.sub(r"[./'\"()+,®*#]", '', s.lower());   # '#' too, like the old site (205S-HYB#1 -> 205s-hyb1)
    return re.sub(r'[^a-z0-9]+', '-', s).strip('-')
import glob as _g
cats = sorted((yaml.safe_load(open(f)) for f in _g.glob(site + '/data/categories/*.yaml')), key=lambda c: c.get('weight', 0))
crawl = json.load(open(site + '/data/catalog/categories.json'))
catmap, submap = {}, {}
for c in cats:
    catmap[norm(c['name'])] = c['slug']
    for s in c['subcategories']:
        h1 = (crawl.get(f"/products/category/{c['slug']}/{s['slug']}", {}).get('h1') or '').split('/')[-1].strip()
        for n in {s['name'], h1, s.get('heading') or ''} - {''}:
            if n: submap.setdefault((c['slug'], norm(n)), set()).add(s['slug'])
catmap.update({norm('Seals/Snap Rings'): 'sealssnap-rings', norm('Roller and Inline Skates Accessories'): 'roller-and-inline-skates-accessories'})
# Old-site slugs: data/catalog/product-slugs.json = [[slug, "cat/sub", brand, part, img], ...]
# (made once from the storefront crawl by scripts/slugs_from_crawl.py)
# data/catalog/redirects.json {old slug: target slug}: URLs the old site redirected (duplicates) – no page, only a redirect
redirects = json.load(open(site + '/data/catalog/redirects.json')) if os.path.exists(site + '/data/catalog/redirects.json') else {}
# data/catalog/old-site-extra.json: products live on the old site (in its sitemap) but not in its category/brand lists
#   ids: {admin serial no.: old slug}, manual: full records of products missing from the admin export
extra = json.load(open(site + '/data/catalog/old-site-extra.json')) if os.path.exists(site + '/data/catalog/old-site-extra.json') else {}
extra_ids = {int(k): v for k, v in extra.get('ids', {}).items()}
real = {}; crawl_titles = {}
if crawl_path:
    for slug, key, brand, part, img in json.load(open(crawl_path)):
        if slug in redirects: continue
        cat, _, sub = key.partition('/')
        crawl_titles[slug] = f"{brand} - {part}"
        real.setdefault((norm(brand), norm(part), cat), []).append((slug, sub, img))
NA = {'', 'n/a', 'na', '-', 'none', 'null'}
clean = lambda v: '' if (v or '').strip().lower() in NA else re.sub(r'(&nbsp;|\u00a0)+', ' ', v).strip()
num = lambda v: v if v not in ('', '0', '0.0') else ''
include_hidden = '--include-hidden' in sys.argv
out = collections.defaultdict(list); stats = collections.Counter(); used = set()
rows = [] if FROM_DATA else [r for r in csv.DictReader(open(exp, encoding='utf-8'))]
if FROM_DATA:
    for f in sorted(_g.glob(site + '/data/products/*.json')):
        for p in json.load(open(f)): out[p['cat']].append(p); used.add(p['slug'])

def record(r, cat, slug, sub, img, unlisted=False):
    brand, part = r['BRAND'].strip(), r['PART NO'].strip()
    part = part.replace('\\n', 'N').replace('\\"', '"').replace("\\'", "'")   # export escapes: SS-SBLF202\\n → SS-SBLF202N, 1/4\\" → 1/4"
    def dim(v, u):
        v = num(re.sub(r'^(\d+),(\d+)$', r'\1.\2', (v or '').strip()))   # "673,1" → "673.1"
        return f"{v} {u.strip().lower() or 'mm'}" if v else ''
    p = {'id': int(r['SERIAL NO.']), 'slug': slug, 'cat': cat, 'sub': sub, 'subName': r['SUB CATEGORY'].strip(),
         'brand': brand, 'part': part, 'desc': clean(r['DESCRIPTION']), 'tech': clean(r['TECHNICAL DETAILS']),
         'di': dim(r['INNER DIAMETER'], r['INNER DIAMETER  MEASURE UNITS']), 'do': dim(r['OUTER DIAMETER'], r['OUTER DIAMETER MEASURE UNITS']),
         'w': dim(r['WIDTH'], r['WIDTH MEASURE UNITS']), 'l': dim(r['LENGTH'], r['LENGTH  MEASURE UNITS']),
         'kg': num(r['WEIGHT']), 'cage': clean(r['CAGE']), 'seal': clean(r['SEAL']), 'bore': clean(r['BORE']),
         'lub': clean(r['LUBRICATION']), 'moq': num(r['MINIMUM ORDER QTY']), 'hsn': r['HSN CODE'].strip(),
         'lm': next((v.strip()[:10] for k, v in r.items() if re.search(r'updated|modified', k or '', re.I) and re.match(r'\s*\d{4}-\d\d-\d\d', v or '')), ''),
         'price': num(r['MRP'].strip()), 'pdf': r['PDF Link'].strip() if r['PDF Link'].strip() not in ('', 'N/A') else '', 'img': img}
    if unlisted: p['unlisted'] = True   # page + sitemap + search, but not in category/brand lists (like the old site)
    out[cat].append({k: v for k, v in p.items() if v not in ('', None)})

# index of old-site slugs by (brand, part) for the category-independent fallback
by_bp = collections.defaultdict(list)
for (b, pn, c), lst in real.items():
    for x in lst: by_bp[(b, pn)].append((x[0], x[1], x[2], c))
pending = []
for r in rows:   # pass 1: exact brand + part + category
    cat = catmap.get(norm(r['CATEGORY']))
    if not cat or (only and cat != only): continue
    subs = submap.get((cat, norm(r['SUB CATEGORY'])), set())
    cand = [c for c in real.get((norm(r['BRAND']), norm(r['PART NO']), cat), []) if c[0] not in used]
    if cand:
        best = next((c for c in cand if c[1] and c[1] in subs), cand[0])
        used.add(best[0]); stats['slug_from_old_site'] += 1
        record(r, cat, best[0], best[1] or (sorted(subs)[0] if len(subs) == 1 else ''), best[2])
    else:
        pending.append((r, cat, subs))
for r, cat, subs in pending:   # pass 2: brand + part in any category, then products not listed on the old site
    cand = [c for c in by_bp.get((norm(r['BRAND']), norm(r['PART NO'])), []) if c[0] not in used]
    if cand:
        slug, sub, img, ccat = cand[0]; used.add(slug); stats['slug_from_old_site_fallback'] += 1
        record(r, ccat, slug, sub, img); continue
    sid = int(r['SERIAL NO.'])
    if sid in extra_ids and extra_ids[sid] not in used:
        used.add(extra_ids[sid]); stats['old_site_unlisted'] += 1
        record(r, cat, extra_ids[sid], sorted(subs)[0] if len(subs) == 1 else '', '', unlisted=True); continue
    # products whose sub-category is not in the old site menu but which DO have pages there (checked via site search)
    orphan = (cat, norm(r['SUB CATEGORY'])) in {('housings', 'locknut'), ('special-bearings', 'ballscrew')}
    if real and not orphan and not include_hidden:
        stats['skipped_not_on_old_site'] += 1; continue
    slug = f"{sl(r['BRAND'])}-{cat}-{sl(r['PART NO'])}"
    if slug in used: slug = f"{slug}-{r['SERIAL NO.'].strip()}"; stats['slug_dup_fixed'] += 1
    used.add(slug); stats['slug_derived'] += 1
    record(r, cat, slug, sorted(subs)[0] if len(subs) == 1 else '', '')
for m in extra.get('manual', []):
    if m['slug'] not in used and (not only or m['cat'] == only):
        used.add(m['slug']); out[m['cat']].append(m); stats['old_site_unlisted_manual'] += 1
# data/catalog/imports/*.json: approved bulk-import batches, lists of records in the "manual" format (scripts/import_sheet.py, docs/import-template.md)
for f in sorted(_g.glob(site + '/data/catalog/imports/*.json')):
    for m in json.load(open(f, encoding='utf-8')):
        if m['slug'] not in used and (not only or m['cat'] == only):
            used.add(m['slug']); out[m['cat']].append(m); stats['imported'] += 1
# desc_fix {slug: description}: corrections of the admin DESCRIPTION text (e.g. FAG 108-TVH-C3 says "Bearing No.11206-TVH"); applied on every import
for _p in (x for items in out.values() for x in items):
    if _p['slug'] in extra.get('desc_fix', {}): _p['desc'] = extra['desc_fix'][_p['slug']]; stats['desc_fixed'] += 1
# old-site URLs with no export row left: keep them as basic pages so no old URL breaks
for (b, pn, cat), lst in real.items():
    for slug, sub, img in lst:
        if slug in used or (only and cat != only): continue
        title = crawl_titles.get(slug, '')
        brand, _, rest = title.partition(' - ')
        used.add(slug); stats['old_site_only'] += 1
        out[cat].append({'id': 0, 'slug': slug, 'cat': cat, 'sub': sub, 'brand': brand.strip(), 'part': rest.split(' | ')[0].strip(), 'subName': (rest.split(' | ') + ['', ''])[1].strip(), 'img': img})
os.makedirs(site + '/data/products', exist_ok=True)
for f in os.listdir(site + '/data/products'):
    if f.endswith('.json') and (not only or f == only + '.json'): os.remove(os.path.join(site, 'data/products', f))
for cat, items in out.items():
    json.dump(items, open(f"{site}/data/products/{cat}.json", 'w'), ensure_ascii=False, separators=(',', ':'))
# Sitemap <lastmod> per product: hash of each record in data/catalog/lastmod-state.json (committed). A product keeps its old date while its
# hash is unchanged; new or changed records get today. The sitemaps themselves are made after the Hugo build by scripts/make_sitemaps.py.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lastmod_state, datetime
_state, _n = lastmod_state.update(lastmod_state.load(site), [p for items in out.values() for p in items], datetime.date.today().isoformat(), replace_all=not only and not FROM_DATA)
lastmod_state.save(site, _state)
print('lastmod-state:', _n, f'({len(_state)} products)')

# Card row for product lists (same format as the Hugo sub-category lists, + fallback image + sub-category title):
# slug, brand, part, type, dims, specs, own image, price, fallback image, sub-category
CDN = 'https://d6qdphvz7to5l.cloudfront.net'
_ok = lambda u: u if u and not u.endswith('/') else ''   # an image path without a file name counts as no image
_subimg = {(c['slug'], s_['slug']): (_ok(s_.get('image')) or _ok(c.get('image')) or '', s_.get('heading') or s_['name']) for c in cats for s_ in c['subcategories']}
def _url(u): return u if (not u or u.startswith('http') or u.startswith('/images/')) else CDN + u
def _t(v): return ' '.join(w.capitalize() for w in str(v).lower().split())
def dims_text(p):
    vals, unit = [], ''
    for x in (p.get('di', ''), p.get('do', ''), p.get('w', ''), p.get('l', '')):
        if not x: continue
        m = re.match(r'^\s*([0-9.,/\- ]*[0-9])\s*([a-zA-Z]*)\s*$', x)
        vals.append(m.group(1) if m else x); unit = unit or (m.group(2) if m else '')
    return f"{' × '.join(vals)} {(unit or 'mm').lower()}" if vals else ''
def card_row(p):
    dims = dims_text(p)
    specs = [f"{lab}: {_t(p[k])}" for k, lab in (('bore', 'Bore'), ('seal', 'Seal'), ('cage', 'Cage'), ('lub', 'Lubrication')) if p.get(k)]
    if p.get('kg'): specs.append(f"Weight: {p['kg']} Kg")
    fb, subt = _subimg.get((p['cat'], p.get('sub', '')), ('', p.get('subName', '')))
    typ = re.sub(r'\s+', ' ', p.get('desc', ''))[:90]
    return '\t'.join([p['slug'], p.get('brand', ''), p.get('part', ''), typ, dims, '|'.join(specs), _url(p.get('img', '')), str(p.get('price', '')), _url(fb), subt])

# Brand product lists for brand pages: static/data/brand/<brand-slug>.json (same row format as the sub-category lists)
# + data/brandcounts.json {brand-slug: count}. Brand slugs come from content/brand/*.md
if not only:
    import glob as _g2, shutil
    bmap = {}
    for f in _g2.glob(site + '/content/brand/*.md'):
        if f.endswith('_index.md'): continue
        fm = yaml.safe_load(open(f).read().split('---')[1])
        if fm.get('draft'): continue   # hidden brand: no page / product list
        bmap[norm(fm['title'])] = fm.get('slug') or os.path.basename(f)[:-3]
    lists = collections.defaultdict(list)
    for items in out.values():
        for p in items:
            b = bmap.get(norm(p.get('brand')))
            if b and not p.get('unlisted'): lists[b].append(card_row(p))
    _ob = _order(site + '/static/data/brand')
    shutil.rmtree(site + '/static/data/brand', ignore_errors=True); os.makedirs(site + '/static/data/brand')
    for b, rows in lists.items():
        json.dump(_keep(_ob, b + '.json', rows), open(f"{site}/static/data/brand/{b}.json", 'w'), ensure_ascii=False, separators=(',', ':'))
    json.dump({b: len(r) for b, r in lists.items()}, open(site + '/data/brandcounts.json', 'w'), separators=(',', ':'))
    stats['brands_with_products'] = len(lists); stats['products_linked_to_brand'] = sum(len(r) for r in lists.values())

# Site search index: static/search/<prefix>.json (products by the first 2–3 letters/digits of the part number)
# + static/search/meta.json (brands, categories, which prefixes are split into 3 letters)
if not only:
    import shutil as _sh
    catnames = {c['slug']: c['name'] for c in cats}
    subnames = {(c['slug'], s_['slug']): (s_.get('heading') or s_['name']) for c in cats for s_ in c['subcategories']}
    shards = collections.defaultdict(list)
    for items in out.values():
        for p in items:
            key = norm(p.get('part'))[:2]
            key = (key + '__')[:2]   # 1-char part "6" -> 6_.json (the search JS reads it); a part with no letters/digits at all -> __.json
            typ = subnames.get((p['cat'], p.get('sub', '')), p.get('subName') or catnames.get(p['cat'], ''))
            dims = dims_text(p)
            shards[key].append([p['slug'], p.get('brand', ''), p.get('part', ''), typ, dims])
    _os_ = _order(site + '/static/search')
    _sh.rmtree(site + '/static/search', ignore_errors=True); os.makedirs(site + '/static/search')
    split = []
    for key, rows in shards.items():
        if len(rows) > 4000:
            split.append(key); sub3 = collections.defaultdict(list)
            for r in rows: sub3[(norm(r[2]) + '__')[:3]].append(r)
            for k3, r3 in sub3.items(): json.dump(_keep(_os_, k3 + '.json', r3), open(f"{site}/static/search/{k3}.json", 'w'), ensure_ascii=False, separators=(',', ':'))
        else:
            json.dump(_keep(_os_, key + '.json', rows), open(f"{site}/static/search/{key}.json", 'w'), ensure_ascii=False, separators=(',', ':'))
    brands_meta = []
    for f in sorted(_g2.glob(site + '/content/brand/*.md')):
        if f.endswith('_index.md'): continue
        fm = yaml.safe_load(open(f).read().split('---')[1])
        if fm.get('draft'): continue   # hidden brand: not in the search suggestions
        sl_ = fm.get('slug') or os.path.basename(f)[:-3]
        brands_meta.append([fm['title'], sl_, len(lists.get(sl_, []))])
    cats_meta = [[c['name'], f"/products/category/{c['slug']}", ''] for c in cats] + \
                [[s_.get('heading') or s_['name'], f"/products/category/{c['slug']}/{s_['slug']}", c['name']] for c in cats for s_ in c['subcategories']]
    json.dump({'split': split, 'brands': brands_meta, 'categories': cats_meta}, open(site + '/static/search/meta.json', 'w'), ensure_ascii=False, separators=(',', ':'))
    stats['search_files'] = len(os.listdir(site + '/static/search'))
    # the index must hold every product: same check as scripts/check_search_index.py (fails the import, prints the missing slugs)
    _want = {p['slug'] for items in out.values() for p in items}
    _got = set(r[0] for f_ in _g2.glob(site + '/static/search/*.json') if not f_.endswith('meta.json') for r in json.load(open(f_)))
    if _want != _got:
        print(f'SEARCH INDEX MISMATCH: {len(_want)} products, {len(_got)} slugs in static/search; missing: {sorted(_want - _got)[:50]}'); sys.exit(1)

# Netlify: 301 redirects for data/catalog/redirects.json, kept between two marker lines in static/_redirects
if not only and not FROM_DATA and os.path.exists(site + '/static/_redirects'):
    START, END = '# BEGIN product redirects (scripts/build_products.py)', '# END product redirects'
    txt = open(site + '/static/_redirects').read()
    if START in txt: txt = txt[:txt.index(START)] + txt[txt.index(END) + len(END) + 1:]
    block = START + '\n' + ''.join(f'/product/{a} /product/{b} 301!\n' for a, b in sorted(redirects.items())) + END + '\n'
    i = txt.index('# Old per-product quote URLs')   # before the catch-all rewrite rules
    open(site + '/static/_redirects', 'w').write(txt[:i] + block + '\n' + txt[i:])
    stats['redirects'] = len(redirects)
print(dict(stats), {k: len(v) for k, v in out.items()})
