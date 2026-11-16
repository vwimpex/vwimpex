# VW Impex (Hugo) – TASK STATUS

Scan date: 2026-11-16 · Commits scanned: `8d5c4e00` first commit, `753e4e31` new website, `5415b1a3` new chg, `6ee68c6e` chg, `b12afa1e` Old-site URLs, redirects, product filters.
Legend: ✅ Done · ⚠️ Partial · ❌ Not done · 🔒 Code se check nahi ho sakta (server / Search Console)

> Ye "BEFORE" snapshot hai (fixes se pehle). Fixes ke baad ka status neeche **"AFTER FIXES"** section mein hai.

---

## LIST 1 – Veloice checklist (BEFORE)

| ID | Status | Proof / reason |
|---|---|---|
| VW-01 Sitemap | ⚠️ | `layouts/sitemap.xml` = index + `sitemap-pages.xml` + `static/sitemaps/products-N.xml` (6 child files). Lekin **koi `<lastmod>` nahi** (`layouts/sitemap.xml:6`, `scripts/build_products.py` sitemap writer). changefreq/priority bhi nahi hain ✅. Product sitemaps mein `https://vwimpex.com` hard-baked (build_products.py reads baseURL), pages sitemap `.Permalink` use karta hai (dev server pe localhost). Product data mein koi update-date field hi nahi (`data/products/*.json` keys: id, slug, cat, sub, brand, part, …). |
| VW-02 /getQuote/<product> | ❌ | Product page `layouts/product/page.html:41`, card `_partials/product-card.html:20`, JS cards `assets/js/main.js:~85` & `product-list.js`, 404 fallback `layouts/404.html` sab `/getQuote/<slug>` banate hain. Rewrite `static/serve.json` aur dev redirect `config/development/hugo.toml` bhi per-product URL serve karte hain. `layouts/robots.txt` mein `Disallow: /getQuote` **nahi**. |
| VW-03 404 / 410 / 301 | 🔒/⚠️ | Missing URL pe 404 host ka kaam hai. Code mein: `layouts/404.html` (JS se pdata fallback – host 404 status deta hai). 301 sirf `data/catalog/redirects.json` (duplicates → target) se, `static/_redirects` (358 lines, `301!`). 410 discontinued ke liye koi list/rule nahi. |
| VW-04 Internal links final URL | ⚠️ | Production: no-trailing-slash canonical (`uglyURLs=true`, `static/serve.json trailingSlash:false`, `_redirects` `/about-us/ → /about-us`). Dev server pe `uglyURLs=false` → folders → `/about-us` → 301 `/about-us/`. Brand links (`brand-map.html`) dev pe trailing slash dete, baaki bina → inconsistent. `clean-url.html` trailing `/` nahi hatata. Sitemap-pages mein slash wale URLs. |
| VW-05 Pagination / listing | ❌ | Brand + sub-category lists JS buttons (`assets/js/main.js:97-114`, `product-list.js:68-95`), `PER=15`, pager `<button data-p>` – koi `<a href>` nahi. HTML mein sirf pehle 12 products. Related products product page pe nahi. 243 sub-categories, sabse badi 14,075 products; brand SKF 35,133. |
| VW-06 neutral-ball-bearings-e205e | ⚠️ | Data mein **hai** (`data/products/ball-bearings.json`, `data/catalog/product-slugs.json`, `static/sitemaps/products-1.xml`). Local pe 404 kyunki `HUGO_PRODUCTS` default `sample` (`content/product/_content.gotmpl`) – sirf ~50/category build hota hai. Self-canonical `_partials/head.html:7`. Homepage redirect koi nahi ✅. |
| VW-07 www / test host links | ⚠️ | Code mein `www.`/`test.vwimpex.com` hard-coded nahi (grep). `baseURL=https://vwimpex.com/`. Lekin `netlify.toml` build `-b $DEPLOY_PRIME_URL` → Netlify preview host sitemap/canonical mein jaata hai (test only). One-host redirect = 🔒 hosting. |
| VW-08 Duplicate URL patterns | ⚠️ | `/getQuote/<slug>` (VW-02), `.html` + clean URL dono (cleanUrls), alias redirect pages (`layouts/alias.html`, noindex). Sort/filter client-side only (koi URL nahi) ✅. `?per_page` koi nahi ✅. |
| VW-09 Speed / caching | 🔒 | `netlify.toml` sirf `/css/*`, `/js/*` immutable. Full-page cache / TTFB host pe. |
| VW-10 Product + Breadcrumb JSON-LD | ✅ | `_partials/seo.html:25-33` (Product + BreadcrumbList, server HTML), visible breadcrumb `layouts/product/page.html:13-19`. |
| VW-11 403 / duplicate fonts | ✅ | desoslide/Roboto/Font Awesome code mein nahi (grep). Fonts: Inter + Sora ek hi Google Fonts link (`_partials/head.html:20`). |
| VW-12 Images | ⚠️ | Product/card/list images pe width/height + `loading=lazy` ✅. Lekin: (a) `product-img.html` product ki image na ho to sub/category image dikhata hai – **237,853 / 238,774 products ke paas apni image nahi** → shared image; (b) 3 category/sub `image:` = `…/category_images/` (khali) → 503 (`data/categories/clamping-element.yaml:8`, `roller-and-inline-skates-accessories.yaml:14`, `ball-bearings.yaml:174`); (c) `home.html:97` brand logo pe width nahi; JSON-LD image same khali URL. |
| VW-13 Comments / ?v / sitemap redirect | ⚠️ | HTML comments: templates `{{/* */}}` use karte hain, `--minify` HTML comments hata deta hai ✅. `?v=2020` koi nahi ✅. `/sitemap.xml → /sitemap-main.xml` ka rule nahi; aur `/sitemap-main.xml` exist nahi karta (index file `sitemap.xml` hai). |
| VW-14 Category slugs | ❌ | 6 number-suffix (`skf-ball-bearing-1`, `high-temperature-ball-bearings-1`, `bearings-for-housings-1`, `bushing-1`, `ball-spline-1`, `skf-taper-roller-bearing-2`) + brand naam wale ~26+ slugs (`data/categories/*.yaml`). Merge/301 map nahi hai. |
| VW-15 Hidden/deleted 200 | 🔒/⚠️ | Hugo static build: jo data mein nahi woh page nahi banta (host 404). `unlisted` products (136) page + sitemap mein hain, lists mein nahi (`products-in.html`). |
| VW-16 Variant pages | ⚠️ | Har variant ka apna page + spec table (`product/page.html:57-72`, di/do/w/l/kg/bore/cage/seal/lub). Variants merge/noindex nahi ✅. Lekin spec difference data-dependent (237k mein 'cage/seal' sirf 50% ke paas) – content check chahiye. |
| E-03 GA4 + quote conversion | ❌ | `gtag`/GA4 code kahin nahi (grep). Quote form Netlify Forms → `/thank-you` (`layouts/quote.html:6`), koi conversion event nahi. |
| E-04 Wrong headers / admin | 🔒/⚠️ | Headers server ki baat. `/admin/` `static/admin/` mein public (Decap CMS); `robots.txt` mein admin Disallow nahi ✅ (as required), lekin admin public hai → auth hosting pe. |
| New-site: `/product/<slug>`, self-canonical | ✅ | `_content.gotmpl` path `.slug`; `head.html:7`. |
| New-site: sort/filter noindex | ✅ | Filters JS-only, URL generate nahi hote. |
| New-site: split sitemaps | ⚠️ | Hai (45k/file) – VW-01 ke issues. |
| New-site: one-host redirect | 🔒 | Hosting. |
| New-site: homepage schema | ✅ | `seo.html:36` Organization JSON-LD (WebSite schema nahi). |
| New-site: staging password + noindex | ⚠️ | `HUGO_NOINDEX` → meta robots + `Disallow: /` (`head.html:5`, `robots.txt`). `X-Robots-Tag` + password = 🔒 hosting. |
| New-site: launch se pehle har sitemap URL 200 | ❌ | Netlify test build sirf ~51k products banata hai (`netlify.toml`), baaki 404; full build `build.sh`. Launch-time check zaroori. |
| Do-not-do: `?per_page` block | ✅ | Koi per_page param/rule nahi. |
| Do-not-do: variants merge/noindex | ✅ | Nahi kiye. |
| Do-not-do: filler text | ⚠️ | `layouts/brand/page.html` fallback paragraph jab brand .md mein content na ho (1 brand file khali). Product pages pe filler nahi. |

### Tumhare local observations – code se confirm
- **Sitemap mein `<lastmod>` nahi** – ✅ sahi: `layouts/sitemap.xml:6` aur `build_products.py` dono sirf `<loc>` likhte hain; data mein date field hi nahi.
- **Product sitemap `https://vwimpex.com`, pages sitemap localhost** – ✅ sahi: product sitemaps static files hain, `build_products.py` config se baseURL padhke *generate time* pe bake karta hai; pages sitemap `.Permalink` = server ka baseURL (`hugo server` → localhost:1313).
- **~99% sitemap product URLs local pe 404** – ✅ sahi: `HUGO_PRODUCTS` default `sample` (~50 per category + 24 per sub) → ~1,800 / 238,774 pages build (`content/product/_content.gotmpl`, `dev.sh`).
- **Product page pe `/getQuote/<slug>`, robots mein Disallow nahi** – ✅ (VW-02 ke proofs).
- **Menu/footer bina trailing slash → redirect** – ✅ lekin dev-only: `config/development/hugo.toml` `uglyURLs=false` → Hugo server `/about-us` ko `/about-us/` pe 301 karta hai. Production (`uglyURLs=true` + host) pe no-slash final hai.
- **Pagination JS buttons, 171 products mein HTML mein 24 links** – ✅ `product-list.js`/`main.js` (PER=15 + 12 server-rendered cards + sidebar links).
- **Product image src `category_images/` khali → 503** – ✅ 3 category/sub entries ka `image:` khali filename (upar VW-12).
- **26 slugs mein brand naam, 6 mein number suffix** – ✅ number-suffix = 6 exact; brand = 26+ (meri scan mein zyada, list VW-14 fix ke saath).
- **`/sitemap-main.xml` 404; `neutral-ball-bearings-e205e` 404** – ✅ dono: file hi nahi / sample build (VW-06 upar).

---

## LIST 2 – Extra kaam (checklist ke bahar)

| Feature | Kahan | Kyun useful |
|---|---|---|
| Hugo site + design system (tokens/base/header/components/pages/footer/home/responsive CSS, Hugo Pipes bundle + fingerprint) | `assets/css/*`, `layouts/_partials/head.html` – `753e4e31` | Fast, cacheable, consistent UI |
| Header: topbar, mega-menu (14 categories), mobile menu, search/sign-in/quote buttons | `layouts/_partials/header.html`, `assets/js/main.js` | Easy navigation to 240+ sub-categories |
| Currency switch INR/USD (stored in localStorage, rate in params) | `header.html:11-13`, `main.js:99,141-144`, `params.yaml usdRate` | International buyers prices apni currency mein dekh sakte hain |
| Site search (`/search?q=`) with part-number prefix index shards | `layouts/search.html`, `static/search/*.json`, `main.js:29-120` | 2.3 lakh parts bina server ke searchable |
| Sign in / Sign up pages | `layouts/signin.html`, `signup.html`, `content/signin.md` | Old site parity |
| Quote form (Netlify Forms + honeypot) + `/thank-you` page | `layouts/quote.html`, `contact.html`, `content/thank-you.md` | Leads bina backend ke aate hain |
| Quote form pre-fill product from URL | `main.js:120-128` | Product se quote par context |
| Decap CMS (`/admin`) – pages, shared sections, categories, brands, products, settings, menus | `static/admin/config.yml` (1,126 lines) | Non-dev team content/catalog edit kar sakti hai |
| "✎ Edit this product in CMS" button (editor-only, localStorage flag) | `layouts/product/page.html:44-50`, `main.js:128` | Product page se seedha CMS edit/new entry pre-filled |
| Netlify Identity redirect widget | `baseof.html` (home only) | CMS invite/reset links kaam karein |
| Brand pages (277 brands; 163 with product lists) + brand content imported | `content/brand/*.md`, `layouts/brand/page.html`, `static/data/brand/*.json`, `data/brandcounts.json` | Brand-wise landing pages with descriptions |
| Brand A–Z filter on /brands | `layouts/brands.html`, `main.js:~55` | Quick brand finding |
| Category / sub-category pages, sidebar, featured products, old-site URLs | `content/products/_content.gotmpl`, `layouts/products/page.html` | Old URLs preserved |
| Product-list filters (dimensions MM/INCH + brand checkboxes) | `assets/js/product-list.js`, `assets/css/product-list.css` – `b12afa1e` | Old-site style filtering |
| Product pages for 238,774 products via content adapter + CMS override | `content/product/_content.gotmpl` | Single source (JSON) → pages |
| Env-based partial builds (`HUGO_PRODUCTS`), chunked prod build, dev server helper | `build.sh`, `dev.sh`, `netlify.toml` | 240k pages memory mein fit hon |
| Netlify test-build with noindex | `netlify.toml`, `HUGO_NOINDEX` | Preview Google se bacha rehta hai |
| 404 page with client-side product fallback (static/pdata shards) | `layouts/404.html`, `scripts/build_pdata.py` | Local/test mein unbuilt products dikhte hain |
| Old-site redirects (duplicate slugs → target) + alias pages | `data/catalog/redirects.json`, `static/_redirects`, `layouts/alias.html` – `b12afa1e` | SEO equity preserve |
| Data import scripts | `scripts/build_products.py` (admin export → JSON + sitemaps), `merge_export.py`, `slugs_from_crawl.py`, `build_pdata.py` | Reproducible catalog import |
| Home page sections (hero, categories, brands marquee, why-us, CTA) | `layouts/home.html`, `home.css` | Marketing front |
| SEO partial: titles, descriptions, OG tags, Organization JSON-LD | `_partials/seo.html`, `head.html` | Rich results/share cards |
| Legal pages (terms, privacy, returns, cookies), About, Contact (2 offices) | `content/*.md`, `layouts/legal.html`, `about.html`, `contact.html` | Compliance + trust |

---

## Server/hosting pe karna hai
(Code se nahi hota – hosting/Search Console pe; fix ke baad list bharte jayenge)

- VW-03: missing URL pe seedha 404 (redirect nahi), discontinued products pe 410, sirf replacement wale pe 301.
- VW-07: www → non-www (one-host) 301, test.vwimpex.com noindex/password.
- VW-09: TTFB < 0.5s, full-page cache, `Cache-Control: no-store` na ho.
- VW-15: hidden/deleted records 404/410.
- E-04: `Acess-Control-Allow-Origin` typo, `X-Frame-Options: Allow-From`, `Expect-CT` headers hatana; `/admin` public na ho (auth).
- Staging: password + `X-Robots-Tag: noindex`.
- Launch se pehle: har sitemap URL 200 check (crawler), Search Console mein sitemap submit.

---

## AFTER FIXES (2026-11-16)

Commits: `72a32ebb` VW-05 · `84a67617` VW-04 · `96fec325` VW-12 · VW-01 · VW-05 host rewrites · VW-02 `2b23e474` · VW-13 `3a034255` · VW-14 · VW-06 `8aaf1747` (see `git log`).
Har fix ke baad `hugo --minify` build chala, koi error nahi (sirf Hugo ki deprecation WARNs). Verification builds: `HUGO_PRODUCTS=sample`, lists capped (`HUGO_LISTPAGES`).

| ID | Ab | Kya hua / proof |
|---|---|---|
| VW-05 | ✅ (⚠️ 50-page cap) | `<a href>` pagination, 100 products/page (`params.yaml listPerPage`), `/products/category/<cat>/<sub>/page/N` + `/brand/<slug>/page/N` (`content/products/_content.gotmpl`, `content/brand/_content.gotmpl`, `_partials/pager.html`). JS ab sirf search/filter par kaam karta hai. Related products: 8 per product (`layouts/product/page.html`) – sample build mein 5430/5444 pages par. **Limit:** 13 sub-categories (max 14,075 → 141 pages) aur 11 brands (SKF 35,133 → 352 pages) 50 pages se bade hain; pager first/last/±2/har 10th page deta hai. Inhe sub-category/brand facet mein todna content decision hai. Host rewrites `static/_redirects`, `serve.json`. |
| VW-04 | ✅ | `clean-url.html`: no `.html`, no trailing slash, root `/` hi. Production build mein koi internal href `/` ya `.html` par khatam nahi hota; sitemap bhi isi format mein. Local `hugo server` ka `/about-us → /about-us/` redirect dev-server ka `uglyURLs=false` behaviour hai (host pe nahi). |
| VW-12 | ✅ | `product-img.html`: sirf product ki apni image, warna `/images/product-placeholder.svg` (local). JSON-LD/og:image wahi URL. 3 khali `category_images/` data entries hata di; `img-url.html` khali path ko "" karta hai. Home brand logos pe width/height. Product/card/JS cards: width/height + lazy. |
| VW-01 | ✅ (⚠️ real date) | Index + child sitemaps + har `<url>` pe `<lastmod>`; changefreq/priority nahi; host `baseURL` se (product sitemaps ab `assets/sitemaps` + `scripts/make_sitemaps.py`, build time par host replace). **Real product update date data mein nahi hai** – export mein column mile to `lm` field bharta hai (`build_products.py`), warna `data/catalog/meta.json dataUpdated` (2026-11-03, import date). |
| VW-02 | ✅ | `/getQuote?product=<brand part>`; `/getQuote/<slug>` links hatae (product page, cards, JS, 404 fallback); purane URLs 301 → `/getQuote`; `robots.txt`: `Disallow: /getQuote`; quote links `rel=nofollow`. |
| VW-13 | ✅ | `/sitemap-main.xml → /sitemap.xml` 301 (`static/_redirects`, `serve.json`). HTML comments/`?v=2020` pehle se nahi the. |
| VW-14 | ⚠️ draft | `CATEGORY_SLUG_AUDIT.md` + `data/catalog/category-redirects.draft.json` (script `scripts/slug_audit.py`): 71 slugs (6 number suffix, 65 brand naam, 3 typo – 2 slugs dono mein). **Rename nahi kiya** – list tumhare approval ke liye. Brand-heuristic mera hai (tumhare 26 se zyada), rows manually check karo. |
| VW-06 | ✅ | Data mein hai (`ball-bearings.json` index 30629); `HUGO_PRODUCTS=ball-bearings@30629-30630` build → `/product/neutral-ball-bearings-e205e` 200 + self-canonical. Local 404 ki wajah sample build. |

### Baaki ⚠️/❌ (code se nahi ho sakta ya decision chahiye)
- VW-03, 07, 09, 15 aur E-04, staging password/X-Robots-Tag, one-host redirect: **Server/hosting pe karna hai** (neeche).
- E-03 GA4 + quote conversion: ❌ abhi nahi kiya (Measurement ID chahiye; tumhare fix-list mein nahi tha).
- VW-16 variant spec difference: data-dependent (content review).
- VW-14 rename: approval ke baad.
- Do-not-do filler: brand page ka filler paragraph maine hata diya (VW-05 mein) → ab ✅.
- Launch se pehle: full build (`./build.sh`) ke baad har sitemap URL 200 check; full build ka time/memory abhi measure nahi kiya (listing pages ~5k + products).

### Summary
**Done:** VW-01*, 02, 04, 05*, 06, 10, 11, 12, 13 (+ new-site rules: canonical, noindex filters, split sitemaps, homepage schema, per_page/variants/filler do-not-dos). **Partial:** VW-14 (draft only), VW-16, VW-01/05 caveats above. **Pending/hosting:** VW-03, 07, 09, 15, E-03, E-04, staging, launch check.

**Next 5 priorities**
1. Full production build (`./build.sh`) + crawl: har sitemap URL 200, time/RAM check (listing pages add ~5k pages).
2. Hosting: one-host 301, 404/410 rules, cache + TTFB, header cleanup, `/admin` auth, staging password + X-Robots-Tag.
3. VW-14: slug list approve karo → rename + merge + 301.
4. E-03: GA4 + quote-submit conversion (thank-you page event).
5. Product `updated` date export se lao (real `<lastmod>`) aur VW-05 ke 50+ page lists ko facets mein todo.

---

## FULL BUILD CHECK (`./build.sh`, 2026-11-16)

**Caps:** `build.sh` sets `HUGO_PRODUCTS` per chunk (chunks cover all 16 categories, `ball-bearings@0-33000 … @33000-70000` etc.) and never sets `HUGO_LISTPAGES`; in a non-server build the list cap is off (`hugo.IsServer` false). I also `unset` both before running. So **sab products + sab listing pages** banne chahiye.

| Item | Result |
|---|---|
| Base build (non-product pages, lists, sitemaps) | 5,047 pages, 275 s |
| Product chunks 1–7 | 30–39k pages each, 320–415 s each |
| Peak RAM | ~4.8 GB (one `hugo` process; machine has 15.8 GB, `hugo server` of yours ~3.7 GB alongside) |
| Disk | `public/` = **5.0 GB** for 7 of 8 chunks. Disk **full (254 MB free)** → watchdog aborted the **last chunk** (`linear-bearings, sealssnap-rings, clutch-and-brakes, parts-for-bearings`, 38,566 products, ≈0.8 GB more). **Poora build complete nahi hua.** Full output ≈ 6 GB (+ ~0.2 GB `pdata`, which `build.sh` deletes at the end). |
| Total HTML pages written | 212,958 (207,912 product pages) |
| Time | ~46 min for 8 of 9 steps; full ≈ 53 min |
| Listing pages | sub-category `/page/N`: 2,218 of 2,220 expected; brand `/page/N`: 2,268 of 2,268 – **no cap applied**. The 2 missing = `housings` products without a sub-category (245) and `special-bearings` (93): these 338 products are in no sub-category list (only brand list / category). |

### Sitemap URL → file check (`public/`)
- Sitemap URLs: **239,330** (238,774 products + 556 pages), all unique, **all on `https://vwimpex.com`** (one host).
- Missing file: **31,191**, **all `/product/…`** and all from the aborted chunk: linear-bearings 20,264 · sealssnap-rings 7,933 · clutch-and-brakes 1,793 · parts-for-bearings 1,201. Example: `https://vwimpex.com/product/ina-clutch-and-brakes-hf0306-kf`.
- Missing outside that chunk: **0**. (So after the last chunk finishes the expectation is 0 missing; re-run the check then.)

### Hosting finding (VW-04)
You confirmed **Netlify for production**. Netlify "Pretty URLs" serve `about-us.html` at `/about-us` (and `/about-us/` redirects to it), so the **no-trailing-slash format stays** – no code change. Internal links, canonicals and sitemap already use it (VW-04).
⚠️ **But:** `netlify.toml` itself says Netlify allows ~54,000 files per folder and the test build only includes ~51k of 239k products. `/product/` would hold ~239k files → **full catalog cannot be deployed to Netlify as is**. Needs S3 + CloudFront / own server, or a different split (e.g. subfolder sharding is not possible without changing URLs). Please decide before launch.

### To finish the full build
Free ≥ 6 GB disk (e.g. clear `~/.cache`, old build folders), run `./build.sh` again (≈ 53 min), then re-run the sitemap→file check.
