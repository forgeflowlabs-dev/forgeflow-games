#!/bin/bash
# usage: sweep.sh <outdir> <meta> seeds...   — city fight length per titan x biome (probe_sim single runs)
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
O=$1; M=$2; shift 2; mkdir -p $O
jobs_run() { while [ $(jobs -rp | wc -l) -ge 4 ]; do sleep 1; done; }
for s in "$@"; do for t in molo voltkite hearthback briarwick; do for b in grideast whitestacks lockwater; do
  jobs_run; node _harness/probe_sim.ts --titan $t --biome $b --seed $s --meta $M --quiet > $O/${t}_${b}_$s.txt 2>&1 &
done; done; done; wait
python - "$O" <<'PY'
import re,sys,glob,os,statistics as st
O=sys.argv[1]; rows=[]
for f in sorted(glob.glob(os.path.join(O,'*_*_*.txt'))):
    t,b,s=os.path.basename(f)[:-4].split('_'); txt=open(f,encoding='utf-8').read()
    m=re.search(r'city lock \d+ spawn (\d+) kill (\d+)',txt); r=re.search(r'\] (clear|dead|timeout)',txt)
    rows.append((t,b,int(s),(int(m.group(2))-int(m.group(1))) if m else None, r.group(1) if r else '?'))
out=open(os.path.join(O,'fights.txt'),'w')
def p(x): print(x); out.write(x+'\n')
for t in ['molo','voltkite','hearthback','briarwick']:
    for b in ['grideast','whitestacks','lockwater']:
        v=[r[3] for r in rows if r[0]==t and r[1]==b and r[3] is not None]
        res=[r[4] for r in rows if r[0]==t and r[1]==b]
        p('%-10s %-12s fights %s median %s  results %s'%(t,b,sorted(v),st.median(v) if v else '-',''.join(x[0] for x in res)))
    v=[r[3] for r in rows if r[0]==t and r[3] is not None]; p('%-10s ALL median %s (n %d)'%(t,st.median(v) if v else '-',len(v)))
v=[r[3] for r in rows if r[3] is not None]; p('MATRIX median %s (n %d) deaths %d'%(st.median(v),len(v),sum(1 for r in rows if r[4]=='dead')))
PY
