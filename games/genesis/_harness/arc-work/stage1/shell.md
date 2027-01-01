# Lane shell, stage 1 (continued 2027-01-01)
Status: 1 code done, proving; 2 code done, proving; 3 code done, proving; 4-7 open.

## 1. Opening fire (G2)
- sim/god/reach.ts: barren bound world gets firsts {fire-keeping, fire-making}, free once (state.ts field, optional).
- ui/opening.ts: every command's result is read; refused -> button stays with reason; farewell offers 'stay with them' (10x) first, 'let a century run' second; farewell stays 45 s, 3 s after a choice.
## 2-3. Lost worlds (B5), Kept only on commit (B10)
- ui/saves.ts: worldId per world, last 2 autosaves of 5 worlds, old 'auto' taken over, grouped panel, tx resolves on complete. app.ts adopts the loaded slot's world. styles.css .gn-save-world.
