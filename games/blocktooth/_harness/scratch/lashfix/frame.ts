const CFG = await import('../../../src/core/config.ts');
for (const H of [1.2,1.65,2.66,5,14,32,60]) {
  const D = CFG.cameraDistance(H), f = CFG.autoFrameFrac(H);
  console.log(`H=${H} D=${D.toFixed(2)} viewHeight(m at target)=${(H/f).toFixed(2)} (titan = ${(f*100).toFixed(1)}% of view height; 16:9 width ~ ${(H/f*16/9).toFixed(1)} m)`);
}
