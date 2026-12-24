#!/usr/bin/env bash
# Full production build in chunks (Hugo keeps every page in memory; ~240k product pages at once needs >8 GB).
# Builds into a FRESH folder (public.build) and only replaces public/ when every step has succeeded, so a deploy can never
# ship a mix of old and new template pages, or a half-finished build.
#   1) related-products data  2) base site (all non-product pages)  3) product pages, ~40k per run, added into the same folder  4) sitemaps
set -euo pipefail
cd "$(dirname "$0")"
OUT=public.build
HUGO="hugo --minify --gc -d $OUT"
# related-products data for the product pages (assets/related; not in git; includes CMS products)
node --max-old-space-size=4096 scripts/build-related.mjs
# hub pages for lists deeper than 50 pages (data/catalog/hubs.json, docs/hub-pages.md)
python3 scripts/build_admin_stats.py .
# Bulk Upload page: site index (all products) + the current data of every catalog product (used when a sheet updates one)
python3 scripts/build_bulk_index.py .
python3 scripts/build_pdata.py .
python3 scripts/build_hubs.py
python3 scripts/check_search_index.py   # every product in data must be in the search index (exits 1 and lists the missing slugs)
rm -rf "$OUT"
START="$(mktemp)"
HUGO_PRODUCTS=none $HUGO
CHUNKS=(
  "ball-bearings@0-33000" "ball-bearings@33000-70000"
  "roller-bearings@0-26000" "roller-bearings@26000-60000"
  "special-bearings@0-25000" "special-bearings@25000-60000"
  "housings,thrust-bearings,couplings,gearbox,tools-for-bearings,power-transmission,clamping-element,bearing-accessories,roller-and-inline-skates-accessories"
  "linear-bearings,sealssnap-rings,clutch-and-brakes,parts-for-bearings"
)
for c in "${CHUNKS[@]}"; do
  echo "== products: $c"
  HUGO_PRODUCTS="$c" $HUGO --disableKinds sitemap,robotstxt,404
done
# sanity: every product page must come from this build (new template), none from an older one
OLD="$(find "$OUT/product" -name '*.html' ! -newer "$START" 2>/dev/null | head -1)"; rm -f "$START"
[[ -z "$OLD" ]] || { echo "ABORT: $OUT contains a page not made by this build ($OLD); public/ left untouched"; exit 1; }
STALE="$(grep -L 'pd-layout' $(find "$OUT/product" -name '*.html' | head -200) 2>/dev/null | head -1 || true)"
[[ -z "$STALE" ]] || { echo "ABORT: $STALE is not in the new product layout; public/ left untouched"; exit 1; }
# sitemaps from the finished build: only built, canonical, indexable URLs; real lastmod (see scripts/make_sitemaps.py)
python3 scripts/make_sitemaps.py "$OUT"
echo "Pages: $(find "$OUT" -name '*.html' | wc -l)"
rm -rf public.old; [[ -d public ]] && mv public public.old
mv "$OUT" public && rm -rf public.old
echo "public/ replaced by the fresh build"
