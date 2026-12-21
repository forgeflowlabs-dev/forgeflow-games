# vale_final_D_2026-12 resume notes (vashil, tunlan, rishal: skins + pictures)

Scope: skin recolour GLBs of the new base models + new store/UI pictures. Own folder only; no git, no deploy.
Release candidates (read only): ../vale_meshy_fighters_D/build/_vashil_v5a/vashil_2k.glb, _tunlan_v5c/tunlan_2k.glb, rishal/rishal_2k.glb
Local server: http://localhost:8765 serves forgeflow-games/ (viewer.html here = copy of fighters_D viewer).

## Live formats (live/old, from tools/dl_live.py)
portrait 512x512 WebP RGB (~22-36 KB); splash 1600x900 WebP RGB (~70-160 KB); icon 128x128 PNG RGB.
Note: fighter art.portrait/splash may differ from the base skin's portrait/splash (vashil, tunlan portrait). We make one
<fighter>_base_portrait/splash and use it for both.

## Progress log
- 12-20: folder made, live catalog + old assets downloaded (live/old, _refs.json), old montage shots/_old_montage.jpg.
- 12-20 JOB 1 SKINS built: <skin>.glb x6 in this folder (tools/build_skins.sh = recolor_d.py region-aware recolour ->
  pilot skin_variant.mjs build -> skin_preview.py). Region masks: tools/geo_dump.mjs + tools/uvlabel.py (texel -> bone group +
  per-texel bind height). Previews shots/skins_<fid>.jpg; integrity shots/skins_<fid>.json: 0 issues (tris, all sockets,
  posed box, hand->prop identical to base). Fixes made: Rishal skin protected (crystal band 325-358, chalk trim not on
  arm/hand/head), First Bell dark hem = coat below y -0.245.
- suggested_art (build/suggested_art.json): vashil 2.24/1, tunlan 2.1/1 (body = old body, head bone within 0.5 %),
  rishal 2.01/1.12 (stride calibrated at 1.12; silhouette 2.06 vs old 2.00). Measures shots/size_measure.json (measure.html).
- In-game: live/site (game build copied from fighters_D, catalogs via tools/make_test_catalogs.py: old|fdb|fd1|fd2),
  captures tools/ingame_all.sh -> shots/ingame/, logs/ingame_*.txt.
- 12-20 JOB 2 PICTURES: tools/gen_pic.py (xAI edit; inputs = this look's GLB renders build/_ref/<look>_{full,bust}.png
  [magenta-keyed, tools/ref_renders.py] + old live picture for framing/style), raw tries images/_raw/, choices + framing crops
  images/_choice.json, shipped files by tools/post.py -> images/<look>_{portrait,splash}.webp, images/<fid>_icon.png
  (+ images/_post.json). ALL 21 shipped files made. Spend logs/spend.jsonl: vashil 0.81, tunlan 0.72, rishal 0.72 (+icon).
  Retries used: vashil chalkline portrait (coat too light), first_bell splash (hem), tunlan noon_fair splash (framing),
  rishal lamplit splash (giant sword from old picture). Splash raw is 1280x720 -> upscaled to 1600x900.
- NEXT: in-game panels (shots/ingame), contact sheets (tools/contact_sheet.py), art_manifest.json.
- 12-20 DONE. In-game 12/12 captures pass (tunlan fdb re-run once: menu timeout while a second Edge job ran; passed alone),
  panels shots/ingame_<fid>.jpg, no console errors. Contact sheets shots/contact_<fid>.jpg. art_manifest.json written
  (tools/make_manifest.py checks every path exists). Nothing open except owner judgement items in the final report.
