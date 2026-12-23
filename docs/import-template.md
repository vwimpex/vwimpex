# Bulk product import: sheet format and check mode

Phase 1 (now): a sheet can be **checked** only. Nothing is published and nothing under `data/` is written.
Phase 2 (not built): publishing approved batches.

## Commands

```bash
pip install openpyxl PyYAML                                   # once (openpyxl is not needed by the site build)
python3 scripts/make_import_template.py                       # rebuild templates/product-import-template.xlsx
python3 scripts/import_sheet.py imports/samples/X.xlsx        # check (--check is the default)
python3 scripts/import_sheet.py --apply                       # "Not enabled yet: publishing comes in Phase 2"
python3 -m unittest discover -s tests                         # tests
```

## File rules

- `.xlsx` or `.csv` (comma, semicolon or tab; UTF-8 or Windows-1252), at most 10 MB. The content must match the extension.
- The header row may be any of the first 20 rows. It must name at least two of Brand, Part number, Category, Sub-category.
- One sheet is read: the visible one with the best header row.

## Columns

Headers match after lowercasing and removing spaces and symbols (`PART NO.` = `partno`).
**Exception:** `d` (inner) and `D` (outer diameter) differ only by case, so they are matched with their case.

| Field | Required | Accepted headers |
| --- | --- | --- |
| Brand | **yes** | BRAND, Make, Manufacturer |
| Part number | **yes** | PART NO, Part Number, PN, Item Code, Model, Bearing No |
| Category | **yes** | CATEGORY, Main Category |
| Sub-category | **yes** | SUB CATEGORY, Type, Product Type |
| Name | auto | PRODUCT NAME, Name, Title. Empty: "Brand Part Sub-category" |
| Description | | DESCRIPTION, Desc |
| Technical details | | TECHNICAL DETAILS, Details, Specification, Remarks |
| MRP | | MRP, Price, Rate, List Price. Empty or 0: price on request |
| Discount 1 / 2 | | DISCOUNT 1, DISCOUNT 2 |
| Inner diameter | | INNER DIAMETER, ID, d, Bore Dia |
| Outer diameter | | OUTER DIAMETER, OD, D, Outside Dia |
| Width | | WIDTH, B, W, Thickness |
| Length | | LENGTH, L |
| Unit of each size | | the size header + "MEASURE UNITS" or "UNIT" (mm or inch; empty: mm) |
| Weight (kg) | | WEIGHT, Wt |
| Cage, Seal, Bore, Lubrication | | CAGE, SEAL, BORE, LUBRICATION |
| Minimum order qty | | MINIMUM ORDER QTY, MOQ. Empty: 1 |
| Availability | | Availability, Stock |
| HSN code | | HSN CODE, HSN |
| GST | | TAXES (GST), GST |
| PDF link | | PDF Link, Datasheet |
| Image | | Image, Image URL, Photo |

Ignored: `SERIAL NO.`, `QUANTITY`. Other unknown columns are listed in the summary.

**Accepted but not shown on the website today:** Discount 1 / 2, Availability (every page says "Sourced to order") and GST
are checked but not put in the records. Name is kept in the record (`name`), but the templates build titles from
brand, part, sub-category and sizes.

Categories must already exist (`data/categories/*.yaml`). A sub-category or brand may be new (NOTE).

## Checks

| Level | Colour | Cases |
| --- | --- | --- |
| ERROR (row is not staged) | red | required value or column empty/missing; unknown category; duplicate brand + part in the file; text in a number field (sizes, weight, MRP, discounts, MOQ, HSN, GST); unit that is not mm or inch, or contradicting the value |
| WARNING | yellow | optional value empty; size without unit; MRP 0. A column that is absent or empty on every row is reported once for the file, not on each row |
| NOTE | blue | new sub-category or brand; part already on the site; the same technical text on 5 or more rows |

Suggested fixes (trim spaces, make the name, MM for a missing unit, price on request) are listed in the report's
"Suggested fixes" column. The sheet itself is not changed; the staged records have them applied.

## Output

- `imports/reports/<name>-report.xlsx`: copy of the sheet + "Problems" and "Suggested fixes" columns, coloured cells, "File problems" tab
- `imports/reports/<name>-summary.json`: counts per level and per check
- `imports/staging/<name>.json`: would-be records, same format as `manual` in `data/catalog/old-site-extra.json`.
  Slugs are `brand-category-part` (`-2`, `-3` … if taken). Ids follow the highest id in use.

`imports/samples/`, `imports/reports/` and `imports/staging/` are git-ignored (client data).

## Phase 2: how a batch gets published (plan)

1. An approved `imports/staging/<name>.json` is copied to `data/catalog/imports/`.
2. `python3 scripts/build_products.py --from-data .` adds it to `data/products/`, search index, brand lists and lastmod state; commit these.
   The Netlify build and `build.sh` do **not** run `build_products.py`, so a file in `data/catalog/imports/` alone changes nothing on the site.
3. Before that, still to do:
   - add each new sub-category to `data/categories/<category>.yaml` (and each new brand to `content/brand/`);
   - `--from-data` only adds: a record whose slug is already in `data/products/` is skipped, so changing or removing an
     imported product needs a full import from the admin export, or new code.
