#!/usr/bin/env python
"""INDEPENDENT PLAY CRITIC — gatekeepers. Real keys from the TITLE; no cheats until the phase allows.

phases (one run):
  natural  : title -> select -> slate -> play with real keys; STENCIL-1 and CORDON-2 fought with NO cheats
             (no god, no HP cheat, no XP cheat) unless --cheat-after 1 (then cheats allowed after STENCIL-1)
  assisted : after gate 2 (or --cheat-after), cheats only SET state to reach SWITCHBOARD-5 and the city boss;
             the fights themselves are real keys, god OFF unless --god-late
  finale   : watch the Size V rampage, the front page, press K (KEEP GOING), watch 80 s for the rematch
Everything the sim emits of interest is captured by a push-hook on world.events (tick-exact).
"""
import argparse, json, math, os, sys, time, traceback

GAME = r"C:\Users\TestRun\Claude Claw\forgeflow-games\games\blocktooth"
sys.path.insert(0, os.path.join(GAME, "_harness"))
from common import Session, add_common_args, build_url, dismiss_slate, ensure_play, menus_to_slate, world_to_keys, owned_total  # noqa
from playtest import OBS_JS  # noqa
from playtest_gate import POLICY_JS as GATE_POLICY_JS, DOM_JS  # noqa

HERE = os.path.dirname(os.path.abspath(__file__))

# reaction delay: a hostile tell is ignored until it has been on screen `react` seconds (human-ish)
POLICY_JS = GATE_POLICY_JS.replace(
    "if (!tg.alive || tg.owner === 'titan') continue;\n    let tLeft;",
    "if (!tg.alive || tg.owner === 'titan') continue;\n    if (!tg.fired && tg.t < (opts.react || 0)) continue;\n    let tLeft;", 1)
assert POLICY_JS != GATE_POLICY_JS, "react patch did not apply"

HOOK_JS = r"""
() => {
  const B = window.__BT__; const W = B && B.world; if (!W) return 'noworld';
  const K = window.__KC__ || (window.__KC__ = { log: [], cam: [], worldSeen: null, n: 0, loop: false });
  if (W.__kcHooked) return 'already';
  W.__kcHooked = true; K.worldSeen = W.seed;
  const WANT = new Set(['gateLocked','gateSpawn','gateDefeated','gateEscalate','gateReposition','gateRam','finale',
    'rankUp','levelUp','bossSpawn','bossPhase','bossAttack','bossStagger','bossDefeated','telegraphStart','telegraphFire',
    'titanHurt','ultCharged','ultFire','ultEnd','runEnd','alert','chest','eliteSpawn','endlessBoss','revive','powerup','objectiveDone']);
  const ev = W.events; const orig = Array.prototype.push;
  ev.push = function (...a) {
    try {
      for (const e of a) {
        if (!e || !WANT.has(e.type)) continue;
        const T = W.titan, b = W.boss;
        const r = { t: +W.t.toFixed(3), tick: W.tick, ...e, hp: +T.hp.toFixed(1), maxHp: +T.maxHp.toFixed(1), lv: T.level, rank: T.rank,
                    H: +T.height.toFixed(2), tx: +T.x.toFixed(1), tz: +T.z.toFixed(1) };
        if (b && b.alive) { r.boss = b.id; r.bAtk = b.attack; r.bHp = +(b.hp / b.maxHp).toFixed(4); r.bPh = b.phase; r.bD = +(Math.hypot(b.x - T.x, b.z - T.z) / Math.max(1e-3, (b.data.H || T.height))).toFixed(2); r.bMeter = +b.meter.toFixed(3); }
        if (e.type === 'telegraphStart' || e.type === 'telegraphFire') {
          const tg = W.telegraphs.find((q) => q.id === e.id);
          if (tg) { r.windup = +tg.windup.toFixed(3); r.shape = tg.shape.k; r.tgt = +tg.t.toFixed(3); r.dmg = tg.dmg;
                    r.sh = JSON.parse(JSON.stringify(tg.shape)); }
        }
        if (e.type === 'ultFire' && b && b.alive) { r.bDm = +Math.hypot(b.x - T.x, b.z - T.z).toFixed(1); }
        K.log.push(r);
      }
    } catch (err) { K.err = String(err); }
    return orig.apply(this, a);
  };
  if (!K.loop) {
    K.loop = true;
    const f = () => {
      try {
        const W2 = window.__BT__.world; const c = window.__BTCAM__;
        if (W2 && W2.boss && W2.boss.alive) {
          const bb = W2.boss, sub = bb.subtitle || '';
          if (sub !== K.lastSub) { K.lastSub = sub; (K.sub || (K.sub = [])).push([+W2.t.toFixed(2), bb.id, sub, +(Math.hypot(bb.x - W2.titan.x, bb.z - W2.titan.z) / Math.max(1e-3, bb.data.H || W2.titan.height)).toFixed(2), W2.gates.pressure]); }
        }
        if (W2 && W2.boss && W2.boss.alive && c) {
          K.n++;
          if (K.n % 2 === 0) K.cam.push([+W2.t.toFixed(2), +c.distance.toFixed(1), +(c.autoDist || 0).toFixed(1), W2.boss.id, W2.boss.attack || '', +(Math.hypot(W2.boss.x - W2.titan.x, W2.boss.z - W2.titan.z)).toFixed(1)]);
        }
      } catch (_) {}
      requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  }
  return 'hooked';
}
"""
DRAIN_JS = "() => { const K = window.__KC__; if (!K) return null; const a = K.log.splice(0); const c = K.cam.splice(0); const u = (K.sub || []).splice(0); return {log: a, cam: c, sub: u, err: K.err || null}; }"

ULT_JS = r"""
() => { const W = window.__BT__.world; if (!W) return null; const U = W.ult, b = W.boss, T = W.titan;
  return { ready: !!(U && U.ready), charge: U ? U.charge : null, lockT: U ? U.lockT : null,
           boss: b && b.alive ? { id: b.id, introT: b.introT, d: Math.hypot(b.x - T.x, b.z - T.z), hp: b.hp / b.maxHp, role: b.role } : null,
           enemies: W.enemies.filter((e) => e.alive).length, H: T.height, hp: T.hp, maxHp: T.maxHp, t: W.t }; }
"""
DRAFT_TXT_JS = "() => { const e = document.querySelector('.bt-draft') || document.body; return (e.innerText || '').replace(/\\s+/g, ' ').slice(0, 1500); }"
BODY = "() => (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 2500)"


def main():
    ap = add_common_args(argparse.ArgumentParser())
    ap.add_argument("--titan", default="molo")
    ap.add_argument("--biome", default="grideast")
    ap.add_argument("--seed", type=int, default=4242)
    ap.add_argument("--tag", default="r1")
    ap.add_argument("--react", type=float, default=0.3)
    ap.add_argument("--natural-gates", type=int, default=2, help="how many gatekeepers to reach+fight with no cheats at all")
    ap.add_argument("--god-late", action="store_true")
    ap.add_argument("--no-dash", action="store_true", help="never dash to dodge in fights (walk-out only)")
    ap.add_argument("--max-wall", type=float, default=2400)
    args = ap.parse_args()
    args.base = "http://localhost:5283/"
    args.no_serve = True
    out = os.path.join(HERE, args.tag)
    os.makedirs(out, exist_ok=True)
    C = Critic(args, out)
    try:
        C.run()
    except Exception:
        C.log("EXC " + traceback.format_exc())
        try:
            C.shot("exc")
        except Exception:
            pass
    finally:
        C.flush()
        try:
            d = C.S.diagnostics()
            C.log("diag consoleErrors %d pageErrors %d windowErrors %d :: %s" % (
                len(d["consoleErrors"]), len(d["pageErrors"]), len(d["windowErrors"]),
                json.dumps({k: d[k][:5] for k in ("consoleErrors", "pageErrors", "windowErrors")})[:1500]))
        except Exception:
            pass
        C.S.close()


class Critic:
    def __init__(self, args, out):
        self.args, self.out = args, out
        self.S = Session(args, "kcrit")
        self.t0 = time.time()
        self.logf = open(os.path.join(out, "log.txt"), "a", encoding="utf-8")
        self.evf = open(os.path.join(out, "events.jsonl"), "a", encoding="utf-8")
        self.camf = open(os.path.join(out, "cam.jsonl"), "a", encoding="utf-8")
        self.subf = open(os.path.join(out, "sub.jsonl"), "a", encoding="utf-8")
        self.seen_tells = set(); self.n_ram = 0; self.n_repo = 0; self.loop_dts = []
        self.n = 0
        self.cheats_ok = False
        self.phase = "natural"
        self.gates_killed = 0
        self.last_space = self.last_shift = 0.0
        self.banned = []
        self.detour_until = 0.0
        self.detour = (0.0, 0.0)
        self.prog = None
        self.drafts = []
        self.pending_shots = []       # (due_wall, name)
        self.seen_attacks = set()
        self.ult_fires = []
        self.boss_seen = set()
        self.finale_seen = False
        self.draft_i = 0
        self.stuck_n = 0

    # ── plumbing ──
    def log(self, m):
        line = "[%7.1f] %s" % (time.time() - self.t0, m)
        print(line, flush=True)
        self.logf.write(line + "\n"); self.logf.flush()

    def shot(self, name):
        self.n += 1
        p = os.path.join(self.out, "%03d_%s.png" % (self.n, name))
        ok = self.S.screenshot(p)
        self.log("shot %s %s" % (os.path.basename(p), ok))
        return p

    def later(self, dt, name):
        self.pending_shots.append((time.time() + dt, name))

    def flush(self):
        try:
            d = self.S.safe_js(DRAIN_JS)
        except Exception:
            d = None
        if not isinstance(d, dict):
            return []
        for e in d.get("log") or []:
            self.evf.write(json.dumps(e) + "\n")
        for c in d.get("cam") or []:
            self.camf.write(json.dumps(c) + "\n")
        for u in d.get("sub") or []:
            self.subf.write(json.dumps(u) + "\n")
            self.log("SUB t=%.1f %s '%s' d=%.2fH p%s" % (u[0], u[1], u[2], u[3], u[4]))
        self.subf.flush()
        self.evf.flush(); self.camf.flush()
        if d.get("err"):
            self.log("hook err %s" % d["err"])
        return d.get("log") or []

    def cheat(self, name, *a):
        if not self.cheats_ok:
            raise RuntimeError("cheat %s called during the no-cheat phase" % name)
        ok, v = self.S.cheat(name, *a)
        self.log("CHEAT %s%r -> %s %s" % (name, a, ok, v))
        return v

    def gs(self):
        return self.S.state() or {}

    # ── run ──
    def run(self):
        S = self.S
        S.start()
        url = build_url(self.args.base, dev=1, seed=self.args.seed)
        self.log("goto %s" % url)
        S.goto(url)
        S.wait_bt(90)
        ok, scr = S.wait_screen(("title",), 60)
        time.sleep(1.2)
        self.shot("title")
        ok, nav = menus_to_slate(S, self.args.titan, self.args.biome, log=self.log, snap=None, timeout_s=120)
        self.log("menus_to_slate %s %s" % (ok, json.dumps(nav)[:400]))
        if not ok:
            self.shot("menu_fail"); return
        self.shot("slate")
        ok, scr = dismiss_slate(S, 30, "Enter")
        self.log("slate dismissed %s %s" % (ok, scr))
        r = S.safe_js(HOOK_JS)
        self.log("hook %s" % r)
        self.play_loop()

    def play_loop(self):
        S = self.S
        t_end = self.t0 + self.args.max_wall
        last_flush = time.time()
        last_status = 0
        end_seen_wall = None
        kept_going = False
        while time.time() < t_end:
            now = time.time()
            # pending shots
            due = [p for p in self.pending_shots if p[0] <= now]
            if due:
                self.pending_shots = [p for p in self.pending_shots if p[0] > now]
                for _, nm in due:
                    if nm.startswith("dom:"):
                        self.log("DOM %s %s" % (nm, json.dumps(self.S.safe_js(DOM_JS))[:600]))
                    else:
                        self.shot(nm)
            if now - last_flush > 0.25:
                evs = self.flush()
                last_flush = now
                self.react_events(evs)
            s = self.gs()
            scr = s.get("screen")
            if now - last_status > 10:
                last_status = now
                g = s.get("gates") or {}
                b = s.get("boss") or {}
                self.log("status scr=%s t=%.1f LV%s rank%s H=%.2f hp=%s/%s gates u%s p%s a%s pr%s boss=%s %s hp%.3f ph%s" % (
                    scr, s.get("t") or 0, s.get("level"), s.get("rank"), s.get("height") or 0, int(s.get("hp") or 0), int(s.get("maxHp") or 0),
                    g.get("unlocked"), g.get("pending"), g.get("active"), g.get("pressure"), b.get("id"), b.get("attack"),
                    (b.get("hp") or 0) / max(1, b.get("maxHp") or 1), b.get("phase")))
            if scr == "end":
                S.release_all()
                if end_seen_wall is None:
                    end_seen_wall = now
                    self.log("END screen: run %s" % json.dumps(s.get("run")))
                    self.later(1.0, "end_1s"); self.later(4.5, "end_tabloid"); self.later(8.0, "end_tabloid_8s")
                if now - end_seen_wall > 9 and not kept_going:
                    txt = S.safe_js(BODY)
                    self.log("tabloid text: %s" % txt)
                    if (s.get("run") or {}).get("result") == "clear":
                        S.press("KeyK"); time.sleep(2.0)
                        s2 = self.gs()
                        self.log("after K: screen %s run %s" % (s2.get("screen"), json.dumps(s2.get("run"))))
                        kept_going = True
                        self.keep_going_t = time.time()
                        self.shot("after_keep_going")
                        continue
                    return
                time.sleep(0.2)
                continue
            if kept_going and time.time() - self.keep_going_t > 100:
                self.log("keep-going watch done")
                self.shot("keep_going_end")
                return
            if scr == "pause":
                S.release_all(); S.press("Escape"); time.sleep(0.5); continue
            if scr == "draft":
                self.handle_draft(s); continue
            if scr != "play":
                S.release_all(); time.sleep(0.15); continue
            # re-hook a new world (KEEP GOING keeps the world; a new run would not)
            self.maybe_cheat_phase(s)
            self.steer(s)
            self.maybe_ult()
            dt = time.time() - now
            if (s.get("boss") or {}).get("alive"):
                self.loop_dts.append(dt)
                if len(self.loop_dts) % 500 == 0:
                    L = sorted(self.loop_dts); self.log("LOOP fight-step s: n %d median %.3f p90 %.3f" % (len(L), L[len(L)//2], L[int(.9*len(L))]))
            if dt < 0.08:
                time.sleep(0.08 - dt)
        self.log("wall budget exhausted")

    # ── events → shots / notes ──
    def react_events(self, evs):
        for e in evs:
            ty = e.get("type")
            if ty == "gateLocked":
                self.log("EV gateLocked slot %s capped %s t=%.1f LV%s" % (e.get("slot"), e.get("capped"), e["t"], e["lv"]))
                self.later(0.4, "lock_s%s" % e.get("slot")); self.later(1.2, "lock_s%s_b" % e.get("slot"))
            elif ty == "gateSpawn":
                self.log("EV gateSpawn %s slot %s t=%.1f" % (e.get("gate"), e.get("slot"), e["t"]))
                self.later(1.5, "arrive_%s" % e.get("gate")); self.later(3.6, "arrive_%s_b" % e.get("gate"))
            elif ty == "bossSpawn":
                self.log("EV bossSpawn %s t=%.1f LV%s rank%s" % (e.get("boss"), e["t"], e["lv"], e["rank"]))
                self.later(2.0, "boss_arrive_%s" % e.get("boss")); self.later(4.5, "boss_arrive_%s_b" % e.get("boss"))
            elif ty == "bossAttack":
                key = (e.get("boss"), e.get("attack"))
                if key not in self.seen_attacks:
                    self.seen_attacks.add(key)
                    self.later(0.25, "atk_%s_%s" % (e.get("boss"), e.get("attack")))
            elif ty == "telegraphStart" and e.get("owner") != "titan" and e.get("boss"):
                key = (e.get("boss"), e.get("bAtk"), e.get("rank"))
                if key not in self.seen_tells:
                    self.seen_tells.add(key)
                    self.later(0.45, "tell_%s_%s_r%s" % (e.get("boss"), e.get("bAtk"), e.get("rank")))
                    self.log("TELL first %s %s shape %s windup %s dmg %s" % (e.get("boss"), e.get("bAtk"), e.get("shape"), e.get("windup"), e.get("dmg")))
            elif ty == "bossStagger":
                self.log("EV bossStagger %s t=%.1f" % (e.get("boss"), e["t"]))
                self.later(0.3, "stagger_%s" % e.get("boss"))
            elif ty == "gateDefeated":
                self.gates_killed = max(self.gates_killed, int(e.get("slot") or 0))
                self.last_kill_wall = time.time()
                self.log("EV gateDefeated %s slot %s fightS %.1f t=%.1f tick %s rematch %s" % (e.get("gate"), e.get("slot"), e.get("fightS") or 0, e["t"], e["tick"], e.get("rematch")))
                for dt in (0.5, 1.6, 3.0, 5.0):
                    self.later(dt, "dom:kill+%.1f" % dt)
                for dt, nm in ((0.05, "kill"), (0.6, "kill_b"), (1.4, "kill_c"), (2.6, "kill_d")):
                    self.later(dt, "%s_%s" % (nm, e.get("gate")))
            elif ty == "rankUp":
                self.log("EV rankUp %s t=%.1f tick %s" % (e.get("rank"), e["t"], e["tick"]))
            elif ty == "bossDefeated":
                self.log("EV bossDefeated t=%.1f tick %s boss %s" % (e["t"], e["tick"], e.get("boss")))
            elif ty == "finale":
                self.log("EV finale %s t=%.1f tick %s" % (e.get("on"), e["t"], e["tick"]))
                if e.get("on"):
                    self.finale_seen = True
                    for dt in (0.3, 1.5, 2.8, 4.0, 6.0, 8.5):
                        self.later(dt, "finale_%04.1f" % dt)
                    for dt in (1.0, 2.0, 3.5, 7.0, 9.5):
                        self.later(dt, "dom:finale+%.1f" % dt)
            elif ty == "runEnd":
                self.log("EV runEnd %s t=%.1f" % (e.get("result"), e["t"]))
            elif ty == "endlessBoss" or (ty == "gateSpawn" and e.get("rematch")):
                self.log("EV rematch %s" % json.dumps(e)[:300])
                self.later(3.0, "rematch_%s" % (e.get("boss") or e.get("gate")))
            elif ty == "gateEscalate":
                self.log("EV gateEscalate %s t=%.1f" % (e.get("level"), e["t"]))
            elif ty == "gateReposition" or ty == "gateRam":
                self.log("EV %s t=%.1f bD=%s" % (ty, e["t"], e.get("bD")))
                if ty == "gateRam":
                    self.n_ram += 1
                    if self.n_ram <= 2: self.later(0.4, "ram_%d" % self.n_ram)
                else:
                    self.n_repo += 1
                    if self.n_repo <= 2: self.later(0.6, "cutoff_%d" % self.n_repo)
            elif ty == "ultFire":
                self.log("EV ultFire r=%.1f t=%.1f boss=%s bDm=%s bHp=%s" % (e.get("r") or 0, e["t"], e.get("boss"), e.get("bDm"), e.get("bHp")))
            elif ty == "titanHurt" and e.get("boss"):
                if e.get("dmg", 0) > 0.08 * (e.get("maxHp") or 1):
                    self.log("EV hurt %.1f (%.0f%%) src %s during %s atk %s hp %.0f/%.0f" % (e["dmg"], 100 * e["dmg"] / max(1, e["maxHp"]), e.get("src"), e.get("boss"), e.get("bAtk"), e["hp"], e["maxHp"]))

    # ── cheat phase: after N natural gates, set state to reach the next fights ──
    def maybe_cheat_phase(self, s):
        g = s.get("gates") or {}
        b = s.get("boss") or {}
        alive = bool(b.get("alive"))
        if not self.cheats_ok and (g.get("unlocked") or 0) >= self.args.natural_gates and not alive                 and time.time() - getattr(self, "last_kill_wall", 0) > 9.0 and getattr(self, "_un_seen", 0) >= self.args.natural_gates:
            self.cheats_ok = True
            self.phase = "assisted"
            self.log("PHASE assisted: %d gatekeepers beaten with no cheats; cheats now only SET state" % (g.get("unlocked") or 0))
            if self.args.god_late:
                self.cheat("god", True)
        un_now = g.get("unlocked") or 0
        if un_now != getattr(self, "_un_seen", 0):
            self._un_seen = un_now
            self.last_kill_wall = time.time()
        if not self.cheats_ok or alive:
            return
        if time.time() - getattr(self, "last_kill_wall", 0) < 9.0:
            return                      # let the breach set-piece play out untouched before any state cheat
        # nothing pending: push the level to one below the next gate, XP 1 short (the level-up is a real eat)
        un = g.get("unlocked") or 0
        pend = g.get("pending") or 0
        lv = s.get("level") or 1
        nxt = {2: 27, 3: 35}.get(un)
        if nxt and not pend and lv < nxt - 1 and not getattr(self, "_leveled_%d" % un, False):
            setattr(self, "_leveled_%d" % un, True)
            self.cheat("level", nxt - 1)
            time.sleep(0.5)
            self.S.js("() => { const T = window.__BT__.world.titan; T.xp = Math.max(0, T.xpToNext - 2); return T.xp; }")
            self.log("CHEAT xp bar set 2 short of LV %d; the next eat levels up for real" % nxt)

    # ── steering ──
    def steer(self, s):
        S = self.S
        b = s.get("boss") or {}
        if b.get("alive"):
            gate = b.get("role") == "gate"
            pol = S.safe_js(POLICY_JS, {"react": self.args.react, "reachH": 0.9, "holdH": 3.2 if gate else 2.2,
                                        "chase": True, "dash": not self.args.no_dash}) or {}
            dx, dz = pol.get("dx") or 0, pol.get("dz") or 0
            keys = world_to_keys(dx, dz) if (dx or dz) else set()
            S.hold(keys or set())
            now = time.time()
            if pol.get("dash") and now - self.last_shift > 0.3:
                S.press("ShiftLeft", 50); self.last_shift = now
            if pol.get("space") and now - self.last_space > 0.9:
                S.press("Space", 40); self.last_space = now
            return
        obs = S.safe_js(OBS_JS, {"banned": [[x, z] for (x, z, u) in self.banned if u > time.time()]}) or {}
        T = obs.get("t") or {}
        tx, tz = T.get("x"), T.get("z")
        H = T.get("height") or 1.2
        now = time.time()
        dx = dz = 0.0
        thr = obs.get("threat")
        if thr and (thr.get("tLeft", 9) < 1.6):
            dx, dz = thr["dx"], thr["dz"]
        elif now < self.detour_until:
            dx, dz = self.detour
        elif obs.get("food") and isinstance(tx, (int, float)):
            f = obs["food"]; dx, dz = f["x"] - tx, f["z"] - tz
        else:
            a = (now - self.t0) * 0.35; dx, dz = math.sin(a), math.cos(a)
        bd = obs.get("bounds")
        if bd and isinstance(tx, (int, float)):
            edge = max(4.0, 2 * H)
            if tx < bd["minX"] + edge: dx = abs(dx) + 0.5
            if tx > bd["maxX"] - edge: dx = -abs(dx) - 0.5
            if tz < bd["minZ"] + edge: dz = abs(dz) + 0.5
            if tz > bd["maxZ"] - edge: dz = -abs(dz) - 0.5
        S.hold(world_to_keys(dx, dz) or {"KeyW"})
        x, z = s.get("x"), s.get("z")
        if self.prog is None:
            self.prog = (x, z, now)
        elif now - self.prog[2] >= 1.5:
            if isinstance(x, (int, float)) and isinstance(self.prog[0], (int, float)):
                if math.hypot(x - self.prog[0], z - self.prog[1]) < max(1.0, 0.4 * H) and not thr:
                    self.stuck_n += 1
                    mag = math.hypot(dx, dz) or 1.0
                    sg = 1 if self.stuck_n % 2 else -1
                    self.detour = (-dz / mag * sg, dx / mag * sg)
                    self.detour_until = now + 1.0
                    f = obs.get("food")
                    if f:
                        self.banned.append((f["x"], f["z"], now + 12))
            self.prog = (x, z, now)
        cd = T.get("abilityCd")
        if cd is not None and cd <= 0 and now - self.last_space > 1.0:
            S.press("Space", 40); self.last_space = now
        ch = T.get("dashCharges")
        urgent = bool(thr) and thr.get("tLeft", 9) < 0.45
        if (urgent or now - self.last_shift > 6.0) and (ch is None or ch >= 1) and now - self.last_shift > 0.35:
            S.press("ShiftLeft", 50); self.last_shift = now

    def maybe_ult(self):
        u = self.S.safe_js(ULT_JS)
        if not isinstance(u, dict) or not u.get("ready"):
            self._ready_since = None
            return
        if getattr(self, "_ready_since", None) is None:
            self._ready_since = time.time()
        b = u.get("boss")
        fire = False
        why = ""
        if b and (b.get("introT") or 0) <= 0:
            fire, why = True, "boss %s at %.1f m (%.2f H) hp %.3f" % (b["id"], b["d"], b["d"] / max(1e-3, u["H"]), b["hp"])
        elif time.time() - self._ready_since > 45 and (u.get("enemies") or 0) >= 6:
            fire, why = True, "held 45 s, %d enemies" % u["enemies"]
        if fire:
            self.S.press("KeyE", 60)
            self.log("PRESS E (UPROAR): %s" % why)
            self.ult_fires.append((u.get("t"), why))
            if b:
                self.later(0.35, "uproar_vs_%s" % b["id"])
            self._ready_since = None

    # ── drafts: a plausible player: EVO > COMPLETES/TOWARD > owned base > first ──
    def handle_draft(self, s):
        S = self.S
        S.release_all()
        time.sleep(0.75)
        s = self.gs()
        offer = (s.get("drafts") or {}).get("offer") or []
        owned = s.get("owned") or {}
        txt = S.safe_js(DRAFT_TXT_JS) or ""
        pick = 0
        why = "first"
        evo = [i for i, c in enumerate(offer) if str(c).startswith("evo_")]
        if evo:
            pick, why = evo[0], "EVOLUTION"
            self.shot("draft_evo_%s" % offer[pick])
        elif "COMPLETES" in txt or "TOWARD" in txt:
            why = "hint-text present"
            for i, c in enumerate(offer):
                if owned.get(c):
                    pick = i; why = "hint+owned"; break
        else:
            for i, c in enumerate(offer):
                if owned.get(c):
                    pick, why = i, "owned"; break
        self.drafts.append({"t": s.get("t"), "lv": s.get("level"), "offer": offer, "pick": offer[pick] if offer else None, "why": why,
                            "hint": [w for w in ("COMPLETES", "TOWARD", "EVOLUTION") if w in txt]})
        with open(os.path.join(self.out, "drafts.jsonl"), "a", encoding="utf-8") as f:
            f.write(json.dumps(self.drafts[-1]) + "\n")
        before = owned_total(owned)
        for attempt in range(3):
            S.press("Digit%d" % (pick + 1))
            time.sleep(0.5)
            s2 = self.gs()
            if s2.get("screen") != "draft" or owned_total(s2.get("owned")) > before:
                return
        ensure_play(S, 6, self.log)


if __name__ == "__main__":
    main()
