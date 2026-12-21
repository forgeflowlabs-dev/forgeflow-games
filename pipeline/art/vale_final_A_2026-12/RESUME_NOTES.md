# vale_final_A_2026-12 resume notes (burdam, ervet, hesmi: skins + store pictures)

Scope: JOB 1 recolour skin GLBs of the NEW base models; JOB 2 new portrait/splash (+ icon) per look. Own folder only,
no git, no deploy, nothing live. Base models = release candidates in ../vale_meshy_fighters_A/build/_<f>_v5a/<f>_2k.glb (read only).

## Layout
- live/catalog_2026.12.2.json = live catalog; live/old/ = live images + old skin GLBs (downloaded with a browser UA)
- live/site = local game copy (copied from fighters_A; catalog/assets HARD-LINKED to save disk - only ADD files there)
  test tags: ?cat=fc (new base models), ?cat=fs1 (all skins of the 3 = 1st alt recolour), ?cat=fs2 (2nd alt). &tier=high forced.
- viewer.html = fighters_A viewer + bg= nogrid= noinfo= ty= params
- tools/skin_recolor.py (rules per skin, joint-region masks from build/_skins/<f>/uv_tris.json via tools/uv_tris.mjs)
- tools/skins_build.sh <skin ids> = recolour -> <skin>.glb -> Edge renders shots/new_<skin>_*.png
- tools/skin_compare.py <f> -> shots/_skincmp_<f>.jpg ; tools/compare_shots.py <f> <tag> (in game) ; tools/make_skin_catalog.py

## Progress
- 2026-12-19: live assets downloaded (portrait 512x512 webp, splash 1600x900 webp, icon 128x128 png RGB).
- Skins: all 6 GLBs built at folder root (<skin_id>.glb). Rules tuned (burdam coat-first order + ARM region; ervet lamplit
  walnut/oxblood/amber visor; hesmi face protected by head/neck region). Viewer renders checked (shots/_skincmp_*.jpg).
- Structural check (tools/skin_struct_check.mjs, logs/skin_struct_check.txt): all 6 skins ok = same nodes, skeleton,
  every vertex/UV/weight/index, same non-base-colour material props; only base-colour images differ; 0 animations.
- In game (logs/ingame_all.txt, shots/cmp_<f>_<tag>_*.png, shots/ingame_<f>_fc_fs1_fs2[_zoom].png): burdam fc + fs1 done
  (console: 0 errors; fs1 fetched base + 9a1d21e0aaa4-burdam_stillwater.glb).
- JOB 2: tools/gen.py (xAI edit, inputs = live slot image + images/_work/refs/ref_<look>.png [+ concept for base]),
  spend ledger images/_work/spend.jsonl (CAP $3 per fighter). burdam_base: splash a,b; portrait a,b,c (c best: mask cuts,
  dark sleeves; haft not red). Batch 'a' (splash+portrait) for the other 8 looks running -> logs/gen.txt.
  Then: review, retries (max 2 per image), icons (gen.py <f>_base icon <tag> uses the new base portrait), picks.json,
  python -I tools/finalize.py, python -I tools/contact.py.
- 2026-12-20 JOB 2 DONE: picks in images/_work/picks.json, finals at folder root (finalize.py), art_manifest.json,
  contact_<f>_old_vs_new.png + contact_sheet_old_vs_new.png (contact.py). xAI 28 calls, $2.33 (burdam .93, ervet .66,
  hesmi .74). Retries used: burdam_base portrait (c), burdam_almanac portrait (b), ervet_lamplit splash (b: 'a' had 2 swords),
  hesmi_shadeprint splash+portrait (b: purple trousers / masculine face).
- In game: burdam + ervet fc/fs1/fs2 verified (0 console errors, base + skin GLB fetched). hesmi running (logs/ingame_all.txt);
  when done: python -I tools/ingame_panel.py hesmi fc fs1 fs2 --zoom and grep the console files.
- NEXT (old line): in-game check fc/fs1/fs2 per fighter (logs/ingame_*.txt), then JOB 2 images (xAI), manifest, contact sheets.
- 2026-12-20 ALL DONE: hesmi in game fc/fs1/fs2 verified (0 console errors; base + gorgewalk / shadeprint GLB fetched),
  panel shots/ingame_hesmi_fc_fs1_fs2_zoom.png. Nothing left open except owner judgement (see report).
