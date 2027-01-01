# Lane shell, stage 1 (continued 2027-01-01) — items 1-7 done; tsc and detban clean at hand-off

## 1. Opening fire (G2)
Was: a new (bound) world refused 'give them fire' (60 worship, 40 held) while the whisper said it worked.
- sim/god/reach.ts (lane play's file): ReachState.firsts on a bound barren world; teach of fire-keeping / fire-making free once each. sim/god/state.ts: optional field.
- ui/opening.ts: every command result is read; refused: button stays, reason shown. Farewell: 'stay with them' (10x) first, 'let a century run' second; stays 45 s, 3 s after a choice.
Proof: tests/shell-opening-fire (seeds 20260, 1, 2, 8, bound: hearth within 3 days); audit fire.ts: bound seeds lit in 2.0 / 1.2 days, no refusals; real-click walk _harness/scratch/stage1-shell/walk/01-11 (fire given, fire glows).
Tests updated: ui-opening-endspeed (century is now the second button), render-clocks (press by label, await the answer).
## 2. Lost worlds (B5)
- ui/saves.ts: worldId per world; last 2 autosaves of 5 worlds; old 'auto' record taken over in one transaction; ?load=auto still opens; panel grouped by world (name, year, MB, seed). app.ts adopts a loaded slot's world. ui/styles.css .gn-save-world.
Proof: tests/shell-saves; ui-fixr3 fake store updated (autosave ids are per world now).
## 3. Kept only on commit (B10)
- SaveStore.tx resolves on transaction complete, rejects on abort. Proof: tests/shell-saves (fake store aborts after request success).
## 4-5. Card reset (B3), dead simulation (B4)
- ui/rescue.ts (new), main.ts graphicsLost / showFatal, index.html (#fatal; script-load error at once), client/simclient.ts heartbeat (10 s silent in view; 120 s with a save/load/step/cmd in hand), saves.kept / rescue().
Proof (browser): card 17 ms after context loss; kept tick 43 = world tick; return: seed 111, tick 54, planet drawn. Worker closed: card after 11 s, return works. Worker throws: card. Script blocked: card after 260 ms. tests/shell-failure.
## 6. CI
- .github/workflows/genesis-check.yml: push to master, non-draft PRs into master, by hand; build job + 4 test shards (45->60 min limit).
Proof: YAML parses; clean clone + working files: npm ci, tsc, detban pass. NOT run on GitHub; shards not timed. games/genesis is not on master, so nothing fires until it is merged.
## 7. Stricter Auto + slow card (B1, B11)
- render/quality.ts autoPick: name ceiling, probe (texture reads + 4x MSAA) weighed by window pixels, probe only lowers; Apple M3+/Pro/Max always Ultra, M1/M2 base High. gpuclass.ts: 780M/890M/Arc integrated/Adreno X1. ui/settings.ts 'Auto: High'. ui/slowcard.ts, ui/shell.ts.
- Saved choice untouched except by the player's click on 'Try ...'.
Proof: tests/shell-auto, gpuclass; browser: probe runs on real GL (no GL error), card 'The picture is running at 2 frames a second on Medium.', Try Low saves low. NOT seen in browser: the 'Auto: X' settings label.
NOT calibrated: the new probe's thresholds (1.2 / 5 / 22 ms per MP) on any real card; Safari hides the Apple chip name.

## New or changed player-facing sentences
- They have fire. Stay with them, or leave and come back in a hundred years. / stay with them
- It did not happen. (only if a refusal has no words)
- ... The last two of each of your five newest worlds stay. (autosave note)
- Five worlds are kept on their own. The autosave of <world> made way; named saves stay.
- "<world> · year N · X MB · seed S · this world" (group heading)
- The graphics card was reset / Keeping your world… / Your world is safe. / It could not be kept just now. Your world was kept N ago. / Return to it
- The world went still / the simulation stopped / Your world was kept N seconds ago. / This world had not been kept yet. / Your world was kept. You can return to it. / Details / Copy / Copied / Begin a new world / Try again
- the game did not download / The game did not download. Check your connection and try again.
- Auto: Low|Medium|High|Ultra
- The picture is running at N frames a second on <Preset>. / Try <Preset> / Keep <Preset>

## Risks for other lanes
- Autosave ids are 'auto-<world>-...' now; code or tests that look for id 'auto' in list() must use isAutoSlot.
- src/client/simclient.ts: WorkerBackend exported; a worker call over 120 s would be taken for death.
- _harness probes with ?gpunote=off still show the software notice (use gpunote=0).
