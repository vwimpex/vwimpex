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

## Products with no sub-category (338 listed products)
`sub` (the sub-category slug) is empty, so these products are in no sub-category list. They only appear in their brand list, and 241 of them sit beyond page 50 of it (the brand lists of Neutral, SKF, INA and FAG are over 50 pages), so there is no crawlable listing within 50 pages that links them. They have a `subName`, but no matching sub-category slug exists in their category:

| Category | Brand | `subName` | Products | Beyond page 50 of the brand list |
|---|---|---|---|---|
| housings | Neutral | Lock Nut | 99 | 99 |
| housings | INA | Lock Nut | 68 | 0 |
| housings | SKF | Lock Nut | 66 | 66 |
| special-bearings | INA | Ball Screw | 64 | 64 |
| special-bearings | REXROTH | Ball Screw | 29 | 0 |
| housings | FAG | Lock Nut | 12 | 12 |

**Suggested fix** (data only): `Lock Nut` products in `housings` (245) and `Ball Screw` products in `special-bearings` (93) have no sub-category in their category. The same types already exist elsewhere: `special-bearings/lock-nut` (21 products) and `linear-bearings/ball-screw` (3 products). Either add a `lock-nut` sub-category to `housings` and a `ball-screw` sub-category to `special-bearings` (data/categories/*.yaml), or move the products to the existing ones, then set `sub` for these rows in the export. After that, `python3 scripts/build_hubs.py` should report about 8 products beyond page 50 instead of 249.

Slugs (product page URL = `/product/<slug>`; `*` = beyond page 50 of the brand list):

**housings / Neutral** (99)

```
* neutral-housings-km0
* neutral-housings-km1
* neutral-housings-km2
* neutral-housings-km3
* neutral-housings-km4
* neutral-housings-km5
* neutral-housings-km6
* neutral-housings-km7
* neutral-housings-km8
* neutral-housings-km9
* neutral-housings-km10
* neutral-housings-km11
* neutral-housings-km12
* neutral-housings-km13
* neutral-housings-km14
* neutral-housings-km15
* neutral-housings-km16
* neutral-housings-km17
* neutral-housings-km18
* neutral-housings-km19
* neutral-housings-km20
* neutral-housings-km21
* neutral-housings-km22
* neutral-housings-km23
* neutral-housings-km24
* neutral-housings-km25
* neutral-housings-km26
* neutral-housings-km27
* neutral-housings-km28
* neutral-housings-km29
* neutral-housings-km30
* neutral-housings-km31
* neutral-housings-km32
* neutral-housings-km33
* neutral-housings-km34
* neutral-housings-km36
* neutral-housings-km38
* neutral-housings-km40
* neutral-housings-km44
* neutral-housings-km48
* neutral-housings-km52
* neutral-housings-km56
* neutral-housings-kmt0
* neutral-housings-kmt1
* neutral-housings-kmt2
* neutral-housings-kmt3
* neutral-housings-kmt4
* neutral-housings-kmt5
* neutral-housings-kmt6
* neutral-housings-kmt7
* neutral-housings-kmt8
* neutral-housings-kmt9
* neutral-housings-kmt10
* neutral-housings-kmt11
* neutral-housings-kmt12
* neutral-housings-kmt13
* neutral-housings-kmt14
* neutral-housings-kmt15
* neutral-housings-kmt16
* neutral-housings-kmt17
* neutral-housings-kmt18
* neutral-housings-kmt19
* neutral-housings-kmt20
* neutral-housings-kmt22
* neutral-housings-kmt24
* neutral-housings-kmt26
* neutral-housings-kmt28
* neutral-housings-kmt30
* neutral-housings-kmt32
* neutral-housings-kmt34
* neutral-housings-kmt36
* neutral-housings-kmt38
* neutral-housings-kmt40
* neutral-housings-ss-km0
* neutral-housings-ss-km1
* neutral-housings-ss-km2
* neutral-housings-ss-km3
* neutral-housings-ss-km4
* neutral-housings-ss-km5
* neutral-housings-ss-km6
* neutral-housings-ss-km7
* neutral-housings-ss-km8
* neutral-housings-ss-km9
* neutral-housings-ss-km10
* neutral-housings-ss-km12
* neutral-housings-ss-km13
* neutral-housings-ss-km14
* neutral-housings-ss-km15
* neutral-housings-ss-km16
* neutral-housings-ss-km17
* neutral-housings-ss-km18
* neutral-housings-ss-km19
* neutral-housings-ss-km20
* neutral-housings-ss-km21
* neutral-housings-ss-km22
* neutral-housings-ss-km23
* neutral-housings-ss-km24
* neutral-housings-ss-km25
* neutral-housings-ss-km26
```

**housings / INA** (68)

```
  ina-housings-zm06
  ina-housings-zm08
  ina-housings-zm10
  ina-housings-zm12
  ina-housings-zm15
  ina-housings-zm17
  ina-housings-zm20
  ina-housings-zm25
  ina-housings-zm30
  ina-housings-zm35
  ina-housings-zm40
  ina-housings-zm45
  ina-housings-zm50
  ina-housings-zm55
  ina-housings-zm60
  ina-housings-zm65
  ina-housings-zm70
  ina-housings-zm75
  ina-housings-zm80
  ina-housings-zm85
  ina-housings-zm90
  ina-housings-zm100
  ina-housings-zm105
  ina-housings-zm110
  ina-housings-zm115
  ina-housings-zm120
  ina-housings-zm125
  ina-housings-zm130
  ina-housings-zm140
  ina-housings-zm150
  ina-housings-am15
  ina-housings-am17
  ina-housings-am20
  ina-housings-am25
  ina-housings-am30
  ina-housings-am3065
  ina-housings-am3558
  ina-housings-am35
  ina-housings-am40
  ina-housings-am4085
  ina-housings-am45
  ina-housings-am50
  ina-housings-am55
  ina-housings-am60
  ina-housings-am65
  ina-housings-am70
  ina-housings-am75
  ina-housings-am80
  ina-housings-am85
  ina-housings-am90
  ina-housings-am100
  ina-housings-am110
  ina-housings-am120
  ina-housings-am130
  ina-housings-zma1533
  ina-housings-zma2038
  ina-housings-zma2545
  ina-housings-zma3052
  ina-housings-zma3558
  ina-housings-zma4062
  ina-housings-zma4568
  ina-housings-zma5075
  ina-housings-zma5598
  ina-housings-zma6098
  ina-housings-zma65105
  ina-housings-zma70110
  ina-housings-zma75125
  ina-housings-zma90155
```

**housings / SKF** (66)

```
* skf-housings-kmk-0
* skf-housings-kmk-1
* skf-housings-kmk-2
* skf-housings-kmk-3
* skf-housings-kmk-4
* skf-housings-kmfe-4
* skf-housings-kmk-5
* skf-housings-kmfe-5
* skf-housings-kmfe-5-l
* skf-housings-kmk-6
* skf-housings-kmfe-6
* skf-housings-kmk-7
* skf-housings-kmfe-7
* skf-housings-kmfe-7-l
* skf-housings-kmk-8
* skf-housings-kmfe-8
* skf-housings-kmfe-8-h
* skf-housings-kmk-9
* skf-housings-kmfe-9
* skf-housings-kmfe-9-h
* skf-housings-kmfe-10
* skf-housings-kmfe-10-h
* skf-housings-kmk-10
* skf-housings-kmfe-11
* skf-housings-kmfe-11-h
* skf-housings-kmk-11
* skf-housings-kmfe-12
* skf-housings-kmk-12
* skf-housings-kmk-13
* skf-housings-kmfe-13
* skf-housings-kmfe-13-h
* skf-housings-kmfe-13-l
* skf-housings-kmk-14
* skf-housings-kmfe-14
* skf-housings-kmk-15
* skf-housings-kmfe-15
* skf-housings-kmfe-15-h
* skf-housings-kmfe-15-l
* skf-housings-kmfe-16
* skf-housings-kmfe-16-h
* skf-housings-kmk-16
* skf-housings-kmk-17
* skf-housings-kmfe-17
* skf-housings-kmk-18
* skf-housings-kmfe-18
* skf-housings-kmfe-19
* skf-housings-kmfe-19-l
* skf-housings-kmk-19
* skf-housings-kmk-20
* skf-housings-kmfe-20
* skf-housings-kmfe-20-l
* skf-housings-kmfe-22
* skf-housings-kmfe-22-h
* skf-housings-kmfe-22-l
* skf-housings-kmfe-24
* skf-housings-kmfe-24-h
* skf-housings-kmfe-26
* skf-housings-kmfe-26-l
* skf-housings-kmfe-28-l
* skf-housings-kmfe-28
* skf-housings-kmfe-30
* skf-housings-kmfe-32
* skf-housings-kmfe-34
* skf-housings-kmfe-36
* skf-housings-kmfe-38
* skf-housings-kmfe-40
```

**special-bearings / INA** (64)

```
* ina-special-bearings-kgf16x05-rh-2a3
* ina-special-bearings-kgf16x05-rh-2a4
* ina-special-bearings-kgf16x10-rh-2a3
* ina-special-bearings-kgf20x05-rh-2a4
* ina-special-bearings-kgf20x10-rh-2a3
* ina-special-bearings-kgf25x04-rh-2a4
* ina-special-bearings-kgf25x05-rh-2a4
* ina-special-bearings-kgf25x10-rh-2a4
* ina-special-bearings-kgf32x05-rh-2a4
* ina-special-bearings-kgf32x10-rh-2a3
* ina-special-bearings-kgf32x10-rh-2a4
* ina-special-bearings-kgf40x05-rh-2a4
* ina-special-bearings-kgf40x06-rh-2a4
* ina-special-bearings-kgf40x10-rh-2a4
* ina-special-bearings-kgf50x10-rh-2a4
* ina-special-bearings-kgf63x10-rh-2a4
* ina-special-bearings-kgf63x20-rh-2a3
* ina-special-bearings-kgf80x10-rh-2a4
* ina-special-bearings-kgf80x20-rh-2a3
* ina-special-bearings-kgf16x05-rh-2b3
* ina-special-bearings-kgf20x05-rh-2b4
* ina-special-bearings-kgf25x05-rh-2b4
* ina-special-bearings-kgf25x10-rh-2b4
* ina-special-bearings-kgf32x05-rh-2b4
* ina-special-bearings-kgf32x10-rh-2b4
* ina-special-bearings-kgf40x05-rh-2b4
* ina-special-bearings-kgf40x10-rh-2b4
* ina-special-bearings-kgf50x10-rh-2b4
* ina-special-bearings-kgf63x10-rh-2b4
* ina-special-bearings-kgf63x20-rh-2b3
* ina-special-bearings-kgf80x10-rh-2b4
* ina-special-bearings-kgf80x20-rh-2b3
* ina-special-bearings-kgf16x16-rh-2c3
* ina-special-bearings-kgf20x20-rh-2c4
* ina-special-bearings-kgf25x25-rh-2c4
* ina-special-bearings-kgf32x20-rh-2c3
* ina-special-bearings-kgf32x32-rh-2c4
* ina-special-bearings-kgf40x20-rh-2c3
* ina-special-bearings-kgf40x40-rh-2c4
* ina-special-bearings-kgf50x20-rh-2c5
* ina-special-bearings-kgm08x25-rh-2e25
* ina-special-bearings-kgm10x3-rh-2e25
* ina-special-bearings-kgm12x5-rh-2e35
* ina-special-bearings-kgm16x5-rh-2e25
* ina-special-bearings-kgm16x05-rh-2d4
* ina-special-bearings-kgm20x05-rh-2d4
* ina-special-bearings-kgm25x05-rh-2d4
* ina-special-bearings-kgm25x10-rh-2d3
* ina-special-bearings-kgm32x05-rh-2d4
* ina-special-bearings-kgm32x10-rh-2d3
* ina-special-bearings-kgm32x20-rh-2d3
* ina-special-bearings-kgm40x-05-rh-2d4
* ina-special-bearings-kgm40x10-rh-2d3
* ina-special-bearings-kgm40x20-rh-2d3
* ina-special-bearings-kgm50x10-rh-2d3
* ina-special-bearings-kgm63x10-rh-2d4
* ina-special-bearings-kgf06x01-rh-2f3
* ina-special-bearings-kgf08x01-rh-2f4
* ina-special-bearings-kgf08x02-rh-2f3
* ina-special-bearings-kgf08x25-rh-2f3
* ina-special-bearings-kgf10x02-rh-2f3
* ina-special-bearings-kgf10x04-rh-2f3
* ina-special-bearings-kgf12x02-rh-2f4
* ina-special-bearings-kgf14x02-rh-2f3
```

**special-bearings / REXROTH** (29)

```
  rexroth-special-bearings-r150201065
  rexroth-special-bearings-r150204085
  rexroth-special-bearings-r150206065
  rexroth-special-bearings-r150211085
  rexroth-special-bearings-r150217065
  rexroth-special-bearings-r150221085
  rexroth-special-bearings-r150224085
  rexroth-special-bearings-r150228065
  rexroth-special-bearings-r150231085
  rexroth-special-bearings-r150234086
  rexroth-special-bearings-r150237065
  rexroth-special-bearings-r150239065
  rexroth-special-bearings-r150241086
  rexroth-special-bearings-r150244085
  rexroth-special-bearings-r150245065
  rexroth-special-bearings-r150246065
  rexroth-special-bearings-r150247085
  rexroth-special-bearings-r150249065
  rexroth-special-bearings-r150251086
  rexroth-special-bearings-r150254086
  rexroth-special-bearings-r150255066
  rexroth-special-bearings-r150256066
  rexroth-special-bearings-r150257086
  rexroth-special-bearings-r150259065
  rexroth-special-bearings-r150264086
  rexroth-special-bearings-r150267086
  rexroth-special-bearings-r150269065
  rexroth-special-bearings-r150274086
  rexroth-special-bearings-r150277096
```

**housings / FAG** (12)

```
* fag-housings-hm3044
* fag-housings-hm3048
* fag-housings-hm3052
* fag-housings-hm3056
* fag-housings-hm3160
* fag-housings-hm44t
* fag-housings-hm44t-h11c
* fag-housings-hm48t
* fag-housings-hm52t
* fag-housings-hm52t-h11a
* fag-housings-hm56t
* fag-housings-hm56t-h11a
```
