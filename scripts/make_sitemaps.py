"""Product sitemaps: assets/sitemaps/products-N.xml (45k URLs each, every <url> has <loc> + <lastmod>).
usage: python3 scripts/make_sitemaps.py [site_dir]
- <loc> uses the placeholder @@BASE@@; layouts/sitemap.xml swaps in the host from baseURL at build time (one host everywhere).
- <lastmod> = product field "lm" (YYYY-MM-DD, the product's real update date, filled by build_products.py when the admin export
  has an "updated"/"modified" column); products without it get data/catalog/meta.json "dataUpdated" (date of the last catalog import).
- No <changefreq> / <priority>."""
import json, glob, os, sys, re
site = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..')
meta = json.load(open(site + '/data/catalog/meta.json'))
default = meta.get('dataUpdated')
assert default and re.match(r'^\d{4}-\d\d-\d\d$', default), 'data/catalog/meta.json needs "dataUpdated": "YYYY-MM-DD"'
rows = []
for f in sorted(glob.glob(site + '/data/products/*.json')):
    for p in json.load(open(f)):
        lm = p.get('lm') or default
        rows.append((p['slug'], lm if re.match(r'^\d{4}-\d\d-\d\d', lm) else default))
os.makedirs(site + '/assets/sitemaps', exist_ok=True)
for f in glob.glob(site + '/assets/sitemaps/products-*.xml'): os.remove(f)
for n, i in enumerate(range(0, len(rows), 45000), 1):
    with open(f"{site}/assets/sitemaps/products-{n}.xml", 'w') as out:
        out.write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n')
        out.writelines(f'<url><loc>@@BASE@@/product/{s}</loc><lastmod>{lm[:10]}</lastmod></url>\n' for s, lm in rows[i:i + 45000])
        out.write('</urlset>\n')
print(len(rows), 'products ->', -(-len(rows) // 45000), 'sitemap files')
