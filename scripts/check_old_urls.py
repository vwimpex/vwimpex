#!/usr/bin/env python3
"""Old live site vs new data: every URL in the OLD sitemap must still be served by the new site (page) or redirected.
usage: python3 scripts/check_old_urls.py [--sitemap https://vwimpex.com/sitemap-main.xml] [--csv docs/missing-old-urls.csv] [--cache DIR]
Fetches the old sitemap index and every child sitemap (.xml and .xml.gz; 4 in parallel, small delay), takes each URL path and checks it against the NEW data:
  /product/<slug>                      slug in data/products/*.json, or content/product/*.md, or an old slug in data/catalog/redirects.json
  /products/category/<cat>[/<sub>]     category / sub-category in data/categories/*.yaml
  /brand/<slug>                        content/brand/*.md (slug: front matter, else the file name)
  everything else (info pages)         "/" or content/<name>.md|<name>/_index.md
  ...or an exact-path rule in static/_redirects (301 or 200, no :placeholder/splat).
Prints a count per URL type and lists every old URL that is neither a page nor redirected; --csv writes that list. Exit code 1 if any is missing (use it as a launch gate: it must say 0 missing).
--cache DIR keeps the downloaded sitemap files (re-runs read them from there instead of the old site)."""
import sys, os, re, json, glob, gzip, csv, time, collections, urllib.request, urllib.parse, concurrent.futures as cf
import yaml
SITE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
arg = lambda n, d=None: sys.argv[sys.argv.index(n) + 1] if n in sys.argv else d
INDEX = arg('--sitemap', 'https://vwimpex.com/sitemap-main.xml'); CSV = arg('--csv'); CACHE = arg('--cache')
UA = 'Mozilla/5.0 (compatible; site-migration-check)'
def fetch(url):
    path = os.path.join(CACHE, re.sub(r'[^A-Za-z0-9._-]', '_', url)) if CACHE else None
    if path and os.path.exists(path): raw = open(path, 'rb').read()
    else:
        for attempt in range(3):
            try: raw = urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=60).read(); break
            except Exception as e:
                if attempt == 2: raise SystemExit(f'cannot fetch {url}: {e}')
                time.sleep(2)
        time.sleep(0.2)
        if path: os.makedirs(CACHE, exist_ok=True); open(path, 'wb').write(raw)
    if raw[:2] == b'\x1f\x8b': raw = gzip.decompress(raw)
    return re.findall(r'<loc>\s*([^<]+?)\s*</loc>', raw.decode('utf-8', 'replace'))
index = fetch(INDEX)
with cf.ThreadPoolExecutor(4) as ex: parts = list(ex.map(lambda u: (u, fetch(u)), index))
old = []   # (path, sitemap file)
for sm, urls in parts:
    for u in urls: old.append((urllib.parse.unquote(urllib.parse.urlparse(u).path).rstrip('/') or '/', os.path.basename(sm)))
print(f'old sitemap: {len(index)} files, {len(old)} URLs')

# ---------- new site ----------
slugs = set()
for f in glob.glob(SITE + '/data/products/*.json'): slugs.update(p['slug'] for p in json.load(open(f)))
slugs.update(os.path.basename(f)[:-3] for f in glob.glob(SITE + '/content/product/*.md') if not f.endswith('_index.md'))
redir_slugs = set(json.load(open(SITE + '/data/catalog/redirects.json'))) if os.path.exists(SITE + '/data/catalog/redirects.json') else set()
cats, subs = set(), set()
for f in glob.glob(SITE + '/data/categories/*.yaml'):
    c = yaml.safe_load(open(f)); cats.add(c['slug']); subs.update((c['slug'], s['slug']) for s in c['subcategories'])
brands = set()
for f in glob.glob(SITE + '/content/brand/*.md'):
    if f.endswith('_index.md'): continue
    fm = yaml.safe_load(open(f, encoding='utf-8').read().split('---')[1]) or {}; brands.add(fm.get('slug') or os.path.basename(f)[:-3])
rules = set()   # exact-path redirect / rewrite sources (301/200) from static/_redirects
for line in open(SITE + '/static/_redirects'):
    p = line.split('#')[0].split()
    if len(p) >= 3 and ':' not in p[0] and '*' not in p[0] and re.match(r'\d+', p[2]): rules.add(p[0].rstrip('/') or '/')
def kind(path):
    if path.startswith('/product/'): return 'product'
    if path.startswith('/products/category/'): return 'category'
    if path.startswith('/brand/'): return 'brand'
    return 'page'
def served(path):
    k = kind(path); parts = path.strip('/').split('/')
    if k == 'product': return parts[1] in slugs if len(parts) == 2 else False
    if k == 'category': return (len(parts) == 3 and parts[2] in cats) or (len(parts) == 4 and (parts[2], parts[3]) in subs)
    if k == 'brand': return len(parts) == 2 and parts[1] in brands
    n = parts[0]
    return path == '/' or (len(parts) == 1 and (os.path.exists(f'{SITE}/content/{n}.md') or os.path.exists(f'{SITE}/content/{n}/_index.md')))
tot, miss, redirected = collections.Counter(), [], collections.Counter()
for path, sm in old:
    k = kind(path); tot[k] += 1
    if served(path): continue
    if path in rules or (k == 'product' and path.split('/')[-1] in redir_slugs): redirected[k] += 1; continue
    miss.append((k, path, sm))
print(f"{'type':9}{'old URLs':>10}{'redirected':>12}{'missing':>9}")
for k in ('page', 'category', 'brand', 'product'): print(f"{k:9}{tot[k]:>10}{redirected[k]:>12}{sum(1 for m in miss if m[0] == k):>9}")
print(f'MISSING: {len(miss)}')
for k, path, sm in miss[:50]: print(f'  {k:9}{path}   ({sm})')
if len(miss) > 50: print(f'  ... {len(miss) - 50} more (use --csv)')
if CSV:
    with open(CSV, 'w', newline='') as fh: w = csv.writer(fh); w.writerow(['type', 'old_path', 'old_sitemap_file']); w.writerows(miss)
sys.exit(1 if miss else 0)
