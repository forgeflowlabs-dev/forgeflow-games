const B = await import('/home/user/forgeflow-games/games/genesis/src/render/bench.ts');
const cam = (o) => '&bcam=' + encodeURIComponent(JSON.stringify(o));
const L = {
 town: '?bench=custom&breps=2&bv=town~|noshadow~shadows:0|nofartrees~fartrees:0|nolife~hide:life|noao~gtao:0|high~quality:high|medium~quality:medium|latecity~scenario:twoworlds-late|late100~scenario:twoworlds-late;speed:100|late1000~scenario:twoworlds-late;speed:1000' + cam({ mode: 'orbit', planet: 0, target: { kind: 'settlement', id: 1 }, dist: 160, tilt: 60, hour: 10, blend: 0 }),
 forest: '?bench=custom&breps=2&scenario=lookdev&source=lookdev&seed=20260&bv=forest~|noshadow~shadows:0|nofartrees~fartrees:0|noveg~hide:veg,cover;shadows:0|noao~gtao:0|nomsaa~msaa:0|high~quality:high|half~rscale:0.5' + cam({ mode: 'orbit', poi: 'forest', dist: 160, tilt: 60, hour: 9.5, blend: 0 }),
};
for (const k in L) { const r = B.parseBench(L[k]); console.log(k, r.errors, r.variants.length, 'variants x', r.opts.reps, '\n' + 'https://forgeflow-games-cdn.isimcha85.workers.dev/genesis-next/index.html' + L[k]); }
