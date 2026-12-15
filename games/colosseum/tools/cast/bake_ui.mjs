// node tools/cast/bake_ui.mjs [--port=9334] [--only=busts,items,emblems,beasts] [--slug=murmillo]
//
// Bakes the interface art of the Colosseum from the game's own model files:
//   assets/ui/busts/<armatura>.webp, <armatura>_bare.webp   256 px head-and-shoulders
//   assets/ui/items/<id>.webp                               256 px shop icons
//   assets/ui/emblems/<armatura>.png                        128 px alpha silhouettes
//   assets/ui/beasts/<beast>.webp                           256 px venatio busts
//   assets/ui/manifest.json                                 what exists (the UI reads it)
// Needs a rig Chrome with the game loaded at the title screen (tools/rig: launch.mjs
// on your own port, then load http://localhost:8788/games/colosseum/index.html).
// The in-page half is tools/cast/bake_ui_page.js. Nothing is downloaded.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { page, sleep } from "../rig/cdp.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GAME = path.resolve(HERE, "..", "..");
const OUT = path.join(GAME, "assets", "ui");
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9334);
const only = arg("only") ? arg("only").split(",") : ["busts", "items", "emblems", "beasts"];
const slugOnly = arg("slug");

const p = await page(port);
await p.send("Runtime.enable");
p.on("Runtime.exceptionThrown", (e) => console.log("EXC", (e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 300)));
await p.eval("delete window.__UIBAKE__; true");
console.log(await p.eval(fs.readFileSync(path.join(HERE, "bake_ui_page.js"), "utf8")));
console.log(await p.eval("__UIBAKE__.init()"));

function write(rel, dataUrl) {
  const f = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const b64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  fs.writeFileSync(f, Buffer.from(b64, "base64"));
  const kb = (fs.statSync(f).size / 1024).toFixed(1);
  console.log(rel, kb + " KB");
  return rel;
}

const manPath = path.join(OUT, "manifest.json");
const man = fs.existsSync(manPath) ? JSON.parse(fs.readFileSync(manPath, "utf8")) : { busts: {}, items: {}, emblems: {}, beasts: {} };
const ARMS = ["murmillo", "thraex", "retiarius", "secutor", "hoplomachus", "dimachaerus", "paegniarius", "provocator", "crupellarius", "eques", "scissor", "minotaur"];
const HELMED = new Set(["murmillo", "thraex", "secutor", "hoplomachus", "provocator", "crupellarius", "eques"]);
const ev = (js) => p.eval(js);

if (only.includes("busts")) {
  for (const a of ARMS) {
    if (slugOnly && a !== slugOnly) continue;
    for (const bare of [false, true]) {
      if (bare && !HELMED.has(a)) continue;
      try {
        const url = await ev(`__UIBAKE__.bust(${JSON.stringify({ armatura: a, bare })})`);
        man.busts[a + (bare ? "_bare" : "")] = write(`busts/${a}${bare ? "_bare" : ""}.webp`, url);
      } catch (e) { console.log("bust FAIL", a, bare, e.message); }
    }
  }
}
// the player's own portrait: his own body (view/cast.js PLAYER_BODY), bare
// and with the galea fitted to it. The UI shows these for the player, never a
// type's bust (the player is not the murmillo body any more).
if (only.includes("busts") || only.includes("player")) {
  if (!slugOnly || slugOnly === "player") {
    for (const bare of [true, false]) {
      try {
        const url = await ev(`__UIBAKE__.bust(${JSON.stringify({ armatura: "murmillo", bare, player: true })})`);
        man.busts["player" + (bare ? "" : "_galea")] = write(`busts/player${bare ? "" : "_galea"}.webp`, url);
      } catch (e) { console.log("player bust FAIL", bare, e.message); }
    }
  }
}
if (only.includes("items")) {
  const items = [
    ...["gladius", "rudis", "spatha", "sica", "dimachaerus"].map((id) => ({ kind: "weapon", id })),
    // pole weapons: the head and the top of the shaft, the shaft running out of the corner
    { kind: "weapon", id: "trident", tip: 0.28 }, { kind: "weapon", id: "hasta", tip: 0.22 }, { kind: "weapon", id: "contus", tip: 0.24 },
    { kind: "shield", id: "parmula" }, { kind: "shield", id: "scutum" },
    { kind: "helmet", id: "murmillo", as: "galea" },
    { kind: "lorica", id: "lorica" },
  ];
  // armour that is painted into the bodies: a close crop of the body that wears it
  const crops = {
    // tight on the piece itself, brighter, with a soft round fade so it reads
    // as an object on the card rather than a photograph of a body
    manica: { armatura: "murmillo", bone: "mixamorigRightArm", bone2: "mixamorigRightForeArm", span: 0.5, yaw: -1.35, pitch: 0.12, at: 0.6, fade: 0.5, exposure: 1.7 },
    ocreae: { armatura: "murmillo", bone: "mixamorigRightLeg", bone2: "mixamorigRightFoot", span: 0.46, yaw: -0.9, pitch: 0.05, at: 0.5, fade: 0.5, exposure: 1.7 },
    subligaculum: { armatura: "murmillo", bone: "mixamorigHips", bone2: "mixamorigRightUpLeg", span: 0.5, yaw: -0.25, pitch: 0.05, at: 0.3, fade: 0.5, exposure: 1.6 },
  };
  for (const [id, c] of Object.entries(crops)) {
    if (slugOnly && id !== slugOnly) continue;
    try { man.items[id] = write(`items/${id}.webp`, await ev(`__UIBAKE__.crop(${JSON.stringify(c)})`)); }
    catch (e) { console.log("crop FAIL", id, e.message); }
  }
  for (const it of items) {
    if (slugOnly && (it.as || it.id) !== slugOnly) continue;
    try {
      const url = await ev(`__UIBAKE__.item(${JSON.stringify(it)})`);
      man.items[it.as || it.id] = write(`items/${it.as || it.id}.webp`, url);
    } catch (e) { console.log("item FAIL", it, e.message); }
  }
}
if (only.includes("emblems")) {
  // helmets in profile for the helmed types; the defining weapon for the rest
  const EMB = {
    retiarius: { kind: "weapon", id: "trident" }, dimachaerus: { kind: "weapon", id: "dimachaerus" },
    paegniarius: { kind: "weapon", id: "rudis" }, scissor: { kind: "armblade", id: "scissor" },
    minotaur: { kind: "weapon", id: "spatha", arm: "minotaur" },
  };
  for (const a of ARMS) {
    if (slugOnly && a !== slugOnly) continue;
    const spec = HELMED.has(a) ? { kind: "helmet", id: a } : EMB[a];
    try {
      const url = await ev(`__UIBAKE__.item(${JSON.stringify({ ...spec, silhouette: true, size: 128 })})`);
      man.emblems[a] = write(`emblems/${a}.png`, url);
    } catch (e) { console.log("emblem FAIL", a, e.message); }
  }
}
if (only.includes("beasts")) {
  const LEAD = { panther: { lead: 0.16, far: 1.45, yaw: -0.55 } };
  const B = { panther: "assets/beasts/leopard.glb", tiger: "assets/beasts/tiger_opt.glb", lion: "assets/beasts/lion.glb", bison: "assets/beasts/aurochs.glb" };
  for (const [id, file] of Object.entries(B)) {
    if (slugOnly && id !== slugOnly) continue;
    try {
      const r = await ev(`__UIBAKE__.beast(${JSON.stringify({ id, file, ...(LEAD[id] || {}) })})`);
      man.beasts[id] = write(`beasts/${id}.webp`, r.url);
      console.log("  ", id, r.head, JSON.stringify(r.clips));
    } catch (e) { console.log("beast FAIL", id, e.message); }
  }
}
man.baked = new Date().toISOString();
man.by = "tools/cast/bake_ui.mjs";
fs.writeFileSync(manPath, JSON.stringify(man, null, 1));
console.log("manifest", manPath);
p.close();
await sleep(50);
process.exit(0);
