"""Writes the xAI prompts for the pictures (work/gen/prompts/<out>.txt). Descriptions are read off the Edge renders of
each look's GLB (work/pic_r/, work/skins/_sheet_*.jpg), not invented: outfit, colours, prop and which hand holds it.
usage: python -I prompts.py"""
from pathlib import Path
P = Path(__file__).resolve().parent.parent
OUT = P / "work" / "gen" / "prompts"

WHO = {
    "sukri": "an older man with weathered brown skin, grey swept-back hair and a short grey stubble beard",
    "ilsheta": "a young woman with fair skin, short wavy auburn-brown hair and brown eyes",
    "marund": "a stout, broad old mason with a wide cheerful smile, rosy weathered skin and a long white beard with a braid",
}
PROP = {
    "sukri": "In his right hand (on the viewer's left) he holds a tall thin twisted wooden walking staff with a curled crook at the top; a small round glass cup hangs from the crook on a short cord",
    "ilsheta": "In her right hand (on the viewer's left) she holds a tall slender pole with a hanging lantern on a bracket at its top; a tall clear glass lamp-chimney with a brass collar and a small brass cap rises from the top of her hood",
    "marund": "In his right hand (on the viewer's left) he holds upright a long-handled maul with a big rectangular stone head bound with metal bands; his helmet is a tall brick dome with a row of arched windows, rim bands and a small lantern cupola on top",
}
LOOK = {
    "sukri_base": "a rust-red hooded travelling coat with a frayed hem, a dark navy wrapped tunic, a wide ochre-yellow sash with a round brass buckle, cream baggy trousers wrapped at the shins, dark brown leather boots, a rolled brown bedroll on his back; the staff is dark walnut and the cup glows with warm golden noon light",
    "sukri_stillwater": "a hooded travelling coat in wet-stone blue-grey, a deep river-teal wrapped tunic, a wide reed-green sash with a round brass buckle, pale sea-green trousers wrapped at the shins, dark leather boots, a rolled brown bedroll on his back; the staff is pale bleached driftwood and the cup glows with cool pale river-glass light",
    "sukri_shadeprint": "an ink-black violet hooded coat whose hood is pale lavender-white, an ink-violet wrapped tunic, a pale lavender sash with a round buckle, light lavender-white trousers wrapped at the shins, ink-black boots, a rolled brown bedroll on his back; the staff is ink-black and the cup glows with violet light",
    "ilsheta_base": "a green hood, a dusty-red scarf, a long cream linen coat with light-blue stripes at the cuffs and hem, a light-blue tunic, a brown leather belt with pouches, slate-blue leggings and tan knee boots; the pole is pale wood and the lantern is dark iron with brass trim, softly lit",
    "ilsheta_stillwater": "a sea-glass teal hood, a reed-green scarf, a long wet-stone blue-grey coat with sea-glass stripes at the cuffs and hem, a teal tunic, a brown leather belt with pouches, slate-blue leggings and tan knee boots; the pole is pale wood and the lantern is weathered verdigris bronze with sea-glass light",
    "ilsheta_first_bell": "an ochre hood, an ochre scarf, a long tan coat whose hem is dark umber with pale cream hour-mark stripes, a dark umber tunic, a brown leather belt with pouches, dark umber leggings and tan knee boots; the pole is pale wood and the lantern is dark iron with brass trim, warmly lit",
    "marund_base": "a sandstone-brick dome helmet with copper rim bands, green-lit window glass and a copper cupola, a rust-red quilted jacket, a patched tan canvas work apron with pockets and tools, a teal sash, navy trousers, leather bracers and brown boots; the maul head is pale grey stone with copper bands on a wooden handle",
    "marund_gorgewalk": "a slate-grey brick dome helmet with dark iron rim bands, pale slate-blue window glass and an iron cupola, a slate-blue quilted jacket, a hemp-coloured patched canvas apron with pockets and tools, an iron-grey sash, navy trousers, leather bracers and brown boots; the maul head is pale grey stone with iron bands on a wooden handle",
    "marund_long_evening": "a plum-lacquer brick dome helmet with copper rim bands, smoked-amber glowing window glass and a small copper lamp cupola on top, a dusky rose-plum quilted jacket, a warm amber canvas apron with pockets and tools, an amber sash, deep plum trousers, leather bracers and brown boots; the maul head is plum-tinted stone with copper bands on a wooden handle",
}
RULES = ("Keep the character exactly as in the image: the same face and expression, the same body proportions and build, the same pose, "
         "the same outfit, the same colours, the same prop held in the same hand. Exactly two arms, two hands with five fingers each, two legs; "
         "nothing added to or removed from the costume. No text, no letters, no logo, no watermark, no border, no extra people or creatures.")


def splash(look, f):
    return (f"Repaint this image as polished painterly fantasy game splash art, matching the soft painterly brushwork, light and atmosphere of the "
            f"background painting. The figure standing on the right is {WHO[f]}, wearing {LOOK[look]}. {PROP[f]}. Integrate the figure into the "
            f"scene: matching scene light on the figure, gentle painted rim light, a soft ground shadow at the feet, the same painterly finish as "
            f"the background. Keep the background composition and the figure's position and size. {RULES}")


def portrait(look, f):
    return (f"Repaint this image as a polished painterly fantasy game character portrait (head and shoulders), matching the painterly style of a "
            f"hand-painted game splash: soft brushwork, warm painted light, gently blurred painted background. The character is {WHO[f]}, wearing "
            f"{LOOK[look]}. {PROP[f]} (only partly in frame). Keep the framing. {RULES}")


def icon(f):
    look = f"{f}_base"
    return (f"Repaint this image as a polished painterly fantasy game character icon: a head close-up with soft painted brushwork and warm light, "
            f"on the same plain glowing background colours. The character is {WHO[f]}, wearing {LOOK[look]}. Keep the framing and the face "
            f"exactly. {RULES}")


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for look in LOOK:
        f = look.split("_")[0]
        (OUT / f"{look}_splash.txt").write_text(splash(look, f), encoding="utf-8")
        (OUT / f"{look}_portrait.txt").write_text(portrait(look, f), encoding="utf-8")
        if look.endswith("_base"):
            (OUT / f"{f}_icon.txt").write_text(icon(f), encoding="utf-8")
    print("prompts", len(list(OUT.glob("*.txt"))))
