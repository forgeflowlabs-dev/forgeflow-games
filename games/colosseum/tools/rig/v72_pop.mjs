// v72 (2026-12-08): DOES AN ORDINARY BLOW POP WHEN ITS HIT-STOP ENDS? Plays a bout with the v72 driver (dramatic
// moments OFF, so only the game's own hit-stop acts) and records, for every drawn frame and both men, the
// blade tip and the hips projected to the player's camera (px) plus hitStop / phase. A pop = the screen jump on
// the frame the hit-stop releases, against the blade's own speed just after (the swing's follow-through).
//   node v72_pop.mjs --port=9334 --bout=t2 --seconds=45 --label=pop_t2 [--size=1536x798 --nav=<url>]
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9334), bout = arg("bout", "t2"), secs = +arg("seconds", 45), label = arg("label", `pop_${bout}`);
const p = await page(port);
if (arg("size", null)) { const [w, h] = arg("size").split("x").map(Number); await p.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false }); }
if (arg("nav", null)) {
  await p.send("Page.navigate", { url: arg("nav") });
  for (let i = 0; i < 600; i++) { await sleep(200); try { if (await p.eval("!!(window.__FFG3D__ && __FFG3D__.__test && __FFG3D__.stats().frames > 30)")) break; } catch (e) { /* loading */ } }
  await sleep(1500);
}
await p.eval("(__FFG3D__.inventory.settings.drama = false, window.__V72OPT__ = { late: 0.2, runAt: 999, runS: 0 }, 1)");
await p.eval(`(__FFG3D__.__test.menu('none'), window.__V72P__ = __FFG3D__.__test.startMatch(${JSON.stringify(bout)}), 1)`);
await p.eval("Promise.resolve(window.__V72P__).then(() => 1)");
await sleep(800);
await p.eval(`(window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyJ' })), setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyJ' })), 60), 1)`);
await p.eval(fs.readFileSync(path.join(HERE, "v72_driver.js"), "utf8"));
// wrap the driver's frame hook with the recorder
await p.eval(`(() => { const G = __FFG3D__, drv = G.__test.hold.onFrame; const V = () => G.camera.position.clone();
  const a = V(), b = V(), h = V(); window.__POP__ = [];
  const px = (v) => { const q = v.clone().project(G.camera); return [+((q.x * 0.5 + 0.5) * innerWidth).toFixed(1), +((-q.y * 0.5 + 0.5) * innerHeight).toFixed(1)]; };
  G.__test.hold.onFrame = (steps) => { drv(steps); const m = G.match, B = G.bout; if (!m || m.state !== 'fight' || !B) return;
    const row = [performance.now(), steps];
    for (const f of m.combat.fighters) { const r = B.actors.get(f.id); if (!r || !r.actor || !r.actor.bladeWorld) continue;
      const ok = r.actor.bladeWorld(a, b); const hip = (r.actor.root || r.actor.group || r.actor.object3d); if (hip && hip.getWorldPosition) hip.getWorldPosition(h); else h.set(f.x, 1, f.z);
      row.push({ id: f.id, hs: +f.hitStop.toFixed(3), ph: f.phase, tip: ok ? px(b) : null, hip: px(h) }); }
    window.__POP__.push(row); if (window.__POP__.length > 6000) window.__POP__.shift(); }; return 1; })()`);
await sleep(secs * 1000);
const rows = await p.eval("window.__POP__");
await p.eval("(__FFG3D__.__test.hold.onFrame = null, __FFG3D__.inventory.settings.drama = true, ['KeyW','KeyS','KeyA','ShiftLeft','Space','KeyJ'].forEach((c) => window.dispatchEvent(new KeyboardEvent('keyup', { code: c }))), 1)");
// ANALYSIS: per man, the frames where hitStop goes >0 -> 0
const d2 = (u, v) => u && v ? Math.hypot(u[0] - v[0], u[1] - v[1]) : null;
const rel = [];
const ids = [...new Set(rows.flatMap((r) => r.slice(2).map((x) => x.id)))];
for (const id of ids) {
  const S = rows.map((r) => ({ t: r[0], s: r[1], f: r.slice(2).find((x) => x.id === id) })).filter((x) => x.f);
  for (let i = 1; i < S.length - 6; i++) {
    if (!(S[i - 1].f.hs > 0 && !(S[i].f.hs > 0))) continue;
    const step = (k, key) => { const dd = d2(S[k].f[key], S[k - 1].f[key]); return dd === null ? null : +(dd / Math.max(1, S[k].t - S[k - 1].t) * 16.7).toFixed(1); };   // px per 60 Hz frame
    const tipAt = step(i, "tip"), hipAt = step(i, "hip");
    const after = [i + 1, i + 2, i + 3, i + 4].map((k) => step(k, "tip")).filter((x) => x !== null);
    const before = [i - 3, i - 2, i - 1].map((k) => step(k, "tip")).filter((x) => x !== null);
    const med = (xs) => xs.length ? xs.slice().sort((x, y) => x - y)[Math.floor(xs.length / 2)] : null;
    // the blade's speed in the two frames before the freeze began (the strike it interrupted)
    let j = i - 1; while (j > 1 && S[j].f.hs > 0) j--;
    const pre = [j, j - 1].filter((k) => k >= 1).map((k) => step(k, "tip")).filter((x) => x !== null);
    const ref = Math.max(med(after) || 0, Math.max(0, ...pre));
    // a POP: the release frame moves the blade clearly faster than both the strike it froze and the swing after
    rel.push({ id, t: +S[i].t.toFixed(0), ph: S[i].f.ph, tipAt, hipAt, tipAfterMed: med(after), tipPreMax: pre.length ? Math.max(...pre) : null, tipFrozenMed: med(before),
      ratio: med(after) ? +(tipAt / med(after)).toFixed(2) : null, popRatio: ref ? +(tipAt / ref).toFixed(2) : null });
  }
}
const out = { label, frames: rows.length, releases: rel, worstRatio: rel.reduce((m, r) => Math.max(m, r.ratio || 0), 0), worstHipJump: rel.reduce((m, r) => Math.max(m, r.hipAt || 0), 0),
  worstPopRatio: rel.reduce((m, r) => Math.max(m, r.popRatio || 0), 0), pops: rel.filter((r) => r.popRatio > 1.5), rows };
fs.writeFileSync(path.join(HERE, "shots", "v72cc", `${label}.json`), JSON.stringify(out, null, 1));
console.log(JSON.stringify({ frames: out.frames, n: rel.length, worstPopRatio: out.worstPopRatio, worstHipJump: out.worstHipJump, pops: out.pops }, null, 1));
p.close(); process.exit(0);
