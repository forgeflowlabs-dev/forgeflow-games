// Pose overlay A/B inside one bout: full resolution + afternoon light so the
// bodies can actually be seen, then alternate the two procedural arm overlays
// (_swordGuard, _guardPose) ON and OFF and photograph each.
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs"; import { clickText } from "./click.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const label = arg("label", "pose"); const dir = path.join(HERE, "shots", label); fs.mkdirSync(dir, { recursive: true });
const p = await page(9333);
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
for (const step of String(arg("clicks", "")).split("|").filter(Boolean)) { let r; for (let i = 0; i < 25; i++) { r = await clickText(p, step); if (!r.miss) break; await sleep(300); } console.log("click", step, r.miss ? "MISS" : "ok"); await sleep(900); }
await p.eval("__BOT__.gap = 2600; __BOT__.start()");
for (let i = 0; i < 120; i++) { if (await p.eval("__FFG3D__.match && __FFG3D__.match.state") === "fight") break; await sleep(250); }
await p.eval(`(() => { const G = __FFG3D__; G.renderer.setPixelRatio(1.25); G.renderer.setSize(innerWidth, innerHeight, false); G.post.resize(innerWidth * 1.25, innerHeight * 1.25); G.__test.setTimeOfDay("afternoon"); })()`);
await sleep(2500);
const M = `(() => { const G = __FFG3D__, m = G.match; if (!m || !G.bout || m.state !== "fight") return null; const V = G.camera.position.constructor; const W = innerWidth, H = innerHeight; const o = [];
  for (const [id, rec] of G.bout.actors) { const a = rec.actor, f = rec.fighter; let up = null; a.model.updateWorldMatrix(true, true); a.model.traverse((n) => { if (n.name === "weapon_mount" && up === null) up = +new V(0, 1, 0).transformDirection(n.matrixWorld).y.toFixed(2); });
    const q = new V(f.x, 1.0, f.z).project(G.camera); o.push({ id, phase: f.phase, clip: a.currentName, bladeUpY: up, blocking: f.blocking, s: [Math.round((q.x * .5 + .5) * W), Math.round((1 - (q.y * .5 + .5)) * H)] }); }
  return { t: +m.time.toFixed(1), o, W, H, d: +Math.hypot(m.player.x - (m.combat.hostilesTo(m.player.team)[0] || m.player).x, m.player.z - (m.combat.hostilesTo(m.player.team)[0] || m.player).z).toFixed(2) }; })()`;
const OFF = `(() => { let n = 0; for (const rec of __FFG3D__.bout.actors.values()) { const a = rec.actor; if (!a.__sg) { a.__sg = a._swordGuard; a.__gp = a._guardPose; } a._swordGuard = () => {}; a._guardPose = () => {}; n++; } return n; })()`;
const ON = `(() => { let n = 0; for (const rec of __FFG3D__.bout.actors.values()) { const a = rec.actor; if (a.__sg) { a._swordGuard = a.__sg; a._guardPose = a.__gp; n++; } } return n; })()`;
const log = [];
for (const [name, js] of [["on1", ON], ["off1", OFF], ["on2", ON], ["off2", OFF]]) {
  await p.eval(js); await sleep(1000);
  for (let k = 0; k < 4; k++) {
    const s = await p.eval(M); if (!s) { log.push({ name, ended: true }); break; }
    const pts = s.o.map((a) => a.s); const cx = pts.reduce((a, c) => a + c[0], 0) / pts.length, cy = pts.reduce((a, c) => a + c[1], 0) / pts.length;
    const w = 620, h = 560; const x = Math.max(0, Math.min(s.W - w, cx - w / 2)), y = Math.max(0, Math.min(s.H - h, cy - h / 2 - 30));
    const c = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 84, clip: { x, y, width: w, height: h, scale: 1.25 } });
    fs.writeFileSync(path.join(dir, `${name}_${k}.jpg`), Buffer.from(c.data, "base64"));
    log.push({ name, k, t: s.t, d: s.d, actors: s.o.map((a) => `${a.id}:${a.phase}:${a.clip}:blade${a.bladeUpY}${a.blocking ? ":blocking" : ""}`) });
    await sleep(650);
  }
}
await p.eval(ON); await p.eval("__BOT__.stop()");
for (const l of log) console.log(JSON.stringify(l)); console.log(dir); p.close(); process.exit(0);
