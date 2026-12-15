// node sand_views.mjs --label=<dir> [--tod=morning] [--port=9333]
// PD-04 "look at" frames on the title scene (no bout): the menu hidden, then
//   top.png   — high orbit looking down on the whole floor (rings? star? lanes?)
//   wide.png  — a low wide frame across the sand toward the far wall
//   centre.png — close over the arena centre (where the RingGeometry pinched)
// plus the floor's height range read from the live sand geometry.
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const label = arg("label", "sand_views"), port = +arg("port", 9333), tod = arg("tod", "morning");
const dir = path.join(HERE, "shots", label); fs.mkdirSync(dir, { recursive: true });
const p = await page(port);
const info = await p.eval(`(() => { const G = __FFG3D__; G.__test.menu('none'); G.__test.setTimeOfDay(${JSON.stringify(tod)});
  const pos = G.colosseum.parts.sand.geometry.attributes.position; let lo = 1e9, hi = -1e9;
  for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); if (y < lo) lo = y; if (y > hi) hi = y; }
  const h = document.getElementById('hud'); if (h) h.style.visibility = 'hidden';
  return { sandY: [+lo.toFixed(4), +hi.toFixed(4)], verts: pos.count, reshaped: !!G.colosseum.parts.sand.userData.sandReshaped }; })()`);
console.log(JSON.stringify(info));
const views = { top: [0.0, 1.45, 70], wide: [Math.PI * 0.85, 0.10, 30], centre: [0.4, 0.55, 9] };
for (const [name, c] of Object.entries(views)) {
  await p.eval(`__FFG3D__.__test.setCamera(${c.join(",")})`);
  await sleep(1500);
  const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 85 });
  fs.writeFileSync(path.join(dir, `${name}.jpg`), Buffer.from(r.data, "base64"));
  console.log(path.join(dir, `${name}.jpg`));
}
await p.eval("(() => { const h = document.getElementById('hud'); if (h) h.style.visibility = ''; return true; })()");
p.close();
process.exit(0);
