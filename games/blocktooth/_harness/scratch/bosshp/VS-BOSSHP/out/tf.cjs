// tender fight table: node tf.cjs file.json [...]
const fs=require('fs');
const med=a=>{a=[...a].sort((x,y)=>x-y);return a.length?(a.length%2?a[a.length>>1]:(a[a.length/2-1]+a[a.length/2])/2):NaN};
const q=(a,p)=>{a=[...a].sort((x,y)=>x-y);return a.length?a[Math.min(a.length-1,Math.floor(p*a.length))]:NaN};
const f0=x=>Number.isFinite(x)?x.toFixed(0):'-';
for(const f of process.argv.slice(2)){
 const j=JSON.parse(fs.readFileSync(f,'utf8'));
 const M=j.matches.filter(m=>!m.error);
 console.log('==',f,'matches',M.length);
 const gates=['stencil1','cordon2','switchboard5'];
 const all=[];
 for(const g of gates){
  const rows=[];let withdrawn=0,never=0,pastFinal=0;
  for(const m of M){const t=m.tenders.find(x=>x.gate===g);
   if(!t||t.spawnS==null){never++;continue;}
   if(t.paidS==null){never++;continue;}
   const att=(t.shares||[]).filter(s=>s>=0.1).length;
   const tot=(t.shares||[]).reduce((a,b)=>a+b,0);
   if(tot===0){withdrawn++;continue;}
   rows.push({len:t.paidS-t.spawnS,att,spawn:t.spawnS,paid:t.paidS,marker:t.markerS,late:t.markerS!=null?t.spawnS-(t.markerS+15):0});
   if(t.paidS>420)pastFinal++;
  }
  const L=rows.map(r=>r.len);
  console.log(g.padEnd(13),'n',rows.length,'never/unpaid',never,'withdrawn',withdrawn,'| len med',f0(med(L)),'p10',f0(q(L,.1)),'p90',f0(q(L,.9)),'max',f0(Math.max(...L)),'| spawn med',f0(med(rows.map(r=>r.spawn))),'paid med',f0(med(rows.map(r=>r.paid))),'paid>420',pastFinal);
  for(const a of [1,2,3,4]){const r=rows.filter(x=>x.att===a).map(x=>x.len);if(r.length)console.log('   attackers',a,'n',r.length,'med',f0(med(r)),'min',f0(Math.min(...r)),'max',f0(Math.max(...r)));}
  all.push(...rows);
 }
 const A=all.filter(r=>r.att>=3).map(r=>r.len);
 console.log('ALL 3-4 attackers n',A.length,'med',f0(med(A)),'| 1 attacker n',all.filter(r=>r.att===1).length,'med',f0(med(all.filter(r=>r.att===1).map(r=>r.len))),'max',f0(Math.max(...all.filter(r=>r.att===1).map(r=>r.len))));
 const t3=M.filter(m=>{const t=m.tenders.find(x=>x.gate==='switchboard5');return t&&t.paidS!=null&&t.paidS<=420}).length;
 console.log('tender3 paid before 7:00:',t3+'/'+M.length, '| end med',f0(med(M.map(m=>m.endS))));
}
