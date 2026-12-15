// node play.mjs --label=<name> [--click="Enter the Arena" | --bout=<id>] [--seconds=90]
//               [--trace] [--traceSeconds=45] [--nobot] [--port=N] [--persona=<name> [--pseed=N]]
// Plays one bout in real time in the audit Chrome and writes runs/<label>_play.json.
// The bout is started the way a player starts it (a real click) unless --bout is
// given, in which case the game's own test hook starts that ladder entry.
import fs from "node:fs";
import path from "node:path";
import { page, browser, sleep, HERE, stats } from "./cdp.mjs";
import { traceStart, traceStop } from "./boot.mjs";
import { clickText } from "./click.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
const label = arg("label", "play"), port = +arg("port", 9333), seconds = +arg("seconds", 90);
const p = await page(port);
const b = arg("trace") ? await browser(port) : null;
await p.send("Runtime.enable");
const cons = [], errs = [];
p.on("Runtime.consoleAPICalled", (e) => cons.push(`[${e.type}] ` + e.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 240)));
p.on("Runtime.exceptionThrown", (e) => errs.push((e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 400)));
await p.send("Network.enable");
const reqs = [];
const byId = new Map();
p.on("Network.requestWillBeSent", (e) => { byId.set(e.requestId, { url: e.request.url.replace(/^https?:\/\/[^/]+\//, ""), t: Date.now() }); });
p.on("Network.loadingFinished", (e) => { const r = byId.get(e.requestId); if (r) { r.ms = Date.now() - r.t; r.kb = Math.round(e.encodedDataLength / 1024); reqs.push(r); } });

await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
// --persona=NAME [--pseed=N]: one of tools/rig/personas.mjs's scripted players
// (masher, audit, turtle, kiter, novice, duelist) presses the keys instead of
// the audit bot. personas.mjs has no imports, so it is injected as plain script.
if (arg("persona")) {
  const src = fs.readFileSync(path.join(HERE, "personas.mjs"), "utf8").replace(/^export\s+/gm, "");
  await p.eval(`(() => { ${src}\nwindow.__PERSONAS__ = { makePersona, PERSONA_NAMES }; })()`);
  await p.eval(`__BOT__.persona = ${JSON.stringify(String(arg("persona")))}; __BOT__.pseed = ${+arg("pseed", 1)};`);
}
const tStart = await p.eval("performance.now()");
const wall0 = Date.now();
if (b) await traceStart(b);

let started;
if (arg("bout")) started = await p.eval(`__FFG3D__.__test.startMatch(${JSON.stringify(arg("bout"))})`);
else {
  // A player's route: one real click per menu, in order ("A|B|C"; "X/Y" = either label).
  started = [];
  for (const step of String(arg("clicks", "Enter the Arena")).split("|")) {
    let r = null;
    for (let i = 0; i < 20; i++) { r = await clickText(p, step); if (!r.miss) break; await sleep(300); }
    started.push({ step, ok: !r.miss, miss: r.miss && r.miss.slice(0, 8) });
    await sleep(900);
  }
}
if (!arg("nobot")) await p.eval("__BOT__.start()");

const timeline = []; let lastState = "?"; let traceDone = !b; let ended = false; let fightAt = null;
const traceSeconds = +arg("traceSeconds", 45);
while ((Date.now() - wall0) / 1000 < seconds) {
  await sleep(400);
  const s = await p.eval(`(() => { const G = __FFG3D__, m = G.match; if (!m) return { state: null, menu: (document.getElementById("hud").innerText || "").replace(/\\s+/g, " ").slice(0, 160) };
    const h = m.hudState(); const pl = m.player;
    return { state: m.state, t: +m.time.toFixed(1), hp: pl ? Math.round(pl.hp) : null, foes: m.combat ? m.combat.hostilesTo(pl ? pl.team : 0).length : null, actors: G.bout && G.bout.stats ? G.bout.stats() : null, dpr: +G.renderer.getPixelRatio().toFixed(3), draws: G.renderer.info.render.calls, tris: G.renderer.info.render.triangles }; })()`);
  if (s.state !== lastState) { timeline.push({ at: +((Date.now() - wall0) / 1000).toFixed(1), ...s }); lastState = s.state; if (s.state === "fight" && fightAt === null) fightAt = Date.now(); }
  if (!traceDone && (Date.now() - wall0) / 1000 > traceSeconds) { traceDone = true; const n = await traceStop(b, path.join(HERE, "traces", `${label}_play.json`)); timeline.push({ at: +((Date.now() - wall0) / 1000).toFixed(1), traceMB: +(n / 1e6).toFixed(1) }); }
  if (s.state === null && timeline.length > 1 && timeline.some((x) => x.state === "fight")) { ended = true; break; }
}
if (!traceDone) { const n = await traceStop(b, path.join(HERE, "traces", `${label}_play.json`)); timeline.push({ traceMB: +(n / 1e6).toFixed(1) }); }
await p.eval("__BOT__.stop()");
const tEnd = await p.eval("performance.now()");

const snap = await p.eval(`(() => { const R = window.__AUD__, G = __FFG3D__; const t0 = ${tStart};
  const i0 = R.raf.findIndex((t) => t >= t0); const off = R.raf.length - R.work.length;
  return { tStart: t0, raf: R.raf.slice(Math.max(0, i0 - 1)), work: R.work.slice(Math.max(0, i0 - 1 - off)), steps: R.steps.slice(Math.max(0, i0 - 1 - off)),
    gpuMs: R.gpu.filter((g) => g[0] >= t0), long: R.long.filter((l) => l[0] >= t0), loaf: R.loaf.filter((l) => l.s >= t0), ev: R.ev.filter((e) => e[0] >= t0),
    links: (R.links || []).filter((t) => t >= t0),
    presses: window.__BOT__.presses, botTicks: window.__BOT__.ticks, stats: G.stats(), canvas: [G.renderer.domElement.width, G.renderer.domElement.height],
    result: (document.getElementById("hud").innerText || "").replace(/\\s+/g, " ").trim().slice(0, 500), heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null }; })()`);
const out = { label, started, timeline, ended, snap, console: cons, exceptions: errs, requests: reqs, tEnd };
fs.mkdirSync(path.join(HERE, "runs"), { recursive: true });
fs.writeFileSync(path.join(HERE, "runs", `${label}_play.json`), JSON.stringify(out));

// Window boundaries from the recorder's own state log.
const st = snap.ev.filter((e) => e[1] === "match");
const tOf = (name) => (st.find((e) => e[2] === name) || [null])[0];
const seg = (a, c) => { const iv = []; for (let i = 1; i < snap.raf.length; i++) if (snap.raf[i] >= a && snap.raf[i] <= c) iv.push(snap.raf[i] - snap.raf[i - 1]); return stats(iv); };
const fight = tOf("fight"), verdict = tOf("verdict") ?? tEnd, entry = tOf("entry");
console.log(JSON.stringify({
  label, started, ended, timeline,
  startToEntryMs: entry ? Math.round(entry - tStart) : null, entryToFightMs: entry && fight ? Math.round(fight - entry) : null,
  fightSeconds: fight ? +((verdict - fight) / 1000).toFixed(1) : null,
  intervals: { load: entry ? seg(tStart, entry) : null, ceremony: entry && fight ? seg(entry, fight) : null, fight: fight ? seg(fight, verdict) : null, afterFight: fight ? seg(verdict, tEnd) : null },
  windows: { tStart: Math.round(tStart), entry: entry && Math.round(entry), fight: fight && Math.round(fight), verdict: Math.round(verdict), tEnd: Math.round(tEnd) },
  canvas: snap.canvas, dpr: snap.stats.dpr, draws: snap.stats.drawCalls, tris: snap.stats.triangles, programs: snap.stats.programs, textures: snap.stats.textures,
  requestsDuringRun: reqs.map((r) => `${r.url.replace(/^colosseum\//, "")} ${r.kb}kB ${r.ms}ms`), exceptions: errs, botPresses: snap.presses.length, result: snap.result.slice(0, 260),
}, null, 1));
p.close(); if (b) b.close();
process.exit(0);
