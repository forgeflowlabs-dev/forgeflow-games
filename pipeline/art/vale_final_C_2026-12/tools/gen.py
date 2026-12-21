"""VALE store pictures for kemdo / nurrow / odrum / ulkro (2026-12-20, final_C): xAI grok-imagine-image-2.0 edit.
Adapted from ../vale_art_dsl_2026-12/_tools/gen.py (same method the owner accepted for dunsom/ardit/lisvel).
usage: python -I gen.py <look_id> <portrait|splash|icon> <tag> [extra prompt]
Inputs: image 1 = the live art of that slot (style, composition, background, crop), image 2 = identity reference
(Edge render sheet of the NEW base / skin GLB: full idle | attack 3/4 | head close-up; for an icon: the new base
portrait), image 3 (base looks only) = the new design's painterly concept. Output: work/gen/<look>_<kind>_<tag>.png.
Spend ledger: work/spend.jsonl (cost = usage.cost_in_usd_ticks / 1e10). Hard stop per fighter at CAP USD.
Key from claw_lib.secrets, never printed."""
import base64, datetime, io, json, sys, urllib.request, urllib.error
from pathlib import Path
sys.path.insert(0, r"C:\Users\TestRun\Claude Claw\scripts")
from claw_lib import secrets  # noqa: E402
from PIL import Image  # noqa: E402
HERE = Path(__file__).resolve().parent.parent
W = HERE / "work"
CONC = HERE.parent / "vale_meshy_fighters_C/concepts/final"
CAP = 3.0
MODEL = "grok-imagine-image-2.0"
CONCEPT = {"kemdo": CONC / "kemdo_design.png", "nurrow": CONC / "nurrow_front.png", "odrum": CONC / "odrum_front.png",
           "ulkro": CONC / "ulkro_front.png"}
KEMDO = ("a lean young woman: a deep hood that frames her face, a cream cloth mask over her nose and mouth so only her fierce "
         "dark eyes and a short auburn fringe show; a short hooded capelet; ONE large engraved round pauldron on her LEFT "
         "shoulder only (none on the right); torso and arms bound in linen wraps with thin cords; short coloured sleeves at "
         "the upper arms; a waist skirt of long pointed leather panels over cloth panels, with a round sun-disc buckle; "
         "trousers; wrapped shins; tall leather boots. In her RIGHT hand she grips a long slim glaive: a thin wooden shaft "
         "with a small spike at the butt, and at the top a round metal ring holding a dark glassy burning-glass lens, "
         "crowned by a single curved blade.")
NURROW = ("a slim woman: a wide conical snuffer hat with a pointed finial; under the brim a smooth FEATURELESS dark slate-blue "
          "mask covers her whole face (no eyes, no mouth, no skin visible); a high stand-up collar and close cowl; a short "
          "quilted shoulder cape; a quilted diamond-pattern tunic to mid-thigh; a leather bandolier across the chest holding "
          "small glass vials; leather belts; leather gauntlet gloves; slim dark charcoal trousers; pale cream boots with "
          "brown straps. In her RIGHT hand she holds a curved snuffer-blade: a curved steel dagger with a wrapped grip and a "
          "small brass cap-shaped pommel, point down.")
ODRUM = ("a stocky man: a round felt bowler cap; a carved pale wooden mask over his whole face with long straight nose, "
         "heavy-lidded carved eyes and deep grooved lines; a quilted padded jacket with rolled sleeves; a long stained "
         "apron; a knotted cloth sash at the waist; leather forearm bracers; baggy trousers; heavy buckled work boots. A "
         "curved wooden yoke rests across the back of his shoulders behind his neck, a round pot hanging on ropes from "
         "EACH end, one at each shoulder. In his RIGHT hand he holds a long wooden ladle-staff (a sling-ladle): a long "
         "plain shaft bound with cord, a small round cup at the top end.")
ULKRO = ("a lean young woman with warm brown skin and thin painted lines across her cheeks, her face uncovered: a deep "
         "hood with a pale lining; a sleeveless cream tunic, a studded leather vest, a knotted sash at the waist, a ragged "
         "layered skirt; bare upper arms, linen wraps on the forearms; dark leggings; wrapped shins; laced leather boots; "
         "a tall leather quiver of fletched darts on her back over the LEFT shoulder. In her RIGHT hand she holds a long "
         "carved wooden spear-thrower held downward along her side, a long dart laid along it with a steel head at the "
         "upper end and dark feather fletching at the lower end.")
D = {
 "kemdo_base": "Kemdo, " + KEMDO + " COLOURS: brick-red leather hood, capelet and skirt panels, a teal hood lining and teal upper sleeves, cream linen wraps with thin orange cords, a bronze pauldron and bronze sun-disc buckle, dark brown trousers, brown boots, a walnut shaft with bronze fittings and a steel blade.",
 "kemdo_highrim": "Kemdo in the Highrim Glaive skin, " + KEMDO + " COLOURS: everything is wind-scoured pale SANDSTONE: hood, capelet and skirt panels in warm sandstone beige, a pale stone hood lining and pale stone upper sleeves, bleached chalk-white linen wraps, a pale sandstone pauldron and buckle, sand-taupe trousers and boots, the glaive shaft bleached pale wood with sandstone fittings and a steel blade. No red, no teal.",
 "kemdo_long_evening": "Kemdo in the Long Evening Lens skin, " + KEMDO + " COLOURS: deep PLUM hood, capelet and skirt panels, dusty lilac-plum linen wraps and mask, a smoked-amber hood lining, smoked-amber upper sleeves, a smoked-amber pauldron and buckle, dark plum-brown trousers and boots, a dark plum lacquered glaive shaft with smoked-amber fittings and a faint lilac tint in the lens. No red, no teal.",
 "nurrow_base": "Nurrow, " + NURROW + " COLOURS: a deep navy-blue hat painted with small gold moths, gold rim and gold finial; a deep plum cape, collar and cowl with a small gold moth emblem; a rose-pink quilted tunic with plum panels; brown leather straps, belts and gauntlets; lilac glass vials; a purple-wrapped dagger grip.",
 "nurrow_noon_fair": "Nurrow in the Noon Fair Snuffer skin, " + NURROW + " COLOURS: a pale CHALK-WHITE hat painted with rose-lilac lacquer moths, a rose-lilac rim and finial; a rose-lilac cape, collar and cowl; a bright festival-rose quilted tunic; brown leather straps, belts and gauntlets; lilac vials.",
 "nurrow_shadeprint": "Nurrow in the Shadeprint Snuffer skin, " + NURROW + " COLOURS: a pale paper-white hat printed with BLACK INK moth line-work and an ink-dipped black brim edge and black finial; a violet-ink cape, collar and cowl with a pale printed moth emblem; a pale lavender-grey quilted tunic; violet-grey leather straps, belts and gauntlets; violet shadows.",
 "odrum_base": "Odrum, " + ODRUM + " COLOURS: a teal-green felt cap, a pale honey-wood mask, a denim-blue quilted jacket, a cream apron splashed with amber resin stains, a rust-orange sash, brown leather bracers, dark brown trousers and boots, a walnut yoke with two brown clay pots glowing with molten amber resin, a walnut ladle-staff with a gold cup.",
 "odrum_noon_fair": "Odrum in the Noon Fair Yoke skin, " + ODRUM + " COLOURS: a pale lilac felt cap, the same pale honey-wood mask, a festival-rose quilted jacket, a cream apron with rose-lilac lacquer splashes, a lilac ribbon sash, brown leather bracers, dark brown trousers and boots; the yoke is ROSE-LILAC LACQUERED wood and the two pots are pale cream PAINTED PAPER LANTERNS glowing warm from inside; a rose-lilac lacquered ladle-staff with a gold cup.",
 "odrum_shadeprint": "Odrum in the Shadeprint Yoke skin, " + ODRUM + " COLOURS: INK-WASH BELOW, PALE ABOVE: a pale lavender-white cap, the same pale honey-wood mask, a pale lavender-white quilted jacket, a pale apron that darkens into violet-black ink wash toward the hem, a violet ink sash, violet-ink bracers, ink-black trousers and boots; an ink-black yoke and two ink-black pots with glowing VIOLET resin inside; an ink-black ladle-staff with a pale violet cup.",
 "ulkro_base": "Ulkro, " + ULKRO + " COLOURS: an olive-green hood with a yellow lining, olive-green outer skirt panels over a cream skirt, a cream tunic, a brown studded leather vest, a bright red sash, brown leggings, cream linen wraps, brown boots, a reddish-brown leather quiver with RED-fletched darts, a carved brown wooden thrower with copper bands.",
 "ulkro_highrim": "Ulkro in the Highrim Thrower skin, " + ULKRO + " COLOURS: wind-carved SANDSTONE: a pale sandstone hood and skirt panels, sandstone-cream wraps and tunic, a warm sand-brown vest and boots, taupe leggings, a pale dusty-rose sash, a sand-brown quiver with pale dusty-rose fletched darts and pale shafts, a BLEACHED near-white carved wooden thrower. No olive green, no bright red.",
 "ulkro_long_evening": "Ulkro in the Long Evening Darts skin, " + ULKRO + " COLOURS: a deep PLUM hood with a warm amber lining, dusk-plum outer skirt panels over a cream skirt, a cream tunic, a brown studded leather vest, a magenta-plum sash, brown leggings, cream wraps, brown boots, a reddish-brown quiver of darts with plum-magenta fletching, SMOKED-AMBER dart heads, a carved brown wooden thrower with copper bands. No olive green.",
}
COMMON = (" Exactly one character, anatomically correct, exactly two arms and two hands with five fingers each, the weapon "
          "gripped firmly in the hand, one weapon only. No text, no letters, no logo, no watermark, no frame, no UI.")
KIND = {
 "splash": "Edit image 1, a 16:9 MOBA store splash. Keep image 1's background scene, camera, horizon, lighting, warm/cool colour grade, depth of field and soft stylised 3D-render painterly look EXACTLY, and keep the character in the same place and at about the same size (full body, head to boots visible). Replace the old character completely with the NEW character design shown in image 2 (3D model reference renders: full body, an action pose and a head close-up; match outfit, colours, body build, head and weapon exactly; image 3 if present is a painted concept of the same design). A confident heroic standing pose, the weapon held as in image 2. NEW CHARACTER: ",
 "portrait": "Edit image 1, a square MOBA champion portrait. Keep image 1's blurred background, lighting, colour grade, camera distance and head-and-shoulders crop EXACTLY, soft stylised 3D-render painterly look. Replace the old character completely with the NEW character design shown in image 2 (3D model reference renders, the right-hand panel is the head close-up; match the head, headwear, face/mask, outfit colours and build exactly; image 3 if present is a painted concept of the same design). CLOSE head-and-shoulders crop exactly like image 1: the frame shows only from just above the headwear down to the upper chest, the head is LARGE (about a third of the frame height) in the upper middle, three-quarter view, the weapon may show only partly at the frame edge. NEW CHARACTER: ",
 "icon": "Edit image 1, a small square ability-bar champion icon (tight head-and-shoulders crop on a plain glowing gradient backdrop). Keep image 1's backdrop colour and gradient, crop, rim light and soft stylised 3D look EXACTLY. Replace the old character's head and shoulders with the NEW character exactly as shown in image 2 (same headwear, face/mask, collar, colours). NEW CHARACTER: ",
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
    if not f.exists(): return 0.0
    rows = [json.loads(l) for l in f.open(encoding="utf-8") if l.strip()]
    return sum(r["cost"] for r in rows if fid is None or r["look"].split("_")[0] == fid)


def main():
    look, kind, tag = sys.argv[1:4]; extra = " ".join(sys.argv[4:])
    fid = look.split("_")[0]
    if spent(fid) >= CAP: raise SystemExit(f"CAP reached for {fid}: {spent(fid):.2f}")
    srcs = [HERE / "live/img" / (f"{fid}_icon_live.png" if kind == "icon" else f"{look}_{kind}_live.webp")]
    if kind == "icon":
        srcs.append(HERE / f"{fid}_base_portrait.webp")
    else:
        srcs.append(W / "refs" / f"ref_{look}.png")
        if look.endswith("_base"): srcs.append(CONCEPT[fid])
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
    (W / "gen").mkdir(exist_ok=True); dst = W / "gen" / f"{look}_{kind}_{tag}.png"; im.save(dst)
    with (W / "spend.jsonl").open("a", encoding="utf-8") as f:
        f.write(json.dumps({"ts": datetime.datetime.now(datetime.timezone.utc).isoformat(), "look": look, "kind": kind,
                            "tag": tag, "inputs": len(srcs), "model": MODEL, "cost": cost}) + "\n")
    with Path(r"C:\Users\TestRun\Claude Claw\state\usage\xai_image.jsonl").open("a", encoding="utf-8") as f:   # shared usage ledger
        now = datetime.datetime.now(datetime.timezone.utc)
        f.write(json.dumps({"ts": now.isoformat(), "date": now.date().isoformat(), "api": "xai_image", "n": 1, "model": MODEL, "mode": "edit",
                            "inputs": len(srcs), "cost": cost, "note": f"vale final_C store art {look} {kind} {tag}"}) + "\n")
    print(dst.name, im.size, "cost", cost, "fighter total", round(spent(fid), 3))


if __name__ == "__main__":
    main()
