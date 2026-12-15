#!/usr/bin/env python
"""RING lane (TITAN PASS D2) -- real-Chrome readability check of the SPACE-DENIAL rings.

    python _harness/scratch/tp/RING/ring_chrome.py --base http://localhost:5301/ [--only grideast] [--cases N]

For every city road x gatekeeper x (home Size, Size V) (+ PARKADE-6 at GRID EAST, Size IV and V):
  * set up the fight with dev cheats (state only), freeze the sim, then step it with a scripted walker/dasher
    until the wanted ring tell (tag) is live and ~50 % through its windup (the REAL cast path, no hand-made tell);
  * shot A: the frame as the player sees it;
  * shot B: the same frame with the telegraph view hidden -> per-pixel difference at sample points projected
    from the world: the RING band (should change = painted) and the DRY MOAT between the companion tell's edge
    and the ring's inner edge (should NOT change = unpainted ground). Points inside any other live boss tell are
    skipped, as are points off screen;
  * shot C: the titan placed in the moat (centre at r + R + 0.3 H, toward the camera) -- the "step out and stop" read.
Writes shots + ring_chrome.json next to this file. Exit 0 always (the judge is the reader of the PNGs + the JSON).
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
HARN = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
sys.path.insert(0, HARN)
from common import Session, add_common_args, build_url, dismiss_slate, ensure_play  # noqa: E402
from PIL import Image  # noqa: E402

OUT = os.path.join(HERE, "chrome")
ROADS = ["grideast", "whitestacks", "lockwater"]
# gate id, slot, home level (one below the lock), ring tags to capture (first found wins per tag)
GATES = [("stencil1", 1, 6, ["splash", "splash:dash"]),
         ("cordon2", 2, 15, ["cordon:dash"]),
         ("switchboard5", 3, 26, ["ringback", "ringback:dash"])]

HUNT_JS = r"""
([want, maxTicks, dashEvery, phaseHp]) => {
  const B = window.__BT__, W = B.world; if (!W) return { err: 'no world' };
  const T = W.titan;
  let lastDash = -99, k = 0, flip = 1;
  const find = () => {
    for (const tg of W.telegraphs) if (tg.alive && !tg.fired && tg.owner === 'boss' && tg.tag === want && tg.t >= 0.5 * tg.windup) return tg;
    return null;
  };
  for (k = 0; k < maxTicks; k++) {
    const tg = find();
    if (tg) return { ok: true, ticks: k, t: W.t, id: tg.id };
    const b = W.boss; if (!b || !b.alive) return { err: 'boss gone', ticks: k };
    if (phaseHp > 0 && b.hp < phaseHp * 0.6 * b.maxHp) b.hp = phaseHp * 0.6 * b.maxHp;
    const H = T.height, dx = b.x - T.x, dz = b.z - T.z, d = Math.hypot(dx, dz) || 1;
    let mx, mz;
    if (d > 4.5 * H) { mx = dx / d; mz = dz / d; }
    else if (d < 2.6 * H) { mx = -dx / d; mz = -dz / d; }
    else { mx = -flip * dz / d; mz = flip * dx / d; }
    if ((k % 150) === 149) flip = -flip;
    let dash = false;
    if (dashEvery > 0 && W.t - lastDash > dashEvery) { dash = true; lastDash = W.t; }
    B.step(1, { mx, mz, dash, ability: false, abilityHeld: false });
  }
  return { err: 'timeout', ticks: k, t: W.t, tags: W.telegraphs.filter((q) => q.alive && q.owner === 'boss').map((q) => q.tag) };
}
"""

# geometry of the captured ring + its companion tell + sample points projected to CSS px
GEOM_JS = r"""
([id, moveIn]) => {
  const B = window.__BT__, W = B.world, T = W.titan, b = W.boss;
  const ring = W.telegraphs.find((q) => q.id === id);
  if (!ring || !ring.alive) return { err: 'ring gone' };
  const s = ring.shape, H = T.height, R = T.radius;
  // companion: the boss tell closest to the ring's centre (lead circle / dash-answer circle / sawhorse capsule)
  let comp = null, cd = 1e9;
  for (const q of W.telegraphs) {
    if (!q.alive || q.owner !== 'boss' || q.id === id) continue;
    const sh = q.shape; let cx, cz;
    if (sh.k === 'circle') { cx = sh.x; cz = sh.z; }
    else if (sh.k === 'capsule') { cx = (sh.x0 + sh.x1) / 2; cz = (sh.z0 + sh.z1) / 2; }
    else continue;
    const d = Math.hypot(cx - s.x, cz - s.z);
    if (d < cd) { cd = d; comp = q; }
  }
  let rComp = 0;
  if (comp) {
    const sh = comp.shape;
    if (sh.k === 'circle') rComp = Math.hypot(sh.x - s.x, sh.z - s.z) + sh.r;
    else rComp = Math.max(Math.hypot(sh.x0 - s.x, sh.z0 - s.z), Math.hypot(sh.x1 - s.x, sh.z1 - s.z)) + sh.r;
  }
  if (moveIn) {
    // the titan steps out of the companion and stops: centre at rComp + R + 0.3 H from the ring centre, toward the camera
    const cam = B.debugCore.camera.position;
    let ex = cam.x - s.x, ez = cam.z - s.z; const em = Math.hypot(ex, ez) || 1; ex /= em; ez /= em;
    const dd = rComp + R + 0.3 * H;
    T.x = s.x + ex * dd; T.z = s.z + ez * dd;
    return { moved: true, titanD: dd / H };
  }
  const inShape = (sh, x, z) => {
    if (sh.k === 'circle') return Math.hypot(x - sh.x, z - sh.z) <= sh.r + 0.05 * H;
    if (sh.k === 'ring') { const d = Math.hypot(x - sh.x, z - sh.z); return d >= sh.r0 - 0.05 * H && d <= sh.r1 + 0.05 * H; }
    if (sh.k === 'capsule') {
      const vx = sh.x1 - sh.x0, vz = sh.z1 - sh.z0, L2 = vx * vx + vz * vz || 1;
      const u = Math.max(0, Math.min(1, ((x - sh.x0) * vx + (z - sh.z0) * vz) / L2));
      return Math.hypot(x - sh.x0 - u * vx, z - sh.z0 - u * vz) <= sh.r + 0.05 * H;
    }
    const m = 0.1 * H, dx = x - sh.x, dz = z - sh.z;
    if (sh.k === 'lane') {
      const s1 = Math.sin(sh.dir), c1 = Math.cos(sh.dir);
      const al = dx * s1 + dz * c1, ac = dx * c1 - dz * s1;
      return al >= -m && al <= sh.len + m && Math.abs(ac) <= sh.w / 2 + m;
    }
    if (sh.k === 'cone') {
      const d = Math.hypot(dx, dz); if (d > sh.r + m) return false; if (d < m) return true;
      const a = Math.atan2(dx, dz) - sh.dir; const aa = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
      return aa <= sh.half + m / d;
    }
    if (sh.k === 'oval') {
      const c1 = Math.cos(sh.rot), s1 = Math.sin(sh.rot);
      const lx = dx * c1 - dz * s1, ly = dx * s1 + dz * c1;
      return (lx / (sh.rx + m)) ** 2 + (ly / (sh.rz + m)) ** 2 <= 1;
    }
    return false;
  };
  const cam = B.debugCore.camera; cam.updateMatrixWorld();
  const V = cam.matrixWorldInverse.elements, P = cam.projectionMatrix.elements;
  const cv = document.querySelector('canvas'); const rc = cv.getBoundingClientRect();
  const proj = (x, z) => {
    const y = 0.05;
    const vx = V[0] * x + V[4] * y + V[8] * z + V[12], vy = V[1] * x + V[5] * y + V[9] * z + V[13];
    const vz = V[2] * x + V[6] * y + V[10] * z + V[14], vw = V[3] * x + V[7] * y + V[11] * z + V[15];
    const cx = P[0] * vx + P[4] * vy + P[8] * vz + P[12] * vw, cy = P[1] * vx + P[5] * vy + P[9] * vz + P[13] * vw;
    const cw = P[3] * vx + P[7] * vy + P[11] * vz + P[15] * vw;
    if (cw <= 0) return null;
    const nx = cx / cw, ny = cy / cw;
    return [rc.left + (nx * 0.5 + 0.5) * rc.width, rc.top + (1 - (ny * 0.5 + 0.5)) * rc.height];
  };
  const others = W.telegraphs.filter((q) => q.alive && q.owner === 'boss' && q.id !== id && (!comp || q.id !== comp.id));
  const pts = { ring: [], moat: [], compIn: [] };
  const N = 32;
  const moatR = (rComp + s.r0) / 2;          // middle of the unpainted gap between the companion's edge and the ring's inner edge
  const ringR = (s.r0 + s.r1) / 2;
  for (let i = 0; i < N; i++) {
    const a = (i + 0.5) / N * 2 * Math.PI, ca = Math.sin(a), sa = Math.cos(a);
    for (const [key, rr] of [['ring', ringR], ['moat', moatR]]) {
      const x = s.x + ca * rr, z = s.z + sa * rr;
      if (others.some((q) => inShape(q.shape, x, z))) continue;
      // under the titan's own body: skip (the body hides the ground)
      if (Math.hypot(x - T.x, z - T.z) < 1.3 * R) continue;
      const p = proj(x, z); if (!p || p[0] < 4 || p[1] < 4 || p[0] > rc.width - 4 || p[1] > rc.height - 4) continue;
      pts[key].push(p);
    }
  }
  const c = proj(s.x, s.z);
  const live = W.telegraphs.filter((q) => q.alive && q.owner === 'boss').map((q) => {
    const sh = q.shape, o = { tag: q.tag, style: q.style, k: sh.k, prog: +(q.t / Math.max(1e-6, q.windup)).toFixed(2), fired: q.fired };
    const cc = sh.k === 'capsule' ? [(sh.x0 + sh.x1) / 2, (sh.z0 + sh.z1) / 2] : [sh.x, sh.z];
    o.dCentreH = +(Math.hypot(cc[0] - s.x, cc[1] - s.z) / H).toFixed(2);
    for (const key of ['r', 'r0', 'r1', 'len', 'w', 'rx', 'rz', 'half']) if (sh[key] !== undefined) o[key] = key === 'half' ? +sh[key].toFixed(2) : +(sh[key] / H).toFixed(2);
    return o;
  });
  return { live,
    tag: ring.tag, style: ring.style, windup: ring.windup, t: ring.t, dmg: ring.dmg,
    r0H: s.r0 / H, r1H: s.r1 / H, compTag: comp ? comp.tag : null, compRH: rComp / H, moatWidthH: (s.r0 - rComp) / H,
    RH: R / H, H, rank: T.rank, level: T.level, bossId: b && b.id, phase: b && b.phase, titan: T.id || null,
    dTitanH: Math.hypot(T.x - s.x, T.z - s.z) / H, centrePx: c, pts,
    frameD: W.director && W.director.data ? W.director.data.bossFrameD : null, camDist: Math.hypot(cam.position.x - T.x, cam.position.y, cam.position.z - T.z),
  };
}
"""

HIDE_JS = r"""
(on) => { const sc = window.__BT__.debugCore.scene; const r = sc.getObjectByName('view:telegraphs'); if (!r) return false; r.visible = !on; return true; }
"""
RAF_JS = "() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(res))))"


def pix_diff(pa, pb, pts):
    out = []
    for (x, y) in pts:
        xi, yi = int(round(x)), int(round(y))
        if not (0 <= xi < pa.width and 0 <= yi < pa.height):
            continue
        # 3x3 mean abs diff
        acc = 0.0
        n = 0
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                a = pa.getpixel((min(pa.width - 1, max(0, xi + dx)), min(pa.height - 1, max(0, yi + dy))))
                b = pb.getpixel((min(pb.width - 1, max(0, xi + dx)), min(pb.height - 1, max(0, yi + dy))))
                acc += sum(abs(a[k] - b[k]) for k in range(3)) / 3.0
                n += 1
        out.append(acc / n)
    return out


def stats(v):
    if not v:
        return {"n": 0}
    s = sorted(v)
    return {"n": len(s), "median": round(s[len(s) // 2], 1), "p10": round(s[len(s) // 10], 1), "p90": round(s[(9 * len(s)) // 10], 1),
            "share_gt12": round(sum(1 for x in s if x > 12) / len(s), 2)}


class Run:
    def __init__(self, args):
        self.args = args
        self.sess = None
        self.rows = []

    def log(self, m):
        print("[ring] " + m, flush=True)

    def cheat(self, n, *a):
        ok, v = self.sess.cheat(n, *a)
        if not ok:
            raise RuntimeError("cheat %s%r: %s" % (n, a, v))
        return v

    def fresh(self, biome, titan, seed):
        s = self.sess
        s.release_all()
        s.goto(build_url(self.args.base, dev=1, noslate=1, autostart=1, titan=titan, biome=biome, seed=seed))
        if not s.wait_bt(120):
            raise RuntimeError("__BT__ never appeared")
        ok, scr = s.wait_screen(("play", "slate", "draft"), 120)
        if scr == "slate":
            dismiss_slate(s, 20)
        ok, scr = ensure_play(s, 20)
        if not ok:
            raise RuntimeError("never reached play (%s)" % scr)
        self.cheat("god", True)

    def wait(self, pred_js, timeout_s):
        dl = time.time() + timeout_s
        while time.time() < dl:
            v = self.sess.safe_js(pred_js, default=False)
            if v:
                return True
            if self.sess.screen() in ("draft", "pause"):
                ensure_play(self.sess, 8)
            time.sleep(0.25)
        return False

    def field_home(self, gid, slot, lv):
        if slot > 1:
            self.cheat("gatesOpen", slot - 1)
        self.cheat("level", lv)
        time.sleep(0.3)
        ensure_play(self.sess, 8)
        self.cheat("gateLock", slot)
        if not self.wait("() => { const b = window.__BT__.world.boss; return !!(b && b.alive && b.id === '%s'); }" % gid, 40):
            raise RuntimeError("%s never fielded" % gid)

    def field_v(self, gid):
        self.cheat("endless", True)
        if not self.wait("() => { const W = window.__BT__.world; return !!(W && W.endless && W.titan.rank === 4 && window.__BT__.state().screen === 'play'); }", 90):
            raise RuntimeError("KEEP GOING never reached (Size V)")
        ensure_play(self.sess, 8)
        time.sleep(1.0)
        if gid == "parkade6":
            self.sess.js("() => { const W = window.__BT__.world; if (W.boss && W.boss.alive) W.boss.alive = false; }")
            self.cheat("bossSpawn", gid)
        else:
            ix = [g[0] for g in GATES].index(gid)
            self.sess.js("([ix]) => { const W = window.__BT__.world; if (W.boss && W.boss.alive) W.boss.alive = false; W.gates.rematchSeq = 2 * ix; W.endless.nextBossT = W.t; }", [ix])
        if not self.wait("() => { const b = window.__BT__.world.boss; return !!(b && b.alive && b.id === '%s'); }" % gid, 40):
            raise RuntimeError("%s rematch never fielded" % gid)

    def field_city(self, gid):
        self.cheat("gatesOpen", 3)
        self.cheat("level", 34)
        time.sleep(0.3)
        ensure_play(self.sess, 8)
        self.sess.js("() => { const W = window.__BT__.world; if (W.boss && W.boss.alive) W.boss.alive = false; }")
        self.cheat("bossSpawn", gid)
        if not self.wait("() => { const b = window.__BT__.world.boss; return !!(b && b.alive && b.id === '%s'); }" % gid, 40):
            raise RuntimeError("%s never fielded" % gid)

    def capture(self, name, tag, dash_every, phase_hp):
        s = self.sess
        # wait for the arrival (intro) in real time, then freeze and hunt
        self.wait("() => { const b = window.__BT__.world.boss; return !!(b && b.alive && !(b.introT > 0)); }", 30)
        self.cheat("noSpawns", True)
        self.cheat("killAll")
        if phase_hp > 0:
            self.cheat("gateHp", phase_hp)
        s.js("() => window.__BT__.freeze(true)")
        res = s.js(HUNT_JS, [tag, 30 * 150, dash_every, phase_hp])
        if not res or not res.get("ok"):
            s.js("() => window.__BT__.freeze(false)")
            return {"name": name, "tag": tag, "err": res}
        s.js(RAF_JS)
        time.sleep(0.6)
        g = s.js(GEOM_JS, [res["id"], False])
        pa_p = os.path.join(OUT, name + "_A.png")
        pb_p = os.path.join(OUT, name + "_B_notells.png")
        pc_p = os.path.join(OUT, name + "_C_moat.png")
        s.screenshot(pa_p)
        s.js(HIDE_JS, True)
        s.js(RAF_JS)
        time.sleep(0.3)
        s.screenshot(pb_p)
        time.sleep(0.4)
        pb2_p = os.path.join(OUT, name + "_B2_notells.png")
        s.screenshot(pb2_p)
        s.js(HIDE_JS, False)
        s.js(RAF_JS)
        pa = Image.open(pa_p).convert("RGB")
        pb = Image.open(pb_p).convert("RGB")
        ring_d = pix_diff(pa, pb, (g.get("pts") or {}).get("ring", []))
        moat_d = pix_diff(pa, pb, (g.get("pts") or {}).get("moat", []))
        # noise floor: two frames with the telegraph view hidden (crowds, traffic, debris fx keep moving)
        pb2 = Image.open(pb2_p).convert("RGB")
        moat_n = pix_diff(pb, pb2, (g.get("pts") or {}).get("moat", []))
        ring_n = pix_diff(pb, pb2, (g.get("pts") or {}).get("ring", []))
        try:
            os.remove(pb2_p)
        except OSError:
            pass
        mv = s.js(GEOM_JS, [res["id"], True])
        s.js(RAF_JS)
        time.sleep(0.8)
        s.screenshot(pc_p)
        s.js("() => window.__BT__.freeze(false)")
        g.pop("pts", None)
        row = {"name": name, "tag": tag, "hunt": res, "geom": g, "moved": mv, "ring_diff": stats(ring_d), "moat_diff": stats(moat_d), "moat_noise": stats(moat_n), "ring_noise": stats(ring_n),
               "shots": [pa_p, pb_p, pc_p]}
        self.log("  noise (no tells, 2 frames): moat %s | ring %s" % (row["moat_noise"], row["ring_noise"]))
        self.log("%s %s: ring diff %s | moat diff %s | r0 %.2f r1 %.2f comp %.2f moat %.2f H | P%s rank %s" % (
            name, tag, row["ring_diff"], row["moat_diff"], g.get("r0H", 0), g.get("r1H", 0), g.get("compRH", 0), g.get("moatWidthH", 0),
            g.get("phase"), g.get("rank")))
        return row

    def run(self):
        os.makedirs(OUT, exist_ok=True)
        roads = [self.args.only] if self.args.only else ROADS
        jobs = []
        for road in roads:
            for (gid, slot, lv, tags) in GATES:
                for size in ("home", "V"):
                    for tag in tags:
                        jobs.append((road, gid, slot, lv, size, tag))
        jobs.append(("grideast", "parkade6", 4, 34, "home", "skid:dash"))
        jobs.append(("grideast", "parkade6", 4, 34, "V", "skid:dash"))
        if self.args.match:
            jobs = [j for j in jobs if self.args.match in "%s_%s_%s_%s" % (j[0], j[1], j[4], j[5].replace(":", "-"))]
        if self.args.cases:
            jobs = jobs[: self.args.cases]
        with Session(self.args, "ring") as s:
            self.sess = s
            for (road, gid, slot, lv, size, tag) in jobs:
                name = "%s_%s_%s_%s" % (road, gid, size, tag.replace(":", "-"))
                self.log("== " + name)
                try:
                    self.fresh(road, self.args.titan, 1337)
                    if gid == "parkade6":
                        (self.field_city if size == "home" else self.field_v)(gid)
                    elif size == "home":
                        self.field_home(gid, slot, lv)
                    else:
                        self.field_v(gid)
                    dash_rings = tag.endswith(":dash")
                    # the dash rings need their phase: S1 P3, C2 P2+, SB5 / P6 P1+ (gateHp puts the rig there)
                    phase_hp = {"splash:dash": 0.25, "cordon:dash": 0.55}.get(tag, 0)
                    row = self.capture(name, tag, 1.6 if dash_rings else 0, phase_hp)
                except Exception as e:  # noqa: BLE001
                    row = {"name": name, "tag": tag, "err": str(e).splitlines()[0]}
                    self.log("  ERR " + row["err"])
                row.update({"road": road, "gate": gid, "size": size})
                self.rows.append(row)
                with open(os.path.join(HERE, self.args.json), "w", encoding="utf-8") as f:
                    json.dump({"rows": self.rows, "console_errors": [c for c in s.console if c[0] == "error"][:20],
                               "page_errors": s.page_errors[:20]}, f, indent=1)


def main():
    ap = add_common_args(argparse.ArgumentParser())
    ap.add_argument("--only", default=None)
    ap.add_argument("--cases", type=int, default=0)
    ap.add_argument("--match", default=None)
    ap.add_argument("--json", default="ring_chrome.json")
    ap.add_argument("--titan", default="molo")
    args = ap.parse_args()
    args.no_serve = True
    Run(args).run()


if __name__ == "__main__":
    main()
