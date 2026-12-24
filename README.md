# VW Impex – Hugo website + Decap CMS

New static version of vwimpex.com (old site: PHP CodeIgniter). Same URLs as the old site, same CMS as the Bionic site (Decap CMS).

## 1. Run locally
```bash
hugo server                          # http://localhost:1313  (50 sample products per category)
HUGO_PRODUCTS=gearbox hugo server    # or pick categories
```
Hugo **extended v0.146+** (tested 0.152.2). All links work locally as on the live site (`/about-us`, `/brand/skf-bearings`):
`config/development/hugo.toml` switches `hugo server` to folder URLs; production builds (`hugo`, Netlify) still write `about-us.html`.

CMS locally: in a 2nd terminal run `npx decap-server`, then open http://localhost:1313/admin/ (no login needed locally).
After adding a product in the CMS locally, restart `hugo server` to see it.

### Easiest: ./dev.sh
```bash
./dev.sh                                        # normal (50 products per category)
./dev.sh rexroth-ball-bearings-r0531-212-10     # opens with that product built
./dev.sh gearbox                                # one whole category
```

### See every product locally (same as the live site)
`hugo server` builds a sample (fast, low memory): the first 50 products per category and the first 24 of every sub-category (so the first page of every product list works). Other `/product/...` URLs give 404 there.
- One category: `HUGO_PRODUCTS=ball-bearings hugo server`
- Whole site exactly like Netlify (all ~234k products, clean URLs from `static/serve.json`):
  ```bash
  ./build.sh                 # ~25 min, ~4 GB in public/
  npx serve@14 public        # http://localhost:3000/product/rexroth-ball-bearings-r0531-212-10
  ```
  Faster test: `HUGO_PRODUCTS="ball-bearings@59000-59100,gearbox" hugo --minify && npx serve@14 public`

## 2. Deploy on Netlify (testing)
1. Push this folder to a GitHub repo (branch `main`).
2. Netlify → **Add new site → Import from Git** → pick the repo. Build settings come from `netlify.toml`.
3. **CMS login (same as Bionic):** Netlify → Site → **Identity → Enable**. Registration: **Invite only**.
   Then **Identity → Services → Git Gateway → Enable**. Invite your email under **Identity → Invite users**.
4. Open the invite email → set password → you land on `/admin/`.

The Netlify build is a **test build** (`netlify.toml`): Netlify allows ~54,000 files per folder, so it builds
~51,000 of the ~239,000 product pages and the site is `noindex` (Google ignores it).
For production with all products use AWS S3 + CloudFront or an own server and run `./build.sh` (see 6).

## 3. What you can edit in the CMS (`/admin/`)
| CMS section | What | File(s) |
| --- | --- | --- |
| Pages | Home (all texts), About, Brands intro, Contact, Get a Quote, Sign in/up, Thank you, 4 policies | `content/*.md` |
| Shared sections | Feature strip, numbers, values, benefits, specialities, featured brands | `data/content.yaml` |
| Catalog · Categories | 16 categories + 251 sub-categories: name, description, image, icon, order. Add new ones too | `data/categories/*.yaml` |
| Catalog · Brands | 277 brands: name, logo, description. Add new brands | `content/brand/*.md` |
| Catalog · Products | **Add a new product**, or **edit an existing one** (price, weight, sizes, description, image, PDF, hide) | `content/product/*.md` |
| Settings | Phone, email, offices, logo, menus | `config/_default/params.yaml`, `menus.yaml` |

**Edit an existing product:** open `/admin/` once in your browser (this unlocks editor links), then open any product
page on the site and click **“✎ Edit this product in CMS”**. The CMS opens with all current data filled in →
change price / weight / text → **Publish**. Netlify rebuilds in a few minutes.
A product saved in the CMS always wins over the bulk data. **Hide this product** removes it from the site.

**Price:** leave empty → page shows “Get a Quote”. Filled → shows “₹ … excl. GST”.

## 3b. Search, brand lists, currency, SEO
- **Search** `/search?q=` (header icon + home search box): part number (prefix), brand and category. Index: `static/search/` (built by the script below).
- **Brand pages** list all products of that brand (search + pages). Lists: `static/data/brand/<slug>.json`.
- **Sub-category pages** list all products (search, brand filter, pages). Lists are made by Hugo (`data/list/...`).
- **Currency switch** INR / USD in the top bar. Rate: CMS → Settings → USD rate.
- **SEO**: product titles like the old site (`BRAND - PART | Sub-category | d × D × B mm`), generated meta descriptions,
  JSON-LD (Product, BreadcrumbList, Organization), sitemap index. Logic: `layouts/_partials/seo.html`.
- Products added in the CMS (or by Bulk Upload) appear on their page, category and brand lists, sitemap and search
  after the next build.

## Tests
```bash
python3 -m unittest discover -s tests     # sheet check (command line)
node --test tests/bulk.test.mjs           # Bulk Upload page logic
npm run test:e2e                          # product page in a browser: builds the sample site, desktop / tablet / mobile
node tests/e2e_bulk.mjs                   # Bulk Upload end to end; needs hugo server + npx decap-server, writes and removes TESTBRAND files
```
The browser tests need playwright (`npm i --no-save playwright && npx playwright install chromium`).

## 4. Bulk product updates (Excel)
**Up to 2,000 products: use Bulk Upload** (`/admin/bulk/`, see `docs/import-template.md`). Netlify: invite users under
Identity, enable Git Gateway; for a test branch enable its branch deploy. Locally: `hugo server`, `npx decap-server`,
`python3 scripts/build_bulk_index.py .`, then http://localhost:1313/admin/bulk/.

For changes to hundreds/thousands of products use the admin export (Excel) instead of the CMS:
```bash
# 1. Admin panel → Manage Products → Advance Search → Range 1–4000 → Export (repeat per range), put the .xlsx files in exports/
python3 scripts/merge_export.py exports/ products_export.csv
# 2. Rebuild product data, lastmod state, search index and brand lists
#    (old URLs are kept via data/catalog/product-slugs.json = 233,557 slugs crawled from the old site)
python3 scripts/build_products.py products_export.csv . data/catalog/product-slugs.json
# add --include-hidden to also publish the 5,210 admin products that were not visible on the old site
```
Writes: `data/products/*.json`, `data/catalog/lastmod-state.json` (hash + last-changed date per product; commit it – dates only move when a record changes), `static/search/`, `static/data/brand/`, `data/brandcounts.json`.

### Old-site extras and redirects
- `data/catalog/old-site-extra.json`: 5,214 products that are live on the old site and in its sitemap but not in its category/brand lists.
  They get a page, sitemap entry and search entry, but are not shown in category lists or the main brand list (field `unlisted: true`, same as the old site). So that every product stays within 4 clicks, each brand page links to `/brand/<slug>/more`, which lists them (and the few products past page 50 of every other list).
- `data/catalog/redirects.json`: 336 old URLs that the old site redirected to another product (duplicates, e.g. `…-1` → `…`).
  No page is built for them. Netlify: 301 rules in `static/_redirects` (written by `build_products.py`); other hosts: Hugo alias redirect pages; locally: the 404 page redirects.

## 5. URLs (same as the old site)
| Page | URL | Source |
| --- | --- | --- |
| Static pages | `/`, `/about-us`, `/brands`, `/contact-us`, `/getQuote`, `/signin`, `/signup`, `/terms-and-condition`, `/privacy-policy`, `/return-policy`, `/cookies-policy` | `content/*.md` |
| Categories | `/products/category/<cat>`, `/products/category/<cat>/<sub>` | `content/products/_content.gotmpl` + `data/categories/` |
| Brands | `/brand/<slug>` | `content/brand/*.md` |
| Products | `/product/<slug>` | `content/product/_content.gotmpl` + `data/products/*.json` + CMS files |
| Product quote | `/getQuote/<slug>` → quote form with product pre-filled | `static/_redirects` |
| Sitemaps | `/sitemap-main.xml` (index) → `sitemaps/products-<category>-N.xml` (≤10,000 URLs), `categories.xml`, `brands.xml`, `pages.xml` | `scripts/make_sitemaps.py` (run by build.sh after the build) |

Hugo writes `about-us.html` (`uglyURLs`); `static/_redirects` serves it at `/about-us`. Full old ↔ new list: `vwimpex-url-list.csv`.

## 6. Production build (all products)
Hugo keeps every page in memory (~240k pages need >8 GB), so `build.sh` builds in chunks via `HUGO_PRODUCTS`:
```bash
./build.sh        # ~15 min, ~3.5 GB in public/
```
`HUGO_PRODUCTS`: `sample` (default) · `none` · `all` · `ball-bearings@0-33000,gearbox` (categories / index ranges).

## 7. Where things are
- Styles `assets/css/` · JS `assets/js/main.js` (menu, brand filter, product list, quote pre-fill, editor links)
- Icons `data/icons.yaml` (one SVG sprite) · Templates `layouts/`
- Not static (stays on the old backend for now): cart, checkout, login. Sign in / Sign up forms post to `shopURL` (client decision pending).

## Why a product URL can be 404 locally (VW-06)
`hugo server` / `hugo` build only a **sample** of products (`HUGO_PRODUCTS=sample`: ~50 per category + 24 per sub-category), so most
sitemap URLs 404 locally. Example: `neutral-ball-bearings-e205e` is in `data/products/ball-bearings.json` (index 30629) and builds fine
(verified: `HUGO_PRODUCTS="ball-bearings@30629-30630" hugo` → `/product/neutral-ball-bearings-e205e` with self-canonical). Use `./dev.sh <product-slug>`
to build one product (+ 100 around it); production runs `./build.sh` (all products).
List pages: `hugo server` builds only the first 3 pages of every list (`HUGO_LISTPAGES=all` for all, production builds do all).

## Customer accounts (Supabase)

Customers sign up / sign in with **Supabase Auth** (free tier). This is completely separate from the CMS login
(Netlify Identity + Git Gateway, invite-only, roles `admin`/`editor`), so a customer account can never reach the repo.

**Pieces:** `supabase/schema.sql` (tables `profiles`, `quotes` + Row Level Security), `assets/js/auth.js` (all browser logic;
loads `supabase-js` from the jsDelivr CDN, pinned + integrity hash, only when a page needs it), pages `/signin`, `/signup`,
`/forgot-password`, `/reset-password`, `/account` (noindex). Get Quote keeps its Netlify Form (admin email) and, when the
visitor is logged in, also inserts a row into `quotes`. Customers can read/insert only their own rows (RLS); they cannot change a quote's status.

### One-time setup
1. Supabase → new project → **SQL Editor** → run `supabase/schema.sql`. Existing project from an earlier version: run `supabase/migrations/002_profile_upsert.sql` instead/as well (adds the company-registration column, the profile INSERT policy and back-fills missing profile rows; safe to repeat).
2. **Authentication → Providers → Email:** enabled, **Confirm email ON**, minimum password length 8.
3. **Authentication → URL Configuration:** Site URL = the live URL; Redirect URLs = `https://<site>.netlify.app/**`,
   `https://*--<site>.netlify.app/**` (deploy previews), `http://localhost:1313/**`.
4. Netlify → Site configuration → Environment variables (build scope):
   - `HUGO_SUPABASE_URL` = Project URL, `HUGO_SUPABASE_ANON_KEY` = the **anon public** key (Project Settings → API).
   - `SECRETS_SCAN_OMIT_KEYS` is already in `netlify.toml` (these two values are public and appear in the built pages).
   - NEVER put the `service_role` key in a `HUGO_*` variable or in the browser. Admin features (later Customers / Quotes tabs)
     go through a Netlify Function with `SUPABASE_SERVICE_ROLE_KEY` (secret, Functions scope) that first checks the caller is a Netlify Identity `admin`.

### Test locally
Copy `supabase.env.example` to `supabase.env` (git-ignored; `dev.sh` loads it) and fill in the Project URL and the publishable/anon key, then `./dev.sh` (no `netlify dev` needed, no Functions yet).
supabase-js v2 accepts the new `sb_publishable_...` key exactly like the old anon key.
Without these variables the account pages show "Accounts are not available on this site yet".
Check RLS with two accounts: user B must see none of user A's quotes or profile.

### Emails
**BEFORE LAUNCH: set up custom SMTP in Supabase** (steps below). The built-in email only allows a few messages per hour and is meant for testing; with it, real customers will not receive verification / reset emails.
Supabase's built-in email is for testing only (very low rate limit; may only deliver to your team's addresses).
Own SMTP later: Supabase → Project Settings → Authentication → **SMTP Settings** → enable custom SMTP (host, port, user, password,
sender). Set SPF/DKIM for the sender domain. No code change.
Free projects pause after ~1 week of inactivity (sign-in fails until resumed in the dashboard).

### CMS "View live site" / "View Live" URLs
`static/admin/config.yml` → `site_url` and `display_url` are currently **https://vwimpex.netlify.app** (the new site is only on Netlify; vwimpex.com is still the old PHP site).
**When the domain moves, set both back to `https://vwimpex.com`.** `site_url` drives the "View Live" button on each entry; `display_url` drives the header link; the dashboard's "View live site" links (`static/admin/dashboard.html`) also contain the Netlify URL.

## Admin data tabs: Quotes, Contact messages, Customers

Private pages in the CMS (`/admin/data.html#quotes | #contacts | #customers`, also linked in the CMS header/sidebar and the dashboard).
Data is read by ONE Netlify Function, `netlify/functions/admin-data.mjs`; the browser never sees any secret.
- **Quotes** = Supabase `quotes` (account quotes) + Netlify Forms `quote` (guest quotes); a logged-in customer's quote exists in both and is merged (email + product + time).
- **Contact messages** = Netlify Forms `contact`. **Customers** = Supabase Auth users + `profiles` + their quote count.
- Search, date range, pagination (25/page) run on the server; "Download CSV" exports all rows of the current filter.

**Environment variables** (function only; do NOT prefix with `HUGO_`, that would put them in the built pages):

| Variable | Where to get it |
|---|---|
| `SUPABASE_URL` | Supabase → Project Settings → API → Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | same page → `service_role` / secret key (full access: never put it in the repo, browser or chat) |
| `NETLIFY_API_TOKEN` | Netlify → User settings → Applications → Personal access tokens |
| `NETLIFY_SITE_ID` | Netlify → Site configuration → Site details → Site ID |

Set them in **Netlify → Site configuration → Environment variables**, turn **"Contains secret values" ON**, scope: Functions. Redeploy afterwards. `.env.example` lists the names (empty); a local `.env` is git-ignored.

**Who can open it:** only logged-in Netlify Identity users (the CMS editors); the function answers 401 to everyone else.
Make Identity **invite-only**: Netlify → Site configuration → Identity → Registration preferences → **Invite only**. Then invite editors under Identity → Invite users.

**Local test without secrets:** `./dev.sh` also starts `scripts/admin-data-dev.mjs` (mock server on :8889, fake data). The browser pages use it automatically on localhost. `?mock=1` is refused in production (`NODE_ENV=production` or a deployed Lambda).

## First-visit speed

- Font: Roboto is served from `static/fonts/` (one Latin variable file). Caching headers: `docs/caching.md`.
- Critical CSS: `assets/css/critical-{home,product,list}.css` is inline in those pages. **After changing CSS or the top part of a page, run it again**, otherwise the first screen can flash old styles:
  `hugo -d ~/vwimpex-css && PLAYWRIGHT=… CHROMIUM=… node scripts/build_critical_css.mjs ~/vwimpex-css`
- Category images: `python3 scripts/localize_category_images.py` (needs Pillow) after adding a category image by CDN path.
