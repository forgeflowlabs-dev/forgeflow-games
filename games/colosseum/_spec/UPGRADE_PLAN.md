# Colosseum upgrade — plan ledger

Owner, 2026-11-30: "start fix 1 then do all 5 in order. more than this i believe the game needs a
full upgrade - all graphics upgrade, all animations and 3d rendering may need to be redone or fixed;
can use mixamo and blender ... the battle should be FUN - which it ISNT now. it should be like a REAL
gladiator game."

This file is the lead's running ledger: what is done, what is in flight, what is next, and how a
change gets verified and shipped. Update it when a lane lands. It is not deployed (`_spec` is
excluded by `pipeline/deploy_game.py`).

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

## Ledger
| Item | State | Evidence / commit |
|---|---|---|
| Fix 2 kill, death, attacks, camera wrap | DONE, committed | `bcb3647e9`; lead re-ran A2 in Chrome: head < 0.5 m at 2.35 s, hit-stop 0, slow-mo 1x at 1.03 s; probes unchanged |
| Fix 1 render budget | in flight (build → review → fix-up) | — |
| New cast: bodies, clips, engine proof | in flight | — |
| W01 persona probe + baseline, then W04 measure/footwork/stamina | in flight | — |
| Fix 3 = PD-01 + PD-02 | next, after fix 1 lands (shares post.js / boot.js) | — |
| Fix 4 camera = shoulder offset + W03 | next, after fix 1 lands (shares boot.js) | — |
| Fix 5 input | next, with W03 (shares input.js / boot.js) | — |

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
