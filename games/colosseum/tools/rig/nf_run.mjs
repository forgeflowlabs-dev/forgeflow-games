// node nf_run.mjs --port=9334 --bout=v1 [--modes=wait,kickwait] [--modelen=8] [--seconds=40]
//                 [--diff=easy|normal] [--mercy=N] [--pre=<js>] [--nodirector] [--out=<file.json>]
// New-fight lane (2026-12-01). Real-time play of one bout in the rig Chrome with the duel_rec
// recorder + ship director (real key events), NO screenshots: for reading what the sim and the
// view do in real play. Writes shots/new_fight/runs/<out> with the events, the HUD hints shown,
// per-row compact fighter state, the match's own numbers (difficulty, mercy, enemy hp / damage
// multipliers) and any exception / console error.
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const flag = (k) => process.argv.includes(`--${k}`);
const port = +arg("port", 9334), bout = arg("bout", "v1"), secs = +arg("seconds", 40);
const out = path.join(HERE, "shots", "new_fight", "runs", arg("out", `run_${bout}.json`));
fs.mkdirSync(path.dirname(out), { recursive: true });
const p = await page(port);
const errs = [];
p.on("Runtime.exceptionThrown", (e) => errs.push({ exc: e.exceptionDetails && (e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text) }));
p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error") errs.push({ console: (e.args || []).map((a) => a.value || a.description).join(" ") }); });
await p.send("Runtime.enable");
await p.eval(`(() => { for (const c of ["KeyW","KeyA","KeyS","KeyD","KeyJ","KeyK","KeyE","ShiftLeft","Space"]) window.dispatchEvent(new KeyboardEvent("keyup", { code: c, key: c, bubbles: true })); if (window.__DREC__) window.__DREC__.director = null; return 1; })()`);
await p.eval(fs.readFileSync(path.join(HERE, "duel_rec.js"), "utf8"));
await p.eval(fs.readFileSync(path.join(HERE, "ship_rec_ext.js"), "utf8"));
await p.eval(fs.readFileSync(path.join(HERE, "ship_director.js"), "utf8"));
for (const f of (arg("pre", "") || "").split(",").filter(Boolean)) await p.eval(fs.readFileSync(path.join(HERE, f), "utf8"));
if (flag("nodirector")) await p.eval("(__DREC__.director = null, 1)");
await p.eval(`(__DREC__.modeLen = ${+arg("modelen", 8)}, __DREC__.modes = ${arg("modes", null) ? JSON.stringify(arg("modes", "").split(",")) : "null"}, __DREC__.mode = 0, __DREC__.modeT = 0, 1)`);
if (arg("diff", null)) await p.eval(`(__FFG3D__.inventory.settings.difficulty = ${JSON.stringify(arg("diff"))}, 1)`);
if (arg("mercy", null) != null) await p.eval(`((__FFG3D__.inventory.mercy = __FFG3D__.inventory.mercy || {}), (+${+arg("mercy")} > 0 ? __FFG3D__.inventory.mercy[${JSON.stringify(bout)}] = ${+arg("mercy")} : delete __FFG3D__.inventory.mercy[${JSON.stringify(bout)}]), 1)`);
// the HUD hints: wrap hud.hint to log them
await p.eval(`(() => { const h = __FFG3D__.hud; window.__NFH__ = []; if (h && !h.__nfw) { const o = h.hint.bind(h); h.hint = (t, s) => { window.__NFH__.push({ t: __FFG3D__.match ? +__FFG3D__.match.combat.time.toFixed(2) : -1, text: t }); return o(t, s); }; if (h.pulseStamina) { const q = h.pulseStamina.bind(h); h.pulseStamina = (t, ...r) => { window.__NFH__.push({ t: __FFG3D__.match ? +__FFG3D__.match.combat.time.toFixed(2) : -1, text: 'STAMINA: ' + t }); return q(t, ...r); }; } h.__nfw = 1; } return !!h; })()`);
await p.eval(`(__FFG3D__.__test.hold.on = false, __FFG3D__.__test.hold.onFrame = __DREC__.onFrame, __FFG3D__.__test.menu('none'), 1)`);
await p.eval(`__FFG3D__.__test.startMatch(${JSON.stringify(bout)}).then(() => { const m = __FFG3D__.match; window.__NFL__ = []; if (m && m.tutorLesson) { const o = m.tutorLesson.bind(m); m.tutorLesson = (k, s) => { window.__NFL__.push({ t: +m.combat.time.toFixed(2), kind: k, sec: s, php: +(m.player ? m.player.hp : 0).toFixed(1) }); return o(k, s); }; } return 1; })`);
for (let i = 0; i < 400; i++) { const st = await p.eval("__FFG3D__.match ? __FFG3D__.match.state : 'none'"); if (st === "fight") break; await sleep(100); }
await p.eval("(__DREC__.rows.length = 0, 1)");
// HELD stepping (boot.js FRAME_HOLD): every drawn frame runs exactly `--every` sim ticks, so the
// sim advances at its own clock whatever the frame rate; every frame is still drawn by the game.
const every = +arg("every", 3);
await p.eval("(__FFG3D__.__test.hold.on = true, 1)");
for (let i = 0; i < secs * 60 / every; i++) {
  const r = await p.eval(`(async () => { const H = __FFG3D__.__test.hold; const d0 = H.drawn; H.steps = ${every}; for (let k = 0; k < 400 && H.drawn === d0; k++) await new Promise((r) => setTimeout(r, 2)); return __FFG3D__.match ? __FFG3D__.match.state : 'none'; })()`);
  if (r !== "fight") break;
}
await p.eval("(__FFG3D__.__test.hold.on = false, 1)");
const info = await p.eval(`(() => { const m = __FFG3D__.match; if (!m) return null; return { state: m.state, time: +m.combat.time.toFixed(2), difficulty: m.difficulty, mercy: m.mercy, opts: __FFG3D__.__test.boutOpts(),
  fighters: m.combat.fighters.map((f) => ({ id: f.id, team: f.team, hp: +f.hp.toFixed(1), maxHp: f.maxHp, dmgOut: f._dmgOut ?? null, diffWindup: f._diffWindup ?? null, skill: m.brains.get(f.id) ? m.brains.get(f.id).skillName : null, drop: m.brains.get(f.id) ? (m.brains.get(f.id).decisionDrop ?? m.brains.get(f.id)._drop ?? null) : null })) }; })()`);
await p.eval("(__FFG3D__.__test.hold.onFrame = null, __DREC__.releaseAll(), 1)");
const rows = await p.eval("__DREC__.rows.map((r) => ({ t: r.t, ev: r.ev, keys: r.keys, f: r.f.map((x) => ({ id: x.id, ph: x.ph, pT: x.pT, mv: x.mv, hp: x.hp, st: x.st, blk: x.blk, ng: x.ng, x: x.x, z: x.z, fa: x.fa, clip: x.clip, ovr: x.ovr, ct: x.ct, fan: x.fan, hips: x.hips })) }))");
const hints = await p.eval("window.__NFH__");
const ev = rows.flatMap((r) => r.ev);
const count = {};
for (const e of ev) { const k = e.type + (e.move ? ":" + e.move : "") + (e.unparryable ? "!U" : "") + (e.guarded !== undefined ? ":g" + (+e.guarded) : ""); count[k] = (count[k] || 0) + 1; }
fs.writeFileSync(out, JSON.stringify({ bout, info, hints, errs, count, ev, rows, log: await p.eval("__DREC__.log"), nf: await p.eval("__DREC__.nf || null"), lessons: await p.eval("window.__NFL__ || null") }));
console.log(JSON.stringify({ out: path.basename(out), info: info && { state: info.state, time: info.time, difficulty: info.difficulty, mercy: info.mercy, fighters: info.fighters }, hints: hints.map((h) => h.t + " " + h.text), errs, count, lessons: await p.eval("window.__NFL__ || null"), tut: await p.eval("__DREC__.nf && __DREC__.nf.tut ? __DREC__.nf.tut.log : null") }, null, 0));
p.close(); process.exit(0);
