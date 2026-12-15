# Colosseum: Sands of Glory — Combat Direction

Written 2026-11-30 by the combat designer lane. Read-only on code and assets; this file is the only output.

**How to read the evidence tags.** `file:line` = read in the working tree on 2026-11-30. `audit §n` = the measured audit of 2026-11-29 (`deliverables/audits/colosseum-2026-11-29/audit_text.txt`). *(inferred)* = my reasoning from the code, not a measurement. `runtime/boot.js` is being edited by fix 1 while this is written, so boot.js is cited by function name with the audit's v62 line numbers; the other files were stable when read.

**Built on, not re-specified:** fix 1 (render budget), fix 2 (a kill drops the body and ends hit-stop), fix 3 (lighting), fix 4 (camera angle wrap + shoulder offset, fighters held ~1.3 m apart with lunges closing the gap), fix 5 (attack on mouse-down, no input leaking through pause, drawing between sim steps), and the new cast (eleven Mixamo-rigged bodies + shared moveset under `tools/cast` → `assets/cast`).

**All numbers below are first-pass design targets.** They are chosen to sit inside the measured rails in `pipeline/knowledge/GAME_DOCTRINE.md` §2 and they are settled only by the persona probes in section 8. Where a number depends on a clip nobody has measured yet, it says so.

---

## 1. Why it is not fun today

In order of weight.

### 1.1 You cannot see a fight
- The default attack does not swing. A click with no direction resolves to HIGH and plays `cleave`; a thrust and every polearm blow play `thrust` (`view/bout.js:528-529`). Measured hand travel: cleave 0.09 m, thrust 0.24 m, against 1.25-1.31 m for the two real slashes (audit §5 item 2). The strike frame is a man with his arm out sideways (`evidence/report_images/strike_frame_tpose.jpg`).
- Blades are pinned upright by the pose layers in nearly every state (`view/actors.js` `_guardPose` / `_swordGuard`; audit §5 item 4: within 30° of vertical in 16 of 16 samples).
- A killed man does not fall: `_stepFighter` returns for dead fighters before hit-stop is counted down (`sim/combat.js:341-345`, set at `:989-990`, kill at `:1004`), and the view freezes any fighter in hit-stop at 4% speed (`view/bout.js:354`). The corpse stands through VICTORIA (`corpse_standing.jpg`).
- Every hit reaction is one 4.7 s clip squeezed into 0.20-0.42 s (`view/bout.js:642-655`). It has no direction and no strength, and it erases the victim's own swing.
- There is no guard stance and no side-step: all close footwork is the forward walk or run, reversed for backpedalling (`view/bout.js:610-616`). Fighters "run on the spot" against each other (audit App. A).

The loop "I pressed, I saw my blade travel, I saw him react" does not exist. Nothing else matters until it does. The new cast is the cure; sections 4 and 6 say how its clips must be driven.

### 1.2 There is no measure, so there is no footwork
- Two bodies settle 0.84-1.04 m apart (audit §5 item 4) because the only floor is the collision radius, 0.42 m each (`sim/combat.js:174`), the lunge carries the attacker in to 80% of reach = 1.08 m for a gladius (`:82`, `:588`), the AI walks straight in until it is inside `reach × 0.95` and swings from there (`sim/ai.js:370`, `:404`), and its circling only pushes out below `reach × 0.65` = 0.88 m (`sim/ai.js:425`).
- Move speed is 4.4 m/s unarmoured (`data/weapons.js:358`) and anything over 2.4 m/s plays the run (`view/bout.js:613`). At that speed the whole reach of a gladius is crossed in 0.3 s, so "in range / out of range" is never a decision a person can make.
- Once in contact nobody has a reason to leave it. A duel fought inside each other has no approach, no retreat, no whiff and no punish.

### 1.3 The opponent does not duel, and walking forward and clicking wins
- The audit's bot (walk in, attack on cooldown, random defence) won every early bout it fought actively in 7-23 s and reached the second rank in three wins (audit §2, App. B).
- Attacking is free. A gladius swing costs 12 stamina (`data/weapons.js:42`); regeneration is 17/s in idle and recover (`data/weapons.js:361`, `sim/combat.js:350-356`), so the 1.01 s recovery alone returns 17. Stamina never limits offence *(inferred from the numbers)*.
- A whiff or a blocked swing cannot be punished by a guard press: blocking is allowed during the whole of RECOVER (`sim/combat.js:470-472`).
- Tiro opponents block 25% of swings, dodge 8%, and take the punishing option 15% of the time (`sim/ai.js:38`). Four clean gladius hits (26 damage, `data/weapons.js:39`) end a 100 hp thraex, and a head hit multiplies by 2.1 (`data/weapons.js:316`).
- The AI's "break" between bursts is a fixed guard held on the HIGH line while circling at contact distance (`sim/ai.js:358-366`). It does not step out, does not threaten, does not bait.

### 1.4 One verb, wearing four costumes
- "Heavy" does nothing: `input.js` sets `heavy` and forces the direction to HIGH (`core/input.js:312`, `:333-334`, `:353`), and no line of `sim/combat.js` reads `cmd.heavy` (grep: zero matches; only the joust reads it, `sim/match.js:429`). The audit's reviewers reached the same conclusion (audit §3 input table).
- A chain is not a chain: consecutive hits add 9% damage each (`sim/combat.js:947`) and play the same clips at the same timing. Only the paired blades shorten their recovery (`data/weapons.js:150`).
- Direction comes from the movement keys relative to the enemy (`core/input.js:319-335`): to cut left you must be walking left; to thrust you must be walking into him. Direction fights footwork for the same four keys.
- Direction barely matters for defence. A scutum covers all four lines and a parmula three (`data/weapons.js:169`, `:175`). Where it does matter it hurts: a parry requires the guard direction to match (`sim/combat.js:803-811`), and guard direction also comes from the movement keys (`core/input.js:337-348`). So a human parry means reading a small HUD glyph and pressing the right movement key plus block inside 0.19 s. The AI's guard is matched by construction (`sim/ai.js:255`). The game's one skill verb is, in practice, the AI's alone *(inferred)*.
- No kick, no shield bash, no way to open a guard except emptying its stamina.

### 1.5 The camera and the mouse work against the player
- The camera is automatic. It sits on the line through the player and the nearest foe, so the player's back covers the opponent (`view/bout.js:1036-1078`; audit App. B). Mouse movement is recorded (`core/input.js:150-155`) and read by nothing during a bout (grep of `boot.js`; `CombatCamera.update` takes no input). The owner's standing bar is free mouse-look.
- The target is always the nearest hostile (`boot.js` `stepSim` and `updateCamera`, v62 :889-898, :966-978). In a group the player cannot choose whom to fight.
- A 16° change of bearing produced 344° of camera travel (audit §5 item 4). Left click fires on release: 117-171 ms against 13 ms on the keyboard (`core/input.js:82-94`; audit §3). Fixes 4 and 5 cover these.

### 1.6 A bout has no shape
- Being hurt changes nothing a player can see. Wounds slow the legs and the arm in the sim (`sim/combat.js:233`, `:631`) and attach dark patches (`view/bout.js:94-110`); stance, speed of play, crowd and opponent behaviour do not change.
- The ending is not a moment. Health reaches zero, `_kill` fires (`sim/combat.js:1024-1033`), and only then `_decide` rolls a hidden die for "spared" (`sim/match.js:610-622`). The roll changes a banner word when the player loses and nothing else: `sim/inventory.js` never reads `spared` (grep: zero matches). The finisher clip is overwritten in the same tick (`view/bout.js:463-469`, `:931-944`; audit App. A). There is no yield, no appeal, no decision, no crowd verdict.
- The crowd is a number. `crowdFavour` drifts toward a health-based target (`sim/match.js:450-452`) and pays out at settlement; during the bout the crowd answers with one scalar `crowd.react(x)` (`view/bout.js:862`, `:893`, `:954`).
- The walk-in and salute last 6.6 s (`sim/match.js:39`) and cannot be skipped; the fights the audit timed lasted 7-23 s.

### 1.7 Group fights and beasts are unreadable
- Seven fighters, no team marks, every non-player hit coloured as damage to you (audit backlog; `melee7.jpg`).
- Threat glyphs are drawn for every hostile swing, including swings aimed at someone else (`sim/match.js:744-749`).
- Beasts are silent and use stand-in clips: the tiger's death is "Eat", the panther's is "sits" and it has no attack clip (`view/bout.js:74-75`); the panther renders cyan (audit backlog).

### 1.8 What is right and must survive
Deterministic fixed-step sim driven only by commands (`sim/combat.js:8-12`); same-tick hit feedback; ground telegraphs drawn from the real hitbox and timing (`view/bout.js:781-795`); the 0.35 s input buffer (`boot.js` `stepSim`); attack tokens in group fights (`sim/ai.js:476-536`); attack-cancel into guard as a feint (`sim/combat.js:454-458`, `sim/ai.js:213-223`); guard-break as a state with the breaking blow landing (`sim/combat.js:881-917`); the net with its counters (`sim/combat.js:117-131`); swing cycles anchored to measured human motion (`data/weapons.js:21-35`).

---

## 2. The target fight

Two men, two metres apart, each able to kill the other with one step. Everything is decided by who takes that step, when, and what the other man does about it.

### 2.1 The first ten seconds
| Time | What happens | What the player decides | What tells him it worked |
|---|---|---|---|
| 0-2 s | Horn. Both drop into guard: weapon forward, shield up, knees bent. They close at a walk to about 2.1 m and stop. | Walk in or wait. | Feet plant with each step; the camera settles over the right shoulder with both men in frame and a visible strip of sand between them. |
| 2-6 s | Circling. The opponent drifts sideways, shuffles in and out of range, lifts and lowers his guard. | Which way to circle; whether to step in. Stamina is full for both. | His shuffle-in is a visible half-step. The crowd is a low murmur. |
| 6-8 s | Someone commits: a step-and-cut from 2 m. | Attacker: light (safe), thrust (longer, narrower) or heavy (slow, crushing). Defender: keep the guard up, step out, or go for the parry. | The step covers the gap; the blade travels; the fan on the sand fills as it comes. |
| 8-10 s | Resolution. Steel on wood, or steel on flesh, or air. | Continue the chain, or stop and cover. The defender: answer now, or reset. | One clear outcome, each with its own sound, body reaction and crowd answer (section 6). Then both are back at 2 m. |

Time to first landed hit, target: 6-15 s. Today it is under 3 s.

### 2.2 A full exchange
1. **Entry.** A steps in with a light cut. The step is the tell.
2. **Guard.** B takes it on the shield. A's blade rebounds; B loses 5-8 stamina; A cannot raise his own guard for 0.25 s.
3. **Choice.** A may click again for the second cut. B may answer with his own cut: if A is chaining, B's blade arrives inside A's wind-up and interrupts it. If A stopped and covered, B's answer is blocked and the turn passes back. This is the conversation of the fight: *blocked means it is your turn*.
4. **Parry.** B presses guard just before A's blade lands: a ring of steel, A's arm is thrown wide, A reels for 0.7 s.
5. **Riposte.** B clicks: a fast thrust that A cannot stop. First blood. The crowd answers.
6. **Break.** Both step out past 2.5 m. Stamina returns. Circle again.

An exchange lasts 2-4 s; the break 2-3 s. Target: 8-16 exchanges per duel.

Other shapes the same rules produce, all intended:
- **Whiff punish.** A swings from too far; B was a step out of range; A's recovery is long; B steps in and thrusts.
- **Opening the turtle.** B never drops his guard. A walks into kick range and boots the shield aside; B staggers with his guard open; A's heavy lands.
- **Side-step.** A winds up a heavy. B steps left as it comes down; the blade buries itself in the sand; A is stuck for an extra third of a second.
- **Feint.** A raises a heavy, sees B start his side-step, cancels into guard and cuts B as he lands.
- **Spent.** A throws three chains without a break and is gasping: slower arms, slower feet. B presses.

### 2.3 The turn, when someone is hurt
At 30% health a fighter is **wounded**:
- He holds the wound, stoops and limps (Male Injured set). Blood runs down the body and drips a trail on the sand.
- He is 25% slower on his feet, winds up 10% slower and regains stamina 20% slower.
- The crowd rises: a rhythmic chant replaces the murmur. The first wounding blow gets the shout "HABET!" ("he's had it").
- The healthy fighter's AI presses: shorter breaks, more heavies, kicks at the guard. A wounded AI turns counter-fighter: guard up, back-pedalling toward open sand, waiting for the parry.
- The wounded man is not helpless. Every tool still works and one parry-riposte swings it back. Lead changes are a target metric.

### 2.4 The ending
1. The blow that takes a fighter to zero does not kill him in a duel. He goes **down**: weapon lowered, on his haunches, one hand raised — *ad digitum*, the attested appeal (`data/roster.js:28-30`, `:273-279`).
2. The referee's horn. The fight stops. The camera drops low beside the winner, the editor's box in the background.
3. **The crowd rules.** They have watched the loser: how much he hurt you, how long he lasted, whether he parried or cowered. A meter swings to MISSIO (let him go) or IUGULA (cut his throat), and the editor's hand shows it.
4. **The winner chooses**, four seconds: attack = the killing stroke, guard = lower the blade. Obeying the crowd pays a bonus; defying it costs purse.
5. **Kill:** one stroke, timed, with hit-stop, slow motion, the body falling away from the blade, the roar and a wave round the stands. **Mercy:** the winner turns to the box and raises his sword; the loser bows his head; applause.
6. If the player is the one down, he watches the same verdict fall on him.

Group fights, beasts and survival waves do not stop for a verdict; only the last opponent of a bout gets one (section 7).

---

## 3. Controls

### 3.1 Decision: drop the four attack directions and the directional guard
Replace "four directions chosen with the movement keys" with **three attack classes chosen by button and distance, plus a guard-breaker**.

Reasons:
1. The owner's bar is free mouse-look. The mouse cannot be both the camera and the attack direction, and the movement keys cannot be both footwork and direction once footwork matters (1.4).
2. Direction does not earn its complexity today: shields cover every line, and the one place it bites makes the parry unreachable for a human (1.4).
3. A phone has no spare input for it.
4. The clips on disk do not form four clean, readable lines per weapon. They do form distinct classes: short cut, long thrust, big overhead, kick. Class is readable from the body at 5 m; "left versus right" is not.
5. The depth that direction promised is delivered by measure, timing and the guard / attack / kick triangle instead (section 4).

What survives of direction: every move carries a `side` (left-to-right, right-to-left, overhead, straight) used only for picking the hit reaction, the blood direction and the hit zone. `attackDir` / `blockDir` stay in the command struct for compatibility and stop being a gate.

Published copy that says "directional combat" must be reworded ("weighted, timing-based duelling"). That is an owner decision (list at the end).

### 3.2 Keyboard and mouse
| Action | Input | Today | Change |
|---|---|---|---|
| Move | W A S D / arrows, camera-relative | same | Near an enemy you move in guard stance (walk, strafe, back-step); away from enemies you run. No sprint key. |
| Look | Mouse (pointer lock) | mouse unused | **New.** Free orbit around the player. Soft lock keeps you facing your target; see 3.4. |
| Light attack | LMB press, or J | LMB fires on release | Fires on press (fix 5). Each further timed click continues the chain, up to three. One click = one attack; holding never repeats. |
| Thrust | Move toward the target (within 45°) + LMB / J | same rule (`core/input.js:329`) | Kept. It is the only "direction" left, and the bout prompt already teaches it. Replaces the light at that point of the chain and ends the chain. |
| Heavy | Hold LMB 160 ms, or K | hold-release 300 ms / K; does nothing special | **Now real.** A press still held 160 ms later upgrades the swing in progress to the heavy. K throws it at once. |
| Guard | Hold RMB or Shift | same | No direction needed. Covers the front arc. |
| Parry | Press guard within 0.19 s before the blow lands | needs matching direction | Timing only. |
| Feint | Press guard during your own wind-up, before the commit point | exists | Kept; commit point defined in 4.4. |
| Quick-step | Space + A/D (side), S or neutral (back), W (step in) | Space = 3.6 m "roll" | A short side-step. Evades thrusts, heavies and kicks. |
| Kick / shield bash | E | — | **New.** Opens a guard. |
| Net / taunt | Q | net only, trident kit | Trident kit: net. Any other kit: play to the crowd. |
| Switch target | R, or mouse wheel click | — | **New.** Only matters with more than one enemy. |
| Verdict | LMB / J = strike, RMB / Shift = spare | — | **New.** |
| Pause, armoury, fullscreen, mute | Esc, Tab (between bouts), F, M | same | Unchanged. F and M belong to the shell; do not bind them. |

For existing players: movement, LMB attack, RMB/Shift guard, Space, J/K, Q, Esc and Tab all still do what they did. The losses are side cuts chosen with A/D and the directional guard.

Saved binds: `colosseum_binds` (`core/input.js:177-183`) keeps its name and shape. New actions (`kick`, `target`, `taunt`) are added to `DEFAULT_BINDS`; an old save merges over the defaults and keeps loading. New settings use new keys (`colosseum_cam_sens`, `colosseum_cam_invert_y`, `colosseum_cam_assist`, `colosseum_block_toggle`); none is renamed.

### 3.3 Touch
The game already owns a touch layer (`core/input.js:97-149`: left half stick; right half tap = attack, hold 220 ms = guard, flick = dodge). That mapping cannot give a parry (the guard arrives 220 ms late), a heavy, or a kick. Replace the right half:

| Control | Where | Behaviour |
|---|---|---|
| Stick | left half, floating | Move (unchanged). |
| ATTACK | large, bottom-right | Tap = light / chain. Hold 160 ms = heavy. With the stick pushed toward the enemy = thrust. |
| GUARD | left of ATTACK | Held = guard, from the first touch frame. Press timing = parry. |
| STEP | above ATTACK | Quick-step in the stick's direction (back if neutral). |
| KICK | small, above GUARD | Kick / bash. |
| NET or CROWD | small, top of the arc | Net with a trident kit, otherwise taunt. |
| TARGET | small, shown only with 2+ enemies | Next target. |
| Look | drag anywhere else on the right half | Orbit. |

On touch, camera assist defaults to "strong", so a phone player never has to drag to keep the opponent in view. Minimum target 64 CSS px, 12 px gaps, inside the safe area, landscape. At the verdict, ATTACK and GUARD are relabelled STRIKE and SPARE.

The shell's universal overlay (`game_controls.js`) must not draw a second stick: set `GAME_CONFIG.touch = false` in `index.html`, or add a `"colosseum": "native"` profile. Whether it double-draws today is unverified (unknowns).

Gamepad keeps its mapping (`core/input.js:299-316`) and gains right stick = look, RB = kick, R3 = target.

### 3.4 Camera and lock
- **Rig.** Orbit around the player. Distance 4.6 m in a duel, 5.8 m with three or more hostiles within 8 m. Pivot at 1.45 m, shoulder offset 0.55 m right (fix 4). Pitch −5° to +55°; the camera never goes below the sand. Mouse 0.0022 rad per count at sensitivity 1.0, range 0.3-3.0, optional invert-Y.
- **Soft lock.** A target is always selected while hostiles live: at bout start the nearest; afterwards it changes only when the player presses switch, the target goes down, or the target has been over 9 m away for 1.5 s with another hostile within 4 m. This hysteresis replaces "nearest every tick".
- **Body.** While locked the body faces the target at the sim's turn rate. Movement is camera-relative; because the body faces the target, A/D circle him.
- **Assist.** If the mouse has been still for 0.6 s and the target is more than 25° off screen-centre, the camera eases its yaw toward "target 12° left of centre" at up to 2.2 rad/s. It never moves the camera while the mouse is moving and never during the verdict. Setting: off / normal / strong (strong: 0.2 s, 15°, 3.5 rad/s).
- **Attacks aim at the target**, not at the camera centre.
- **Pointer lock.** Requested on the first click on the canvas in a bout and on the Resume click. Esc releases it and pauses (existing handler). If the lock is refused twice, show "Mouse capture blocked — click the game or reload", switch assist to strong and carry on. Must be verified inside the portal iframe on the real site, not only at the CDN URL (GAME_DOCTRINE §6).
- **Moments.** Parry: 4% push-in for 0.25 s. Heavy hit: shake (scaled by the new Shake setting, 0-100%). Down and verdict: scripted low two-shot. Kill: 20° slow orbit during slow motion.

### 3.5 Buffering and windows
| Window | Value |
|---|---|
| Attack buffer (a press while you cannot attack fires on the first valid tick) | 350 ms (kept, GAME_DOCTRINE §2) |
| Chain window (next click continues the chain) | from the strike to 550 ms into recovery; earlier clicks are held by the attack buffer |
| Hold-to-heavy | press still held at 160 ms (10 ticks) |
| Quick-step buffer | 300 ms |
| Parry window | guard pressed no more than 190 ms before impact (`FEEL.parryWindow`, kept) |
| Parry re-arm | guard must have been up for 350 ms before a press can parry |
| Missed parry tap (pressed and released inside 300 ms, nothing arrived) | 6 stamina |
| Guard pressed during a committed window | honoured on the tick the window ends |
| Pause, resume, menus | all buffers and pressed edges cleared (fix 5) |

---

## 4. Rules and numbers

### 4.1 Measure
All distances are centre to centre.

| Name | Value | Meaning |
|---|---|---|
| Rest floor | 1.30 m | Two fighters who are not attacking are never closer (fix 4). |
| Attack floor | 1.05 m | An attacker may step this close between wind-up and 0.2 s into recovery; the separation solver then eases the pair back to 1.30 m at up to 1.2 m/s. |
| Strike range | weapon reach × class factor | Distance at which this attack connects on the strike frame. Light 1.07, third light 1.10, thrust 1.22, heavy 1.11; kick fixed at 1.20 m. |
| Lunge | per class, capped | Ground the attacker covers during wind-up. Light 0.55 m, third light 0.65, thrust 0.90, heavy 0.95, kick 0.45, riposte 0.60. |
| Threat range | strike range + lunge | How far away an attack can start and still land. |
| Engagement radius | 5.0 m | Inside it you are in guard stance; outside it you run. |

Gladius (reach 1.35 m): light strikes at 1.44 m and threatens to 1.99 m; thrust 1.65 / 2.55 m; heavy 1.50 / 2.45 m; kick 1.20 / 1.65 m.

Bands for a gladius-class duel:
- **Out:** beyond 2.7 m. Nothing reaches. Recover here.
- **Measure:** 1.8-2.7 m. Lights need the full step; thrusts and heavies reach. The duel lives here.
- **Close:** 1.3-1.8 m. Everything lands and kicks reach. Nobody should stay here.

Rest distance an AI holds = its opponent's light threat range + 0.10 m (2.1 m against a gladius, 1.9 m against a sica, 2.4 m against a spatha). Polearm fighters hold their own thrust strike range + 0.3 m (hasta 3.2 m, trident 3.5 m) and deal half damage with no stagger inside 0.55 × reach.

The probe's reach invariant (`tools/probe_combat.mjs`, section 8 of that file) is restated as: **attack floor < 0.95 × the shortest strike range of any move in the game** (1.05 < 1.14). The rest floor is no longer the binding number.

### 4.2 Footwork
Speeds are multiplied by the fighter's load factor `mob.moveSpeed / 4.4` (1.0 naked to 0.65 fully loaded; `data/weapons.js:358`), then by the existing exhaustion (×0.62), leg-wound and net multipliers.

| State | Speed |
|---|---|
| Guard stance, forward / strafe / back | 1.9 / 1.6 / 1.5 m/s |
| Guard held | ×0.7 (today ×0.45, `sim/combat.js:599`) |
| Recovering from an attack | ×0.6 (kept) |
| Wounded | ×0.75 |
| Run (no hostile within 5.0 m) | 3.8 m/s; eases to stance speed over 0.25 s on entering the radius |
| Quick-step side / back / in | 1.9 m / 1.6 m / 1.4 m in 0.36 s, scaled by `mob.dodgeDistance / 3.6` |

The stance speeds are chosen to match Mixamo walk and strafe clips at close to 1× playback, so feet plant. They are confirmed or corrected from the measured clip speeds in W02.

### 4.3 How the sim moves a fighter with the clip's ground travel
1. **Tooling.** For every clip the cast pipeline writes into a manifest: duration, loop flag, strike time(s), root travel over time projected on the facing axis (8 samples), travel at the strike, travel at the end, foot-contact times, `side`, and whether root motion was stripped. Clips ship **in place** (root XZ removed); the sim owns all displacement, which keeps the sim deterministic and free of the scene library.
2. **Generated table.** `runtime/data/moves.js` is generated from the manifest. Numbers only, importable by the headless probes.
3. **Step size.** At the start of wind-up: `step = clamp(distance − 0.92 × strikeRange, 0, lungeCap)`; with no target, `0.6 × lungeCap` straight ahead. `lungeCap` is the smaller of the design value in 4.1 and 1.3 × the clip's own travel at the strike.
4. **Step shape.** Position during wind-up follows the clip's curve: `offset(t) = step × curve(t / windup)`. The foot leaves and lands when the clip's foot does.
5. **Slide budget.** If `step / clipTravelAtStrike` is outside 0.5-1.3 the probe fails and the move's numbers are wrong.
6. **Facing.** Turning is damped to 0.35× during wind-up (kept, `sim/combat.js:621-623`). For thrust, heavy and kick, facing locks at 60% of wind-up.
7. **After the strike.** The clip's recovery plays; the solver eases the pair back to the rest floor; the view blends to guard stance with the back-step weight taken from actual velocity.

### 4.4 Attack phases and the moveset
Base numbers are for the gladius. Every other weapon scales wind-up and recovery by `weapon.windup / 0.39` and `weapon.recover / 1.01`; skill and arm wounds multiply on top as today (`sim/combat.js:628-632`).

| Move | Wind-up | Active | Recovery | Cannot guard or step for | Damage × | Stamina | Guard damage | Notes |
|---|---|---|---|---|---|---|---|---|
| Light 1 | 0.34 s | 0.10 | 1.06 (0.25 if chained) | 0.25 s | 0.80 | 10 | 8 | arc 0.62 rad |
| Light 2 | 0.30 | 0.10 | 1.06 (0.25 if chained) | 0.25 | 0.90 | 10 | 8 | return cut |
| Light 3 | 0.42 | 0.12 | 1.10 | 0.45 | 1.25 | 14 | 12 | staggers on a clean hit |
| Thrust | 0.40 | 0.10 | 0.95 | 0.40 | 1.00 | 12 | 10 | arc 0.30 rad; existing armour pierce; ends the chain |
| Heavy | 0.75 | 0.14 | 1.05 | 0.60 | 1.80 | 22 | 26 | arc 0.45 rad; cannot be interrupted after 50% of wind-up; staggers |
| Kick / bash | 0.30 | 0.08 | 0.70 | 0.35 | 4 flat | 10 | — | cannot be blocked or parried; no hyper-armour |
| Riposte | 0.22 | 0.10 | 0.80 | 0.30 | 1.30 | 6 | — | only within 0.9 s of your own parry; cannot be interrupted |

- **Chain.** Light 1 → Light 2 → Light 3. A thrust or a heavy may replace the second or third and ends the chain. Maximum three (paired blades: four, keeping `comboBonus`).
- **Rhythm against the doctrine rail.** A single light is a 1.50 s cycle, the fast edge of the 1.5-2.5 s band the doctrine measured. In a chain, impacts land at 0.34, 0.99 and 1.76 s and the tail runs to about 3.0 s: three blows per three seconds, against the "seven in three seconds" the doctrine recorded as unplayable. The exchange stays the unit of the fight.
- **Commit points.** A guard press cancels your own light or thrust before 50% of wind-up and a heavy before 60% (the feint). Stamina is not refunded; 0.2 s before the next attack.
- **Whiff.** An attack that touches nothing adds 0.15 s to recovery and to the committed window.
- **Blocked.** The attacker goes straight to recovery; the committed window is the defender's turn.
- **Hold-to-heavy.** The press starts Light 1 at once. If still held at 160 ms the move converts: total wind-up 0.75 s from the original press, stamina topped up to 22, the `swing` event re-emitted with `upgrade: true` so telegraph, sound and AI re-read it (AI reaction latches are keyed by swing id, `sim/ai.js:225-251`, so the id must change).

**Lining the blade up with the damage.** Each attack clip is cut at its strike time into a wind-up part and a recovery part.
- The wind-up part is played so the strike frame lands on the tick the sim opens ACTIVE: rate = clip strike time ÷ (sim wind-up + one tick).
- Rate is clamped to 0.75-1.35. If the sim wind-up is shorter than the clamp allows (high Skill, `sim/attributes.js:259`), start the clip later in its own timeline — trim the anticipation, never speed up the swing. If longer, hold the first pose.
- The recovery part plays at 0.6-1.6×; if it ends early, blend to guard stance while the sim finishes RECOVER.
- Move wind-ups in `moves.js` must be within ±15% of the chosen clip's natural strike time. If a clip does not fit, pick another clip or change the number.

### 4.5 Guard, parry, quick-step, kick
**Guard**
- Front arc ±60° (kept, `sim/combat.js:780`). Stops lights, thrusts and heavies. Does not stop the kick.
- Stamina lost = the move's guard damage × `(1 − 0.35 × shield stability)` with a shield (scutum ×0.65, parmula ×0.83), or × 1.5 on a bare weapon, where a thrust or heavy also lets 25% of its damage through.
- Stamina regenerates at ×0.35 while the guard is up (kept).
- Guard break at zero stamina, mending at 25% (kept): reel for 1.0 s and the breaking blow lands at half damage.
- Shield integrity and the sica's 35% rim bypass are kept; the bypass now beats a block only, never a parry.

**Parry**
- Guard pressed no more than 0.19 s before impact, with the re-arm rule. Works with shield or blade. No stamina cost.
- Attacker reels 0.7 s (1.0 s if the parried blow was a heavy). Defender gets the 0.9 s riposte window.
- The player's riposte is now a real move. Today only the AI is handed poise for it (`sim/ai.js:303-310`).
- The Skill attribute and the "duelist" trait keep scaling the window.

**Quick-step**
- 18 stamina; a second within 1.0 s costs 26.
- A step begun anywhere inside the wind-up of a thrust, heavy or kick evades it. This is the rule already measured as honest for beasts (`sim/combat.js:749-767`), extended by attack class. The attacker over-commits: +0.35 s recovery.
- Against lights the step has 0.12 s of invulnerability and otherwise only works by leaving range (back-step).
- No rolls: the kit is heavy and no roll clip exists.

**Kick / shield bash**
- On a raised guard: the guard is knocked open; target reels 0.7 s and cannot guard for 1.0 s.
- On an unguarded man: 4 damage, pushed back 0.8 m, 0.25 s flinch.
- Loses to any attack: no hyper-armour, 1.20 m range.
- Shield carriers play a shield punch if that clip is authored, otherwise the kick.

**The two triangles**
- Guard beats attack. Kick beats guard. Attack beats kick.
- Lights are answered with the guard. Thrusts and heavies are answered with the feet. Any attack is answered better with a parry, if you can time it.

**Guaranteed punishes, and no more**

| Opening | What is guaranteed |
|---|---|
| Blocked light | nothing guaranteed; your light beats his next chain hit |
| Blocked third light, thrust, or any whiff | a light |
| Parried light | riposte |
| Blocked heavy | a thrust |
| Parried heavy, guard break, side-stepped heavy | a heavy |

After any reel the victim cannot be reeled again for 0.8 s, so one follow-up, never a lock.

### 4.6 Stamina
| Item | Value |
|---|---|
| Pool | 100 − 18 × load (kept) |
| Regeneration | 14/s × the existing load scaling, only outside wind-up and active; 1.0 s delay after any spend or blocked hit; ×0.35 guarding; ×0.8 wounded |
| Exhausted (below 15, kept) | feet ×0.62 (kept), wind-ups ×1.25, no heavy, any heavy on the guard breaks it; breath audible, visible lean (`view/bout.js:397-414`) |
| Refused attack below 6 | kept, with its feedback (`sim/combat.js:504-514`) |

Worked from the table *(inferred; the probe confirms)*: a full chain spends 34 and gets back about 9 before the next one can start, so back-to-back chains take an unarmoured fighter from 100 to the exhaustion line in three to four chains, roughly 10 s. A single light every 1.5 s nets about −4 and can be kept up for a long time. Chaining is the expensive thing; mashing chains now has a price.

### 4.7 Damage, hit reactions, stagger
- **Scale.** `damage = weapon.damage × 0.48 × move factor × zone × armour …` Head multiplier 2.1 → 1.4 (`data/weapons.js:316`). The per-hit combo bonus (`sim/combat.js:947`) is removed; chain position carries it. Back hit ×1.7 → ×1.5; flank ×1.25 kept.
- **Result.** Gladius against 100 unarmoured hp: light 10 / 11 / 16, thrust 12.5, heavy 22.5, riposte 16. Eight to ten clean hits end a duel instead of four.
- **Cap.** No fighter loses more than 35% of maximum health in any 3 s window (a probe assertion; the old build measured 56%, `sim/ai.js:314-316`).

| Reaction | Trigger | Sim | Clip source |
|---|---|---|---|
| Flinch | light or thrust lands | 0.25 s: cannot attack, can guard after 0.15 s; interrupts a wind-up only in its first 45% (kept, with 1.6 s immunity) | S&S "impact" ×3, chosen by `side`, upper body only, legs keep moving |
| Stagger | third light or heavy lands; interrupted wind-up | 0.45 s (third light, interrupt), 0.70 s (heavy) | Axe "react large from left / right / gut" by `side`, full body |
| Reel | parried; guard broken; kicked on guard; heavy lands on an exhausted man | 0.7-1.0 s with a 1.0 m stumble back | "block react large" (guard cases), "injured stumble idle" entered from a react |
| Knock-down | later release: heavy lands on a reeling or exhausted-and-wounded man | 1.6 s down, 1.0 s rising, last 0.4 s safe | **not on disk** — owner download |
| Blocked | guard holds | rebound for the attacker; small recoil for the defender | S&S "block" / "block (2)"; "block react large" for a blocked heavy |

Hit-stop: light 0.06 s, third light and thrust 0.085, heavy 0.12, parry 0.09, killing stroke 0.14 (today 0.085 / 0.14, `sim/combat.js:46-47`). Hit-stop is always counted down, alive or not (fix 2).

### 4.8 Wounds and the wounded state
- A zone gains a wound level when one hit takes at least 14% of maximum health, or when the zone's running total passes 25% (replaces "damage > 18", `sim/combat.js:956`). Arm and leg wound effects are kept.
- **Wounded** below 30% health: the modifiers in 2.3; locomotion switches to the Male Injured set (hurting idle, injured walk, injured walk backwards, stumble for the reel); a `wounded` event fires once.
- Champions with the "unyielding" trait ignore the wounded penalties and gain hyper-armour instead (extends `sim/match.js:66`).

### 4.9 The ending
**Sim**
- New phase `DOWN`. In a bout type with a verdict, the blow that would take the **last** opponent (or the player) to zero leaves him at 1 hp in `DOWN`: no commands accepted, cannot be hit, `down` event.
- Any other fighter reaching zero dies at once with a death clip chosen by `side` (`death` event as today).
- Bout types with a verdict: single, champion, spectacle, tertiarius (final man), and the last opponent of duo / handicap / team / catervarii / pons. Not survival, the Pit, venatio or the joust.
- The training bout (`lethal: false`) ends at `DOWN` with a yield and a helping hand; no choice is offered.

**The crowd's call**
- Every fighter carries `favour`, 0 to 1. For the player it is the existing `crowdFavour`.
- For an opponent: `0.20 + 0.5 × (damage he dealt ÷ the player's max hp) + 0.04 per parry + 0.15 if the fight lasted over 45 s + 0.20 if he is a named champion`, clamped.
- Crowd events (section 6) move both.
- Call: MISSIO if the fallen man's favour is 0.45 or more, otherwise IUGULA.
- Commodus is always MISSIO and the strike is not offered: he was never permitted to lose (`data/roster.js:237-243`).
- Tune so the crowd calls for death in roughly a third of the player's duel wins. Historically about one bout in ten ended in death (`data/roster.js:24-25`); the owner asked for the kill to be a moment, so it must come up often enough to be had.

**The choice**
- `STATE.VERDICT` waits up to 4.0 s for `cmd.verdict = "strike" | "spare"`; no input = obey the crowd. It is a command, so it stays deterministic and replayable.
- Obey: purse +20%. Defy: purse −10%. No other consequence; rank, wear and saves are untouched.
- When the player is down, the AI winner obeys the crowd. The result card says MISSIO or DEFEAT as today. Settlement is unchanged.

**How it plays with the clips on disk**

| Beat | Clip |
|---|---|
| Loser goes down | S&S "crouch" into "crouch idle" (shield kits) or Axe "crouch idle" |
| Loser appeals | upper body of "injured wave idle", or a hand-authored one-finger raise |
| Winner waits | S&S idle variant, turned to the box |
| Strike | Axe "standing melee attack downward" at 0.85×; on its strike frame the loser plays S&S "death" (or two-handed "death"), falling away from the blade |
| Spare | winner: "sheath sword" or "standing taunt battlecry" to the box; loser: head drops ("relieved sigh" upper body) |
| Salute at bout start | Gestures "acknowledging" or S&S "power up" |

There are no paired executions on disk and none is required.

### 4.10 Bout length targets
Fight time only, duels, a competent player.

| Rank | Median | Exchanges |
|---|---|---|
| Tutorial (t1) | 45-90 s (scripted lessons) | n/a |
| Tiro | 40-70 s | 7-12 |
| Gregarius | 50-80 s | 8-14 |
| Veteranus | 60-90 s | 9-15 |
| Primus | 70-100 s | 10-16 |
| Champion | 80-120 s | 10-18 |
| Legend | 90-140 s | 12-20 |

The referee limit goes from 150 s to 180 s per engagement (`sim/match.js:490`), with a sand-glass on the HUD for the last 30 s and a spoken ruling. The ruling logic is unchanged (strict advantage, no-contact goes against the player).

---

## 5. Opponents

### 5.1 The duel brain
`sim/ai.js` keeps its scored decisions, once-per-swing latched reactions, attack tokens and the fooled beat. It gains explicit states so behaviour is legible and testable.

| State | Behaviour |
|---|---|
| APPROACH | Walk to rest distance. Never run inside 5 m. |
| MEASURE | Hold rest distance ± the rank's error. Circle; change direction every 2-5 s. Guard up about half the time. Step in and out as bait. Leave when a decision fires. |
| ENTER | Step in with a move chosen by distance and the target's state: out of light range → thrust or heavy; target guarding for over 1.2 s in close → kick; target recovering or reeling → the best guaranteed punish (4.5). |
| CHAIN | Continue up to the rank's chain length if the last blow landed, or was blocked and the rank's "press" roll passes. Stop and cover otherwise. |
| DEFEND | One latched reaction per incoming swing, chosen by attack class: guard, parry attempt, quick-step, back-step, or trade. A reaction cannot fire sooner than 0.6 × the rank's latency after the wind-up starts. |
| PUNISH | Riposte after a parry; a light after a blocked third light or a whiff; a heavy after a guard break. |
| BREAK | After a burst, back out to rest distance + 0.4 m, guard up, recover. Length by rank and style. |
| PRESS | Target wounded, exhausted or guard-broken: breaks ×0.5, heavy share ×1.5, kick share ×1.5. |
| SURVIVE | Self wounded: rest distance + 0.3 m, guard share up, attacks only as punishes, circles toward open sand. Named champions never enter it. |
| TAUNT | Target has stayed out of range for 6 s: play to the crowd, then advance. |

Deliberate mistakes that teach, scaled out by rank:
- swinging from out of range (teaches the whiff punish);
- holding the guard too long (teaches the kick);
- throwing a heavy at a healthy, ready opponent (teaches the side-step and the parry).

### 5.2 Rank table
Latencies are the existing ones (`sim/ai.js:37-43`); the rest replaces `blockChance` / `dodgeChance` / `punish` / `spacing`.

| | Tutor | Tiro | Gregarius | Veteranus | Primus | Champion | Legend |
|---|---|---|---|---|---|---|---|
| Latency (s) | 0.70 | 0.42 | 0.32 | 0.22 | 0.15 | 0.10 | 0.07 |
| Guards a light | 0.50 | 0.45 | 0.58 | 0.70 | 0.78 | 0.85 | 0.90 |
| Share of guards that are parries | 0 | 0 | 0.06 | 0.14 | 0.24 | 0.34 | 0.42 |
| Side-steps a thrust or heavy | 0.05 | 0.15 | 0.30 | 0.45 | 0.60 | 0.72 | 0.80 |
| Kicks a held guard | 0 | 0.15 | 0.35 | 0.55 | 0.70 | 0.80 | 0.90 |
| Takes a guaranteed punish | 0.03 | 0.25 | 0.45 | 0.65 | 0.80 | 0.90 | 0.95 |
| Feints | 0 | 0 | 0.05 | 0.12 | 0.20 | 0.28 | 0.35 |
| Longest chain | 1 | 2 | 2 | 3 | 3 | 3 | 3 |
| Heavy share of attacks | 0.10 | 0.20 | 0.20 | 0.22 | 0.25 | 0.25 | 0.25 |
| Distance error (m, 1σ) | 0.45 | 0.45 | 0.40 | 0.22 | 0.15 | 0.10 | 0.08 |
| Swings from out of range | 0.30 | 0.25 | 0.15 | 0.08 | 0.04 | 0.02 | 0 |
| Break length (s) × style patience | 3.0 | 2.6 | 2.2 | 1.9 | 1.5 | 1.2 | 1.0 |

Difficulty is still reaction, judgment and discipline, never hidden stat multipliers (`sim/ai.js:9-12`).

### 5.3 The 33 bouts
| Bouts | What the player must learn there | What beats walk-forward-and-click |
|---|---|---|
| t1 Wooden Swords (tutor) | The lessons in order: measure, cut, chain, guard, parry on a slow heavy, kick a held guard, side-step a thrust. The tutor shows each verb and has mercy (`sim/ai.js:613-617`, kept). | Nothing. Everyone passes. |
| t2 thraex, t4 hoplomachus (tiro) | Guard and answer; get inside a spear. | He blocks 45% and trades back on an unarmoured starter kit; your stamina runs dry. |
| t3 panther, g2 tiger, v3 lion, c2 aurochs | Section 7. | A dodged charge is the only safe opening. |
| j1, j2, j3 jousts | Own sim; not in this spec. | — |
| g1 thraex, g4 retiarius, g5 Tetraites | Parry or side-step, not only hold; the net; a man who does not rest. | Punishes at 45%; kicks your guard; whiff-punishes. |
| g3 duo, k1 three-way | First group fights with tokens. | — |
| v1 secutor, v4 murmillo then scissor, v5 Spiculus | A full-coverage wall: kick or heavy to open it; a second fresh man; a parry master you must feint. | Parries appear; chains of three. |
| v2 two-on-one, k2 | Target switching, spacing against two. | — |
| p1, p2, p3, p4 Verus, m1 Minotaur | Fighting beside allies; waves with a breather; an iron man you must out-think; a giant you cannot stagger. | — |
| c1 Iron Gaul, c3, k3, c4 Priscus | Armour: thrust and outlast; the biggest melee. | — |
| l1, l2 Flamma, l3 Commodus, the Pit | Everything, faster. Flamma hardens when wounded. Commodus has the crowd. | — |

### 5.4 Archetypes with the clips on disk
Three movement sets cover the roster. Clip choices inside a set are made by measurement (W02), not by clip number.

- **Set A — sword and shield** (Sword and Shield / Pro Sword and Shield packs): idle ×4, walk ×2, run ×2, strafe ×4, turns, attack ×4, slash ×5, block, block idle, crouch block, impact ×3, kick, power up, casting ×2, crouch, death ×2, sheath / draw.
- **Set B — one weapon, free hand** (Pro Melee Axe pack): idles, walk forward / back / left / right, run forward / back, attack horizontal / downward / backhand / 360 high / 360 low, combos ×3, run-jump attack, kick ×2, block idle, block react large, react large left / right / gut, taunts ×2, crouch idle, crouch to standing.
- **Set C — two hands** (Great Sword pack): idle ×5, walk, run, strafe ×4, slash ×5, attack, high spin attack, jump attack, slide attack, kick ×2, blocking ×3, impact ×5, power up, casting, death ×2.
- **Shared layers:** Male Injured (wounded), Male Locomotion (run and strafes outside engagement), Action Adventure "run to stop", Gestures (salute, cockiness), Creature pack roars for the minotaur.

| Armatura | Set | How he fights | How you beat him |
|---|---|---|---|
| Murmillo | A, scutum | The wall. Rest 2.0 m, walks you down behind the shield, blocks and ripostes with the thrust, bashes when you cover up. Rarely side-steps. | Kick or heavy to open the scutum; circle to his sword side — he turns slowly under his load. |
| Secutor | A, scutum, heaviest kit | A murmillo who never backs off: breaks ×0.6, never beyond 2.5 m. His closed helm is a timer: stamina regeneration −25% (the roster's own weakness line, `data/roster.js:56`, finally consumed). | Make him work, then press when he gasps. |
| Thraex | A, parmula | The flanker. Always circling at 1.9 m, enters at an angle, chains of three, hook cut gets round a held shield 35% of the time. | Parry or side-step rather than holding the guard; his parmula breaks fast under heavies. |
| Hoplomachus | A, parmula, spear in one hand | Thrusts only, from 3.2 m. Steps back when you cross 2.4 m. Half damage inside 1.3 m. The roster's two-phase flag (`data/roster.js:81`) may be consumed later: at 40% health he drops the spear and draws a sword. | Side-step the point, close, stay close. |
| Retiarius | C for the trident, "casting" for the net | Spacer at 3.5 m. Pokes at full reach, casts the net when you step in or recover (existing rules), backs and circles when you get inside 1.8 m. 88 hp. Needs one authored two-hand thrust. | Slip the thrust, close, finish quickly. Dodge the cast and he is open for 1.4 s. |
| Dimachaerus | B, second blade in the free hand | Aggressor. Chains of four, shortest breaks, side-steps instead of guarding; his blade-guard is expensive. 92 hp. | Guard the chain and parry the third; or trade a heavy through his lights. |
| Provocator | A, scutum | The mirror: every tool at the rank's level, no quirk. Feints from veteranus. | Fundamentals. Whoever tires first loses (`data/roster.js:92`). |
| Crupellarius | B, slow | Iron Gaul. Every attack is heavy class with hyper-armour. Lights barely scratch. Small stamina pool; when it empties he stands helpless for 2.5 s. | Side-step, thrust at the gaps, make him swing until he is spent. |
| Scissor | B | Closes and keeps closing. Arm-tube guard as stable as a parmula, kicks often, backhand cuts. | Do not turtle; punish the kick with a cut. |
| Eques (on foot) | A, parmula, spear | A lighter, quicker hoplomachus. Not fielded on foot by any ladder entry today (*inferred from `data/roster.js` `buildLadder`*). | — |
| Minotaur | C, plus roars | Giant. Wide sweeps that take everything in a 132° arc (`data/weapons.js:86-88`), a spin, a jump attack from 4-6 m with a 0.9 s tell. Cannot be staggered by lights or kicked. No guard at all. Roars at half health and shortens his breaks. | Back-step the sweeps (side-steps do not clear them), side-step the jump, punish every recovery. |
| Paegniarius (tutor) | B, wooden sword | The teacher (5.3). | — |

Champion traits keep their sim hooks (`sim/match.js:51-80`) and gain one visible behaviour each:
- **Tetraites** — relentless: never enters BREAK for more than 0.8 s.
- **Spiculus** — duelist: parry share ×1.6 and an instant riposte; beaten by feints and kicks.
- **Verus and Priscus** — iron: guard costs ×0.7 and deep stamina; beaten by parry-ripostes, not by pressure.
- **Flamma** — unyielding: no wounded penalties, hyper-armour below 30%.
- **Commodus** — emperor: the crowd's aura on your stamina; the crowd never calls for his death.

---

## 6. Feedback per event

What must happen, and when. The presentation director decides how each effect looks. Everything in a row fires on the sim tick of the event unless a delay is given. Every effect must fit the integrated-GPU budget from fix 1; none below needs a new full-screen pass.

| Event | Bodies | Effect | Sound | Camera | Crowd | HUD |
|---|---|---|---|---|---|---|
| Attack starts | Attacker's step and wind-up, strike aligned (4.4) | Ground fan: wide for cuts, narrow lane for thrusts, heavier rim for a heavy, small arc for a kick; red for hostile | Effort grunt by class; whoosh timed to the strike, not to the commit | — | — | Class icon over a hostile attacker, only if the swing is aimed at the player |
| Hit | Victim flinch by `side`; attacker follows through | Blood away from the blade; sand stain; wound patch on a wound level | Flesh impact; victim's cry | Hit-stop 0.06-0.12 s; shake scaled by damage and by the Shake setting | Cheer scaled by damage; favour moves | Damage number in three classes (dealt / taken / other); health bar |
| Heavy hit | Stagger clip, victim driven back 0.5 m | As hit, larger; dust at the feet | Low impact layered under the flesh hit | Hit-stop 0.12 s, stronger shake | Roar | — |
| Blocked | Attacker's blade rebounds; defender's shield arm recoils | Sparks at the contact point (between the two, shield height) | Steel on wood, or steel on steel for a blade guard | Hit-stop 0.05 s on the attacker only | Short "oh" | Defender's stamina bar flashes by the amount lost |
| Parry | Attacker's weapon arm thrown wide; reel | Bright sparks, one flash | A distinct ring, not the block sound pitched up | Hit-stop 0.09 s both; 4% push-in for 0.25 s | Sharp cheer; favour +0.06 (kept) | "PARRY" for 0.5 s; riposte prompt for the first three ever |
| Riposte lands | Stagger | As heavy hit | Flesh impact with a steel tail | — | Roar | — |
| Quick-step evades | Attacker's blade passes; over-commits | Dust at the stepper's feet; scuff on the sand | Whiff of air and the attacker's strained grunt (today a dodge is silent, audit backlog) | — | "Ooh" | "EVADED" for 0.4 s for the first three ever |
| Whiff | Long recovery | — | Whiff | — | Murmur | — |
| Kick opens a guard | Shield knocked aside; reel | Dust | Thud on wood | Small shake | Laughter and cheer | Opponent's guard icon breaks for 1.0 s |
| Guard break | Reel; shield arm drops | Sparks; shield debris if integrity went | Crack | Shake | Roar | "GUARD BROKEN"; stamina bar pulses until mended |
| Exhausted | Lean, heaving chest | Sweat and breath if the tier affords it | Ragged breathing loop | — | Jeers if it is the player | Stamina bar turns and stays red |
| Wound level | — | Wound patch at the zone; blood trail starts at level 2 | Wet impact layer | — | — | Zone marker on the fighter's plate |
| Wounded (below 30%) | Switch to the injured set | Drip trail on the sand | Heartbeat under the mix if it is the player | Slight vignette for the player (DOM overlay on the Low tier) | "HABET!" then a rhythmic chant | Health bar pulses |
| Taunt | Taunt clip, 1.5 s, open to attack | — | Battle cry | — | Cheer; favour +0.05 (10 s cooldown) | — |
| Passivity (no contact for 8 s) | — | — | — | — | Whistles and jeers; favour −0.02/s for whoever has landed less | — |
| Down | Loser to the crouch; weapon lowered; hand raised | Dust | Referee's horn; fight sounds stop | Cut to the low two-shot | Chant resolves to MISSIO or IUGULA | Verdict panel: meter, the editor's hand, two prompts, 4 s ring |
| Kill | Downward stroke; loser's death by `side` | Largest blood burst; pooling stain (existing) | Impact, death cry, then 0.3 s of near-silence before the roar | Hit-stop 0.14 s, slow motion 0.35× for 0.9 s, 20° orbit | Roar and a wave | "VICTORIA" only after the body is on the sand |
| Mercy | Winner raises the sword to the box; loser bows | — | Applause, cornu | Slow push toward the box | Applause | "MISSIO" |
| Death mid-fight (groups) | Death clip by `side`, no pause | Blood, stain | Death cry | No slow motion unless he was the last | Cheer | Enemy count ticks down |

HUD changes that follow:
- The guard compass goes (`ui/hud.js:46`, `:268`).
- Threat icons show class, and only for swings aimed at the player (`ui/hud.js:284-306`, `sim/match.js:744-749`).
- Added: a favour laurel, the sand-glass, the verdict panel.
- Settings: Shake 0-100%, Blood full / reduced, Guard hold / toggle, Telegraphs all / heavy only / off, camera sensitivity and assist. The controls page is generated from the live binds (it is wrong today, `ui/menu.js:358-360`).

---

## 7. Group fights and beasts

### 7.1 Group fights — the minimum
- **Who is who.** A ring on the sand under every fighter: allies one colour, enemies another, a brighter ring and a name plate on the locked target.
- **Who is coming for me.** Attack tokens stay (`sim/ai.js:476-536`): one attacker on the player at a time, two when three or more are engaged. Enemies without a token hold a ring 3.0-3.5 m from the player and circle; they do not stand in contact.
- **Off-screen.** An attacker outside the view must grunt 0.3 s before his wind-up and gets an edge arrow. A back hit on the player from off-screen is ×1.3, not ×1.5.
- **Target lock** with hysteresis and a switch key (3.4). A killed target hands the lock to the nearest hostile in front of the camera.
- **Threat icons** only for swings aimed at the player. **Damage numbers** in three classes.
- **No verdict stop** for anyone but the last opponent. Others die on the blow, or (non-lethal types) sit down out of the fight.
- **Allies** fight their own man. An ally with no opponent takes the nearest hostile not locked by the player, so allies do not steal the player's duel.
- **Budget.** Seven bodies of about 20k triangles plus kit is the worst case the audit already measured at 80 ms on the integrated chip. The integrated tier needs a lighter body or no shadow casting for non-locked fighters. Flagged for the cast and presentation lanes; not solved here.

### 7.2 Beasts — the minimum
- **One readable attack each.** Crouch and growl (the tell), a straight-line charge, a strike. Facing locks when the charge starts.
- **The answer is the side-step.** A dodged charge carries the animal 1.5 m past the player and adds 0.55 s to its recovery (kept, `sim/combat.js:764`). That is the opening. The tutorial line for t3 says exactly this.
- **Shields.** A block costs 2.6× stamina and the animal comes over the rim 30% of the time (kept, `sim/combat.js:75-76`, `:830-833`); the existing prompt names it the first time.
- **Tells long enough to read.** In t3 the panther's wind-up goes from 0.34 s to 0.45 s (`sim/ai.js:102-109`); it is the third bout of the game.
- **Sound.** A growl on the tell, a roar on the charge, a cry on being hit. Beasts are silent today.
- **They die like animals.** A real death clip and a real hit reaction per species; no blue panther. No verdict.
- **Never inside the player.** Rest floor 1.10 m between a man and a beast (the beast radius 0.36 m is kept for the reach invariant).

---

## 8. Automated play checks

### 8.1 Personas
Scripted players that drive the real sim through the command struct, headless (`tools/probe_duel.mjs`, new, alongside `tools/probe_combat.mjs` and `tools/probe_match.mjs`), and the same personas pressing real keys in real Chrome (`tools/rig/bot.js` already holds the audit's bot).

| Persona | Behaviour |
|---|---|
| Masher | Walks straight in, attacks whenever able, never defends. |
| Audit bot | `tools/rig/bot.js` as it is: walk in, attack on cooldown, random block / dodge / trade. The baseline that won in 7-23 s. |
| Turtle | Holds guard always; attacks once after each block. |
| Kiter | Never engages. |
| Novice | 400 ms input delay; guards about half of what it sees; never parries on purpose; never kicks. |
| Duelist | 180 ms delay with ±40 ms jitter; holds measure; guards lights; parries heavies and 60% of lights it has seen twice; side-steps thrusts; kicks a guard held over 1 s; takes guaranteed punishes; breaks off below 30% stamina. |

### 8.2 What is recorded per bout
- Fight length; winner; how it ended (kill, mercy, referee).
- Exchanges (clusters of attacks separated by at least 1.2 s without one).
- For each side, the share of its attacks that landed / were blocked / parried / evaded / whiffed.
- Lead changes (sign changes of the health-fraction difference, 5% hysteresis).
- Time to first landed hit.
- Distance histogram while neither is attacking; minimum distance ever.
- Worst 3 s health loss; exhaustion events; guaranteed punishes offered and taken.

### 8.3 The numbers that say a duel is working
Duelist persona against same-rank AI, starter-appropriate kit, 40 seeds per bout.

| Metric | Target | Today |
|---|---|---|
| Fight length, median | the rank's band in 4.10 | 7-23 s (audit, bot) |
| Exchanges per bout | 8-16 | not measured |
| Time to first hit | 6-15 s | not measured |
| Distance while neither attacks | 1.8-2.7 m in at least 70% of samples | 0.84-1.04 m typical (audit) |
| Minimum distance | never below 1.05 m | 0.84 m |
| Each side's attacks: landed / blocked / parried / evaded or whiffed | 25-40% / 25-40% / 5-15% / 15-30% | not measured |
| Lead changes | at least 1 in half of the bouts from veteranus up | not measured |
| Worst 3 s health loss | at most 35% | 56% (old measurement, `sim/ai.js:314-316`) |
| Referee stoppages | at most 2% | — |
| Blade at the strike tick (view probe) | tip inside the hit cone, within one tick, for every move on every body | slashes yes; thrust and cleave no (audit) |

Win rates, first attempt, 40 seeds:

| Persona | t1 | t2-t4 | Gregarius | Veteranus | Primus | Champion | Legend |
|---|---|---|---|---|---|---|---|
| Masher | ≥ 70% | ≤ 35% | ≤ 10% | ≤ 5% | 0 | 0 | 0 |
| Audit bot | ≥ 70% | ≤ 40% | ≤ 15% | ≤ 5% | ≤ 2% | 0 | 0 |
| Turtle | ≥ 50% | ≤ 30% | ≤ 20% | ≤ 10% | ≤ 5% | 0 | 0 |
| Kiter | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Novice | ≥ 60% | ≥ 40% | 25-40% | 10-25% | — | — | — |
| Duelist | ≥ 95% | ≥ 85% | ≥ 70% | 50-65% | 40-55% | 30-45% | 20-35% |

Also required:
- parry reachable — the duelist converts at least 60% of its parry attempts;
- parry not accidental — at most 10% of the novice's guarded exchanges become parries;
- every champion loses at least 20% and wins at least 20% against the duelist (GAME_DOCTRINE §2: a final boss that never loses, or never wins, is broken).

Verdicts do not round up: 34% against a ≤ 35% target passes; 36% fails.

### 8.4 Real-browser checks (the rig)
The audit's tests A1-A6 and T1-T3 stay. Added:
- **D1 distance.** Sample both fighters every third frame for a whole duel with the duelist bot pressing real keys. Same thresholds as the headless distance rows.
- **D2 strike photographs.** Capture the frame of every `hit`, `block` and `parry` event in one duel (at least 20 frames). In each: the attacker's weapon arm is extended toward the defender, the blade is within 20° of the line between them, the two silhouettes do not overlap at the torso, both are lit.
- **D3 feet.** Lowest foot bone within −0.03 to +0.05 m in 95% of samples for idle, walk, strafes, back-step, attacks and reactions; foot slide under 0.10 m per planted step.
- **D4 camera.** With the mouse untouched for a whole duel the target stays inside the middle 60% of the screen in 95% of frames. With the mouse moving, no assist motion (the camera yaw changes only by mouse counts).
- **D5 latency.** Press to wind-up start at most 35 ms for LMB, J, K, E, Space, RMB.
- **D6 budget.** Tests P1 and P2 from the audit still pass with the new cast, the new effects and seven fighters.

---

## 9. Ordered work list

Three lanes run in parallel and meet at the "duel release".
- **Lane 1 — sim and AI (headless, does not wait for the cast):** W01 → W04 → W05 → W08.
- **Lane 2 — camera and input (does not wait for the cast):** W03 → W06.
- **Lane 3 — view (waits for the cast):** W02 → W07 → W09.

**Release grouping.**
- **R1:** fixes 1-5 (in motion). W03 may ship with it.
- **R2, the duel release:** the new cast + W02, W04, W05, W06, W07, W08, W09. These are coupled — new moves without new clips, or new clips without new rules, would each look broken — so they ship together.
- **R3:** W10, W11, W12, W13, W14.

### W01 — Persona probe and today's baseline
- **Player gain:** none directly. It is the ruler every later item is judged with.
- **Files:** `tools/probe_duel.mjs` (new), `tools/rig/bot.js`, `tools/rig/play.mjs`.
- **Size:** M. **Depends on:** nothing.
- **Acceptance:** `node tools/probe_duel.mjs --baseline` prints the section 8.2 metrics for the six personas on t1, t2, g1, v1, p4, c1 and l2 over 40 seeds each and writes `tools/rig/runs/duel_baseline.json`. The audit bot's baseline reproduces fights under 25 s on t2. In screenshots: nothing changes.

### W03 — Free mouse-look camera with soft lock
- **Player gain:** you can look where you want, the opponent is no longer hidden behind your back, and you choose your target in a melee.
- **Files:** `runtime/view/bout.js` (CombatCamera), `runtime/boot.js` (`updateCamera`, `stepSim` target, pointer lock), `runtime/core/input.js` (look deltas, `target` bind), `runtime/ui/menu.js` (settings).
- **Size:** M. **Depends on:** fix 4.
- **Acceptance:** rig test D4; audit test A6 still passes; pointer lock engages on the first canvas click and after Resume, both at the CDN URL and inside the portal iframe. In screenshots of real play: both fighters fully visible in 10 of 10 random duel frames, player lower-left of centre, opponent right of centre.
- **Risk:** pointer lock inside the portal iframe; camera sickness from assist fighting the mouse (hence "never while the mouse moves").

### W04 — Measure, footwork and the stamina economy
- **Player gain:** fighters stand apart like duellists, step in to strike and step out to breathe; mashing runs you out of breath.
- **Files:** `runtime/sim/combat.js`, `runtime/data/weapons.js`, `runtime/sim/ai.js` (rest-distance hold only), `tools/probe_combat.mjs` (restated reach invariant).
- **Size:** L. **Depends on:** fix 4, W01.
- **Acceptance:** probe: distance while neither attacks 1.8-2.7 m in at least 70% of samples (AI against AI, 40 seeds, three weapon pairs); minimum distance at least 1.05 m; a masher is exhausted within 12 s; every existing probe still exits 0. Rig test D1. In screenshots: a visible strip of sand between the fighters in every non-attack frame; guard-stance walking, not running, inside 5 m.
- **Risk:** every balance number downstream shifts; the doctrine warns that a shared-table change must be retuned against its consumers (the guard-break economy in particular).

### W02 — Clip manifest and generated move table
- **Player gain:** the blade arrives when the damage does, and the lunge covers the ground the legs cover.
- **Files:** `tools/cast/*` (manifest step), `assets/cast/clips/manifest.json`, `runtime/data/moves.js` (generated), `tools/probe_moves.mjs` (new).
- **Size:** M. **Depends on:** the cast's clip conversion. **Needs new cast.**
- **Acceptance:** `node tools/probe_moves.mjs` exits 0: every move of every set resolves to a clip present in the manifest; sim wind-up within ±15% of the clip's strike time; step ÷ clip travel within 0.5-1.3; a contact sheet (strike frame of every attack clip, side view) written to `tools/cast/qc/` shows the weapon arm extended on every one.
- **Risk:** some Mixamo clips will not fit their intended slot; expect to re-pick.

### W05 — Moveset and defence rules in the sim
- **Player gain:** a light chain, a real heavy, a thrust, a kick, a parry you can actually hit, a riposte, a side-step that beats the right attacks.
- **Files:** `runtime/sim/combat.js`, `runtime/data/weapons.js`, `runtime/data/moves.js`, `runtime/sim/match.js` (`hudState`), `tools/probe_combat.mjs`, `tools/probe_duel.mjs`.
- **Size:** XL. **Depends on:** W04; W02 for final numbers (design defaults until then).
- **Acceptance:** probe: each row of the guaranteed-punish table holds (scripted, 50 trials each); kick opens a guard 50/50 and loses to a light 50/50; a step begun inside a heavy's wind-up evades 50/50; duelist parry conversion at least 60%, novice accidental parries at most 10%; worst 3 s health loss at most 35%; determinism check still passes. In screenshots (after W07): each of the six moves is tellable from one still at its strike frame.
- **Risk:** removing the direction gate makes parries easier; the re-arm rule is the guard against it, and the two persona numbers are the test.

### W06 — Controls: mouse, keyboard, touch
- **Player gain:** click is a cut at once, hold is the heavy, E kicks, one guard button parries by timing; a phone has real buttons.
- **Files:** `runtime/core/input.js`, `runtime/boot.js` (buffer windows), `runtime/ui/menu.js` (controls page from binds), `runtime/ui/hud.js` (prompts), `index.html` (`GAME_CONFIG.touch`).
- **Size:** M. **Depends on:** W05, fix 5.
- **Acceptance:** rig test D5; audit tests T1 and T3; a 160 ms hold produces a heavy and a 90 ms tap a light, 20 of 20 each; an old `colosseum_binds` value from a v62 save loads and plays; on a phone (real device or 390×844 emulation with `?ffg_touch=1`): one stick, six buttons, no second overlay, a parry landed with the GUARD button. In screenshots: the Settings controls page matches the keys that work.
- **Risk:** the 160 ms upgrade must not make a light feel late — the swing starts on the press either way.

### W07 — Animation driver for the new cast
- **Player gain:** the single biggest visible change: men who stand in guard, step, cut, thrust, flinch from the side they were hit, reel and fall.
- **Files:** `runtime/view/actors.js`, `runtime/view/bout.js` (`_driveAnimation`, `_flinch`, `_reboundSwing`, ceremony), `runtime/view/equipment.js` (sockets on the Mixamo hand bones), `runtime/boot.js` (body loader).
- **Size:** XL. **Depends on:** the cast, W02; move ids from W05. **Needs new cast.**
- **Scope notes:** eight-way stance locomotion blended from velocity in the facing frame; run outside engagement; block idle; injured set; attack clips cut at the strike and time-fitted (4.4); upper-body flinch that leaves the legs alone; reactions by `side`; deaths by `side`. The procedural arm-pose layers are not applied to cast bodies.
- **Acceptance:** rig tests D2 and D3; audit tests A1-A4 on all eleven bodies; blade tip inside the hit cone within one tick of every `hit` event (view probe via `__FFG3D__.__test`). In screenshots: 20 strike frames per D2; idle, strafe-left, strafe-right, back-step and block stills that read as a guard stance; no T-pose or open flat hand in any frame.
- **Risk:** largest item; blending in-place Mixamo clips at non-native speeds can slide feet — that is what D3 catches.

### W08 — The duel brain
- **Player gain:** an opponent who keeps his distance, circles, guards, baits, punishes mistakes and presses when you are hurt; walking forward and clicking stops working.
- **Files:** `runtime/sim/ai.js`, `tools/probe_duel.mjs`.
- **Size:** XL. **Depends on:** W04, W05.
- **Acceptance:** the win-rate table in 8.3 for masher, audit bot, turtle and kiter on t2, g1, v1 and p4; fight length inside the rank bands for the duelist; exchanges 8-16; lead-change target; AI time spent per state logged, MEASURE between 25% and 55% of fight time. In the rig, with the audit bot pressing real keys on t2 and g1: fights last over 35 s. In screenshots: the opponent visibly outside reach with his guard up between exchanges.
- **Risk:** too passive an AI stalls bouts — watch referee stoppages (≤ 2%).

### W09 — Feedback pass per event
- **Player gain:** every outcome — hit, block, parry, evade, guard break, wound — looks, sounds and is answered by the crowd differently.
- **Files:** `runtime/view/bout.js` (`onEvent`), `runtime/view/vfx.js`, `runtime/ui/hud.js`, `runtime/boot.js` (`onCombatSound`), `runtime/view/crowd.js`, audio assets.
- **Size:** L. **Depends on:** W05, W07; looks from the presentation director.
- **Acceptance:** an event-coverage probe in the page: for each event type in section 6, the animation, effect, sound and HUD hooks fired on the same frame (counted over one scripted bout that triggers all of them); audit test P4 still passes (no shader links after the first swing); rig test D6. In screenshots: one captioned frame per event type. By ear, unmuted: parry and block are told apart with eyes closed.
- **Risk:** effect cost on the integrated tier; new materials must be pre-warmed.

### W10 — Wounded state, going down, the crowd's verdict, the finishing stroke
- **Player gain:** the fight turns when someone is hurt, and it ends with a decision and a moment instead of a banner over a standing corpse.
- **Files:** `runtime/sim/combat.js` (DOWN, wounded), `runtime/sim/match.js` (`_decide`, verdict input, favour per fighter), `runtime/view/bout.js` (verdict choreography), `runtime/ui/hud.js` (verdict panel, laurel, sand-glass), `runtime/boot.js` (state hooks), `tools/probe_match.mjs`.
- **Size:** L. **Depends on:** W05, W07, fix 2. **Needs new cast.**
- **Acceptance:** probe: every verdict bout type reaches DOWN then a verdict then DONE on 40 seeds; "strike" and "spare" both settle the purse as specified; no input resolves at 4.0 s; a v62 save loads, plays t2 and saves; crowd calls for death in 25-40% of duelist wins across the ladder. Audit test A2 (head under 0.5 m within 2.5 s of the stroke). In screenshots: the down pose, the verdict panel, the stroke's strike frame, the body on the sand before VICTORIA.
- **Risk:** the verdict pause must not feel like a stall on the tenth viewing — any key after 0.8 s decides.

### W11 — Archetype movesets and champion identities
- **Player gain:** a murmillo, a thraex, a spearman, a netman, a two-blade man, an iron giant and a minotaur fight differently, and each has a way to be beaten.
- **Files:** `runtime/sim/ai.js` (profiles), `runtime/data/moves.js` (sets per armatura), `runtime/data/weapons.js`, `runtime/data/roster.js` (set id per armatura), `runtime/sim/match.js` (traits), `tools/probe_duel.mjs`.
- **Size:** L. **Depends on:** W07, W08. **Needs new cast**, plus one authored two-hand thrust.
- **Acceptance:** probe signature per archetype over 40 seeds: hoplomachus and retiarius median rest distance at least 3.0 m; thraex circles at least 60% of MEASURE time; crupellarius attacks are 100% heavy class and he is exhausted at least once per bout; dimachaerus mean chain length at least 3; minotaur never staggered by a light; every champion between 20% and 80% against the duelist. In screenshots: one strike frame per archetype showing its own weapon and set.

### W12 — Tutorial and getting into the fight
- **Player gain:** the first bout teaches the verbs that now exist, in the order they matter, and a retry no longer costs six seconds of walking.
- **Files:** `runtime/boot.js` (`makeTutor`, ceremony skip), `runtime/sim/match.js` (BEAT, skip), `runtime/sim/ai.js` (tutor script), `runtime/ui/hud.js`.
- **Size:** M. **Depends on:** W06, W08.
- **Acceptance:** the novice persona completes all seven lessons and wins t1 in at least 60% of 40 seeds, in 45-90 s; the masher cannot finish the lessons without guarding once; a retry reaches player control in under 2.5 s; first entry can be skipped after 1.0 s. In screenshots: each lesson prompt with the tutor performing the matching action. On touch, prompts name the buttons, not keys.

### W13 — Group fights and beasts, the minimum
- **Player gain:** you can tell friend from foe, see who is coming for you, pick your man; a beast gives a tell you can read and an opening when you dodge it.
- **Files:** `runtime/sim/ai.js` (ring holding, ally target choice, beast tells), `runtime/sim/combat.js` (beast floor, off-screen multiplier), `runtime/view/bout.js` (rings, beast clips), `runtime/ui/hud.js` (threat filter, damage classes), `runtime/boot.js` (damage colour), beast assets.
- **Size:** L. **Depends on:** W08, W09; beast clips from the cast or asset lane.
- **Acceptance:** probe: never more than the token cap in wind-up against the player (c3, k3, 40 seeds); non-token enemies at least 2.5 m from the player in 90% of samples; duelist win rate on v2 and c3 between 30% and 70%; a side-stepped beast charge is followed by an opening of at least 0.9 s, 50 of 50. Audit test P2 with the new cast. In screenshots: the seven-fighter frame with sides readable in a 900 px thumbnail; a beast's tell frame and its overshoot frame.
- **Risk:** frame budget with seven new bodies on the integrated tier.

### W14 — Ladder balance pass and the referee's clock
- **Player gain:** bouts last as long as a fight should at every rank, and the difficulty climbs instead of starting flat.
- **Files:** `runtime/sim/ai.js` (rank table), `runtime/data/weapons.js`, `runtime/sim/match.js` (limit 180 s, warning cue), `runtime/sim/attributes.js` (only if the Skill wind-up bonus breaks 4.4), `tools/probe_duel.mjs` (thresholds become assertions).
- **Size:** M. **Depends on:** everything above.
- **Acceptance:** `node tools/probe_duel.mjs --ladder` exits 0 with every row of 8.3 asserted on every duel bout of the ladder; all 33 bouts start, resolve and settle (`tools/probe_match.mjs`); armoury, blacksmith and training probes unchanged and green. In real Chrome: one human-played bout per rank photographed start to verdict.

---

## Owner decisions

1. **Blood.** Recommendation: bloody but whole — spray, stains, wound marks, a pooling body, no dismemberment — with a "Blood: full / reduced" setting.
2. **Kill or mercy.** Recommendation: the crowd calls it, the player decides, obeying pays. Show the editor's turned thumb for death and a closed fist for mercy, always with the words IUGULA / MISSIO beside it. The game's own research note (`data/roster.js:28-30`) says the thumbs-up / thumbs-down reading is not established; the labelled gesture keeps "the thumb" without teaching a myth. The alternative is the film convention, thumbs down = death.
3. **Dropping four-direction attacks and guards.** Recommendation: drop them (3.1). The published description must then stop saying "directional".
4. **One extra Mixamo download, about eight clips, for the third release.** Knock-down and get-up, two dodges, a two-hand polearm thrust, a stab-down finisher, a kneel. Recommendation: yes, one batch, not urgent. The duel release ships without it (reel instead of knock-down, authored quick-step and thrust, the crouch on disk for the yield).
5. **Ground telegraphs.** Recommendation: keep them on for every attack at launch (the audit's strongest finding), add the "all / heavy only / off" setting, and revisit once the owner has played with the new animations.

## Unknowns

- No strike time, travel or foot contact has been measured on any Mixamo clip; the conversion was still running. Every wind-up and lunge number is a target to be reconciled in W02.
- Which numbered clip is which motion (which "attack" is a stab, which "slash" is overhead) is not known. Whether the Pro Melee Axe pack reads as one-handed is *inferred*. The two "disarm" clips are *inferred* to be put-away clips, not disarms of an opponent.
- Fix 4's implementation of the 1.3 m hold was not yet in `sim/combat.js` when read; W04 assumes it lands as a tunable floor in the separation solver.
- Touch was not tested by the audit. Whether the shell overlay double-draws a stick over the game's own is unverified; the working tree's `game_controls.js` is modified and undeployed.
- Pointer lock inside the portal iframe is unverified for this game.
- 60 Hz and high-refresh behaviour, and audio by ear, were not tested by the audit.
- The Skill attribute can shorten wind-ups by up to 42% (`sim/attributes.js:259`); whether "trim the anticipation" looks right at that extreme is untested.
- Frame cost of seven new-cast fighters on the integrated tier is unmeasured.
- All balance numbers are first-pass. The persona probes can show whether skill beats spam; they cannot show whether it is fun. An outside playtest is still needed.
- Beast clip quality is outside the gladiator cast; who delivers real cat and aurochs deaths and hit reactions is open.
- The joust is not covered here.
