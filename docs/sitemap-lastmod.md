# Sitemap `<lastmod>`

Written by `scripts/make_sitemaps.py`. It is a real change date, never the build date.

| Page | Date |
|---|---|
| Catalog product | `data/catalog/lastmod-state.json`: hash of the data record + the day that hash first appeared. The admin export has no per-product "updated" column; if one is added (`updated` / `modified`), it is used as it is. |
| CMS product (`content/product/*.md`) | last git commit of the file |
| Category, sub-category, brand, hub page | newest date of its products |
| Other pages | last git commit of `content/<page>.md` |

`scripts/build_products.py` updates the state file on every import. After editing `data/products` by hand run
`python3 scripts/lastmod_state.py`; until then the sitemap uses the data file's commit date for those records and warns.

Template or layout changes do **not** move dates.

## Launch (once)

On launch day set `"launchDate": "YYYY-MM-DD"` in `data/catalog/meta.json`. No lastmod is then older than that day; later
changes still move dates forward. Set it once and never bump it.

## Check

    python3 scripts/check_sitemap_lastmod.py <built_dir>

Prints the distribution per sitemap file and warns about dates in the future, before `launchDate`, or missing.
