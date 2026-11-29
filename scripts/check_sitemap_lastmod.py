#!/usr/bin/env python3
"""Check lastmod values in the built sitemaps.
usage: python3 scripts/check_sitemap_lastmod.py <built_dir>
Prints the lastmod distribution (per date, and per sitemap file) and warns when a lastmod is
later than today or earlier than the template date (data/catalog/meta.json "templateUpdated").
Exit code 1 if any warning, 0 otherwise."""
import sys, os, re, json, glob, datetime, collections
SITE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
out = sys.argv[1]
today = datetime.date.today().isoformat()
tpl = json.load(open(SITE + '/data/catalog/meta.json')).get('templateUpdated')
ROW = re.compile(r'<url><loc>([^<]*)</loc>(?:<lastmod>([^<]*)</lastmod>)?')
dist = collections.Counter(); per = {}; later = []; earlier = []; missing = 0; bad = []
files = sorted(glob.glob(out + '/sitemaps/*.xml'))
for f in files:
    c = collections.Counter()
    for u, lm in ROW.findall(open(f, encoding='utf-8').read()):
        if not lm: missing += 1; c['(none)'] += 1; dist['(none)'] += 1; continue
        c[lm] += 1; dist[lm] += 1
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', lm): bad.append((u, lm))
        elif lm > today: later.append((u, lm))
        elif tpl and lm < tpl: earlier.append((u, lm))
    per[os.path.basename(f)] = c
total = sum(dist.values())
print(f'today {today}, templateUpdated {tpl}, {total} URLs in {len(files)} files')
print('lastmod distribution:'); [print(f'  {d}  {n:>7}  {100*n/total:5.1f}%') for d, n in sorted(dist.items())] if total else None
print('per file (min..max):')
for n, c in per.items():
    ds = sorted(d for d in c if d != '(none)'); print(f'  {n:<40} {sum(c.values()):>6}  {ds[0] if ds else "-"} .. {ds[-1] if ds else "-"}')
warn = 0
if not tpl: print('WARNING: templateUpdated missing in data/catalog/meta.json'); warn += 1
for label, rows in (('later than today', later), ('earlier than templateUpdated', earlier), ('malformed', bad)):
    if rows:
        warn += 1; print(f'WARNING: {len(rows)} lastmod {label}, e.g.:'); [print('   ', u, lm) for u, lm in rows[:5]]
if missing: warn += 1; print(f'WARNING: {missing} URLs without lastmod')
print('OK' if not warn else f'{warn} warning(s)')
sys.exit(1 if warn else 0)
