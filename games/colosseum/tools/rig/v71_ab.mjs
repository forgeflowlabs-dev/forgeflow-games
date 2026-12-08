// v71 view lane: a deterministic bout (fixed seed via Date.now pinned around startMatch; the duel_rec director on the sim
// clock; FRAME_HOLD steps) measured frame by frame with v71_overlap.js, contact fix on or off, shots at given frames.
// node v71_ab.mjs --bout=g1 --seed=777 --seconds=30 --every=2 --off --label=v71/view/contact/g1_off [--shots=12,40] [--modes=chain,heavy] [--side]
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const flag = (k) => process.argv.includes(`--${k}`);
const port = +arg("port", 9335), bout = arg("bout", "g1"), seed = +arg("seed", 777), secs = +arg("seconds", 30), every = +arg("every", 2);
const label = arg("label", `v71/view/contact/${bout}`), dir = path.join(HERE, "shots", label); fs.mkdirSync(dir, { recursive: true });
const shots = new Set((arg("shots", "") || "").split(",").filter(Boolean).map(Number));
const p = await page(port);
await p.eval(fs.readFileSync(path.join(HERE, "duel_rec.js"), "utf8"));
await p.eval(fs.readFileSync(path.join(HERE, "ship_director.js"), "utf8")).catch(() => {});
await p.eval(fs.readFileSync(path.join(HERE, "nf_director.js"), "utf8")).catch(() => {});
await p.eval(fs.readFileSync(path.join(HERE, "v71_overlap.js"), "utf8"));
await p.eval(`(window.__V71_STILL__ = ${flag("still")}, 1)`);
if (flag("press")) await p.eval(fs.readFileSync(path.join(HERE, "v71_press.js"), "utf8"));
await p.eval(`(__DREC__.mode = 0, __DREC__.modeLen = ${+arg("modelen", 5)}, __DREC__.modes = ${arg("modes", null) ? JSON.stringify(arg("modes").split(",")) : "null"}, 1)`);
await p.eval(`(() => { const H = __FFG3D__.__test.hold; H.on = false; window.__OVROWS__ = []; H.onFrame = (s) => { __DREC__.onFrame(s); if (s) { const r = __OV__.measure(); window.__OVROWS__.push(r ? { ...r, i: __DREC__.rows.length - 1 } : null); } }; return 1; })()`);
await p.eval(flag("side") ? `(__FFG3D__.__test.hold.cam = (cam) => { const m = __FFG3D__.match; if (!m || !m.player) return; const p = m.player; const fs = m.combat.hostilesTo(p.team); if (!fs.length) return; let f = fs[0], bd = 1e9; for (const x of fs) { const d = Math.hypot(x.x - p.x, x.z - p.z); if (d < bd) { bd = d; f = x; } } const mx = (p.x + f.x) / 2, mz = (p.z + f.z) / 2, dx = (f.x - p.x) / (bd || 1), dz = (f.z - p.z) / (bd || 1); const D = 3.6; cam.position.set(mx - dz * D, 1.35, mz + dx * D); cam.lookAt(mx, 1.1, mz); cam.updateMatrixWorld(true); }, 1)` : "(__FFG3D__.__test.hold.cam = null, 1)");
// the contact layers on/off (view only; CastActor.contactFix, v71)
await p.eval(`(() => { for (const r of __FFG3D__.bout ? __FFG3D__.bout.actors.values() : []) {} window.__V71_OFF__ = ${flag("off")}; return 1; })()`);
// (the whole bout is stepped, the ceremony too: nothing in it runs on the wall clock)
await p.eval(`(() => { __DREC__.releaseAll(); __FFG3D__.__test.hold.on = true; const D = Date.now; Date.now = () => ${seed}; try { __FFG3D__.__test.menu('none'); window.__V71_P__ = __FFG3D__.__test.startMatch(${JSON.stringify(bout)}); } finally { Date.now = D; } return 1; })()`);
await p.eval("Promise.resolve(window.__V71_P__).then(() => 1)");
for (let i = 0; i < 2000; i++) { const st = await p.eval("__FFG3D__.match ? __FFG3D__.match.state : 'none'"); if (st === "fight") break; const d0 = await p.eval("(__FFG3D__.__test.hold.steps = 1, __FFG3D__.__test.hold.drawn)"); for (let k = 0; k < 300; k++) { if (await p.eval(`__FFG3D__.__test.hold.drawn !== ${d0}`)) break; await sleep(2); } }
await p.eval("(__DREC__.rows.length = 0, window.__OVROWS__ = [], __FFG3D__.__test.hold.on = true, 1)");
const vp = await p.eval("({w: innerWidth, h: innerHeight})");
const maxFrames = Math.round(secs * 60 / every); const index = [];
for (let i = 0; i < maxFrames; i++) {
  const d0 = await p.eval(`(__FFG3D__.__test.hold.steps = ${every}, __FFG3D__.__test.hold.drawn)`);
  let ok = false; for (let k = 0; k < 300; k++) { if (await p.eval(`__FFG3D__.__test.hold.drawn !== ${d0}`)) { ok = true; break; } await sleep(3); }
  if (!ok) { console.log("no frame drawn; stop"); break; }
  if (shots.has(i)) {
    await sleep(25);
    const box = await p.eval("(__DREC__.rows[__DREC__.rows.length-1]||{}).box");
    let clip = { x: 0, y: 0, width: vp.w, height: vp.h, scale: 1 };
    if (box && !flag("full")) { const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2; let w = Math.max(520, (box.x1 - box.x0) * 1.5), h = w * 3 / 4; h = Math.max(h, (box.y1 - box.y0) * 1.25); w = Math.max(w, h * 4 / 3); w = Math.min(w, vp.w); h = Math.min(h, vp.h);
      clip = { x: Math.round(Math.max(0, Math.min(vp.w - w, cx - w / 2))), y: Math.round(Math.max(0, Math.min(vp.h - h, cy - h / 2))), width: Math.round(w), height: Math.round(h), scale: Math.min(1, 640 / w) }; }
    const s = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 80, clip });
    fs.writeFileSync(path.join(dir, `f_${String(i).padStart(4, "0")}.jpg`), Buffer.from(s.data, "base64"));
    if (flag("abshots")) {
      // THE SAME MOMENT WITH THE v71 CONTACT LAYERS OFF: the pose re-solved at dt = 0 (clips at the same time,
      // eased states unchanged) with window.__V71_OFF__, drawn, photographed; then back on.
      const redraw = async (off) => { await p.eval(`(window.__V71_OFF__ = ${off}, __FFG3D__.bout.update(0, 1), new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1)))))`); await sleep(25); };
      await redraw(true);
      const s2 = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 80, clip });
      fs.writeFileSync(path.join(dir, `b_${String(i).padStart(4, "0")}.jpg`), Buffer.from(s2.data, "base64"));
      await redraw(false);
    }
  }
  const st = await p.eval("__FFG3D__.match ? __FFG3D__.match.state : 'none'"); if (st !== "fight") break;
}
await p.eval("(__FFG3D__.__test.hold.on = false, __FFG3D__.__test.hold.cam = null, __DREC__.releaseAll(), 1)");
const ov = await p.eval("window.__OVROWS__");
const pos = await p.eval("__DREC__.rows.map((r) => r.f.map((f) => [f.x, f.z, f.ph]))");
const R = ov.map((r, i) => r && { ...r, i }).filter(Boolean);
const q = (arr, pp) => { const s = [...arr].sort((a, b) => a - b); return s.length ? +s[Math.min(s.length - 1, Math.floor(pp * s.length))].toFixed(3) : null; };
const kinds = {}; for (const r of R) if (r.p > 0.03) { const k = r.k.split(":")[1]; kinds[k] = (kinds[k] || 0) + 1; }
const rep = { bout, seed, off: flag("off"), frames: ov.length, closeFrames: R.length, dMin: q(R.map((r) => r.d), 0), penMed: q(R.map((r) => r.p), 0.5), penP90: q(R.map((r) => r.p), 0.9), penP99: q(R.map((r) => r.p), 0.99), penMax: q(R.map((r) => r.p), 1),
  headsOnScreen: (() => { const S = R.filter((r) => r.scr != null); return { n: S.length, overlap: S.filter((r) => r.scr < 1).length, touch: S.filter((r) => r.scr < 1.5).length, p05: q(S.map((r) => r.scr), 0.05), med: q(S.map((r) => r.scr), 0.5) }; })(),
  over3cm: R.filter((r) => r.p > 0.03).length, over8cm: R.filter((r) => r.p > 0.08).length, kinds, worst: [...R].sort((a, b) => b.p - a.p).slice(0, 12).map((r) => ({ i: r.i, t: r.t, d: r.d, p: r.p, k: r.k, mv: r.mv })) };
fs.writeFileSync(path.join(dir, "ab.json"), JSON.stringify({ rep, ov, pos }));
console.log(JSON.stringify(rep));
p.close(); process.exit(0);
