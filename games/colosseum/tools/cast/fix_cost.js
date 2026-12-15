// Fix lane page probe (node tools/rig/_fx_ev.mjs --port=9888 tools/cast/fix_cost.js after ingame_page.js is loaded):
// CPU time of CastActor.update per fighter per tick on the in-game bench, in three situations.
(async () => {
  const B = __CASTBENCH__;
  const out = {};
  for (const [a, b] of [["murmillo", "thraex"], ["retiarius", "secutor"], ["hoplomachus", "dimachaerus"]]) {
    await B.duel(a, b, { dist: 1.6 });
    const acts = [B.cur.ra.actor, B.cur.rb.actor];
    let ms = 0, n = 0;
    for (const x of acts) { const u = x.update.bind(x); x.update = (dt, g) => { const t0 = performance.now(); u(dt, g); ms += performance.now() - t0; n++; }; }
    const run = (ticks, ca, cb) => { ms = 0; n = 0; B.step(ticks, ca, cb); return +(ms / n).toFixed(4); };
    const r = {};
    r.guard = run(300, { face: 0 }, { face: Math.PI });
    r.circling = run(600, (i) => ({ face: 0, moveX: Math.cos(i / 40), moveZ: Math.sin(i / 40) * 0.4 }), (i) => ({ face: Math.PI, moveX: -Math.cos(i / 55), moveZ: 0.2 }));
    r.exchange = run(600, (i) => ({ face: 0, attack: i % 70 === 0, attackDir: ["right", "left", "high", "thrust"][(i / 70 | 0) % 4], block: i % 140 > 90 }), (i) => ({ face: Math.PI, attack: i % 90 === 45, attackDir: "right", block: i % 90 < 30 }));
    out[a + "+" + b] = r;
  }
  B.end();
  return out;
})()
