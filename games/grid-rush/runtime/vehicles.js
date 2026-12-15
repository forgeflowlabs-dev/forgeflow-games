import * as THREE from 'three';
import { shadowTexture } from './materials.js';

/**
 * Procedural original hover chassis — distinct silhouettes, nose = +Z (travel dir).
 * Not Neon Veil starfighters, not Mario karts. 100% generated here (no model
 * files), so there is nothing to license.
 *
 * 2026-12 upgrade: bevelled extruded hulls (smooth panel edges instead of raw
 * boxes), clear-coat team paint that picks up the environment reflections, a
 * continuous neon outline tube, tinted glass canopy, four glowing hover pads,
 * rear nozzles with additive flame cones that stretch with throttle/boost, and
 * a soft contact shadow on the road so the kart sits in the world.
 *
 * Each of the six shapes reads from its own outline:
 *   sled  — long flat deck, twin side rails, prism nose
 *   bike  — narrow spine, big outboard nacelles, forward prong
 *   razor — ultra-thin swept delta blade, needle nose
 *   tank  — heavy armoured hull, twin tread pods, segmented drill
 *   wedge — angular courier arrow, side cargo pods
 *   disc  — saucer hull, dome cockpit, neon spin rings
 */
export function buildVehicleMesh(def) {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const base = new THREE.Color(def.color);
  const paintCol = base.clone().multiplyScalar(0.62).lerp(new THREE.Color(0x0c0a16), 0.28);
  const paint = new THREE.MeshPhysicalMaterial({
    color: paintCol,
    metalness: 0.55,
    roughness: 0.3,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    emissive: def.color,
    emissiveIntensity: 0.06,
  });
  const dark = new THREE.MeshStandardMaterial({ color: 0x0d0b14, metalness: 0.85, roughness: 0.35 });
  const accentPaint = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(def.accent).multiplyScalar(0.7),
    metalness: 0.5,
    roughness: 0.3,
    clearcoat: 0.8,
    emissive: def.accent,
    emissiveIntensity: 0.12,
  });
  const neon = new THREE.MeshBasicMaterial({ color: base.clone().multiplyScalar(1.25), toneMapped: false });
  const accent = new THREE.MeshBasicMaterial({ color: new THREE.Color(def.accent).multiplyScalar(1.15), toneMapped: false });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x0b1a2e,
    metalness: 0.1,
    roughness: 0.04,
    clearcoat: 1,
    transparent: true,
    opacity: 0.82,
    emissive: def.color,
    emissiveIntensity: 0.05,
    envMapIntensity: 1.6,
  });

  let nozzleZ = -1.75;
  let nozzleX = [-0.55, 0.55];
  let padX = 0.85;
  let padZ = 1.1;

  switch (def.shape) {
    case 'bike': {
      body.add(capsule(0.3, 3.0, paint, 0, 0.42, 0.1));
      body.add(capsule(0.12, 2.4, neon, 0, 0.66, 0.0));
      body.add(dome(0.34, 0.22, 0.75, glass, 0, 0.62, 0.35));
      body.add(cone(0.16, 1.2, 8, accentPaint, 0, 0.42, 2.15));
      for (const x of [-0.92, 0.92]) {
        body.add(box(0.75, 0.07, 0.5, dark, x * 0.5, 0.36, -0.2));
        body.add(capsule(0.28, 1.6, paint, x, 0.32, -0.25));
        body.add(ring(0.29, 0.04, neon, x, 0.32, 0.62, true));
        body.add(box(0.05, 0.36, 1.1, neon, x, 0.62, -0.35));
      }
      nozzleX = [-0.92, 0.92];
      nozzleZ = -1.25;
      padX = 0.92;
      padZ = 0.5;
      break;
    }
    case 'razor': {
      const out = [
        [0, 2.35], [0.34, 1.2], [1.95, -1.15], [1.75, -1.5], [0.42, -1.1], [0, -1.4],
        [-0.42, -1.1], [-1.75, -1.5], [-1.95, -1.15], [-0.34, 1.2],
      ];
      body.add(hull(out, 0.16, 0.06, paint, 0.32));
      body.add(neonOutline(out, 0.4, neon, 0.035));
      body.add(dome(0.36, 0.2, 0.8, glass, 0, 0.48, 0.15));
      body.add(hull([[0, 1.7], [0.3, 0.6], [0.3, -0.9], [-0.3, -0.9], [-0.3, 0.6]], 0.12, 0.04, accentPaint, 0.44));
      for (const x of [-1.78, 1.78]) body.add(box(0.05, 0.32, 0.7, neon, x, 0.5, -1.15));
      nozzleX = [-0.3, 0.3];
      nozzleZ = -1.2;
      padX = 1.2;
      padZ = 0.4;
      break;
    }
    case 'tank': {
      const out = [[-1.15, -1.55], [1.15, -1.55], [1.25, 0.95], [0.85, 1.55], [-0.85, 1.55], [-1.25, 0.95]];
      body.add(hull(out, 0.62, 0.14, paint, 0.2));
      body.add(neonOutline(out, 0.5, neon, 0.04));
      body.add(dome(0.6, 0.32, 0.6, glass, 0, 0.95, -0.15));
      for (const x of [-1.32, 1.32]) {
        body.add(hull([[-0.28, -1.45], [0.28, -1.45], [0.28, 1.35], [-0.28, 1.35]].map(([a, b]) => [a + x, b]), 0.5, 0.1, dark, 0.12));
        body.add(box(0.5, 0.06, 2.6, accent, x, 0.75, -0.05));
      }
      body.add(cone(0.5, 0.9, 10, paint, 0, 0.5, 1.95));
      body.add(cone(0.32, 0.85, 10, accentPaint, 0, 0.5, 2.55));
      body.add(ring(0.52, 0.06, accent, 0, 0.5, 1.5, true));
      nozzleX = [-0.6, 0.6];
      padX = 1.32;
      break;
    }
    case 'wedge': {
      const out = [[0, 2.3], [1.3, -0.85], [1.0, -1.6], [-1.0, -1.6], [-1.3, -0.85]];
      body.add(hull(out, 0.36, 0.1, paint, 0.2));
      body.add(neonOutline(out, 0.42, neon, 0.035));
      const top = [[0, 1.2], [0.7, -0.6], [0.55, -1.3], [-0.55, -1.3], [-0.7, -0.6]];
      body.add(hull(top, 0.2, 0.06, accentPaint, 0.56));
      body.add(dome(0.38, 0.22, 0.6, glass, 0, 0.78, -0.2));
      for (const x of [-1.05, 1.05]) {
        body.add(capsule(0.22, 1.2, dark, x, 0.36, -0.8));
        body.add(box(0.06, 0.05, 1.1, neon, x, 0.6, -0.8));
      }
      padX = 0.95;
      break;
    }
    case 'disc': {
      const prof = [[0.001, 0.12], [1.35, 0.2], [1.6, 0.32], [1.52, 0.44], [1.0, 0.6], [0.4, 0.68], [0.001, 0.7]].map(
        ([r, y]) => new THREE.Vector2(r, y)
      );
      const lathe = new THREE.Mesh(new THREE.LatheGeometry(prof, 48), paint);
      body.add(lathe);
      body.add(dome(0.6, 0.38, 0.6, glass, 0, 0.66, 0));
      body.add(ring(1.62, 0.06, neon, 0, 0.33, 0));
      body.add(ring(1.12, 0.035, accent, 0, 0.6, 0));
      body.add(ring(1.3, 0.05, neon, 0, 0.14, 0));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const v = box(0.08, 0.06, 0.6, dark, Math.sin(a) * 1.05, 0.52, Math.cos(a) * 1.05);
        v.rotation.y = a;
        body.add(v);
      }
      body.add(box(0.12, 0.42, 0.9, accentPaint, 0, 0.7, 1.05)); // direction fin (nose)
      nozzleZ = -1.4;
      padX = 1.05;
      padZ = 0.9;
      break;
    }
    case 'sled':
    default: {
      const out = [
        [-0.95, -1.7], [0.95, -1.7], [1.05, -0.6], [1.0, 0.9], [0.55, 1.7], [0, 2.25],
        [-0.55, 1.7], [-1.0, 0.9], [-1.05, -0.6],
      ];
      body.add(hull(out, 0.36, 0.12, paint, 0.16));
      body.add(neonOutline(out, 0.36, neon, 0.035));
      for (const x of [-1.08, 1.08]) {
        body.add(capsule(0.13, 3.0, dark, x, 0.36, -0.1));
        body.add(capsule(0.05, 2.7, neon, x, 0.5, -0.1));
      }
      body.add(hull([[0, 1.6], [0.3, 0.6], [0.3, -1.2], [-0.3, -1.2], [-0.3, 0.6]], 0.1, 0.04, accentPaint, 0.62));
      body.add(dome(0.5, 0.28, 0.85, glass, 0, 0.62, 0.35));
      const wing = box(2.2, 0.06, 0.45, dark, 0, 0.92, -1.45);
      body.add(wing);
      body.add(box(2.2, 0.03, 0.06, neon, 0, 0.96, -1.66));
      for (const x of [-0.85, 0.85]) body.add(box(0.06, 0.4, 0.3, dark, x, 0.72, -1.45));
      break;
    }
  }

  // Rear nozzles + additive flame cones (length/brightness driven by setBoostVisual)
  const thrusterMats = [];
  const flames = [];
  for (const x of nozzleX) {
    const noz = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 0.42, 14, 1, true), dark);
    noz.rotation.x = Math.PI / 2;
    noz.position.set(x, 0.36, nozzleZ);
    body.add(noz);
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xffaa44, toneMapped: false });
    thrusterMats.push(coreMat);
    const core = new THREE.Mesh(new THREE.CircleGeometry(0.18, 16), coreMat);
    core.position.set(x, 0.36, nozzleZ - 0.12);
    core.rotation.y = Math.PI;
    body.add(core);
    const fMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(def.color).lerp(new THREE.Color(0xffffff), 0.12),
      vertexColors: true,
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const flame = new THREE.Mesh(flameGeometry(), fMat);
    flame.rotation.x = -Math.PI / 2; // tip points backwards (-Z)
    flame.position.set(x, 0.36, nozzleZ - 0.15);
    body.add(flame);
    flames.push(flame);
  }

  // Hover pads (glowing discs under the corners)
  const padMat = new THREE.MeshBasicMaterial({ color: base.clone().multiplyScalar(1.1), toneMapped: false });
  for (const x of [-padX, padX]) {
    for (const z of [-padZ, padZ]) {
      const p = new THREE.Mesh(new THREE.CircleGeometry(0.22, 16), padMat);
      p.rotation.x = Math.PI / 2;
      p.position.set(x, 0.08, z);
      body.add(p);
    }
  }

  // Soft underglow (userData.glow — also used for phase/veil tint by the game)
  const glow = new THREE.Mesh(
    new THREE.SphereGeometry(1.15, 16, 8),
    new THREE.MeshBasicMaterial({
      color: def.color,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      toneMapped: false,
      blending: THREE.AdditiveBlending,
    })
  );
  glow.position.y = -0.1;
  glow.scale.set(1.45, 0.25, 1.75);
  group.add(glow);

  // Contact shadow on the road (positioned each frame by the game via setGroundOffset)
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 4.8),
    new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, opacity: 0.8 })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -1.08;
  shadow.renderOrder = 1;
  group.add(shadow);

  group.userData.thrusterMats = thrusterMats;
  group.userData.flames = flames;
  group.userData.body = body;
  group.userData.glow = glow;
  group.userData.shadow = shadow;
  group.userData.def = def;
  return group;
}

/** Keep the contact shadow on the road when the kart hops. */
export function setGroundOffset(mesh, hopY) {
  const sh = mesh.userData.shadow;
  if (!sh) return;
  sh.position.y = -1.08 - hopY;
  const k = 1 / (1 + hopY * 0.35);
  sh.scale.set(k, k, 1);
  sh.material.opacity = 0.8 * k;
}

// ── geometry helpers ──────────────────────────────────────────────────────
/** Bevelled hull extruded upward from a top-view outline [[x, z], ...] (z = forward). */
function hull(outline, height, bevel, mat, y) {
  const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.01, height - bevel * 2),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.8,
    bevelSegments: 3,
    curveSegments: 4,
  });
  geo.rotateX(-Math.PI / 2); // shape y → world -z (so -(-z) = +z), extrude → +y
  geo.translate(0, y + bevel, 0);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, mat);
}

/** Continuous neon tube following an outline at height y. */
function neonOutline(outline, y, mat, r) {
  const pts = outline.map(([x, z]) => new THREE.Vector3(x * 1.02, y, z * 1.02));
  const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.05);
  return new THREE.Mesh(new THREE.TubeGeometry(curve, outline.length * 10, r, 5, true), mat);
}

function box(w, h, d, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}

/** Capsule lying along Z. */
function capsule(r, len, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.01, len - r * 2), 6, 14), mat);
  m.rotation.x = Math.PI / 2;
  m.position.set(x, y, z);
  return m;
}

/** Cone pointing forward (+Z). */
function cone(r, h, seg, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), mat);
  m.rotation.x = Math.PI / 2;
  m.position.set(x, y, z);
  return m;
}

/** Half-ellipsoid canopy. */
function dome(sx, sy, sz, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  return m;
}

/** Torus ring; facingZ = ring faces forward (intake), else lies flat. */
function ring(R, tube, mat, x, y, z, facingZ = false) {
  const m = new THREE.Mesh(new THREE.TorusGeometry(R, tube, 8, 40), mat);
  if (!facingZ) m.rotation.x = Math.PI / 2;
  m.position.set(x, y, z);
  return m;
}

let _flameGeo = null;
/** Open cone, base at the nozzle, tip along +Y; vertex colour fades to black at the tip
 *  (additive blending → a soft plume instead of a solid spike). Shared by all karts. */
function flameGeometry() {
  if (_flameGeo) return _flameGeo;
  const g = new THREE.ConeGeometry(0.19, 1, 14, 6, true);
  g.translate(0, 0.5, 0);
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i); // 0 base … 1 tip
    const k = Math.pow(1 - t, 1.6);
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  _flameGeo = g;
  return g;
}

/** amount 0..1: thruster core brightness + flame length/opacity. */
export function setBoostVisual(mesh, amount) {
  const a = Math.max(0, Math.min(1.4, amount));
  for (const m of mesh.userData.thrusterMats || []) m.color.setHSL(0.08, 1, 0.35 + Math.min(1, a) * 0.45);
  for (const f of mesh.userData.flames || []) {
    const len = 0.25 + a * 1.9 + (a > 0.95 ? Math.random() * 0.35 : 0);
    f.scale.set(0.8 + a * 0.35, len, 0.8 + a * 0.35);
    f.material.opacity = 0.12 + Math.min(1, a) * 0.42;
  }
  if (mesh.userData.glow) mesh.userData.glow.material.opacity = 0.1 + Math.min(1, a) * 0.16;
}
