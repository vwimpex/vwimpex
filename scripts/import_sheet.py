#!/usr/bin/env python3
"""Bulk product import, CHECK MODE ONLY (Phase 1). Field list and rules: docs/import-template.md
usage: python3 scripts/import_sheet.py <file.xlsx|file.csv> [--check]     (--check is the default)
       python3 scripts/import_sheet.py --apply                            not enabled yet (Phase 2)

Writes imports/reports/<name>-report.xlsx, imports/reports/<name>-summary.json and imports/staging/<name>.json
(the would-be records, same format as old-site-extra.json "manual"). Never writes to data/.
needs: openpyxl, PyYAML"""
import collections, csv, glob, io, json, os, re, sys, zipfile
import yaml
import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill

SITE = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
MAX_BYTES = 10 * 1024 * 1024
MAX_UNZIPPED = 200 * 1024 * 1024
HEADER_SCAN = 20      # the header row must be within the first rows
SAME_TECH = 5         # identical technical text on this many rows -> NOTE
REQUIRED = ('brand', 'part', 'category', 'sub')

# field -> (label, accepted header names). Headers are compared lowercased, without spaces and symbols.
FIELDS = {
    'brand': ('Brand', ['BRAND', 'Make', 'Manufacturer']),
    'part': ('Part number', ['PART NO', 'Part Number', 'PN', 'Item Code', 'Model', 'Bearing No']),
    'category': ('Category', ['CATEGORY', 'Main Category']),
    'sub': ('Sub-category', ['SUB CATEGORY', 'Type', 'Product Type']),
    'name': ('Name', ['PRODUCT NAME', 'Name', 'Title']),
    'desc': ('Description', ['DESCRIPTION', 'Desc']),
    'tech': ('Technical details', ['TECHNICAL DETAILS', 'Details', 'Specification', 'Remarks']),
    'price': ('MRP', ['MRP', 'Price', 'Rate', 'List Price']),
    'disc1': ('Discount 1', ['DISCOUNT 1']),
    'disc2': ('Discount 2', ['DISCOUNT 2']),
    'di': ('Inner diameter', ['INNER DIAMETER', 'ID', 'd', 'Bore Dia']),
    'do': ('Outer diameter', ['OUTER DIAMETER', 'OD', 'D', 'Outside Dia']),
    'w': ('Width', ['WIDTH', 'B', 'W', 'Thickness']),
    'l': ('Length', ['LENGTH', 'L']),
    'kg': ('Weight', ['WEIGHT', 'Wt']),
    'cage': ('Cage', ['CAGE']),
    'seal': ('Seal', ['SEAL']),
    'bore': ('Bore type', ['BORE']),
    'lub': ('Lubrication', ['LUBRICATION']),
    'moq': ('Minimum order qty', ['MINIMUM ORDER QTY', 'MOQ']),
    'availability': ('Availability', ['Availability', 'Stock']),
    'hsn': ('HSN code', ['HSN CODE', 'HSN']),
    'gst': ('GST', ['TAXES (GST)', 'GST']),
    'pdf': ('PDF link', ['PDF Link', 'Datasheet']),
    'img': ('Image', ['Image', 'Image URL', 'Photo']),
}
DIMS = ('di', 'do', 'w', 'l')
for _k in DIMS:
    _label, _names = FIELDS[_k]
    FIELDS[_k + '_unit'] = (_label + ' unit', [f'{n} {s}' for n in _names for s in ('MEASURE UNITS', 'UNIT', 'UNITS')])
IGNORED_HEADERS = {'serialno', 'quantity'}
# optional fields that get a WARNING when empty (name, units and moq have automatic values; discounts are warned too)
OPTIONAL = ('desc', 'tech', 'price', 'disc1', 'disc2', 'di', 'do', 'w', 'l', 'kg', 'cage', 'seal', 'bore', 'lub',
            'availability', 'hsn', 'gst', 'pdf', 'img')
UNITS = {'mm': 'mm', 'millimeter': 'mm', 'millimeters': 'mm', 'millimetre': 'mm', 'millimetres': 'mm',
         'inch': 'inch', 'inches': 'inch', 'in': 'inch', '"': 'inch'}
NA = {'', 'n/a', 'na', '-', 'none', 'null'}

norm = lambda s: re.sub(r'[^a-z0-9]', '', str(s or '').lower())


def slugify(s):   # same rule as sl() in build_products.py
    s = re.sub(r"[./'\"()+,®*#]", '', str(s).lower())
    return re.sub(r'[^a-z0-9]+', '-', s).strip('-')


# "d" and "D" (inner / outer diameter) differ only by case, so single letters are matched with their case
_EXACT = {'d': 'di', 'D': 'do', 'dunit': 'di_unit', 'Dunit': 'do_unit', 'dunits': 'di_unit', 'Dunits': 'do_unit',
          'dmeasureunits': 'di_unit', 'Dmeasureunits': 'do_unit'}
_ALIAS = {}
for _k, (_label, _names) in FIELDS.items():
    for _n in _names:
        if not norm(_n).startswith('d') or norm(_n)[1:] not in ('', 'unit', 'units', 'measureunits'):
            _ALIAS[norm(_n)] = _k


def field_of(header):
    raw = re.sub(r'[^A-Za-z0-9]', '', str(header or ''))
    cased = raw[:1] + raw[1:].lower()
    return _EXACT.get(cased) or _ALIAS.get(raw.lower())


class Refused(Exception):
    """The file cannot be checked at all."""


# ---------- reading ----------
def text(v):
    if v is None: return ''
    if isinstance(v, float) and v.is_integer(): v = int(v)
    s = str(v).replace('\u00a0', ' ').strip()
    return '' if s.lower() in NA else s


def read_file(path):
    """-> (kind, workbook or None, {sheet name: rows}). The type is decided by the content; the extension must agree."""
    if not os.path.isfile(path): raise Refused(f'file not found: {path}')
    ext = os.path.splitext(path)[1].lower()
    if ext not in ('.xlsx', '.csv'): raise Refused(f'only .xlsx and .csv files are accepted, not "{ext or "no extension"}"')
    size = os.path.getsize(path)
    if size > MAX_BYTES: raise Refused(f'file is {size / 1048576:.1f} MB; the limit is {MAX_BYTES // 1048576} MB')
    with open(path, 'rb') as f: data = f.read()
    if ext == '.xlsx':
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                if 'xl/workbook.xml' not in z.namelist(): raise Refused('not an Excel .xlsx file (no workbook inside)')
                if sum(i.file_size for i in z.infolist()) > MAX_UNZIPPED: raise Refused('the workbook is too large when unpacked')
            values = openpyxl.load_workbook(io.BytesIO(data), data_only=True)
            styled = openpyxl.load_workbook(io.BytesIO(data))   # kept for the report copy
        except Refused:
            raise
        except Exception as e:
            raise Refused(f'not a readable Excel .xlsx file ({type(e).__name__})')
        sheets = {ws.title: [list(r) for r in ws.iter_rows(values_only=True)] for ws in values.worksheets if ws.sheet_state == 'visible'}
        return 'xlsx', styled, sheets
    if data.startswith((b'%PDF', b'PK\x03\x04', b'\xd0\xcf\x11\xe0', b'\x89PNG', b'\xff\xd8', b'GIF8')) or b'\x00' in data:
        raise Refused('not a CSV text file (the content is a PDF, image, Excel or other binary file)')
    try: s = data.decode('utf-8-sig')
    except UnicodeDecodeError: s = data.decode('cp1252', errors='replace')
    if s.lstrip().startswith('<'): raise Refused('not a CSV file (the content is HTML or XML)')
    try: dialect = csv.Sniffer().sniff(s[:8192], delimiters=',;\t')
    except csv.Error: dialect = csv.excel
    try: rows = [list(r) for r in csv.reader(io.StringIO(s), dialect)]
    except csv.Error as e: raise Refused(f'not a readable CSV file ({e})')
    return 'csv', None, {'Sheet1': rows}


def find_header(sheets):
    """-> (sheet, header row index, {field: column}, ignored headers). A header row names at least 2 of the 4 required columns."""
    best = None
    for name, rows in sheets.items():
        for i, row in enumerate(rows[:HEADER_SCAN]):
            cols, ignored = {}, []
            for c, h in enumerate(row):
                if h is None or str(h).strip() == '': continue
                k = field_of(h)
                if k and k not in cols: cols[k] = c
                else: ignored.append(str(h).strip() + (' (second column for the same field)' if k else ''))
            if sum(k in cols for k in REQUIRED) >= 2 and (best is None or len(cols) > len(best[2])):
                best = (name, i, cols, ignored)
    if not best:
        raise Refused(f'no header row found in the first {HEADER_SCAN} rows (need at least two of: Brand, Part number, Category, Sub-category)')
    return best


# ---------- site data ----------
def load_site(site=SITE):
    load = lambda f: json.load(open(f, encoding='utf-8'))
    cats = sorted((yaml.safe_load(open(f, encoding='utf-8')) for f in glob.glob(site + '/data/categories/*.yaml')), key=lambda c: c.get('weight', 0))
    crawl = load(site + '/data/catalog/categories.json')
    catmap, submap = {}, {}
    for c in cats:
        catmap[norm(c['name'])] = catmap[norm(c['slug'])] = c['slug']
        for s in c['subcategories']:
            h1 = (crawl.get(f"/products/category/{c['slug']}/{s['slug']}", {}).get('h1') or '').split('/')[-1].strip()
            for n in (s['name'], s.get('heading'), h1):   # exact sub-category name wins over a heading
                if n: submap.setdefault((c['slug'], norm(n)), (s['slug'], s.get('heading') or s['name']))
    brands, cms = {}, []
    for folder, out in (('brand', None), ('product', cms)):
        for f in glob.glob(f'{site}/content/{folder}/*.md'):
            if os.path.basename(f).startswith('_'): continue
            m = re.match(r'---\s*\n(.*?)\n---', open(f, encoding='utf-8').read(), re.S)
            fm = (yaml.safe_load(m.group(1)) if m else None) or {}
            if out is None:
                if fm.get('title') and not fm.get('draft'): brands[norm(fm['title'])] = str(fm['title'])
            else:
                out.append({**fm, 'slug': fm.get('slug') or os.path.basename(f)[:-3]})
    slugs, parts, max_id = set(), set(), 0
    files = glob.glob(site + '/data/products/*.json') + glob.glob(site + '/data/catalog/imports/*.json')
    for recs in [load(f) for f in files] + [cms]:
        for p in recs:
            slugs.add(p['slug']); parts.add((norm(p.get('brand')), norm(p.get('part'))))
            if isinstance(p.get('id'), int): max_id = max(max_id, p['id'])
            if p.get('brand'): brands.setdefault(norm(p['brand']), str(p['brand']))
    red = site + '/data/catalog/redirects.json'
    if os.path.exists(red): slugs.update(load(red))
    return {'cats': cats, 'catmap': catmap, 'submap': submap, 'brands': brands, 'slugs': slugs, 'parts': parts, 'max_id': max_id}


# ---------- values ----------
def number(s):
    """'1,250' is not handled here; accepts 25, 25.4, '673,1' (decimal comma), '7/8', '1 1/2'. -> text or None"""
    s = re.sub(r'^(\d+),(\d{1,2})$', r'\1.\2', s)
    return s if re.fullmatch(r'\d+(\.\d+)?|\.\d+|(\d+[ -])?\d+/[1-9]\d*', s) else None


def money(s):
    s = re.sub(r'^(₹|rs\.?|inr)\s*', '', s, flags=re.I)
    if re.fullmatch(r'\d{1,3}(,\d{2,3})+(\.\d+)?', s): s = s.replace(',', '')
    return s if re.fullmatch(r'\d+(\.\d+)?', s) else None


def check_row(raw, cols, site, empty_cols):
    """raw: {field: cell text} -> (record without id/slug, name, findings [(level, code, field, message)], suggestions)"""
    found, sugg = [], []
    add = lambda level, code, field, msg: found.append((level, code, field, msg))
    v = dict(raw)
    for k in ('brand', 'part', 'category', 'sub'):
        fixed = re.sub(r'\s+', ' ', v.get(k, ''))
        if fixed != v.get(k, ''): sugg.append(f'{FIELDS[k][0]}: remove extra spaces -> "{fixed}"'); v[k] = fixed
        if not fixed: add('ERROR', f'{k}_empty', k, f'{FIELDS[k][0]} is empty (required)')
    for k in OPTIONAL:
        if k in cols and k not in empty_cols and not v.get(k): add('WARNING', f'{k}_empty', k, f'{FIELDS[k][0]} is empty')
    rec = {}
    cat = site['catmap'].get(norm(v.get('category')))
    if v.get('category') and not cat:
        add('ERROR', 'category_unknown', 'category', f'Category "{v["category"]}" is not on the site')
    rec['cat'] = cat or ''
    sub = site['submap'].get((cat, norm(v.get('sub'))))
    if sub: rec['sub'], rec['subName'] = sub[0], v['sub']
    elif v.get('sub'):
        rec['sub'], rec['subName'] = slugify(v['sub']), v['sub']
        if cat: add('NOTE', 'new_subcategory', 'sub', f'New sub-category "{v["sub"]}"')
    brand = v.get('brand', '')
    known = site['brands'].get(norm(brand))
    if brand and not known: add('NOTE', 'new_brand', 'brand', f'New brand "{brand}"')
    rec['brand'], rec['part'] = brand, v.get('part', '')
    if brand and rec['part'] and (norm(brand), norm(rec['part'])) in site['parts']:
        add('NOTE', 'on_site', 'part', 'This part is already on the site')
    name = v.get('name', '')
    if not name and brand and rec['part']:
        name = ' '.join(x for x in (brand, rec['part'], v.get('sub', '')) if x)
        sugg.append(f'Name: "{name}"')
    rec['name'], rec['desc'], rec['tech'] = name, v.get('desc', ''), v.get('tech', '')
    for k in DIMS:
        val, unit = v.get(k, ''), v.get(k + '_unit', '')
        u = UNITS.get(unit.lower().rstrip('.')) if unit else ''
        if unit and u is None: add('ERROR', 'unit_unknown', k + '_unit', f'{FIELDS[k][0]} unit "{unit}" is not mm or inch')
        if not val: continue
        m = re.fullmatch(r'(.*?\d)\s*(mm|inch|inches|in|")', val, re.I)
        if m:
            inline = UNITS[m.group(2).lower()]
            if u and u != inline: add('ERROR', 'unit_conflict', k, f'{FIELDS[k][0]} "{val}" contradicts the unit column "{unit}"')
            val, u = m.group(1), inline
        n = number(val)
        if n is None:
            add('ERROR', 'not_a_number', k, f'{FIELDS[k][0]} "{val}" is not a number'); continue
        if n in ('0', '0.0'): continue
        if not u and not unit:
            add('WARNING', 'no_unit', k, f'{FIELDS[k][0]} {n} has no unit'); sugg.append(f'{FIELDS[k][0]} unit: MM'); u = 'mm'
        rec[k] = f'{n} {u or "mm"}'
    for k in ('kg', 'moq', 'hsn', 'gst', 'disc1', 'disc2'):
        val = v.get(k, '')
        if not val: continue
        if k in ('gst', 'disc1', 'disc2'): val = val.rstrip('%').strip()
        n = number(val) if k != 'hsn' else (val if re.fullmatch(r'\d+', val) else None)
        if n is None: add('ERROR', 'not_a_number', k, f'{FIELDS[k][0]} "{v[k]}" is not a number')
        elif k in ('kg', 'moq', 'hsn') and n not in ('0', '0.0'): rec[k] = n
    if not rec.get('moq'): rec['moq'] = '1'
    price = v.get('price', '')
    n = money(price) if price else ''
    if price and n is None: add('ERROR', 'not_a_number', 'price', f'MRP "{price}" is not a number')
    elif price and float(n) == 0: add('WARNING', 'price_zero', 'price', 'MRP is 0')
    elif price: rec['price'] = n
    if 'price' in cols and (not price or (n and float(n) == 0)): sugg.append('MRP: price on request')
    for k in ('cage', 'seal', 'bore', 'lub', 'pdf', 'img'): rec[k] = v.get(k, '')
    return rec, found, sugg


ORDER = ('id', 'slug', 'cat', 'sub', 'subName', 'brand', 'part', 'name', 'desc', 'tech', 'di', 'do', 'w', 'l', 'kg',
         'cage', 'seal', 'bore', 'lub', 'moq', 'hsn', 'price', 'pdf', 'img')


# ---------- report ----------
FILL = {l: PatternFill('solid', fgColor=c) for l, c in (('ERROR', 'FFF4A6A6'), ('WARNING', 'FFFFE699'), ('NOTE', 'FFBDD7EE'))}
RANK = {'ERROR': 3, 'WARNING': 2, 'NOTE': 1}


def _safe(cell, value):   # text from the sheet must never turn into a formula in the report
    cell.value = value
    if isinstance(value, str) and value.startswith('='): cell.data_type = 's'


def write_report(path, kind, wb, rows, sheet, head, cols, results, file_findings):
    if kind == 'xlsx':
        ws = wb[sheet]; wb.active = wb.index(ws)
    else:
        wb = openpyxl.Workbook(); ws = wb.active; ws.title = sheet
        for r, row in enumerate(rows, 1):
            for c, val in enumerate(row, 1):
                if val != '': _safe(ws.cell(r, c), val)
    pc = max((len(r) for r in rows), default=0) + 1
    for c, title in ((pc, 'Problems'), (pc + 1, 'Suggested fixes')):
        ws.cell(head + 1, c, title).font = Font(bold=True)
        ws.column_dimensions[openpyxl.utils.get_column_letter(c)].width = 70
    for i, found, sugg in results:
        r = i + 1
        _safe(ws.cell(r, pc), '\n'.join(f'{l}: {m}' for l, _, _, m in sorted(found, key=lambda f: -RANK[f[0]])))
        _safe(ws.cell(r, pc + 1), '\n'.join(sugg))
        for c in (pc, pc + 1): ws.cell(r, c).alignment = Alignment(wrap_text=True, vertical='top')
        worst = {}
        for level, _, field, _ in found:
            col = cols[field] + 1 if field in cols else pc
            if RANK[level] > RANK.get(worst.get(col), 0): worst[col] = level
        if found: worst[pc] = max((f[0] for f in found), key=RANK.get)
        for col, level in worst.items(): ws.cell(r, col).fill = FILL[level]
    notes = wb.create_sheet('File problems')
    notes.column_dimensions['A'].width = 100
    for n, (level, _, _, msg) in enumerate(file_findings, 1):
        _safe(notes.cell(n, 1), f'{level}: {msg}'); notes.cell(n, 1).fill = FILL[level]
    wb.save(path)


# ---------- check ----------
def check(path, out_root=SITE, site=None):
    """Runs the check and writes the three output files under <out_root>/imports/. Returns the summary dict."""
    kind, wb, sheets = read_file(path)
    sheet, head, cols, ignored = find_header(sheets)
    rows = sheets[sheet]
    data = []   # (row index, {field: text})
    for i in range(head + 1, len(rows)):
        raw = {k: text(rows[i][c]) if c < len(rows[i]) else '' for k, c in cols.items()}
        if any(raw.values()): data.append((i, raw))
    site = site or load_site()
    empty_cols = {k for k in cols if data and not any(raw[k] for _, raw in data)}
    file_findings = [('ERROR', 'column_missing', k, f'Required column "{FIELDS[k][0]}" is missing') for k in REQUIRED if k not in cols]
    file_findings += [('WARNING', 'column_missing', k, f'Column "{FIELDS[k][0]}" is not in the file') for k in OPTIONAL if k not in cols]
    file_findings += [('WARNING', 'column_empty', k, f'Column "{FIELDS[k][0]}" is empty on every row') for k in OPTIONAL if k in empty_cols]
    if not data: file_findings.append(('ERROR', 'no_rows', None, 'No product rows below the header'))

    checked = [(i, *check_row(raw, cols, site, empty_cols)) for i, raw in data]
    key = lambda rec: (norm(rec['brand']), re.sub(r'\s+', '', rec['part']).lower())
    first_row, tech_n = {}, collections.Counter(rec['tech'] for _, rec, _, _ in checked if rec['tech'])
    for i, rec, found, _ in checked:
        if rec['part']:
            if key(rec) in first_row: found.append(('ERROR', 'duplicate_part', 'part', f'Duplicate part number, first seen in row {first_row[key(rec)]}'))
            else: first_row[key(rec)] = i + 1
        if tech_n[rec['tech']] >= SAME_TECH:
            found.append(('NOTE', 'same_tech_text', 'tech', f'Same technical text on {tech_n[rec["tech"]]} rows'))

    # staging: rows without errors, with the suggested fixes applied
    used, records, next_id = set(site['slugs']), [], site['max_id']
    for i, rec, found, _ in checked:
        if any(f[0] == 'ERROR' for f in found) or any(f[0] == 'ERROR' for f in file_findings): continue
        base = '-'.join(x for x in (slugify(rec['brand']), rec['cat'], slugify(rec['part'])) if x)
        slug, n = base, 2
        while slug in used: slug, n = f'{base}-{n}', n + 1
        used.add(slug); next_id += 1
        rec = dict(rec, id=next_id, slug=slug)
        records.append({k: rec[k] for k in ORDER if rec.get(k) not in ('', None)})

    every = file_findings + [f for _, _, found, _ in checked for f in found]
    counts = {l: sum(f[0] == l for f in every) for l in RANK}
    by_code = {l: dict(sorted(collections.Counter(f[1] for f in every if f[0] == l).items())) for l in RANK}
    values = lambda code, k: dict(collections.Counter(rec[k] for _, rec, found, _ in checked if any(f[1] == code for f in found)))
    name = os.path.splitext(os.path.basename(path))[0]
    reports, staging = os.path.join(out_root, 'imports/reports'), os.path.join(out_root, 'imports/staging')
    os.makedirs(reports, exist_ok=True); os.makedirs(staging, exist_ok=True)
    summary = {
        'file': os.path.basename(path), 'sheet': sheet, 'header_row': head + 1, 'rows': len(data), 'records_staged': len(records),
        'columns': {k: str(rows[head][c]).strip() for k, c in cols.items()}, 'ignored_columns': ignored,
        'counts': counts, 'by_code': by_code,
        'new_subcategories': values('new_subcategory', 'subName'), 'new_brands': values('new_brand', 'brand'),
        'suggested_fixes': sum(len(s) for _, _, _, s in checked),
        'file_problems': [f'{l}: {m}' for l, _, _, m in file_findings],
    }
    write_report(os.path.join(reports, name + '-report.xlsx'), kind, wb, rows, sheet, head, cols,
                 [(i, found, sugg) for i, _, found, sugg in checked], file_findings)
    for p, obj in ((os.path.join(reports, name + '-summary.json'), summary), (os.path.join(staging, name + '.json'), records)):
        with open(p, 'w', encoding='utf-8') as f:
            json.dump(obj, f, ensure_ascii=False, indent=1); f.write('\n')
    return summary


def main(argv):
    if '--apply' in argv:
        print('Not enabled yet: publishing comes in Phase 2'); return 0
    files = [a for a in argv if not a.startswith('--')]
    if len(files) != 1 or any(a.startswith('--') and a != '--check' for a in argv):
        print(__doc__); return 2
    try:
        s = check(files[0])
    except Refused as e:
        print(f'REFUSED: {e}', file=sys.stderr); return 2
    print(f"{s['file']}: {s['rows']} rows (header on row {s['header_row']}), {s['records_staged']} records staged")
    for level, n in s['counts'].items():
        print(f'  {level:<8}{n:>6}  ' + ', '.join(f'{k} {v}' for k, v in s['by_code'][level].items()))
    name = os.path.splitext(s['file'])[0]
    print(f'report:  imports/reports/{name}-report.xlsx, {name}-summary.json\nstaging: imports/staging/{name}.json  (nothing was written to data/)')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
