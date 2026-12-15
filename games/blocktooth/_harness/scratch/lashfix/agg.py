import json,glob,statistics as st,sys
def load(tag):
    rows=[]
    for f in sorted(glob.glob(f'out/bal_{tag}_*.json')): rows+=json.load(open(f))
    return rows
def summ(rows):
    n=len(rows); clears=sum(r['result']=='clear' for r in rows)
    deaths=[r for r in rows if r['result'] not in ('clear',)]
    d_s1=[r for r in rows if r['result']=='dead' and r['rank']==0] if any(r['result']=='dead' for r in rows) else []
    res={}
    for r in rows: res[r['result']]=res.get(r['result'],0)+1
    ttk=[]; mains={}
    for r in rows:
        for b in r.get('bosses',[]):
            if b['role']=='main' and b['killed']:
                ttk.append(b['endT']-b['fightT']); mains.setdefault(b['id'],[]).append(b['endT']-b['fightT'])
    t1=[r['tInRank'][0] for r in rows if r.get('tInRank')]
    hp1=[r['takenByRank'][0] for r in rows if r.get('takenByRank')]
    lv35=sum(r['level']>=35 for r in rows)
    return dict(n=n,clears=clears,results=res,deathsS1=len(d_s1),ttk_med=round(st.median(ttk),1) if ttk else None,ttk_n=len(ttk),
        mains={k:(len(v),round(st.median(v),1)) for k,v in mains.items()},
        sizeI_s_med=round(st.median(t1),1),sizeI_dmg_taken_med=round(st.median(hp1),1),lv35=lv35,
        kills_med=st.median([r['kills'] for r in rows]),hooks_med=st.median([r['hookCasts'] for r in rows]))
for t in ('base','after'):
    rows=load(t); print(t, json.dumps(summ(rows)))
    for b in ('grideast','whitestacks','lockwater'):
        R=[r for r in rows if r['biome']==b]; print('  ',b, len(R), 'clears', sum(r['result']=='clear' for r in R), 'S1 time med', round(st.median([r['tInRank'][0] for r in R]),1))
