#!/usr/bin/env python3
"""Local copies of the category / sub-category images, so pages do not load them from the old CDN.
usage: python3 scripts/localize_category_images.py        (needs Pillow; run again after adding a CDN image in the CMS)
Reads every "image" in data/categories/*.yaml that points at .../category_images/..., writes
static/images/categories/<name>.webp (at most 600 px, the largest size the site shows). The yaml files are not changed:
layouts/_partials/img-url.html uses the local file when it exists, otherwise the CDN one."""
import glob, io, os, sys, urllib.request, concurrent.futures as cf
import yaml
from PIL import Image

SITE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(SITE, 'static/images/categories')
with open(os.path.join(SITE, 'config/_default/params.yaml'), encoding='utf-8') as f:
    CDN = yaml.safe_load(f)['imageCDN'].rstrip('/')

def urls():
    for f in glob.glob(SITE + '/data/categories/*.yaml'):
        c = yaml.safe_load(open(f, encoding='utf-8'))
        for x in [c] + c['subcategories']:
            u = x.get('image') or ''
            if u.startswith('category_images/'): u = f'{CDN}/{u}'
            if u.startswith(f'{CDN}/category_images/'): yield u

def fetch(u):
    dst = os.path.join(OUT, os.path.splitext(os.path.basename(u))[0] + '.webp')
    if os.path.exists(dst): return 0, None
    try:
        raw = urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'site-build'}), timeout=60).read()
        im = Image.open(io.BytesIO(raw))
        im = im.convert('RGBA' if im.mode in ('RGBA', 'LA', 'P') else 'RGB')
        im.thumbnail((600, 600))
        im.save(dst, 'WEBP', quality=80, method=6)
        return len(raw), None
    except Exception as e:
        return 0, f'{u}: {e}'

os.makedirs(OUT, exist_ok=True)
with cf.ThreadPoolExecutor(8) as ex:
    res = list(ex.map(fetch, sorted(set(urls()))))
for _, err in res:
    if err: print('FAILED', err, file=sys.stderr)
size = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT))
print(f'{len(res)} images; downloaded {sum(n for n, _ in res) / 1e6:.1f} MB; local folder {len(os.listdir(OUT))} files, {size / 1e6:.1f} MB')
