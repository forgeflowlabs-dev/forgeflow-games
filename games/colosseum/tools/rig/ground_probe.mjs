// node ground_probe.mjs --label=<dir> --bout=<id> [--seconds=30] [--looks=4,14] [--port=9333] [--nobot]
// PD-03 grounding probe. Starts a ladder bout through the test hook in the rig
// Chrome (load the page with boot.mjs first; add ?cast=new to that URL for the
// new cast), lets the audit bot fight, and while the fight runs:
//   * every 250 ms measures, for each living human fighter, the gap between
//     his LOWEST FOOT VERTEX (skinned, current pose: every vertex whose
//     strongest bone is a foot or toe bone) and the sand surface under that
//     vertex (sand.js sandHeightAt). Acceptance: -0.03..+0.05 m in >= 95 %;
//   * at the --looks times (seconds into the fight) runs look.mjs for a
//     photograph + look numbers at the fight camera, HUD hidden;
//   * once, two raw frames ~110 ms apart (motion_a/b.png) and a crop of each
//     around the player's feet, to compare a shadow edge under camera motion;
//   * reads grounding.stats every sample: static-map redraws during the fight,
//     stamps drawn, damage-target renders.
// Writes shots/<label>/ground_probe.json and prints a summary.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { page, sleep, HERE } from "./cdp.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
const label = arg("label", "ground"), bout = arg("bout", "t1"), seconds = +arg("seconds", 30), port = +arg("port", 9333);
const looks = String(arg("looks", "4,14")).split(",").filter(Boolean).map(Number);
const dir = path.join(HERE, "shots", label); fs.mkdirSync(dir, { recursive: true });

const p = await page(port);
await p.send("Runtime.enable");
const errs = [];
p.on("Runtime.exceptionThrown", (e) => errs.push((e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 300)));
p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error") errs.push("console.error: " + e.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300)); });

await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
// --persona=NAME: one of personas.mjs's scripted players instead of the audit
// bot (e.g. "turtle" keeps a bout going long enough to photograph).
if (arg("persona")) {
  const src = fs.readFileSync(path.join(HERE, "personas.mjs"), "utf8").replace(/^export\s+/gm, "");
  await p.eval(`(() => { ${src}\nwindow.__PERSONAS__ = { makePersona, PERSONA_NAMES }; })()`);
  await p.eval(`__BOT__.persona = ${JSON.stringify(String(arg("persona")))}; __BOT__.pseed = 1;`);
}
const started = await p.eval(`__FFG3D__.__test.startMatch(${JSON.stringify(bout)})`);
await p.eval("__FFG3D__.__test.menu('none')");
if (!arg("nobot")) await p.eval("__BOT__.start()");
let state = null;
for (let i = 0; i < 240; i++) { state = await p.eval("__FFG3D__.match && __FFG3D__.match.state"); if (state === "fight") break; await sleep(250); }
if (state !== "fight") { console.log("GROUND PROBE: never reached the fight, state", state); process.exit(2); }

// In-page helpers: foot-vertex sets per actor, built once per actor.
await p.eval(`(async () => {
  const base = location.href.replace(/[^/]*$/, "");
  const sand = await import(base + "runtime/view/sand.js");
  const V = __FFG3D__.camera.position.constructor;
  const v = new V();
  const sets = new Map();
  const FOOT = /foot|toe/i;
  function prep(rec) {
    const out = [];
    rec.actor.model.traverse((o) => {
      if (!o.isSkinnedMesh || !o.visible) return;
      const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight;
      if (!si || !sw) return;
      const bones = o.skeleton.bones, idx = [];
      for (let i = 0; i < si.count; i++) {
        let best = 0, bw = -1;
        for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; best = si.getComponent(i, k); } }
        const b = bones[best];
        if (b && FOOT.test(b.name)) idx.push(i);
      }
      // keep at most ~1500 vertices per mesh (evenly strided)
      const step = Math.max(1, Math.ceil(idx.length / 1500));
      if (idx.length) out.push({ mesh: o, idx: idx.filter((_, j) => j % step === 0) });
    });
    return out;
  }
  // Frames vs damage-target renders: at most one render per frame, none on a
  // frame without a new stamp.
  const D = __FFG3D__.grounding.sandDamage;
  const acct = { frames: 0, renders0: D.renders, framesWithStampNoRender: 0, framesRenderedTwice: 0, last: D.renders };
  const tick = () => { acct.frames++; const r = D.renders; if (r - acct.last > 1) acct.framesRenderedTwice++; acct.last = r; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  window.__GP_ACCT__ = acct;
  window.__GP__ = {
    sample() {
      const G = __FFG3D__, b = G.bout, res = [];
      if (!b) return res;
      for (const [id, rec] of b.actors) {
        const f = rec.fighter || {};
        if (f.isBeast || rec.mounted || f.alive === false || !rec.actor.root.visible) continue;
        let s = sets.get(rec.actor);
        if (!s) { s = prep(rec); sets.set(rec.actor, s); }
        rec.actor.root.updateMatrixWorld(true);
        let best = Infinity;
        for (const { mesh, idx } of s) {
          for (const i of idx) {
            mesh.getVertexPosition(i, v); v.applyMatrix4(mesh.matrixWorld);
            const g = v.y - sand.sandHeightAt(v.x, v.z);
            if (g < best) best = g;
          }
        }
        if (isFinite(best)) res.push({ id: String(id), gap: +best.toFixed(4), phase: f.phase || null, verts: s.reduce((a, x) => a + x.idx.length, 0) });
      }
      return res;
    },
  };
  return true;
})()`);

const meta = await p.eval(`(() => { const G = __FFG3D__; return { cast: G.cast && G.cast.mode, budget: G.budget.name, gpu: G.gpu.cls, tod: G.sky.todKey, shadowType: G.renderer.shadowMap.type, sunAuto: G.sky.sun.shadow.autoUpdate, mapSize: G.sky.sun.shadow.mapSize.x, grounding: G.grounding.stats }; })()`);
const samples = [], gstats = [], lookOut = [];
const t0 = Date.now();
const done = new Set();
let motionDone = false;
while ((Date.now() - t0) / 1000 < seconds) {
  const s = await p.eval("__FFG3D__.match ? { st: __FFG3D__.match.state, f: __GP__.sample(), g: __FFG3D__.grounding.stats } : null");
  if (!s || s.st !== "fight") break;
  const t = +((Date.now() - t0) / 1000).toFixed(2);
  for (const f of s.f) samples.push({ t, ...f });
  gstats.push({ t, ...s.g });
  for (const L of looks) {
    if (!done.has(L) && t >= L) {
      done.add(L);
      try {
        const txt = execFileSync("node", [path.join(HERE, "look.mjs"), `--label=${label}`, `--tag=look_${L}s`, `--port=${port}`, "--json"], { encoding: "utf8" });
        lookOut.push({ at: L, look: JSON.parse(txt) });
      } catch (e) { lookOut.push({ at: L, err: String(e.message).slice(0, 200) }); }
    }
  }
  // Early (1.5 s in): a look.mjs run takes ~20 s, short bouts end during it.
  if (!motionDone && t >= 1.5) {
    motionDone = true;
    // Cast shadow vs wall shade (spec 3.4 tuning rule, +-6 % value): small
    // patches on each fighter's own sun shadow (torso height, on SUNLIT sand,
    // not covered by a body on screen) against wall-shaded sand nearby, in
    // the same frame.
    const R = await p.eval(`(() => { const G = __FFG3D__, cam = G.camera, W = innerWidth, H = innerHeight, sky = G.sky, s = sky.sunDir;
      const V = cam.position.constructor; cam.updateMatrixWorld();
      const P = (x, y, z) => { const v = new V(x, y, z).project(cam); return (v.z > -1 && v.z < 1) ? [(v.x * 0.5 + 0.5) * W, (1 - (v.y * 0.5 + 0.5)) * H] : null; };
      const inF = (q) => q && q[0] > 8 && q[0] < W - 8 && q[1] > 8 && q[1] < H - 8;
      const fl = []; if (G.bout) for (const [id, r] of G.bout.actors) if (r.actor && r.actor.root.visible) fl.push({ id: String(id), x: r.actor.root.position.x, z: r.actor.root.position.z, h: r.actor.height || 1.8 });
      const boxes = fl.map((f) => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const dx of [-0.6, 0.6]) for (const dz of [-0.6, 0.6]) for (const y of [0, f.h + 0.4]) { const q = P(f.x + dx, y, f.z + dz); if (!q) continue; x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); } return [x0, y0, x1, y1]; });
      const hid = (q) => boxes.some((b) => q[0] > b[0] && q[0] < b[2] && q[1] > b[1] && q[1] < b[3]);
      const HS = 3, regions = { cast: [], sand_shade: [], sand_sun: [] };
      const k = 1 / Math.max(0.18, s.y);
      for (const f of fl) for (const y of [0.95, 1.1, 1.25, 1.4]) {
        const x = f.x - s.x * k * y, z = f.z - s.z * k * y;
        if (!sky.sunlitAt(x, z)) continue;
        const q = P(x, 0.01, z); if (!inF(q) || hid(q)) continue;
        regions.cast.push([q[0] - HS, q[1] - HS, q[0] + HS + 1, q[1] + HS + 1]);
      }
      const near = (x, z) => fl.some((f) => (f.x - x) ** 2 + (f.z - z) ** 2 < 2.5 * 2.5 || ((f.x - s.x * k - x) ** 2 + (f.z - s.z * k - z) ** 2) < 2.5 * 2.5);
      const cx = fl.length ? fl[0].x : 0, cz = fl.length ? fl[0].z : 0;
      for (let x = cx - 16; x <= cx + 16; x += 1.0) for (let z = cz - 16; z <= cz + 16; z += 1.0) {
        if ((x * x) / (43.5 * 43.5) + (z * z) / (27.5 * 27.5) > 0.86 || near(x, z)) continue;
        const L = sky.sunlitAt(x, z), e = 1.2;
        if (sky.sunlitAt(x + e, z) !== L || sky.sunlitAt(x - e, z) !== L || sky.sunlitAt(x, z + e) !== L || sky.sunlitAt(x, z - e) !== L) continue;
        const q = P(x, 0.01, z); if (!inF(q) || hid(q)) continue;
        regions[L ? "sand_sun" : "sand_shade"].push([q[0] - HS, q[1] - HS, q[0] + HS + 1, q[1] + HS + 1]);
      }
      return { W, H, regions, tag: "cast_vs_shade" };
    })()`);
    const shot = await p.send("Page.captureScreenshot", { format: "png" });
    const png = path.join(dir, "cast_vs_shade.png");
    fs.writeFileSync(png, Buffer.from(shot.data, "base64"));
    const rf = path.join(dir, "cast_vs_shade_rects.json");
    fs.writeFileSync(rf, JSON.stringify(R));
    try {
      const js = JSON.parse(execFileSync("python", [path.join(HERE, "look_stats.py"), png, rf, "--json"], { encoding: "utf8" }));
      const c = js.regions.cast, sh = js.regions.sand_shade, su = js.regions.sand_sun;
      lookOut.push({ castVsShade: { cast: c, shade: sh, sun: su, castOverShade: c && sh ? +(c.val / sh.val).toFixed(3) : null,
        patches: { cast: R.regions.cast.length, shade: R.regions.sand_shade.length, sun: R.regions.sand_sun.length } } });
    } catch (e) { lookOut.push({ castVsShade: { err: String(e.message).slice(0, 200) } }); }
    const shotOne = async (tag) => {
      const r = await p.send("Page.captureScreenshot", { format: "png" });
      const file = path.join(dir, `motion_${tag}.png`);
      fs.writeFileSync(file, Buffer.from(r.data, "base64"));
      return file;
    };
    const a = await shotOne("a"); await sleep(110); const b = await shotOne("b");
    const feet = await p.eval(`(() => { const G = __FFG3D__, cam = G.camera, W = innerWidth, H = innerHeight; if (!G.bout) return { x: W / 2, y: H * 0.7, W, H, none: true };
      const rec = [...G.bout.actors.values()].find((r) => r.role === "player") || [...G.bout.actors.values()][0];
      const q = rec.actor.root.position.clone().project(cam); return { x: (q.x * 0.5 + 0.5) * W, y: (1 - (q.y * 0.5 + 0.5)) * H, W, H, dpr: devicePixelRatio, cam: cam.position.toArray().map((x) => +x.toFixed(2)) }; })()`);
    try {
      execFileSync("python", ["-c", `import sys;from PIL import Image
for f in sys.argv[1:3]:
    im=Image.open(f); s=im.width/${feet.W}; cx=${feet.x}*s; cy=${feet.y}*s; w=380*s; h=240*s
    im.crop((int(cx-w/2),int(cy-h*0.55),int(cx+w/2),int(cy+h*0.45))).save(f.replace('.png','_crop.png'))`, a, b]);
    } catch (e) { /* crop is a convenience */ }
    lookOut.push({ motion: feet });
  }
  await sleep(250);
}
await p.eval("__BOT__.stop()");
const after = await p.eval(`(() => { const G = __FFG3D__, A = window.__GP_ACCT__; return { grounding: G.grounding.stats, splats: G.grounding.sandDamage.splats, programs: G.renderer.info.programs.length,
  damageTarget: { frames: A.frames, renders: G.grounding.sandDamage.renders - A.renders0, framesRenderedTwice: A.framesRenderedTwice, pending: G.grounding.sandDamage.pending } }; })()`);
p.close();

const gaps = samples.map((s) => s.gap).sort((x, y) => x - y);
const q = (f) => gaps.length ? gaps[Math.min(gaps.length - 1, Math.floor(f * gaps.length))] : null;
const inBand = gaps.filter((g) => g >= -0.03 && g <= 0.05).length;
const byId = {};
for (const s of samples) { const b = byId[s.id] = byId[s.id] || { n: 0, ok: 0, min: 9, max: -9 }; b.n++; if (s.gap >= -0.03 && s.gap <= 0.05) b.ok++; b.min = Math.min(b.min, s.gap); b.max = Math.max(b.max, s.gap); }
const bakesDuring = gstats.length ? gstats.at(-1).bakes - gstats[0].bakes : null;
const out = {
  label, bout, started, meta,
  feet: { n: gaps.length, inBandPct: gaps.length ? +(100 * inBand / gaps.length).toFixed(1) : null, p01: q(0.01), p05: q(0.05), p50: q(0.5), p95: q(0.95), p99: q(0.99), byId },
  staticRedrawsDuringFight: bakesDuring, samplesBaked: gstats.filter((g) => g.baked).length, samplesTotal: gstats.length,
  groundMsCpu: gstats.length ? +(gstats.reduce((a, g) => a + (g.ms || 0), 0) / gstats.length).toFixed(3) : null,
  after, looks: lookOut.map((l) => (l.look ? { at: l.at, regions: l.look.regions || l.look } : l)), errors: errs,
};
fs.writeFileSync(path.join(dir, "ground_probe.json"), JSON.stringify({ ...out, samples, gstats }, null, 1));
console.log(JSON.stringify(out, null, 1).slice(0, 6000));
process.exit(0);
