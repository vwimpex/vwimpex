# Bulk product upload

Upload an Excel/CSV sheet at **/admin/bulk/** (dashboard → Bulk Upload). Each approved row becomes a normal CMS product,
`content/product/<slug>.md`, editable in Manage Products.

The field list, header names, limits and check messages are in **`static/admin/bulk/rules.json`**, read by the page
(`core.js`) and by the command-line check (`scripts/import_sheet.py`). `tests/bulk.test.mjs` fails if the two disagree.

## File rules

- `.xlsx` or `.csv` (comma, semicolon or tab; UTF-8 or Windows-1252), at most 10 MB. The content must match the extension.
- The header row may be any of the first 20 rows. It must name at least two of Brand, Part number, Category, Sub-category.
- One sheet is read: the visible one with the best header row.

## Columns

Headers match after lowercasing and removing spaces and symbols (`PART NO.` = `partno`).
**Exception:** `d` (inner) and `D` (outer diameter) differ only by case.

| CMS field | Label in Manage Products | Required | Sheet headers accepted |
| --- | --- | --- | --- |
| `brand` | Brand | **yes** | BRAND, Make, Manufacturer |
| `part` | Part number | **yes** | PART NO, Part Number, PN, Item Code, Model, Bearing No |
| `cat` | Category | **yes** | CATEGORY, Main Category |
| `sub`, `subName` | Sub-category slug, Product type | **yes** | SUB CATEGORY, Type, Product Type |
| `name` | Product name | auto: "Brand Part Sub-category" | PRODUCT NAME, Name, Title |
| `desc` | Description | | DESCRIPTION, Desc |
| `tech` | Technical details | | TECHNICAL DETAILS, Details, Specification, Remarks |
| `price` | Price (INR, excl. GST) | empty or 0: price on request | MRP, Price, Rate, List Price |
| `disc1`, `disc2` | Discount 1 / 2 (stored, not shown) | | DISCOUNT 1, DISCOUNT 2 |
| `di` | Inner diameter | | INNER DIAMETER, ID, d, Bore Dia |
| `do` | Outer diameter | | OUTER DIAMETER, OD, D, Outside Dia |
| `w` | Width | | WIDTH, B, W, Thickness |
| `l` | Length | | LENGTH, L |
| (unit of each size) | | empty: mm | size header + "MEASURE UNITS" or "UNIT" (mm or inch) |
| `kg` | Weight (kg) | | WEIGHT, Wt |
| `cage`, `seal`, `bore`, `lub` | Cage, Seal, Bore, Lubrication | | CAGE, SEAL, BORE, LUBRICATION |
| `moq` | Minimum order qty | empty: 1 | MINIMUM ORDER QTY, MOQ |
| `availability` | Availability | 1: "In stock", 0: "On request", other text as given; empty: "Sourced to order" | Availability, Stock |
| `hsn` | HSN code (4–8 digits) | | HSN CODE, HSN |
| `gst` | GST % | empty: 18 | TAXES (GST), GST |
| `pdf` | Datasheet PDF | full URL or /path | PDF Link, Datasheet |
| `img` | Image | full URL or /path | Image, Image URL, Photo |

Filled in automatically: `entry_type`, `title` ("BRAND - PART"), `slug` (`brand-category-part`).
Ignored: `SERIAL NO.`, `QUANTITY`.

Text typed ALL CAPS in the product name and sub-category is written in title case ("TIMING PULLEYS & BARS" →
"Timing Pulleys & Bars"). Brand, part number, words with digits and short words without a vowel (HTD) stay as typed.

## New, update, new brand, new sub-category

- A row with the same brand + part number + category as a product on the site **updates** it (same URL).
  Empty cells keep the current value; a cell cannot be cleared by a sheet (use Manage Products).
- A new brand gets `content/brand/<slug>.md`, so Manage Products can select it.
- A new sub-category is added to `data/categories/<parent>.yaml`; the parent is chosen on the check screen.

## Limit

At most **2,000 CMS products** (`maxCmsProducts` in rules.json). The Netlify test build already has 51,423 files in
`/product/` of about 54,000 allowed, and needs about 5 GB of memory. Raise the limit only after measuring again.

## Site index

`scripts/build_bulk_index.py` writes `static/admin/bulk/site-index/` from the full catalog on every build
(netlify.toml, build.sh, dev.sh). It is not in git. With plain `hugo server`, run the script once yourself.

## Command-line check (optional, publishes nothing)

```bash
pip install openpyxl PyYAML
python3 scripts/import_sheet.py imports/samples/X.xlsx     # report in imports/reports/, would-be files in imports/staging/X/
python3 scripts/make_import_template.py                    # rebuild the template (both copies)
python3 -m unittest discover -s tests && node --test tests/bulk.test.mjs
```
