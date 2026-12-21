"""Per-skin recolour rules for the fighters_C new models (2026-12-20, final_C). Engine: tools/skin_recolor_c.py.
Rule = R(h0, h1, smin, to_h, ks, kv, sadd, vadd, vmin, vmax, smax, soft, where, blend): texels whose hue is in [h0, h1]
(degrees, soft edges), saturation in [smin, smax], value in [vmin, vmax] and (optionally) inside the 3D region `where`
(rest pose, metres: +y up, +z = the fighter's front, +x = her left) move to hue to_h (None = keep), s*ks+sadd, v*kv+vadd.
Earlier rules win; KEEP(...) reserves texels (skin, faces) so nothing after it touches them.
Colour groups were measured with tools/colour_probe.py (k-means) and placed with tools/rest_splat.py."""
from recolor_rules import R, KEEP, box, NOT, OR, AND

SRC = {"kemdo": "Material_0 prop_glaive", "nurrow": "Material_0 prop_blade", "odrum": "Material_0 prop_ladle",
       "ulkro": "Material_0 prop_thrower"}

# ---------------- Kemdo: red leather hood/cape/skirt (h~10 s.7 v.4), cream wraps (h30 s.16 v.8), teal sleeves (h196),
# dark-brown trousers/boots (h25 s.5 v.2), bronze pauldron (+x shoulder) and belt disc, orange wrap stripes, face (eyes).
K_FACE = box(-0.10, 0.10, 1.80, 2.02, 0.03, 9)
K_BRONZE = OR(box(0.10, 0.45, 1.38, 1.75), box(-0.13, 0.13, 0.98, 1.18, 0.04, 9))
K_SKIN = KEEP(345, 45, 0.20, smax=0.68, vmin=0.06, where=box(-0.085, 0.085, 1.80, 1.95, 0.04, 9))   # eyes/brows/hair/skin (cream face cloth s<.2 follows the wraps)
# ---------------- Nurrow: navy hat (y>1.6, h243 s.75 v.16) with gold moths/trim, deep plum jacket (h324), rose inner (h349),
# brown leather belts/gloves (h16-25), dark trousers (h234 s.07), cream boots (y<0.35), dark mask (kept).
N_HAT = box(y0=1.60)
N_HAT_BRIM = AND(box(y0=1.60, y1=1.70), NOT(box(-0.20, 0.20, 1.55, 2.0, -0.20, 0.20)))   # outer ring of the cone
# ---------------- Odrum: blue quilted jacket (h213), cream apron, orange sash (h23 s.72), green felt cap (h170, y>1.76),
# carved wooden mask (h32, head front), brown trousers/boots, walnut yoke (y>1.5 behind/over the shoulders) and two
# clay resin pots (|x|>0.25, y 1.1-1.55, behind) with glowing resin, wooden ladle prop with a gold cup.
O_HEAD = box(-0.16, 0.16, 1.50, 2.0, -0.02, 9)
O_HANDS = box(0.30, 0.9, 0.6, 1.30, ax=True)   # hands + bare forearms
O_SKIN = [KEEP(10, 45, 0.20, vmin=0.25, where=O_HEAD), KEEP(12, 38, 0.25, smax=0.65, vmin=0.42, where=O_HANDS)]
O_POTS = AND(box(0.22, 0.75, 1.05, 1.56, ax=True), box(z1=0.02))
O_SASH = box(-0.32, 0.32, 0.55, 1.20)
O_BRACERS = box(0.30, 0.9, 0.85, 1.25, ax=True)
O_YOKE = AND(box(-0.75, 0.75, 1.50, 1.85), box(z1=0.06), NOT(box(-0.11, 0.11, 1.72, 2.0)))
# ---------------- Ulkro: olive hood/skirt (h53-59), cream tunic/wraps (h32 s.35 v.65), brown leather vest/quiver/boots/
# leggings (h23-28 v.25-.35), bare arms + face (skin h25-30 s.45 v.55), red sash (h0 s.9), red fletchings (quiver, y>1.55).
U_ARMS = box(0.17, 0.9, 0.70, 1.50, ax=True)
U_FACE = box(-0.09, 0.09, 1.50, 1.74, 0.02, 9)
U_SKIN = [KEEP(12, 40, 0.28, smax=0.66, vmin=0.36, where=U_ARMS), KEEP(8, 40, 0.22, smax=0.70, vmin=0.25, where=U_FACE)]
U_QUIVER = AND(box(0.05, 0.42, 0.85, 1.90), box(z1=-0.02))
U_FLETCH = box(-0.1, 0.45, 1.52, 1.9, -0.4, 0.05)

SKINS = {
    "kemdo_highrim": {"fighter": "kemdo", "desc": "A frame of wind-scoured sandstone and pale wraps, from the high rim where the light is harshest.",
        "Material_0": [K_SKIN,
                       R(20, 50, 0.20, 34, 0.45, 1.70, where=K_BRONZE, vmin=0.18, vmax=0.70),       # bronze pauldron/disc -> sandstone
                       R(345, 20, 0.40, 33, 0.36, 1.72, vadd=0.03, vmax=0.75),                    # red leather -> wind-scoured sandstone
                       R(170, 225, 0.15, 36, 0.20, 2.5, vadd=0.04),                               # teal sleeves -> pale stone
                       R(15, 45, 0.30, 33, 0.52, 1.95, vadd=0.03, vmax=0.33),                     # dark-brown trousers/boots -> sand-taupe
                       R(20, 40, 0.40, 36, 0.40, 1.30, vmin=0.40, vmax=0.75),                     # orange wrap cords -> pale sand
                       R(15, 55, 0.0, 38, 0.75, 1.06, smax=0.32, vmin=0.50)],                     # cream wraps -> paler, bleached
        "prop_glaive": [KEEP(0, 32, 0.55, vmin=0.62),                                              # burning lens stays
                        R(10, 40, 0.20, 36, 0.40, 1.85, vadd=0.04, vmax=0.42),                     # walnut shaft -> bleached
                        R(25, 60, 0.20, 38, 0.40, 1.22, vmin=0.36)]},                              # gilt frame -> sandstone
    "kemdo_long_evening": {"fighter": "kemdo", "desc": "Plum wraps, a smoked-amber frame and a lilac-tinted lens from the Serenade dusk festival, with rigid lacquer tassel plates.",
        "Material_0": [K_SKIN,
                       R(20, 50, 0.20, 30, 1.45, 0.95, where=K_BRONZE, vmin=0.18, vmax=0.70),     # bronze -> smoked amber
                       R(345, 20, 0.40, 298, 0.72, 0.78),                                         # red leather -> deep plum
                       R(170, 225, 0.15, 32, 1.20, 1.55),                                         # teal sleeves -> smoked amber
                       R(15, 45, 0.30, 330, 0.55, 0.95, vmax=0.33),                               # trousers/boots -> plum-brown
                       R(20, 40, 0.40, 34, 1.25, 0.85, vmin=0.40, vmax=0.75),                     # wrap cords -> amber
                       R(15, 55, 0.0, 306, 0.0, 0.64, sadd=0.30, smax=0.32, vmin=0.50)],          # cream wraps -> dusty plum wraps
        "prop_glaive": [R(0, 32, 0.55, 284, 0.50, 1.02, vadd=0.04, vmin=0.62),                     # burning lens -> lilac
                        R(10, 40, 0.20, 322, 0.70, 0.85, vmax=0.42),                               # shaft -> plum lacquer
                        R(25, 60, 0.20, 30, 1.40, 0.80, vmin=0.36)]},                              # gilt frame -> smoked amber
    "nurrow_noon_fair": {"fighter": "nurrow", "desc": "The snuffer hat painted with lacquer moths in rose-lilac and chalk, dressed for the Shadowless Noon fair. The mask has painted half-lids.",
        "Material_0": [R(15, 55, 0.12, 322, 0.0, 1.05, sadd=0.42, vmin=0.30, where=N_HAT),        # gold moths/trim -> rose-lilac lacquer
                       R(200, 280, 0.25, 40, 0.0, 5.2, sadd=0.06, vadd=0.05, where=N_HAT),        # navy hat -> chalk
                       R(300, 345, 0.35, 326, 0.72, 2.0, vmax=0.40),                              # deep plum jacket -> rose-lilac
                       R(335, 360, 0.15, 340, 0.85, 1.30, vmin=0.30),                             # rose inner -> brighter festival rose
                       R(255, 300, 0.20, 290, 0.70, 1.25)]},                                      # violet vials -> lilac
    "nurrow_shadeprint": {"fighter": "nurrow", "desc": "A pale printed snuffer hat with ink line-work and an ink-dipped brim. Her lullabies leave violet shadows.",
        "Material_0": [R(15, 55, 0.12, 250, 0.0, 0.22, sadd=0.25, vmin=0.30, where=N_HAT),        # gold moths/trim -> ink line-work
                       R(200, 280, 0.25, 255, 0.0, 0.95, sadd=0.30, where=N_HAT_BRIM),            # brim ring -> ink-dipped
                       R(200, 280, 0.25, 42, 0.0, 5.0, sadd=0.07, vadd=0.04, where=N_HAT),        # navy hat -> pale paper
                       R(300, 345, 0.35, 262, 0.55, 1.45, vmax=0.40),                             # plum jacket -> violet ink
                       R(335, 360, 0.15, 268, 0.45, 1.40, vmin=0.30),                             # rose inner -> pale violet-gray
                       R(5, 35, 0.25, 258, 0.40, 1.0, vmax=0.45, where=box(y0=0.40)),             # brown leather -> violet-gray leather
                       R(15, 55, 0.12, 268, 0.30, 1.25, vmin=0.30, where=box(y0=0.40, y1=1.60))]},  # gold jacket moths -> pale violet print
    "odrum_noon_fair": {"fighter": "odrum", "desc": "A rose-lilac lacquered yoke hung with painted paper lanterns and rigid ribbons, dressed for the Shadowless Noon fair.",
        "Material_0": O_SKIN + [
                       KEEP(15, 50, 0.55, vmin=0.58, where=O_POTS),                               # resin glow = the lantern light
                       R(10, 45, 0.20, 40, 0.30, 2.6, vadd=0.06, where=O_POTS, vmax=0.58),        # clay pots -> painted paper lanterns
                       R(10, 45, 0.20, 322, 0.85, 1.75, vadd=0.04, where=O_YOKE),                 # walnut yoke -> rose-lilac lacquer
                       R(195, 230, 0.20, 342, 0.85, 1.55),                                        # blue jacket -> festival rose
                       R(10, 30, 0.55, 288, 0.55, 1.15, vmin=0.30, where=O_SASH),                 # orange sash -> lilac ribbon
                       R(150, 190, 0.30, 290, 0.35, 2.1)],                                        # green cap -> pale lilac
        "prop_ladle": [R(10, 40, 0.20, 322, 0.85, 1.55, vmax=0.50, where=box(y1=2.12))]},         # ladle shaft -> rose-lilac lacquer (gold cup kept)
    "odrum_shadeprint": {"fighter": "odrum", "desc": "Ink-wash below, pale above, with light-rimmed edges; his resin pots become ink pots and his pools set in violet.",
        "Material_0": O_SKIN + [
                       R(15, 50, 0.55, 280, 0.75, 1.0, vmin=0.58, where=O_POTS),                  # resin -> violet
                       R(10, 45, 0.15, 255, 0.40, 0.55, where=O_POTS),                            # clay pots -> ink pots
                       R(10, 45, 0.15, 255, 0.45, 0.75, where=O_YOKE),                            # yoke -> ink-stained wood
                       R(0, 360, 0.0, 255, 0.55, 0.50, where=box(y1=0.98, e=0.12)),               # everything below the hem -> ink wash
                       R(195, 230, 0.15, 248, 0.25, 2.3, vadd=0.04),                              # blue jacket -> pale above
                       R(0, 45, 0.25, 258, 0.35, 0.80, vmax=0.50, where=O_BRACERS),               # leather bracers -> violet-ink leather
                       R(10, 30, 0.55, 262, 0.35, 0.75, vmin=0.30, where=O_SASH),                 # orange sash -> violet ink band
                       R(150, 190, 0.30, 250, 0.15, 2.4),                                         # green cap -> pale
                       R(15, 55, 0.0, 250, 0.35, 1.05, smax=0.40, vmin=0.50)],                    # cream apron (upper) -> pale cool paper
        "prop_ladle": [R(10, 40, 0.20, 255, 0.45, 0.55, vmax=0.50),                                # shaft -> ink
                       R(30, 60, 0.30, 275, 0.25, 1.15, vmin=0.45)]},                              # gold cup -> violet-pale
    "ulkro_highrim": {"fighter": "ulkro", "desc": "Sandstone wraps, a bleached thrower and pale dart shafts, wind-carved like the high rim of the dial.",
        "Material_0": U_SKIN + [
                       R(46, 80, 0.25, 34, 0.55, 2.6, vadd=0.02, soft=6),                                 # olive hood/skirt -> sandstone
                       R(345, 15, 0.50, 18, 0.32, 1.20),                                          # red sash/fletch -> pale rust-sand
                       R(0, 40, 0.25, 30, 0.72, 1.45, vadd=0.02, vmax=0.62, where=U_QUIVER),     # quiver leather -> sand-brown
                       R(15, 40, 0.30, 30, 0.75, 1.50, vadd=0.02, vmax=0.42),                     # brown leather -> warm sand-brown
                       R(15, 50, 0.0, 36, 0.70, 1.12, smax=0.36, vmin=0.45),                      # cream wraps -> sandstone wraps
                       R(0, 360, 0.0, 36, 0.2, 2.4, smax=0.20, vmax=0.45, where=U_QUIVER)],       # dark dart shafts -> pale
        "prop_thrower": [R(345, 15, 0.50, 20, 0.30, 1.30),                                        # red fletching -> pale rust
                         R(10, 40, 0.20, 36, 0.35, 1.85, vadd=0.04)]},                             # carved wood/copper -> bleached
    "ulkro_long_evening": {"fighter": "ulkro", "desc": "A plum hood and smoked-amber dart heads from the Serenade dusk festival. A rigid lacquered fan stands behind the quiver.",
        "Material_0": U_SKIN + [
                       R(46, 80, 0.25, 312, 0.95, 1.25, soft=6, where=box(y0=1.45)),                      # olive hood -> plum
                       R(46, 80, 0.25, 320, 0.70, 1.10, soft=6),                                          # olive skirt -> dusk plum
                       R(345, 15, 0.50, 330, 0.75, 0.80),                                         # red sash/fletch -> plum-magenta
                       R(0, 360, 0.0, 30, 0.0, 1.35, sadd=0.70, smax=0.20, where=U_QUIVER)],      # steel dart heads/shafts -> smoked amber
        "prop_thrower": [R(345, 15, 0.50, 318, 0.75, 0.80),                                       # red fletching -> plum
                         R(0, 360, 0.0, 30, 0.0, 1.0, sadd=0.65, smax=0.15, vmin=0.35)]},           # steel dart head -> smoked amber
}
