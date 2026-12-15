// Injected by duel_strip.mjs (duel-onscreen lane, 2026-12-01).
// 1. RECORDER — every drawn frame (boot.js FRAME_HOLD.onFrame) writes one row:
//    sim time, each fighter's phase / move / hp / stamina / guard, the events
//    of the steps just run, the screen box of the fighters (for the crop), and
//    per cast actor: weapon tip, chest of his foe, the four foot points.
// 2. DIRECTOR — a scripted player that presses the game's REAL keys (keydown /
//    keyup on window, read by core/input.js exactly as a person's) in sync with
//    the sim, cycling through the verbs so every one of them shows up:
//    chain, thrust, heavy (K and hold-J), kick (E), parry by timing then the
//    riposte, held block, quick-step aside. Off with __DREC__.director = null.
(() => {
  const G = window.__FFG3D__;
  const R = window.__DREC__ = window.__DREC__ || {};
  Object.assign(R, { rows: [], ev: [], lastT: -1, mode: 0, modeT: 0, keys: new Set(), plan: [], log: [], hooked: null, on: true });
  const THREE_V = (x, y, z) => ({ x, y, z });
  const fire = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true }));
  const down = (c) => { if (!R.keys.has(c)) { R.keys.add(c); fire("keydown", c); } };
  const up = (c) => { if (R.keys.has(c)) { R.keys.delete(c); fire("keyup", c); } };
  const tap = (c, holdS = 1 / 60) => { down(c); R.plan.push({ at: R.now + holdS, up: c }); };
  R.releaseAll = () => { for (const c of [...R.keys]) up(c); R.plan.length = 0; };

  function hook(m) {
    if (R.hooked === m) return;
    R.hooked = m; R.ev = [];
    const C = m.combat, em = C.emit.bind(C);
    C.emit = (type, data) => { const e = em(type, data); R.ev.push({ st: +C.time.toFixed(4), ...e, t_raw: data && data.t }); return e; };
  }
  const MODES = ["chain", "parry", "heavy", "block", "kick", "thrust", "step", "holdheavy", "turtle"];

  function project(cam, p) {
    const v = p.clone().project(cam);
    return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight, z: v.z };
  }

  R.onFrame = (steps) => {
    const m = G.match;
    if (!m || !m.combat || !steps) return;
    hook(m);
    const C = m.combat, p = m.player;
    R.now = C.time;
    // --- recorder ---------------------------------------------------------
    const cam = G.combatCam && G.combatCam.camera ? G.combatCam.camera : null;
    const camera = window.__CAMERA__ || (G.bout && G.bout.deps && G.bout.deps.camera) || null;
    const fs = [];
    let box = null;
    const grow = (s) => { if (s.z > 1) return; if (!box) box = { x0: s.x, y0: s.y, x1: s.x, y1: s.y }; else { box.x0 = Math.min(box.x0, s.x); box.y0 = Math.min(box.y0, s.y); box.x1 = Math.max(box.x1, s.x); box.y1 = Math.max(box.y1, s.y); } };
    const bout = G.bout;
    for (const f of C.fighters) {
      const rec = bout && bout.actors.get(f.id);
      const a = rec && rec.actor;
      const row = { id: f.id, ph: f.phase, pT: +f.phaseT.toFixed(3), mv: f._move ? f._move.id : null, sl: f._move ? f._move.slot : null,
        seq: f.swingSeq || 0, hp: +f.hp.toFixed(1), st: +f.stamina.toFixed(1), blk: !!f.blocking, gb: !!f.guardBroken, ng: +(f._noGuardT || 0).toFixed(2),
        x: +f.x.toFixed(3), z: +f.z.toFixed(3), fa: +f.facing.toFixed(3), react: f.react || null, alive: f.alive, hs: +(f.hitStop || 0).toFixed(3) };
      if (a && a.isCast && G.camera) {
        a.root.updateMatrixWorld(true);
        const B = (n) => { const b = a.bones.get(n); return b ? new b.position.constructor().setFromMatrixPosition(b.matrixWorld) : null; };
        const head = B("mixamorigHead"), lf = B("mixamorigLeftToeBase"), rf = B("mixamorigRightToeBase"), lh = B("mixamorigLeftFoot"), rh = B("mixamorigRightFoot"), hips = B("mixamorigHips"), chest = B("mixamorigSpine2");
        if (head && lf && rf) {
          const top = head.clone(); top.y += 0.25;
          for (const q of [top, lf, rf, hips]) grow(project(G.camera, q));
        }
        const k = a.kit && a.kit.weapon;
        if (k && k.tip) { const t = new k.tip.position.constructor().setFromMatrixPosition(k.tip.matrixWorld); row.tip = [+t.x.toFixed(3), +t.y.toFixed(3), +t.z.toFixed(3)]; }
        if (k && k.holder) { const h = new k.holder.position.constructor().setFromMatrixPosition(k.holder.matrixWorld); row.grip = [+h.x.toFixed(3), +h.y.toFixed(3), +h.z.toFixed(3)]; }
        if (chest) row.chest = [+chest.x.toFixed(3), +chest.y.toFixed(3), +chest.z.toFixed(3)];
        if (hips) row.hips = [+hips.x.toFixed(3), +hips.y.toFixed(3), +hips.z.toFixed(3)];
        if (head) row.head = [+head.x.toFixed(3), +head.y.toFixed(3), +head.z.toFixed(3)];
        const fp = (v) => [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)];
        if (lf && rf && lh && rh) row.feet = { lt: fp(lf), rt: fp(rf), lh: fp(lh), rh: fp(rh) };
        row.clip = a.currentName; row.ovr = a._ovr ? a._ovr.kind : null; row.ct = a._ovr ? +a._ovr.slot.U.time.toFixed(3) : null;
        if (a._locks) row.lk = a._locks.map((L) => (L.on ? 'P' : '-') + (L.arc ? 'A' : '') + (+L.w.toFixed(2)));
        if (a._stepDbg) row.sl = a._stepDbg;
      }
      fs.push(row);
    }
    const ev = R.ev.splice(0);
    // the sounds fired and the contact effects spawned since the last row
    const SL = (G.audio && G.audio.sfxLog) || [], FL = (bout && bout.fxLog) || [];
    const sfx = SL.filter((x) => x.at > (R.lastSfx || 0)).map((x) => x.cue); if (SL.length) R.lastSfx = SL[SL.length - 1].at;
    const fx = FL.filter((x) => x.at > (R.lastFx || 0)).map((x) => x.kind); if (FL.length) R.lastFx = FL[FL.length - 1].at;
    R.rows.push({ i: R.rows.length, t: +C.time.toFixed(4), steps, state: m.state, f: fs, ev, box, keys: [...R.keys], sfx, fx });
    if (R.rows.length > 6000) R.rows.shift();

    // --- director (the scripted player) -------------------------------------
    for (let i = R.plan.length - 1; i >= 0; i--) if (R.now >= R.plan[i].at - 1e-6) { up(R.plan[i].up); R.plan.splice(i, 1); }
    if (!R.director || !p || !p.alive || m.state !== "fight") { if (m.state !== "fight") R.releaseAll(); return; }
    R.director(m, p, ev);
  };

  // THE DIRECTOR ------------------------------------------------------------
  R.director = (m, p, ev) => {
    const C = m.combat;
    const foes = C.hostilesTo(p.team);
    if (!foes.length) { R.releaseAll(); return; }
    let f = foes[0], bd = 1e9;
    for (const x of foes) { const d = Math.hypot(x.x - p.x, x.z - p.z); if (d < bd) { bd = d; f = x; } }
    const MS = R.modes || MODES;
    const mode = MS[R.mode % MS.length];
    R.modeT += Math.max(0, C.time - (R.prevT == null ? C.time : R.prevT)); R.prevT = C.time;
    if (R.modeT > (R.modeLen || 5.0)) { R.mode++; R.modeT = 0; R.did = 0; R.stepped = false; R.forceGuard = false; R.releaseAll(); R.log.push({ t: R.now, mode: MS[R.mode % MS.length] }); }
    // movement: hold the measure (2.0 m), camera-relative keys as a person presses them
    const yaw = G.combatCam.lookYaw, c = Math.cos(yaw), s = Math.sin(yaw);
    let wx = (f.x - p.x) / (bd || 1), wz = (f.z - p.z) / (bd || 1);
    const want = mode === "thrust" ? 1.0 : mode === "turtle" || mode === "kick" ? 1.35 : mode === "chain" ? 1.6 : mode === "block" || mode === "parry" || mode === "step" ? 1.9 : 1.7;
    let push = bd > want + 0.25 ? 1 : bd < want - 0.35 ? -1 : 0;
    if (mode === "thrust" && R.thrustPush) push = 1;
    let mx = -(c * wx - s * wz) * push * (G.input.invertStrafe ? -1 : 1), mz = (s * wx + c * wz) * push;
    if (R.stepSide) { // the quick-step direction: his left of the line to the foe
      const lx = -wz, lz = wx;
      mx = -(c * lx - s * lz) * (G.input.invertStrafe ? -1 : 1); mz = s * lx + c * lz;
    }
    const busy = R.plan.length > 0;
    const set = (code, on) => (on ? down(code) : up(code));
    set("KeyD", mx > 0.38); set("KeyA", mx < -0.38); set("KeyW", mz > 0.38); set("KeyS", mz < -0.38);
    const foeSwing = ev.find((e) => e.type === "swing" && e.id === f.id);
    const ready = p.phase === "idle" && p.stamina > 30;
    switch (mode) {
      case "chain": {
        // (only standing: a press while walking IN is the thrust, by the rules)
        if (bd < 2.2 && ready && !busy && push <= 0 && (R.did || 0) < 3) { tap("KeyJ"); R.did = (R.did || 0) + 1; R.chainN = 1; }
        else if (p.phase === "recover" && R.chainN && R.chainN < 3 && p.phaseT > 0.3 && p.phaseT < 0.5 && !busy) { tap("KeyJ"); R.chainN++; }
        break;
      }
      case "thrust": {
        if (bd < 2.6 && ready && !busy && (R.did || 0) < 2) { R.thrustPush = true; R.plan.push({ at: R.now + 0.05, fn: 1 }); tap("KeyJ", 0.05); R.did = (R.did || 0) + 1; }
        if (p.phase !== "windup") R.thrustPush = false;
        break;
      }
      case "heavy": {
        if (bd < 2.4 && ready && !busy && (R.did || 0) < 2) { tap("KeyK"); R.did = (R.did || 0) + 1; }
        break;
      }
      case "holdheavy": {
        if (bd < 2.4 && ready && !busy && (R.did || 0) < 2) { tap("KeyJ", 0.42); R.did = (R.did || 0) + 1; }
        break;
      }
      case "kick": {
        if (bd < 1.9 && p.phase === "idle" && p.stamina > 12 && !busy && (R.did || 0) < 4 && (f.blocking || f.phase === "recover" || R.modeT > 3)) { tap("KeyE"); R.did = (R.did || 0) + 1; }
        break;
      }
      case "block": {
        // hold the guard while he winds up (and a little while longer)
        if (f.phase === "windup" || f.phase === "active") { down("ShiftLeft"); R.blockT = R.now; }
        else if (R.blockT && R.now - R.blockT > 0.4) up("ShiftLeft");
        break;
      }
      case "breakai": {
        // STAGED (logged): his breath is set low, then a heavy goes into his
        // raised guard � the guard-break presentation on an AI, which the AI
        // rarely allows in real play. Only for the proof set; marked in rows.
        if (bd < 2.4 && p.phase === "idle" && !busy && (R.did || 0) < 4 && f.phase === "idle") {
          f.stamina = Math.min(f.stamina, 9); R.log.push({ t: R.now, staged: "foe stamina -> 9" });
          tap("KeyK"); R.did = (R.did || 0) + 1;
        }
        break;
      }
      case "breakopen": {
        // STAGED (logged): his brain's command is overridden to HOLD HIS GUARD
        // (no blow, no step) so the guard break / kicked-open presentation on
        // an AI can be photographed; the rules that break it are the sim's own
        const B = m.brains && m.brains.get(f.id);
        if (B && !B.__forceWrap) { const u = B.update.bind(B); B.update = (dt) => { const c = u(dt) || {}; if (R.forceGuard) { c.block = true; c.attack = false; c.heavy = false; c.kick = false; c.dodge = false; c.attackHeld = false; } return c; }; B.__forceWrap = 1; R.log.push({ t: R.now, staged: "foe guard held up by override" }); }
        R.forceGuard = true;
        // STAGED (logged): his breath held low the whole mode; heavies and
        // kicks go into his guard whenever it is up (guard break / kicked open)
        if (f.stamina > 9) { f.stamina = 9; if (!R.stagedLog) { R.stagedLog = 1; R.log.push({ t: R.now, staged: "foe stamina held at 9" }); } }
        if (bd < 2.3 && p.phase === "idle" && !busy && p.stamina > 30) {
          if (f.blocking && (R.did || 0) % 2 === 1 && bd < 1.8) tap("KeyE"); else if (f.blocking || f.phase === "recover") tap("KeyK");
          else break;
          R.did = (R.did || 0) + 1;
        }
        break;
      }
      case "guardkick": {
        // STAGED (logged): his guard held up by the same override; kicks go into it
        const B = m.brains && m.brains.get(f.id);
        if (B && !B.__forceWrap) { const u = B.update.bind(B); B.update = (dt) => { const c = u(dt) || {}; if (R.forceGuard) { c.block = true; c.attack = false; c.heavy = false; c.kick = false; c.dodge = false; c.attackHeld = false; } return c; }; B.__forceWrap = 1; R.log.push({ t: R.now, staged: "foe guard held up by override" }); }
        R.forceGuard = true;
        if (bd < 1.75 && p.phase === "idle" && !busy && p.stamina > 20 && f.blocking && R.modeT > 1.2 * ((R.did || 0) + 1)) { tap("KeyE"); R.did = (R.did || 0) + 1; }
        break;
      }
      case "spent": {
        // STAGED (logged): the player's own breath held below the exhaustion
        // line: K presses show 'no heavy', blows he cannot pay for are refused
        if (p.stamina > 12) { p.stamina = 12; if (!R.spentLog) { R.spentLog = 1; R.log.push({ t: R.now, staged: "player stamina held at 12" }); } }
        if (bd < 2.4 && p.phase === "idle" && !busy && (R.did || 0) < 6 && R.modeT > 0.6 * (R.did || 0)) { tap((R.did || 0) % 2 ? "KeyE" : "KeyK"); R.did = (R.did || 0) + 1; }
        break;
      }
      case "clock": {
        // STAGED (logged): the referee's clock moved to its last 25 s (the sand-glass)
        if (!R.clockSet) { R.clockSet = 1; m.stateT = Math.max(m.stateT, 155); R.log.push({ t: R.now, staged: "match.stateT -> 155" }); }
        break;
      }
      case "turtlespent": {
        // STAGED (logged): covered up with the breath held below the exhaustion line
        if (p.stamina > 12) { p.stamina = 12; if (!R.tsLog) { R.tsLog = 1; R.log.push({ t: R.now, staged: "player stamina held at 12, guard held" }); } }
        down("ShiftLeft");
        break;
      }
      case "turtle": {
        // cover up and stay covered: what a kick and a guard break are for
        down("ShiftLeft");
        break;
      }
      case "parry": {
        // press the guard so his blow lands ~0.10 s after the press (window 0.19)
        if (foeSwing && !R.pp) {
          const T = (Math.ceil(foeSwing.windupT * 60 - 1e-6) + 1) / 60 - (foeSwing.elapsed || 0);
          R.pp = { at: R.now + Math.max(0.02, T - 0.11), seq: f.swingSeq };
        }
        if (R.pp && R.now >= R.pp.at && !R.keys.has("ShiftLeft")) { up("ShiftLeft"); down("ShiftLeft"); R.plan.push({ at: R.now + 0.3, up: "ShiftLeft" }); R.ppDone = R.now; }
        if (R.pp && R.now > R.pp.at + 0.6) R.pp = null;
        if (ev.some((e) => e.type === "parry" && e.target === p.id)) R.ripAt = R.now + 0.12;
        if (R.ripAt && R.now >= R.ripAt) { tap("KeyJ"); R.ripAt = 0; }
        break;
      }
      case "step": {
        const sw = foeSwing && (foeSwing.move === "thrust" || foeSwing.move === "heavy" || foeSwing.move === "kick") ? foeSwing : null;
        if ((sw || foeSwing || (R.modeT > 2 && !R.stepped)) && !busy && p.stamina > 26 && p.phase === "idle") { R.stepped = true; R.stepSide = true; R.plan.push({ at: R.now + 0.08, fn: 1 }); tap("Space", 0.05); R.stepEnd = R.now + 0.1; }
        if (R.stepSide && R.now > (R.stepEnd || 0)) R.stepSide = false;
        break;
      }
      default: break;
    }
    // the timed no-op markers in plan (fn) just expire
    for (let i = R.plan.length - 1; i >= 0; i--) if (R.plan[i].fn && R.now >= R.plan[i].at) R.plan.splice(i, 1);
  };
  return "duel_rec ready";
})();
