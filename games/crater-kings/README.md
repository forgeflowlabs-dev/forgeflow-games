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
- If a match reaches the round limit, the winner is the tank with the larger share of its health left, not the one with the most HP.
- **Online rooms** pay no gold and every player uses the same base tank (`ECONOMY.online.upgradePolicy = "equalized"`). The server builds every tank itself and ignores any stats a client sends.
- **Existing saves**: the save key is unchanged. Everything a player owns is kept. Banked gold is converted once: 1:1 up to 300 G, then 1 G for every 4 G above that (4,000 G becomes 1,225 G). Converted players also get the Veteran's Brass livery and see a notice.
- New gold sinks: three cosmetic liveries at 800, 1,200 and 2,000 G. They change only the look and give no combat bonus.

## Match Modes & Rules

| Players | Default Mode | Secondary Option | Win Condition |
|---|---|---|---|
| **1 (Solo)** | Classic 1v1 against a rival (`Easy`/`Normal`/`Hard`) | Simultaneous Quick Duel | Destroy rival tank; 8-round cap tiebreak by remaining HP |
| **2 (Local)** | Pass & Play 1v1 | — | Alternating turns on one desktop; 8-round cap |
| **2 (Online)** | Classic 1v1 | Simultaneous Quick Duel | Destroy rival tank; 8-round/volley cap tiebreak by HP |
| **3 (Online)** | Simultaneous Free-For-All | — | Most damage dealt to opponents over 6 volleys (all stay on field) |
| **4 (Online)** | Simultaneous 2v2 | 4P Free-For-All | Eliminate opposing team or lead in team HP after 6 volleys |
| **5 (Online)** | Simultaneous 5P Free-For-All | 3v3 (+1 extra seat) | Same FFA opponent-damage scoring (or 3v3 team rules) |
| **6 (Online)** | Simultaneous 3v3 | 6P Free-For-All | Eliminate opposing team or lead in team HP after 6 volleys |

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

# 2. Real-browser Playwright verification (auto-allocates free local ports & uses hardware ANGLE WebGL):
python _harness/verify_stage1.py
python _harness/verify_online_and_stage3.py
```
