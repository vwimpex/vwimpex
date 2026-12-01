#!/usr/bin/env python3
"""Products that are in the OLD live site's sitemap but not in our data: rebuild them from the old product pages.
usage: recover_old_products.py <work_dir>      work_dir has missing.json {slug: [old url, old sitemap file]} and pages/<slug>.html (fetched old product pages)
Writes records (src: "old-site") into data/catalog/old-site-extra.json "manual" (build_products.py merges them on every import, same slug as the old site)
and docs/missing-old-products.csv.  Then run: python3 scripts/build_products.py --from-data .   (data/products, brand lists, search, lastmod-state)
Sub-category comes from the old sitemap file name (product_sitemap_<cat>_<sub>.xml.gz), the rest from the page: <h1> 'Brand - Part | Sub | dims',
div.product-summary (desc), text after p.product-unique-summary (tech), the Specifications table."""
import sys, os, re, json, html, csv, glob, yaml
W = sys.argv[1]; SITE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
norm = lambda s: re.sub(r'[^a-z0-9]', '', (s or '').lower())
clean = lambda s: re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', s))).strip()
sl = lambda s: re.sub(r'[^a-z0-9]+', '-', re.sub(r"[./'\"()+,®*#]", '', s.lower())).strip('-')
miss = json.load(open(f'{W}/missing.json'))
cats = {}
for f in glob.glob(SITE + '/data/categories/*.yaml'):
    c = yaml.safe_load(open(f)); cats[c['slug']] = {s['slug']: s['name'] for s in c['subcategories']}
hsn_cat = {}  # HSN per category = most common value already in the data (8482 for the bearing categories); MOQ 1
brands = {}   # canonical brand spelling already used in the data
for f in glob.glob(SITE + '/data/products/*.json'):
    for p in json.load(open(f)):
        brands.setdefault(norm(p['brand']), p['brand'])
        if p.get('hsn') and p.get('src') != 'old-site': hsn_cat.setdefault(p['cat'], {}).setdefault(p['hsn'], 0); hsn_cat[p['cat']][p['hsn']] += 1
def dim(v):
    m = re.match(r'^\s*([0-9.,/\- ]*[0-9])\s*([a-zA-Z]*)\s*$', v or '')
    if not m: return ''
    v = re.sub(r'^(\d+),(\d+)$', r'\1.\2', m.group(1))
    if re.fullmatch(r'\d+\.\d+', v): v = v.rstrip('0').rstrip('.')   # 3.50 -> 3.5 (the page shows the raw string, JSON-LD the number)
    return v + ' ' + (m.group(2) or 'mm').lower()
recs, rows, problems = [], [], []
for slug, (url, sm) in sorted(miss.items()):
    t = open(f'{W}/pages/{slug}.html', encoding='utf-8').read()
    m = re.match(r'product_sitemap_(.+?)_(.+)\.xml(\.gz)?$', sm); cat, sub = m.group(1), m.group(2)
    h1 = clean(re.search(r'<h1>(.*?)</h1>', t, re.S).group(1)); brand, _, part = h1.split(' | ')[0].partition(' - ')
    brand = brands.get(norm(brand), brand.strip()); part = part.strip()
    spec = {clean(k): clean(v) for k, v in re.findall(r'<td><strong>([^<]*)</strong></td>\s*<td>(.*?)</td>', t, re.S)}
    d = re.search(r'<div class="product-summary">(.*?)</div>', t, re.S); tm = re.search(r'product-unique-summary">(.*?)</p>(.*?)</div>', t, re.S)
    pdf = re.search(r'openUrl\?file=https?://[^/"]+/(pdf_files/[^"&]+\.pdf)', t)
    if cat not in cats or sub not in cats[cat]: problems.append((slug, 'unknown cat/sub', cat, sub)); continue
    if slug != f"{sl(brand)}-{cat}-{sl(part)}": problems.append((slug, 'slug differs from derived', f"{sl(brand)}-{cat}-{sl(part)}"))
    r = {'id': int(spec['Product serial no.']), 'slug': slug, 'cat': cat, 'sub': sub, 'subName': cats[cat][sub], 'brand': brand, 'part': part,
         'desc': clean(d.group(1)) if d else '', 'tech': clean(tm.group(2)) if tm else '',
         'di': dim(spec.get('Inner Diameter')), 'do': dim(spec.get('Outer Diameter')), 'w': dim(spec.get('Width')), 'l': dim(spec.get('Length')),
         'kg': (spec.get('Weight') or '').lower().replace('kg', '').strip(), 'cage': spec.get('Cage', ''), 'seal': spec.get('Seal', ''),
         'bore': spec.get('Bore', ''), 'lub': spec.get('Lubrication', ''), 'pdf': f'https://vwimpex.com/{pdf.group(1)}' if pdf else '',
         'hsn': max(hsn_cat.get(cat, {'8482': 1}).items(), key=lambda kv: kv[1])[0], 'moq': '1', 'src': 'old-site'}
    recs.append({k: v for k, v in r.items() if v not in ('', None)})
    rows.append([slug, brand, url, sm, cat, sub, r['id'], 'recovered from old product page'])
ex = json.load(open(SITE + '/data/catalog/old-site-extra.json'))
mine = {r['slug']: r for r in recs}
ex['manual'] = [m for m in ex['manual'] if m['slug'] not in mine] + recs      # re-running replaces our own records
open(SITE + '/data/catalog/old-site-extra.json', 'w').write(json.dumps(ex, indent=0, ensure_ascii=False))   # one key per line, like the file already was
add = recs
for f in glob.glob(SITE + '/data/products/*.json'):   # records already in data/products: replace in place (same position)
    d = json.load(open(f)); ch = False
    for i, p in enumerate(d):
        if p['slug'] in mine and p != mine[p['slug']]: d[i] = mine[p['slug']]; ch = True
    if ch: json.dump(d, open(f, 'w'), ensure_ascii=False, separators=(',', ':'))
os.makedirs(SITE + '/docs', exist_ok=True)
with open(SITE + '/docs/missing-old-products.csv', 'w', newline='') as f:
    w = csv.writer(f); w.writerow(['slug', 'brand', 'old_url', 'old_sitemap_file', 'category', 'sub_category', 'old_admin_serial', 'status']); w.writerows(rows)
print(f'{len(recs)} records, {len(add)} added to old-site-extra.json manual; problems: {len(problems)}'); [print(' ', p) for p in problems[:10]]
