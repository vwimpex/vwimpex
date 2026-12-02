# VW Impex – Launch plan (own server, vwimpex.com)

Site static hai: Hugo build → `public/` (~240k product pages + ~5k baaki) → server pe sirf files serve hoti hain.
Is folder mein: `nginx/` (config + redirect map), `apache/` (.htaccess + redirect list), `convert_redirects.py`,
`deploy.sh`, `rollback.sh`, `push_nginx.sh`, `check_sitemap.py`.

> **Status:** nginx/Apache config maine is machine pe **chalakar test nahi kiya** (yahan nginx/Apache installed nahi hai). Pehle staging pe `nginx -t` aur section 5 ke curl tests chalao.
> **Poochne wali baatein** sabse neeche (section 6) – kuch cheezein code se pata nahi chalti.

---

## 1. Server requirements

### Disk aur inodes
| Cheez | Number | Source |
|---|---|---|
| Ek build (`public/`) | ~6 GB (8 mein se 7 chunk ke baad 5.0 GB tha, poora ≈ 6 GB) | `./build.sh` run, TASK_STATUS.md |
| HTML files | ~241k (product 238,774 + ~2.2k sub-category pages + ~2.3k brand pages + baaki) | build count |
| Inodes ek release | ~250k | |
| 3 releases (rollback ke liye) | ~18 GB worst case, **par** `rsync --link-dest` unchanged files hard-link karta hai → asal mein 6 GB + sirf badli hui files | `deploy.sh` |

**Server pe chahiye:** ≥ 30 GB free disk, ≥ 1.5M free inodes (ext4: `df -i`; default bytes-per-inode 16K → 30 GB disk par ~2M inodes, theek; 10 GB ki chhoti partition par nahi chalega). **XFS ya ext4 `dir_index`** (default on) – ek folder `/product/` mein ~239k files hain; ext4 isse sambhalta hai, par `ls product/` dheere hoga (kabhi mat karo). Netlify ki 54k/folder limit yahan lagu nahi.
**Build machine alag rakho** (CI ya tumhara laptop): Hugo ko ~5 GB RAM aur ~53 min chahiye (chunked `build.sh`). Production server pe build mat karo.

RAM/CPU server ke liye: nginx static ke liye 1 vCPU / 1 GB kaafi. `open_file_cache` + page cache ke liye 4 GB RAM acha hai.

### nginx (recommended)
Files: `deploy/nginx/vwimpex.conf`, `redirects.map`, `gone.map`, `headers.conf`. Install: `deploy/push_nginx.sh`.

| Zaroorat | Kaise (config mein) |
|---|---|
| Clean URL `/about-us`, `/product/<slug>` | `try_files $uri $uri.html =404;` (Netlify ke saare `200` rewrites isi ek line se ho jaate hain: `/:page`, `/brand/:slug`, `/brand/:slug/page/:n`, `/products/category/:cat/:sub[/page/:n]`) |
| Trailing slash `/about-us/` → `/about-us` (301) | `rewrite ^/(.+)/$ /$1 permanent;` sirf `location /` ke andar (taaki `/admin/` na tute) |
| 301 duplicates (337 rules) | `map $uri $vw_redirect` + `include redirects.map` → `if ($vw_redirect) { return 301 …; }` |
| `/sitemap.xml` → `/sitemap-main.xml` | `location = … { return 301 }` |
| `/getQuote` → 200 (file `getQuote.html`, capital Q, no redirect); `/getquote` → 301 `/getQuote`; `/getQuote/<anything>` → 301 `/getQuote` | `location = /getquote { return 301 /getQuote; }` + `location ~* ^/getquote/.+$ { return 301 /getQuote; }` |
| **404** (VW-03) | `error_page 404 /404.html;` – status 404 hi aata hai, 200 nahi (soft-404 nahi). `404.html` ka JS pdata fallback production mein nahi chalta (`build.sh` `public/pdata` hata deta hai), isliye sirf "page not found" dikhega ✅ |
| **410** (discontinued) | `gone.map` mein `/product/<slug> 1;` likho → 410. **Abhi file khali hai**: data mein discontinued ki list nahi hai (neeche sawal 3) |
| www / http → https | 3 server blocks: `:80` → `https://vwimpex.com$request_uri`; `https://www` → `https://vwimpex.com$request_uri`. Ek hi hop |
| Headers | HSTS, nosniff, X-Frame-Options, Referrer-Policy (`headers.conf`). Staging pe `X-Robots-Tag: noindex` ek line uncomment |
| Caching | `/css/*`, `/js/*` fingerprinted → `max-age=31536000, immutable`; images 30 din; sitemap/robots/json 1 ghanta; HTML `no-cache` (ETag revalidate → nayi release turant dikhti hai) |
| Compression | gzip on (240k chhoti files pe on-the-fly theek). Brotli chahiye to `ngx_brotli` module |
| Build leftovers | `_redirects`, `serve.json`, `hugo_stats.json` → 404 (rsync mein bhi exclude hain) |
| Symlink release | `root /var/www/vwimpex/current;` `open_file_cache_valid 10s` taaki switch ke baad purani file pin na rahe |

Pehli baar install:
```bash
sudo apt install nginx certbot
sudo mkdir -p /var/www/vwimpex/releases /var/www/certbot /etc/nginx/vwimpex
sudo chown -R deploy:deploy /var/www/vwimpex        # deploy user rsync karega
sudo certbot certonly --webroot -w /var/www/certbot -d vwimpex.com -d www.vwimpex.com
deploy/push_nginx.sh                                   # config + redirect map
echo 'deploy ALL=(root) NOPASSWD: /usr/sbin/nginx -t, /bin/systemctl reload nginx, /usr/bin/rsync' | sudo tee /etc/sudoers.d/vwimpex   # least-privilege tight karo
```

### Apache (agar nginx nahi)
`deploy/apache/.htaccess` (rewrite, headers, cache, www/https) + `deploy/apache/redirects.conf` (337 × `RedirectMatch 301 "^…$"`, anchored – `/x-1` kabhi `/x-10` se match nahi karega). `redirects.conf` ko `.htaccess` mein `Include` nahi kar sakte; vhost mein `Include` karo. Modules: `a2enmod rewrite headers expires deflate ssl`. `.htaccess` har request pe padhi jaati hai, 240k pages ke saath vhost mein paste karna behtar hai. nginx isse tez hai.

---

## 2. Netlify `_redirects` (b12afa1e) → nginx / Apache

> **Netlify test site and capital letters:** Netlify lower-cases every path itself: `/getQuote`, `/GETQUOTE`, `/About-Us` all answer `301 → /getquote`, `/about-us` (tested). The deployed file is `getQuote.html`, this is platform behaviour and cannot be changed from the repo (a `/getquote /getQuote` rule would loop). So `/getQuote` = 200 is only testable on nginx/Apache, not on vwimpex.netlify.app. On Netlify the quote button costs one extra hop (`/getQuote?product=…` → `/getquote?product=…`, the query string is kept).

`b12afa1e` mein `static/_redirects` ke 3 hisse the. Aaj ki file (VW-02/05/13 ke baad) ko hi convert kiya hai, taaki naye rules bhi aa jaayein.

| Netlify rule | nginx | Apache |
|---|---|---|
| `/about-us/ /about-us 301` (+ brands, contact-us, getQuote, signin, signup) | ek generic `rewrite ^/(.+)/$ /$1 permanent;` | `RewriteRule ^(.+)/$ /$1 [R=301]` (jab `$1.html` exist kare) |
| `/sitemap.xml /sitemap-main.xml 301` | `location =` + `return 301` | `RewriteRule ^sitemap\.xml$ /sitemap-main.xml [R=301]` |
| 337 × `/product/<old>-1 /product/<new> 301!` (`build_products.py` likhta hai) | `redirects.map` (generated) | `redirects.conf` (generated) |
| `/getQuote/* /getQuote 301`, `/getquote /getQuote 301` (Netlify: not possible, see below) | `location ~* ^/getquote/.+$` + `location = /getquote` | `RewriteRule ^getquote/?$`, `^getQuote/.+$` |
| `/products/category/:cat/:sub/page/:n … 200` aur baaki `200` rewrites | `try_files $uri $uri.html` | `RewriteCond …\.html -f` + `RewriteRule ^(.+)$ $1.html` |
| `301!` (force, file ho tab bhi) | `if ($vw_redirect)` server level pe, `try_files` se pehle chalta hai ✅ | `RedirectMatch` mod_alias, rewrite se pehle ✅ |

Regenerate: `python3 deploy/convert_redirects.py` (`deploy.sh` ye khud chalata hai). Rules badle to `deploy/push_nginx.sh`.

**VW-14 yaad rakho:** `data/catalog/category-redirects.draft.json` (slug rename ke 301) abhi draft hai, tumne approve nahi kiya. Approve ke baad `convert_redirects.py` ko category-wise `^~` prefix rules ke liye badhana padega – abhi ye script sirf exact-path rules karti hai.

---

## 3. Jo static site pe nahi chalega – list aur solution

| # | Feature | Abhi kaise hai | Static server pe kya hoga | Solution |
|---|---|---|---|---|
| 1 | **Quote form** `/getQuote` aur **Contact** | Netlify Forms tha; ab `action="/api/form"` (`layouts/quote.html`, `contact.html`) | ✅ **Handler likha**: `deploy/form/form.php` (PHP-FPM). Setup: section 3a. Python/Node option bhi neeche documented, implement nahi kiya | nginx `location = /api/form` (`deploy/nginx/vwimpex.conf`), Apache: `deploy/apache/form.conf`. **E-03** (quote conversion) `/thank-you` page pe GA4 event se judta hai |
| 2 | **Sign in / Sign up** | `layouts/signin.html`, `signup.html` POST karte hain `shopURL`/signin aur `/signup/saveuserinfo`. `shopURL = https://vwimpex.com` (**yehi domain**) | Naya static site purani PHP shop ki jagah leta hai → ye URLs 404/405 | Faisla chahiye (sawal 2): (a) purana CodeIgniter app alag backend pe chalta rahe aur nginx `location ~ ^/(signin\|signup\|account)` ko `proxy_pass` kare, ya (b) login hata do. Static site khud login nahi de sakta |
| 3 | **Search** `/search` | JS + `static/search/*.json` (28 MB) shards | ✅ **Chalega** – sab client-side. Sirf `/search/` folder aur `search.html` dono hain: `try_files $uri` folder ko match nahi karta, theek | Kuch nahi. JSON `max-age=3600` |
| 4 | **Product list filters / pagination** | server-rendered `<a href>` + JS (`data/brand/*.json`, 64 MB) | ✅ Chalega | — |
| 5 | **/admin CMS** (Decap) | `static/admin/config.yml`: `backend: git-gateway` = **Netlify Identity** (`baseof.html` mein widget bhi) | Netlify ke bina **login nahi hoga** | Decap `backend: github` (ya `gitlab`/`gitea`) + chhota self-hosted OAuth proxy (jaise `decap-oauth` ek systemd service, `/admin` ke saath same domain `/api/auth`). Identity widget script `baseof.html` se hatao. Tab tak `/admin/` pe `auth_basic`/IP allow (config mein comment hai). Edit ke baad **rebuild chahiye** – neeche #6 |
| 6 | **CMS edit → live** | Netlify git push pe khud rebuild karta tha | Server kuch rebuild nahi karega | CI (GitHub Actions / Gitea runner / cron) git push pe `deploy.sh`. **Poori build 53 min hai** – isliye partial release: sirf base (275 s, `HUGO_PRODUCTS=none`) rebuild karke purani release ke upar rsync. Product data badla ho to sirf wahi category chunk (~6 min). Ye partial-build script maine **abhi nahi** likha (sawal 5) |
| 7 | **Price update / USD rate** | Price HTML mein build time pe (`price` data, product page + cards); `usdRate` `params.yaml`. **Abhi data mein price bahut kam hai** (gearbox: 17 mein se 2) | Price badalne ke liye rebuild | (a) Abhi: import (`merge_export.py` → `build_products.py`) + sirf badli category ka chunk rebuild + rsync (partial release). (b) Agar price roz badlegi: price ko HTML se hata kar chhote JSON (`/pdata`-jaisa) se JS mein dikhao, ya server pe chhota price API. Pehle sawal 4 |
| 8 | **Netlify Identity invite / reset links** | `baseof.html` line 16–25 identity widget | Widget script 3rd-party hai, kaam nahi karega par harm bhi nahi; console error | #5 ke saath hata do |
| 9 | **404 JS pdata fallback** | `layouts/404.html` unbuilt product `static/pdata` se dikhata tha | Production build mein `pdata` hat jaata hai → fallback nahi | Sahi hai (Google ko asli 404 chahiye). Kuch nahi |
| 10 | **Staging password / noindex** (new-site rule) | `HUGO_NOINDEX` sirf meta + robots | Password = server | Staging subdomain pe nginx `auth_basic` + `X-Robots-Tag` (headers.conf mein ek line). Launch pe dono hatao |
| 11 | **VW-03/07/09/15, E-04** | Hosting pe karne wale (TASK_STATUS.md "Server/hosting pe karna hai") | — | Is plan se: 404/410 (section 1), one-host redirect (section 1), caching/headers (section 1). Search Console tasks launch checklist mein |

Server-side (nginx ya PHP) se hone wala sab `deploy/` mein rakho, Hugo code mein nahi (tumhare rule ke mutabik).

---

## 3a. Form handler (`POST /api/form`) – setup

`deploy/form/form.php` (PHP >= 7.4, koi extension nahi chahiye). Web root ke **bahar** rehta hai (`deploy.sh` sirf `public/` sync karta hai).
Flow: honeypot `company_website` bhara ho → chupchap `303 /thank-you`, kuch store nahi · per-IP rate limit (default 5 / 10 min; nginx pe bhi `limit_req`) · validation (required, email, phone, qty integer, max lengths) · **pehle CSV log, phir SMTP email** · `303 /thank-you`. SMTP fail + CSV ok = lead safe, visitor ko success, `error_log` mein wajah. Dono fail = `?error=server` pe wapas.
Error pe form page par wapas (`/getQuote?error=invalid&fields=email`, `?error=rate`, `?error=server`); typed data `sessionStorage` se wapas bharta hai (`assets/js/main.js`), `?product=` bhi bacha rehta hai. Lead mein product, quantity aur Referer (poora `/getQuote?product=...` URL) jaata hai.

Setup (server pe, ek baar):
```bash
sudo apt install php-fpm                       # agar nahi hai
sudo mkdir -p /var/www/vwimpex/form /var/lib/vwimpex /etc/vwimpex
sudo cp deploy/form/form.php /var/www/vwimpex/form/form.php     # deploy.sh ke 'current' symlink ke bahar
sudo cp deploy/form/form.env.example /etc/vwimpex/form.env       # phir edit: MAIL_TO, SMTP_*   (git mein KABHI nahi)
sudo chown root:www-data /etc/vwimpex/form.env && sudo chmod 640 /etc/vwimpex/form.env
sudo chown www-data:www-data /var/lib/vwimpex && sudo chmod 750 /var/lib/vwimpex   # leads.csv + rate/ yahin
# nginx: deploy/nginx/vwimpex.conf mein fastcgi_pass socket ka naam php-fpm se match karo (ls /run/php/), phir
sudo nginx -t && sudo systemctl reload nginx
```
Leads: `/var/lib/vwimpex/leads.csv` (UTF-8, Excel mein import; `=`/`@` se shuru cells ko `'` prefix lagta hai). Backup/rotate karo (logrotate ya cron `cp`).
Apache: `deploy/apache/form.conf` ko vhost mein include karo (`a2enmod proxy proxy_fcgi headers`).

**Test (staging, asli mailbox pe jaayega – MAIL_TO pehle apna test address rakho):**
```bash
H=https://staging.vwimpex.com
# valid -> 303 /thank-you, mail aaya, leads.csv mein nayi row
curl -si $H/api/form -H "Referer: $H/getQuote?product=SKF%206205-2RS" -d form=quote --data-urlencode "product_name=SKF 6205-2RS" -d quantity=50 \
  -d message=test -d first_name=Test -d last_name=Lead -d email=you@example.com -d phone_number=%2B919999999999 \
  -d address=x -d city=x -d postal_code=1 -d country=India | head -3
# invalid -> 303 /getQuote?error=invalid&fields=email
curl -si $H/api/form -d form=contact -d name=T -d email=nope -d phone_number=12345 -d country=India -d message=m | head -3
# honeypot -> 303 /thank-you, par mail/CSV nahi
curl -si $H/api/form -d form=contact -d name=Bot -d email=b@x.com -d phone_number=12345 -d country=India -d message=m -d company_website=spam | head -3
curl -si $H/api/form | head -1                      # GET -> 405
sudo tail -3 /var/lib/vwimpex/leads.csv; sudo tail /var/log/nginx/error.log   # "vwimpex-form:" lines = SMTP/CSV problems
```
Browser mein bhi ek real quote + ek contact submit karo; ek galat SMTP password se error page + data refill dekho.

**Alternative (agar server pe PHP nahi):** wahi contract (POST `/api/form`, same fields `form`, `company_website`, 303 redirects, `?error=` codes, env file, CSV) ek chhoti Python (`http.server` + `smtplib`, 40 lines) ya Node (`http` + `nodemailer`) service se, systemd unit `User=www-data`, `EnvironmentFile=/etc/vwimpex/form.env`, `127.0.0.1:9000` pe sun'ne wali, aur nginx `location = /api/form { proxy_pass http://127.0.0.1:9000; }`. Sirf PHP version implement + test hua hai.

---

## 4. Deploy: build → rsync → symlink switch → rollback

Layout server pe:
```
/var/www/vwimpex/
  releases/20261120-101500/   (public/ ka copy)
  releases/20261118-091000/   (pichhli)
  current -> releases/20261120-101500      (nginx root)
  previous  (text file: pichhli release ka path)
```

**Setup:** `deploy/deploy.env` banao (git mein mat daalo):
```
SSH_TARGET=deploy@SERVER_IP
REMOTE_ROOT=/var/www/vwimpex
KEEP=3
SITE=https://vwimpex.com
```
**Deploy:** `deploy/deploy.sh` (build + deploy) ya `deploy/deploy.sh --no-build`.

`deploy.sh` kya karta hai, is order mein:
1. `HUGO_NOINDEX/HUGO_PRODUCTS/HUGO_LISTPAGES` unset → `./build.sh` (poora production build).
2. **Guards** (abort karta hai): `robots.txt` mein `Disallow: /` ho (noindex build), HTML files < 230,000 (adhoora build – jaise aaj ka disk-full build tha), server pe < 8 GB free.
3. `convert_redirects.py` → map taaza.
4. `rsync -a --delete --link-dest=<pichhli release>` naye `releases/<timestamp>/` mein (kewal badli files transfer; baaki hard link → disk aur time bachta hai).
5. Naye folder pe smoke test (index, sitemap, robots, `product/` mein > 230k files).
6. **Switch:** `ln -sfn` + `mv -T` = atomic. `nginx -t` + `reload`. Koi downtime nahi.
7. Purani releases hatata hai (newest `KEEP`, live wali kabhi nahi).
8. `check_sitemap.py --sample 300` live host pe.

**Rollback (1 second, rebuild nahi):** `deploy/rollback.sh` (pichhli release) ya `deploy/rollback.sh 20261118-091000`.

CI mein: same script, `SSH_TARGET` + deploy key secret. Build runner pe ≥ 12 GB free disk + 6 GB RAM chahiye (aaj local disk 100% bharne se hi build adhoori rahi).

---

## 5. Launch-day checklist

**Ek din pehle (staging):**
- [ ] **`templateUpdated` set karo (full build se PEHLE):** `data/catalog/meta.json` mein `"templateUpdated"` = **planned launch date** (`YYYY-MM-DD`; build ki date nahi). Sitemaps build mein bante hain, isliye build ke baad badla to sirf `python3 scripts/make_sitemaps.py public` dobara. Build ke baad `python3 scripts/check_sitemap_lastmod.py public`: lastmod aaj se aage nahi ho sakta, isliye launch date future mein ho to ye warning dega – launch din tak expected hai, par launch ke baad ek baar phir chalao, koi warning nahi chahiye. Rules: `docs/sitemap-lastmod.md`.
- [ ] **Fresh admin export right before the final build.** Take a fresh admin export right before the final build, re-run the import, and re-run the old-sitemap vs new-data comparison; it must report 0 missing:
  `python3 scripts/build_products.py <export.csv> .` (then `python3 scripts/build_hubs.py`), then `python3 scripts/check_old_urls.py --csv docs/missing-old-urls.csv`.
  The script fetches the old sitemap (pages, categories, brands, products) and lists every old URL that is neither a page in the new data nor an exact redirect in `static/_redirects` / `data/catalog/redirects.json`. Exit code 1 = something is missing, do NOT build.
  Why: products added to the old admin after the last export (serial no. > the highest `id` in `data/products`) are otherwise lost (627 were, see `docs/missing-old-products.csv`, recovered with `scripts/recover_old_products.py` into `data/catalog/old-site-extra.json`). If the export still lacks products that the old site has, the import skips them (`skipped_not_on_old_site`): check that number too.
- [ ] Poora `./build.sh` chala, `public/` mein ≥ 230k HTML (**abhi adhoora**: 31,191 sitemap URL ki file nahi bani; disk free karke dobara).
- [ ] `deploy/deploy.sh` staging pe, `X-Robots-Tag: noindex` + `auth_basic` on.
- [ ] `nginx -t` OK. Redirect tests:
  ```bash
  H=https://staging.vwimpex.com
  curl -sI $H/about-us/            | head -3   # 301 -> /about-us
  curl -sI $H/about-us             | head -1   # 200
  curl -sI $H/product/akn-ball-bearings-6210c3sq77-1 | head -3   # 301 -> /product/akn-ball-bearings-6210c3sq77
  curl -sI $H/getQuote             | head -1   # 200 (capital Q, no redirect: the built file is getQuote.html)
  curl -sI $H/getquote             | head -3   # 301 -> /getQuote (the old site gives 404 here; we send it to the real page in one hop)
  curl -sI $H/getQuote/anything    | head -3   # 301 -> /getQuote
  curl -sI $H/getQuote/abc         | head -3   # 301 -> /getQuote (one hop, no second redirect)
  curl -sI $H/sitemap-main.xml     | head -3   # 200 (the index); /sitemap.xml -> 301 to it
  curl -sI $H/no-such-page         | head -1   # 404
  curl -sI http://vwimpex.com/about-us | head -3 # 301 -> https://vwimpex.com/about-us (ek hop)
  curl -sI https://www.vwimpex.com/about-us | head -3 # 301 -> https://vwimpex.com/about-us
  ```
- [ ] Quote + contact form test (section 3a ke curl + browser): mail aaya, `leads.csv` mein row, `/thank-you` khula; `/etc/vwimpex/form.env` mein asli `MAIL_TO` + SMTP (section 3 #1 ke bina launch mat karo).

**Launch din:**
1. [ ] **robots.txt production wala:** `Allow: /`, `Disallow: /getQuote`, `Sitemap: https://vwimpex.com/sitemap-main.xml`, **`Disallow: /` nahi**. `curl -s https://vwimpex.com/robots.txt`. (`layouts/robots.txt`: `HUGO_NOINDEX` set ho to sirf `Disallow: /` banta hai – production build mein ye env set nahi hona chahiye; `deploy.sh` isse pakadta hai.)
2. [ ] `X-Robots-Tag` aur basic auth hatao (headers.conf, vhost), `push_nginx.sh`.
3. [ ] Homepage `<meta name="robots">` mein `noindex` nahi: `curl -s https://vwimpex.com/ | grep -i robots`.
4. [ ] DNS: A/AAAA `vwimpex.com` + `www` naye server pe (TTL pehle se 300 s kar do).
5. [ ] **Saare sitemap URLs 200:** `python3 deploy/check_sitemap.py https://vwimpex.com` (239,330 URLs, ~15 min; redirect = fail, kyunki sitemap mein sirf final URL hona chahiye). `sitemap-failures.txt` khali hona chahiye. Koi bhi non-200 ho to launch roko.
6. [ ] Spot check: `/product/neutral-ball-bearings-e205e` (VW-06) 200 + self-canonical; ek paginated page `/brand/skf/page/3`; `/search?q=6205`.
7. [ ] **Search Console:** property `https://vwimpex.com/` (https + non-www canonical), purana sitemap hatao/replace, **`https://vwimpex.com/sitemap-main.xml` (already submitted; resubmit/refresh)**; URL Inspection se 3–4 product URLs; Coverage/Pages report agle 7 din dekho.
8. [ ] Old URL crawl: purani site ki URL list (Screaming Frog / old sitemap) naye host par – sab 200 ya 301 hon, 404 nahi. Data-level check: `python3 scripts/check_old_urls.py` must print `MISSING: 0` (see "Fresh admin export" above); live check: the same old URL list against the new host.
9. [ ] GA4 (E-03): Measurement ID mile to; quote submit pe `generate_lead` event.
10. [ ] Monitoring: nginx `access.log` mein 404/5xx, disk/inode alert (`df -h`, `df -i`), cert renewal (`certbot renew --dry-run`).
11. [ ] Rollback ready: `deploy/rollback.sh` ek baar staging pe test kiya hua ho.

---

## 6. Mujhse / tumse poochne wali baatein (code mein nahi mili)

1. **Server pe kya hai?** nginx ya Apache? PHP-FPM installed hai? Free disk aur inodes (`df -h /var/www; df -i /var/www`)? Sudo/SSH user? — isse config final hoga.
2. **Sign in / Sign up:** purani PHP shop (CodeIgniter) naye site ke baad bhi chalegi? Chalegi to kis URL/port pe (proxy_pass target)? Nahi chalegi to links hata dein?
3. **410 list:** kaun se products discontinued hain? Data/export mein koi `status`/`discontinued` column hai? Abhi `gone.map` khali hai.
4. **Price:** production mein price dikhani hai? Kitni baar badlegi (roz / mahine)? Isi se tay hoga rebuild ya JS-price.
5. **CMS edits:** kaun edit karega, kitni baar? Partial-release script (sirf base ya ek category rebuild) chahiye? Main bana sakta hoon.
6. **Mail:** quote/contact leads kis email pe aur kis SMTP se bhejni hain? DB mein bhi store karna hai?
7. **Staging:** staging subdomain (jaise `new.vwimpex.com`) hai? Launch tak purani site isi domain pe chalegi to cutover kaise (DNS switch vs same server pe nginx config swap)?
8. **VW-14 slug list:** approve/edit karke dedo; tab tak naye category redirect nginx mein nahi jaate.
9. **GA4 Measurement ID** (E-03).
