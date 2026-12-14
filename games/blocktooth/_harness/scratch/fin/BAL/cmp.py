import json,sys
def load(f): return {(r['titan'],r['biome'],r['seed']):r for r in json.load(open(f,encoding='utf8'))}
A=load(sys.argv[1]);B=load(sys.argv[2])
print(list(next(iter(A.values())).keys()))
for k in sorted(A):
    a,b=A[k],B.get(k)
    if a['result']!=b['result'] or a['result']!='clear':
        print(k, 'A',a['result'],a['t'],'R',a['rank'],'LV',a['level'],'| B',b['result'],b['t'],'R',b['rank'],'LV',b['level'])
