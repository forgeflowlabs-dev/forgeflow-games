const fs=require('fs');
for(const f of process.argv.slice(2)){
const j=JSON.parse(fs.readFileSync(f,'utf8'));
const M=j.matches.filter(m=>!m.error&&m.snap420);
const med=a=>{a=[...a].sort((x,y)=>x-y);return a.length?a[Math.floor(a.length/2)]:NaN};
const win=[0,0,0,0],lead=[0,0,0,0],kill=[0,0,0,0],evd=[0,0,0,0],lv4=[[],[],[],[]],lv7=[[],[],[],[]],elim1=[],ends=[];
let leadWins=0;
for(const m of M){
 if(m.winner>=0)win[m.winner]++;
 const l=m.leader420; if(l>=0){lead[l]++; if(m.winner===l)leadWins++;}
 for(const e of m.evictions){kill[e.killer]=(kill[e.killer]||0)+1;evd[e.victim]++;}
 for(let s=0;s<4;s++){lv4[s].push(m.snap240.lv[s]);lv7[s].push(m.snap420.lv[s]);}
 if(m.eliminations&&m.eliminations[0])elim1.push(m.eliminations[0].t-425);
 ends.push(m.endS);
}
const f0=x=>x.toFixed(0);
const all7=M.flatMap(m=>m.snap420.lv), all4=M.flatMap(m=>m.snap240.lv);
console.log(f, 'n',M.length,'| end med',f0(med(ends)),'min',f0(Math.min(...ends)),'max',f0(Math.max(...ends)),'| LV4 med',med(all4),'LV7 med',med(all7),'| leaderWins',leadWins+'/'+M.length,'| floors420 med',f0(med(M.map(m=>m.floors420))),'min',f0(Math.min(...M.map(m=>m.floors420))));
console.log('  wins by slot',win.join('/'),' leader by slot',lead.join('/'),' evictions dealt',kill.join('/'),' suffered',evd.join('/'));
console.log('  LV4 med by slot',lv4.map(med).join('/'),' LV7 med by slot',lv7.map(med).join('/'),' first elim after 7:05 med',f0(med(elim1)));
}
