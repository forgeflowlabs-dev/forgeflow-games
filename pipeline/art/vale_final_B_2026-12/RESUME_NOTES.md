# RESUME NOTES - vale_final_B_2026-12 (Sukri, Ilsheta, Marund: skins + pictures)

Rules: work only in this folder; no git, no deploy, nothing live. utf-8. Long runs -> logs/. Never redo a paid step whose output exists
(check work/gen/ and logs/xai_spend.jsonl first). Cap ~$3 xAI per fighter, max 2 retries per image.

Sources (read-only): RC GLBs ../vale_meshy_fighters_B/build/<f>/<f>_2k.glb ; concepts ../vale_meshy_fighters_B/concepts/views/
Live catalog copy: live/cat/catalog.json (2026.12.2); live images/models: live/img/ (fetch_live.py)
Local server: http://localhost:8765 = forgeflow-games root (already running). Viewer: this folder's viewer.html (+bg, grid, fov, sun, tx/tz)
Site copy for in-game tests: site/ (copied from fighters_B live/site; tags old, b1, ib, mb.. came along)

## Live format (measured)
- portrait 512x512 webp RGB; splash 1600x900 webp RGB; icon 128x128 PNG RGB
- style: 3D render of the fighter, painterly, on a painted Vale backdrop (cliffs, white spires, domes), fighter right of
  centre, feet near bottom, ~75-90 % frame height; portrait = head+chest on blurred backdrop; icon = head close-up on a
  warm glow ground.

## Tools (this folder)
- tools/geom_dump.mjs + tools/texmap.py -> work/tex/<f>/<mat>_attr.npz (UV-space body height / bone maps) DONE for all 3
- tools/recolor_b.py (rules + PROTECT skin masks, --debug paints rule masks), tools/skin_iter.py <sids> [--debug]
  -> work/skins/<sid>.glb + work/skins/_sheet_<sid>.jpg (base vs skin, Edge)
- tools/xai_edit.py <out> <prompt> <src..> (skips if out exists; logs/xai_spend.jsonl per fighter; cap $3)
- Pictures plan: (1) xAI removes the OLD fighter from each live splash -> work/gen/<look>_backdrop.png (1280x720)
  (2) Edge render of new GLB/skin (transparent) composited on that backdrop (3) xAI painterly pass on the composite
  (4) crop/resize to live format; check vs GLB render.

## Steps
- [x] 1 fetch live catalog + images + old GLBs
- [x] 2 copy tools, dump base textures (work/tex/<f>/base)
- [~] 3 recolour rules + skin GLBs: rules final-candidate (2026-12-20: RGB blending per rule, Marund face/beard/eyebrow
      protect, dome lower wall hg .62-.80, apron hg .25-.62, copper rule hg>=.745). Latest build = logs/iter_all_3.log,
      sheets work/skins/_sheet_<sid>.jpg, GLBs work/skins/<sid>.glb. Still to do: review sheets, copy to root <sid>.glb.
      Not possible by recolour (report open): gorgewalk rope coil on shoulder, first_bell glass bell in lamp, long_evening
      lamp finial (geometry).
  2026-12-20 later: skins FINAL (Ilsheta scarf rule hg .40-.785, neck unprotected). 6 GLBs copied to root <sid>.glb,
  checked: 0 animations, same joints as RC, same 3 materials.
- [~] 4 in-game check: tools/make_test_catalogs.py -> site tags fb0 (new bases, suggested art), fb1 (marund scale 1.2),
      fsk1/fsk2 (all skins of a fighter = 1st/2nd alt GLB). Shots: tools/compare_shots.py <f> <tag> -> shots/ (CMP_WALK=1).
      Base pictures final-encoded to root (<f>_base_splash/_portrait.webp, <f>_icon.png).
- [x] 5 suggested_art measurement: work/size/size.json (sukri ~1.10, ilsheta ~1.09, marund height-match 1.21 / area 1.32)
- [~] 6 pictures: 9 backdrops done; base composites work/pic_c/*; gen done work/gen/<f>_base_splash/_portrait.png and
      <f>_icon_r2.png (r1 icons zoomed out = rejected; r2 = tight head framing, approved). Base portraits: sukri ok,
      ilsheta ok, marund ok. Spend so far $0.49 per fighter ($1.47 total). Next: skin renders/comps/gen, final encodes.
  2026-12-20 later: ALL 21 pictures final-encoded in root (9 splash, 9 portrait, 3 icon). Skin portraits r2 (tight
  bust framing; r1 too wide), sukri_shadeprint portrait r3 (ink-black staff). Spend: sukri $0.98, ilsheta $0.91,
  marund $0.91 = $2.80. In-game: sukri + ilsheta verified (old/fb0/fsk1/fsk2); marund running.
- [x] 4 in-game: all 3 fighters verified, old/fb0/fsk1/fsk2 (+fb1 Marund 1.2). shots/_<f>_zoom.jpg
- [x] 7 art_manifest.json (suggested_art sukri 1.78/1.10, ilsheta 1.90/1.09, marund 2.25/1.20) + contact_<f>.jpg
DONE 2026-12-20. Total xAI $2.80 (sukri 0.98, ilsheta 0.91, marund 0.91). Open: rope coil / glass bell / lamp finial
(need geometry), Marund scale 1.2 = owner call.
