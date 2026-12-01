# Colosseum upgrade — plan ledger

Owner, 2026-11-30: "start fix 1 then do all 5 in order. more than this i believe the game needs a
full upgrade - all graphics upgrade, all animations and 3d rendering may need to be redone or fixed;
can use mixamo and blender ... the battle should be FUN - which it ISNT now. it should be like a REAL
gladiator game."

This file is the lead's running ledger: what is done, what is in flight, what is next, and how a
change gets verified and shipped. Update it when a lane lands. It is not deployed (`_spec` is
excluded by `pipeline/deploy_game.py`).

Owner, 2026-11-30, after R1a went live: "keep going - do you see the fighters dont hold weapons
properly, some bodies dont even stand or run with proper animations, the fighting is bland and just
has an ARC, no real swinging, parry or dodge, etc. Review these ideas as well as you work on other
fixes. and of course overall improvement of all visuals and graphics - audience looks terrible for
example".

| Owner's point | Cause on the live cast | Where it is cured |
|---|---|---|
| Weapons not held properly | 24-bone rig with no fingers (flat open hand); fist on the pommel; blade pinned upright by pose layers | New fighters in the game (closed fist under the guard, shield on the forearm) — lane "new fighters in game", pulled forward ahead of the new combat rules |
| Bodies do not stand or run properly | No guard stance, no strafe or back-step clips; forward walk used for everything; one stride speed | Same lane: guard idle, walk, back-step, strafes, run blended from real velocity |
| Fight is bland, "just an arc", no swing / parry / dodge | Attack feedback is a ground wedge; no parry or dodge animation exists; one verb | Same lane (real cuts per direction, block, authored parry beat and quick-steps); then W05 moveset, W08 duel AI, W09 feedback; ground arcs to be toned down in W09 |
| Audience looks terrible | Flat impostor cards of six people in a grid on a blank wall | Lane "audience and arena" (crowd rebuild + PD-08 dressing), started the same day |
| Overall visuals | Orange grade, unlit presets, no contact shadows, flat sand, plain HUD | Fix 3 (PD-01/02) in flight; PD-03/04/05/07/10 follow |

## Sources
- Audit (measured, 2026-11-29): `deliverables/audits/colosseum-2026-11-29/` (report + `audit_text.txt` + evidence).
- Combat direction: `_spec/COMBAT_DIRECTION.md` (work items W01-W14).
- Presentation direction: `_spec/PRESENTATION_DIRECTION.md` (work items PD-00..PD-13).
- Measuring rig (real Chrome, real GPU path): `tools/rig/README.md`.
- New cast pipeline: `tools/cast/README.md`; outputs in `assets/cast/`.

## Releases
- **R1 — the five audit fixes.** Fix 1 render budget · fix 2 kill/death/attacks · fix 3 lighting
  (= PD-01 colour pipeline + PD-02 four presets that light the fight) · fix 4 camera + spacing
  (= camera wrap [done in fix 2], shoulder offset, W03 free mouse-look with soft lock, W04 measure /
  footwork / stamina) · fix 5 timing + input (attack on press, no input leaking through pause/menus).
  Drawing between sim steps moves into W07 (it rewrites the same view update).
- **R2 — the duel release.** New Mixamo cast + W02 move table + W05 moveset/defence rules +
  W06 controls + W07 animation driver + W08 duel AI + W09 feedback; with PD-03 grounding, PD-04 sand,
  PD-05 fighter shading, PD-06 kit, PD-07 hit effects, PD-09 framing. These are coupled and ship together.
- **R3.** W10 wounded/verdict/finisher · W11 archetypes · W12 tutorial · W13 groups + beasts ·
  W14 ladder balance · PD-08 arena dressing · PD-10/11 HUD + menus · PD-12 beasts + horse · PD-13 title.

## STATE — 2026-11-30, late (read this first; the table below is the history)
**LIVE: v65** (commit `716979de6`), verified on the live URL on the Intel chip, quiet (speed index ~3 ms):
cold boot, real duel to VICTORIA, fight median 20.9 / p99 21.7 / max 23 ms at full scale 2048x1064.
What is live: render budget (fix 1) · kill/death/attack fixes (fix 2) · colour pipeline + four lit
presets (fix 3) · shoulder camera, mouse-look, soft lock, attack on press, no pause leak (fixes 4-5) ·
rebuilt audience + podium/banners/awning/boxes/gates · projected + contact shadows, new sand · wall
winding fix · **new Mixamo fighters are the DEFAULT** (`?cast=old` = old cast) with helmets, real
clips, ground arcs off · **1.10 m hostile spacing** on otherwise-unchanged combat rules.

Committed but NOT wired into the game yet (next lane): `assets/props/kit` (18 Blender weapons /
shields / net, `kit.json` attach notes), `assets/beasts/{leopard,tiger_opt,lion,aurochs}.glb` +
`beasts.json` (per-bout file + clip map; cats now face +Z), `assets/mounts/warhorse_tex.glb`. These
were left OUT of the v65 upload (the export had them removed) — the next deploy must include them.

Uncommitted in the working tree, snapshot on `wip/colosseum-upgrade`: the full combat rework ("W04b"
+ sim round 3): `runtime/sim/combat.js`, `runtime/sim/ai.js`, `runtime/data/weapons.js`,
`tools/probe_combat.mjs`, `tools/probe_attributes.mjs`, `tools/probe_duel.mjs`, `tools/rig/personas.mjs`,
`tools/rig/sim_score.mjs` + helpers. Its whole-ladder scorecard still FAILS (team bout p1 unwinnable,
polearm pairs lopsided, heavy-spam and whiff-punish bots win too often, polearms never tire). It needs
W05 (moveset), W08 (duel AI), W11 (archetypes), W13 (groups), W14 (balance). NOTE: master's combat.js
is HEAD + the spacing patch; the working-tree combat.js is the W04b version — do not commit it by accident.

Open, in rough order of what the owner will notice:
1. Wire kit + animals + horse (blue panther still live; spatha held by the blade in the old props).
2. Camera: after the fighters swap sides it can sit beside/behind the opponent (wrong-side ~6% of
   samples, <= 0.6 s) — make it a proper lock-on (ease behind the player whenever the off-axis angle
   stays large while the hand is idle). Pointer lock on the CDN / in the portal iframe is unverified.
3. Thraex body texture: neon-lime skirt, green specks. Minotaur mantle shreds; 8 rigs have mitten hands.
4. Bodies still touch at 1.10 m (shield edges, landed blows pass through); no deliberate parry/dodge
   read in bot play; retiarius / spear moves partly improvised; no authored salute, kneel, finisher.
5. The fight itself is not yet FUN: the combat rework above (measure, footwork, stamina, quick-step,
   duel AI, verdict) is the remaining big item of the owner's brief.
6. HUD/menus (PD-10/11), hit effects (PD-07), bout-start freeze, first-hit shader link, golden-hour
   sand a little pink, title/armoury showcase fighter and crowd bake still use old assets.

Measuring rule learnt the hard way: the Intel chip throttles 10-50x under any other GPU client or CPU
load. Intel timing only on a quiet machine, gated by `tools/rig/gpu_index.js` (quiet = 3-6 ms), A/B
interleaved in one page. Lanes' own Chromes must use `--force_high_performance_gpu`. Kill orphaned
agent processes (`find`, node, blender) before measuring.

Usage at this point: 38% of the week (46% Fable). Builders run on opus; Fable only for the lead.

## Ledger
| Item | State | Evidence / commit |
|---|---|---|
| Fix 2 kill, death, attacks, camera wrap | DONE, committed | `bcb3647e9`; lead re-ran A2 in Chrome: head < 0.5 m at 2.35 s, hit-stop 0, slow-mo 1x at 1.03 s; probes unchanged |
| Fix 1 render budget | DONE, committed, LIVE | `f2f22231c`; lead's run on a clean export, Intel UHD: duel fight median 21.0 / p95 21.2 / p99 21.7 / max 22.2 ms at a 21 ms refresh (was 59.9 / 99.9 / 180 / 200), seven fighters 21.0 / p99 42.1 (was 80.4 / 380); NVIDIA scale 1.0, zero steps. Open: one first-use shader link at the first hit (sand splat / wound material not pre-warmed); ~0.8 s freeze when a bout first starts |
| Deploy R1a (fixes 1 + 2) | LIVE 2026-11-30 | 45 files; CDN index `boot.js?v=63`; cold boot + a real duel on the live URL, Intel path: fight median 20.9 / p99 21.7 ms, no errors |
| New cast: bodies, clips, engine proof | DONE, committed (not wired in) | `f1d6058e5`; 11 bodies, 92 clips; proof.json; open: helmets, mitten hands on 8 rigs, minotaur |
| W01 persona probe + baseline | DONE, committed | `caa8bd6f5`; audit bot on t2 reproduces the audit (37/40 wins, 6.3-22.6 s, 1.01 m apart); independently checked, four probe defects fixed |
| W04 measure / footwork / stamina | BUILT, NOT LANDED (uncommitted; snapshot on `wip/colosseum-upgrade`) | AI v AI: 72-75% of idle time at 1.8-2.7 m (was 5-17%), never under 1.05 m (was 0.84). Checker: unsound to ship — players die in the tutorial, novice collapses from veteranus up, walk-forward players pin the AI at 1.30 m, probe_attributes fails by design, no quick-step. Fix round W04b in flight |
| W04b fix round | BUILT, checker says UNSOUND (uncommitted) | tutorial safe again, quick-step replaces the roll, AI no longer cancels its own blows, AI v AI 73-77% in band. But outside the 7-bout ruler the ladder collapsed (team bout p1 unwinnable; polearms dominant once their thrusts really land), stop-hit fires on the wrong player, retreat-and-click exploit, novice v1 5% |
| Sim round 3 | in flight (opus) | (1) minimal ship-now spacing patch against the COMMITTED sim (`tools/rig/patches/r1b_spacing.patch`), whole-ladder proof; (2) whole-ladder scorecard `tools/rig/sim_score.mjs` and the W04 track fixed against it |
| Audience + arena band | BUILT + critic + fix-up, uncommitted | lead looked at crit2_final frames: packed varied crowd lit by the sun, stairways, marble/red podium, banners, awning, emperor's and editor's boxes with people, oak gates with dark tunnels, braziers at golden hour; crowd 16 draw calls. Intel cost NOT cleanly measured (other rig Chromes on the chip) — measure in acceptance. No Meshy spent |
| colosseum.js ellipseRing winding | FIXED by lead, uncommitted | every ring quad was wound against its normal (stone lit as if facing away); now a,d,c,b. Before/after frames tools/rig/shots/windfix; probe_arena PASS |
| New fighters in the game behind `?cast=new` (driver, grips, kit) + critic + fix-up | in flight | note for integration: the old view computes wind-up itself (bout.js ~597) and misses W04's x1.25 out-of-breath wind-up — use the swing event's windupT |
| Audience + arena band (crowd rebuild, PD-08) + critic + fix-up | in flight | — |
| Cast wave 2: W02 move table · authored clips (thrust, quick-steps, parry, shield punch) · helmets | in flight | — |
| Fix 3 = PD-00 + PD-01 + PD-02 | BUILT, uncommitted (shares boot.js with lanes still in flight) | blacks neutral: darkest 1% (30-48,7-21,0) -> (7-12,2-4,6-8); shade blue-grey; all four presets light the centre (sunlit_probe PASS); post 4 -> 3 passes; Intel duel GPU median 14.85 ms. Lead looked at after_intel frames: large improvement. Open: cool pixels 2-7% (target 12%); blocky shadows on Intel (PD-03 lane); walls lit backwards = winding bug in colosseum.js ellipseRing (reverse vertex order in its three quad() calls — do after the stands lane lands) |
| Fix 4 camera (shoulder rig, W03 mouse-look + soft lock) + fix 5 input | BUILT, uncommitted (same reason) | LMB press-to-wind-up 12-18 ms median (was 117/171); Resume click no longer attacks; target in the middle 60% of screen 100% of frames; no target flipping in groups; new keys colosseum_cam_sens / _invert_y / _assist. NOT verified: pointer lock at the CDN URL and inside the portal iframe (needs allow-pointer-lock) — check on the real site right after the deploy |
| PD-03 grounding + PD-04 sand | in flight | — |
| Helmets (six remaining: Meshy with the 150 credits left, Blender for the rest) | in flight | — |
| W02 move table · 18 authored clips · murmillo helmet | DONE, committed | `8fead3948`; probe_moves fails on 16 honest design mismatches (inputs to sim tuning) |

Known stopgaps to remove when the new cast lands: every attack plays slash1/slash2; procedural
raised-blade victory pose; old death clip (leaps before it falls); finisher clip is a spin.

## Rules for every lane
- Agents never write to git. The lead commits explicit paths only, to master, and pushes.
- Lanes share one working tree: stay inside the files the brief allows; re-read a region right
  before editing a file another lane may be in; small local edits only.
- Old uncommitted changes from 2026-10-12 are not part of this work (draco'd beasts / `_decomp` /
  warhorse, vendored `game_controls.js` v3, `index.html`). Do not commit or deploy them unreviewed.
- A change does not edit the check that judges it; changed assertions are named with the reason.
- Verify by looking at real play in real Chrome (tools/rig), not only by probes. The owner's PC
  draws Chrome on the Intel UHD chip at 50 Hz; that is the strict performance gate.

## Shipping
Deploys upload a folder, not a commit. To ship exactly what was verified:
1. Commit the verified lanes.
2. Export that commit's `games/colosseum` to a clean folder (no in-flight lane edits, no old
   uncommitted files), serve it locally, run the acceptance checks against the export.
3. `python pipeline/deploy_game.py --game-dir <export> --slug colosseum`, then fetch the live URL
   and run a boot check and one bout against the CDN.
Live: https://forgeflow-games-cdn.isimcha85.workers.dev/colosseum/index.html

## Asset production rule (owner, 2026-11-30)
"i have NOT topped up meshy and will not. continue the rest on your own ... use blender where
necessary to fix what can be fixed". Meshy had 150 credits left that day. Spend only what remains
(helmets first); everything else — remaining helmets, shields, weapons, net, leopard repaint, horse and
aurochs textures, arena dressing — is modelled and baked in Blender by script, to the same gates
(one primitive, budgets, close-up look check). Mark Blender-made pieces in their json so they can be
regenerated if credits ever return. Do not ask the owner for credits again.

## Owner decisions (recommendation in brackets; work proceeds on the recommendation unless told otherwise)
1. Drop four-direction attacks and directional guard for light chain / thrust / heavy / kick and a
   timing-only parry, with free mouse-look [yes — it is the owner's own bar: free mouse-look, one click = one attack].
2. Blood level [bloody but whole: spray, sand stains, wound marks; no dismemberment; a Full / Reduced / Off setting].
3. Kill or mercy: the crowd calls it, the player decides within four seconds [yes].
4. Champion bouts at golden hour with torches instead of a true dusk the sun cannot light [yes].
5. A twelfth plain "novice" body for the player and the tutor [yes].
6. Blue panther repainted as a leopard now; lion, horse, aurochs meshes later [yes].
7. Bundle two open-licence fonts (Cinzel, EB Garamond) [yes].
8. One extra Mixamo download batch through the owner's Adobe login (knock-down/get-up, two dodges,
   polearm thrust, stab-down finisher, kneel, salute) [yes, not urgent; R2 ships without it].
