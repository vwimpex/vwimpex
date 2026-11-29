# Sitemap `<lastmod>` and the template date

`scripts/make_sitemaps.py` writes every URL's `<lastmod>` as

    lastmod = max(own date, templateUpdated)

- own date: hub pages (`data/catalog/hubs.json`, `sitemaps/hubs.xml`) = newest listed product in the hub, or the sub-category yaml's last git commit if later; products from `data/catalog/lastmod-state.json` (hash of the data record, `scripts/lastmod_state.py`); category/brand/pages from the source file's last git commit and the newest product in them.
- `templateUpdated`: site-wide date in `data/catalog/meta.json` (`"templateUpdated": "YYYY-MM-DD"`). The record hash does not cover the page template, so this date carries template/layout changes.

## Launch

`templateUpdated` is currently a **test value (2026-11-29)**.
**LAUNCH_DATE: set `templateUpdated` to the real launch day (YYYY-MM-DD) before the launch build.** At launch every product page changes a lot (new template, specs, JSON-LD, related links), so the launch date is the real "last significant change" for all URLs, and it gives Google a reason to recrawl the old stored copies.

## When to bump

Bump only on a real content/layout change that affects (nearly) all product pages: new or reworked product template, changed specs/JSON-LD/related-links output, changed visible copy.

Never bump on every build, for CSS-only/cosmetic tweaks, deploys, or data changes (those already move the per-record date). Bumping without a real change teaches Google to ignore lastmod.

Rules: use a past or current date (never future); only ever move it forward.

## Check

    python3 scripts/check_sitemap_lastmod.py <built_dir>

Prints the lastmod distribution and warns if any lastmod is later than today or earlier than `templateUpdated` (exit 1 on warnings).
