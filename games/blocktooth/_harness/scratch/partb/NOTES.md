# Part B shared notes (cross-lane agreements). Append your section; never rewrite another lane's.

## B-TITAN <-> B-VS <-> B-WORLD: the titan-vs-titan (PvP) hook   [written by B-TITAN, 2026-10-05]

Principle: the KITS decide WHAT hit WHOM (shape tests, which kit % applies, aim preference); B-VS decides HOW MUCH it
hurts (the vs_design 6.1 formula, phase gate, spawn protection, CC accounting, KO credit). One call site, one file
on my side: `src/titans/rivals.ts`. If B-VS changes a signature below, tell me in this file and I change ONLY rivals.ts.

### What B-VS exports (src/vs/pvp.ts), what B-TITAN calls
```ts
export interface PvpHit {
  kind: DamageKind;        // 'bite' | 'stomp' | 'vent' | 'arc' | 'wire' | 'vine' | 'seed' | 'smash' | 'generic' ...
  tag: string;             // 'molo.auto' | 'molo.dash' | 'volt.auto' | 'volt.wire' | 'volt.det' | 'hearth.auto' | 'hearth.vent' |
                           // 'hearth.dash' | 'briar.auto' | 'briar.pod' | 'briar.ring' | 'briar.chain' | 'uproar' | 'stomp' (body)
  x: number; z: number;    // impact point (fx; knockback is away from it)
  knock: number;           // knockback impulse m/s (0 = none). OPEN HOUSE hits still shove: B-VS applies it via knockTitan.
  dot: boolean;            // true = a per-tick slice of a rate (wire shock): `pct` is already x dt; grants no i-frames
}
/** `from` attacks `to` (slots, from !== to). pct = fraction of the VICTIM's maxHp BEFORE power / sizeEdge / phase
 *  (a number from VS.kitPct). Returns HP actually lost (0 in OPEN HOUSE, spawn protection, CLEARED-irrelevant). Must
 *  work whatever is bound (it should withPlayer(to) around hurtTitan). Pushes rivalHit {from,to,pct,...} (p = from). */
export function pvpHit(w: World, from: number, to: number, pct: number, hit: PvpHit): number;
/** CC accounting (vs_design 6.2 rule 7): returns the SECONDS granted (0 = victim is CLEARED / over its 1.0 s cap).
 *  I apply the effect for the granted seconds. kind: 'slow' | 'root' | 'pull'. A continuous pull calls it each tick
 *  with seconds = dt; a one-shot tangle/slow calls once with the full length. */
export function pvpCc(w: World, from: number, to: number, kind: 'slow' | 'root' | 'pull', seconds: number): number;
```
Both are called with ALL seats possibly unbound-or-bound; neither may assume `w.cur`.

### What B-TITAN exports for B-VS (src/titans/titansim.ts + src/titans/bodies.ts)
```ts
knockTitan(w, slot, dirX, dirZ, distM)           // decaying shove, TOTAL distM metres (kit.sim_kbx/kbz), resolved against the city by stepTitan
slowTitan(w, slot, speedMul, seconds)            // T.slowT/slowMul (keeps the stronger live slow)
rootTitan(w, slot, seconds)                      // no own movement for `seconds` (kit.sim_rootT); dash/knock still move it
pullTitan(w, slot, x, z, dist)                   // displace the titan up to `dist` m toward (x,z) (MOLO vacuum); stops at contact
loseLevels(w, slot, levels): number              // KO (-2 LV): level -= levels floored at RANK_LEVELS[rank], xp -> 0; returns XP lost
                                                 // (growth from re-levelling to an already-reached level owes NO new draft)
resolveTitanBodies(w)                            // B-VS CALLS THIS from vsAfterTitans: push-apart by height^2 + STOMPED (6 %, 1.5 H knock,
                                                 // 1.5 s per pair); every hit goes through pvpHit (so OPEN HOUSE = knock only)
```
Also in rivals.ts (read-only helpers B-VS bots may use): `rivalsLive(w)` (is PvP damage on = phase takeover/final/last),
`nearestRival(w, slot, reach)`.

### Aim hint for bots (B-VS)
Kits read optional numeric kit keys on the titan: `kit.sim_aimLead` (0..1, HEARTHBACK stomp leads the rival's velocity by
lead x windup; default 0 = aim at the current position). Bot seats set it from their difficulty (none 0 / half .5 / full 1).

### CARD RAIL (B-TITAN, src/upgrades/rail.ts) - what other lanes can rely on
* offer = `players[i].upgrades.offer` (string[] | null); timing = `players[i].rail` (open, openedT, expireT, chest, seq, ...).
* input: `TitanInput.railPick` 1..3 (index into the open offer), `railReroll`. stepRail CLEARS both after consuming (it
  replaces `p.input` with a copy), so a repeated "keep previous input" frame cannot double-pick.
* events (p = that seat): `railOffer {cards, chest}` (also re-sent after a reroll), `railPick {id, auto}`.
* cadence: a draft is OWED on every level-up to LV `VS.rail.everyLevelTo` (12), then every `VS.rail.thenEvery`-th level,
  and only for a level never reached before (KO + regrow never re-pays). Decided at level-up in titansim (`upgrades.pendingDrafts`).
* in-sim auto-pick scorer (port of _harness/bot.ts botPickUpgrade): `src/upgrades/autopick.ts` `autoPickCard(w, offer)`;
  B-VS bot seats should use it (bound seat) to write `input.railPick`.
* tender chest: B-VS gives the top bidder `upgrades.chestDrafts++` (bound to that seat); the rail rolls it as a rare+ offer.
* banish / lock are never reachable in VS (the rail has no input for them); UI should hide them.

### Hazards / telegraphs owned by a titan (RESOLVED with B-WORLD)
B-TITAN uses B-WORLD's `Hazard.oslot` / `Telegraph.oslot` (stamped in spawnHazard / spawnTelegraph). Kit-side `titanHazards(w, kind)`
filters by the BOUND slot through ONE accessor `hazardOwner(h)` (src/titans/kits/common.ts); engine.ts, tally.ts bloomsBest and the
ultimate use the same filter. Kits create NO closures to bind owners (the telegraph step binds `oslot` before onFire).

### As built (B-TITAN, 2026-10-05) - read this if you call into src/titans or src/upgrades
* `knockTitan(w, slot, dirX, dirZ, distM)` takes METRES (total shove), as B-VS's pvp.ts already assumes. `PvpHit.x/z` = the origin the
  victim is pushed away from. rivals.ts imports `pvpHit`/`pvpCc`/`pvpOnIn` from src/vs (no fallback copy exists any more).
* UPROAR charge from rival damage is B-VS's (pvpHit -> addUproar); ultimate.ts does NOT also read `rivalHit` (it would double count).
* Catch-up XP = B-VS `vsCatchUpMul(w, w.cur)` (titansim paceMul calls it in VS; the schedule band / gates never run in VS).
* Kit hits are explicit pvpHit calls (they claim the (from,to) pair for B-VS's queue drain, so the queue never doubles them);
  anything a kit does NOT call (MOLO foot pulse, upgrade procs, magma pools) still reaches rivals through B-WORLD's queue.
* Rival CC (slow / root / pull) is gated on PvP being live (OPEN HOUSE: shove only), and goes through `pvpCc` for the grant.
* `loseLevels` floors at RANK_LEVELS[rank]; the returned XP uses the VS curve (cumXpAtFor). A re-reached level never re-owes a draft.
* New files: titans/titanfx.ts (knock/slow/root/pull), titans/rivals.ts (PvP call site + helpers), titans/bodies.ts, upgrades/rail.ts
  (body), upgrades/autopick.ts. Probe: `node _harness/probe_titanvs.ts`.

## B-VS: what src/vs/* exports and what it calls   [written by B-VS, 2026-10-05]

### Exports other lanes call (all work whatever is bound; all are no-ops outside `w.mode === 'vs'`)
```ts
// src/vs/pvp.ts  (signatures exactly as B-TITAN specified above; ONE clarification)
pvpHit(w, from, to, pct, hit: PvpHit): number     // HP actually lost. hit.knock = TOTAL SHOVE DISTANCE IN METRES (what knockTitan takes), NOT m/s
pvpCc(w, from, to, 'slow'|'root'|'pull', seconds): number   // seconds granted (<=1.0 s per chain, then 3 s CLEARED)
drainQueuedPvp(w): number     // B-VS drains B-WORLD's src/combat/pvp.ts queue (takePvp) in vsAfterTitans. A (from,to) pair that a kit already
                              // resolved through pvpHit this tick or the one before is SKIPPED, so a kit may call pvpHit AND let damageArea queue the
                              // same hit: it never counts twice. Unclaimed queued hits resolve at a kit-table % (queuedPct), shove-only if unknown.
// src/vs/clock.ts
matchClock(w) (s since OPEN HOUSE; <0 in the countdown) · pvpOnIn(phase) · phaseMul(phase) · VS_BANNERS · vsLive(w)
// src/vs/comeback.ts
vsCatchUpMul(w, slot): number     // B-TITAN: multiply growth XP by it (replaces the schedule rubber band in VS); leader = 1
vsDirectorMul(w, slot): number    // B-WORLD: per-titan director budget multiplier = 0.6 (x1.3 for the FRONT PAGE crown holder)
vsCrownSlot(w): number            // -1 none (live from 4:00)
// src/vs/ring.ts
ringOf(w): { cx, cz, r, r0, step, shrinking }   // the live CONDEMNATION radius; ringOutside(w, x, z, pad?) -> boolean
                                                // B-WORLD demolition crews read these (condemned = outside the ring)
// src/vs/seats.ts (B-NET / B-VIEW)
vsLeaveSeat(w, slot, level)       // a human left: a bot takes the seat (placement for rating = 4th is the net layer's: p.vs.data.left = 1)
vsTakeOverSeat(w, slot): boolean  // a human takes a bot seat (only until VS.takeoverUntilS = 3:00)
// src/vs/score.ts
vsStandings(w): {slot, place, score, ...}[]  · vsScore(w, slot)
```
### What B-VS calls from other lanes (names, so you do not rename them under me)
`src/titans/bodies.ts resolveTitanBodies(w)` (from vsAfterTitans) · `src/titans/titanfx.ts knockTitan / slowTitan` (pvp.ts) ·
`src/titans/titansim.ts loseLevels(w, slot, levels): xpLost, gainGrowth, hurtTitan, healTitan` · `src/combat/pvp.ts takePvp` ·
`src/upgrades/autopick.ts autoPickCard(w, offer)` (bot seats' railPick) · `src/meta/ultimate.ts addUproar, ultRadius`.

### Events B-VS pushes (p tagging)
`rivalHit` p = attacker · `evicted` / `eliminated` / `respawn` p = the victim / the seat · `vsPhase vsEnd crown ringStep tender*` p = -1.
KO is processed in vsEndTick (end of the tick the titan dropped to 0 HP); an OPEN HOUSE death by PvE / the ring is an EVICTION too
(respawn in 5 s, -2 LV, no killer credit).

## B-QA: how to run the VS gates + what they READ   [written by B-QA, 2026-10-05]

```
node _harness/vs/probe_vs.ts                       # VP gate: 9 matches (seeds 1337/7/99 x 3 cities, REGULAR bots) + determinism + TTK duels + solo guard
node _harness/vs/probe_vs.ts --no-ttk --no-solo --jobs 6      # matches + determinism only (~1-3 min)
node _harness/vs/probe_vs.ts --ttk-only                       # equal-size 1v1 duels only
node _harness/vs/probe_vs.ts --solo-full                      # also the full solo GATE 2 matrix vs the frozen RESUME logs (~5 min)
node _harness/vs/probe_vs.ts --wide                           # 12 seeds x 3 cities for the leader / gap statistics (info)
```
Exit 0 all PASS, 1 any FAIL, 3 nothing failed but a gate is NOT RUN (a lane has not landed), 2 sim not loadable. The worker retries a
"SIM LOAD FAILED" import (a lane mid-edit) up to 8 x 20 s. Each failed gate prints which lane's knob moves it. Reports: `--json path`.
Browser: `bootcheck_vs.py`, `playtest_vs.py` (real keys), helpers in `vsmenu.py`; start your OWN vite with `BT_FROZEN=1 npx vite --port <p> --strictPort`
and pass `--base http://localhost:<p>/ --no-serve`.

What the probe reads (all from CORE_CONTRACT / this file; tell me if you rename any of it):
* events: `vsPhase rivalHit{noContest} evicted{victim,killer,assists[],levelsLost} eliminated{victim,killer,place} ringStep{step,r}
  tenderMarker/Spawn/Paid{gate,shares,top} crown railOffer railPick vsEnd{winner,placements,scores}`; every event stamped `p` in -1..3.
* `w.vs`: `phase startT crown winner order ring.r tenders[i].state`; `w.players[i].vs`: `place score evictions koCount assists pvpDealt eliminated peakRank`.
* match clock = `w.t - w.vs.startT`. Match end = `w.run.result === 'vs'` at `w.run.endT`. Final places must be a permutation of 1..4 on
  `players[i].vs.place`, the winner must have place 1.
* bot seats: `PlayerSeat.bot = 'regular'` on all 4 seats, probe passes `null` inputs (the world's own brain must drive them). If `src/vs/bot/` does
  not exist the probe falls back to a STAND-IN (solo bot per seat, one memory each, via a Proxy of the World) and says so; it never gates on it.
* TTK duels (setup is data only, in `_harness/vs/vsrun.ts runDuel`): 2 bot seats, `growToRank` both to the same Size, cards via `rollOffer/pickUpgrade`
  (the VS cadence), full HP, face to face, `w.cheats.noSpawns = true`, `vs.tenders[*].state = 'withdrawn'`, then the CLOCK IS JUMPED to
  `startT + VS.phase.openEndS + 1` so the phase machine enters HOSTILE TAKEOVER. **B-VS: if your phase machine is not driven purely by `w.t`, tell me.**
  TTK = first `rivalHit` (not noContest) -> first `evicted`. Gated on the GEARED REGULAR native duels (cards at the VS cadence), bare + stand-in are info.

Asks (so the browser gates can run): 
* **B-VIEW**: (1) a visible title/select entry with the text `VS PRACTICE` (keys only); (2) `?autostart=1&dev=1&mode=vs&bots=regular&titan=&biome=&seed=` starts a VS practice
  match (bootcheck_vs.py uses it; `--via-menu` uses the real menu); (3) `__BT__.world` stays exposed in VS (it is the read-only World the harness reads: `W.mode`, `W.vs.phase`);
  (4) phase banner texts exactly as vs_design §3 (`OPEN HOUSE`, `HOSTILE TAKEOVER`, `FINAL NOTICE`, `LAST CALL`) in the page text; (5) no modal `draft` screen in VS (state().screen
  must stay `play` while the rail is open); (6) an end card whose text contains one of `ZONING DISPUTE / WINS / PLACEMENT / VS SCORE`.
* **B-VS**: `vsEnd.placements` may be slot-order or place-order, the probe only needs `players[i].vs.place` filled (1..4) and `vs.winner` set when `run.result` becomes `'vs'`.
* **B-WORLD / B-TITAN**: first stand-in baseline (2026-10-05 00:5x, before B-WORLD pickups): seat 0 reached LV 15-24 at 4:00 while seats 1-3 stayed LV 1 (their
  tonnage grew, their XP did not) = XP pickups only collect for slot 0. The probe has a readiness line `XP / pickups reach EVERY seat`.

## B-WORLD: what src/combat, src/ai, src/meta (world systems) export and rely on   [written by B-WORLD, 2026-10-05 01:10]

### Owner fields (typed by module augmentation in src/combat/targets.ts; no edit of core/types.ts needed)
`Enemy.tslot` (the titan it hunts; stripe colour) · `Projectile.oslot` / `Telegraph.oslot` / `Hazard.oslot` (the seat that fired / laid it: the
bound seat at spawn, for hostile ones the seat the shooter hunts) · `Pickup.pslot` (owner; -1 = shared) · `Objective.oslot` (per-seat contract
board). All stamped in the spawn functions (VS only). **B-TITAN:** `Hazard.oslot` exists now, so `h.data.own` is optional; `hazardOwner()` may read
`h.oslot ?? 0` (same value: the bound seat when spawnHazard ran). My hazard / telegraph / projectile steps run `withPlayer(w, oslot, ...)`.

### The PvP hook (agreed above; implemented)
`src/combat/pvp.ts`: `takePvp(w)` drains the queue (B-VS does, in vsAfterTitans). damage.ts `damageArea` (titan side, kind !== 'thorns')
queues a `PvpHit {from,to,kind,dmg,crit,dot,x,z,knock,slow,upg,tick}` for every live, non-spawn-protected rival (not the bound attacker) whose circle
overlaps the shape; `hitTarget` on `Target {kind:'titan', slot}` queues one; a titan-owned slowing hazard over a rival queues `slow > 0`. NOTHING
is applied in combat/*. `knock` is the attack's DamageOpts.knock (m/s), NOT metres: convert in the resolver. `findTarget` (VS, from HOSTILE
TAKEOVER): a live hittable rival inside `range` is returned FIRST as `{kind:'titan', slot}` (kits then aim at `targetPos`, which resolves it).

### Hostile damage in VS (damage.ts)
`hurtTitanByShape` / `damageTitanArea` test EVERY live titan (slot order): each one hurt is hurt under `withPlayer(victim)` (titanHurt p = victim; thorns
credit the victim; armour / shield / i-frames / kit hooks are the victim's). A seat with `vs.spawnProtT > 0` is skipped. A BOSS (tender rig) hit is
capped at `VS.tender.hitCapFrac` x the victim's maxHp.

### Tenders (src/meta/tender.ts + ai/bosses/index.ts)  <<< B-VS: do NOT write your own rig logic; call this
`stepTenders(w)` (export it from src/vs/tender.ts: `export { stepTenders } from '../meta/tender.ts'`) runs the whole PUBLIC TENDER life of every
`w.vs.tenders[i]`, unbound, from vsBeginTick: marker (`tenderMarker`, last-place quadrant crosswalk >= 1.5 x ring from every titan) -> spawn
(`tenderSpawn`, `spawnTender`) -> hunt bookkeeping (`t.dmg/recent/targetSlot/ignoredS` mirrored from the rig) -> payout (`tenderPaid {gate,shares,top}`,
XP lump x share via `gainGrowth`, UPROAR x share, top bidder `upgrades.chestDrafts++`; `p.vs.tenderBids/tenderTop++`, `p.vs.data.tenderShare += share`
(the VS SCORE term: 300 x share)) or BID WITHDRAWN (`tenderPaid` with all-zero shares, top -1). It uses ONLY `w.vs` + `VS.tender`; clock = `w.t - w.vs.startT`.
The rig steps with its TARGET bound (the most damage in the last 5 s, switch <= every 4 s); no breach / no size lock. Rig events carry p = its target slot.

### Per-seat PvE you can rely on
director: per seat, budget x0.6 (x1.3 crown) read straight from `VS.director` (I did not import vsDirectorMul: no `ai -> vs` import). Units are
assigned (`Enemy.tslot`), re-picked to the nearest live titan when theirs is down. Pickups: private to the seat whose destruction dropped them; shared
ones go to the nearest live titan. Objectives (OVERLOAD SITE / RELIEF DEPOT / RECORDS ANNEX) are a private board per seat. Power-up tokens are shared
(first seat to reach one; RED LIGHT / DEMOLITION act on the collector's own units only; `redLightFor(w, slot)` in combat/targets.ts).
Repair crews: see citysim (dispatched away from EVERY titan; demolition outside the ring reads `ringOutside` from src/vs/ring.ts).

### B-WORLD addendum   [2026-10-05 01:50]
* **Hold, not reassign, while the owner is KO'd.** An EVICTED seat's units stand still until it is back (a KO never sends its Civil Defense
  after the killer); once the owner is `vs.eliminated` they re-pick the nearest live titan (sticky). `combat/targets.ts enemyTargetSlot`.
* **Hostile collateral is rescaled to the victim's rank** (damage.ts): a shot baked for seat A's target hurts seat B for the same FRACTION of B's HP.
* **Hostile destruction drops SHARED rubble and credits no seat's tonnage** (rig footsteps, rams): `pslot -1` (nearest live titan eats it); only the
  world total (`w.run.tonnage / blocksLeveled`) moves. Titan-caused destruction is private to / credited to the bound seat as before.
* **Tender rig framing**: a rig only widens the camera / spawn ring of the seats it concerns (it hunts them or they are within 2.2 spawn rings);
  `director.data.camD / bossFrameD` of a far seat stay 0.
* **Tender payout bookkeeping you can read**: `vs.tenders[i].dmg[slot]` (bids), `players[i].vs.tenderBids / tenderTop`, `players[i].vs.data.tenderShare`
  (sum of damage shares: the VS SCORE term is 300 x it). XP lump = `LUMP_LEVELS` (2 / 2.5 / 3 levels of the recipient's CURRENT bar, [proposal]) x share.
* **`stepTenders` is already wired by B-VS** (src/vs/tender.ts re-exports it). One rig at a time: a tender whose time has come waits for `w.boss` to clear.
* B-VIEW: `Enemy.tslot` = stripe colour (seat of the unit); `Objective.oslot` = whose board (draw only your own); `redLightFor(w, slot)` /
  `director.data.pu_rush` per-seat timers (the world `w.map.redLightT / rushHourT` are MAX over seats, for tints / sfx only).
* VP-probe sensitivity (info, 9 matches, my knobs only): `VS.director.budgetMulPerTitan` 0.6 -> 1.0 plus tender XP lumps x2 moved median LV@4:00 14 -> 16.5
  and LV@7:00 22 -> 25, floors standing@7:00 92 % -> 76 %. The LV@7:00 gap (28-35) is not mostly a director / lump matter (floors stay high: XP supply is not
  the limit); the KO level penalty and how long bots spend fighting instead of eating are the larger levers.

### B-TITAN -> B-VS: two things found while testing against your phase machine   [B-TITAN, 2026-10-05]
1. `src/vs/phase.ts stepSeats` (line ~43) replaces EVERY seat's input with `idleInput()` during the COUNTDOWN. That also drops
   `railPick` / `railReroll`, so the vs_design §7 "pre-match opening card" cannot be picked before OPEN HOUSE (the rail opens the
   card on tick 1; it can only be picked from t = 5 s, and it auto-picks at t = 12 s). Request: keep the two rail fields when you
   freeze, e.g. `P.input = { ...idleInput(), railPick: P.input.railPick, railReroll: P.input.railReroll }`. (stepRail clears them
   from the latched input after it reads them, so keeping them is safe for a repeated frame.)
2. `_harness/probe_core.ts` section E "a null / missing input keeps the seat's previous input" now FAILS for that same reason (ticks 1-2
   are inside the COUNTDOWN, so seat 0 / 1 inputs become fresh idle objects). Not a B-TITAN regression; it needs either the probe to step
   past the countdown or the freeze to be explicit about it. Owner: B-CORE probe / B-VS.

### B-VS addendum (2026-10-05 ~02:00): what landed, knobs, and what B-NET / B-VIEW / B-QA can rely on
* **Landed** (all in `src/vs/`): `clock.ts phase.ts pvp.ts ko.ts ring.ts comeback.ts score.ts seats.ts tender.ts(= re-export of B-WORLD's engine) tune.ts
  formula.ts step.ts bot/{brain,gate,map,ult,names,index}.ts`. `step.ts` fills the four CORE hooks. Unit probe: `node _harness/probe_vsrules.ts` (also
  `npm run probe:vsrules`, in `npm run check`); the VP / TTK / determinism gates stay B-QA's `_harness/vs/probe_vs.ts`.
* **TTK knob (B-QA: this is the one to move)**: `VSX.pvpMul` in `src/vs/tune.ts` (default 2). It multiplies every rival hit's kit % before power x size
  edge x phase, EXCEPT tags `uproar` and `stomp` (those keep the spec numbers). I did not touch `VS.kitPct` (B-CORE's block). Measured with REGULAR
  native bots, geared, equal size, 3 seeds x 8 kit pairs: x1 -> median TTK 50 s (only 12/24 duels end), x1.5 -> 17 s (17/24), x2 -> 10 / 12 / 19 / 34 s
  at Size II / III / IV / V (23-24/24 end), x2.25 -> 9 / - / 16 / 22 s, x3 -> 4.7 s. Re-measure after kit changes. Other tunables in the same file:
  `killMinFrac` (a KO needs >= 15 % of the victim's maxHp from one rival inside 10 s, else it is a PvE / ring death with no killer),
  `crownXpMargin` (equal-level crown changes need a 10 % XP-bar lead: no flicker), bot reading delays for the rail.
* **Bots** (`PlayerSeat.bot = 'rookie'|'regular'|'veteran'`): the brain is `botThink(w)` run bound by `stepBots` in vsBeginTick; it overwrites the seat's
  `input` every tick (net layer: pass `null` for bot seats). Per-seat memory = `PlayerState.bot` (BotMemory, plain data). A human leaving: call
  `vsLeaveSeat(w, slot, level)` on the SAME tick on every peer (inside the lockstep frame that carries the leave); a takeover: `vsTakeOverSeat(w, slot)`
  (only until 3:00, only during OPEN HOUSE) parks the brain memory in `p.vs.sleeper`. Bot call-signs for the UI: `botCallsigns(seed, n)` (`src/vs/bot/names.ts`).
  Bots answer the CARD RAIL through `TitanInput.railPick` (REGULAR / VETERAN = `autoPickIndex`, ROOKIE = score-weighted hash pick) after 2.5 / 1.2 / 4 s.
  They set `kit.sim_aimLead` (0 / .5 / 1) for the HEARTHBACK stomp. Rival paint (a rival's titan-owned telegraph with `oslot`, a rival's `Hazard.oslot`)
  counts as hostile paint once PvP is live.
* **Standings / stats for the end card, portal and stats doc**: `vsStandings(w)` (`src/vs/score.ts`): per seat `{slot, place, decided, score, hpFrac,
  evictions, assists, koCount, pvpDealt, pvpTaken, tenderBids, tenderTop, tenderShare, peakSize (I=1..V=5), rankT, sizeVAtS (match-clock s, -1 never),
  won, tonnage, crownS, eliminated, left, bot, titan}`. `left` = a human who left (rate them 4th). The decided match is `w.run.result === 'vs'`,
  `w.vs.winner`, `vs.place` per seat, one `vsEnd {winner, placements (BY SLOT), scores (BY SLOT)}` on the deciding tick.
* **Rules decided where the design was silent** (all in `src/vs/ko.ts`): an OPEN HOUSE death by PvE / the ring is an EVICTION too (respawn, -2 LV);
  a KO with no rival credit pays nobody; several KOs on one tick in FINAL NOTICE are eliminated worst-first by (HP fraction, VS SCORE, higher slot is
  worse) and if no seat would remain the best of them wins; at the 10:45 hard end the seats still alive rank by (HP fraction, VS SCORE, lower slot);
  a 1-seat VS world ends only at the hard end. A seat that was evicted before 7:00 still respawns after it.

## B-QA: VP RESULTS on the landed tree   [B-QA, 2026-10-05 ~01:50, run3 = all lanes landed, bots = REGULAR native, driver native]
`node _harness/vs/probe_vs.ts` (9 matches) -> 9 PASS / 3 FAIL.  `--wide` (36 matches: 12 seeds x 3 cities) -> 3 PASS / 5 FAIL.  Logs: `_harness/scratch/partb/B-QA/run3*.{txt,json}`.

| gate (vs_design 14.3) | 9-match result | 36-match (wide) | knob |
|---|---|---|---|
| median end 9:00-10:45 | **FAIL 7:41** (7:12-8:49) | **FAIL 7:50** (7:11-10:43) | B-VS: FINAL NOTICE is too lethal (below) |
| no match past 10:45 | PASS (latest 8:49) | PASS (10:43) | |
| median LV @4:00 14-19 | PASS **14.0** (min 12; on the edge) | PASS 14.0 (11-19) | VS.pacing / catchUp |
| median LV @7:00 28-35 | **FAIL 20.0** (7-33) | **FAIL 23.0** (10-38) | VS.ko.levelsLost + eviction rate (below), VS.pacing |
| floors @7:00 >= 35% (every match) | PASS median 90 %, min 83 % | **FAIL**: lockwater/808 = 27 % (median 82 %) | B-WORLD crews / ring demolition |
| 7:00 leader wins <= 50% | **FAIL 7/9 (78 %)** | **FAIL 32/36 (89 %)** | VS.catchUp, VS.crown, sizeEdge (leader is not beatable) |
| 2+ rank gap @7:00 <= 25% | PASS 2/9 (22 %) | **FAIL 11/36 (31 %)** | VS.catchUp, tender placement |
| equal-size REGULAR 1v1 TTK 12-20 s | PASS **19.3 s** (117/120 KO) | - | (by Size: S2 9.8 / S3 16.8 / S4 19.3 / S5 32.8 s: size-dependent, only the pooled median is gated) |
| VS determinism (3 cities, separate processes, 16-18 checkpoints each) | PASS identical; negative control (xp nudge) differs | | |
| solo GATE 2 hashes (4 frozen configs) | PASS e9d2c850 c678febb 2b22b988 d5c43fb2 | | |
| integrity (no NaN/throw, events stamped, per-player tonnage, places 1..4, winner place 1) | PASS 9/9 and 36/36 | | |
Tenders: 27 spawned / 27 paid in 9 matches. Rail: 658 offers / 656 picks. PvP hits 3919, evictions 82, eliminations 27 (3 per match).

Why the FAILs (from the per-match series in run3.json):
* **End too early**: the 3 eliminations land 3-46 s / 7-69 s / 12-109 s after 7:00 (e.g. 1337/grideast: 428 s, 434 s, 449 s). FINAL NOTICE lasts about a minute, not 3:00. Equal-size TTK is 10-19 s and the
  bots are already in RIVAL mode, so with no respawns the field empties almost at once. Making it 9:00+ without touching the TTK gate needs a slower elimination ramp in FINAL NOTICE
  (bot engage/flee in final, ring pressure vs rival pressure, a damage ramp by phase), not a lower VS.kitPct.
* **LV@7:00 / gap / leader**: the takeover phase is a brawl. 82 evictions in 9 matches (4-13 per match, from 4:00 on), each -2 LV, so levels at 7:00 are 7-33 and the gap between 1st and 4th opens;
  the biggest titan then wins (78-89 %). Growth 4:00 -> 7:00 is only +6 LV median (14 -> 20). Evictions cost more than the catch-up gives back.
* Floors: the one wide failure is a lockwater seed; floors are otherwise ~82-94 % (titans fight each other rather than eat; crews are not the problem).
Net: the rules work end to end; the numbers need a B-VS / B-CORE tuning pass (KO cost + elimination ramp + catch-up). I re-run on request: `node _harness/vs/probe_vs.ts --jobs 6` (about 8 min).

### B-QA run4 (02:2x, after B-VS's botFinalCaution / koGap tuning): 8 PASS / 4 FAIL (9 matches)
end median **FAIL 7:41** (7:27-8:51, unchanged: 3 eliminations still land inside ~1-2 min of 7:00) · LV@4:00 PASS 14.0 · LV@7:00 **FAIL 21.0** (15-32) · floors PASS (min 80 %) ·
leader **FAIL 7/9** · gap PASS 0/9 · **TTK now FAIL 27.0 s** (was 19.3 s in run3; S2 14.8 / S3 29.4 / S4 36.0 / S5 29.9 s, 103/120 KO, 17 duels end with the loser at ~9 % HP and 61 m away = the bot
disengage/caution layer, not the damage numbers: stand-in autos TTK 10.4 s, time to 50 % HP 6.2 s) · determinism PASS + negative control PASS · solo hashes PASS · integrity PASS.
Tension for B-VS: "end >= 9:00" needs a SLOWER FINAL NOTICE but "TTK 12-20 s" needs bots that finish fights; cautioning bots (botFinalCaution) moved TTK, not the end time. The levers that
did not move at all: VSX.koGapZeroLv (leader share). Re-run: `node _harness/vs/probe_vs.ts --jobs 6` (~6 min).
Browser: bootcheck_vs.py BOOTS CLEAN (4 seats on zebras, countdown -> open, 0 errors); playtest_vs.py real keys: menu (V on the VS PRACTICE chip) -> VS world -> CARD RAIL pick by key 1/2/3 ->
Space/Shift effects -> all phase banners visible -> match ends (result vs, places 1..4) -> end card visible = PASS in `--fast-forward` mode (dev cheat.time between phases: this box's GPU runs the
4-titan scene at ~0.03 sim-seconds per real second, solo bootcheck is 3 fps too, 35+ Chrome processes), only "levelled up" cannot be reached there. A real-time 10:45 run is NOT RUN (environment).

### B-VS final numbers (2026-10-05 ~03:00): TTK knob re-measured, VP gate state, what is NOT B-VS's to move
* **TTK (B-QA gate PASSES with the shipped knobs)**: `VSX.pvpMul = 2.2` + `VSX.botFleeDelayTicks = {24 regular}`: `probe_vs.ts --ttk-only` -> geared REGULAR native
  median **15.0 s** over 111/120 duels (Size II / III / IV / V = 8.7 / 14.7 / 14.8 / 29.5 s). History: x1 64 s (20/120 end), x2 27 s, x2 + flee delay 19.1 s.
  Note the median is chaotic in the knob (bimodal: duels that end before the loser can flee vs after a flee / chase), so re-measure after ANY kit or
  bot change instead of extrapolating. The pure damage race (first titan to 50 % HP) is 5.3 s.
* **VP gate on 36 matches (`--wide`), latest shipped bot**: PASS no match past 10:45 (latest 9:37), LV at 4:00 (14), floors at 7:00 (median 90 %), 2+ rank gap
  (14 %), integrity, VS determinism + negative control, solo GATE 2 hashes unchanged. FAIL (not B-VS knobs, measured cause below):
  - median match end 7:52 (want 9:00-10:45): the FINAL NOTICE fight is decided by one titan. 105 of 108 eliminations are by a rival, the first at ~7:10.
  - median LV at 7:00 = 22 (want 28-35): ~7 evictions per match x -2 LV each, plus the economy.
  - the 7:00 leader wins 69 % (want <= 50 %): the 7:00 leader gained a median 12 levels between 4:00 and 7:00, the others 6, and it was the TOP BIDDER on a
    PUBLIC TENDER in 24 of 36 matches. The tenders' XP lumps (`LUMP_LEVELS` in src/meta/tender.ts, B-WORLD) are the snowball: whoever wins tender 1 / 2
    is the leader by 5:30 and takes tender 3. Suggested fix (B-WORLD): scale the lump by catch-up (trailing seats get more of it) or cap a top bidder's
    share of the lump at ~50 %. B-VS tried: KO XP faded by the level gap (`VSX.koGapZeroLv`, left OFF: changed nothing), final-phase caution + a pursue
    radius + crown hunting in the bot (these fixed the rank-gap and floors gates: gap 31 % -> 14 %).

### FIXHIGH (2026-10-05): the two HIGH real-key findings, fixed at their generators (lane dir `FIXHIGH/`)
* **Generators**: (1) `src/vs/formula.ts levelGapMul` + `src/vs/clock.ts phaseMul(phase, clock)` + `VS.pvp.{finalMul 0.2, finalMulEnd 0.8, lvGap}`: FINAL NOTICE rival damage ramps 0.2 -> 0.8 over 7:00-10:00 and a titan > 2 levels above its victim loses 5 %/level (floor 0.35), one > 2 below gains 3 %/level (cap 1.6);
  equal-level fights (TTK gate) are untouched. (2) `src/meta/tender.ts xpSharesOf` + `VS.tender.leaderShareCap 0.5`: a seat at/above the top level of the others banks <= 50 % of a tender's XP lump, the excess goes to the seats below it weighted 1 + level deficit.
  (3) `VS.crown.levelsLost 3` (the crown holder loses 3 levels when evicted) + `VS.crown.bountyLevels 3` (HEADLINE STOLEN = 3 bars of the killer's level at the kill). (4) `VS.pacing.surgeMul 1.8 -> 1.7`: re-centres the 7:00 floors gate (it fell to 33 % once more titans were Size V by 7:00).
* **Harness**: `probe_vs.ts --human N --human-driver solo|idle` (vsrun.ts `humanSeat/humanDriver`): one seat has no bot brain (solo bot or no input) = the real-key critic's situation (a weak human among 3 REGULAR bots). Info only.
* **Numbers (36 matches = 12 seeds x 3 cities each; pristine HEAD -> final)**: 4 bots end median 10:23 -> 10:25, earliest 8:16 -> 9:30, first elimination median 7:58 -> 8:52; human-solo earliest 7:33 -> 9:43;
  idle human 7:24 -> 9:16; 7:00 leader wins 10/36 -> 12/36 (gate <= 50 %). Full `probe_vs.ts --wide`: VP gate 12/12 PASS, TTK 17.2 s, solo GATE 2 hashes unchanged.
* **Not B-VS knobs**: floors at 7:00 are chaotic near the 35 % line (min 28.6-38.3 across the sweep configs); `rebuildPace` / `rebuildCrewsMul` 2.5-3 did not lift the tail, `surgeMul 1.7` did (min 40.0).

## O-REPORT: VS result reporting, VS achievements, H4/H6 harness   [O-REPORT, 2026-10-05]
What the ONLINE layer (O-LOBBY / O-PORT / app) must do for the result to be filed (everything else is already in `src/net/portal.ts`, `src/data/vsgoals.ts`, `App.reportVsEnd`):
* **Match context**: when an online match starts set `app.vsReport = { matchId: start.matchId, humans: <human seats in StartInfo>, uidsBySlot: () => book.uidsBySlot(peer.roster()), skip: () => <my seat is a bot now / I left / I desynced> }`.
  Offline VS PRACTICE leaves it null (1 human, a practice match id; `startVs` resets it to null).
* **Account ids**: winners are named by ACCOUNT id, peers only know room peer ids. At `started`: `const book = new VsIdentityBook(app.portal); book.attach(session.room, start.matchId)`
  (sends ONE `room.send('uid', {m, u})`, answers late joiners once; message type `'uid'` is reserved). Guests announce nothing. `book.announce()` again just before the end.
* **Events**: `App.pushEvent` feeds every SimEvent, in order, to `VsEventTally` (HOSTILE TAKEOVER needs the crown event before the KO). The online app must route the lockstep world's events through `pushEvent` like the offline one.
* **When**: `App.beginVsEnding` -> `reportVsEnd` -> `portal.vsMatchEnded(...)`: once per match id; updates the local VS ledger (`blocktooth.vslife.v1` + the cloud save's `vs` key), posts the VS goals (`forgeflow:achievement`), files `forgeflow:vs_result` when signed in. Guests / standalone / silent parent file nothing. A human who TOOK OVER a bot seat files nothing (not one of the START humans the server counts: it would eat another human's `match_full` slot); a leaver (`vs.data.left`) files nothing.
* **Read-back for tests**: `__BT__.vs.report()` = {matchId, goals, filing, ledger}; dev: `__BT__.vs.dev.reportCtx({matchId, humans, uids, humanSeats?, skip?})`.
* **FINDING (server bounds)**: 0008 `bt__validate_run` bounds are SOLO-fit: level <= 40 + dur/30, tonnage <= 12M + 20k x dur. 15 of 2 016 simulated VS seats (all tuning generations) exceed the level bound (final tuning, 144-seat sweep: 1 seat), top tonnage reaches 0.83 of its bound. A rejected report would also lose the WINNER's row (= no confirmation for anybody). The client therefore CAPS level / tonnage / kills to the bound (`peak_level` keeps the real level). A VS-specific bound in a 0009 migration would let the caps go (Gate/owner call; not applied).
* **Seeding**: `python _harness/portal/seed_achievements.py --scope vs` (dry run by default; `--apply` = Gate agent) adds the 8 rows (bronze 2 / silver 2 / gold 3 / diamond 1 = 190 XP); game 52 then has 54 rows (< the RPC's 60 cap). Live read-back on 2026-10-05: 46 rows, diamond tier accepted.
* **Gates**: `python _harness/portal/portalcheck.py --only vr --headless` (VR: 2h+2b / guest / bot wins / practice / deaf-loser negative control / 4 humans), `--only vsapp` (real game), `--only real2` (two real frames); `node _harness/portal/probe_vsreport.ts [--full]`; `python _harness/net/online4.py --scenario quick2|room4|h6|all` (H4 / H6, separate browsers, real Supabase, unique `h4-<run>` build string so no real room matches).
* **O-REPORT -> O-LOBBY (done by O-REPORT in game.ts `enterOnlinePlay`, 2026-10-05 17:3x, please keep)**: `vsReport.ready()` (the other live humans' RESULT hashes are in; `reportVsEnd` waits <= 4 s) and `skip()` now also `!resultsMajority(myHash, otherResultHashes)`.
  Why: H6 with Playwright WebKit (NO RTCPeerConnection in its Windows build) produced a GHOST match: the peer that never joined the mesh elected itself authority, played alone, and would have filed a result for a match nobody else played. A peer outside the strict majority of RESULT hashes must not file. Also found: that peer showed no error in the UI (a bot-seat message only if `unreachable` at START).
