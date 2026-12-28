# Keeping deploys small

Netlify uploads only the files whose content changed. The build is the same every time for the same input, so the number
of changed files depends only on what was edited. Rule: **adding N products may change only those N pages, the lists, hubs,
brand pages, sitemaps and search files that contain them**.

| What could change every page | How it is avoided |
|---|---|
| "N sub-categories" in the header menu | filled by `main.js` from `/data/menu.json` |
| a new sub-category in the sidebar of the sibling pages | sidebar HTML holds the ones in `data/catalog/menu_subs.json`, `main.js` adds later ones |
| "related products" blocks of other products | an added product (CMS file, not in `data/products`) is listed only on the products added in the same commit |
| footer year, dashboard build time | fixed in the file, not taken from the clock |

Consequence: a product added by Bulk Upload is not offered as an alternative on older product pages.

Still changes **every** page (a full upload is expected): CSS / JS edits (hashed file names), header / footer / menu
templates, `params.yaml` contact details, a new category.

After such a change you may run `python3 scripts/refresh_menu_subs.py` in the same commit.

Check before pushing a template change: build twice with one extra product and compare the file hashes.
Never put `now`, a random value or a site-wide count into a template used by every page.
