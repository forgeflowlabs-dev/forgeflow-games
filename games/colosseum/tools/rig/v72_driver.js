// v72 (2026-12-08): an in-page player for the MOMENTS lane. Evaluated in the game page (v72_play.mjs).
// Plays the running bout through the game's own key listeners (KeyboardEvent on window -> core/input.js,
// the same handlers a keyboard drives), reading the sim only to time its presses like a sharp human:
//   - walks in (W) when out of measure;
//   - on a hostile blow aimed at it: alternately ROLLS late (Space + A, pressed when <= LATE s of the wind-up
//     remain: a close call) and PARRIES (Shift tapped when <= PARRY s remain), then cuts (J) after a parry;
//   - once a close call's slow-down is running, presses J late in it (the buffered-input check);
//   - at fight time RUN_AT it backs off (S) for RUN_S s without attacking (the stands should boo, then stop
//     the instant someone attacks).
// It records, per drawn frame, the real time, the sim steps run and the moment scale (the slow-down's real
// length), and every sim event it cares about. window.__V72__ holds it all.
(() => {
  const G = window.__FFG3D__;
  const O = window.__V72OPT__ || {};
  const LATE = O.late ?? 0.09, PARRY = O.parry ?? 0.012, RUN_AT = O.runAt ?? 18, RUN_S = O.runS ?? 9;
  const R = window.__V72__ = { frames: [], ev: [], presses: [], moments: null, mode: [], errs: [] };
  const down = new Set();
  const key = (code, on) => {
    if (on === down.has(code)) return;
    on ? down.add(code) : down.delete(code);
    window.dispatchEvent(new KeyboardEvent(on ? "keydown" : "keyup", { code, key: code, bubbles: true }));
  };
  // TOUCH (--touch): the verbs go through the game's own touch buttons (core/input.js listens for touchstart /
  // touchend on each); walking stays on the keyboard (the rig cannot thumb the stick)
  const BTN = { Space: "step", ShiftLeft: "guard", KeyJ: "attack" };
  let tid = 100;
  const touch = (k, on) => {
    const el = document.querySelector(`#cl-touch .clt-${k}`); if (!el) return false;
    const r = el.getBoundingClientRect();
    if (on) el.__tid = ++tid;
    const t = new Touch({ identifier: el.__tid, target: el, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 });
    el.dispatchEvent(new TouchEvent(on ? "touchstart" : "touchend", { changedTouches: [t], touches: on ? [t] : [], bubbles: true, cancelable: true }));
    return true;
  };
  const tap = (code, ms = 70) => {
    if (O.touch && BTN[code] && touch(BTN[code], true)) { R.touchTaps = (R.touchTaps || 0) + 1; setTimeout(() => touch(BTN[code], false), ms); return; }
    key(code, true); setTimeout(() => key(code, false), ms);
  };
  let lastSeq = new Map(), plan = 0, pendingCut = 0, slowPress = null, hooked = false;
  function hook() {
    const m = G.match; if (!m || hooked) return;
    hooked = true;
    const prev = m.hooks.onEvent;
    m.hooks.onEvent = (e) => {
      if (["dodged", "near_miss", "parry", "swing", "hit", "kicked", "guard_break", "dodge", "refused"].includes(e.type) &&
        (e.id === "player" || e.target === "player" || e.attacker === "player" || e.type === "swing"))
        R.ev.push({ ...e, real: +performance.now().toFixed(1) });
      prev(e);
    };
  }
  G.__test.hold.onFrame = (steps) => {
    try {
      const now = performance.now();
      const m = G.match; if (!m) return;
      hook();
      const d = G.drama;
      R.frames.push([+now.toFixed(1), steps, +(d.lastScale ?? 1).toFixed(3), +m.combat.time.toFixed(4), m.state]);
      if (R.frames.length > 20000) R.frames.shift();
      if (m.state !== "fight" || !m.player || !m.player.alive) { for (const c of [...down]) key(c, false); return; }
      const P = m.player, C = m.combat, ft = m.stateT;
      const foes = C.hostilesTo(P.team);
      if (!foes.length) return;
      let f = foes[0], fd = 1e9;
      for (const x of foes) { const dd = Math.hypot(x.x - P.x, x.z - P.z); if (dd < fd) { fd = dd; f = x; } }
      // THE RUN-AWAY STRETCH (the boos)
      if (ft >= RUN_AT && ft < RUN_AT + RUN_S) {
        key("KeyW", false); key("KeyS", true);
        if (!R.mode.length || R.mode[R.mode.length - 1].m !== "run") R.mode.push({ m: "run", sim: +C.time.toFixed(3), real: +now.toFixed(1) });
        return;
      }
      if (ft >= RUN_AT + RUN_S && R.mode.length && R.mode[R.mode.length - 1].m === "run") {
        key("KeyS", false); tap("KeyJ");   // he attacks: the boos must stop now
        R.presses.push({ what: "J-after-run", real: +now.toFixed(1), sim: +C.time.toFixed(4) });
        R.mode.push({ m: "fight", sim: +C.time.toFixed(3), real: +now.toFixed(1) });
      }
      key("KeyS", false);
      key("KeyW", fd > 2.2);
      // a press late in a running CLOSE CALL slow-down (buffered-input check)
      const live = d.log.length ? d.log[d.log.length - 1] : null;
      if (live && live.kind === "closecall" && live.slowed && live.real1 === null && now - live.real0 > 260 && (!slowPress || slowPress.of !== live.real0)) {
        slowPress = { of: live.real0 }; tap("KeyJ");
        R.presses.push({ what: "J-in-slowdown", real: +now.toFixed(1), sim: +C.time.toFixed(4), scale: d.lastScale, rollPhase: P.phase, of: live.real0 });
      }
      if (pendingCut && now >= pendingCut) { pendingCut = 0; tap("KeyJ"); R.presses.push({ what: "J-riposte", real: +now.toFixed(1), sim: +C.time.toFixed(4) }); }
      // the read
      for (const x of foes) {
        if (x.phase !== "windup" || !x._move) continue;
        if (x._lungeTarget && x._lungeTarget !== P) continue;
        const left = C._windup(x) - x.phaseT;
        if (lastSeq.get(x.id) === x.swingSeq) continue;
        const roll = plan % 2 === 0;
        if (roll && left <= LATE && P.canAct && P.canAct() && P.stamina > 30) {
          lastSeq.set(x.id, x.swingSeq); plan++;
          key("KeyA", true); tap("Space", 60); setTimeout(() => key("KeyA", false), 220);
          R.presses.push({ what: "roll", real: +now.toFixed(1), sim: +C.time.toFixed(4), left: +left.toFixed(3), move: x._move.id });
        } else if (!roll && left <= PARRY + 0.0001) {
          lastSeq.set(x.id, x.swingSeq); plan++;
          tap("ShiftLeft", 90); pendingCut = now + 140;
          R.presses.push({ what: "parry", real: +now.toFixed(1), sim: +C.time.toFixed(4), left: +left.toFixed(3), move: x._move.id });
        }
      }
      // keep the pressure on when nothing comes
      if (fd < 2.0 && P.canAttack && P.canAttack() && Math.random() < 0.02) tap("KeyJ");
    } catch (err) { R.errs.push(String(err && err.message)); }
  };
  return 1;
})();
