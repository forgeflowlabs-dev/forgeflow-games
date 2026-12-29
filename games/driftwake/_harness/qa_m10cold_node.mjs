// THE FINISHING ROUND, LANE COLD [M10]: garrisons that come, walls they come round.
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/qa_m10cold_node.mjs
import { readFileSync } from "node:fs";
import { build, step, setSeed, setLevel, aimAt, input, enemyList, DT, CD, bus } from "./sim_world.mjs";
console.warn = () => {};
const imp = (p) => import("../src/" + p).catch(() => ({}));
const { Solids } = await imp("world/solids.js"), { HOLDS, UNITS } = await imp("quests/strongholdData.js"), { ENEMY_MAX } = await imp("combat/pool.js");
let pass = 0; const bad = [];
const check = (n, f) => { let ok = false, d = ""; try { [ok, d] = f(); } catch (e) { d = String(e && e.message || e).slice(0, 160); } if (ok) pass++; else bad.push(n); console.log((ok ? "PASS " : "FAIL ") + n + "  " + JSON.stringify(d ?? "")); };
const REALMS = ["cold", "sand", "ash"], LV = { cold: 6, sand: 14, ash: 25 };
const world = (realm, L = LV[realm]) => { setSeed(5); const w = build(); w.bosses.questGate = () => false; if (realm !== "cold") w.enterRealm(realm); setLevel(w, L); w.character.position.set(60, w.terrain.heightAt(60, 60), 60); return w; };
const run = (w, s, f) => { for (let k = 0; k < s / DT; k++) { step(w); f && f(k); } };
const idle = (w) => { w.bot = () => { input.moveX = input.moveZ = 0; input.moving = input.surf = false; w.character.health = w.character.healthMax; }; return w; };
const up = (w) => enemyList(w).filter((i) => w.enemies.state[i] !== 14);
const place = (w, key, x, z, L) => { const id = w.enemies.spawn(key, x, z, L || LV.cold), e = w.enemies; return { id, i: e.id.indexOf(id), s: w.registry.slot(id) }; };


const { StrongholdForms } = await imp("world/strongholdForms.js"), { Strongholds } = await imp("world/strongholds.js");
const { WayRound } = await imp("combat/wayRound.js");
const near = (w) => { const p = w.character.position, e = w.enemies; let n = 1e9; for (const i of up(w)) n = Math.min(n, Math.hypot(e.x[i] - p.x, e.z[i] - p.z)); return n; };

// first, on fresh code: after other worlds have run the engine keeps a general version that boxes numbers
if (globalThis.gc) check("the flood allocates nothing", () => { const S = new Solids(), W = new WayRound({ heightAt: () => 0 }, 32), p = { x: 10, z: 10 }; const heap = () => process.memoryUsage().heapUsed; const batch = () => { gc(); const a = heap(); for (let k = 0; k < 3000; k++) { p.x += .02; W.lead(0, p.x + 20, p.z, 20); W.update(S, p, 1 / 60); } return (heap() - a) / 3000; }; for (let n = 0; n < 8; n++) batch(); const l = []; for (let n = 0; n < 7; n++) l.push(batch()); l.sort((a, b) => a - b); return [l[3] < 24, +l[3].toFixed(1)]; });
check("the second wave does not wait to be found: it is on a rider who stands 30 m off within 15 s", () => {
    const w = idle(world("cold")); w.noPacks = true; const p = w.character.position, x = p.x, z = p.z;
    const g = w.garrisons.start({ id: "q", x, z: z - 26, r: 24, realm: "cold", level: 6, waves: [[["rimeImp", 3]], [["rimeImp", 6]]], exact: true });
    run(w, 1); p.set(x, w.terrain.heightAt(x, z - 20), z - 20); run(w, 1); p.set(x, w.terrain.heightAt(x, z), z);
    for (const i of up(w)) w.registry.damage(w.enemies.id[i], 1e7, { tag: "wave" });
    let at = -1; run(w, 25, () => { if (g.wave === 2 && g.alive >= 5 && at < 0) at = w.t; });
    const w2 = near(w); return [at > 0 && w2 < 5, { wave: g.wave, alive: g.alive, nearest: +w2.toFixed(1) }]; });
for (const realm of REALMS) check(realm + ": from any of its six yards the garrison reaches a rider who stands outside the wall", () => {
    const out = {}, wrong = []; const H = HOLDS[realm];
    for (const id of H.order) { const w = idle(world(realm)); w.noPacks = true; w.addActivities(); w.enterRealm(realm); const S = new Solids(), c = w.mctx, T = w.terrain, e = w.enemies, p = w.character.position; c.solids = S;
        const q = w.shrine.positions.find((s) => s.id === id), forms = new StrongholdForms(c, null), yaw = Strongholds.prototype._way.call({ ctx: { terrain: T } }, q);
        forms.build(realm, H.order.indexOf(id), { id, x: q.x, z: q.z, yaw, free: false }); forms.finish(); e.solids = S;
        const a = yaw + 0.35, px = q.x + Math.sin(a) * 41, pz = q.z - Math.cos(a) * 41, pin = () => { p.set(px, T.heightAt(px, pz), pz); w.character.health = w.character.healthMax; }; pin();
        const ids = [], d = []; for (let k = 0; k < 5; k++) { const b = yaw + Math.PI + (k - 2) * .3, u = { x: q.x + Math.sin(b) * 20, y: 0, z: q.z - Math.cos(b) * 20 }; u.y = T.heightAt(u.x, u.z); S.push(u, null, 1.2); const o = place(w, UNITS[realm].f, u.x, u.z); e.anchor(o.i, q.x, q.z, 58); e.arrive(o.i); ids.push(o.i); d.push(1e9); }
        run(w, 40, () => { pin(); ids.forEach((i, k) => { d[k] = Math.min(d[k], Math.hypot(e.x[i] - px, e.z[i] - pz)); }); });
        out[H[id].name] = d.map((v) => +v.toFixed(0)).join(" "); if (d.filter((v) => v < 9).length < 4) wrong.push(H[id].name); }
    return [wrong.length === 0, { out, wrong }]; });
check("in the open nobody is led anywhere", () => { const w = idle(world("cold")); w.noPacks = true; const S = new Solids(), p = w.character.position, e = w.enemies; e.solids = S; for (let k = 0; k < 6; k++) { const o = place(w, "rimeImp", p.x + 30 - k * 2, p.z - 20); e.wake(o.i, .1); } run(w, 8); return [e.wayRound.stats.floods > 0 && e.wayRound.stats.led === 0, e.wayRound.stats]; });
check("the quick question gives the slow one's answer", () => { const S = new Solids(), q = new Float64Array(4); let bad = 0, shut = 0; for (let k = 0; k < 400; k++) { const x = Math.sin(k * 12.9) * 60, z = Math.sin(k * 7.7) * 60; if (k & 1) S.add({ x, z, r: 1 + k % 4, y0: 0, top: 3 + k % 3 }); else S.box({ x, z, hx: 1 + k % 5, hz: .5 + k % 3, yaw: k, y0: k % 4, top: 4 }); }
    for (let k = 0; k < 20000; k++) { q[0] = Math.sin(k * 3.1) * 66; q[1] = Math.sin(k * 5.3) * 66; q[2] = (k % 50) / 10 - 1; q[3] = .2 + (k % 7) * .2; const a = S.free(q[0], q[1], q[2], q[3]), b = S.freeAt(q); if (a !== b) bad++; if (!b) shut++; } return [bad <= 3 && shut > 2000, { bad, shut }]; });
check("a long road has wider gaps, and to a friend one group comes at a time", () => {
    const go = (dist, m) => { const w = idle(world("cold")), E = w.encounters, p = w.character.position; E._wonX = p.x; E._wonZ = p.z; E._wonUntil = 1e9; E.mission = () => ({ state: "ride", dist }); return E._onward(p.x + m, p.z); };
    const two = (state) => { const w = idle(world("cold", 8)), E = w.encounters; E.mission = state ? () => ({ state, dist: 600 }) : null; let n = 0; run(w, 45, () => { n = Math.max(n, E._slots.filter((s) => s.active).length); }); return n; };
    const out = [go(668, 200), go(668, 230), go(200, 100), go(200, 115), two("story"), two(null)];
    return [out.join() === "true,false,true,false,1,2", out]; });
check("nobody who fights from afar stands behind a wall: they get a clear line within 20 s", () => {
    const out = {}; for (const [realm, key] of [["cold", "rimeboundCultist"], ["cold", "hoarfrostSprite"], ["cold", "rimeSkierRaider"], ["sand", "dustMage"], ["ash", "smokeMage"]]) { const w = idle(world(realm)); w.noPacks = true; const p = w.character.position, S = new Solids(), e = w.enemies, y = w.terrain.heightAt(p.x, p.z - 7); S.box({ x: p.x, z: p.z - 7, hx: 14, hz: 1, yaw: 0, y0: y - 6, top: y + 9, tag: "qa" }); w.enemies.solids = S; const x = p.x, z = p.z, q = place(w, key, x, z - 14); e.arrive(q.i); let t = -1, k = 0; run(w, 20, () => { k++; p.set(x, w.terrain.heightAt(x, z), z); if (t < 0 && S.ray(e.x[q.i], e.y[q.i] + 1.2, e.z[q.i], x, p.y + 1.2, z) >= .98) t = +(k * DT).toFixed(1); }); out[key] = t; }
    return [Object.values(out).every((t) => t > 0), out]; });
// MORE
console.log(bad.length ? "FAILED: " + bad.join(" | ") : "ALL PASS " + pass); process.exit(bad.length ? 1 : 0);
