// v71 critic lane (2026-12-08): an ordinary phone player at 844x390 with REAL touch (CDP Input touch events and
// tap gestures, the path a finger takes), in ONE CDP session so the emulated size holds.
// node crit71_touch.mjs --port=9334 --taps="Continue/Return to the Ludus|Enter the Arena|First Sand" --tag=p_t2 [--seconds=150] [--reload] [--skiptap]
// Menu: finger taps (touchStart/touchEnd) on buttons. Fight: thumb on the left half walks him toward the foe (released before any button);
// ATTACK tapped in reach; GUARD held 300-400 ms after a seen blow until it lands; ROLL away from a violet blow.
// --skiptap: one tap on the sand during the entry (the v71 'any tap skips the intro').
// Writes shots/v71/critic/<tag>/: screenshots every ~1.5 s, live.json (events, hints, result, errors).
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9334), secs = +arg("seconds", 150), tag = arg("tag", "p");
const W = 844, H = 390;
const out = path.join(HERE, "shots", "v71", "critic", tag); fs.mkdirSync(out, { recursive: true });
const p = await page(port);
await p.send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: true });
await p.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
await p.send("Page.enable");
if (process.argv.includes("--reload")) {
  await p.send("Page.reload", { ignoreCache: true });
  for (let i = 0; i < 160; i++) { await sleep(250); try { if (await p.eval("!!(window.__FFG3D__ && document.querySelectorAll('button').length > 2)")) break; } catch (e) { /* loading */ } }
  await sleep(3000);
}
await p.eval(`(() => { if (window.__OWNERR__) return 1; window.__OWNERR__ = []; addEventListener('error', (e) => __OWNERR__.push({ exc: String(e.message) + ' @' + (e.filename||'') + ':' + e.lineno })); addEventListener('unhandledrejection', (e) => __OWNERR__.push({ rej: String(e.reason && (e.reason.stack || e.reason)) })); return 1; })()`);
let shotN = 0;
const shot = async (n) => { const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 72 }); fs.writeFileSync(path.join(out, n || `s_${String(shotN++).padStart(3, "0")}.jpg`), Buffer.from(r.data, "base64")); };
async function fingerTap(x, y) { await p.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 9 }] }); await sleep(60); await p.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); }
async function tapText(txt) {
  const r = await p.eval(`(() => { const want = ${JSON.stringify(txt)}.split('/').map((s) => s.toLowerCase().replace(/\\s+/g, ''));
    const bs = [...document.querySelectorAll('button')].filter((b) => b.offsetParent && !b.disabled);
    const b = bs.find((b) => want.some((w) => b.innerText.toLowerCase().replace(/\\s+/g, '').startsWith(w)));
    if (!b) return { miss: bs.map((b) => b.innerText.trim().slice(0, 24)) };
    b.scrollIntoView({ block: 'center' }); const q = b.getBoundingClientRect();
    return { x: q.x + q.width / 2, y: q.y + q.height / 2, label: b.innerText.trim().replace(/\\s+/g, ' ').slice(0, 40), inView: q.bottom <= innerHeight && q.top >= 0 }; })()`);
  if (r.x != null) await fingerTap(r.x, r.y);
  return r;
}
const log = { taps: [], ev: [], hints: [], acts: [], start: Date.now() };
for (const t of arg("taps", "").split("|").filter(Boolean)) { log.taps.push(await tapText(t)); await sleep(1300); }
await p.eval(`(() => { const G = __FFG3D__; window.__O2EV__ = []; window.__O2H__ = [];
  const hk = () => { const m = G.match; if (!m || !m.combat || m.combat.__o2) return; const C = m.combat, em = C.emit.bind(C); C.emit = (t, d) => { const e = em(t, d); __O2EV__.push({ t: +C.time.toFixed(3), type: t, id: d && d.id, attacker: d && d.attacker, target: d && d.target, move: d && d.move, unp: d && d.unparryable, windupT: d && d.windupT, elapsed: d && d.elapsed }); return e; }; C.__o2 = 1; };
  window.__O2HK__ = hk; hk();
  const h = G.hud; if (h && !h.__o2) { const o = h.hint.bind(h); h.hint = (t, s) => { __O2H__.push({ t: G.match ? +G.match.combat.time.toFixed(2) : -1, hint: t }); return o(t, s); }; if (h.prompt) { const q = h.prompt.bind(h); h.prompt = (t, s) => { if (window.__O2LP__ !== t) { window.__O2LP__ = t; __O2H__.push({ t: G.match ? +G.match.combat.time.toFixed(2) : -1, prompt: t }); } return q(t, s); }; } h.__o2 = 1; }
  return 1; })()`);
const STATE = `(() => { const G = __FFG3D__, m = G.match; if (!m) return { st: 'none' }; __O2HK__(); const C = m.combat, p = m.player;
  const ev = __O2EV__.splice(0), hints = __O2H__.splice(0);
  const btn = {}; for (const k of ['attack', 'guard', 'roll']) { const e = document.querySelector('#cl-touch .clt-' + k); if (e && e.offsetParent !== null) { const q = e.getBoundingClientRect(); if (q.width) btn[k] = [q.x + q.width / 2, q.y + q.height / 2]; } }
  if (!p) return { st: m.state, ev, hints, btn };
  const foes = C.hostilesTo(p.team).filter((f) => f.alive); let f = null, bd = 1e9; for (const x of foes) { const d = Math.hypot(x.x - p.x, x.z - p.z); if (d < bd) { bd = d; f = x; } }
  return { st: m.state, t: +C.time.toFixed(3), yaw: G.combatCam ? G.combatCam.lookYaw : 0, inv: !!G.input.invertStrafe, btn,
    p: { x: p.x, z: p.z, hp: p.hp, st: p.stamina, can: p.canAttack ? p.canAttack() : true, alive: p.alive, dis: !!p.disarmed, gi: (C.groundItems || []).filter((g) => g.owner === p.id).map((g) => [g.x, g.z])[0] || null },
    f: f ? { id: f.id, x: f.x, z: f.z, ph: f.phase, beast: !!f.isBeast } : null, d: bd, ev, hints }; })()`;
// --- touch primitives (one finger at a time; the stick is lifted before a button is pressed) ---
let stickOn = false, btnOn = null;
const SX = 140, SY = 290;
async function stick(mx, mz) {
  if (btnOn) return;
  const x = SX + mx * 48, y = SY - mz * 48;
  if (!stickOn) { await p.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: SX, y: SY, id: 1 }] }); stickOn = true; }
  await p.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y, id: 1 }] });
}
async function lift() { if (stickOn || btnOn) await p.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); stickOn = false; btnOn = null; }
async function press(k, xy, ms) {
  await lift(); if (!xy) return false;
  await p.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: xy[0], y: xy[1], id: 2 }] }); btnOn = { k, until: Date.now() + ms };
  return true;
}
const S = { guardFrom: 0, guardUntil: 0, nextAtk: 0, rollAt: 0, rollDir: null };
let seed = Date.now() % 100000; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const t0 = Date.now(); let last = null, lastShot = 0, skipped = false;
while (Date.now() - t0 < secs * 1000) {
  const now = Date.now();
  let s; try { s = await p.eval(STATE); } catch (e) { log.err = String(e); break; }
  if (s.ev) log.ev.push(...s.ev); if (s.hints) log.hints.push(...s.hints);
  if (now - lastShot > 1500) { lastShot = now; await shot(); }
  if (process.argv.includes("--skiptap") && !skipped && s.st === "entry" && now - t0 > 1200) { skipped = true; log.skipTapAt = { wall: now - t0, st: s.st }; await fingerTap(620, 150); }
  if (s.st !== "fight") { if (last && last.st === "fight") break; if (skipped && !log.skipTapFightAt && s.st === "fight") log.skipTapFightAt = now - t0; last = s; await sleep(80); continue; }
  if (!log.fightAt) log.fightAt = now - t0;
  last = s;
  if (btnOn && now >= btnOn.until) await lift();
  if (!s.f || !s.p.alive) { await lift(); await sleep(40); continue; }
  const c = Math.cos(s.yaw), sn = Math.sin(s.yaw);
  const rel = (vx, vz) => ({ mx: -(c * vx - sn * vz) * (s.inv ? -1 : 1), mz: sn * vx + c * vz });
  const wx = (s.f.x - s.p.x) / (s.d || 1), wz = (s.f.z - s.p.z) / (s.d || 1);
  for (const e of s.ev) {
    if (e.type === "swing" && e.id === s.f.id && s.d < 4.5 && rnd() < 0.85) {
      const lands = Math.max(0, (e.windupT || 0.4) - (e.elapsed || 0) - (s.t - e.t)) * 1000;
      const rt = 300 + rnd() * 100;
      if (e.unp && s.p.st > 20) { S.rollAt = now + rt; S.rollDir = rel(-wx, -wz); log.acts.push({ t: s.t, a: "roll" }); }
      else { S.guardFrom = now + rt; S.guardUntil = now + Math.max(rt + 150, lands + 250); log.acts.push({ t: s.t, a: "guard" }); }
    }
  }
  if (S.rollAt && now >= S.rollAt) { S.rollAt = 0; await stick(S.rollDir.mx, S.rollDir.mz); await sleep(60); await press("roll", s.btn.roll, 90); await sleep(120); await lift(); S.nextAtk = now + 600; continue; }
  if (now >= S.guardFrom && now < S.guardUntil) { if (!btnOn || btnOn.k !== "guard") await press("guard", s.btn.guard, S.guardUntil - now); await sleep(25); continue; }
  if (btnOn) { await sleep(20); continue; }
  if (s.p.dis && s.p.gi) { const dx = s.p.gi[0] - s.p.x, dz = s.p.gi[1] - s.p.z, dl = Math.hypot(dx, dz) || 1; const r = rel(dx / dl, dz / dl); await stick(r.mx, r.mz); await sleep(30); continue; }
  const want = s.f.beast ? 1.5 : 1.25;
  if (s.d > want + 0.2) { const r = rel(wx, wz); await stick(r.mx, r.mz); }
  else if (stickOn) await lift();
  if (s.p.can && s.d < 2.2 && now >= S.nextAtk) { if (await press("attack", s.btn.attack, 70 + rnd() * 60)) { log.acts.push({ t: s.t, a: "cut" }); S.nextAtk = now + 350 + rnd() * 500; } }
  await sleep(25);
}
await lift();
await sleep(4500); await shot("z_result.jpg");
log.result = await p.eval(`(() => { const G = __FFG3D__, m = G.match; return { st: m ? m.state : 'none', verdict: m && m.verdict ? { won: !!m.verdict.playerWon } : null, t: m && m.combat ? +m.combat.time.toFixed(1) : null, php: m && m.player ? +m.player.hp.toFixed(1) : null, menu: (document.getElementById('menu') ? document.getElementById('menu').innerText : '').replace(/\\s+/g, ' ').slice(0, 300), errs: window.__OWNERR__ || null }; })()`);
fs.writeFileSync(path.join(out, "live.json"), JSON.stringify(log, null, 1));
await p.send("Emulation.clearDeviceMetricsOverride"); await p.send("Emulation.setTouchEmulationEnabled", { enabled: false });
const cnt = (ty, k, v) => log.ev.filter((e) => e.type === ty && (!k || e[k] === v)).length;
console.log(JSON.stringify({ taps: log.taps.map((t) => t.label || t.miss), fightAt: log.fightAt, skip: log.skipTapAt || null, result: log.result, hitsBy: cnt("hit", "attacker", "player"), hitsOn: cnt("hit", "target", "player"), blocks: cnt("block", "target", "player"), dodges: cnt("dodge", "id", "player"), uncovered: cnt("uncovered"), acts: log.acts.reduce((o, a) => (o[a.a] = (o[a.a] || 0) + 1, o), {}) }));
p.close(); process.exit(0);
