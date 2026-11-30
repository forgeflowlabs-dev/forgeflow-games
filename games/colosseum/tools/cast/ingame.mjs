// node tools/cast/ingame.mjs --port=9888 <attacks|loco|death|reactions|shots|all> [slug ...] [--out=name]
//
// Measures the NEW CAST inside the real game (?cast=new), in the rig's own
// Chrome: the game's Combat sim and BoutView stepped tick by tick with the
// shipped CastActor driver (page half: ingame_page.js). Load the game first:
//   node tools/rig/launch.mjs newcast --port=9888 --size=1400x800 --force_high_performance_gpu
//   node tools/rig/boot.mjs --port=9888 --label=newcast --url="http://localhost:8788/games/colosseum/index.html?cast=new"
// Results: tools/cast/ingame.json (merged per test), shots in tools/cast/qc/ingame_*.jpg.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { page } from "../rig/cdp.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (k, d = null) => { const a = args.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +opt("port", 9888);
const words = args.filter((x) => !x.startsWith("--"));
const test = words[0] || "all";
const ALL = ["murmillo", "secutor", "provocator", "thraex", "hoplomachus", "eques", "retiarius", "minotaur", "crupellarius", "scissor", "dimachaerus"];
const ids = words.length > 1 ? words.slice(1) : ALL;
const OUT = path.join(HERE, "ingame.json");
const J = JSON.stringify;

const p = await page(port);
await p.send("Runtime.enable");
const errs = [];
p.on("Runtime.exceptionThrown", (e) => errs.push((e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 300)));
p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error" || e.type === "warning") errs.push(`[${e.type}] ` + e.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300)); });

const mode = await p.eval("window.__FFG3D__ && __FFG3D__.cast && __FFG3D__.cast.mode");
if (mode !== "new") { console.log("the page is not running ?cast=new (cast.mode =", mode, ")"); process.exit(1); }
await p.eval(fs.readFileSync(path.join(HERE, "ingame_page.js"), "utf8"));
console.log(J(await p.eval("__CASTBENCH__.init()")));

const store = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : {};
const save = () => fs.writeFileSync(OUT, JSON.stringify(store, null, 1));
// the tutor: a rudis and no shield on the murmillo body (no body of his own yet)
const SPEC = { paegniarius: { armaturaId: "paegniarius", weaponId: "rudis", shieldId: "none", armour: [] } };
const call = (fn, id) => p.eval(`__CASTBENCH__.${fn}(${J(id)}${SPEC[id] ? "," + J(SPEC[id]) : ""})`);

async function attacks() {
  store.attacks = store.attacks || {};
  for (const id of [...ids, ...(words.length > 1 ? [] : ["paegniarius"])]) {
    const r = await call("attacks", id);
    store.attacks[id] = r; save();
    for (const a of r.rows) {
      if (a.error) { console.log(`${id.padEnd(13)} ${r.cls.padEnd(15)} ${a.dir.padEnd(7)} ERROR ${a.error}`); continue; }
      console.log(`${id.padEnd(13)} ${r.cls.padEnd(15)} ${a.dir.padEnd(7)} ${String(a.clip).padEnd(22)} rate ${String(a.rate).padEnd(5)} start ${String(a.start).padEnd(5)} hand travel ${String(a.hand_fwd_travel_m).padEnd(5)} tip bearing ${String(a.dmg && a.dmg.tip_bearing_deg).padEnd(6)} (cone +-${a.cone_half_deg}) ${a.in_cone ? "IN " : "OUT"} tip fwd ${a.dmg && a.dmg.tip_fwd_left_up[0]} clipT err ${a.clip_time_error_s} feet ${a.feet.in_band_pct}% [${a.feet.min},${a.feet.max}] grip ${a.grip_max_m} bind>=${a.min_bind_dist_deg} ${a.events.join(",")}`);
    }
  }
}

async function loco() {
  store.loco = store.loco || {};
  for (const id of ids) {
    const r = await call("loco", id);
    store.loco[id] = r; save();
    for (const [m, v] of Object.entries(r.modes)) {
      console.log(`${id.padEnd(13)} ${m.padEnd(14)} speed ${String(v.sim_speed_mps).padEnd(6)} rate ${String(v.clip_rate).padEnd(6)} feet ${String(v.feet.in_band_pct).padEnd(5)}% [${v.feet.min},${v.feet.max}] slide ${v.slide ? `${v.slide.steps} steps med ${v.slide.median_m} max ${v.slide.max_m} >0.10: ${v.slide.over_0_10}` : "-"} grip ${v.grip_max_m} finger ${v.finger_to_grip_axis_max_m} shield swim ${v.shield_swim_m} bind>=${v.min_bind_dist_deg} ${v.clips.join(",")}`);
    }
  }
}

async function death() {
  store.death = store.death || {};
  for (const id of ids) {
    const r = await call("death", id);
    store.death[id] = r; save();
    for (const d of r.runs) console.log(`${id.padEnd(13)} ${d.from.padEnd(7)} ${String(d.clip).padEnd(14)} head<0.5 at ${String(d.head_under_0_5_at_s).padEnd(6)} s, end ${d.head_end_m} m; lowest vertex ${d.lowest_vertex_m} (0.5% ${d.p0_5_m}, 5% ${d.p5_m}, median ${d.median_m}) lift ${d.lift_m} lowest joint ${J(d.lowest_joint)} helmet low ${d.helmet_low_m} (${d.helmet_off_head_m} m from the head) bind>=${d.min_bind_dist_deg} ${d.error || ""}`);
  }
}

async function reactions() {
  store.reactions = store.reactions || {};
  for (const id of ids) {
    const r = await call("reactions", id);
    store.reactions[id] = r; save();
    console.log(id, r.cls);
    console.log("  block  ", J(r.block));
    console.log("  release", J(r.block_release.clips));
    console.log("  parry  ", J(r.parry));
    console.log("  dodge  ", J(r.dodge));
    console.log("  hits   ", J(r.hits));
    console.log("  own swing", J(r.hit_during_own_swing));
  }
}

/** Close looks at the things a number cannot judge: grip, guard, strike, death. */
async function shots() {
  const dir = path.join(HERE, "qc");
  fs.mkdirSync(dir, { recursive: true });
  const snap = async (name, expr) => {
    const url = await p.eval(expr);
    fs.writeFileSync(path.join(dir, `ingame_${name}.jpg`), Buffer.from(url.split(",")[1], "base64"));
  };
  for (const id of ids) {
    const spec = SPEC[id] ? J(SPEC[id]) : J(id);
    await p.eval(`(async () => { const B = __CASTBENCH__; await B.duel(${spec}, "murmillo", { dist: 1.5 }); B.step(50, { face: 0 }, { face: Math.PI }); })()`);
    await snap(`${id}_guard`, `__CASTBENCH__.shotOf("a", [3.2, -1.6, 1.3], [0.5, 0, 0.95], { fov: 36 })`);
    await snap(`${id}_hand`, `__CASTBENCH__.shotHand("a", "Right", [0.42, 0.30, 0.06])`);
    await snap(`${id}_hand2`, `__CASTBENCH__.shotHand("a", "Right", [0.05, -0.50, 0.12])`);
    await snap(`${id}_lefthand`, `__CASTBENCH__.shotHand("a", "Left", [0.50, 0.10, 0.10], { fov: 40 })`);
    await snap(`${id}_back`, `__CASTBENCH__.shotOf("a", [-2.6, -0.9, 1.6], [0.6, 0, 1.0], { fov: 40 })`);
    // each direction at the sim's damage tick
    const dirs = await p.eval(`(() => { const a = __CASTBENCH__.cur.A; return a.weapon.dirs; })()`);
    for (const d of dirs) {
      await p.eval(`(async () => { const B = __CASTBENCH__; await B.duel(${spec}, "murmillo", { dist: Math.min(B.cur.A.weapon.reach * 0.95, 2.2) }); B.step(40, { face: 0 }, { face: Math.PI }); B.step(1, { face: 0, attack: true, attackDir: ${J(d)} }); for (let i = 0; i < 90 && B.cur.A.phase !== "active"; i++) B.step(1, { face: 0 }, { face: Math.PI }); })()`);
      await snap(`${id}_strike_${d}`, `__CASTBENCH__.shotOf("a", [1.6, -3.4, 1.4], [0.9, 0, 1.0], { fov: 36 })`);
    }
    // block
    await p.eval(`(async () => { const B = __CASTBENCH__; await B.duel(${spec}, "murmillo", { dist: 1.5 }); B.step(70, { face: 0, block: true }, { face: Math.PI }); })()`);
    await snap(`${id}_block`, `__CASTBENCH__.shotOf("a", [3.2, -1.6, 1.3], [0.5, 0, 0.95], { fov: 36 })`);
    // walk and strafe, mid-stride
    await p.eval(`(async () => { const B = __CASTBENCH__; await B.duel(${spec}, "murmillo", { bx: -3.2, bz: 2.4 }); B.step(40, { face: 0 }); B.step(77, { face: 0, moveX: 1, moveZ: 0 }, { moveX: 1, moveZ: 0, face: Math.PI / 2 }); })()`);
    await snap(`${id}_strafe`, `__CASTBENCH__.shotOf("a", [3.4, 0, 1.2], [0, 0, 0.9], { fov: 36 })`);
    // both deaths, at rest
    for (const from of ["front", "behind"]) {
      await p.eval(`(async () => { const B = __CASTBENCH__; await B.duel("murmillo", ${spec}, { dist: 1.25, bHp: 1 }); ${from === "behind" ? "B.cur.Bf.facing = 0;" : ""} B.step(20, { face: 0 }, ${from === "behind" ? "{}" : "{ face: Math.PI }"}); for (let i = 0; i < 80 && B.cur.Bf.alive; i++) B.step(1, { face: 0, attack: i % 50 === 0, attackDir: "right" }, ${from === "behind" ? "{}" : "{ face: Math.PI }"}); B.step(300, { face: 0 }); })()`);
      await snap(`${id}_dead_${from}`, `__CASTBENCH__.shotOf("b", [0.6, -3.0, 0.55], [0, 0, 0.15], { fov: 40 })`);
    }
    console.log("shots", id);
  }
  await p.eval("__CASTBENCH__.end()");
}

const run = { attacks, loco, death, reactions, shots };
const list = test === "all" ? ["attacks", "loco", "death", "reactions"] : [test];
for (const t of list) { console.log(`\n== ${t} ==`); await run[t](); }
store.cast = await p.eval("(() => { const c = __FFG3D__.cast; return { mode: c.mode, rev: c.rev, bodies: c.bodies, classes: c.classes, clips: c.clips, standIns: c.standIns, fallbacks: c.fallbacks, oldPath: c.oldPath, errors: c.errors }; })()");
store.page_errors = errs;
save();
console.log("\ncast", J(store.cast));
console.log("page errors/warnings:", errs.length ? errs : "none");
await p.eval("__CASTBENCH__.end()");
p.close();
process.exit(0);
