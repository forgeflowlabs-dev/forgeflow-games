// node visual_ab.mjs --label=<name> --clicks="A|B|C"
// Controlled visual comparisons inside ONE live bout, using only switches the
// running build already exposes (nothing is saved, nothing in the repo changes):
//   A as shipped · B full resolution · C + afternoon light · D + post off · E + pose overlays off
// Each variant gets three photographs of the fighters plus measurements of
// where their feet and blades actually are.
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
import { clickText } from "./click.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
const label = arg("label", "ab"), port = +arg("port", 9333);
const dir = path.join(HERE, "shots", label); fs.mkdirSync(dir, { recursive: true });
const p = await page(port);
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
if (arg("bout")) await p.eval(`__FFG3D__.__test.startMatch(${JSON.stringify(arg("bout"))})`);
else for (const step of String(arg("clicks", "")).split("|").filter(Boolean)) {
  let r = null; for (let i = 0; i < 25; i++) { r = await clickText(p, step); if (!r.miss) break; await sleep(300); }
  console.log("click", step, r.miss ? "MISS " + JSON.stringify(r.miss.slice(0, 8)) : "ok"); await sleep(900);
}
if (arg("passive")) await p.eval("__BOT__.passive = true");
await p.eval("__BOT__.start()");
for (let i = 0; i < 120; i++) { const s = await p.eval("__FFG3D__.match ? __FFG3D__.match.state : null"); if (s === "fight") break; await sleep(250); }
await sleep(3500);

const MEASURE = `(() => { const G = __FFG3D__, m = G.match; if (!m || !G.bout) return null;
  const V = G.camera.position.constructor; const out = []; const W = innerWidth, H = innerHeight; const cam = G.camera;
  const proj = (v) => { const q = v.clone().project(cam); return [Math.round((q.x * 0.5 + 0.5) * W), Math.round((1 - (q.y * 0.5 + 0.5)) * H)]; };
  for (const [id, rec] of G.bout.actors) {
    const a = rec.actor, f = rec.fighter; if (!a || !a.model) continue;
    let minFoot = 1e9, minToe = 1e9, minAny = 1e9, tip = null, hand = null; const names = [];
    a.model.updateWorldMatrix(true, true);
    a.model.traverse((o) => {
      if (o.isBone) { const w = o.getWorldPosition(new V()); if (w.y < minAny) minAny = w.y;
        if (/foot/i.test(o.name)) minFoot = Math.min(minFoot, w.y); if (/toe/i.test(o.name)) minToe = Math.min(minToe, w.y);
        if (/righthand$/i.test(o.name) || /^RightHand$/.test(o.name)) hand = w; }
      if (o.name === "weapon_mount" && !tip) { const base = o.getWorldPosition(new V()); const up = new V(0, 1, 0).transformDirection(o.matrixWorld); tip = { base: base.toArray().map((x) => +x.toFixed(2)), dirY: +up.y.toFixed(2) }; }
    });
    out.push({ id, phase: f.phase, clip: a.currentName, rootY: +a.pos.y.toFixed(3), lowestBoneY: +minAny.toFixed(3), footBoneY: +minFoot.toFixed(3), toeBoneY: minToe > 1e8 ? null : +minToe.toFixed(3),
      meshLowestY: (a.constructor && G.actors && typeof a.lowestY === "function") ? +a.lowestY().toFixed(3) : null, weapon: tip, screen: proj(new V(f.x, 1.0, f.z)), x: +f.x.toFixed(2), z: +f.z.toFixed(2) });
  }
  const pl = m.player; const d = out.length > 1 ? Math.hypot(out[0].x - out[1].x, out[0].z - out[1].z) : null;
  return { t: +m.time.toFixed(2), state: m.state, tod: G.sky.todKey, dpr: +G.renderer.getPixelRatio().toFixed(3), post: G.post.enabled, dist: d && +d.toFixed(2), actors: out, W, H }; })()`;

const VARIANTS = [
  ["A_shipped", ""],
  ["B_fullres", "(() => { const G = __FFG3D__; G.renderer.setPixelRatio(1.25); G.renderer.setSize(innerWidth, innerHeight, false); G.post.resize(innerWidth * 1.25, innerHeight * 1.25); return G.renderer.getPixelRatio(); })()"],
  ["C_afternoon", "__FFG3D__.__test.setTimeOfDay('afternoon')"],
  ["F_poston", "(() => { __FFG3D__.post.setEnabled(true); return __FFG3D__.post.enabled; })()"],
  ["D_postoff", "(() => { __FFG3D__.post.setEnabled(false); return __FFG3D__.post.enabled; })()"],
  ["E_poseoverlays_off", "(() => { const G = __FFG3D__; let n = 0; for (const rec of G.bout.actors.values()) { rec.actor._swordGuard = () => {}; rec.actor._guardPose = () => {}; n++; } return n; })()"],
];
const want = arg("variants") ? String(arg("variants")).split(",") : null;
const log = [];
for (const [name, js] of VARIANTS.filter((v) => !want || want.some((w) => v[0].startsWith(w)))) {
  let applied = null; if (js) { try { applied = await p.eval(js); } catch (e) { applied = "ERR " + e.message; } }
  await sleep(1400);
  for (let k = 0; k < 3; k++) {
    const s = await p.eval(MEASURE);
    if (!s || s.state !== "fight") { log.push({ name, k, ended: true }); break; }
    const pts = s.actors.map((a) => a.screen).filter((q) => q[0] > -100 && q[0] < s.W + 100);
    const cx = pts.reduce((a, c) => a + c[0], 0) / (pts.length || 1), cy = pts.reduce((a, c) => a + c[1], 0) / (pts.length || 1);
    const w = 700, h = 600; const x = Math.max(0, Math.min(s.W - w, cx - w / 2)), y = Math.max(0, Math.min(s.H - h, cy - h / 2 - 30));
    const crop = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 82, clip: { x, y, width: w, height: h, scale: 1.25 } });
    fs.writeFileSync(path.join(dir, `${name}_${k}.jpg`), Buffer.from(crop.data, "base64"));
    if (k === 0) { const full = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 68, clip: { x: 0, y: 0, width: s.W, height: s.H, scale: 0.5 } }); fs.writeFileSync(path.join(dir, `${name}_full.jpg`), Buffer.from(full.data, "base64")); }
    log.push({ name, k, applied, t: s.t, tod: s.tod, dpr: s.dpr, post: s.post, dist: s.dist, actors: s.actors.map((a) => ({ id: a.id, phase: a.phase, clip: a.clip, rootY: a.rootY, lowestBoneY: a.lowestBoneY, footBoneY: a.footBoneY, toeBoneY: a.toeBoneY, bladeUpY: a.weapon && a.weapon.dirY })) });
    await sleep(900);
  }
}
await p.eval("__BOT__.stop()");
fs.writeFileSync(path.join(dir, "log.json"), JSON.stringify(log, null, 1));
for (const l of log) console.log(JSON.stringify(l));
console.log(dir);
p.close(); process.exit(0);
