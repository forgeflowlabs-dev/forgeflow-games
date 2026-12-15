// node ship_clash_check.mjs --port=9334
// Ship-screen lane (2026-12-01): STAGED check of the view's handling of a clash with
// beatenAside (round-4 fix notes: against the minotaur only the man with that id rebounds; the
// giant's swing carries on). Real clashes with the giant are rare (none in 2 x 90 s of headless
// m1 play), so: m1 is started, the player throws a real light (J) while the minotaur is in his
// wind-up, and a clash event {a: player, b: minotaur, beatenAside: player} is handed to the
// view's event router (bout.onEvent, the same entry the sim's events take). Read back on the
// next frames: the player's attack clip is rebounding, the minotaur's attack clip is NOT, and the
// minotaur's clip time keeps advancing. Also the old (no beatenAside) form: both rebound.
import { page, sleep } from "./cdp.mjs";
const port = +(process.argv.find((x) => x.startsWith("--port="))?.split("=")[1] || 9334);
const p = await page(port);
const errs = [];
await p.send("Runtime.enable");
p.on("Runtime.exceptionThrown", (e) => errs.push("EXC " + (e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 300)));
const key = async (code, ms = 60) => { await p.send("Input.dispatchKeyEvent", { type: "keyDown", code, key: code.replace("Key", "").toLowerCase() }); await sleep(ms); await p.send("Input.dispatchKeyEvent", { type: "keyUp", code, key: code.replace("Key", "").toLowerCase() }); };
const out = { errs, trials: [] };
for (const form of ["beatenAside", "plain"]) {
  await p.eval(`(__FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch('m1'), 1)`);
  for (let i = 0; i < 400; i++) { if (await p.eval("__FFG3D__.match && __FFG3D__.match.state === 'fight'")) break; await sleep(100); }
  let done = false;
  for (let k = 0; k < 400 && !done; k++) {
    const s = await p.eval(`(() => { const m = __FFG3D__.match; if (!m || m.state !== 'fight') return null; const pl = m.player, g = m.combat.hostilesTo(pl.team)[0]; return { gp: g.phase, gpt: g.phaseT, pp: pl.phase, d: Math.hypot(g.x - pl.x, g.z - pl.z), gid: g.id }; })()`);
    if (!s) break;
    if (s.gp === "windup" && s.gpt < 0.15 && s.pp === "idle") {
      await key("KeyJ", 40);
      await sleep(90);
      const r = await p.eval(`(() => {
        const m = __FFG3D__.match, B = __FFG3D__.bout, pl = m.player, g = m.combat.hostilesTo(pl.team)[0];
        const A = (id) => { const r = B.actors.get(id); const o = r && r.actor && r.actor._ovr; return o ? { kind: o.kind, name: o.name, rb: o.rebound || 0, ct: +o.slot.U.time.toFixed(3) } : null; };
        const before = { player: A('player'), giant: A(g.id), pph: pl.phase, gph: g.phase };
        B.onEvent({ type: 'clash', a: 'player', b: g.id, x: (pl.x + g.x) / 2, z: (pl.z + g.z) / 2 ${form === "beatenAside" ? ", beatenAside: 'player'" : ""} });
        const after = { player: A('player'), giant: A(g.id) };
        window.__CLK__ = { gid: g.id, before, after };
        return window.__CLK__;
      })()`);
      await sleep(120);
      const later = await p.eval(`(() => { const B = __FFG3D__.bout, A = (id) => { const r = B.actors.get(id); const o = r && r.actor && r.actor._ovr; return o ? { kind: o.kind, name: o.name, rb: o.rebound || 0, ct: +o.slot.U.time.toFixed(3) } : null; }; return { player: A('player'), giant: A(__CLK__.gid), gph: __FFG3D__.match.combat.get(__CLK__.gid).phase }; })()`);
      out.trials.push({ form, ...r, later });
      done = true;
    }
    await sleep(30);
  }
  await p.eval("__FFG3D__.__test.endMatch()"); await sleep(1500);
}
// STAGED: the ship-pass unguarded kick. The sim's coming events for it ('kicked' guarded:false,
// then 'hit' move kick with react 'flinch', same tick) are handed to the view on a live t2 bout:
// the body takes the event's flinch (chest jolt), the view's own stand-in (for a sim that sends no
// 'kicked') does not ALSO fire, and its visual shove is off when the sim pushes (f._pushT > 0).
await p.eval(`(__FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch('t2'), 1)`);
for (let i = 0; i < 400; i++) { if (await p.eval("__FFG3D__.match && __FFG3D__.match.state === 'fight'")) break; await sleep(100); }
await sleep(500);
out.kick = await p.eval(`(() => {
  const m = __FFG3D__.match, B = __FFG3D__.bout, C = m.combat, pl = m.player, g = C.hostilesTo(pl.team)[0];
  const A = B.actors.get('player').actor;
  const log0 = (__FFG3D__.cast.reactLog || []).length;
  const t = C.time;
  const res = {};
  // (a) with a sim push in force
  pl._pushT = 0.2;
  B.onEvent({ type: 'kicked', attacker: g.id, target: 'player', guarded: false, x: pl.x, z: pl.z, t });
  res.a_jolt = A._jolt ? { amp: A._jolt.amp, tau: A._jolt.tau } : null; res.a_shove = !!A._shove;
  B.onEvent({ type: 'hit', attacker: g.id, target: 'player', move: 'kick', react: 'flinch', damage: 4, hp: pl.hp, x: pl.x, z: pl.z, t });
  res.a_logs = (__FFG3D__.cast.reactLog || []).slice(log0).map((r) => r.kind);
  pl._pushT = 0; A._jolt = null; A._shove = null;
  // (b) an old-sim kick into a wind-up (no 'kicked', hit with react null): the stand-in
  const log1 = (__FFG3D__.cast.reactLog || []).length;
  B.onEvent({ type: 'hit', attacker: g.id, target: 'player', move: 'kick', react: null, damage: 4, hp: pl.hp, x: pl.x, z: pl.z, t: t + 0.5 });
  res.b_jolt = A._jolt ? { amp: A._jolt.amp, tau: A._jolt.tau } : null; res.b_shove = !!A._shove;
  res.b_logs = (__FFG3D__.cast.reactLog || []).slice(log1).map((r) => r.kind);
  return res;
})()`);
await p.eval("__FFG3D__.__test.endMatch()"); await sleep(1000);
console.log(JSON.stringify(out, null, 1));
p.close(); process.exit(0);
