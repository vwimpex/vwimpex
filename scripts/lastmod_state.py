"""Per-product "last changed" dates for the sitemaps.
State file data/catalog/lastmod-state.json (committed): {slug: "<sha1[:12] of the record>:<YYYY-MM-DD>"}.
A record's date only moves when its hash changes (or the product is new); unchanged products keep their old date.
The hash covers the whole record except "lm" (the optional date column of the admin export, used as-is when present)."""
import hashlib, json, os

STATE = 'data/catalog/lastmod-state.json'

def rec_hash(p):
    q = {k: v for k, v in p.items() if k != 'lm'}
    return hashlib.sha1(json.dumps(q, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()[:12]

def load(site):
    path = os.path.join(site, STATE)
    if not os.path.exists(path): return {}
    return {k: tuple(v.split(':')) for k, v in json.load(open(path)).items()}

def save(site, state):
    with open(os.path.join(site, STATE), 'w') as f:
        json.dump({k: f'{h}:{d}' for k, (h, d) in sorted(state.items())}, f, separators=(',', ':'), indent=0)
        f.write('\n')

def update(state, records, today, replace_all):
    """records: iterable of product dicts. Returns (new_state, counts). replace_all=False keeps entries of slugs not in `records`."""
    new = {} if replace_all else dict(state)
    n = {'new': 0, 'changed': 0, 'unchanged': 0, 'from_export': 0}
    for p in records:
        h, prev = rec_hash(p), state.get(p['slug'])
        if p.get('lm'): d, k = p['lm'][:10], 'from_export'
        elif prev and prev[0] == h: d, k = prev[1], 'unchanged'
        else: d, k = today, ('changed' if prev else 'new')
        n[k] += 1; new[p['slug']] = (h, d)
    return new, n

if __name__ == '__main__':   # update the state after editing data/products by hand: python3 scripts/lastmod_state.py
    import datetime, glob
    site = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
    records = [p for f in sorted(glob.glob(site + '/data/products/*.json')) for p in json.load(open(f, encoding='utf-8'))]
    state, n = update(load(site), records, datetime.date.today().isoformat(), replace_all=True)
    save(site, state)
    print('lastmod-state:', n, f'({len(state)} products)')
