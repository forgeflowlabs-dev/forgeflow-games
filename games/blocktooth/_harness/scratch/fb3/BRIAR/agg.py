import json,glob,sys,statistics as st,re,os
d=sys.argv[1]
rows=[];acc=None
for f in sorted(glob.glob(os.path.join(d,'*.json'))):
    if f.endswith('.casts.json'): continue
    j=json.load(open(f,encoding='utf-8'))
    rr=j['rows'] if isinstance(j,dict) and 'rows' in j else j
    rows+=rr
cl={}
for r in rows:
    k=(r['set'],r['titan']); c=cl.setdefault(k,[0,0,0,[]])
    c[0]+=1; c[1]+= r['result'] in ('win','clear','won'); c[2]+= r['result'] in ('dead','died','lose','lost')
    for b in r.get('bosses',[]) or []:
        if b.get('role') in ('city','main') and b.get('killed') and b.get('fightT') is not None: c[3].append(b['endT']-b['fightT'])
for k,c in sorted(cl.items()): print(k, f"runs {c[0]} clears {c[1]} deaths {c[2]} cityTTK med {st.median(c[3]) if c[3] else 'n/a'}")
print('results:', sorted(set(r['result'] for r in rows)))
P={}
for f in sorted(glob.glob(os.path.join(d,'*.casts.json'))):
    j=json.load(open(f,encoding='utf-8'))
    for t,a in j.items():
        A=P.setdefault(t,{'n':0,'foeCasts':0,'foeHits':0,'dA':[],'moving':0,'within60':0,'hw60':0,'nbMoving':0,'nbWithin':0,'pairs':{},'kinds':{},'kw':{}})
        for k in ['n','foeCasts','foeHits','moving','within60','hw60','nbMoving','nbWithin']: A[k]+=a.get(k,0)
        A['dA']+=a['dA']
        for k,v in a.get('pairs',{}).items(): A['pairs'].setdefault(k,[]).extend(v)
        for k,v in a.get('kinds',{}).items(): A['kinds'][k]=A['kinds'].get(k,0)+v
        for k,v in a.get('kw',{}).items(): A['kw'][k]=A['kw'].get(k,0)+v
for t,A in P.items():
    bw=A['kw'].get('boss',0); bn=A['kinds'].get('boss',0)
    print(f"{t}: casts {A['n']} foeHits/foeCast {A['foeHits']/max(1,A['foeCasts']):.2f} | median dA {st.median(A['dA']):.1f} (n {len(A['dA'])}) | within60 move {100*A['within60']/max(1,A['moving']):.1f}% | non-boss {100*A['nbWithin']/max(1,A['nbMoving']):.1f}% | boss casts {bn} within60 {100*bw/max(1,bn):.0f}% | within60 heading {100*A['hw60']/max(1,A['n']):.1f}% | pairs "+' '.join(f"{k}:{st.median(v):.1f}/{len(v)}" for k,v in sorted(A['pairs'].items())))
    print('   within60 by kind: '+' '.join(f"{k}:{100*A['kw'].get(k,0)/max(1,v):.0f}%/{v}" for k,v in sorted(A['kinds'].items())))
