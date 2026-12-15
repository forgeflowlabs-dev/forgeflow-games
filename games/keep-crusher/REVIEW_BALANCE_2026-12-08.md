# Keep Crusher balance review - 2026-12-08

Owner feedback: "keep crusher isnt ready because its too easy. basically every time I can hit one of the explosive barrels and the entire construction is down."

Everything here was measured with a headless, deterministic run of the same physics code the browser uses (`runtime/sim/physics_world.js`). Nothing was committed, pushed or deployed. Work was done only in this scratch folder; the trimmed copy in `forgeflow-games/games/keep-crusher` is not touched.

## 1. Verdict in short

- The owner is right. Before the change, one barrel hit destroyed on average **85%** of a castle, and a barrel hit alone cleared **19 of 20** levels (189 of 258 barrel shots in the matrix cleared the level). A scripted player cleared **all 20 levels in 1 shot**, with 3 stars in ~95% of its runs.
- After the change (the shipped default), one barrel hit destroys on average **41%** and clears the level alone in **7 of 186** matrix shots (5 of 20 levels: ops 1, 3, 5, 9, 14; in the 3-launcher x 2-payload matrix the cluster payload does most of the work there). The best scripted clear averages **2.5 shots** (was 1.0). Four levels (ops 2, 4, 5, 7) still have a 1-shot scripted clear (see section 7).
- **Implemented option: RETUNE** (barrels kept, but local, weaker, capped at 2 per castle and moved out from under the supports), plus a sturdier castle ("v2 structure"). One switch (`BALANCE.barrelMode`) flips to hybrid or remove. See section 5.

## 2. Root causes (measured, not guessed)

1. **The barrel blast was huge and ignored mass.** Radius 7.4 m, force 145, damage 240 with almost flat falloff, and nothing capped how fast it threw a block. A castle is about 20 m wide, so one barrel reached most of it, and light blocks were launched 100+ m.
2. **Barrels sat under the critical supports** and there could be many (up to 4+ in a castle), and they chain-detonated. Hitting one removed the support and everything above fell.
3. **Fire was a hidden second engine of global collapse.** Timber burned 1.85x faster than other damage, spread every 0.65 s and never went out, so any ignition (barrel, fireball) ate a whole timber castle without further shots.
4. **The Royal Alchemist enemy exploded with force 95 and no cap**, which re-triggered the collapse even with the barrel damage set to zero (found by ablation: op 8 still fell with barrels removed).
5. **Keystones and joints were fragile**: a keystone tipped its neighbours with a full-strength impulse, blocks had low friction against each other, and every tower story stood on four corner posts only (no redundancy). Block-on-block impacts did full damage to their neighbours, so a falling slab broke what it landed on, which fed the chain.
6. **Shot limits were fixed and generous relative to the damage output**, and star thresholds were reachable with one lucky shot (the score pays 650 per unused shot).

## 3. What changed

All tunables live in one new file, `runtime/data/balance.js`.

| Area | Change |
|---|---|
| Barrel blast | radius 7.4 -> 3.6 m, force 145 -> 60, damage 240 -> 150, falloff steeper (1.15 -> 1.5), launch speed capped at 6.5 m/s delta-v, ignition radius 4.2 -> 2.2 m, damage to guards x0.7, score x0.75 |
| Barrel placement | at most 2 per castle, at least 6 m apart; a barrel that sat under a support is moved to in front of it, so it is a hazard to the front wall rather than the foundation |
| Fire | burn rate 1.85x -> 0.9x, spreads 2.0 m every 0.9 s, burns out after 5 s |
| Alchemist enemy blast | radius 3.4 m, force 55, damage 90, capped (was uncapped force 95) |
| Structure | block mass x1.35, block-on-block friction 0.62, block impact damage x0.6, keystone HP x1.5, keystone tip impulse x0.6 |
| Region hardness | block HP x1.3 Greenwood, x1.55 Stormcoast, x1.85 Frostpeak, x2.2 Ironcrown |
| Redundancy | two extra mid-edge pillars in every tower story |
| Sheltered guards | walled and roofed bunkers around a guard on ops 6, 8, 10, 12-20 (two each on ops 19 and 20), so a lob alone does not reach them and other ammo (drill, cluster, fire) is needed |
| Player ordnance | blast area for the player payloads x0.72, entity damage x0.55, block damage x0.85, launch speed capped at 11 m/s delta-v |
| Shot limits and stars | quiver length and 1/2/3-star score thresholds now come from the harness (`runtime/data/level_tuning.js`, one table per barrel mode). 3 stars needs about 80% of the best scripted score |

Files: new `runtime/data/balance.js`, `runtime/data/level_tuning.js`, `tests/balance_tests.mjs`, `tools/*`; edited `runtime/sim/physics_world.js`, `runtime/data/campaign_levels.js`, `runtime/ui/hud_and_screens.js` (hides the Powder Keg button when barrels are off), `runtime/ui/architect_editor.js` (starter template without a barrel when off), `package.json` (new `test:balance`, `balance` scripts; `npm test` runs the balance suite after the sim suite).

Not changed: save key and level ids, `contracts.js`, `worker/duel_worker.mjs`, and the existing tests (`sim_tests`, `e2e_playwright`, `regression_tests`). Duels: both seats call the same pure function with the same constants (`resolveBalance`, `filterBarrels`), checked by a parity test, so online and pass-and-play stay in step. Castle-builder share codes still load; barrels in an old code are filtered by the same rule.

## 4. Before / after per level

Method: for each level the harness fires every launcher (trebuchet, bombard, storm ballista) with boulder and cluster at each active barrel, then runs 12-14 scripted player policies. "Before" = original numbers (re-measured deterministically); "after" = shipped default. "One barrel hit" columns are averages over that matrix.

### Table A - before (legacy) vs after (shipped default: retune + v2 structure)

| Op | Level | Obj | Shot limit | One barrel hit: % of castle destroyed | Objectives killed by that one hit | Barrel hit clears level alone | Best / median shots to clear | Scripted runs that earn 3 stars |
|---|---|---|---|---|---|---|---|---|
| 1 | Briarwood Palisade | 4 -> 4 | 4 -> 6 | 90% -> 54% | 4/4 -> 2.5/4 | 6/6 -> 3/6 | 1/2 -> 3/3 | 11/12 -> 6/14 |
| 2 | Millwright Ridge | 4 -> 4 | 4 -> 4 | 99% -> 49% | 4/4 -> 1.8/4 | 18/18 -> 0/12 | 1/1 -> 1/2 | 12/12 -> 4/14 |
| 3 | Watchtower Domino Row | 4 -> 4 | 4 -> 5 | 97% -> 76% | 4/4 -> 2.5/4 | 6/6 -> 1/6 | 1/2 -> 2/3 | 11/12 -> 6/14 |
| 4 | Riverbend Rope-Keep | 4 -> 4 | 4 -> 4 | 94% -> 45% | 4/4 -> 2.3/4 | 18/18 -> 0/12 | 1/1 -> 1/2 | 12/12 -> 6/14 |
| 5 | Bandit Baron’s Stronghold | 6 -> 6 | 5 -> 4 | 64% -> 42% | 4.5/6 -> 2.6/6 | 9/18 -> 1/12 | 1/1 -> 1/2 | 12/12 -> 6/14 |
| 6 | Gullrock Sea Stack | 3 -> 4 | 4 -> 6 | 96% -> 41% | 3/3 -> 1.8/4 | 6/6 -> 0/6 | 1/2 -> 3/3 | 11/12 -> 0/14 |
| 7 | Higharch Stone Viaduct | 4 -> 4 | 4 -> 4 | 88% -> 26% | 3.7/4 -> 1.8/4 | 11/12 -> 0/6 | 1/2 -> 1/2 | 11/12 -> 3/14 |
| 8 | Saltwind Powder Wharf | 5 -> 6 | 4 -> 5 | 100% -> 46% | 5/5 -> 2.7/6 | 18/18 -> 0/12 | 1/1 -> 2/8 | 12/12 -> 1/14 |
| 9 | Twin-Harbor Sea Fort | 4 -> 4 | 5 -> 4 | 89% -> 54% | 3.8/4 -> 2.7/4 | 10/12 -> 1/6 | 1/1 -> 2/2 | 10/12 -> 4/14 |
| 10 | Stormcoast Admiral’s Citadel | 7 -> 8 | 5 -> 5 | 54% -> 15% | 3.8/7 -> 1.4/8 | 0/12 -> 0/12 | 1/3 -> 3/6 | 11/12 -> 3/14 |
| 11 | Pinepass Glacier Gate | 4 -> 4 | 4 -> 4 | 85% -> 43% | 3.2/4 -> 0.8/4 | 2/6 -> 0/6 | 1/1 -> 2/2 | 12/12 -> 8/14 |
| 12 | Whitecrag Tiered Keep | 4 -> 5 | 5 -> 4 | 94% -> 50% | 3.8/4 -> 2.3/5 | 11/12 -> 0/12 | 1/1 -> 2/5 | 12/12 -> 1/14 |
| 13 | Glacier Spire Chasm | 5 -> 6 | 4 -> 5 | 87% -> 39% | 4.7/5 -> 2.7/6 | 10/12 -> 0/6 | 1/1 -> 3/3 | 12/12 -> 2/14 |
| 14 | Ironvault Frost-Hold | 4 -> 5 | 4 -> 5 | 89% -> 75% | 4/4 -> 2.5/5 | 6/6 -> 1/6 | 1/2 -> 3/8 | 12/12 -> 3/14 |
| 15 | Highjarl’s Summit Citadel | 5 -> 6 | 5 -> 4 | 85% -> 30% | 4.3/5 -> 2/6 | 9/12 -> 0/12 | 1/2 -> 2/6 | 12/12 -> 3/14 |
| 16 | Ashgate Basalt Outpost | 5 -> 6 | 4 -> 4 | 87% -> 34% | 3.8/5 -> 2.1/6 | 4/12 -> 0/12 | 1/2 -> 2/4 | 12/12 -> 4/14 |
| 17 | Magma Gorge Span | 4 -> 5 | 5 -> 5 | 98% -> 44% | 4/4 -> 2/5 | 18/18 -> 0/12 | 1/1 -> 3/4 | 11/12 -> 3/14 |
| 18 | Obsidian Alchemist Crucible | 5 -> 6 | 4 -> 4 | 90% -> 36% | 4.6/5 -> 1.8/6 | 16/18 -> 0/12 | 1/1 -> 2/5 | 7/12 -> 4/14 |
| 19 | Concentric Ring Bastion | 6 -> 8 | 5 -> 6 | 59% -> 5% | 3.9/6 -> 0.7/8 | 9/18 -> 0/6 | 1/3 -> 4/11 | 12/12 -> 1/14 |
| 20 | The Iron King’s Dread Keep | 8 -> 10 | 6 -> 8 | 52% -> 17% | 5.1/8 -> 1.5/10 | 2/18 -> 0/12 | 1/2 -> 8/11 | 12/12 -> 2/14 |

Reading it: "Shot limit" is how many shots the level gives (before -> after). "Best / median shots" is among the scripted clears. "3 stars" counts scripted runs that reached 3 stars (of 12 before, 14 after).

## 5. Barrels: remove vs retune vs hybrid

The three options were each run through the full harness on all 20 levels with the same sturdier structure and their own derived shot limits.

- **Retune (shipped)**: barrels everywhere they were designed (max 2 per castle), local and capped.
- **Hybrid**: barrels only on three themed levels (ops 8, 18, 20), 1 per castle, weaker still (radius 3.0, score x0.5).
- **Remove**: no barrels anywhere (also not in the castle builder palette and duels).

### Table B - barrel options per level (all with v2 structure + tuned shot limits)

| Op | Level | RETUNE best/median shots | HYBRID best/median | REMOVE best/median | Castle destroyed at clear (retune / hybrid / remove) | Barrel hit % (retune / hybrid) | Same shot, no barrel (control) |
|---|---|---|---|---|---|---|---|
| 1 | Briarwood Palisade | 3/3 (limit 6) | 3/3 (6) | 3/3 (6) | 80% / 83% / 83% | 54% / -% | 0% |
| 2 | Millwright Ridge | 1/2 (limit 4) | 1/2 (4) | 1/2 (4) | 96% / 97% / 97% | 49% / -% | 32% |
| 3 | Watchtower Domino Row | 2/3 (limit 5) | 2/3 (6) | 2/3 (6) | 93% / 92% / 92% | 76% / -% | 96% |
| 4 | Riverbend Rope-Keep | 1/2 (limit 4) | 2/3 (5) | 2/3 (5) | 73% / 69% / 69% | 45% / -% | 35% |
| 5 | Bandit Baron’s Stronghold | 1/2 (limit 4) | 1/2 (4) | 1/2 (4) | 92% / 93% / 93% | 42% / -% | 19% |
| 6 | Gullrock Sea Stack | 3/3 (limit 6) | 3/3 (6) | 3/3 (6) | 72% / 76% / 76% | 41% / -% | 34% |
| 7 | Higharch Stone Viaduct | 1/2 (limit 4) | 1/2 (4) | 1/2 (4) | 83% / 84% / 84% | 26% / -% | 15% |
| 8 | Saltwind Powder Wharf | 2/8 (limit 5) | 6/7 (5) | 5/6 (7) | 94% / 91% / 96% | 46% / 90% | 45% |
| 9 | Twin-Harbor Sea Fort | 2/2 (limit 4) | 2/2 (4) | 2/2 (4) | 72% / 65% / 65% | 54% / -% | 32% |
| 10 | Stormcoast Admiral’s Citadel | 3/6 (limit 5) | 3/6 (5) | 3/6 (5) | 94% / 95% / 95% | 15% / -% | 18% |
| 11 | Pinepass Glacier Gate | 2/2 (limit 4) | 1/2 (4) | 1/2 (4) | 87% / 82% / 82% | 43% / -% | 45% |
| 12 | Whitecrag Tiered Keep | 2/5 (limit 4) | 2/6 (5) | 2/6 (5) | 94% / 87% / 87% | 50% / -% | 36% |
| 13 | Glacier Spire Chasm | 3/3 (limit 5) | 3/3 (5) | 3/3 (5) | 75% / 76% / 76% | 39% / -% | 24% |
| 14 | Ironvault Frost-Hold | 3/8 (limit 5) | 3/4 (5) | 3/4 (5) | 93% / 90% / 90% | 75% / -% | 61% |
| 15 | Highjarl’s Summit Citadel | 2/6 (limit 4) | 2/7 (5) | 2/7 (5) | 89% / 88% / 88% | 30% / -% | 9% |
| 16 | Ashgate Basalt Outpost | 2/4 (limit 4) | 2/3 (4) | 2/3 (4) | 91% / 91% / 91% | 34% / -% | 16% |
| 17 | Magma Gorge Span | 3/4 (limit 5) | 3/10 (6) | 3/10 (6) | 83% / 71% / 71% | 44% / -% | 37% |
| 18 | Obsidian Alchemist Crucible | 2/5 (limit 4) | 2/5 (4) | 2/4 (4) | 95% / 92% / 91% | 36% / 26% | 41% |
| 19 | Concentric Ring Bastion | 4/11 (limit 6) | 4/11 (6) | 4/11 (6) | 96% / 88% / 88% | 5% / -% | 6% |
| 20 | The Iron King’s Dread Keep | 8/11 (limit 8) | 6/10 (8) | 6/11 (8) | 96% / 95% / 96% | 17% / 6% | 6% |

Means over 20 ops: median shots retune 4.6 / hybrid 4.7 / remove 4.7; castle destroyed at clear 87.4% / 85.3% / 85.5%; scripted 3-star share 25.0% / 32.1% / 34.6%.

Summary numbers (20 levels):

| | Legacy (before) | Retune | Hybrid | Remove |
|---|---|---|---|---|
| Levels with a barrel | 20 | 20 | 3 | 0 |
| Mean % of castle destroyed by one barrel hit | 85% | 41% | 41% (3 levels) | n/a |
| Barrel shots (of matrix) that clear the level alone | 189 / 258 | 7 / 186 | 0 / 3 | n/a |
| Mean best shots to clear | 1.0 | 2.5 | 2.6 | 2.6 |
| Mean median shots to clear | - | 4.6 | 4.7 | 4.7 |
| Mean % destroyed when the level is cleared | - | 87% | 85% | 86% |
| Scripted 3-star share | ~95% | 25% | 32% | 35% |

What the numbers say:

- **Difficulty is a property of the structure and shot limits, not of whether barrels exist.** Once the blast is local, retune, hybrid and remove are within noise of each other on shots-to-clear (4.6 / 4.7 / 4.7 median) and on destruction at the clear (87 / 85 / 86%). Removing barrels does not make the game measurably harder than retuning; it only removes a feature. The one-hit problem was fixed by shrinking and capping the blast and by fixing fire and the alchemist blast; the control column in Table B ("same shot, no barrel") shows that a plain hit at that spot does comparable damage on most levels, so a barrel is now worth roughly one extra ordinary shot and not the whole level (the original brief asked for 1-2 shots).
- **Curve smoothness**: all three options give an increasing median-shots curve from the early ops (2-3) to op 20 (8-11); remove and hybrid are slightly flatter in the mid ops because fewer castles have a barrel to exploit, retune keeps the barrels' extra variance (op 8, 12, 14, 15: best 2 vs median 5-8).
- **Fun cost of removing**: barrels are the one "pick the weak point" moment in the game and they are mentioned in the briefings of ops 1, 2, 7, 8 and 18, the Powder Keg architect palette item, the X-ray perk text, the "Powder-Town Volatility" contract (`barrelVolatility` 1.5, used by the e2e test via `startCampaignLevel('op_20','powder_volatility')`), the Royal Alchemist enemy and loose barrel blocks in many designs (`midBarrel`, `centerBarrel`, `barrelTier`, `hasBarrel`). Removal leaves those texts and the contract referring to something that is no longer there (the contract becomes a no-op) and those are not rewritten here. Retune keeps all of that and still reads as "explosive barrel" because it still pops, throws blocks and ignites timber, just locally.
- **Hybrid** is the cheapest on content but gives the least of what the owner described ("Angry Birds has TNT crates, they just do not end the level"): only 3 of 20 levels have one. It also exposed a real problem: with the hybrid shot limit on op 8 the final run found no clear within the limit of 5 (best 6) and the one barrel hit there still destroys 90%, so the hybrid table for op 8 is not trustworthy (the raw run derived the limit from a 3-shot clear that the changed quiver did not reproduce; the briefing also promises a Greek Fire chain on this level). That is open for hybrid only and does not affect the shipped option.

**Recommendation: keep barrels and retune them (what is shipped).** Numbers: mean barrel hit 85% -> 41% of a castle, level-clearing barrel shots 73% -> 4%, best clear 1.0 -> 2.5 shots, 3-star share ~95% -> 25%. It fixes the complaint while keeping the content and the satisfying "that one pops" moment. If the owner still feels barrels are too strong after playing it, the first step is the hybrid; removal is the last step, and it costs nothing to flip because the difficulty is carried by structure and shot limits.

**How to flip:** edit `barrelMode` in `runtime/data/balance.js` (`'retune'` shipped, `'hybrid'`, `'remove'`, `'legacy'` for the old behaviour with `structure: 'legacy'`). Shot limits and star thresholds switch with it automatically (separate table per mode). Env overrides for tests: `KC_BALANCE_BARRELS`, `KC_BALANCE_STRUCTURE`, `KC_NO_TUNING`. Flipping to hybrid today needs the op 8 limit raised (see above); remove needs the briefing/contract/perk texts reviewed.

## 6. Every level is still beatable

For each of the 20 levels the harness found a scripted run that clears it within the shot limit (best-star run listed). Full shot lists (payload and target of each shot) are in `tools/out/solutions.json`. This proves the sim can be cleared in the limit by a bot with exact aim; it does not prove a human can do it.

| Op | Shot limit | Shots used by a clearing run | Stars | Policy / launcher |
|---|---|---|---|---|
| 1 | 6 | 3 | 3 | tower / trebuchet |
| 2 | 4 | 1 | 2 | objNearest / trebuchet |
| 3 | 5 | 2 | 3 | keystone / trebuchet |
| 4 | 4 | 1 | 2 | objNearest / trebuchet |
| 5 | 4 | 1 | 3 | centroid / trebuchet |
| 6 | 6 | 3 | 2 | objNearest / trebuchet |
| 7 | 4 | 1 | 2 | centroid / trebuchet |
| 8 | 5 | 2 | 3 | barrelFirst / trebuchet |
| 9 | 4 | 2 | 3 | barrelFirst / trebuchet |
| 10 | 5 | 3 | 3 | centroid / trebuchet |
| 11 | 4 | 2 | 3 | barrelFirst / trebuchet |
| 12 | 4 | 2 | 2 | barrelFirst / trebuchet |
| 13 | 5 | 3 | 3 | tower / trebuchet |
| 14 | 5 | 3 | 3 | objNearest / trebuchet |
| 15 | 4 | 2 | 3 | objNearest / trebuchet |
| 16 | 4 | 2 | 3 | centroid / trebuchet |
| 17 | 5 | 3 | 3 | barrelFirst / trebuchet |
| 18 | 4 | 2 | 3 | objValue / trebuchet |
| 19 | 6 | 4 | 3 | objNearest / trebuchet |
| 20 | 8 | 8 | 3 | objNearest / trebuchet |

## 7. Honest caveats and open items

- **Bots are not people.** Scripted policies fire with perfect aim; 3-star shares, median shots and the shot limits are calibrated on them. A human will usually need more shots on the first try; the slack (limit = best + 2 or 3) is meant to absorb that but is unverified.
- **Ops 2, 4, 5, 7 still have a 1-shot scripted clear** (well-timed fireball, cluster, keg or drill by a bot with exact aim). Ops 1, 3, 5, 9, 14 have a barrel hit in the launcher x payload matrix that clears the level alone (op 1 for 3 of 6 shots, mostly the cluster payload). The test suite only guards the trebuchet + boulder barrel hit (at most 45%, never a win).
- The two highest barrel-hit averages remain op 3 (76%) and op 14 (75%).
- **Hybrid "costs the player something"** was implemented only as half the score from a barrel (x0.5); a real hazard that punishes the player was not built.
- **Hybrid op 8** is not trustworthy (section 5). **Remove mode** leaves copy and the contract text unchanged.
- **Not verified: how it feels to a human**, on a real phone, and on a GPU. The browser checks below run headless with software rendering, where the sim runs slower than real time.
- **Shot limits and thresholds are generated data.** If a castle or a constant changes, run the harness and `tools/derive_tuning.mjs` again (section 8) or the limits will drift.

## 8. Tests and how to run things

New: `tests/balance_tests.mjs`, 8 tests (switch resolves and default is not legacy; one barrel hit never wins an op and destroys at most 45% on all 20 ops; blast speed cap holds; no barrels in remove mode in campaign, duel and share codes; hybrid at most 1 barrel on themed ops only; duel parity; save key and level ids unchanged; curve and thresholds ascending).

Results in this session (nothing was edited to make them pass):

- `node tests/sim_tests.mjs`: 10 / 10 suites passed.
- `node tests/balance_tests.mjs`: 8 / 8 passed.
- `node tests/regression_tests.mjs` against the dev server on a quiet machine: **ALL 15 REGRESSION TESTS PASSED** (includes the online duel test and the touch test). An earlier run while the CPU was busy hung on the touch test and was killed; the rerun passed, so that was load, not balance.
- `node tests/e2e_playwright.mjs`: passes every step through the op 1 cluster volley, the op 3 Drill-Ram domino collapse, the op 20 boss scene, Frostpeak, Stormcoast, the Castle Architect and the duel screenshot. It then **fails at its last assertion** (`e2e_playwright.mjs:350`, `page2.waitForFunction(projectilesActive === 3)` times out in the online duel). The same failure at the same line happens on a copy of this game set to legacy balance (`barrelMode: legacy, structure: legacy`), so it is not caused by this change; most likely it is a timing race in the software-rendered headless browser (the split projectiles are only 3 for a short moment). It was not edited or retried into passing, so `npm test` as a whole is NOT green here because of this one assertion. In the first e2e attempt a different assertion (the cluster volley must destroy a block within about 2.3 s of wall time, line 187) failed once under heavy CPU load; a probe replaying that step on a quiet machine destroyed 3 blocks at 1.6 s (`tools/e2e_cluster_probe.mjs`), and the full e2e got past it on the next two runs. Treat both as timing-sensitive tests; this one is the thing to re-run on the owner's real machine.
- Browser feel check (`tools/visual_check.mjs`, headless Chromium, software GL, 0 console errors): one barrel hit (screenshots in `screenshots/balance_2026-12-08/`; the files say op2 but the HUD loaded Op 3 Watchtower Domino Row, so the script's op index looks off by one) took 5% at 1 s, 17% at 1.8 s, 33% at 3 s and 36% at 6 s with 3 of 4 guards left: a visible domino collapse with the tower still partly standing. This is one looked-at sample, not a play test.

Commands (in this folder):

```
npm run test:balance                       # balance suite
npm run balance -- --quick --levels 1-20   # quick harness
node tools/balance_harness.mjs --barrels retune --structure v2 --levels 1-20 --out tools/out/after.json   # flags are listed in the file header (--quick, --attempts, --raw, --report)
node tools/derive_tuning.mjs tools/out/raw_retune.json retune   # regenerate limits and stars
node tools/make_report_tables.mjs          # Tables A and B from tools/out/*.json
node tools/ablate.mjs                      # one barrel hit with parameter overrides
```

Data: `tools/out/before_final.json` (legacy baseline), `final_retune.json`, `final_hybrid.json`, `final_remove.json`, `solutions.json`, `tables.md`.
