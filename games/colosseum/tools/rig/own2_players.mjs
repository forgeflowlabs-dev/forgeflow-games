// Critic-2 lane (2026-12-07): a more faithful ordinary player for the headless harness, written by
// the critic, not tuned to any bar. Differences from own_players.honest (critic 1):
//  - he keeps his guard up until the blow he saw has landed or ended (a person does not drop the
//    guard 0.6 s into a 1.15 s heavy), then lowers it 100-250 ms later;
//  - he sometimes TRIES a parry: when the fan shows the blow lands far enough ahead (> his reaction),
//    he taps guard aiming 60 ms before it lands, with +-70 ms (1 sd) human timing error; a parry seen
//    is answered with a cut (riposte) after his reaction;
//  - he kicks a man he has seen holding guard for ~0.8 s (a third of the time);
//  - violet (unparryable) blow: roll away (back for a sweep, else side) if he has breath;
//  - disarmed: walks to his blade on the sand 400 ms after the disarm (the game prompts it);
//  - mistakes: 15 % of wind-ups unnoticed, 8 % of cuts are a heavy, chains of 1-3, pauses.
// Reaction: perception 330 +- 30 ms (minus MOTOR_MS) + motor (personas.jitterPad, 120 +- 60 ms).
import { jitterPad, MOTOR_MS } from "./personas.mjs";
export function mulberry(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const MOVE = ["KeyW", "KeyA", "KeyS", "KeyD"];
function steer(pad, wx, wz, yaw, inv) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const mx = -(c * wx - s * wz) * (inv ? -1 : 1), mz = s * wx + c * wz;
  pad.hold("KeyD", mx > 0.38); pad.hold("KeyA", mx < -0.38); pad.hold("KeyW", mz > 0.38); pad.hold("KeyS", mz < -0.38);
}
const stop = (pad) => { for (const k of MOVE) pad.hold(k, false); };
function nearest(self, foes) { let f = null, bd = 1e9; for (const x of foes) { if (!x.alive) continue; const d = Math.hypot(x.x - self.x, x.z - self.z); if (d < bd) { bd = d; f = x; } } return f ? { f, d: bd } : null; }
function vec(self, f, off) { const a = Math.atan2(f.x - self.x, f.z - self.z) + off; return [Math.sin(a), Math.cos(a)]; }
function gauss(r) { let u = 0; for (let i = 0; i < 6; i++) u += r(); return (u - 3) / Math.sqrt(0.5); }

export function human(seed, opts = {}) {
  const rnd = mulberry(seed ^ 0x2c51ab);
  const notice = opts.notice ?? 0.85, parryTry = opts.parryTry ?? 0.35, kickTry = opts.kickTry ?? 0.33;
  const hist = [], evq = [];
  let jp = null, seen = -1e9;
  const S = { guardUntil: -1, guardFor: null, rollUntil: -1, nextAtk: 0, chain: 0, resting: false, plan: null, blkSince: null, kickNext: 0, riposteAt: null, handled: new Set() };
  const stats = { guards: 0, parryTries: 0, parries: 0, rolls: 0, kicks: 0, misses: 0, lights: 0, heavies: 0, ripostes: 0 };
  return {
    stats,
    observe(obs) {
      const n = nearest(obs.self, obs.foes);
      if (n) hist.push({ at: obs.now, id: n.f.id, x: n.f.x, z: n.f.z, phase: n.f.phase, seq: n.f.swingSeq || 0, alive: n.f.alive, blk: !!n.f.blocking, reach: n.f.weapon ? n.f.weapon.reach : 1.3 });
      for (const e of obs.events || []) evq.push({ at: obs.now, e });
      while (hist.length > 2 && hist[1].at < obs.now - 3000) hist.shift();
      if (jp) jp.flush(obs.now);
    },
    decide(obs, realPad) {
      if (!jp) jp = jitterPad(realPad, seed);
      jp.begin(obs.now);
      const pad = jp, p = obs.self;
      const delay = 330 + (rnd() - 0.5) * 60 - MOTOR_MS;
      const t = Math.max(seen, obs.now - delay); seen = t;
      let pf = null; for (let i = hist.length - 1; i >= 0; i--) if (hist[i].at <= t) { pf = hist[i]; break; }
      while (evq.length && evq[0].at <= t) {
        const { at, e } = evq.shift();
        if (e.type === "swing" && e.id !== p.id && pf && e.id === pf.id) {
          const land = at + ((e.windupT || 0.4) - (e.elapsed || 0)) * 1000;
          const key = e.id + ":" + (e.seq ?? at);
          if (S.handled.has(key)) continue; S.handled.add(key);
          if (rnd() >= notice) { stats.misses++; continue; }
          if (e.unparryable && p.stamina > 20) {
            stats.rolls++; pad.hold("ShiftLeft", false);
            const [wx, wz] = vec(p, pf, e.move === "sweep" || rnd() < 0.4 ? Math.PI : (rnd() < 0.5 ? Math.PI / 2 : -Math.PI / 2));
            steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe); pad.tap("Space", 80 + rnd() * 60);
            S.rollUntil = obs.now + 750; continue;
          }
          const aim = land - 60 + gauss(rnd) * 70 - MOTOR_MS;  // when the decision must be made
          if (!e.unparryable && rnd() < parryTry && aim > obs.now + 20) { stats.parryTries++; S.plan = { at: aim, id: e.id }; }
          else { stats.guards++; S.guardFor = e.id; S.guardUntil = obs.now + 2200; S.guardLand = land; }
        }
        if (e.type === "swing_hold" && S.plan && e.id === S.plan.id) S.plan.at += (e.extra || 0) * 1000;
        if (e.type === "parry" && e.target === p.id) { stats.parries++; S.riposteAt = obs.now + 40 * rnd(); }
        if (e.type === "refused" && e.id === p.id && rnd() < 0.5) S.resting = true;
      }
      if (S.resting && p.stamina >= p.maxStamina * 0.55) S.resting = false;
      if (!pf || !pf.alive) { stop(pad); pad.hold("ShiftLeft", false); return; }
      if (obs.now < S.rollUntil) return;
      // the riposte after a parry he saw
      if (S.riposteAt != null && obs.now >= S.riposteAt) { S.riposteAt = null; pad.hold("ShiftLeft", false); pad.tap("KeyJ", 90); stats.ripostes++; S.nextAtk = obs.now + 350; return; }
      // a planned parry tap
      if (S.plan && obs.now >= S.plan.at) { S.plan = null; stop(pad); pad.tap("ShiftLeft", 110 + rnd() * 40); S.nextAtk = Math.max(S.nextAtk, obs.now + 300); return; }
      if (S.plan) { stop(pad); return; }  // waiting to time it: he stands and watches
      // holding a guard against the blow he saw: until it has landed / ended (as seen), + 100-250 ms
      if (obs.now < S.guardUntil) {
        const over = t > S.guardLand + 80 && pf.phase !== "windup" && pf.phase !== "active";
        if (over) S.guardUntil = Math.min(S.guardUntil, obs.now + 100 + rnd() * 150);
        pad.hold("ShiftLeft", true); stop(pad); return;
      }
      pad.hold("ShiftLeft", false);
      // disarmed: he reads "your blade is on the sand" and walks to it (after his reaction)
      if (p.disarmed) {
        if (S.disarmSeen == null) S.disarmSeen = obs.now;
        const gi = (obs.ground || []).find((g) => g.owner === p.id);
        if (gi && obs.now - S.disarmSeen > 400) { const dx = gi.x - p.x, dz = gi.z - p.z, dl = Math.hypot(dx, dz) || 1; steer(pad, dx / dl, dz / dl, obs.lookYaw, obs.invertStrafe); stats.pickups = (stats.pickups || 0) + (S.pickWalk ? 0 : 1); S.pickWalk = true; return; }
      } else { S.disarmSeen = null; S.pickWalk = false; }
      const pd = Math.hypot(pf.x - p.x, pf.z - p.z);
      const reach = p.weapon ? p.weapon.reach : 1.3;
      if (S.resting) {
        if (pd < pf.reach + 1.2) { const [wx, wz] = vec(p, pf, Math.PI); steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe); } else stop(pad);
        return;
      }
      if (pd > reach * 0.95 + 0.3) { const [wx, wz] = vec(p, pf, 0); steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe); } else stop(pad);
      // a man seen behind his guard for 0.8 s: kick it open (sometimes), then cut
      if (pf.blk) { if (S.blkSince == null) S.blkSince = t; } else S.blkSince = null;
      if (S.blkSince != null && t - S.blkSince > 800 && obs.now >= S.kickNext && pd < 1.9 && p.canAttack()) {
        S.kickNext = obs.now + 2500;
        if (rnd() < kickTry) { pad.tap("KeyE", 80); stats.kicks++; S.nextAtk = obs.now + 380; return; }
      }
      if (p.canAttack() && pd < reach + 0.5 && obs.now >= S.nextAtk) {
        if (rnd() < 0.08) { pad.tap("KeyK", 90); stats.heavies++; } else { pad.tap("KeyJ", 70 + rnd() * 110); stats.lights++; }
        S.chain++;
        if (S.chain < 1 + Math.floor(rnd() * 3)) S.nextAtk = obs.now + 260 + rnd() * 200;
        else { S.chain = 0; S.nextAtk = obs.now + 450 + rnd() * 600; }
      }
    },
  };
}
export const humanNoParry = (seed) => human(seed, { parryTry: 0 });
export const PLAYERS2 = { human, humanNoParry };
