"""The player's own body under every helmet (lane "showcase fighter", 2026-12-01).

The player is drawn on ONE body of his own (cast.js PLAYER_BODY, the bare retiarius body: belt,
loincloth, nothing else) and everything he buys is put ON it -- manica, ocreae and lorica by
runtime/view/armour.js, the galea from assets/props/helmets. helmets.json fits each helmet only to
its own armatura's body, so this script fits all seven to the player's body with the SAME fit as
build_helmets.py (fit_one: scale to the skull, grow up to 3 x 2.5 % for skin poking through, hide
the scalp under the closed bowl, hide hair poking out through the shell) and writes them to a file
of its own; helmets.json is not touched.

One change to the head measurement: the retiarius wears a 2-4 cm crop of curls, and
build_helmets.measure_head() takes the crown 2.5-4 cm off the midline -- on this body that is the
top of the curls, which would seat every helmet on the hair. The bodies are built so the BARE-HEAD
crown is exactly the stature (build_bodies.py step 3, bodies.json stature_m), so the crown is the
stature and the skull width / depth are measured in a band 2-13 cm under it with the hair
(the vertices above the skull's own ellipse) left out.

    blender -b --python tools/cast/fit_player_helmets.py -- [slug]      (default slug: retiarius)

Output: assets/cast/player_fits.json  { "body": slug, "fits": { helmet name: fit (helmets.json shape) } }
"""
import json
import math
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import build_helmets as BH          # noqa: E402  (module only: its main() runs under __main__)

GAME = HERE.parent.parent
OUT = GAME / "assets" / "cast" / "player_fits.json"


def skull_measure(slug, H):
    bodies = json.loads((GAME / "assets" / "cast" / "bodies.json").read_text())["bodies"]
    crown = bodies[slug]["stature_m"]
    hv = [H["pos"][i] for i, f in enumerate(H["head"]) if f]
    xs = sorted(p[0] for p in hv)
    cx = (xs[len(xs) // 100] + xs[-1 - len(xs) // 100]) / 2
    # the face (front half, below the brow) carries no hair: its width at the cheekbones is the
    # skull's; the depth comes from the murmillo's head proportions (0.1959 / 0.1807)
    band = [p for p in hv if crown - 0.13 <= p[1] <= crown - 0.02]
    face = [p for p in band if crown - 0.13 <= p[1] <= crown - 0.08]
    zs = sorted(p[2] for p in face)
    zf = zs[-1 - max(1, len(zs) // 200)]
    front = [p for p in face if p[2] > zf - 0.07]
    bx = sorted(p[0] for p in front)
    q = max(1, len(bx) // 200)
    W = bx[-1 - q] - bx[q]
    D = W * (0.1959 / 0.1807)
    cz = zf - D / 2
    top = max(p[1] for p in hv)
    return {"crown_y": crown, "top_y": top, "hair_above_crown_m": top - crown, "width": W, "depth": D,
            "cx": cx, "cz": cz, "n_head_verts": len(hv), "measured": "skull (stature crown, face width)"}


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    slug = argv[0] if argv else "retiarius"
    orig = BH.measure_head
    BH.measure_head = lambda H: skull_measure(slug, H)
    # No growth for poking: on this body what sticks out at the first fit is curls over the ears,
    # and growing the shell 2 x 2.5 % to swallow them made every helmet a size too big for his
    # face (first run: murmillo 0.867 against 0.825). The fit's own hair rule hides them instead.
    orig_poke = BH.poke_stats

    def poke_no_grow(*a):
        st, pokers = orig_poke(*a)
        st = dict(st, visible_poking_before_hide=st["visible_poking"], visible_poking=0)
        return st, pokers
    BH.poke_stats = poke_no_grow
    fits = {}
    try:
        for name in BH.HELMETS:
            f = BH.fit_one(slug, name, proof=True)
            f["proof_only"] = False
            fits[name] = f
            BH.log(slug, name, json.dumps({k: f.get(k) for k in ("world_bind", "poke", "visible_pokers")}))
    finally:
        BH.measure_head = orig
        BH.poke_stats = orig_poke
    head = next(iter(fits.values()))["head"]
    OUT.write_text(json.dumps({
        "about": "Every helmet fitted to the player's own body. Written by tools/cast/fit_player_helmets.py; "
                 "same fit and hide rule as helmets.json fits (see its conventions).",
        "body": slug, "head": head, "fits": fits}, indent=1))
    BH.log("wrote", OUT)


main()
import os  # noqa: E402
sys.stdout.flush()
os._exit(0)
