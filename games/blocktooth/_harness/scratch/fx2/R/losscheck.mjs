// prints fairLossS per rank + escapeStartLossS for a titan walking into the rig at full speed (compare pivot_loss.txt)
const m = await import('../../../../src/ai/bosses/index.ts');
const cfg = await import('../../../../src/core/config.ts');
for (let r = 0; r <= 4; r++) {
  const w = { titan: { rank: r, heading: 0, vx: 0, vz: 0, dashT: 0, alive: true, x: 0, z: 0 } };
  console.log(`rank ${r}: fairLossS ${m.fairLossS(w).toFixed(3)}`);
}
