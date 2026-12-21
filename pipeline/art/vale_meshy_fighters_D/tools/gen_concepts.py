"""VALE Meshy pilot, step 1: clean rig-ready concept art via xAI grok-imagine-image (~$0.02 each).

usage: python gen_concepts.py <fighter> [tag]
Writes concepts/<fighter>[_tag].jpg. Key from claw_lib.secrets (never printed).
"""
import base64, datetime, io, json, sys, urllib.request
from pathlib import Path

sys.path.insert(0, r"C:\Users\TestRun\Claude Claw\scripts")
from claw_lib import secrets  # noqa: E402

HERE = Path(__file__).resolve().parent.parent
OUT = HERE / "concepts"
XLEDGER = Path(r"C:\Users\TestRun\Claude Claw\state\usage\xai_image.jsonl")

POSE = ("Full-body 3D game character model reference, front view, entire figure from top of head to feet visible "
        "with margin, standing in a symmetrical A-POSE: both arms held straight out and angled about 45 degrees down "
        "from the shoulders, well clear of the body, elbows straight, legs straight and apart with a clear gap between "
        "the legs, feet flat. BOTH HANDS EMPTY, each hand closed in a LOOSE GRIP FIST as if holding an invisible pole, "
        "fingers curled with the individual fingers clearly visible. NO weapon, NO shield, NO staff, NO rod, nothing held, "
        "nothing floating. NO cape, NO cloak, NO scarf ends. Facing the camera, centered, plain flat neutral mid-grey "
        "background, soft even studio lighting, no cast shadow, stylized painterly PBR game art, no text, no border.")

# v2 (re-roll, owner 2026-12-16): relaxed OPEN hands so Meshy models real fingers and include_fingers rigs them
POSE_OPEN = ("Full-body 3D game character model reference sheet, FRONT VIEW, entire figure from top of head to feet "
             "visible with margin, standing in a symmetrical A-POSE: both arms straight and angled about 45 degrees down "
             "from the shoulders, well clear of the body, legs straight and apart with a clear gap, feet flat. "
             "BOTH HANDS EMPTY AND OPEN, relaxed: palms facing the thighs and turned slightly toward the camera, "
             "the thumb and ALL FOUR FINGERS clearly visible and SEPARATED with small gaps between them, each finger "
             "slightly curled, five digits on each hand, normal human finger length, NOT a fist, NOT a mitten. "
             "NO weapon, NO shield, NO staff, NO rod, nothing held, nothing floating, NO cape, NO cloak. Neutral "
             "expression. Facing the camera, centred, plain flat neutral mid-grey background, soft even studio "
             "lighting, no cast shadow, stylized painterly PBR game art, no text, no border.")

SUBJECT_V2 = {
    "ardit": None,  # filled below from SUBJECT
    "vashil": ("Vashil, a tall slender robed bell-ringer cleric in COLOURFUL pale tones (not grey, not white-on-white): "
               "warm chalk-cream robes #E8DFC8 with wide PALE SKY-BLUE #8EC3E6 panels down the front and on the sleeve "
               "cuffs, a pale-blue sash with a glassy teal #5FB8C8 buckle, an ankle-length robe SPLIT at the front and "
               "sides so both trouser legs (soft blue-grey #7F97AD) and pale boots are clearly separated, fitted sleeves "
               "ending at the wrist (no hanging sleeves) so the bare hands are fully visible, a wrapped cream shawl collar "
               "trimmed pale blue. Head: a smooth cream close hood with a frosted translucent GLASS visor band across the "
               "eyes tinted pale aqua-blue and glowing faintly, faceless. NO halo, nothing above the head."),
    "marund": ("Marund, a stout chibi-proportioned dome mason: big head about one third of his height, short sturdy body, "
               "SHORT and SLIM arms (thinner than his legs) with SMALL hands in proportion to the arms, clearly separated "
               "arms and legs. He wears a wide ironstone dome-cap like a small stone dome with little arched glowing "
               "amber lamp windows around it, the cap sits on his head; under it a smooth carved walnut-wood mask face. "
               "Brown felt work tunic with a patched tan felt apron, a belt, rolled sleeves, slim forearm wraps, baggy "
               "trousers tucked into heavy brown work boots. Palette warm grey-brown #6E6358, tan #A58A6C, walnut, "
               "amber window glow."),
}

SUBJECT = {
    "ardit": ("Ardit, an armoured pavise bearer: a broad tall man in chalk-white and blued-steel plate armour, "
              "a flat-crowned great helm with a narrow dark visor slit, pale chalkstone breastplate with blue steel edging, "
              "blue pauldrons, blue steel tassets over chalk-white cloth, blue greaves and sabatons. Palette chalk white, "
              "steel blue #5B7FB5, pale sand. Heroic but grounded proportions."),
    "vashil": ("Vashil, a tall slender robed bell-ringer cleric: chalk-pale cream robes in fitted layers, an ankle-length "
               "robe that is SPLIT at the front and sides so both trouser legs and boots are clearly separated, fitted "
               "sleeves that end at the wrist (no hanging sleeves), a wrapped chalk-white shawl collar fitted close to the "
               "shoulders, a sash at the waist, soft pale boots. Head: a smooth chalk-white close hood with a frosted "
               "translucent glass visor band across the eyes, faceless. NO halo, nothing above the head. Palette chalk "
               "cream #E1DCCF with cool grey-blue #A7B5C2 trims."),
    "marund": ("Marund, a stout chibi-proportioned dome mason: big head about one third of his height, short sturdy body, "
               "SHORT but clearly separated arms and legs. He wears a wide ironstone dome-cap like a small stone dome with "
               "little arched glowing amber lamp windows around it, the cap sits on his head; under it a smooth carved "
               "walnut-wood mask face. Brown felt work tunic with a patched felt apron, a belt, rolled sleeves, padded "
               "forearm wraps, baggy trousers tucked into heavy brown work boots. Palette warm grey-brown #6E6358 and tan "
               "#A58A6C, amber window glow."),
}

# v3 (owner 2026-12-16, last Ardit attempt): weapons built INTO the one mesh, chunky stylised LoL-like look matching the
# old VALE models (chunky unified shapes, saturated colour blocking, glowing cyan dawnglass, gold trim)
ARDIT_V3 = ("Ardit, a stylised hand-painted MOBA hero in the style of League of Legends splash-ready 3D game models: a broad, "
            "CHUNKY armoured pavise bearer with bold simplified shapes and big readable proportions (large pauldrons, "
            "thick gauntlets, sturdy legs, slightly oversized hands and boots). Strong saturated colour blocking: "
            "chalk-white plate armour, deep blued-steel #2F5FB8 pauldrons, gauntlets, tassets and greaves, bright GOLD "
            "trim on the edges, a flat-crowned great helm with a GLOWING CYAN visor slit. "
            "WEAPONS ARE PART OF THE MODEL: in his RIGHT HAND he grips a sturdy SPEAR, the shaft held VERTICAL and "
            "straight, passing THROUGH his loosely closed right fist, the spearhead above his head (a glowing cyan glass "
            "spearhead with gold binding), the butt end a little above the ground, the whole spear OUTSIDE the body and "
            "clear of his right leg. On his LEFT FOREARM he carries a GLASS PAVISE SHIELD strapped snug to the OUTER side "
            "of the forearm, UPRIGHT (vertical, tall rectangle with a slightly rounded top), medium size (from about his "
            "shoulder to his knee), a thick blued-steel and gold frame around GLOWING CYAN translucent dawnglass, the "
            "shield held OUT to his left side clear of his torso and leg with a visible gap, its face toward the camera's "
            "left-front. ")
POSE_V3 = ("Full-body 3D game character model reference, FRONT VIEW, entire figure including the spear tip and the feet "
           "visible with margin, standing in a symmetrical A-POSE: both arms straight and angled about 40 degrees down "
           "from the shoulders, well clear of the body, legs straight and apart with a clear gap between the legs, feet "
           "flat. Only the two weapons described, nothing else held, nothing floating, NO cape, NO cloak. Facing the "
           "camera, centred, plain flat neutral mid-grey background, soft even studio lighting, no cast shadow, "
           "stylised hand-painted game art, vibrant saturated colours, clean silhouette, no text, no border.")

# v3 for the two archer/herder fighters (2026-12-16): same method as ARDIT_V3, weapon built into the one mesh.
STYLE_V3 = ("a stylised hand-painted MOBA hero in the style of League of Legends splash-ready 3D game models, CHUNKY bold "
            "simplified shapes, big readable proportions (slightly oversized hands and boots), calm mid-value base colours "
            "with ONE vivid glowing accent only, the lightest values on the head and upper body and darker values toward "
            "the feet, matte flat-lit painted textures, no baked cast shadows, no rim-light glare. ")
LISVEL_V3 = ("Lisvel, " + STYLE_V3 +
             "A sturdy young female morning archer with a chunky, slightly stylised build, in a FITTED tunic (pale cream "
             "#D8D2C2) that ends at the hips, fitted trousers in calm grey-blue #8E9AA6 and chunky short boots in darker slate "
             "blue, a plain close-fitting cap, short tidy hair (no long strands). Head: a FLAT glass visor band across the "
             "eyes that glows vivid gold-white (the ONE glowing accent). A small gull-feather quiver at her right hip (the image's left side), TIGHT "
             "against the body, short feathers. NO cape, NO cloak, NO scarf, NO loose cloth, NO long hair. "
             "WEAPON IS PART OF THE MODEL: in her LEFT HAND, which is on the RIGHT-HAND SIDE OF THE IMAGE (the figure's left, so the bow is NOT on the image's left side), she grips an ASH LONGBOW by its middle "
             "grip, passing through her loosely closed left fist. Her left arm is held OUT to the side angled 45 degrees "
             "down, so the fist is far from her hip, and the bow stands VERTICAL and upright in that fist, about shoulder to "
             "knee-high above and below the fist, its lower tip stopping well ABOVE the ground at shin height, the whole bow "
             "a full forearm length of empty grey background AWAY from her left leg and boot, never touching the leg or boot. "
             "A plain warm ash-wood bow with a thin taut bowstring, NO arrow nocked. Her RIGHT arm is the mirror image: held "
             "out to the side at 45 degrees down, the hand EMPTY, open, relaxed, fingers separated, clear of the hip. ")
DUNSOM_V3 = ("Dunsom, " + STYLE_V3 +
             "A stocky dusk herder wearing a SHORT FITTED TUNIC that ends at the hips (NOT a coat, NOT a robe), a belt, "
             "snug trousers and boots, calm dusk slate-violet #4E4A5C tunic and trousers with tan #A48F6E trim; BOTH trouser "
             "legs fully visible from hip to boot with a clear gap between the legs. Head: a BROAD STIFF flat felt hat-brim "
             "(a rigid disc brim like a wide hat, with a low crown, NOT a hood, NO hood falling onto the shoulders, NO scarf, NO "
             "collar cloth), above a CARVED WOODEN MASK face. NOTHING hangs behind or beside the body: NO cape, NO cloak, NO "
             "long coat, NO robe, NO skirt, NO tabard, NO long hanging cloth. "
             "WEAPON IS PART OF THE MODEL: in his RIGHT HAND (on the viewer's left) he grips a CHUNKY, THICK SHEPHERD'S CROOK "
             "by the shaft, passing through his loosely closed right fist. His right arm is held OUT to the side at 45 degrees "
             "down, the fist far from the hip, the crook VERTICAL and straight, EXTREMELY TALL, nearly TWICE his own height, the hook curl rising about two head-lengths above the top of his hat, so the whole hook AND the whole lantern hang far ABOVE the top of his hat (the lantern bottom higher than the hat crown), its butt end a little "
             "above the ground, a full forearm length of empty background clear of his right leg and torso. The curved hook at "
             "the top is thick and chunky, ABOVE head height and well clear of the hat-brim, and the lantern is ATTACHED to the "
             "crook: it hangs from the very END TIP of the hook, directly under the hook's curl, in the TOP QUARTER of the crook (the lantern is at least one full head-height above the hat), on the crook's own side "
             "(the image's left side, far to the left of his head, never above his head), a small LANTERN on a SHORT THICK chain or bar (no long thin chain) that glows vivid warm amber-gold (the ONE "
             "glowing accent). His LEFT arm is the exact mirror image of the right arm: BOTH arms STRAIGHT at the elbow and angled exactly 45 "
             "degrees down from the shoulders like the letter A (NOT horizontal, NOT bent, NOT raised, a wide gap of plain background between each arm and the torso, each hand a forearm length out from the hip), the crook VERTICAL and upright with its butt end directly below the fist, clear of the boots, the left hand EMPTY, open, "
             "relaxed, fingers separated, clear of the hip. ")

# 2026-12-16 coordinator: the lantern hangs from the crook at HAND/WAIST height (not hat height), the hand grips the shaft.
DUNSOM_V3W = ("Dunsom, " + STYLE_V3 +
              "A stocky dusk herder wearing a SHORT FITTED TUNIC that ends at the hips (NOT a coat, NOT a robe), a wide belt, "
              "snug trousers and chunky boots, calm dusk slate-violet #4E4A5C tunic and trousers with tan #A48F6E trim; BOTH "
              "trouser legs fully visible from hip to boot with a clear gap between the legs. Head: a BROAD STIFF flat felt "
              "hat-brim (a rigid disc brim, low crown, NOT a hood, NO scarf, NO collar cloth) above a CARVED WOODEN MASK face. "
              "NOTHING hangs behind or beside the body: NO cape, NO cloak, NO long coat, NO robe, NO skirt, NO tabard. "
              "WEAPON IS PART OF THE MODEL: his RIGHT FIST (on the viewer's left) is CLOSED AROUND the shaft of a CHUNKY, THICK "
              "wooden SHEPHERD'S CROOK, fingers wrapped round the wood, the shaft passing straight through the fist. The crook "
              "is VERTICAL, about as tall as he is plus one head: the thick curled hook at the top sits just above the height "
              "of his hat-brim, well to the side of the brim (a forearm length of background between hook and brim), the butt "
              "end a little above the ground beside his boot. A SMALL CHUNKY LANTERN HANGS FROM THE CROOK AT WAIST HEIGHT: a "
              "short thick wooden peg sticks out sideways from the crook shaft just BELOW his fist, and the lantern hangs from "
              "that peg on a SHORT THICK ring, directly under his fist, level with his belt and hips, on the OUTER side of the "
              "shaft (away from his body, toward the image's left edge), the lantern touching neither his leg nor his body. "
              "The lantern glows vivid warm amber-gold (the ONE glowing accent); NOTHING hangs from the hook at the top, the "
              "hook is empty. His right arm is held OUT to the side angled 45 degrees down so the fist and lantern are a "
              "forearm length away from his hip and leg. His LEFT arm is the mirror image: straight, 45 degrees down, a wide "
              "gap of background between arm and torso, the left hand EMPTY, open, relaxed, fingers separated. ")


# v4 (2026-12-16, owner: "what kind of renderings are you even making?"): the v3 STYLE ("chunky, calm, matte flat-lit")
# gave plain toy figures. v4 = the richness bar of a League of Legends / Wild Rift champion model render: layered
# costume, fabric folds, stitched leather, worn metal, engraved trim, real value and hue variation, glowing details,
# in each fighter's CATALOG palette and lore (the default splash/portrait art). The rig-ready constraints stay (A-pose,
# weapon built into the mesh, clear gaps, no loose cloth that the rig cannot carry).
RICH = ("a high-quality hand-painted 3D champion model in the exact render quality of League of Legends / Wild Rift "
        "champion models: richly detailed LAYERED costume, visible fabric folds and seams, stitched leather straps and "
        "buckles, worn and scratched metal with ENGRAVED ornamental trim, small glowing details, believable distinct "
        "materials (cloth, leather, metal, wood, glass each read differently), rich colour variation with value and hue "
        "shifts inside every surface (no flat fills), hand-painted texture detail, strong clean readable silhouette, "
        "heroic stylised proportions. ")
POSE_V4 = ("Full-body character model turnaround reference, FRONT VIEW, the entire figure and the whole weapon visible "
           "with margin, standing in a symmetrical A-POSE: both arms straight and angled about 45 degrees down from the "
           "shoulders, a wide gap of background between each arm and the torso, legs straight and apart with a clear gap "
           "between the legs, feet flat. Only the weapon described, nothing else held, nothing floating, NO long cape. "
           "Facing the camera, centred, plain flat neutral mid-grey background, soft even studio lighting with gentle "
           "shading that shows the forms, no cast shadow, no text, no border.")
ARDIT_V4 = ("Ardit, the Pavise bearer, " + RICH +
            "A broad, tall armoured knight of the dawn: a chalk-cream quilted gambeson and tabard with stitched seams and a "
            "frayed hem worn over steel-blue plate (blued steel breastplate and pauldrons with scratched edges and engraved "
            "silver-gold dawn-ray trim), brown leather belts and straps with brass buckles, dark steel greaves and sabatons, "
            "a flat-topped great helm with a narrow visor slit that glows soft cyan. WEAPON PART OF THE MODEL: in his RIGHT "
            "fist a tall wooden spear with a leaf-shaped steel head and leather grip wrap, held VERTICAL beside the body, "
            "clear of the leg; on his LEFT forearm a tall rectangular PAVISE that is a former cathedral window: a thick "
            "engraved steel-and-brass frame around pale cyan dawnglass panes with lead lines that glow softly, held upright "
            "out to his left side with a gap from the leg and torso; the left arm and fist visible in front of the shield. ")
LISVEL_V4 = ("Lisvel, the Morning archer, " + RICH +
             "A slim young female archer of the dawn: a fitted teal-aqua close hood cap with a thin GOLD-WHITE GLOWING "
             "glass visor band across the eyes, short pale hair at the nape; a forest-green and teal layered tunic with "
             "fabric folds, a quilted pale linen undershirt at the collar and cuffs, engraved GOLD trim on the tunic edges, "
             "a brown stitched-leather chest strap and belt with brass buckles, a leather quiver of gull-feather arrows "
             "TIGHT at her right hip, a tooled leather bracer on the left forearm, slim grey-blue trousers and tan leather "
             "knee boots with laces. NO cape, NO cloak, NO loose scarf. WEAPON PART OF THE MODEL: in her LEFT hand (the "
             "image's right side) she grips a tall pale ASH LONGBOW as long as she is tall, carved grip with leather wrap "
             "and small gold tip caps, held VERTICAL out at her side, clear of her leg, a thin taut bowstring, no arrow "
             "nocked. Her right hand is empty and open. ")
DUNSOM_V4 = ("Dunsom, the Dusk herder, " + RICH +
             "A gentle stocky old herder of the endless dusk: a wide conical woven STRAW hat with a stitched brim edge, "
             "under it a carved pale wooden mask face with a calm expression; a layered dusty LAVENDER herder's coat with "
             "fabric folds, quilted panels and embroidered cream hem bands, ending at the KNEE and SPLIT at the front and "
             "sides so both trouser legs are clearly visible, a cream wool scarf collar wrapped close at the neck, a wide "
             "brown leather belt with pouches and a brass buckle, dark trousers and worn brown leather boots. WEAPON PART "
             "OF THE MODEL, ONE SINGLE OBJECT: in his RIGHT fist (the image's left side) a tall wooden LAMP-STAFF, a "
             "herder's crook whose head IS the lantern: the staff rises above his hat and ends in an ornate forged brass "
             "hook that is part of the staff, and a brass-framed lantern with glowing warm amber glass panes HANGS DIRECTLY "
             "from that hook, close under the curl, as part of the staff's head; the shaft held VERTICAL beside him, clear "
             "of his leg. There is NO second lamp and nothing in the left hand: the left hand is empty and open. ")


def main():
    fid = sys.argv[1]
    tag = sys.argv[2] if len(sys.argv) > 2 else ""
    if tag.startswith("v3q") and fid == "ardit":   # v3p: the shield hid the whole left arm (no arm for the rig to find)
        prompt = ARDIT_V3 + POSE_V3.replace(
            "both arms straight and angled about 40 degrees down from the shoulders, well clear of the body,",
            "both arms held out from the body angled about 45 degrees down, elbows nearly straight, a wide gap of grey "
            "background between each arm and the torso,") + (" LEFT ARM FULLY VISIBLE: the left upper arm, elbow, "
            "forearm and armoured left fist are all clearly visible IN FRONT of the shield; the left fist grips the "
            "shield's handle at the middle of the shield; the shield hangs vertically beside and slightly behind the left "
            "forearm, its inner edge a hand's width away from the torso and the left leg. RIGHT ARM: the right fist "
            "grips the spear shaft, the spear vertical, a hand's width away from the right leg.")
    elif tag.startswith("v3p") and fid == "ardit":   # stronger A-pose: v3a-d drew the arms hanging close to the body
        prompt = ARDIT_V3 + POSE_V3.replace(
            "both arms straight and angled about 40 degrees down from the shoulders, well clear of the body,",
            "BOTH ARMS RAISED OUT SIDEWAYS like the letter A, elbows STRAIGHT, each arm about 45 degrees below horizontal, "
            "the hands FAR from the hips (a full forearm length of empty grey background between each hand and the body), "
            "armpits open,") + (" The spear stands vertically in the right fist well away from the right leg; the shield on "
            "the left forearm hangs vertically well away from the left leg and the torso, a clear grey gap all around it.")
    elif tag.startswith("v3") and fid == "ardit":
        prompt = ARDIT_V3 + POSE_V3
    elif fid in ("ardit_v4", "lisvel_v4", "dunsom_v4"):   # `gen_concepts.py lisvel_v4 a` -> lisvel_v4_a.jpg
        prompt = {"ardit_v4": ARDIT_V4, "lisvel_v4": LISVEL_V4, "dunsom_v4": DUNSOM_V4}[fid] + POSE_V4
    elif fid in ("lisvel_v3", "dunsom_v3"):   # tag = take letter, e.g. `gen_concepts.py lisvel_v3 a` -> lisvel_v3_a.jpg
        body = LISVEL_V3 if fid == "lisvel_v3" else (DUNSOM_V3W if tag.startswith("w") else DUNSOM_V3)
        prompt = body + POSE_V3.replace(
            "Only the two weapons described, nothing else held", "Only the one weapon described, nothing else held")
    elif tag.startswith("v2s"):   # stronger hand wording: palms angled to the viewer so every finger reads
        prompt = (SUBJECT_V2.get(fid) or SUBJECT[fid]) + " " + POSE_OPEN.replace(
            "palms facing the thighs and turned slightly toward the camera,",
            "palms turned about 45 degrees toward the camera (between facing the thighs and facing forward), "
            "fingers gently spread like a hand reaching to grasp, as on a character modelling reference sheet,")
    elif tag.startswith("v2"):
        prompt = (SUBJECT_V2.get(fid) or SUBJECT[fid]) + " " + POSE_OPEN
    else:
        prompt = SUBJECT[fid] + " " + POSE
    key = secrets.get("xai_api_key")
    body = json.dumps({"model": "grok-imagine-image", "prompt": prompt, "n": 1, "response_format": "b64_json"}).encode()
    req = urllib.request.Request("https://api.x.ai/v1/images/generations", data=body, method="POST",
                                 headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    data = json.loads(urllib.request.urlopen(req, timeout=240).read().decode())
    raw = base64.b64decode(data["data"][0]["b64_json"])
    from PIL import Image
    im = Image.open(io.BytesIO(raw)).convert("RGB")
    OUT.mkdir(parents=True, exist_ok=True)
    dst = OUT / f"{fid}{('_' + tag) if tag else ''}.jpg"
    im.save(dst, "JPEG", quality=94)
    now = datetime.datetime.now(datetime.timezone.utc)
    with XLEDGER.open("a", encoding="utf-8") as f:
        f.write(json.dumps({"ts": now.isoformat(), "date": now.date().isoformat(), "api": "xai_image", "n": 1,
                            "cost": 0.02, "note": f"vale meshy pilot concept {fid}"}) + "\n")
    print(dst, im.size)


if __name__ == "__main__":
    main()
