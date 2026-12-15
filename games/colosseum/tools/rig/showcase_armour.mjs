// node showcase_armour.mjs --port=9337 --label=<dir> [--size=1600x900] [--screen=arms] [--steps=fresh,manica,ocreae,galea,lorica,scutum] [--close]
//
// The player's armour on his own body (view/armour.js): a fresh profile, then
// each step buys and equips one more piece through the inventory test calls
// and photographs the showcase man once he has been rebuilt. --close adds a
// close look (debugCamera) at chest, arm and legs after each step.
// Writes shots/<label>/<i>_<step>.jpg and shots/<label>/armour.json.
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
const port = +arg("port", 9337), label = arg("label", "armour");
const [W, H] = String(arg("size", "1600x900")).split("x").map(Number);
const screen = arg("screen", "arms");
const steps = String(arg("steps", "fresh,manica,ocreae,galea,lorica,scutum")).split(",");
const close = !!arg("close");
const base = arg("url", "http://localhost:8788/games/colosseum/index.html?rscale=1");
const out = path.join(HERE, "shots", label); fs.mkdirSync(out, { recursive: true });

const p = await page(port);
await p.send("Page.enable"); await p.send("Runtime.enable");
const errs = [];
p.on("Runtime.exceptionThrown", (e) => errs.push((e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 400)));
p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error" || (e.type === "warning" && /cast|armour|showcase/i.test(JSON.stringify(e.args)))) errs.push(`[${e.type}] ` + e.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300)); });
const ev = async (js) => { try { return await p.eval(js); } catch (e) { return "ERR " + e.message; } };
await p.send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
await p.send("Storage.clearDataForOrigin", { origin: new URL(base).origin, storageTypes: "all" });
await p.send("Page.navigate", { url: base });
for (let i = 0; i < 240; i++) { await sleep(500); if ((await ev("window.__FFG3D__ && __FFG3D__.__test.menuButtons().length > 0 ? 1 : 0")) === 1) break; }
await sleep(2500);

const BUY = {
  manica: ["armour", "manica", "arm"], ocreae: ["armour", "ocreae", "legs"], galea: ["armour", "galea", "helmet"],
  lorica: ["armour", "lorica", "torso"], scutum: ["shield", "scutum", "shield"], parmula: ["shield", "parmula", "shield"],
  spatha: ["weapon", "spatha", "weapon"], hasta: ["weapon", "hasta", "weapon"], trident: ["weapon", "trident", "weapon"], sica: ["weapon", "sica", "weapon"], dimachaerus: ["weapon", "dimachaerus", "weapon"], gladius: ["weapon", "gladius", "weapon"], rudis: ["weapon", "rudis", "weapon"],
};
async function goto(scr) {
  if (["arms", "smith", "training"].includes(scr)) await ev(`(() => { const G = __FFG3D__; G.__test.menu("none"); G.armoury.show(${JSON.stringify(scr)}); return 1; })()`);
  else await ev(`(() => { const G = __FFG3D__; if (G.armoury.open) G.armoury.hide(); G.__test.menu(${JSON.stringify(scr)}); return 1; })()`);
}
async function settle() {
  for (let i = 0; i < 200; i++) { const b = await ev("__FFG3D__.showcase.state().building"); if (b !== true) break; await sleep(300); }
  for (let i = 0; i < 60; i++) { const g = await ev("__FFG3D__.showcase._glide"); if (g === 1) break; if (i > 3) await ev("(__FFG3D__.showcase._glide = 1)"); await sleep(300); }
  const f0 = await ev("__FFG3D__.stats().frames");
  for (let i = 0; i < 200; i++) { const f = await ev("__FFG3D__.stats().frames"); if (typeof f !== "number" || f - f0 >= 10) break; await sleep(200); }
  await sleep(700);
}
const shot = async (name) => { const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 82 }); const f = path.join(out, name); fs.writeFileSync(f, Buffer.from(r.data, "base64")); return f; };
const report = { size: [W, H], screen, steps: [] };
await ev("(__FFG3D__.inventory.gold = 9000)");
await goto(screen);
let i = 0;
for (const st of steps) {
  let res = null;
  if (st !== "fresh") {
    if (st.startsWith("-")) {
      const [kind, id, slot] = BUY[st.slice(1)];
      res = await ev(`__FFG3D__.__test.unequip ? __FFG3D__.__test.unequip(${JSON.stringify(slot)}) : __FFG3D__.inventory.unequip(${JSON.stringify(slot)})`);
    } else {
      const [kind, id, slot] = BUY[st];
      res = await ev(`(() => { const t = __FFG3D__.__test; const b = t.buy(${JSON.stringify(kind)}, ${JSON.stringify(id)}); const e = t.equipItem(${JSON.stringify(slot)}, ${JSON.stringify(id)}); return { buy: b && (b.ok ?? b), equip: e && (e.ok ?? e) }; })()`);
    }
    await sleep(600);
  }
  await settle();
  const name = `${String(i).padStart(2, "0")}_${st}.jpg`;
  await shot(name);
  const diag = await ev(`(() => { const s = __FFG3D__.showcase.state(); return { key: s.key, slug: s.slug, cls: s.cls, kit: s.kit, shot: s.shot, band: s.band, armour: __FFG3D__.cast.playerArmour || null }; })()`);
  report.steps.push({ step: st, res, file: name, diag });
  if (close) {
    // close looks: chest, sword arm, legs (lens 1.6 m off, on his front-right)
    const looks = await ev(`(() => { const a = __FFG3D__.showcase.actor; a.root.updateMatrixWorld(true);
      const P = a.root.position, f = a.visualFacing, fx = Math.sin(f), fz = Math.cos(f), rx = Math.cos(f), rz = -Math.sin(f);
      const at = (h, fwd, side, up) => [P.x + fx * fwd - rx * side, h + up, P.z + fz * fwd - rz * side];
      return { chest: [at(1.25, 1.3, 0.55, 0.1), [P.x, 1.25, P.z]], legs: [at(0.45, 1.3, 0.4, 0.15), [P.x, 0.45, P.z]], back: [at(1.2, -1.4, 0.4, 0.1), [P.x, 1.2, P.z]] }; })()`);
    for (const [k, [pos, tgt]] of Object.entries(looks || {})) {
      await ev(`__FFG3D__.showcase.debugCamera(${JSON.stringify(pos)}, ${JSON.stringify(tgt)}, 30)`);
      await sleep(900);
      await shot(`${String(i).padStart(2, "0")}_${st}_${k}.jpg`);
    }
    await ev("__FFG3D__.showcase.debugCamera(null)");
    await sleep(400);
  }
  i++;
}
report.errors = errs;
report.bootErrors = await ev("window.__BOOT_ERRORS__");
report.castErrors = await ev("__FFG3D__.cast.errors.slice()");
fs.writeFileSync(path.join(out, "armour.json"), JSON.stringify(report, null, 1));
console.log(JSON.stringify({ out, errors: errs.slice(0, 10), castErrors: report.castErrors, boot: report.bootErrors, steps: report.steps.map((s) => ({ step: s.step, res: s.res, key: s.diag && s.diag.key, slug: s.diag && s.diag.slug, kit: s.diag && s.diag.kit })) , armour: report.steps.length && report.steps[report.steps.length - 1].diag && report.steps[report.steps.length - 1].diag.armour }, null, 1));
await p.send("Emulation.clearDeviceMetricsOverride");
p.close();
process.exit(0);
