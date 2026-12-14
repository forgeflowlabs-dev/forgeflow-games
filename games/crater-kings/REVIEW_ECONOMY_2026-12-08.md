# Crater Kings v12: economy, progression, fairness and hazards (2026-12-08)

The owner reported that gold was far too easy to earn: they had over 4,000 G left after fully upgrading their tank and became unstoppable.

All work is in the scratch copy at `.gemini/antigravity/scratch/crater-kings`. Nothing was committed or deployed, and no git write commands were run. The game client and the Cloudflare worker must ship together because they share the match code.

## 1. Root causes (measured, not guessed)

**Every source of gold in v11** (`runtime/sim/progression.js` `settleMatchOutcome`, `runtime/main.js`):

| Source | v11 behaviour | Problem |
|---|---|---|
| Win bounty | 115 / 165 / 240 G (easy / normal / hard) | About 3–4× what a match should pay |
| Speed bonus | (7 − turns) × 28 + (95 − s) × 0.65 | Large and uncapped |
| Combat gold | damage × 0.45 + direct hits × 20 + kills × 35 + depots × 35, then × contract multiplier (2.0–2.5) | Uncapped; contracts multiply it |
| Streak | up to +75% of everything above | Compounds every other source |
| War-Bonds perk | +30% | Compounds |
| Gold crates | 65 G on pickup (`addGoldImmediate`), plus 55 G × **all** crates collected on a win | **Paid twice** |
| Campaign | Full mission bounty (180–900 G) on **every replay** | Op 6 could be farmed for 900+ G each run |
| Tutorial | +100 G on every completion | Farmable |
| Loss | Cost 40–95 G (repair charge) | Punished new players instead of paying a little |
| Online rooms | No gold, and upgrades not applied | Fine. Gold is only kept on the player's own device; there is no server wallet |

**Gold sinks.** The four upgrade tracks cost 5,850 G in total. Classes cost 740 G, perks 600 G and weapons 500 G. Skins cost 1,220 G and were the only purchase with no combat effect.

**Power.**
- Upgrades multiplied with the tank class and perks. A maxed Colossus had 237 HP, 1.60× damage, 17% splash resistance and 22% heal-on-hit. That is an effective HP × damage power of about **4.1×** a fresh tank.
- **The round-cap tiebreak compared absolute HP.** In the headless runs a maxed tank dealt about 2 damage per match yet still won 98% against normal bots, simply by having more HP when the round limit hit.

## 2. Harness and before/after numbers

- The test matches use the real `MatchSim` and `BotBrain`. Seat 0 is a bot playing as the "player", and the payout uses the real settlement code.
- **v11 (before):** the original code at git HEAD with the v11 payout and price tables.
- **v12 (after):** the current code.
- **Settings:** 30 matches per row on Redrock, 1v1 against bots.
  - A "typical" player uses the normal-difficulty bot brain; a "skilled" player uses the hard one.
  - The tank's shell-speed bonus is turned off for the bot player, because the bot's aim ignores it while a human aims with the trajectory preview.
- **Scripts:** `scratchpad/econ/measure_old.mjs`, `measure_new.mjs`, `career_skilled.mjs` and `campaign_check.mjs`. Results are in `old_v11*.out` and `new4.out`.

| Row | v11 win% | v11 G/match | v12 win% | v12 G/match |
|---|---|---|---|---|
| Typical, fresh vs normal bot | 37 | 83 | 57 | 50 |
| Typical, maxed Colossus vs normal | **100** | **503** | 77 | 70 |
| Typical, maxed Bastion vs normal | 100 | 459 | 67 | 62 |
| Skilled, fresh vs normal | 100 | **658** | 100 | 98 |
| Skilled, fresh vs hard | 43 | 238 | 13 | 38 |
| Skilled, maxed Colossus vs hard | **100** | **1120** | 53 | 84 |
| Skilled, maxed Bastion vs hard | 100 | 1102 | 73 | 109 |

Notes on the table:
- The "skilled, fresh vs normal" v11 row is the owner's experience: 500–1,100 G per match against a full upgrade cost of 5,850 G.
- The "skilled, fresh vs hard" win rate dropped from 43% to 13%. The v12 code also adds the hazards, bot hazard avoidance and the new tiebreak, and I have not worked out which of these caused the drop.

**Matches to max all four upgrade tracks** (buying the cheapest level whenever affordable):

| Player | v11 | v12 |
|---|---|---|
| Typical player, normal bots, at most 10 matches a day | 27 | **73** |
| Skilled player (normal bots for 10 matches, then hard) | about 7 (at 650–1,100 G per match) | **42** |

The first upgrade is affordable at the start (150 G). In the typical run, three levels were bought after the first match and the fourth after match 3.

**Fully upgraded vs fresh tank:**

| | HP | Damage | Splash resist | Power index |
|---|---|---|---|---|
| v11 maxed Colossus | 237 | ×1.60 | 17% | ≈4.1 |
| v12 maxed Colossus | 135 | ×1.14 | 8% | **1.60 (ceiling)** |
| v12 maxed Bastion | 124 | ×1.12 | 8% | 1.45 |

The v12 ceiling is enforced in `computeTankStats` using a soft cap that saturates, plus hard caps on each stat. A maxed tank is clearly stronger but beatable: the skilled player with a maxed tank wins 53–73% against hard bots, not 100%.

## 3. Changes

**Economy config.** Every number now lives in `runtime/sim/economy.js` (`ECONOMY`, `UPGRADE_COSTS`, `CLASS_COSTS`, `PERK_COSTS`, `WEAPON_COSTS`, `UPGRADE_STATS`, `STAT_CEILING`).

**Payouts** (`computeMatchPayout`):
- win 35 / 60 / 90 G, loss 15 G, draw 25 G
- bonuses capped separately: damage 25 G, kills 16 G, direct hits 8 G
- gold crates: 15 G each, at most 2 per match, paid only when the match is settled (no pickup payout, so no double pay)
- streak bonus: at most +20%
- War-Bonds perk: +10%
- **at most 180 G per match**

**Anti-farm:**
- Forfeits and matches shorter than 2 volleys pay 0, and losses never cost gold.
- After 10 paid bot matches in a local day, each further match pays ×0.25.
- Each `matchId` is paid once, and a second settlement of the same sim is blocked in `main.js`.
- Campaign missions pay a **first-clear bonus once** (60–300 G); replays pay like a normal win.
- Contracts pay a first-clear bonus of 120 G once and are paid as hard wins.
- The tutorial pays 75 G once.

**Prices:**
- Upgrade tracks now get steeply more expensive per level (about ×1.6–2 each step). All four tracks total 4,120 G.
- Classes cost 450 / 800 G, perks 300–420 G, Napalm 260 G and Railgun 480 G.
- The weapon price is read from the economy config, not from the UI's `data-cost`.

**Stat ceiling and diminishing returns:**
- maximum 138 HP and +22% damage
- splash at most ×1.2, resist at most 8%
- Vampiric perk 12% (was 22%), Seismic perk +35% (was +55%)
- overall power index at most 1.6

**Round-cap tiebreak** (`match_sim.js`): the winner is the tank (or team) with the larger **share of its own health left**. It is no longer the one with the most absolute HP.

**Campaign Op 5:**
- In this free-for-all, the winner is whoever deals the most damage, and upgrades no longer carry that.
- A skilled player's win rate had fallen to 10–13%, so I toned the rivals down to 0.95 / 1.0 / 0.95 damage and difficulty normal / normal / easy.
- Now: fresh 50%, maxed 70%, over 30 runs.
- Ops 4 and 6 were left as they were (12 runs each, skilled player): Op 4 fresh 50% / maxed 75%, Op 6 fresh 50% / maxed 42%.

**Online fairness (option chosen, behind one config value: `ECONOMY.online.upgradePolicy = "equalized"`).**
- Options weighed:
  - **Brackets by upgrade tier**: with small player counts this splits an already thin lobby.
  - **Capped upgrade effect**: even at the 1.6 ceiling, a paid edge of 53–73% vs fresh is too big for player-vs-player.
  - **New-player boost**: adds hidden rules.
  - **Equal stats online**: zero pay-to-win, and already how the room server worked.
- Chosen: equal stats online. `RoomAuthority` builds every online tank from the same base stats and ignores any stat fields a client sends (tested). Online rooms pay no gold.
- There is no server-side wallet, so there is nothing for the worker to keep authoritative.

**Progression UI:**
- The armory has a power card showing tank power, HP and damage, the next goal with a progress bar, and how much of the armory is owned.
- Each upgrade row shows "NEXT Lv.N: …".
- The match result screen shows each gold line, including caps and the daily limit, plus the next goal and its progress bar.

**Cosmetic gold sinks:** Arctic Ghost (800 G), Magma Core (1,200 G) and King's Regalia (2,000 G). They change only the look.

## 4. Existing saves: what I decided

- The save key `crater_kings_commander_v1` is **unchanged**, and the save is converted in place the first time it loads (`econVersion: 2`).
- **Kept:** every owned upgrade level, class, perk, weapon, skin, campaign star, unlock and the win/loss record. Their power is automatically recomputed on the new capped stat curve, so a maxed veteran is strong but no longer unstoppable.
- **Banked gold converted by effort.** v11 paid about 5–6× more per match, so gold is kept 1:1 up to 300 G and at 1:4 above that (`convertLegacyGold`). The owner's 4,000 G becomes **1,225 G**, which is about 17 matches of v12 income and still more than a fresh player has.
- Converted players get the grant-only **Veteran's Brass** livery and see a one-time notice. Campaign missions they already cleared will not pay the first-clear bonus again, and the tutorial reward counts as already claimed.
- The conversion runs only once (tested).

## 5. Update notes: fall damage and rust (owner additions)

**Fall damage** (`runtime/sim/hazards.js` `FALL`, applied in `MatchSim._resolveImpactBatch3D` right after the tank settles):
- The fall is measured from the real height lost on the live, deformed ground. A buster pit, any crater, ground collapsing under a tank and being knocked off a ledge all count.
- Formula: damage = (drop − 0.75 × sideways slide − 4.5 m) × 2.6 HP per metre, rounded. Armor reduces it by up to 12%, and it is capped at **25 per fall**.
- Tuned on measured drops:

| Cause | Measured drop | Damage |
|---|---|---|
| Standard shell at a tank's feet or a direct hit | 2.8–4.6 m | 0 |
| Napalm / railgun | ≤ 3 m | 0 |
| **Buster pit** | **10–15 m** | **14–25** (moderate, depth-scaled) |

- No fall damage from driving, spawning, respawning, ordinary slopes or the unstuck crawl (tested).
- **Feedback:**
  - visuals: landing dust ring and camera shake (respects reduced shake), and the screen edge flashes when it is your tank
  - sound: a steel clank
  - text: "⬇ FELL Xm −N", a feed line, and "PIT TRAP!" for the shooter
- The damage counts toward the shooter's score. A kill shows **"CRUSHED BY FALL"** (`destroyed.cause = "fall"`).
- **Tactics:** busters are still free to equip with a 1-turn cooldown and no ammo cost, so trapping or digging under an enemy now pays off.
- Tanks can always climb out of a fresh pit. The test checks an escape in at least 4 of 8 directions on all three arenas, using the authoritative movement code.

**Rust** (`RUST`, applied in `MatchSim._applyRustHazard`):
- It only happens in water arenas (`arena.hazardWater === "water"`), which today means only the **Redrock oasis**. Ice does not rust, and magma keeps its own hazard.
- **Timing:** each of the tank's *own* turns adds 4 seconds of game time, after its move. A tank only rusts on its own turns, so a warned player always gets one full turn to drive out.
- **Damage:**
  - Nothing during a 5-second grace period, with a warning shown.
  - After that, damage per second rises from 1.5 by 0.5 each second, up to 6. The total is calculated exactly, so it does not depend on step size.
  - Out of the water, rust drops by 1.5 seconds' worth per second.
- **Per-turn result while staying in the water:**

| Your turn in the water | Damage that turn | Running total |
|---|---|---|
| 1 | 0 (warning) | 0 |
| 2 | 6 | 6 |
| 3 | 16 | 22 |
| 4 | 23 | 45 |
| 5 and later | 24 | 69, 93, … |

- **HUD:**
  - a rust meter with "DRIVE OUT THIS TURN OR YOUR HULL RUSTS", then "RUSTING", then "DRYING OFF"
  - an orange edge flash
  - the hull visibly turns orange-brown and matte
  - flakes, a hiss sound, feed lines, and **"RUSTED OUT"** on a kill
- **Water fixes:**
  - Redrock's east spawns used to sit 1–1.6 m under the water; spawn pads are now raised onto dry land.
  - Bots of every difficulty avoid finishing a move in the water or on a crumbling pit edge, and they drive out of the water. The test requires at least 10 of 12 moves that start in the water to end on dry ground.
- **Measured effect** (bots): rust 0–1 HP per match, falls 2–10 HP per match.

**Both hazards are calculated only by the authoritative match code.** It is deterministic and shared by the client, `server/dev_server.mjs` and `worker/crater_kings_do.mjs` through `runtime/sim/room_authority.js`.
- In the local online test with a host and a guest, both clients had identical terrain hashes, positions and HP every volley.
- The hazards are turned on for online rooms too, through `terrainHazards`, which defaults to on.

## 6. Tests (exact summary lines)

```
node runtime/sim/drive.selftest.mjs          -> ALL 6 DRIVE / UNSTUCK PROBES PASSED.
node runtime/sim/economy.selftest.mjs (new)  -> ALL 9 ECONOMY / PROGRESSION / FAIRNESS PROBES PASSED.
node runtime/sim/hazards.selftest.mjs (new)  -> ALL 11 HAZARD (FALL / RUST) PROBES PASSED.
node runtime/sim/room_authority.selftest.mjs -> PASS  RoomAuthority reconnect, host handover, and 5P->3v3+bot rules verified.
node runtime/sim/sim.selftest.mjs            -> ALL 9 SIMULATION PROBES PASSED.
```

No existing test was edited. One assertion in my own new hazards test was corrected while writing it: the step sizes have to divide 12 s evenly.

**Browser checks** (headless Playwright on the GPU against the local dev server):
- v11 save conversion: the notice showed, gold went from 4000 G to 1225 G, and the armory power card rendered.
- Rust: the meter and warning appeared, then damage of 6 and 16.
- A forfeit paid 0.
- Local online host + guest: terrain hashes, positions and HP matched every volley.
- GPU smoke test over 8 sessions (solo on all three arenas, pass-and-play, campaign Op 1 and Op 6, two contracts): `TOTAL ERRORS 0`, 56–60 fps. This ran before the last two small edits (the Op 5 rebalance and the rule that sub-1 HP falls round to 0); all node tests were re-run after them.

## 7. Not verified

- How it actually feels to human players. Win rates come from bot-brain proxies, and the career lengths of 73 and 42 matches are estimates.
- Real devices, and whether the clank and hiss sound right.
- Online play across separate machines, or through the deployed worker (no `wrangler dev`, no deploy).
- Ops 1–3 and the contracts were not re-run for win rate after the stat ceiling.
- The daily limit uses the local calendar date, so changing the device clock can get around it. There is no server wallet to enforce it.
