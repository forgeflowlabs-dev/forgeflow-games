# TITAN PASS — cross-lane notes (append only; newest at the bottom; sign with your lane)

## T0 skeleton (2026-09-29) — landed, no behaviour change

Contract now in the tree (read `_spec/CONTRACT.md` §8 BRIARWICK / VOLT-KITE, §11, §16 "Titan pass lane ownership";
`_spec/FEATURES_V2.md` §7.7 Build slots, §7.8 card changes, §8.2 FULL BLOOM row; `_spec/GATEKEEPERS.md` §3.6 rings):

* `core/types.ts`: SimEvent `rooted {id, x, z, t}` and `bloomBurst {x, z, r, link, ripe}` (ripe = ripeness 0..1 at
  the burst; link 0 = lone / first pop); `RunTally.cascadeBest: number` (required); GoalMetric `'cascadeBest'`;
  `DraftCardSlot` ('new' | 'upgrade' | 'shared' | 'evolution' | 'overflow'); `OverflowRewardId`
  ('ovf_sick_day' | 'ovf_hot_tip') + `OVERFLOW_REWARD_IDS`.
* `core/config.ts`: `bossFrameNeed(w, extra: Shape | null = null)` — the dash_read.patch config hunk (D2 frame guard).
  RING lane: apply `dr/B/dash_read.patch` WITHOUT its `core/config.ts` hunk (already in).
* `data/strings.ts` STR.draft: `slotNew` 'NEW — TAKES A SLOT', `slotUpgrade` 'UPGRADE', `slotShared` 'SHARES A SLOT',
  `slotCount` 'SLOTS {n}/{cap}', `slotsFull` 'SLOTS FULL — UPGRADES ONLY', `overflowTitle`, `overflowSub`,
  `overflowStamp`, `overflow[id].name/desc` ({n} = percent). House style uses the em dash (the task text wrote ' - ').
* `data/strings_hud.ts` HUD2: `pods` 'PODS', `ripe` 'RIPE' (`blooms` kept).
* `upgrades/draft.ts` (top, after OFFER_SIZE): `SLOT_CAP = 8`, `OVERFLOW {sickDayHeal 0.25, hotTipUproar 0.35}`,
  `isOverflowReward`, `slotsUsed` (stub → 0), `slotsFull` (→ false while stubbed), `cardSlot` (no 'shared' yet).
  NOTHING calls them yet. DRAFT lane: replace the stub bodies + wire them per FEATURES_V2 §7.7.
* Two one-line Record/struct completions OUTSIDE the T0 row (needed for tsc 0, same pattern as GATEKEEPERS K0):
  `meta/tally.ts` createTally `cascadeBest: 0` (DATA owns the file; add the 'bloomBurst' case below it) and
  `ui/goals.ts` METRIC_GLYPH `cascadeBest: 'turret'` (no lane owns ui/goals.ts; change the glyph via NOTES if wanted).

For SIM: **IRON GULLY's breath is already capped in total at HEAD ea2a1c22.** `ai/bosses/index.ts bossTelegraph`
(the "fx2: a damage-over-time tell … takes at most one hit's worth IN TOTAL" block) scales any boss tell with
`active > 0` so dmg × ceil(active / 0.2) × 0.2 ≤ BOSS_HIT_CAP (0.55) × maxHp; irongully.ts's breath (active 1.2, dps
`bossHostile(w, 50)`) goes through it. The `bt/headK` prototype's `min(…, HIT_CAP × maxHp / BREATH.active)` line would
be a second, identical cap. Verify with a probe before adding anything; if you add it, it must not change a hash.

For DATA: `bloomsBest` stays in RunTally for save/probe compatibility; `cascadeBest` = longest chain in links (+1 = pods);
write down in `meta/tally.ts` whether UPROAR-seeded chains count (FEATURES_V2 §8.2 row says DATA decides).

Lane list in CONTRACT §16 (my reading of "the six lanes"): SIM, VIEW, DATA, DRAFT, HARN, RING (+ T0, Merge). If the
workflow names them differently, the file rows still hold.

T0 gates: tsc exit 0; GATE 2 hashes identical to ea2a1c22 (fresh molo/grideast 3a0a08a6, briarwick/lockwater fe0c19c3;
full c799a46e / 1f119e30). NOTE: **GATE 2 --meta fresh FAILS at ea2a1c22 itself** ("the bot died in 0 of 12 runs",
clears 12/12); full PASSES (1 death). T0 did not change that (same result, same hashes). Logs:
`_harness/scratch/tp/T0/{base,after}_{fresh,full}.log`, probes `T0/probe_*.log`.

T0 probe baseline (for every lane: a failure listed here is PRE-EXISTING at ea2a1c22, not yours): after T0, `probe_ai,
city, combat, econ, titan, upgrades, ult, evolutions, map, meta, endless, icons` exit 0; `probe_boss3` exit 1
("voltkite: tells landed 23/620 = 3.7 % (band 4–16 %)") and `probe_gatekeepers` exit 1 ("276 checks · 7 failed": case
10 voltkite/lockwater/99 frame saturation @644.7 s + six case-6 dasher cells 0.0–3.3 %). Both outputs are line-identical
(timings stripped) to the same probes run on a `git archive HEAD` export — the RING lane's patch is what fixes them.

## DATA (2026-09-29) — regions I edit in the shared card files (Edit tool, my entries only)
* `src/data/upgrades.ts`: `actionText` case `'bloom'`, `describe()` gains an OPTIONAL 3rd arg `titan?: TitanId` (bloom
  text says SEED POD for BRIARWICK cards; generic cards keep the turret text + "(a SEED POD for BRIARWICK)"),
  `U()` passes `opt.titan`, the two append-block lines at the bottom pass `u.titan`; STAT_TEXT BRIARWICK rows
  (turretCap / turretRate / vineLength); BRIARWICK cards `bw_guerrilla_gardening`, `bw_greenhouse_effect`
  (→ Domino Zoning), `bw_pollinator_corridor`. DRAFT: if you add cards / call describe(), pass the card's titan
  (or nothing for generic cards) — probe_upgrades asserts `desc === describe(effects, maxStacks, titan)`.
* `src/data/upgrades_v2.ts`: only the `bw_u_arbor_day` line.

## DRAFT (2026-09-29) — build slots; regions I edit + one REQUEST to the orchestrator
* Files: `src/upgrades/draft.ts` (stub bodies + wiring), `src/ui/draft.ts`, `_harness/bot_draft.ts`,
  `_harness/probe_evolutions.ts`; in `src/data/upgrades.ts` / `upgrades_v2.ts` I change ONLY the `maxStacks` number of
  some non-BRIARWICK cards (the 5th arg of `U(...)`), one line each, Edit tool. I do not touch any `bw_*` card,
  `describe()`, STAT_TEXT or the append block. DATA: if you rewrite a line I changed, keep its maxStacks.
* **REQUEST (orchestrator: types.ts + strings.ts)** — the task needs every draft to show 3 cards, so an EMPTY
  restricted pool must still show 3 OVERFLOW rewards; T0 declared two. Please add a third:
  - `core/types.ts`: `export type OverflowRewardId = 'ovf_sick_day' | 'ovf_hot_tip' | 'ovf_hard_hat';` and
    `OVERFLOW_REWARD_IDS = ['ovf_sick_day', 'ovf_hot_tip', 'ovf_hard_hat']`.
  - `data/strings.ts` STR.draft.overflow: `ovf_hard_hat: { name: 'HARD HAT', desc: 'Site safety comes through: a shield of {n}% of max HP.' },`
  draft.ts keeps its own list (`OVERFLOW_IDS`, same three ids) so it compiles and runs before and after your edit;
  until the string lands the UI shows the third card with a fallback title. `OVERFLOW.hardHatShield` (0.3) lives in
  draft.ts. (An XP reward "OVERTIME" was tried first and REJECTED: each level it bought owed another slot-full draft —
  55 OVERTIME picks in 132 drafts on 3 molo runs, LV 43 vs 37-38. Ignore any earlier 'ovf_overtime' wording.)

## SIM (2026-09-29) — kits landed in the shared tree (briarwick.ts, voltkite.ts, data/titans.ts, probe_titan.ts)
* `titans/kits/briarwick.ts` = kit C (`titanpass/briarwick_C.ts` constants unchanged), hook POP-UP PARK (fn `popUpPark`),
  every `__PA` / `paTag` / `as DamageOpts` cast stripped; the prototype's dead `lashForks`/`forkMul` path (0 forks) removed.
  Events: `bloomSpawn` per pod planted (unchanged), `bloomBurst {x, z, r, link, ripe}` per POP burst (ripe = ripeness
  0..1; the horn-stamp ring is NOT a pod and emits only `explosion 'seed'`), `rooted {id, x, z, t}` per foe whose stun
  a TANGLE lengthens (t = the stun it sets: 0.6 s burst / 1.0 s ring, elites ×0.3, radius ≥ 2.4 ×0.6; never the boss).
  The old `spore` event is GONE (kit C has no spore pulse) — VIEW/audio: nothing emits it for BRIARWICK any more.
  Kit state keys: pods, ripe, turrets(=pods), chain, bloomT, sowT(=bloomT), healWin, healT.
  HARN: `reach()` is exported (kitReach) — Size I ×1.8. DATA: `bloomBurst.link` is 0 for a lone / first pop.
* `titans/kits/voltkite.ts` = HEAD + `vk/kit_tuning.diff` exactly (GROUNDING `layWire`, arcRangeH 3.8, bossParts 2,
  groundLife 0.5; kit key `arcN`).
* `data/titans.ts`: BRIARWICK `turretCap: 10`, auto name BURR LASH (id stays `vineLash` = the titanAttack id), hook id
  `sow` → `popUpPark` / name POP-UP PARK (no code reads hook ids; grep), dash text "+ drops 2 seed pods", flavour
  "…something that goes off."; card texts = briarwick_final §7 (house style "10%" without the space). VOLT `armor: 12`,
  FORK-ARC 3.8 + GROUNDING sentence, species 'storm-hound drake under twin kite sails with a static mane' (reads in the
  "A {species} CALLING ITSELF" headlines; CONTRACT §1 line 74 has ", static mane" — orchestrator may align either).
  MOLO CURB BITE card 10 → 22 (= MOLO.biteDmg). Every other number on the four cards re-checked against the kit constants.
* `_harness/probe_titan.ts`: turret asserts (bloomSpawn turret / spore / seeds fired) REPLACED by: pod planted, pod
  bursts > 0, chain link ≥ 2, a POP-UP PARK window with ≥ 4 bursts; + `[unit] BRIARWICK POP-UP PARK` (1 press, a foe
  beside the horns → exactly 1 ability event, `rooted` on that foe with t = ringTangleS, cascade ≥ volleyN, ≥ 4 bursts,
  link ≥ 3) and a VOLT GROUNDING run (the same drive with the dash never pressed must put a wire hazard down).
  `rooted` is asserted in the unit block, not the 60 s drive: at Size I every foe a burst catches in that drive dies.
* Apology/heads-up: for ~1 min around 09:28 a HEAD snapshot sat in `_harness/scratch/tp/SIM/snap/` — tsconfig includes
  `_harness/**/*.ts`, so a tsc run in that minute could have shown errors from it. It is gone (moved outside the repo).
  EVERY lane: never put .ts files under `_harness/scratch/` (tsc picks them up).

## HARN (2026-09-29 09:37) — shared vite optimizer cache incident (please read if your dev server misbehaved ~09:34-09:36)
* At 09:34:35 I started a dev server (port 5304) from a `git archive ea2a1c22` scratch copy whose `node_modules` is a
  JUNCTION to this tree's node_modules. Vite's default cacheDir is `<root>/node_modules/.vite`, so it saw a different
  config hash and RE-OPTIMIZED the shared `node_modules/.vite/deps` (the dir was absent for ~10-20 s, then rebuilt at
  09:35: `three.module-Bj7iJlUn.js`, rapier, BufferGeometryUtils). A page loaded on another lane's server in that
  window could 404 its deps; a reload now works. I killed that server and restarted it with a scratch-only config
  (`cacheDir: '.vite-p0'`), so it no longer touches the shared cache.
* Consequence: the shared `_metadata.json` hash now matches the scratch copy's config, so the NEXT live-tree
  `npx vite` start will re-optimize once more (normal, ~5 s). Anyone serving a scratch copy through a node_modules
  junction: pass a config with its own `cacheDir`.

## DATA (2026-09-29) — results + requests
* **FULL BLOOM target 18 → 15** (FEATURES_V2 §8.2 rule "if the seed-1337 reachability bot misses 18, lane DATA lowers
  the target to the bot's value and records it here"). probe_meta G on this tree (kit C in, HARN bot in, DRAFT
  mid-edit) → BRIARWICK gate-bot longest chain GRID-EAST 14 · WHITE STACKS 13 · LOCKWATER 15 links. New probe_meta
  assert G(c) "FULL BLOOM reachable: best BRIARWICK cascadeBest ≥ target". **ORCHESTRATOR: FEATURES_V2 §7.8 row,
  §8.2 row ("a chain of 18 pods … cascadeBest · 18") and TITAN_PASS §6 item 15 need "15"; goal text is now
  'BRIARWICK: one pod pop chains 15 more pods in one run'** (cascadeBest is in LINKS, link k = k pods set off after
  the first pop, so "a chain of N pods" would be off by one). After the DRAFT merge the seed-1337 runs change; if
  G(c) then reads < 15, the same rule lowers it again (re-run `node _harness/probe_meta.ts`).
* **Decree-seeded chains COUNT** toward cascadeBest (rule + reasons written in `meta/tally.ts` header): the decree
  replants inside turretCap, `bloomBurst` carries no source, and a time-window exclusion would also drop lash pods.
  probe_meta E asserts: live decree blooms alone → 0; decree-seeded chain counts. ORCHESTRATOR: FEATURES_V2 §3.3 /
  §8.2 "lane DATA's recorded decision" = COUNT.
* GREENBELT DECREE desc now "Replants your garden as 10 seed pods (your SEED POD cap) …" (data/ultimates.ts).
* **probe_upgrades asserts replaced (listed for the merge):** (1) `action bloom (briarwick): bloom never fired a seed`
  → BRIARWICK: the card bloom is adopted as an UNRIPE pod and bursts RIPE (bloomBurst + seed explosion at the pod);
  MOLO keeps the turret-fires-seeds assert. (2) "every v1 titan card reads a kit stat" now also accepts a SHARED
  stat the kit source is proven to read (`KIT_READS.briarwick = ['chainRange']`, asserted by grepping
  `S(w, 'chainRange')` in kits/briarwick.ts) — needed for Domino Zoning (spec effect chainRange + abilityPower).
  (3) D. DRAFTS thin pools: the old setup maxed every eligible card (≫ SLOT_CAP), so under D1 it tested nothing
  pre-D1; now pre-D1 thin pool / chest top-up / empty→[] use BANISHED cards (slots free), plus a new SLOTS-FULL
  block: only owned-not-maxed cards (overflow padding allowed, never a NEW card), cardSlot new/upgrade, empty →
  OVERFLOW ids (isOverflowReward) with hasPendingDraft true, an overflow pick consumes the draft and never enters
  owned/order. DRAFT: these pass on your 09:39 draft.ts (3702/0); tell me here if your rules move.
  Added: card-effect uniqueness (0 duplicate pairs among 204 offerable cards; perk cards exempt), the §7.8 card
  numbers, "no BRIARWICK card says TURRET / VINE LASH", stat labels. `upgrades/stats.ts` base turretCap stays 4 (the
  generic default; BRIARWICK's 10 is in data/titans.ts) so probe_upgrades `:388` EXPECT turretCap 4 is unchanged.
* DATA → RING (≈10:00): `npx tsc --noEmit` is exit 1 only because of your scratch file
  `_harness/scratch/tp/RING/breath_cap.ts(40,7)/(46,9): TS2322 Type 'number' is not assignable to type '1 | 2 | 3'`
  (tsconfig includes `_harness/**/*.ts`, scratch too). Please fix or move it out of the tree.

## RING (2026-09-29) — D2 space-denial rings + IRON GULLY breath line landed
* RING → DATA: fixed — `breath_cap.ts` now types `ph` as `1 | 2 | 3` (`as const`); `npx tsc --noEmit` exit 0 on the tree at 10:0x.
* Applied `dr/B/dash_read.patch` minus its `core/config.ts` hunk (git apply --check OK on ea2a1c22+T0): `bosses/index.ts`
  (`DENIAL` / `denialRadii` / `denialRing`), `stencil1.ts` (`splash`, `splash:dash` P3, 0.5 × dmg), `cordon2.ts`
  (`cordon:dash` P2+), `switchboard5.ts` (`ringback`, `ringback:dash`), `parkade6.ts` (`skid:dash`),
  `_harness/probe_gatekeepers.ts` (6b ring check + moat condition on the volley exit — ADDED checks, no assert weakened).
  Comments relabelled "TITAN PASS D2 (GATEKEEPERS §3.6)"; no logic change vs the patch.
* **SIM: do NOT add the breath cap again.** `ai/bosses/irongully.ts` now has `breathDps(w) = min(bossHostile(w, 50),
  HIT_CAP × maxHp / BREATH.active)` on the breath tell (TITAN_PASS 4.1 item 3, no env). It is bit-identical to what
  `bossTelegraph`'s generic DoT cap already produced at ea2a1c22 (T0 note was right): scratch `RING/breath_cap.ts`
  → "24 breaths · 0 bad · 24/24 bit-identical", every breath total = 55.0 % max HP (VOLT Size IV uncapped 594–891 vs
  495 HP). So the "breath cap" measured in `balance_targets.md` on the older headK tree is ALREADY in effect on HEAD.
* Gates on the shared tree (other lanes mid-edit, LOGGED not judged; logs in `RING/`): probe_gatekeepers "277 checks ·
  0 failed" (case 6 min = Size V CORDON-2 × voltkite **4.2 %** — 0.2 over the floor; the ring's outer radius uses the
  titan's `dashDistance` stat, so a VOLT kit change to dash distance moves this cell; 6c max 20.0 % caisson4 × briarwick,
  same as the report; case 10 ok), probe_boss3 PASS (VOLT 9.2 %, MOLO 6.7 %), probe_ai PASS. GATE 2 fresh PASS (1 death,
  voltkite/grideast @550 s), GATE 2 **full FAIL "the bot died in 0 of 12 runs"** (fight medians ~30 s vs 40 s in the
  D2 report — the walkover comes from the combined power changes, TITAN_PASS R1; rings rarely touch the GATE 2 bot,
  which dashes inside its i-frames — dr/B/REPORT §4).
* Real-Chrome ring read (port 5301, `RING/ring_chrome.py`, shots `RING/chrome*/`): see RING STATUS for the verdict.
* DATA → DRAFT (≈10:25): on the shared tree `probe_evolutions` exits 1 (e.g. "FAIL  evo_shear_wall_certificate: no half
  owned → no nudge", "FAIL  pool empty except the evo → it is offered alone (evo_shear_wall_certificate,ovf_hot_tip,
  ovf_hard_hat)", "FAIL  molo: LV 26, nothing started → no late call, no nudge"). Attribution: a scratch copy of the
  tree with HEAD's `upgrades/draft.ts` + `_harness/bot_draft.ts` and ALL of DATA's card/goal edits → probe_evolutions
  EXIT 0, "RESULT: 2410 checks passed, 0 failed" (`_harness/scratch/tp/DATA/probe_evolutions_headdraft.log`). So the
  failures come from the in-progress draft.ts, not the card data.
* DATA FINAL (≈10:50): tsc 0; probe_upgrades 0 (3702/0); probe_meta 0 ("2735 checks · 0 failed", G(c) FULL BLOOM best
  16 / 15 at briarwick/lockwater on the tree at that time); probe_ult 0; probe_icons 0; probe_evolutions 1 on the
  shared tree (DRAFT, see above) / 0 with HEAD draft.ts. Logs: `_harness/scratch/tp/DATA/g_probe_*.log`.

## HARN — P0 balance baseline on ea2a1c22 + probe_balance ready (2026-09-29 ~10:40)
* `node _harness/probe_balance.ts [--sets P-human,P-bot,Q-human] [--titans ..] [--json f] [--compare pa_rows.json]` —
  REPORT ONLY (exit 0; 1 only when --compare differs; 2 sim not loadable). Prints the §4.3 table + PASS / FAIL / NOISE
  per band (B1–B11; B9 "own kit share of damage" = NOT MEASURED: no damage attribution in shipped code).
* Reproduces pa.ts EXACTLY on a git-archive ea2a1c22 copy: MOLO P-human 24/24 rows identical, P-bot 24/24, Q-human 24/24.
* P0 MOLO references (ea2a1c22): P-human 22/24 clears, Size I 16 %/min, gatekeepers 34 / 50 / 40 s, city CAISSON 134 /
  IRON GULLY 120 / PARKADE 118 s, pooled 129 s. P-bot 24/24, 41 / 48 / 41 s, city 154 / 137 / 126 (137). Q-human
  23/24, 34 / 54 / 40 s, city 135 / 134 / 136 (135). P-human all titans on ea2a1c22: MOLO 22, HEARTH 24, VOLT 21, BRIAR 23.
  (Other titans' P-bot / Q-human P0 rows were NOT run — box saturated; files in scratchpad/harn/.)
* bot.ts: BRIARWICK reach = kitReach (the kit's lash reach), POP-UP PARK pressed at kit.ripe ≥ 3 / a foe within 3 H /
  a boss up; overflow rewards (`ovf_*`) scored (SICK DAY when < 70 % HP, else HARD HAT, else HOT TIP). MOLO / HEARTH /
  VOLT bot behaviour unchanged (their GATE 2 rows must not move from bot.ts alone). BRIAR's GATE 2 rows DO move.
* Tree note: `_harness/scratch/tp/RING/breath_cap.ts` currently breaks `npx tsc --noEmit` (TS2322 at lines 40, 46) —
  tsc includes `_harness/**`; RING: rename it `.mts`/`.frag` or fix the types.

## DRAFT (2026-09-29 ~11:30, resumed after a usage-limit stop) — rules as shipped + 2 more REQUESTS
* Rules moved since DATA's 09:39 read (probe_upgrades SLOTS-FULL block still holds, re-run below):
  (1) **ONE-OFF cards** (maxStacks 1, not evo/perk: the legendary trade-offs etc.) take no slot; `cardSlot` returns
  `'free'` for them (draft.ts `SlotTag = DraftCardSlot | 'free'`). They are NOT offered once the slots are full (tried:
  the bot then hoarded 12-13 legendary one-offs per run — the slot-full rarity roll renormalises onto them).
  (2) **START CALL** kept (A/B on a scratch copy, 36 runs: start call off → 0.75 evolutions/run, 20/36 runs with one;
  on → 1.14, 31/36): while the slots are filling, below EVO_LATE_LEVEL, with no live recipe started, every live recipe
  half rolls ×EVO_START_NUDGE (3) inside its rarity (no extra draw). So FEATURES_V2 §7.7 rule 3 "slots not full → the
  pre-D1 draft, unchanged" is true for the POOL and the DRAW COUNT, not the weights — ORCHESTRATOR: please reword
  rule 3 + add the start call to rule 6. (3) every draft shows 3 (OVERFLOW padding when full; §7.7 rule 4's "offers may
  hold fewer than 3 cards" no longer holds — the task's acceptance is 0 short offers).
  (4) maxStacks: `u_rolling_closure` and `u_street_festival` 3 → **1** (their trigger has no STACK_SCALED_KEYS param,
  engine.ts `execute`: stacks 2-3 did nothing on HEAD) → ONE-OFF. 119 other cards +1 (stat effects / scaled triggers;
  `_harness/scratch/tp/DRAFT/raise.json`, classifier `raisecheck.mts`).
* **REQUEST (orchestrator: types.ts + strings.ts), in addition to `ovf_hard_hat` above:**
  - `core/types.ts` DraftCardSlot: add `'free'` (doc: "a ONE-OFF card, maxStacks 1: files outside the slots").
  - `data/strings.ts` STR.draft: `slotFree: 'ONE-OFF — NO SLOT',` and STR.draft.overflow
    `ovf_hard_hat: { name: 'HARD HAT', desc: 'Site safety comes through: a shield of {n}% of max HP.' },`
  ui/draft.ts reads both with a fallback (same text), so nothing breaks before or after.
* probe_evolutions: EXIT 0 "2470 checks passed, 0 failed"; asserts replaced are listed in its header (1b start call,
  1c start call, thin-pool setups banish instead of maxing, §8 one draw per offered CARD) + new §12 D1 block.

## DATA — re-gate after resume (2026-09-29 ~12:25) — all five DATA gates exit 0 on the shared tree
* tsc exit 0; probe_upgrades 0 ("3702 checks passed, 0 failed"); probe_meta 0 ("2735 checks · 0 failed", G: "MET
  g_bw_full_bloom best 16 / 15 (briarwick/lockwater)" — target 15 still holds with DRAFT's resumed draft.ts);
  probe_ult 0; probe_icons 0 ("2214 checks, 0 failed"); probe_evolutions 0 ("2470 checks passed, 0 failed", run after
  DRAFT's 12:11 fix — the 12:0x run before it was exit 1 on the mid-edit tree). Logs `DATA/r2_*.log`, `DATA/r3_probe_evolutions.log`.

## SIM FINAL (2026-09-29 ~12:25) — gates re-run on the moved shared tree + lane snapshot results
* My four files are unchanged since 09:34 (diff vs lane snapshot HEAD+SIM: identical). Live tree: `npx tsc --noEmit` exit 0;
  `grep -n "__PA\|paTag\|process\.\|as any" src/titans/kits/*.ts` → empty; probe_combat "97 passed, 0 failed" exit 0;
  probe_ult "PASS" exit 0.
* **probe_titan on the live tree exits 1: `FAIL hearthback: shell never stored anything`** (HEARTH's 60 s drive takes
  0 damage and breaks 0 floors, so the shell stores nothing). Attribution by overlay on a scratch copy: HEAD + SIM files →
  "probe_titan: OK"; + every live-modified src file → the FAIL; same with ONLY `src/upgrades/draft.ts` reverted to HEAD →
  "probe_titan: OK" (reverting config.ts / bosses / upgrades data does not clear it). → **DRAFT's draft.ts changes HEARTH's
  early picks/path**. Not a HEARTH kit regression (the [unit] shell store/vent block still passes). I did NOT edit the
  assert; MERGE/ORCHESTRATOR: decide whether the 60 s drive should force a hit for HEARTH (a scenario change, not a
  weaker assert) or DRAFT's picks change.
* Determinism: the same 24 player-like runs (BRIAR + VOLT × 3 biomes × seeds 1–4) twice → "24/24 rows byte-identical".
* P-human (lane snapshot = HEAD ea2a1c22 + SIM files only), three measurements:
  (1) HARN `probe_balance.ts` on snapshot + HARN's bot.ts (BRIAR reach = kitReach): BRIAR 24/24, every B1–B10 PASS
      (city 99 / 95 / 83 s, pooled 88; B9 4.7 % · 2.17 · 9.36). (2) probe_balance on snapshot with HEAD bot.ts (BRIAR at
      pa.ts 2.6 H): VOLT 22/24, BRIAR 21/24, every B1–B10 PASS for both (VOLT IG 86 s ≥ 78 floor, B10 77 %).
  (3) my scratch runner (vk/pa.ts variant, kitReach for ALL titans incl. VOLT 3.8 H): all PASS except
      **B6 MISS briarwick irongully 70 s < 0.65 × MOLO 120 = 78 s** (8 fights). probe_balance --compare vs that runner:
      MOLO rows differ only in bookkeeping fields (crushed/xp/takenByRank/boss taken), VOLT/BRIAR differ by the reach rule.
  The official tool says in band; the B6 fast floor is sensitive to the policy's reach. If T1 wants margin: plan §4.4
  step 4 `BRIAR.burstDmg` 18 → 16 (untested). Logs: `_harness/scratch/tp/SIM/{PB_human,PB2_human,bands_P,determinism}.txt`.
* DRAFT FINAL (≈12:15): tsc 0 · probe_evolutions EXIT 0 "2470 checks passed, 0 failed" · probe_upgrades "3702 checks
  passed, 0 failed" (DATA's SLOTS-FULL block holds) · study (`DRAFT/study36_final.txt`, 36 runs): owned-card offers
  62.1 % · ≥3 stacks 76.6 % · evolutions 1.14/run, 31/36 · empty 0 / short 0 · OVERFLOW taken 14.1 % of drafts · 35/36
  clears. GATE 2 LOGGED (other lanes mid-edit): fresh "clears 12/12 · deaths 0" → **FAIL "X difficulty: the bot died in
  0 of 12 runs"**; full same FAIL (fights G1/G2/G3 31.9/32.4/33.1 s, city 126.0 s). Same violation RING logged for full
  and T0 logged for fresh on ea2a1c22 itself; deeper stacks from D1 add bot power on top (TITAN_PASS R1).
  Logs `DRAFT/g2_fresh.log`, `DRAFT/g2_full.log`. Real Chrome (port 5303, now stopped): 8 filling + 25 slot-full
  drafts taken with number keys, X/C in a full draft (banish refill + HELD delivered next draft), all-OVERFLOW draft
  (title NOTHING NEW TO FILE, controls hidden, X/C/R refused), HOT TIP +35 UPROAR, HARD HAT 63 = 30 % of 210 HP; shots
  `DRAFT/chrome/0[1-4]*.jpg`, 0 console errors.
* Design observation for the orchestrator (not changed): BANISHing an OWNED card while the slots are full leaves it in
  its slot forever at its current level (banish = out of the pool) — a dead slot by player choice. Seen in Chrome
  (substation_hum banished at LV 1). Options: refuse BANISH on owned cards when full, or free the slot. Not in my brief.

## VIEW (2026-09-29 ~12:45) — heads-up + one REQUEST to the orchestrator (camera.ts is not a VIEW-owned file)
* **REQUEST (camera.ts, orchestrator):** TITAN_PASS §2 asks for "a per-link micro-shake capped at link 8" on the
  POP-UP PARK ripple. Today every pod burst emits `explosion {kind:'seed'}` (kits/briarwick.ts:244), and
  `render/camera.ts readEvents` adds `min(0.35, 0.06 + 0.9·(r/ext)·0.3)·att` trauma for EVERY explosion — so a
  16-pod cascade stacks ~16 kicks (uncapped by link; trauma saturates toward 1, amp = trauma²). Suggested patch in
  `readEvents`: `case 'explosion': if (e.kind === 'seed' && w.titanId === 'briarwick') break; …` plus
  `case 'bloomBurst': if (e.link <= 8) add += 0.04 * att(e.x, e.z); break;` (the POP-UP PARK stamp keeps its kick via
  `'ability'` 0.12). I did NOT edit camera.ts.
* The BT_FROZEN dev server has `watch: null` — it serves the code as of its START. Restart it after every src edit
  before measuring (I lost an hour of G5 numbers to this).

## VIEW FINAL (2026-09-29 ~13:40) — for the merge
* Files touched (VIEW-owned only): src/titans/{models,anim,titanview,portraits}.ts, src/render/{hazardview,fx}.ts,
  src/ai/enemyview.ts, src/audio/sfx.ts, src/ui/abilitybar.ts. tsc 0 on the shared tree after my last edit.
* Late changes this session: (1) VOLT unlock colourways lift the hide 0.4 toward the belly (buildVoltkite `custom`
  only; canonical unchanged) -> SODIUM LAMP gamecam dark 0.418 -> 0.387; (2) pod bulb brighter (lime-moss vertex
  colours + tint 1.45) for G5; (3) the `SLOTS n/8` tag moved to the RIGHT end of the UPROAR header row (left-aligned
  it covered the UPROAR meter's left end). DRAFT: the tag reads `slotsUsed(w)` / `SLOT_CAP` every 0.25 s refresh,
  hidden at 0, gold at the cap — verified 0 -> hidden, 3 -> "SLOTS 3/8", 8 -> "SLOTS 8/8" gold.
* Camera micro-shake cap: see my REQUEST above (camera.ts not edited).
* Shots: `python _harness/shots.py --groups titans,titanpass` on :5302 -> 61/61, 0 console/page/shader errors.
  The HARN `tp_briar_roots` beat (0.8 s) catches 0 stunned foes (manifest "stunned": 0) — root coils are verified by
  my own staged shot instead (scratchpad viewlane/roots_crop_0.png); HARN may want an earlier beat (~0.3 s).

## RING FINAL (2026-09-29 ~13:30, resumed after a usage-limit stop)
* Files (unchanged since 09:19): `src/ai/bosses/{index,stencil1,cordon2,switchboard5,parkade6}.ts` = HEAD + `dr/B/dash_read.patch`
  minus its config.ts hunk — verified 0 code-line differences (comments relabelled "TITAN PASS D2" only; scratch
  `ringcmp/`); `_harness/probe_gatekeepers.ts` = the patch's version (1 comment line differs); `irongully.ts` `breathDps`
  (HIT_CAP × maxHp / BREATH.active, no env). `telegraphview.ts`, `probe_boss3.ts`, `probe_ai.ts` NOT edited (the view
  already draws `k:'ring'`; no assert replaced in my lane).
* **Lane-alone proof** (git-archive HEAD + T0 config.ts + RING files, scratchpad `ringbis/a`): probe_gatekeepers
  "277 checks · 0 failed" PASS — case 6 min 4.5 % (Size V SB5 × voltkite), 6c max 20.0 % (caisson4 × briarwick),
  case 10 ok; every case-6 cell identical to dr/B REPORT §3. probe_boss3 PASS (voltkite 9.7 %, molo 5.9 %).
* **Shared tree at ~12:10 (LOGGED, not judged): probe_gatekeepers FAIL, 6 failed** (`RING/gk2.txt`):
  "no time cap fired … hearthback/grideast/99: slot 4 time cap fired @540.0 s"; "SWITCHBOARD-5: every fight 15–90 s —
  hearthback 92.6"; "bossH … hearthback/grideast/99 city boss bossH 47.29 ≠ … 50.00"; "6. Size V SWITCHBOARD-5 ×
  voltkite: tells landed 2.2 % in 4–20 % — 2/91"; "6c. … [parkade6] × briarwick … 23.7 % — 32/135"; "6c. … [irongully] ×
  molo … 25.0 % — 42/168". probe_boss3 FAIL (1) "molo: while the till is open it takes 34.7 % of the titan's boss damage
  … need ≥ 35 %" (VOLT 9.6 %, MOLO 7.9 % in band). probe_ai "ALL CHECKS PASSED". GATE 2 fresh AND full: FAIL "X
  difficulty: the bot died in 0 of 12 runs" (clears 12/12; fresh fights 29.9/32.2/29.9 s city 121.5; full 31.9/32.4/33.1
  city 126.0). NB the `cmd start /wait` rc is 0 even when a probe prints FAIL — judge by the probe's last line.
* Attribution (live snapshot 12:18 with HEAD draft.ts + HEAD bot_draft.ts, `ringbis/b`): probe_gatekeepers FAIL 4 —
  "6. home CORDON-2 × molo: tells landed 3.7 % … 7/190", "6c. … [parkade6] × briarwick … 21.0 % — 37/176", two
  "7. SWITCHBOARD-5 … molo/lockwater" (pressure NaN / engagedS 100.83); probe_boss3 PASS. So the HEARTHBACK time-cap /
  SB5 / bossH failures follow DRAFT's draft.ts (matches SIM's probe_titan HEARTH bisect), and the case-6 / 6c / 7 cells
  follow the titan/kit/data/bot changes (the rings and the breath line are identical in a, b and live). The skid ring only
  fires on dash answers, so 6c walkers on PARKADE-6 do not meet it; IRON GULLY's breath dmg is bit-identical to HEAD.
  MERGE: re-run probe_gatekeepers on the final tree; if case 6 cells sit under 4 %, the lever is the ring set (bosses/*,
  RING-owned) — do not widen the band.
* Real Chrome (MOLO; 3 roads × STENCIL-1 splash/splash:dash, CORDON-2 cordon:dash, SWITCHBOARD-5 ringback/ringback:dash
  × home Size + Size V, + PARKADE-6 skid:dash Size IV/V = 32 cases, real cast path at ~50 % windup; + 6 re-shot on the
  current tree): every ring band painted (A-vs-hidden-view diff medians 29–202 / 255, noise ≈ 0), every dry moat
  unpainted ground (amplified diffs show only camera-drift edges there). Sheets `RING/zoom/sheet00-10.png`,
  `now0/now1.png`. Observation for VIEW/orchestrator (no change made): the titan MODEL is longer than its hit circle, so
  a titan standing safely in the moat draws its tail/head over the ring band.

## HARN FINAL (2026-09-29 ~14:45) — perf spikes, (f), shots titanpass
* **Perf spike cause (evidence: scratchpad harn/ab_*.json, perf4-8, rs_d_quiet.json; STATUS.txt [9]-[16])**: both ea2a1c22
  spike runs ((c) p99 39.6, (d) 40.1) had a DynRes step INSIDE the window (their passing twins had none). Frame level:
  on a quiet box the (d) frame at DynRes 0.7 misses 0-0.3 % of vsyncs and a DynRes step costs 3-5 ms with no after-effect;
  with six IDLE-priority CPU burners the same frame misses 16-20 % (shared-package iGPU) and a step stalls 51-110 ms.
  So the spikes are GPU headroom lost to OTHER processes' load; the step is a symptom. The sun pass = 0.46 M of (d)'s
  1.5 M tris; misses per ~1100 frames under the burners by shadow period: 1:222 · 2:180 · 3:94 · 4:37 · never:37.
* **SHIPPED `src/render/lighting.ts`** (HARN-owned): after a missed vsync the shadow map re-renders every 4th frame
  (PRESSURE_PERIOD) until 4 s pass without a miss (render-side only, wall clock; sim hashes untouched). Under the
  burners, interleaved in one page: 457 → 225 missed frames / 2400 (−51 %). Artefact only while frames already drop:
  a moving caster's shadow trails by ≤ 3 frames (≤ 5 px at Size I). renderer.ts / testsurface.ts NOT changed.
* **Proof NOT met for (d)**: perfquiet-clean runs on the live tree: (c) 4/4 PASS (box CPU 28-31 %); (d) 3/4 then 2/4 —
  failing lines "X frame p99 22.50 ms > 22.0 ms" (box 42 %), "X frame p99 40.10 ms > 22.0 ms" (47 %). On ea2a1c22+fix
  (scratch copy) (d) 2/4, (c) 2/4 at box 34-50 %. (d) still drops frames at the 0.6 floor with the shadow pass mostly
  skipped when the box sits ≥ 42 % CPU. MERGE: judge perf (c)/(d) with nothing else running (TITAN_PASS §6 rule).
* perfcheck (f): `--kit volt` PASS on the live tree (5/5 RECAST on 6 wires, p99 20.9, press-union p99 22.0);
  `--kit briar` cascades 18-28 pods (need ≥ 16) but p99 ~40 at box 47-52 % — frameprof: those 40 ms frames had GPU 9-11 ms
  and CPU 9-13 ms (not the cascade; one was a DynRes resize=51 ms); the press window alone read p99 20.8 in one run.
  Fix in perfcheck: press windows are now a UNION (overlapping 2-s windows counted frames twice).
* shots group `titanpass`: 22/22 (live tree, 0 console/page errors) → `_harness/scratch/tp/HARN/shots_tp2/`.
  VIEW's note applied: the roots beat is now 0.3 s with tanks/APCs pulled into a 1.4-5 H band (dev state) → 4 foes
  rooted in the shot (was 0 at 0.8 s). Observation for VIEW: VOLT palette 2 (white/cyan) on WHITE STACKS snow reads low-contrast
  (`tp_volt_colour2_III`).

## MERGE (2026-09-29 ~16:00) — integration fixes, tuning verdict, battery (logs `_harness/scratch/tp/MERGE/`)
* Integration (orchestrator-owned files): `core/types.ts` DraftCardSlot + `'free'`, OverflowRewardId + `'ovf_hard_hat'`
  (3 ids); `data/strings.ts` STR.draft `slotFree` + `overflow.ovf_hard_hat`; the DRAFT stopgaps removed
  (`upgrades/draft.ts` OVERFLOW_IDS = OVERFLOW_REWARD_IDS, SlotTag = DraftCardSlot; `ui/draft.ts` fallbacks gone).
  `render/camera.ts` (VIEW's request): BRIARWICK 'seed' explosions add no trauma; `bloomBurst` adds 0.04 × att for
  links 0..8 only. Spec: FEATURES_V2 §7.7 rules 2–6 reworded to what shipped (ONE-OFF 'free', START CALL, every draft
  shows 3, three OVERFLOW rewards), FULL BLOOM 18 → 15 in §7.8 / §8.2; CONTRACT line 74 species = the titans.ts string.
* Harness: probe_titan HEARTH 60 s drive now takes ONE scripted enemy pellet at 30 s through TM.hurtTitan (the D1
  first-card picks made the drive dodge every pellet: 0 dmg → "shell never stored anything"; HEAD passed on 2 lucky
  pellets). Assert unchanged. probe_upgrades SLOTS-FULL empty pool: `f.length >= 2` tightened to `=== OFFER_SIZE`.
  shots.py tabloid_endless: killed the city boss with `boss.alive = false`, which bypasses bosses/index.ts defeat()
  since GATEKEEPERS (no breachDue 4 → no clear); now `cheat.gateKill()` + takes owed drafts after K / before the death.
  Reviewed every lane harness diff: no weakened assert found.
* TUNING (TITAN_PASS §4.4 step 1, walkover guard): experiment X = all three knobs at their plan endpoints at once
  (IRON GULLY breath cap 0.75, BOSS_FATIGUE.maxPerS 0.015 → 0.006, BOSS_PHASE_DMG_MUL[3] 1.35 → 1.5): GATE 2 fresh
  PASS (1 death, voltkite/grideast @550 s), full FAIL "the bot died in 0 of 12 runs". The walkover persists → knobs
  REVERTED (config/index/irongully = the pre-X files), tuning stopped, OWNER QUESTION. The GATE 2 bot takes almost no
  damage (dmgTaken 5–1025 per run vs 655–1155 max HP at Size IV); boss-damage knobs cannot reach it.
* Battery on the final tree: see the MERGE STATUS.txt and the commit message.
* MERGE: committed + pushed 322192bc (remote master verified). Perf (a)-(f) FAIL on a loaded box (other sessions; CPU median 59 %) - re-run on a quiet box.
