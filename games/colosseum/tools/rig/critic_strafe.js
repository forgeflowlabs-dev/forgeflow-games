// Critic lane: deterministic footwork probe inside the real game (paste via ev.mjs @file).
// Requires a live bout in FIGHT. Pauses the rAF sim, then drives the game's own
// match.update + bout.update at 1/60 s through __test.fight with a player command:
// circle-strafe left, then right, then back-step, then walk in, each with the body
// facing the opponent. After every step it samples the player's foot / toe bones.
// Returns per-frame rows; analysis happens offline (critic_strafe.py).
(async () => {
  const G = __FFG3D__, m = G.match, b = G.bout;
  if (!m || !b || m.state !== "fight") return { err: "no fight", state: m && m.state };
  window.__PAUSE__.pause();
  const pl = m.player;
  const pa = b.actors.get(pl.id).actor;
  const opp = m.combat.fighters.find((f) => f.id !== pl.id);
  const oa = b.actors.get(opp.id).actor;
  const V = new (G.camera.position.constructor)();
  const wp = (a, n) => { const bn = a.bones.get(n); bn.getWorldPosition(V); return [+V.x.toFixed(4), +V.y.toFixed(4), +V.z.toFixed(4)]; };
  const legs = (a) => { let n = null, w = 0; for (const s of a._slots.values()) if (s && s.wL > w) { w = s.wL; n = s.name; } return n; };
  const rows = [];
  const plan = [["strafeL", 240], ["strafeR", 240], ["back", 120], ["fwd", 120], ["strafeL", 180]];
  for (const [mode, n] of plan) {
    for (let i = 0; i < n; i++) {
      if (!pl.alive || m.state !== "fight") break;
      const dx = opp.x - pl.x, dz = opp.z - pl.z, d = Math.hypot(dx, dz) || 1;
      const ux = dx / d, uz = dz / d;
      let mx = 0, mz = 0;
      if (mode === "strafeL") { mx = -uz; mz = ux; } else if (mode === "strafeR") { mx = uz; mz = -ux; }
      else if (mode === "back") { mx = -ux; mz = -uz; } else { mx = ux; mz = uz; }
      // keep measure: drift in/out a little so the strafe stays engaged at ~2 m
      if (mode.startsWith("strafe")) { const k = (d - 2.0) * 0.5; mx += ux * k; mz += uz * k; const l = Math.hypot(mx, mz); mx /= l; mz /= l; }
      __FFG3D__.__test.fight(1, { moveX: mx, moveZ: mz, face: Math.atan2(dx, dz) });
      pa.root.updateMatrixWorld(true); oa.root.updateMatrixWorld(true);
      const row = { i: rows.length, mode, t: +m.time.toFixed(4), ph: pl.phase, x: +pl.x.toFixed(4), z: +pl.z.toFixed(4), sp: +(pl.speed || 0).toFixed(3),
        legs: legs(pa), ovr: pa._ovr ? pa._ovr.kind + ":" + pa._ovr.name : null, rate: pa._locoPlay ? +pa._locoPlay.toFixed(3) : null,
        lf: wp(pa, "mixamorigLeftFoot"), lt: wp(pa, "mixamorigLeftToeBase"), rf: wp(pa, "mixamorigRightFoot"), rt: wp(pa, "mixamorigRightToeBase"), hips: wp(pa, "mixamorigHips"),
        o: { ph: opp.phase, x: +opp.x.toFixed(4), z: +opp.z.toFixed(4), legs: legs(oa), ovr: oa._ovr ? oa._ovr.kind + ":" + oa._ovr.name : null, lf: wp(oa, "mixamorigLeftFoot"), lt: wp(oa, "mixamorigLeftToeBase"), rf: wp(oa, "mixamorigRightFoot"), rt: wp(oa, "mixamorigRightToeBase") } };
      rows.push(row);
    }
  }
  window.__CRIT_STRAFE__ = rows;
  return { n: rows.length, alive: pl.alive, state: m.state, slug: pa.slug, oslug: oa.slug };
})()
