// f2_slope_node.mjs -- lane F2: the surf slope sign, on the REAL ground.
//
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/f2_slope_node.mjs [--variant=NAME]
//
// REAL: src/character/controller.js (CharacterController, the whole update(),
// including the surf blend-in from rest), Heightfield.prototype.heightAt /
// normalAt / edge01 / edgePush / clampToPlayArea on the exported GPU-bake mirror
// of each realm (_harness/_wa_heights, qa_wa_hbake.py, bit-identical to the
// browser per qa_worldact_node.mjs), and main.js's storm-edge scrub (transcribed:
// EDGE_DECEL 45, outward component only). STUB: the camera rig (yaw held on the
// test heading, so the surf steer term is exactly 0). Input PINNED: surf held,
// W held (moveZ = 1).
//
// --variant=NAME loads a text-substituted copy of controller.js written to
// _harness/_f2/ (see VARIANTS) so each band-aid can be measured on/off against
// the same ground. Without --variant the shipped src/character/controller.js runs.
//
// Sites are picked DETERMINISTICALLY: a 30 m straight line whose every 1 m step
// falls between 0.10 and 0.40 (rise/run) -- the downhill run starts at its top
// heading down it, the uphill run starts at its bottom heading up the SAME line,
// so the two runs share their ground. Flat: the flattest 30 m line in the search (least max per-metre |grade|).
import * as THREE from "three";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const HDIR = join(HERE, "_wa_heights");
const META = JSON.parse(readFileSync(join(HDIR, "meta.json"), "utf8"));
const HEIGHTS = {};
for (const r of ["cold", "sand", "ash"]) {
    const b = readFileSync(join(HDIR, r + ".f32"));
    HEIGHTS[r] = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}
globalThis.document = { getElementById: () => null };
const { Heightfield } = await import("../src/terrain/heightfield.js");
delete globalThis.document;
const { input } = await import("../src/core/input.js");

// ------------------------------------------------------------- variants
const arg = process.argv.find((a) => a.startsWith("--variant="));
const VARIANT = arg ? arg.slice(10) : (process.argv.find((a) => a.startsWith("--file=")) ? "file" : "shipped");
const SRC_CTRL = readFileSync(join(HERE, "..", "src", "character", "controller.js"), "utf8");
// Composable: --variant=sign+noClamp applies both. Each substitution must hit
// exactly once in the CURRENT controller.js or the probe aborts.
const PARTS = {
    // the pre-fix term, verbatim (for measuring the shipped-before behaviour after the fix lands)
    oldSign: [["const slopeAssist = (_n.x * fx + _n.z * fz) * SURF_SLOPE;", "const slopeAssist = -(_n.x * fx + _n.z * fz) * 26;"]],
    // the sign flip alone, applied to the pre-fix source
    sign: [["const slopeAssist = -(_n.x * fx + _n.z * fz) * 26;", "const slopeAssist = (_n.x * fx + _n.z * fz) * 26;"]],
    // pre-fix source only (the constant floor's `else if`)
    noFloor: [["} else if (thrust < SURF_THRUST_FLOOR) {", "} else if (false) {"]],
    // the never-reverse guard (pre- and post-fix source)
    noClamp: [["if (input.moveZ >= 0) {\n            const fwd", "if (false) {\n            const fwd"]],
    // post-fix source: governor off / constant 3.0 floor / crawl-speed alternatives
    noGovernor: [["if (thrust < floor) thrust = floor;", "if (false) thrust = floor;"]],
    constFloor: [["const floor = SURF_THRUST_FLOOR * (1 - vf / SURF_CRAWL);", "const floor = SURF_THRUST_FLOOR;"]],
    crawl7: [[/const SURF_CRAWL = [0-9.]+;/, "const SURF_CRAWL = 7.0;"]],
    crawl9: [[/const SURF_CRAWL = [0-9.]+;/, "const SURF_CRAWL = 9.0;"]],
};
let CharacterController;
const fileArg = process.argv.find((a) => a.startsWith("--file="));
if (fileArg) {
    ({ CharacterController } = await import(pathToFileURL(fileArg.slice(7)).href));
} else if (VARIANT === "shipped") {
    ({ CharacterController } = await import("../src/character/controller.js"));
} else {
    const subs = [];
    for (const k of VARIANT.split("+")) {
        if (!PARTS[k]) { console.log("unknown variant part " + k); process.exit(2); }
        subs.push(...PARTS[k]);
    }
    let s = SRC_CTRL.replace(/\r\n/g, "\n");
    for (const [a, b] of subs) {
        const n = typeof a === "string" ? s.split(a).length - 1 : (s.match(new RegExp(a.source, "g")) || []).length;
        if (n !== 1) { console.log("variant " + VARIANT + ": pattern hit " + n + "x: " + JSON.stringify(a)); process.exit(2); }
        s = s.replace(a, b);
    }
    s = s.replace('from "../core/input.js"', 'from "../../src/core/input.js"')
        .replace('from "../core/camera.js"', 'from "../../src/core/camera.js"');
    mkdirSync(join(HERE, "_f2"), { recursive: true });
    const p = join(HERE, "_f2", "controller_" + VARIANT.split("+").join("_") + ".mjs");
    writeFileSync(p, s);
    ({ CharacterController } = await import(pathToFileURL(p).href));
}

// ------------------------------------------------------------- terrain
const hf = Object.create(Heightfield.prototype);
hf.origin = new THREE.Vector2(META.cold.originX, META.cold.originZ);
hf.size = META.cold.size;
hf.cpuRes = META.cold.res;
hf.cpuTexel = META.cold.texel;
const terrain = {
    use(r) { hf.heightCPU = HEIGHTS[r]; },
    heightAt: (x, z) => hf.heightAt(x, z),
    normalAt: (x, z, out) => hf.normalAt(x, z, out),
    edge01: (x, z) => hf.edge01(x, z),
    clampToPlayArea: (v) => hf.clampToPlayArea(v),
    edgePush: (x, z) => hf.edgePush(x, z),
};

function pin(name, val) {
    Object.defineProperty(input, name, { configurable: true, enumerable: true, get: () => val, set: () => {} });
}
pin("surf", true);
pin("moveZ", 1);
pin("moveX", 0);
pin("jumpPressed", false);
pin("jump", false);

const rig = {
    yaw: 0, addTrauma() {},
    getFlatForward(o) { return o.set(Math.sin(this.yaw), 0, -Math.cos(this.yaw)); },
    getFlatRight(o) { return o.set(Math.cos(this.yaw), 0, Math.sin(this.yaw)); },
};
const DT = 1 / 60;
const EDGE_DECEL = 45;          // main.js:179
function edgeScrub(c) {         // main.js:1135-1160, transcribed
    const ex = c.position.x, ez = c.position.z;
    const e01 = terrain.edge01(ex, ez);
    if (e01 <= 0) return;
    const ed = Math.hypot(ex, ez);
    if (ed <= 1e-4) return;
    const uxo = ex / ed, uzo = ez / ed, v = c.velocity;
    const vOut = v.x * uxo + v.z * uzo;
    if (vOut > 0) {
        const cap = EDGE_DECEL * e01 * e01 * DT;
        const scrub = vOut < cap ? vOut : cap;
        c.position.x -= uxo * scrub * DT; c.position.z -= uzo * scrub * DT;
        v.x -= uxo * scrub; v.z -= uzo * scrub;
    }
}
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

/** Ride from (x,z) on `yaw`, from rest (surf blend from 0) or at `v0`. */
function ride(x, z, yaw, sec, v0, moveZ) {
    pin("moveZ", moveZ === undefined ? 1 : moveZ);
    const c = new CharacterController(terrain);
    c.position.set(x, terrain.heightAt(x, z), z);
    c.facing = yaw; rig.yaw = yaw;
    const fx = Math.sin(yaw), fz = -Math.cos(yaw);
    if (v0) { c.surf = 1; c.velocity.set(fx * v0, 0, fz * v0); }
    const h0 = terrain.heightAt(x, z);
    const n = Math.round(sec / DT);
    let sum = 0, along = 0, minAlong = 0, backSteps = 0, zeroSteps = 0;
    const at = {};
    for (let i = 1; i <= n; i++) {
        rig.yaw = yaw;                  // hold the heading: steer term = 0
        c.update(DT, rig);
        edgeScrub(c);
        terrain.clampToPlayArea(c.position);
        sum += c.speed;
        along = (c.position.x - x) * fx + (c.position.z - z) * fz;
        if (along < minAlong) minAlong = along;
        const fwd = c.velocity.x * fx + c.velocity.z * fz;
        if (fwd < -1e-9) backSteps++;
        if (c.surf > 0.5 && c.speed === 0) zeroSteps++;
        if (i % 30 === 0) at[(i * DT).toFixed(1)] = r2(c.speed);
    }
    pin("moveZ", 1);
    return { speedAt: at, meanSpeed: r3(sum / n), finalSpeed: r3(c.speed), alongM: r2(along),
        minAlongM: r2(minAlong), backwardSteps: backSteps, zeroSpeedSurfSteps: zeroSteps,
        dH: r2(terrain.heightAt(c.position.x, c.position.z) - h0), c };
}

/** Per-metre grades of a straight line, and its mean. */
function lineGrades(x, z, yaw, L) {
    const fx = Math.sin(yaw), fz = -Math.cos(yaw);
    let hPrev = terrain.heightAt(x, z), mn = 1e9, mx = -1e9, s = 0;
    for (let i = 1; i <= L; i++) {
        const h = terrain.heightAt(x + fx * i, z + fz * i);
        const g = h - hPrev; hPrev = h;
        if (g < mn) mn = g; if (g > mx) mx = g; s += g;
    }
    return { min: mn, max: mx, mean: s / L };
}

/** Deterministic site search near the spawn shrine (5, 5.5), r <= 420. */
function findSites() {
    const L = 30, NH = 24;
    let down = null, flat = null, flatScore = 1e9, steep = null;
    for (let r = 20; r <= 420; r += 10) {
        for (let k = 0; k < 72; k++) {
            const a = (k / 72) * Math.PI * 2;
            const x = 5 + Math.cos(a) * r, z = 5.5 + Math.sin(a) * r;
            for (let j = 0; j < NH; j++) {
                const yaw = (j / NH) * Math.PI * 2;
                const g = lineGrades(x, z, yaw, L);
                if (!down && g.max <= -0.10 && g.min >= -0.40) down = { x, z, yaw, g };
                // STEEP: a 15 m face whose every metre falls 0.45..1.2 -- the grade
                // where 26 * n_h beats SURF_THRUST, i.e. the thrust floor's regime
                if (!steep) {
                    const s15 = lineGrades(x, z, yaw, 15);
                    if (s15.max <= -0.45 && s15.min >= -1.2) steep = { x, z, yaw, g: s15 };
                }
                // flattest 30 m line in the search (max per-metre |grade|), first wins ties
                const sc = Math.max(g.max, -g.min);
                if (sc < flatScore) { flatScore = sc; flat = { x, z, yaw, g }; }
            }
        }
    }
    return { down, flat, steep, L };
}

console.log("VARIANT " + VARIANT);
const SUMMARY = {};
for (const realm of ["cold", "sand", "ash"]) {
    terrain.use(realm);
    const S = findSites();
    if (!S.down || !S.flat) { console.log("FAIL " + realm + ": no site found " + JSON.stringify(S)); continue; }
    const d = S.down, f = S.flat;
    const fxd = Math.sin(d.yaw), fzd = -Math.cos(d.yaw);
    const bx = d.x + fxd * S.L, bz = d.z + fzd * S.L;          // bottom of the same line
    const upYaw = d.yaw + Math.PI;
    const gUp = lineGrades(bx, bz, upYaw, S.L);
    const site = {
        downhill: { at: [r2(d.x), r2(d.z)], yawDeg: r2(d.yaw * 180 / Math.PI), grade: [r3(d.g.min), r3(d.g.max), r3(d.g.mean)] },
        uphill: { at: [r2(bx), r2(bz)], yawDeg: r2(upYaw * 180 / Math.PI), grade: [r3(gUp.min), r3(gUp.max), r3(gUp.mean)] },
        flat: { at: [r2(f.x), r2(f.z)], yawDeg: r2(f.yaw * 180 / Math.PI), grade: [r3(f.g.min), r3(f.g.max), r3(f.g.mean)] },
    };
    console.log("SITES " + realm + " " + JSON.stringify(site));
    console.log("SITEJSON " + realm + " " + JSON.stringify({ down: [d.x, d.z, d.yaw], up: [bx, bz, upYaw], flat: [f.x, f.z, f.yaw] }));
    const out = {};
    for (const [name, x, z, yaw] of [["down", d.x, d.z, d.yaw], ["flat", f.x, f.z, f.yaw], ["up", bx, bz, upYaw]]) {
        const rest = ride(x, z, yaw, 2.0, 0); delete rest.c;
        const fast = ride(x, z, yaw, 2.0, 13.65); delete fast.c;
        out[name] = { fromRest2s: rest, atTopSpeed2s: fast };
        console.log("RUN " + realm + " " + name + " fromRest " + JSON.stringify(rest));
        console.log("RUN " + realm + " " + name + " atTop13.65 " + JSON.stringify(fast));
    }
    if (S.steep) {
        const st = S.steep, sfx = Math.sin(st.yaw), sfz = -Math.cos(st.yaw);
        const sbx = st.x + sfx * 15, sbz = st.z + sfz * 15, syaw = st.yaw + Math.PI;
        const gs = lineGrades(sbx, sbz, syaw, 15);
        console.log("STEEPSITE " + realm + " " + JSON.stringify({ top: [r2(st.x), r2(st.z)], bottom: [r2(sbx), r2(sbz)],
            downGrade: [r3(st.g.min), r3(st.g.max), r3(st.g.mean)], upGrade: [r3(gs.min), r3(gs.max), r3(gs.mean)] }));
        for (const [name, x, z, yaw] of [["steepDown", st.x, st.z, st.yaw], ["steepUp", sbx, sbz, syaw]]) {
            const rest = ride(x, z, yaw, 2.0, 0); delete rest.c;
            const fast = ride(x, z, yaw, 1.0, 13.65); delete fast.c;
            out[name] = { fromRest2s: rest, atTop1s: fast };
            console.log("RUN " + realm + " " + name + " fromRest " + JSON.stringify(rest));
            console.log("RUN " + realm + " " + name + " atTop13.65 1s " + JSON.stringify(fast));
        }
        console.log("STEEP " + realm + " fromRest mean2s down=" + out.steepDown.fromRest2s.meanSpeed + " up=" + out.steepUp.fromRest2s.meanSpeed +
            " | atTop 1s final down=" + out.steepDown.atTop1s.finalSpeed + " up=" + out.steepUp.atTop1s.finalSpeed +
            " | up along (15 m face) rest=" + out.steepUp.fromRest2s.alongM + "m backSteps=" + out.steepUp.fromRest2s.backwardSteps);
    } else console.log("STEEPSITE " + realm + " none found");
    // Pull-back scrub (S held, moveZ = -1) from top speed, 1 s, on each line.
    {
        const pb = {};
        for (const [name, x, z, yaw] of [["down", d.x, d.z, d.yaw], ["flat", f.x, f.z, f.yaw], ["up", bx, bz, upYaw]]) {
            const r = ride(x, z, yaw, 1.0, 13.65, -1);
            pb[name] = { final1s: r.finalSpeed, fwd1s: r2(r.c.velocity.x * Math.sin(yaw) + r.c.velocity.z * -Math.cos(yaw)) };
        }
        console.log("PULLBACK " + realm + " from 13.65, S held 1 s: " + JSON.stringify(pb) +
            ((pb.down.fwd1s < 13.6 && pb.flat.fwd1s < 13.6 && pb.up.fwd1s < 13.6) ? "  scrubs on all three" : "  DOES NOT scrub everywhere"));
    }
    const m = (k) => out[k].fromRest2s.meanSpeed;
    const ft = (k) => out[k].atTopSpeed2s.finalSpeed;
    const orderRest = m("down") > m("flat") && m("flat") > m("up");
    const orderTop = ft("down") >= ft("flat") && ft("flat") > ft("up");
    console.log("ORDER " + realm + " fromRest mean2s down=" + m("down") + " flat=" + m("flat") + " up=" + m("up") +
        (orderRest ? "  down>flat>up" : "  NOT down>flat>up") +
        " | atTop final2s down=" + ft("down") + " flat=" + ft("flat") + " up=" + ft("up") +
        (orderTop ? "  down>=flat>up" : "  NOT down>=flat>up"));

    // Spawn start: from rest at the spawn shrine, 8 headings, 5 s each.
    const spawn = [];
    let minAlong = 1e9, anyBack = 0;
    for (let k = 0; k < 8; k++) {
        const yaw = (k / 8) * Math.PI * 2;
        const g = lineGrades(5, 5.5, yaw, 10);
        const rr = ride(5, 5.5, yaw, 5.0, 0);
        spawn.push({ yawDeg: k * 45, grade10m: r3(g.mean), alongM: rr.alongM, minAlongM: rr.minAlongM,
            finalSpeed: rr.finalSpeed, backwardSteps: rr.backwardSteps, zeroSpeedSurfSteps: rr.zeroSpeedSurfSteps });
        if (rr.alongM < minAlong) minAlong = rr.alongM;
        anyBack += rr.backwardSteps;
    }
    console.log("SPAWN " + realm + " from rest, 5 s, 8 headings: " + JSON.stringify(spawn));
    console.log("SPAWN " + realm + " min distance along heading " + r2(minAlong) + " m, backward steps " + anyBack);

    // Owner repro, Node edition: spawn (5, 5.5), ride +X 75 s, held W + RMB.
    {
        const c = new CharacterController(terrain);
        c.position.set(5, terrain.heightAt(5, 5.5), 5.5);
        c.facing = Math.PI / 2; rig.yaw = Math.PI / 2;
        let rMax = 0, worst = 0;
        for (let i = 0; i < 75 * 60; i++) {
            rig.yaw = Math.PI / 2;
            c.update(DT, rig); edgeScrub(c); terrain.clampToPlayArea(c.position);
            const r = Math.hypot(c.position.x, c.position.z);
            if (r > rMax) rMax = r;
            if (rMax - r > worst) worst = rMax - r;
        }
        console.log("OWNER " + realm + " ride +X 75 s: rMax " + r2(rMax) + " m, worst drop off peak " + r2(worst) + " m" +
            ((rMax >= 450 && worst <= 1.5) ? "  PASS" : "  FAIL"));
        SUMMARY[realm] = { orderRest, orderTop, spawnMinAlong: r2(minAlong), ownerRMax: r2(rMax), ownerWorst: r2(worst) };
    }
}
// Steady-state climb/descent on analytic constant-grade planes (Heightfield's own
// normalAt on the plane's heightAt): where does each grade settle, from rest and
// from the 13.65 cap, after 8 s?  H = -g x, so yaw +PI/2 (+x) is downhill.
{
    const saved = { h: terrain.heightAt, n: terrain.normalAt };
    const eq = {};
    for (const g of [0.1, 0.2, 0.3, 0.35, 0.4, 0.5, 0.7, 0.9]) {
        const pl = { cpuTexel: 1, heightAt: (x) => -g * x };
        terrain.heightAt = (x, z) => -g * x;
        terrain.normalAt = (x, z, out) => Heightfield.prototype.normalAt.call(pl, x, z, out);
        const upRest = ride(0, 0, -Math.PI / 2, 8, 0), upTop = ride(0, 0, -Math.PI / 2, 8, 13.65);
        const dnRest = ride(0, 0, Math.PI / 2, 2, 0);
        eq[g] = { up8sFromRest: upRest.finalSpeed, up8sFromTop: upTop.finalSpeed, upBack: upRest.backwardSteps + upTop.backwardSteps,
            down2sFromRest: dnRest.finalSpeed };
    }
    terrain.heightAt = saved.h; terrain.normalAt = saved.n;
    console.log("PLANES grade -> final speed: " + JSON.stringify(eq));
}
console.log("SUMMARY " + VARIANT + " " + JSON.stringify(SUMMARY));
process.exit(0);
