# vale_final_C_2026-12 resume notes (kemdo, nurrow, odrum, ulkro: skins + store pictures)

Scope: own folder only; no git, no deploy, nothing live. Base models = fighters_C release candidates
`../vale_meshy_fighters_C/build/_<fid>_v5a/<fid>_2k.glb` (read-only).

## Layout
- live/catalog.json (live 2026.12.2), live/img/* (live portraits/splashes/icons), live/glb/* (live skin GLBs)
- tools/: skin_variant.mjs (pilot copy), skin_recolor_c.py + recolor_rules.py + skin_defs_c.py (rules), geo_dump.mjs +
  uv_attr.py (rest-pose xyz per texel -> 3D region rules), colour_probe.py, rest_splat.py, views.py (Edge turnaround),
  build_skins.sh (recolour -> GLB -> render)
- build/_skins/<fid>/base (dumped base textures), build/_skins/<fid>/<skin> (recoloured), build/_geo/<fid>
- <skin_id>.glb in folder root = deliverable skin GLBs
- viewer.html = fighters_C viewer + bg/grid/ty/d/fov/info params

## Log
- 2026-12-20 setup done; live assets downloaded; first-pass rules for all 8 alt skins written; building + rendering.
- 2026-12-20 (resumed after stop) STATE: all 8 skin GLBs built in folder root (skin_defs_c.py rules), integrity OK
  (logs/skin_integrity.json). Kemdo face KEEP rule being tuned (hood red smear at forehead). Size measurement done:
  work/size_measure.json, work/screen_size.json, work/suggested_art.json (scale = body-height match at game camera).
  Local test site: live/site (?cat=old|new|sk1|sk2), tools/make_test_catalogs.py, tools/ingame_all.sh (Edge in-game shots
  -> shots/ingame). Refs for pictures: tools/render_refs.py -> work/refs/ref_<look>.png (done; redo kemdo after face fix).
  Picture precedent: ../vale_art_dsl_2026-12/_tools/gen.py (xAI edit, same live formats). NEXT: kemdo face fix -> rerun
  make_test_catalogs + ingame_all (FORCE) -> gen pictures (tools/gen.py, ledger work/spend.jsonl, cap $3/fighter).

## 2026-12-20 resume 2
- Pictures DONE: tools/gen.py (xAI edit, ledger work/spend.jsonl + state/usage/xai_image.jsonl), 36 calls, $3.00 total
  (kemdo .58, nurrow .92, odrum .75, ulkro .75). Picks in tools/finalize.py; icon crops work/icon_pick.json.
  Finals in folder root (12 portraits 512 webp, 12 splashes 1600x900 webp, 4 icons 128 PNG); art_manifest.json written.
- Contact sheets: contact_sheet_old_vs_new.jpg + contact_<fid>_old_vs_new.jpg. Review sheets shots/review/.
- suggested_art scale rounded to 0.01 (kemdo 1.15, nurrow 1.25, odrum 0.97, ulkro 0.99).
- skin_integrity rerun: 8/8 ok (logs/skin_integrity2.txt).
- In-game rerun (logs/ingame_all2.txt) for all 4 with final skins; review panels shots/ingame/ingame_<fid>_old_new_sk1_sk2_zoom.png.
- In-game rerun finished for all 4 (old/new/sk1/sk2); fetched skin GLB hashes match the final files. Walk/attack/cast fine, weapons in hand.
- STATUS: all deliverables complete. Nothing left except owner judgement items (see final report).
