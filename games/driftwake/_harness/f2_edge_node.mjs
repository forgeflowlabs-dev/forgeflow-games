// f2_edge_node.mjs -- lane F2: qa_edgefix.py's "no pull-back at r" check, in Node,
// at a chosen frame time, with the shipped controller or the pre-fix slope sign.
//
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/f2_edge_node.mjs
//
// REAL: CharacterController (src, or a text-substituted copy with the pre-fix
// term `-(n . f) * 26`), the exported Cold heightfield (Heightfield.prototype),
// and main.js's per-frame order transcribed: character.update(dt) [which clamps
// its own step to h = min(dt, 1/30)], then the storm-edge scrub with the frame's
// game dt (main.js:1135-1160, EDGE_DECEL 45), then clampToPlayArea. Frame dt is
// main.js's: wall frame time clamped to MAX_FRAME_MS = 100 ms.
// qa_edgefix.py's PLACE: (r, h, 0), velocity 0, facing +X (outward); surf + W
// held; 3.0 s of GAME time; lostGround = r0 - min r.
import * as THREE from "three";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const HDIR = join(HERE, "_wa_heights");
const META = JSON.parse(readFileSync(join(HDIR, "meta.json"), "utf8"));
globalThis.document = { getElementById: () => null };
const { Heightfield } = await import("../src/terrain/heightfield.js");
delete globalThis.document;
const { input } = await import("../src/core/input.js");
const { CharacterController: Shipped } = await import("../src/character/controller.js");

// pre-fix slope term on the current source
let src = readFileSync(join(HERE, "..", "src", "character", "controller.js"), "utf8").replace(/\r\n/g, "\n");
const NEW = "const slopeAssist = (_n.x * fx + _n.z * fz) * SURF_SLOPE;";
if (src.split(NEW).length !== 2) { console.log("pattern miss"); process.exit(2); }
src = src.replace(NEW, "const slopeAssist = -(_n.x * fx + _n.z * fz) * 26;")
    .replace('from "../core/input.js"', 'from "../../src/core/input.js"')
    .replace('from "../core/camera.js"', 'from "../../src/core/camera.js"');
mkdirSync(join(HERE, "_f2"), { recursive: true });
writeFileSync(join(HERE, "_f2", "controller_oldsign_edge.mjs"), src);
const { CharacterController: OldSign } = await import(pathToFileURL(join(HERE, "_f2", "controller_oldsign_edge.mjs")).href);

const hf = Object.create(Heightfield.prototype);
hf.origin = new THREE.Vector2(META.cold.originX, META.cold.originZ);
hf.size = META.cold.size; hf.cpuRes = META.cold.res; hf.cpuTexel = META.cold.texel;
const b = readFileSync(join(HDIR, "cold.f32"));
hf.heightCPU = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
const terrain = {
    heightAt: (x, z) => hf.heightAt(x, z), normalAt: (x, z, o) => hf.normalAt(x, z, o),
    edge01: (x, z) => hf.edge01(x, z), clampToPlayArea: (v) => hf.clampToPlayArea(v),
    edgePush: (x, z) => hf.edgePush(x, z),
};
const pin = (k, v) => Object.defineProperty(input, k, { configurable: true, enumerable: true, get: () => v, set: () => {} });
pin("surf", true); pin("moveZ", 1); pin("moveX", 0); pin("jumpPressed", false); pin("jump", false);
const rig = { yaw: Math.PI / 2, addTrauma() {},
    getFlatForward(o) { return o.set(Math.sin(this.yaw), 0, -Math.cos(this.yaw)); },
    getFlatRight(o) { return o.set(Math.cos(this.yaw), 0, Math.sin(this.yaw)); } };

function run(Ctl, r, frameMs) {
    const dt = Math.min(frameMs, 100) / 1000;
    const c = new Ctl(terrain);
    c.position.set(r, terrain.heightAt(r, 0), 0);
    c.facing = Math.PI / 2; rig.yaw = Math.PI / 2;
    let t = 0, rMin = r;
    while (t < 3.0 - 1e-9) {
        rig.yaw = Math.PI / 2;
        c.update(dt, rig);
        // main.js storm-edge scrub, verbatim arithmetic (uses the FRAME dt)
        const ex = c.position.x, ez = c.position.z, e01 = terrain.edge01(ex, ez);
        if (e01 > 0) {
            const ed = Math.hypot(ex, ez);
            if (ed > 1e-4) {
                const uxo = ex / ed, uzo = ez / ed, v = c.velocity, vOut = v.x * uxo + v.z * uzo;
                if (vOut > 0) {
                    const cap = 45 * e01 * e01 * dt, scrub = vOut < cap ? vOut : cap;
                    c.position.x -= uxo * scrub * dt; c.position.z -= uzo * scrub * dt;
                    v.x -= uxo * scrub; v.z -= uzo * scrub;
                }
            }
        }
        terrain.clampToPlayArea(c.position);
        const rr = Math.hypot(c.position.x, c.position.z);
        if (rr < rMin) rMin = rr;
        t += dt;
    }
    const rEnd = Math.hypot(c.position.x, c.position.z);
    return { gained: +(rEnd - r).toFixed(2), lostGround: +(r - rMin).toFixed(2), speed: +c.speed.toFixed(2) };
}
for (const r of [560, 590, 600, 615]) {
    const g = (terrain.heightAt(r + 5, 0) - terrain.heightAt(r - 5, 0)) / 10;
    const row = { gradeOutward: +g.toFixed(3) };
    for (const [lab, C] of [["shipped", Shipped], ["oldSign", OldSign]]) {
        for (const ms of [16.7, 100]) row[lab + "@" + ms + "ms"] = run(C, r, ms);
    }
    console.log("EDGE r=" + r + " " + JSON.stringify(row));
}
process.exit(0);
