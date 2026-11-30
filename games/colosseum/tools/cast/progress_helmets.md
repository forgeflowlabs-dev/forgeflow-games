# Lane "helmets" — progress (2026-11-30, PARTIAL: blocked on Meshy credits)

Resume: `python tools/cast/build_helmets.py status` (balance), then `meshy` -> `build` -> `fit` -> `shots`
-> `sheet` (README "Helmets"). Rig Chrome on port 9666.

## Done
- [x] `build_helmets.py`: Meshy stage (credit gate, resumable state), Blender build (weld, stand removal,
      cavity measure, normalise, decimate, UV, bake albedo + normal, Draco/WebP export), fit, look, CDP shots, sheet.
- [x] **murmillo.glb**: 3,379 tris, 164 KB, one primitive / one material, 512 WebP albedo + normal,
      metallic 1 / roughness 0.38, no emissive. Gate PASSED. Rebuild byte-identical. Looked at: `qc/helmet_murmillo_file.png`.
- [x] Fit of murmillo on murmillo (`fits.murmillo`) + fit proof of that helmet on all seven wearers (`proof_fits_murmillo`).
- [x] Bench additions (viewer.js, additive): helmet mount, hide rule, `env=1`, ground guard, helmet cameras.
      Triangle order = Blender on all 7 bodies; helmet offset drift vs the head bone ~1e-15 m in guard and attack (no swim); 0 page errors.
- [x] Screens, all opened: `qc/helmet_murmillo_*.jpg`, `qc/helmet_proof_murmillo_on_<slug>_*.jpg`, `qc/_sheet_helmets.jpg`.

## Remaining
- [ ] Six helmets (secutor, thraex, hoplomachus, provocator, eques, crupellarius) NOT generated. Meshy balance
      150 credits; the brief stops a batch that would leave < 500. Estimated need ~180 credits + the 500 floor
      -> top up to >= ~700, then `meshy` (look at each preview), `build`, `fit`, `shots`, `sheet`.
- [ ] Scissor: the secutor shape, blackened (runtime tint of the secutor file) once secutor exists.

## Decisions
- Murmillo rebuilt from the galea by Blender decimate + bake (0 credits) instead of Meshy remesh.
- Metal/rough as factors, not an ORM map (the budget allows ORM 256; the renders did not need it).
- Hair: hidden by rule + triangle runs (no body edits). Scale growth capped at +7.7 % so a mane does not turn a helmet into a bucket.
- Death: ground guard in the bench (pitch <= 20 deg + lift). Measured lift at the end of ss_death_back: 7.1-10.5 cm.

## Open problems
- The galea is not a historical murmillo silhouette: small brim, open Corinthian-style eye slots, no grille.
  Its look is kept as the brief asked; a regenerated murmillo would fix the silhouette (credits).
- Death end: the dead man's head lies ~11 cm above the sand, closer than the shell is thick, so the helmet is
  lifted 7-10.5 cm off the skull at the end of ss_death_back (visible in a close camera,
  `qc/helmet_murmillo_death_head.jpg`; not at fight distance). Better: knock the helmet off at death, or a head lift
  in the death pose (runtime lane).
- Crupellarius wearing the galea (proof only): 848 hair vertices poke; 389 triangles hidden, 180 vertices still
  outside (strands at the neck). His own closed pot helm should cover the hair: re-check once it is built.
- The helmets need `scene.environment` (the game has one) or the metal renders black.
