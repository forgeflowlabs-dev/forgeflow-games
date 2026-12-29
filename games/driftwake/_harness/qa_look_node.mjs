// qa_look_node.mjs -- the look lane's logic, headless.
//
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/qa_look_node.mjs
//
// REAL: ui/relief.js, ui/worldMap.js (view, label placing, picking), and
// world/wondersField.js laid out on the game's own exported heightfields.
// STUBBED: the GPU side (materials, casters), the DOM, the 2D context's type
// metrics (a fixed width per letter). Pictures are judged by eye, not here.
import * as THREE from "three";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { installDom } from "./node_dom_shim.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), HDIR = join(HERE, "_wa_heights");
installDom();
let bad = 0, good = 0;
const ok = (c, what) => { if (c) { good++; console.log("  ok   " + what); } else { bad++; console.log("  FAIL " + what); } };

const META = JSON.parse(readFileSync(join(HDIR, "meta.json"), "utf8"));
const { Heightfield } = await import("../src/terrain/heightfield.js");
const { shadeRelief } = await import("../src/ui/relief.js");
const { WorldMap } = await import("../src/ui/worldMap.js");
const { WorldField } = await import("../src/world/wondersField.js");
const { Solids } = await import("../src/world/solids.js");
const H = {};
for (const r of ["cold", "sand", "ash"]) {
    const hf = Object.create(Heightfield.prototype), b = readFileSync(join(HDIR, r + ".f32"));
    hf.origin = new THREE.Vector2(META.cold.originX, META.cold.originZ);
    hf.size = META.cold.size; hf.cpuRes = META.cold.res; hf.cpuTexel = META.cold.texel;
    hf.heightCPU = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    H[r] = (x, z) => hf.heightAt(x, z);
}

console.log("relief");
{
    const N = 160, bake = (r) => { const o = new Uint8ClampedArray(N * N * 4); let n = 0; for (const _ of shadeRelief(H[r], r, 620, N, o)) n++; return { o, n }; };
    const a = bake("cold"), b = bake("cold"), s = bake("sand");
    ok(a.o.every((v, i) => v === b.o[i]), "the same ground gives the same chart");
    ok(a.n > 20, "it bakes in slices (" + a.n + ")");
    ok(a.o[3] === 0 && a.o[(N / 2 * N + N / 2) * 4 + 3] === 255, "clear outside the disc, solid inside");
    let lo = 255, hi = 0;
    for (let i = 0; i < a.o.length; i += 4) if (a.o[i + 3]) { lo = Math.min(lo, a.o[i + 1]); hi = Math.max(hi, a.o[i + 1]); }
    ok(hi - lo > 80, "real light and shade (" + lo + ".." + hi + ")");
    const mean = (q, c) => { let t = 0, n = 0; for (let i = 0; i < q.length; i += 4) if (q[i + 3]) { t += q[i + c]; n++; } return t / n; };
    ok(mean(a.o, 2) > mean(a.o, 0) && mean(s.o, 0) > mean(s.o, 2), "the cold reads blue, the sand reads warm");
}

console.log("map");
{
    const m = Object.create(WorldMap.prototype);
    Object.assign(m, { ctx: { terrain: { playRadius: 620 } }, realm: "cold", names: [], hover: null, zoom: 1, cx: 0, cz: 0,
        _dpr: 1, _size: 520, _fontPx: 14, _font: "14px x", _mctx: { measureText: (t) => ({ width: t.length * 7 }) } });
    m._redraw = () => {};
    const kinds = ["shrine", "wonder", "place", "trial"], all = [];
    for (let i = 0; i < 60; i++) { const a = i * 2.399, r = 70 * Math.sqrt(i); all.push({ k: kinds[i % 4], id: "m" + i, x: Math.cos(a) * r, z: Math.sin(a) * r, label: "Place name " + i, s: 0 }); }
    m.markers = { portal: null, bosses: [], shrines: all.filter((q) => q.k === "shrine"), places: all.filter((q) => q.k !== "shrine" && q.k !== "trial"), bounties: [], trials: all.filter((q) => q.k === "trial"), caches: [] };
    const clash = () => { let n = 0; const L = m.names; for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const wi = L[i].t.length * 7, wj = L[j].t.length * 7; if (L[i].x < L[j].x + wj && L[i].x + wi > L[j].x && Math.abs(L[i].y - L[j].y) < 14) n++; } return n; };
    let worst = 0, first = 0, most = 0;
    for (const z of [1, 1.7, 2.6, 5]) { m._setView(z, 40, -30); m._placeNames(); worst = Math.max(worst, clash()); if (z === 1) first = m.names.length; most = Math.max(most, m.names.filter((q) => q.k === "place").length); }
    ok(worst === 0, "no two names overlap at any zoom");
    ok(first > 4 && most > 0, "names at rest (" + first + "), small places only when closer");
    m._setView(1, 0, 0); m._placeNames();
    ok(!m.names.some((q) => q.k === "place" || q.k === "trial"), "zoomed out, small places keep quiet");
    m._setView(99, 5000, -5000);
    ok(m.zoom === 5 && Math.abs(m.cx) <= 620 - 620 / 5 + 1e-6 && Math.abs(m.cz) <= 620 - 620 / 5 + 1e-6, "zoom and drag stay on the chart");
    m._setView(0.1, 90, 90);
    ok(m.zoom === 1 && m.cx === 0 && m.cz === 0, "fully out is always centred");
    let miss = 0;
    m._setView(2, 100, 50);
    for (const q of all) { const p = m.markAt(m._px(q.x), m._py(q.z)); if (!p || Math.hypot(p.x - q.x, p.z - q.z) > 25) miss++; }
    ok(miss === 0, "pointing at a mark finds it");
}

console.log("field");
const lines = [{ x: 200, z: 0 }, { x: 200, z: 60 }, { x: 210, z: 120 }];
function world(r) {
    const shrines = [{ x: 0, z: 110 }, { x: -260, z: 40 }, { x: 180, z: -210 }];
    const ctx = { terrain: { heightAt: H[r] }, shrine: { positions: shrines },
        landmarks: { _lift: { value: [] }, material: new THREE.Material(), instances: [{ realm: r, x: 90, z: 90, radius: 26 }, { realm: r, x: -200, z: -200, radius: 40 }] },
        bounties: { list: () => [{ x: 300, z: 300 }, { x: null, z: null }] },
        living: { ride: { ln: lines, clear: (x, z, p) => lines.every((l) => Math.hypot(x - l.x, z - l.z) > p + 6), _nearLines: (x, z, p) => lines.some((l) => Math.hypot(x - l.x, z - l.z) < p) } },
        crystals: { material: { uniforms: {} }, scene: { add() {} }, shadows: { makeCasterMaterial: () => ({}), registerCaster() {} } } };
    ctx.solids = new Solids();
    const F = new WorldField(ctx);
    F.setRealm(r);
    for (const _ of F.build()) void _;
    return { F, ctx };
}
for (const r of ["cold", "sand", "ash"]) {
    const { F, ctx } = world(r), G = world(r).F, I = F.items;
    ok(I.length > 120 && F.stats.verts < 60000, r + ": " + I.length + " pieces, " + F.stats.verts + " points");
    ok(new Set(I.map((t) => t[7])).size === 8, r + ": all eight kinds are used");
    ok(JSON.stringify(I) === JSON.stringify(G.items) && F._P.array.every((v, i) => v === G._P.array[i]), r + ": laid out the same every time");
    const near = (list, d) => I.filter((t) => list.some((q) => q.x !== null && Math.hypot(t[0] - q.x, t[1] - q.z) < d(q) + t[2])).length;
    ok(near(ctx.shrine.positions, () => 24) + near(ctx.landmarks.instances, (q) => q.radius) + near(ctx.bounties.list(), () => 22) + near(lines, () => 6) === 0,
        r + ": clear of shrines, landmarks, bounties and glide lines");
    ok(I.every((t) => Math.hypot(t[0], t[1]) >= 34), r + ": the middle is open");
    let low = 0;
    for (let i = 0; i < F.stats.verts; i++) if (!Number.isFinite(F._P.array[i * 4 + 1])) low++;
    ok(low === 0, r + ": every point is a number");

    // Stone is stone now (the owner: "colisions didnt work"): a rider sent at every
    // solid from eight sides is never inside one afterwards, and never held in one.
    // Entry depth against the drawn shapes is measured in qa_m10place.
    const p = new THREE.Vector3(), v = new THREE.Vector3(), Z = ctx.solids;
    let deep = 0, hits = 0, runs = 0, through = 0, stay = 0;
    // the rider's own way through stone, with the speed written fresh each frame
    const c = { position: p, velocity: v, terrain: { heightAt: H[r] }, airborne: false, groundY: 0, surfing: true, vertVel: 0 };
    const step = (x, z) => { v.set(x, 0, z); p.x += x / 60; p.z += z / 60; p.y = H[r](p.x, p.z); Z.mover(c, null, 1 / 60); };
    for (const q of Z.list()) for (let k = 0; k < 8; k++) {
        const g0 = H[r](q.x, q.z);
        if (q.top < g0 + 0.6 || q.y0 > g0 + 0.4) continue;
        const a = k * Math.PI / 4, ux = Math.sin(a), uz = Math.cos(a), back = 9;
        p.set(q.x - ux * back, 0, q.z - uz * back); p.y = H[r](p.x, p.z);
        if (!Z.free(p.x, p.z, p.y, 0.38)) continue;
        let touched = 0;
        Z._last[0] = 1e6; step(0, 0);
        for (let n = 0; n < 90; n++) {
            step(ux * 20, uz * 20);
            if (Z.touching) touched++;
            if (!(Z._hop.t > 0)) deep = Math.max(deep, Z._deepest(p.x, p.y, p.z, 0.38));
        }
        runs++; if (touched) hits++;
        // straight over the middle of it, as if it were not there
        if (!touched && Math.abs((p.x - q.x) * uz - (p.z - q.z) * ux) < 0.05 && H[r](q.x, q.z) < q.top) through++;
        // from where he ended, pushing round for 12 s must get him out
        const ex = p.x, ez = p.z; let far = 0;
        for (let d = 0; d < 24 && far < 2.5; d++) {
            const b = a + Math.PI + d * Math.PI / 4;
            for (let n = 0; n < 30; n++) { step(Math.sin(b) * 6, Math.cos(b) * 6); far = Math.max(far, Math.hypot(p.x - ex, p.z - ez)); }
        }
        if (far < 2.5) stay++;
    }
    ok(hits > 200 && deep < 0.02 && through === 0 && stay === 0, r + ": " + hits + " of " + runs + " rides met stone, none ended inside it (deepest " + deep.toFixed(3) + " m), " + through + " went through, " + stay + " were trapped");

    // an arena swallows what stands in it, and gives it back
    const before = F._P.array.slice(), at = I[(I.length / 2) | 0];
    F._sink(at[0], at[1], -9); const down = F._P.array[at[3] * 4 + 1] - before[at[3] * 4 + 1];
    F._sink(at[0], at[1], 9);
    let drift = 0; for (let i = 0; i < before.length; i++) drift = Math.max(drift, Math.abs(before[i] - F._P.array[i]));
    ok(Math.abs(down + 9) < 1e-3 && drift < 1e-3, r + ": an arena sinks what is in the way and returns it");

    if (globalThis.gc && r === "ash") {
        const cam = new THREE.PerspectiveCamera(60, 1.78, 0.1, 900); cam.position.set(50, 10, 50); cam.updateMatrixWorld();
        ctx.rig = { camera: cam }; p.set(40, 0, 40); v.set(9, 0, 3);
        const spin = (n) => { for (let i = 0; i < n; i++) { F.update(); Z.push(p, v, 0.38); } };
        spin(20000); gc(); const m0 = process.memoryUsage().heapUsed; spin(20000); const grew = process.memoryUsage().heapUsed - m0;
        ok(grew < 200000, "20000 steady frames allocate nothing to speak of (" + grew + " bytes)");
        ok(F.stats.drawn > 0 && F.stats.drawn < 40, "only the squares in view are drawn (" + F.stats.drawn + " of 64)");
    }
}
console.log((bad ? "FAILED " : "PASS ") + good + " ok, " + bad + " failed");
process.exit(bad ? 1 : 0);
