#!/usr/bin/env python3
"""Writes templates/product-import-template.xlsx (headers, highlighted required columns, dropdowns from the site data).
usage: python3 scripts/make_import_template.py      (run again after adding categories or brands)"""
import os, shutil
import openpyxl
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation
import import_sheet as imp

ROWS = 5000
UNIT_HEADERS = {f'{k}_unit': f'{imp.FIELDS[k][1][0]} MEASURE UNITS' for k in imp.DIMS}
ORDER = ['brand', 'part', 'category', 'sub', 'name', 'desc', 'tech', 'price', 'disc1', 'disc2']
for k in imp.DIMS: ORDER += [k, k + '_unit']
ORDER += ['kg', 'cage', 'seal', 'bore', 'lub', 'moq', 'availability', 'hsn', 'gst', 'pdf', 'img']


def build(path):
    site = imp.load_site()
    wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'Products'
    lists = wb.create_sheet('Lists'); lists.sheet_state = 'hidden'
    values = {
        'category': [c['name'] for c in site['cats']],
        'sub': sorted({s[2][0] for c in site['cats'] for s in c['subs']}, key=str.lower),
        'brand': sorted((b['title'] for b in site['brands'].values()), key=str.lower),
        'unit': ['MM', 'INCH'],
    }
    ref = {}
    for c, (key, items) in enumerate(values.items(), 1):
        for r, v in enumerate(items, 1): lists.cell(r, c, v)
        col = get_column_letter(c); ref[key] = f'Lists!${col}$1:${col}${len(items)}'
    for c, key in enumerate(ORDER, 1):
        cell = ws.cell(1, c, UNIT_HEADERS.get(key) or imp.FIELDS[key][1][0])
        cell.font = Font(bold=True); cell.alignment = Alignment(wrap_text=True, vertical='center')
        if key in imp.REQUIRED: cell.fill = PatternFill('solid', fgColor='FFF4B183'); cell.comment = Comment('Required', 'VW Impex')
        elif key == 'name': cell.fill = PatternFill('solid', fgColor='FFFCE4D6'); cell.comment = Comment('Made from Brand + Part + Sub-category if empty', 'VW Impex')
        letter = get_column_letter(c); ws.column_dimensions[letter].width = 22 if len(cell.value) > 12 else 16
        kind = 'unit' if key.endswith('_unit') else key if key in values else None
        if kind:
            strict = kind in ('category', 'unit')   # a new brand or sub-category may be typed in
            dv = DataValidation(type='list', formula1=ref[kind], allow_blank=True, showErrorMessage=strict)
            ws.add_data_validation(dv); dv.add(f'{letter}2:{letter}{ROWS + 1}')
        if key in ('part', 'hsn'):   # keep leading zeros
            for r in range(2, 1002): ws.cell(r, c).number_format = '@'
    ws.freeze_panes = 'C2'
    os.makedirs(os.path.dirname(path), exist_ok=True)
    wb.save(path)
    return {k: len(v) for k, v in values.items()}


if __name__ == '__main__':
    out = os.path.join(imp.SITE, 'templates/product-import-template.xlsx')
    counts = build(out)
    shutil.copyfile(out, os.path.join(imp.SITE, 'static/admin/bulk/product-import-template.xlsx'))   # served by /admin/bulk/
    print('wrote templates/product-import-template.xlsx (+ copy in static/admin/bulk/), dropdown entries:', counts)
