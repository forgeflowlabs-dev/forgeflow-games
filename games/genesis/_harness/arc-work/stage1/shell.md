# Lane shell, stage 1 (continued 2027-01-01)
Status: 1 code done, proving; 2 code done, proving; 3 code done, proving; 4 proven in browser; 5 proven; 6 done (YAML parses, clean clone npm ci + tsc + detban pass; not run on GitHub); 7 built, proving.

## 1. Opening fire (G2)
- sim/god/reach.ts: barren bound world gets firsts {fire-keeping, fire-making}, free once (state.ts field, optional).
- ui/opening.ts: every command's result is read; refused -> button stays with reason; farewell offers 'stay with them' (10x) first, 'let a century run' second; farewell stays 45 s, 3 s after a choice.
## 2-3. Lost worlds (B5), Kept only on commit (B10)
- ui/saves.ts: worldId per world, last 2 autosaves of 5 worlds, old 'auto' taken over, grouped panel, tx resolves on complete. app.ts adopts the loaded slot's world. styles.css .gn-save-world.
Proof 1: tests/shell-opening-fire (4 seeds, bound, hearth <3 days); walk _harness/scratch/stage1-shell/walk/*.png with real clicks. 2-3: tests/shell-saves.
## 4-5. Card reset (B3), dead simulation (B4)
- ui/rescue.ts (new), main.ts graphicsLost/showFatal, index.html (#fatal, script-load error at once), simclient WorkerBackend heartbeat, saves.kept/rescue().
- Proof: fail.mjs: card 17 ms after loss, kept tick 43 = world tick, return shows same seed; worker closed -> card 11 s -> return; throw -> card; script blocked -> card 260 ms. tests/shell-failure.
- tests/ui-fixr3 fake store updated (autosave ids are per world now; list/del/setWorld added to the fake).
## 6. CI
- .github/workflows/genesis-check.yml: master, PR non-draft into master, by hand; build job + 4 test shards. games/genesis is not on master yet, so nothing fires until it is merged.
## 7. Auto + slow card
- render/quality.ts autoPick (name ceiling, probe with texture reads + 4x MSAA, pixels), gpuclass.ts B11 names, settings 'Auto: X', ui/slowcard.ts + shell.ts. Thresholds NOT calibrated on real hardware.
