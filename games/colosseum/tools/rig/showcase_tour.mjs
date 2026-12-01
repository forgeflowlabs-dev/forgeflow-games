// node showcase_tour.mjs --port=9337 --label=<name> [--cast=old] [--kit] [--sizes=1280x720,1920x1080,2560x1330]
//                        [--screens=title,hub,arms,smith,training,matches,settings,credits,entry,results]
//
// Photographs every place the player's fighter (or any 3D subject) is shown
// OUTSIDE a bout: title, ludus hub, the armoury's three tabs, the bout list,
// settings, credits, the entry ceremony, the result screen's background.
// Fresh profile every run (storage cleared); --kit buys and equips a scutum,
// galea, manica, ocreae and lorica through the test surface first.
// Writes shots/<label>/<size>_<screen>.jpg and shots/<label>/tour.json
// (console errors + showcase diagnostics per screen).
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
const port = +arg("port", 9337);
const label = arg("label", "tour");
const base = arg("url", "http://localhost:8788/games/colosseum/index.html");
const cast = arg("cast", null);
const kit = !!arg("kit");
const sizes = String(arg("sizes", "1280x720,1920x1080,2560x1330")).split(",").map((s) => s.split("x").map(Number));
const screens = String(arg("screens", "title,hub,arms,smith,training,matches,settings,credits,entry,results")).split(",");
const wait = +arg("wait", 2600);
const out = path.join(HERE, "shots", label);
fs.mkdirSync(out, { recursive: true });

// rscale=1 pins full resolution: under load the adaptive scaler drops to 0.55
// and every picture is blurred by a load that is not the game's
const q = [cast ? "cast=" + cast : null, arg("rscale", "1") !== "auto" ? "rscale=" + arg("rscale", "1") : null].filter(Boolean).join("&");
const url = base + (q ? (base.includes("?") ? "&" : "?") + q : "");
const p = await page(port);
await p.send("Page.enable"); await p.send("Runtime.enable");
const errs = [], warns = [];
p.on("Runtime.exceptionThrown", (e) => errs.push((e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 400)));
p.on("Runtime.consoleAPICalled", (e) => {
  const s = e.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300);
  if (e.type === "error") errs.push("[console.error] " + s);
  else if (e.type === "warning" && /showcase|cast/i.test(s)) warns.push(s);
});

async function setSize(w, h) {
  await p.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  await sleep(400);
}
async function ev(js) { try { return await p.eval(js); } catch (e) { return "ERR " + e.message; } }

// fresh profile
await p.send("Storage.clearDataForOrigin", { origin: new URL(url).origin, storageTypes: "all" });
await setSize(sizes[0][0], sizes[0][1]);
await p.send("Page.navigate", { url });
for (let i = 0; i < 240; i++) {
  await sleep(500);
  const s = await ev("window.__FFG3D__ && window.__FFG3D__.__test.menuButtons().length > 0 ? 1 : 0");
  if (s === 1) break;
}
await sleep(3000);
const report = { url, kit, sizes, shots: [], errors: errs, warnings: warns };

if (kit) {
  report.kitBuy = await ev(`(() => { const t = __FFG3D__.__test; __FFG3D__.inventory.gold = 5000;
    const r = [t.buy("shield","scutum"), t.buy("armour","galea"), t.buy("armour","manica"), t.buy("armour","ocreae"), t.buy("armour","lorica")];
    const e = [t.equipItem("shield","scutum"), t.equipItem("helmet","galea"), t.equipItem("arm","manica"), t.equipItem("legs","ocreae"), t.equipItem("torso","lorica")];
    return { buy: r.map((x) => x && x.ok), equip: e.map((x) => x && x.ok), inv: t.inv() }; })()`);
  await sleep(2500);
}

const SC = `(() => { const G = __FFG3D__; const a = G.actors.player; const s = G.showcase;
  return { cast: G.cast.mode, actor: a ? { isCast: !!a.isCast, slug: a.slug || null, cls: a.cls || null, clip: a.currentName, visible: a.root.visible,
    pos: [+a.pos.x.toFixed(2), +a.pos.z.toFixed(2)], kit: a.kit ? Object.fromEntries(Object.entries(a.kit).filter(([,v]) => v).map(([k,v]) => [k, v.piece || v.name || v.id || true])) : null } : null,
    showcase: s && s.state ? s.state() : null, cam: G.stats().camera,
    skinnedTop: G.scene.children.filter((c) => c.visible && (() => { let k = false; c.traverse((o) => { if (o.isSkinnedMesh) k = true; }); return k; })()).map((c) => c.name) }; })()`;

// The machine may be loaded (3-9 fps seen): wait until the showcase's camera
// glide has finished (and the bout card / results are really up) by state,
// not by a fixed sleep.
// --skipglide: under heavy load (0.3 fps seen) the glide is completed by the
// harness, and the wait is counted in rendered frames, not milliseconds.
const skipGlide = !!arg("skipglide");
async function settle(extra = 1200) {
  const f0 = await ev("__FFG3D__.stats().frames");
  // a rebuild (new kit, new body) still loading is not the picture to judge
  for (let i = 0; i < 200; i++) {
    const b = await ev("__FFG3D__.showcase ? __FFG3D__.showcase.state().building : false");
    if (b !== true) break;
    await sleep(300);
  }
  for (let i = 0; i < 80; i++) {
    const g = await ev("__FFG3D__.showcase ? __FFG3D__.showcase._glide : 1");
    if (g === 1) break;
    if (skipGlide && i >= 2) await ev("(() => { const s = __FFG3D__.showcase; if (s && s._shotKey) s._glide = 1; return 1; })()");
    await sleep(300);
  }
  // at least 12 rendered frames after the glide (pose, band, shadow settle)
  const f1 = await ev("__FFG3D__.stats().frames");
  for (let i = 0; i < 200; i++) { const f = await ev("__FFG3D__.stats().frames"); if (typeof f !== "number" || f - f1 >= 12) break; await sleep(250); }
  await sleep(extra);
  return { frames: (await ev("__FFG3D__.stats().frames")) - f0 };
}

async function goto(screen) {
  const T = "__FFG3D__.__test";
  if (screen === "arms" || screen === "smith" || screen === "training") {
    await ev(`(() => { const G = __FFG3D__; G.__test.menu("none"); G.armoury.show(${JSON.stringify(screen)}); return 1; })()`);
  } else {
    await ev(`(() => { const G = __FFG3D__; if (G.armoury.open) G.armoury.hide(); ${T}.menu(${JSON.stringify(screen)}); return 1; })()`);
  }
}

for (const scr of screens.filter((s) => s !== "entry" && s !== "results")) {
  for (const [w, h] of sizes) {
    await setSize(w, h);
    await goto(scr);
    await sleep(600);
    await settle(wait);
    const f = path.join(out, `${w}x${h}_${scr}.jpg`);
    const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 78 });
    fs.writeFileSync(f, Buffer.from(r.data, "base64"));
    report.shots.push({ screen: scr, size: `${w}x${h}`, file: f, diag: await ev(SC) });
  }
}
// leave the armoury before a bout
await ev(`(() => { const G = __FFG3D__; if (G.armoury.open) G.armoury.hide(); G.__test.menu("hub"); return 1; })()`);

if (screens.includes("entry") || screens.includes("results")) {
  await setSize(sizes[0][0], sizes[0][1]);
  const bout = arg("bout", null);
  report.start = await ev(`(async () => { const G = __FFG3D__; G.__test.menu("none"); const id = ${JSON.stringify(bout)} || G.__test.ladder()[1].id; return await G.__test.startMatch(id); })()`);
  await sleep(4000);
  if (screens.includes("entry")) {
    for (const [w, h] of sizes) {
      await setSize(w, h); await sleep(1500);
      const f = path.join(out, `${w}x${h}_entry.jpg`);
      const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 78 });
      fs.writeFileSync(f, Buffer.from(r.data, "base64"));
      report.shots.push({ screen: "entry", size: `${w}x${h}`, file: f, diag: await ev(SC) });
    }
  }
  report.duringBout = await ev(SC);
  // a forfeit is the shortest honest way to a result card
  await ev(`(() => { const m = __FFG3D__.match; if (m && m._decide) m._decide(false); return !!m; })()`);
  // (the verdict and the walk out run on game time: drive the sim headless so a
  // loaded machine does not take minutes over them; the result card itself
  // comes from the game's own 3.2 s timer)
  for (let i = 0; i < 160; i++) {
    await ev("(() => { const G = __FFG3D__; if (G.match) G.__test.fight(120); return 1; })()");
    await sleep(500);
    if ((await ev("__FFG3D__.match ? 1 : 0")) === 0) break;
  }
  await sleep(1000);
  await settle(1500);
  report.afterBout = await ev(SC);
  if (screens.includes("results")) {
    for (const [w, h] of sizes) {
      await setSize(w, h); await sleep(600); await settle(wait);
      const f = path.join(out, `${w}x${h}_results.jpg`);
      const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 78 });
      fs.writeFileSync(f, Buffer.from(r.data, "base64"));
      report.shots.push({ screen: "results", size: `${w}x${h}`, file: f, diag: await ev(SC) });
    }
  }
  // back to the ludus and the armoury: the showcase must come back, once
  await ev(`(() => { __FFG3D__.__test.menu("hub"); return 1; })()`);
  await sleep(600); await settle(wait);
  {
    const [w, h] = sizes[0];
    await setSize(w, h);
    const f = path.join(out, `${w}x${h}_hub_after_bout.jpg`);
    const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 78 });
    fs.writeFileSync(f, Buffer.from(r.data, "base64"));
    report.shots.push({ screen: "hub_after_bout", size: `${w}x${h}`, file: f, diag: await ev(SC) });
  }
}
report.bootErrors = await ev("window.__BOOT_ERRORS__");
await p.send("Emulation.clearDeviceMetricsOverride");
fs.writeFileSync(path.join(out, "tour.json"), JSON.stringify(report, null, 1));
console.log(JSON.stringify({ shots: report.shots.length, errors: errs.length, errs: errs.slice(0, 8), warns: warns.slice(0, 8), bootErrors: report.bootErrors, kit: report.kitBuy, during: report.duringBout, after: report.afterBout }, null, 1));
p.close();
process.exit(0);
