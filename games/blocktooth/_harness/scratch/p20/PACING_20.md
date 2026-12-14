# PACING_20 — the 20-minute run (lane PACING, design; 2026-10-01)

Owner decision (2026-09-30): *"overall, i think leveling up happens too fast - shouldnt it require more XP over time? Im
not saying it should be brutal but i burn through a game in about 10 min and im level 35."* After the genre
references he chose **"go with 20 minutes"**.

**Outcome in one paragraph.** With the prototype below, the gate bot now reaches LV 7 at a median of 3:17, LV 16 at
7:47, LV 27 at 12:57, and LV 35 plus the city boss at 17:44. It clears at 19:21 (24 runs: 4 titans × 3 cities × fresh
and full meta, seed 1337). The player-like policy (P-human, 96 runs) runs about 1 minute later: city boss at 18:38,
clear at 20:29. With the new bands the GATE 2 (`probe_sim --det 2`) result is **fresh PASS, full FAIL on the walkover
guard only** (0 deaths in 12). Player-like clears fall slightly. P-human (seeds 1–8) went 84 → 76/96 and Q-human (seeds 9–16, HEAD vs proto) went
80 → 77/96, for 164 → 153 of 192 pooled. The extra deaths are mostly in the city fight. The two guards I added (a
climax XP pace and a RAMROD hold) did not recover them, and the cause is not isolated. Two items stay open for the SIM
lane: the bot's walkover guard and the player-like B11 clear band (§5).

All numbers below come from tool runs made this session. The commands and log paths are in §8.

---

## 1. Targets

| milestone | today: bot median (P-human) | target (task) | prototype v6: bot median (P-human v6) |
|---|---|---|---|
| LV 7 → STENCIL-1 | 1:44 (1:42) | ~3:30 ("around 3–4 min") | **3:17** (3:10) |
| LV 16 → CORDON-2 | 4:01 (4:06) | ~8:00 | **7:47** (7:57) |
| LV 27 → SWITCHBOARD-5 | 6:21 (6:46) | ~13:00 | **12:57** (14:08) |
| LV 35 + city boss | 7:50–7:52 (8:27–8:29) | ~17:30 | **17:43–17:44** (18:37–18:38) |
| clear (the kill) | 9:45 (10:31) | ~19:00–21:00 | **19:21** (20:29) |
| finale | +10 s | +10 s | +10 s (unchanged) |

**A stated deviation: LV 7 at about 3:15, not 3:30.** The target asks for two things that conflict. "Early levels
about as fast as now" (LV 2 at 14 s, LV 3 at about 30 s) and LV 7 at 3:30 together need LV 5→6→7 to take about 60 s
each. At Size I the XP income is flat at 2–3 XP/s (measured, §2.3), so those minutes would hold one draft each. v1
was built that way (LV 7 median 210 s) and showed 1.0 levels per minute in minutes 1–3. I picked the curve that lands
LV 7 at 3:10–3:20. That is still inside "around 3–4 min". LV 2 stays at today's 14 s; LV 3 comes at 31 s against
23 s today.

---

## 2. Today's timeline (measured)

### 2.1 Milestones
Bot: HEAD 2fd7e203, unmodified scratch copy (`p20base`), `_harness/tl.ts` (a scratch harness: the same bot and draft path
as probe_sim, plus per-minute buckets), seed 1337, fresh + full meta, 24 runs.
```
clears 22/24 deaths 2 timeouts 0 caps fired 0
  LV  2 at 9–23 (14)      LV 3 at 15–40 (23)     LV 5 at 37–92 (55)      LV 7 at 63–121 (104)
  LV 10 at 135–201 (164)  LV 16 at 219–264 (241) LV 20 at 270–364 (309)  LV 27 at 343–421 (381)
  LV 30 at 372–474 (425)  LV 35 at 420–513 (470)
  G1 spawn 64–123 (105) kill 94–170 (134) fight 25–54 (31)
  G2 spawn 220–266 (243) kill 254–307 (277) fight 24–48 (34)
  G3 spawn 345–423 (383) kill 370–479 (416) fight 20–66 (31)
  CITY spawn 440–515 (472) kill 473–659 (585)
  clear end 473–659 (585) · drafts 38–43 (41) · final LV 35–38 (36) · kills 1117–1639 (1331)
  first elite 400–509 (446) · elites/run 1–1 (1)
```
P-human (`probe_balance --sets P-human`, the working tree, 96 runs; the working tree's BRIARWICK is the parallel
workflow's in-progress kit, so treat its BRIARWICK rows as indicative only):
```
ALL: runs 96 clears 84 deaths 12
   LV2 (12) LV3 (25) LV5 (58) LV7 63–128 (102) LV16 168–267 (246) LV27 259–467 (406) LV35 350–667 (507)
   G1 (104)→(138) G2 (248)→(286) G3 (407)→(442) CITY spawn 440–542 (509) kill 498–696 (621) · clear t 508–706 (631)
```
GATE 2 today (working tree): `--meta fresh` **FAIL** with `X hearthback/lockwater: cleared at 473 s (< 480 s — too fast)`.
`--meta full` PASS (11/12 clears, 1 death).

### 2.2 Per-level time (bot median, seconds from LV L to L+1; a gate-held level reads 0 and is paid on the kill tick)
```
today  1:14 2:10 3:14 4:16 5:24 6:19 7:38 8:18 9:15 10:16 11:15 12:13 13:11 14:10 15:9 16:20 17:22 18:12 19:13
       20:11 21:11 22:10 23:10 24:8 25:9 26:7 27:7 28:20 29:14 30:11 31:9 32:8 33:7 34:8 35:59
v6     1:14 2:18 3:24 4:36 5:48 6:50 7:50 8:23 9:25 10:26 11:26 12:29 13:31 14:33 15:31 16:49 17:25 18:24 19:21
       20:26 21:25 22:27 23:26 24:27 25:25 26:25 27:45 28:34 29:27 30:30 31:32 32:35 33:37 34:40 35:122
```
Today, levels get *faster* inside every Size: the body grows and the next tier of food opens. LV 30–34 take 7–11 s,
which is the "too fast" the owner feels. In v6, Size II–IV levels take 21–40 s and rise toward each breach. A breach
is still a visible power spike: the next level after it takes about half as long as the one before.

### 2.3 What happens each minute today (bot, 24 runs, per-minute medians)
```
 min | xp/s | rubble/s scrap/s ovl/s ult/s | budget/s pace | alive | spawns kills | elites obj(ovl/rel/anx) pu(sp/got) chests | drafts | rank LV | fight%
   0 |  2.1 | 0.2 1.8 0.1 0.1 | 1.7 1.00 | 10 |  49  33 | 0 1/1/0 1/1 0 | 4.0 | 0 5  |  0
   2 |  6.8 | 0.6 5.0 0.3 0.5 | 3.4 1.00 | 25 | 149 126 | 0 1.5/1/1 1/1 1 | 4.5 | 1 10 | 23
   3 | 16.2 | 2.4 8.4 0.5 0.8 | 4.9 1.25 | 31 | 171 173 | 0 1/1/0 1/1 0 | 5.0 | 1 16 |  0
   5 | 32.0 | 14.6 11.8 1.0 1.0 | 9.6 1.00 | 25 | 207 190 | 0 1/1/0 1/1 .5 | 6.0 | 2 24 |  0
   7 | 45.6 | 21.1 17.1 1.5 1.9 | 13.8 0.89 | 20 | 196 195 | 1 1/1/1 2/1 1 | 5.5 | 3 35 | 50
   8 | 10.5 | 12.0 9.8 0.0 2.8 | 10.7 0.39 | 23 | 109 106 | 0 1/1/0 0/0 0 | 1.0 | 3 35 | 95
```
XP share over a run: UPROAR bank 6.4–7.1 %, OVERLOAD SITE 2.4–2.5 % (probe_sim v2 lines).

### 2.4 Every time-keyed constant and band (file:line on the working tree)
| constant / band | value today | where |
|---|---|---|
| `xpToNext(L)` | `round(8 + 6·L^1.35)` | src/core/config.ts:209 |
| `RANK_SCHEDULE_S` (rubber band: gate level due) | 0/90/210/360/480 | config.ts:246 |
| `CATCHUP_PER_MIN` / `CATCHUP_MAX` | 2.0 / 3 | config.ts:247–248 |
| `AHEAD_FROM_RANK` / `AHEAD_GRACE_S` / `AHEAD_PER_MIN` / `AHEAD_MIN` | 4 / 0,20,35,45,40 / 1.2 / 0.35 | config.ts:257–261 |
| climax governor (city boss due or alive) | `return AHEAD_MIN` | src/titans/titansim.ts:518 |
| `ENEMY_HP_PER_MIN` | 0.18 | config.ts:848 (used ai/enemies.ts:538) |
| director budget | `1.2 + 0.9·min(t,600)/60 + 0.6·rank` | src/ai/director.ts:155 |
| `SQUAD_AFTER_S` | 45 | director.ts:43 |
| RAMROD `ELITE_AFTER_RANK_IV_S` / `ELITE_REPEAT_S` / `ELITE_MAX` | 30 / 75 / 3 | director.ts:47–50 |
| RAMROD repeat guard | `w.t < D.bossT - 20` | director.ts:388 |
| `ELITE_AT_S` / `BOSS_AT_S` | 390 / 540 | config.ts:911–912 |
| `GATES.capS` / `mainEarliestS` / `chainGapS` | 0,165,320,430,540 / 440 / 20 | config.ts:925–929 |
| `GATE2_V3` spawn / breach / city / fight bands | 60–150,170–320,270–450 / 80–210,210–380,300–500 / 440–560 / 15–90, med 25–55, city med 60–150, ≤6 levels (med ≤4) | config.ts:969–985 |
| `CLEAR_WINDOW_S` | 480–720 | _harness/probe_sim.ts:78 |
| early draft cadence | first 180 s, band 10–25, hard 8–30 | probe_sim.ts:80–84 |
| probe_sim default length | 13 min | probe_sim.ts:95 |
| probe_meta perk bands | breachBand + [480,720] for V, city ≤ mainSpawn hi | _harness/probe_meta.ts:108–109 |
| probe_meta EARLY CLOSING check | `target === 600 && /10:00/` | probe_meta.ts:183 |
| probe_meta gateRun length | 13 min | probe_meta.ts:886 |
| probe_endless "field the city boss" cap | 600 s | _harness/probe_endless.ts:142 |
| probe_gatekeepers run length | 13·60 s | _harness/probe_gatekeepers.ts:258 |
| probe_evolutions run length | 13·60 s | _harness/probe_evolutions.ts:730 |
| probe_balance run cap | 720·30 + 600 ticks | _harness/probe_balance.ts:71 |
| probe_ai legacy schedule | RANK_AT 0/90/210/360/480, END 540, elite min(390,…), boss min(540,…) | _harness/probe_ai.ts:36,146,191–192 |
| probe_ult foe-HP clock | tMin 150 (Size I), 540 (Size V) | _harness/probe_ult.ts:220 |
| probe_econ default length | 10 min | _harness/probe_econ.ts:113 |
| OBJECTIVES / POWERUPS / ULT cadences | firstAt 25/40, respawn 35–55, life 75–120; power-up minGap 18 s, life 30 s; UPROAR trickle 0.6/s | config.ts:1041–1070, data/objectives.ts:34–48 |
| ENDLESS / ENDLESS_V3 (KEEP GOING) | per minute since KEEP GOING; rematch every 75 s | config.ts:1081–1090, 986 |
| goals with a time | EARLY CLOSING 600 s (10:00), TIPPED OFF 20 s, HANG UP 40 s, OVER THE LIMIT 135 s, 300 s of KEEP GOING | src/data/goals.ts:71–79,55,149 |

**A latent bug found while measuring:** today only **one** RAMROD ever spawns (elites/run 1–1 over 24 runs). The repeat
rule needs `w.t < D.bossT − 20`, and `D.bossT` is `BOSS_AT_S` 540, so the 75 s repeat would land after 520 s. Raising
`BOSS_AT_S` for the 20-minute run switches the dormant `ELITE_MAX 3` rule on. v5/v6 add a guard for that (§3.6).

---

## 3. The design

### 3.1 One stretch constant for every time-keyed curve
`export const PACE_STRETCH = 2.1` (config.ts). It is the ratio of the 20-minute march to the 10-minute march: city
boss 17.5 min ÷ ~8.3 min. Every curve keyed to world time reads `w.t / PACE_STRETCH`, so pressure *per rank* stays what
GATE 2 tuned and rises over twice the time.
* director budget (director.ts:155): `0.9 · min(w.t / PACE_STRETCH, 600) / 60`. The ramp now caps at 21:00, not 10:00.
* `ENEMY_HP_PER_MIN` 0.18 → **0.086** (= 0.18 / 2.1).

Measured (v6 vs today, budget per second at the same Size): Size II 3.7–5.0 vs 3.4–5.1; Size III 8.4–10.7 vs
9.6–10.1; Size IV 18.3–20.1 vs 13.8–14.9 at the minute-7 mix (today's Size IV minute is half gate fight).
Alive enemies 24–33 vs 19–31. Spawns per minute 150–234 vs 139–207.

**Not stretched (absolute cadences):**
* wave cadence (6–9 s);
* `SQUAD_AFTER_S` 45: squads still join in the first minute, which adds variety to a longer Size I;
* objective first/respawn/life times;
* power-up gaps and life;
* UPROAR trickle and charge;
* gate and city fight lengths and their tells;
* KEEP GOING's per-minute escalation.

These are what fill each minute (§4.3). Doubling the run doubles how many of them a run sees. That is why the
run-scope goals move (§3.9).

### 3.2 The XP curve
`xpToNext(L) = round((8 + 6·L^1.35) · xpStretch(L))`, with:
```ts
export const XP_STRETCH = { early: 1.3, earlyK: 1.8, sizeII: 1.85, late: 0.04, lateFrom: 15 };
export function xpStretch(level: number): number {
  const L = Math.max(1, level);
  if (L < RANK_LEVELS[1]) return 1 + XP_STRETCH.early * (1 - Math.exp(-(L - 1) / XP_STRETCH.earlyK));
  return XP_STRETCH.sizeII + XP_STRETCH.late * Math.max(0, L - XP_STRETCH.lateFrom);
}
```
* Size I ramps from ×1 (LV 1, so LV 2 still comes at 14 s) to ×2.22 at LV 6.
* From Size II: ×1.85 flat through LV 15, then +0.04 per level, reaching ×2.61 at LV 34 and ×2.65 at LV 35. Later
  levels need clearly more XP.
* `xpToNext` stays strictly increasing (LV 6 → 7 is 167 → 168).
* `cumXpAt` follows automatically.
* Every XP payout keyed to the bar also scales on its own: OVERLOAD `xpFrac × xpToNext`, the UPROAR bank cap
  `0.5 × xpToNext`, the 'grow' cards, and the capped-kill top-up.

| LV | old xpToNext | × xpStretch | new xpToNext | old cum XP at LV | new cum XP at LV | cum ratio |
|---|---|---|---|---|---|---|
| 1 | 14 | 1.00 | 14 | 0 | 0 | — |
| 2 | 23 | 1.55 | 36 | 14 | 14 | 1.00 |
| 3 | 34 | 1.87 | 64 | 37 | 50 | 1.35 |
| 4 | 47 | 2.05 | 97 | 71 | 114 | 1.61 |
| 5 | 61 | 2.16 | 131 | 118 | 211 | 1.79 |
| 6 | 75 | 2.22 | 167 | 179 | 342 | 1.91 |
| 7 | 91 | 1.85 | 168 | 254 | 509 | 2.00 |
| 8 | 107 | 1.85 | 199 | 345 | 677 | 1.96 |
| 10 | 142 | 1.85 | 263 | 577 | 1106 | 1.92 |
| 12 | 180 | 1.85 | 333 | 880 | 1666 | 1.89 |
| 15 | 240 | 1.85 | 444 | 1479 | 2774 | 1.88 |
| 16 | 261 | 1.89 | 494 | 1719 | 3218 | 1.87 |
| 20 | 350 | 2.05 | 718 | 2895 | 5517 | 1.91 |
| 24 | 446 | 2.21 | 986 | 4438 | 8778 | 1.98 |
| 27 | 521 | 2.33 | 1215 | 5851 | 11959 | 2.04 |
| 30 | 600 | 2.45 | 1470 | 7492 | 15853 | 2.12 |
| 34 | 709 | 2.61 | 1850 | 10054 | 22289 | 2.22 |
| 35 | 737 | 2.65 | 1953 | 10763 | 24139 | 2.24 |
| 36 | 765 | 2.69 | 2058 | 11500 | 26092 | 2.27 |
| 38 | 822 | 2.77 | 2278 | 13059 | 30317 | 2.32 |
| 40 | 881 | 2.85 | 2510 | 14733 | 34988 | 2.37 |

(The full 1–40 table is generated by `node xpt.mjs` in the scratchpad from the two config modules. The rows above are
copied from that output.)

How the curve was found. These are prototype iterations, each a 24-run bot matrix (fresh+full, seed 1337):

| ver | curve and changes | LV 7 | LV 16 | LV 27 | LV 35 | clear | clears · deaths |
|---|---|---|---|---|---|---|---|
| v1 | `1+1.6(1−e^−(L−1)/2.5)+0.04·max(0,L−16)` (fresh only) | 210 | 525 | 850 | 1138 | 1256 | 11/12 · 1 |
| v2 | early 1.1/K 1.8, +0.035 from 15 | 170 | 494 | 810 | 1103 | 1200 | 23/24 · 1 |
| v3 | Size II flat 1.85, +0.04 from 15 | 170 | 464 | 769 | 1037 | 1147 | 21/24 · 3 |
| v4 | early 1.3, `RANK_SCHEDULE_S[1]` 190, `AHEAD_FROM_RANK` 1 | 197 | 467 | 777 | 1063 | 1173 | 24/24 · 0 |
| v5 | + `CITY_PACE` 0.93, RAMROD due-time guard | 197 | 467 | 777 | 1063 | 1169 | 23/24 · 1 |
| v6 | + no repeat RAMROD within 2 levels of the city lock | 197 | 467 | 777 | 1063 | 1161 | 23/24 · 1 |

### 3.3 XP income
Loot, kill and objective XP tables are **unchanged**. The only income change is through the bar-relative payouts
above. Measured XP share: OVERLOAD SITE goes from 2.4–2.5 % to **6.4–7.9 %** (twice as many sites per level, each
paying 0.15 of a 2× bar). UPROAR bank: 5.6–6.9 % (about unchanged). I propose no `MAP_TUNE.overloadXpFrac` change:
7 % is still a side income, and objectives become more worth the detour in a longer run.

### 3.4 Rubber band (GATEKEEPERS §5.2)
* `RANK_SCHEDULE_S` = **[0, 190, 480, 780, 1080]**, the gate level due times. LV 35 is due at 18:00.
* `CATCHUP_PER_MIN` 2.0 → **0.95** (the same catch-up per stretched minute); `CATCHUP_MAX` 3 unchanged.
* `AHEAD_FROM_RANK` 4 → **1**. The config comment calls this "the lever if a faster eater ever breaks the II–IV
  floors", and in the longer run fast eaters do: v3 without it had LV 16 at 343 s and LV 27 at 573 s. With it the
  fast tail lands at 392 / 669.
* `AHEAD_GRACE_S` = **[0, 40, 75, 95, 85]**, today's graces × ~2.1. The governor's floors are LV 7 at 150, LV 16 at
  405, LV 27 at 685, LV 35 at 995.
* `AHEAD_PER_MIN` 1.2 and `AHEAD_MIN` 0.35 unchanged.
* **New `CITY_PACE` = 0.93**, returned by `paceMul` at rank 3 while the city boss is pending or alive (titansim.ts:518).
  Today that returns `AHEAD_MIN` 0.35. The curve at LV 35 is ×2.65, so 0.35 × 2.65 ≈ 0.93 keeps today's levels per
  second of climax. Measured: city-fight levels 0 → 1 (fresh median; full stays at 0), within GATE2 `mainFightLevels` (max 6,
  median ≤ 4). This re-keys owner decision 10's "1–4 draft screens, not 2–18"; it does not change it.

### 3.5 Gates, caps, earliest city boss (GATEKEEPERS §2.7, §4.1)
* `GATES.capS` = **[0, 305, 635, 930, 1250]**; `BOSS_AT_S` = **1250**, the city cap.
  * Each gatekeeper cap sits about 15 s above its own spawn-band ceiling, like today's 165 vs 150.
  * The G3 cap is no longer squeezed by the chain. Measured LV 27 max is 893 s, so 930 leaves margin.
* **Worst case with every cap firing** and every fight at its hard maximum (90 s, `chainGapS` 20, `summonDelayS` 1.5,
  city fight 170 s):
  * G1 locks 305 and dies ≤ 396.5.
  * G2 locks 635 and dies ≤ 726.5.
  * G3 locks max(930, 746.5) and dies ≤ 1021.5.
  * The city boss locks max(1250, 1041.5) = 1250, spawns at 1251.5, has a 4 s intro and dies ≤ **1425.5 s**. That
    is inside the new 1440 s window. This is the §2.7 liveness argument, re-derived.
* `mainEarliestS` = **995 (16:35)** = `RANK_SCHEDULE_S[4] − AHEAD_GRACE_S[4]`, the same identity as today's 440.
  Measured: 0 clears before 1076 s over 48 bot runs.
* `ELITE_AT_S` = **820** (the dev-bypass fallback only; 390 × 2.1).
* `chainGapS`, `summonDelayS`, intro, fight fatigue, HP and the dps cap are unchanged: fights are not stretched.

### 3.6 RAMROD (GATEKEEPERS §2.8 / owner decision 4: still only between SWITCHBOARD-5 and the city boss)
* Schedule unchanged: SWITCHBOARD-5's kill + 30 s, then every 75 s, max 3.
* Because `BOSS_AT_S` is now 1250, the repeat rule fires for the first time (the latent bug in §2.4). Size IV lasts
  about 4 minutes (G3 kill at median 821 s, city at 1064 s), so it gets 2–3 beats instead of 1.
* Two guards keep RAMRODs out of the city fight. Today the 520 s cut-off did that by accident.
  * The "20 s before the boss" test reads the **locked city boss's `gates.dueT`** while slot 4 is pending (v5).
  * **No repeat RAMROD at LV ≥ RANK_LEVELS[4] − 2** (`ELITE_CITY_LEVELS` 2, about 70 s of Size IV levels) (v6).
* Measured v6: elites per run 1–3 (median 2); first at 736–986 s.
* Why: P-human v4 had a median of 299 RAMROD ("ram") damage per run, against 36 today, and city-fight deaths
  doubled (6 → 13 in 72 runs, excluding BRIARWICK).

### 3.7 Objectives and power-ups: cadence kept, so every minute has something
No change. Measured in v5/v6 (bot, per-minute medians): every minute 0–17 has 1 OVERLOAD SITE placed, 1 power-up dropped
and collected, and a RELIEF DEPOT in 2 of every 3 minutes. Per run (median / max) that is 15 / 22 OVERLOAD SITES (was 7 / 10), 19 / 27
power-ups (was 8 / 10), and 20 / 27 objectives (was 9 / 15). The big beats fall at:
* min 3 (STENCIL-1);
* min 7–8 (CORDON-2);
* min 13 (SWITCHBOARD-5);
* min 14–16 (RAMRODs);
* min 17–19 (the city boss).

The lull is mid Size II (min 4–6) and mid Size III (min 9–12), with no gate or elite. Waves, objectives and power-ups
still run there, and budget rises 3.7 → 5.0 and 8.4 → 10.7. Filling it with a mid-rank elite would change owner
decision 4, so it is an owner option, not built (§7).

### 3.8 KEEP GOING
Unchanged: the per-minute escalation, rematches every 75 s, RAMROD every 60 s. The only effect is the XP curve past
LV 35 (×2.65 → ×2.85 at LV 40), so levels in KEEP GOING come at about 1/2.5 of today's rate. That is an owner call
(§7). The alternative is to freeze `xpStretch` at its LV 35 value. `probe_endless` asserts mechanics, not levels; it
needs only its 600 s cap raised.

### 3.9 Goals (UX lane; arbiter `probe_meta` G(a) supply ≤ quickest gate-bot run, and G(b) ≥ 10 run-scope goals met)
Measured supply (tally at run end; base: HEAD bot, seeds 1337+7, 24 runs; proto v4 seeds 7 + 99 and v5 seed 1337, fresh, 36 runs; v4–v6 are identical before Size IV):

| goal | metric · filter | today target | base med / max / quickest-clear | proto med / max / quickest | **new target** |
|---|---|---|---|---|---|
| CROWD CONTROL | kills | 1 000 | 1300 / 1622 / 1191 | 3068 / 3892 / 2417 | **2 200** (supply-capped: ≤ quickest run's 2417 kills) |
| LIVE COVERAGE | ults | 10 | 16 / 18 / 14 | 30 / 33 / 27 | **18** |
| URBAN RENEWAL | blocks | 130 | 73 / 142 / 79 | 127 / 170 / 114 | **155** (best-run anchored, max ×1.20) |
| SIGNAL BOOST | powerups | 4 | 8 / 10 / 8 | 19 / 27 / 20 | **9** |
| RUNNING ERRANDS | objectives | 14 | 9 / 15 / 7 | 20 / 27 / 20 | **25** (G(a) must confirm objectives *placed* ≥ 25 in the quickest run) |
| RATE HIKE | overloadSites · grideast | 8 | 6.5 / 8 / 8 | 16 / 18 / 15 | **16** |
| CURB APPEAL | props · grideast | 6 500 | 4873 / 6871 / 4732 | 7487 / 7733 / 7569 | **7 300** (the city is finite: max ×1.13) |
| SHIPPING DELAYS | boats · lockwater | 520 | 357 / 492 / 416 | 507 / 551 / 533 | **580** |
| EARLY CLOSING | fastClearS · lockwater | 600 (10:00) | clears 473–623 (4/6 under 600) | bot 1117–1277 (8/11 under 1200); P-human 1090–… (10/28 under 1200) | **1 200 (20:00)**, desc "under 20:00" |
| SPEED BUMP | crushed · molo | 300 | max 48 | max 203 | unchanged (still above the best run) |
| GREEN THUMB | healed · briarwick | 2 400 | max 812 | max 906 | unchanged |
| best-instance goals | vacuumBest 750, hookKillsBest 45/40, wiresBest 6, cascadeBest 15 | — | — | single-moment, not run length | unchanged |
| FULL PRESSURE | fullVents · hearthback | 3 | bot 0 | bot 0 | unchanged (the bot never vents 95 %; no data either way) |
| gate timed goals | TIPPED OFF 20, HANG UP 40, OVER THE LIMIT 135 | — | fights unchanged | gateTotalFightS med 101 → 109 | unchanged |
| KEEP GOING 300 s, bossesInRun 2, tier4CollapseFrac 0.9 | — | — | — | structural | unchanged |

### 3.10 New bands for every pacing gate (derived from the targets; today's tolerance shape kept)
Rule: the spawn bands keep today's floor/ceiling ratios to the median (G1 0.58/1.44, G2 0.70/1.32, G3 0.70/1.17, city
0.93/1.19), applied to the v6 medians (199 / 468 / 779 / 1064). Breach bands = spawn band + today's offsets
(+20/+60, +40/+60, +30/+50). Fights are not stretched, so their bands do not move.

| check | today | **new** | prototype measured (bot, 48 runs: v6 seed 1337 × 2 metas + seeds 7, 99 fresh) |
|---|---|---|---|
| G1 spawn | 60–150 | **115–290** | 144–262 |
| Size II (G1 kill) | 80–210 | **135–350** | 178–303 |
| G2 spawn | 170–320 | **330–620** | 393–538 |
| Size III (G2 kill) | 210–380 | **370–680** | 423–586 |
| G3 spawn | 270–450 | **545–915** | 662–895 |
| Size IV (G3 kill) | 300–500 | **575–965** | 697–955 (tight: 10 s at the ceiling) |
| city boss spawn | 440–560, floor = mainEarliestS | **995–1265**, floor = `mainEarliestS` with a 1e-6 s float slack | 995–1185 |
| clears in window | 480–720 (8–12 min) | **1020–1440 (17–24 min)**, ≥ 8/12, < 1020 = too fast | 1076–1344 |
| early draft cadence | first 180 s, ~10–25, hard 8–30 | **first 360 s** (or Size III), **~16–40, hard 13–48** | medians 20.5–31.0 s |
| caps fired | violation | unchanged | 0 of 48 |
| gate fight 15–90 s, median 25–55 | — | unchanged | medians 32/36/35 |
| city fight median 60–150 | — | unchanged | 94–124 |
| levels in the city fight max 6 / median ≤ 4 | — | unchanged | median 0–1 |
| deaths ≥ 1 per meta (walkover guard) | — | **unchanged (not a pacing band)** | fresh 1, full 0 — open, §5 |
| probe_balance B1–B11 (report only) | — | unchanged; run cap → 25 min + 20 s | §4.3 |
| probe_map K: OVERLOAD SITE / power-ups per run (median per city) | 5–12 / 4–12 | **10–25 / 8–25** (× 2.1) | 14–17 / 18–23 |

The 1e-6 slack is a measured harness defect, not a widening. The city boss spawns on the first tick with
`w.t ≥ dueT − 1e-9`, and the accumulated `w.t` can read 994.9999999 against a floor of 995. GATE 2 v4 failed three
runs at "995 s, outside 995–1260 s" for exactly that.

---

## 4. Prototype evidence (scratch copy of HEAD with §3 applied: `scratchpad/p20proto/games/blocktooth`)

### 4.1 Milestone table, 4 titans × 3 cities × 2 metas (bot, seed 1337, v6). Times in s
| titan | city | meta | LV 7 | G1 spawn→kill | LV 16 | G2 kill | LV 27 | G3 kill | LV 35 | city spawn | clear | final LV | RAMRODs at |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| molo | grideast | fresh | 204 | 205→242 | 473 | 518 | 764 | 800 | 1043 | 1045 | 1161 | 35 | 830 |
| molo | whitestacks | fresh | 203 | 205→259 | 518 | 580 | 893 | 955 | 1183 | 1185 | 1344 | 36 | 986 |
| molo | lockwater | fresh | 214 | 216→261 | 460 | 516 | 727 | 776 | 989 | 995 | 1159 | 37 | 806 |
| voltkite | grideast | fresh | 241 | 243→266 | 481 | 514 | 742 | 773 | 1006 | 1008 | 1103 | 35 | 803, 878 |
| voltkite | whitestacks | fresh | 161 | 163→190 | 392 | 423 | 678 | 714 | 982 | 995 | 1094 | 36 | 744, 819, 894 |
| voltkite | lockwater | fresh | 218 | 220→245 | 439 | 477 | 688 | 725 | 993 | 995 | 1133 | 36 | 755, 830, 905 |
| hearthback | grideast | fresh | 205 | 206→235 | 522 | 555 | 878 | 925 | 1160 | 1161 | 1284 | 36 | 955, 1030, 1105 |
| hearthback | whitestacks | fresh | 193 | 194→229 | 487 | 538 | 798 | 867 | 1040 | 1042 | dead @1190 | 36 | 897, 982 |
| hearthback | lockwater | fresh | 204 | 206→240 | 505 | 558 | 774 | 836 | 1023 | 1025 | 1194 | 37 | 866 |
| briarwick | grideast | fresh | 180 | 182→212 | 425 | 452 | 669 | 706 | 1033 | 1035 | 1154 | 36 | 736, 811, 886 |
| briarwick | whitestacks | fresh | 170 | 172→204 | 452 | 489 | 751 | 797 | 1011 | 1013 | 1137 | 35 | 827, 902 |
| briarwick | lockwater | fresh | 160 | 161→194 | 439 | 469 | 708 | 748 | 1102 | 1103 | 1254 | 36 | 778, 853, 935 |
| molo | grideast | full | 211 | 213→270 | 486 | 546 | 769 | 805 | 992 | 995 | 1136 | 36 | 835, 910 |
| molo | whitestacks | full | 211 | 212→252 | 493 | 534 | 837 | 884 | 1103 | 1105 | 1247 | 36 | 915, 1030 |
| molo | lockwater | full | 224 | 225→259 | 498 | 557 | 825 | 874 | 1126 | 1127 | 1262 | 36 | 904, 979 |
| voltkite | grideast | full | 176 | 178→205 | 441 | 485 | 781 | 825 | 1072 | 1074 | 1155 | 35 | 855, 930 |
| voltkite | whitestacks | full | 192 | 193→221 | 458 | 487 | 817 | 847 | 1105 | 1106 | 1189 | 35 | 877, 952 |
| voltkite | lockwater | full | 194 | 196→222 | 448 | 488 | 791 | 818 | 1104 | 1106 | 1194 | 35 | 848, 923, 998 |
| hearthback | grideast | full | 200 | 202→242 | 536 | 581 | 869 | 896 | 1141 | 1143 | 1202 | 35 | 926, 1001 |
| hearthback | whitestacks | full | 167 | 168→200 | 480 | 514 | 837 | 861 | 1090 | 1091 | 1153 | 36 | 891, 967 |
| hearthback | lockwater | full | 206 | 207→241 | 512 | 541 | 820 | 851 | 1117 | 1118 | 1229 | 35 | 881, 956 |
| briarwick | grideast | full | 145 | 146→178 | 438 | 470 | 792 | 823 | 1098 | 1100 | 1161 | 35 | 853, 928 |
| briarwick | whitestacks | full | 155 | 157→190 | 422 | 459 | 677 | 708 | 1027 | 1029 | 1115 | 35 | 738, 813, 888 |
| briarwick | lockwater | full | 152 | 153→182 | 432 | 458 | 724 | 754 | 1053 | 1055 | 1145 | 35 | 785, 860 |

Aggregate (v6, 24 runs): LV 7 145–241 (197) · LV 16 392–536 (467) · LV 27 669–893 (777) · LV 35 982–1183 (1063) ·
city spawn 995–1185 (1064) · clear 1094–1344 (1161) · 23/24 clears, 1 death · caps fired 0 · drafts 40–44 (41).
Seeds 7 and 99 (v4 curve, fresh, 24 runs): LV 7 (187) · LV 16 (454) · LV 27 (776) · LV 35 (1029) · city (1031) ·
clear 1076–1295 (1171) · 23/24, 1 death. That death is VOLT-KITE/LOCKWATER seed 7 at **131 s, LV 4, Size I**; the
same seed cleared on HEAD. Size I now lasts about 3 minutes; see risks.

### 4.2 GATE 2 on the prototype with the new bands
```
--- probe_sim --meta fresh --det 2 (proto, final §3 values: caps 305/635/930/1250, §3.10 bands)
titan      biome         II  III   IV    V  LVboss bossT drafts result   endT floors bldgs props kills crush dmgTaken peakE  ms avg/p99
---------------------------------------------------------------------------------------------------------------------------------------
molo       grideast     242  518  800 1161      35 1045     41 clear   1161   3565   827  7538  3043    59      318    99  0.99/5.15
molo       whitestacks  259  580  955 1344      35 1185     41 clear   1344   2199   463  4354  3280   203       81    76  0.42/1.94
molo       lockwater    261  516  776 1159      35  995     41 clear   1159   2523   489  3828  3164    69      537   120  0.50/2.37
voltkite   grideast     266  514  773 1103      35 1008     40 clear   1103   3636   794  7293  3025   176      312    71  0.82/2.82
voltkite   whitestacks  190  423  714 1094      35  995     42 clear   1094   2878   588  5194  2379   106       15    59  0.30/1.11
voltkite   lockwater    245  477  725 1133      35  995     43 clear   1133   3240   691  5095  3036   112       11    57  0.36/1.50
hearthback grideast     235  555  925 1284      35 1161     41 clear   1284   2886   572  5696  3656    21      677   194  0.86/2.23
hearthback whitestacks  229  538  867    —      35 1042     43 dead    1190   2423   502  4544  2824    38     4063   110  0.45/1.55
hearthback lockwater    240  558  836 1194      35 1025     42 clear   1194   2905   597  4459  3317    66     1055   190  0.50/1.87
briarwick  grideast     212  452  706 1154      35 1035     43 clear   1154   3677   822  7398  3141    23      341    72  0.73/2.54
briarwick  whitestacks  204  489  797 1137      35 1013     41 clear   1137   2963   598  5168  2629    29      716    82  0.35/1.16
briarwick  lockwater    194  469  748 1254      35 1103     44 clear   1254   3452   706  5075  3892    27      671   119  0.34/1.16
determinism:
  molo/grideast: DETERMINISTIC over 35142 ticks (19 checkpoints, final 1d3d0a70)
  briarwick/lockwater: DETERMINISTIC over 37935 ticks (21 checkpoints, final fbb029be)
clears 11/12 (in 17–24 min: 11) · deaths 1 · timeouts 0
v2 (§0.6): XP share via UPROAR bank 6.5 % · via OVERLOAD SITE 6.5 % · DEMOLITION kills 167 · deaths 1 (need ≥ 1 over the 12-run matrix) · --meta fresh
GATE2_V3 medians: fights G1 32.4 (12) s · G2 36.3 (12) s · G3 41.8 (12) s · city fight 124.2 (11) s · levels in the city fight 1.0 (11) · caps fired 0
wall 299.9 s
GATE 2: PASS
--- probe_sim --meta full --det 2 (proto, final §3 values: caps 305/635/930/1250, §3.10 bands)
titan      biome         II  III   IV    V  LVboss bossT drafts result   endT floors bldgs props kills crush dmgTaken peakE  ms avg/p99
---------------------------------------------------------------------------------------------------------------------------------------
molo       grideast     270  546  805 1136      35  995     42 clear   1136   2817   535  5140  2829    93      654    62  1.06/5.43
molo       whitestacks  252  534  884 1247      35 1105     42 clear   1247   2809   564  4869  2900    71      751    76  0.42/1.95
molo       lockwater    259  557  874 1262      35 1127     42 clear   1262   2985   609  4535  3655    46      199   133  0.52/2.49
voltkite   grideast     205  485  825 1155      35 1074     40 clear   1155   3387   762  7161  3172   104        9    54  0.75/2.80
voltkite   whitestacks  221  487  847 1189      35 1106     40 clear   1189   2947   594  5197  2936   121       43    58  0.34/1.34
voltkite   lockwater    222  488  818 1194      35 1106     40 clear   1194   3212   696  5109  3587    74      890    66  0.34/1.45
hearthback grideast     242  581  896 1202      35 1143     40 clear   1202   3081   648  5978  3504    35      535   141  0.89/2.32
hearthback whitestacks  200  514  861 1153      35 1091     41 clear   1153   2641   530  4778  2859    18      775    98  0.37/1.14
hearthback lockwater    241  541  851 1229      35 1118     41 clear   1229   3314   689  5023  3513    15     1410   103  0.42/1.56
briarwick  grideast     178  470  823 1161      35 1100     41 clear   1161   3850   845  7536  3454    10      450    79  0.77/2.47
briarwick  whitestacks  190  459  708 1115      35 1029     42 clear   1115   2918   594  5168  2636    15      265    51  0.29/1.10
briarwick  lockwater    182  458  754 1145      35 1055     41 clear   1145   3388   694  5013  3602    10     1291    91  0.33/1.05
determinism:
  molo/grideast: DETERMINISTIC over 34376 ticks (19 checkpoints, final f25f9b4d)
  briarwick/lockwater: DETERMINISTIC over 34643 ticks (19 checkpoints, final 0c2163c7)
clears 12/12 (in 17–24 min: 12) · deaths 0 · timeouts 0
v2 (§0.6): XP share via UPROAR bank 5.3 % · via OVERLOAD SITE 7.4 % · DEMOLITION kills 281 · deaths 0 (need ≥ 1 over the 12-run matrix) · --meta full
GATE2_V3 medians: fights G1 32.8 (12) s · G2 37.1 (12) s · G3 28.9 (12) s · city fight 87.9 (12) s · levels in the city fight 0.0 (12) · caps fired 0
wall 296.7 s
GATE 2: FAIL — 1 violation(s):
  X difficulty: the bot died in 0 of 12 runs (v2 §0.6: deaths ≥ 1 — the gate wants some deaths, not a walkover)
```
Fresh meets every pacing band. Full fails only the walkover guard (§5 item 1). Both metas are deterministic (two
configs re-run, identical hashes). These runs use the final §3.5/§3.10 values. Earlier runs on draft bands (v4, v5,
v6) gave the same verdicts. v4 also failed 3 runs at "995 s, outside 995–1260 s", which is the float-floor defect that
the proto probe now tolerates (§3.10).

### 4.3 P-human (player-like policy, 96 runs, `probe_balance --sets P-human`, run cap 25 min)
| set (96 runs: 4 titans × 3 cities × seeds 1–8) | clears | deaths (pre-city / city fight) | LV 7 | LV 16 | LV 27 | LV 35 | city spawn | clear (median) |
|---|---|---|---|---|---|---|---|---|
| today (working tree, 12 min cap) | 84 | 12 (2 / 10, excl. BRIARWICK 1 / 6) | 102 | 246 | 406 | 507 | 509 | 631 |
| proto v4 | 75 | 21 (excl. BRIARWICK 1 / 13) | 190 | 477 | 848 | 1120 | 1121 | 1229 |
| proto v5 (+ CITY_PACE, due-time guard) | 77 | 19 (excl. BRIARWICK 1 / 12) | 190 | 477 | 848 | 1120 | 1121 | 1228 |
| proto v6 (+ no repeat RAMROD at LV ≥ 33) | 76 | 20 (excl. BRIARWICK 1 / 12) | 190 | 477 | 848 | 1117 | 1118 | 1229 |

probe_balance band lines (report only), today → v6:
* B1 clears: MOLO 19 → 18, VOLT-KITE 24 → 21, BRIARWICK 19 → 17 (not comparable, see §2.1), HEARTHBACK 22 → 20.
* B3 pre-boss deaths: BRIARWICK 1 → 4 (FAIL); the others 0–1. **0 at Size I in every set.**
* B4 kill rates: IRON GULLY 5/7–5/8 for MOLO and BRIARWICK (FAIL); everything else passes.
* B5 city median: 76–127 s per titan (today 86–134).
* B7 gate fights: medians 28–53 s, every fight inside 15–90 s.
* B8 HP lost per minute: Size I 15–19 % (today 12–24 %); Size IV 22–41 % (today 23–55 %).
* B11: 76/96 against the 80–92 band (today 84).

Where the extra deaths are (v6, excluding BRIARWICK, 72 runs): 12 in the city fight, against 6 today. They are spread
over all three bosses (PARKADE-6 4, IRON GULLY 4, CAISSON-4 4), at 23–134 s into the fight. Per-second danger did not
rise:
* Size IV HP lost per minute is lower (B8);
* median boss damage taken in the fight is 513, against 611 today;
* enemies alive at the city boss's spawn (bot, 12 runs each) are about the same: median heavies 4–6 against 4.

I have not isolated the cause. §4.4 checks whether the drop is real.

### 4.4 Confirmation block (Q-human, seeds 9–16) on HEAD and on proto v6
`probe_balance --sets Q-human` (seeds 9–16, 96 runs each). The HEAD copy (`p20base`, HEAD's BRIARWICK) is
apples-to-apples with proto v6:

| Q-human | MOLO | VOLT-KITE | BRIARWICK | HEARTHBACK | all | deaths (pre-city / city) | city spawn (median) | clear (median) |
|---|---|---|---|---|---|---|---|---|
| HEAD | 17/24 | 21/24 | 20/24 | 22/24 | **80/96** | 16 (3 / 13) | 513 | 640 |
| proto v6 | 17/24 | 20/24 | 20/24 | 20/24 | **77/96** | 19 (5 / 14) | 1121 | 1226 |

B3 (deaths before the city boss): proto VOLT-KITE 3/24 (**FAIL**), the others ≤ 1; HEAD ≤ 1 for every titan. 0 at Size I in
both blocks.

**Reading.** On seeds 9–16 the 20-minute run costs 3 clears, inside the per-titan noise rule of ±2. On seeds 1–8 it
cost 8 (84 → 76; that base ran the working tree). Pooled over both blocks it is 164/192 → 153/192, a mild regression
of about 6 points: real-looking but not large. Both proto blocks sit under the B11 floor of 80; HEAD's Q block sits
on it. The longer run is not "brutal" by these numbers. It is slightly harder for the player-like policy and slightly
easier for the gate bot (§5 item 1).


### 4.5 Other probes run on the prototype
* `probe_gatekeepers` (only `maxT` raised to 25 min): **277 checks · 14 failed · 1041 s wall.** All 14 are pacing or
  float items this plan already lists. No gameplay check failed.
  * case 1, six runs: "city boss spawned @995.0 s outside 995–1265 s" (float floor, §5 item 5).
  * case 14, six runs: "first RAMROD @829.70 s, first eligible tick @829.67 s" (float, one tick).
  * case 8, ×12: "no city lock by 760 s" (a literal horizon at line 1225/1251, old `capS[4]` 540 + 220 → new
    `GATES.capS[4] + 220`).
* `probe_map` (K's 900 s cap raised to 1500): **88 passed · 6 failed.** The six are the K count bands. Measured
  medians per city: OVERLOAD SITE 16 / 17 / 14 against band 5–12; power-ups 19 / 23 / 18 against band 4–12. The new
  bands are in §3.10. ANNEX placed 3 = breaches reached, as asserted.
* `probe_endless` (only the 600 s "field the city boss" cap raised to 1300): **209 checks · 0 failed · PASS**
  (163 s wall). KEEP GOING runs 4.5–11.3 min after clears at 1009–1154 s; rematch HP is exact.
* **Not run on the prototype:** probe_meta (its H perk matrix is 28 runs at the new length), probe_ult, probe_ai,
  probe_evolutions, probe_upgrades, probe_combat, probe_city, probe_boss3, and every browser harness (this lane is
  no-browser by task). The HARN lane runs them after its edits.
---

## 5. Risks and open items (stated plainly)
1. **Walkover guard (bot deaths ≥ 1 per meta).** The bot dies less in the 20-minute run: 1 of 48 v4 runs (seed 1337 fresh+full 0/24, seeds
   7/99 fresh 1/24) and 1/24 in v5 and v6, against 2/24 at seed 1337 and 1/12 at seed 7 on HEAD. Two things likely add power without adding danger
   at the same level: more chests (RAMRODs 2–3 instead of 1) and twice the power-ups, UPROARs and RELIEF heals per
   level. This is inferred, not isolated. Full meta failed the guard in v4 and v5. Per the GATE 2 tuning order, the
   first knob is the gatekeeper damage base `GATES.dmgBaseMul` (× 1.15 per step) or `BOSS_HP_SCALE[3]`. Both hit the
   player-like policy too, and it already dies more. So the SIM lane should take one step and measure **both** GATE 2
   and P-human.
2. **Player-like clears are slightly lower.** P-human 84 → 75–77 (seeds 1–8); Q-human 80 → 77 (seeds 9–16, HEAD vs
   proto). B11 wants 80–92. The extra deaths are in the city fight, spread over all three bosses. Per-second danger
   did not rise (B8, boss damage taken, heavies at spawn), so the cause is not isolated. `CITY_PACE` and the RAMROD
   hold moved the pooled P-human result by ±1 only. If the SIM lane takes a difficulty step for item 1, it must not
   make this worse. I did not measure a knob for that. The BAL sweep notes in config.ts (the `ENEMY_DMG_RANK_MUL`
   comment) found that only Size IV–V hostile damage (2.3 / 2.4) moved bot deaths; `BOSS_SPAWN_MUL`, aim lead and RAMROD
   cadence did not. Whatever step is taken must be measured on P-human + Q-human as well as GATE 2.
3. **The Size IV ceiling of the G3 breach band** (965) is 10 s above the slowest measured kill (955). Today's band had
   21 s.
4. **A Size I death** (bot, 131 s) appeared once in 48 runs. B3 (P-human 0 at Size I) still held: 0 in 192 (P + Q). One Q-human HEARTHBACK death came at LV 16 (pre-city).
5. **Float drift in world time, exposed by the longer run** (a generator-level defect, measured).
   * `w.t += w.dt` accumulates: tick 13 200 reads 440.000000000134, tick 29 850 reads 994.99999999975, tick 24 890
     reads 829.66666666657 (node check).
   * `probe_gatekeepers` on the proto failed two checks only because of it:
     * case 1 "city boss spawned @995.0 s outside 995–1265 s" (six runs);
     * case 14 "first RAMROD @829.70 s, first eligible tick @829.67 s" (one tick late, six runs).
   * The gates already compare `w.t >= dueT − 1e-9`; the director's elite checks compare strictly.
   * Fix in SIM: `w.t >= D.eliteT − 1e-9` (and the repeat test) in director.ts, matching gates.ts.
   * Fix in HARN: a 1e-6 s floor tolerance in probe_sim and probe_gatekeepers case 1.
   * The alternative is `w.t = w.tick · SIM_DT` in world.ts:125 (exact time). It changes every determinism hash, so it
     is the SIM lane's call.
6. **Wall time.** probe_sim takes ~325–340 s per meta (`--det 0` 323–334 s, `--det 2` 338 s; HEAD `--det 0` 284 s). probe_balance takes about 2× today's.
7. **Old profiles** hold 9–10 minute fastClearS bests, so EARLY CLOSING stays met for them. That is fine, but the
   goals screen will show a best faster than any new run can be.

---

## 6. Files and spec sections to change: three disjoint lanes
The parallel workflow's files are **not touched by any lane**: kits/voltkite.ts, kits/briarwick.ts, titans/models.ts,
anim.ts, titanview.ts, portraits.ts, data/titans.ts, _harness/probe_titan.ts, _harness/bot.ts. Neither probe_titan
nor bot.ts has a time-keyed constant (checked: their only number literals are reaction and AVOID timings and
LV-relative checks).

### SIM lane (src)
| file | change |
|---|---|
| src/core/config.ts | `PACE_STRETCH` 2.1; `XP_STRETCH` + `xpStretch()` and the new `xpToNext`; `RANK_SCHEDULE_S` [0,190,480,780,1080]; `CATCHUP_PER_MIN` 0.95; `AHEAD_FROM_RANK` 1; `AHEAD_GRACE_S` [0,40,75,95,85]; new `CITY_PACE` 0.93; `ENEMY_HP_PER_MIN` 0.086; `ELITE_AT_S` 820; `BOSS_AT_S` 1250; `GATES.capS` [0,305,635,930,1250]; `GATES.mainEarliestS` 995; `GATE2_V3` spawnBand/breachBand/mainSpawn per §3.10, plus **new shared fields** `clearWindowS: [1020,1440]`, `draftEarlyS: 360`, `draftGapS: [16,40]`, `draftGapHardS: [13,48]`, `probeMinutes: 25`, so every probe reads one source; the header ECONOMY/THREAT/GATES table (lines 5–62) rewritten with the new numbers |
| src/ai/director.ts | budget `min(w.t / PACE_STRETCH, 600)`; RAMROD repeat guard: `cityDue` (gates.dueT while slot 4 pending) and `ELITE_CITY_LEVELS` 2; header comment lines 4–21 |
| src/ai/director.ts (float) | elite schedule tests `w.t >= D.eliteT − 1e-9` and the repeat test with the same epsilon (gates.ts convention). Without it probe_gatekeepers case 14 fails one tick late at t ≈ 800 s (§5 item 5) |
| src/titans/titansim.ts | `paceMul`: `return CITY_PACE` for the climax (line 518) and its import. Not one of the forbidden files, but outside the task's SIM list, so it is named here explicitly |
| src/meta/gates.ts | header comment only (capS and mainEarliest come from config) |
| src/meta/endless.ts, meta/objectives.ts, meta/powerups.ts, data/enemies.ts, data/biomes.ts | **no change** (cadences absolute, §3.1/§3.7); data/enemies.ts header comment "× (1 + ENEMY_HP_PER_MIN · minutes)" stays true |
| tuning (if §5 items need it) | `GATES.dmgBaseMul` / `BOSS_HP_SCALE[3]`, one step, measured on GATE 2 + P-human |

### HARN lane (every _harness file except probe_titan.ts and bot.ts)
| file | change |
|---|---|
| probe_sim.ts | read `GATE2_V3.clearWindowS / draftEarlyS / draftGapS / draftGapHardS / probeMinutes`; city floor test `r.bossT < mlo − 1e-6`; header text (bands, "8–12 min", "~10–25 s") |
| probe_meta.ts | `RANK_BANDS` V band from `GATE2_V3.clearWindowS`; EARLY CLOSING assert → `target === 1200 && /20:00/`; `gateRun` minutes → `probeMinutes`; any goal-target asserts that pin today's numbers |
| probe_gatekeepers.ts | `maxT` 13·60 → `probeMinutes·60` (line 258); case 1 city-spawn band test with the 1e-6 s floor slack (measured FAIL without it, §5 item 5); case 8's starved-run horizon `w.t < 760` (lines 1225, 1251) → `GATES.capS[4] + 220` (measured FAIL ×12 without it); case 10 reads config; header |
| probe_endless.ts | "field the city boss" cap 600 s → `GATES.capS[4] + 60` |
| probe_evolutions.ts | `13 * 60 * SIM_HZ` → `probeMinutes` |
| probe_balance.ts | `MAX_T` → `probeMinutes·60·30 + 600`; header "720 s + 20 s cap"; band text unchanged |
| probe_ai.ts | legacy schedule → `RANK_SCHEDULE_S`, `END = BOSS_AT_S`, `expElite = min(ELITE_AT_S, …)`, `expBoss = min(BOSS_AT_S, …)` |
| probe_ult.ts | foe-HP clock `tMin` 150 / 540 → `150·PACE_STRETCH` / `540·PACE_STRETCH` (same foe HP as today's probe) |
| probe_econ.ts | default `--minutes` 10 → 20 |
| probe_map.ts | K full-run cap `w.t < 900` (line 530) → `probeMinutes·60`; K bands OVERLOAD SITE median 5–12 → **10–25**, power-ups 4–12 → **8–25** (old band × 2.1; proto measured 14–17 and 18–23; with the old bands it FAILs 6 checks, 88 pass) |
| probe_upgrades.ts, probe_combat.ts, probe_city.ts, probe_boss3.ts, probe_icons.ts, bot_*.ts | no literal time band found (`grep` of 3–4 digit times returned only fixture values); re-run only |
| playtest.py / playtest_v2.py / playtest_gate.py / shots.py / perfcheck.py / bootcheck.py / common.py | no pacing literal (they use wall-clock timeouts and `?dev=1` level cheats); playtest's "levelled up in 120 s" still holds (LV 2 at ~14 s); re-run only |

### UX lane (data/goals.ts, meta/goals.ts, meta/tally.ts, strings*, ui/*, README, _spec/*)
| file | change |
|---|---|
| src/data/goals.ts | §3.9 targets and descs (CROWD CONTROL 2 200, LIVE COVERAGE 18, URBAN RENEWAL 155, SIGNAL BOOST 9, RUNNING ERRANDS 25, RATE HIKE 16, CURB APPEAL 7 300, SHIPPING DELAYS 580, EARLY CLOSING 1 200 "under 20:00"); header comment (F4 numbers, "EARLY CLOSING moves 10:00 → 20:00") |
| src/meta/goals.ts, src/meta/tally.ts | no logic change expected (metrics are counts and times); comments only if they cite 600 s |
| src/data/strings*.ts, src/ui/hud.ts | the `SIZE LOCKED — <BOSS> EN ROUTE · m:ss` countdown now reads up to 16:35 (fmtTime handles it); hud.ts:94 comment's example `· 7:20` → `· 16:35`; check that the run timer and countdown fit at 1280×720 with 2-digit minutes (shots) |
| README.md | lines 103 ("never arrives before 7:20 (440 s)" → 16:35 (995 s)), 118 (caps 165/320/430/540 → 305/635/930/1250), 537 (city spawn 440–560 → 995–1265), the run length wherever "10 minutes" appears |
| _spec/GATEKEEPERS.md | §2.7 caps and the worst-case chain (§3.5 above); §2.8 RAMROD (repeat now live, the two guards); §4.1 mainEarliestS 995; §4.2/§5.2 `CITY_PACE`, `AHEAD_FROM_RANK` 1, new schedule and graces; §5.3 band table (§3.10 above); §6.5 EARLY CLOSING 20:00; §9 owner decisions 3, 9, 10 re-worded and a new decision 11 (§7) |
| _spec/FEATURES_V2.md | §0.6 item 6 (GATE 2 bands, "8–12 min", "early draft gap 8–30 s") → the new window and cadence; line 1095 EARLY CLOSING row |
| _spec/CONTRACT.md | §15 gate 2 text (lines 720–721: "8–12 min", "~10–25 s"); §5 enemy HP "× (1 + 0.18·minutes)" (line 556) → 0.086; line 134–136 rubber-band text |

---

## 7. Owner-decision list (GATEKEEPERS §9) after this change
* 3 (time caps): 165 / 320 / 430 / 540 s → **305 / 635 / 930 / 1250 s**, with a level top-up on a capped kill.
* 9 (earliest city boss): 7:20 (440 s) → **16:35 (995 s)**.
* 10 (climax governor): ×0.35 → **×0.93 on the 20-minute curve**. It keeps the same 1–4 draft screens in the city
  fight.
* **11 (new): the 20-minute run.**
  * City boss at about 17:30, clear at about 19:30 (bot), 20:30 (player-like).
  * LV 7 at about 3:15. Early levels stay at today's pace. From Size II, every level costs ×1.85–2.65 of today's XP.
  * Time-keyed pressure is stretched by `PACE_STRETCH` 2.1.
  * Objectives, power-ups and UPROAR keep their per-minute cadence.
  * RAMROD's 3-per-Size-IV rule is now live, with no repeat within 2 levels of the city lock.
* Owner options, not built:
  * (a) a mid-Size II/III elite beat to fill the 4-minute lulls; this changes decision 4;
  * (b) freeze `xpStretch` past LV 35 so KEEP GOING levels come at today's rate;
  * (c) LV 7 at a full 3:30 (Size I early 1.6), at the cost of ~1 draft per minute in minutes 1–3.

---

## 8. Commands and logs
* Harness (scratch): `scratchpad/tl.ts` (copied to `<tree>/games/blocktooth/_harness/tl.ts`), `agg.mjs`, `aggph.mjs`,
  `deaths.mjs`, `tally.mjs`, `tally2.mjs`, `xpt.mjs`.
* Base: `p20base` (git archive of HEAD) → `out/` (24 runs), `outT/` (tally, seeds 1337+7). Working tree:
  `_harness/scratch/p20/PACING/base_{fresh,full}.log` (probe_sim) and `base_ph_*.json|log` (P-human).
* Proto: `p20proto` → `out1`…`out6` (bot matrices per version), `out4s` (seeds 7/99), `out4|5|6/ps_*.log` (GATE 2),
  `out4|5|6/ph_*.json|log` (P-human), `out7/ps_*.log` (GATE 2 on the final values), `out7/pgk.log` (probe_gatekeepers),
  `out7/pend.log` (probe_endless), `out6/pmap.log` (probe_map), `outQ/qh_*` (Q-human, also in `p20base/.../outQ`),
  `outC/` (enemies alive at the city spawn, both trees).
* Copies for the lanes, in `_harness/scratch/p20/PACING/`: `p20_proto_src.diff` (the SIM changes as prototyped, with the
  final §3.5/§3.10 caps and bands; it does not yet have the director float epsilon from §5 item 5), `p20_proto_harness.diff`, `tl.ts`,
  `agg.mjs`, `aggph.mjs`.
* Scratchpad = `C:/Users/TestRun/AppData/Local/Temp/claude/C--Users-TestRun-Claude-Claw/90494ede-f2e5-4eca-90f6-c7876a4b3b71/scratchpad`.
* `node _harness/tl.ts --titan molo,voltkite --minutes 25 --meta fresh --json out/tl_fresh_molo.json` (4 parallel
  procs per matrix); `node _harness/probe_sim.ts --meta fresh|full --det 2`;
  `node _harness/probe_balance.ts --sets P-human --titans <t> --json …` (one proc per titan).
