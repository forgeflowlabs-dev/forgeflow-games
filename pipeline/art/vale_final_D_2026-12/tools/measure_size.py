"""suggested_art from on-screen size in Edge (2026-12-20): old live model at its live art.scale vs the new release
candidate at scale 1, idle pose, orthographic front + side views (measure.html). Silhouette height = what the player sees
(includes hats / halos / weapons above the head); the head bone height is the body-size cross-check.
suggested scale = old on-screen silhouette height / new silhouette height (the new model then fills the same screen height);
suggested height = the new model's own measured idle silhouette height in model units (convention of the earlier
agents: art.height = the model's MEASURED idle height; the game multiplies it by art.scale for the bar floor and aim point).
usage: python -I measure_size.py -> shots/size_measure.json"""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright
P = Path(__file__).resolve().parent.parent
M = "http://localhost:8765/pipeline/art/vale_final_D_2026-12/measure.html"
CDN = "https://forgeflow-games-cdn.isimcha85.workers.dev/vale/catalog/"
cat = json.load(open(P / "live" / "catalog_2026.12.2.json", encoding="utf-8"))
F = {f["id"]: f for f in (cat["fighters"] if isinstance(cat["fighters"], list) else cat["fighters"].values())}
NEW = {"vashil": "/pipeline/art/vale_meshy_fighters_D/build/_vashil_v5a/vashil_2k.glb",
       "tunlan": "/pipeline/art/vale_meshy_fighters_D/build/_tunlan_v5c/tunlan_2k.glb",
       "rishal": "/pipeline/art/vale_meshy_fighters_D/build/rishal/rishal_2k.glb"}
OLD = {k: "/pipeline/art/vale_final_D_2026-12/live/old/" + k + "_fighter_model.glb" for k in NEW}
out = {}
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", headless=False)
    pg = b.new_page(viewport={"width": 1200, "height": 1200})
    def meas(f, sc, yaw):
        pg.goto(f"{M}?file={f}&scale={sc}&yaw={yaw}&clip=idle&t=0.3"); pg.wait_for_function("document.title==='ready'", timeout=120000)
        return pg.evaluate("window.__out")
    for fid in NEW:
        a = F[fid]["art"]; o = {"old_art": {"height": a["height"], "scale": a["scale"]}}
        for yaw in (0, 90):
            o[f"old_y{yaw}"] = meas(OLD[fid], a["scale"], yaw); o[f"new_y{yaw}"] = meas(NEW[fid], 1, yaw)
        o["old_unscaled_y0"] = meas(OLD[fid], 1, 0)
        sc = o["old_y0"]["height_m"] / o["new_y0"]["height_m"]
        o["scale_by_silhouette"] = round(sc, 3)
        o["scale_by_head_bone"] = round(o["old_y0"]["head_bone_m"] / o["new_y0"]["head_bone_m"], 3) if o["new_y0"]["head_bone_m"] else None
        out[fid] = o
        print(fid, "old sil", o["old_y0"]["height_m"], "(x%.2f)" % a["scale"], "new sil", o["new_y0"]["height_m"], "old head", o["old_y0"]["head_bone_m"],
              "new head", o["new_y0"]["head_bone_m"], "-> scale sil", o["scale_by_silhouette"], "head", o["scale_by_head_bone"],
              "| old unscaled sil", o["old_unscaled_y0"]["height_m"], "old art.height", a["height"])
    b.close()
json.dump(out, open(P / "shots" / "size_measure.json", "w"), indent=1)
