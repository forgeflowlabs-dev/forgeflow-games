// qa_lockon_node.mjs -- lock-on, surf-orbit and dodge, headless, real modules.
//   node --import ./_harness/node_three_register.mjs ./_harness/qa_lockon_node.mjs [--old=path/controller.js]
// REAL: controller, camera rig, damageable registry, targeting, lockOn, spellHits
// aimAssist, enemies._hurtPlayer. STUB: the ground (flat, or a ridge) and DOM.
import { pathToFileURL } from "node:url";
globalThis.document = { getElementById: () => null };
const { input, endFrame } = await import("../src/core/input.js");
const { CharacterController } = await import("../src/character/controller.js");
const { CameraRig } = await import("../src/core/camera.js");
const { DamageableRegistry } = await import("../src/combat/damageable.js");
const { Targeting } = await import("../src/combat/targeting.js");
const { LockOn } = await import("../src/combat/lockOn.js");
const { Enemies } = await import("../src/combat/enemies.js");
const { SpellHits } = await import("../src/combat/spellHits.js");
let fails = 0;
const ok = (n, c, d) => { if (!c) fails++; console.log((c ? "PASS " : "FAIL ") + n + "  " + (d === undefined ? "" : JSON.stringify(d))); };
const DEG = 180 / Math.PI, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const ground = (h) => ({
    heightAt: h, normalAt: (x, z, o) => o.set(0, 1, 0), clampToPlayArea() {}, edge01: () => 0,
});
const reset = () => { Object.assign(input, { moveX: 0, moveZ: 0, moving: false, surf: false, sprint: false, jump: false }); endFrame(); };
function world(h = () => 0, C = CharacterController) {
    reset();
    const terrain = ground(h), c = new C(terrain), rig = new CameraRig();
    rig.yaw = 0; rig.pitch = 0.1;
    const reg = new DamageableRegistry(), tg = new Targeting(reg, c);
    const lock = new LockOn({ targeting: tg, registry: reg, controller: c, rig, terrain });
    const add = (x, z, k = "enemy") => reg.register({ x, y: h(x, z), z, radius: .5, height: 1.9, tier: 2, hp: 100, kind: k });
    const step = (dt = 1 / 60, L = lock) => {
        c.update(dt, rig); rig.update(dt, c.position, c.velocity, c.lean, c.speed01);
        reg.update(dt); tg.update(dt); if (L) L.update(dt); endFrame();
    };
    const run = (s, f) => { for (let i = 0; i < Math.round(s * 60); i++) { if (f) f(i / 60); step(); } };
    return { terrain, c, rig, reg, tg, lock, add, step, run };
}
const stick = (x, z) => { input.moveX = x; input.moveZ = z; input.moving = !!(x || z); };
const err = (w) => { const s = w.reg.slot(w.tg.targetId); return Math.abs(wrap(Math.atan2(w.reg.x[s] - w.rig.pivot.x, -(w.reg.z[s] - w.rig.pivot.z)) - w.rig.yaw)) * DEG; };

{ // 1. F takes the body near the crosshair, not the nearest; the view follows
    const w = world(); const near = w.add(9, 2), ahead = w.add(3, -24); w.run(.2);
    input.lockPressed = true; w.step();
    ok("F locks the body by the crosshair, not the nearest", w.tg.targetId === ahead, { got: w.tg.targetId, near, ahead });
    w.run(.6); ok("camera settles on it inside 0.6 s", err(w) < 2.5, { deg: +err(w).toFixed(2) });
    input.lockPressed = true; w.step(); ok("F again lets go", w.tg.targetId < 0 && !w.lock.active && w.c.lockYaw === null);
}
{ // 1b. a helper beside the boss does not steal the lock; one well clear of it can be had
    const w = world(); const boss = w.add(1.8, -20, "boss"), help = w.add(0, -14); w.run(.2);
    input.lockPressed = true; w.step(); ok("F beside a boss locks the boss", w.tg.targetId === boss, { got: w.tg.targetId, boss, help });
    const v = world(); v.add(9, -20, "boss"); const lone = v.add(0, -14); v.run(.2);
    input.lockPressed = true; v.step(); ok("a helper well clear of the boss can still be locked", v.tg.targetId === lone);
}
{ // 2. TAB selects at 50 m (was nothing beyond 40)
    const w = world(); const a = w.add(0, -50); w.run(.1); input.targetCycle = true; w.step();
    ok("TAB reaches 50 m", w.tg.targetId === a && w.lock.active);
    input.targetCycle = true; w.step(); ok("TAB past the last drops the target (owner rule)", w.tg.targetId < 0 && !w.lock.active);
}
{ // 3. flick, slow drift, kill hand-off
    const w = world(); const m = w.add(0, -15), r = w.add(8, -15), l = w.add(-8, -15); w.run(.2);
    input.lockPressed = true; w.step(); w.run(.5);
    w.run(1.5, () => { input.lookX = .0035; }); ok("slow mouse drift does not switch", w.tg.targetId === m);
    for (let i = 0; i < 5; i++) { input.lookX = .06; w.step(); }
    ok("flick right switches right", w.tg.targetId === r, { got: w.tg.targetId, r }); w.run(.6);
    for (let i = 0; i < 5; i++) { input.lookX = -.06; w.step(); }
    ok("flick left comes back one, not two", w.tg.targetId === m, { got: w.tg.targetId, m, l }); w.run(.4);
    w.reg.damage(m, 999); w.step(); w.step(); ok("a kill hands the lock on", w.tg.targetId === r || w.tg.targetId === l, { got: w.tg.targetId });
}
{ // 4. line of sight
    const ridge = (x, z) => (z < -10 && z > -16 ? 6 : 0);
    const w = world(ridge); w.add(0, -30); w.run(.2); input.lockPressed = true; w.step();
    ok("no lock through a ridge", w.tg.targetId < 0);
    let up = 0; const v = world((x, z) => (z < -10 && z > -16 ? up : 0)); v.add(0, -30); v.run(.2); input.lockPressed = true; v.step();
    const had = v.lock.active; up = 6; v.run(2); const held = v.lock.active; v.run(1);
    ok("lock survives 2 s behind cover, lets go by 3 s", had && held && !v.lock.active, { had, held, after: v.lock.active });
}
for (const hz of [60, 20]) { // 5. circle a target on the board
    const w = world(); const id = w.add(0, -14); w.run(.2); input.lockPressed = true; w.step();
    let mn = 1e9, mx = 0, worst = 0, ang = 0, prev = null;
    for (let i = 0; i < 10 * hz; i++) {
        input.surf = true; stick(1, 0); w.step(1 / hz);
        const s = w.reg.slot(id), dx = w.c.position.x - w.reg.x[s], dz = w.c.position.z - w.reg.z[s], d = Math.hypot(dx, dz), a = Math.atan2(dx, dz);
        if (prev !== null) ang += wrap(a - prev); prev = a;
        if (i > 2 * hz) { mn = Math.min(mn, d); mx = Math.max(mx, d); worst = Math.max(worst, err(w)); }
    }
    ok(`surf-orbit at ${hz} Hz: D circles, target stays in frame`, Math.abs(ang) > 5 && mx - mn < 5 && mn > 8 && worst < 22 && w.lock.active,
        { turns: +(ang / 6.283).toFixed(2), rMin: +mn.toFixed(1), rMax: +mx.toFixed(1), worstDeg: +worst.toFixed(1), speed: +w.c.speed.toFixed(1) });
}
for (const hz of [144, 60, 20]) { // 6. dodge
    const w = world(); w.run(.2); stick(1, 0); const x0 = w.c.position.x; input.dodgePressed = true; w.step(1 / hz);
    let inv = w.c.iframeT > 0 ? 1 / hz : 0; const edge = w.c.dodged;
    for (let i = 1; i < .4 * hz; i++) { w.step(1 / hz); if (w.c.iframeT > 0) inv += 1 / hz; }
    ok(`dodge at ${hz} Hz: distance and i-frames`, edge && w.c.position.x - x0 > 3 && w.c.position.x - x0 < 4.8 && inv > .2 && inv < .36, { m: +(w.c.position.x - x0).toFixed(2), inv: +inv.toFixed(3) });
    stick(0, 0); input.dodgePressed = true; w.step(1 / hz); ok(`  cooldown refuses a mash at ${hz} Hz`, !w.c.dodged);
}
{ // 6b. a slow machine moves at the same speed
    const go = (hz) => { const w = world(); stick(0, 1); input.sprint = true; w.run(0); for (let i = 0; i < 3 * hz; i++) w.step(1 / hz, null); return -w.c.position.z; };
    const a = go(60), b = go(12); ok("3 s of running covers the same ground at 12 fps as at 60", Math.abs(a - b) < .5, { at60: +a.toFixed(2), at12: +b.toFixed(2) });
}
{ // 7. the enemy side: i-frames eat the hit, once-only reward, and it hurts otherwise
    const w = world(); const e = Object.create(Enemies.prototype);
    Object.assign(e, { controller: w.c, _time: 5, _pIFrameUntil: 0, progression: null, hurtFx: null, playerHurtPulse: 0 });
    w.c.mana = 50; w.c.manaRegen = 0; input.dodgePressed = true; w.step();
    const h0 = w.c.health; e._hurtPlayer(20, 1, 1); w.step(); e._hurtPlayer(20, 1, 1); w.step();
    ok("a blow inside the i-frames costs nothing and pays once", w.c.health === h0 && w.c.mana === 62 && w.c.slipT > 2 && w.c.slipPulse === 1, { mana: w.c.mana, slip: w.c.slipT, n: w.c.slipPulse });
    const sh = Object.create(SpellHits.prototype); sh.controller = w.c; sh.mods = null;
    ok("Slipstream lifts damage, then ends", sh._rm(0, 0) === 1.35 && (w.run(2.6), sh._rm(0, 0) === 1));
    e._hurtPlayer(20, 1, 1); ok("the same blow lands without a dodge", w.c.health === h0 - 20);
}
{ // 8. surf dodge: sideways, keeps the carve
    const w = world(); input.surf = true; stick(0, 1); w.run(2.5); const v0 = w.c.speed, x0 = w.c.position.x; stick(1, 0); input.dodgePressed = true; w.step();
    let top = 0; w.run(.4, () => { top = Math.max(top, w.c.speed); });
    ok("board dodge slides sideways and keeps speed", w.c.position.x - x0 > 3 && w.c.speed > v0 * .8, { side: +(w.c.position.x - x0).toFixed(2), before: +v0.toFixed(1), after: +w.c.speed.toFixed(1), top: +top.toFixed(1) });
}
{ // 9. the assist throws at the lock even off-crosshair, and leads it
    const w = world(); const id = w.add(6, -12); w.add(0, -12); w.run(.1); w.tg.select(id); w.lock.update(1 / 60);
    const sh = new SpellHits({ bolt: {}, ctx: { terrain: w.terrain } }, w.reg, w.c); sh.lockOn = w.lock;
    const p = [0, 0, 0]; w.lock.pointOf(id, p); const l = Math.hypot(p[0], p[1] - 1.2, p[2]);
    const o = sh.aimAssist(0, 1.2, 0, p[0] / l, (p[1] - 1.2) / l, p[2] / l, 21);
    ok("bolt goes to the locked body, not the centred one", sh.assistStats.lastTargetId === id && o[0] > .3, { id: sh.assistStats.lastTargetId, x: +o[0].toFixed(2) });
    w.lock.focus.set(id, { x: 6, y: 4, z: -12 }); const q = sh.aimAssist(0, 1.2, 0, 6 / 13.7, 2.8 / 13.7, -12 / 13.7, 21);
    ok("a weak point is aimed at, not the chest", q[1] > .15, { y: +q[1].toFixed(3) });
}
{ // 10. dt 0 changes nothing
    const w = world(); w.add(0, -12); w.run(.3); input.lockPressed = true; w.step(); const y = w.rig.yaw, T = w.lock.stats.locks;
    input.dodgePressed = true; input.lookX = 0; w.step(0); ok("frozen frame: no dodge, no turn", w.c.dodgeT === 0 && Math.abs(w.rig.yaw - y) < 1e-9 && w.lock.stats.locks === T);
}
const old = process.argv.find((a) => a.startsWith("--old="));
if (old) { // 11. differential: no lock, no dodge = the previous controller, bit for bit
    const { CharacterController: Old } = await import(pathToFileURL(old.slice(6)).href);
    let diff = 0, n = 0; const h = (x, z) => Math.sin(x * .05) * 2 + Math.cos(z * .04) * 3;
    const A = world(h), Bw = world(h, Old); let r = 7; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
    let sx = 0, sz = 0, su = false;
    for (let i = 0; i < 20000; i++) {
        if (i % 40 === 0) { sx = Math.round(rnd() * 2 - 1); sz = Math.round(rnd() * 2 - 1); su = rnd() < .6; }
        const j = rnd() < .01, look = (rnd() - .5) * .05, dt = [1 / 144, 1 / 60, 1 / 30][i % 3];
        for (const w of [A, Bw]) { stick(sx, sz); input.surf = su; input.jumpPressed = j; input.jump = true; input.lookX = look; w.step(dt, null); }
        n++; for (const k of ["x", "y", "z"]) if (A.c.position[k] !== Bw.c.position[k]) diff++;
    }
    ok("free movement is identical to the previous controller", diff === 0, { frames: n, diff, moved: +Math.hypot(A.c.position.x, A.c.position.z).toFixed(0) });
}
console.log(fails ? `FAILED ${fails}` : "ALL PASS"); process.exit(fails ? 1 : 0);
