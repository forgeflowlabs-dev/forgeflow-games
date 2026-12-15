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

## Fix pass after the critic (2026-11-30, later the same day) — all in `runtime/view/cast.js`, no shared file touched
Re-measure: the commands at the top, plus
```
node tools/rig/critic_cast.mjs --port=9888 --label=<name> --bout=<g1|g4|t2|t3|t4|c3> --interval=200 --probe ; python tools/rig/critic_sheet.py <name> 6 3 fight,verdict ; python tools/rig/critic_measure.py <name>
node tools/rig/_fx_strafe.mjs --port=9888 --bout=g1 --label=x ; python tools/rig/critic_strafe.py tools/rig/shots/strafe_x.json ; python tools/rig/_fx_worst.py tools/rig/shots/strafe_x.json
node tools/cast/fix_strip.mjs --port=9888 <attacker> <defender> <dir> [--dist=2.0] [--block] --out=<n> ; python tools/cast/fix_strip.py <n>     # film strip of one blow
```
- Ground fans: `quietVfx()` wraps `vfx.telegraph` / `vfx.cleaveArc` of the bout's vfx; under `?cast=new` they draw nothing.
  `?tele=all` or `__FFG3D__.cast.telegraphs = "all"` brings them back. OWNER DECISION PENDING (spec recommendation 5 said keep them).
- `_restorePose` / `_snapPose`: three's mixer writes a bone only when its value changed; on a held pose every post-clip
  layer accumulated frame after frame. Each bone found as the layers left it is put back to the clip value first.
- Polearms: every trident / spear blow is a thrust (`aim` = which side the point comes from); trident hit / stagger keep the
  levelled arms (`_armPin`); netman's guard = shaft across the body (`_polearmGuard`); one-handed spear keeps a spear line
  (`_spearAim`: the sword-and-shield wrist whirled it through 270 deg). HOOKS: authored `block_2h_polearm`, spear guard / thrust clips.
- Contact: `_separate` (hips and chests never drawn closer than 1.0 m foe / 0.9 m ally, feet stay planted), `_contact` /
  `_keepOut` (hands and shield out of the other man's trunk, arm IK with the hand's attitude kept), `_bladeStop` (a blow the sim
  will rule blocked stops on the plane of his guard; a sword is held there, a polearm's arm gives; rebound on the block event).
- Own blade: `_bladeClear` (out of his own head / neck / off his own board), `_kitGround` (no weapon end under the sand),
  `_kitFall` (weapon, second sword and shield drop flat on the sand at death), salute released at the first fight tick.
- Feet: `_footLock` now covers guard, walk, strafe, back-step, run, turn (clip plant windows; all-planted under ~0.4 m/s and
  while two leg poses cross-fade), pins on the ground plane, re-plants in a lifted arc when the body leaves the foot by 0.30 m
  or turns 0.6 rad over it, releases in a short arc. `_fresh()` = one world-matrix pass per frame, root included (the old code
  solved pins against last frame's root).
- Beasts: `_aimFor` / `_aimLow` (blade goes down at an animal in front); `tameBeasts()` re-lights a beast whose UNLIT texture is
  overwhelmingly blue (the panther) — STOPGAP until the repainted asset lands (then it does nothing).
- Bench: `ingame_page.js` `plantSlides` ends a plant at a re-plant arc and counts arcs as `resteps` (a lifted step is not a slide).

### Still open after the fix pass
- Shield EDGES can still touch the other man (only the shield centre is kept out); bodies doubled over in a mutual stagger overlap at head height.
- Scrum (c3): three attackers still crowd one man — sim spacing (W13); ally hips 0.78 m apart at worst.
- Corpse skin (skirt cloth, hands) 5-14 cm under the sand on forward deaths; the bull 22 cm. Kit is on the sand.
- Re-plant steps: ~2 per lunging blow on the bench (the sim lunge outruns the clip's own step — W02/W07).
- Walk-back / strafe swing feet skim at 5-6 cm (the mocap's own drag step); a 6 cm "planted" test still counts them.
- Intel-path frame times not measured (driver CPU 0.06-0.11 ms per fighter per tick on the bench).

## Lane A (2026-11-30, late): the kit, the animals, the thraex skirt, the lock-on
- Kit: every fighter of the new cast carries the Blender-made files of assets/props/kit (cast.js `kitPlan` /
  `loadKitPiece` / `kitObject`; the player's bought weapon and shield too; scutum blazon per armatura, the player's
  oxblood; round_bronze / cavalry boards; the netman's net bundle + belt pugio + net_drape over a caught man; the
  scissor's arm blade; the tutor's practice board; joust riders' contus + cavalry via `castRiderKit`).
  `__FFG3D__.cast.kitCoverage()` lists every weapons.js id -> piece; a missing file lands in `cast.kitMissing`.
  Two-handed hafts: `_secondHand` pulls the front fist onto the shaft line, turns the fist round it, re-solves;
  lets go while the grip is out of reach (`debug().kit.shaftGap`). The bull's arms cannot reach his axe haft in any
  gs clip (shoulder 1.1-1.2 m from the right fist, arm 0.59 m): his axe stays one-handed (open).
- Animals: bout.js BEAST_FILES (from roster BEAST_ROSTER.asset) / MOUNT_FILES, BEAST_CLIPS, BEAST_LENGTH,
  `registerBeast` (body drawn back so its nose is 0.55 m ahead of the sim point), running beasts face their path;
  actors.js `loadBeast(url, { keepPBR })`. The `tameBeasts` re-light is gone.
- Low aim at animals: `_aimLow` brings the sword arm down (IK, <= 0.55 m) as well as the wrist; `debug().lowAim`.
- Rig tools: tools/rig/la_look.mjs (close looks), la_kill.mjs (animal kill + corpse photos), la_swap.mjs (forced
  side swap), la_errs.mjs (page errors per bout), la_batch.sh, la_sheet.py; cam_side.mjs now measures off-axis.
