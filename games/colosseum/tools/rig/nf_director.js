// New-fight lane (2026-12-01): more director modes for duel_rec.js (load AFTER ship_director.js;
// choose with --modes=a,b,...). Every mode presses the game's REAL keys, like duel_rec's own.
//   waitparry  stand at 1.3 m, guard DOWN, never attack; press the guard (a tap) to parry every blow
//              he throws, timed so it lands ~0.05 s after the press (inside the 0.10 s window).
//              After his kick lands, the same timed press on his follow-up cut must be a BLOCK.
//   rollL / rollR / rollB / rollF   hold the measure (2.0 m); every 1.6 s roll (Space + a direction
//              key, camera-relative: his left / right / straight back / straight in)
//   rollread   hold 2.2 m; roll BACK on the read (0.20 s before the impact) of every blow he throws
//   rollreadside  the same, rolling to the side
(() => {
  const R = window.__DREC__, G = window.__FFG3D__;
  if (!R || !R.director || R.director.__nf) return "no director / already";
  const orig = R.director;
  const fire = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true }));
  const down = (c) => { if (!R.keys.has(c)) { R.keys.add(c); fire("keydown", c); } };
  const up = (c) => { if (R.keys.has(c)) { R.keys.delete(c); fire("keyup", c); } };
  const MINE = ["duel", "tutor", "tutorhurt", "waitparry", "rollL", "rollR", "rollB", "rollF", "rollread", "rollreadside", "idle"];
  R.nf = R.nf || { presses: [] };
  const dir = (m, p, ev) => {
    const MS = R.modes || [];
    const mode = MS.length ? MS[R.mode % MS.length] : null;
    if (!MINE.includes(mode)) return orig(m, p, ev);
    const C = m.combat;
    // (a new bout: nothing timed on the last bout's clock carries over)
    if (R.nfMatch !== m) { R.nfMatch = m; R.rollHold = 0; R.sx = null; R.ripAt = 0; R.kickCut = false; R.walkIn = undefined; R.prevT = null; R.did = 0; R.hurtLog = 0; R.nf.tut = null; }
    R.modeT += Math.max(0, C.time - (R.prevT == null ? C.time : R.prevT)); R.prevT = C.time;
    if (R.modeT > (R.modeLen || 5.0)) { R.mode++; R.modeT = 0; R.did = 0; R.sx = null; for (const c of [...R.keys]) up(c); R.plan.length = 0; R.log.push({ t: R.now, mode: MS[R.mode % MS.length] }); return; }
    const foes = C.hostilesTo(p.team);
    if (!foes.length) return;
    let f = foes[0], bd = 1e9;
    for (const x of foes) { const d = Math.hypot(x.x - p.x, x.z - p.z); if (d < bd) { bd = d; f = x; } }
    const yaw = G.combatCam.lookYaw, c = Math.cos(yaw), s = Math.sin(yaw);
    const wx = (f.x - p.x) / (bd || 1), wz = (f.z - p.z) / (bd || 1);
    const keysFor = (vx, vz) => {
      const mx = -(c * vx - s * vz) * (G.input.invertStrafe ? -1 : 1), mz = s * vx + c * vz;
      return { D: mx > 0.38, A: mx < -0.38, W: mz > 0.38, S: mz < -0.38 };
    };
    const set = (k) => { for (const [n, on] of Object.entries(k)) (on ? down : up)("Key" + n); };
    const none = { D: false, A: false, W: false, S: false };
    const measure = (want) => { const push = bd > want + 0.25 ? 1 : bd < want - 0.35 ? -1 : 0; set(push ? keysFor(wx * push, wz * push) : none); };
    const sw = ev.find((e) => e.type === "swing" && e.id === f.id);
    const hold = ev.find((e) => e.type === "swing_hold" && e.id === f.id);
    const impactIn = (e) => (Math.ceil(e.windupT * 60 - 1e-6) + 1) / 60 - (e.elapsed || 0);
    const roll = (vx, vz) => { set(keysFor(vx, vz)); fire("keydown", "Space"); R.keys.add("Space"); R.plan.push({ at: R.now + 0.06, up: "Space" }); R.rollHold = R.now + 0.12; R.did = (R.did || 0) + 1; R.nf.presses.push({ t: R.now, roll: mode }); };
    switch (mode) {
      case "idle": { set(none); up("ShiftLeft"); break; }
      case "duel": {
        // A COMPETENT PLAYER (for the duel film): holds the measure; parries his cuts on the read and
        // ripostes; rolls aside from his kicks and heavies on the read; cuts (two in a chain) into his
        // recovery; kicks a raised guard open and cuts at once.
        const unp = sw && (sw.unparryable || sw.move === "kick" || sw.move === "heavy" || sw.move === "thrust");
        if (sw) R.sx = { at: R.now + Math.max(0, impactIn(sw) - 0.09), roll: R.now + Math.max(0, impactIn(sw) - 0.22), seq: f.swingSeq, unp };
        if (hold && R.sx) { R.sx.at += hold.extra || 0; R.sx.roll += hold.extra || 0; }
        if (ev.some((e) => e.type === "parry" && e.target === p.id)) R.ripAt = R.now + 0.08;
        if (R.ripAt && R.now >= R.ripAt) { down("KeyJ"); R.plan.push({ at: R.now + 0.05, up: "KeyJ" }); R.ripAt = 0; break; }
        if (R.rollHold && R.now < R.rollHold) break;
        if (R.sx && f.swingSeq === R.sx.seq) {
          if (R.sx.unp && R.now >= R.sx.roll) { if (p.phase === "idle" && p.stamina > 22) roll(-wz, wx); R.sx = null; break; }
          if (!R.sx.unp && R.now >= R.sx.at) { up("ShiftLeft"); down("ShiftLeft"); R.plan.push({ at: R.now + 0.10, up: "ShiftLeft" }); R.sx = null; break; }
          measure(1.7); break;
        }
        measure(1.55);
        const idle = p.phase === "idle" && !R.plan.length;
        if (f.blocking && idle && bd < 1.6 && p.stamina > 25 && R.now - (R.kickT || -9) > 3) { down("KeyE"); R.plan.push({ at: R.now + 0.05, up: "KeyE" }); R.kickT = R.now; R.kickCut = true; break; }
        if (R.kickCut && p.phase === "recover" && p.phaseT > 0.15 && !R.plan.length) { down("KeyJ"); R.plan.push({ at: R.now + 0.05, up: "KeyJ" }); R.kickCut = false; break; }
        if (idle && bd < 1.9 && p.stamina > 35 && (f.phase === "recover" || f.phase === "stagger" || (f.phase === "idle" && !f.blocking && R.now - (R.cutT || -9) > 1.6))) { down("KeyJ"); R.plan.push({ at: R.now + 0.05, up: "KeyJ" }); R.cutT = R.now; R.chainN = 1; break; }
        if (p.phase === "recover" && R.chainN === 1 && p.phaseT > 0.28 && p.phaseT < 0.5 && !R.plan.length) { down("KeyJ"); R.plan.push({ at: R.now + 0.05, up: "KeyJ" }); R.chainN = 2; }
        break;
      }
      case "tutorhurt": case "tutor": {
        // (tutorhurt, STAGED and logged: the student is held at 38 hp, under the tutor's 45 % mercy line,
        // from the guard lesson on: does the tutor keep offering (pulled) blows to a hurt student?)
        if (mode === "tutorhurt" && R.now > 7 && p.hp > 38) { p.hp = 38; if (!R.hurtLog) { R.hurtLog = 1; R.log.push({ t: R.now, staged: "player hp held at 38 (of 105)" }); } }
        // A STUDENT: reads the tutorial's prompt line and does what it says, with real keys,
        // timed off what he sees (the tutor's blow and its fan), as a person who listens would.
        const P = ((G.hud && G.hud._promptText) || "").toUpperCase();
        const T = R.nf.tut = R.nf.tut || { prompt: null, since: 0, log: [] };
        if (P !== T.prompt) { T.log.push({ t: +R.now.toFixed(2), prompt: P, php: +p.hp.toFixed(1), fhp: +f.hp.toFixed(1) }); T.prompt = P; T.since = R.now; R.did = 0; R.sx = null; for (const k of ["ShiftLeft"]) up(k); }
        const idle = p.phase === "idle";
        // (the press reaches the sim on the next frame's first tick: aim it 0.09 s before the impact so it
        // lands inside the 0.10 s parry window whatever the frame step)
        if (sw) R.sx = { at: R.now + Math.max(0, impactIn(sw) - 0.09), seq: f.swingSeq, move: sw.move, roll: R.now + Math.max(0, impactIn(sw) - 0.22) };
        if (hold && R.sx) { R.sx.at += hold.extra || 0; R.sx.roll += hold.extra || 0; }
        if (P.includes("WALK")) {
          // out to 3 m, then in to 1.8 m, and again
          if (R.walkIn === undefined) R.walkIn = false;
          if (!R.walkIn) { set(keysFor(-wx, -wz)); if (bd > 3.0) R.walkIn = true; } else { set(keysFor(wx, wz)); if (bd < 1.8) R.walkIn = false; }
          break;
        }
        if (P.includes("CHAIN") || P.includes("AGAIN")) {
          measure(1.5);
          if (bd < 2.0 && idle && !R.plan.length && p.stamina > 25) { down("KeyJ"); R.plan.push({ at: R.now + 0.06, up: "KeyJ" }); R.chainN = 1; }
          else if (p.phase === "recover" && R.chainN && R.chainN < 3 && p.phaseT > 0.28 && p.phaseT < 0.5 && !R.plan.length) { down("KeyJ"); R.plan.push({ at: R.now + 0.06, up: "KeyJ" }); R.chainN++; }
          break;
        }
        if (P.includes("A CUT")) { measure(1.5); if (bd < 2.0 && idle && !R.plan.length && p.stamina > 20) { down("KeyJ"); R.plan.push({ at: R.now + 0.06, up: "KeyJ" }); } break; }
        if (P.includes("HOLD SHIFT") || P.includes("HOLD GUARD")) { measure(1.7); down("ShiftLeft"); break; }
        if (P.includes("PARRY")) {
          measure(1.7);
          if (R.sx && R.now >= R.sx.at && f.swingSeq === R.sx.seq) { up("ShiftLeft"); down("ShiftLeft"); R.plan.push({ at: R.now + 0.10, up: "ShiftLeft" }); R.sx = null; }
          if (ev.some((e) => e.type === "parry" && e.target === p.id)) R.ripAt = R.now + 0.10;
          if (R.ripAt && R.now >= R.ripAt) { down("KeyJ"); R.plan.push({ at: R.now + 0.06, up: "KeyJ" }); R.ripAt = 0; }
          break;
        }
        if (P.includes("KICK")) {
          measure(1.25);
          if (bd < 1.6 && idle && f.blocking && !R.plan.length && p.stamina > 15) { down("KeyE"); R.plan.push({ at: R.now + 0.06, up: "KeyE" }); R.kickCut = true; }
          if (R.kickCut && p.phase === "recover" && p.phaseT > 0.15 && !R.plan.length) { down("KeyJ"); R.plan.push({ at: R.now + 0.06, up: "KeyJ" }); R.kickCut = false; }
          break;
        }
        if (P.includes("SPACE") || P.includes("ROLL") || P.includes("STEP")) {
          if (R.rollHold && R.now < R.rollHold) break;
          if (R.sx && R.now >= R.sx.roll && f.swingSeq === R.sx.seq) { if (idle && p.stamina > 20) roll(-wz, wx); R.sx = null; }
          else measure(1.9);
          break;
        }
        if (P.includes("HEAVY")) { measure(1.6); if (bd < 2.1 && idle && !R.plan.length && p.stamina > 30) { down("KeyK"); R.plan.push({ at: R.now + 0.06, up: "KeyK" }); } break; }
        // "Finish it." (and anything else): a plain chain at measure
        measure(1.5);
        if (bd < 2.0 && idle && !R.plan.length && p.stamina > 25) { down("KeyJ"); R.plan.push({ at: R.now + 0.06, up: "KeyJ" }); }
        break;
      }
      case "waitparry": {
        measure(1.3);
        if (sw) { R.sx = { at: R.now + Math.max(0.0, impactIn(sw) - 0.05 - 1 / 60), seq: f.swingSeq, move: sw.move }; }
        if (hold && R.sx) R.sx.at += hold.extra || 0;
        if (R.sx && R.now >= R.sx.at && f.swingSeq === R.sx.seq) {
          up("ShiftLeft"); down("ShiftLeft"); R.plan.push({ at: R.now + 0.12, up: "ShiftLeft" });
          R.nf.presses.push({ t: R.now, parryFor: R.sx.move, seq: R.sx.seq, noParryT: +(p._noParryT || 0).toFixed(3) });
          R.sx = null;
        }
        break;
      }
      case "rollL": case "rollR": case "rollB": case "rollF": {
        if (R.rollHold && R.now < R.rollHold) break;
        measure(2.0);
        if (p.phase === "idle" && p.stamina > 30 && R.modeT > 0.8 + 1.6 * (R.did || 0) && bd < 3.2) {
          const v = mode === "rollL" ? [-wz, wx] : mode === "rollR" ? [wz, -wx] : mode === "rollB" ? [-wx, -wz] : [wx, wz];
          roll(v[0], v[1]);
        }
        break;
      }
      case "rollread": case "rollreadside": {
        if (sw) R.sx = { at: R.now + Math.max(0.0, impactIn(sw) - 0.20), seq: f.swingSeq, move: sw.move };
        if (hold && R.sx) R.sx.at += hold.extra || 0;
        if (R.sx && R.now >= R.sx.at && f.swingSeq === R.sx.seq) {
          if (p.phase === "idle" && p.stamina > 20) roll(...(mode === "rollread" ? [-wx, -wz] : [-wz, wx]));
          R.sx = null;
        } else if (!(R.rollHold && R.now < R.rollHold)) measure(2.2);
        break;
      }
      default: break;
    }
  };
  dir.__nf = true; dir.__ship = true;
  R.director = dir;
  return "nf director ready";
})();
