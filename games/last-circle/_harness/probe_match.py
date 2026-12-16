#!/usr/bin/env python
"""probe_match - whole storm-on matches: bot loadouts, navigation, kills, replay determinism, loot census (PLAN L6 gates).

    python _harness/probe_match.py                                   # 7 runs (6 seeds, seed 1 twice) + paths/census on 3 maps
    python _harness/probe_match.py --runs 1:isla_viva,1:isla_viva --no-paths --rev 7da063ad
    python _harness/probe_match.py --disk --seconds 600
    python _harness/probe_match.py --disk --runs 11:ashgrid,11:ashgrid,12:ashgrid --paths-maps ashgrid --small-run     # Wave 7: the Savanna replay + census + paths

Promoted from _spec/improve_2026-09/baseline/probe_match.{py,js}, probe_paths.{py,js} and probe_farwall.{py,js} (the bots
audit). The in-page probes are READ-ONLY on game state (W.paused aside, which fastForward ignores). What changed vs the
audit's driver:
  * the match is started by common.start_match: startMatch() -> the lobby -> a REAL Enter key press, with the kernel's own
    loop FROZEN first, so W.phase really reaches 'drop' -> 'match' (the storm deals damage) and no wall-clock frame advances
    the sim between the Enter and the first fastForward (a same-seed replay is then a fair test of the SIM);
  * one page, one browser, every run in sequence (the box is shared);
  * probe_paths uses the game's own path search when bots.js exports debugNav() (lane L6) and a LIVE loot census.

GATES (PLAN L6; pooled over DISTINCT (seed, map) runs unless stated):
  pistol share of gun kills <= 35 %                 bot lives that END holding the pistol <= 40 %
  landed samples carrying a better gun but HOLDING the pistol < 5 % of samples that carry a better gun - TWO rows: the raw-DPS
  sim gunScore metric (the better gun must be loaded and out-score the held pistol; the audit's looser count is INFO), and the
  range/ammo-aware one (VERIFY.md #24, L6 pmdiag: sim gunValueAt at the live
  fight, bots.js's own swap rule mirrored in probe_match.js valueBetter)
  sniper kills > 0 in most matches                  stuck (net < 0.4 m over 3 s while in a moving state) < 2 % of moving
                                                    samples in EVERY run, and no bot with > 5 stuck episodes in a run
  seed 1 isla_viva: bot s21 is never frozen >= 12 s and leaves Coco Village (or dies)
  the same seed twice: identical 5-s fingerprints AND placements; a different seed: different fingerprints
  census per map: (floor guns + chests) / players >= 3 and >= 8 light-ammo boxes; the game's path search finds a usable
  path for >= 15 of 30 blocked pairs at 120 m and at 180 m
  --farwall (gate.py passes it): far-bot wall clipping farToNearInside == 0 (PLAN L5 d) on seeds 1 and 7 isla_viva
  swim-trap (W9 R1B, every run list): stuck episodes while SWIMMING (stuckEp inWater) <= 1 per bot in every run - the loop breaker's water branch
  --sweep (W9 R1B): the episode sweep, 3 maps x seeds 1-6 (18 runs, no paths): the worst bot's stuck episodes <= 4 in every run (the R2 movers bar)
  --swimcheck (W9 R1B): the scripted swimmer trap (natural swim traps: 0 in the 18-run sweep, base and lane alike) - see SWIMCHECK_JS
  --plant swim-exempt (needs --disk / --rev): bots.js served with swimmers exempt from the loop breaker again - MUST FAIL the scripted swim-trap row
  --pencheck (W9 R1B pass 3): ONLY the scripted terrace-corner pen (isla_viva seed 5, 3 setups, re-anchored W10 R1A fix10; no match runs) - see PENCHECK_JS; --plant no-pen-fix (EDGE_TURN off) MUST FAIL it
    (W10 R1A fix15, ruling R-g) + the pen FIXTURE row: the W9 Volcano Rim setups on the pinned world e7a7426c6 / MAP_GEN 8 (see WORLD_FIXTURE)
  --sweep --plant stall-surge: every moving bot held 3.6 s of every 25 s - MUST FAIL the sweep's worst <= 4 row (its measure control)
  --pencheck --plant no-calm-lag (W9 R1 fix mergefix): a calm hold re-plans although the route does not go the held way - MUST FAIL the pen row (setup 3)
  --hutcheck (W10 furn fix6): ONLY the hut-escape row - the REAL bot loop (bots.js update/act: the mover, the loop breaker, the planner) for a bot put
    inside every maps.js hut of 3 maps x seeds 1-3 (3 starts by the back wall x 4 far goals 300 m off, a repeat loop-breaker trip armed): out of the hut
    within HUT_BAR_S on EVERY trial - see HUTCHECK_JS; --plant no-enclosed-plan (bots.js TRAP_ENCLOSED_PLAN off: checkpoint 5's trapBreak) MUST FAIL it
  --hutfight (W10 furn fix7): ONLY the hut escape IN A FIGHT - the same huts / starts / headings, think() RUNNING, an AR, the human actor 70 m off in
    sight (ENGAGE / CLOSEIN): out of the hut within HUT_BAR_S on EVERY trial and a round fired on every trial - see HUTFIGHT_JS; --plant fight-drops-out
    (bots.js TRAP_FIGHT_OUT off: checkpoint 6's ENGAGE drops the break-out) MUST FAIL it
  --cornercheck (W9 R1 fix mergefix): ONLY the scripted Coco Village corner (isla_viva seed 1, 3 setups; a grid corner 0.6 m from a face; on the pinned
    world e7a7426c6 / MAP_GEN 8 since W10 R1A fix15, see WORLD_FIXTURE) - see cornercheck;
  --plant no-early-turn (EDGE_EARLY off) MUST FAIL it
INFO: pacing (deaths before 60 s, match end), dry shares, sniper/launcher carried but pistol held.
Exit 0 pass / 1 fail / 2 could not judge.
"""
from __future__ import annotations

import argparse
import collections
import json
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(1, os.path.join(os.path.dirname(os.path.abspath(__file__)), "p23"))   # p23lib (the plants)
import common as C  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_RUNS = "1:isla_viva,1:isla_viva,7:isla_viva,11:ashgrid,12:ashgrid,13:deepwood,23:deepwood"
SWEEP_RUNS = ",".join("%d:%s" % (sd, mp) for mp in ("isla_viva", "ashgrid", "deepwood") for sd in range(1, 7))
SWEEP_WORST_MAX, SWIM_TRAP_MAX = 4, 1
# planted faults served into bots.js (p23lib.serve_patched: each anchor must occur exactly once, else could-not-judge)
PLANTS = {
    # (W9 R1B) the loop breaker's trap test exempts swimmers again (the pre-W9 term): swim-trap MUST FAIL (deepwood seed 1, bot s4)
    "swim-exempt": [("if (MOVING_STATES[b.state] && mt && !bb.chestId && !a.healing && !a.emoting && W.t >= bb.escUntil) {",
                     "if (MOVING_STATES[b.state] && mt && !bb.chestId && !a.healing && !a.emoting && !a.swimming && W.t >= bb.escUntil) {")],
    # (W9 R1B pass 3) the pen fix off: edgeGuard's route-corner walk (EDGE_TURN) - the scripted pen (--pencheck) MUST FAIL. (Pass 1b's second
    # half, requestPath's per-bot drop limit + steep-face run (PER_BOT_DROP), is removed from bots.js: the scripted pen and the sweep read the
    # same with it off as on.) On the natural sweep this plant no longer discriminates (pass 2: PASS 13/0) - the sweep row's control is stall-surge.
    "no-pen-fix": [("const EDGE_TURN = true;", "const EDGE_TURN = false;")],
    # (W9 R1B pass 3) a MEASURE control for the sweep row (worst bot stuck episodes <= 4): every bot on the ground in a moving state is held still
    # (no legs) for 3.6 s of every 25 s of match time - >= 3 s windows inside 0.4 m, ~30 per bot per match. The sweep row MUST FAIL.
    "stall-surge": [("const wyE = W.map.waterY;          // (R1, tierprof kb)",
                     "const wyE = W.map.waterY; if (MOVING_STATES[b.state] && (W.t % 25) < 3.6) { inp.mz = 0; inp.mx = 0; inp.sprint = false; inp.jump = false; return; }          // (R1, tierprof kb)")],
    # (W9 fix doorstuck) the leafed-doorway funnel off (bots.js doorFunnel: a window route crossing a leafed doorway passes two points on the door's axis) -
    # the sweep MUST FAIL (measured without it, fix1 2026-11-06: ashgrid seed 1 s42 7 episodes - a 3.6 s loop at yard@p3's back door - and isla_viva seed 2 s31 5)
    # (W9 fix mergefix) a calm hold re-plans even when the bot's route does not go the held way (bots.js calmHeld CALM_ROUTE_ONLY) - --pencheck MUST FAIL
    # (measured without it on the merged doors + botpen build: setup 3, s18 at 40 hp, re-planned down the face, the goal parked, never reached)
    "no-calm-lag": [("const CALM_ROUTE_ONLY = true;", "const CALM_ROUTE_ONLY = false;")],
    # (W9 fix mergefix) edgeGuard's early turn off (bots.js EDGE_EARLY: a grid corner nearer the lip than EDGE_TURN_M turns back along the heading)
    "no-early-turn": [("const EDGE_EARLY = true;", "const EDGE_EARLY = false;")],
    # (W10 furn fix6) an enclosed bot's trip with every heading walled gets no break-out goal again (checkpoint 5): --hutcheck MUST FAIL
    "no-enclosed-plan": [("const TRAP_ENCLOSED_PLAN = true;", "const TRAP_ENCLOSED_PLAN = false;")],
    # (W10 furn fix7) an enclosed bot's break-out is dropped when ENGAGE takes the legs, and its re-plan hold outlives it (checkpoint 6): --hutfight MUST FAIL
    "fight-drops-out": [("const TRAP_FIGHT_OUT = true;", "const TRAP_FIGHT_OUT = false;")],
    "no-door-funnel": [("if (bb.path && !bb.path.nav && !bb.path.exit) doorFunnel(W, bb.path, a.pos.x, a.pos.y, a.pos.z);",
                        "if (false) doorFunnel(W, bb.path, a.pos.x, a.pos.y, a.pos.z);")],
}
GUN_WIDS_EXCLUDED = ("storm", "none", None, "fall", "zone")


# (W9 R1B) --swimcheck: the loop breaker's water branch on a SCRIPTED trap (natural swimmer traps: 0 in the 18-run sweep of the base and of this
# lane, so the sweep's swim-trap row cannot tell the two apart). A quick match on deepwood seed 1, after the landings: a free bot is put in deep water
# (terrain >= 3 m under the surface) with dry shore 20-40 m off, 100 hp, shield 50, an AR and no shield item, and a big shield on that shore - its
# own shield scan sends it there (LOOT). SETUP: every other actor kept > 260 m away (no sight, no shot heard); for SWIM_PIN_S the bot is held inside a 1 m disc every sim tick
# (an invisible pen: the trap). Then it is released for SWIM_FREE_S. Judged per spot (SWIM_SPOTS spots): the bot was swimming and travelling (a
# MOVING_STATES state - LOOT for the shield, ROTATE when the storm closes - its goal > 6 m off) while penned, the breaker tripped (a break-out goal committed: bb.escUntil set while penned), and after the release it was
# not stuck again (no 3 s window inside 0.4 m while swimming in a moving state). --plant swim-exempt (swimmers exempt again): never trips - FAILS.
SWIM_MAP, SWIM_SEED, SWIM_SPOTS, SWIM_PIN_S, SWIM_FREE_S = "deepwood", 1, 3, 4.0, 8.0
SWIMCHECK_JS = r"""async ([wantN, pinS, freeS]) => {
  const W = window.__LC__.W, C = window.__LC__, M = W.map, K = W.SIM, wy = M.waterY, H = (M.half || 760) - 30;
  const cl = (v) => Math.max(-H, Math.min(H, v));
  // deep-water spots with dry shore 20-40 m off along one of 16 headings (the first dry point on it), >= 80 m apart
  const spots = [];
  for (let x = -H; x <= H && spots.length < wantN; x += 24) for (let z = -H; z <= H && spots.length < wantN; z += 24) {
    if (!(M.heightAt(x, z) < wy - 3)) continue; if (spots.some((p) => Math.hypot(p.x - x, p.z - z) < 80)) continue;
    for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a); let shore = null;
      for (let d = 2; d <= 40; d += 1) { const h = M.heightAt(x + dx * d, z + dz * d); if (h > wy + 0.3) { shore = d; break; } }
      if (shore == null || shore < 20) continue;
      const gx = x + dx * (shore + 4), gz = z + dz * (shore + 4); if (!(M.heightAt(gx, gz) > wy + 0.3) || Math.abs(gx) > H || Math.abs(gz) > H) continue;
      spots.push({ x, z, gx, gz, shore }); break; } }
  const used = new Set(), out = [];
  for (let si = 0; si < spots.length; si++) { const sp = spots[si];
    const b = W.actors.filter((a) => a.isBot && a.alive && !a.downed && !a.gliding && !used.has(a.id)).sort((p, q) => Math.hypot(p.pos.x - sp.x, p.pos.z - sp.z) - Math.hypot(q.pos.x - sp.x, q.pos.z - sp.z))[0];
    if (!b) { out.push({ error: 'no free bot' }); continue; } used.add(b.id);
    const put = (a, x, z, y) => { a.pos.set(x, y, z); a.vel.set(0, 0, 0); a.gliding = false; if (a.obj) a.obj.position.copy(a.pos); };
    put(b, sp.x, sp.z, wy - 0.55); b.onGround = false;
    const sl = b.inventory.slots; for (let i = 0; i < sl.length; i++) sl[i] = null; for (const q in b.inventory.ammo) b.inventory.ammo[q] = 0;
    sl[0] = { kind: 'weapon', id: 'ar', rarity: 1, mag: K.WEAPONS.ar.mag }; b.inventory.ammo.medium = 120; b.inventory.active = 0;
    b.hp = 100; b.shield = 50; b.lastDamageT = -99;
    if (b.brain) { const bb = b.brain.bb; bb.target = null; bb.targetPos = null; bb.path = null; bb.pathGoal = null; bb.moveTo = null; bb.lootId = null; bb.shieldScanT = 0; bb.escUntil = -99; bb.trapLastT = -99; b.brain.nextThink = 0; }
    const gid = 'p23swim' + si;
    W.netSpawnItem({ id: gid, data: { kind: 'consumable', id: 'big_shield', count: 1 }, x: sp.gx, y: M.heightAt(sp.gx, sp.gz) + 0.15, z: sp.gz });
    const fence = () => { for (const o of W.actors) { if (o === b || !o.alive || o.gliding) continue; const dx = o.pos.x - b.pos.x, dz = o.pos.z - b.pos.z, d = Math.hypot(dx, dz);
      if (d < 260) { const s = 265 / Math.max(0.1, d), nx = cl(b.pos.x + dx * s), nz = cl(b.pos.z + dz * s); put(o, nx, nz, Math.max(M.heightAt(nx, nz), wy) + 0.05); o.onGround = true; } } };
    // travelling = any state the loop breaker watches (bots.js MOVING_STATES) with its goal > 6 m off: the shield goal sends it in LOOT, but a
    // storm that closes over the spot sends it in ROTATE (2 of 3 spots on deepwood seed 1) - the same trap, the same breaker
    const TRAV = { LOOT: 1, ROTATE: 1, PUSH: 1, WANDER: 1, HUNT: 1, FLEE: 1, SUPPLY: 1, CLOSEIN: 1, FOLLOW: 1, PING: 1, ASSIST: 1 };
    let pinned = true, tripped = null, swimPin = 0, travelPin = 0, pinTicks = 0; const t0 = W.t;
    const prev = W._tickHook;
    W._tickHook = (w) => { if (prev) prev(w); fence(); if (!b.alive) return;
      if (pinned) { pinTicks++; const dx = b.pos.x - sp.x, dz = b.pos.z - sp.z, d = Math.hypot(dx, dz); if (d > 0.5) { b.pos.x = sp.x + dx / d * 0.5; b.pos.z = sp.z + dz / d * 0.5; }
        if (b.swimming) swimPin++; const bb = b.brain && b.brain.bb, mt = bb && bb.moveTo;
        if (b.brain && TRAV[b.brain.state] && mt && Math.hypot(mt.x - b.pos.x, mt.z - b.pos.z) > 6) travelPin++;
        if (tripped == null && bb && bb.escUntil > W.t) tripped = { t: +(W.t - t0).toFixed(2), esc: [+bb.escX.toFixed(1), +bb.escZ.toFixed(1)], swimming: !!b.swimming }; } };
    C.fastForward(pinS, 1 / 30);
    pinned = false;
    const track = [];
    for (let i = 0; i < freeS * 10; i++) { C.fastForward(0.1, 1 / 30); track.push([b.pos.x, b.pos.z, !!b.swimming, b.brain ? b.brain.state : null]); }
    W._tickHook = prev;
    const MOV = { LOOT: 1, ROTATE: 1, PUSH: 1, WANDER: 1, HUNT: 1, FLEE: 1, SUPPLY: 1 };
    let stuck = 0; for (let i = 0; i + 30 < track.length; ) { let mx = 0, ok = true; for (let j = i; j <= i + 30; j++) { mx = Math.max(mx, Math.hypot(track[j][0] - track[i][0], track[j][1] - track[i][1])); if (!track[j][2] || !MOV[track[j][3]]) ok = false; }
      if (mx < 0.4 && ok) { stuck++; i += 30; } else i++; }
    const moved = track.length ? Math.hypot(track[track.length - 1][0] - sp.x, track[track.length - 1][1] - sp.z) : 0;
    out.push({ bot: b.id, spot: [Math.round(sp.x), Math.round(sp.z)], shoreM: sp.shore, pinTicks, swimPin, travelPin, tripped, stuckAfter: stuck, movedAfter: +moved.toFixed(1),
               endSwimming: !!b.swimming, state: b.brain ? b.brain.state : null }); }
  return { found: spots.length, out }; }"""


# (W10 furn fix6) --hutcheck: THE HUT ESCAPE, on the real bot loop. probe_match --sweep (checkpoint 5): bots in maps.js huts with a far goal stalled - deepwood
# seed 3 s37 34 s in a 4.5 x 4 m hut (ROTATE, goal 325 m off, 4 episodes), seed 5 s5 15 s - because a REPEAT loop-breaker trip with every heading walled
# got no break-out goal and nothing asked the planner (bots.js trapBreak, TRAP_ENCLOSED_PLAN). wallsolid's bots-hut row calls trapBreak and the planner
# from the harness; this row runs the game's own frames. Per build (a STANDARD match, HUT_PRE_S after the start: the bots have landed) every hut
# (wallsolid_node.mjs's detection: the 0.3 m roof slab over the 1.4 x 0.8 m door lintel on its +Z side) gets HUT_STARTS starts 0.5 m off the walls by the
# back wall (the corners and the middle: the spots furthest from the door) x HUT_HEADS far goals 300 m off (headings 45 / 135 / 225 / 315 deg: never
# straight out of the door). SETUP per trial: one bot (the first free one by id) is put there with 100 hp, state ROTATE, its goal the far point, a loop-breaker
# trip 5 s ago (the repeat-trip branch), its blackboard as it was when first taken (no counter of an earlier trial carries over), every other actor kept
# > 260 m away every tick (no sight, no shot), and its decision layer held on that goal (think() would re-pick it; nothing else of the brain is touched -
# act(), the mover, the loop breaker and the planner run as in a match). Measured: the sim time until its feet leave the hut's footprint (+0.2 m), at most
# HUT_T_MAX. Bar HUT_BAR_S = 8 s: the breaker trips at TRAP_S (3 s) and the planner's way out of a <= 8 x 6 m hut is a <= 10 m walk (<= 2 s at walk speed)
# + the turns at the door; the fix measured max 6.4 s over 840 trials, checkpoint 5's behaviour (the plant) 389 of 840 over 8 s and every build failing.
HUT_RUNS = [(sd, mp) for mp in ("ashgrid", "isla_viva", "deepwood") for sd in (1, 2, 3)]
HUT_PRE_S, HUT_T_MAX, HUT_BAR_S, HUT_STARTS, HUT_HEADS = 40.0, 12.0, 8.0, 3, 4
HUTCHECK_JS = r"""async ([tMax, startsWant, headN]) => {
  const W = window.__LC__.W, C = window.__LC__, M = W.map, HALF = (M.half || 760) - 30;
  const cl = (v) => Math.max(-HALF, Math.min(HALF, v));
  const HL = [];
  for (const c of M.colliders) {
    if (c.kind === "ramp" || Math.abs(c.maxY - c.minY - 0.3) > 0.02) continue;
    const w = c.maxX - c.minX - 0.6, d = c.maxZ - c.minZ - 0.6;
    if (w < 4.3 || w > 10.2 || d < 3.8 || d > 8.2) continue;
    const x = (c.minX + c.maxX) / 2, z = (c.minZ + c.maxZ) / 2, y0 = (c.minY + c.maxY) / 2 - 3.35;
    if (!M.colliders.some((q) => Math.abs((q.minX + q.maxX) / 2 - x) < 0.05 && Math.abs((q.minZ + q.maxZ) / 2 - (z + d / 2)) < 0.05 && Math.abs(q.maxX - q.minX - 1.4) < 0.05 && Math.abs(q.maxY - q.minY - 0.8) < 0.05)) continue;
    HL.push({ x, z, w, d, y0 });
  }
  const TRAV = { LOOT: 1, ROTATE: 1, PUSH: 1, WANDER: 1, HUNT: 1, FLEE: 1, SUPPLY: 1, CLOSEIN: 1, FOLLOW: 1, PING: 1, ASSIST: 1 };
  const put = (a, x, z, y) => { a.pos.set(x, y, z); a.vel.set(0, 0, 0); a.gliding = false; if (a.obj) a.obj.position.copy(a.pos); };
  const pickBot = () => W.actors.filter((a) => a.isBot && a.alive && !a.downed && !a.gliding && a.brain).sort((p, q) => p.id < q.id ? -1 : 1)[0] || null;
  let bot = null;
  const out = [];
  for (let hi = 0; hi < HL.length; hi++) {
    const h = HL[hi], ix = h.w / 2 - 0.675, iz = h.d / 2 - 0.675;          // 0.5 m off the walls' inner faces (wall 0.35 m); the back wall is -Z (the door is on +Z)
    const starts = [[h.x - ix, h.z - iz], [h.x + ix, h.z - iz], [h.x, h.z - iz], [h.x, h.z]].slice(0, startsWant);
    for (let si = 0; si < starts.length; si++) for (let k = 0; k < headN; k++) {
      if (!bot || !bot.alive || bot.downed) bot = pickBot();
      if (!bot) { out.push({ hut: hi, start: si, heading: k, error: "no free bot" }); continue; }
      const b = bot.brain, bb = b.bb, sx = starts[si][0], sz = starts[si][1];
      if (!bot.__hutBB0) bot.__hutBB0 = Object.assign({}, bb);
      for (const key of Object.keys(bb)) if (!(key in bot.__hutBB0)) delete bb[key];
      Object.assign(bb, bot.__hutBB0);
      const ang = k * Math.PI * 2 / headN + Math.PI / headN;
      const gx = cl(sx + Math.sin(ang) * 300), gz = cl(sz + Math.cos(ang) * 300);
      put(bot, sx, sz, Math.max(M.heightAt(sx, sz), h.y0) + 0.05); bot.onGround = false;
      bot.hp = 100; bot.lastDamageT = -99; bot.input.mx = 0; bot.input.mz = 0; bot.input.jump = false;
      b.state = "ROTATE"; b.nextThink = W.t + 1e6; bb.moveTo = { x: gx, z: gz }; bb.lootId = null; bb.chestId = null; bb.target = null; bb.targetPos = null;
      bb.path = null; bb.pathGoal = null; bb.progGoal = null; bb.stuckT = 0; bb.nextPathT = 0; bb.escUntil = -99; bb.trapLastT = W.t - 5; bb.trapN = 1;
      bb.trapX = sx; bb.trapZ = sz; bb.trapT = W.t; bb.paceT = -99; bb.pace2T = -99; bb.anchor = null; bb.wallSide = 0; bb.detourDir = 0; bb.edgeReplan = false;
      const fence = () => { for (const o of W.actors) { if (o === bot || !o.alive || o.gliding) continue; const dx = o.pos.x - bot.pos.x, dz = o.pos.z - bot.pos.z, dd = Math.hypot(dx, dz);
        if (dd < 260) { const s = 265 / Math.max(0.1, dd), nx = cl(bot.pos.x + dx * s), nz = cl(bot.pos.z + dz * s); put(o, nx, nz, Math.max(M.heightAt(nx, nz), M.waterY) + 0.05); o.onGround = true; } } };
      const prev = W._tickHook, t0 = W.t; let tOut = null, trav = 0, ticks = 0;
      W._tickHook = (w) => { if (prev) prev(w); fence(); b.nextThink = W.t + 1e6; ticks++; if (TRAV[b.state] && bb.moveTo) trav++; };
      const inside = () => Math.abs(bot.pos.x - h.x) < h.w / 2 + 0.2 && Math.abs(bot.pos.z - h.z) < h.d / 2 + 0.2;
      for (let i = 0; i < tMax * 10 && tOut == null && bot.alive; i++) { C.fastForward(0.1, 1 / 30); if (!inside()) tOut = +(W.t - t0).toFixed(1); }
      W._tickHook = prev; b.nextThink = 0;
      out.push({ hut: hi, size: [+h.w.toFixed(1), +h.d.toFixed(1)], at: [+h.x.toFixed(1), +h.z.toFixed(1)], start: si, heading: k, bot: bot.id, tOut,
                 travShare: ticks ? +(trav / ticks).toFixed(2) : 0, alive: !!bot.alive, end: [+bot.pos.x.toFixed(1), +bot.pos.z.toFixed(1)], trapN: bb.trapN, state: b.state });
    }
  }
  return { huts: HL.length, out };
}"""


def hutcheck(args, v):
    with C.Session(args, "probe_match_hut", viewport={"width": 960, "height": 600}) as s:
        if args.plant:
            sys.path.insert(0, os.path.join(HERE, "p23"))
            import p23lib  # noqa: E402
            v.data["plant"] = {"name": args.plant, "edits": p23lib.serve_patched(s, "runtime/3d/royale/bots.js", PLANTS[args.plant])}
        s.boot()
        s.freeze_loop()
        runs = []
        for sd, mp in HUT_RUNS:
            t0 = time.time()
            s.start_match("standard", sd, mp, enter=True)
            s.freeze_loop()
            s.page.evaluate("(t) => window.__LC__.fastForward(t, 1 / 30)", HUT_PRE_S)
            r = s.page.evaluate(HUTCHECK_JS, [HUT_T_MAX, HUT_STARTS, HUT_HEADS])
            r["seed"], r["map"], r["wall"] = sd, mp, round(time.time() - t0, 1)
            ts = [x.get("tOut") for x in r["out"] if not x.get("error")]
            late = [t for t in ts if t is None or t > HUT_BAR_S]
            print("  hutcheck %s seed %d: %d huts, %d trials, out of the hut within %.0f s: %d, max %s, %.0f s wall" % (
                mp, sd, r["huts"], len(ts), HUT_BAR_S, len(ts) - len(late), max([t for t in ts if t is not None] or [None]), r["wall"]), flush=True)
            runs.append(r)
        d = s.diagnostics()
    v.data["hutcheck"] = runs
    trials = [dict(x, seed=r["seed"], map=r["map"]) for r in runs for x in r["out"]]
    name = ("hut escape on the real bot loop: a bot inside every hut (3 maps x seeds 1-3, %d starts by the back wall x %d goals 300 m off, a repeat loop-breaker trip "
            "armed) is out of the hut within %.0f s on EVERY trial" % (HUT_STARTS, HUT_HEADS, HUT_BAR_S))
    errs = [x for x in trials if x.get("error")]
    notrav = [x for x in trials if not x.get("error") and x["travShare"] < 0.9 and (x["tOut"] is None or x["tOut"] > HUT_BAR_S)]
    builds0 = [(r["map"], r["seed"]) for r in runs if not r["huts"]]
    if errs or notrav or builds0 or len(trials) < 200:
        v.cnj(name, "SETUP missed: %d trials, %d with no free bot, %d late trials not travelling (share < 0.9), builds with no hut %s" % (len(trials), len(errs), len(notrav), builds0))
    else:
        late = [x for x in trials if x["tOut"] is None or x["tOut"] > HUT_BAR_S]
        ts = sorted(x["tOut"] for x in trials if x["tOut"] is not None)
        per = {"%s:%d" % (r["map"], r["seed"]): {"huts": r["huts"], "trials": len(r["out"]), "late": sum(1 for x in r["out"] if x.get("tOut") is None or x["tOut"] > HUT_BAR_S),
                                                "max": max([x["tOut"] for x in r["out"] if x.get("tOut") is not None] or [None])} for r in runs}
        v.check(name, not late, {"trials": len(trials), "late": len(late), "max": ts[-1] if ts else None, "median": ts[len(ts) // 2] if ts else None,
                                 "perBuild": per, "lateFirst": late[:6]}, expect="0 late (max <= %.0f s)" % HUT_BAR_S)
    v.check("no page errors / window errors during the hut runs", not (d["pageErrors"] or d["windowErrors"]),
            {"pageErrors": d["pageErrors"][:3], "windowErrors": d["windowErrors"][:3]})


# (W10 furn fix7) --hutfight: THE HUT ESCAPE IN A FIGHT, on the real bot loop WITH THE DECISION LAYER RUNNING. --hutcheck holds think() on a far ROTATE goal,
# so a fight's state flips never happen there; the independent check of checkpoint 6 found the hole it leaves: isla_viva seed 70 s14 (a DMR, its man
# 97-138 m off in sight through the hut) in a 5 x 4.4 m hut for 59 s - ENGAGE pushed it into the wall, the pin sent it CLOSEIN for 3 s, the loop breaker
# tripped at the end of those 3 s and planned the way out, and ENGAGE took the legs 0.2 s later and dropped the route (4 times). Per build and per hut
# as --hutcheck (HUT_RUNS, the same huts / starts / headings): one bot (first free by id) with an AR (30 + 120 rounds), 100 hp + 50 shield, its blackboard as
# first taken, think() RUNNING (nextThink 0, nothing held); the hostile is the match's human actor (it never shoots: no input), put HF_D m off the hut's
# centre along the trial's heading (45 / 135 / 225 / 315 deg: never straight out of the door) and held there every tick at full hp; the bot is told it
# sees him every tick (target, last-seen time and spot refreshed: a man in sight through a window, as s16 was) - so its own choice is a fight (ENGAGE in
# the AR's reach, CLOSEIN when it pins). Every other actor is kept > 260 m off. Measured: the sim time until its feet leave the hut's footprint (+0.2 m),
# at most HUT_T_MAX; the rounds it fired. Bars: out within HUT_BAR_S on EVERY trial, and it fires on EVERY trial (a fight that stops shooting is no fix).
# SETUP (could not judge): a late trial that was in a fight state (ENGAGE / CLOSEIN) for less than 0.9 of its ticks, a dead / downed foe, no human actor.
HF_D = 70.0
HUTFIGHT_JS = r"""async ([tMax, startsWant, headN, foeD]) => {
  const W = window.__LC__.W, C = window.__LC__, M = W.map, K = W.SIM, HALF = (M.half || 760) - 30;
  const cl = (v) => Math.max(-HALF, Math.min(HALF, v));
  const HL = [];
  for (const c of M.colliders) {
    if (c.kind === "ramp" || Math.abs(c.maxY - c.minY - 0.3) > 0.02) continue;
    const w = c.maxX - c.minX - 0.6, d = c.maxZ - c.minZ - 0.6;
    if (w < 4.3 || w > 10.2 || d < 3.8 || d > 8.2) continue;
    const x = (c.minX + c.maxX) / 2, z = (c.minZ + c.maxZ) / 2, y0 = (c.minY + c.maxY) / 2 - 3.35;
    if (!M.colliders.some((q) => Math.abs((q.minX + q.maxX) / 2 - x) < 0.05 && Math.abs((q.minZ + q.maxZ) / 2 - (z + d / 2)) < 0.05 && Math.abs(q.maxX - q.minX - 1.4) < 0.05 && Math.abs(q.maxY - q.minY - 0.8) < 0.05)) continue;
    HL.push({ x, z, w, d, y0 });
  }
  const FIGHT = { ENGAGE: 1, CLOSEIN: 1 };
  const put = (a, x, z, y) => { a.pos.set(x, y, z); a.vel.set(0, 0, 0); a.gliding = false; if (a.obj) a.obj.position.copy(a.pos); };
  const pickBot = () => W.actors.filter((a) => a.isBot && a.alive && !a.downed && !a.gliding && a.brain).sort((p, q) => p.id < q.id ? -1 : 1)[0] || null;
  const foe = W.actors.find((a) => !a.isBot) || null;
  if (!foe) return { huts: HL.length, out: [], error: "no human actor" };
  let bot = null;
  const out = [];
  for (let hi = 0; hi < HL.length; hi++) {
    const h = HL[hi], ix = h.w / 2 - 0.675, iz = h.d / 2 - 0.675;
    const starts = [[h.x - ix, h.z - iz], [h.x + ix, h.z - iz], [h.x, h.z - iz], [h.x, h.z]].slice(0, startsWant);
    for (let si = 0; si < starts.length; si++) for (let k = 0; k < headN; k++) {
      if (!bot || !bot.alive || bot.downed) bot = pickBot();
      if (!bot) { out.push({ hut: hi, start: si, heading: k, error: "no free bot" }); continue; }
      if (!foe.alive || foe.downed) { out.push({ hut: hi, start: si, heading: k, error: "foe dead" }); continue; }
      const b = bot.brain, bb = b.bb, sx = starts[si][0], sz = starts[si][1];
      if (!bot.__hfBB0) bot.__hfBB0 = Object.assign({}, bb);
      for (const key of Object.keys(bb)) if (!(key in bot.__hfBB0)) delete bb[key];
      Object.assign(bb, bot.__hfBB0);
      const ang = k * Math.PI * 2 / headN + Math.PI / headN;
      const fx = cl(h.x + Math.sin(ang) * foeD), fz = cl(h.z + Math.cos(ang) * foeD);
      const fy = () => Math.max(M.heightAt(fx, fz), M.waterY) + 0.05;
      put(foe, fx, fz, fy()); foe.onGround = true; foe.hp = 100;
      put(bot, sx, sz, Math.max(M.heightAt(sx, sz), h.y0) + 0.05); bot.onGround = false;
      const sl = bot.inventory.slots; for (let i = 0; i < sl.length; i++) sl[i] = null; for (const q in bot.inventory.ammo) bot.inventory.ammo[q] = 0;
      sl[0] = { kind: "weapon", id: "ar", rarity: 1, mag: K.WEAPONS.ar.mag }; bot.inventory.ammo.medium = 120; bot.inventory.active = 0;
      bot.hp = 100; bot.shield = 50; bot.lastDamageT = -99; bot.input.mx = 0; bot.input.mz = 0; bot.input.jump = false; bot.input.fire = false;
      b.state = "WANDER"; b.nextThink = 0; bb.moveTo = null; bb.lootId = null; bb.chestId = null;
      bb.path = null; bb.pathGoal = null; bb.progGoal = null; bb.stuckT = 0; bb.nextPathT = 0; bb.escUntil = -99; bb.trapLastT = -99; bb.trapN = 0;
      bb.trapX = sx; bb.trapZ = sz; bb.trapT = W.t; bb.paceT = -99; bb.pace2T = -99; bb.anchor = null; bb.wallSide = 0; bb.detourDir = 0; bb.edgeReplan = false;
      const see = () => { bb.target = foe.id; bb.targetSeenT = W.t; bb.targetPos = { x: foe.pos.x, y: foe.pos.y, z: foe.pos.z }; };
      see(); bb.acquireT = W.t;
      const fence = () => { for (const o of W.actors) { if (o === bot || o === foe || !o.alive || o.gliding) continue; const dx = o.pos.x - bot.pos.x, dz = o.pos.z - bot.pos.z, dd = Math.hypot(dx, dz);
        if (dd < 260) { const s = 265 / Math.max(0.1, dd), nx = cl(bot.pos.x + dx * s), nz = cl(bot.pos.z + dz * s); put(o, nx, nz, Math.max(M.heightAt(nx, nz), M.waterY) + 0.05); o.onGround = true; } } };
      const prev = W._tickHook, t0 = W.t; let tOut = null, fight = 0, ticks = 0, shots = 0, lastShot = bot.lastShotT, outPlan = 0, trips = 0, lastTrip = bb.trapLastT, foeBad = false; const st = {};
      W._tickHook = (w) => { if (prev) prev(w); fence(); put(foe, fx, fz, fy()); foe.onGround = true; if (foe.alive) { foe.hp = 100; } else foeBad = true;
        if (foe.downed) foeBad = true;
        see(); ticks++; if (FIGHT[b.state]) fight++; st[b.state] = (st[b.state] || 0) + 1;
        if (bot.lastShotT !== lastShot) { shots++; lastShot = bot.lastShotT; }
        if (bb.trapLastT !== lastTrip) { trips++; lastTrip = bb.trapLastT; if (W.t < bb.escUntil && bb.escOut) outPlan++; } };
      const inside = () => Math.abs(bot.pos.x - h.x) < h.w / 2 + 0.2 && Math.abs(bot.pos.z - h.z) < h.d / 2 + 0.2;
      for (let i = 0; i < tMax * 10 && tOut == null && bot.alive; i++) { C.fastForward(0.1, 1 / 30); if (!inside()) tOut = +(W.t - t0).toFixed(1); }
      W._tickHook = prev; b.nextThink = 0; bb.target = null; bb.targetPos = null;
      out.push({ hut: hi, size: [+h.w.toFixed(1), +h.d.toFixed(1)], at: [+h.x.toFixed(1), +h.z.toFixed(1)], start: si, heading: k, bot: bot.id, tOut, shots, trips, outPlan, foeBad,
                 fightShare: ticks ? +(fight / ticks).toFixed(2) : 0, states: st, alive: !!bot.alive, end: [+bot.pos.x.toFixed(1), +bot.pos.z.toFixed(1)], state: b.state });
    }
  }
  // the foe back out of the way (the next build starts a new match anyway)
  return { huts: HL.length, out };
}"""


def hutfight(args, v):
    with C.Session(args, "probe_match_hutfight", viewport={"width": 960, "height": 600}) as s:
        if args.plant:
            sys.path.insert(0, os.path.join(HERE, "p23"))
            import p23lib  # noqa: E402
            v.data["plant"] = {"name": args.plant, "edits": p23lib.serve_patched(s, "runtime/3d/royale/bots.js", PLANTS[args.plant])}
        s.boot()
        s.freeze_loop()
        runs = []
        for sd, mp in HUT_RUNS:
            t0 = time.time()
            s.start_match("standard", sd, mp, enter=True)
            s.freeze_loop()
            s.page.evaluate("(t) => window.__LC__.fastForward(t, 1 / 30)", HUT_PRE_S)
            r = s.page.evaluate(HUTFIGHT_JS, [HUT_T_MAX, HUT_STARTS, HUT_HEADS, HF_D])
            r["seed"], r["map"], r["wall"] = sd, mp, round(time.time() - t0, 1)
            ts = [x.get("tOut") for x in r["out"] if not x.get("error")]
            late = [t for t in ts if t is None or t > HUT_BAR_S]
            print("  hutfight %s seed %d: %d huts, %d trials, out of the hut within %.0f s: %d, max %s, no shot fired %d, %.0f s wall%s" % (
                mp, sd, r["huts"], len(ts), HUT_BAR_S, len(ts) - len(late), max([t for t in ts if t is not None] or [None]),
                sum(1 for x in r["out"] if not x.get("error") and not x["shots"]), r["wall"], (" ERROR " + r["error"]) if r.get("error") else ""), flush=True)
            runs.append(r)
        d = s.diagnostics()
    v.data["hutfight"] = runs
    trials = [dict(x, seed=r["seed"], map=r["map"]) for r in runs for x in r["out"]]
    name = ("hut escape in a fight, think() running: a bot inside every hut (3 maps x seeds 1-3, %d starts x %d headings), an AR, a man %.0f m off in sight "
            "(ENGAGE / CLOSEIN), is out of the hut within %.0f s on EVERY trial" % (HUT_STARTS, HUT_HEADS, HF_D, HUT_BAR_S))
    name2 = "...and it shoots at him: at least one round fired on EVERY trial"
    errs = [x for x in trials if x.get("error")] + [{"build": "%s:%d" % (r["map"], r["seed"]), "error": r["error"]} for r in runs if r.get("error")]
    bad = [x for x in trials if not x.get("error") and x["foeBad"]]
    nofight = [x for x in trials if not x.get("error") and x["fightShare"] < 0.9 and (x["tOut"] is None or x["tOut"] > HUT_BAR_S)]
    builds0 = [(r["map"], r["seed"]) for r in runs if not r["huts"]]
    if errs or bad or nofight or builds0 or len(trials) < 200:
        why = "SETUP missed: %d trials, %d errors %s, %d foe dead / downed, %d late trials not in a fight (share < 0.9) %s, builds with no hut %s" % (
            len(trials), len(errs), errs[:2], len(bad), len(nofight), nofight[:2], builds0)
        v.cnj(name, why)
        v.cnj(name2, why)
    else:
        late = [x for x in trials if x["tOut"] is None or x["tOut"] > HUT_BAR_S]
        ts = sorted(x["tOut"] for x in trials if x["tOut"] is not None)
        per = {"%s:%d" % (r["map"], r["seed"]): {"huts": r["huts"], "trials": len(r["out"]), "late": sum(1 for x in r["out"] if x.get("tOut") is None or x["tOut"] > HUT_BAR_S),
                                                "max": max([x["tOut"] for x in r["out"] if x.get("tOut") is not None] or [None])} for r in runs}
        v.check(name, not late, {"trials": len(trials), "late": len(late), "max": ts[-1] if ts else None, "median": ts[len(ts) // 2] if ts else None,
                                 "perBuild": per, "lateFirst": late[:6]}, expect="0 late (max <= %.0f s)" % HUT_BAR_S)
        dry = [x for x in trials if not x["shots"]]
        v.check(name2, not dry, {"trials": len(trials), "noShot": len(dry), "shotsMedian": sorted(x["shots"] for x in trials)[len(trials) // 2], "first": dry[:4]},
                expect="0 trials with no round fired")
    v.check("no page errors / window errors during the hut fight runs", not (d["pageErrors"] or d["windowErrors"]),
            {"pageErrors": d["pageErrors"][:3], "windowErrors": d["windowErrors"][:3]})


def swimcheck(s, v):
    st = s.start_match("quick", SWIM_SEED, SWIM_MAP, enter=True)
    s.freeze_loop()
    s.page.evaluate("() => window.__LC__.fastForward(20, 1 / 30)")
    r = s.page.evaluate(SWIMCHECK_JS, [SWIM_SPOTS, SWIM_PIN_S, SWIM_FREE_S])
    v.data["swimcheck"] = {"start": st, "result": r}
    rows = [x for x in r["out"] if not x.get("error")]
    setup_ok = [x for x in rows if x["swimPin"] >= 0.8 * x["pinTicks"] and x["travelPin"] >= 0.5 * x["pinTicks"]]
    name = ("swim-trap scripted (a swimmer travelling to a goal on the shore, held %.0f s in a 1 m disc: the loop breaker trips and the bot is not "
            "stuck swimming again in the next %.0f s; %s seed %d)" % (SWIM_PIN_S, SWIM_FREE_S, SWIM_MAP, SWIM_SEED))
    if len(setup_ok) < 2:
        v.cnj(name, "SETUP missed: %d of %d spots had a swimming, travelling bot while penned (want >= 2): %s" % (len(setup_ok), len(rows), r))
        return
    ok = all(x["tripped"] and x["stuckAfter"] == 0 for x in setup_ok)
    v.check(name, ok, {"spots": setup_ok, "found": r["found"]}, "tripped while penned; 0 swimming stuck episodes after")


# (W9 R1B pass 3) --pencheck: the Volcano Rim pen, SCRIPTED (the natural reproducer - isla_viva seed 5, s19 held 3-5 times at (-70.7, -77.9) - is gone
# from the sweep since pass 2). Isla Viva seed 5 geometry: the village terrace top at y 26.7 runs west to x -72, where a face falls to 18.4 m by x -80
# (8.4 m: more than a calm bot walks off, CALM_DROP_H 6.3). The town grid's route from the terrace to the north (a big shield at PEN_GOAL, 33 m
# away along the top) runs WEST to the corner (-71.6, -77.6), 1.5-2 m short of the face, then north along its top. edgeGuard's look-ahead sees the face
# past the corner on every look; before EDGE_TURN it held the bot there for good. One quick match per setup (PEN_SETUPS: start x, z, hp): after the
# landings (PEN_PRE_S) a free bot is put on the terrace with that hp, shield 50, an AR, no shield item, every other actor kept > 260 m away (no sight,
# no shot heard), and the big shield is spawned at PEN_GOAL (its own shield scan sends it there in LOOT). Judged per setup, from the placement until
# it reaches the goal (2.5 m) or PEN_T s pass: it REACHES the goal in PEN_T s with 0 stuck episodes on the way (probe_match.js's definition: a 3 s
# window, 0.5 s samples, net < 0.4 m, every sample a MOVING state). SETUP (else could-not-judge): the terrace and face are where they were (start
# terrain 26-27.5 m, face foot >= 7 m lower) and the bot's route ran through the corner (a waypoint within 1.5 m of it). --plant no-pen-fix: FAILS.
# Measured (fix3, 2026-11-02): lane 3/3 reach in 8-9.5 s, 0 episodes - PASS; --plant no-pen-fix: setups 1 and 3 never reach (2 episodes each, held at the
# corner), setup 2 reaches in 7.5 s - FAIL. (PER_BOT_DROP off read the same as the lane on setups 1 and 3 and on 6 goal-below-the-face variants: removed.)
# (W9 R1 fix botpen, 2026-11-06) On the merged world (doors / MAP_GEN 8, 02fa63f7) the SAME terrain (start 26.73, foot 18.38, lip at x -73.7) picks
# another bot (s18) whose grid route turns at (-72.4, -77.6) / (-72, -77.5), 1.3-1.7 m in from the lip: the old corner rule (corner + 1.6 m <= the
# look's 0.8 m-sampled face distance) held it for good - setup 1 reach 19 s / 1 episode, setup 2 never (minD 33.2) / 1 episode. A real pen in the
# game, not a moved setup (296edc14: 3/3, 9.5 / 8 / 9.5 s). Fixed in bots.js routeTurnsBefore (run-on sampled from the corner at 0.2 m,
# EDGE_TURN_M 1.1): 3/3 reach 11 / 8 / 10 s, 0 episodes; --plant no-pen-fix: reach 19 / never / 28.5 s, 1 episode each - FAIL.
# (W10 R1A fix10, orchestrator ruling R-a 2026-11-17: RE-ANCHORED) The Volcano Rim corner is gone from the MAP_GEN 9 world: the terrace and face are
# unchanged (start 26.73, foot 18.38) but the homes lane's town grid no longer routes along the top - the route cuts west-north-west through
# (-70.1, -74.6), 4 m short of the face (cornerD 9.7 / 3.2 / 9.7 m on the three old setups: could-not-judge), and a scan of 2,500 start / goal pairs on
# that terrace top (26-27.5 m) found no route corner with an >= 7 m face 1-3.2 m ahead. A map-wide scan of seed 5 found this corner of the same class:
# the terrace top at y 49.6-49.7 north-west of the village (x 3 .. 23, z -14 .. -6), whose west face falls 11.4 m (49.72 -> 38.3) 2.25-2.5 m past the
# route's corner (4.88, -9.84); the grid route from the east runs WEST at the face to that corner, then turns 42 deg south-west along the top to the big
# shield at (3.1, -13.8). Measured (fix10, 2026-11-17): head 3/3 reach 4 / 4 / 6.5 s, 0 episodes, cornerD 0.01 m; --plant no-pen-fix: setup 1 never
# (2 episodes, held at (6.6, -9.8), 1.8 m short of the corner), setup 2 never (3 episodes), setup 3 reaches in 6.5 s - FAIL. Same driver, bar and SETUP
# test; only the anchors and the start band (PEN_START_Y, the terrace top's height) moved.
PEN_MAP, PEN_SEED, PEN_PRE_S, PEN_T = "isla_viva", 5, 20.0, 30.0
PEN_GOAL, PEN_CORNER, PEN_FACE_FOOT = (3.1, -13.8), (4.88, -9.84), (0.0, -10.6)
PEN_SETUPS = ((22.6, -7.2, 100), (18.0, -6.0, 40), (22.6, -7.2, 17))
PEN_START_Y = (49.0, 50.5)                                          # the terrace top's terrain height band at the starts (SETUP); was 26.0 .. 27.5 (Volcano Rim)
PENCHECK_JS = r"""async ([sx, sz, hp, gx, gz, cx, cz, fx, fz, T]) => {
  const W = window.__LC__.W, C = window.__LC__, M = W.map, K = W.SIM, wy = M.waterY, H = (M.half || 760) - 30;
  const cl = (v) => Math.max(-H, Math.min(H, v));
  const geo = { start: +M.heightAt(sx, sz).toFixed(2), foot: +M.heightAt(fx, fz).toFixed(2), goal: +M.heightAt(gx, gz).toFixed(2) };
  const b = W.actors.filter((a) => a.isBot && a.alive && !a.downed && !a.gliding).sort((p, q) => Math.hypot(p.pos.x - sx, p.pos.z - sz) - Math.hypot(q.pos.x - sx, q.pos.z - sz))[0];
  if (!b || !b.brain) return { geo, error: 'no free bot' };
  const put = (a, x, z, y) => { a.pos.set(x, y, z); a.vel.set(0, 0, 0); a.gliding = false; if (a.obj) a.obj.position.copy(a.pos); };
  const fence = () => { for (const o of W.actors) { if (o === b || !o.alive || o.gliding) continue; const dx = o.pos.x - b.pos.x, dz = o.pos.z - b.pos.z, d = Math.hypot(dx, dz);
    if (d < 260) { const s = 265 / Math.max(0.1, d), nx = cl(b.pos.x + dx * s), nz = cl(b.pos.z + dz * s); put(o, nx, nz, Math.max(M.heightAt(nx, nz), wy) + 0.05); o.onGround = true; } } };
  fence();
  put(b, sx, sz, M.heightAt(sx, sz) + 0.05); b.onGround = true;
  const sl = b.inventory.slots; for (let i = 0; i < sl.length; i++) sl[i] = null; for (const q in b.inventory.ammo) b.inventory.ammo[q] = 0;
  sl[0] = { kind: 'weapon', id: 'ar', rarity: 1, mag: K.WEAPONS.ar.mag }; b.inventory.ammo.medium = 120; b.inventory.active = 0;
  b.hp = hp; b.shield = 50; b.lastDamageT = -99;
  { const bb = b.brain.bb; bb.target = null; bb.targetPos = null; bb.path = null; bb.pathGoal = null; bb.moveTo = null; bb.lootId = null; bb.shieldScanT = 0; bb.escUntil = -99; bb.trapLastT = -99; bb.nextPathT = 0; b.brain.nextThink = 0; }
  W.netSpawnItem({ id: 'p23pen', data: { kind: 'consumable', id: 'big_shield', count: 1 }, x: gx, y: M.heightAt(gx, gz) + 0.15, z: gz });
  const prev = W._tickHook;
  // (fix mergefix) the route's corner is looked for on EVERY tick (was: the 0.5 s samples): an early turn (bots.js EDGE_EARLY) moves it <= 1.2 m and it
  // can be taken inside one sample (the scripted corner: reached in 1-2 s)
  let cornerD = 1e9;
  W._tickHook = (w) => { if (prev) prev(w); fence(); const P = b.brain && b.brain.bb.path; if (P) for (let k = 0; k < P.length && k < 4; k++) cornerD = Math.min(cornerD, Math.hypot(P[k].x - cx, P[k].z - cz)); };
  const MOV = { LOOT: 1, ROTATE: 1, PUSH: 1, WANDER: 1, HUNT: 1, FLEE: 1, SUPPLY: 1 };
  const t0 = W.t, ring = [], eps = [], states = {}, track = [];
  let open = false, reachT = null, minD = 1e9;
  for (let i = 0; i < T * 2 && reachT == null; i++) {
    C.fastForward(0.5, 1 / 30);
    if (!b.alive) break;
    const bb = b.brain.bb, st = b.brain.state, d = Math.hypot(b.pos.x - gx, b.pos.z - gz);
    states[st] = (states[st] || 0) + 1; if (d < minD) minD = d;
    if (bb.path) for (let k = 0; k < bb.path.length && k < 4; k++) cornerD = Math.min(cornerD, Math.hypot(bb.path[k].x - cx, bb.path[k].z - cz));
    track.push([+(W.t - t0).toFixed(1), +b.pos.x.toFixed(1), +b.pos.y.toFixed(1), +b.pos.z.toFixed(1), st, bb.lootId || null]);      // (fix mergefix) + the loot goal: a parked goal reads as null
    if (d < 2.5) { reachT = +(W.t - t0).toFixed(1); break; }
    const mv = !!MOV[st] && !bb.chestId && !b.healing && !b.emoting;
    ring.push({ x: b.pos.x, z: b.pos.z, mv }); if (ring.length > 7) ring.shift();
    if (ring.length === 7 && ring.every((r) => r.mv) && Math.hypot(ring[6].x - ring[0].x, ring[6].z - ring[0].z) < 0.4) {
      if (!open) { open = true; const mt = bb.moveTo; eps.push({ t: +(W.t - t0).toFixed(1), x: +b.pos.x.toFixed(1), y: +b.pos.y.toFixed(1), z: +b.pos.z.toFixed(1), st,
        goalD: mt ? +Math.hypot(mt.x - b.pos.x, mt.z - b.pos.z).toFixed(1) : null }); }
    } else open = false;
  }
  W._tickHook = prev;
  return { geo, bot: b.id, hp, reachT, minD: +minD.toFixed(1), cornerD: +cornerD.toFixed(2), episodes: eps.length, eps, alive: b.alive, states,
           end: [+b.pos.x.toFixed(1), +b.pos.y.toFixed(1), +b.pos.z.toFixed(1)], track: track.filter((_, i) => i % 4 === 0) };
}"""


def pencheck(s, v):
    out = []
    for (sx, sz, hp) in PEN_SETUPS:
        st = s.start_match("quick", PEN_SEED, PEN_MAP, enter=True)
        s.freeze_loop()
        s.page.evaluate("(t) => window.__LC__.fastForward(t, 1 / 30)", PEN_PRE_S)
        r = s.page.evaluate(PENCHECK_JS, [sx, sz, hp, PEN_GOAL[0], PEN_GOAL[1], PEN_CORNER[0], PEN_CORNER[1], PEN_FACE_FOOT[0], PEN_FACE_FOOT[1], PEN_T])
        r["start"], r["load"] = [sx, sz], st
        out.append(r)
        print("  pencheck start (%.1f, %.1f) hp %d: bot %s reach %s s, %s stuck episodes, corner %s m, geo %s" % (
            sx, sz, hp, r.get("bot"), r.get("reachT"), r.get("episodes"), r.get("cornerD"), r.get("geo")), flush=True)
    v.data["pencheck"] = out
    name = ("pen scripted (north-west terrace, %s seed %d: a calm bot on the terrace top, its goal %.0f m away along the top past a route corner 2.3-2.5 m "
            "short of an 11.4 m face, %d setups): every setup reaches the goal in %.0f s with 0 stuck episodes on the way" % (PEN_MAP, PEN_SEED, 20, len(PEN_SETUPS), PEN_T))
    bad = [r for r in out if r.get("error") or not (PEN_START_Y[0] <= r["geo"]["start"] <= PEN_START_Y[1] and r["geo"]["start"] - r["geo"]["foot"] >= 7.0) or r.get("cornerD", 1e9) > 1.5]
    if bad:
        v.cnj(name, "SETUP missed in %d of %d setups (geometry moved, no bot, or the route did not use the corner): %s" % (
            len(bad), len(out), [{k: r.get(k) for k in ("start", "error", "geo", "cornerD")} for r in bad]))
        return
    ok = all(r["reachT"] is not None and r["reachT"] <= PEN_T and r["episodes"] == 0 for r in out)
    v.check(name, ok, [{k: r.get(k) for k in ("start", "hp", "bot", "reachT", "episodes", "eps", "cornerD", "minD", "end")} for r in out],
            "reach <= %.0f s and 0 stuck episodes, every setup" % PEN_T)



# (W9 R1 fix mergefix) --cornercheck: edgeGuard's EARLY TURN on a SCRIPTED corner (the natural case: isla_viva seed 1, s21 on Coco Village's terrace
# top (terrain 49.56), its grid route's corner (-3.8, 1.7) 0.6 m from the terrace's south face - held at every look, 2 of its 5 stuck episodes on the
# merged build). Same driver as --pencheck (PENCHECK_JS: one quick match per setup, the free bot nearest the start put there after the landings with
# that hp, an AR, no shield item, every other actor > 260 m away, a big shield at the goal - its own shield scan sends it there in LOOT). Judged per
# setup: it REACHES the goal in CORNER_T s with 0 stuck episodes on the way. SETUP (else could-not-judge): the terrace is where it was (start terrain
# 49-50 m, the face foot >= 4 m lower) and the route used the corner (a waypoint within 1.5 m of it). --plant no-early-turn MUST FAIL it.
CORNER_MAP, CORNER_SEED, CORNER_T = "isla_viva", 1, 30.0
CORNER_GOAL, CORNER_C, CORNER_FOOT = (-0.7, -1.9), (-3.81, 1.71), (-3.81, -1.3)
CORNER_SETUPS = ((-3.4, 4.7, 100), (-3.3, 5.0, 40), (-4.9, 9.4, 100))


def scripted_setups(s, seed, mp, setups, goal, corner, foot, T, tag):
    """one quick match per setup, the free bot nearest the start placed there after the landings (PENCHECK_JS); r['gen'] = the world's MAP_GEN"""
    out = []
    for (sx, sz, hp) in setups:
        st = s.start_match("quick", seed, mp, enter=True)
        s.freeze_loop()
        gen = s.page.evaluate("() => window.__LC__.W.map.genVersion")
        s.page.evaluate("(t) => window.__LC__.fastForward(t, 1 / 30)", PEN_PRE_S)
        r = s.page.evaluate(PENCHECK_JS, [sx, sz, hp, goal[0], goal[1], corner[0], corner[1], foot[0], foot[1], T])
        r["start"], r["load"], r["gen"] = [sx, sz], st, gen
        out.append(r)
        print("  %s start (%.1f, %.1f) hp %d: MAP_GEN %s, bot %s reach %s s, %s stuck episodes, corner %s m, geo %s" % (
            tag, sx, sz, hp, gen, r.get("bot"), r.get("reachT"), r.get("episodes"), r.get("cornerD"), r.get("geo")), flush=True)
    return out


# (W10 R1A fix15, orchestrator ruling R-g 2026-11-18: FIXTURE ANCHOR) The pen / corner rows test the bots' steering code (EDGE_TURN, the calm-lag hold,
# EDGE_EARLY), not the town layout, and the MAP_GEN 9 homes towns re-laid the terraces they were written against (passes 12-14: no natural spot in
# 3 maps x seeds 1-8 where the head passes and those plants fail). They now run on a PINNED WORLD: the world generator of the released build
# e7a7426c6 (MAP_GEN 8) - maps.js, housegen.js, towngen.js, citykit.js, loot.js and the three kit / collider data files, listed with their git blob ids
# and sha256 in fixtures/probe_world_e7a7426c6.json - served in place of the head's by the harness (the plants' own mechanism: DiskServer overrides, in
# a second browser session of THIS process, --pencheck / --cornercheck only). The bots and the nav grid (bots.js, sim/navgrid.js) and every other file
# are the head's, untouched; a planted fault is served into the head's bots.js in that session exactly as in the first. GATING: nothing in the game
# changes - no game file is edited, and nothing is served differently outside these two probe_match rows (a normal match, phones and cost are
# untouched). The terrace corners are then EXACTLY the ones the rows were written against (terrain, houses with their rooms / doors, colliders, loot),
# and the same anchors, setups, driver (PENCHECK_JS: the free bot nearest the start - s18 at the pen, s48 at the corner, as on e7a7426c6), bars and
# SETUP tests apply. SETUP (else could-not-judge): every fixture file read from git matches its sha256, and every setup's world reports MAP_GEN 8.
# Why the whole world and not a box: fix15 first overlaid the two boxes' lattice nodes + colliders (sampled from e7a7426c6) on the head's map; on
# e7a7426c6 ITSELF that patch read setup 1 of the pen in 26.5 s with 1 stuck episode (natural: 11.5 s, 0) - the bot starts inside the hut
# volcano_rim@p34 and walks for loot in volcano_rim@p33: room records and house loot a terrain + collider patch does not carry.
# Measured (fix15, head d9e739f4d + this harness; e7a7426c6 natural in brackets): pen 11.5 / 8.5 / 11.5 s, 0 episodes [same]; --plant no-calm-lag setup 3
# never reaches [never]; --plant no-pen-fix never x3 [never x3]; corner 1 / 1.5 / 2 s [same]; --plant no-early-turn never x3 [never x3].
WORLD_FIXTURE = "probe_world_e7a7426c6.json"
PENFX_GOAL, PENFX_CORNER, PENFX_FACE_FOOT = (-67.0, -44.5), (-71.6, -77.6), (-80.0, -78.0)     # the W9 anchors on e7a7426c6, verbatim
PENFX_SETUPS = ((-63.4, -77.6, 17), (-66.0, -79.0, 17), (-63.4, -77.6, 40))                  # setup 3 (s18, 40 hp, the hut's west doorway): --plant no-calm-lag
PENFX_START_Y = (26.0, 27.5)


def world_fixture():
    """the pinned world's files from git, each checked against its sha256 (a missing blob or a mismatch: EnvFailure = could-not-judge)"""
    import hashlib
    fx = json.load(open(os.path.join(HERE, "fixtures", WORLD_FIXTURE), encoding="utf-8"))
    g, files = C.git_blobs(fx["build"]), {}
    for rel, m in fx["files"].items():
        body = g.read(rel)
        if body is None or hashlib.sha256(body).hexdigest() != m["sha256"]:
            raise C.EnvFailure("world fixture %s: %s at %s is missing or differs from its sha256" % (WORLD_FIXTURE, rel, fx["build"][:9]))
        files[rel] = body
    return fx, files


def serve_world_fixture(s, files):
    import urllib.parse
    if not getattr(s, "disk", None):
        raise C.EnvFailure("the world fixture needs --disk / --rev (it is served by the harness's DiskServer)")
    for rel, body in files.items():
        ct = "text/javascript; charset=utf-8" if rel.endswith(".js") else "application/json; charset=utf-8"
        s.disk.overrides.append((lambda url, rel=rel: urllib.parse.urlparse(url).path.endswith("/" + rel),
                                 lambda route, body=body, ct=ct: route.fulfill(status=200, body=body, headers={
                                     "Content-Type": ct, "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*"})))


def scripted_rows(args, v):
    import p23lib  # noqa: E402

    def page_errors(s, tag):
        d = s.diagnostics()
        v.check("no page errors / window errors during the runs (%s)" % tag, not (d["pageErrors"] or d["windowErrors"]),
                {"pageErrors": d["pageErrors"][:3], "windowErrors": d["windowErrors"][:3]})
    if args.plant:
        v.data["plant"] = {"name": args.plant, "edits": []}
    if args.pencheck:                          # the natural pen (ruling R-a's re-anchor, seed 5 north-west terrace) on the head's own world
        with C.Session(args, "probe_match", viewport={"width": 960, "height": 600}) as s:
            if args.plant:
                v.data["plant"]["edits"].append(p23lib.serve_patched(s, "runtime/3d/royale/bots.js", PLANTS[args.plant]))
            s.boot()
            s.freeze_loop()
            pencheck(s, v)
            page_errors(s, "head world")
    fx, files = world_fixture()
    v.data["worldFixture"] = {"file": WORLD_FIXTURE, "build": fx["build"], "files": sorted(files)}
    with C.Session(args, "probe_match_fx", viewport={"width": 960, "height": 600}) as s:
        serve_world_fixture(s, files)
        if args.plant:
            v.data["plant"]["edits"].append(p23lib.serve_patched(s, "runtime/3d/royale/bots.js", PLANTS[args.plant]))
        s.boot()
        s.freeze_loop()
        if args.pencheck:
            pencheck_fixture(s, v, fx)
        if args.cornercheck:
            cornercheck(s, v, fx)
        page_errors(s, "world fixture")


def pencheck_fixture(s, v, fx):
    out = scripted_setups(s, PEN_SEED, PEN_MAP, PENFX_SETUPS, PENFX_GOAL, PENFX_CORNER, PENFX_FACE_FOOT, PEN_T, "pencheck fixture")
    v.data["pencheck_fixture"] = out
    name = ("pen fixture (Volcano Rim on the pinned world e7a7426c6 / MAP_GEN %d, %s seed %d - see WORLD_FIXTURE: an hp-limited calm bot on the terrace top, its "
            "goal 33 m north along the top past a corner 1.5-2 m short of an 8.4 m face, %d setups): every setup reaches the goal in %.0f s with 0 stuck "
            "episodes on the way" % (fx["genVersion"], PEN_MAP, PEN_SEED, len(PENFX_SETUPS), PEN_T))
    bad = [r for r in out if r.get("error") or r.get("gen") != fx["genVersion"] or not (PENFX_START_Y[0] <= r["geo"]["start"] <= PENFX_START_Y[1]
           and r["geo"]["start"] - r["geo"]["foot"] >= 7.0) or r.get("cornerD", 1e9) > 1.5]
    if bad:
        v.cnj(name, "SETUP missed in %d of %d setups (not the pinned world, geometry moved, no bot, or the route did not use the corner): %s" % (
            len(bad), len(out), [{k: r.get(k) for k in ("start", "error", "gen", "geo", "cornerD")} for r in bad]))
        return
    ok = all(r["reachT"] is not None and r["reachT"] <= PEN_T and r["episodes"] == 0 for r in out)
    v.check(name, ok, [{k: r.get(k) for k in ("start", "hp", "bot", "reachT", "episodes", "eps", "cornerD", "minD", "end")} for r in out],
            "reach <= %.0f s and 0 stuck episodes, every setup" % PEN_T)


def cornercheck(s, v, fx):
    # (W10 R1A fix15, ruling R-g) on the pinned world (WORLD_FIXTURE): the MAP_GEN 9 terrace pad covers the face (start 49.56, foot 47.63 - SETUP missed
    # since fix10). Same anchors, setups, driver, bar and SETUP test as before, + the world must report MAP_GEN 8.
    out = scripted_setups(s, CORNER_SEED, CORNER_MAP, CORNER_SETUPS, CORNER_GOAL, CORNER_C, CORNER_FOOT, CORNER_T, "cornercheck fixture")
    v.data["cornercheck"] = out
    name = ("corner fixture (Coco Village terrace on the pinned world e7a7426c6 / MAP_GEN %d, %s seed %d - see WORLD_FIXTURE: a calm bot on the terrace top, "
            "its grid route's corner 0.6 m from the south face, %d setups): every setup reaches the goal in %.0f s with 0 stuck episodes on the way" % (
                fx["genVersion"], CORNER_MAP, CORNER_SEED, len(CORNER_SETUPS), CORNER_T))
    bad = [r for r in out if r.get("error") or r.get("gen") != fx["genVersion"] or not (49.0 <= r["geo"]["start"] <= 50.0 and r["geo"]["start"] - r["geo"]["foot"] >= 4.0)
           or r.get("cornerD", 1e9) > 1.5]
    if bad:
        v.cnj(name, "SETUP missed in %d of %d setups (not the pinned world, geometry moved, no bot, or the route did not use the corner): %s" % (
            len(bad), len(out), [{k: r.get(k) for k in ("start", "error", "gen", "geo", "cornerD")} for r in bad]))
        return
    ok = all(r["reachT"] is not None and r["reachT"] <= CORNER_T and r["episodes"] == 0 for r in out)
    v.check(name, ok, [{k: r.get(k) for k in ("start", "hp", "bot", "reachT", "episodes", "eps", "cornerD", "minD", "end")} for r in out],
            "reach <= %.0f s and 0 stuck episodes, every setup" % CORNER_T)

def pct(a, b):
    return round(100.0 * a / b, 1) if b else None


def longest_frozen(track, box=0.4):
    """Longest span (s) of consecutive alive, landed samples whose x/z stay inside a `box` m box.
    HEAL samples are not frozen (owner ruling 2026-12-16: a bot standing to use a bandage then a medkit is healing, not stuck - the bots' own
    stuck breaker exempts heals too); they drop out and split the span by the > 1.01 s gap test. The 12 s bar is unchanged."""
    pts = [r for r in track if r[4] == 1 and r[5] == 0 and r[6] != "HEAL"]
    best = (0.0, None)
    i = 0
    n = len(pts)
    while i < n:
        mnx = mxx = pts[i][1]
        mnz = mxz = pts[i][3]
        j = i
        while j + 1 < n:
            x, z = pts[j + 1][1], pts[j + 1][3]
            nx0, nx1, nz0, nz1 = min(mnx, x), max(mxx, x), min(mnz, z), max(mxz, z)
            if math.hypot(nx1 - nx0, nz1 - nz0) >= box or pts[j + 1][0] - pts[j][0] > 1.01:
                break
            mnx, mxx, mnz, mxz = nx0, nx1, nz0, nz1
            j += 1
        span = pts[j][0] - pts[i][0]
        if span > best[0]:
            best = (round(span, 1), [pts[i][0], pts[i][1], pts[i][2], pts[i][3], pts[i][6]])
        i = j + 1 if j > i else i + 1
    return best


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    C.add_common_args(ap)
    ap.add_argument("--runs", default=DEFAULT_RUNS, help="seed:map list (a repeated pair is the replay check; default %(default)s)")
    ap.add_argument("--seconds", type=float, default=1000.0, help="sim seconds per match (stops at match end)")
    ap.add_argument("--step", type=float, default=1 / 30)
    ap.add_argument("--no-paths", action="store_true", help="skip probe_paths (census + path search)")
    ap.add_argument("--paths-maps", default="isla_viva,ashgrid,deepwood")
    ap.add_argument("--paths-live", type=float, default=60.0, help="live path-sampling seconds per map (information)")
    ap.add_argument("--small-run", action="store_true",
                    help="the run list is too small for the 'sniper kills in MOST matches' row (a share of matches: Wave 7's Savanna run has 2 distinct matches): that one row is information; every other row is judged as usual")
    ap.add_argument("--farwall", action="store_true", help="also run probe_farwall (far-bot wall clipping; gates farToNearInside == 0, PLAN L5 d)")
    ap.add_argument("--hutcheck", action="store_true", help="W10 furn fix6: ONLY the hut-escape row on the real bot loop (see HUTCHECK_JS); --plant no-enclosed-plan must FAIL it")
    ap.add_argument("--hutfight", action="store_true", help="W10 furn fix7: ONLY the hut escape in a fight, think() running (see HUTFIGHT_JS); --plant fight-drops-out must FAIL it")
    ap.add_argument("--swimcheck", action="store_true", help="W9 R1B: the scripted swimmer trap (see SWIMCHECK_JS); --plant swim-exempt must FAIL it")
    ap.add_argument("--pencheck", action="store_true", help="W9 R1B pass 3: ONLY the scripted terrace-corner pen (no match runs; see PENCHECK_JS); --plant no-pen-fix must FAIL it")
    ap.add_argument("--cornercheck", action="store_true", help="W9 R1 fix mergefix: ONLY the scripted Coco Village corner (no match runs; see cornercheck); --plant no-early-turn must FAIL it")
    ap.add_argument("--sweep", action="store_true", help="W9 R1B: the episode sweep (3 maps x seeds 1-6, --no-paths, --small-run); adds the worst <= %d row" % SWEEP_WORST_MAX)
    ap.add_argument("--plant", default=None, choices=sorted(PLANTS), help="a planted fault served into bots.js (this gate must then FAIL); needs --disk / --rev")
    args = ap.parse_args()
    if args.sweep:
        args.runs, args.no_paths = SWEEP_RUNS, True
    runs = []
    for r in args.runs.split(","):
        if r.strip():
            sd, mp = r.strip().split(":")
            runs.append((int(sd), mp))
    js_match = open(os.path.join(HERE, "probe_match.js"), encoding="utf-8").read()
    js_paths = open(os.path.join(HERE, "probe_paths.js"), encoding="utf-8").read()
    js_far = open(os.path.join(HERE, "probe_farwall.js"), encoding="utf-8").read()

    def body(v):
        results, paths, far = [], [], []
        if args.hutcheck:                      # (W10 furn fix6) the hut-escape row alone (its own session and matches)
            hutcheck(args, v)
            return
        if args.hutfight:                      # (W10 furn fix7) the hut escape in a fight (think() running) alone
            hutfight(args, v)
            return
        if args.pencheck or args.cornercheck:   # (W10 R1A fix15, ruling R-g) the scripted rows: the natural pen on the head's world, then the fixture rows
            scripted_rows(args, v)              # in a second session on the pinned world (see WORLD_FIXTURE)
            return
        with C.Session(args, "probe_match", viewport={"width": 960, "height": 600}) as s:
            if args.plant:
                sys.path.insert(0, os.path.join(HERE, "p23"))
                import p23lib  # noqa: E402
                v.data["plant"] = {"name": args.plant, "edits": p23lib.serve_patched(s, "runtime/3d/royale/bots.js", PLANTS[args.plant])}
            s.boot()
            s.freeze_loop()
            for k, (seed, mp) in enumerate(runs):
                t0 = time.time()
                st = s.start_match("standard", seed, mp, enter=True)
                s.freeze_loop()                         # startMatch may restart the kernel loop
                watch = ["s21"] if (seed == 1 and mp == "isla_viva") else []
                res = s.page.evaluate(js_match, [seed, mp, args.seconds, args.step, 0, 1, 1, watch])
                res["wallTotal"] = round(time.time() - t0, 1)
                res["load"] = st
                res["run"] = k
                results.append(res)
                wids = collections.Counter(x["wid"] or "none" for x in res["kills"])
                print("  run %d seed %d %s: phase %s->%s->%s simT %s over %s winner %s kills %d %s wall %.0f s (sim %.0f s)" % (
                    k, seed, res["map"], res["phaseAfterStart"], res["phaseAfterLobby"], res["phaseEnd"], res["simT"], res["over"],
                    res["winner"], len(res["kills"]), dict(wids), res["wallTotal"], res["wallS"]), flush=True)
                C.save_report("probe_match_raw", {"results": results}, out=os.path.join(C.REPORTS, "probe_match_raw_partial.json"))
            if not args.no_paths:
                for i, mp in enumerate([m for m in args.paths_maps.split(",") if m]):
                    t0 = time.time()
                    s.start_match("standard", 11 + i, mp, enter=False)
                    s.freeze_loop()
                    r = s.page.evaluate(js_paths, [11 + i, mp, args.paths_live, 1 / 30, 1])
                    r["wall"] = round(time.time() - t0, 1)
                    paths.append(r)
                    print("  paths %s: %s; census %s" % (mp, r["navSrc"], json.dumps(r["census"])), flush=True)
                    for D, row in r["exp"].items():
                        print("     D=%4s n=%2d game-useful %2d | verbatim-mid %2d | start-centred %2d" % (D, row["n"], row["gameUseful"], row["midUseful"], row["startUseful"]))
            if args.swimcheck:
                swimcheck(s, v)
            if args.farwall:
                for seed, mp in ((1, "isla_viva"), (7, "isla_viva")):
                    s.start_match("standard", seed, mp, enter=True)
                    s.freeze_loop()
                    far.append(s.page.evaluate(js_far, [seed, mp, 400, 1]))
            d = s.diagnostics()
        v.data["results"] = results
        v.data["paths"] = paths
        v.data["farwall"] = far
        # ---------------- verdicts ----------------
        bad_phase = [(r["seed"], r["map"], r["phaseAfterLobby"]) for r in results if r["phaseAfterLobby"] not in ("drop", "match")]
        v.check("every run left the lobby by a REAL Enter (storm on)", not bad_phase, bad_phase or [r["phaseAfterLobby"] for r in results])
        seen, distinct = set(), []
        for r in results:
            key = (r["seed"], r["map"])
            if key not in seen:
                seen.add(key)
                distinct.append(r)
        ei = [e for r in distinct for e in r["endInv"]]
        kills = [k for r in distinct for k in r["kills"]]
        wids = collections.Counter(k["wid"] or "none" for k in kills)
        gun = sum(n for w, n in wids.items() if w not in GUN_WIDS_EXCLUDED)
        ps = pct(wids.get("pistol", 0), gun)
        v.check("pistol share of gun kills <= 35 %", ps is not None and ps <= 35, {"pistolKills": wids.get("pistol", 0), "gunKills": gun, "pct": ps, "byWeapon": dict(wids)},
                expect="<= 35 % (was 60.2 %)")
        eol = pct(sum(1 for e in ei if e["active"] == "pistol"), len(ei))
        v.check("bot lives that end holding the pistol <= 40 %", eol is not None and eol <= 40, {"pct": eol, "n": len(ei)}, expect="<= 40 % (was 74.8 %)")
        bn = sum(r["agg"].get("betterN", 0) for r in distinct)
        bh = sum(r["agg"].get("betterHoldPistolN", 0) for r in distinct)
        rn = sum(r["agg"].get("rawBetterN", 0) for r in distinct)
        rh = sum(r["agg"].get("rawHoldPistolN", 0) for r in distinct)
        v.check("carrying a better gun but holding the pistol < 5 % (landed samples, raw-DPS gunScore)", rn > 0 and pct(rh, rn) < 5,
                {"holdPistol": rh, "carryBetter": rn, "pct": pct(rh, rn)},
                expect="< 5 % ('better' = a LOADED gun with a higher sim gunScore than the common pistol; 'holds the pistol' = a pistol "
                       "scoring below that gun; range is ignored - the value-aware row below judges range)")
        v.info("audit definition of the same row (comparable with the audit's 74.8 % era numbers; counts a held rare pistol and dry guns)",
               {"holdPistol": bh, "carryBetter": bn, "pct": pct(bh, bn)})
        # VERIFY.md #24: the range/ammo-aware variant (L6 pmdiag; probe_match.js valueBetter) beside the raw-DPS one
        if not any(r["agg"].get("valueAware") for r in distinct):
            v.cnj("carrying a better gun (range/ammo-aware value) but holding the pistol < 5 %", "the sim exposes no gunValueAt")
        else:
            vb = sum(r["agg"].get("valBetterN", 0) for r in distinct)
            vh = sum(r["agg"].get("valHoldPistolN", 0) for r in distinct)
            vj = sum(r["agg"].get("valJudgedN", 0) for r in distinct)
            bd = collections.Counter()
            for r in distinct:
                bd.update(r["agg"].get("valByDist") or {})
            v.check("carrying a better gun (range/ammo-aware value) but holding the pistol < 5 %", vb > 0 and pct(vh, vb) < 5,
                    {"holdPistol": vh, "carryBetterByValue": vb, "pct": pct(vh, vb), "judgedSamples": vj, "holdPistolByFightDist": dict(bd),
                     "examples": [x for r in distinct for x in (r.get("valSamples") or [])][:6]},
                    expect="< 5 % ('better' = beats the pistol slot by bots.js's own rule: sim gunValueAt at the live fight's range/EHP "
                           "or the idle mean, own mag + reserve, swap price 0.4 s, margin 1.15; swap-gate/reload/consumable samples skipped)")
        sn = [r for r in distinct if any(k["wid"] == "sniper" for k in r["kills"])]
        sn_detail = {"matchesWithSniperKills": len(sn), "matches": len(distinct), "sniperKills": wids.get("sniper", 0)}
        if args.small_run:
            v.info("sniper kills > 0 in most matches (--small-run: %d distinct matches are too few for a share of matches; information)" % len(distinct), sn_detail)
        else:
            v.check("sniper kills > 0 in most matches", len(sn) * 2 > len(distinct), sn_detail, expect="> half (was 4 sniper kills in 539)")
        stuck_rows, ep_rows = [], []
        for r in distinct:
            ag = r["agg"]
            share = pct(ag["stuckNetN"], ag["movingN"])
            per = collections.Counter(e["id"] for e in r["stuckEp"])
            worst = per.most_common(1)[0] if per else (None, 0)
            stuck_rows.append({"seed": r["seed"], "map": r["map"], "stuckPct": share, "moving": ag["movingN"], "everStuck": ag["everStuck"],
                               "longestFrozen": r.get("maxStuck", [])[:3]})
            ep_rows.append({"seed": r["seed"], "map": r["map"], "worstBot": worst[0], "episodes": worst[1]})
        v.check("stuck < 2 % of moving samples in every run", all(x["stuckPct"] is not None and x["stuckPct"] < 2 for x in stuck_rows), stuck_rows,
                expect="< 2 % (was 12-27 % on isla_viva)")
        v.check("no bot with > 5 stuck episodes in a run", all(x["episodes"] <= 5 for x in ep_rows), ep_rows)
        if args.sweep:
            v.check("episode sweep: the worst bot's stuck episodes <= %d in every run (3 maps x seeds 1-6)" % SWEEP_WORST_MAX,
                    len(ep_rows) == 18 and all(x["episodes"] <= SWEEP_WORST_MAX for x in ep_rows), ep_rows, "<= %d" % SWEEP_WORST_MAX)
        # (W9 R1B) swim-trap: stuck episodes while swimming, per bot per run (the loop breaker's water branch; probe_match.js stuckEp inWater)
        sw_rows = []
        for r in distinct:
            per = collections.Counter(e["id"] for e in r["stuckEp"] if e.get("inWater"))
            worst = per.most_common(1)[0] if per else (None, 0)
            sw_rows.append({"seed": r["seed"], "map": r["map"], "worstBot": worst[0], "swimEpisodes": worst[1], "botsWithSwimEp": len(per),
                            "eps": [{k: e.get(k) for k in ("id", "t", "x", "z", "st", "goalD")} for e in r["stuckEp"] if e.get("inWater") and e["id"] == worst[0]][:6]})
        v.check("swim-trap: stuck episodes while swimming <= %d per bot in every run" % SWIM_TRAP_MAX,
                bool(sw_rows) and all(x["swimEpisodes"] <= SWIM_TRAP_MAX for x in sw_rows), sw_rows, "<= %d per bot" % SWIM_TRAP_MAX)
        s1 = [r for r in results if r["seed"] == 1 and r["map"] == "isla_viva" and r.get("track", {}).get("s21")]
        if not any(r["seed"] == 1 and r["map"] == "isla_viva" for r in results):
            v.info("seed 1 isla_viva: s21 leaves Coco Village", "not part of this --runs list (a Savanna-only run, Wave 7); the default run judges it")
        elif not s1:
            v.cnj("seed 1 isla_viva: s21 leaves Coco Village", "no seed-1 isla_viva run with a track for s21")
        else:
            rows = []
            for r in s1:
                coco = next((p for p in r.get("pois", []) if p.get("name") == "Coco Village"), None)
                tr = r["track"]["s21"]
                landed = [x for x in tr if x[5] == 0 and x[4] == 1]
                left = bool(coco) and any(math.hypot(x[1] - coco["x"], x[3] - coco["z"]) > coco["r"] for x in landed)
                died = next((x[0] for x in tr if x[4] == 0), None)
                fz = longest_frozen(tr)
                # never frozen >= 12 s (L6's hard breaker) AND it got out (left the POI radius) or died fighting
                ok = fz[0] < 12 and (left or died is not None)
                rows.append({"run": r["run"], "leftCoco": left, "diedAt": died, "longestFrozenS": fz[0], "frozenAt": fz[1], "coco": coco, "ok": ok})
            v.check("seed 1 isla_viva: s21 is never frozen >= 12 s and leaves Coco Village (or dies)", all(x["ok"] for x in rows), rows,
                    expect="leaves (was frozen t=29.9-358.9 s in a 2nd-floor corner)")
        by = collections.defaultdict(list)
        for r in results:
            by[(r["seed"], r["map"])].append(r)
        reps = [(k, rs) for k, rs in by.items() if len(rs) >= 2]
        if not reps and args.sweep:
            v.info("the same seed twice: identical fingerprints and placements", "--sweep has no repeated (seed, map): the default run judges replay")
        elif not reps:
            v.cnj("the same seed twice: identical fingerprints and placements", "no repeated (seed, map) in --runs")
        else:
            rows = []
            for k, rs in reps:
                a, b = rs[0]["fp"], rs[1]["fp"]
                div = next((i for i in range(min(len(a), len(b))) if a[i] != b[i]), None)
                same = div is None and len(a) == len(b) and rs[0]["placements"] == rs[1]["placements"]
                rows.append({"seed": k[0], "map": k[1], "same": same, "firstDivergenceSample": div, "approxT": None if div is None else div * 5,
                             "fpLens": [len(a), len(b)], "winners": [rs[0]["winner"], rs[1]["winner"]], "simT": [rs[0]["simT"], rs[1]["simT"]]})
            v.check("the same seed twice: identical fingerprints and placements", all(x["same"] for x in rows), rows,
                    expect="identical (was: diverges at ~25 s)")
        diff = None
        for i, r1 in enumerate(distinct):
            for r2 in distinct[i + 1:]:
                if r1["map"] == r2["map"] and r1["seed"] != r2["seed"]:
                    diff = (r1, r2)
                    break
            if diff:
                break
        if not diff:
            v.cnj("a different seed gives a different match", "no two distinct seeds on one map in --runs")
        else:
            v.check("a different seed gives a different match", diff[0]["fp"] != diff[1]["fp"],
                    {"seeds": [diff[0]["seed"], diff[1]["seed"]], "map": diff[0]["map"]})
        if not args.no_paths:
            for r in paths:
                c = r["census"]
                guns = sum((c.get("floorWeapons") or {}).values()) + c.get("chests", 0)
                players = 50
                v.check("census %s: (floor guns + chests) / players >= 3" % r["map"], guns / players >= 3,
                        {"floorGuns": sum((c.get("floorWeapons") or {}).values()), "chests": c.get("chests"), "perPlayer": round(guns / players, 2),
                         "floorWeapons": c.get("floorWeapons")}, expect=">= 3 (was 1.42 isla_viva)")
                v.check("census %s: >= 8 light-ammo boxes on the floor" % r["map"], (c.get("ammo") or {}).get("light", 0) >= 8,
                        {"light": (c.get("ammo") or {}).get("light", 0), "ammo": c.get("ammo")}, expect=">= 8 (was 1 on isla_viva)")
                for D in ("120", "180"):
                    row = r["exp"].get(D) or r["exp"].get(int(D)) or {}
                    v.check("paths %s: the game's search is usable for >= 15/30 blocked pairs at %s m" % (r["map"], D),
                            row.get("n", 0) >= 20 and row.get("gameUseful", 0) >= 15,
                            {"useful": row.get("gameUseful"), "n": row.get("n"), "source": r["navSrc"]}, expect=">= 15/30 (was 0/30 beyond 120 m)")
                v.info("paths %s live sampling (information)" % r["map"], r.get("live"))
        # information
        early = [sum(1 for k in r["kills"] if k["t"] < 60) for r in distinct]
        v.info("pacing: deaths before 60 s per match / match end (s)", {"deathsBefore60": early, "end": [r["simT"] for r in distinct],
                                                                       "over": [r["over"] for r in distinct]})
        csl = sum(r["agg"]["carrySniperLauncherN"] for r in distinct)
        cnh = sum(r["agg"]["carryNotHoldN"] for r in distinct)
        v.info("carrying sniper/launcher but holding the pistol (samples)", {"pct": pct(cnh, csl), "n": csl})
        v.info("dry: all guns dry / active gun dry (% of landed samples)", {
            "allDry": pct(sum(r["agg"]["allDryN"] for r in distinct), sum(r["agg"]["landedN"] for r in distinct)),
            "activeDry": pct(sum(r["agg"]["activeDryN"] for r in distinct), sum(r["agg"]["landedN"] for r in distinct))})
        if far:
            # PLAN L5 gate (d: far bots keep blockedHoriz + supportAt): no bot that stood inside a wall while far (> 250 m from
            # the camera, the old terrain-only LOD) is still inside it once it comes near
            ftn = sum(r.get("farToNearInside", 0) for r in far)
            v.check("far-bot wall clipping: farToNearInside == 0 (probe_farwall, --farwall)", ftn == 0,
                    {"farToNearInside": ftn, "runs": [{k: r.get(k) for k in ("seed", "map", "simT", "farN", "farIn", "nearN", "nearIn", "farToNearInside", "ex")} for r in far]},
                    expect="0 (L5 d)")
        v.check("no page errors / window errors during the runs", not (d["pageErrors"] or d["windowErrors"]),
                {"pageErrors": d["pageErrors"][:3], "windowErrors": d["windowErrors"][:3]})
    return C.run_gate("probe_match", body, args)


if __name__ == "__main__":
    sys.exit(main())
