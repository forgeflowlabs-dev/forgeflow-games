// v71 view lane: a "walk in and mash" player (the critic's live pattern that held 1.05 m): W held toward the foe
// whenever he is beyond 0.9 m, a light cut (J) every 0.35 s of sim time, a heavy (K) every 7th. Real keys, sim clock.
(() => {
  const R = window.__DREC__; if (!R) return "no DREC";
  const fire = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true }));
  const down = (c) => { if (!R.keys.has(c)) { R.keys.add(c); fire("keydown", c); } };
  const up = (c) => { if (R.keys.has(c)) { R.keys.delete(c); fire("keyup", c); } };
  R.pr = { next: 0, n: 0 };
  R.director = (m, p) => {
    const C = m.combat, foes = C.hostilesTo(p.team); if (!foes.length) { R.releaseAll(); return; }
    let f = foes[0], bd = 1e9; for (const x of foes) { const d = Math.hypot(x.x - p.x, x.z - p.z); if (d < bd) { bd = d; f = x; } }
    if (!window.__V71_STILL__) { if (bd > 0.9) down("KeyW"); else up("KeyW"); }
    if (C.time >= R.pr.next && bd < 2.2) {
      R.pr.n++; const k = R.pr.n % 7 === 0 ? "KeyK" : "KeyJ";
      down(k); R.plan.push({ at: C.time + 1 / 30, up: k }); R.pr.next = C.time + 0.35;
    }
  };
  return 1;
})();
