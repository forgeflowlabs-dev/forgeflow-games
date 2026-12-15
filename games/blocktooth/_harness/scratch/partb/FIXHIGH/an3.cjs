const fs=require('fs');
for(const f of process.argv.slice(2)){
 const j=JSON.parse(fs.readFileSync(f,'utf8')); const M=j.matches.filter(m=>!m.error&&m.snap420);
 let leadWas4=0, leadTop=0, leadTop3=0, wonAnyTop=0, n=0; const gain=[], gainO=[];
 let lv4rank=[0,0,0,0];
 for(const m of M){
  const l=m.leader420; n++;
  const lv4=m.snap240.lv, lv7=m.snap420.lv;
  const r4=[...lv4].map((v,i)=>[v,i]).sort((a,b)=>b[0]-a[0]).findIndex(x=>x[1]===l); lv4rank[r4]++;
  const tops=m.tenders.map(t=>t.top);
  if(tops.includes(l)) leadTop++;
  if(tops.filter(x=>x===l).length>=2) leadTop3++;
  gain.push(lv7[l]-lv4[l]); for(let s=0;s<4;s++) if(s!==l) gainO.push(lv7[s]-lv4[s]);
 }
 const med=a=>{a=[...a].sort((x,y)=>x-y);return a[Math.floor(a.length/2)]};
 console.log(f.split(/[\/]/).pop(),'n',n,'| 7:00 leader was rank (at 4:00) 0/1/2/3:',lv4rank.join('/'),'| leader topBid>=1 tender',leadTop,' >=2',leadTop3,'| LV gain 4->7 leader med',med(gain),' others med',med(gainO));
}
