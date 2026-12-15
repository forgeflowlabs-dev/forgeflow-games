
## BOSS lane (no browser) -- 2026-09-30 FINAL ~17:40 (log: cmp/BOSS/STATUS.txt; supersedes the ~11:30 entry)
- src/ai/bosses/index.ts: CFIX moat kept whole (DENIAL.dashInH back to 0.15; my 11:34 change to 0.35 is REVERTED).
  endAttack: gap x b.data.cadenceMul (absent = 1, exact for every rig that does not set it).
- src/ai/bosses/stencil1.ts: SPLASH.rings 1 -> 2 (the first two buckets of a volley carry a splash ring). Kit-level fix
  of case 6 'home STENCIL-1 x molo tells landed 2.0 %' -> 15/148 = 10.1 %.
- src/ai/bosses/caisson4.ts: CADENCE 0.9 (b.data.cadenceMul): CAISSON-4 attacks 10 % more often (softest city boss).
- src/ai/bosses/parkade6.ts: CHASE (unchanged from 11:08) -> case 10 'framing never saturates' passes.
- _harness/probe_gatekeepers.ts (fixture realism, runner only): no dash toward the rig, no dash into a wall, no
  keep-heading bonus into a wall, reads the street past each run end (dead-end pockets score down). Case 7 12/12.
- Final battery (same tree): probe_gatekeepers 277 checks 0 failed; probe_boss3 PASS; probe_ai PASS; GATE 2 full PASS;
  GATE 2 fresh FAIL on one line: 'X hearthback/lockwater: cleared at 473 s (< 480 s — too fast)' (deaths 1 = OK);
  P-human 19/24/22/21 = 86/96 (B11 PASS). GATE 2 bot deaths, 4 seeds via probe_sim: fresh 2/48, full 2/48.
- The hearth/lockwater 473 s comes with rings 2 (rings 1: 494 s; different drafts, CAISSON-4 dies in 33 s to that
  build). No dashIn x ring-phase x city-cadence variant tried passed every seed-1337 constraint at once.

## VOLT lane (no browser except 1 fight) -- 2026-09-30 ~15:50 (log: cmp/VOLT/STATUS.txt)
- src/titans/kits/voltkite.ts: keeps CFIX groundLife 0.5 -> 1.0 (FORK-ARC ground wires live 4 s); NEW STATIC SHIELD: a RECAST
  that blows n real wires adds min(.075, .025 n) x abilityPower x maxHp of absorb shield (U.shield), never past 20 % maxHp.
  VOLT-KITE only; no shared multiplier; MOLO/HEARTH/BRIAR untouched.
- src/data/titans.ts (VOLT entry): RECAST card states the shield; FORK-ARC card states ground wires last 4 s. probe_titan asserts both.
- P-human seeds 1-24 x 3 biomes, final tree: VOLT clears 64/72 (HEAD knobs 47), IRON GULLY 23/24, city med 0.82x MOLO. VOLT is
  now harder to kill: GATE 2 fresh/full 'the bot died in 0 of 12 runs' (difficulty FAIL; also failed before this lane, per CFIX).
  Difficulty is the BOSS lane's; this lane did not touch it.
- vite 5501 stopped.

## VIEW lane (Chrome, port 5502) -- 2026-09-30 ~16:15 (log: cmp/VIEW/STATUS.txt)
- src/ai/enemyview.ts (view only): two bugs in CFIX's rootSnap coils found in Chrome and fixed: (1) the snap start time is
  stored in a Float32Array; fround() rounded it past this.time and the negative age killed ~1 in 3 snaps on their birth frame;
  (2) SNAP_CAP 32 was evicted by one POP-UP + pod chain (snaps gone at 1.2 s wall age) -> 96 (COIL_CAP 288 -> 576). Also:
  snap coils sat INSIDE the death / stamp dust (coil A/B on a frozen frame) -> they spring up outside the puff, cinch at
  0.6-0.9 s and stand to 1.8 s (+0.25 s fade); rooted coils hold 0.8 s at full size + their fade.
- src/render/telegraphview.ts: DOUBLE STAMP / WHITEOUT rings (data/bosses.ts DASH_RING_TAGS) are cyan (tint, fill, rim, front)
  with a chevron hatch; the pink banded ring now only means "a blind dash lands here". PLOUGH RUN lane decal starts at the blade.
- probe_meta at seed 1337 FAILS 'perk band: briarwick/grideast/perk_warm_mic: Size III at 181 s, outside 210-380 s'. Attributed
  (scratchpad/viewmeta snapshots): CFIX's BRIARWICK Size I lash floor (briarwick.ts reach(), which pickups also use) -- floor
  off -> PASS 121/271; bosses/index.ts reverted -> still FAIL; seeds 7 / 99 with the floor PASS (276 / 290). Not retuned (lane rule).

## ORCHESTRATOR DECISIONS FOR THE GATE (2026-09-30, after all three lanes finished)
1. probe_meta FAIL 'perk band: briarwick/grideast/perk_warm_mic: Size III at 189 s, outside 210-380 s' is caused by CFIX's BRIARWICK
   Size-I lash floor leaking into PICKUP reach (pickups.ts latches drops via kits reach()). DECISION: keep the Size-I lash floor for the
   ATTACK (critic MEDIUM fix, verified 38/38 shooter shots in reach) but exclude it from the pickup-latch reach (e.g. a separate
   attackReach vs pickupReach, or pickups use the pre-floor length). Verify: probe_meta PASS on seed 1337, BRIARWICK lash still ~13 m at
   Size I, probe_titan + probe_balance BRIARWICK rows unchanged within noise.
2. GATE 2 fresh single violation 'X hearthback/lockwater: cleared at 473 s (< 480 s - too fast)' (CAISSON-4 dies in ~33 s to that
   build; HEARTHBACK also under the B6 CAISSON-4 floor in P-human). DECISION: a BOSS-side fix is allowed -- a small CAISSON-4 HP /
   BOSS_HP scale increase (this is not a HEARTHBACK nerf). Re-measure GATE 2 fresh+full and P-human B11 in parallel. If no setting
   passes every GATE 2 line, keep the best and report it; it does not block the unpublished deploy.
3. VOLT-KITE is now slightly tougher than MOLO in the sim (64/72 vs 56/72 clears). Leave it; it is reported to the owner.
4. The stray vite on :5404 (CFIX, PIDs 37596/28496) was started by this workflow's own earlier agent -- the Gate may stop it.
