"""Shared by import_sheet.py and build_bulk_index.py: the rules file (static/admin/bulk/rules.json, also read by the
Bulk Upload page) and the site data a sheet is checked against. Needs PyYAML only."""
import glob, json, os, re
import yaml

SITE = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
with open(os.path.join(SITE, 'static/admin/bulk/rules.json'), encoding='utf-8') as _f:
    RULES = json.load(_f)

norm = lambda s: re.sub(r'[^a-z0-9]', '', str(s or '').lower())
# exact-product key: only case and spaces are ignored ("32/22" and "3222" stay different parts)
part_key = lambda s: re.sub(r'\s+', '', str(s or '')).lower()


def slugify(s):   # same rule as sl() in build_products.py
    s = re.sub(r"[./'\"()+,®*#]", '', str(s).lower())
    return re.sub(r'[^a-z0-9]+', '-', s).strip('-')


def front_matter(path):
    m = re.match(r'---\s*\n(.*?)\n---', open(path, encoding='utf-8').read(), re.S)
    return (yaml.safe_load(m.group(1)) if m else None) or {}


def categories(site=SITE):
    """-> [{slug, name, subs: [[slug, shown name, [other accepted names]]]}] in menu order."""
    cats = sorted((yaml.safe_load(open(f, encoding='utf-8')) for f in glob.glob(site + '/data/categories/*.yaml')),
                  key=lambda c: c.get('weight', 0))
    path = site + '/data/catalog/categories.json'
    crawl = json.load(open(path, encoding='utf-8')) if os.path.exists(path) else {}
    out = []
    for c in cats:
        subs = []
        for s in c.get('subcategories') or []:
            h1 = (crawl.get(f"/products/category/{c['slug']}/{s['slug']}", {}).get('h1') or '').split('/')[-1].strip()
            # exact sub-category name wins over a heading
            subs.append([s['slug'], s.get('heading') or s['name'], [n for n in (s['name'], s.get('heading'), h1) if n]])
        out.append({'slug': c['slug'], 'name': c['name'], 'subs': subs})
    return out


def cat_maps(cats):
    catmap, submap = {}, {}
    for c in cats:
        catmap[norm(c['name'])] = catmap[norm(c['slug'])] = c['slug']
        for slug, shown, names in c['subs']:
            for n in names:
                submap.setdefault((c['slug'], norm(n)), (slug, shown))
        for slug, shown, _ in c['subs']:
            submap.setdefault((c['slug'], norm(slug)), (slug, shown))
    return catmap, submap


def load_site(site=SITE):
    load = lambda f: json.load(open(f, encoding='utf-8'))
    cats = categories(site)
    catmap, submap = cat_maps(cats)
    brands, brand_slugs, cms = {}, set(), {}
    for f in sorted(glob.glob(f'{site}/content/brand/*.md')):
        if os.path.basename(f).startswith('_'): continue
        fm = front_matter(f)
        brand_slugs.add(os.path.basename(f)[:-3])
        if fm.get('title'):
            brands[norm(fm['title'])] = {'title': str(fm['title']), 'page': True, 'hidden': bool(fm.get('draft'))}
    for f in sorted(glob.glob(f'{site}/content/product/*.md')):
        if os.path.basename(f).startswith('_'): continue
        fm = front_matter(f)
        slug = fm.get('slug') or os.path.basename(f)[:-3]
        cms[slug] = {**fm, 'slug': slug}
    slugs, parts = set(), {}

    def add(p, is_cms):
        slugs.add(p['slug'])
        if p.get('brand'):
            brands.setdefault(norm(p['brand']), {'title': str(p['brand']), 'page': False, 'hidden': False})
        if p.get('brand') and p.get('part'):
            parts.setdefault((norm(p['brand']), part_key(p['part'])), []).append(
                {'slug': p['slug'], 'cat': p.get('cat', ''), 'cms': is_cms, 'rec': p})

    for p in cms.values():
        add(p, True)
    for f in sorted(glob.glob(site + '/data/products/*.json')):
        for p in load(f):
            if p['slug'] not in cms:   # a CMS file replaces the catalog record
                add(p, False)
    red = site + '/data/catalog/redirects.json'
    redirects = set(load(red)) if os.path.exists(red) else set()
    slugs.update(redirects)
    return {'cats': cats, 'catmap': catmap, 'submap': submap, 'brands': brands, 'brand_slugs': brand_slugs,
            'slugs': slugs, 'parts': parts, 'redirects': redirects, 'cms': cms}
