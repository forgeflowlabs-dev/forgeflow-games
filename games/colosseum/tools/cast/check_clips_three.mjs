// Load every shared clip through the REAL three.js GLTFLoader (node, no GPU) and
// play it on a real body skeleton with a real AnimationMixer.
//
//   node tools/cast/check_clips_three.mjs [slug]        (from games/colosseum; default retiarius)
//
// Checks, per clip:
//   - one animation; one rotation track per bone, ONE position track (mixamorigHips),
//     no scale tracks; track names already sanitised (mixamorigX.quaternion);
//   - duration == manifest seconds; every quaternion unit length after de-normalising;
//   - bound to the body (tools/cast/_work/<slug>_twin.glb, the image-less twin of
//     assets/cast/<slug>/body.glb written by the bodies lane): how many tracks do NOT
//     resolve to a bone (expected: 0 on a 65-bone body, the missing finger chains on
//     a 33/41-bone body), and the lowest toe joint / hips height at the key time.
// Prints one sample bone position so the Blender evaluator (verify_clips.py) can be
// compared against real three.js numbers.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GAME = path.resolve(HERE, "..", "..");
const CLIPS = path.join(GAME, "assets", "cast", "clips");
const slug = process.argv[2] || "retiarius";
const man = JSON.parse(fs.readFileSync(path.join(CLIPS, "manifest.json"), "utf8"));

function parse(file) {
  const buf = fs.readFileSync(file);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return new Promise((res, rej) => new GLTFLoader().parse(ab, "", res, rej));
}

// silence three's per-track "No target node found" warnings but count them
let unresolved = 0;
const warn = console.warn;
console.warn = (...a) => { if (String(a[0]).includes("No target node found")) { unresolved++; return; } warn(...a); };

const twin = path.join(HERE, "_work", `${slug}_twin.glb`);
const body = fs.existsSync(twin) ? await parse(twin) : null;
let skinned = null;
if (body) body.scene.traverse((o) => { if (o.isSkinnedMesh) skinned = o; });
const bones = skinned ? Object.fromEntries(skinned.skeleton.bones.map((b) => [b.name, b])) : {};
const bodyHips = skinned ? bones.mixamorigHips.position.y : 0;
const hipsScale = bodyHips / man.hips_ref_height_m;

let fails = 0;
const rows = [];
const v = new THREE.Vector3();
for (const [name, rec] of Object.entries(man.clips)) {
  const g = await parse(path.join(GAME, rec.file));
  const ok = (c, m) => { if (!c) { fails++; console.log(`  FAIL ${name}: ${m}`); } };
  ok(g.animations.length === 1, `animations=${g.animations.length}`);
  const clip = g.animations[0];
  const rot = clip.tracks.filter((t) => t.name.endsWith(".quaternion"));
  const pos = clip.tracks.filter((t) => t.name.endsWith(".position"));
  const scl = clip.tracks.filter((t) => t.name.endsWith(".scale"));
  ok(rot.length === 65, `rotation tracks ${rot.length}`);
  ok(pos.length === 1 && pos[0].name === "mixamorigHips.position", `position tracks ${pos.map((t) => t.name)}`);
  ok(scl.length === 0, `scale tracks ${scl.length}`);
  ok(Math.abs(clip.duration - rec.seconds) < 1e-3, `duration ${clip.duration} vs ${rec.seconds}`);
  let qerr = 0;
  for (const t of rot) for (let i = 0; i < t.values.length; i += 4) {
    const l = Math.hypot(t.values[i], t.values[i + 1], t.values[i + 2], t.values[i + 3]);
    qerr = Math.max(qerr, Math.abs(1 - l));
  }
  ok(qerr < 2e-4, `quaternion length error ${qerr}`);
  const row = { name, s: +clip.duration.toFixed(2), keys: rot.reduce((n, t) => n + t.times.length, 0), qerr: +qerr.toExponential(1) };
  if (skinned) {
    // the runtime's job: scale the hips track to this body
    const c = clip.clone();
    const hp = c.tracks.find((t) => t.name === "mixamorigHips.position");
    hp.values = hp.values.map((x) => x * hipsScale);
    const mixer = new THREE.AnimationMixer(body.scene);
    const before = unresolved;
    const act = mixer.clipAction(c);
    act.setLoop(rec.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    act.clampWhenFinished = true;
    act.play();
    const t = rec.strike ? rec.strike.strike_t : rec.loop ? clip.duration / 2 : clip.duration;
    mixer.setTime(t);
    body.scene.updateMatrixWorld(true);
    row.unbound = unresolved - before;
    const toe = Math.min(bones.mixamorigLeftToeBase.getWorldPosition(v).y, bones.mixamorigRightToeBase.getWorldPosition(v).y);
    row.t = +t.toFixed(3);
    row.toeY = +toe.toFixed(3);
    row.hipsY = +bones.mixamorigHips.getWorldPosition(v).y.toFixed(3);
    if (name === "ss_attack_r2l") {
      const rh = bones.mixamorigRightHand.getWorldPosition(new THREE.Vector3());
      console.log(`SAMPLE ${slug} ss_attack_r2l t=${t} RightHand world = ${rh.x.toFixed(4)} ${rh.y.toFixed(4)} ${rh.z.toFixed(4)}`);
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(body.scene);
  }
  rows.push(row);
}
console.table(rows);
console.log(`body ${slug}: ${skinned ? skinned.skeleton.bones.length + " bones, hips " + bodyHips.toFixed(4) + " m, hips scale " + hipsScale.toFixed(4) : "no twin"}`);
console.log(fails ? `CHECK_CLIPS_THREE: FAIL (${fails})` : `CHECK_CLIPS_THREE: PASS (${rows.length} clips)`);
process.exit(fails ? 1 : 0);
