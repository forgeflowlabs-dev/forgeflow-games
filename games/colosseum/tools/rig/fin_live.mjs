// Finish lane copy (port 9334) of the critic own_live.mjs. A human-like player in the REAL game: node own_live.mjs --port=9335 --mode=honest
//   [--seconds=200] [--out=file.json] [--seed=1]
// Reads the game ~30 times a second over CDP and presses REAL keys with CDP Input.dispatchKeyEvent
// (the same path a keyboard takes). Reaction: what is seen is acted on 300-400 ms later (+ the poll);
// 15 % of his blows go unnoticed; cut cadence jittered; 8 % of cuts become a heavy by mistake.
// Modes: tutorial (follows the on-screen prompt), honest, mash, holdguard, standtap, rollaway, walkclick, idle
// Stops when the bout leaves 'fight' (or --seconds). Logs events, prompts, hints, result text.
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9334), mode = arg("mode", "honest"), secs = +arg("seconds", 200);
let seed = +arg("seed", 1);
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const p = await page(port);
const VK = { KeyW: 87, KeyA: 65, KeyS: 83, KeyD: 68, KeyJ: 74, KeyK: 75, KeyE: 69, ShiftLeft: 16, Space: 32 };
const held = new Set();
async function kd(c) { if (held.has(c)) return; held.add(c); await p.send("Input.dispatchKeyEvent", { type: c === "ShiftLeft" ? "rawKeyDown" : "keyDown", code: c, key: c === "Space" ? " " : c === "ShiftLeft" ? "Shift" : c.slice(3).toLowerCase(), windowsVirtualKeyCode: VK[c] }); }
async function ku(c) { if (!held.has(c)) return; held.delete(c); await p.send("Input.dispatchKeyEvent", { type: "keyUp", code: c, key: c === "Space" ? " " : c === "ShiftLeft" ? "Shift" : c.slice(3).toLowerCase(), windowsVirtualKeyCode: VK[c] }); }
const timers = [];
const later = (ms, fn) => timers.push({ at: Date.now() + ms, fn });
async function tap(c, ms) { await kd(c); later(ms, () => ku(c)); }
async function setMove(k) { for (const [n, on] of Object.entries(k)) await (on ? kd("Key" + n) : ku("Key" + n)); }
const NONE = { W: false, A: false, S: false, D: false };
await p.eval(`(() => { const G = __FFG3D__; window.__OWNEV__ = []; window.__OWNHINT__ = [];
  const hk = () => { const m = G.match; if (!m || !m.combat || m.combat.__own) return; const C = m.combat, em = C.emit.bind(C); C.emit = (t, d) => { const e = em(t, d); __OWNEV__.push({ t: +C.time.toFixed(3), type: t, id: d && d.id, attacker: d && d.attacker, target: d && d.target, move: d && d.move, unp: d && d.unparryable, kind: d && d.kind, why: d && d.why, dmg: d && d.damage != null ? +(+d.damage).toFixed(1) : undefined, step: d && d.step, windupT: d && d.windupT }); return e; }; C.__own = 1; };
  window.__OWNHK__ = hk; hk();
  const h = G.hud; if (h && !h.__ownw) { const o = h.hint.bind(h); h.hint = (t, s) => { __OWNHINT__.push({ t: G.match ? +G.match.combat.time.toFixed(2) : -1, text: t }); return o(t, s); }; if (h.prompt) { const q = h.prompt.bind(h); h.prompt = (t, s) => { if (window.__OWNLASTP__ !== t) { window.__OWNLASTP__ = t; __OWNHINT__.push({ t: G.match ? +G.match.combat.time.toFixed(2) : -1, prompt: t }); } return q(t, s); }; } h.__ownw = 1; }
  return 1; })()`);
const STATE = `(() => { const G = __FFG3D__, m = G.match; if (!m) return { st: 'none' }; __OWNHK__(); const C = m.combat, p = m.player;
  const ev = __OWNEV__.splice(0); const hints = __OWNHINT__.splice(0);
  if (!p) return { st: m.state, ev, hints };
  const foes = C.hostilesTo(p.team).filter((f) => f.alive); let f = null, bd = 1e9; for (const x of foes) { const d = Math.hypot(x.x - p.x, x.z - p.z); if (d < bd) { bd = d; f = x; } }
  return { st: m.state, t: +C.time.toFixed(3), yaw: G.combatCam ? G.combatCam.lookYaw : 0, inv: !!G.input.invertStrafe,
    p: { x: p.x, z: p.z, hp: p.hp, mhp: p.maxHp, st: p.stamina, mst: p.maxStamina, ph: p.phase, can: p.canAttack ? p.canAttack() : true, alive: p.alive },
    f: f ? { id: f.id, x: f.x, z: f.z, ph: f.phase, seq: f.swingSeq || 0, blk: !!f.blocking, hp: f.hp, mhp: f.maxHp, beast: !!f.isBeast, reach: f.weapon ? f.weapon.reach : 1.3 } : null, d: bd, nf: foes.length, ev, hints,
    prompt: window.__OWNLASTP__ || '' }; })()`;
const log = { mode, seed: +arg("seed", 1), ev: [], hints: [], acts: [], start: Date.now() };
const S = { latched: -1, guardUntil: 0, rollUntil: 0, nextAtk: 0, chain: 0, lastUnp: null, react: [] };
const t0 = Date.now();
let last = null;
while (Date.now() - t0 < secs * 1000) {
  const now = Date.now();
  for (let i = timers.length - 1; i >= 0; i--) if (timers[i].at <= now) { const t = timers.splice(i, 1)[0]; await t.fn(); }
  let s; try { s = await p.eval(STATE); } catch (e) { log.err = String(e); break; }
  if (s.ev) log.ev.push(...s.ev);
  if (s.t != null) (log.sync = log.sync || []).push([Date.now() / 1000, s.t]);
  if (s.hints) log.hints.push(...s.hints);
  if (s.st !== "fight") { if (last && last.st === "fight") break; await sleep(100); last = s; continue; }
  last = s;
  if (!s.f || !s.p.alive) { await setMove(NONE); await ku("ShiftLeft"); await sleep(33); continue; }
  const c = Math.cos(s.yaw), sn = Math.sin(s.yaw);
  const keysFor = (vx, vz) => { const mx = -(c * vx - sn * vz) * (s.inv ? -1 : 1), mz = sn * vx + c * vz; return { D: mx > 0.38, A: mx < -0.38, W: mz > 0.38, S: mz < -0.38 }; };
  const wx = (s.f.x - s.p.x) / (s.d || 1), wz = (s.f.z - s.p.z) / (s.d || 1);
  for (const e of s.ev) if (e.type === "swing" && e.id === s.f.id) S.lastUnp = { u: !!e.unp, move: e.move, seenAt: now };
  // perception: a new wind-up seen now is acted on after the reaction delay
  const M = mode === "tutorial" ? (/SHIFT|GUARD/.test(s.prompt) ? "guardy" : /SPACE|ROLL/.test(s.prompt) ? "rolly" : /^E /.test(s.prompt) ? "kicky" : /HOLD CLICK|\(or K\)/.test(s.prompt) ? "heavy" : "honest") : mode;
  if (["honest", "guardy", "rolly", "kicky", "heavy"].includes(M)) {
    if (s.f.ph === "windup" && s.f.seq !== S.latched && now >= S.rollUntil) {
      S.latched = s.f.seq;
      const notice = M === "honest" ? 0.85 : 1;
      if (rnd() < notice && s.d < 4.5) {
        const rt = 300 + rnd() * 100 - 33;
        const unp = S.lastUnp && S.lastUnp.u;
        if ((unp && s.p.st > 20) || M === "rolly") {
          later(rt, async () => { const side = (S.lastUnp && S.lastUnp.move === "sweep") ? 0 : (rnd() < 0.5 ? 1 : -1); const k = side ? keysFor(-wz * side, wx * side) : keysFor(-wx, -wz); await ku("ShiftLeft"); await setMove(k); await tap("Space", 90); S.rollUntil = Date.now() + 700; log.acts.push({ t: s.t, a: "roll", side, unp }); });
          S.rollUntil = now + rt + 750;
        } else if (M !== "kicky") {
          later(rt, () => { S.guardUntil = Date.now() + (M === "guardy" ? 500 + rnd() * 200 : 550 + rnd() * 300); log.acts.push({ t: s.t, a: "guard" }); });
        }
      } else log.acts.push({ t: s.t, a: "missed" });
    }
    if (now < S.rollUntil) { await sleep(25); continue; }
    if (now < S.guardUntil) { await setMove(NONE); await kd("ShiftLeft"); await sleep(25); continue; }
    await ku("ShiftLeft");
    const want = (s.f.beast ? 1.6 : 1.25) + (M === "guardy" ? 0.4 : 0);
    if (s.d > want + 0.2) await setMove(keysFor(wx, wz)); else if (s.d < want - 0.5) await setMove(keysFor(-wx, -wz)); else await setMove(NONE);
    if (s.p.can && s.d < 2.2 && now >= S.nextAtk && M !== "guardy" && M !== "rolly") {
      if (M === "kicky" && s.f.blk) { await tap("KeyE", 80); log.acts.push({ t: s.t, a: "kick" }); S.nextAtk = now + 400; S.kickAt = now; }
      else if (M === "heavy" || rnd() < 0.08) { await tap("KeyK", 100); log.acts.push({ t: s.t, a: "heavy" }); S.nextAtk = now + 900; }
      else { await tap("KeyJ", 70 + rnd() * 110); log.acts.push({ t: s.t, a: "cut" }); S.chain++;
        if (S.chain < 1 + Math.floor(rnd() * 3)) S.nextAtk = now + 260 + rnd() * 200; else { S.chain = 0; S.nextAtk = now + 450 + rnd() * 600; } }
    }
  } else if (mode === "mash") { await setMove(keysFor(wx, wz)); if (now >= S.nextAtk) { await tap("KeyJ", 50); S.nextAtk = now + 110 + rnd() * 50; } }
  else if (mode === "walkclick") { await setMove(s.d > 1.0 ? keysFor(wx, wz) : NONE); if (now >= S.nextAtk && s.d < 2.2) { await tap("KeyJ", 80); S.nextAtk = now + 220 + rnd() * 80; } }
  else if (mode === "holdguard") { await kd("ShiftLeft"); await setMove(s.d > 1.3 ? keysFor(wx, wz) : NONE); }
  else if (mode === "standtap") { await setMove(NONE); if (now >= S.nextAtk) { await tap("ShiftLeft", 90); S.nextAtk = now + 350 + rnd() * 300; } }
  else if (mode === "rollaway") { const a = Math.atan2(-wx, -wz) + (rnd() - 0.5) * 1.6; await setMove(keysFor(Math.sin(a), Math.cos(a))); if (now >= S.nextAtk) { await tap("Space", 80); S.nextAtk = now + 250 + rnd() * 200; } }
  else if (mode === "idle") { await setMove(NONE); }
  await sleep(25);
}
for (const c of [...held]) await ku(c);
await sleep(4500);
log.result = await p.eval(`(() => { const G = __FFG3D__, m = G.match; return { st: m ? m.state : 'none', verdict: m && m.verdict ? { won: !!m.verdict.playerWon } : null, t: m ? +m.combat.time.toFixed(1) : null, php: m && m.player ? +m.player.hp.toFixed(1) : null, menu: (document.getElementById('menu') ? document.getElementById('menu').innerText : '').replace(/\\s+/g, ' ').slice(0, 900), hud: (document.getElementById('hud').innerText || '').replace(/\\s+/g, ' ').slice(0, 400), errs: window.__OWNERR__ || null }; })()`);
const out = path.join(HERE, "shots", "finish", "live", arg("out", `${mode}_${Date.now()}.json`));
fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(log, null, 1));
const cnt = (ty, k, v) => log.ev.filter((e) => e.type === ty && (!k || e[k] === v)).length;
console.log(JSON.stringify({ out: path.basename(out), wall_s: (Date.now() - log.start) / 1000, fight_t: last && last.t, result: { ...log.result, menu: log.result.menu.slice(0, 500) },
  hitsByPlayer: cnt("hit", "attacker", "player"), hitsOnPlayer: cnt("hit", "target", "player"), parriesByPlayer: cnt("parry", "target", "player"), blocksByPlayer: cnt("block", "target", "player"), dodges: cnt("dodge", "id", "player"),
  acts: log.acts.reduce((o, a) => (o[a.a] = (o[a.a] || 0) + 1, o), {}), hints: log.hints.slice(0, 30) }, null, 1));
p.close(); process.exit(0);
