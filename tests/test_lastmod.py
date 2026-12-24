"""Sitemap lastmod rule (scripts/lastmod_state.py): a product's date moves only when its record changes."""
import os, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'scripts'))
import lastmod_state as L

class Lastmod(unittest.TestCase):
    def test_date_moves_only_with_the_record(self):
        a, b = {'slug': 'a', 'part': '1'}, {'slug': 'b', 'part': '2'}
        s, _ = L.update({}, [a, b], '2026-01-01', True)
        s, n = L.update(s, [dict(a), dict(b, part='2X'), {'slug': 'c'}], '2026-02-02', True)
        self.assertEqual([s[k][1] for k in 'abc'], ['2026-01-01', '2026-02-02', '2026-02-02'])
        self.assertEqual((n['unchanged'], n['changed'], n['new']), (1, 1, 1))

    def test_key_order_is_not_a_change_and_export_date_wins(self):
        s, _ = L.update({}, [{'slug': 'a', 'x': 1, 'y': 2}], '2026-01-01', True)
        s, n = L.update(s, [{'y': 2, 'x': 1, 'slug': 'a'}], '2026-03-03', True)
        self.assertEqual(n['unchanged'], 1)
        s, _ = L.update(s, [{'slug': 'a', 'lm': '2025-12-31'}], '2026-03-03', True)
        self.assertEqual(s['a'][1], '2025-12-31')

if __name__ == '__main__': unittest.main()
