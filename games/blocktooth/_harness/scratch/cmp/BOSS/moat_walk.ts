// SCRATCH (CFIX): SPACE-DENIAL dry moat vs a walk-out with a late release. Kinematics = titansim's (accel maxSp /
// ACCEL_REACH_S[rank], decel x DECEL_MUL, dt 1/30), radii = bosses/index.ts denialRadii on a real world. The titan starts at
// a point inside the tell circle, walks straight out, keeps holding for `lag` s after its body clears the circle, releases,
// and brakes to a stop. Ring hit = the stopped body overlaps [r0, r1]. Old = moatWalkS 0 (the 0.6 H moat), new = 0.5.
const WM = await import('../../../../src/core/world.ts');
const B = await import('../../../../src/ai/bosses/index.ts');
const TS = await import('../../../../src/titans/titansim.ts');
const DT = 1 / 30;
const cases: [string, number, number, number][] = [   // label, titan H, rank, circle r in H (PAINT BUCKETS 0.45, CALL-IN 0.5)
  ['STENCIL-1 buckets H5', 5, 1, 0.45], ['STENCIL-1 buckets H3.13', 3.13, 0, 0.45], ['SWITCHBOARD-5 call-in H32', 32, 3, 0.5], ['H14', 14, 2, 0.45]];
const titans: [string, number][] = [['molo', 0.95], ['voltkite', 1.15], ['hearthback', 0.85], ['briarwick', 1.0]];
const lags = [0, 0.1, 0.2, 0.3, 0.35, 0.4, 0.5];
for (const [label, H, rank, rH] of cases) {
  for (const walkS of [0, 0.5]) {
    B.DENIAL.moatWalkS = walkS;
    const row: string[] = [];
    for (const [titan, ms] of titans) {
      const w = WM.createWorld({ titan: titan as never, biome: 'grideast', seed: 3 });
      const T = w.titan; T.height = H; T.radius = 0.42 * H; T.rank = rank as never; T.stats.moveSpeed = ms;
      const b = { role: 'gate', data: { H, Hrank: rank } } as never;
      const r = rH * H, R = T.radius;
      const { r0, r1 } = { ...B.denialRadii(w, b, r) };
      const maxSp = TS.titanMaxSpeed(w), accel = maxSp / TS.ACCEL_REACH_S[rank], decel = accel * TS.DECEL_MUL;
      const hitBy: number[] = [];
      for (const lag of lags) {
        let hits = 0, n = 0;
        for (let k = 0; k < 20; k++) {           // start 0 .. (r + R) from the centre (the body overlaps the circle)
          let d = (k / 20) * (r + R), v = 0, held = 0, cleared = false;
          for (let i = 0; i < 600; i++) {
            if (!cleared && d >= r + R) cleared = true;
            const hold = !cleared || held < lag;
            if (cleared) held += DT;
            const tgt = hold ? maxSp : 0;
            const rate = tgt < v - 1e-6 ? decel : accel;
            v = Math.abs(tgt - v) <= rate * DT ? tgt : v + Math.sign(tgt - v) * rate * DT;
            d += v * DT;
            if (!hold && v <= 0) break;
          }
          n++; if (d + R > r0 && d - R < r1) hits++;
        }
        hitBy.push(hits / n);
      }
      row.push(`${titan} walk ${maxSp.toFixed(1)} m/s moat ${((r0 - r - 2 * R) / H).toFixed(2)} H [r0 ${r0.toFixed(1)} r1 ${r1.toFixed(1)}] hit% by lag ${lags.map((l, i) => `${l}:${Math.round(100 * hitBy[i])}`).join(' ')}`);
    }
    console.log(`${label} ${walkS ? 'NEW' : 'OLD'}\n  ` + row.join('\n  '));
  }
}
B.DENIAL.moatWalkS = 0.5;
export {};
