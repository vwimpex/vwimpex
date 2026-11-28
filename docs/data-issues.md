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
