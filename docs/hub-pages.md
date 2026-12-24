# Hub pages (listings deeper than 50 pages)

Sub-category and brand lists are 100 products per page. 13 sub-categories (largest 14,075 products) and 11 brands (SKF 35,133) are deeper than 50 pages, so most of their products sat on page 50+. Hub pages split these lists into smaller, real, paginated, indexable pages.

## URLs

| Page | URL | When |
|---|---|---|
| sub-category × brand ("pair hub") | `/products/category/<cat>/<sub>/brand/<brand>` | the sub-category **or** the brand has more than 50 pages, the pair has >= 50 products, and the brand has a page |
| pair × size ("size hub") | `/products/category/<cat>/<sub>/brand/<brand>/<size>` | the pair is still more than 50 pages: bore range in mm (`bore-44-82-mm`) when >= 80% of its products have a bore in mm, otherwise series prefix of the part number (`series-kwve`) |
| pagination | `.../page/<n>` | as for every other listing |

One page per sub-category/brand pair: it is linked from the sub-category page ("Shop by brand") **and** from the brand page ("Shop by sub-category"), so there is no second "brand × sub-category" URL with the same products. A pair that is split into size hubs shows the size grid and only the first 100 products, without pagination (no deep list).

Each hub has its own title, H1, a short intro made only from the data (product count, bore / outer diameter / width ranges in mm), breadcrumb (Home / category / sub-category / brand [/ size]), self-canonical, BreadcrumbList JSON-LD, and is in `sitemaps/hubs.xml`.

## How it is generated

`python3 scripts/build_hubs.py` reads `data/products/*.json`, `data/categories/*.yaml`, `content/brand/*.md` and writes `data/catalog/hubs.json` (deterministic, **not in git**: `build.sh` always runs it before Hugo, `dev.sh` runs it when the data is newer than the file; run it by hand after a product import if you start Hugo yourself). It prints the report: lists deeper than 50 pages, products beyond page 50 with and without hubs, hub and page counts. Options: `--min 50` (smallest pair that gets a hub), `--target 3000` (size hubs are filled to about this many products).

Hugo side: `content/products/_content.gotmpl` (adds the pages), `layouts/products/hub.html` (page), `layouts/_partials/hub-items.html` + `sub-brand-index.html` (product lists, same order as the sub-category list), "Shop by brand" in `layouts/products/page.html`, "Shop by sub-category" in `layouts/brand/page.html`, hub branch in `layouts/_partials/seo.html`.

## Known limits

- Products with no sub-category in the data (about 340) are only in brand lists; the ones deep in a brand list (about 240: housings neutral/SKF, special bearings INA) have no hub. Fix in the data (give them a sub-category).
- Pairs under 50 products get no hub (about 8 products end up beyond page 50 because of that).
- CMS-added products (`content/product/*.md`) are included in hub lists but not in `hubs.json` counts until `build_hubs.py` also reads them (currently none exist).
- Bore ranges use mm values only; inch sizes are in the "Bore not listed" hub.

## Checks

`node scripts/check_click_depth.mjs <build dir> --data` (click depth from the homepage), `node scripts/check-internal-links.mjs <build dir>`, `node scripts/check-jsonld.mjs <build dir> --pins`, `python3 scripts/check_sitemap_lastmod.py <build dir>`.

## "Other part numbers" per brand

`scripts/build_hubs.py` also writes `hubs.json` → `more`: for each brand, every product no other list carries within 50 pages
(unlisted products, and listed ones past page 50 everywhere, mostly without a sub-category). Pages `/brand/<slug>/more[/page/n]`
(`layouts/brand/more.html`); the brand page links to each of them, so these products are 4 clicks from the homepage.
