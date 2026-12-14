const fs=require('fs');
const f0=x=>x.toFixed(0), med=a=>{a=[...a].sort((x,y)=>x-y);return a.length?a[Math.floor(a.length/2)]:NaN};
const clk=s=>s==null?'  -  ':Math.floor(s/60)+':'+String(Math.round(s%60)).padStart(2,'0');
const verbose=process.argv.includes('-v');
for(const f of process.argv.slice(2).filter(x=>!x.startsWith('-'))){
 const j=JSON.parse(fs.readFileSync(f,'utf8'));
 const M=j.matches.filter(m=>!m.error&&m.snap420);
 const errs=j.matches.filter(m=>m.error).length;
 const ends=M.map(m=>m.endS??660);
 let lw=0, ge540=0, step3=0, step1=0, last=0, leadKO=0, leadKOtot=0, hum=[0,0,0,0], firstElim=[];
 for(const m of M){
  const e=m.endS??660;
  if(e>=540)ge540++;
  const ms=Math.max(-1,...m.ringSteps.map(r=>r.step));
  if(ms>=1)step1++; if(ms>=3)step3++; if((m.phaseAt||{}).last!=null)last++;
  if(m.winner===m.leader420)lw++;
  const ld=m.leader420; const kos=m.evictions.filter(x=>x.victim===ld&&x.t>=240).length; leadKO+= kos>0?1:0; leadKOtot+=kos;
  if(m.placements)hum[m.placements[0]-1]++;
  if(m.eliminations[0])firstElim.push(m.eliminations[0].t);
  if(verbose){
   const lv=m.snap420.lv.join('/');
   console.log(`${m.cfg.seed}/${m.cfg.biome.slice(0,6)} end ${clk(e)} win ${m.winner} lead ${m.leader420}${m.winner===m.leader420?'*':' '} lv7 ${lv} elim ${m.eliminations.map(x=>clk(x.t)+'(s'+x.victim+'<'+x.killer+')').join(' ')} maxRing ${ms} leaderKOd ${kos} placeSeat0 ${m.placements?m.placements[0]:'-'}`);
  }
 }
 const lv7=M.flatMap(m=>m.snap420.lv), lv4=M.flatMap(m=>m.snap240.lv);
 console.log(f.split(/[\/]/).pop(),'n',M.length,'err',errs,'| end med',clk(med(ends)),'min',clk(Math.min(...ends)),'| end>=9:00',ge540+'/'+M.length,' ring>=1',step1,' ring3',step3,' LASTCALL',last,'| leaderWins',lw+'/'+M.length,' leaderKOd(after 4:00) in',leadKO,'matches (',leadKOtot,'KOs)','| LV4',med(lv4),'LV7',med(lv7),'| first elim med',clk(med(firstElim)),'| seat0 places 1/2/3/4',hum.join('/'));
}
