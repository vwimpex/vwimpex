#!/usr/bin/env python3
"""Bulk product import, CHECK MODE ONLY (publishing is done by the Bulk Upload page, /admin/bulk/).
Field list and rules: static/admin/bulk/rules.json, docs/import-template.md
usage: python3 scripts/import_sheet.py <file.xlsx|file.csv> [--check]     (--check is the default)
       python3 scripts/import_sheet.py --apply                            not available: publish from /admin/bulk/

Writes imports/reports/<name>-report.xlsx, imports/reports/<name>-summary.json and imports/staging/<name>/
(the would-be content/product/*.md and content/brand/*.md files). Never writes to data/ or content/.
needs: openpyxl, PyYAML"""
import collections, csv, io, json, os, re, shutil, sys, zipfile
import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bulk_site import SITE, RULES, norm, part_key, slugify, load_site

MAX_BYTES = RULES['maxBytes']
MAX_UNZIPPED = RULES['maxUnzipped']
HEADER_SCAN = RULES['headerScan']      # the header row must be within the first rows
SAME_TECH = RULES['sameTech']          # identical technical text on this many rows -> NOTE
REQUIRED = tuple(RULES['required'])
DIMS = tuple(RULES['dims'])

# field -> (label, accepted header names). Headers are compared lowercased, without spaces and symbols.
FIELDS = {k: (label, names) for k, (label, names) in RULES['fields'].items()}
for _k in DIMS:
    _label, _names = FIELDS[_k]
    FIELDS[_k + '_unit'] = (_label + ' unit', [f'{n} {s}' for n in _names for s in RULES['unitSuffixes']])
OPTIONAL = tuple(RULES['optional'])
UNITS = RULES['units']
NA = set(RULES['na'])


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
    s = str(v).replace('\u00a0', ' ').replace('\r\n', '\n').replace('\r', '\n')
    s = re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]', '', s).strip()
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


# ---------- values ----------
def number(s):
    """'1,250' is not handled here; accepts 25, 25.4, '673,1' (decimal comma), '7/8', '1 1/2'. -> text or None"""
    s = re.sub(r'^(\d+),(\d{1,2})$', r'\1.\2', s)
    return s if re.fullmatch(r'\d+(\.\d+)?|\.\d+|(\d+[ -])?\d+/[1-9]\d*', s) else None


def money(s):
    s = re.sub(r'^(₹|rs\.?|inr)\s*', '', s, flags=re.I)
    if re.fullmatch(r'\d{1,3}(,\d{2,3})+(\.\d+)?', s): s = s.replace(',', '')
    return s if re.fullmatch(r'\d+(\.\d+)?', s) else None


def finding(check, field, code=None, label='', value='', other=''):
    level, msg = RULES['checks'][check]
    return level, code or check, field, msg.replace('{label}', label).replace('{value}', str(value)).replace('{other}', other)


def title_case(s, keep=()):
    """Title case for text typed ALL CAPS (same rule as titleCase in static/admin/bulk/core.js)."""
    if re.search(r'[a-z]', s): return s
    own = {w.upper(): w for w in ' '.join(keep).split()}
    small = set(RULES['smallWords'])
    out, n = [], 0
    for word in re.split(r'(\s+)', s):
        if not word.strip(): out.append(word); continue
        first, n = n == 0, n + 1
        if word.upper() in own: out.append(own[word.upper()]); continue

        def one(m):
            w = m.group(0)
            if re.search(r'\d', w) or (1 < len(w) <= 4 and not re.search(r'[AEIOUY]', w)): return w
            if not first and w.lower() in small: return w.lower()
            return w if len(w) == 1 else w[0] + w[1:].lower()
        out.append(re.sub(r"[A-Z0-9']+", one, word))
    return ''.join(out)


def check_row(raw, cols, site, empty_cols):
    """raw: {field: cell text} -> (values given by the sheet, findings [(level, code, field, message)], suggestions)"""
    found, sugg = [], []
    add = lambda check, field, **kw: found.append(finding(check, field, **kw))
    label = lambda k: FIELDS[k][0]
    v = dict(raw)
    for k in REQUIRED:
        fixed = re.sub(r'\s+', ' ', v.get(k, ''))
        if fixed != v.get(k, ''): sugg.append(f'{label(k)}: remove extra spaces -> "{fixed}"'); v[k] = fixed
        if not fixed: add('required_empty', k, code=f'{k}_empty', label=label(k))
    for k in OPTIONAL:
        if k in cols and k not in empty_cols and not v.get(k): add('optional_empty', k, code=f'{k}_empty', label=label(k))
    rec = {}
    cat = site['catmap'].get(norm(v.get('category')))
    if v.get('category') and not cat: add('category_unknown', 'category', value=v['category'])
    rec['cat'] = cat or ''
    sub = site['submap'].get((cat, norm(v.get('sub'))))
    sub_name = title_case(v.get('sub', ''))
    if sub: rec['sub'], rec['subName'] = sub[0], sub_name
    elif v.get('sub'):
        rec['sub'], rec['subName'] = slugify(v['sub']), sub_name
        if not rec['sub']: add('sub_bad', 'sub', value=v['sub'])
        elif cat: add('new_subcategory', 'sub', value=sub_name)
    brand = v.get('brand', '')
    known = site['brands'].get(norm(brand))
    if known: brand = known['title']
    elif brand: add('new_brand', 'brand', value=brand)
    if known and known['hidden']: add('hidden_brand', 'brand', value=brand)
    rec['brand'], rec['part'] = brand, v.get('part', '')
    for k in ('name', 'desc', 'tech'): rec[k] = v.get(k, '')
    rec['name'] = title_case(rec['name'], (rec['brand'], rec['part']))
    for k in DIMS:
        val, unit = v.get(k, ''), v.get(k + '_unit', '')
        u = UNITS.get(unit.lower().rstrip('.')) if unit else ''
        if unit and u is None: add('unit_unknown', k + '_unit', label=label(k) + ' unit', value=unit)
        if not val: continue
        m = re.fullmatch(r'(.*?\d)\s*(mm|inch|inches|in|")', val, re.I)
        if m:
            inline = UNITS[m.group(2).lower()]
            if u and u != inline: add('unit_conflict', k, label=label(k), value=val, other=unit)
            val, u = m.group(1), inline
        n = number(val)
        if n is None:
            add('not_a_number', k, label=label(k), value=val); continue
        if n.startswith('.'): n = '0' + n
        if n in ('0', '0.0'): continue
        if not u and not unit:
            add('no_unit', k, label=label(k), value=n); sugg.append(f'{label(k)} unit: MM'); u = 'mm'
        rec[k] = f'{n} {u or "mm"}'
    for k in ('kg', 'gst', 'disc1', 'disc2'):
        val = v.get(k, '')
        if not val: continue
        if k != 'kg': val = val.rstrip('%').strip()
        n = number(val)
        if n is None or '/' in n: add('not_a_number', k, label=label(k), value=v[k])
        elif k != 'kg' or n not in ('0', '0.0'): rec[k] = '0' + n if n.startswith('.') else n
    moq, hsn = v.get('moq', ''), v.get('hsn', '')
    if moq:
        if not re.fullmatch(r'\d+', moq): add('not_whole', 'moq', label=label('moq'), value=moq)
        elif int(moq): rec['moq'] = moq
    if hsn:
        if not re.fullmatch(r'\d{4,8}', hsn): add('bad_hsn', 'hsn', value=hsn)
        else: rec['hsn'] = hsn
    price = v.get('price', '')
    n = money(price) if price else ''
    if price and n is None: add('not_a_number', 'price', label=label('price'), value=price)
    elif price and float(n) == 0: add('price_zero', 'price')
    elif price: rec['price'] = int(float(n)) if float(n).is_integer() else float(n)
    if 'price' in cols and (not price or (n and float(n) == 0)): sugg.append('MRP: price on request')
    for k in ('pdf', 'img'):
        if v.get(k) and not re.match(r'(https?://|/)\S+$', v[k]): add('bad_url', k, label=label(k), value=v[k])
    for k in ('cage', 'seal', 'bore', 'lub', 'availability', 'pdf', 'img'): rec[k] = v.get(k, '')
    rec['availability'] = RULES['availabilityWords'].get(rec['availability'], rec['availability'])
    return rec, found, sugg


def front(rec, slug, base=None):
    """Front matter of content/product/<slug>.md. base = current record of a product that is being updated."""
    given = {k: val for k, val in rec.items() if val not in ('', None)}
    if base:
        for k in ('brand', 'part'):
            if base.get(k): given.pop(k, None)
        fm = {**base, **given}
    else:
        fm = given
        fm.setdefault('name', ' '.join(x for x in (rec['brand'], rec['part'], rec.get('subName', '')) if x))
        fm.setdefault('moq', '1')
    fm['entry_type'], fm['slug'] = 'product', slug
    fm['title'] = (base or {}).get('title') or f"{fm['brand']} - {fm['part']}"
    if fm.get('price') not in ('', None):
        p = float(fm['price']); fm['price'] = int(p) if p.is_integer() else p
    else:
        fm.pop('price', None)
    return {k: fm[k] for k in RULES['frontMatter'] if fm.get(k) not in ('', None)}


def markdown(fm):
    return '---\n' + ''.join(f'{k}: {json.dumps(val, ensure_ascii=False)}\n' for k, val in fm.items()) + '---\n'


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
    file_findings = [finding('column_missing_required', k, code='column_missing', label=FIELDS[k][0]) for k in REQUIRED if k not in cols]
    file_findings += [finding('column_missing', k, label=FIELDS[k][0]) for k in OPTIONAL if k not in cols]
    file_findings += [finding('column_empty', k, label=FIELDS[k][0]) for k in OPTIONAL if k in empty_cols]
    if not data: file_findings.append(finding('no_rows', None))

    checked = [(i, *check_row(raw, cols, site, empty_cols)) for i, raw in data]
    first_row, tech_n = {}, collections.Counter(rec['tech'] for _, rec, _, _ in checked if rec['tech'])
    for i, rec, found, _ in checked:
        if rec['part']:
            key = (norm(rec['brand']), part_key(rec['part']))
            if key in first_row: found.append(finding('duplicate_part', 'part', value=first_row[key]))
            else: first_row[key] = i + 1
        if tech_n[rec['tech']] >= SAME_TECH:
            found.append(finding('same_tech_text', 'tech', value=tech_n[rec['tech']]))

    # which rows update a product that exists (same brand + part + category), and the slug of the new ones
    used, products = set(site['slugs']), []
    for i, rec, found, _ in checked:
        match = None
        if rec['brand'] and rec['part']:
            same = site['parts'].get((norm(rec['brand']), part_key(rec['part'])), [])
            match = next((m for m in same if m['cat'] == rec['cat']), None)
            if match: found.append(finding('on_site', 'part', value=match['slug']))
            elif same: found.append(finding('other_category', 'part'))
        if any(f[0] == 'ERROR' for f in found) or any(f[0] == 'ERROR' for f in file_findings): continue
        if match:
            slug = match['slug']
        else:
            base = '-'.join(x for x in (slugify(rec['brand']), rec['cat'], slugify(rec['part'])) if x)[:150].strip('-')
            slug, n = base, 2
            while slug in used: slug, n = f'{base}-{n}', n + 1
        used.add(slug)
        products.append(front(rec, slug, match and match.get('rec')))

    # brands without a page get one, or Manage Products cannot select them
    brand_files, taken = {}, set(site['brand_slugs'])
    for fm in products:
        known = site['brands'].get(norm(fm['brand']))
        if (known and known['page']) or norm(fm['brand']) in brand_files: continue
        base = slugify(fm['brand']) or 'brand'
        slug, n = base, 2
        while slug in taken: slug, n = f'{base}-{n}', n + 1
        taken.add(slug)
        brand_files[norm(fm['brand'])] = (slug, {'entry_type': 'brand', 'title': fm['brand'], 'slug': slug})

    every = file_findings + [f for _, _, found, _ in checked for f in found]
    counts = {l: sum(f[0] == l for f in every) for l in RANK}
    by_code = {l: dict(sorted(collections.Counter(f[1] for f in every if f[0] == l).items())) for l in RANK}
    values = lambda code, k: dict(collections.Counter(rec[k] for _, rec, found, _ in checked if any(f[1] == code for f in found)))
    name = os.path.splitext(os.path.basename(path))[0]
    reports, staging = os.path.join(out_root, 'imports/reports'), os.path.join(out_root, 'imports/staging')
    os.makedirs(reports, exist_ok=True); os.makedirs(staging, exist_ok=True)
    summary = {
        'file': os.path.basename(path), 'sheet': sheet, 'header_row': head + 1, 'rows': len(data), 'records_staged': len(products),
        'columns': {k: str(rows[head][c]).strip() for k, c in cols.items()}, 'ignored_columns': ignored,
        'counts': counts, 'by_code': by_code,
        'new_subcategories': values('new_subcategory', 'subName'), 'new_brands': values('new_brand', 'brand'),
        'suggested_fixes': sum(len(s) for _, _, _, s in checked),
        'file_problems': [f'{l}: {m}' for l, _, _, m in file_findings],
    }
    write_report(os.path.join(reports, name + '-report.xlsx'), kind, wb, rows, sheet, head, cols,
                 [(i, found, sugg) for i, _, found, sugg in checked], file_findings)
    with open(os.path.join(reports, name + '-summary.json'), 'w', encoding='utf-8') as f:
        json.dump(summary, f, ensure_ascii=False, indent=1); f.write('\n')
    # staging: the files exactly as the Bulk Upload page would commit them (rows without errors, fixes applied)
    batch = os.path.join(staging, name)
    shutil.rmtree(batch, ignore_errors=True)
    for folder, files in (('content/product', {fm['slug']: fm for fm in products}), ('content/brand', dict(brand_files.values()))):
        if files: os.makedirs(os.path.join(batch, folder), exist_ok=True)
        for slug, fm in files.items():
            with open(os.path.join(batch, folder, slug + '.md'), 'w', encoding='utf-8') as f: f.write(markdown(fm))
    os.makedirs(batch, exist_ok=True)
    return summary


def main(argv):
    if '--apply' in argv:
        print('Publishing is done from the Bulk Upload page: /admin/bulk/'); return 0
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
    print(f'report:  imports/reports/{name}-report.xlsx, {name}-summary.json\nstaging: imports/staging/{name}/  (nothing was written to the site)')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
