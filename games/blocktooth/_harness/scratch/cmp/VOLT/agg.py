# SCRATCH (VOLT lane): aggregate probe_balance JSON rows per variant tag (runs/<tag>_{a,b,c}.json) vs the MOLO ref.
import json, sys, os, statistics as st
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'runs')
HPMUL = [1.0, 1.8, 3.2, 5.5, 9.0]
def load(tag):
    R = []
    for p in 'abcdefgh':
        f = os.path.join(D, f'{tag}_{p}.json')
        if os.path.exists(f): R += json.load(open(f))
    return R
def ttk(b): return b['endT'] - (b['fightT'] if b['fightT'] is not None else b['spawnT'])
def med(a): return st.median(a) if a else None
def summ(R, baseHp):
    n = len(R); cl = sum(r['result'] == 'clear' for r in R)
    mains = {}
    allk = []
    for bid in ('caisson4', 'irongully', 'parkade6'):
        L = [b for r in R for b in r['bosses'] if b['id'] == bid]
        K = [ttk(b) for b in L if b['killed']]
        runs = sum(1 for r in R if r['biome'] == {'caisson4': 'lockwater', 'irongully': 'whitestacks', 'parkade6': 'grideast'}[bid])
        mains[bid] = (len(K), len(L), runs, med(K)); allk += K
    s1 = med([100 * r['takenByRank'][0] / (r['tInRank'][0] / 60) / baseHp for r in R if r['tInRank'][0] > 5])
    s4 = med([100 * r['takenByRank'][3] / (r['tInRank'][3] / 60) / (baseHp * 5.5) for r in R if len(r['tInRank']) > 3 and r['tInRank'][3] > 5])
    dw = sum(r['detWithWires'] for r in R); db = sum(r['detBurst'] for r in R)
    deaths_pre = sum(1 for r in R if r['result'] == 'dead' and not any(b['role'] == 'main' and r['t'] >= b['spawnT'] for b in r['bosses']))
    sh = sum(r.get('shieldAbsorbed', 0) for r in R) / max(1, n)
    return dict(n=n, cl=cl, mains=mains, pooled=med(allk), s1=s1, s4=s4, wires=(100 * dw / (dw + db)) if dw + db else None, pre=deaths_pre, sh=sh)
REF = os.environ.get('REF', 'molo'); molo = summ(load(REF), 140) if load(REF) else None
f = lambda x, d=0: '-' if x is None else f'{x:.{d}f}'
print('tag | runs | clears (per 24) | pre-boss deaths | IRON GULLY kills/fights (of runs) | IG win% | CAISSON | PARKADE | city med s (x MOLO) | B6 per boss x MOLO (floor .65) | S1 HP%/min | S4 HP%/min | RECAST w/ wires | shield absorbed/run')
for tag in sys.argv[1:]:
    R = load(tag)
    if not R: print(tag, 'no rows'); continue
    base = 140 if 'molo' in tag else (json.loads(os.environ.get('VHP', '90')) if False else int(os.environ.get('VHP_' + tag, '90')))
    s = summ(R, base)
    ig = s['mains']['irongully']; ca = s['mains']['caisson4']; pk = s['mains']['parkade6']
    ratio = (s['pooled'] / molo['pooled']) if molo and s['pooled'] and molo['pooled'] else None
    b6 = ' '.join(f"{k[:4]} {f(s['mains'][k][3] / molo['mains'][k][3], 2) if molo and s['mains'][k][3] and molo['mains'][k][3] else '-'}" for k in ('caisson4', 'irongully', 'parkade6'))
    print(f"{tag} | {s['n']} | {s['cl']}/{s['n']} ({f(24 * s['cl'] / s['n'], 1)}) | {s['pre']} | {ig[0]}/{ig[1]} ({ig[2]} runs) | {f(100 * ig[0] / ig[2] if ig[2] else None)}% | {ca[0]}/{ca[1]} med {f(ca[3])} | {pk[0]}/{pk[1]} med {f(pk[3])} | {f(s['pooled'])} ({f(ratio, 2)}) | {b6} | {f(s['s1'])} | {f(s['s4'])} | {f(s['wires'])}% | {f(s['sh'])}")
