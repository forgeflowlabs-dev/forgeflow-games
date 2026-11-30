// node watch.mjs --label=<name> [--clicks="A|B"] [--bout=id] [--n=10] [--interval=1500] [--when=fight] [--nobot]
// Starts a bout and photographs what the PLAYER sees while it runs: one
// half-scale full frame plus a full-resolution crop around the fighters, each
// tagged with what the sim says is happening at that instant.
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
import { clickText } from "./click.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
const label = arg("label", "watch"), n = +arg("n", 10), interval = +arg("interval", 1500), port = +arg("port", 9333);
const when = arg("when", "any");
const dir = path.join(HERE, "shots", label); fs.mkdirSync(dir, { recursive: true });
const p = await page(port);
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));

if (arg("bout")) await p.eval(`__FFG3D__.__test.startMatch(${JSON.stringify(arg("bout"))})`);
else if (arg("clicks")) for (const step of String(arg("clicks")).split("|")) {
  let r = null; for (let i = 0; i < 20; i++) { r = await clickText(p, step); if (!r.miss) break; await sleep(300); }
  console.log("click", step, r.miss ? "MISS " + JSON.stringify(r.miss.slice(0, 8)) : "ok"); await sleep(900);
}
if (!arg("nobot")) await p.eval("__BOT__.start()");

const STATE = `(() => { const G = __FFG3D__, m = G.match; if (!m) return null;
  const cam = G.camera, W = innerWidth, H = innerHeight;
  const proj = (x, y, z) => { const v = { x, y, z }; const e = cam.matrixWorldInverse.elements, pe = cam.projectionMatrix.elements;
    const vx = e[0]*x + e[4]*y + e[8]*z + e[12], vy = e[1]*x + e[5]*y + e[9]*z + e[13], vz = e[2]*x + e[6]*y + e[10]*z + e[14], vw = e[3]*x + e[7]*y + e[11]*z + e[15];
    const cx = pe[0]*vx + pe[4]*vy + pe[8]*vz + pe[12]*vw, cy = pe[1]*vx + pe[5]*vy + pe[9]*vz + pe[13]*vw, cw = pe[3]*vx + pe[7]*vy + pe[11]*vz + pe[15]*vw;
    return [Math.round((cx / cw * 0.5 + 0.5) * W), Math.round((1 - (cy / cw * 0.5 + 0.5)) * H)]; };
  const f = (m.combat ? m.combat.fighters : []).map((a) => ({ id: a.id, team: a.team, alive: a.alive, phase: a.phase, hp: Math.round(a.hp), x: +a.x.toFixed(2), z: +a.z.toFixed(2), s: proj(a.x, 1.0, a.z), beast: !!a.isBeast }));
  const pl = m.player; const d = f.length > 1 && pl ? Math.min(...f.filter((a) => a.id !== pl.id).map((a) => Math.hypot(a.x - pl.x, a.z - pl.z))) : null;
  return { state: m.state, t: +m.time.toFixed(2), f, dist: d && +d.toFixed(2), dpr: +G.renderer.getPixelRatio().toFixed(3), canvas: [G.renderer.domElement.width, G.renderer.domElement.height], W, H,
    playing: G.bout && G.bout.stats ? G.bout.stats() : null }; })()`;

const log = [];
for (let i = 0, tries = 0; i < n && tries < 400; tries++) {
  const s = await p.eval(STATE);
  if (!s) { await sleep(300); if (log.length && tries > 60) break; continue; }
  if (when !== "any" && s.state !== when) { await sleep(250); continue; }
  const full = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 70, clip: { x: 0, y: 0, width: s.W, height: s.H, scale: 0.5 } });
  fs.writeFileSync(path.join(dir, `${String(i).padStart(2, "0")}_full.jpg`), Buffer.from(full.data, "base64"));
  const pts = s.f.filter((a) => a.s[0] > -200 && a.s[0] < s.W + 200).map((a) => a.s);
  if (pts.length) {
    const cx = pts.reduce((a, c) => a + c[0], 0) / pts.length, cy = pts.reduce((a, c) => a + c[1], 0) / pts.length;
    const w = 760, h = 620;
    const x = Math.max(0, Math.min(s.W - w, cx - w / 2)), y = Math.max(0, Math.min(s.H - h, cy - h / 2 - 40));
    const crop = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 80, clip: { x, y, width: w, height: h, scale: 1.25 } });
    fs.writeFileSync(path.join(dir, `${String(i).padStart(2, "0")}_crop.jpg`), Buffer.from(crop.data, "base64"));
  }
  log.push({ i, state: s.state, t: s.t, dist: s.dist, dpr: s.dpr, canvas: s.canvas, fighters: s.f.map((a) => `${a.id}:${a.phase}:${a.hp}${a.alive ? "" : ":dead"}`) });
  i++;
  await sleep(interval);
}
await p.eval("__BOT__.stop()");
fs.writeFileSync(path.join(dir, "log.json"), JSON.stringify(log, null, 1));
console.log(JSON.stringify(log));
console.log(dir);
p.close(); process.exit(0);
