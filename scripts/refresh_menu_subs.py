#!/usr/bin/env python3
"""Writes data/catalog/menu_subs.json: the sub-categories that are written into the sidebar of every sub-category page.
Later ones are added in the browser from /data/menu.json, so adding one does not change all those pages (docs/deploy-size.md).
Run it only together with a change that re-uploads all pages anyway (CSS / JS / template), then commit the file.
usage: python3 scripts/refresh_menu_subs.py"""
import glob, json, os
import yaml

SITE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
out = {}
for f in glob.glob(SITE + '/data/categories/*.yaml'):
    with open(f, encoding='utf-8') as fh:
        c = yaml.safe_load(fh)
    out[c['slug']] = [s['slug'] for s in c.get('subcategories') or []]
with open(SITE + '/data/catalog/menu_subs.json', 'w', encoding='utf-8') as fh:
    json.dump(out, fh, indent=1, sort_keys=True)
    fh.write('\n')
print(sum(map(len, out.values())), 'sub-categories in', len(out), 'categories')
