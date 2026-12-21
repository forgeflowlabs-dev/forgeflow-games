"""VALE fighter art (dunsom/ardit/lisvel) refresh: xAI grok-imagine-image-2.0 edit.
usage: python -I gen.py <look_id> <portrait|splash|icon> <tag> [extra prompt]
Inputs: image 1 = live art of that slot (style/composition), image 2 = identity ref (GLB render sheet, or new portrait for icon),
image 3 (base looks only) = painterly concept. Output: _work/gen/<look>_<kind>_<tag>.png. Spend ledger: _work/spend.jsonl
(cost = usage.cost_in_usd_ticks / 1e10). Hard stop when ledger total >= CAP. Key from claw_lib.secrets, never printed."""
import base64, datetime, io, json, sys, urllib.request, urllib.error
from pathlib import Path
sys.path.insert(0, r"C:\Users\TestRun\Claude Claw\scripts")
from claw_lib import secrets  # noqa: E402
from PIL import Image  # noqa: E402
HERE = Path(__file__).resolve().parent.parent
W = HERE / "_work"
PILOT = HERE.parent / "vale_meshy_pilot_2026-12"
CAP = 3.9
MODEL = "grok-imagine-image-2.0"
CONCEPT = {"ardit": PILOT / "concepts/ardit_v5_front.png", "lisvel": PILOT / "concepts/lisvel_v5_front.png",
           "dunsom": PILOT / "concepts/dunsom_v4_a.jpg"}
D = {
 "dunsom_base": "Dunsom, a stocky shepherd hero: a wide conical woven straw hat in warm tan; a carved pale-grey wooden mask covering his whole face (long straight nose, narrow dark eye slits, wood-grain carving); a thick rolled cream wool scarf wound high around the neck; a lavender-purple quilted padded coat to mid-thigh with a brown leather belt, round brass buckle and pouches; brown leather gloves; dark brown trousers; brown leather boots. In his right hand he holds a tall dark-brown wooden shepherd's crook topped with a curled spiral hook, and a small brass lantern with a warm amber glow hangs from the hook.",
 "dunsom_highrim": "Dunsom in the Highrim Herder skin: the same figure and gear, but the conical hat is pale bleached sandstone-beige, the quilted padded coat is a weathered olive-khaki sandstone tan with faint pale wind-worn markings near the hem, olive-grey trousers, pale tan boots and gloves, the same cream rolled scarf and carved wooden mask, and the shepherd's crook is bleached pale walnut, almost white, with the small lantern hanging from its curled hook.",
 "dunsom_almanac": "Dunsom in the Almanac Crook skin: the same figure and gear, but the conical hat is off-white, the quilted padded coat is deep navy blue with fine white printed tables of the day (small grid and line patterns) along the front placket and hem, pale cream trousers, pale cream boots and gloves, the same cream rolled scarf and carved wooden mask, and the shepherd's crook is ink-black with the small lantern hanging from its curled hook.",
 "ardit_base": "Ardit, a broad, heavily armoured guardian: a closed great-helm with a crest ridge and a narrow T-shaped eye slit (no face visible); steel-blue lacquered plate cuirass and large pauldrons with round grey disc plates on the shoulders; a cream cloth cowl wrapped at the neck; brown leather straps crossing the chest and belts with brass buckles; cream quilted sleeves and a cream quilted skirt; dark steel greaves and armoured boots. In his right hand he holds a long spear upright (long wooden shaft, steel leaf-shaped blade). At his left side stands a tall narrow rectangular pavise shield with a grey steel frame and a glowing pale-blue leaded-glass window panel, gripped in his left fist.",
 "ardit_chalkline": "Ardit in the Chalkline Pavise skin: the same figure and gear, but all plate armour, helm and pauldrons are ink-grey charcoal steel instead of blue, dark brown straps, cream quilted cloth, and thin chalk-white line-work drawn across the pavise's steel frame; the pavise glass stays clear pale blue and glowing.",
 "ardit_first_bell": "Ardit in the First Bell Pavise skin: the same figure and gear, but the cuirass, pauldrons and helm are pale cream dial-stone, with charcoal-grey trim, black leather straps, dark charcoal greaves and boots, cream quilted cloth, and ten small hour-marks etched along the pavise's frame; the pavise glass stays pale blue and glowing.",
 "lisvel_base": "Lisvel, a slender young woman archer: a deep teal-green hooded tunic to mid-thigh with gold leaf embroidery down the front and a gold zigzag trim at the hem; brown leather straps crossed over the chest; a brown belt with pouches; a polished gold visor band across her eyes (the lower face, nose and mouth visible and natural, short dark-brown hair under the hood); brown leather bracers; dark brown leggings; tall laced tan leather boots; a gull-feather arrow quiver at the hip. She holds a tall golden-ash longbow in her left hand.",
 "lisvel_gorgewalk": "Lisvel in the Gorgewalk Longbow skin: the same figure and gear, but the hood and tunic are slate blue-grey over a weathered grey-green body, brown leather straps, and the longbow has slate-grey limbs bound with stiff rope wraps; an iron-pinned quiver. Same polished gold visor band across her eyes, lower face visible.",
 "lisvel_almanac": "Lisvel in the Almanac Longbow skin: the same figure and gear, but the hood and tunic are pale parchment cream with mottled green printed pattern on the body, deep purple crossed straps and belts, purple leggings and purple laced boots, purple-black hair; the longbow limbs are pale parchment printed with fine ink lines, and the arrows have dark ink fletching. Same polished gold visor band across her eyes, lower face visible.",
}
COMMON = (" Exactly one character, anatomically correct, exactly two arms and two hands with five fingers each, the weapon gripped firmly "
          "in the hand. No text, no letters, no logo, no watermark, no frame, no UI.")
KIND = {
 "splash": "Edit image 1, a 16:9 MOBA store splash. Keep image 1's background scene, camera, horizon, lighting, warm/cool colour grade, depth of field and soft stylised 3D-render painterly look EXACTLY, and keep the character in the same place and at the same size (full body, standing on the walkway at the right of the frame). Replace the old character completely with the NEW character design shown in image 2 (3D model reference renders; match outfit, colours, body build, face/helm and weapon exactly; image 3 if present is a painted concept of the same design). Give him or her a confident heroic standing pose holding the weapon as in image 2. NEW CHARACTER: ",
 "portrait": "Edit image 1, a square MOBA champion portrait. Keep image 1's blurred background, lighting, colour grade, camera distance and head-and-shoulders crop EXACTLY, soft stylised 3D-render painterly look. Replace the old character completely with the NEW character design shown in image 2 (3D model reference renders, the right-hand panel is the head close-up; match the head, headwear, face/mask/helm, outfit colours and build exactly; image 3 if present is a painted concept of the same design). Head and shoulders, three-quarter view, the head in the upper middle of the frame, top of the headwear fully inside the frame. NEW CHARACTER: ",
 "icon": "Edit image 1, a small square ability-bar champion icon (tight head-and-shoulders crop on a plain glowing gradient backdrop). Keep image 1's backdrop colour and gradient, crop, rim light and soft stylised 3D look EXACTLY. Replace the old character's head and shoulders with the NEW character exactly as shown in image 2 (same headwear, face/mask/helm, collar, colours). NEW CHARACTER: ",
}
def uri(p, maxside=1600):
    im = Image.open(p).convert("RGB")
    if max(im.size) > maxside:
        s = maxside / max(im.size); im = im.resize((int(im.width * s), int(im.height * s)), Image.LANCZOS)
    if max(im.size) < 512:
        s = 512 / max(im.size); im = im.resize((int(im.width * s), int(im.height * s)), Image.LANCZOS)
    b = io.BytesIO(); im.save(b, "PNG"); return "data:image/png;base64," + base64.b64encode(b.getvalue()).decode()
def spent():
    f = W / "spend.jsonl"
    return sum(json.loads(l)["cost"] for l in f.open(encoding="utf-8")) if f.exists() else 0.0
def main():
    look, kind, tag = sys.argv[1:4]; extra = " ".join(sys.argv[4:])
    fid = look.split("_")[0]
    if spent() >= CAP: raise SystemExit(f"CAP reached: {spent():.2f}")
    old = W / "old" / (f"{fid}_fart_icon.png" if kind == "icon" else f"{look}_{kind}.webp")
    srcs = [old]
    if kind == "icon":
        srcs.append(HERE / f"{fid}_base_portrait.webp")
    else:
        srcs.append(W / "refs" / f"ref_{look}.png")
        if look.endswith("_base") or fid == "lisvel": srcs.append(CONCEPT[fid])
    prompt = KIND[kind] + D[look] + COMMON + (" " + extra if extra else "")
    body = {"model": MODEL, "prompt": prompt, "response_format": "b64_json",
            "images": [{"url": uri(s), "type": "image_url"} for s in srcs]}
    if kind == "splash": body["aspect_ratio"] = "16:9"
    else: body["aspect_ratio"] = "1:1"
    key = secrets.get("xai_api_key")
    req = urllib.request.Request("https://api.x.ai/v1/images/edits", data=json.dumps(body).encode(), method="POST",
                                 headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    try:
        data = json.loads(urllib.request.urlopen(req, timeout=300).read().decode())
    except urllib.error.HTTPError as e:
        raise SystemExit(f"HTTP {e.code}: {e.read().decode()[:400]}")
    cost = round(data.get("usage", {}).get("cost_in_usd_ticks", 0) / 1e10, 4)
    im = Image.open(io.BytesIO(base64.b64decode(data["data"][0]["b64_json"]))).convert("RGB")
    (W / "gen").mkdir(exist_ok=True); dst = W / "gen" / f"{look}_{kind}_{tag}.png"; im.save(dst)
    with (W / "spend.jsonl").open("a", encoding="utf-8") as f:
        f.write(json.dumps({"ts": datetime.datetime.now(datetime.timezone.utc).isoformat(), "look": look, "kind": kind,
                            "tag": tag, "inputs": len(srcs), "model": MODEL, "cost": cost}) + "\n")
    print(dst.name, im.size, "cost", cost, "total", round(spent(), 3))
if __name__ == "__main__":
    main()
