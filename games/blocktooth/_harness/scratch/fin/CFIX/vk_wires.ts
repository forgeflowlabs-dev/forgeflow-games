// SCRATCH (CFIX): VOLT-KITE no-dash RECAST yield. Real world (createWorld); the titan WALKS at the nearest foe until it is
// within 2.5 H (never dashes; the critic's P5 walker), HP topped up each tick (test only); RECAST every 2.0 s after 15 s. Reports wires blown per RECAST for groundLife 0.5 / 1.0.
const WM = await import('../../../../src/core/world.ts');
const V = await import('../../../../src/titans/kits/voltkite.ts');
const CAD = Number(process.env.CAD ?? 60), GE = Number(process.env.GE ?? 2);
V.VOLT.groundEvery = GE;
for (const gl of [0.5, 1.0]) {
  V.VOLT.groundLife = gl;
  const per: number[] = []; let arcs = 0;
  for (const biome of ['grideast', 'whitestacks', 'lockwater'] as const) for (const seed of [1, 2, 3]) {
    const w = WM.createWorld({ titan: 'voltkite', biome, seed });
    const T = w.titan;
    const idle = { ...WM.NO_INPUT };
    for (let i = 0; i < 30 * 90; i++) {
      const press = i > 30 * 15 && i % CAD === 0;
      let mx = 0, mz = 0, bd = Infinity;
      for (const e of w.enemies) { if (!e.alive) continue; const d = Math.hypot(e.x - T.x, e.z - T.z); if (d < bd) { bd = d; mx = e.x - T.x; mz = e.z - T.z; } }
      if (bd > 2.5 * T.height && bd < Infinity) { mx /= bd; mz /= bd; } else { mx = 0; mz = 0; }
      WM.stepWorld(w, { ...idle, mx, mz, ability: press, abilityHeld: press });
      T.hp = T.maxHp;
      for (const e of w.events) {
        if (e.type === 'wireDetonate' && press) per.push(e.pts.length / 4);
        if (e.type === 'arc') arcs++;
      }
      if (press && !w.events.some((e) => e.type === 'wireDetonate')) per.push(0);
    }
  }
  const n = per.length, mean = per.reduce((a, b) => a + b, 0) / Math.max(1, n);
  const hist: Record<number, number> = {}; for (const x of per) hist[x] = (hist[x] ?? 0) + 1;
  console.log(`every ${GE} cad ${(CAD / 30).toFixed(1)} s groundLife ${gl} (wire life ${4 * gl} s): RECASTs ${n} · wires blown mean ${mean.toFixed(2)} · histogram ${JSON.stringify(hist)} · arcs ${arcs}`);
}
export {};
