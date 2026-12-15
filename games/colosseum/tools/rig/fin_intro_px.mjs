// Finish lane: the opening shot, measured - per sampled frame from ENTRY: each man's drawn height in pixels (feet
// to crown, projected with the live camera), the centre of everyone as a share of the width, anyone off screen,
// anyone under the intro card. node fin_intro_px.mjs --port=9334 --bout=t2 --size=1536x798 [--touch]
import { page, sleep } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9334), bout = arg("bout", "t2"), [w, h] = arg("size", "1536x798").split("x").map(Number), touch = process.argv.includes("--touch");
const p = await page(port);
await p.send("Page.enable");
await p.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: touch });
await p.send("Emulation.setTouchEmulationEnabled", { enabled: touch, maxTouchPoints: touch ? 5 : 1 });
await p.send("Page.navigate", { url: "http://localhost:8788/games/colosseum/index.html" });
await sleep(10000);
await p.eval(`(__FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch(${JSON.stringify(bout)}), 1)`);
await p.eval(`window.__IP__ = []; (() => { const G = __FFG3D__, V = new G.camera.position.constructor(); let t0 = null;
  const tick = () => { const m = G.match, b = G.bout; if (m && b && (m.state === 'entry' || m.state === 'salute' || m.state === 'fight')) {
    if (t0 === null) t0 = performance.now();
    const cam = G.camera, W = innerWidth, H = innerHeight; const band = document.querySelector('#hd-intro .hd-band'); const r = band && band.getBoundingClientRect();
    const men = []; for (const rec of b.actors.values()) { const f = rec.fighter, a = rec.actor; if (!f || !a || !f.alive) continue; const pp = a.root ? a.root.position : a.pos;
      V.set(pp.x, 0, pp.z).project(cam); const fy = (1 - V.y) / 2 * H, fx = (V.x + 1) / 2 * W, fz = V.z;
      V.set(pp.x, rec.mounted ? 2.9 : (a.height || 1.8), pp.z).project(cam); const cy = (1 - V.y) / 2 * H;
      men.push({ under: 0, role: rec.role, px: Math.round(fy - cy), x: Math.round(fx), feet: Math.round(fy), on: fz < 1 && fx >= 0 && fx <= W && cy >= 0 && fy <= H, underCard: !!(r && r.height > 4 && document.querySelector('#combat-hud.is-intro') && fy > r.top && cy < r.bottom && fx > r.left && fx < r.right) }); }
    __IP__.push({ t: +((performance.now() - t0) / 1000).toFixed(2), st: m.state, men }); }
    if (__IP__.length < 2000 && !(m && m.state === 'fight' && __IP__.length && __IP__[__IP__.length - 1].t > 8.5)) requestAnimationFrame(tick); };
  requestAnimationFrame(tick); })(); 1`);
const shotAt = arg("shot", "");
if (shotAt) { const fs = await import("node:fs"); await sleep(3000); const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 80 }); fs.writeFileSync(shotAt, Buffer.from(r.data, "base64")); await sleep(8000); }
else await sleep(11000);
const S = await p.eval("__IP__");
const pick = (t) => S.find((x) => x.t >= t) || S[S.length - 1];
const rows = [0, 0.35, 0.7, 1.0, 1.5, 2.0, 3.0, 4.5, 6.0, 7.0].map((t) => { const s = pick(t); return { t: s.t, st: s.st, px: s.men.map((m) => `${m.role}:${m.px}`).join(" "), centre: s.men.length ? +(s.men.reduce((a, m) => a + m.x, 0) / s.men.length / w).toFixed(2) : null }; });
const intro = S.filter((s) => s.st !== "fight");
const firstReadable = intro.find((s) => s.men.length && s.men.every((m) => m.px >= 40));
const out = { bout, size: `${w}x${h}`, touch, samples: S.length, rows, firstAllAtLeast40px: firstReadable ? firstReadable.t : null,
  offScreenFrames: intro.filter((s) => s.men.some((m) => !m.on)).length, underCardFrames: intro.filter((s) => s.men.some((m) => m.underCard)).length,
  underCardWho: [...new Set(intro.flatMap((s) => s.men.filter((m) => m.underCard).map((m) => m.role)))], fightAt: (S.find((s) => s.st === "fight") || {}).t ?? null };
console.log(JSON.stringify(out));
await p.send("Emulation.clearDeviceMetricsOverride"); await p.send("Emulation.setTouchEmulationEnabled", { enabled: false });
p.close(); process.exit(0);
