// Ship-screen lane (2026-12-01): extra director modes for duel_rec.js, loaded with
// ship_strip.mjs --pre=ship_director.js and chosen with --modes=a,b,... (the duel_rec modes
// still work). Each presses the game's REAL keys, like duel_rec's own modes.
//   backoff   hold the measure; when his blow starts, walk straight back (S) for 0.5 s:
//             the AI takes back a blow whose man is leaving (cancel why 'abort')
//   stepback  wait at 2.2 m, guard down; time a quick-step BACK (Space + S) into the last
//             0.2 s of his wind-up (read from the swing event, moved by a swing_hold):
//             the giant's sweep is cleared only by this
//   stepside  the same, stepping to the side (the giant's leap; a thrust)
//   wait      stand still at 1.3 m with the guard DOWN: what he does to a waiting man
//   walkin    walk straight at him from 3 m without guarding (a polearm's levelled jab,
//             the net cast when a man steps in)
//   kickwait  stand at 1.2 m, kick him whenever he is not guarding (a kick on a waiting man)
(() => {
  const R = window.__DREC__, G = window.__FFG3D__;
  if (!R || !R.director || R.director.__ship) return "no director / already";
  const orig = R.director;
  const fire = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true }));
  const down = (c) => { if (!R.keys.has(c)) { R.keys.add(c); fire("keydown", c); } };
  const up = (c) => { if (R.keys.has(c)) { R.keys.delete(c); fire("keyup", c); } };
  const MINE = ["backoff", "stepback", "stepside", "wait", "walkin", "kickwait"];
  const dir = (m, p, ev) => {
    const MS = R.modes || [];
    const mode = MS.length ? MS[R.mode % MS.length] : null;
    if (!MINE.includes(mode)) return orig(m, p, ev);
    const C = m.combat;
    R.modeT += Math.max(0, C.time - (R.prevT == null ? C.time : R.prevT)); R.prevT = C.time;
    if (R.modeT > (R.modeLen || 5.0)) { R.mode++; R.modeT = 0; R.did = 0; R.sx = null; for (const c of [...R.keys]) up(c); R.plan.length = 0; R.log.push({ t: R.now, mode: MS[R.mode % MS.length] }); return; }
    const foes = C.hostilesTo(p.team);
    if (!foes.length) return;
    let f = foes[0], bd = 1e9;
    for (const x of foes) { const d = Math.hypot(x.x - p.x, x.z - p.z); if (d < bd) { bd = d; f = x; } }
    const yaw = G.combatCam.lookYaw, c = Math.cos(yaw), s = Math.sin(yaw);
    const wx = (f.x - p.x) / (bd || 1), wz = (f.z - p.z) / (bd || 1);
    // camera-relative keys toward (k=+1) / away from (k=-1) the foe, or to his left (side)
    const keysFor = (vx, vz) => {
      const mx = -(c * vx - s * vz) * (G.input.invertStrafe ? -1 : 1), mz = s * vx + c * vz;
      return { D: mx > 0.38, A: mx < -0.38, W: mz > 0.38, S: mz < -0.38 };
    };
    const set = (k) => { for (const [n, on] of Object.entries(k)) (on ? down : up)("Key" + n); };
    const none = { D: false, A: false, W: false, S: false };
    const sw = ev.find((e) => e.type === "swing" && e.id === f.id);
    const hold = ev.find((e) => e.type === "swing_hold" && e.id === f.id);
    const measure = (want) => { const push = bd > want + 0.25 ? 1 : bd < want - 0.35 ? -1 : 0; set(push ? keysFor(wx * push, wz * push) : none); };
    up("ShiftLeft");
    switch (mode) {
      case "backoff": {
        // his blow starts: a quick-step straight back at once, then keep walking back
        if (sw && p.phase === "idle" && p.stamina > 26) {
          R.backUntil = R.now + 0.6;
          set(keysFor(-wx, -wz)); fire("keydown", "Space"); R.keys.add("Space"); R.plan.push({ at: R.now + 0.06, up: "Space" });
        } else if (sw) R.backUntil = R.now + 0.6;
        if (R.backUntil && R.now < R.backUntil) set(keysFor(-wx, -wz)); else measure(1.8);
        break;
      }
      case "stepback": case "stepside": {
        if (sw) { const T = (Math.ceil(sw.windupT * 60 - 1e-6) + 1) / 60 - (sw.elapsed || 0); R.sx = { at: R.now + Math.max(0.02, T - 0.2), seq: f.swingSeq }; }
        if (hold && R.sx) R.sx.at += hold.extra || 0;
        if (R.sx && R.now >= R.sx.at && f.swingSeq === R.sx.seq) {
          const k = mode === "stepback" ? keysFor(-wx, -wz) : keysFor(-wz, wx);
          set(k); fire("keydown", "Space"); R.keys.add("Space"); R.plan.push({ at: R.now + 0.06, up: "Space" });
          R.sx = null; R.stepHold = R.now + 0.3; R.did = (R.did || 0) + 1;
        } else if (!(R.stepHold && R.now < R.stepHold)) measure(2.2);
        break;
      }
      case "wait": { measure(1.3); break; }
      case "walkin": {
        if (R.sx == null) R.sx = bd > 3.0 ? "in" : "out";
        if (R.sx === "out") { set(keysFor(-wx, -wz)); if (bd > 3.2) R.sx = "in"; }
        else { set(keysFor(wx, wz)); if (bd < 1.0) R.sx = "out"; }
        break;
      }
      case "kickwait": {
        measure(1.2);
        if (bd < 1.6 && p.phase === "idle" && p.stamina > 20 && !f.blocking && R.plan.length === 0 && R.modeT > 0.9 * ((R.did || 0) + 1)) {
          down("KeyE"); R.plan.push({ at: R.now + 1 / 60, up: "KeyE" }); R.did = (R.did || 0) + 1;
        }
        break;
      }
      default: break;
    }
  };
  dir.__ship = true;
  R.director = dir;
  return "ship director ready";
})();
