// node atlas_dump.mjs [--port=9334] [--out=shots/atlas]  — saves the crowd's
// baked albedo and normal atlases as JPEGs (flipped to image orientation) so
// the bake can be inspected by eye. Read-only.
import fs from "node:fs";
import path from "node:path";
import { page, HERE } from "./cdp.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9334), out = path.join(HERE, arg("out", "shots/atlas"));
fs.mkdirSync(out, { recursive: true });
const p = await page(port);
for (const k of ["_atlas", "_normalAtlas"]) {
  const url = await p.eval(`(() => {
    const G = __FFG3D__, rt = G.crowd.${k}; if (!rt) return null;
    const w = rt.width, h = rt.height, buf = new Uint8Array(w * h * 4);
    G.renderer.readRenderTargetPixels(rt, 0, 0, w, h, buf);
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    const ctx = cv.getContext("2d"), img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const s = ((h - 1 - y) * w + x) * 4, d = (y * w + x) * 4, a = buf[s + 3] / 255;
        // composite over grey so empty texels are visible as such
        for (let c = 0; c < 3; c++) img.data[d + c] = buf[s + c] * a + 128 * (1 - a);
        img.data[d + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return cv.toDataURL("image/jpeg", 0.85);
  })()`);
  if (!url) { console.log(k, "missing"); continue; }
  const f = path.join(out, `${k.replace("_", "")}.jpg`);
  fs.writeFileSync(f, Buffer.from(url.split(",")[1], "base64"));
  console.log(f);
}
p.close();
