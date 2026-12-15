// node fix2_verify.mjs --port=9555 [--only=a3,a1,a2,a6] [--label=fix2]
//
// Acceptance checks for the death / attack / verdict / camera ticket
// (audit 2026-11-29 tests A1-A3, A6), in the rig's own Chrome. Same probes as
// verify.mjs (which is hard-wired to port 9333), extended:
//   A3  every body: build it with the game's own Actor, actor.die(), let the
//       death clip run 3.6 s on the real frame loop, then read the Head bone
//       height and the lowest skinned vertex (below 0 = sunk into the sand).
//       Photographs the eleven corpses side by side.
//   A1' every attack command, on the player (sword) and on a spear/trident
//       opponent: the sim is stepped synchronously through the game's own
//       __test.fight() hook (match.update + bout.update, the real view path),
//       and the sword hand is sampled each tick relative to the body, along
//       the body's facing. Reports the clip that played, the hand's forward
//       travel (max - min) and its forward reach at the sim's damage tick.
//   A2  a duel started by real clicks and won by bot.js: for 8 s after the
//       kill, per frame: the dead man's head height, his hit-stop, the
//       match slow-motion, the killer's clip; screenshots at +1 s, +3 s and
//       at the VICTORIA result banner.
//   A6  camera yaw carried across the +/-180 bearing (verify.mjs method).
// Writes runs/<label>_verify.json and shots/<label>_verify/*.jpg.
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
import { clickText } from "./click.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
const port = +arg("port", 9333), label = arg("label", "fix2");
const only = arg("only") ? String(arg("only")).split(",") : ["a3", "a1", "a2", "a6"];
const p = await page(port);
const J = JSON.stringify;
const out = {};
const shotDir = path.join(HERE, "shots", `${label}_verify`); fs.mkdirSync(shotDir, { recursive: true });
const shot = async (name, clip = null) => { const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 80, ...(clip ? { clip } : {}) }); fs.writeFileSync(path.join(shotDir, name), Buffer.from(r.data, "base64")); };
const click = async (t) => { let r; for (let i = 0; i < 25; i++) { r = await clickText(p, t); if (!r.miss) return true; await sleep(300); } console.log("MISS", t, J(r.miss)); return false; };
const waitState = async (st, ms = 40000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await p.eval(`__FFG3D__.match && __FFG3D__.match.state`) === st) return true; await sleep(150); } return false; };
const toLudus = async () => { // leave whatever screen we are on and get back to a bout-less menu
  await p.eval(`(() => { const T = __FFG3D__.__test; if (__FFG3D__.match) T.endMatch(); T.menu('none'); return 1; })()`); await sleep(400); };

// ---------------------------------------------------------------- A3
if (only.includes("a3")) {
  const r = await p.eval(`(async () => {
    const G = __FFG3D__, V = G.camera.position.constructor;
    const M = await import(new URL("runtime/view/actors.js", location.href).href);
    const ids = ["crupellarius","dimachaerus","eques","hoplomachus","minotaur","murmillo","provocator","retiarius","scissor","secutor","thraex"];
    G.__test.menu('none');
    if (G.actors.player) G.actors.player.root.visible = false;
    const list = [];
    for (let i = 0; i < ids.length; i++) {
      const lib = await M.loadFighter("assets/chars/" + ids[i]);
      const a = new M.Actor(lib, { height: 1.82, name: "a3_" + ids[i] });
      a.pos.set(-10 + i * 2, 0, 0); a.facing = Math.PI / 2; a.visualFacing = a.facing;
      a.play("idle"); G.scene.add(a.root); a.update(0.016, 0);
      list.push({ id: ids[i], a, rawRigHeight: +a.rawHeight.toFixed(3) });
    }
    const head = (a) => { let b = null; a.model.traverse((o) => { if (!b && o.isBone && /^Head$/i.test(o.name)) b = o; }); return b; };
    for (const L of list) { L.a.update(0.4, 0); L.a.model.updateMatrixWorld(true); L.standHead = +head(L.a).getWorldPosition(new V()).y.toFixed(2); L.a.die({ fade: 0.12 }); }
    // run the corpses on the real frame clock
    const t0 = performance.now(); let last = t0; const trace = {};
    await new Promise((res) => { (function loop() { const now = performance.now(); const dt = Math.min(0.05, (now - last) / 1000); last = now;
      for (const L of list) { L.a.update(dt, 0); }
      const el = (now - t0) / 1000;
      for (const L of list) { L.a.model.updateMatrixWorld(true); const y = +head(L.a).getWorldPosition(new V()).y.toFixed(2); (trace[L.id] = trace[L.id] || []).push([+el.toFixed(2), y]); }
      if (el < 3.6) requestAnimationFrame(loop); else res(); })(); });
    const rows = list.map((L) => { L.a.model.updateMatrixWorld(true); const tr = trace[L.id]; const under = tr.find((x) => x[1] < 0.5);
      return { id: L.id, rawRigHeight: L.rawRigHeight, standHead: L.standHead, headEnd: tr[tr.length - 1][1], headUnder05At: under ? under[0] : null,
        headMaxAfterUnder: under ? Math.max(...tr.filter((x) => x[0] >= under[0]).map((x) => x[1])) : null,
        lowestSkinned: +M.lowestSkinnedY(L.a.model).toFixed(3), clip: L.a.currentName, dead: L.a.dead }; });
    window.__A3__ = list.map((L) => L.a);
    return rows; })()`);
  out.a3 = r;
  for (const row of r) console.log("A3", J(row));
  // photograph the eleven bodies lying in a row
  await p.eval(`(() => { const T = __FFG3D__.__test; T.setCamera(Math.PI * 0.5, 0.35, 15); return 1; })()`);
  await sleep(600); await shot("a3_corpses_row.jpg");
  await p.eval(`(() => { const T = __FFG3D__.__test; T.setCamera(Math.PI * 0.62, 0.22, 7); return 1; })()`);
  await sleep(600); await shot("a3_corpses_close.jpg");
  await p.eval(`(() => { for (const a of window.__A3__ || []) a.dispose(); window.__A3__ = null; if (__FFG3D__.actors.player) __FFG3D__.actors.player.root.visible = true; return 1; })()`);
}

// ---------------------------------------------------------------- A1'
// One synchronous run per (fighter, command): rest 40 ticks, issue the
// command, then step 110 ticks sampling the right hand. The other fighter is
// parked 25 m away every tick so nothing interrupts the swing.
const A1RUN = `window.__a1run = (who, dir) => {
  const G = __FFG3D__, m = G.match, V = G.camera.position.constructor, T = G.__test;
  const pl = m.player, opp = m.combat.hostilesTo(pl.team)[0];
  const me = who === "player" ? pl : opp, other = me === pl ? opp : pl;
  const rec = G.bout.actors.get(me.id), a = rec.actor;
  let hand = null; a.model.traverse((o) => { if (!hand && o.isBone && /^RightHand$/i.test(o.name)) hand = o; });
  const brain = m.brains.get(opp.id); const keep = brain.update.bind(brain);
  let cmdOpp = {}; brain.update = () => cmdOpp;
  const park = () => { other.x = me.x + 25; other.z = me.z; me.stamina = me.maxStamina; };
  const step = (cmd) => { park(); if (me === pl) T.fight(1, cmd); else { cmdOpp = cmd; T.fight(1, {}); } };
  for (let i = 0; i < 40; i++) step({});
  const face = me.facing;
  const cmd = { attack: true, face, attackDir: dir === "default" ? undefined : dir };
  step(cmd);
  const simDir = me.attackDir || null, phase0 = me.phase;   // what the sim actually accepted
  const rows = []; let activeAt = null;
  for (let i = 0; i < 110; i++) {
    a.model.updateMatrixWorld(true);
    const h = hand.getWorldPosition(new V()).sub(a.root.position);
    const th = a.visualFacing, fwd = h.x * Math.sin(th) + h.z * Math.cos(th);
    // his RIGHT is (-cos, sin) of facing (+X is his left at facing 0)
    const right = -h.x * Math.cos(th) + h.z * Math.sin(th);
    rows.push({ fwd, right, up: h.y, clip: a.currentName, phase: me.phase });
    if (activeAt === null && me.phase === "active") activeAt = rows.length - 1;
    step({ face });
  }
  brain.update = keep;
  const sw = rows.filter((r) => r.clip !== "idle" && r.clip !== "walk" && r.clip !== "run");
  const f = sw.map((r) => r.fwd);
  return { who, weapon: me.weaponId, body: me.armaturaId || null, dir, simDir, phaseAfterCmd: phase0,
    clips: [...new Set(rows.map((r) => r.clip))].join(">"),
    handFwdTravel: f.length ? +(Math.max(...f) - Math.min(...f)).toFixed(2) : 0,
    handFwdMax: f.length ? +Math.max(...f).toFixed(2) : null,
    handFwdAtDamageTick: activeAt !== null ? +rows[activeAt].fwd.toFixed(2) : null,
    // the cut's lateral path: hand to his right (+) or left (-) 6 ticks
    // before the damage tick, at it, and 6 ticks after
    cutRightBeforeAtAfter: activeAt !== null ? [rows[Math.max(0, activeAt - 6)], rows[activeAt], rows[Math.min(rows.length - 1, activeAt + 6)]].map((r) => +r.right.toFixed(2)) : null,
    handUpRange: f.length ? [+Math.min(...sw.map((r) => r.up)).toFixed(2), +Math.max(...sw.map((r) => r.up)).toFixed(2)] : null };
};`;
async function a1Bout(id, who, dirs) {
  await toLudus();
  await p.eval(`__FFG3D__.__test.startMatch(${J(id)})`);
  await p.eval(`__FFG3D__.__test.menu('none')`);
  if (!(await waitState("fight"))) { console.log("A1 bout never reached fight", id); return []; }
  await sleep(300);
  await p.eval(A1RUN);
  const rows = [];
  for (const d of dirs) { const r = await p.eval(`__a1run(${J(who)}, ${J(d)})`); rows.push(r); console.log("A1", J(r)); }
  return rows;
}
if (only.includes("a1")) {
  out.a1 = [];
  out.a1.push(...await a1Bout("t2", "player", ["default", "high", "left", "right", "thrust", "default"]));
  out.a1.push(...await a1Bout("t4", "opp", ["default", "thrust", "high", "left", "right"]));
  out.a1.push(...await a1Bout("g4", "opp", ["default", "thrust", "left", "right"]));
  await toLudus();
}

// ---------------------------------------------------------------- A2
if (only.includes("a2")) {
  await toLudus();
  await p.eval(`__FFG3D__.__test.menu('title')`).catch(() => {});
  await click("Continue/Begin"); await sleep(600); await click("Enter the Arena"); await sleep(600);
  await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
  await p.eval(`(() => { const G = __FFG3D__; const S = window.__A2__ = { rows: [], dead: null, t0: 0 }; const V = G.camera.position.constructor;
    (function loop() { requestAnimationFrame(loop); const m = G.match, b = G.bout; if (!m || !b || !m.combat) return;
      if (!S.dead) { const d = m.combat.fighters.find((f) => !f.alive); if (!d) return; S.dead = d.id; S.t0 = performance.now(); S.killer = (m.combat.events.slice().reverse().find((e) => e.type === "death" && e.id === d.id) || {}).by || null; }
      const t = (performance.now() - S.t0) / 1000; if (t > 9) return;
      const f = m.combat.fighters.find((x) => x.id === S.dead), rec = b.actors.get(S.dead), a = rec && rec.actor;
      let headY = null; if (a) { a.model.updateMatrixWorld(true); a.model.traverse((o) => { if (headY === null && o.isBone && /^head$/i.test(o.name)) headY = +o.getWorldPosition(new V()).y.toFixed(2); }); }
      const kr = S.killer && b.actors.get(S.killer), ka = kr && kr.actor;
      S.rows.push({ t: +t.toFixed(2), state: m.state, hitStop: +f.hitStop.toFixed(3), slowMo: +m.combat.slowMo.toFixed(2), clip: a && a.currentName, headY,
        killerClip: ka ? ka.currentName : null, killerTriumph: ka ? !!ka.triumph : null, killerHitStop: kr ? +kr.fighter.hitStop.toFixed(3) : null,
        banner: (document.getElementById("hd-bannermain") || {}).textContent || "", bannerOn: (document.getElementById("hd-banner") || { style: {} }).style.opacity }); })(); return 1; })()`);
  await click("First Sand");
  await p.eval("__BOT__.start()");
  let dead = null;
  for (let i = 0; i < 600 && !dead; i++) { dead = await p.eval("window.__A2__.dead"); if (!dead) await sleep(150); }
  console.log("A2 first death:", dead);
  if (dead) {
    const frame = async (name) => { const st = await p.eval(`(() => { const G = __FFG3D__; const pts = []; for (const [, r] of G.bout.actors) { const q = r.actor.root.position.clone(); q.y = 0.9; q.project(G.camera); pts.push([(q.x * .5 + .5) * innerWidth, (1 - (q.y * .5 + .5)) * innerHeight]); } const cx = pts.reduce((a, c) => a + c[0], 0) / pts.length, cy = pts.reduce((a, c) => a + c[1], 0) / pts.length; return [cx, cy, innerWidth, innerHeight]; })()`).catch(() => null);
      await shot(name + "_full.jpg");
      if (st) { const w = 760, h = 600; await shot(name + "_crop.jpg", { x: Math.max(0, Math.min(st[2] - w, st[0] - w / 2)), y: Math.max(0, Math.min(st[3] - h, st[1] - h / 2 - 40)), width: w, height: h, scale: 1.1 }); } };
    await sleep(1000); await frame("a2_t1");
    await sleep(2000); await frame("a2_t3");
    for (let i = 0; i < 60; i++) { const ok = await p.eval(`(() => { const t = document.getElementById("hd-bannermain"); return !!__FFG3D__.match && __FFG3D__.match.state === "done" && t && t.textContent === "VICTORIA"; })()`); if (ok) break; await sleep(150); }
    await sleep(500); await frame("a2_victoria");
    await sleep(2500);
    const S = await p.eval("window.__A2__");
    const rows = S.rows;
    const under = rows.find((r) => r.headY !== null && r.headY < 0.5);
    const after = under ? rows.filter((r) => r.t >= under.t) : [];
    const last = rows[rows.length - 1];
    out.a2 = { dead: S.dead, killer: S.killer, samples: rows.length,
      headUnder05At: under ? under.t : null, headMaxAfterUnder: after.length ? Math.max(...after.map((r) => r.headY)) : null,
      headMaxAfterUnderUpTo6s: after.length ? Math.max(...after.filter((r) => r.t <= 6).map((r) => r.headY)) : null,
      deadHitStopMax: Math.max(...rows.map((r) => r.hitStop)), slowMoAt: rows.filter((r, i) => i % 15 === 0).map((r) => r.t + ":" + r.slowMo).slice(0, 14),
      slowMoZeroAt: (rows.find((r) => r.slowMo === 0) || {}).t ?? null,
      killerClips: [...new Set(rows.map((r) => r.killerClip))].join(">"),
      killerTriumphAt: (rows.find((r) => r.killerTriumph) || {}).t ?? null,
      killerHitStopZeroAt: (rows.find((r) => r.killerHitStop === 0) || {}).t ?? null,
      states: [...new Set(rows.map((r) => r.state))].join(">"),
      headAt: rows.filter((r, i) => i % 12 === 0).map((r) => `${r.t}:${r.headY}`),
      lastRow: last };
    console.log("A2", J(out.a2));
    fs.writeFileSync(path.join(HERE, "runs", `${label}_a2_rows.json`), JSON.stringify(rows));
  }
  await p.eval("__BOT__.stop()");
}

// ---------------------------------------------------------------- A6
if (only.includes("a6")) {
  await toLudus();
  await p.eval(`__FFG3D__.__test.startMatch("t1")`);
  await p.eval(`__FFG3D__.__test.menu('none')`);
  await waitState("fight"); await sleep(800);
  const cam = await p.eval(`(async () => { const G = __FFG3D__, m = G.match, pl = m.player, f = m.combat.hostilesTo(pl.team)[0];
    const log = []; const run = async (dx, ms) => { const t0 = performance.now(); while (performance.now() - t0 < ms) { pl.x = f.x + dx; pl.z = f.z - 3; log.push(+G.combatCam.yaw.toFixed(3)); await new Promise((r) => setTimeout(r, 40)); } };
    await run(0.4, 1800); const a = log.length; await run(-0.4, 2600);
    const seg = log.slice(a - 1); let travel = 0; for (let i = 1; i < seg.length; i++) travel += Math.abs(seg[i] - seg[i - 1]);
    const d0 = log[a - 1], d1 = seg[seg.length - 1];
    return { yawBefore: d0, yawAfter: d1, shortestTurnDeg: +(Math.abs(Math.atan2(Math.sin(d1 - d0), Math.cos(d1 - d0))) * 57.296).toFixed(1), actualTravelDeg: +(travel * 57.296).toFixed(1) }; })()`);
  out.a6 = cam; console.log("A6", J(cam));
  await toLudus();
}

fs.writeFileSync(path.join(HERE, "runs", `${label}_verify.json`), JSON.stringify(out, null, 1));
p.close(); process.exit(0);
