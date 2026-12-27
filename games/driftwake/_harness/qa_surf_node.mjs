// qa_surf_node.mjs -- the ride on the real ground: climbs, flow, leaps, landings.
//   node --import ./_harness/node_three_register.mjs ./_harness/qa_surf_node.mjs [--src=<src dir>] [--stats]
import * as THREE from "three";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
const HERE = dirname(fileURLToPath(import.meta.url)), HD = join(HERE, "_wa_heights");
const a = process.argv.find((x) => x.startsWith("--src="));
const SRC = a ? a.slice(6) : join(HERE, "..", "src");
const mod = (p) => import(pathToFileURL(join(SRC, p)).href);
const META = JSON.parse(readFileSync(join(HD, "meta.json"), "utf8")), H = {};
for (const r of ["cold", "sand", "ash"]) { const b = readFileSync(join(HD, r + ".f32")); H[r] = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); }
globalThis.document = { getElementById: () => null };
const { Heightfield } = await mod("terrain/heightfield.js");
delete globalThis.document;
const { input } = await mod("core/input.js");
const { CharacterController } = await mod("character/controller.js");
const { stormEdge } = await mod("character/stormEdge.js").catch(() => ({}));
const hf = Object.create(Heightfield.prototype);
hf.origin = new THREE.Vector2(META.cold.originX, META.cold.originZ);
hf.size = META.cold.size; hf.cpuRes = META.cold.res; hf.cpuTexel = META.cold.texel;
const real = { heightAt: (x, z) => hf.heightAt(x, z), normalAt: (x, z, o) => hf.normalAt(x, z, o) };
const I = { surf: true, moveZ: 1, moveX: 0, jumpPressed: false, jump: false, dodgePressed: false, sprint: false };
for (const k in I) Object.defineProperty(input, k, { configurable: true, get: () => I[k], set: () => {} });
const rig = { yaw: 0, addTrauma() {}, getFlatForward(o) { return o.set(Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }, getFlatRight(o) { return o.set(Math.cos(this.yaw), 0, Math.sin(this.yaw)); } };
const plane = (f) => ({ heightAt: (x) => f(x), normalAt: (x, z, o) => { const e = 0.25, d = (f(x + e) - f(x - e)) / (2 * e); return o.set(-d, 1, 0).normalize(); } });
const rider = (T, x, z, yaw, v) => { const c = new CharacterController(T); c.position.set(x, T.heightAt(x, z), z); c.groundY = c.position.y; c.facing = rig.yaw = yaw; if (v) { c.surf = 1; c.speed = v; c.velocity.set(Math.sin(yaw) * v, 0, -Math.cos(yaw) * v); } return c; };
let fails = 0, n = 0;
const check = (name, ok, got) => { n++; if (!ok) fails++; console.log((ok ? "PASS " : "FAIL ") + name + (got === undefined ? "" : "  " + JSON.stringify(got))); };
const r2 = (v) => Math.round(v * 100) / 100;

/** 24 headings a realm, 40 s each from 60 m out, weaving. */
const stats = {};
for (const realm of ["cold", "sand", "ash"]) {
    hf.heightCPU = H[realm];
    let t = 0, slow = 0, crawlMax = 0, sum = 0, leaps = [], clean = 0, hops = 0, under = 0, impact = 0, top = 0, apex = 0;
    for (let k = 0; k < 24; k++) {
        const th = k / 24 * Math.PI * 2, c = rider(real, Math.cos(th) * 60, Math.sin(th) * 60, th * 2.7, 13.6);
        let crawl = 0, was = false, air = 0;
        for (let i = 0; i < 2400; i++) {
            rig.yaw = th * 2.7 + Math.sin(i / 60 * 0.7) * 0.6 + i / 60 * 0.12;
            c.update(1 / 60, rig);
            t++; sum += c.speed; if (c.speed > top) top = c.speed;
            if (c.speed < 7) { slow++; crawl++; if (crawl > crawlMax) crawlMax = crawl; } else crawl = 0;
            if (c.airborne) { air++; if (c.airHeight > apex) apex = c.airHeight; if (c.position.y < hf.heightAt(c.position.x, c.position.z) - 0.05) under++; }
            if (was && !c.airborne) { leaps.push(air / 60); if (air < 9) hops++; air = 0; if (c.cleanLand) clean++; if (c.landImpact > 0.9) impact++; }
            was = c.airborne;
        }
    }
    leaps.sort((p, q) => p - q);
    stats[realm] = { mean: r2(sum / t), top: r2(top), slowPct: r2(100 * slow / t), crawlMaxS: r2(crawlMax / 60), leapsPerMin: r2(leaps.length / (t / 3600)),
        airMedS: r2(leaps[leaps.length >> 1] || 0), airMaxS: r2(leaps[leaps.length - 1] || 0), apexM: r2(apex), clean, hops, hard: impact, under };
    console.log("RIDE " + realm + " " + JSON.stringify(stats[realm]));
}
if (process.argv.includes("--stats")) process.exit(0);

for (const g of [0.5, 0.9, 1.2]) {
    const c = rider(plane((x) => g * x), 0, 0, Math.PI / 2, 0);
    for (let i = 0; i < 360; i++) c.update(1 / 60, rig);
    check("S1 a climb of " + g + " from rest settles well above a run", c.speed > 7.5 && c.speed < 9, r2(c.speed));
}
{   // a valley: down 20 m of fall, up the other side, with and without the drop
    const T = plane((x) => (x < 0 ? -0.5 * x : 0.5 * x)), c = rider(T, -40, 0, Math.PI / 2, 13.6), d = rider(T, 0.5, 0, Math.PI / 2, 13.6);
    while (c.position.x < 0) c.update(1 / 60, rig);
    const f = c.flow; let i = 0;
    for (; c.position.x < 22 && i < 600; i++) c.update(1 / 60, rig);
    while (d.position.x < 22) d.update(1 / 60, rig);
    check("S2 a descent stores flow and the next climb spends it", f > 0.8 && c.flow < f && c.speed > d.speed + 3, [r2(f), r2(c.flow), r2(c.speed), r2(d.speed)]);
}
{   const c = rider(plane(() => 0), 0, 0, 0, 13.6); let air = 0;
    for (let i = 0; i < 600; i++) { c.update(1 / 60, rig); if (c.airborne) air++; }
    check("S3 level top speed is the owner's 13.65 and level ground never throws", c.speed <= 13.65 && c.speed > 13.5 && air === 0, [r2(c.speed), air]); }
{   const crest = plane((x) => (x < 0 ? 0.45 * x : -0.45 * x)), c = rider(crest, -4, 0, Math.PI / 2, 13.6); let air = 0, clean = false, thrown = false;
    for (let i = 0; i < 180; i++) { c.update(1 / 60, rig); if (c.airborne) { air++; thrown = thrown || c.thrown; } if (c.cleanLand) clean = true; }
    check("S4 a crest throws the board and the far side lands clean", thrown && air / 60 > 0.45 && air / 60 < 2.5 && clean, [r2(air / 60), clean]); }
{   const crest = plane((x) => (x < 0 ? 0.45 * x : -0.45 * x)), fly = (press) => { const c = rider(crest, -4, 0, Math.PI / 2, 13.6); let air = 0; for (let i = 0; i < 240; i++) { I.jump = press; I.jumpPressed = press && c.airborne && air === 3; c.update(1 / 60, rig); if (c.airborne) air++; else if (air) break; } I.jump = I.jumpPressed = false; return r2(air / 60); };
    const x = fly(false), y = fly(true); check("S11 a jump right at the lip flies further than the throw alone", x > 0.6 && y > x + 0.15, [x, y]); }
{   const flat = plane(() => 0), mods = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : 1) });
    const top = (m) => { const c = rider(flat, 0, 0, 0, 13.6); c.mods = m; for (let i = 0; i < 600; i++) c.update(1 / 60, rig); return c.speed; };
    const leap = (m) => { const c = rider(flat, 0, 0, 0, 13.6); c.mods = m; let up = 0; for (let i = 0; i < 120; i++) { I.jump = i < 40; I.jumpPressed = i === 5; c.update(1 / 60, rig); up = Math.max(up, c.airHeight); } I.jump = I.jumpPressed = false; return up; };
    const a = top(mods({})), b = top(mods({ surfSpeed: 1.1 })), p = leap(mods({})), q = leap(mods({ surfJumpVel: Math.sqrt(1.4) }));
    check("S12 relics and boons still reach the ride: 10% more speed, 40% more jump height", Math.abs(b / a - 1.1) < 0.02 && Math.abs(q / p - 1.4) < 0.08, [r2(a), r2(b), r2(p), r2(q)]); }
{   const T = plane((x) => 0.4 * x), hop = (S) => { const c = rider(S, 0, 0, Math.PI / 2, 9); I.jump = I.jumpPressed = true; c.update(1 / 60, rig); I.jumpPressed = false; let m = 0, k = 1; while (c.airborne && k < 300) { c.update(1 / 60, rig); m = Math.max(m, c.airHeight); k++; } I.jump = false; return [r2(m), r2(k / 60)]; };
    const u = hop(T), f = hop(plane(() => 0)), d = hop(plane((x) => -0.4 * x));
    check("S5 a jump is the same height up, level and down", Math.abs(u[0] - f[0]) < 0.12 && Math.abs(d[0] - f[0]) < 0.12, [u, f, d]); }
{   const c = rider(plane(() => 0), 0, 0, 0, 13.6), x = c.position.z; I.jump = I.jumpPressed = true; c.update(0, rig); c.update(0, rig); I.jump = I.jumpPressed = false;
    check("S6 held time takes off but does not move or land", c.airborne && c.position.z === x && !c.landed, [c.airborne]); }
for (const off of [0, 0.5, 1.2]) {   // ride into the storm wall: the ride runs on, along it
    hf.heightCPU = H.cold;
    const T = Object.assign({ edge01: (x, z) => hf.edge01(x, z), clampToPlayArea: (v) => hf.clampToPlayArea(v) }, plane(() => 0));
    const c = rider(T, 480, 0, Math.PI / 2 + off, 13.6); let low = 99, r = 0, turn = 0, y0 = rig.yaw;
    for (let i = 0; i < 1500; i++) { const y = rig.yaw; c.update(1 / 60, rig); stormEdge(c, rig, T, 1 / 60); T.clampToPlayArea(c.position); if (i > 60) low = Math.min(low, c.speed); r = Math.max(r, Math.hypot(c.position.x, c.position.z)); turn = Math.max(turn, Math.abs(rig.yaw - y) * 60); }
    check("S9 the storm wall bends a ride and does not stop it (" + off + ")", low > 9 && r < 640 && turn < 2.7, [r2(low), r2(r), r2(turn)]);
    const w = rider(T, 590, 0, Math.PI / 2, 0), x0 = w.position.x; I.surf = false; I.moveZ = 0;
    for (let i = 0; i < 180; i++) { w.update(1 / 60, rig); stormEdge(w, rig, T, 1 / 60); } I.surf = true; I.moveZ = 1;
    check("S10 standing in the storm moves nobody", Math.abs(w.position.x - x0) < 1e-6);
}
for (const r in stats) {
    const s = stats[r];
    check("S7 " + r + ": no ride crawls for long, no stutter hops, never under the ground", s.crawlMaxS < 2.5 && s.hops <= 3 && s.under === 0, [s.crawlMaxS, s.hops, s.under]);
    check("S8 " + r + ": crests throw you now and then, not all the time", s.leapsPerMin >= 1 && s.leapsPerMin <= 14, s.leapsPerMin);
}
console.log(n - fails + "/" + n + (fails ? " FAIL" : " PASS"));
process.exit(fails ? 1 : 0);
