// node critic_watch.mjs --port=N --label=<name> (--bout=id | --clicks="A|B") [--interval=400] [--seconds=150] [--nocrop]
// Critic lane: start one bout, keep the audit bot playing for the WHOLE bout, and
// photograph densely: the first second after load, the fight every --interval ms,
// a burst at every death, and the result screen. Each frame is tagged with the
// sim phase of every fighter and (new cast) the clip each CastActor is playing.
// Also collects console errors / exceptions. Read-only on the game.
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
import { clickText } from "./click.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
const label = arg("label", "cw"), port = +arg("port", 9333), interval = +arg("interval", 400), seconds = +arg("seconds", 150);
const dir = path.join(HERE, "shots", label); fs.mkdirSync(dir, { recursive: true });
const p = await page(port);
await p.send("Runtime.enable");
const errs = [];
p.on("Runtime.exceptionThrown", (e) => errs.push((e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 300)));
p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error" || e.type === "warning") errs.push(`[${e.type}] ` + e.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300)); });
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));

if (arg("bout")) { await p.eval(`__FFG3D__.__test.menu && __FFG3D__.__test.menu('none')`).catch(() => {}); console.log("start", JSON.stringify(await p.eval(`__FFG3D__.__test.startMatch(${JSON.stringify(arg("bout"))})`))); }
else for (const step of String(arg("clicks")).split("|")) {
  let r = null; for (let i = 0; i < 20; i++) { r = await clickText(p, step); if (!r.miss) break; await sleep(300); }
  console.log("click", step, r.miss ? "MISS " + JSON.stringify(r.miss.slice(0, 8)) : "ok"); await sleep(700);
}
await p.eval("__BOT__.start()");

const STATE = `(() => { const G = __FFG3D__, m = G.match; if (!m) return { none: true, hud: (document.getElementById("hud").innerText || "").replace(/\\s+/g, " ").slice(0, 200), W: innerWidth, H: innerHeight };
  const cam = G.camera, W = innerWidth, H = innerHeight;
  const proj = (x, y, z) => { const e = cam.matrixWorldInverse.elements, pe = cam.projectionMatrix.elements;
    const vx = e[0]*x + e[4]*y + e[8]*z + e[12], vy = e[1]*x + e[5]*y + e[9]*z + e[13], vz = e[2]*x + e[6]*y + e[10]*z + e[14], vw = e[3]*x + e[7]*y + e[11]*z + e[15];
    const cx = pe[0]*vx + pe[4]*vy + pe[8]*vz + pe[12]*vw, cy = pe[1]*vx + pe[5]*vy + pe[9]*vz + pe[13]*vw, cw = pe[3]*vx + pe[7]*vy + pe[11]*vz + pe[15]*vw;
    return [Math.round((cx / cw * 0.5 + 0.5) * W), Math.round((1 - (cy / cw * 0.5 + 0.5)) * H)]; };
  const f = (m.combat ? m.combat.fighters : []).map((a) => ({ id: a.id, alive: a.alive, phase: a.phase, dir: a.attackDir || a.dir || null, hp: Math.round(a.hp), x: +a.x.toFixed(2), z: +a.z.toFixed(2), s: proj(a.x, 1.0, a.z) }));
  let ca = []; try { ca = G.cast && G.cast.actors ? G.cast.actors().map((d) => ({ id: d.id, slug: d.slug, play: d.playing, ovr: d.override && (d.override.kind + ":" + d.override.name + "@" + d.override.t), legs: d.legs && d.legs.name, dead: d.dead, bind: d.bindDistDeg })) : []; } catch (e) { ca = [String(e)]; }
  return { state: m.state, t: +m.time.toFixed(2), f, ca, W, H, mode: G.cast && G.cast.mode }; })()`;

const log = []; let k = 0; const wall0 = Date.now(); let lastShot = 0; let deadSeen = new Set(); let burst = 0; let preShots = 0; let endShots = 0; let noneShots = 0;
async function shoot(s, why) {
  const tag = String(k).padStart(3, "0");
  const full = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 72, clip: { x: 0, y: 0, width: s.W, height: s.H, scale: 0.6 } });
  fs.writeFileSync(path.join(dir, `${tag}_full.jpg`), Buffer.from(full.data, "base64"));
  if (!arg("nocrop") && s.f && s.f.length) {
    const pts = s.f.filter((a) => a.s[0] > -200 && a.s[0] < s.W + 200).map((a) => a.s);
    if (pts.length) {
      const cx = pts.reduce((a, c) => a + c[0], 0) / pts.length, cy = pts.reduce((a, c) => a + c[1], 0) / pts.length;
      const w = 700, h = 560;
      const x = Math.max(0, Math.min(s.W - w, cx - w / 2)), y = Math.max(0, Math.min(s.H - h, cy - h / 2 - 40));
      const crop = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 82, clip: { x, y, width: w, height: h, scale: 1.2 } });
      fs.writeFileSync(path.join(dir, `${tag}_crop.jpg`), Buffer.from(crop.data, "base64"));
    }
  }
  log.push({ k, why, wall: +((Date.now() - wall0) / 1000).toFixed(2), state: s.state || "none", t: s.t, f: s.f && s.f.map((a) => `${a.id}:${a.phase}:${a.hp}${a.alive ? "" : ":dead"}`), ca: s.ca, hud: s.hud });
  k++; lastShot = Date.now();
}
let sawFight = false;
while ((Date.now() - wall0) / 1000 < seconds) {
  const s = await p.eval(STATE);
  if (s.none) {
    if (sawFight && noneShots < 2) { await sleep(1200); await shoot(await p.eval(STATE), "result"); noneShots++; }
    if (sawFight && noneShots >= 2) break;
    await sleep(200); continue;
  }
  if (s.state !== "fight") {
    if (!sawFight && preShots < 4 && Date.now() - lastShot > (preShots === 0 ? 0 : 2500)) { await shoot(s, "pre:" + s.state); preShots++; }
    if (sawFight && endShots < 6 && Date.now() - lastShot > 700) { await shoot(s, "post:" + s.state); endShots++; }
    await sleep(150); continue;
  }
  sawFight = true;
  for (const a of s.f) if (!a.alive && !deadSeen.has(a.id)) { deadSeen.add(a.id); burst = 5; }
  if (burst > 0 && Date.now() - lastShot > 250) { await shoot(s, "death"); burst--; continue; }
  if (Date.now() - lastShot >= interval) await shoot(s, "fight");
  else await sleep(40);
}
await p.eval("__BOT__.stop()");
const cast = await p.eval("JSON.stringify({mode: __FFG3D__.cast && __FFG3D__.cast.mode, errors: __FFG3D__.cast && __FFG3D__.cast.errors, fallbacks: __FFG3D__.cast && __FFG3D__.cast.fallbacks, standIns: __FFG3D__.cast && __FFG3D__.cast.standIns, history: __FFG3D__.cast && __FFG3D__.cast.history.slice(-8)})");
fs.writeFileSync(path.join(dir, "log.json"), JSON.stringify({ log, errs, cast: JSON.parse(cast) }, null, 1));
console.log(JSON.stringify({ frames: k, errs: errs.slice(0, 10), states: [...new Set(log.map((l) => l.state))], last: log.slice(-2).map((l) => l.hud || l.f) }));
console.log(dir);
p.close(); process.exit(0);
