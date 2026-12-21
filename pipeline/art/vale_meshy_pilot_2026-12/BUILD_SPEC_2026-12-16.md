# How we build a VALE character properly (research brief, 2026-12-16)
Labels: [OFFICIAL]=Meshy/xAI docs, [3RD]=blog/vendor, [INF]=inferred, [UNK]=unknown, test once.

## Route
Consistent FRONT + BACK + SIDE reference images -> Meshy Multi-Image-to-3D, ai_model meshy-7.5, geometry_resolution 4k -> low-poly model (add_low_poly) -> check -> rig. Avoid meshy-6 (retires 2027-01-28) and meshy-7 (stops 2026-12-31). meshy-7.5 added 2026-12-04 [OFFICIAL changelog].
- Multi-image: image_urls 1-4 images, FIRST = front view; with 7.5 extra views left/back/right/top/bottom allowed (max 4 total). JPG/PNG/WebP, <=20MB, >=32px. [OFFICIAL]
- Smart topology (meshy-t2.5 / t3-preview) is NOT available on multi-image [OFFICIAL pricing]; single image only. Real trade-off: multi-view vs clean smart topology.
- pose_mode: a-pose (better shoulder skinning) or t-pose (best for rigging). [OFFICIAL]
- symmetry_mode and surface_mode are deprecated, no effect. [OFFICIAL]
- texture: should_texture true, enable_pbr true, texture_resolution 4k (needs Meshy 7/6 texture model), texture_prompt <=800 chars, image_enhancement false (keeps the input look). remove_lighting only for Meshy 6 texture model. [OFFICIAL]
- should_remesh default false (raw high-poly). target_polycount 100..300000, topology triangle|quad. add_low_poly true (+10 credits, needs 7.5), low_poly_detail high|low. CONFLICT in docs: changelog says low-poly has UVs+normal map, image-to-3d page says no colour texture, retexture needed -> TEST ONCE. Does Remesh keep textures? [UNK] -> TEST.
- Retexture /openapi/v1/retexture: input_task_id or model_url; style via text_style_prompt | image_style_url | multiview_image_urls (1-4, front first, needs meshy-7); enable_original_uv true keeps UVs; 4K textures, 8K=15cr; ~10cr. Fixes texture without regenerating mesh.
- Rigging: textured humanoid GLB, <=380,000 tris, face +Z. skeleton_template mixamo|unity_humanoid|...; include_fingers (needs clearly separated fingers); Rigging Check 1 credit; walk+run included; animations 3 cr each. Cannot rig faces/tails; loose cloth has no physics.
- Meshy image tools: image-to-image / text-to-image take 1-5 reference images; models nano-banana-2, gpt-image-2-6-sunburst; generate_multi_view true gives ~3 views (may return fewer; angles/consistency [UNK]); 6 credits each with nano-banana-2.

## Credits per fighter [OFFICIAL pricing]
multi-image 7.5 + 4K textures 30, +5 4K geometry, +10 low-poly, rig check 1, rig 5 => ~51; +3 per extra Meshy animation; retexture 10 (15 at 8K).

## Reference images (per fighter)
>=1024px long side, plain background (background removed on every view), same soft even light in every view, no cast shadows (shadows give black patches).
1 FRONT A-pose: arms 30-45 deg from body, open hands with SEPARATED fingers, neutral face, feet apart.
2 BACK. 3 RIGHT SIDE. 4 LEFT SIDE or 3/4 (max 4 images).
Companion (for us, not sent to Meshy): hands detail sheet, prop sheet, colour callouts.
Avoid: capes, long skirts, loose sleeves, huge shoulder pads; props merged with the body; baked/painted shading.
Weapons: Meshy tutorial says attach props to a bone after rigging. (Our own finding: separate props flopped and penetrated; Ardit v3 baked-in weapons worked better. Decide with evidence; keep weapon clear of the body in the pose.)

## Making views consistent [INF]
Lock FRONT first = the design. Derive back/side from it with an image-edit model given the front as reference ("same character, same costume, rotate to back view, same pose, plain background"). Review all views side by side before spending 3D credits.
- xAI: POST https://api.x.ai/v1/images/edits, model grok-imagine-image-2.0 (check exact name via GET /v1/models), up to 5 source images, ~$0.04/img; consistency [UNK] - test.
- Meshy image-to-image nano-banana-2 (6 credits), same account.
- Others (fal Nano Banana 2 Edit, FLUX.2 pro Edit, Kontext) ~$0.04 [3RD].
Bake-off on ONE pilot character: xAI edits vs Meshy nano-banana-2; pick by costume consistency.

## Checks before spending credits
Same proportions/costume/colours in all views; fingers separated, limbs have gaps, hands empty or cleanly gripping; no cast shadows; backgrounds removed; owner approves the invented back view.

## Checks after generation
1 Compare front/side/back against refs. 2 Untextured/geometry: fused fingers, holes, cloth shells - fix before texture. 3 Rigging Check (1cr), +Z, <380k tris. 4 Rig with include_fingers true (skeleton mixamo is what our pipeline uses). 5 Rig test: walk cycle, shoulders/hips/elbows/cloth. 6 Texture wrong only -> Retexture (10cr).

## ~10k triangles with 4K detail [INF]
No Meshy setting documents this. Options: add_low_poly (cheapest, if its normal map+UVs hold); Remesh to ~10k (does it keep textures? test); else bake high->low in Blender (normal, AO, base colour onto clean UVs). Weapons/capes separate or avoided.

## Open risks
xAI view consistency; low-poly texture behaviour; Remesh keeping textures; smart topology vs multi-view trade-off; meshy-7.5 GLBs 2-3x larger; docs change fast; Meshy cannot do precise weapon-grip hands/capes (Blender work); back view is invented - owner approves.
