# Lane "runtime" — the new cast in the real game (2026-11-30)

Switch: URL `?cast=new` (new cast) / `?cast=old` or no parameter (old cast, the default).
`window.__FFG3D__.cast` = live state (`mode`, `bodies`, `classes`, `clips`, `standIns`, `fallbacks`,
`oldPath`, `errors`, `history`, `actors()`). To make the new cast the default: in `runtime/view/cast.js`
change `mode: _param === "new" ? "new" : "old"` to `mode: _param === "old" ? "old" : "new"`.

Resume / re-measure (rig Chrome on port 9888):
```
node tools/rig/launch.mjs newcast --port=9888 --size=1400x800 --force_high_performance_gpu
node tools/rig/boot.mjs --port=9888 --label=newcast --url="http://localhost:8788/games/colosseum/index.html?cast=new&rscale=1"
node tools/cast/ingame.mjs --port=9888 all            # attacks, loco, death, reactions -> tools/cast/ingame.json
node tools/cast/ingame_report.mjs                     # acceptance lines with worst cases (offline)
node tools/cast/ingame.mjs --port=9888 shots [slug..] # close looks -> qc/ingame_*.jpg ; python tools/cast/ingame_sheet.py
node tools/rig/watch.mjs --port=9888 --label=nc_duel --bout=g1 --n=16 --interval=1000 --when=fight ; python tools/rig/sheet.py nc_duel crop 4
node tools/rig/close.mjs --port=9888
```

## Done
- [x] `runtime/view/cast.js` (new): loader, `CastActor` driver, kit, hooks. Hooks in shared files:
      `view/bout.js` (import; `else if ((actor = spawnCastActor(fighter)))` in spawn; `if (a.isCast) { a.drive(f, dt); return; }`
      in `_driveAnimation`; `castEvent(this, e)` at the top of `onEvent`) and `boot.js` (import; the body preload line;
      `cast: CAST` on `__FFG3D__`). Nothing else in shared files; the sim is untouched.
- [x] Loading: body + the class's clips only, cached, bound by exact bone name (absent-bone tracks dropped, hips track
      scaled), body at scale 1, URLs stamped from the manifest / bodies.json records (`?r=<rev>.<size>.<frames>...`),
      index JSON fetched `no-cache`, shader + texture pre-warm before the bout.
- [x] Driver: guard / relaxed idle, turn-in-place steps, one locomotion clip at the speed of the ground with the pelvis
      turned for diagonals, a clip per attack direction timed to the sim damage tick (<= 1.5x, start offset), chained
      plain clicks as cut / backhand / finisher, block raise-hold-jolt-lower, parry beat, quick-steps, hit reactions by
      side and weight (never over his own swing), deaths by where the blow came from, victory, ceremony calls.
      Upper / lower body are separate action sets (walk under a raised shield, levelled trident while stepping).
- [x] After-clip layers: closed fists, per-frame sole clamp, foot lock in swings, left-hand IK for two-handed kit,
      hit jolt, gassed lean, corpse rest lift from the joints, helmet falls off at death.
- [x] Kit: sword under the guard in the right fist, shield on the left forearm, spear (new one-mesh hasta), trident,
      second sword, helmet (+ hidden scalp triangles). No old procedural armour on the new bodies.
- [x] Measured in the game (`ingame.json`, `ingame_report.mjs`), looked at (`qc/_ingame_<slug>.jpg`,
      `tools/rig/shots/nc_*/_sheet_*.jpg`).

## Still old under ?cast=new
- Beasts (panther, tiger, lion stand-in, bison), the warhorse and BOTH joust riders (old eques body seated on the
  horse: no riding clip in the new set), the title-screen / armoury showcase fighter, the crowd impostor bake.
- The paegniarius (tutor) has no body of his own: he wears the new murmillo body with the rudis clips.

## Stand-ins in use (all named in `__FFG3D__.cast.standIns`)
- The murmillo galea on every other helmet wearer (`HELMET_STANDIN` in cast.js) until the six helmets exist.
- `thrust_1h_shield` as the thrust of the no-shield one-handers (no `thrust_1h` yet).
- `shield_punch` (upper body) as the net cast; `taunt_chest_thump` as the salute; `taunt_battlecry` as the victory.
- Scissor holds a sica in the fist (no arm-blade prop).

## Open problems
- Attack slide left after the foot lock: the leaping overhead (0.40-0.42 m, it is airborne), great-sword combo
  first blow on the retiarius (0.37 m), axe combo second blow started cold (0.14-0.23 m), spin_low (0.33 m).
  The real cure is the sim lunge taking each clip's own travel (W02/W07).
- Forward deaths leave skirt cloth 0.09-0.14 m under the sand (it is weighted to the thighs); the bull's horns and
  mantle 0.22 m. The joints rest on the sand.
- Polearm classes walk and cut with great-sword clips; only guard, thrust and steps are polearm clips.
- The sim turns a sideways dodge into a back-diagonal (`cmd.moveZ || -cos(facing)` treats 0 as missing); the view
  plays the side step the player asked for.
- Intel-path frame numbers could not be taken cleanly on 2026-11-30: three other rig Chromes held 60-90 % of the
  Intel GPU (tools/rig/gpu_sample.ps1). Re-run `play.mjs --bout=c3` on a quiet machine.
