// tools/cast/qc_moves.mjs — look at the move table: every chosen attack of every weapon class posed
// at its DAMAGE FRAME (moves.js damageClipT) on a real body of the class, in the bench
// (tools/cast/viewer.html), side view + the game's fight camera, with the opponent marked.
//
//   node tools/rig/launch.mjs cast --port=9444 --size=1280x800 --force_high_performance_gpu
//   node tools/cast/qc_moves.mjs [class ...] [--port=9444]
//   python tools/cast/compose_moves.py            -> qc/moves_<class>.jpg
//   node tools/rig/close.mjs --port=9444
//
// Marker: a post where the opponent stands at the damage tick — 0.92 x the move's strike range ahead
// (the sim's lunge stops there, 4.3.3; kick 1.20 m), clip played in place (the sim owns the step) —
// and two ground lines at the sim's hit cone, +-35.5 deg. Measured per shot (real three.js, sword
// attached): blade tip bearing / distance ahead / height, the tip's distance to the post's axis, the
// right elbow angle (180 = straight arm) -> _work/moves/qc/measure.json.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { page, sleep } from "../rig/cdp.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GAME = path.resolve(HERE, "../..");
const argv = process.argv.slice(2);
const port = +((argv.find((a) => a.startsWith("--port=")) || "--port=9444").split("=")[1]);
const only = argv.filter((a) => !a.startsWith("--"));
const OUT = path.join(HERE, "_work/moves/qc");
fs.mkdirSync(OUT, { recursive: true });
const { MOVE_SETS } = await import(pathToFileURL(path.join(GAME, "runtime/data/moves.js")).href);
const { WEAPONS } = await import(pathToFileURL(path.join(GAME, "runtime/data/weapons.js")).href);

// body + bench gear per class (the bench has gladius / spatha / trident props only: sica -> gladius,
// hasta -> trident pole; the paegniarius has no body of his own -> the dimachaerus body)
const RIG = {
  sword_shield: ["murmillo", "gladius", "scutum"], curved_shield: ["thraex", "gladius", "parmula"],
  spear_shield: ["hoplomachus", "trident", "parmula"], trident_net: ["retiarius", "trident", "none"],
  boss_greatblade: ["minotaur", "spatha", "none"], onehand_heavy: ["crupellarius", "gladius", "none"],
  arm_blade: ["scissor", "gladius", "none"], dual_swords: ["dimachaerus", "gladius", "none"], rudis: ["dimachaerus", "gladius", "none"],
};

const p = await page(port);
const errs = [];
p.on("Runtime.exceptionThrown", (e) => errs.push((e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 300)));
await p.send("Runtime.enable"); await p.send("Page.enable");
await p.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
await p.send("Page.navigate", { url: "http://localhost:8788/games/colosseum/tools/cast/viewer.html?clean=1" });
for (let i = 0; i < 120; i++) { await sleep(250); try { if (await p.eval("window.__CAST__ ? window.__CAST__.ready.then(() => true) : false")) break; } catch (e) { /* loading */ } }

const MARK = `((d) => { const T = __CAST__.THREE; let sc = __CAST__.S.body; while (sc.parent) sc = sc.parent;
  const old = sc.getObjectByName("qc_marker"); if (old) sc.remove(old);
  const g = new T.Group(); g.name = "qc_marker";
  const post = new T.Mesh(new T.CylinderGeometry(0.17, 0.17, 1.8, 20), new T.MeshStandardMaterial({ color: 0x3a7bd5, transparent: true, opacity: 0.45, roughness: 0.6 }));
  post.position.set(0, 0.9, d); g.add(post);
  const m = new T.LineBasicMaterial({ color: 0xffd040 });
  for (const s of [-1, 1]) { const a = s * 35.5 * Math.PI / 180; g.add(new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(0, 0.01, 0), new T.Vector3(Math.sin(a) * 3.2, 0.01, Math.cos(a) * 3.2)]), m)); }
  g.add(new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(0, 0.01, 0), new T.Vector3(0, 0.01, d)]), new T.LineBasicMaterial({ color: 0xffffff })));
  sc.add(g); return true; })`;
const MEASURE = `((d, KICK) => { const S = __CAST__.S, T = __CAST__.THREE; S.body.updateMatrixWorld(true);
  const w = (n) => S.bones.get(n).getWorldPosition(new T.Vector3());
  const tip = KICK ? w("mixamorigRightToeBase") : S.tip ? S.tip.getWorldPosition(new T.Vector3()) : null;
  const sh = w("mixamorigRightArm"), el = w("mixamorigRightForeArm"), ha = w("mixamorigRightHand");
  const a = sh.clone().sub(el), b = ha.clone().sub(el);
  const elbow = Math.acos(Math.max(-1, Math.min(1, a.dot(b) / a.length() / b.length()))) * 180 / Math.PI;
  const r = (v) => +v.toFixed(3);
  return { tip: tip ? { bearing_deg: +(Math.atan2(tip.x, tip.z) * 180 / Math.PI).toFixed(1), fwd_m: r(tip.z), left_m: r(tip.x), up_m: r(tip.y),
      to_post_axis_m: r(Math.hypot(tip.x, tip.z - d) - 0.17) } : null,
    hand_fwd_m: r(ha.z), elbow_deg: +elbow.toFixed(0) }; })`;

// crops of the 1280x800 frame around the fighter + the post (side: he is centred, the post to his
// right; fight: the game camera is far, so a 2.3x crop of the middle), saved at 300 px wide
const CROP = { side: { x: 240, y: 60, width: 900, height: 700 }, fight: { x: 400, y: 230, width: 540, height: 420 } };
async function shot(file, view) {
  const c = CROP[view];
  const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 86, clip: { ...c, scale: 300 / c.width } });
  fs.writeFileSync(file, Buffer.from(r.data, "base64"));
}

const result = fs.existsSync(path.join(OUT, "measure.json")) ? JSON.parse(fs.readFileSync(path.join(OUT, "measure.json"), "utf8")) : {};
for (const [cls, S] of Object.entries(MOVE_SETS)) {
  if (only.length && !only.includes(cls)) continue;
  const [slug, weapon, shield] = RIG[cls];
  await p.eval(`__CAST__.load(${JSON.stringify(slug)}, ${JSON.stringify({ weapon, shield })}).then(() => true)`);
  const lift = await p.eval(`__CAST__.fitGround(${JSON.stringify(S.moves.guard_idle.clip)})`);
  await p.eval(`__CAST__.setLift(${lift})`);
  const reach = WEAPONS[S.weapon].reach;
  const rows = [];
  const seen = new Set();
  for (const slot of [...S.chain, "thrust", "heavy", "kick", "riposte"]) {
    const m = S.moves[slot];
    if (!m || m.alias || m.windup == null) continue;
    const clip = m.missing ? m.standIn : m.clip;
    const key = `${clip}@${m.damageClipT}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const d = m.rangeFixed_m ? 0.92 * m.rangeFixed_m : 0.92 * reach * (m.range || 1.07);
    await p.eval(`(async () => { await __CAST__.play(${JSON.stringify(clip)}, { fade: 0 }); __CAST__.pause(true); __CAST__.rootMotion(false); __CAST__.setTime(${m.damageClipT}); return true; })()`);
    await p.eval(`${MARK}(${d})`);
    const meas = await p.eval(`${MEASURE}(${d}, ${/^(kick|bash)$/.test(slot)})`);
    if (/^(kick|bash)$/.test(slot)) meas.limb = "right toe";
    const files = {};
    for (const view of ["side", "fight"]) {
      await p.eval(`(() => { __CAST__.cam(${JSON.stringify(view)}); __CAST__.render(); return true; })()`);
      await sleep(150);
      const f = path.join(OUT, `${cls}_${slot}_${view}.jpg`);
      await shot(f, view);
      files[view] = path.relative(HERE, f).replace(/\\/g, "/");
    }
    rows.push({ slot, clip, missing: m.missing ? m.clip : null, side: m.side, t: m.damageClipT, opponent_m: +d.toFixed(2), ...meas, files });
    console.log(cls, slot, clip, "@", m.damageClipT, JSON.stringify(meas));
  }
  result[cls] = { body: slug, weapon_prop: weapon, shield, rows };
  fs.writeFileSync(path.join(OUT, "measure.json"), JSON.stringify(result, null, 1));
}
console.log("page exceptions", JSON.stringify(errs), "page errors", JSON.stringify(await p.eval("__CAST__.errors.slice()")));
p.close();
