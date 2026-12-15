// Critic lane (2026-12-07): human-like players for the headless harness, written by the critic,
// not tuned to any bar. Each presses KEYS through the harness pad (real input.js), with a perception
// delay (reaction 300-400 ms total incl. motor jitter) and seeded mistakes.
//   honest     walk in, cut (1-3 lights, sometimes a heavy by mistake), guard when he swings (85 % of
//              the time noticed), roll (Space + back / side) when the blow is violet (unparryable),
//              back off when out of breath (a refused blow seen half the time)
//   mash       walk in, J as fast as a finger taps (~8/s), never defends
//   holdguard  walks to 1.3 m holding guard all the time, never attacks
//   standtap   stands still, taps guard every 0.35-0.65 s, never attacks
//   rollaway   rolls away from him (back / side) whenever it can, forever
//   walkclick  walk at him and click ~4/s, no guard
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

export function honest(seed, opts = {}) {
  const rnd = mulberry(seed ^ 0x51ab2c);
  const notice = opts.notice ?? 0.85;
  const hist = []; // foe snapshots {at, ...}
  const evq = [];  // {at, e}
  let jp = null, seen = -1e9;
  const S = { latched: -1, guardUntil: -1, rollUntil: -1, nextAtk: 0, chain: 0, resting: false, unparry: new Map() };
  const stats = { guards: 0, rolls: 0, misses: 0, lights: 0, heavies: 0 };
  return {
    stats,
    observe(obs) {
      const n = nearest(obs.self, obs.foes);
      if (n) hist.push({ at: obs.now, id: n.f.id, x: n.f.x, z: n.f.z, phase: n.f.phase, seq: n.f.swingSeq || 0, alive: n.f.alive, reach: n.f.weapon ? n.f.weapon.reach : 1.3 });
      for (const e of obs.events || []) evq.push({ at: obs.now, e });
      while (hist.length > 2 && hist[1].at < obs.now - 2000) hist.shift();
      if (jp) jp.flush(obs.now);
    },
    decide(obs, realPad) {
      if (!jp) jp = jitterPad(realPad, seed);
      jp.begin(obs.now);
      const pad = jp, p = obs.self;
      const delay = 330 + (rnd() - 0.5) * 60 - MOTOR_MS;   // perception part; motor adds 120 +- 60
      const t = Math.max(seen, obs.now - delay); seen = t;
      let pf = null; for (let i = hist.length - 1; i >= 0; i--) if (hist[i].at <= t) { pf = hist[i]; break; }
      while (evq.length && evq[0].at <= t) {
        const e = evq.shift().e;
        if (e.type === "swing" && e.id !== p.id) S.unparry.set(e.id + ":" + (e.seq ?? ""), !!e.unparryable), S.lastUnp = { id: e.id, u: !!e.unparryable, move: e.move };
        if (e.type === "refused" && e.id === p.id && rnd() < 0.5) S.resting = true;
      }
      if (S.resting && p.stamina >= p.maxStamina * 0.55) S.resting = false;
      if (!pf || !pf.alive) { stop(pad); pad.hold("ShiftLeft", false); return; }
      const live = nearest(p, obs.foes); if (!live) { stop(pad); return; }
      const pd = Math.hypot(pf.x - p.x, pf.z - p.z);
      if (obs.now < S.rollUntil) return;
      if (pf.phase === "windup" && pf.seq !== S.latched) {
        S.latched = pf.seq;
        if (rnd() < notice && pd < 4.5) {
          const unp = S.lastUnp && S.lastUnp.id === pf.id && S.lastUnp.u;
          if (unp && p.stamina > 20) {
            stats.rolls++;
            pad.hold("ShiftLeft", false);
            const [wx, wz] = vec(p, pf, S.lastUnp.move === "sweep" || rnd() < 0.5 ? Math.PI : (rnd() < 0.5 ? Math.PI / 2 : -Math.PI / 2));
            steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe);
            pad.tap("Space", 80 + rnd() * 60);
            S.rollUntil = obs.now + 750;
            return;
          }
          stats.guards++;
          S.guardUntil = obs.now + 550 + rnd() * 300;
        } else stats.misses++;
      }
      if (obs.now < S.guardUntil) { pad.hold("ShiftLeft", true); stop(pad); return; }
      pad.hold("ShiftLeft", false);
      const reach = p.weapon ? p.weapon.reach : 1.3;
      if (S.resting) {
        if (pd < pf.reach + 1.2) { const [wx, wz] = vec(p, pf, Math.PI); steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe); } else stop(pad);
        return;
      }
      if (pd > reach * 0.95 + 0.3) { const [wx, wz] = vec(p, pf, 0); steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe); }
      else stop(pad);
      if (p.canAttack() && pd < reach + 0.5 && obs.now >= S.nextAtk) {
        if (rnd() < 0.08) { pad.tap("KeyK", 90); stats.heavies++; } else { pad.tap("KeyJ", 70 + rnd() * 110); stats.lights++; }
        S.chain++;
        if (S.chain < 1 + Math.floor(rnd() * 3)) S.nextAtk = obs.now + 260 + rnd() * 200;
        else { S.chain = 0; S.nextAtk = obs.now + 450 + rnd() * 600; }
      }
    },
  };
}

function simple(seed, fn) {
  const rnd = mulberry(seed ^ 0x77aa11); const S = { n: 0, next: 0 };
  return { stats: S, observe() {}, decide(obs, pad) { const n = nearest(obs.self, obs.foes); if (!n) { stop(pad); return; } fn(obs, pad, n, S, rnd); } };
}
export const mash = (seed) => simple(seed, (o, pad, n, S, r) => { const [wx, wz] = vec(o.self, n.f, 0); steer(pad, wx, wz, o.lookYaw, o.invertStrafe); if (o.now >= S.next) { pad.tap("KeyJ", 50 + r() * 40); S.next = o.now + 110 + r() * 50; } });
export const walkclick = (seed) => simple(seed, (o, pad, n, S, r) => { const [wx, wz] = vec(o.self, n.f, 0); if (n.d > 1.0) steer(pad, wx, wz, o.lookYaw, o.invertStrafe); else stop(pad); if (o.now >= S.next && n.d < 2.2) { pad.tap("KeyJ", 80); S.next = o.now + 220 + r() * 80; } });
export const holdguard = (seed) => simple(seed, (o, pad, n) => { pad.hold("ShiftLeft", true); if (n.d > 1.3) { const [wx, wz] = vec(o.self, n.f, 0); steer(pad, wx, wz, o.lookYaw, o.invertStrafe); } else stop(pad); });
export const standtap = (seed) => simple(seed, (o, pad, n, S, r) => { stop(pad); if (o.now >= S.next) { pad.tap("ShiftLeft", 90); S.next = o.now + 350 + r() * 300; } });
export const rollaway = (seed) => simple(seed, (o, pad, n, S, r) => { const [wx, wz] = vec(o.self, n.f, Math.PI + (r() - 0.5) * 1.6); steer(pad, wx, wz, o.lookYaw, o.invertStrafe); if (o.now >= S.next) { pad.tap("Space", 80); S.next = o.now + 250 + r() * 200; } });
export const PLAYERS = { honest, mash, walkclick, holdguard, standtap, rollaway };
