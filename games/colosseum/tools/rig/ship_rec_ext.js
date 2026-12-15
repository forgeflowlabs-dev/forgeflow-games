// Ship-screen lane (2026-12-01): an extension of duel_rec.js, injected after it
// (ship_strip.mjs). Adds to each recorder row, per fighter:
//   fan   the ground fan of his blow in flight (vfx.teleState): state, fill
//         progress 0..1, unparryable, colour
//   pl    his cast actor's attack clip: e (the sim time it is driven at), T
//         (the damage elapsed it is planned to), ct (clip time), dmgT (the
//         clip's damage frame), plan kind, held {at, extra}
//   sw    the sim's own wind-up total for the blow (combat._windup) while WINDUP
// and makes the director's parry wait for a delayed blow (swing_hold moves the
// planned press by `extra`), like a player who reads the hold.
(() => {
  const G = window.__FFG3D__, R = window.__DREC__;
  if (!R || (R.onFrame && R.onFrame.__ship)) return "already";
  const orig = R.onFrame;
  R.onFrame = (steps) => {
    const m = G.match;
    if (m && m.combat && R.pp) {
      for (const e of R.ev) if (e.type === "swing_hold" && R.pp.seq != null) { const f = m.combat.get(e.id); if (f && f.swingSeq === R.pp.seq) R.pp.at += e.extra || 0; }
    }
    const n0 = R.rows.length;
    orig(steps);
    if (!m || !m.combat || R.rows.length === n0) return;
    const row = R.rows[R.rows.length - 1];
    const vfx = G.bout && G.bout.deps && G.bout.deps.vfx;
    for (const fr of row.f) {
      const f = m.combat.get(fr.id);
      if (!f) continue;
      if (vfx && vfx.teleState) { const t = vfx.teleState(fr.id); if (t) fr.fan = t; }
      if (f.phase === "windup") fr.sw = +m.combat._windup(f).toFixed(4);
      const rec = G.bout && G.bout.actors.get(fr.id), a = rec && rec.actor;
      const o = a && a._ovr;
      if (o && o.kind === "attack" && o.plan) fr.pl = { e: +o.e.toFixed(4), T: +o.T.toFixed(4), ct: +o.slot.U.time.toFixed(4), dmgT: o.dmgT, k: o.plan.kind, held: o.plan.held ? { at: o.plan.held.at, ex: o.plan.held.extra } : null, mv: o.move, nm: o.name, struck: !!o.struck, rb: o.rebound > 0 };
    }
  };
  R.onFrame.__ship = true;
  return "ship ext ready";
})();
