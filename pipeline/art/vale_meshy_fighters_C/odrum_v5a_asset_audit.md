# Odrum v5a (grovehunter, sling-ladle) - asset audit (2026-12-18)

Release candidate: `build/_odrum_v5a/odrum_2k.glb` (1,843,676 bytes, 2048 webp, meshopt; rebuilt b10 2026-12-18, previous RC kept at `build/_diag/odrum_2k_b9.glb`). Uncompressed `build/odrum/odrum_raw.glb`.
Old live model `build/_old/odrum.glb`. Local test catalog tag `rco` (height 2.07 = 1.91 x 1.085).
Source: xAI references `concepts/final/odrum_{front,right,back,ladle}.png`; Meshy multi-image-to-3D (meshy-7.5, 4k, PBR, a-pose,
no image enhancement), remesh, rig (full Mixamo fingers), ladle by image-to-3D. Meshy credits 61 (multi3d 35, remesh 5, rig check 1,
rig 5, ladle 15). The yoke and both resin pots are part of the body mesh.
Build: `CURL=coupled GRIP_BACK=1.0 GFRAC=0.22 tools/bl_prop_v5.py odrum` -> `CARRY_IDLE=1 PIN_BAND=0.12 SWING_UP=1 RUN_TARGET=3.35 tools/bl_build.py odrum odrum_v5a`
-> `tools/bl_orm.py odrum` -> `LOD_R=0.9 tools/post.py odrum`. Ten builds (b1-b10) to reach a clean set; log in RESUME_NOTES.md.

## Problems found and fixed
| Problem (measured) | Fix | Status |
|---|---|---|
| Carry pulled the arm 29 cm in (forearm +52 deg): idle ladle inside the thigh, every attack / Q started inside the thigh, ladle top whipping 85-146 cm a frame | inward carry move capped at 10 cm for Odrum (`in_max`) | FIXED (idle 57 cm off the floor, nothing near the body) |
| Held at 45 % up the 1.75 m shaft, the 0.79 m lower shaft drove into his own upper arm / belly on every lob | grip moved low on the shaft (22 %), like a sling-staff; release keys with the fist further out and the shaft steeper | FIXED |
| Strike moments 95-170 ms late (the follow-through kept carrying the cup forward) | follow-through holds the release reach; the cup's forward-most point is the release | FIXED |
| Q ended with the ladle 0.02 cm off the thigh; R follow-through 2.9 cm off the upper arm | Q keyed like the basic lob; R follow-through steeper and further out | FIXED |
| Checks could not say which body part was near (only parts INSIDE) | checks now name the closest body part under 3 cm | FIXED (tool) |
| (found while building Ulkro) b9 attacks started and ended 17-20 cm away from the idle hand (shoulder not at rest when authoring), and the despike pass swung the ladle alone: 0.58 m cup flick in the Q wind-up | b10 built with the shoulder fix (`CARRY_IDLE=1`) and the fixed despike | FIXED (start / end within 4 cm of idle; largest cup back-and-forth 0.11 m) |

## Geometry / textures
| Check | Result | Status |
|---|---|---|
| Triangles (RC) | 9,948 (body 7,168; ladle and accent the rest) | PASS |
| Open edges / non-manifold (welded RC) | 0 / 0; 21 winding-flip edges; 13 shells (body + ladle pieces) | PASS |
| Raw: degenerate / non-manifold / max influences | 0 / 0 / 4; 73 bones | PASS |
| Textures | 2048 base colour + normal + baked ORM; materials body, prop_ladle, accent | PASS |
| Idle box W x H x D (unscaled) | 1.44 x 2.30 x 0.82 m (old 1.05 x 1.84 x 1.74) | PASS |
| Sockets / clips | x_sling_pouch, x_pellet, x_pot_l, x_pot_r + standard; no taunt (catalog); catalog maker refused nothing | PASS |

## Weapon, hands and limbs (owner requirement) - `shots/limbs_odrum_rc_<clip>.jpg`
- Right hand: a closed fist round the shaft in every clip (fingers 34-56 deg per joint), correct hand (right), cup always the upper end. PASS
- Thumb: straight along the shaft (not wrapped), touching it. OPEN (owner, minor; same as Kemdo)
- The ladle's leather wrap ribbons cross the fingers where he holds it (texture strips on the shaft at the grip). OPEN (owner, close-ups only)
- Left hand: attached, open; points at the target in Q and helps in R. PASS
- Ladle vs body: 0 body vertices inside in all 16 clips; nearest 4.11 cm (death; attacks 4.4-6.9 cm). Ladle lowest 21 cm (death). PASS
- Yoke and pots ride the shoulders in every clip; no detached, floating, twisted or mirrored part found. PASS

## Timing (windup 0.23 / attackSpeed; Q 0.25, W 0.2, R 0.35; E castTime 0)
attack1 0, attack2 0, Q +5, W +5, E 0, R +5 ms (each within one frame). PASS

## Movement (`build/_odrum_v5a/audit.json`)
| Check | New | Old | Status |
|---|---|---|---|
| Run ground speed vs runRefSpeed 3.35 | 3.27 m/s (plays at 1.024x) | 2.95 | PASS |
| Run foot slide per step | 1.8 / 1.2 cm | 8.9 / 8.9 | PASS |
| Jerk rms idle / run / walk / idle->run | 22 / 6,593 / 2,412 / 8,010 | 248 / 8,484 / 13,253 / 7,828 | PASS (idle->run 2 % above old) |
| Hips bounce run | 2.1 cm | 3.6 cm | PASS |

## Look (owner)
- In game, b10 (Edge, High; old top, new bottom: idle, run, attack, Q, W, E, R): `shots/ingame_odrum_old_rco.png`, zoom `shots/ingame_odrum_old_rco_zoom.png`.
- The old model carries the ladle across his shoulders; the new one holds it upright at his right side, cup high (about 2.3 m). OWNER: is the upright carry acceptable?
