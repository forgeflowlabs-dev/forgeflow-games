"""VALE store art for the NEW burdam / ervet / hesmi models + recolour skins (vale_final_A 2026-12-19).
Adapted from vale_art_dsl_2026-12/_tools/gen.py (xAI grok-imagine-image-2.0 edit).
usage: python -I gen.py <look_id> <portrait|splash|icon> <tag> [extra prompt]
Inputs: image 1 = live art of that slot (style/composition), image 2 = identity ref (Edge renders of the look's GLB,
images/_work/refs/ref_<look>.png; for the icon: the new base portrait), image 3 (base looks only) = the design concept
front view. Output: images/_work/gen/<look>_<kind>_<tag>.png. Spend: images/_work/spend.jsonl (cost = usage.cost_in_usd_ticks
/ 1e10) + the office ledger state/usage/xai_image.jsonl. Hard stop per fighter at CAP. Key from claw_lib.secrets, never printed."""
import base64, datetime, io, json, sys, urllib.request, urllib.error
from pathlib import Path
sys.path.insert(0, r"C:\Users\TestRun\Claude Claw\scripts")
from claw_lib import secrets  # noqa: E402
from PIL import Image  # noqa: E402
HERE = Path(__file__).resolve().parent.parent
W = HERE / "images" / "_work"
OLD = HERE / "live" / "old"
FA = HERE.parent / "vale_meshy_fighters_A" / "concepts" / "views" / "final"
XLEDGER = Path(r"C:\Users\TestRun\Claude Claw\state\usage\xai_image.jsonl")
CAP = 3.0   # USD per fighter
MODEL = "grok-imagine-image-2.0"
CONCEPT = {"burdam": FA / "b_front.png", "ervet": FA / "e_front.png", "hesmi": FA / "h_front2.png"}
BUR = ("Burdam, a huge, broad, barrel-chested older warrior: a smooth bone-white full-face mask (no face visible) with two big dark blue-black "
       "slash cuts crossing over the eye area like a broken star plus thin red tally scratches; a thick long grey beard flowing from under the mask onto his chest; "
       "short grey hair at the back of the head; massive rounded pauldrons; a SLEEVELESS diamond-quilted padded long coat reaching below "
       "the knees, open at the front; a worn canvas apron over the front hung with small dark leather tally tags; a wide dark-brown "
       "leather belt with a brass buckle and a rolled leather scroll at the right hip; dark charcoal cloth sleeves (the coat has no sleeves), dark iron vambraces and dark leather gloves; dark "
       "charcoal trousers; heavy brown leather boots with turned-down cuffs and iron toe caps. In his right fist he holds a huge notched "
       "cleaver-axe upright beside him: a long haft gripped near its lower end, the tall broad rectangular grey iron blade with a jagged "
       "notched edge and carved tally marks rising above his head.")
ERV = ("Ervet, a tall slender armoured woman knight: a closed rounded great-helm with a pointed V-shaped visor and a narrow glowing eye "
       "slit (no face visible); fitted plate armour with fine pale silver engraved vein line-work, layered overlapping shoulder pauldrons, "
       "plated gauntlets, knee and shin plates; a diamond-quilted gambeson under the armour and on the arms; a long split quilted tabard "
       "skirt to the knees with pale silver ornament at the hem; two crossed brown leather belts at the waist; tall brown leather boots. "
       "In her right hand she holds a long greatsword by its dark leather grip, the long straight translucent crystal blade raised up and "
       "out to her side, a silver crossguard with down-curved quillons and a crystal pommel.")
HES = ("Hesmi, a tall, strong, broad woman: a weathered human face with a calm stern expression and two long dark braids falling from "
       "under a deep hood; a tattered hooded long coat with a jagged ragged hem; thick padded rolled cloth wraps stacked like big rings on "
       "both shoulders and upper arms; a cloth-wrapped body with crossed leather straps and buckles and a wide belt; huge blocky stone "
       "gauntlets covering both forearms and fists (big square knuckle blocks); baggy trousers bound with cloth bandages; heavy boots. "
       "On her back a dark wooden frame rack carries three tall pointed needle-stone shards rising above her head, the middle one tallest. "
       "No weapon in her hands: she fights with the stone gauntlets, hands closed into fists.")
D = {
 "burdam_base": BUR + " COLOURS: pauldrons of rust-brown oxidised iron with orange rust and teal-green patina spots; the quilted coat "
   "deep red; the apron worn tan canvas; boot cuffs tan; the haft wrapped in red.",
 "burdam_stillwater": BUR + " Stillwater Cleaver skin COLOURS: pauldrons of dark wet basalt, blue-black and glossy, with a few small "
   "aqua river-glass glints; the quilted coat deep river teal; the apron and boot cuffs muted reed-green; dark wet-brown leather; "
   "the haft wrapped in teal; the cleaver blade cool wet grey. The same bone-white scored mask and grey beard.",
 "burdam_almanac": BUR + " Almanac Ledger skin COLOURS: pauldrons and upper sleeves pale parchment cream like ruled pages; the quilted "
   "coat deep ink purple; the apron pale cream like an almanac board; boot cuffs cream; the haft wrapped in ink purple; small red "
   "day-marks along the cleaver blade. The same bone-white scored mask with red scratches and grey beard.",
 "ervet_base": ERV + " COLOURS: blued steel (dark slate-blue) armour and helm with silver line-work; deep purple quilted cloth; glowing "
   "violet eye slit; the blade translucent glowing violet crystal with a violet crystal pommel.",
 "ervet_stillwater": ERV + " Stillwater Blade skin COLOURS: armour and helm of wet grey-green stone with pale silver line-work; deep "
   "river-teal quilted cloth; aqua glowing eye slit; the blade translucent aqua-cyan river glass with an aqua crystal pommel.",
 "ervet_lamplit": ERV + " Lamplit Blade skin COLOURS: armour and helm of warm walnut brown with pale brass-grey line-work; warm oxblood "
   "red quilted cloth; warm amber glowing eye slit; the blade translucent smoked amber lampresin, glowing softly from within.",
 "hesmi_base": HES + " COLOURS: the hood and long coat weathered olive green; the shoulder rolls and body wraps tan-beige cloth; grey "
   "trousers with tan bandages; dark brown leather straps; dark slate-grey stone gauntlets with faint violet cracks; dark brown "
   "wooden rack; the three shards dark glossy blue-black stone.",
 "hesmi_gorgewalk": HES + " Gorgewalk skin COLOURS: the hood and long coat slate blue-grey; the shoulder rolls and body wraps pale slate "
   "grey cloth; grey trousers with slate bandages; brown rope-like straps; dark slate stone gauntlets; dark wooden rack; the three "
   "shards dark slate. Same face and dark braids.",
 "hesmi_shadeprint": HES + " Shadeprint skin COLOURS: the hood and long coat deep violet-black ink; the shoulder rolls and body wraps "
   "pale off-white cloth with faint violet ink stains; ink violet-black trousers, straps and gauntlets; the three shards ink black "
   "with thin pale light rims along their edges; soft deep violet shadows. Same face and dark braids.",
}
COMMON = (" Softer stylised painterly 3D-render look like image 1, not photographic. Exactly one character, anatomically correct, exactly two arms and two hands, no extra limbs. No text, no letters, no "
          "logo, no watermark, no frame, no UI.")
KIND = {
 "splash": "Edit image 1, a 16:9 MOBA store splash. Keep image 1's background scene, camera, horizon, lighting, warm/cool colour "
   "grade, depth of field and soft stylised 3D-render painterly look EXACTLY, and keep the character in the same place and at the "
   "same size as in image 1 (full body, feet visible). Replace the old character completely with the NEW character design shown in "
   "image 2 (3D model reference renders: front three-quarter, other side, back, head close-up; match outfit, colours, body build, "
   "head and weapon exactly; image 3 if present is a concept painting of the same design). A confident heroic standing pose. "
   "NEW CHARACTER: ",
 "portrait": "Edit image 1, a square MOBA champion portrait. Keep image 1's blurred background, lighting, colour grade, camera "
   "distance and head-and-shoulders crop EXACTLY, soft stylised 3D-render painterly look. Replace the old character completely with "
   "the NEW character design shown in image 2 (3D model reference renders, the right-hand panel is the head close-up; match the head, "
   "headwear, face/mask/helm, outfit colours and build exactly; image 3 if present is a concept painting of the same design). Tight crop "
   "like image 1: head, shoulders and upper chest fill the frame (cut at mid-chest), three-quarter view, the head large in the upper "
   "middle of the frame, top of the head fully inside the frame. "
   "NEW CHARACTER: ",
 "icon": "Edit image 1, a small square ability-bar champion icon (tight head-and-shoulders crop on a plain glowing gradient "
   "backdrop). Keep image 1's backdrop colour and gradient, crop, rim light and soft stylised 3D look EXACTLY. Replace the old "
   "character's head and shoulders with the NEW character exactly as shown in image 2 (same head, face/mask/helm/hood, collar, "
   "colours). NEW CHARACTER: ",
}


def uri(p, maxside=1600):
    im = Image.open(p).convert("RGB")
    if max(im.size) > maxside:
        s = maxside / max(im.size); im = im.resize((int(im.width * s), int(im.height * s)), Image.LANCZOS)
    if max(im.size) < 512:
        s = 512 / max(im.size); im = im.resize((int(im.width * s), int(im.height * s)), Image.LANCZOS)
    b = io.BytesIO(); im.save(b, "PNG"); return "data:image/png;base64," + base64.b64encode(b.getvalue()).decode()


def spent(fid=None):
    f = W / "spend.jsonl"
    if not f.exists():
        return 0.0
    rows = [json.loads(l) for l in f.open(encoding="utf-8")]
    return sum(r["cost"] for r in rows if fid is None or r["look"].split("_")[0] == fid)


def main():
    look, kind, tag = sys.argv[1:4]; extra = " ".join(sys.argv[4:])
    fid = look.split("_")[0]
    if spent(fid) >= CAP:
        raise SystemExit(f"CAP reached for {fid}: {spent(fid):.2f}")
    if kind == "icon":
        srcs = [OLD / f"{fid}_icon.png", HERE / f"{fid}_base_portrait.webp"]
    else:
        srcs = [OLD / f"{look}_{kind}.webp", W / "refs" / f"ref_{look}.png"]
        if look.endswith("_base"):
            srcs.append(CONCEPT[fid])
    prompt = KIND[kind] + D[look] + COMMON + (" " + extra if extra else "")
    body = {"model": MODEL, "prompt": prompt, "response_format": "b64_json",
            "images": [{"url": uri(s), "type": "image_url"} for s in srcs],
            "aspect_ratio": "16:9" if kind == "splash" else "1:1"}
    key = secrets.get("xai_api_key")
    req = urllib.request.Request("https://api.x.ai/v1/images/edits", data=json.dumps(body).encode(), method="POST",
                                 headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    try:
        data = json.loads(urllib.request.urlopen(req, timeout=300).read().decode())
    except urllib.error.HTTPError as e:
        raise SystemExit(f"HTTP {e.code}: {e.read().decode()[:400]}")
    cost = round(data.get("usage", {}).get("cost_in_usd_ticks", 0) / 1e10, 4)
    im = Image.open(io.BytesIO(base64.b64decode(data["data"][0]["b64_json"]))).convert("RGB")
    (W / "gen").mkdir(parents=True, exist_ok=True); dst = W / "gen" / f"{look}_{kind}_{tag}.png"; im.save(dst)
    now = datetime.datetime.now(datetime.timezone.utc)
    with (W / "spend.jsonl").open("a", encoding="utf-8") as f:
        f.write(json.dumps({"ts": now.isoformat(), "look": look, "kind": kind, "tag": tag, "inputs": len(srcs), "model": MODEL,
                            "cost": cost}) + "\n")
    with XLEDGER.open("a", encoding="utf-8") as f:
        f.write(json.dumps({"ts": now.isoformat(), "date": now.date().isoformat(), "api": "xai_image", "n": 1, "model": MODEL,
                            "mode": "edit", "inputs": len(srcs), "cost": cost,
                            "note": f"vale_final_A store art {look} {kind} {tag} (cost = usage.cost_in_usd_ticks / 1e10)"}) + "\n")
    print(dst.name, im.size, "cost", cost, "fighter total", round(spent(fid), 3))


if __name__ == "__main__":
    main()
