# Catalogue data issues (found while building the product page)

Source files (`data/products/*.json`, 238,774 products) are **not changed**. The product page cleans these values **at display time only**
(`layouts/_partials/pd-norm.html`, `scripts/build-related.mjs`). Fix them at the source (CMS / export) when you can.

## Duplicate / inconsistent sub-category names
Same type, different spelling (236 distinct types after ignoring case, spaces, hyphens and a trailing "s"; 243 raw names):

| Raw names | Shown as |
|---|---|
| `Self Align Ball Bearings` / `Self-Align Ball Bearings` | Self-Aligning Ball Bearing |
| `Angular Contact Ball bearing Single Row` / `... (Single Row)` | Angular Contact Ball Bearing (all 12 angular-contact names → one) |
| `Angular Contact Ball bearing Double Row` / `... Ball Bearing-Double Row` / `... (Double Row)` | same |
| `Insert bearing with housing` / `Insert Bearing With Housing` | Title case |
| `Lock Nut` / `LOCKNUTS` | Lock Nut |
| `Thrust Ball bearing` / `Thrust Ball bearings` | Thrust Ball Bearing |
| `Freewheel Clutches`, `Freewheel Sprag clutch`, `Overruning Clutches`, `Roller Clutches`, `One Way Needle Bearing` | Freewheel / One-way Clutch |
| `DEEP GROOVE BALL BEARING` / `Deep groove ...` | Deep Groove Ball Bearing |

Also: `Overruning` is a typo of "Overrunning".

## Typos
| Field | Value | Rows | Display |
|---|---|---|---|
| cage | `POLYMIDE` / `Polymide` | 4,179 | Polyamide |
| tech | "… POLYMIDE CAGE" | 454 | Polyamide |
| bore | `CLYLINDRICAL` | 2,182 | Cylindrical (straight) |
| seal/cage/lub | `STANRDARD` | 324 | Standard |

## Inconsistent values
- **bore:** `CYLINDRICAL` (109k), `Cylindrical` (68k), `C - Cylindrical Bore`, `STRAIGHT`, `Standard`, `TAPER`/`TAPERED`, and `YES`/`NO` (3,680 rows, meaningless). 39k rows have none.
- **seal:** `YES`/`Yes`/`yes`, `NO`/`No`/`NO SEAL`/`No Seal`, `Standard`; 507 rows have `Cylindrical` in the seal field (column shifted). "YES" does not say rubber or shield, so the seal type is read from the part number (2RS, LLB, 2Z, ZZ …) when possible.
- **cage:** `YES`/`NO`/`No Cage`/`NO CAGE`, `Standard`/`STANDARD`, `Steel`/`STEEL`; 64k blank.
- **lub:** `STANDARD`, `YES`, `NO`, `Standard Lubrication`, and junk like `1` (507 rows) or a grease/temperature note.
- All-caps values (`STEEL`, `STANDARD` …) are shown in title case.

## Missing data
- **price:** only 699 of 238,774 products have one → the page shows "Price on request".
- **weight (kg):** 76,152 products have none.
- **di / do (bore, outer dia.):** 19,541 products have none → no same-size grouping, no dimension drawing.
- **hsn:** 2,359 missing.

## Units
- 9,473 products have `di` in **inch**. 111 products mix units between `di` and `do`. The page shows "in" for inch and only compares / groups sizes that use the same unit (the unit of `di` is used).
- Some old-site items are not bearings (e.g. Alwayse ball transfer units `3016-13`); the part-number decoder and size ladder are skipped for sub-categories without "bearing" in the name.

## Which spec fields exist (238,774 products)
Structured fields (non-empty): `brand`, `part`, `cat`, `slug` 238,774 · `subName` 238,768 · `sub` 238,435 · `hsn` 236,415 · `moq` 236,194 · `do` 229,881 · `di` 222,100 · `w` 221,687 · `kg` 162,622 · `bore` 199,438 · `cage` 175,095 · `seal` 173,092 · `lub` 119,494 · `l` (length) 42,106 · `pdf` 68,062 · `img` 921 · `price` 699 · `desc` 238,756 · `tech` 201,614.
All of them are shown on the product page (empty ones are hidden) and, where it makes sense, in the JSON-LD `additionalProperty`.

**There are NO structured fields for** load ratings (C / C0), limiting or reference speed, material or temperature range. They only appear inside the free text of `tech` / `desc`, where they cannot be read reliably:
- *Material:* a "Bearing material: …" sentence in about 39,400 products, but 1,541 different sentences ("steel AISI 52100 (Chrome) stabilized…", "Metal-polymer composite", …) – prose, not a value.
- *Temperature:* a "-40°C to +100°C"-style range in about 3,500 products, but most are the temperature range of the **grease or seal**, not of the bearing.
- *Speed:* an "r/min" / "rpm" number in about 170 products, mixed with marketing text.
- *Load ratings:* no "C = … kN" value in any product (only the words "dynamic load rating").
So these are not extracted (that would invent data); the original text is shown under "Technical details". The one derived row is **Material** (stainless, ceramic, silicon nitride, hybrid, plastic), taken from the sub-category name / part number only when it says so; plain "steel" is the unstated default and is not shown.
To get real rows, add the columns (e.g. `c_dyn`, `c_stat`, `speed_limit`, `temp_min`, `temp_max`, `material`) to the export; `pd-specs.html` then only needs one line each.
