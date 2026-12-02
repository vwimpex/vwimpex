#!/usr/bin/env python3
"""Build gate: every product in data/products/*.json must be in exactly one static/search/<prefix>.json shard (and nothing else in there).
usage: python3 scripts/check_search_index.py [site_dir]      exit 1 (and the missing / extra slugs printed) when the counts or the sets differ."""
import sys, os, glob, json, collections
site = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
want = set(); dup = 0
for f in glob.glob(os.path.join(site, 'data/products/*.json')):
    for p in json.load(open(f)): want.add(p['slug'])
got = collections.Counter(); files = 0
for f in glob.glob(os.path.join(site, 'static/search/*.json')):
    if f.endswith('meta.json'): continue
    files += 1
    for r in json.load(open(f)): got[r[0]] += 1
missing = sorted(want - set(got)); extra = sorted(set(got) - want); dup = sorted(s for s, n in got.items() if n > 1)
print(f'products in data: {len(want)}   slugs in search index: {len(got)} ({files} shards)   missing: {len(missing)}   not in data: {len(extra)}   duplicated: {len(dup)}')
for name, lst in (('MISSING from search index', missing), ('NOT in data', extra), ('DUPLICATED in index', dup)):
    if lst: print(f'{name}: ' + ', '.join(lst[:50]) + (' ...' if len(lst) > 50 else ''))
sys.exit(1 if missing or extra or dup else 0)
