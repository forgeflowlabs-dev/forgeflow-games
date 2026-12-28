// ui_diag_map.mjs -- lane U diagnosis (asserts nothing): bake the world map's
// relief for each realm from the REAL heightfield mirror (_harness/_wa_heights)
// with ui/relief.js, and write raw RGBA files for a look.
//
//   node --import ./_harness/node_three_register.mjs ./_harness/ui_diag_map.mjs <outDir>
//   python -c "from PIL import Image; ..."   (the driver converts them)
import * as THREE from "three";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { installDom, Element } from "./node_dom_shim.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const HDIR = join(HERE, "_wa_heights");
const out = process.argv[2] || HERE;
installDom();
Element.prototype.getContext = function () {
    return { createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
        clearRect() {}, putImageData() {} };
};
const META = JSON.parse(readFileSync(join(HDIR, "meta.json"), "utf8"));
const { Heightfield } = await import("../src/terrain/heightfield.js");
const { shadeRelief, RELIEF_N } = await import("../src/ui/relief.js");
const hf = Object.create(Heightfield.prototype);
hf.origin = new THREE.Vector2(META.cold.originX, META.cold.originZ);
hf.size = META.cold.size; hf.cpuRes = META.cold.res; hf.cpuTexel = META.cold.texel;
const terrain = { playRadius: 620, heightAt: (x, z) => hf.heightAt(x, z) };
for (const r of ["cold", "sand", "ash"]) {
    const b = readFileSync(join(HDIR, r + ".f32"));
    hf.heightCPU = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    const px = new Uint8ClampedArray(RELIEF_N * RELIEF_N * 4);
    for (const _ of shadeRelief(terrain.heightAt, r, 620, RELIEF_N, px)) void _;
    writeFileSync(join(out, "map_" + r + ".rgba"), Buffer.from(px.buffer));
    console.log(r, "side", RELIEF_N);
}
