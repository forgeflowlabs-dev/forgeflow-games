// Critic-2 lane (2026-12-07). The own2_players "human" in the REAL game, by real keys (CDP Input):
// node own2_live.mjs --port=9335 [--mode=human|nop|mash|walkclick|holdguard|standtap|rollaway] [--seconds=200] [--out=x.json] [--seed=1]
// Reads the game ~30 times a second; acts on what it sees 300-400 ms later. Guard held until the seen
// blow has landed/ended; 35 % of blows he tries a timed parry tap (aim 60 ms before it lands, +-70 ms);
// a parry seen is answered with a cut; kicks a man seen behind his guard 0.8 s (a third of the time);
// rolls from a violet blow. All delays are in GAME time: when the page runs slower than the wall
// (a loaded machine), every delay is divided by the measured game-time rate. Logs events, prompts/hints, the player-foe distance, the result card text.
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9335), mode = arg("mode", "human"), secs = +arg("seconds", 200);
let seed = +arg("seed", 1);
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const gauss = () => { let u = 0; for (let i = 0; i < 6; i++) u += rnd(); return (u - 3) / Math.sqrt(0.5); };
const p = await page(port);
const VK = { KeyW: 87, KeyA: 65, KeyS: 83, KeyD: 68, KeyJ: 74, KeyK: 75, KeyE: 69, ShiftLeft: 16, Space: 32 };
const held = new Set();
const keyOf = (c) => c === "Space" ? " " : c === "ShiftLeft" ? "Shift" : c.slice(3).toLowerCase();
async function kd(c) { if (held.has(c)) return; held.add(c); await p.send("Input.dispatchKeyEvent", { type: c === "ShiftLeft" ? "rawKeyDown" : "keyDown", code: c, key: keyOf(c), windowsVirtualKeyCode: VK[c] }); }
async function ku(c) { if (!held.has(c)) return; held.delete(c); await p.send("Input.dispatchKeyEvent", { type: "keyUp", code: c, key: keyOf(c), windowsVirtualKeyCode: VK[c] }); }
const timers = [];
let RATE = 1; const rateHist = [];
const later = (ms, fn) => timers.push({ at: Date.now() + ms / RATE, fn });
async function tap(c, ms) { await kd(c); later(ms, () => ku(c)); }
async function setMove(k) { for (const [n, on] of Object.entries(k)) await (on ? kd("Key" + n) : ku("Key" + n)); }
const NONE = { W: false, A: false, S: false, D: false };
await p.eval(`(() => { const G = __FFG3D__; window.__O2EV__ = []; window.__O2H__ = [];
  const hk = () => { const m = G.match; if (!m || !m.combat || m.combat.__o2) return; const C = m.combat, em = C.emit.bind(C); C.emit = (t, d) => { const e = em(t, d); __O2EV__.push({ t: +C.time.toFixed(3), type: t, id: d && d.id, attacker: d && d.attacker, target: d && d.target, move: d && d.move, unp: d && d.unparryable, kind: d && d.kind, why: d && d.why, dmg: d && d.damage != null ? +(+d.damage).toFixed(1) : undefined, windupT: d && d.windupT, elapsed: d && d.elapsed, extra: d && d.extra }); return e; }; C.__o2 = 1; };
  window.__O2HK__ = hk; hk();
  const h = G.hud; if (h && !h.__o2) { const o = h.hint.bind(h); h.hint = (t, s) => { __O2H__.push({ t: G.match ? +G.match.combat.time.toFixed(2) : -1, hint: t }); return o(t, s); }; if (h.prompt) { const q = h.prompt.bind(h); h.prompt = (t, s) => { if (window.__O2LP__ !== t) { window.__O2LP__ = t; __O2H__.push({ t: G.match ? +G.match.combat.time.toFixed(2) : -1, prompt: t }); } return q(t, s); }; } h.__o2 = 1; }
  return 1; })()`);
const STATE = `(() => { const G = __FFG3D__, m = G.match; if (!m) return { st: 'none' }; __O2HK__(); const C = m.combat, p = m.player;
  const ev = __O2EV__.splice(0); const hints = __O2H__.splice(0);
  if (!p) return { st: m.state, ev, hints };
  const foes = C.hostilesTo(p.team).filter((f) => f.alive); let f = null, bd = 1e9; for (const x of foes) { const d = Math.hypot(x.x - p.x, x.z - p.z); if (d < bd) { bd = d; f = x; } }
  return { st: m.state, t: +C.time.toFixed(3), yaw: G.combatCam ? G.combatCam.lookYaw : 0, inv: !!G.input.invertStrafe,
    p: { dis: !!p.disarmed, gi: (C.groundItems || []).filter((g) => g.owner === p.id).map((g) => [g.x, g.z])[0] || null, x: p.x, z: p.z, hp: p.hp, mhp: p.maxHp, st: p.stamina, mst: p.maxStamina, ph: p.phase, can: p.canAttack ? p.canAttack() : true, alive: p.alive },
    f: f ? { id: f.id, x: f.x, z: f.z, ph: f.phase, blk: !!f.blocking, hp: f.hp, mhp: f.maxHp, beast: !!f.isBeast, reach: f.weapon ? f.weapon.reach : 1.3 } : null, d: bd, nf: foes.length, ev, hints }; })()`;
const log = { mode, seed: +arg("seed", 1), ev: [], hints: [], acts: [], dist: [], start: Date.now() };
const S = { guardUntil: 0, guardLandW: 0, rollUntil: 0, nextAtk: 0, chain: 0, planAt: null, blkSince: null, kickNext: 0, resting: false };
const t0 = Date.now();
let last = null;
while (Date.now() - t0 < secs * 1000) {
  const now = Date.now();
  for (let i = timers.length - 1; i >= 0; i--) if (timers[i].at <= now) { const t = timers.splice(i, 1)[0]; await t.fn(); }
  let s; try { s = await p.eval(STATE); } catch (e) { log.err = String(e); break; }
  if (s.ev) log.ev.push(...s.ev);
  if (s.t != null) { rateHist.push([now, s.t]); while (rateHist.length > 2 && rateHist[0][0] < now - 1500) rateHist.shift(); if (rateHist.length > 5) { const a = rateHist[0], b = rateHist[rateHist.length - 1]; if (b[0] - a[0] > 400) RATE = Math.min(1.2, Math.max(0.2, (b[1] - a[1]) * 1000 / (b[0] - a[0]))); } (log.rate = log.rate || []).push(+RATE.toFixed(2)); }
  if (s.hints) log.hints.push(...s.hints);
  if (s.st !== "fight") { if (last && last.st === "fight") break; await sleep(100); last = s; continue; }
  last = s;
  if (s.f) log.dist.push([s.t, +s.d.toFixed(3), s.p.ph, s.f.ph]);
  if (!s.f || !s.p.alive) { await setMove(NONE); await ku("ShiftLeft"); await sleep(33); continue; }
  const c = Math.cos(s.yaw), sn = Math.sin(s.yaw);
  const keysFor = (vx, vz) => { const mx = -(c * vx - sn * vz) * (s.inv ? -1 : 1), mz = sn * vx + c * vz; return { D: mx > 0.38, A: mx < -0.38, W: mz > 0.38, S: mz < -0.38 }; };
  const wx = (s.f.x - s.p.x) / (s.d || 1), wz = (s.f.z - s.p.z) / (s.d || 1);
  if (mode === "human" || mode === "nop") {
    const parryTry = mode === "nop" ? 0 : 0.35;
    for (const e of s.ev) {
      if (e.type === "swing" && e.id === s.f.id && s.d < 4.5) {
        const landW = now + Math.max(0, (e.windupT || 0.4) - (e.elapsed || 0) - (s.t - e.t)) * 1000 / RATE;
        if (rnd() >= 0.85) { log.acts.push({ t: s.t, a: "missed" }); continue; }
        const rt = 300 + rnd() * 100;
        if (e.unp && s.p.st > 20) {
          const side = e.move === "sweep" || rnd() < 0.4 ? 0 : (rnd() < 0.5 ? 1 : -1);
          later(rt, async () => { const k = side ? keysFor(-wz * side, wx * side) : keysFor(-wx, -wz); await ku("ShiftLeft"); await setMove(k); await tap("Space", 90); S.rollUntil = Date.now() + 700 / RATE; log.acts.push({ t: s.t, a: "roll", side }); });
          S.rollUntil = now + (rt + 750) / RATE; continue;
        }
        const aim = landW + (-60 + gauss() * 70) / RATE - 25;
        if (rnd() < parryTry && aim > now + rt / RATE) { S.planAt = aim; log.acts.push({ t: s.t, a: "parryTry", lead: Math.round(landW - now) }); }
        else later(rt, () => { S.guardUntil = Date.now() + 2200 / RATE; S.guardLandW = landW; log.acts.push({ t: s.t, a: "guard" }); });
      }
      if (e.type === "swing_hold" && e.id === s.f.id && S.planAt) S.planAt += (e.extra || 0) * 1000 / RATE;
      if (e.type === "parry" && e.target === "player") later(260 + rnd() * 100, async () => { await ku("ShiftLeft"); await tap("KeyJ", 90); log.acts.push({ t: s.t, a: "riposte" }); S.nextAtk = Date.now() + 350 / RATE; });
      if (e.type === "refused" && e.id === "player" && rnd() < 0.5) S.resting = true;
    }
    if (S.resting && s.p.st >= s.p.mst * 0.55) S.resting = false;
    if (now < S.rollUntil) { await sleep(20); continue; }
    if (S.planAt != null) { await setMove(NONE); if (now >= S.planAt) { S.planAt = null; await tap("ShiftLeft", 110 + rnd() * 40); S.nextAtk = Math.max(S.nextAtk, now + 300 / RATE); } await sleep(10); continue; }
    if (now < S.guardUntil) {
      if (now > S.guardLandW + (80 + 300) / RATE && s.f.ph !== "windup" && s.f.ph !== "active") S.guardUntil = Math.min(S.guardUntil, now + (100 + rnd() * 150) / RATE);
      await setMove(NONE); await kd("ShiftLeft"); await sleep(20); continue;
    }
    await ku("ShiftLeft");
    if (s.p.dis && s.p.gi) { if (S.disAt == null) S.disAt = now; if ((now - S.disAt) * RATE > 400) { const dx = s.p.gi[0] - s.p.x, dz = s.p.gi[1] - s.p.z, dl = Math.hypot(dx, dz) || 1; await setMove(keysFor(dx / dl, dz / dl)); if (!S.picking) log.acts.push({ t: s.t, a: "pickup" }); S.picking = true; await sleep(25); continue; } } else { S.disAt = null; S.picking = false; }
    if (S.resting) { if (s.d < s.f.reach + 1.2) await setMove(keysFor(-wx, -wz)); else await setMove(NONE); await sleep(25); continue; }
    const want = s.f.beast ? 1.5 : 1.25;
    if (s.d > want + 0.2) await setMove(keysFor(wx, wz)); else await setMove(NONE);
    if (s.f.blk) { if (S.blkSince == null) S.blkSince = now; } else S.blkSince = null;
    if (S.blkSince != null && (now - S.blkSince) * RATE > 800 + 350 && now >= S.kickNext && s.d < 1.9 && s.p.can) {
      S.kickNext = now + 2500 / RATE;
      if (rnd() < 0.33) { await tap("KeyE", 80); log.acts.push({ t: s.t, a: "kick" }); S.nextAtk = now + 380 / RATE; await sleep(25); continue; }
    }
    if (s.p.can && s.d < 2.2 && now >= S.nextAtk) {
      if (rnd() < 0.08) { await tap("KeyK", 100); log.acts.push({ t: s.t, a: "heavy" }); S.nextAtk = now + 900 / RATE; }
      else { await tap("KeyJ", 70 + rnd() * 110); log.acts.push({ t: s.t, a: "cut" }); S.chain++;
        if (S.chain < 1 + Math.floor(rnd() * 3)) S.nextAtk = now + (260 + rnd() * 200) / RATE; else { S.chain = 0; S.nextAtk = now + (450 + rnd() * 600) / RATE; } }
    }
  } else if (mode === "mash") { await setMove(keysFor(wx, wz)); if (now >= S.nextAtk) { await tap("KeyJ", 50); S.nextAtk = now + (110 + rnd() * 50) / RATE; } }
  else if (mode === "walkclick") { await setMove(s.d > 1.0 ? keysFor(wx, wz) : NONE); if (now >= S.nextAtk && s.d < 2.2) { await tap("KeyJ", 80); S.nextAtk = now + (220 + rnd() * 80) / RATE; } }
  else if (mode === "holdguard") { await kd("ShiftLeft"); await setMove(s.d > 1.3 ? keysFor(wx, wz) : NONE); }
  else if (mode === "standtap") { await setMove(NONE); if (now >= S.nextAtk) { await tap("ShiftLeft", 90); S.nextAtk = now + (350 + rnd() * 300) / RATE; } }
  else if (mode === "rollaway") { const a = Math.atan2(-wx, -wz) + (rnd() - 0.5) * 1.6; await setMove(keysFor(Math.sin(a), Math.cos(a))); if (now >= S.nextAtk) { await tap("Space", 80); S.nextAtk = now + (250 + rnd() * 200) / RATE; } }
  await sleep(25);
}
for (const c of [...held]) await ku(c);
await sleep(4500);
log.result = await p.eval(`(() => { const G = __FFG3D__, m = G.match; return { st: m ? m.state : 'none', verdict: m && m.verdict ? { won: !!m.verdict.playerWon } : null, t: m ? +m.combat.time.toFixed(1) : null, php: m && m.player ? +m.player.hp.toFixed(1) : null, menu: (document.getElementById('menu') ? document.getElementById('menu').innerText : '').replace(/\\s+/g, ' ').slice(0, 900), hud: (document.getElementById('hud').innerText || '').replace(/\\s+/g, ' ').slice(0, 400), errs: window.__OWNERR__ || null }; })()`);
const out = path.join(HERE, "shots", "own2", "live", arg("out", `${mode}_${Date.now()}.json`));
fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(log, null, 1));
const cnt = (ty, k, v) => log.ev.filter((e) => e.type === ty && (!k || e[k] === v)).length;
const ds = log.dist.map((x) => x[1]).filter((x) => x < 3).sort((a, b) => a - b);
console.log(JSON.stringify({ out: path.basename(out), wall_s: (Date.now() - log.start) / 1000, fight_t: last && last.t, result: { ...log.result, menu: log.result.menu.slice(0, 400) },
  hitsByPlayer: cnt("hit", "attacker", "player"), hitsOnPlayer: cnt("hit", "target", "player"), parriesByPlayer: cnt("parry", "target", "player"), parriedPlayer: cnt("parry", "attacker", "player"), blocksByPlayer: cnt("block", "target", "player"), dodges: cnt("dodge", "id", "player"), kicksLanded: cnt("kicked", "attacker", "player"),
  closeDist: ds.length ? { p05: ds[Math.floor(ds.length * 0.05)], p50: ds[Math.floor(ds.length * 0.5)], min: ds[0] } : null,
  acts: log.acts.reduce((o, a) => (o[a.a] = (o[a.a] || 0) + 1, o), {}), hints: log.hints.slice(0, 14) }, null, 1));
p.close(); process.exit(0);
