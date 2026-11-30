// node critic_cast.mjs --port=N --label=<name> (--bout=id | --clicks="A|B") [--interval=200] [--seconds=150] [--persona=duelist]
// Critic lane, dense version of critic_watch.mjs: uses Page.startScreencast (no
// readback stall) and saves a frame every --interval ms, each tagged with the sim
// state polled alongside (phase per fighter, screen position of each fighter's
// hips/head/feet for offline crops, CastActor clip). Ends after the result screen.
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
import { clickText } from "./click.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
const label = arg("label", "cc"), port = +arg("port", 9333), interval = +arg("interval", 200), seconds = +arg("seconds", 150);
const dir = path.join(HERE, "shots", label); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
const p = await page(port);
await p.send("Runtime.enable"); await p.send("Page.enable");
const errs = [];
p.on("Runtime.exceptionThrown", (e) => errs.push((e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 300)));
p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error" || e.type === "warning") errs.push(`[${e.type}] ` + e.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300)); });
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
if (arg("persona")) {
  const src = fs.readFileSync(path.join(HERE, "personas.mjs"), "utf8").replace(/^export\s+/gm, "");
  await p.eval(`(() => { ${src}\nwindow.__PERSONAS__ = { makePersona, PERSONA_NAMES }; })()`);
  await p.eval(`__BOT__.persona = ${JSON.stringify(String(arg("persona")))}; __BOT__.pseed = ${+arg("pseed", 1)};`);
}

const STATE = `(() => { const G = __FFG3D__, m = G.match; if (!m) return { none: true, hud: (document.getElementById("hud").innerText || "").replace(/\\s+/g, " ").slice(0, 200) };
  const cam = G.camera, W = innerWidth, H = innerHeight;
  const proj = (x, y, z) => { const e = cam.matrixWorldInverse.elements, pe = cam.projectionMatrix.elements;
    const vx = e[0]*x + e[4]*y + e[8]*z + e[12], vy = e[1]*x + e[5]*y + e[9]*z + e[13], vz = e[2]*x + e[6]*y + e[10]*z + e[14], vw = e[3]*x + e[7]*y + e[11]*z + e[15];
    const cx = pe[0]*vx + pe[4]*vy + pe[8]*vz + pe[12]*vw, cy = pe[1]*vx + pe[5]*vy + pe[9]*vz + pe[13]*vw, cw = pe[3]*vx + pe[7]*vy + pe[11]*vz + pe[15]*vw;
    return [Math.round((cx / cw * 0.5 + 0.5) * W), Math.round((1 - (cy / cw * 0.5 + 0.5)) * H), +cw.toFixed(2)]; };
  const f = (m.combat ? m.combat.fighters : []).map((a) => ({ id: a.id, alive: a.alive, phase: a.phase, hp: Math.round(a.hp), x: +a.x.toFixed(2), z: +a.z.toFixed(2), facing: a.facing != null ? +a.facing.toFixed(2) : null, foot: proj(a.x, 0, a.z), head: proj(a.x, 1.9, a.z) }));
  let ca = []; try { ca = G.cast && G.cast.actors ? G.cast.actors().map((d) => ({ id: d.id, play: d.playing, ovr: d.override && (d.override.kind + ":" + d.override.name + "@" + d.override.t + "x" + d.override.rate), legs: d.legs && d.legs.name, dead: d.dead, bind: d.bindDistDeg, lift: d.lift })) : []; } catch (e) { ca = [String(e)]; }
  return { state: m.state, t: +m.time.toFixed(2), f, ca, W, H }; })()`;

let cur = null, k = 0, lastSave = 0, done = false;
const log = [];
p.on("Page.screencastFrame", (e) => {
  p.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => {});
  if (done || !cur) return;
  const now = Date.now();
  const want = cur.none ? now - lastSave > 1500 : (cur.state === "fight" ? now - lastSave >= interval : now - lastSave >= 900);
  if (!want) return;
  lastSave = now;
  const tag = String(k).padStart(4, "0");
  fs.writeFileSync(path.join(dir, `${tag}.jpg`), Buffer.from(e.data, "base64"));
  log.push({ k, tag, ts: now, meta: { w: e.metadata.deviceWidth, h: e.metadata.deviceHeight }, ...cur });
  k++;
});
if (arg("probe")) await p.eval(fs.readFileSync(path.join(HERE, "critic_probe.js"), "utf8") + ";window.__CRIT__.rows = []; window.__CRIT__.on = true;");
if (!arg("noshots")) await p.send("Page.startScreencast", { format: "jpeg", quality: 85, everyNthFrame: 1 });

const wall0 = Date.now();
if (arg("bout")) { try { await p.eval(`__FFG3D__.__test.menu('none')`); } catch {} console.log("start", JSON.stringify(await p.eval(`__FFG3D__.__test.startMatch(${JSON.stringify(arg("bout"))})`))); }
else for (const step of String(arg("clicks")).split("|")) {
  let r = null; for (let i = 0; i < 20; i++) { r = await clickText(p, step); if (!r.miss) break; await sleep(300); }
  console.log("click", step, r.miss ? "MISS " + JSON.stringify(r.miss.slice(0, 8)) : "ok"); await sleep(600);
}
await p.eval("__BOT__.start()");
let sawFight = false, noneSince = 0; const deadAt = {}, corpseDone = {}, corpseSnaps = [];
while ((Date.now() - wall0) / 1000 < seconds) {
  try { cur = await p.eval(STATE); } catch (e) { await sleep(100); continue; }
  if (cur.state === "fight") sawFight = true;
  if (arg("probe") && !cur.none && cur.f) {
    for (const f of cur.f) if (!f.alive && !deadAt[f.id]) deadAt[f.id] = Date.now();
    for (const id of Object.keys(deadAt)) if (!corpseDone[id] && Date.now() - deadAt[id] > 4000) {
      corpseDone[id] = true;
      try { corpseSnaps.push({ id, wall: Date.now() - wall0, t: cur.t, state: cur.state, data: await p.eval("window.__CRIT__.corpses()") }); } catch (e) { corpseSnaps.push({ id, err: String(e) }); }
    }
  }
  if (cur.none && sawFight) { if (!noneSince) noneSince = Date.now(); if (Date.now() - noneSince > 3500) break; }
  await sleep(60);
}
done = true;
if (!arg("noshots")) await p.send("Page.stopScreencast");
if (arg("probe")) {
  const rows = await p.eval("JSON.stringify({rows: (window.__CRIT__||{}).rows || [], err: (window.__CRIT__||{}).err || null, corpses: window.__CRIT__ && window.__CRIT__.corpses ? __CRIT__.corpses() : null})");
  fs.writeFileSync(path.join(dir, "probe.json"), rows);
  fs.writeFileSync(path.join(dir, "corpses.json"), JSON.stringify(corpseSnaps, null, 1));
  await p.eval("window.__CRIT__ && (__CRIT__.rows = [], __CRIT__.on = false)");
}
await p.eval("__BOT__.stop()");
const cast = await p.eval("JSON.stringify({mode: __FFG3D__.cast && __FFG3D__.cast.mode, errors: __FFG3D__.cast && __FFG3D__.cast.errors, fallbacks: __FFG3D__.cast && __FFG3D__.cast.fallbacks, standIns: __FFG3D__.cast && __FFG3D__.cast.standIns, history: __FFG3D__.cast && __FFG3D__.cast.history.slice(-8)})");
fs.writeFileSync(path.join(dir, "log.json"), JSON.stringify({ log, errs, cast: JSON.parse(cast) }, null, 1));
const byState = {}; for (const l of log) { const s = l.none ? "none" : l.state; byState[s] = (byState[s] || 0) + 1; }
console.log(JSON.stringify({ frames: k, byState, errs: errs.slice(0, 10), result: (log.filter((l) => l.none).pop() || {}).hud }));
console.log(dir);
p.close(); process.exit(0);
