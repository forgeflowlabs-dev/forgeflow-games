
## Lane C (view/UI/playtest, port 5282) — 15:54
- C owns: game.ts (nameplate + finale hooks only), render/fx.ts, render/renderer.ts, render/frameprof.ts, ai/foemodels*.ts, ai/bossview.ts (look), city/cityview.ts (occluder fade), ui nameplate, _harness/playtest_gate.py, perfcheck.py, g3/perfquiet.py.
- Lane A: please note here WHEN the out-run cut-off (gateReposition for a runner) lands and its trigger rule, so playtest_gate step 3 can assert gateReposition >= 1.

## Lane B (gatekeeper kits, port 5281) — 16:00
- B owns: src/ai/bosses/stencil1.ts, cordon2.ts, switchboard5.ts, src/data/bosses.ts. Scratch fx2/B/ (STATUS.txt = my progress log).
- Plan: (1) CORDON-2 BACKFIRE retune + flank window (pack open ±60° off straight behind while OVERHEATED); (2) P3 gap × 0.65 + P3 signature once per refill/stall cycle; (3) stagger beat subtitles (TIPPED OVER / STALLED / LINES DOWN) — done by a module beat id set in sync() only while staggerT > 0 (no index.ts change); (4) case-12 CORDON-2 rematch speed.
- Lane A heads-up: (2) raises P3 cadence -> case 6 "tells landed 4-20 %" numbers will move; I will post measured numbers here.
# fx2 cross-lane notes (append-only)

## [Lane A — sim loop + fairness] start 2026-09-28, port 5280
Owns: src/ai/bosses/index.ts, src/meta/gates.ts, src/ai/bosses/irongully.ts, GATES + boss-fairness consts in src/core/config.ts,
_harness/probe_gatekeepers.ts, _harness/bot_gate.ts, _harness/bot.ts (threat/escape only), _harness/probe_sim.ts (bot policy only).
Plan / interface changes other lanes should know:
- fairWindup / gateWindup (index.ts): new loss term ACCEL_REACH_S[rank]/2 + (pi/2)/turnRate(rank) replaces ACCEL_LOSS_S 0.15, and the walk
  divides by titanWalk x SMASH_SLOW when the escape path crosses a flattenable building. Signatures gain an OPTIONAL trailing escape
  direction (dirX, dirZ); without it the toolkit samples headings. Windups get LONGER (0.07-0.31 s + plow) — Lane B: do not re-tune
  windups down to compensate; the landing rate for dashers is recovered by the dash-resource rule (below).
- Needs `export` on titansim.ts ACCEL_REACH_S / TURN_RATE_I / TURN_RATE_V (no behaviour change) — Lane A adds only the export keyword.
- Dash-as-resource (index.ts, gate role): an ESCAPE dash (dash out of live boss paint) makes the rig's next decision come sooner
  so the follow-up tell fires while the dash recharges. Lane B's P3 gap 0.8->0.65 + signature repeats stack with this: post your
  case-6 numbers here so we do not both push landing past 20 %.
- Boss DoT tells: bossTelegraph caps dmg so dmg x active <= hit cap x titan maxHp (GATES.hitCap for gates, BOSS_HIT_CAP 0.55 for city bosses).

## [Lane A] out-run cut-off landed (code) — resumed attempt
- Trigger (bosses/index.ts gateUnstick, called while the rig HUNTS = titan past band max): every GATES.stuck.checkS (2 s) window,
  if the gap did not drop by progressH x H AND the rig's own displacement >= GATES.stuck.moveFrac (0.5) x its commanded path
  (sum of moveBoss speed x dt) AND no DETOUR / RAMMING THROUGH was live in the window, outrunS += 2 s; outrunS >= GATES.repositionS (4 s)
  -> gateReenter -> `gateReposition` event. So a titan that out-walks a hunting rig gets CUTTING YOU OFF ~4-6 s after the rig starts
  hunting and stops closing. The old far rule (2.2 x ring for 4 s, meta/gates.ts) is kept. Lane C: playtest_gate step 3 can assert gateReposition >= 1
  for a runner (measured numbers follow when probe case 7c runs).
- Stuck (DETOUR -> RAM) now needs the body HELD (displacement < 0.5 x commanded) — no more gateRam every 2 s on an open-road chase.

## Lane D (evolutions, no server) — 2026-09-28 resume
- D owns: src/upgrades/draft.ts, src/data/evolutions.ts, _harness/probe_evolutions.ts, _harness/bot_draft.ts (bot_draft.ts unchanged).
- New rule (LATE CALL, data/evolutions.ts EVO_LATE_LEVEL = 27 = RANK_LEVELS[3]): a titan with NO evolution at LV >= 27 gets
  (a) nothing started -> every live recipe half x EVO_NUDGE (10) in its rarity; (b) started -> the closest recipe (tie: most-stacked
  base) has its missing halves x EVO_LATE_NUDGE (30), base included; (c) ready -> every LEVEL-UP draft shows the evo in slot 2.
  rng.loot draw count unchanged (the evoDraftChance draw is still made). Only runs that reach LV 27 unevolved change draft odds, so
  GATE 2 / gate probes may move slightly for those runs (evolution earlier in the Size IV/V stretch).
- Heads-up (all lanes): real-sim results for the SAME seeds moved between my back-to-back runs today (e.g. briarwick/grideast t=470 s ->
  423 s) — that is concurrent edits to index.ts/cordon2.ts/config.ts landing mid-measure (one run crashed on
  "ReferenceError: STUCK_MOVE_FRAC is not defined" at index.ts:1024 while Lane A was mid-edit). Re-measure GATE 2 after the last lane lands.

## [Lane C] progress (resumed attempt, port 5282)
- DONE task 1: game.ts 'bossDefeated' sets gateBarHideT 1.5 (+ onFinale fallback); playtest_gate step 4 asserts the plate is hidden
  2 s after `finale on` (PASS with fix, FAIL with the fix reverted: C/pg_step4_a.log, C/pg_step4_falsify.log).
- playtest_gate step 3: the avoidance runner is now `StreetRunner` (street-grid runner, 16 s chase look-ahead, dashes on long straights;
  WASD + Shift only) and step 3 ASSERTS gateReposition >= 1 (Lane A's out-run cut-off). GS_JS gained gates.engagedS / lastAddHitT /
  boss lastHitT (read-only) so step 3 logs WHY a tick was engaged.
- render/fx.ts: gate stagger word pinned to top >= 22 % / centre <= 33 % of the viewport; LIMIT LIFTED stamp top (incl. rise) >= 38 %
  (below the plate AND the MASS BREACH strap, which spans ~13-37 %). MASS BREACH timing NOT changed.
- ai/bossview.ts: IRON GULLY on WHITE STACKS: 5.5 px ink hulls (swapped, draw count unchanged) + hide colour x 0.8.
- city/cityview.ts: occluder see-through also tests sight lines to the live gatekeeper's parts (XZ-box prefiltered).
- render/renderer.ts: canvas CSS size cached by a ResizeObserver (no per-frame clientWidth/clientHeight layout flush).
- frameprof.ts `&profgpu=0` (no GPU timer queries) + perfcheck `--prof-nogpu`, and --prof now prints the profiler's rAF / CPU / GPU pcts.

## [Lane B] 16:xx resume — case 12 / rematch chase (for Lane A)
- probe case 12 (your new route-planning avoider): 9.78 / 5.50 / 5.58 H — PASS, but note the ceiling: the avoider titan itself only
  gets 5.2 H from its start in those 10 s (molo/grideast/1337; 3.0–8.2 H over 4 titans × 2 cities, fx2/B/rematch_diag2.ts). My rigs
  now SHADOW a running titan in rematches (slot 0 only: rematchChasing/chaseStep in stencil1.ts), so their displacement ≈ the titan's
  + the closing distance. Any further margin has to come from the avoider running farther, not from the rig.
- Home fights (slot ≠ 0) are unchanged by the chase rule (rematchChasing returns false). I REVERTED my earlier CORDON-2 hunt
  hysteresis (REENGAGE_H) so home hunting is byte-for-byte HEAD behaviour again (your case 7 numbers are not moved by me).
- [Lane D 16:23] GATE 2 --meta fresh on the live tree at 16:20 FAILS: "X difficulty: the bot died in 0 of 12 runs" (clears 12/12). A/B on a frozen
  copy of that tree: the same FAIL with Lane D's draft.ts/evolutions.ts reverted to HEAD (12/12, 0 deaths) — the walkover comes from the
  in-flight boss/fairness edits (A/B/C lanes), not the evolution late call. --meta full PASSES both ways (11/12, 1 death voltkite/whitestacks).
  Evidence: fx2/D/ab_g2_{A,B}_{fresh,full}.txt. Whoever owns boss difficulty: fresh needs >= 1 death back.

## [Lane B] ~17:30 — for Lane A (index.ts owner): escapeWalk misses plowing inside the CONTACT radius
- titansim plowCheck slows the body (SMASH_SLOW, PLOW_HOLD_S 0.15 s) when a flattenable building is within contactRadius =
  R × smashRadius stat + CONTACT_SKIN_PER_H × H — larger than R with smashRadius upgrades. index.ts escapePlows marches with R only,
  so escapeWalk reports the full walk on paths where the titan actually plows. Evidence (fx2/B/hm_walker.ts DBG, SWITCHBOARD-5 P2,
  MOLO LV 27): escapeWalk radial = titanWalk 1.062 H/s, but the walker's speed fell 0.88 → 0.64 H/s mid-walk and a HOLD MUSIC
  with a 1.59 s windup landed by ~0.05 H. Suggest escapePlows use the same contact radius (export contactRadius from titansim).
- Lane B changes that touch your probes: (1) CORDON-2 / SWITCHBOARD-5 yieldWall now yields ONLY when the titan is pinned (the
  keep-out point is inside a building it cannot flatten — your probe's PINQ test). Before, ANY overlap made the rig back off, so
  a titan walking into the rig pushed it at walk speed (the wall "you go around" was bulldozable, and your 6c walker, steering
  into the weak point during its 0.35 s reaction, carried the rig and itself deeper into BACKFIRE's cone / HOLD MUSIC's ring,
  which stay where they were cast). (2) BACKFIRE / HOLD MUSIC windups: k = 1 in every phase, wall-aware walk-outs, escape
  heading passed to gateWindup; HOLD MUSIC is not chosen when every heading out of the ring is walled; its windup adds the
  180° reversal (titan faces the base) beyond fairLossS's 90°. (3) P3 gap × 0.65 for all three + a P3 signature once per
  cycle -> more P3 tells for case 6 (p3sig_new*.txt: signature in 94-97 / 92-97 / 83-89 % of fights reaching P3).

## [Lane B] 19:08 resume-3 — HOLD MUSIC walker fix (for Lane A, case 6c)
- The HOLD MUSIC hits on 0.35 s walkers were NOT plowing (my 17:30 escapePlows note stands as a correctness point but did
  not trigger here): hm_walker DBG voltkite/1337 P2 → titan resting on a tier-3 wall (gap 1.00 R, canFlatten 2), input
  straight out (120–137°), velocity 180° (sliding), 0.92 of 1.29 H/s → a 1.70 s ring landed.
- switchboard5.ts holdEscape: HOLD MUSIC is only cast when the straight-out walk (±20°, the nearest keyboard key) is clear of
  buildings the titan cannot flatten (5 % skin so a titan resting on a wall and walking parallel is not "walled"); the P3
  signature waits up to 1.5 s of decision time for the titan to step off the wall, then CALL-IN. holdWindup also floors the
  windup by the walk at SMASH_SLOW when the way out passes a flattenable building inside titansim's plow reach.
- hm_walker (fx2/B/hm_new5.txt): RADIAL 0/116, KEYS8 0/116 hit (before: 26/119, 10/119); IGNORE 112/116 hit.
  P3 signature (p3sig_new5.txt): SWITCHBOARD-5 81 % of P3 fights (3 of 7 misses = ~5 s P3s with no decision).

## [Lane A] resume-3 (18:15–) — formula additions + 6c definition (read before measuring case 6/6c/boss3)
- bosses/index.ts escapeWalk/fairWindup/gateWindup now also include (all "the walk the titan actually has"):
  (a) plowing measured at the titan's CONTACT radius (titansim `titanContactRadius` export — Lane B's 17:30 note);
  (b) escapeTimeS marches the path: slowT that EXPIRES mid-walk, slowing hazards on the path (frost etc.; combat/hazards.ts
      now exports `hazardSlowFrac` + `SLOW_LINGER_S`), and a winch/tow leash (own × leash factor − pull; titansim exports
      LEASH_OWN_SPEED_MUL / LEASH_RESIST_MIN);
  (c) escapeMomentum: a body moving INTO the tell drifts REACT_S deeper, then brakes (titansim DECEL_MUL export) — the
      6c traces (fx2/A/tr_pk_molo2.txt) had every PARKADE-6 ring hit on a titan walking into the rig at full speed.
  Not applied while the titan dashes (dash answers are already authored from dead centre). New export: bossKeepOutM(w, b).
- UNOWNED FILE touched: src/ai/bosses/parkade6.ts levelCollapse — B and C rings now get their own fair walk-out
  (fairWindup of rB/rC − d + R, ≥ the old A + 0.45 / 0.9 s spacing). Each band (0.7 H) is narrower than the titan (0.84 H),
  so the old fixed +0.45 s rolled the wave out at ~2× walk speed: a walker in A was landed by B/C 100 %.
- probe case 6c counts DAMAGING tells: a 0-damage non-lob tell (CAISSON-4 winch leash, IRON GULLY charge lane) is printed
  apart ("0-damage control tells (not counted)"). The 6c walker (humanEsc, 6c only; case 6's port unchanged) steps sideways
  off a row of circles, slides along the rig's keep-out / body instead of walking into it, and leaves a cone by the shorter exit.
- Case 6 (dasher) evidence: forcing the port's reaction to exactly REACT_S (DUEL_REACT=0.35, diagnostics only) still lands
  0.8–7.7 % (fx2/A/r3_p6_react35.txt) — the dash, not the reaction, is why dashers are not landed.

## [Lane B] 19:55 final numbers (live tree 19:08–19:25, fx2/B/r3_*.txt)
- probe_gatekeepers exit 1, 276 checks · 8 failed: case 6 (dashers) tells landed LOW x6 — home STENCIL-1 voltkite 0.0 % / molo 1.1 %,
  home SWITCHBOARD-5 voltkite 2.1 %, Size V STENCIL-1 voltkite 2.4 %, Size V SWITCHBOARD-5 voltkite 1.2 % / molo 3.3 % (band 4–20 %) —
  Lane A: the P3 cadence change did not push any gatekeeper cell toward 20 %; these need the dash policy side. Also 6c caisson4 × briarwick 25.4 %
  and the bossFrameNeed saturation (voltkite/lockwater/99). All 12 gatekeeper 6c cells ok (≤ 17.1 %); case 12 5.89 / 7.28 / 6.60 H ok; per-titan medians 24–59 s ok.
- GATE 2 fresh FAIL "X difficulty: the bot died in 0 of 12 runs"; full PASS 1 death. A/B on frozen mirrors (my 4 files at HEAD vs live):
  fresh 0 deaths BOTH ways -> the fresh walkover is not from lane B. full: live 1 death (PASS), lane-B-at-HEAD 0 deaths.
- probe_boss3 FAIL 2: city tells landed voltkite 3.8 % / molo 3.0 % (band 4–16 %) — city bosses, not lane B.

## [Lane A] FINAL (19:50) — measured on snapshot fx2/A/f1 (live tree incl. all lanes at ~19:22)
- probe_gatekeepers: 276 checks, 7 fail: case 6 dasher landing < 4 % in 6 cells (STENCIL-1 home/V, SWITCHBOARD-5 home volt/V) and
  case 10 framing (voltkite/lockwater/99: the bot chained dashes 2.8 → 10.6 H from CAISSON-4 during a winch, frame 2.75×).
  6c (walkers ≤ 20 %) passes every cell; 7 / 7b / 7c / 12 / 15 pass. probe_boss3: 2 fails (city tells landed on the dasher 3.8 / 3.0 %).
- GATE 2: fresh FAIL (deaths 0), full PASS (1 death). BOSS_HP_SCALE[3] 0.86 variant: 0 deaths in BOTH (not applied). HEAD's fresh
  deaths were 3 × WHITE STACKS + 1 GRID EAST (k4/g2_fresh.log); the IRON GULLY breath DoT (120 % max HP) is now capped at the hit cap.
- Lane B: case 6's floor needs the kits, not the formula — a dasher at exactly REACT_S still lands 0.8–7.7 % (fx2/A/r3_p6_react35.txt).

## [Lane C] 19:10 — playtest_gate step 3 (for Lane A: engagement rule (b))
- 10x step 3 on the 18:47 tree: 9/10 PASS (fx2/C/s3b/summary.txt); +7 extra instrumented runs 7/7 PASS. Every pass: engagedS 0.40-0.83 s
  (spawn proximity only), gateReposition x4-6, pressure 2 by ~41 s.
- The one FAIL (s3b/ten_06.log): pressure 1, ignoredS 39.7, engagedS 5.47 — NOT proximity: the log shows a continuous "rigHit" engagement
  38.6-43.3 s while the titan was 1.49-1.64 x spawnRing (~230 m) from CORDON-2 (one titan->rig damage event at ~38.4 s holds rule (b) 5 s).
  45 s at everyS 20 leaves 5 s of engaged slack, so ONE stray damage event from a fleeing titan fails the step.
  Candidate sources (inferred, not yet observed): thorns — hurtTitanByShape reflects even under god mode (landed = iframeT <= 0), so a
  CORDON-2 sawhorse toss / DASH ANSWER that lands on a titan that drafted a thorns card (the runner picks Digit1 on each draft; LV 15->18
  in the window) makes the RIG's own attack count as the titan engaging; or a long-life titan projectile. step 3 now logs, per lastHitT
  change, the boss's by_<kind> damage delta + distance (line "titan hits on the rig ..."), so the next occurrence names the kind.
- Suggestion (Lane A owns index.ts/gates.ts; NOT changed by me): if it is thorns, damageBoss should not stamp b.data.lastHitT for
  kind 'thorns' (the rig attacked; the titan did not engage). Spec §2.4 (b) says "the titan damaged the gatekeeper" — your call.

## [Lane C] 19:40 — perf (d) and the --prof p99 question (evidence: fx2/C/perf/r{1,2}_{plain,prof,nogpu}, tris.json)
- Quiet-window A/B on the current tree, interleaved (perfquiet, box CPU mean 33-40 %, foreign chrome 3D 0 %), (d) molo/grideast seed 5, 150 enemies:
    plain        p99 21.8 / 20.6 ms  PASS / PASS   (DynRes scale 0.8 / 1.0)
    --prof       p99 20.5 / 20.6 ms  PASS / PASS   (scale 0.8 / 0.7) · GPU render() p50 14.0/13.6, p99 16.1/17.2 ms · CPU frame p99 8.0/8.6
    --prof, profgpu=0 (no timer queries)  p99 21.1 / 21.9  PASS / PASS  (scale 0.8 / 0.6)
    HazardView mean 0.026 / 0.027 ms (<= 0.2), BossView mean 0.057 / 0.047 ms (<= 0.3).
  => k4's (d) --prof p99 ~40 ms is NOT reproduced; the profiler (with or without its GPU timer queries) does not change p99 in a quiet window.
- What (d) is: GPU-bound. tris.py (WebGL draw-call hook, 30 frames): main pass 1.04 M tris / 199 draws + sun shadow map 1024^2 0.48 M / 85 draws
  (~1.6 M; (c) is ~0.54 M). The frame budget at this 50 Hz display is 20 ms and GPU render() p99 is 16-17 ms clean, so (d) has ~3 ms of GPU
  headroom: ANY extra GPU/CPU contention tips frames onto the 40 ms vsync. Contaminated windows (box CPU 51-84 %, incl. my own overlapping runs:
  fx2/C/perf/busy/*) fail ALL three variants alike: plain 59.9 / 40.5, prof 40.3 / 40.3, nogpu 60.4 — and GPU render() p99 there is 21-23 ms.
  So the k4 --prof fails fit contention (try1 was known-overlapped with a node diag; try2 ran on a box perfquiet then called "clean" at <= 57 % CPU),
  not profiler overhead. perfquiet now also flags a run CONTAMINATED when the box CPU mean over the run is > 55 %.
- DynRes: the landing scale varies run to run (1.0 / 0.8 / 0.7 / 0.6) — it is decided by misses in the warm-up (150-enemy spawn, compiles) and
  UP_CLEAN_S 30 s never recovers inside the 12 s window. perfcheck now prints `dynres : scale a -> b · steps` (and --prof a per-frame scale
  histogram) so a p99 can be read against the scale it ran at.
- ResizeObserver (renderer.ts): frameprof `render` mark mean 2.69 ms / median 2.6 ms now vs 3.60 / 3.4 ms in k4 (d) --prof (HEAD, per-frame
  clientWidth/Height read forcing a style+layout flush inside render()). Cross-tree comparison, same scenario.
- JUDGING RULE (d): p99 from plain perfcheck runs in perfquiet-CLEAN windows; per-view ms (HazardView <= 0.2, BossView <= 0.3) from --prof runs;
  a --prof p99 is also valid when the window is clean (it matched plain within 1.3 ms here). Any (d) run whose box CPU mean > 55 % is not evidence.
  No real game cost to fix in the profiler; the (d) GPU load itself (ink hulls double the main-pass instanced tris; shadow pass re-draws every
  caster) is within budget clean — if (d) headroom must grow, the shadow pass (0.48 M) is the cheapest lever (view-lane decision, not changed).
- [Lane C, clock 19:35] step 3 x10 re-run on the tree at 19:24 (after A/B final edits): 10/10 PASS (fx2/C/s3c/summary_extra.txt), engagedS
  0.37-0.53 s, gateReposition x4-7, no titan->rig hits. (Header times on my two notes above are approximate; the 18:47-tree set was 9/10.)

## [Gate] merge + §8.4 battery (port 5178) — 2026-09-28 19:35–21:xx (log: fx2/G/STATUS.txt, outputs fx2/G/bat, bat2, perf)
- Harness review: no assertion removed / band widened. Kept: case 7 street runner, 7c, 6c (new), case-12 walked-distance split at teleports,
  lockAndSpawn slot-4 dueT fixture fix, playtest_gate StreetRunner + 2 new asserts, perfquiet CPU>55 % = CONTAMINATED (stricter), perf diag.
- CROSS-LANE FIX (Lane C's thorns hypothesis CONFIRMED): playtest_gate run 2 step 3 FAILED "gates.pressure 1 (max 1; ignoredS 39.7)";
  hit log `[38.4, 1.49, {"by_thorns": 1.11}]` = one thorns reflection from 1.49 x spawnRing held rule (b) 5 s. Fixed in the generator:
  bosses/index.ts damageBoss no longer stamps lastHitT for kind 'thorns'; combat/damage.ts hitEnemy no longer stamps lastAddHitT for it.
  Scratch unit check fx2/G/thorncheck.ts PASS with the fix / FAIL with it reverted. playtest_gate x3 after: ALL 7 PASS x3.
- NEW failure found (not in any lane report): probe_ai "FAIL parkade6: levelCollapse never used in P3" (HEAD k4 passed). A/B: same
  fail with parkade6.ts at HEAD -> not Lane A's levelCollapse edit; the P3 attack draw moved (fight still ends at +113 s, P3 = 23 s,
  5 draws, levelCollapse weight 0.3 at 128 m). Suggest a P3-signature guarantee for city bosses (as Lane B did for gatekeepers) — owner call.
- Tuning tried (reverted, variants only): DASH_HEAT_DIV_MAX 2->3 (no effect: answers never land on a walk-fair escape);
  ESCAPE_K P3 0.9->0.8 (dashers still <4 % in 5 cells AND 6c caisson4 x briarwick 20.5 % -> breaks walkers). The dasher floor, boss3 floor
  and GATE 2 deaths are one design conflict (walk-fair windups => a competent/dashing bot takes ~0: GATE 2 fresh dmgTaken total ~2.5k vs
  ~9.4k at HEAD). Needs an owner decision (kits/director difficulty vs the bands). No commit.

## [Repair R] 2026-09-28 ~21:30–22:30, port 5284 (log: fx2/R/STATUS.txt)
- SHIPPED (tree): parkade6.ts decide(): the 3rd P3 decision is levelCollapse if the first two did not draw it (the rng.boss draw is still made;
  an on-entry opener was tried first and pushed 6c parkade6 x briarwick to 20.6 %, fallback version 19.8 %). Why: FEATURES_V2 §10.2 acceptance
  "every attack fires at least once in its phases"; P3's only new attack sat at weight 0.3 at range. probe_ai PASS (R/p_ai_fix.txt) vs FAIL
  without (R/p_ai_base.txt). IRON GULLY breathSlam has the same RNG-luck shape (1 of 4 P3 draws in probe_ai) — not changed.
- NOT SHIPPED, kept as a patch for the owner: R/exact_loss_r1.patch. fairLossS charges a FULL-STOP 90° pivot, but titansim moves the body along
  the input at >= FACING_MIN 0.7 while it turns (R/pivot_loss.py re-implements titansim 248-305 @30 Hz): real start-up loss from rest
  0.08/0.10/0.12/0.15/0.19 s (180° reversal, Size I..V) vs charged 0.22/0.26/0.31/0.38/0.46 s; moving into the tell at full speed: charged
  0.68-1.10 s vs real 0.56-0.88 s. The patch integrates titansim's own step from the titan's heading+velocity (floored at spec 0.15 s).
  LEVER MAP of this one term (fx2/R/r1, r2, final):
     lanes (overcharge)  : 6c all <= 20 %   · boss3 3.7 / 3.8 % FAIL · case 6 fails 6 · G2 fresh 0 deaths (dmgTaken 2.7k)
     exact + 0.10 s      : 6c 4 cells > 20 · boss3 4.9 / 6.5 PASS  · case 6 fails 6 · G2 fresh 1 death BUT G3 median 55.1 s (band 25-55)
     exact (patch)       : 6c 10 cells > 20 (parkade6 x briarwick 36.4 %) · boss3 6.3 / 9.9 PASS · case 6 fails 4 · G2 fresh 0 deaths (7.7k)
  => no value of the windup loss term satisfies 6c (walkers <= 20 %) AND boss3 / case 6 (dashers >= 4 %). The walker hits under the exact model
  include P1 (k 1.1) PARKADE-6 carLob volleys (random-angle ring, no volleyPoints exit rule) and barrierSwing (R/r1/tr_pk_briar.txt): kit geometry.
- STENCIL-1 at home is MIN-CLAMPED (spec: STRIPE RUN "1.10-1.15 s at home", buckets min 1.0 s; raw fair ~0.8 s): no windup-formula change can move
  the home STENCIL-1 dasher cells (1.6-3.6 % in every variant). Needs a kit change (spec §3.1) — owner.
- case 10 (voltkite/lockwater/99): the two dashes that carry the titan 2.8 -> 10.6 H are escape=false (R/c10_wd.txt, temporary trace removed):
  not the escape-answer chain; the gate bot dashes twice out of the WINCH oval (excluded from dashFromPaint) and CAISSON-4 (6 m/s) cannot close.

## [Gate-2] §8.4 battery after Repair R — 2026-09-28 22:31–00:xx, port 5178 (log: fx2/G2/STATUS.txt; outputs G2/bat, bat3, perf)
- Tree = R final2 tree (no src/_harness file newer than R/final2 at start). COMMIT: NONE (functional gates fail, below).
- node: tsc 0 · GATE 2 fresh FAIL "X difficulty: the bot died in 0 of 12 runs" (clears 12/12) · full PASS (11/12, 1 death) · probes exit 0
  except boss3 ("✗ voltkite: tells landed 23/620 = 3.7 % (band 4–16 %)") and gatekeepers ("276 checks · 7 failed": case 6 ×6 + case 10) —
  identical to R/final2.
- HARNESS FIXES (more like a player; assertions unchanged):
  * playtest_v2.py step 6: it waited 15 s for screen 'play' BEFORE picking the owed finale drafts, so with a draft already open the step
    failed ("endless play: screen draft, sim advanced 61 ticks in 2.0 s") although the picks reached play. Now: pick owed drafts, then
    require play + ≥ 60 ticks in 6 s. Re-run: ALL 11 PASS.
  * common.py menus_to_slate: Enter on the title → screen 'loading' while portraits render (game.ts goSelect); the helper failed the instant
    the title was left ("Enter on the title did not open the select screen (screen='loading')", playtest_gate run 3 step 1). Now waits up
    to 15 s for 'select' and logs the loading time. Not exercised in the 3 re-runs (race did not recur) — watch for the log line.
- playtest_gate: step 3 PASS in 6/6 runs (bat 3 + bat3 3); bat3 ×3 ALL 7 PASS.
- Cosmetic seen in shots: finale_s5 wire ticker "SIZE II CONFIRMED BY THE WARD-7 SIZE DESK" while the titan is Size V.
- perf (G2/perf, 23:42–00:40, box CPU 37–99 % from other sessions, foreign GPU ~0): a, c, d, d --prof NOT OBSERVED (0 tries: no 20-s quiet window in
  600 s); b clean 2/2 = PASS p99 20.60 + FAIL "p99 23 ms · max 40 ms · frames > 22 ms: 6" (cpu mean 46 %); e clean 1/2 = PASS p99 20.70.
  Lane C's (d) rule re-checked: honest (every clean run counts pass or fail; contaminated = foreign GPU or box CPU mean > 55 %).

## [Critic] independent play critic 2026-09-29 00:40-02:00, port 5283 (log: fx2/critic/STATUS.txt; evidence fx2/critic/)
- Two full real-key runs from the title (VOLT-KITE / LOCKWATER / seed 99; STENCIL-1 + CORDON-2 with NO cheats, then level
  cheats to LV 26 / LV 34 with the XP bar 2 short so a real eat locked SWITCHBOARD-5 / CAISSON-4; every fight real keys, no god).
  rA_dash (dashes free, react 0.35) / rB_walk (walk-only, react 0.30 + ~0.05 s poll). Boss-owned tells only (fair_AB.txt):
    STENCIL-1  dash 45.9 s 1/22 landed 0 % HP | walk 42.8 s 0/10, 5 % HP (adds)
    CORDON-2   dash 58.2 s 5/21, 37 % HP (sawhorse 18 %) | walk 50.4 s 3/16, 31 % HP; BACKFIRE 1/3, 7 % (no 26-34 % trap)
    SWITCHBD-5 dash 71.8 s 1/40, 9 % | walk 62.4 s 2/14, 9 % (HOLD MUSIC 7 %)
    CAISSON-4  dash 165.0 s 0/58, 0 % | walk 166.0 s 7/36, 37 %: BOOM SWEEP 2/3 (22 %, 13 %), need 61/66 m vs walk budget 68.6/67.2 m
  Every kill tick == rankUp tick; LIMIT LIFTED + MASS BREACH readable; finale plate hidden +2.0 s, THE CITY GOT SMALLER. at +3.5 s,
  tabloid time = kill time, K -> STENCIL-1 rematch at +75 s. 0 console errors.
- HIGH (view, unowned by gate lanes): EVERY telegraph (and hazard decal) is INVISIBLE in EXTENDED COVERAGE. telegraphview.ts:797
  sets endAt on runEnd, :844 endK = 1-(now-endAt)/END_FADE_S -> 0 forever; game.ts continueEndlessFlow (1454) never resets it
  (mount() does, but KEEP GOING does not remount). Same in hazardview.ts:842/845. Evidence: critic/telev_v/01,02 (Size V rematch
  STRIPE RUN / PAINT BUCKETS frozen at 31 % windup: nothing drawn) vs telev_v0/01 (same Size V + attack, no runEnd: circles drawn);
  also G2/bat/shots/gate_rematch_v.png (STRIPE RUN subtitle, no lane). Fix: a view `resumeAfterEnd()` (endAt = -1) called from
  continueEndlessFlow for telegraphView + hazardView; add a shots/playtest assert that a rematch tell is drawn (TelegraphView.drawn > 0).
- MEDIUM (Lane A/B): CUTTING YOU OFF subtitle never shows for the out-run cut-off. critic/cutoff_s1.txt: 6 gateReposition, all from
  gateUnstick <- gateHunt (stencil1.ts:55) which runs AFTER gateBeats in the same step; the next tick clears w.events, so gateBeats'
  event scan never sees it; 421 rAF samples in the 2 s after each = default subtitle. Fix: gateReenter stamps b.data.cutOffT = w.t
  and gateBeats starts the beat when cutOffT is from this or the previous tick (or call gateBeats after the move step).

## [Critic-fix CF] 2026-09-29 01:20–02:30, port 5285 (log: fx2/CF/STATUS.txt; evidence fx2/CF/)
- HIGH FIXED (telegraphs/hazards invisible after KEEP GOING): ViewModule gains optional `resumeAfterEnd()` (render/viewtypes.ts);
  TelegraphView/HazardView implement it (endAt = -1; hazard endK = 1); game.ts continueEndlessFlow calls it on every view before
  enterPlay. Dev hook: `__BT__.state().views = {tgDrawn, tgBossDrawn, hzDrawn}` (game.viewStats, TelegraphView.bossDrawn, HazardView.drawn).
  NEW playtest_gate step 5 asserts: every sample with a live boss tell (>= 0.25 s old) has TelegraphView boss decals > 0, and every
  live hazard (>= 0.5 s) is drawn. Fix: 23/23 + 8/8 (CF/pg45_fix_headed.log); FALSIFIED with the call removed + server restart:
  "rematch tells DRAWN: 0 of 25" + "hazards DRAWN: 0 of 8" FAIL (CF/pg45_falsify.log). Visual: CF/telev_v_fix/01-03 (Size V rematch
  after clear+K: STRIPE RUN lane, paint-bucket circles, DOUBLE LINE drawn).
- MEDIUM FIXED (CUTTING YOU OFF never shown): gateReenter stamps b.data.cutOffTick = w.tick; gateBeats starts the cutOff beat when
  cutOffTick >= w.tick - 1 (consumed once) instead of scanning w.events. cutoff_diag: STENCIL-1/CORDON-2/SWITCHBOARD-5 450/525/75
  rAF samples of CUTTING YOU OFF after 6/7/1 re-entries (was 0). NEW playtest_gate step 3 assert (DOM `.bt-boss-sub`, each re-entry
  made while no real attack is live shows it within 45 ticks): 5/5 PASS; FALSIFIED (old event scan) 0/7 MISSING FAIL.
- MEDIUM city boss (VOLT-KITE long/flat): MEASURED first (CF/sw_base/fights.txt, 72 single runs, seeds 11-16): per-titan city-fight
  medians molo 142.5 · voltkite 132.0 · hearthback 90.5 · briarwick 143.5 · matrix 132.5 s; voltkite × CAISSON-4 142.5 (131-165).
  VOLT-KITE is NOT above 150 s -> no BOSS_HP_SCALE / wire BOSS_KIND_MUL change (critic's own condition not met). Moving winchLeash /
  boomSweep into P1 is NOT done: CONTRACT §10 fixes CAISSON-4's P1 set to hookLane+hookDrop and probe_ai asserts the exact per-phase
  sets — a contract change = owner call. BOOM SWEEP walk-out SHIPPED: windup = max(axis windup, best of near-edge / far-edge /
  out-past-reach exits, each on its own heading through fairWindup + a pivot beyond 90° at the titan's turn rate). Never shorter.
  Temp diag (removed) on 6c caisson walkers: 3/53 casts lengthened; hearthback P2 miss-by-0.03 H gone (boomSweep 2/9 -> 1/9). The
  remaining walker boom hits are stacked P3 tells / the 6c walker freezing (avg 0.19 H/s) — walker-policy mixing, not the windup.
- MEDIUM dashers: NOT CHANGED — owner decision (critic says so; Gate e1/e2 and R's lever map already showed no windup/cooldown value
  satisfies 6c walkers <= 20 % AND case 6 dashers >= 4 %). Recommendation: a kit move per gatekeeper that reads the dash END (e.g. a
  STRIPE RUN re-aim at the dash end), spec'd in GATEKEEPERS §3.x first.
- Final tree (CF/b2): tsc 0 · GATE 2 fresh FAIL "X difficulty: the bot died in 0 of 12 runs" (12/12 clears; pre-existing, = G2) ·
  full PASS 11/12 1 death · boss3 FAIL "voltkite: tells landed 23/620 = 3.7 % (band 4–16 %)" (pre-existing) · ai PASS ·
  gatekeepers "276 checks · 7 failed" (same 7 as G2: case 6 x6 + case 10). playtest_gate headed ALL 7 PASS (CF/pg_all_final.log).
- Harness changes (more like a player; nothing weakened): playtest_gate step 3 + step 5 asserts ADDED (above). Headless note: a
  headless steps 4,5 run failed step 4's banner timing (game time ran 1.43 s per 2.14 s wall) — headed PASS; not a regression.
- BT_FROZEN dev servers do NOT pick up edits: restart after every edit (my first falsify run silently ran the fixed code).
- Stray file: games/blocktooth/STATUS.txt (untracked, 1 line from the critic's rA_dash launcher) — not mine, left in place.

## [Gate-3] §8.4 battery on the CF final tree — 2026-09-29 02:08–03:50, port 5178 (log: fx2/G3/STATUS.txt; outputs G3/bat, G3/perf)
- COMMIT: NONE. Functional gates still fail (all pre-existing, identical to G2 and CF/b2):
  GATE 2 fresh "X difficulty: the bot died in 0 of 12 runs" (clears 12/12) · probe_boss3 "✗ voltkite: tells landed 23/620 = 3.7 % (band 4–16 %)" ·
  probe_gatekeepers "276 checks · 7 failed" (case 10 bossFrameNeed saturated voltkite/lockwater/99 @644.7 s + case 6 ×6 dasher cells 0.0–3.3 %).
- PASS: tsc 0 · GATE 2 full PASS (11/12, 1 death) · probes ai city combat econ titan upgrades ult evolutions map meta endless icons exit 0 ·
  bootcheck 12/12 · playtest --matrix (GATE 4: PASS) · playtest_v2 --require-all ALL 11 PASS · playtest_gate ×3 ALL 7 PASS each (step 3 DOM
  CUTTING YOU OFF 6/6, 5/5, 7/7; step 5 rematch tells drawn 29/29, 28/28, 30/30; hazards 8/8 ×3) · leakcheck --gate 1 exit 0 (errors 0) · shots gates exit 0.
- PERF OBSERVED this time (foreign chrome 3D 0 %, box CPU 32–50 %): a 2/2 PASS · b 2/2 PASS · c PASS + clean FAIL "p99 39.60 ms · max 62.90 ms ·
  frames > 22 ms: 7" · d clean FAIL "p99 40.10 ms · max 60.10 ms · frames > 22 ms: 10" + PASS p99 20.60 · d --prof 2/2 PASS · e 2/2 PASS.
  By Lane C's rule (re-checked honest) c and d each have one clean failure: intermittent ~40 ms spikes, not a steady GPU ceiling.
- Shots: gate_rematch_v shows the STRIPE RUN subtitle but no lane in frame; it is a 'near' capture (tell age unknown, rig occludes the centre),
  so not evidence against the CF fix (step 5 asserts drawn ×3; CF/telev_v_fix/01 shows the lane). Suggest shots.py capture the rematch with
  mode 'tell:stripeRun' so the shot itself proves the fix. finale_s5 wire ticker still "SIZE II CONFIRMED BY THE WARD-7 SIZE DESK" at Size V (cosmetic).
