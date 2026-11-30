// winding vs normal check for named meshes
import * as THREE from "three";
const { Colosseum } = await import("../runtime/view/colosseum.js");
const col = new Colosseum({ scene: new THREE.Scene(), quality: "high", seed: 20260724 });
col.build();
const names = process.argv.slice(2);
col.group.traverse((o) => {
  if (!o.isMesh || (names.length && !names.includes(o.name))) return;
  const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
  const p = g.attributes.position, n = g.attributes.normal;
  let good = 0, bad = 0;
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), N = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    A.fromBufferAttribute(p, i); B.fromBufferAttribute(p, i + 1); C.fromBufferAttribute(p, i + 2);
    N.fromBufferAttribute(n, i);
    const c = B.clone().sub(A).cross(C.clone().sub(A));
    if (c.lengthSq() < 1e-12) continue;
    (c.dot(N) > 0 ? good++ : bad++);
  }
  console.log(o.name.padEnd(24), "front-facing-with-normal", good, "inverted", bad);
});
