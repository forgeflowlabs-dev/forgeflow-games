// Load the cast bodies through the REAL three.js GLTFLoader (node, no GPU) and
// check what the runtime will actually see.
//
// The shipped body.glb is Draco + WebP, which plain node three cannot decode
// (DRACOLoader needs Workers, images need a DOM), so build_bodies.py --twin
// writes an uncompressed, image-less twin of the SAME scene to
// tools/cast/_work/<slug>_twin.glb. Draco decoding of the real file is proven
// separately by qc_bodies.py (Blender's importer uses the same Google Draco
// library as three's decoder) -- see README.
//
// run (from games/colosseum):  node tools/cast/check_three.mjs [slug ...]

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SLUGS = ["murmillo", "secutor", "thraex", "hoplomachus", "provocator", "retiarius",
  "dimachaerus", "crupellarius", "eques", "scissor", "minotaur"];
const want = process.argv.slice(2).length ? process.argv.slice(2) : SLUGS;

function parse(file) {
  const buf = fs.readFileSync(file);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return new Promise((res, rej) => new GLTFLoader().parse(ab, "", res, rej));
}

let fails = 0;
const rows = [];
for (const slug of want) {
  const f = path.join(HERE, "_work", `${slug}_twin.glb`);
  if (!fs.existsSync(f)) { console.log(`${slug}: no twin (run build_bodies.py --twin)`); fails++; continue; }
  const g = await parse(f);
  const skinned = [];
  let meshes = 0;
  g.scene.traverse((o) => { if (o.isMesh) meshes++; if (o.isSkinnedMesh) skinned.push(o); });
  const sm = skinned[0];
  const bones = sm.skeleton.bones;
  const root = bones.find((b) => !b.parent || !b.parent.isBone);
  g.scene.updateMatrixWorld(true);

  // Skinned rest-pose vertices == raw vertices (bind matrices consistent)?
  const pos = sm.geometry.attributes.position;
  const v = new THREE.Vector3(), raw = new THREE.Vector3();
  let maxErr = 0;
  const box = new THREE.Box3();
  // Facing: toes reach much further in front of the ankle than the heel
  // behind it, so the sole's extent relative to the ankle gives the forward axis.
  let toeZ = -Infinity, heelZ = Infinity;
  const ankle = bones.find((b) => b.name === "mixamorigLeftFoot").getWorldPosition(new THREE.Vector3());
  for (let i = 0; i < pos.count; i++) {
    sm.getVertexPosition(i, v);           // applies skinning in the current (rest) pose
    raw.fromBufferAttribute(pos, i).applyMatrix4(sm.matrixWorld);
    v.applyMatrix4(sm.matrixWorld);
    maxErr = Math.max(maxErr, v.distanceTo(raw));
    box.expandByPoint(v);
    if (v.y < 0.06 && Math.abs(v.x - ankle.x) < 0.1) { toeZ = Math.max(toeZ, v.z - ankle.z); heelZ = Math.min(heelZ, v.z - ankle.z); }
  }
  const size = box.getSize(new THREE.Vector3());
  const hips = bones.find((b) => b.name === "mixamorigHips").getWorldPosition(new THREE.Vector3());
  const ok = (c, m) => { if (!c) { fails++; console.log(`  FAIL ${slug}: ${m}`); } };
  ok(meshes === 1 && skinned.length === 1, `one skinned mesh (meshes=${meshes})`);
  ok(root && root.name === "mixamorigHips", `root bone mixamorigHips (got ${root && root.name})`);
  ok(bones.every((b) => b.name.startsWith("mixamorig") && !b.name.includes(":")), "bone names sanitised to mixamorigX");
  ok(maxErr < 1e-3, `bind pose reproduces the mesh (max ${maxErr.toExponential(2)} m)`);
  ok(Math.abs(box.min.y) < 0.01, `soles on y=0 (min y ${box.min.y.toFixed(4)})`);
  // Skeleton says forward too: the toe joint sits in front of the ankle.
  const toeJ = bones.find((b) => b.name === "mixamorigLeftToe_End").getWorldPosition(new THREE.Vector3());
  ok(toeJ.z - ankle.z > 0.05, `faces +Z (toe joint ${(toeJ.z - ankle.z).toFixed(3)} m ahead of ankle; ` +
    `sole reaches +${toeZ.toFixed(3)} / ${heelZ.toFixed(3)} m)`);
  rows.push({ slug, bones: bones.length, height: +size.y.toFixed(3), hipsY: +hips.y.toFixed(3),
    hipsXZ: [+hips.x.toFixed(3), +hips.z.toFixed(3)], toe: +toeZ.toFixed(3), heel: +heelZ.toFixed(3), bindErr: +maxErr.toExponential(1),
    sample: bones.slice(0, 2).map((b) => b.name).join(",") });
}
console.table(rows);
console.log(fails ? `CHECK_THREE: FAIL (${fails})` : "CHECK_THREE: PASS");
process.exit(fails ? 1 : 0);
