#!/usr/bin/env python3
"""Writes static/admin/bulk/site-index/ for the Bulk Upload page: meta.json (categories, brands, CMS products) +
brand/<key>.json (part number -> slug of every product of that brand). Built from the FULL data in data/products,
not from a sample. Runs before hugo (netlify.toml, build.sh, dev.sh). Not in git.
usage: python3 scripts/build_bulk_index.py [site_dir]"""
import collections, json, os, shutil, sys
import yaml
from bulk_site import SITE, load_site

site = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else SITE)
S = load_site(site)

brands = collections.defaultdict(lambda: {'p': [], 'taken': []})
for (brand, part), found in S['parts'].items():
    for m in found:
        brands[brand or '_']['p'].append([part, m['slug'], m['cat']])

# a new slug starts with the brand's slug: list the OTHER products whose slug starts with it too, so none is reused
from bulk_site import norm, slugify
prefix = {slugify(b['title']): key for key, b in S['brands'].items() if slugify(b['title'])}
own = {key: {row[1] for row in v['p']} for key, v in brands.items()}
for slug in sorted(S['slugs']):
    words = slug.split('-')
    for i in range(1, len(words)):
        key = prefix.get('-'.join(words[:i]))
        if key is not None and slug not in own.get(key, ()):
            brands[key or '_']['taken'].append(slug)

out = os.path.join(site, 'static/admin/bulk/site-index')
shutil.rmtree(out, ignore_errors=True)
os.makedirs(out + '/brand')
total = 0


def write(path, obj):
    global total
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))
    total += os.path.getsize(path)


for key, v in brands.items():
    write(f'{out}/brand/{key}.json', v)
# for the product preview: the site's own drawing symbols, icons and illustration rules (copied, so they cannot drift)
symbols = open(os.path.join(site, 'layouts/_partials/pd-symbols.html'), encoding='utf-8').read()
with open(os.path.join(site, 'data/icons.yaml'), encoding='utf-8') as f:
    icons = yaml.safe_load(f)
with open(os.path.join(site, 'config/_default/params.yaml'), encoding='utf-8') as f:
    image_cdn = (yaml.safe_load(f) or {}).get('imageCDN', '')
shutil.copyfile(os.path.join(site, 'assets/js/bearing-ill.js'), out + '/bearing-ill.js')
write(out + '/meta.json', {
    'symbols': symbols[symbols.index('<svg'):].strip(),
    'icons': icons,
    'imageCDN': image_cdn,
    'categories': S['cats'],
    'brands': {k: [b['title'], int(b['page']), int(b['hidden']), int((k or '_') in brands)] for k, b in S['brands'].items()},
    'brandSlugs': sorted(S['brand_slugs']),
    'cms': sorted(S['cms']),
    'redirects': sorted(S['redirects']),
})
largest = max((os.path.getsize(f'{out}/brand/{k}.json') for k in brands), default=0)
print(f'bulk index: {total / 1048576:.1f} MB in {len(brands) + 1} files (meta.json {os.path.getsize(out + "/meta.json") // 1024} KB, '
      f'largest brand file {largest / 1048576:.1f} MB)')
