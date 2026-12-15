// summary: per run + medians. usage: node sum.cjs dir [dir2...]
const fs=require('fs');
const med=a=>{a=a.filter(x=>x!=null&&!Number.isNaN(x)).sort((x,y)=>x-y);return a.length?a[Math.floor((a.length-1)/2)]:NaN};
for(const d of process.argv.slice(2)){
 const rows=[];for(const f of fs.readdirSync(d).filter(x=>x.endsWith('.json')))rows.push(...JSON.parse(fs.readFileSync(d+'/'+f)));
 const at=rows.map(r=>r.atCity.fl*100), pr=rows.map(r=>r.atCity.pr*100);
 const rubm=[];for(let m=10;m<20;m++)rubm.push(Math.round(med(rows.map(r=>r.rub[m]??0))));
 // rubble in the 3 minutes before the city spawn
 const pre=rows.map(r=>{const m=Math.floor(r.cityT/60);return (r.rub[m-1]??0)+(r.rub[m-2]??0)+(r.rub[m-3]??0)});
 const clears=rows.filter(r=>r.result==='clear').length;
 console.log(`${d}: n=${rows.length} clears ${clears} | atCity floors med ${med(at).toFixed(0)}% min ${Math.min(...at).toFixed(0)} max ${Math.max(...at).toFixed(0)} props med ${med(pr).toFixed(0)}% | LV35 med ${med(rows.map(r=>r.lv35))} city ${med(rows.map(r=>r.cityT))} clear ${med(rows.map(r=>r.cityKill))} | rub/min med m10-19 ${rubm.join(' ')} | rub 3min pre-city med ${med(pre)} | rebuilt floors med ${med(rows.map(r=>r.rbAtCity.floors??0))}`);
}
