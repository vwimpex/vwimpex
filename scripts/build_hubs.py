#!/usr/bin/env python3
"""Hub pages that keep every product within MAX_PAGES (50) pages of some crawlable listing  ->  data/catalog/hubs.json
usage: python3 scripts/build_hubs.py [--min 50] [--target 3000] [--quiet]

Problem: sub-category lists (up to 14,075 products) and brand lists (SKF 35,133) are 100 per page, so most products sit on page 50+.
Fix: a "hub" is a real, paginated listing page that splits a deep list:
  pair hub  /products/category/<cat>/<sub>/brand/<brand>            sub-category x brand  (ONE page per pair; linked from the sub-category
                                                                    page "Shop by brand" AND from the brand page "Shop by sub-category")
  size hub  /products/category/<cat>/<sub>/brand/<brand>/<size>      only where a pair is still > 50 pages: bore range (mm) or series prefix
A pair gets a hub when (its sub-category OR its brand has more than 50 pages) and it has >= --min products and the brand has a page.
A pair > 50 pages is split into size hubs; its own page then shows the size grid + the first page of products (no pagination).
The data (products, brands, categories) is the only input; hubs.json is derived and deterministic, regenerate after every import
(build.sh runs it). Hugo reads it in content/products/_content.gotmpl (pages), layouts/products/hub.html (page), products/page.html + brand/page.html (links).
Membership rules the templates rely on: listed products only (not "unlisted"); pair = same category + sub + normalized brand;
size hub = the explicit "slugs" list stored here. Order inside a hub = order inside its sub-category list (data order)."""
import json, glob, os, re, sys, collections, math
import yaml

SITE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
arg = lambda n, d: type(d)(sys.argv[sys.argv.index(n) + 1]) if n in sys.argv else d
MIN = arg('--min', 50)          # smallest pair that gets a hub page
TARGET = arg('--target', 3000)  # size hubs are filled up to about this many products
MAX_PAGES = 50
PER = int(re.search(r'^listPerPage:\s*(\d+)', open(SITE + '/config/_default/params.yaml').read(), re.M).group(1))
LIM = MAX_PAGES * PER
norm = lambda s: re.sub(r'[^a-z0-9]', '', (s or '').lower())
fmt = lambda x: f'{x:,.0f}' if float(x).is_integer() else f'{x:,.2f}'.rstrip('0').rstrip('.')
num = lambda x: f'{x:g}'

# ---------- inputs ----------
brands = {}   # normalized name -> (slug, display name)
for f in glob.glob(SITE + '/content/brand/*.md'):
    if f.endswith('_index.md'): continue
    fm = yaml.safe_load(open(f, encoding='utf-8').read().split('---')[1])
    if fm.get('draft'): continue   # hidden in the CMS → no /brand/<slug> page, so no hub links to it
    brands[norm(fm['title'])] = (fm.get('slug') or os.path.basename(f)[:-3], fm['title'])
catname, subname = {}, {}
for f in glob.glob(SITE + '/data/categories/*.yaml'):
    c = yaml.safe_load(open(f, encoding='utf-8')); catname[c['slug']] = c['name']
    for s in c['subcategories']: subname[(c['slug'], s['slug'])] = s.get('heading') or s['name']
unlisted = []
recs = []   # (cat, sub, bkey, product) listed products in Hugo's list order: categories sorted by name, data order inside
for f in sorted(glob.glob(SITE + '/data/products/*.json')):
    cat = os.path.basename(f)[:-5]
    for p in json.load(open(f, encoding='utf-8')):
        if p.get('unlisted'): unlisted.append(p)
        else: recs.append((cat, p.get('sub') or '', norm(p['brand']), p))
recs.sort(key=lambda r: r[0])

sub_n = collections.Counter((c, s) for c, s, b, p in recs if s)
br_n = collections.Counter(b for c, s, b, p in recs)
pair_n = collections.Counter((c, s, b) for c, s, b, p in recs if s)
deep_sub = {k for k, v in sub_n.items() if v > LIM}
deep_brand = {k for k, v in br_n.items() if v > LIM}

# ---------- which pairs ----------
pairs = sorted(k for k, v in pair_n.items() if v >= MIN and k[2] in brands and ((k[0], k[1]) in deep_sub or k[2] in deep_brand))
members = collections.defaultdict(list)
pset = set(pairs)
for c, s, b, p in recs:
    if (c, s, b) in pset: members[(c, s, b)].append(p)

IN = 25.4
def dim(v):
    """'25 mm' / '0.5 inch' / '7/8 inch' / '1.0000(1) inch' -> (value in mm, 'mm' | 'inch'); None when not a positive size"""
    m = re.match(r'^\s*([0-9]+(?:\.[0-9]+)?)\s*(?:\(\d+\))?\s*(mm|inch)\s*$', v or '', re.I)
    if m: x, u = float(m.group(1)), m.group(2).lower()
    else:
        m = re.match(r'^\s*(\d+)\s*/\s*(\d+)\s*inch\s*$', v or '', re.I)
        if not m or int(m.group(2)) == 0: return None
        x, u = int(m.group(1)) / int(m.group(2)), 'inch'
    return (x * IN if u == 'inch' else x, u) if x > 0 else None
mm = lambda v: (lambda d: d[0] if d else None)(dim(v))
def unit_of(vals):   # unit most of the (mm value, unit) pairs use
    return 'inch' if sum(1 for _, u in vals if u == 'inch') * 2 > len(vals) else 'mm'
def shown(x_mm, unit):   # mm value -> text in the display unit
    return num(round(x_mm / IN, 3)) if unit == 'inch' else num(round(x_mm, 3))
def nice(x_mm, unit, up):   # round outwards to a sensible step, in the display unit
    x = x_mm / IN if unit == 'inch' else x_mm
    step = (0.125 if x < 1 else 0.25 if x < 10 else 1) if unit == 'inch' else (0.5 if x < 10 else 1 if x < 100 else 5 if x < 500 else 10)
    r = (math.ceil(x / step - 1e-9) if up else math.floor(x / step + 1e-9)) * step
    return num(round(r, 3))
def pctl(v, q):
    k = (len(v) - 1) * q; f = math.floor(k); c = min(f + 1, len(v) - 1)
    return v[f] + (v[c] - v[f]) * (k - f)
MIN_RANGE_N, MAX_RATIO = 20, 40
def stats(ps):
    """typical size ranges: 5th-95th percentile (so one odd record never shows), rounded outwards; a dimension is dropped when
    fewer than MIN_RANGE_N products have it or the range is still implausible (95th / 5th percentile > MAX_RATIO). -> {key: [lo, hi, unit]} as text"""
    out = {}
    for key, fld in (('bore', 'di'), ('od', 'do'), ('w', 'w')):
        d = [x for x in (dim(p.get(fld)) for p in ps) if x]
        if len(d) < MIN_RANGE_N: continue
        v = sorted(x[0] for x in d); lo, hi, u = pctl(v, .05), pctl(v, .95), unit_of(d)
        if hi / lo > MAX_RATIO: continue
        out[key] = [nice(lo, u, False), nice(hi, u, True), u]
    return out
def range_txt(r, what):
    return f'{what} {r[0]} {r[2]}' if r[0] == r[1] else f'{what} {r[0]} to {r[1]} {r[2]}'
def intro(name, sub, n, st, extra=''):
    t = [f'{fmt(n)} {name} {sub} products{extra}.']
    bits = [range_txt(st[k], w) for k, w in (('bore', 'bore (inner diameter)'), ('od', 'outer diameter'), ('w', 'width')) if k in st]
    if bits: t.append('Typical sizes: ' + '; '.join(bits) + '.')
    return ' '.join(t)

def size_split(ps):
    """-> [(key, label, [products])] or None.  Bore ranges (mm and inch, inch converted to mm for the split) when most products have a bore, else series prefix."""
    withmm = [p for p in ps if mm(p.get('di')) is not None]   # mm and inch (converted to mm for the split)
    out = []
    if len(withmm) >= 0.8 * len(ps):
        byint = collections.defaultdict(list)
        for p in withmm: byint[int(mm(p['di']))].append(p)
        bins, cur = [], []
        for v in sorted(byint):
            if cur and sum(len(byint[x]) for x in cur) + len(byint[v]) > TARGET: bins.append(cur); cur = []
            cur.append(v)
        if cur:
            if bins and sum(len(byint[x]) for x in cur) < 0.1 * TARGET and sum(len(byint[x]) for b in bins[-1:] for x in b) + sum(len(byint[x]) for x in cur) <= LIM: bins[-1] += cur
            else: bins.append(cur)
        for i, b in enumerate(bins):
            lo, hi = b[0], (bins[i + 1][0] if i + 1 < len(bins) else b[-1] + 1)
            items = [p for v in b for p in byint[v]]
            d = [dim(p['di']) for p in items]; u = unit_of(d); vals = [x[0] for x in d]   # label in the unit most of the bin's products use
            a, z = shown(min(vals), u), shown(max(vals), u)
            out.append((f'bore-{lo}-{hi}-mm', 'Bore ' + (f'{a} {u}' if a == z else f'{a} to {z} {u}'), items))   # url edges are mm
        rest = [p for p in ps if mm(p.get('di')) is None]
        if rest: out.append(('bore-not-listed', 'Bore not listed', rest))
    else:
        g = collections.defaultdict(list)
        for p in ps:
            m = re.match(r'[A-Za-z]+', p['part']); g[m.group().upper() if m else '#'].append(p)
        other = []
        for k in sorted(g, key=lambda k: -len(g[k])):
            if len(g[k]) >= 100 and k != '#': out.append((f'series-{k.lower()}', f'Series {k}', g[k]))
            else: other += g[k]
        if other: out.append(('series-other', 'Other series', other))
    if any(len(x[2]) > LIM for x in out) or len(out) < 2: return None
    return out

hubs = {}
for k in pairs:
    c, s, b = k; ps = members[k]; slug, bname = brands[b]; sub = subname.get((c, s), s)
    hid = f'{c}/{s}/brand/{slug}'; n = len(ps); st = stats(ps)
    h = {'cat': c, 'sub': s, 'brand': slug, 'bkey': b, 'bname': bname, 'catName': catname[c], 'subTitle': sub, 'title': f'{bname} {sub}', 'n': n, 'stats': st}
    parts = size_split(ps) if n > LIM else None
    h['summary'] = intro(bname, sub, n, st)
    if n > LIM and not parts: print(f'WARN {hid}: {n} products and no usable size split (list stays > {MAX_PAGES} pages)', file=sys.stderr)
    if parts:
        h['split'] = True; h['children'] = []
        for key, label, items in parts:
            cid = f'{hid}/{key}'; h['children'].append(cid); cs = stats(items)
            ss = {k: v for k, v in cs.items() if not (key.startswith('bore') and k == 'bore')}   # the bore is already in the label
            hubs[cid] = {'cat': c, 'sub': s, 'brand': slug, 'bkey': b, 'bname': bname, 'catName': catname[c], 'subTitle': sub, 'title': f'{bname} {sub}, {label.lower()}' if label[0] == 'B' else f'{bname} {sub}, {label}',
                         'n': len(items), 'stats': cs, 'parent': hid, 'size': label, 'sizeKey': key, 'slugs': [p['slug'] for p in items],
                         'summary': intro(bname, sub, len(items), ss, f' ({label.lower() if label[0] == "B" else label})')}
        h['summary'] += f' Split by {"bore size" if parts[0][0].startswith("bore") else "series"} into {len(parts)} pages.'
    hubs[hid] = h
for hid, h in hubs.items(): h['pages'] = 1 if h.get('split') else max(1, math.ceil(h['n'] / PER))

by_sub = collections.defaultdict(list); by_brand = collections.defaultdict(list)
for hid, h in sorted(hubs.items(), key=lambda kv: (-kv[1]['n'], kv[0])):
    if 'parent' in h: continue
    by_sub[f"{h['cat']}/{h['sub']}"].append(hid); by_brand[h['brand']].append(hid)

# ---------- "other part numbers" per brand: everything no other list carries within 50 pages ----------
# Unlisted products (in no category / brand list) and the few listed ones past page 50 everywhere (mostly: no sub-category).
# /brand/<slug>/more[/page/n], linked page by page from the brand page (layouts/brand/more.html).
def uncovered(with_hubs):
    """listed products at position >= LIM in their sub-category list, their brand list and (with hubs) their pair / size hub list"""
    ps, pb, ph, out = collections.Counter(), collections.Counter(), collections.Counter(), []
    slug_hub = {sl: hid for hid, h in hubs.items() for sl in h.get('slugs', ())} if with_hubs else {}
    flat = {(h['cat'], h['sub'], h['bkey']): hid for hid, h in hubs.items() if 'parent' not in h and not h.get('split')} if with_hubs else {}
    for c, s, b, p in recs:
        i, j = (ps[(c, s)] if s else LIM), pb[b]; ps[(c, s)] += 1; pb[b] += 1
        ok = i < LIM or (j < LIM and b in brands)
        hid = slug_hub.get(p['slug']) or flat.get((c, s, b))
        if hid: ph[hid] += 1; ok = ok or ph[hid] <= LIM
        if not ok: out.append((b, p['slug']))
    return out
more = collections.defaultdict(list); unlinked = 0
for b, slug in uncovered(True) + [(norm(p['brand']), p['slug']) for p in unlisted]:
    if b in brands: more[brands[b][0]].append(slug)
    else: unlinked += 1
more = dict(sorted(more.items()))
for slug, ls in more.items():
    if len(ls) > LIM: print(f'WARN brand/{slug}/more: {len(ls)} products, more than {MAX_PAGES} pages', file=sys.stderr)
pages_hub = sum(h['pages'] for h in hubs.values())

with open(SITE + '/data/catalog/hubs.json', 'w', encoding='utf-8') as f:
    json.dump({'per': PER, 'minPairs': MIN, 'hubs': hubs, 'bySub': by_sub, 'byBrand': by_brand, 'more': more}, f, ensure_ascii=False, separators=(',', ':'))
    f.write('\n')

# ---------- report ----------
if '--quiet' not in sys.argv:
    print(f'listed products {len(recs):,}; per page {PER}; limit {LIM:,} per list')
    print(f'lists deeper than {MAX_PAGES} pages: {len(deep_sub)} sub-categories, {len(deep_brand)} brands')
    print(f'products beyond page {MAX_PAGES} of their sub-category AND brand list (no hubs): {len(uncovered(False)):,}')
    print(f'hubs: {sum(1 for h in hubs.values() if "parent" not in h)} pair hubs ({sum(1 for h in hubs.values() if h.get("split"))} split) + {sum(1 for h in hubs.values() if "parent" in h)} size hubs; hub pages incl. pagination: {pages_hub:,}')
    print(f'listed products beyond page {MAX_PAGES} of sub-category, brand and hub lists: {len(uncovered(True)):,}')
    print(f'brand "other part numbers" lists: {len(more)} brands, {sum(map(len, more.values())):,} products ({len(unlisted):,} unlisted), {sum(math.ceil(len(v) / PER) for v in more.values())} pages')
    print(f'products beyond page {MAX_PAGES} of every listing, or in none: {unlinked + sum(max(0, len(v) - LIM) for v in more.values()):,}')
    print(f'wrote data/catalog/hubs.json ({os.path.getsize(SITE + "/data/catalog/hubs.json") / 1e6:.2f} MB)')
