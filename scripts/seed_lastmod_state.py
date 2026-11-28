"""One-time: build data/catalog/lastmod-state.json from git history of data/products/*.json, so existing products start with
the date of the commit where their current record (by hash) first appeared, instead of one shared date.
Working-tree changes not yet committed count as "today". usage: python3 scripts/seed_lastmod_state.py"""
import json, os, subprocess, sys, glob, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lastmod_state as L
site = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
git = lambda *a: subprocess.run(['git', '-C', site, *a], check=True, capture_output=True).stdout
state = {}
def apply(records, date):
    for p in records:
        h = L.rec_hash(p); cur = state.get(p['slug'])
        if not cur or cur[0] != h: state[p['slug']] = (h, date)
commits = [l.split() for l in git('log', '--reverse', '--format=%H %cs', '--', 'data/products').decode().splitlines()]
for sha, date in commits:
    files = [f for f in git('ls-tree', '-r', '--name-only', sha, 'data/products').decode().split() if f.endswith('.json')]
    seen = set(); recs = []
    for f in files: recs += json.loads(git('show', f'{sha}:{f}'))
    apply(recs, date); print(sha[:8], date, len(recs), 'records')
    keep = {p['slug'] for p in recs}; state = {k: v for k, v in state.items() if k in keep}   # products removed in this commit
wt = []
for f in glob.glob(site + '/data/products/*.json'): wt += json.load(open(f))
apply(wt, datetime.date.today().isoformat()); keep = {p['slug'] for p in wt}; state = {k: v for k, v in state.items() if k in keep}
L.save(site, state)
import collections
print(len(state), 'products;', dict(sorted(collections.Counter(d for _, d in state.values()).items())))
