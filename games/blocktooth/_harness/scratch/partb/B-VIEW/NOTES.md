# B-VIEW notes (lane B-VIEW: src/render/*, src/titans/titanview.ts, src/audio/*, src/ui/*, src/game.ts)

Everything here is the VIEW side of ZONING DISPUTE. Solo is untouched: every VS branch is gated on `w.mode === 'vs'` /
`this.vsInfo` in game.ts, and every solo path keeps its pre-lane call sequence (single actor, single UltView, unfiltered
frames). The sim is never written from a view (the only sim calls are `stepWorldN`, `setViewSlot`, and the dev-only
`__BT__.vs.dev.*` helpers that mutate through `app.mutate()` like the solo cheats).

## How to get into VS

* Title: press **V** (pad Y) or click the VS PRACTICE chip -> select (titan, city, RIVAL BOTS level) -> match.
* URL: `?autostart=1&vs=1&titan=molo&biome=grideast&seed=1337&bots=regular` (`mode=vs` is accepted as an alias of `vs=1`).
* Test surface: `await __BT__.newVs({titan, biome, seed, bots})`, `__BT__.vs.state()`, `__BT__.vs.dom()`, and with `?dev=1`
  `__BT__.vs.dev.{jump, level, hp, ko, eliminate, teleport, near, tender, owe, end, view}` (src/testsurface_vs.ts).

## Files

| file | what |
|---|---|
| `src/titans/titanview.ts` | `TitanActor` = the old single-titan view; `TitanView` = seat manager (one actor per seat, cursor bound per seat, only that seat's events). Revive (EVICTED -> respawn) resets the topple lift; a respawn teleport snaps instead of gliding. The match winner plays the victory roar. |
| `src/render/perseat.ts` | generic one-view-instance-per-seat wrapper (used for UltView: every seat can roar at once) |
| `src/render/vsview.ts` | seat rings (seat colours, local seat double ring, CLEARED white flash, spawn-protection blink, crown gold ring), crown beam through buildings, CONDEMNATION cordon (world-space shader), PUBLIC TENDER pillar + ring, and `frame()` = the projected anchors for the DOM layer |
| `src/render/camera.ts` | VS framing: follows the BOUND seat; `vsBias` slides the look target toward near rivals; `vsWiden` multiplies the distance so every near rival + the own titan stay inside \|ndc\| 0.8 (widen fast, hold 2 s, shrink slowly, cap x2.4); `retarget()` glides between followed seats; other seats' hurt / rank / kit events never shake this camera |
| `src/render/fx.ts` | per-event seat routing (`useSeat`): each event is drawn with ITS seat's titan size / colours; `rivalHit` sparks (grey shove puff in OPEN HOUSE) |
| `src/audio/sfx.ts` | per-event seat voice (`seatVoice`), rivals' own-body cues are not voiced, `rivalHit` impact, phase stings, evicted / eliminated / respawn / crown / vsEnd / tender / ring cues |
| `src/ui/vshud.ts` + `vs.css` | phase bar + clock + next-phase line, 4 seat cards (standings order, EVICTED / OUT states, crown chip), KO feed, rotated minimap (rivals, tenders, power-ups, cordon, crown star; M enlarges), nameplates + edge arrows + the "tiny" pip, tender chips, NO CONTEST pops, phase banners, countdown, EVICTED / BACK IN stamp, OUTSIDE THE CORDON warning, spectate bar |
| `src/ui/rail.ts` | CARD RAIL (reads `w.pl.rail` + `w.upgrades.offer`; reports picks through onPick / onReroll) |
| `src/ui/vsend.ts` | front-page end card (standings from `PlayerVs.place` / winner + reversed `order`), REMATCH -> 10 s TITAN SWAP, LEAVE; `vsStandings()` is exported |
| `src/ui/select.ts`, `menus.ts` | VS PRACTICE chip on the title; the select screen re-skins in VS mode (perk row = RIVAL BOTS) |
| `src/core/input.ts` | `specPrev / specNext / mapToggle` actions (Q / E / M, pad LB / RB), CARD RAIL on the pad: LB = card 1, LT = card 2, BACK = card 3, X = reroll |
| `src/game.ts` | `startVs`, `vsStep` (stepWorldN with ONE human input quantised through net/proto.ts + the card byte), follow-the-killer / spectate state machine, `runVsEnd`, rematch |

## What the online lane (B-NET) must do to reuse this

* `App.vsStep` is the only place the human input reaches the sim. Online, replace the `stepWorldN(w, ins)` call by the
  session's confirmed frame (the app already feeds the DECODED word, card byte included).
* `VsMatchInfo` (src/ui/vstypes.ts) is the lobby's description of the seats (names, bot flags): fill it from the START
  message. `VsEndScreen.open({voteS: 15})` shows the 15 s rematch vote.
* The match result report (`forgeflow:vs_result` through net/portal.ts) is NOT sent from here (no VS filing in game.ts).

## Verification done (real Chrome, `vsd.py` daemon, own vite :5397, `--angle vulkan`; shots in `shots/`, all READ)

Against the REAL VS sim (B-VS / B-TITAN / B-WORLD hooks had landed): title chip + V key -> select (RIVAL BOTS row) -> COUNTDOWN
(5..1 + banner + opening card on the rail) -> OPEN HOUSE (phase bar, clock, next-phase line, nameplates, edge arrows) -> PUBLIC
TENDER chip + the boss plate re-skinned as a tender -> HOSTILE TAKEOVER banner -> KO feed (YOU EVICTED X, HEADLINE STOLEN, FRONT
PAGE) -> own eviction: camera holds on the killer, BACK IN n stamp, back on respawn -> FINAL NOTICE: cordon line + hatch + OUTSIDE
THE CORDON warning + red vignette, minimap ring -> elimination: stamp, spectate bar (Q / E cycle, M map) -> LAST CALL -> match end:
winner aftermath -> front-page end card (BOT chips, call-signs) -> REMATCH -> TITAN SWAP -> next city. CARD RAIL: click, keys 1/2/3,
R reroll, "+n QUEUED". 960x540, 1024x768, 1280x720, 1920x1080 layouts. A natural 11-minute match (`longrun.py`) ran to the end with 0
console / page errors. Solo: title, select, play HUD, modal draft and tabloid still go through the old paths (A/B in `ab/`).

## Not done / handoffs

* Civil Defense units get a seat-coloured RING under them (render/vsview.ts, from B-WORLD's `Enemy.tslot`), not a stripe on the model:
  a stripe needs `ai/enemyview.ts` / foemodels (B-WORLD's folder).
* `render/civilians.ts`: civilians still flee only from the VIEW seat's titan (cosmetic follow-up).
* Pickups (`Pickup.pslot`) and contract boards (`Objective.oslot`) are filtered per view seat in PickupView / ObjectiveView / MarkerView;
  the objective TRACKER panel is hidden in VS (the right column is the KO feed + minimap).
* No VS result report (`forgeflow:vs_result`) is sent from game.ts: that is the online lane + the portal bridge.
