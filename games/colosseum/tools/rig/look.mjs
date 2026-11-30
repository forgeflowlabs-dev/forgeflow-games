// node look.mjs --label=<dir> --tag=<frame> [--port=9333] [--keephud] [--json]
// PD-00 look probe (presentation spec 3.7 / 10). Photographs what the player
// sees RIGHT NOW in the rig Chrome and measures it:
//   1. projects world points to screen rectangles: sunlit sand and wall-shaded
//      sand (classified with sky.sunlitAt, away from shadow edges, lifts,
//      gates and fighters), the podium marble in sun and in shade, each closed
//      gate's void, the player's torso; and each fighter's height as a share
//      of the frame height;
//   2. takes a lossless screenshot (HUD hidden for the instant of the capture
//      unless --keephud) and projects again; patches that moved > --tol px (default 12) between
//      the two projections (camera motion) are dropped;
//   3. runs look_stats.py on the image + rectangles and prints the numbers.
// Writes shots/<label>/<tag>.png, <tag>.jpg (half size, for viewing),
// <tag>_rects.json and <tag>_look.json. Never changes game state except the
// HUD's visibility for ~100 ms.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { page, sleep, HERE } from "./cdp.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
const label = arg("label", "look"), tag = arg("tag", "frame"), port = +arg("port", 9333);
const dir = path.join(HERE, "shots", label); fs.mkdirSync(dir, { recursive: true });

const PROBE = `(() => {
  const G = __FFG3D__, cam = G.camera, W = innerWidth, H = innerHeight, sky = G.sky;
  const V = cam.position.constructor;
  cam.updateMatrixWorld();
  const P = (x, y, z) => { const v = new V(x, y, z).project(cam); return (v.z > -1 && v.z < 1) ? [(v.x * 0.5 + 0.5) * W, (1 - (v.y * 0.5 + 0.5)) * H] : null; };
  const inFrame = (s, m = 10) => s && s[0] > m && s[0] < W - m && s[1] > m && s[1] < H - m;
  const dims = G.__test.dims(), fa = dims.floor.a, fb = dims.floor.b;
  // fighters (bout) or the showcase actor (title)
  const fighters = [];
  if (G.bout && G.bout.actors && G.bout.actors.size) {
    for (const [id, r] of G.bout.actors) { const a = r.actor; if (!a || !a.pos || (a.root && !a.root.visible)) continue;
      fighters.push({ id: String(id), role: r.role, x: a.pos.x, z: a.pos.z, h: a.height || 1.8, alive: r.fighter ? r.fighter.alive !== false : true }); }
  } else for (const k of ["player", "beast"]) { const a = G.actors && G.actors[k]; if (a && a.root && a.root.visible) fighters.push({ id: k, role: k, x: a.pos.x, z: a.pos.z, h: a.height || 1.8, alive: true }); }
  const boxes = fighters.map((f) => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const dx of [-1, 1]) for (const dz of [-1, 1]) for (const y of [0, f.h + 0.3]) { const s = P(f.x + dx, y, f.z + dz); if (!s) continue;
      x0 = Math.min(x0, s[0]); y0 = Math.min(y0, s[1]); x1 = Math.max(x1, s[0]); y1 = Math.max(y1, s[1]); }
    return [x0 - 12, y0 - 12, x1 + 12, y1 + 12]; });
  const hidden = (s) => boxes.some((b) => s[0] > b[0] && s[0] < b[2] && s[1] > b[1] && s[1] < b[3]);
  const lifts = (G.hypogeum && G.hypogeum.lifts || []).map((l) => [l.x, l.z]);
  const gateIds = Object.keys(G.gates.gates || {});
  const gateVoids = gateIds.map((id) => ({ id, m: G.scene.getObjectByName(id + "_void") })).filter((g) => g.m);
  const gatePos = gateVoids.map((g) => { const v = new V(); g.m.getWorldPosition(v); return [v.x, v.z]; });
  const near = (x, z, list, r) => list.some((p) => (p[0] - x) ** 2 + (p[1] - z) ** 2 < r * r);
  const HS = 4, regions = {}, keys = {};
  const add = (name, key, s) => { (regions[name] = regions[name] || []).push([s[0] - HS, s[1] - HS, s[0] + HS + 1, s[1] + HS + 1]); (keys[name] = keys[name] || []).push(key); };
  // sand
  const lit = (x, z, y = 0) => sky.sunlitAt(x, z, y);
  for (let x = -fa; x <= fa; x += 1.5) for (let z = -fb; z <= fb; z += 1.5) {
    if ((x * x) / (fa * fa) + (z * z) / (fb * fb) > 0.86) continue;
    if (near(x, z, lifts, 2.8) || near(x, z, gatePos, 6) || near(x, z, fighters.map((f) => [f.x, f.z]), 1.4)) continue;
    const L = lit(x, z), e = 1.5;
    if (lit(x + e, z) !== L || lit(x - e, z) !== L || lit(x, z + e) !== L || lit(x, z - e) !== L) continue;
    const s = P(x, 0.01, z); if (!inFrame(s) || hidden(s)) continue;
    add(L ? "sand_sun" : "sand_shade", x.toFixed(1) + "," + z.toFixed(1), s);
  }
  // podium marble band (above the 1.2 m travertine base)
  for (let i = 0; i < 240; i++) { const t = i / 240 * Math.PI * 2, c = Math.cos(t), sn = Math.sin(t);
    const x = fa * c * 0.998, z = fb * sn * 0.998;
    if (near(x, z, gatePos, 7.5)) continue;
    for (const y of [1.8, 2.5, 3.2]) {
      const L = lit(x, z, y), c2 = Math.cos(t + 0.03), s2 = Math.sin(t + 0.03), c3 = Math.cos(t - 0.03), s3 = Math.sin(t - 0.03);
      if (lit(fa * c2 * 0.998, fb * s2 * 0.998, y) !== L || lit(fa * c3 * 0.998, fb * s3 * 0.998, y) !== L || lit(x, z, y + 0.5) !== L || lit(x, z, y - 0.5) !== L) continue;
      const s = P(x, y, z); if (!inFrame(s) || hidden(s)) continue;
      add(L ? "podium_sun" : "podium_shade", i + ":" + y, s);
    } }
  // gate voids: the inner part of the opening's front face
  const gstate = G.gates.stats();
  for (const g of gateVoids) { const geo = g.m.geometry; if (!geo.boundingBox) geo.computeBoundingBox(); const bb = geo.boundingBox;
    const pts = [[-0.3, 0.2], [0.3, 0.2], [-0.3, 0.65], [0.3, 0.65]].map(([u, w]) => { const v = new V(bb.max.x * 2 * u, bb.max.y * w, bb.max.z); g.m.localToWorld(v); return P(v.x, v.y, v.z); });
    if (pts.some((s) => !inFrame(s, 2))) continue;
    const xs = pts.map((s) => s[0]), ys = pts.map((s) => s[1]);
    const r = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    if (r[2] - r[0] < 4 || r[3] - r[1] < 4) continue;
    const st = gstate[g.id] ? gstate[g.id].state : "?";
    regions["gate_" + g.id + "_" + st] = [r]; keys["gate_" + g.id + "_" + st] = ["c"]; }
  // torso of the player (or the showcase actor)
  const pl = fighters.find((f) => f.role === "player") || fighters[0];
  if (pl) { const e = cam.matrixWorld.elements, rx = e[0], rz = e[2];
    const pts = [[-0.16, 1.05], [0.16, 1.05], [-0.16, 1.45], [0.16, 1.45]].map(([u, y]) => P(pl.x + rx * u, y * pl.h / 1.8, pl.z + rz * u));
    if (pts.every((s) => inFrame(s, 2))) { const xs = pts.map((s) => s[0]), ys = pts.map((s) => s[1]);
      regions.torso = [[Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]]; keys.torso = ["c"]; } }
  const heights = fighters.map((f) => { const a = P(f.x, 0, f.z), b = P(f.x, f.h, f.z); return { id: f.id, role: f.role, alive: f.alive, share: a && b ? +(Math.abs(a[1] - b[1]) / H).toFixed(3) : null, feetInFrame: !!(a && a[1] < H && a[1] > 0) }; });
  return { W, H, regions, keys, meta: { tod: sky.todKey, exposure: +G.renderer.toneMappingExposure.toFixed(3), budget: G.budget && G.budget.name, gpu: G.gpu && G.gpu.cls,
    res: G.res && G.res.stats ? G.res.stats() : null, post: G.post.stats(), heights, state: G.match ? G.match.state : "title",
    cam: [+cam.position.x.toFixed(1), +cam.position.y.toFixed(1), +cam.position.z.toFixed(1)] } };
})()`;

const p = await page(port);
// A minimized rig window stops rAF: the screenshot is then a STALE frame from
// before the camera moved while the probe projects the live camera — every
// rectangle lands on the wrong thing. Restore the window and require two
// fresh animation frames before measuring.
for (let i = 0; i < 3; i++) {
  if ((await p.eval("document.visibilityState")) === "visible") break;
  execFileSync("node", [path.join(HERE, "front.mjs"), `--port=${port}`]);
  await sleep(1000);
}
const fresh = await p.eval(`new Promise((res) => { const t = setTimeout(() => res(false), 1500); requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(t); res(true); })); })`);
if (!fresh) { console.log("LOOK PROBE: page is not rendering (rAF stalled) — no measurement"); process.exit(2); }
if (!arg("keephud")) {
  await p.eval(`(() => { const h = document.getElementById("hud"); if (h) { h.dataset.lookVis = h.style.visibility; h.style.visibility = "hidden"; } })()`);
  await sleep(90);
}
const A = await p.eval(PROBE);
const shot = await p.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: A.W, height: A.H, scale: 1 } });
const B = await p.eval(PROBE);
if (!arg("keephud")) await p.eval(`(() => { const h = document.getElementById("hud"); if (h) h.style.visibility = h.dataset.lookVis || ""; })()`);
p.close();

// keep patches that sat still (within TOL px) across the capture
const TOL = +arg("tol", 12);
const regions = {};
for (const [name, rects] of Object.entries(A.regions)) {
  const bk = new Map((B.keys[name] || []).map((k, i) => [k, B.regions[name][i]]));
  regions[name] = rects.filter((r, i) => { const q = bk.get(A.keys[name][i]); return q && Math.abs(q[0] - r[0]) <= TOL && Math.abs(q[1] - r[1]) <= TOL; });
  if (!regions[name].length) delete regions[name];
}
const png = path.join(dir, `${tag}.png`);
fs.writeFileSync(png, Buffer.from(shot.data, "base64"));
const rectsFile = path.join(dir, `${tag}_rects.json`);
fs.writeFileSync(rectsFile, JSON.stringify({ tag, W: A.W, H: A.H, regions, meta: A.meta }, null, 1));
const py = path.join(HERE, "look_stats.py");
const txt = execFileSync("python", [py, png, rectsFile], { encoding: "utf8" });
const js = execFileSync("python", [py, png, rectsFile, "--json"], { encoding: "utf8" });
fs.writeFileSync(path.join(dir, `${tag}_look.json`), js);
// half-size JPEG for eyes
execFileSync("python", ["-c", "import sys;from PIL import Image;im=Image.open(sys.argv[1]).convert('RGB');im.resize((im.width//2,im.height//2),Image.LANCZOS).save(sys.argv[2],quality=88)", png, path.join(dir, `${tag}.jpg`)]);
console.log(arg("json") ? js : txt);
