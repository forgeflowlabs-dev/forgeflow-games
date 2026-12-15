// tools/cast/proof.mjs — drives tools/cast/viewer.html in the rig's own Chrome (CDP) and proves
// the cast: measurements -> tools/cast/proof.json, screenshots -> tools/cast/qc/proof_*.jpg.
//
//   node tools/rig/launch.mjs cast --port=9444 --size=1280x800 --force_high_performance_gpu
//   node tools/cast/proof.mjs measure [slug ...] [--port=9444] [--force]
//   node tools/cast/proof.mjs shots   [slug ...] [--port=9444] [--force]
//   node tools/cast/proof.mjs eval "<js>"
//   node tools/cast/proof.mjs report            (timing + payload into proof.json; offline)
//   node tools/cast/proof.mjs one <slug> <clip> <t> <cam> <name>
//   node tools/rig/close.mjs --port=9444
//
// Resumable: measure skips a body already in proof.json (unless --force); shots skip existing files.
// Needs the repo server already running (python forgeflow-games/serve_nocache.py 8788).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { page, sleep } from "../rig/cdp.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (k, d = null) => { const a = argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.split("=")[1] : (argv.includes(`--${k}`) ? true : d); };
const port = +flag("port", 9444);
const mode = argv[0];
const slugsArg = argv.slice(1).filter((x) => !x.startsWith("--"));
const BASE = "http://localhost:8788/games/colosseum/tools/cast/viewer.html";
const PROOF = path.join(HERE, "proof.json");
const QC = path.join(HERE, "qc");
fs.mkdirSync(QC, { recursive: true });

const SLUGS = ["murmillo", "secutor", "thraex", "hoplomachus", "provocator", "retiarius", "dimachaerus", "crupellarius", "eques", "scissor", "minotaur"];
// Weapon class per body, from runtime/data/roster.js loadouts (weapon + shield).
const CLASS = { murmillo: "sword_shield", secutor: "sword_shield", provocator: "sword_shield", thraex: "curved_shield",
  hoplomachus: "spear_shield", eques: "spear_shield", retiarius: "trident_net", dimachaerus: "dual_swords",
  crupellarius: "onehand_heavy", scissor: "arm_blade", minotaur: "boss_greatblade" };

async function clipSet(p, cls) {
  return p.eval(`(() => { const bc = __CAST__.S.manifest.by_class[${JSON.stringify(cls)}];
    const one = (k) => bc[k] ? bc[k][0] : null;
    const atk = Object.keys(bc).filter((k) => k.startsWith("attack")).slice(0, 3).map(one);
    const hit = one("hit_light") || one("hit_heavy");
    return [one("guard_idle"), one("walk_fwd"), one("strafe_left"), one("strafe_right"), ...atk, one("block_hold"), hit, one("death_back"), one("death_fwd")].filter(Boolean); })()`);
}

async function open(p, q = "") {
  const cons = [], exc = [];
  p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error" || e.type === "warning") cons.push(`[${e.type}] ` + e.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300)); });
  p.on("Runtime.exceptionThrown", (e) => exc.push((e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 300)));
  p.on("Log.entryAdded", (e) => { if (e.entry.level === "error") cons.push(`[log-error] ${e.entry.text} ${e.entry.url || ""}`.slice(0, 300)); });
  await p.send("Runtime.enable"); await p.send("Page.enable"); await p.send("Log.enable");
  await p.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await p.send("Page.navigate", { url: BASE + "?clean=1" + q });
  for (let i = 0; i < 120; i++) {
    await sleep(250);
    try { if (await p.eval("window.__CAST__ ? window.__CAST__.ready.then(() => true) : false")) break; } catch (e) { /* loading */ }
  }
  return { cons, exc };
}

async function shot(p, file, { w = 768, h = 480, region = null } = {}) {
  // full 1280x800 viewport scaled to <= 768 px (another lane is timing frames on this PC)
  const clip = region || { x: 0, y: 0, width: 1280, height: 800 };
  const scale = Math.min(w / clip.width, h / clip.height);
  const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 82, clip: { ...clip, scale } });
  fs.writeFileSync(file, Buffer.from(r.data, "base64"));
  return file;
}

const readProof = () => (fs.existsSync(PROOF) ? JSON.parse(fs.readFileSync(PROOF, "utf8")) : { bodies: {} });
const writeProof = (o) => fs.writeFileSync(PROOF, JSON.stringify(o, null, 1));

const p = mode === "report" ? { close() {} } : await page(port);
try {
  if (mode === "eval") {
    const { cons, exc } = await open(p, flag("q", ""));
    console.log(JSON.stringify(await p.eval(slugsArg.join(" ")), null, 1));
    console.log(JSON.stringify({ cons, exc }));
  } else if (mode === "measure") {
    const proof = readProof();
    const { cons, exc } = await open(p);
    proof.about = "tools/cast/proof.mjs measure — real Chrome, real three.js r172 (vendored), viewer.html. Heights in metres above y=0; hand/tip in the fighter frame (fwd=+Z, left=+X) with ground travel removed unless *_with_root.";
    proof.gpu = await p.eval(`(() => { const c = document.querySelector("canvas").getContext("webgl2"); const e = c.getExtension("WEBGL_debug_renderer_info"); return e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : null; })()`);
    for (const slug of (slugsArg.length ? slugsArg : SLUGS)) {
      if (proof.bodies[slug] && !flag("force")) { console.log("skip", slug); continue; }
      const t0 = Date.now();
      const nC = cons.length, nE = exc.length;
      const info = await p.eval(`__CAST__.load(${JSON.stringify(slug)})`);
      const rest = await p.eval(`__CAST__.restCheck()`);
      const clips = await clipSet(p, CLASS[slug]);
      const res = [];
      for (const c of clips) res.push(await p.eval(`__CAST__.measure(${JSON.stringify(c)}, { hz: 60 })`));
      // same clips again with the per-body ground fit (constant lift from the guard idle)
      const lift = await p.eval(`__CAST__.fitGround(${JSON.stringify(clips[0])})`);
      await p.eval(`__CAST__.setLift(${lift})`);
      const fit = [];
      for (const c of clips) {
        const m = await p.eval(`__CAST__.measure(${JSON.stringify(c)}, { hz: 60 })`);
        fit.push({ clip: c, lift_m: m.lift_m, sole_min_m: m.sole_min_m, planted: m.planted, death: m.death ? { mesh_min_end_m: m.death.mesh_min_end_m, head_end_m: m.death.head_end_m } : undefined });
      }
      await p.eval(`__CAST__.setLift(0)`);
      const pageErr = await p.eval("__CAST__.errors.slice()");
      proof.bodies[slug] = { weapon_class: CLASS[slug], ground_fit_lift_m: +lift.toFixed(4), info: { ...info, boneNames: undefined }, rest, clips: res, clips_ground_fit: fit,
        console_errors: cons.slice(nC), exceptions: exc.slice(nE), page_errors: pageErr, seconds: (Date.now() - t0) / 1000 };
      if (!proof.boneNames65 && info.bones === 65) proof.boneNames65 = info.boneNames;
      writeProof(proof);
      console.log(slug, "done", ((Date.now() - t0) / 1000).toFixed(1) + "s", "console", cons.length - nC, "exc", exc.length - nE);
    }
  } else if (mode === "shots") {
    await open(p);
    const proof = readProof();
    const list = slugsArg.length ? slugsArg : SLUGS;
    const ACTION_BODIES = (flag("action") || "murmillo,thraex,retiarius,minotaur,secutor").split(",");
    const go = async (file, js) => {
      const f = path.join(QC, file);
      if (fs.existsSync(f) && !flag("force")) return;
      await p.eval(js);
      await sleep(350);
      await shot(p, f);
      console.log(f);
    };
    for (const slug of list) {
      await p.eval(`__CAST__.load(${JSON.stringify(slug)}).then(() => __CAST__.pause(true))`);
      const set = await clipSet(p, CLASS[slug]);
      const [idle, , strafeL, , atk1, atk2, , block, , deathB, deathF] = set;
      const pose = (c, t, cam, show = { weapon: true, shield: true }) => `(async () => { await __CAST__.play(${JSON.stringify(c)}, { fade: 0 }); __CAST__.pause(true); __CAST__.rootMotion(${cam === "fight" ? "true" : "false"}); __CAST__.setTime(${t}); __CAST__.show(${JSON.stringify(show)}); __CAST__.cam(${JSON.stringify(cam)}); __CAST__.render(); return true; })()`;
      await go(`proof_${slug}_guard_full.jpg`, pose(idle, 0.8, "full"));
      await go(`proof_${slug}_guard_head.jpg`, pose(idle, 0.8, "head", { weapon: false, shield: false }));
      await go(`proof_${slug}_guard_hand.jpg`, pose(idle, 0.8, "hand", { weapon: true, shield: false }));
      await go(`proof_${slug}_guard_fight.jpg`, pose(idle, 0.8, "fight"));
      if (ACTION_BODIES.includes(slug)) {
        const strike = (c) => `__CAST__.S.manifest.clips[${JSON.stringify(c)}].strike.strike_t`;
        const ts1 = await p.eval(strike(atk1));
        const ts2 = await p.eval(strike(atk2));
        await go(`proof_${slug}_strike_${atk1}.jpg`, pose(atk1, ts1, "full"));
        await go(`proof_${slug}_strike_${atk2}.jpg`, pose(atk2, ts2, "full"));
        if (block) await go(`proof_${slug}_block.jpg`, pose(block, 0.5, "full"));
        await go(`proof_${slug}_strafe.jpg`, pose(strafeL, 0.35, "full"));
        const dB = await p.eval(`__CAST__.S.manifest.clips[${JSON.stringify(deathB)}].seconds`);
        const dF = await p.eval(`__CAST__.S.manifest.clips[${JSON.stringify(deathF)}].seconds`);
        await go(`proof_${slug}_death_back_end.jpg`, pose(deathB, dB, "wide"));
        await go(`proof_${slug}_death_fwd_end.jpg`, pose(deathF, dF, "wide"));
      }
    }
    const errs = await p.eval("__CAST__.errors.slice()");
    console.log("page errors", JSON.stringify(errs));
  } else if (mode === "report") {
    // Offline: playback speeds vs the sim's windups + payload sizes -> proof.json (no Chrome needed,
    // but kept here so one script owns proof.json). Reads runtime/data/weapons.js READ-ONLY.
    const GAME = path.resolve(HERE, "../..");
    const proof = readProof();
    const man = JSON.parse(fs.readFileSync(path.join(GAME, "assets/cast/clips/manifest.json"), "utf8"));
    const bodies = JSON.parse(fs.readFileSync(path.join(GAME, "assets/cast/bodies.json"), "utf8")).bodies;
    const wsrc = fs.readFileSync(path.join(GAME, "runtime/data/weapons.js"), "utf8");
    const W = {};
    for (const id of ["gladius", "rudis", "spatha", "sica", "trident", "hasta", "contus", "dimachaerus"]) {
      const m = new RegExp(`\\n  ${id}: \\{[\\s\\S]*?windup: ([\\d.]+), active: ([\\d.]+), recover: ([\\d.]+)`).exec(wsrc);
      if (m) W[id] = { windup: +m[1], active: +m[2], recover: +m[3] };
    }
    const BW = { murmillo: "gladius", secutor: "gladius", provocator: "gladius", thraex: "sica", hoplomachus: "hasta", eques: "hasta",
      retiarius: "trident", dimachaerus: "dimachaerus", crupellarius: "gladius", scissor: "sica", minotaur: "spatha" };
    const timing = [];
    for (const [slug, b] of Object.entries(proof.bodies)) {
      const w = W[BW[slug]]; if (!w) continue;
      const sim = w.windup + 2 / 60;                 // bout.js: windup + the 2-tick resolve lag (unmodified fighter)
      for (const c of b.clips) {
        if (!c.attack) continue;
        const hitT = c.attack.cone_t ?? c.attack.strike_t;
        const ts = hitT / sim;
        const start15 = Math.max(0, hitT - 1.5 * sim);   // start offset that caps the speed-up at 1.5x
        timing.push({ body: slug, weapon: BW[slug], sim_windup_s: +sim.toFixed(3), clip: c.clip, strike_t: c.attack.strike_t, cone_t: hitT,
          timeScale_from_0: +ts.toFixed(2), start_offset_for_1p5x_s: +start15.toFixed(3), timeScale_from_offset: +((hitT - start15) / sim).toFixed(2),
          clip_wall_s_from_0: +(c.seconds / ts).toFixed(2), sim_active_plus_recover_s: +(w.active + w.recover).toFixed(2) });
      }
    }
    const kb = (f) => fs.statSync(path.join(GAME, f)).size / 1024;
    const CLASS = { murmillo: "sword_shield", secutor: "sword_shield", provocator: "sword_shield", thraex: "curved_shield", hoplomachus: "spear_shield", eques: "spear_shield",
      retiarius: "trident_net", dimachaerus: "dual_swords", crupellarius: "onehand_heavy", scissor: "arm_blade", minotaur: "boss_greatblade" };
    const CORE = ["guard_idle", "walk_fwd", "walk_back", "strafe_left", "strafe_right", "block_hold", "block_hit", "hit_light", "hit_heavy", "death_back", "death_fwd"];
    const sets = (cls) => { const bc = man.by_class[cls]; const all = new Set(Object.values(bc).flat());
      const core = new Set([...CORE.filter((k) => bc[k]).map((k) => bc[k][0]), ...Object.keys(bc).filter((k) => k.startsWith("attack")).map((k) => bc[k][0])]); return { all, core }; };
    const pay = (names) => { const all = new Set(), core = new Set(); for (const n of names) { const s2 = sets(CLASS[n]); s2.all.forEach((x) => all.add(x)); s2.core.forEach((x) => core.add(x)); }
      const B = names.reduce((a, n) => a + kb(bodies[n].file), 0), A = [...all].reduce((a, c) => a + kb(man.clips[c].file), 0), C = [...core].reduce((a, c) => a + kb(man.clips[c].file), 0);
      return { fighters: names, bodies_kb: Math.round(B), clips_all_class: { n: all.size, kb: Math.round(A) }, clips_core: { n: core.size, kb: Math.round(C) }, total_all_kb: Math.round(B + A), total_core_kb: Math.round(B + C), manifest_kb: Math.round(kb("assets/cast/clips/manifest.json")) }; };
    proof.timing = { note: "timeScale = cone_t / (sim windup + 2/60 s). Above ~1.5x the wind-up reads as a jerk: start the clip at start_offset_for_1p5x_s instead (skips part of the lead-in).", weapons: W, rows: timing };
    proof.payload = { note: "GLB bytes on disk (Draco + WebP bodies; clips are ~60 % JSON and gzip to ~1/3 if the host compresses model/gltf-binary). core = guard, walk f/b, strafes, every attack action, block hold/hit, hits, both deaths.",
      bout_murmillo_thraex: pay(["murmillo", "thraex"]), bout_retiarius_secutor: pay(["retiarius", "secutor"]), bout_minotaur_crupellarius: pay(["minotaur", "crupellarius"]),
      seven_fighters: pay(["murmillo", "secutor", "thraex", "hoplomachus", "retiarius", "dimachaerus", "minotaur"]), all_eleven: pay(Object.keys(CLASS)) };
    writeProof(proof);
    console.log(JSON.stringify({ weapons: W, payload: proof.payload }, null, 1));
  } else if (mode === "one") {
    // node proof.mjs one <slug> <clip> <t> <cam> <out-name>   (extra look at one pose)
    const [slug, clip, t, camName, name] = slugsArg;
    await open(p);
    await p.eval(`(async () => { await __CAST__.load(${JSON.stringify(slug)}); await __CAST__.play(${JSON.stringify(clip)}, { fade: 0 }); __CAST__.pause(true); __CAST__.rootMotion(false); __CAST__.setTime(${+t}); __CAST__.cam(${JSON.stringify(camName)}); __CAST__.render(); return true; })()`);
    await sleep(350);
    console.log(await shot(p, path.join(QC, `proof_${name}.jpg`)));
  } else {
    console.log("usage: node proof.mjs measure|shots|eval|one ...");
  }
} finally {
  p.close();
}
process.exit(0);
