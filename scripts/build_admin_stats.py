"""Writes static/admin/stats.json (admin dashboard data) and static/admin/preview.css (CMS live-preview CSS).
Runs BEFORE hugo (see netlify.toml / build.sh / dev.sh). It replaces the old layouts/admin/page.json Hugo template,
which looped over every product page + site.Data.products and blew up Hugo's memory (Netlify exit 137).
usage: python3 scripts/build_admin_stats.py [site_dir]"""
import datetime, glob, json, os, re, subprocess, sys
import yaml

site = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else '.')
P = lambda *a: os.path.join(site, *a)
EDIT = '/admin/#/collections/%s/entries/%s'


def front_matter(path):
    txt = open(path, encoding='utf-8').read()
    m = re.match(r'\A---\s*\n(.*?)\n---\s*(\n|\Z)', txt, re.S)
    try:
        return (yaml.safe_load(m.group(1)) if m else None) or {}
    except yaml.YAMLError:
        return {}


def when(path, fm):
    """lastmod: front matter lastmod/date, else last git commit date, else file mtime (same order as hugo.toml [frontmatter])."""
    for k in ('lastmod', 'date'):
        v = fm.get(k)
        if isinstance(v, datetime.datetime):
            return v if v.tzinfo else v.replace(tzinfo=datetime.timezone.utc)
        if isinstance(v, datetime.date):
            return datetime.datetime(v.year, v.month, v.day, tzinfo=datetime.timezone.utc)
    try:
        out = subprocess.run(['git', 'log', '-1', '--format=%cI', '--', path], cwd=site, capture_output=True, text=True, timeout=20).stdout.strip()
        if out:
            return datetime.datetime.fromisoformat(out)
    except Exception:
        pass
    return datetime.datetime.fromtimestamp(os.path.getmtime(path), datetime.timezone.utc)


def md_files(folder):
    return sorted(f for f in glob.glob(P('content', folder, '*.md')) if not os.path.basename(f).startswith('_'))


rows = []


def collect(folder, kind, coll):
    total = hidden = 0
    for f in md_files(folder):
        fm = front_matter(f)
        total += 1
        if fm.get('draft'):
            hidden += 1          # hidden in the CMS: Hugo does not build it, so it is not "recent" either
            continue
        slug = fm.get('slug') or os.path.splitext(os.path.basename(f))[0]
        rows.append({'title': str(fm.get('title') or slug), 'type': kind, 'date': when(f, fm), 'edit': EDIT % (coll, slug)})
    return total, hidden


bTotal, bHidden = collect('brand', 'Brand', 'brands')
pTotal, pHidden = collect('product', 'Product', 'products')

cfg = yaml.safe_load(open(P('static/admin/config.yml'), encoding='utf-8'))
# Pages: files of the three page collections in the CMS config (pages = main, pages_forms, pages_legal); skip missing / hidden
pageCount = 0
groups = {'main': 0, 'forms': 0, 'legal': 0}
GROUP = {'pages': 'main', 'pages_forms': 'forms', 'pages_legal': 'legal'}
for c in cfg.get('collections', []):
    g = GROUP.get(c.get('name'))
    if not g:
        continue
    for e in c.get('files', []):
        f = P(e['file'])
        if not os.path.isfile(f):
            continue
        fm = front_matter(f)
        if fm.get('draft'):
            continue
        pageCount += 1
        groups[g] += 1
        rows.append({'title': str(fm.get('title') or e['name']), 'type': 'Page', 'date': when(f, fm), 'edit': EDIT % (c['name'], e['name'])})

# catalog products: count the bulk data files one at a time (never all in memory)
catalog = 0
for f in glob.glob(P('data/products/*.json')):
    with open(f, encoding='utf-8') as fh:
        catalog += len(json.load(fh))

categories = len(glob.glob(P('data/categories/*.yaml')))

rows.sort(key=lambda r: r['date'], reverse=True)
recent = [dict(r, date=r['date'].isoformat(timespec='seconds')) for r in rows[:10]]
stats = {
    # newest content date, not the build time: identical content must give an identical file (docs/deploy-size.md)
    'generated': recent[0]['date'] if recent else '',
    'brands': {'total': bTotal, 'visible': bTotal - bHidden, 'hidden': bHidden},
    'categories': {'total': categories},
    'cmsProducts': {'total': pTotal, 'hidden': pHidden},
    'catalogProducts': {'total': catalog},
    'pages': dict(total=pageCount, **groups),
    'hiddenItems': bHidden + pHidden,
    'recent': recent,
}
os.makedirs(P('static/admin'), exist_ok=True)
with open(P('static/admin/stats.json'), 'w', encoding='utf-8') as fh:
    json.dump(stats, fh, indent=2)

# stable (non-fingerprinted) copy of the site CSS for the CMS live preview; same file list as layouts/_partials/head.html
css = ['tokens', 'base', 'header', 'components', 'pages', 'footer', 'home', 'product', 'responsive']
with open(P('static/admin/preview.css'), 'w', encoding='utf-8') as fh:
    fh.write('\n'.join(open(P('assets/css', n + '.css'), encoding='utf-8').read() for n in css))
print('admin stats: %d brands, %d CMS products, %d catalog, %d pages' % (bTotal, pTotal, catalog, pageCount))
