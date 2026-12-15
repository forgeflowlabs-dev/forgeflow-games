// node showcase_equip.mjs --port=9337 --label=<dir> [--size=1280x720]
// Equip / unequip each slot through the test surface (the same inventory calls
// the armoury makes) with the armoury open, and photograph the man after each
// step once the showcase has rebuilt him; then preview an unbought item through
// __FFG3D__.showcase.preview and clear it. shots/<dir>/NN_<step>.jpg + steps.json
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9337), label = arg("label", "equip");
const [w, h] = String(arg("size", "1280x720")).split("x").map(Number);
const out = path.join(HERE, "shots", label); fs.mkdirSync(out, { recursive: true });
const p = await page(port);
const ev = async (js) => { try { return await p.eval(js); } catch (e) { return "ERR " + e.message; } };
await p.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
await ev(`(() => { const G = __FFG3D__; G.inventory.gold = 9000; const t = G.__test;
  for (const [k, id] of [["shield","scutum"],["shield","parmula"],["armour","galea"],["armour","manica"],["armour","ocreae"],["armour","lorica"],["weapon","hasta"]]) t.buy(k, id);
  G.__test.menu("none"); G.armoury.show("arms"); return 1; })()`);
const steps = [
  ["bare", "t.equipItem('shield',null); t.equipItem('helmet',null); t.equipItem('arm',null); t.equipItem('legs',null); t.equipItem('torso',null); t.equipItem('weapon','gladius')"],
  ["scutum", "t.equipItem('shield','scutum')"],
  ["galea", "t.equipItem('helmet','galea')"],
  ["manica", "t.equipItem('arm','manica')"],
  ["ocreae_murmillo", "t.equipItem('legs','ocreae')"],
  ["lorica_secutor", "t.equipItem('torso','lorica')"],
  ["parmula", "t.equipItem('shield','parmula')"],
  ["hasta_parmula", "t.equipItem('weapon','hasta')"],
  ["no_helmet", "t.equipItem('helmet',null)"],
  ["back_gladius_none", "t.equipItem('weapon','gladius'); t.equipItem('shield',null); t.equipItem('arm',null); t.equipItem('legs',null); t.equipItem('torso',null)"],
  ["preview_scutum", "G.showcase.preview('scutum')"],
  ["preview_galea", "G.showcase.preview({kind:'armour', id:'galea'})"],
  ["preview_cleared", "G.showcase.preview(null)"],
];
const log = [];
let i = 0;
for (const [name, js] of steps) {
  const r = await ev(`(() => { const G = __FFG3D__, t = G.__test; ${js}; G.showcase.refresh(); return G.showcase.state().key; })()`);
  for (let k = 0; k < 200; k++) { await sleep(300); const b = await ev("__FFG3D__.showcase.state().building"); if (b === false) break; }
  const f0 = await ev("__FFG3D__.stats().frames");
  for (let k = 0; k < 200; k++) { await sleep(250); const f = await ev("__FFG3D__.stats().frames"); if (f - f0 >= 8) break; }
  const st = await ev("(() => { const s = __FFG3D__.showcase.state(); return { key: s.key, slug: s.slug, cls: s.cls, kit: s.kit, preview: s.preview, eq: __FFG3D__.__test.inv().equipped }; })()");
  const f = path.join(out, `${String(i++).padStart(2, "0")}_${name}.jpg`);
  const shot = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 80 });
  fs.writeFileSync(f, Buffer.from(shot.data, "base64"));
  log.push({ step: name, key: r, state: st });
  console.log(name, JSON.stringify(st));
}
fs.writeFileSync(path.join(out, "steps.json"), JSON.stringify(log, null, 1));
await p.send("Emulation.clearDeviceMetricsOverride");
p.close();
process.exit(0);
