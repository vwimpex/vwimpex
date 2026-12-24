#!/usr/bin/env bash
# Local development server.
#   ./dev.sh                         → hugo server with 50 sample products per category (fast)
#   ./dev.sh <product-slug>          → also builds that product (+ 100 around it), e.g. ./dev.sh rexroth-ball-bearings-r0531-212-10
#   ./dev.sh <category-slug>         → one whole category, e.g. ./dev.sh gearbox  (ball-bearings ≈ 65k pages: slow, needs RAM)
#   PORT=1414 ./dev.sh ...           → other port (default 1313)
set -euo pipefail
cd "$(dirname "$0")"
ARG="${1:-}"
PRODUCTS="sample"
if [[ -n "$ARG" ]]; then
  PRODUCTS="$(python3 - "$ARG" <<'PY'
import json, glob, os, sys
arg = sys.argv[1].strip().strip('/').split('/')[-1]
if os.path.exists(f"data/products/{arg}.json"):
    print(arg); sys.exit()
for f in sorted(glob.glob('data/products/*.json')):
    items = json.load(open(f))
    for i, p in enumerate(items):
        if p['slug'] == arg:
            cat = os.path.basename(f)[:-5]
            print(f"{cat}@{max(0, i - 50)}-{i + 50}"); sys.exit()
sys.stderr.write(f"'{arg}' is not a product slug or category in data/products/\n"); sys.exit(1)
PY
)"
fi
# related-products data for the product pages (scripts/build-related.mjs → assets/related, ~1.5 min; re-run when data/products changes)
[[ -f assets/related/_split.json && -z "$(find data/products -name "*.json" -newer assets/related/_split.json | head -1)" ]] || node --max-old-space-size=4096 scripts/build-related.mjs
# product data for products not built locally (shown by the 404 page)
[[ -d static/pdata && -z "$(find data/products -name "*.json" -newer static/pdata | head -1)" ]] || python3 scripts/build_pdata.py .
# hub pages (data/catalog/hubs.json, generated, not in git; docs/hub-pages.md): rebuild when the data is newer than the file
python3 scripts/build_admin_stats.py . >/dev/null
python3 scripts/build_bulk_index.py .
[[ -f data/catalog/hubs.json && -z "$(find data/products data/categories content/brand config/_default/params.yaml scripts/build_hubs.py -newer data/catalog/hubs.json -print -quit)" ]] || python3 scripts/build_hubs.py --quiet
# forms: same markup as Netlify (data-netlify + hidden form-name) so quote/contact work locally without the own-server /api/form.
# Local POST /thank-you is answered by Hugo. HUGO_FORMS=server ./dev.sh -> test the own-server markup (needs /api/form).
export HUGO_FORMS="${HUGO_FORMS:-netlify}"
# customer accounts (Supabase): public URL + publishable key for local testing, see README
[[ -f supabase.env ]] && source supabase.env
PORT="${PORT:-1313}"
# admin data tabs (Quotes / Contacts / Customers): mock-data function server on :8889 (fake data only, no secrets), stopped when dev.sh ends
node scripts/admin-data-dev.mjs & MOCK_PID=$!
trap 'kill $MOCK_PID 2>/dev/null' EXIT
echo "HUGO_PRODUCTS=$PRODUCTS"
[[ -n "$ARG" && "$PRODUCTS" == *@* ]] && echo "Open: http://localhost:$PORT/product/$(basename "$ARG")"
HUGO_PRODUCTS="$PRODUCTS" hugo server --port "$PORT" --disableFastRender
