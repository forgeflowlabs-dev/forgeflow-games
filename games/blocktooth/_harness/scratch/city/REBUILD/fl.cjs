const fs=require('fs');const d=process.argv[2];
for(const f of fs.readdirSync(d).filter(x=>x.endsWith('.json'))){for(const r of JSON.parse(fs.readFileSync(d+'/'+f))){console.log(r.titan.slice(0,4),r.biome.slice(0,5),r.seed,'|',r.flMin.map(x=>Math.round(x*100)).join(' '))}}
