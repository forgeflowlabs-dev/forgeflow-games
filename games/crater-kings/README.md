# Crater Kings (ForgeFlow Games)

**Crater Kings** is a 3D tactical browser artillery game rendered in **Three.js (r172)** across full 3D `(X, Y, Z)` open terrain, featuring permanent destructible rock strata, seamless full-horizon biome dunes, three tank classes with 13-point tracked ground colliders, environmental fall & oasis-rust hazards, procedural Web Audio synthesis, 3-tier rival crews, an illustrated 6-operation campaign & balanced Armory economy, and an authoritative room server supporting synchronized 2–6 player multiplayer volleys.

---

## Quick Start (Play Locally)

1. Start the local HTTP + authoritative WebSocket room server:
   ```powershell
   node server/dev_server.mjs 8790
   ```
2. Open Chrome to:
   - `http://127.0.0.1:8790/index.html`
3. **Private Multiplayer Locally**:
   - Enter a display name under **Play With Friends** and click **Start Room**.
   - Share the **4-character room code** or click **Copy Invite Link** (`http://127.0.0.1:8790/index.html?room=ABCD`) and open it in additional tabs/windows or across LAN.

---

## Controls

| Action | Keyboard | Mouse / Touch |
|---|---|---|
| **Drive** (fuel-limited; slides along slopes, auto-crawls out of pits/overlaps) | `W` `A` `S` `D` · `R` undo move | Phone: left thumbstick |
| **Aim** (turret yaw + pitch) | — | Move mouse over the battlefield · Phone: drag on the battlefield |
| **Power** | `X` / `Z` | `Shift` + Wheel · Phone: `PWR+` / `PWR−` |
| **Fire / Lock In** | `Space` or `Enter` | Click (hold to charge; right-click cancels a charge) · Phone: `FIRE` |
| **Weapons** | `1`–`5` | Weapon tabs in bottom dock |
| **Field kits** | `H` repair · `F` shield | Dock buttons |
| **Camera** | `Q`/`E` or arrows orbit · `V` preset · `C` reset · `M` full map · `-`/`=` zoom | Wheel zoom · right-drag pan |
| **Sniper sight** | Tap `Shift` (holding Shift for Shift+Wheel does not toggle it) | — |
| **Mouse-look** | `Tab` (pointer lock) | — |
| **Ping (team modes)** | `G` at cursor | — |
| **Skip replay** | `Space` / `Enter` | Skip button |
| **Pause / Settings** | `Esc` | Pause button |

Settings → Graphics quality: **AUTO** (default for new players; steps low/med/high from measured frame time), LOW, MED, HIGH.
Reduced shake / reduced flashes default ON when the OS requests reduced motion.

---

## Hazards (v12)

- **Falls**: when the ground under a tank is blown away (a Bunker Buster pit, any crater, ground collapsing) or a tank is knocked off a ledge, it takes damage based on how far it really dropped. The first 4.5 m are free, then each metre costs 2.6 HP, and no single fall can do more than 25. Sliding down an ordinary slope does not count as falling, and neither do spawning or driving. Armor upgrades reduce fall damage slightly, by at most 12%. Fall damage counts toward the shooter's score, and a tank killed this way is reported as "crushed by fall".
- **Rust**: in Redrock's oasis water, each of your turns adds rust. The first turn in the water only gives a warning. After that, damage grows every turn you stay wet. Once you are back on dry ground the rust slowly dries off. A tank killed this way is reported as "rusted out". Ice (Frostbite) does not rust, and magma (Basalt) has its own hazard.
- Both hazards are worked out by the shared match code (`runtime/sim/hazards.js`), the same code in solo play, on the local server and in the Cloudflare worker, so every online player sees the same result. Rival tanks avoid finishing a move in the water or on the crumbling edge of a pit, and they drive out of water.

## Gold, upgrades & fairness (v12)

- Every gold amount, price and stat limit lives in one file: `runtime/sim/economy.js`.
- **Payouts** (solo matches only):
  - win: 35 / 60 / 90 G (easy / normal / hard)
  - loss: 15 G
  - draw: 25 G
  - small bonuses for damage, kills and direct hits, each with its own cap
  - gold crates: 15 G each, at most 2 per match, paid when the match ends
  - win-streak bonus: up to +20%
  - at most 180 G per match
- **No pay** for forfeits or for matches shorter than 2 volleys.
- **Daily limit**: after 10 paid solo matches in a day, each further match pays ×0.25.
- **One-time bonuses**:
  - first clear of each campaign mission (60–300 G)
  - first clear of each contract (120 G)
  - the tutorial (75 G, once)
- **Upgrades** cost more at every level. All four upgrade tracks together cost 4,120 G. In headless test runs that took about 73 matches for a typical player and about 42 for a strong one (v11: about 27).
- **Upgrade limits**: upgrades combine with the tank class and perks, but each bonus gets smaller the higher it goes, and there is a hard ceiling. The best possible tank has at most 138 HP and +22% damage, and its overall strength is at most 1.6× a starting tank. In v11 a fully upgraded Colossus had 237 HP and +60% damage.
- Matches end only by destruction: the last tank (or team) still standing wins, and if the last tanks are destroyed in the same volley it is a draw. There is no round limit and no win on remaining health.
- **Online rooms** pay no gold and every player uses the same base tank (`ECONOMY.online.upgradePolicy = "equalized"`). The server builds every tank itself and ignores any stats a client sends.
- **Existing saves**: the save key is unchanged. Everything a player owns is kept. Banked gold is converted once: 1:1 up to 300 G, then 1 G for every 4 G above that (4,000 G becomes 1,225 G). Converted players also get the Veteran's Brass livery and see a notice.
- New gold sinks: three cosmetic liveries at 800, 1,200 and 2,000 G. They change only the look and give no combat bonus.

## Match Modes & Rules

| Players | Default Mode | Secondary Option | Win Condition |
|---|---|---|---|
| **1 (Solo)** | Classic 1v1 against a rival (`Easy`/`Normal`/`Hard`) | Simultaneous Quick Duel | Last tank standing; canyon storm from round 8 (Quick Duel: volley 8) |
| **2 (Local)** | Pass & Play 1v1 | — | Alternating turns on one screen; last tank standing; storm from round 8 |
| **2 (Online)** | Classic 1v1 | Simultaneous Quick Duel | Last tank standing; storm from round 8 (Quick Duel: volley 8) |
| **3 (Online)** | Simultaneous Free-For-All | — | Last tank standing; storm from volley 6 |
| **4 (Online)** | Simultaneous 2v2 | 4P Free-For-All | Last team (or tank) standing; storm from volley 6 |
| **5 (Online)** | Simultaneous 5P Free-For-All | 3v3 (+1 extra seat) | Last tank (or team) standing; storm from volley 6 |
| **6 (Online)** | Simultaneous 3v3 | 6P Free-For-All | Last team (or tank) standing; storm from volley 6 |

**Canyon storm (end-game pressure).** On the last calm volley/round a warning appears. From then on a storm closes in from the canyon rim toward a calm "eye" (`runtime/sim/hazards.js` `PRESSURE`): each storm volley/round the calm area shrinks by 10 m (never below 15 m), tanks caught outside it lose a growing share of max hull (more the farther out they are), and shells hit up to 50 % harder. If every tank is inside the smallest calm area, the tank farthest from the eye takes the hit, so every match ends. The storm never turns a fight the shells already decided into a draw. On screen it is plain weather (sand, snow or ash that thickens toward the rim), a storm meter on the HUD and a banner each stage; there is no drawn ring.

## Live battle (real-time mode, 2026-12-17)

A separate mode next to Quick battle on the main menu (and a **Live** tab in Play). No turns: you drive all the time
and fire whenever a shell is loaded. The turn / volley game is unchanged.

- **Files:** `runtime/sim/live_sim.js` (rules, 60 Hz fixed step, deterministic from seed + inputs; reuses the turn
  game's terrain, shell flight, damage, wind, structures and weapon data through `MatchSim._stepProjectile3D` and
  `_resolveImpactBatch3D`), `runtime/sim/live_bots.js` (opponents), `runtime/live/live_controller.js` (browser),
  `runtime/live/live_hud.js` + `runtime/ui/live.css` (HUD), `runtime/live/matchmaking.js` (wait screen).
- **Modes:** 1 v 1 (`live_duel`) and 2 v 2 (`live_2v2`). Hulls are ×2 the turn game's, so a fight lasts long enough to
  drive and dodge. Challenge (Easy / Normal / Hard) and arena come from the menu.
- **Controls (desktop):** W A S D drive (relative to the camera) · mouse aims where you point (the barrel solves the
  arc to that spot in calm air; wind still bends it) · click or Space fires · 1-5 pick a shell · R / F raise or lower the
  barrel · Q / E turn the camera, wheel zooms, C resets · Esc pauses.
- **Controls (phone):** left stick drives · drag on the battlefield to aim · FIRE shoots the selected shell, tapping a
  shell button fires that shell · Arc switches a high or low barrel. Each shell button has a reload ring and seconds left.
- **Reload formula** (`LIVE_COOLDOWN` in `live_sim.js`, read from the weapon data, so a new weapon gets a reload
  automatically):
  `strength = (damage + directBonus) × shells × max(splashRadius, craterRadius × carve) × √shells × speedScale / √gravityScale`
  (Cluster uses its bomblet values), then
  `reload = clamp(3.0 s × (strength / 325)², 1.5 s, 15 s)`, rounded to 0.1 s. Switching shells after a shot has a 0.6 s
  recoil gap.

  | Shell | Strength | Reload |
  |---|---|---|
  | Standard | 325 | 3.0 s |
  | Napalm | 395 | 4.4 s |
  | Railgun | 460 | 6.0 s |
  | Buster | 525 | 7.8 s |
  | Cluster | 751 | 15.0 s |
- **Match flow:** 3 s countdown → fight → last tank (or team) standing. After 2:00 (1 v 1) or 2:30 (2 v 2) the canyon
  storm arrives with a 15 s warning: the calm eye shrinks every 8 s (same `PRESSURE` table as the turn game) and tanks
  outside it lose hull a little at a time. No ring is drawn; it is the same weather as the turn game. A storm never
  turns a fight the shells decided into a draw (the sturdiest tank keeps 1 hull). Water rusts and magma burns over time.
- **Pay and achievements:** settled once per match exactly like a solo match (`settleMatchOutcome`, same anti-farm
  rules; damage is divided by the hull multiplier and each 15 s counts as one volley, so Live pays like the turn game).
  Achievements count as solo play. New save key: `ck_live_hint_seen_v1` (first-time controls card); no key renamed.
- **Matchmaking wait (Quick battle and Live):** "Finding opponents" with a running timer and rotating tips, Cancel at
  no cost, then "Opponent found" (callsign, level, tank class) and a 3 s countdown. The wait is drawn from the match
  seed: 1 v 1 8-16 s, teams 14-25 s, a rematch 2-4 s. Training, Campaign, contracts and Pass & play start at once.
  `?nowait=1` skips the wait and the controls card (tests only).
- **Opponents pace themselves like players** (owner feedback 2026-12-17; `LIVE_OPPONENT_TUNING` in
  `runtime/sim/live_bots.js`, one row per challenge; reloads are the same for everyone and are not in this table):

  | Knob | Easy | Normal | Hard | Meaning |
  |---|---|---|---|---|
  | `weapons` | Standard, Buster | Standard, Cluster, Buster | all five | shells it carries (Normal = a new player's kit) |
  | `firstShot` | 2.4-3.6 s | 1.4-2.4 s | 0.9-1.5 s | spotting and aiming before the first shot at a new target |
  | `gap` | 2.6-4.2 s | 1.2-2.5 s | 0.8-1.6 s | time between any two of its shots, on top of reloads |
  | `switchDelay` | 0.8-1.0 s | 0.6-0.9 s | 0.5-0.7 s | changing shell |
  | `minHold` | 6 s | 4.5 s | 2.5 s | keeps a chosen shell this long unless it is the wrong tool for the range |
  | `heavySpacing` | 9 s | 6.5 s | 4.5 s | between two heavy shells (reload 6 s or more: Railgun, Buster, Cluster) |
  | `maxInFlight` | 1 | 1 | 2 | its own shells in the air at once |
  | `aimError` / `missChance` | 13 m / 30 % | 9 m / 18 % | 4.5 m / 5 % | typical aim error / share of clearly-off shots (error ×2.2) |
  | `rangingShots` | 3 | 2 | 1 | first shots at a target are ranging shots (error up to ×1.6) |
  | `windFactor` / `leadFactor` | 0.2 / 0.3 | 0.7 / 0.75 | 1.0 / 0.95 | wind and moving-target correction |
  | `range` / `strafe` / `reposition` | 46-72 m / 0.55 / 1.2-2.2 s | 42-66 m / 0.8 / 0.9-1.6 s | 38-60 m / 1.0 / 0.6-1.2 s | fighting distance, sideways driving, extra moving after each shot |
  | `heavyBias` | 0.35 | 0.5 | 0.65 | chance to pick a heavy shell when one is ready |

  Each opponent also gets a seeded personality (gap ×1.0-1.3, reaction ×0.9-1.2, aim ×0.9-1.15, its own taste for
  heavy shells and fighting distance), so two opponents never fire in step. Measured with
  `node runtime/sim/live_balance.mjs 12` (a scripted player with average aim and the starting shells, 36 matches per
  challenge): the player wins about 100 % on Easy, 61 % on Normal, 31 % on Hard; median fight 52 / 70 / 51 s;
  opponents fire 14 / 19 / 23 shots a minute (before this change: 20 / 37 / 48, with up to 4 shells in the air and
  first shots at 0.02 s after GO).
- **Driving out of craters** (`LIVE_DRIVE` in `live_sim.js`): climbing costs at most 45 % of top speed; after 0.3 s
  pushing against a slope with little progress a dig-out assist gives 80 % of top speed and lets the tank take steeper
  steps for 1.2 s; a refused step becomes a slow crawl, never a dead stop; pulling the stick straight back from a
  standstill backs up (65 % speed) instead of pivoting first. Flat-ground driving is unchanged (tested against the
  previous build's exact path). Worst climb out of a crater made by five Buster shells, hull facing the wrong way:
  8.7 s before, 4.3 s after; with a shell landing next to the tank every 1.5 s, 23-30 of 32 climbs per pit were still
  trapped after 15 s before, all out within 5.9 s after.

---

## Online Room Server Setup (Cloudflare Worker + Durable Object)

Online timing, planning clocks, movement resolution, bot AI, ballistics, damage, terrain craters, seat reconnect tokens, and host handover run authoritatively in `runtime/sim/room_authority.js`, shared identically by:
- **Local Dev Server**: `server/dev_server.mjs` (`ws://127.0.0.1:8790/room/new` & `/room/:code`)
- **Cloudflare Durable Object Worker**: `worker/crater_kings_do.mjs` + `worker/wrangler.toml` (`CraterRoomDO`, one Durable Object per 4-character room code, matching ForgeFlow's `ffg_cfroom.js` architecture)

To run or deploy the Cloudflare Worker on an authorized target:
```powershell
cd worker
npx wrangler dev --port 8791
# When authorized to deploy:
# npx wrangler deploy
```
Clients served from `localhost` default to the local server (`?net=http://127.0.0.1:8791` overrides to a local `wrangler dev` instance).

---

## Automated Verification Suites

```powershell
# 1. Run all 5 headless deterministic verification suites (36 probes) in one command:
node runtime/sim/run_all_selftests.mjs

# (Or run individual suites:)
node runtime/sim/sim.selftest.mjs
node runtime/sim/room_authority.selftest.mjs
node runtime/sim/drive.selftest.mjs        # stuck/unstuck + replay-fidelity regressions (v11)
node runtime/sim/hazards.selftest.mjs      # fall damage + rust (v12)
node runtime/sim/economy.selftest.mjs      # payouts, anti-farm, prices, stat ceiling, online fairness, save migration (v12)
node runtime/sim/live.selftest.mjs         # Live battle: reload formula, shell parity, determinism, full matches, storm, matchmaking wait, crater escape, opponent pacing + balance
node runtime/sim/live_balance.mjs 12       # Live balance table: shots/min + damage/min per shell, fight length, win rate per challenge
python _harness/live_smoke_test.py         # Live battle + matchmaking in headless Chromium (desktop, phone portrait + landscape)

# 2. Real-browser Playwright verification (auto-allocates free local ports & uses hardware ANGLE WebGL):
python _harness/verify_stage1.py
python _harness/verify_online_and_stage3.py
```
