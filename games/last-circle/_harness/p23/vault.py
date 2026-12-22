#!/usr/bin/env python
"""w10_vault - the player's vault / climb-over / window climb-through / mantle-onto (W10 vault; player.js vaultTry / vaultStep).

A PRACTICE match per map (ashgrid, isla_viva by default), loop frozen, every frame stepped. Real map spots are picked by THIS probe
from the map's own data, independently of the game's classifier:
  window  a ground-floor window of a house (map.houses[].windows: sill / head / width / outward normal); approached from outside
  low     a box collider standing on the terrain, top 0.7-1.2 m, <= 0.6 m thick, >= 1.2 m long, clear ground beyond
  tall    a box collider on the terrain, top 1.5-2.1 m, <= 0.5 m thick (a fence / gate / wall panel), clear ground beyond
  high    a box collider on the terrain, top 1.35-2.1 m, >= 1.2 m deep both ways, nothing above its top (standing room)
  wall    CONTROL: a house's exterior wall (no window / door within 1.6 m), 3+ m tall: Space must NOT vault
Each spot's swept corridor (approach + crossing + landing, +-(r + 0.1) wide, to the top + 2 m) holds no other collider, the start
and the landing are flat ground (|dy| <= 0.3 m) - so a refusal by the game there is the game's fault.
For each spot the human starts 1.3 m from the face (capsule surface), facing it; KeyW is held for real; once the capsule surface
is within 0.8 m of the face, Space is pressed for real (keyboard events), then frames are stepped to the end of the move.
Rows per map and class (ALL spots of the class must pass; >= 1 spot each):
  fires        the right move fired (window -> window; low -> low1 | low2; tall -> fence; high -> onto | high); control: none
  ends         the player ends on the far side (past the far face + r - 5 cm, on the ground beyond within 0.3 m) or on top (y = top +- 5 cm)
  capsule      on EVERY frame of the move the capsule (player radius, feet y, the move's declared body height - the path table's hb)
               overlaps no collider (this probe's own AABB test, 1 cm tolerance; ramps as boxes) and is not under the terrain
  time         the move's duration is inside its band: low / window 0.45-1.10 s, onto / high 0.70-1.40 s, fence 1.0-2.1 s
  weight       the summed effective weight of the running full-body actions >= 0.98 on every frame of the move
  camera       camera frame-to-frame: step <= 0.30 m and the change of step (2nd difference) <= 0.06 m on every frame
               (player_camwall's measure: frame-to-frame lens motion)
  lens         (added 12-21, W10 vault cam) the ACTUAL lens - wall pull-in INCLUDED - steps <= 0.35 m frame to frame over the move
               (+-10 frames) and its near-plane sphere (0.1 m) is inside no box collider on any of those frames
  fence body   (added 12-21, W10 tall fence) tall fences only: a hand bone on the top (within -5/+15 cm, plan within 15 cm) >= 6
               frames; while the drawn body stands on the top no foot over it hovers > 8 cm and no frame is unsupported; the
               drawn hips' velocity changes <= 2.0 m/s frame to frame (3 frames before the move to 2 after; landing touchdown excluded)
  high body    (added 12-21, W10 high mantle) "high" mantles only: a hand bone on the top (as fence body) >= 6 frames; 0 DANGLING
               frames: from take-off (the lowest foot 15 cm over the start ground) to the end, a frame dangles when no hand is on
               the top and no foot (toe / foot bone) is within 15 cm of the box in plan at most 8 cm over the top (on the face or
               on the top); the drawn hips' velocity changes <= 2.0 m/s frame to frame (as fence body)
  control      wall spots: Space at a plain wall does not vault (stats.taken unchanged)
  errors       0 page / console errors, 0 failed requests
--plant low-arc serves player.js with the path's rise at 30 % and the path check off: the capsule row MUST FAIL.
--plant cam-snap serves player.js with the vault pull-in anticipation off (the old 4 m snap at the wall plane): the lens row MUST FAIL.
--plant fence-old serves player.js with the pre-12-21 tall fence (stretched climb + two slides over the top, gun-hold arms over
  the takes, the trigger frame standing still): the fence body row MUST FAIL.
--plant high-old serves player.js with the pre-12-21 high mantle (climb_wall through vSeg "onto", the trigger frame standing
  still): the high body row MUST FAIL (ashgrid has the "high" spots; isla_viva's high-class spots are "onto").
--shots DIR saves a chase-camera picture strip per move (6 frames) and skin (--skins), for the look review.
Exit 0 pass / 1 fail / 2 could-not-judge.
    python _harness/p23/vault.py --disk
    python _harness/p23/vault.py --disk --plant low-arc --maps ashgrid       # MUST FAIL (capsule)
"""
from __future__ import annotations

import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import p23lib as L  # noqa: E402
C = L.C

PLAYER_REL = "runtime/3d/royale/player.js"
PLANTS = {
    "low-arc": [
        ("else if (t <= tA) { g = g0 + (gA - g0) * (f - fS) / Math.max(1e-3, fA - fS); y = y0 + l * (H - y0); }",
         "else if (t <= tA) { g = g0 + (gA - g0) * (f - fS) / Math.max(1e-3, fA - fS); y = y0 + 0.3 * l * (H - y0); }"),
        ("else if (t <= tB) { g = gA + (gB - gA) * (f - fA) / Math.max(1e-3, fB - fA); y = H; }",
         "else if (t <= tB) { g = gA + (gB - gA) * (f - fA) / Math.max(1e-3, fB - fA); y = y0 + 0.3 * (H - y0); }"),
        ("if (i > 0 && vaultCapsuleHits(W, P.x[i], P.z[i], P.y[i], P.hb[i]))", "if (false)"),
    ],
    # the pre-12-21 camera: no anticipation of the wall crossing and no window trail (the pull-in snaps in at the wall plane)
    "cam-snap": [
        ("if (!snapped && focus._vault && focus._vault.P && focus._vault.P.x && focus._vault.kind !== \"window\"", "if (false && !snapped && focus._vault && focus._vault.P && focus._vault.P.x && focus._vault.kind !== \"window\""),
        ("camWall(W, cam, focus, dt, camSnapped); vaultCamTrail(W, cam, focus, dt, camSnapped); }", "camWall(W, cam, focus, dt, camSnapped); }"),
    ],
    # the pre-12-21 tall fence: climb_wall's lift stretched to the fence then two capsule slides over the top (vSeg), the gun-hold
    # arm pose over the vault takes, and the trigger frame standing still
    "fence-old": [
        ("vFence(P, 0, a.vel.x * fx + a.vel.z * fz, sF, sFar, gA, gB, y0, H, yEnd);",
         "const gM = Math.max(gA, (sF + sFar) / 2); vSeg(P, \"climb_wall\", VAULT_RATE.fence_up, \"up\", 0, gA, gM, y0, H, H, 1); "
         "vSeg(P, \"fence_drop\", VAULT_RATE.fence_down, \"down\", gM, gM, gB, H, H, yEnd, 1);"),
        ("else if (a._vault) mode = null;", "else if (false) mode = null;"),
        ("if (a._vault && a._vault.kind === \"fence\") vaultStep(W, a, dt);", ""),
    ],
    # the pre-12-21 high mantle: climb_wall run through vSeg "onto" (a capsule rise and crossing that never knew the take's
    # contacts: after the xz0 rebake the body hangs short of the face, feet dangling), and the trigger frame standing still
    "high-old": [
        ("vHigh(P, 0, a.vel.x * fx + a.vel.z * fz, sF, gA, sF + r + 0.03, y0, H);",
         "vSeg(P, \"climb_wall\", VAULT_RATE.high, \"onto\", 0, gA, gB, y0, H, H, 1, 0.9);"),
        ("if (a._vault && a._vault.kind === \"high\") vaultStep(W, a, dt);", ""),
    ],
}
PLANT_ROW = {"low-arc": "capsule", "cam-snap": "lens", "fence-old": "fence body", "high-old": "high body"}
BANDS = {"low1": (0.45, 1.10), "low2": (0.45, 1.10), "window": (0.45, 1.10), "onto": (0.70, 1.40), "high": (0.70, 1.40), "fence": (1.0, 2.1)}
EXPECT = {"window": ("window",), "low": ("low1", "low2"), "tall": ("fence",), "high": ("onto", "high"), "wall": ()}

# the probe's OWN geometry (never the game's vault helpers)
GEOM_JS = r"""() => {
  const W = window.__LC__.W, M = W.map, K = W.SIM, R = K.PLAYERK.radius;
  const tmp = [];
  const boxesNear = (x, z, rad, y0, y1) => M.queryColliders(x, z, rad, tmp, y0, y1).filter((c) => !c.dead);
  // capsule (feet y, height h) vs every collider: 1 cm tolerance; ramps as their boxes
  const hit = (x, z, y, h, skip) => {
    if (y < M.heightAt(x, z) - 0.05) return 'terrain';
    for (const c of boxesNear(x, z, R + 0.2, y, y + h)) {
      if (c === skip) continue;
      if (c.maxY <= y + 0.01 || c.minY >= y + h - 0.01) continue;
      const ex = x - Math.max(c.minX, Math.min(x, c.maxX)), ez = z - Math.max(c.minZ, Math.min(z, c.maxZ));
      if (ex * ex + ez * ez < (R - 0.01) * (R - 0.01)) return [c.minX, c.minY, c.minZ, c.maxX, c.maxY, c.maxZ].map((v) => +v.toFixed(2));
    }
    return null;
  };
  // the lens's near-plane sphere (0.1 m) vs every box collider: the box or null
  const lensHit = (x, y, z) => {
    for (const c of M.queryColliders(x, z, 0.4, [], y - 0.2, y + 0.2)) {
      if (c.dead || c.kind !== 'box') continue;
      const ex = x - Math.max(c.minX, Math.min(x, c.maxX)), ey = y - Math.max(c.minY, Math.min(y, c.maxY)), ez = z - Math.max(c.minZ, Math.min(z, c.maxZ));
      if (ex * ex + ey * ey + ez * ez < 0.01) return [c.minX, c.minY, c.minZ, c.maxX, c.maxY, c.maxZ].map((v) => +v.toFixed(2));
    }
    return null;
  };
  window.__VG__ = { W, M, K, R, hit, boxesNear, lensHit };
  return { R };
}"""

SPOTS_JS = r"""([want, maxPer]) => {
  const { W, M, R, hit, boxesNear } = window.__VG__;
  const out = { window: [], low: [], tall: [], high: [], wall: [], why: {} };
  const no = (k) => { out.why[k] = (out.why[k] || 0) + 1; };
  const wy = M.waterY;
  // corridor: from the start to the landing, +-(R + 0.1), feet .. top + 2: only `obst` (and, for a window, the house's wall pieces) inside
  const corridorClear = (sx, sz, fx, fz, len, y0, yTop, obst, wallOk) => {
    const lat = R + 0.1;
    for (let s = 0; s <= len; s += 0.2) for (const o of [-lat, 0, lat]) {
      const x = sx + fx * s - fz * o, z = sz + fz * s + fx * o;
      for (const c of boxesNear(x, z, 0.25, y0 + 0.2, yTop + 2)) {
        if (c === obst || (wallOk && wallOk(c))) continue;
        if (x > c.minX - 0.05 && x < c.maxX + 0.05 && z > c.minZ - 0.05 && z < c.maxZ + 0.05 && c.maxY > y0 + 0.2 && c.minY < yTop + 2) return false;
      }
    }
    return true;
  };
  const flat = (x, z, y) => Math.abs(M.heightAt(x, z) - y) <= 0.3 && M.heightAt(x, z) > wy + 0.5;
  // --- box classes
  const cols = M.colliders.filter((c) => c.kind === 'box' && !c.dead);
  cols.sort((a, b) => (a.minX - b.minX) || (a.minZ - b.minZ));
  for (const c of cols) {
    const cx = (c.minX + c.maxX) / 2, cz = (c.minZ + c.maxZ) / 2, g = M.heightAt(cx, cz);
    if (c.minY > g + 0.15 || g < wy + 0.5) continue;
    const dx = c.maxX - c.minX, dz = c.maxZ - c.minZ, h = c.maxY - g, thin = Math.min(dx, dz), len = Math.max(dx, dz);
    let cls = null;
    if (h >= 0.7 && h <= 1.15 && thin <= 0.6 && len >= 0.8) cls = 'low';
    else if (h >= 1.5 && h <= 2.1 && thin <= 0.5 && len >= 0.8) cls = 'tall';
    else if (h >= 1.35 && h <= 2.1 && thin >= 1.2 && len <= 6) cls = 'high';
    if (!cls || !want.includes(cls) || out[cls].length >= maxPer) continue;
    no(cls + ':candidates');
    // approach across the thin axis (high: across the X faces), from both sides
    const acrossX = cls === 'high' ? true : dx < dz;
    for (const sgn of [1, -1]) {
      if (out[cls].length >= maxPer) break;
      const fx = acrossX ? sgn : 0, fz = acrossX ? 0 : sgn;
      const face = acrossX ? (sgn > 0 ? c.minX : c.maxX) : (sgn > 0 ? c.minZ : c.maxZ);
      const far = acrossX ? (sgn > 0 ? c.maxX : c.minX) : (sgn > 0 ? c.maxZ : c.minZ);
      const mid = acrossX ? cz : cx;
      const sDist = R + 1.3;
      const sx = acrossX ? face - fx * sDist : mid, sz = acrossX ? mid : face - fz * sDist;
      const y0 = M.heightAt(sx, sz);
      if (!flat(sx, sz, g)) { no(cls + ':start-not-flat'); continue; }
      if (hit(sx, sz, y0, 1.8)) { no(cls + ':start-blocked'); continue; }

      const depth = Math.abs(far - face);
      // the same obstacle continued (a fence / wall run of collinear pieces: the same extent across the approach, the same top)
      const run = (q) => (acrossX ? Math.abs(q.minX - c.minX) < 0.1 && Math.abs(q.maxX - c.maxX) < 0.1 : Math.abs(q.minZ - c.minZ) < 0.1 && Math.abs(q.maxZ - c.maxZ) < 0.1) &&
                         Math.abs(q.maxY - c.maxY) < 0.15;
      if (cls !== 'high' && depth > 0.6) { no(cls + ':deep'); continue; }
      if (cls === 'high') {
        const tx = acrossX ? face + fx * (R + 0.15) : mid, tz = acrossX ? mid : face + fz * (R + 0.15);
        if (hit(tx, tz, c.maxY, 1.8, null)) continue;
        if (!corridorClear(sx, sz, fx, fz, sDist + R + 0.2, y0, c.maxY, c)) continue;
        out[cls].push({ cls, start: [sx, y0, sz], dir: [fx, fz], face: sDist, far: sDist + depth, top: c.maxY, box: [c.minX, c.minY, c.minZ, c.maxX, c.maxY, c.maxZ] });
      } else {
        const lx = sx + fx * (sDist + depth + R + 1.0), lz = sz + fz * (sDist + depth + R + 1.0);
        if (!flat(lx, lz, g) || hit(lx, lz, M.heightAt(lx, lz), 1.8)) { no(cls + ':landing'); continue; }
        if (!corridorClear(sx, sz, fx, fz, sDist + depth + R + 1.4, y0, c.maxY, c, run)) { no(cls + ':corridor'); continue; }
        out[cls].push({ cls, start: [sx, y0, sz], dir: [fx, fz], face: sDist, far: sDist + depth, top: c.maxY, box: [c.minX, c.minY, c.minZ, c.maxX, c.maxY, c.maxZ] });
      }
    }
  }
  // --- windows (ground floor, approached from outside) and the wall control
  const H = M.houses || [];
  for (const hs of H) {
    if (out.window.length >= maxPer && out.wall.length >= maxPer) break;
    for (const w of (hs.windows || [])) {
      if (w.floor !== 0) continue;
      const fx = -w.nx, fz = -w.nz;                       // facing in
      // outside: 0.12 m half wall + R + 1.3 m from the wall's outer face
      const sDist = R + 1.3, wallOut = 0.15;
      const sx = w.x - fx * (wallOut + sDist), sz = w.z - fz * (wallOut + sDist);
      const y0 = M.heightAt(sx, sz), h = w.sill - y0;
      if (want.includes('window') && out.window.length < maxPer && h >= 0.75 && h <= 1.4 && flat(sx, sz, y0) && !hit(sx, sz, y0, 1.8)) {
        // inside: the room floor (sill - 1.2) 1.2 m past the wall must hold a standing capsule
        const fy = w.sill - 1.2, ix = w.x + fx * (0.15 + R + 0.6), iz = w.z + fz * (0.15 + R + 0.6);
        if (!hit(ix, iz, fy, 1.8) && fy >= y0 - 0.3 && fy <= y0 + 0.6) {
          const lat = w.axis === 'x' ? [1, 0] : [0, 1];
          // the approach corridor (outside) holds nothing but the wall
          const wallOk = (c) => Math.abs((w.axis === 'x' ? (c.minZ + c.maxZ) / 2 : (c.minX + c.maxX) / 2) - (w.axis === 'x' ? w.z : w.x)) < 0.4;
          if (corridorClear(sx, sz, fx, fz, sDist + 0.3, y0, w.sill, null, wallOk))
            out.window.push({ cls: 'window', start: [sx, y0, sz], dir: [fx, fz], face: sDist, far: sDist + 0.3, top: w.sill, landY: fy, id: w.id });
        }
      }
      if (want.includes('wall') && out.wall.length < maxPer) {
        for (const off of [2.6, -2.6]) {
          const ax = w.axis === 'x' ? 1 : 0, az = 1 - ax;
          const wx = w.x + ax * off, wz = w.z + az * off;
          if ((hs.windows || []).some((o) => o.floor === 0 && Math.hypot(o.x - wx, o.z - wz) < 1.6)) continue;
          if ((hs.doors || []).some((d) => Math.hypot((d.x || 0) - wx, (d.z || 0) - wz) < 2.0)) continue;
          const qx = wx - fx * (wallOut + sDist), qz = wz - fz * (wallOut + sDist), qy = M.heightAt(qx, qz);
          if (!flat(qx, qz, qy) || hit(qx, qz, qy, 1.8)) continue;
          // a wall: the capsule 0.05 m past the outer face is blocked from 0.6 to 2.6 m
          const px = wx - fx * (wallOut - 0.05 - R), pz = wz - fz * (wallOut - 0.05 - R);
          if (!hit(px, pz, qy + 0.6, 2.0)) continue;
          out.wall.push({ cls: 'wall', start: [qx, qy, qz], dir: [fx, fz], face: sDist, far: sDist, top: null, id: w.id + '@' + off });
          break;
        }
      }
    }
  }
  return out;
}"""

# one move: teleport, face the obstacle, the recorder on (a kernel updater: one sample per stepped frame)
SETUP_JS = r"""(sp) => {
  const { W, R, hit, lensHit } = window.__VG__, p = W.player;
  const yaw = Math.atan2(-sp.dir[0], -sp.dir[1]);
  p.pos.set(sp.start[0], sp.start[1], sp.start[2]); p.obj.position.copy(p.pos); if (p._pp) p._pp.copy(p.pos);
  p.vel.set(0, 0, 0); p.onGround = true; p.hp = 100; p.shield = 100; p._landT = 0;
  p.input.yaw = yaw; p.input.pitch = -0.1; p.yaw = yaw; p.pitch = -0.1;
  const st = W._playerProbe.vault().stats;
  window.__VREC__ = { taken0: st.taken, rows: [], on: true };
  const rec = window.__VREC__;
  // (12-21 fence) the drawn hands / feet in world space (the mixer has run this frame; matrices refreshed here)
  const vBones = () => {
    if (!p.rig || !p.rig.scene) return null;
    if (!p.__vb) { p.__vb = {}; p.rig.scene.traverse((o) => { if (o.isBone) { const m = /^(?:mixamorig:?)?(Hips|LeftHand|RightHand|LeftToeBase|RightToeBase|LeftFoot|RightFoot)$/.exec(o.name); if (m && !p.__vb[m[1]]) p.__vb[m[1]] = o; } }); }
    p.rig.scene.updateMatrixWorld(true);
    const o = {}, v = new p.obj.position.constructor();
    for (const k in p.__vb) { p.__vb[k].getWorldPosition(v); o[k] = [v.x, v.y, v.z]; }
    return o;
  };
  if (!window.__VREC_FN__) {
    window.__VREC_FN__ = () => {
      const r = window.__VREC__; if (!r || !r.on) return;
      const V = p._vault, cam = W.camera.position;
      let wsum = 0;
      const base = new Set(Object.values(p.clips || {}).filter(Boolean));
      if (p.rig && p.rig.actions) for (const [clip, act] of (p.rig.actions instanceof Map ? p.rig.actions : Object.entries(p.rig.actions).map(([k, v]) => [k, v]))) {
        if (act && act.isScheduled && act.isScheduled() && (base.has(clip) || base.has(act.getClip && act.getClip()))) wsum += act.getEffectiveWeight();
      }
      let hb = null, hitc = null;
      if (V && V.P && V.P.hb) {
        const i = Math.min(V.P.hb.length - 1, Math.max(0, Math.round(V.e / (1 / 60))));
        hb = Math.max(V.P.hb[i], V.P.hb[Math.max(0, i - 1)], V.P.hb[Math.min(V.P.hb.length - 1, i + 1)]);
        hitc = hit(p.pos.x, p.pos.z, p.pos.y, hb);
      }
      // the FREE boom: the lens minus the wall pull-in's own offset (W._camWall.ox/oy/oz)
      const cw = W._camWall || {};
      r.rows.push({ t: W.t, live: !!V, kind: V ? V.kind : null, x: p.pos.x, y: p.pos.y, z: p.pos.z, hb, hit: hitc, w: wsum, anim: p.anim,
                    cx: cam.x, cy: cam.y, cz: cam.z, fx: cam.x - (cw.ox || 0), fy: cam.y - (cw.oy || 0), fz: cam.z - (cw.oz || 0), pulled: !!cw.pulled, mt: p.mantleT,
                    lh: lensHit(cam.x, cam.y, cam.z), at: (() => { const c = p.clips && p.clips[p.anim], act = c && p.rig && p.rig.actions[c]; return act ? +act.time.toFixed(3) : null; })(), bn: vBones(), rx: p.obj.position.x, ry: p.obj.position.y, rz: p.obj.position.z, py: V && V.P ? V.P.y[Math.min(V.P.y.length - 1, Math.round(V.e / (1 / 60)))] : null });
    };
    W.kernel._updaters.push(window.__VREC_FN__);
  }
  return { yaw };
}"""

SIDE_JS = r"""(sp) => {
  const W = window.__LC__.W, cam = W.camera, b = sp.box;
  const cx = (b[0] + b[3]) / 2, cz = (b[2] + b[5]) / 2, px = W.player.pos;
  // the point on the obstacle's axis line nearest the player, viewed from its right side
  const ax = sp.dir[0], az = sp.dir[1], t = (px.x - cx) * ax + (px.z - cz) * az;
  const fx = cx + ax * t * 0.5, fz = cz + az * t * 0.5, y = b[4] + 0.2;
  const pos = cam.position.clone(), q = cam.quaternion.clone(), k = W.kernel;
  // a render only (no frame stepped: the recorder sees nothing), then the chase camera back
  cam.position.set(fx + az * 4.5, y + 0.4, fz - ax * 4.5); cam.lookAt(fx, y - 0.3, fz); cam.updateMatrixWorld();
  if (k.composer) k.composer.render(0); else k.renderer.render(k.scene, cam);
  cam.position.copy(pos); cam.quaternion.copy(q); cam.updateMatrixWorld();
  return 1;
}"""

DIST_JS = r"""(sp) => { const p = window.__LC__.W.player; return (p.pos.x - sp.start[0]) * sp.dir[0] + (p.pos.z - sp.start[2]) * sp.dir[1]; }"""

EVAL_JS = r"""(sp) => {
  const { W, M, R } = window.__VG__, p = W.player, r = window.__VREC__;
  r.on = false;
  const probe = W._playerProbe.vault(), st = probe.stats;
  const taken = st.taken - r.taken0;
  const live = r.rows.filter((q) => q.live);
  const kind = live.length ? live[0].kind : null;
  const done = probe.done;
  const hits = live.filter((q) => q.hit).map((q) => ({ t: +q.t.toFixed(3), y: +q.y.toFixed(2), hb: q.hb, hit: q.hit })).slice(0, 4);
  const wmin = live.length ? Math.min(...live.map((q) => q.w)) : null;
  // camera: frame-to-frame over the move (+ 10 frames each side)
  const i0 = Math.max(0, r.rows.indexOf(live[0]) - 10), i1 = live.length ? Math.min(r.rows.length, r.rows.indexOf(live[live.length - 1]) + 11) : 0;
  const cr = r.rows.slice(i0, i1);
  const camM = (kx, ky, kz) => {
    let maxStep = 0, maxJerk = 0, prev = null;
    for (let i = 1; i < cr.length; i++) {
      const d = [cr[i][kx] - cr[i - 1][kx], cr[i][ky] - cr[i - 1][ky], cr[i][kz] - cr[i - 1][kz]];
      maxStep = Math.max(maxStep, Math.hypot(...d));
      if (prev) maxJerk = Math.max(maxJerk, Math.hypot(d[0] - prev[0], d[1] - prev[1], d[2] - prev[2]));
      prev = d;
    }
    return { maxStep: +maxStep.toFixed(3), maxJerk: +maxJerk.toFixed(3) };
  };
  const boom = camM('fx', 'fy', 'fz'), lens = camM('cx', 'cy', 'cz'), pulledFrames = cr.filter((q) => q.pulled).length;
  const lensHits = cr.filter((q) => q.lh).map((q) => ({ t: +q.t.toFixed(3), lens: [q.cx, q.cy, q.cz].map((v) => +v.toFixed(2)), box: q.lh }));
  // where the move ended (the first frame after it; along the approach axis from the start)
  const li = live.length ? r.rows.indexOf(live[live.length - 1]) : -1, er = li >= 0 ? r.rows[Math.min(r.rows.length - 1, li + 1)] : { x: p.pos.x, y: p.pos.y, z: p.pos.z };
  const s = (er.x - sp.start[0]) * sp.dir[0] + (er.z - sp.start[2]) * sp.dir[1];
  let g = M.heightAt(er.x, er.z);
  for (const c of window.__VG__.boxesNear(er.x, er.z, R + 0.2, er.y - 3, er.y + 0.06)) {
    const ex = er.x - Math.max(c.minX, Math.min(er.x, c.maxX)), ez = er.z - Math.max(c.minZ, Math.min(er.z, c.maxZ));
    if (ex * ex + ez * ez < R * R && c.maxY <= er.y + 0.05 && c.maxY > g) g = c.maxY;
  }
  // (12-21) the move's rows (3 frames before it to 2 after) and the frame-to-frame velocity change of a point over them; the
  // touchdown frame (the first frame the point stops falling onto the far side) is an impact, not a hitch: excluded
  const bodySeg = () => { const a = r.rows.indexOf(live[0]), z = r.rows.indexOf(live[live.length - 1]); return r.rows.slice(Math.max(0, a - 3), Math.min(r.rows.length, z + 3)); };
  const contOf = (seg, kx, ky, kz) => {
    let maxDv = 0, maxV = 0, at = null, pv = null, td = false;
    for (let i = 1; i < seg.length; i++) {
      const p0 = seg[i - 1], p1 = seg[i], dtt = Math.max(1e-4, p1.t - p0.t);
      const v = [(p1[kx] - p0[kx]) / dtt, (p1[ky] - p0[ky]) / dtt, (p1[kz] - p0[kz]) / dtt];
      maxV = Math.max(maxV, Math.hypot(...v));
      if (pv) {
        const past = ((p1[kx] - sp.start[0]) * sp.dir[0] + (p1[kz] - sp.start[2]) * sp.dir[1]) > sp.far;
        const touch = !td && past && pv[1] < -1.0 && v[1] > pv[1] + 1.0 && p1.y <= sp.start[1] + 0.5;
        if (touch) td = true;
        else { const d = Math.hypot(v[0] - pv[0], v[1] - pv[1], v[2] - pv[2]); if (d > maxDv) { maxDv = d; at = +p1.t.toFixed(3); } }
      }
      pv = v;
    }
    return { maxDv: +maxDv.toFixed(2), dvAt: at, maxV: +maxV.toFixed(2) };
  };
  // (12-21 fence) body continuity over the top: hands on the top, feet on it (not hovering) while the path stands there, and
  // the capsule's velocity never jumps frame to frame (from the frame before the move to the frame after it)
  let fence = null;
  if (kind === 'fence' && sp.box) {
    const [x0, , z0, x1, top, z1] = sp.box, M2 = 0.15;
    const over = (q, m) => q[0] > x0 - m && q[0] < x1 + m && q[2] > z0 - m && q[2] < z1 + m;
    let handFrames = 0, onTop = 0, floatF = 0, maxGap = -9, minGap = 9, unsupported = 0;
    for (const q of live) {
      const b = q.bn; if (!b) continue;
      const hands = ['LeftHand', 'RightHand'].map((k) => b[k]).filter(Boolean);
      const feet = ['LeftToeBase', 'RightToeBase', 'LeftFoot', 'RightFoot'].map((k) => b[k]).filter(Boolean);
      const hc = hands.some((h) => h[1] >= top - 0.05 && h[1] <= top + 0.15 && over(h, M2));
      if (hc) handFrames++;
      if (q.ry >= top - 0.01) {
        onTop++;
        const fo = feet.filter((f) => over(f, M2));
        const low = fo.length ? Math.min(...fo.map((f) => f[1])) : null;
        if (low != null) { const g = low - top; maxGap = Math.max(maxGap, g); minGap = Math.min(minGap, g); if (g > 0.08) floatF++; }
        if ((low == null || low - top > 0.08) && !hc) unsupported++;
      }
    }
    const seg = bodySeg();
    // the DRAWN body (its hips bone: what the player sees; the capsule may be offset from it during the move) and the capsule;
    // the touchdown frame (the first frame the drawn root stops falling onto the far side) is an impact, not a hitch: excluded
    const cont = (kx, ky, kz) => contOf(seg, kx, ky, kz);
    for (const q of seg) { const h = q.bn && q.bn.Hips; q.hx = h ? h[0] : q.rx; q.hy = h ? h[1] - 0.9 : q.ry; q.hz = h ? h[2] : q.rz; }
    const dr = cont('hx', 'hy', 'hz'), cap = cont('x', 'y', 'z');
    fence = { handFrames, onTop, floatF, unsupported, maxGap: +maxGap.toFixed(3), minGap: +minGap.toFixed(3), maxDv: dr.maxDv, dvAt: dr.dvAt, maxV: dr.maxV, capsule: cap };
  }
  // (12-21 high mantle) hands on the top; from take-off (the lowest foot 15 cm over the start ground) to the end every frame has
  // a support: a hand on the top, or a foot ON the face (within 15 cm of the box in plan, not above the top + 8 cm), or a foot
  // on the top (over it, <= 8 cm above it) - a body hanging off the face or hovering over the top is "dangling"; the drawn hips'
  // velocity change frame to frame as for the fence
  let high = null;
  if (kind === 'high' && sp.box) {
    const [x0, , z0, x1, top, z1] = sp.box;
    const plan = (q) => Math.hypot(Math.max(x0 - q[0], 0, q[0] - x1), Math.max(z0 - q[2], 0, q[2] - z1));
    let handFrames = 0, dangling = 0, takeoff = false, dangAt = null, maxDangGap = 0;
    for (const q of live) {
      const b = q.bn; if (!b) continue;
      const hands = ['LeftHand', 'RightHand'].map((k) => b[k]).filter(Boolean);
      const feet = ['LeftToeBase', 'RightToeBase', 'LeftFoot', 'RightFoot'].map((k) => b[k]).filter(Boolean);
      const hc = hands.some((h) => h[1] >= top - 0.05 && h[1] <= top + 0.15 && plan(h) <= 0.15);
      if (hc) handFrames++;
      if (!feet.length) continue;
      const low = Math.min(...feet.map((f) => f[1]));
      if (!takeoff && low > sp.start[1] + 0.15) takeoff = true;
      if (!takeoff) continue;
      const fs = feet.some((f) => (plan(f) <= 0.15 && f[1] <= top + 0.08));
      if (!fs && !hc) { dangling++; if (dangAt == null) dangAt = +q.t.toFixed(3); maxDangGap = Math.max(maxDangGap, Math.min(...feet.map(plan))); }
    }
    const seg = bodySeg();
    for (const q of seg) { const h = q.bn && q.bn.Hips; q.hx = h ? h[0] : q.rx; q.hy = h ? h[1] - 0.9 : q.ry; q.hz = h ? h[2] : q.rz; }
    const dr = contOf(seg, 'hx', 'hy', 'hz'), cap = contOf(seg, 'x', 'y', 'z');
    high = { handFrames, dangling, dangAt, maxDangGap: +maxDangGap.toFixed(3), maxDv: dr.maxDv, dvAt: dr.dvAt, maxV: dr.maxV, capsule: cap };
  }
  return { fence, high, taken, kind, frames: live.length, dur: done ? +done.dur.toFixed(3) : null, doneKind: done ? done.kind : null, last: st.last,
           hits, nHit: live.filter((q) => q.hit).length, wmin: wmin == null ? null : +wmin.toFixed(3), cam: boom, lens, pulledFrames, nLensHit: lensHits.length, lensHits: lensHits.slice(0, 4),
           end: { s: +s.toFixed(2), y: +er.y.toFixed(3), ground: +g.toFixed(3) }, anims: [...new Set(live.map((q) => q.anim))] };
}"""


def run_move(s, sp, sprint=False, shots=None):
    s.js(SETUP_JS, sp)
    s.step_frames(8, 1 / 60, render=bool(shots))
    keys = ["KeyW"] + (["ShiftLeft"] if sprint else [])
    for k in keys:
        s.page.keyboard.down(k)
    pressed = False
    try:
        for _ in range(90):
            s.step_frames(1, 1 / 60, render=bool(shots))
            if s.js(DIST_JS, sp) >= sp["face"] - 0.8 - (0.6 if sprint else 0):
                s.page.keyboard.down("Space")
                s.step_frames(1, 1 / 60, render=bool(shots))
                s.page.keyboard.up("Space")
                pressed = True
                break
        if shots:
            n = 0
            for i in range(170):
                s.step_frames(1, 1 / 60, render=True)
                live = s.js("() => !!window.__LC__.W.player._vault")
                if i % 6 == 0 and n < 16 and live:
                    s.screenshot(os.path.join(shots, "f%02d.png" % n))
                    if sp.get("box"):
                        # (12-21) the same frame from the SIDE: 4.5 m off the move's axis, level with the top, looking at the obstacle
                        s.js(SIDE_JS, sp)
                        s.screenshot(os.path.join(shots, "s%02d.png" % n))
                    n += 1
                if not live and i > 8:
                    break
        else:
            for _ in range(20):
                s.step_frames(10, 1 / 60, render=False)
                if not s.js("() => !!window.__LC__.W.player._vault"):
                    break
    finally:
        for k in keys:
            s.page.keyboard.up(k)
    s.step_frames(4, 1 / 60, render=False)
    res = s.js(EVAL_JS, sp)
    res["pressed"] = pressed
    return res


def judge(v, mid, cls, sp, r):
    tag = "%s %s %s" % (mid, cls, sp.get("id") or [round(x, 1) for x in sp["start"]])
    if cls == "wall":
        v.check("%s: control - Space at a plain wall does not vault" % tag, r["pressed"] and r["taken"] == 0, {k: r[k] for k in ("pressed", "taken", "kind", "last")}, "0 taken")
        return
    if not r["pressed"]:
        v.cnj("%s: fires" % tag, "the capsule never reached the press distance (held W did not bring it within 0.8 m of the face)")
        return
    want = EXPECT[cls]
    v.check("%s: fires the right move (%s)" % (tag, "|".join(want)), r["taken"] == 1 and r["kind"] in want, {k: r[k] for k in ("taken", "kind", "last", "anims")}, "|".join(want))
    if r["taken"] != 1:
        return
    e = r["end"]
    if cls in ("high",):
        ok = abs(e["y"] - sp["top"]) <= 0.05 and sp["face"] < e["s"]
    else:
        okY = abs(e["y"] - e["ground"]) <= 0.05 and e["y"] >= sp["start"][1] - 2.5
        ok = e["s"] >= sp["far"] + 0.45 - 0.05 and okY
    v.check("%s: ends %s" % (tag, "on top" if cls == "high" else "on the far side, standing on a support (+-5 cm; ground or a top within the capsule)"), ok, {"end": e, "face": round(sp["face"], 2), "far": round(sp["far"], 2), "top": sp["top"]})
    v.check("%s: capsule never inside a collider (%d frames)" % (tag, r["frames"]), r["nHit"] == 0 and r["frames"] > 0, {"nHit": r["nHit"], "hits": r["hits"]}, "0")
    lo, hi = BANDS.get(r["kind"], (0, 0))
    v.check("%s: time %.2f s within %.2f-%.2f s" % (tag, r["dur"] or -1, lo, hi), r["dur"] is not None and lo <= r["dur"] <= hi, {"dur": r["dur"]})
    v.check("%s: mixer weight >= 0.98 every frame" % tag, r["wmin"] is not None and r["wmin"] >= 0.98, {"wmin": r["wmin"]})
    v.check("%s: camera smooth - the boom (wall pull-in factored out) steps <= 0.30 m and its step changes <= 0.06 m frame to frame" % tag,
            r["cam"]["maxStep"] <= 0.30 and r["cam"]["maxJerk"] <= 0.06, {"boom": r["cam"], "lens": r["lens"], "pulledFrames": r["pulledFrames"]})
    # (added 12-21, W10 vault cam) the lens the player SEES, wall pull-in included: no snap, never inside a collider
    v.check("%s: lens - the ACTUAL camera lens (wall pull-in included) steps <= 0.35 m frame to frame and is never inside a collider (near plane 0.1 m)" % tag,
            r["lens"]["maxStep"] <= 0.35 and r["nLensHit"] == 0, {"lens": r["lens"], "nLensHit": r["nLensHit"], "lensHits": r["lensHits"], "pulledFrames": r["pulledFrames"]})
    # (added 12-21, W10 tall fence) the BODY the player sees (hips / hand / foot bones): hands on the top, feet never hovering
    # over it, and no speed jump frame to frame (from 3 frames before the move to 2 after; the one landing touchdown excluded)
    if r["kind"] == "fence":
        f = r.get("fence") or {}
        ok = (f.get("handFrames", 0) >= 6 and f.get("floatF", 1) == 0 and f.get("unsupported", 1) == 0
              and f.get("maxDv") is not None and f["maxDv"] <= 2.0)
        v.check("%s: fence body - hands on the top >= 6 frames, feet never > 8 cm over it (no unsupported frame on top), the drawn hips' "
                "velocity changes <= 2.0 m/s frame to frame" % tag, ok, f, ">=6 / 0 / 0 / <=2.0")
    # (added 12-21, W10 high mantle) the BODY on a high mantle: hands on the top, never dangling after take-off, no speed jump
    if r["kind"] == "high":
        f = r.get("high") or {}
        ok = (f.get("handFrames", 0) >= 6 and f.get("dangling", 1) == 0 and f.get("maxDv") is not None and f["maxDv"] <= 2.0)
        v.check("%s: high body - hands on the top >= 6 frames, no frame after take-off without a hand on the top or a foot on the face "
                "or top (plan <= 15 cm of the box, <= 8 cm over the top), the drawn hips' velocity changes <= 2.0 m/s frame to frame" % tag,
                ok, f, ">=6 / 0 / <=2.0")


def strip(dirp, out, prefix="f"):
    try:
        from PIL import Image
    except Exception:
        return None
    fs = sorted(f for f in os.listdir(dirp) if f.endswith(".png") and f.startswith(prefix))
    if not fs:
        return None
    pick = [fs[round(i * (len(fs) - 1) / 5)] for i in range(6)] if len(fs) >= 6 else fs
    ims = [Image.open(os.path.join(dirp, f)).convert("RGB") for f in pick]
    w, h = ims[0].size
    sc = 360 / w
    ims = [im.resize((int(w * sc), int(h * sc))) for im in ims]
    S = Image.new("RGB", (sum(i.size[0] for i in ims), ims[0].size[1]))
    x = 0
    for im in ims:
        S.paste(im, (x, 0))
        x += im.size[0]
    S.save(out)
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    L.add_args(ap, plants=PLANTS)
    ap.add_argument("--maps", default="ashgrid,isla_viva")
    ap.add_argument("--classes", default="window,low,tall,high,wall")
    ap.add_argument("--per", type=int, default=2, help="spots per class per map")
    ap.add_argument("--shots", default=None, help="save chase-camera picture strips here (look review)")
    ap.add_argument("--skins", default="soldier", help="skins (the look review: e.g. soldier,athlete)")
    args = L.parse(ap)
    classes = [c for c in args.classes.split(",") if c]

    def body(v):
        if args.plant:
            v.data["plant"] = args.plant
            v.info("PLANT %s (this run MUST FAIL the %s row)" % (args.plant, PLANT_ROW.get(args.plant, "?")))
        for mid in [m for m in args.maps.split(",") if m]:
            for skin in [k for k in args.skins.split(",") if k]:
                with C.Session(args, "w10_vault_%s_%s" % (mid, skin)) as s:
                    if args.plant:
                        L.serve_patched(s, PLAYER_REL, PLANTS[args.plant])
                    s.boot()
                    L.dismiss_cards(s)
                    s.js("(k) => { try { localStorage.setItem('lc_tutorial_seen', '1'); localStorage.setItem('lc_skin', k); } catch (e) {} return 1; }", skin)
                    s.start_match("practice", 4242, mid, enter=True, guard=True)
                    s.land(120, protect=True)
                    s.freeze_loop()
                    s.install_pump()
                    s.guard_player(True)
                    s.step_frames(20, 1 / 60, render=False)
                    have = L.contract(s, {"probe": "W._playerProbe && typeof W._playerProbe.vault === 'function'",
                                          "clips": "['vault_1h','vault_2h','vault_onto','climb_wall','fence_drop'].every((n) => W.player.clips && W.player.clips[n])"})
                    L.contract_row(v, "%s %s: contract (W._playerProbe.vault, the 5 vault clips loaded)" % (mid, skin), have)
                    s.js(GEOM_JS)
                    spots = s.js(SPOTS_JS, [classes, args.per])
                    v.info("%s spots" % mid, {k: (len(x) if k != "why" else x) for k, x in spots.items()})
                    for cls in classes:
                        if cls == "why":
                            continue
                        if not spots.get(cls):
                            v.cnj("%s %s: a spot" % (mid, cls), "no spot of this class passed the probe's own clearance rules on this map")
                            continue
                        for i, sp in enumerate(spots[cls]):
                            shot_dir = None
                            if args.shots:
                                shot_dir = os.path.join(args.shots, "%s_%s_%s_%d" % (mid, skin, cls, i))
                                os.makedirs(shot_dir, exist_ok=True)
                            r = run_move(s, sp, sprint=False, shots=shot_dir)
                            v.data.setdefault("moves", []).append({"map": mid, "skin": skin, "cls": cls, "spot": sp, "res": r})
                            judge(v, mid + ("" if skin == "soldier" else "/" + skin), cls, sp, r)
                            if shot_dir:
                                v.info("%s strip" % shot_dir, strip(shot_dir, shot_dir + "_strip.png"))
                                if sp.get("box"):
                                    v.info("%s side strip" % shot_dir, strip(shot_dir, shot_dir + "_side.png", "s"))
                            # the low class again at a sprint: the one-hand vault
                            if cls == "low" and i == 0:
                                r2 = run_move(s, sp, sprint=True)
                                v.data["moves"].append({"map": mid, "skin": skin, "cls": "low-sprint", "spot": sp, "res": r2})
                                v.check("%s low sprint: the one-hand vault fires (low1)" % mid, r2["taken"] == 1 and r2["kind"] == "low1", {k: r2[k] for k in ("taken", "kind", "last", "dur", "nHit")}, "low1")
                    L.errors_row(v, s, "%s %s: errors" % (mid, skin))
    return C.run_gate("w10_vault", body, args)


if __name__ == "__main__":
    sys.exit(main())
