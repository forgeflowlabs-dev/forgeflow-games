"""Store / UI pictures of the NEW vashil / tunlan / rishal looks via xAI grok-imagine-image-2.0 image EDIT (2026-12-20).
Inputs (in order): 1 = Edge render of THIS look's GLB (identity, outfit colours, weapon and how it is held),
2 = a second render or the design concept, 3 = the OLD live picture of the same look / kind (framing, painterly style,
scene and light only - its character is the old design and must NOT be copied).
Every call: key from claw_lib.secrets (never printed), cost logged to state/usage/xai_image.jsonl and logs/spend.jsonl;
refuses when the fighter's spend in logs/spend.jsonl would pass CAP_USD.
usage: python -I gen_pic.py <look_id> <portrait|splash|icon> [note]
  -> images/_raw/<look>_<kind>_<n>.png (raw) ; post.py makes the shipped sizes"""
import base64, datetime, io, json, sys, urllib.request, urllib.error
from pathlib import Path
sys.path.insert(0, r"C:\Users\TestRun\Claude Claw\scripts")
from claw_lib import secrets  # noqa: E402
from PIL import Image

P = Path(__file__).resolve().parent.parent
XLEDGER = Path(r"C:\Users\TestRun\Claude Claw\state\usage\xai_image.jsonl")
SPEND = P / "logs" / "spend.jsonl"
MODEL = "grok-imagine-image-2.0"
CAP_USD = 3.0
REF = P / "build" / "_ref"; OLD = P / "live" / "old"; CON = P.parent / "vale_meshy_fighters_D" / "concepts" / "views" / "final"

STYLE = ("VALE champion art: a hand-painted stylised 3D fantasy game illustration with soft painterly brush texture, "
         "cinematic soft light, gentle atmospheric haze, rich but controlled colour, in exactly the painterly style, finish and "
         "lighting quality of image 3. No text, no letters, no logo, no watermark, no frame, no border, no UI.")
ID = {
    "vashil": ("Vashil, a slim young bell-ringer: a smooth chalk-white close-fitting hood-helm covering the whole head with a "
               "narrow horizontal glowing glass visor band across the eyes (the dark band in images 1 and 2) and a cream cloth mask over the lower face (no visible face); "
               "above the helm a flat chalk-white ring held by two short thin struts, with SEVEN small bells hanging from it; "
               "a fitted quilted coat with diamond stitching ending at mid-thigh, split at the front; a cream sash over one "
               "shoulder; a thick braided rope wound twice round the waist with a ring buckle; brown leather gloves; dark "
               "charcoal trousers; brown leather boots with brass toe caps. In his RIGHT hand a short chalk-white rod with spiral "
               "bands and a round brass knob on top, held upright; his left hand empty. Exactly two arms, two hands, five "
               "fingers on each hand, one rod."),
    "tunlan": ("Tunlan, a slender female shadow puppeteer: a very wide conical pleated paper lampshade hat with a thin rim, "
               "a carved dark wooden theatre mask with calm narrow eye slits under it (her face is the mask), long straight "
               "black hair; a long wrap robe to mid-shin with a crossed collar, a sleeveless over-vest to the hips, a wide sash "
               "tied at the waist with long hanging ends; wide sleeves ending at the wrist; dark fingerless forearm wraps; bare "
               "slender hands with long fingers; dark boots. In her RIGHT hand a straight dark-wood staff about as long as her "
               "leg, held upright, topped by a small round pleated paper lantern (the dark lantern in image 1, painted glowing from inside); her left hand empty and "
               "open. Exactly two arms, two hands, five fingers on each hand, one staff with one lantern."),
    "rishal": ("Rishal, a lean young messenger-assassin with warm tan skin: a swept-back crest of gull-grey hair in short "
               "pointed plumes; his whole face from brow to chin hidden behind a smooth glowing glass visor-mask (the dark mask shape in images 1 and 2, painted as glowing glass) whose two outer ends sweep back past the temples like knife tips; a "
               "fitted SLEEVELESS runner's tunic ending at the hips with thin trim piping and a pale cream diagonal sash across "
               "the chest; a short cream neck wrap; ONE small layered feather pauldron on his RIGHT shoulder only (image left when he faces the viewer, as in image 1); bare toned "
               "arms; cloth wraps on both forearms; bare hands; a cream sash belt with a round sun buckle and two small brown "
               "leather pouches; fitted trousers; calf-high cream-wrapped runner's boots with glass shin plates. In EACH fist a "
               "short curved glass knife held in a REVERSE grip (the blade comes out of the little-finger side of the fist and "
               "points down and back along the forearm), small crossguard, wrapped grip, round pommel ring above the thumb. "
               "Exactly two arms, two hands, five fingers each, exactly two knives, one in each hand."),
}
LOOK = {  # colours exactly as the look's GLB render shows them; scene and light for the picture
    "vashil_base": ("deep slate-blue quilted coat with brass buttons and gold trim, cream collar, cuffs and sash, deep violet "
                    "braided rope belt, the seven bells of violet glass with brass caps, pale violet glass visor",
                    "a pale chalk-stone city of tall slender spires on cliffs at blue dawn, terraces and a long stone bridge"),
    "vashil_chalkline": ("ink-gray quilted coat whose trim and seams are drawn in chalk-white lines, a chalk-white braided rope "
                         "belt, cream sash, the seven bells of CLEAR colourless glass, ink-dark leather gloves and boots, a "
                         "chalk-white rod with an ink-gray spiral",
                         "a cool overcast morning among chalk-pale spires, chalk drawings of running figures on the stone walls"),
    "vashil_first_bell": ("pale warm dial-stone quilted coat (light beige-gray) with a dark slate hem band at the bottom, cream "
                          "sash, deep violet rope belt, the seven bells of warm polished brass-gold",
                          "a bright warm noon over pale spires and a great sundial plaza, golden light, white-gold haze"),
    "tunlan_base": ("hat deep chocolate-brown on top with a warm saffron underside, a tan-gold robe, a dark warm brown vest, "
                    "a deep plum-violet sash and under-robe hem, dark brown boots",
                    "a warm lamplit evening on a stone terrace above a city of domes and spires, paper lanterns, amber glow"),
    "tunlan_noon_fair": ("hat painted rose-lilac paper on top with a chalk-white underside, a chalk-white robe, a rose-lilac "
                         "vest, a soft lilac sash",
                         "a bright festive noon fair in a pale stone plaza with strings of pennants and paper puppets, no shadows"),
    "tunlan_lamplit": ("hat of rich walnut-brown on top with a glowing amber lampresin underside, a muted dusky violet robe, "
                       "a dark walnut-brown vest, an amber sash",
                       "a violet dusk over a domed city, glowing lanterns, long soft violet shadows on the stones"),
    "rishal_base": ("deep crimson tunic with gold piping, cream sash and wraps, crimson-and-cream forearm wraps, gull-grey "
                    "feather pauldron with gold edges, gull-grey trousers, rose-pink glowing dawnglass visor and shin plates, "
                    "both knives of translucent rose-pink glass with gold guards and crimson grips",
                    "a cool dawn over a city of pale glass-and-stone spires on cliffs, rooftops, morning mist"),
    "rishal_chalkline": ("ink-gray tunic whose piping and edges are chalk-white lines, cream sash and wraps, ink-gray and cream "
                         "forearm wraps, dark ink-steel feather pauldron, charcoal trousers with chalk-white side lines, pale "
                         "clear chalk-glass visor and shin plates, both knives of pale clear chalk-blue glass with pale steel guards",
                         "an overcast gray morning on pale spire walls covered in chalk drawings of runners"),
    "rishal_lamplit": ("walnut-brown tunic with gold piping, cream sash and wraps, walnut-and-cream forearm wraps, walnut "
                       "leather feather pauldron, dark warm charcoal trousers, smoked amber lampresin visor and shin plates, both "
                       "knives of smoked amber glass with gold guards and walnut grips",
                       "a warm amber evening among domes and spires with glowing lanterns"),
}
KIND = {
    "portrait": ("Square close-up PORTRAIT, framed exactly like image 3: head and shoulders to mid-chest, the head in the upper "
                 "middle filling most of the height, three-quarter view facing slightly left, softly blurred painterly background of "
                 "{scene}. Paint the character from images 1 and 2 with {look}.", "1:1"),
    "splash": ("Wide 16:9 SPLASH illustration framed like image 3: the whole figure from head to boots standing on the RIGHT "
               "third of the frame, about half the frame height, three-quarter view, a vast painterly background of {scene} filling "
               "the rest. Paint the character from images 1 and 2 with {look}. The weapon held exactly as in image 1.", "16:9"),
    "icon": ("Square game ICON framed exactly like image 3: the character's head and shoulders, centred, large, on a smooth "
             "saturated {bg} radial gradient background, simple and very readable at small size. Paint the character exactly "
             "as in images 1 and 2 with {look}.", "1:1"),
}
ICON_BG = {"vashil": "violet-purple", "tunlan": "magenta-purple", "rishal": "deep crimson-red"}
KEEP = ("Keep the character's identity, costume shapes, proportions, colours and weapon EXACTLY as in images 1 and 2: do not "
        "add, remove or redesign any part. Do NOT copy the old character of image 3 (no wings, no extra blades, no other hat or "
        "helmet): from image 3 take only framing, painterly style, scene and light.")


def inputs(look, kind):
    fid = look.split("_")[0]
    if kind == "icon":
        return [P / "images" / f"{fid}_base_portrait.webp", REF / f"{look}_bust.png", OLD / f"{fid}_art_icon.png"]
    first = REF / f"{look}_{'bust' if kind == 'portrait' else 'full'}.png"
    second = REF / f"{look}_{'full' if kind == 'portrait' else 'bust'}.png"
    return [first, second, OLD / f"{look}_{kind}.webp"]


def data_uri(p):
    im = Image.open(p).convert("RGB"); buf = io.BytesIO(); im.save(buf, "PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def spent(fid):
    if not SPEND.exists(): return 0.0
    return sum(json.loads(l)["cost"] for l in SPEND.read_text(encoding="utf-8").splitlines() if l.strip() and json.loads(l)["fighter"] == fid)


def main():
    look, kind = sys.argv[1], sys.argv[2]; note = sys.argv[3] if len(sys.argv) > 3 else ""
    fid = look.split("_")[0]
    if spent(fid) + 0.08 > CAP_USD: raise SystemExit(f"CAP: {fid} spent {spent(fid):.2f} of {CAP_USD}")
    lk, scene = LOOK[look]; txt, ar = KIND[kind]
    prompt = f"{txt.format(look=lk, scene=scene, bg=ICON_BG[fid])} The character: {ID[fid]} {KEEP} {STYLE}"
    if note: prompt += " " + note
    srcs = inputs(look, kind)
    body = {"model": MODEL, "prompt": prompt, "response_format": "b64_json", "aspect_ratio": ar,
            "images": [{"url": data_uri(s), "type": "image_url"} for s in srcs]}
    key = secrets.get("xai_api_key")
    req = urllib.request.Request("https://api.x.ai/v1/images/edits", data=json.dumps(body).encode(), method="POST",
                                 headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    try:
        data = json.loads(urllib.request.urlopen(req, timeout=300).read().decode())
    except urllib.error.HTTPError as e:
        raise SystemExit(f"HTTP {e.code}: {e.read().decode()[:400]}")
    cost = round(data.get("usage", {}).get("cost_in_usd_ticks", 0) / 1e10, 4)
    now = datetime.datetime.now(datetime.timezone.utc)
    with XLEDGER.open("a", encoding="utf-8") as f:
        f.write(json.dumps({"ts": now.isoformat(), "date": now.date().isoformat(), "api": "xai_image", "n": 1, "model": MODEL,
                            "mode": "edit", "inputs": len(srcs), "cost": cost, "note": f"vale_final_D {look} {kind}"}) + "\n")
    raw = P / "images" / "_raw"; raw.mkdir(parents=True, exist_ok=True)
    n = len(list(raw.glob(f"{look}_{kind}_*.png"))) + 1
    im = Image.open(io.BytesIO(base64.b64decode(data["data"][0]["b64_json"]))).convert("RGB")
    dst = raw / f"{look}_{kind}_{n}.png"; im.save(dst)
    with SPEND.open("a", encoding="utf-8") as f:
        f.write(json.dumps({"ts": now.isoformat(), "fighter": fid, "look": look, "kind": kind, "try": n, "cost": cost, "size": im.size, "file": dst.name}) + "\n")
    (raw / f"{look}_{kind}_{n}.prompt.txt").write_text(prompt, encoding="utf-8")
    print(dst.name, im.size, "cost", cost, "fighter total", round(spent(fid), 3))


if __name__ == "__main__":
    main()
