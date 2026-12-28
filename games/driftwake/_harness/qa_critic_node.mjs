// qa_critic_node.mjs -- the critic lane's logic, headless: the camera arm against
// stone, the words for the thing in the player's hands, the cues for the story.
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/qa_critic_node.mjs
import { readFileSync } from "node:fs";
import { installDom } from "./node_dom_shim.mjs";
installDom();
let bad = 0;
const ok = (c, w, d = "") => { if (!c) bad++; console.log((c ? "  ok   " : "  FAIL ") + w + (d === "" ? "" : "  " + d)); };
const src = (p) => readFileSync(new URL("../src/" + p, import.meta.url), "utf8");

// ---- the arm never ends in stone, also when the pivot is a little inside it
const LM = await import("../src/world/landmarks.js");
const Cls = Object.values(LM).find((v) => typeof v === "function" && v.prototype && v.prototype.armClear);
const L = Object.create(Cls.prototype);
L._solid = new Float32Array([0, 0, 9.4, 50, 14, 2, 2, 12]); L._solidN = 2; L.field = null;
let through = 0, n = 0, shut = 0;
for (const off of [-0.6, -0.3, -0.1, 0.1, 0.5]) for (let k = 0; k < 24; k++) {
    const a = k * Math.PI / 12, R = 9.75 + off, px = Math.sin(a) * R, pz = Math.cos(a) * R;
    for (const turn of [-1, -0.5, 0, 0.5, 1]) {
        const ex = px - Math.sin(a + turn) * 6, ez = pz - Math.cos(a + turn) * 6;
        const f = L.armClear(px, 1.6, pz, ex, 2.6, ez), x = px + (ex - px) * f, z = pz + (ez - pz) * f;
        n++; if (f > 0.25 && Math.hypot(x, z) < 9.3) through++;
    }
    if (L.armClear(px, 1.6, pz, px + Math.sin(a) * 6, 2.6, pz + Math.cos(a) * 6) < 1 && !(Math.abs(a - 1.43) < 0.6)) shut++;
}
ok(through === 0, "A1 no arm of " + n + " ends inside the stone", through);
ok(shut === 0, "A2 an arm that points away from the stone stays long", shut);
ok(L.armClear(9, 60, 0, 3, 61, 0) === 1, "A3 over the top of the stone it is not shut");
L.field = { solid: new Float32Array([40, 0, 3, 20]), solidN: 1 };
ok(L.armClear(45, 1.6, 0, 37, 2.6, 0) < 0.3, "A4 the wonders in the field count as stone");

// ---- words for what is in the hands
const B = await import("../src/core/bindings.js");
const was = B.device.kind;
B.device.kind = "kbm"; ok(/RMB/.test(B.sayKeys("Hold RMB to surf.")), "B1 the mouse says RMB");
for (const k of ["pad", "touch"]) { B.device.kind = k; const t = B.sayKeys("Hold RMB to surf."); ok(!/RMB|LMB/.test(t) && t.length > 12, "B2 " + k + " never says a mouse button", t); }
B.device.kind = was;

// ---- every story event has its cue, and the cue exists
const watch = src("audio/watch.js"), cues = src("audio/cues.js");
for (const [ev, cue] of [["dialogue:line", "voice"], ["scene:begin", "scene"], ["journey:choice", "choice"], ["activity:done", "errand_done"], ["leap:thrown", "ride_throw"]])
    ok(watch.includes('"' + ev + '"') && watch.includes('"' + cue + '"') && new RegExp("\\b" + cue + ":\\s*\\[").test(cues), "C " + ev + " -> " + cue);
console.log(bad ? "FAILED " + bad : "ALL PASS");
process.exit(bad ? 1 : 0);
