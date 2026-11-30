// node verify.mjs  — runtime checks of the reviewers' highest-impact claims.
// Everything here uses the running build's own objects in a throwaway profile;
// nothing is saved to the repository or the deployment.
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
import { clickText } from "./click.mjs";
const p = await page(9333);
const out = {};
const J = (o) => JSON.stringify(o);
const click = async (t) => { let r; for (let i = 0; i < 25; i++) { r = await clickText(p, t); if (!r.miss) return true; await sleep(300); } return false; };
const shot = async (name, clip = null) => { const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 80, ...(clip ? { clip } : {}) }); const f = path.join(HERE, "shots", "verify", name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.from(r.data, "base64")); };

// ---- V1 / V3: clips on the idle fighter that stands on the title/hub sand ----
await p.eval(`window.__clipProbe = async (name, secs) => { const G = __FFG3D__, a = G.actors.player, V = G.camera.position.constructor;
  const bone = (re) => { let b = null; a.model.traverse((o) => { if (!b && o.isBone && re.test(o.name)) b = o; }); return b; };
  const hand = bone(/^RightHand$/i) || bone(/righthand/i), head = bone(/^Head$/i) || bone(/head/i), fore = bone(/RightForeArm/i);
  a.playOnce(name, { then: null }); const rows = []; const t0 = performance.now();
  while (performance.now() - t0 < secs * 1000) { await new Promise((r) => setTimeout(r, 50)); a.model.updateWorldMatrix(true, true);
    const h = hand.getWorldPosition(new V()).sub(a.root.position), f = fore.getWorldPosition(new V()).sub(a.root.position); const c = Math.cos(-a.visualFacing), s = Math.sin(-a.visualFacing);
    rows.push({ t: +((performance.now() - t0) / 1000).toFixed(2), fwd: +(h.x * s + h.z * c).toFixed(2), side: +(h.x * c - h.z * s).toFixed(2), up: +h.y.toFixed(2), headY: +head.getWorldPosition(new V()).y.toFixed(2), clip: a.currentName }); }
  const rng = (k) => [Math.min(...rows.map((r) => r[k])), Math.max(...rows.map((r) => r[k]))];
  return { name, dur: a.actions[name] ? +a.actions[name].getClip().duration.toFixed(2) : null, handFwd: rng("fwd"), handSide: rng("side"), handUp: rng("up"), headY: rng("headY"), headYEnd: rows.slice(-3).map((r) => r.headY), headYat: rows.filter((r, i) => i % 6 === 0).map((r) => r.t + ":" + r.headY) }; }`);
out.clips = {};
for (const [n, s] of [["slash1", 1.7], ["slash2", 2.2], ["thrust", 1.7], ["cleave", 2.0]]) { const r = await p.eval(`__clipProbe(${J(n)}, ${s})`); out.clips[n] = r; console.log("CLIP", J({ name: r.name, dur: r.dur, handFwd: r.handFwd, handSide: r.handSide, handUp: r.handUp })); await sleep(500); }
const d = await p.eval(`__clipProbe("death", 3.8)`); out.death = d; console.log("DEATH head height over time", J(d.headYat), "end", J(d.headYEnd));
await p.eval(`__FFG3D__.actors.player.play("idle")`);

// ---- start a duel; V8 walk-in speed; per-frame samplers ----
await click("Continue/Begin"); await sleep(600); await click("Enter the Arena"); await sleep(600);
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
await p.eval(`(() => { const G = __FFG3D__, gl = G.renderer.getContext(); const S = window.__VS__ = { links: 0, minW: {}, clamp: {}, feet: {}, entry: [], frames: 0 };
  if (!gl.__w) { gl.__w = 1; const o = gl.linkProgram.bind(gl); gl.linkProgram = (x) => { S.links++; return o(x); }; }
  const V = G.camera.position.constructor; let last = {};
  (function loop() { requestAnimationFrame(loop); const m = G.match, b = G.bout; if (!m || !b) return; S.frames++;
    for (const [id, rec] of b.actors) { const a = rec.actor, f = rec.fighter; if (!a || !a.actions) continue;
      let w = 0; for (const k in a.actions) w += a.actions[k].getEffectiveWeight();
      const key = id.replace(/opp\\d+_/, "") + ":" + a.currentName + ":" + f.phase;
      if (m.state === "fight" && f.alive) { if (!(key in S.minW) || w < S.minW[key]) S.minW[key] = +w.toFixed(2);
        const cur = a.current; if (cur && cur.loop === 2200 && cur.time >= cur.getClip().duration - 1e-3) S.clamp[key] = (S.clamp[key] || 0) + 1;
        if (S.frames % 3 === 0) { let lo = 1e9; a.model.traverse((o) => { if (o.isBone && /toe|foot/i.test(o.name)) { const y = o.getWorldPosition(new V()).y; if (y < lo) lo = y; } }); const k2 = id.replace(/opp\\d+_/, "") + ":" + a.currentName; const e = S.feet[k2] || (S.feet[k2] = [1e9, -1e9, 0]); e[0] = Math.min(e[0], lo); e[1] = Math.max(e[1], lo); e[2]++; } }
      if (m.state === "entry" && id === "player") { const t = performance.now(); if (last.t) S.entry.push(+(Math.hypot(a.pos.x - last.x, a.pos.z - last.z) / ((t - last.t) / 1000)).toFixed(1)); last = { t, x: a.pos.x, z: a.pos.z }; } } })(); })()`);
await click("First Sand");
await p.eval("__BOT__.start()");
for (let i = 0; i < 200; i++) { if (await p.eval("__FFG3D__.match && __FFG3D__.match.state") === "fight") break; await sleep(200); }
const ent = await p.eval("__VS__.entry"); const es = ent.filter((x) => x > 0.2).sort((a, b) => a - b);
out.entrySpeed = { samples: es.length, median: es[es.length >> 1], max: es[es.length - 1] }; console.log("ENTRY walk-in ground speed m/s", J(out.entrySpeed));
// wait for the kill
let dead = null;
for (let i = 0; i < 400; i++) { dead = await p.eval(`(() => { const m = __FFG3D__.match; if (!m || !m.combat) return "gone"; const d = m.combat.fighters.find((f) => !f.alive); return d ? d.id : null; })()`); if (dead) break; await sleep(150); }
console.log("first death:", dead);
if (dead && dead !== "gone") {
  const seq = [];
  for (let i = 0; i < 9; i++) { const s = await p.eval(`(() => { const G = __FFG3D__, m = G.match; if (!m) return null; const f = m.combat.fighters.find((x) => x.id === ${J(dead)}); const rec = G.bout && G.bout.actors.get(${J(dead)}); const a = rec && rec.actor; let headY = null; if (a) a.model.traverse((o) => { if (headY === null && o.isBone && /^head$/i.test(o.name)) headY = +o.getWorldPosition(new G.camera.position.constructor()).y.toFixed(2); });
    return { state: m.state, hitStop: +f.hitStop.toFixed(3), slowMo: +m.combat.slowMo.toFixed(2), clip: a && a.currentName, clipTime: a && a.current ? +a.current.time.toFixed(2) : null, headY }; })()`); if (!s) break; seq.push(s); if (i === 3 || i === 7) { const st = await p.eval(`(() => { const G = __FFG3D__; const rec = G.bout && G.bout.actors.get(${J(dead)}); if (!rec) return null; const q = rec.actor.pos.clone(); q.y = 0.9; q.project(G.camera); return [(q.x * .5 + .5) * innerWidth, (1 - (q.y * .5 + .5)) * innerHeight]; })()`); if (st) await shot(`corpse_${i}.jpg`, { x: Math.max(0, st[0] - 330), y: Math.max(0, st[1] - 330), width: 660, height: 560, scale: 1.2 }); } await sleep(800); }
  out.corpse = seq; console.log("CORPSE", J(seq));
}
out.sampler = await p.eval("({ links: __VS__.links, frames: __VS__.frames, minW: __VS__.minW, clamp: __VS__.clamp, feet: __VS__.feet })");
const swings = await p.eval(`__AUD__.ev.filter((e) => e[1] === "sim" && e[2] === "swing").length`);
console.log("linkProgram calls during bout:", out.sampler.links, " swings (all time on this page):", swings);
console.log("lowest action-weight sum seen per body:clip:phase (1.0 = fully posed; near 0 = bind/T-pose showing):", J(Object.fromEntries(Object.entries(out.sampler.minW).filter(([, v]) => v < 0.9))));
console.log("frames spent frozen on a finished one-shot clip:", J(out.sampler.clamp));
console.log("lowest foot/toe bone height by body:clip [min,max,samples] (0 = on the sand):", J(Object.fromEntries(Object.entries(out.sampler.feet).map(([k, v]) => [k, [+v[0].toFixed(2), +v[1].toFixed(2), v[2]]]))));
await p.eval("__BOT__.stop()");
for (let i = 0; i < 80; i++) { if (!(await p.eval("!!__FFG3D__.match"))) break; await sleep(300); }

// ---- V4 camera wrap + V5 resume click, in the non-lethal tutorial bout ----
await click("Return to the Ludus"); await sleep(500); await click("Enter the Arena"); await sleep(500); await click("Wooden Swords");
for (let i = 0; i < 200; i++) { if (await p.eval("__FFG3D__.match && __FFG3D__.match.state") === "fight") break; await sleep(200); }
await sleep(800);
const cam = await p.eval(`(async () => { const G = __FFG3D__, m = G.match, pl = m.player, f = m.combat.hostilesTo(pl.team)[0]; const P = window.__PAUSE__; const hasPause = !!(P && P.pause); if (hasPause) P.pause();
  const log = []; const run = async (dx, ms) => { pl.x = f.x + dx; pl.z = f.z - 3; const t0 = performance.now(); while (performance.now() - t0 < ms) { log.push(+G.combatCam.yaw.toFixed(2)); await new Promise((r) => setTimeout(r, 40)); } };
  await run(0.4, 1800); const a = log.length; await run(-0.4, 2600);
  const seg = log.slice(a); let travel = 0; for (let i = 1; i < seg.length; i++) travel += Math.abs(seg[i] - seg[i - 1]);
  return { hasPause, paused: hasPause, yawBefore: log[a - 1], yawAfter: seg[seg.length - 1], shortestTurnDeg: +(Math.abs(Math.atan2(Math.sin(seg[seg.length - 1] - log[a - 1]), Math.cos(seg[seg.length - 1] - log[a - 1]))) * 57.3).toFixed(0), actualTravelDeg: +(travel * 57.3).toFixed(0), trace: seg.filter((_, i) => i % 6 === 0) }; })()`);
out.cameraWrap = cam; console.log("CAMERA", J(cam));
// V5: is the game paused? press Escape if needed, then click Resume with the real mouse
const pausedUI = await p.eval(`[...document.querySelectorAll("button")].filter((b) => b.getBoundingClientRect().width > 4).map((b) => b.textContent.trim().replace(/\\s+/g, " ").slice(0, 30))`);
console.log("buttons while paused:", J(pausedUI));
if (!pausedUI.some((t) => /^resume/i.test(t))) { await p.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await p.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await sleep(700); }
await p.eval(`(() => { const m = __FFG3D__.match, pl = m.player, f = m.combat.hostilesTo(pl.team)[0]; pl.x = f.x; pl.z = f.z - 8; })()`);
const before = await p.eval("({ phase: __FFG3D__.match.player.phase, stamina: Math.round(__FFG3D__.match.player.stamina) })");
const okR = await click("Resume"); await sleep(260);
const after = await p.eval("({ phase: __FFG3D__.match.player.phase, stamina: Math.round(__FFG3D__.match.player.stamina) })");
out.resumeClick = { clickedResume: okR, before, after }; console.log("RESUME CLICK", J(out.resumeClick));
fs.writeFileSync(path.join(HERE, "runs", "verify.json"), JSON.stringify(out, null, 1));
p.close(); process.exit(0);
