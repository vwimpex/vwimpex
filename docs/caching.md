# Caching headers (netlify.toml)

| Header | On | What it does |
|---|---|---|
| `Netlify-CDN-Cache-Control: public, s-maxage=31536000, must-revalidate` | `/`, `/product/*`, `/products/*`, `/brand/*`, `/brands` | For Netlify's CDN only (browsers never see it): an edge node may keep the page for a year. A new deploy drops it, so visitors never get an old page. This is also Netlify's default for static files; it is written down so it stays that way. |
| `durable` (in the same header) | same | Asks Netlify to share one cached copy between edge nodes. **Netlify honours it only for function responses; for static files like ours it does nothing.** Kept in case these pages are ever served by a function. |
| `Cache-Control: public, max-age=0, must-revalidate` | same | For browsers: ask every time (a small 304 when unchanged), so a deploy shows at once. |
| `Cache-Control: public, max-age=31536000, immutable` | `/css/*`, `/js/*`, `/fonts/*`, `/images/categories/*` | Browsers keep the file for a year without asking. CSS and JS names contain a hash; image names are unique per upload; rename the font file if it ever changes. |
| `Cache-Control: public, max-age=2592000` | favicon, touch icon | 30 days. |

Own server (production): set the same `Cache-Control` values in its configuration; the `Netlify-` header means nothing there.
