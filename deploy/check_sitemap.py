#!/usr/bin/env python3
"""Fetch sitemap-main.xml (+ child sitemaps) from a live host and check every URL answers 200 (no redirect).
  python3 deploy/check_sitemap.py https://vwimpex.com            all ~239k URLs (HEAD, 32 threads, ~10-20 min)
  python3 deploy/check_sitemap.py https://vwimpex.com --sample 500   random sample
Exit code 1 if anything is not 200. Failures are written to sitemap-failures.txt."""
import sys, re, random, urllib.request, urllib.error, concurrent.futures as cf
base = sys.argv[1].rstrip('/'); sample = int(sys.argv[sys.argv.index('--sample') + 1]) if '--sample' in sys.argv else 0
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k): return None
op = urllib.request.build_opener(NoRedirect)
def get(u, method='GET'):
    try:
        with op.open(urllib.request.Request(u, method=method, headers={'User-Agent': 'vw-launch-check'}), timeout=20) as r: return r.status, r.read() if method == 'GET' else b''
    except urllib.error.HTTPError as e: return e.code, b''
    except Exception: return 0, b''
st, body = get(base + '/sitemap-main.xml'); assert st == 200, f'sitemap-main.xml -> {st}'
locs = re.findall(r'<loc>([^<]+)</loc>', body.decode())
urls = []
for l in locs:
    if l.endswith('.xml'):
        s, b = get(l); assert s == 200, f'{l} -> {s}'; urls += re.findall(r'<loc>([^<]+)</loc>', b.decode())
    else: urls.append(l)
urls = sorted(set(urls)); wrong = [u for u in urls if not u.startswith(base + '/') and u != base]
print(len(urls), 'urls;', len(wrong), 'on another host')
if sample: urls = random.sample(urls, min(sample, len(urls)))
bad = []
with cf.ThreadPoolExecutor(32) as ex:
    for u, (s, _) in zip(urls, ex.map(lambda u: get(u, 'HEAD'), urls)):
        if s != 200: bad.append((s, u))
open('sitemap-failures.txt', 'w').write('\n'.join(f'{s} {u}' for s, u in bad))
print('checked', len(urls), '- not 200:', len(bad)); [print(' ', s, u) for s, u in bad[:20]]
sys.exit(1 if bad or wrong else 0)
