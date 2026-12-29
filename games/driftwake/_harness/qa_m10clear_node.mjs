/**
 * [M10 CLEAR] What a stranger needs to see: every remaining target of every one
 * of the 18 strongholds is marked, and no mark stands under a panel.
 *   node --import ./_harness/node_three_register.mjs _harness/qa_m10clear_node.mjs
 */
import { readFileSync } from "node:fs";
import { installDom } from "./node_dom_shim.mjs";
installDom(); globalThis.innerWidth = 1280; globalThis.innerHeight = 720;
const imp = (p) => import("../src/" + p), text = (p) => readFileSync(new URL("../src/" + p, import.meta.url), "utf8");
const { pushOut } = await imp("ui/face/hudRects.js"), { gather, makeMarks, MOST } = await imp("ui/face/taskMarks.js");
const { HOLDS } = await imp("quests/strongholdData.js"), { MK } = await imp("quests/journeysMore.js"), { OPS } = await imp("world/strongholds.js");
let bad = 0;
const check = (n, ok, d) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + n + (ok ? "" : "  <- " + JSON.stringify(d))); };

// boxes as the page has them at 1280x720: panel, compass, bars, map
const R = [20, 16, 338, 250, 430, 12, 850, 52, 350, 580, 930, 710, 20, 536, 184, 700];
let under = [], moved = 0;
for (let x = 0; x <= 1280; x += 9) for (let y = 0; y <= 720; y += 9) {
    const o = pushOut({ x, y }, R, 4, 64, 44, 34, 1280, 720);
    if (o.x !== x || o.y !== y) moved++;
    for (let i = 0; i < 4; i++) if (o.x > R[i * 4] - 63 && o.x < R[i * 4 + 2] + 63 && o.y > R[i * 4 + 1] - 33 && o.y < R[i * 4 + 3] + 43) { under.push([x, y, o.x, o.y, i]); break; }
}
check("a mark never stays under the panel, the compass, the bars or the map", under.length === 0 && moved > 500, { n: under.length, first: under.slice(0, 4), moved });
{ const o = pushOut({ x: 640, y: 300 }, R, 4, 64, 44, 34, 1280, 720); check("a mark in the open is not moved", o.x === 640 && o.y === 300, o); }

// every op of every stronghold has a mark for each thing left, and none for what is done
const T = { heightAt: () => 0 }, Rg = { slot: (id) => id - 1, hp: Array(20).fill(5), hpMax: Array(20).fill(10), x: Array(20).fill(3), y: Array(20).fill(0), z: Array(20).fill(4) };
const A = makeMarks(), c = {}, miss = [], kinds = new Set();
const COUNT = { gate: 1, chains: 3, bell: 1, rite: 4, cages: 5, nests: 5, engines: 3, torches: 4, keep: 4, ledges: 4, embers: 2, twins: 2 };
for (const r of ["cold", "sand", "ash"]) for (const id of HOLDS[r].order) for (const p of HOLDS[r][id].phases) {
    if (!p.op) continue;
    kinds.add(p.op);
    const act = !(p.op in COUNT) && p.op !== "hold", n = COUNT[p.op] || 0;
    const S = { live: { x: 0, y: 0, z: 0 }, ph: "task", phase: p, _opDone: false, _acting: act, bad: true, tn: n, things: Array.from({ length: 8 }, (_, i) => ({ on: i < n, x: i, y: 0, z: 1, st: 0, v: 1, t: 0 })), _to: () => 50, handle: null };
    const marks = new Float32Array(32 * MK), J = { acts: { marks, mn: 6, need: 5, goal: { x: 1, z: 1 }, it: { held: false }, meter: 0.5, bad: false } };
    const got = gather(S, T, J, Rg, c, A), want = p.op === "hold" ? 1 : p.op === "vents" ? 6 : p.op === "loop" ? 5 : act ? 1 : n;
    if (got !== want || got > MOST) miss.push([id, p.op, got, want]);
    if (A.slice(0, got).some((m) => !m.word || !(m.y > 0))) miss.push([id, p.op, "no word or on the ground"]);
    if (n > 1 && p.op !== "torches" && p.op !== "keep" && p.op !== "twins") { S.things[0].st = 2; if (gather(S, T, J, Rg, c, A) !== n - 1) miss.push([id, p.op, "still marks what is done"]); }
}
check("each remaining target of all 18 strongholds has its mark and its word", miss.length === 0 && kinds.size >= 14, { miss, kinds: [...kinds] });
check("every job the strongholds know is covered", Object.keys(OPS).every((k) => k in COUNT || ["hold", "chase", "carry", "vents", "loop"].includes(k)), Object.keys(OPS));
{ const S = { live: { x: 0, y: 0, z: 0 }, ph: "fight", phase: { waves: [] }, _opDone: true, _acting: false, handle: { state: "fight", alive: 3, _ids: [1, 2, 3, -1], _q: [], _cap: [] } };
    const few = gather(S, T, {}, Rg, c, A); S.handle.alive = 4; const many = gather(S, T, {}, Rg, c, A);
    check("the last three of a garrison are pointed out, a crowd is not", few === 3 && many === 0, { few, many }); }

const css = text("ui/face/face.css"), gm = text("ui/face/goalMarker.js");
check("a goal mark that is off stays off in a fight", !/#dw-goal\.dim/.test(css) && /#dw-goal\.show\.dim/.test(css));
check("the goal mark's top and bottom margins are really set", /^\s*P\.x = .*P\.t = .*P\.b = /m.test(gm));
check("the warnings are laid over the ground, not added to it", !/AdditiveBlending/.test(text("vfx/telegraph.js")));
// node --check does not read shaders: a line comment that swallows a brace only shows as a black screen.
for (const f of ["shaders/hazard.glsl.js", "shaders/telegraph.glsl.js"]) {
    const code = text(f).split("\n").map((l) => l.replace(/\/\/.*$/, "")).join("\n"), n = (ch) => code.split(ch).length - 1;
    check("braces close in " + f, n("{") === n("}") && n("(") === n(")"), [n("{"), n("}"), n("("), n(")")]);
}
console.log(bad ? bad + " FAILED" : "ALL PASS"); process.exit(bad ? 1 : 0);
