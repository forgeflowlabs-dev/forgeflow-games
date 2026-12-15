// node ground_cost.mjs --label=<name> [--scale=0.85] [--rounds=4] [--ms=3000] [--port=9333]
// GPU cost of the grounding lane's change (PD-03 + PD-04), measured as a
// controlled, INTERLEAVED difference inside one page (load the AFTER build
// with boot.mjs first): title scene, menu hidden, camera parked on a fight-like
// view of the sand with the showcase fighter in it, render scale pinned. Four
// configurations, cycled every round so drift from other programs on the same
// GPU cancels:
//   A    = as shipped now (static VSM sun map + ground-shadow target + new sand)
//   B    = before (per-frame sun map at the budget's old size and filter,
//          fighters casting into it, no ground-shadow pass, HEAD sand material)
//   Ash  = A's shadows with the HEAD sand        (sand attribution)
//   Bsh  = B's shadows with the new sand          (shadow attribution)
// The HEAD sand material is built in the page from `git show HEAD:...sand.js`.
// Writes runs/<label>_groundcost.json.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE, stats } from "./cdp.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const label = arg("label", "groundcost"), port = +arg("port", 9333), scale = +arg("scale", 0.85);
const rounds = +arg("rounds", 4), ms = +arg("ms", 3000);
const GAME = path.resolve(HERE, "..", "..");
const headSand = execFileSync("git", ["-C", GAME, "show", "HEAD:./runtime/view/sand.js"], { encoding: "utf8" });

const p = await page(port);
const base = await p.eval("location.href.replace(/[^/]*$/, '')");
const src = headSand.replace('from "../data/arena_spec.js"', `from "${base}runtime/data/arena_spec.js"`);
const setup = await p.eval(`(async () => {
  const G = __FFG3D__;
  if (G.match) G.__test.endMatch && G.__test.endMatch();
  G.__test.menu('none');
  G.__test.setCamera(Math.PI * 0.82, 0.12, 9);
  G.res.pinned = true; G.res.apply(${scale});
  const url = URL.createObjectURL(new Blob([${JSON.stringify(src)}], { type: "text/javascript" }));
  const old = await import(url);
  const oldSand = old.makeSand(G.renderer, { size: G.quality === "low" ? 512 : 1024 });
  const sandMesh = G.colosseum.parts.sand, newMat = sandMesh.material, gr = G.grounding, sky = G.sky, r = G.renderer;
  const st = { newType: r.shadowMap.type, newQ: sky.sun.shadow.mapSize.x >= 2048 ? "high" : "medium", upd: gr.update.bind(gr) };
  const all = () => G.scene.traverse((o) => { const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach((x) => (x.needsUpdate = true)); });
  window.__GC__ = {
    set(shadow, sand) {
      // shadow: "A" (static VSM + ground target) | "B" (per-frame map, old size/filter)
      if (shadow === "B") {
        for (const o of gr._restore) o.castShadow = true;   // fighters cast again
        gr._restore.length = 0;
        gr.update = (dt) => { gr.sandDamage.flush(); };
        gr.ground._clear();
        sky.setStaticShadow(false);
        r.shadowMap.type = ${3 /* VSM */} === st.newType ? 0 : st.newType;   // integrated before: BasicShadowMap (0)
        sky.setShadowQuality("medium");
      } else {
        gr.update = st.upd;
        r.shadowMap.type = st.newType;
        sky.setShadowQuality(st.newQ);
        sky.setStaticShadow(gr.staticShadow);
        gr._bakedSig = null;
      }
      sandMesh.material = sand === "B" ? oldSand.material : newMat;
      all();
      return { type: r.shadowMap.type, size: sky.sun.shadow.mapSize.x, auto: sky.sun.shadow.autoUpdate, sand: sandMesh.material.name + (sand === "B" ? "(HEAD)" : "") };
    },
  };
  return { res: G.res.stats(), canvas: [r.domElement.width, r.domElement.height], budget: G.budget.name, type: st.newType, q: st.newQ, vis: document.visibilityState };
})()`);
console.log("setup", JSON.stringify(setup));

async function measure() {
  const t0 = await p.eval("performance.now()");
  await sleep(ms);
  const r = await p.eval(`(() => { const R = __AUD__, t0 = ${t0}; const g = R.gpu.filter((x) => x[0] >= t0).map((x) => x[1]);
    const raf = R.raf.filter((t) => t >= t0); const iv = []; for (let i = 1; i < raf.length; i++) iv.push(raf[i] - raf[i - 1]);
    const G = __FFG3D__; return { g, iv, draws: G.renderer.info.render.calls, tris: G.renderer.info.render.triangles }; })()`);
  const g = stats(r.g) || {}, f = stats(r.iv) || {};
  return { gpu: g.median, gpuP90: g.p90, frame: f.median, n: g.n, draws: r.draws, tris: r.tris };
}
const CONF = [["A", "A", "A"], ["B", "B", "B"], ["Ash", "A", "B"], ["Bsh", "B", "A"]];
const rows = [];
for (let i = 0; i < rounds; i++) {
  for (const [name, sh, sa] of (i % 2 ? [...CONF].reverse() : CONF)) {
    const cfg = await p.eval(`__GC__.set(${JSON.stringify(sh)}, ${JSON.stringify(sa)})`);
    await sleep(1800);
    const m = await measure();
    rows.push({ round: i + 1, name, cfg, ...m });
    console.log(`round ${i + 1} ${name.padEnd(4)} gpu ${String(m.gpu).padStart(6)} ms (p90 ${m.gpuP90})  frame ${m.frame}  draws ${m.draws} tris ${m.tris}  ${JSON.stringify(cfg)}`);
  }
}
await p.eval(`__GC__.set("A", "A"); __FFG3D__.res.pinned = false; true`);
const med = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const by = Object.fromEntries(CONF.map(([n]) => [n, med(rows.filter((r) => r.name === n).map((r) => r.gpu))]));
// Paired per-round differences (same round = same drift).
const pair = (a, b) => med([...new Set(rows.map((r) => r.round))].map((k) => { const x = rows.find((r) => r.round === k && r.name === a), y = rows.find((r) => r.round === k && r.name === b); return x && y && x.gpu != null && y.gpu != null ? y.gpu - x.gpu : null; }));
const out = { label, scale, setup, rows, medians: by, savedTotal: pair("A", "B"), savedByShadow: pair("A", "Bsh"), savedBySand: pair("A", "Ash") };
fs.writeFileSync(path.join(HERE, "runs", `${label}_groundcost.json`), JSON.stringify(out, null, 1));
console.log(`GROUND COST medians ${JSON.stringify(by)} | paired saving B-A ${out.savedTotal} ms (shadows ${out.savedByShadow}, sand ${out.savedBySand}) at scale ${scale}`);
p.close(); process.exit(0);
