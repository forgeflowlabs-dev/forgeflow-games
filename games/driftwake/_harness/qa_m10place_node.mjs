// qa_m10place_node.mjs -- the PLACE lane, headless: what looks solid is solid, nobody is
// trapped, a stronghold opens when it should, each land has its own forms and its own sound.
//
//   node --import ./_harness/node_three_register.mjs ./_harness/qa_m10place_node.mjs
//
// REAL: solids, landmarks, field, stronghold / shrine / box / gate sculptures, the
// sound table, all on the game's exported heightfields. STUBBED: the GPU side.
// The slip-through test does not ask the solids: it walks a body into the thing from
// eight sides and tests its path against the triangles that are DRAWN.
// DW_OLD=1 runs that test on a source without solids.js (its own pushOut): the red proof.
import * as THREE from "three";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { installDom } from "./node_dom_shim.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), SRC = join(HERE, "../src"), HD = join(HERE, "_wa_heights");
installDom();
let bad = 0, good = 0;
const ok = (c, what) => { if (c) { good++; console.log("  ok   " + what); } else { bad++; console.log("  FAIL " + what); } };
const has = (p) => existsSync(join(SRC, p)), imp = (p) => import("../src/" + p);
const LANDS = ["cold", "sand", "ash"], DT = 1 / 60;

const META = JSON.parse(readFileSync(join(HD, "meta.json"), "utf8"));
const { Heightfield } = await imp("terrain/heightfield.js");
(await imp("shaders/registry.js")).registerShaders();
const { Landmarks } = await imp("world/landmarks.js");
const { WorldField } = await imp("world/wondersField.js");
const OLD = !has("world/solids.js");
let seed = 12345;
const rnd = () => { seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9 | 0; return ((seed >>> 8) & 0xffffff) / 0x1000000; };

function ground(r) {
    const hf = Object.create(Heightfield.prototype), b = readFileSync(join(HD, r + ".f32"));
    hf.origin = new THREE.Vector2(META.cold.originX, META.cold.originZ);
    hf.size = META.cold.size; hf.cpuRes = META.cold.res; hf.cpuTexel = META.cold.texel;
    hf.heightCPU = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    return { heightAt: (x, z) => hf.heightAt(x, z), edge01: (x, z) => Math.max(0, Math.hypot(x, z) - 560) / 60, rebakeCount: 0 };
}
const crystalsStub = () => ({ material: { uniforms: {} }, meshes: [], scene: { add() {} }, shadows: { registerCaster() {}, makeCasterMaterial: () => ({ dispose() {} }) } });
const SHR = [[-138, -329.6], [148, -313.6], [315, -18.5], [172, 276.6], [-170, 340.6], [-337, 13.5]], IDS = ["shrine_sw", "shrine_se", "shrine_e", "shrine_ne", "shrine_nw", "shrine_w"];

async function world(r) {
    const terrain = ground(r), crystals = crystalsStub();
    const shrine = { positions: [{ x: 5, y: 0, z: 5.5 }, ...SHR.map((p) => ({ x: p[0], y: 0, z: p[1] }))], update() {}, setFree() {} };
    for (const p of shrine.positions) p.y = terrain.heightAt(p.x, p.z);
    const landmarks = new Landmarks(terrain, crystals, shrine);
    const ctx = { terrain, crystals, shrine, landmarks, bus: null, bounties: { list: () => [] }, living: null };
    if (!OLD) { const { Solids } = await imp("world/solids.js"); ctx.solids = new Solids(); landmarks.setSolids(ctx.solids); }
    landmarks.setRealm(r);
    for (let i = 0; i < 400; i++) landmarks.update(DT);
    const field = new WorldField(ctx); field.setRealm(r);
    for (const _ of field.build()) void _;
    return { ctx, terrain, landmarks, field };
}

/* ---------------------------------------------- the drawn triangles, on a grid */
class Tris {
    constructor() { this.g = new Map(); this.n = 0; }
    add(P, I, n, N, skip) {
        for (let i = 0; i + 2 < n; i += 3) {
            const a = I[i] * 4, b = I[i + 1] * 4, c = I[i + 2] * 4;
            if (a === b || b === c || (skip && skip[a >> 2])) continue;
            if (N && N[a + 3] > 1 && N[b + 3] > 1) continue;          // cloth, things that hover: soft
            const t = [P[a], P[a + 1], P[a + 2], P[b], P[b + 1], P[b + 2], P[c], P[c + 1], P[c + 2]];
            if (Math.abs(t[0]) > 700) continue;
            const x0 = Math.floor(Math.min(t[0], t[3], t[6]) / 2), x1 = Math.floor(Math.max(t[0], t[3], t[6]) / 2), z0 = Math.floor(Math.min(t[2], t[5], t[8]) / 2), z1 = Math.floor(Math.max(t[2], t[5], t[8]) / 2);
            for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) { const k = x * 4096 + z; let l = this.g.get(k); if (!l) this.g.set(k, l = []); l.push(t); }
            this.n++;
        }
    }
    /** How many drawn surfaces the step from p to q goes through. */
    cross(px, py, pz, qx, qy, qz) {
        const dx = qx - px, dy = qy - py, dz = qz - pz;
        if (dx * dx + dz * dz < 1e-12) return 0;
        const ca = Math.floor(px / 2) * 4096 + Math.floor(pz / 2), cb = Math.floor(qx / 2) * 4096 + Math.floor(qz / 2);
        let n = this._in(this.g.get(ca), px, py, pz, dx, dy, dz);
        if (cb !== ca) n += this._in(this.g.get(cb), px, py, pz, dx, dy, dz);
        return n;
    }
    /** Is this point under or in drawn stone? (nothing over it: it is open ground) */
    under(x, y, z) { return this._in(this.g.get(Math.floor(x / 2) * 4096 + Math.floor(z / 2)), x, y, z, 1e-4, 90, 1e-4) > 0; }
    _in(l, ox, oy, oz, dx, dy, dz) {
        if (!l) return 0;
        let n = 0;
        for (const t of l) {
            const ax = t[3] - t[0], ay = t[4] - t[1], az = t[5] - t[2], bx = t[6] - t[0], by = t[7] - t[1], bz = t[8] - t[2];
            const px = dy * bz - dz * by, py = dz * bx - dx * bz, pz = dx * by - dy * bx, det = ax * px + ay * py + az * pz;
            if (Math.abs(det) < 1e-9) continue;
            const sx = ox - t[0], sy = oy - t[1], sz = oz - t[2], u = (sx * px + sy * py + sz * pz) / det;
            if (u < 0 || u > 1) continue;
            const qx = sy * az - sz * ay, qy = sz * ax - sx * az, qz = sx * ay - sy * ax, v = (dx * qx + dy * qy + dz * qz) / det;
            if (v < 0 || u + v > 1) continue;
            const s = (bx * qx + by * qy + bz * qz) / det;
            if (s >= 0 && s <= 1) n++;
        }
        return n;
    }
}

/* ---------------------------------------------- a body with the game's own speeds */
const EYE = [0.7, 1.05, 1.45];
/** Drive at (tx, tz) from direction a; push(c, rig) is the game's stone. */
function drive(W, tri, push, tx, tz, a, mode, back) {
    const T = W.terrain, sp = mode === "surf" ? 13.65 : mode === "jump" ? 7 : 5.2, x0 = tx - Math.sin(a) * back, z0 = tz + Math.cos(a) * back;
    const c = { position: new THREE.Vector3(x0, T.heightAt(x0, z0), z0), velocity: new THREE.Vector3(Math.sin(a) * sp, 0, -Math.cos(a) * sp), facing: a, surf: mode === "surf" ? 1 : 0, airborne: false, airHeight: 0, vertVel: 0, groundY: 0, lockYaw: null, terrain: T };
    const rig = { yaw: a, addTrauma() {} };
    push(c, rig, true);
    let inside = 0, deepest = 0, thin = 0, len = 0;
    const secs = (back + 6) / sp + 0.6, chord = EYE.map(() => -1), enter = [];
    for (let i = 0; i < secs * 60; i++) {
        const f = mode === "surf" ? rig.yaw : a, k = 1 - Math.exp(-DT * 4);
        c.velocity.x += (Math.sin(f) * sp - c.velocity.x) * k; c.velocity.z += (-Math.cos(f) * sp - c.velocity.z) * k;
        if (mode === "jump" && !c.airborne && i % 50 === 20) { c.airborne = true; c.vertVel = 6; }
        if (c.airborne) { c.vertVel -= 16 * DT; c.airHeight += c.vertVel * DT; if (c.airHeight <= 0) { c.airHeight = 0; c.airborne = false; c.vertVel = 0; } }
        const px = c.position.x, py = c.position.y, pz = c.position.z;
        c.position.x += c.velocity.x * DT; c.position.z += c.velocity.z * DT;
        c.position.y = T.heightAt(c.position.x, c.position.z) + c.airHeight;
        push(c, rig, false);
        c.position.y = Math.max(c.position.y, T.heightAt(c.position.x, c.position.z));
        const step = Math.hypot(c.position.x - px, c.position.z - pz); len += step;
        for (let e = 0; e < 3; e++) {
            const n = tri.cross(px, py + EYE[e], pz, c.position.x, c.position.y + EYE[e], c.position.z);
            if (chord[e] >= 0) chord[e] += step;
            if (n & 1) { if (chord[e] < 0) { chord[e] = 0; enter[e] = [px.toFixed(2), pz.toFixed(2), (py - T.heightAt(px, pz)).toFixed(1), W.ctx.solids ? W.ctx.solids._deepest(px, py, pz, 0.38).toFixed(2) : "", i]; } else { if (chord[e] > 0.35) { inside++; if (process.env.DBG && !push.ghost) console.log("    in", mode, "aim", tx.toFixed(1), tz.toFixed(1), "eye", e, "at", px.toFixed(1), pz.toFixed(1), "up", (c.position.y - T.heightAt(c.position.x, c.position.z)).toFixed(1), "chord", chord[e].toFixed(2), "from", enter[e].join(" ")); } else thin++; deepest = Math.max(deepest, chord[e]); chord[e] = -1; } }
        }
    }
    for (const q of chord) if (q > 0.35) { inside++; deepest = Math.max(deepest, q); }
    return { inside, deepest, thin, c, rig };
}
function pusher(W) {
    if (OLD) return (c, rig, first) => { if (!first) { W.landmarks.pushOut(c.position, c.velocity); W.field._t += DT; W.field.pushOut(c.position, c.velocity); } };
    const Z = W.ctx.solids;
    return (c, rig, first) => { if (first) Z._last.fill(NaN); Z.mover(c, rig, DT); };
}
const MODES = ["foot", "surf", "jump"];
function assault(W, tri, list, back, ghost) {
    const push = ghost ? Object.assign(() => {}, { ghost }) : pusher(W); const Z = W.ctx.solids; let n = 0, hit = 0, deep = 0, thin = 0; const who = {};
    for (const q of list) for (const m of MODES) for (let k = 0; k < 8; k++) {
        // start on open ground, further out if a neighbour stands there
        const a = k * Math.PI / 4 + 0.13; let b = back, sx = 0, sz = 0;
        for (; b < back + 14; b += 1.5) { sx = q.x - Math.sin(a) * b; sz = q.z + Math.cos(a) * b; if (!tri.under(sx, W.terrain.heightAt(sx, sz) + 0.3, sz) && (!Z || Z.free(sx, sz, W.terrain.heightAt(sx, sz), 0.4))) break; }
        if (b >= back + 14) continue;
        const o = drive(W, tri, push, q.x, q.z, a, m, b);
        n++; thin += o.thin; if (o.inside) { hit++; who[q.what] = (who[q.what] || 0) + 1; } deep = Math.max(deep, o.deepest);
    }
    return { n, hit, deep, thin, who };
}

/* ================================================================ every land */
const SHAPES = {};
for (const r of LANDS) {
    console.log(r);
    const W = await world(r), { landmarks: L, field: F, terrain: T, ctx } = W, tri = new Tris();
    tri.add(L._aP.array, L._aI.array, L._geo.drawRange.count, L._aN.array);
    // loose stones and poles give way (checked below): they are not part of what stands
    const skip = new Uint8Array(F._P.array.length / 4), NF = F._I.array.length;
    if (F.loose) for (let i = 0; i < F.looseN; i++) skip.fill(1, F.loose[i * 6 + 4], F.loose[i * 6 + 4] + F.loose[i * 6 + 5]);
    tri.add(F._P.array, F._I.array, NF, F._N.array, skip);
    // where the drawn stone meets the ground at knee height: aim there
    const marks = [];
    for (const i of L.instances) if (i.realm === r) {
        const pts = L._solid ? [] : [];
        for (let q = 0; q < L._solidN; q++) { const x = L._solid[q * 4], z = L._solid[q * 4 + 1]; if (Math.hypot(x - i.x, z - i.z) < (i.radius || 20)) pts.push([x, z]); }
        for (let q = 0; q < Math.min(6, pts.length); q++) { const p = pts[Math.floor(q * pts.length / Math.min(6, pts.length))]; marks.push({ x: p[0], z: p[1], what: i.label || i.type || "wonder" }); }
    }
    const a = assault(W, tri, marks, 9), none = assault(W, tri, marks.slice(0, 12), 9, true);
    ok(none.hit > none.n * 0.3, `${r}: control: with the stone switched off the same rides are caught going in (${none.hit} of ${none.n}, ${tri.n} triangles)`);
    ok(a.hit <= a.n * 0.01 && marks.length > 40, `${r}: landmarks: ${a.hit} of ${a.n} rides went into drawn stone (deepest ${a.deep.toFixed(2)} m, ${a.thin} brushed a thin edge) ${JSON.stringify(a.who)}`);
    const items = F.items.filter((t, i) => i % 3 === 0).map((t) => ({ x: t[0], z: t[1], what: t[7] }));
    const b = assault(W, tri, items, 7);
    ok(b.hit <= b.n * 0.01, `${r}: field: ${b.hit} of ${b.n} rides went into drawn stone (deepest ${b.deep.toFixed(2)} m, ${b.thin} brushed) ${JSON.stringify(b.who)}`);
    if (F.looseN) {
        let stay = 0, n = 0; F._dt = DT;
        const from = ctx.character;
        for (let i = 0; i < F.looseN; i += 5) {
            const o = i * 6; if (F.loose[o + 3] <= 0) continue;
            const x = F.loose[o], z = F.loose[o + 1]; n++;
            ctx.character = { position: new THREE.Vector3(x - 2, 0, z), velocity: new THREE.Vector3(5, 0, 0), airborne: false };
            for (let q = 0; q < 50; q++) { const p = ctx.character.position; p.x += 5 * DT; p.y = T.heightAt(p.x, p.z); F._knock(); }
            for (let q = 0; q < 150; q++) { ctx.character.velocity.x = 0; F._knock(); }
            if (F.loose[o + 3] > 0) stay++;
        }
        ctx.character = from;
        ok(stay === 0, `${r}: ${n} loose stones and poles walked into, ${stay} did not give way`);
    }
    if (OLD) continue;

    const { StrongholdForms, sculptHold } = await imp("world/strongholdForms.js"), { FormMesh, FormSculpt } = await imp("world/formMesh.js"), PF = await imp("world/placeForms.js"), { HOLDS } = await imp("quests/strongholdData.js");
    const Z = ctx.solids, holds = new StrongholdForms(ctx, null), S = new FormSculpt(), hash = {};
    // ---- the strongholds
    HOLDS[r].order.forEach((id, i) => { const k = IDS.indexOf(id), p = SHR[k]; if (k >= 0) holds.build(r, i, { id, x: p[0], z: p[1], yaw: k * 1.1, free: false }); });
    holds.finish();
    const ht = new Tris(), aim = [];
    ok(holds.list.length === 6 && holds.list.every((h) => h.built && h.gates.length === 1 && h.torches.length === 4), r + ": six holds stand, each with a gate and four fires");
    for (const h of holds.list) {
        const g = h.form.geo; ht.add(g.attributes.position.array, g.index.array, h.form.count, g.attributes.aN.array);
        const ds = [].concat(...h.form._defs);
        for (let q = 0; q < 26; q++) { const d = ds[Math.floor(q * ds.length / 26)]; aim.push({ x: d.x, z: d.z, what: h.id }); }
    }
    const c = assault(W, ht, aim, 8);
    ok(c.hit <= c.n * 0.01, `${r}: strongholds: ${c.hit} of ${c.n} rides went into drawn stone (deepest ${c.deep.toFixed(2)} m, ${c.thin} brushed) ${JSON.stringify(c.who)}`);
    const need = { chains: (h) => h.pillars.length === 3, bell: (h) => !!h.bell, ledges: (h) => h.ledges.length === 4 };
    ok(holds.list.every((h) => !need[h.twist] || need[h.twist](h)), r + ": pillars, bell and watch ledges stand where the fight needs them (" + holds.list.map((h) => h.twist).join(" ") + ")");
    // straight in at the gate: shut it holds, open it lets a rider through to the stone
    const push = pusher(W); let shut = 0, open = 0, nobody = 0, least = 99;
    const into = (h) => { const q = h.gates[0], ax = Math.atan2(h.x - q.x, -(h.z - q.z)), o = drive(W, ht, push, q.x, q.z, ax, "foot", 8); return (o.c.position.x - q.x) * Math.sin(ax) - (o.c.position.z - q.z) * Math.cos(ax); };
    for (const h of holds.list) { if (into(h) < 0.2) shut++; h.openGate(); for (let i = 0; i < 240; i++) holds.update(DT); if (into(h) > 4) open++; }
    ok(shut === 6 && open === 6, `${r}: a shut gate holds (${shut} of 6), an open one lets him in (${open} of 6)`);
    // nobody is trapped: let loose anywhere in a yard or a landmark, riding on, he is well away in 5 s
    const Q = holds.list.map((h) => [h.x, h.z, 27]).concat(L.instances.filter((i) => i.realm === r).map((i) => [i.x, i.z, i.radius || 18]));
    let tries = 0;
    for (const [x, z, R] of Q) for (let k = 0; k < 14; k++) {
        const u = rnd() * 6.283, d = R * Math.sqrt(rnd()), px = x + Math.cos(u) * d, pz = z + Math.sin(u) * d;
        if (!Z.free(px, pz, T.heightAt(px, pz), 0.4)) continue;
        for (const m of ["foot", "surf"]) {
            tries++;
            // on foot a stuck player turns: eight headings, the best counts
            let best = 0;
            for (let e = 0; e < (m === "surf" ? 1 : 8) && best < 3; e++) { const h = rnd() * 6.283, o = drive(W, ht, push, px, pz, h, m, 0); best = Math.max(best, Math.hypot(o.c.position.x - px, o.c.position.z - pz)); if (m === "surf" && best < 3) { const o2 = drive(W, ht, push, px, pz, h + 2.1, m, 0); best = Math.max(best, Math.hypot(o2.c.position.x - px, o2.c.position.z - pz)); } }
            least = Math.min(least, best); if (best < 1.5) nobody++;
        }
    }
    ok(nobody === 0, `${r}: nobody is trapped (${tries} starts among the stones, least way made ${least.toFixed(1)} m)`);
    for (const h of holds.list) h.release(true);
    for (let i = 0; i < 60; i++) holds.update(DT);
    ok(holds.list.every((h) => h.storm === 0 && h.free && h.form.own.value === 1), r + ": freed, the storm is gone and the cloth is yours");
    const bodies = Z.n; holds.clear();
    ok(Z.n < bodies && !Z.list().some((q) => q.tag === "stronghold"), r + ": a hold that leaves takes its stone with it");

    // ---- shrine, boxes and gate: solid, and this land's own shape
    for (const [name, build] of [["shrine", PF.SHRINE[r]], ["box", (s) => PF.CACHE[r](s, 1, 1)], ["gate", PF.PORTAL[r]]]) {
        S.reset(); build(S);
        let h = S.pos.length; for (let i = 0; i < S.pos.length; i += 7) h = Math.imul(h ^ Math.round(S.pos[i] * 100), 16777619) >>> 0;
        hash[name] = h;
        const form = new FormMesh(ctx, { name: "t" }), x = 400, z = 200;
        form.stand(S, x, z, 0.4); form.upload();
        const tt = new Tris(); tt.add(form.geo.attributes.position.array, form.geo.index.array, form.count, form.geo.attributes.aN.array);
        const o = assault(W, tt, name === "gate" ? [[-1, 0], [1, 0]].map((q) => ({ x: x + q[0] * (PF.GATE.HALF + 0.6) * Math.cos(0.4), z: z + q[0] * (PF.GATE.HALF + 0.6) * Math.sin(0.4), what: name })) : [{ x, z, what: name }], 6);
        ok(o.hit === 0, `${r}: ${name}: ${o.hit} of ${o.n} rides went in (deepest ${o.deep.toFixed(2)} m)`);
        if (name === "gate") { const g = drive(W, tt, push, x, z, Math.PI + 0.4, "surf", 7); ok(Math.hypot(g.c.position.x - x, g.c.position.z - z) > 4, r + ": the gate can be ridden through"); }
        form.dispose();
    }
    SHAPES[r] = hash;
    sculptHold(S, r, 0, "bell"); let h = 0; for (let i = 0; i < S.pos.length; i += 11) h = Math.imul(h ^ Math.round(S.pos[i] * 100), 16777619) >>> 0; hash.hold = h;
}
if (!OLD) {
    console.log("lands and sound");
    for (const k of ["shrine", "box", "gate", "hold"]) ok(new Set(LANDS.map((r) => SHAPES[r][k])).size === 3, "each land has its own " + k + ", not a tint of one");
    const code = ["world/shrine.js", "world/portal.js", "world/caches.js"].filter((f) => /buildCrystalLattice|cacheFragment/.test(readFileSync(join(SRC, f), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "")));
    ok(code.length === 0, "no ice crystal left in shrine, gate or boxes " + code);
    const { EVENTS, LANDED, COMMON } = await imp("audio/soundTable.js"), dir = join(HERE, "../assets/sfx/set"), files = new Set(readdirSync(dir));
    const want = []; for (const s in LANDED) for (const r of LANDS) for (let i = 0; i < LANDED[s]; i++) want.push(`${s}_${r}_${i}.ogg`); for (const s in COMMON) for (let i = 0; i < COMMON[s]; i++) want.push(`${s}_${i}.ogg`);
    ok(want.every((f) => files.has(f)), want.length + " recordings named by the table are on disk " + want.filter((f) => !files.has(f)).slice(0, 5));
    ok(Object.entries(EVENTS).every(([, e]) => (e.set ? e.set in LANDED || e.set in COMMON : !!e.synth)), "every event has a recording or is made on the spot");
    ok(want.reduce((a, f) => a + statSync(join(dir, f)).size, 0) < 5e6, "the set stays under 5 MB");
    const names = new Set(); const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith(".js")) for (const m of readFileSync(p, "utf8").matchAll(/(?:sfx|F)\.(?:trigger|loopStart)\("([a-z_]+)"/g)) names.add(m[1]); } }; walk(SRC);
    ok([...names].every((n) => EVENTS[n]), names.size + " sounds asked for in the code are all in the table " + [...names].filter((n) => !EVENTS[n]));
    const { sfx } = await imp("audio/sfx.js"); const took = []; let t = 0;
    const node = () => new Proxy(function () {}, { get: (o, k) => (k === "connect" ? (d) => d : k === "value" ? 0 : k === Symbol.toPrimitive ? () => 0 : node()), set: () => true, apply: () => node() });
    const actx = { state: "running", get currentTime() { return t; }, createBufferSource: () => { const o = node(); return new Proxy(o, { set: (q, k, v) => { if (k === "buffer") took.push(v.name); return true; } }); } };
    sfx.ctx = actx; sfx.master = node(); sfx.voices = Array.from({ length: 8 }, () => ({ p: node(), f: node(), g: node(), src: null, until: 0, pri: -1, at: 0 }));
    for (const f of want) sfx._buffers.set(f.slice(0, -4), { duration: 0.4, name: f.slice(0, -4) });
    for (let i = 0; i < 40; i++) { t += 0.4; sfx.trigger("spell_bolt"); }
    ok(took.length === 40 && took.every((n, i) => !i || n !== took[i - 1]) && new Set(took).size === 4, "forty bolts: never the same take twice running, all four used");
    took.length = 0; sfx.land = "ash"; t += 1; sfx.trigger("spell_bolt"); ok(/_ash_/.test(took[0]), "in Ash his bolt is Ash's own recording");
    took.length = 0; t += 1; for (let i = 0; i < 12; i++) sfx.trigger("windup_l", 3, 0, 3), t += 0.13; const st = sfx.voices.filter((v) => v.pri === 3).length; for (let i = 0; i < 30; i++) { t += 0.001; sfx.trigger("death_s", 2, 0, 2); t += 0.05; }
    ok(st > 0 && sfx.voices.some((v) => v.pri === 3 || v.until <= t), "small sounds do not take a warning's voice");
    ok(sfx.trigger("hit_bolt", 0, 0, 500) === false, "what is out of earshot is not played");
}
if (!OLD) {
    // ---- what is ridden stays open: trials, glide lines, leaps, and a place to stand at every box
    const W = await import("./sim_world.mjs"), { WakeTrials } = await imp("world/trials.js"), { LivingWorld } = await imp("world/wonders.js"), { Solids } = await imp("world/solids.js"), { StrongholdForms } = await imp("world/strongholdForms.js"), { HOLDS } = await imp("quests/strongholdData.js");
    const w = W.build(); w.addActivities(); w.noPacks = true;
    const c = w.mctx, Z = c.solids = new Solids(), T = w.terrain; c.landmarks.setSolids(Z);
    c.trials = new WakeTrials(c); const lw = new LivingWorld(c), holds = new StrongholdForms(c, null), R = lw.ride;
    const open = (x, z, r = 0.6) => Z.free(x, z, T.heightAt(x, z), r);
    for (const r of LANDS) {
        w.enterRealm(r); c.trials.setRealm(r); lw.setRealm(r); holds.clear();
        HOLDS[r].order.forEach((id, i) => { const q = w.shrine.positions.find((e) => e.id === id) || (IDS.indexOf(id) >= 0 ? { x: SHR[IDS.indexOf(id)][0], z: SHR[IDS.indexOf(id)][1] } : null); if (q) holds.build(r, i, { id, x: q.x, z: q.z, yaw: Math.atan2(-q.x, q.z), free: false }); });
        holds.finish();
        for (let i = 0; (!lw.ready || i < 40) && i < 1500; i++) { c.landmarks.update(1 / 30); w.caches.update(1 / 30); c.trials.update(1 / 30); lw.update(1 / 30); }
        let n = 0; const shut = {}; const no = (k, x, z) => { Z._deepest(x, T.heightAt(x, z), z, 0.6); const q = Z.id, o = q * 8, I = c.landmarks.instances.find((e) => e.realm === r && Math.hypot(e.x - x, e.z - z) < e.radius + 8); if (process.env.DBG) console.log("SHUT", r, k, x.toFixed(1), z.toFixed(1), Z.tag[q], I ? I.label + " " + (I.key || I.type) : "", "y0", (Z.d[o + 6] - T.heightAt(x, z)).toFixed(1), "top", (Z.d[o + 7] - T.heightAt(x, z)).toFixed(1), "size", Z.d[o + 2].toFixed(1), Z.d[o + 3].toFixed(1), "ground there", (T.heightAt(Z.d[o], Z.d[o + 1]) - T.heightAt(x, z)).toFixed(1)); (shut[k] = shut[k] || []).push([Math.round(x), Math.round(z)]); };
        const leg = (k, x0, z0, x1, z1) => { const l = Math.hypot(x1 - x0, z1 - z0); for (let d = 0; d < l; d += 0.7) { n++; const x = x0 + (x1 - x0) * d / l, z = z0 + (z1 - z0) * d / l; if (!open(x, z)) no(k, x, z); } };
        for (const l of c.trials._lines[r]) if (l) for (let i = 1; i < l.n; i++) leg("trial", l.gx[i - 1], l.gz[i - 1], l.gx[i], l.gz[i]);
        for (let i = 0; i < R.ln.length; i++) for (let k = 1; k < R.ln[i]; k++) { const o = i * 61 + k; leg("line", R.lx[o - 1], R.lz[o - 1], R.lx[o], R.lz[o]); }
        for (let i = 0; i < R.leaps; i++) { const o = i * 6, h = R.leap[o + 3]; leg("leap", R.leap[o] - Math.sin(h) * 14, R.leap[o + 2] + Math.cos(h) * 14, R.leap[o] + Math.sin(h) * 8, R.leap[o + 2] - Math.cos(h) * 8); }
        const Q = w.caches; let boxes = 0;
        for (let i = 0; i < Q.kind.length; i++) {
            boxes++; let any = false;
            for (let k = 0; k < 16 && !any; k++) { const a = k * Math.PI / 8, x = Q.x[i] + Math.cos(a) * 2.4, z = Q.z[i] + Math.sin(a) * 2.4; if (!open(x, z, 0.45)) continue; let far = true; for (let d = 1; d < 5 && far; d += 0.5) far = open(x + Math.cos(a) * d, z + Math.sin(a) * d, 0.45); any = far; }
            if (!any) no("box", Q.x[i], Q.z[i]);
        }
        ok(n > 500 && boxes === 15 && !Object.keys(shut).length, `${r}: trials, glide lines and leaps are clear of stone (${n} points), and all ${boxes} boxes can be walked up to ${JSON.stringify(shut).slice(0, 400)}`);
    }
}
if (!OLD) {
    // ---- no invisible walls: ground that stops a rider where no stone is drawn within 0.6 m
// blocked ground where no stone is drawn, per form: square metres, and how far from drawn stone at worst
function phantom(nm, S, R, auto = true) {
  const pos = S.pos, H = [0.4, 0.9, 1.5], cut = H.map(() => []);
  for (const [v0, nr, nc, m, bob] of S.pieces) H.forEach((h, hi) => { const seg = []; for (let j = 0; j + 1 < nr; j++) for (let q = 0; q < nc; q++) { const a = v0 + j * nc + q, b = v0 + j * nc + (q + 1) % nc, c = a + nc, d = b + nc;
      for (const t of [[a, b, c], [b, d, c]]) { const e = []; for (let k = 0; k < 3; k++) { const A = t[k] * 3, B = t[(k + 1) % 3] * 3, ya = pos[A + 1] - h, yb = pos[B + 1] - h; if ((ya > 0) !== (yb > 0)) { const u = ya / (ya - yb); e.push(pos[A] + (pos[B] - pos[A]) * u, pos[A + 2] + (pos[B + 2] - pos[A + 2]) * u); } } if (e.length === 4) seg.push(e); } } if (seg.length) cut[hi].push(seg); });
  const inSolid = (x, z, h) => { for (let i = 0; i < R.length; i += 10) { if (R[i + 6] > h || R[i + 7] < h || (R[i + 6] > 0.7 && R[i + 6] > h)) continue; const dx = x - R[i + 1], dz = z - R[i + 2]; if (R[i] < .5) { if (dx * dx + dz * dz < R[i + 3] ** 2) return true; } else { const c = Math.cos(R[i + 5]), s = Math.sin(R[i + 5]); if (Math.abs(dx * c + dz * s) < R[i + 3] && Math.abs(dz * c - dx * s) < R[i + 4]) return true; } } return false; };
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < R.length; i += 10) { const r = R[i] < .5 ? R[i + 3] : Math.hypot(R[i + 3], R[i + 4]); x0 = Math.min(x0, R[i + 1] - r); x1 = Math.max(x1, R[i + 1] + r); z0 = Math.min(z0, R[i + 2] - r); z1 = Math.max(z1, R[i + 2] + r); }
  const st = Math.max(0.35, Math.sqrt((x1 - x0) * (z1 - z0) / 9000)); let area = 0, blocked = 0, worst = 0, wx = 0, wz = 0;
  for (let x = x0; x < x1; x += st) for (let z = z0; z < z1; z += st) { let all = true, dmin = 9e9, bl = false; for (let hi = 0; hi < 3 && all; hi++) { const b = inSolid(x, z, H[hi]); if (b) bl = true;
      for (const seg of cut[hi]) { let odd = 0; for (const [ax, az, bx, bz] of seg) { if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) odd ^= 1; const ux = bx - ax, uz = bz - az, l = ux * ux + uz * uz || 1e-9, u = Math.max(0, Math.min(1, ((x - ax) * ux + (z - az) * uz) / l)); dmin = Math.min(dmin, Math.hypot(ax + ux * u - x, az + uz * u - z)); } if (odd) { all = false; break; } } }
    if (!bl) continue; blocked += st * st; if (all && dmin > 0.6) { area += st * st; if (dmin > worst) { worst = dmin; wx = x; wz = z; } } }
  return { blocked, area, worst };
}
    const { solidsOf } = await imp("world/solidForms.js"), { FormSculpt } = await imp("world/formMesh.js"), { LANDMARK_TYPES } = await imp("world/landmarks.js"), { WONDERS } = await imp("world/wondersForms.js");
    const S = new FormSculpt(), far = []; let n = 0, most = 0;
    const one = (k, build) => { S.reset(); S.seed = 17; build(S, 0); const q = phantom(k, S, solidsOf(S)); n++; most = Math.max(most, q.area / q.blocked); if (q.area > q.blocked * 0.12) far.push(k + " " + q.area.toFixed(0) + " of " + q.blocked.toFixed(0) + " m2"); };
    for (const k in LANDMARK_TYPES) one(k, LANDMARK_TYPES[k].build);
    for (const r of LANDS) one(WONDERS[r].key, WONDERS[r].build);
    ok(n >= 18 && !far.length, `no invisible walls round ${n} landmarks (worst ${(most * 100).toFixed(1)} % of what stops him has no stone) ${far.join(", ")}`);
}
console.log((bad ? "FAILED " : "PASS ") + good + " ok, " + bad + " failed");
process.exit(bad ? 1 : 0);
