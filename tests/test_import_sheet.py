"""Tests for scripts/import_sheet.py with small fake sheets.  run: python3 -m unittest discover -s tests -v"""
import contextlib, glob, io, json, os, sys, tempfile, unittest
import openpyxl, yaml

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'scripts'))
import import_sheet as imp

SITE = {   # small stand-in for the real site data
    'catmap': {'specialbearings': 'special-bearings'},
    'submap': {('special-bearings', 'camfollower'): ('cam-follower', 'Cam Followers')},
    'brands': {'sit': {'title': 'SIT', 'page': True, 'hidden': False}}, 'brand_slugs': {'sit'},
    'parts': {('sit', 'onsite-1'): [{'slug': 'old-onsite-1', 'cat': 'special-bearings', 'cms': False,
                                     'rec': {'brand': 'SIT', 'part': 'ONSITE-1', 'cat': 'special-bearings', 'w': '9 mm', 'price': '50'}}]},
    'slugs': {'sit-special-bearings-ab1', 'old-onsite-1'},
}
HEAD = ['BRAND', 'PART NO', 'CATEGORY', 'SUB CATEGORY', 'MRP', 'WIDTH', 'WIDTH MEASURE UNITS']
ROW = ['SIT', 'AB1', 'Special Bearings', 'Cam Follower', 100, 10, 'MM']


class ImportCheck(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)

    def path(self, name, content=None):
        p = os.path.join(self.tmp.name, name)
        if content is not None:
            with open(p, 'wb') as f: f.write(content)
        return p

    def xlsx(self, rows, name='t.xlsx'):
        wb = openpyxl.Workbook()
        for r in rows: wb.active.append(r)
        wb.save(self.path(name))
        return self.path(name)

    def run_check(self, path):
        s = imp.check(path, out_root=self.tmp.name, site=SITE)
        name = os.path.splitext(s['file'])[0]
        out = []   # staged product files, front matter, in the order of the sheet
        folder = os.path.join(self.tmp.name, 'imports/staging', name, 'content/product')
        for f in glob.glob(folder + '/*.md'):
            text = open(f, encoding='utf-8').read()
            out.append(yaml.safe_load(text.split('---')[1]))
        return s, sorted(out, key=lambda r: r['slug'])

    def row_warnings(self, s):   # without the "column not in the file" warnings of these small sheets
        return {k: v for k, v in s['by_code']['WARNING'].items() if k != 'column_missing'}

    def refused(self, path, words):
        with self.assertRaisesRegex(imp.Refused, words):
            imp.check(path, out_root=self.tmp.name, site=SITE)

    def test_wrong_file_type(self):
        self.refused(self.path('a.txt', b'BRAND,PART NO\n'), 'only .xlsx and .csv')
        self.refused(self.path('a.csv', b'\x89PNG\r\n\x1a\n\x00\x00'), 'not a CSV')
        self.refused(self.path('a.xlsx', b'BRAND,PART NO\nSIT,1\n'), 'not a readable Excel')

    def test_renamed_pdf(self):
        pdf = b'%PDF-1.7\n1 0 obj << >> endobj\n%%EOF\n'
        self.refused(self.path('b.xlsx', pdf), 'not a readable Excel')
        self.refused(self.path('b.csv', pdf), 'not a CSV')

    def test_too_large(self):
        self.refused(self.path('big.csv', b'a' * (imp.MAX_BYTES + 1)), 'limit is 10 MB')

    def test_no_header(self):
        self.refused(self.xlsx([ROW, ROW]), 'no header row')
        self.refused(self.path('n.csv', b'hello,world\n1,2\n'), 'no header row')

    def test_header_on_row_3(self):
        s, recs = self.run_check(self.xlsx([['SIT price list'], [], HEAD, ROW]))
        self.assertEqual((s['header_row'], s['rows'], s['counts']['ERROR']), (3, 1, 0))
        self.assertEqual(recs[0]['part'], 'AB1')

    def test_shuffled_and_renamed_columns(self):
        head = ['Wt', 'D', 'Bearing No', 'Product Type', 'd', 'Make', 'Main Category', 'Rate', 'B', 'SERIAL NO.']
        row = [2, 30, ' CD  2 ', 'Cam Follower', 12, 'SIT', 'SPECIAL BEARINGS', '1,250', '7/8 inch', 9]
        s, recs = self.run_check(self.xlsx([head, row]))
        self.assertEqual(s['counts']['ERROR'], 0)
        r = recs[0]
        self.assertEqual((r['di'], r['do'], r['w'], r['kg'], r['price'], r['part']),
                         ('12 mm', '30 mm', '7/8 inch', '2', 1250, 'CD 2'))
        self.assertEqual((r['slug'], r['title'], r['name'], r['entry_type']), ('sit-special-bearings-cd-2', 'SIT - CD 2', 'SIT CD 2 Cam Follower', 'product'))
        self.assertEqual(s['ignored_columns'], ['SERIAL NO.'])

    def test_csv(self):
        s, recs = self.run_check(self.path('c.csv', 'brand;part number;category;type\nSIT;X1;Special Bearings;Cam Follower\n'.encode()))
        self.assertEqual((s['counts']['ERROR'], recs[0]['part']), (0, 'X1'))

    def test_duplicate_part(self):
        s, recs = self.run_check(self.xlsx([HEAD, ROW, ['SIT', ' ab 1'] + ROW[2:]]))
        self.assertEqual(s['by_code']['ERROR'], {'duplicate_part': 1})
        self.assertEqual(len(recs), 1)
        self.assertEqual(recs[0]['slug'], 'sit-special-bearings-ab1-2')   # AB1 is taken on the site

    def test_empty_required_field(self):
        rows = [HEAD] + [[None if j == i else (f'P{i}' if j == 1 else v) for j, v in enumerate(ROW)] for i in range(4)]
        s, recs = self.run_check(self.xlsx(rows))
        self.assertEqual(s['by_code']['ERROR'], {'brand_empty': 1, 'category_empty': 1, 'part_empty': 1, 'sub_empty': 1})
        self.assertEqual(recs, [])

    def test_missing_required_column(self):
        s, recs = self.run_check(self.xlsx([['BRAND', 'PART NO'], ['SIT', 'Z']]))
        self.assertEqual(s['by_code']['ERROR']['column_missing'], 2)
        self.assertEqual(recs, [])

    def test_size_without_unit(self):
        s, recs = self.run_check(self.xlsx([HEAD, ROW[:6] + [None]]))
        self.assertEqual(self.row_warnings(s), {'no_unit': 1})
        self.assertEqual(recs[0]['w'], '10 mm')

    def test_warnings_notes_and_text_in_number(self):
        rows = [HEAD,
                ['SIT', 'ONSITE-1', 'Special Bearings', 'Timing Pulleys', 0, None, None],
                ['NewCo', 'N1', 'Special Bearings', 'Cam Follower', 5, 'wide', 'MM']]
        s, recs = self.run_check(self.xlsx(rows))
        self.assertEqual(s['by_code']['ERROR'], {'not_a_number': 1})
        self.assertEqual(self.row_warnings(s), {'price_zero': 1, 'w_empty': 1})
        self.assertEqual(s['by_code']['NOTE'], {'new_brand': 1, 'new_subcategory': 1, 'on_site': 1})
        # the row for a product that exists keeps its URL and every value the sheet does not give
        self.assertEqual((recs[0]['slug'], recs[0]['w'], recs[0]['price'], recs[0]['sub']), ('old-onsite-1', '9 mm', 50, 'timing-pulleys'))

    def test_report_colours_and_no_formulas(self):
        p = self.path('f.csv', b'brand,part,category,sub category,width\nSIT,=1+1,Special Bearings,Cam Follower,abc\n')
        self.run_check(p)
        ws = openpyxl.load_workbook(os.path.join(self.tmp.name, 'imports/reports/f-report.xlsx'))['Sheet1']
        self.assertEqual(ws['B2'].data_type, 's')
        self.assertEqual(ws['E2'].fill.fgColor.rgb, imp.FILL['ERROR'].fgColor.rgb)
        self.assertEqual(ws['F1'].value, 'Problems')

    def test_template_headers_are_recognised(self):
        path = os.path.join(imp.SITE, 'templates/product-import-template.xlsx')
        _, _, sheets = imp.read_file(path)
        _, row, cols, ignored = imp.find_header(sheets)
        self.assertEqual((row, set(cols), ignored), (0, set(imp.FIELDS), []))

    def test_apply_is_disabled(self):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(imp.main(['x.xlsx', '--apply']), 0)
        self.assertEqual(out.getvalue().strip(), 'Publishing is done from the Bulk Upload page: /admin/bulk/')


if __name__ == '__main__':
    unittest.main()
