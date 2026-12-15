// A plain keyboard player for timed audit runs. It reads the same state a
// person reads off the screen (where the nearest enemy is, whether he is
// winding up) and presses the game's real keys: WASD, J/K, Shift, Space.
// Deterministic (seeded) so runs are comparable. Nothing in the game is patched.
(() => {
  const B = window.__BOT__ = window.__BOT__ || {};
  // persona/pobj are reset too: play.mjs re-injects this file into the SAME
  // page on every run, so a persona left over from an earlier --persona run
  // would otherwise keep pressing keys in a later plain audit-bot run, and a
  // reused persona object would carry its old clock (zero reaction delay).
  Object.assign(B, { on: false, seed: 20261129, presses: [], strafe: 1, def: null, lastAtk: 0, ticks: 0,
    persona: null, pseed: 1, pobj: null, pmatch: null, evT: 0 });
  const rnd = () => (B.seed = (Math.imul(B.seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const held = new Set();
  const fire = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true }));
  const set = (code, on) => { if (on && !held.has(code)) { held.add(code); fire("keydown", code); } else if (!on && held.has(code)) { held.delete(code); fire("keyup", code); } };
  const tap = (code) => { fire("keydown", code); B.presses.push([+performance.now().toFixed(1), code]); setTimeout(() => fire("keyup", code), 70); };
  const release = () => { for (const c of [...held]) set(c, false); };
  B.stop = () => { B.on = false; release(); };
  B.start = () => { B.on = true; };
  if (B.iv) clearInterval(B.iv);
  B.iv = setInterval(() => {
    if (!B.on) return;
    const G = window.__FFG3D__, m = G && G.match, p = m && m.player;
    if (!p || !p.alive || m.state !== "fight" || !m.combat) { release(); return; }
    const foes = m.combat.hostilesTo(p.team);
    if (!foes.length) { release(); return; }
    B.ticks++;
    // PERSONA MODE: play.mjs --persona=NAME injects tools/rig/personas.mjs as
    // window.__PERSONAS__ and sets B.persona. The same scripted players the
    // headless duel probe (tools/probe_duel.mjs) runs then press these same
    // real keys. Without B.persona the audit bot below runs exactly as before.
    if (B.persona && window.__PERSONAS__) {
      const C = m.combat;
      // One persona object per bout: a new match restarts the fight clock, and
      // a persona carried over would perceive with no delay and miss events.
      if (!B.pobj || B.pobj.name !== B.persona || B.pmatch !== m) {
        B.pobj = window.__PERSONAS__.makePersona(B.persona, { seed: B.pseed || 1 }); B.pmatch = m; B.evT = C.time;
      }
      const fresh = C.events.filter((e) => e.t > B.evT);
      if (fresh.length) B.evT = fresh[fresh.length - 1].t;
      const obs = { now: C.time * 1000, self: p, foes, windupOf: (x) => C._windup(x), lookYaw: G.combatCam.lookYaw,
        invertStrafe: G.input.invertStrafe, arena: { a: C.arena.playable.a, b: C.arena.playable.b }, events: fresh };
      B.pobj.observe(obs);
      B.pobj.decide(obs, { hold: set, tap });
      return;
    }
    let f = foes[0], bd = 1e9;
    for (const x of foes) { const d = Math.hypot(x.x - p.x, x.z - p.z); if (d < bd) { bd = d; f = x; } }
    const reach = (p.weapon && p.weapon.reach) || 1.3;
    const inRange = bd < reach + 0.15;
    let wx = (f.x - p.x) / (bd || 1), wz = (f.z - p.z) / (bd || 1);
    if (rnd() < 0.012) B.strafe = -B.strafe;
    if (bd < reach * 0.85) { const tx = -wz * B.strafe, tz = wx * B.strafe; wx = tx; wz = tz; }
    const yaw = G.combatCam.lookYaw, c = Math.cos(yaw), s = Math.sin(yaw);
    const mx = -(c * wx - s * wz) * (G.input.invertStrafe ? -1 : 1), mz = s * wx + c * wz;
    set("KeyD", mx > 0.38); set("KeyA", mx < -0.38); set("KeyW", mz > 0.38); set("KeyS", mz < -0.38);

    const threat = foes.find((x) => x.phase === "windup" && Math.hypot(x.x - p.x, x.z - p.z) < 3.4);
    if (threat && !B.def) { const r = rnd(); B.def = r < 0.42 ? "block" : (r < 0.66 ? "dodge" : "trade"); if (B.def === "dodge") tap("Space"); }
    if (!threat) B.def = null;
    set("ShiftLeft", B.def === "block" && !!threat);

    const now = performance.now();
    if (!B.passive && inRange && p.canAttack() && !(B.def === "block" && threat) && now - B.lastAtk > (B.gap || 260)) {
      B.lastAtk = now; tap(rnd() < 0.18 ? "KeyK" : "KeyJ");
    }
  }, 50);
})();
