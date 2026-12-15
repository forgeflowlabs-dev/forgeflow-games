// tools/cast/viewer.js — test bench for the new cast (assets/cast). NOT the game.
//
// Loads assets/cast/<slug>/body.glb and any clip from assets/cast/clips/manifest.json with the
// game's own vendored three.js r172 and the same GLTFLoader + DRACOLoader setup as
// runtime/view/actors.js. Implements the runtime contract the clips lane documented
// (tools/cast/README.md "Clips"):
//   - bind clip tracks by bone name, dropping tracks whose bone the body lacks;
//   - scale the mixamorigHips.position track by body hips_height_m / hips_ref_height_m;
//   - move the fighter by manifest root_motion.xz_m (and root_yaw.rad) * that scale.
// Attachments: a sword in the right fist and a shield on the left forearm, placed by a rest-pose
// (T-pose) frame that is converted into the bone's own frame (no hand-tuned Euler angles).
//
// window.__CAST__ (scriptable): ready (Promise), load(slug), play(clip,{fade,loop}), setTime(s),
// pause(bool), cam(preset), equip({weapon,shield}), info(), measure(clip,{hz}), errors[].
// Lane "helmets": ?helmet=<name>[&helmetProof=1], helmet(name,{proof}), helmetProbe(), helmetInfo(),
// show_helmet(bool), cam presets helmFront / helm34.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";

const ROOT = "../../";                       // tools/cast -> games/colosseum
const P = new URLSearchParams(location.search);
const errors = [];
window.addEventListener("error", (e) => errors.push(String(e.message || e)));
window.addEventListener("unhandledrejection", (e) => errors.push("unhandled: " + (e.reason && e.reason.message || e.reason)));

// ---------------------------------------------------------------- loaders (as actors.js)
const loader = new GLTFLoader();
const draco = new DRACOLoader();
draco.setDecoderPath(ROOT + "assets/vendor/three/examples/jsm/libs/draco/");
draco.setDecoderConfig({ type: "js" });
loader.setDRACOLoader(draco);
const CACHE = new Map();
function loadGLB(url) {
  if (!CACHE.has(url)) CACHE.set(url, new Promise((res, rej) => loader.load(url, res, undefined, rej)));
  return CACHE.get(url);
}
const getJSON = async (u) => { const r = await fetch(u, { cache: "no-store" }); if (!r.ok) throw new Error(u + " " + r.status); return r.json(); };

// ---------------------------------------------------------------- scene
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
document.body.appendChild(renderer.domElement);
if (P.get("clean") === "1") document.body.classList.add("clean");

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xbfd3e0);
scene.fog = new THREE.Fog(0xbfd3e0, 30, 90);
const camera = new THREE.PerspectiveCamera(52, innerWidth / innerHeight, 0.05, 200);   // game fov 52

scene.add(new THREE.HemisphereLight(0xdfe8f2, 0x9a7f55, 1.1));
const sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
sun.position.set(4, 8, 5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 0.5, far: 30 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);

const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80),
  new THREE.MeshStandardMaterial({ color: 0xd2b98a, roughness: 0.95, metalness: 0 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
// 1 m grid ticks so scale reads in screenshots
const grid = new THREE.GridHelper(20, 20, 0x8a7350, 0xb59c70);
grid.position.y = 0.001; grid.material.transparent = true; grid.material.opacity = 0.35;
scene.add(grid);

// Lane "helmets" (opt-in, ?env=1): a stand-in for the game's arena environment probe (sky.js
// bakeEnvironment: sky + stone tiers + sand, scene.environmentIntensity 0.75). Without one every
// metal renders black, which is not what the game shows. Off by default so other lanes' shots
// keep their lighting.
if (P.get("env") === "1") {
  const envScene = new THREE.Scene();
  const g = new THREE.SphereGeometry(50, 48, 24);
  const col = [], pa = g.attributes.position, c = new THREE.Color();
  const sky = new THREE.Color(0x8fb4d6), haze = new THREE.Color(0xd9d4c4), stone = new THREE.Color(0x9a8468), sand = new THREE.Color(0xc9a978);
  for (let i = 0; i < pa.count; i++) {
    const y = pa.getY(i) / 50;                       // -1 .. 1
    if (y > 0.35) c.copy(haze).lerp(sky, Math.min(1, (y - 0.35) / 0.5));
    else if (y > 0.0) c.copy(stone).lerp(haze, y / 0.35);           // amphitheatre tiers around the horizon
    else c.copy(sand).multiplyScalar(0.9);
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  envScene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(envScene, 0.02).texture;
  scene.environmentIntensity = 0.75;
}

const fighter = new THREE.Group();          // carries root motion / heading
fighter.name = "fighter";
scene.add(fighter);

// ---------------------------------------------------------------- state
const S = {
  manifest: null, bodies: null, slug: null, body: null, mesh: null, bones: new Map(),
  hipsH: 1, hipsScale: 1, mixer: null, action: null, clipName: null, rec: null,
  paused: P.get("pause") === "1", timeScale: +(P.get("ts") || 1), rootMotion: P.get("rm") !== "0",
  cycles: 0, lastT: 0, camPreset: P.get("cam") || "fight", gear: { weapon: null, shield: null },
  restWorld: new Map(), clips: new Map(), lift: 0, fit: P.get("fit") === "1",
};

// ---------------------------------------------------------------- clips
async function getClip(name) {
  const rec = S.manifest.clips[name];
  if (!rec) throw new Error("no clip " + name);
  const g = await loadGLB(ROOT + rec.file);
  return { rec, clip: g.animations[0] };
}

/** Body-specific copy: drop tracks for absent bones, scale the hips translation. */
function bindClip(src) {
  const tracks = [];
  let dropped = 0;
  for (const tr of src.tracks) {
    const node = tr.name.split(".")[0];
    if (!S.bones.has(node)) { dropped++; continue; }
    const t = tr.clone();
    if (node === "mixamorigHips" && tr.name.endsWith(".position")) {
      for (let i = 0; i < t.values.length; i++) t.values[i] *= S.hipsScale;
    }
    tracks.push(t);
  }
  const c = new THREE.AnimationClip(src.name, src.duration, tracks);
  c.userData = { dropped };
  return c;
}

function rootAt(rec, t, loops = 0) {
  // manifest root motion at clip time t, in the fighter frame at t=0, metres for this body
  const out = { x: 0, z: 0, yaw: 0 };
  const rm = rec.root_motion;
  if (rm && rm.applied && rm.xz_m) {
    const k = clampN(t * rm.hz, 0, rm.xz_m.length - 1), i = Math.floor(k), f = k - i, j = Math.min(i + 1, rm.xz_m.length - 1);
    out.x = (rm.xz_m[i][0] * (1 - f) + rm.xz_m[j][0] * f + loops * rm.total_m[0]) * S.hipsScale;
    out.z = (rm.xz_m[i][1] * (1 - f) + rm.xz_m[j][1] * f + loops * rm.total_m[1]) * S.hipsScale;
  }
  const ry = rec.root_yaw;
  if (ry && ry.applied && ry.rad) {
    const k = clampN(t * ry.hz, 0, ry.rad.length - 1), i = Math.floor(k), f = k - i, j = Math.min(i + 1, ry.rad.length - 1);
    out.yaw = ry.rad[i] * (1 - f) + ry.rad[j] * f + loops * ry.total_rad;
  }
  return out;
}
const clampN = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------------------------------------------------------------- body
async function load(slug) {
  const info = S.bodies.bodies[slug];
  if (!info) throw new Error("no body " + slug);
  const g = await loadGLB(ROOT + info.file);
  helmetDetach();                       // lane "helmets": restore the previous body's index buffer
  if (S.body) fighter.remove(S.body);
  if (S.mixer) S.mixer.stopAllAction();
  S.slug = slug; S.body = g.scene; S.mesh = null; S.bones.clear(); S.restWorld.clear(); S.clips.clear();
  S.body.traverse((o) => {
    if (o.isBone) S.bones.set(o.name, o);
    if (o.isSkinnedMesh) {
      S.mesh = o; o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
    }
  });
  fighter.add(S.body);
  fighter.position.set(0, 0, 0); fighter.rotation.set(0, 0, 0);
  S.hipsH = info.hips_height_m;
  S.hipsScale = info.hips_height_m / S.manifest.hips_ref_height_m;
  // rest (bind) world matrices of every bone from the skin: world = inverse(boneInverse)
  // (bindMatrix is identity and the body sits at the origin; asserted in info()).
  const sk = S.mesh.skeleton;
  sk.bones.forEach((b, i) => S.restWorld.set(b.name, new THREE.Matrix4().copy(sk.boneInverses[i]).invert()));
  // fresh mixer on the body root; reset bones to rest first so a previous clip leaves nothing
  sk.pose();
  S.mixer = new THREE.AnimationMixer(S.body);
  S.action = null; S.clipName = null; S.cycles = 0;
  S.footVerts = null; S.lift = 0;
  S.attach = {}; S.tip = null;          // gear is mounted by equip() (awaited by the caller)
  setStatus();
  return info;
}

async function play(name, { fade = 0.25, loop = null, time = null } = {}) {
  const { rec, clip } = await getClip(name);
  let c = S.clips.get(name);
  if (!c) { c = bindClip(clip); S.clips.set(name, c); }
  const a = S.mixer.clipAction(c);
  const doLoop = loop === null ? rec.loop : loop;
  a.reset();
  a.setLoop(doLoop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
  a.clampWhenFinished = true;
  a.timeScale = S.timeScale;
  if (time !== null) a.time = time;
  if (fade <= 0) S.mixer.stopAllAction();
  a.play();
  if (S.action && S.action !== a && fade > 0) S.action.crossFadeTo(a, fade, false);
  else if (S.action && S.action !== a) S.action.stop();
  S.action = a; S.clipName = name; S.rec = rec; S.cycles = 0; S.lastT = a.time;
  setStatus();
  return { name, seconds: rec.seconds, loop: doLoop, dropped: c.userData.dropped, tracks: c.tracks.length };
}

function setTime(s) {
  if (!S.action) return;
  S.mixer.stopAllAction();
  S.action.reset(); S.action.play(); S.action.setEffectiveWeight(1);
  S.action.time = clampN(s, 0, S.rec.seconds);
  S.cycles = 0; S.lastT = S.action.time;
  S.mixer.update(0);
  applyRoot();
  helmetSettle();                       // lane "helmets" (no-op without a helmet)
}

function applyRoot() {
  if (!S.action || !S.rootMotion) { fighter.position.set(0, S.lift, 0); fighter.rotation.y = 0; return; }
  const t = S.action.time;
  if (S.rec.loop && t < S.lastT - 1e-4) S.cycles++;
  S.lastT = t;
  const r = rootAt(S.rec, t, S.rec.loop ? S.cycles : 0);
  // fighter faces +Z at yaw 0; x>0 = his left = +X
  fighter.position.set(r.x, S.lift, r.z);
  fighter.rotation.y = r.yaw;
}

// ---------------------------------------------------------------- attachments
const WEAPONS = {
  gladius: { prop: "assets/props/gladius_ornate.glb", length: 0.82 },
  spatha: { prop: "assets/props/spatha_ornate.glb", length: 0.98 },
  trident: { stand: "trident" },
  none: null,
};
const SHIELDS = { scutum: { w: 0.66, h: 1.02, curve: 0.5 }, parmula: { r: 0.3 }, none: null };
const _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();

function restPos(name) { const m = S.restWorld.get(name); return m ? new THREE.Vector3().setFromMatrixPosition(m) : null; }

async function propTemplate(url) {
  const g = await loadGLB(ROOT + url);
  const root = new THREE.Group();
  g.scene.updateMatrixWorld(true);
  g.scene.traverse((o) => {
    if (!o.isMesh) return;
    const geo = o.geometry.clone(); geo.applyMatrix4(o.matrixWorld);
    const m = new THREE.Mesh(geo, o.material); m.castShadow = true; root.add(m);
  });
  const box = new THREE.Box3().setFromObject(root);
  const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
  root.children.forEach((m) => m.geometry.translate(-cx, 0, -cz));
  box.min.x -= cx; box.max.x -= cx; box.min.z -= cz; box.max.z -= cz;
  return { root, box };
}

function guardHeight(t, s) {
  // widest x/z extent per 1 cm slice along +Y, lower 45 % of the prop, in fitted metres
  const sl = new Map(), v = new THREE.Vector3();
  const H = (t.box.max.y - t.box.min.y);
  t.root.traverse((o) => {
    if (!o.isMesh) return;
    const pa = o.geometry.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      v.fromBufferAttribute(pa, i);
      const y = (v.y - t.box.min.y);
      if (y > 0.45 * H) continue;
      const k = Math.round(y * s * 100);
      const e = sl.get(k) || { x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 };
      e.x0 = Math.min(e.x0, v.x); e.x1 = Math.max(e.x1, v.x); e.z0 = Math.min(e.z0, v.z); e.z1 = Math.max(e.z1, v.z);
      sl.set(k, e);
    }
  });
  let best = 0, bk = 0;
  for (const [k, e] of sl) { const w = Math.max(e.x1 - e.x0, e.z1 - e.z0); if (w > best) { best = w; bk = k; } }
  return bk / 100;
}

/** Weapon object: grip at origin, blade +Y, cutting edge along local +X (prop rotated if needed). */
async function makeWeapon(id) {
  const def = WEAPONS[id];
  if (!def) return null;
  const g = new THREE.Group(); g.name = "weapon_" + id;
  let tipY;
  if (def.prop) {
    const t = await propTemplate(def.prop);
    const h = t.box.max.y - t.box.min.y, s = def.length / h;
    const m = t.root.clone(true);
    m.scale.setScalar(s);
    m.position.y = -0.06 * def.length - t.box.min.y * s;     // the game's grip convention (props.js)
    // The game's convention puts the GRIP ORIGIN 0.06 L above the pommel — on the ornate props that
    // is the pommel/bottom of the grip, so the fist holds the sword by its end. The bench finds the
    // cross-guard (widest slice in the lower 45 %) and puts the fist centre 0.06 m below it instead.
    const guardY = guardHeight(t, s);                          // prop-local metres above its bottom
    const fistY = guardY - 0.06;
    const shift = (P.get("gameGrip") === "1") ? 0 : (fistY - 0.06 * def.length);
    m.position.y -= shift;
    g.userData.grip = { guard_above_bottom_m: +guardY.toFixed(3), fist_above_bottom_m: +fistY.toFixed(3), shift_from_game_convention_m: +shift.toFixed(3) };
    // blade width axis -> local X (so the edge can be aimed); measured from the bbox
    const wx = t.box.max.x - t.box.min.x, wz = t.box.max.z - t.box.min.z;
    if (wz > wx) m.rotation.y = Math.PI / 2;
    g.add(m);
    tipY = m.position.y + t.box.max.y * s;
    g.userData.propWidth = { x: +wx.toFixed(3), z: +wz.toFixed(3), scale: +s.toFixed(4) };
  } else {
    const mat = new THREE.MeshStandardMaterial({ color: 0xb9bcc2, metalness: 0.6, roughness: 0.4 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x5a3f27, roughness: 0.8 });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.75, 8), wood);
    shaft.position.y = 0.875 - 0.55; g.add(shaft);
    for (const dx of [-0.06, 0, 0.06]) {
      const p = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.22, 6), mat);
      p.position.set(dx, 1.2 + 0.11, 0); g.add(p);
    }
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.02, 0.02), mat); bar.position.y = 1.2; g.add(bar);
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    tipY = 1.42;
  }
  const tip = new THREE.Object3D(); tip.name = "tip"; tip.position.y = tipY; g.add(tip);
  return g;
}

function makeShield(id) {
  const d = SHIELDS[id];
  if (!d) return null;
  const red = new THREE.MeshStandardMaterial({ color: 0x8e2f22, roughness: 0.7, side: THREE.DoubleSide });
  const brass = new THREE.MeshStandardMaterial({ color: 0xb08d46, metalness: 0.7, roughness: 0.35 });
  const g = new THREE.Group(); g.name = "shield_" + id;
  // shield frame: face normal = local +Z (outward), long axis = local +Y
  if (d.r) {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(d.r, d.r, 0.025, 28), red);
    disc.rotation.x = Math.PI / 2; g.add(disc);
    const boss = new THREE.Mesh(new THREE.SphereGeometry(0.07, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), brass);
    boss.rotation.x = Math.PI / 2; boss.position.z = 0.012; g.add(boss);
  } else {
    const R = d.w / d.curve;                 // curved board: arc of radius R spanning width w
    const geo = new THREE.CylinderGeometry(R, R, d.h, 18, 1, true, -d.curve / 2, d.curve);
    geo.translate(0, 0, -R);                 // bulge toward +Z
    const board = new THREE.Mesh(geo, red); g.add(board);
    const boss = new THREE.Mesh(new THREE.SphereGeometry(0.08, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), brass);
    boss.rotation.x = Math.PI / 2; boss.position.z = 0.0; g.add(boss);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

/**
 * Attach rule, solved in the bind (T) pose — Mixamo T-pose: arms along +-X, palms DOWN,
 * thumbs FORWARD (+Z). Desired world frame at rest -> bone-local = inv(boneRestWorld) * desired.
 *  sword : grip = RightHand + 0.075 m along the hand (toward the fingers) + 0.028 m palm-side;
 *          blade axis = knuckle line Pinky1 -> Index1 (+Z fallback on rigs without a pinky);
 *          edge (local +X) = toward the fingertips.
 *  shield: centre = 55 % down LeftForeArm -> LeftHand, pushed 0.075 m out of the back of the
 *          forearm; face normal = back of the forearm (+Y at rest), long axis = thumb side (+Z).
 */
function attachRule(kind) {
  if (kind === "sword") {
    const H = restPos("mixamorigRightHand");
    const tipRef = restPos("mixamorigRightHandMiddle1") || restPos("mixamorigRightHandIndex1");
    const along = tipRef ? tipRef.clone().sub(H).normalize() : new THREE.Vector3(-1, 0, 0);
    const i1 = restPos("mixamorigRightHandIndex1"), p1 = restPos("mixamorigRightHandPinky1");
    let blade = (i1 && p1) ? i1.clone().sub(p1) : new THREE.Vector3(0, 0, 1);
    blade.addScaledVector(along, -blade.dot(along)).normalize();
    const palm = new THREE.Vector3().crossVectors(along, blade).normalize();      // right hand: along(-X) x blade(+Z) = -Y? check sign below
    if (palm.y > 0) palm.negate();                                                    // palm side is DOWN in the T-pose
    const pos = H.clone().addScaledVector(along, +(P.get("gripA") || 0.075)).addScaledVector(palm, +(P.get("gripP") || 0.028));
    const x = along.clone(), y = blade.clone(), z = new THREE.Vector3().crossVectors(x, y).normalize();
    return { bone: "mixamorigRightHand", world: new THREE.Matrix4().makeBasis(x, y, z).setPosition(pos) };
  }
  const F = restPos("mixamorigLeftForeArm"), Hh = restPos("mixamorigLeftHand");
  const along = Hh.clone().sub(F).normalize();
  const back = new THREE.Vector3(0, 1, 0).addScaledVector(along, -along.y).normalize();
  const up = new THREE.Vector3(0, 0, 1).addScaledVector(along, -along.z).addScaledVector(back, -0).normalize();
  const pos = F.clone().lerp(Hh, 0.55).addScaledVector(back, +(P.get("shOut") || 0.075));
  const x = new THREE.Vector3().crossVectors(up, back).normalize();
  return { bone: "mixamorigLeftForeArm", world: new THREE.Matrix4().makeBasis(x, up, back).setPosition(pos) };
}

function mountOn(obj, kind) {
  const r = attachRule(kind);
  const bone = S.bones.get(r.bone);
  const local = new THREE.Matrix4().copy(S.restWorld.get(r.bone)).invert().multiply(r.world);
  const holder = new THREE.Group(); holder.name = kind + "_mount";
  local.decompose(holder.position, holder.quaternion, holder.scale);
  holder.add(obj);
  bone.add(holder);
  return { holder, local: { pos: holder.position.toArray().map((v) => +v.toFixed(4)), quat: holder.quaternion.toArray().map((v) => +v.toFixed(5)), scale: +holder.scale.x.toFixed(4) } };
}

async function equip({ weapon = null, shield = null } = {}) {
  S.gear = { ...(arguments[0] || {}), weapon, shield };      // lane "kit": keep blazon / offhand / ... in the gear
  if (S.body) {
    const kill = [];
    S.body.traverse((o) => { if (o.name === "sword_mount" || o.name === "shield_mount") kill.push(o); });
    kill.forEach((o) => o.parent.remove(o));
  }
  S.attach = {};
  if (!S.body) return;
  if (weapon && weapon !== "none") {
    const w = kitUse(weapon) ? await kitWeapon(weapon) : await makeWeapon(weapon);      // lane "kit": real kit file
    if (w) { const m = mountOn(w, "sword"); S.attach.sword = { weapon, ...m.local, prop: w.userData.propWidth, grip: w.userData.grip }; S.tip = w.getObjectByName("tip"); }
  } else S.tip = null;
  if (shield && shield !== "none") {
    const s = kitUse(shield) ? await kitShield(shield) : makeShield(shield);
    if (s) { const m = mountOn(s, "shield"); S.attach.shield = { shield, ...m.local }; }
  }
  if (KIT.json) S.attach.kit = await kitExtras(arguments[0] || {});                     // lane "kit" (no-op without params)
  return S.attach;
}

// ---------------------------------------------------------------- helmets (lane "helmets", additive)
// ?helmet=<name> | __CAST__.helmet(name, {proof}) mounts assets/props/helmets/<name>.glb on
// mixamorigHead with the per-body transform from assets/props/helmets/helmets.json (`fits[slug]`, or
// `proof_fits_<name>[slug]` when that body's own helmet is not built / proof:true), and drops the body
// triangles the fit lists (hide rule recomputed here from the skin and compared with runs_above).
const HELM = { json: null, want: P.get("helmet") || null, proof: P.get("helmetProof") === "1", mount: null, geo: null, info: null };

function helmetDetach() {
  if (HELM.mount && HELM.mount.parent) HELM.mount.parent.remove(HELM.mount);
  HELM.mount = null;
  if (HELM.geo && HELM.geo.userData.origIndex) { HELM.geo.setIndex(new THREE.BufferAttribute(HELM.geo.userData.origIndex.slice(), 1)); }
  HELM.geo = null; HELM.info = null;
}

function expandRuns(runs) { const s = new Set(); for (const [a, n] of runs || []) for (let k = a; k < a + n; k++) s.add(k); return s; }

function applyHide(h) {
  const geo = S.mesh.geometry;
  if (!geo.userData.origIndex) geo.userData.origIndex = geo.index.array.slice();
  const idx = geo.userData.origIndex, pos = geo.attributes.position, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
  const hb = S.mesh.skeleton.bones.findIndex((b) => b.name === "mixamorigHead");
  const nT = idx.length / 3;
  const headV = (v) => {
    const y = pos.getY(v);
    if (!(y > h.neck_y_m && y > h.y_above_m)) return false;
    let wh = 0, wt = 0;
    for (let k = 0; k < 4; k++) { const w = sw.getComponent(v, k); wt += w; if (si.getComponent(v, k) === hb) wh += w; }
    return wt > 0 && wh / wt >= h.head_weight_min;
  };
  const js = new Set();
  for (let t = 0; t < nT; t++) if (headV(idx[3 * t]) && headV(idx[3 * t + 1]) && headV(idx[3 * t + 2])) js.add(t);
  const listed = expandRuns(h.runs_above), poke = expandRuns(h.runs_poke);
  let same = 0; for (const t of js) if (listed.has(t)) same++;
  const drop = new Set([...js, ...poke]);
  const out = new (idx.constructor)(idx.length - 3 * drop.size);
  let o = 0;
  for (let t = 0; t < nT; t++) { if (drop.has(t)) continue; out[o++] = idx[3 * t]; out[o++] = idx[3 * t + 1]; out[o++] = idx[3 * t + 2]; }
  geo.setIndex(new THREE.BufferAttribute(out, 1));
  HELM.geo = geo;
  return { body_triangles: nT, body_vertices: pos.count, listed_body_triangles: h.body_triangles, listed_body_vertices: h.body_vertices,
    above_rule_js: js.size, above_listed: listed.size, above_same: same, poke_listed: poke.size, dropped: drop.size,
    order_matches_blender: nT === h.body_triangles && pos.count === h.body_vertices && same === js.size && same === listed.size };
}

async function helmet(name = HELM.want, { proof = HELM.proof } = {}) {
  helmetDetach();
  HELM.want = name; HELM.proof = proof;
  if (!name || name === "none" || !S.body) return null;
  if (!HELM.json) HELM.json = await getJSON(ROOT + "assets/props/helmets/helmets.json");
  // helmets.json `variants[name]` = a tinted copy of another helmet file (scissor: blackened secutor)
  const J = HELM.json, V = J.variants && J.variants[name], base = V ? V.base : name, rec = J.helmets && J.helmets[base];
  if (!rec) throw new Error("helmet not built: " + name);
  let fit = !proof && J.fits && J.fits[S.slug], src = "fits";
  if (!fit || fit.helmet !== base || !fit.local) { fit = J["proof_fits_" + base] && J["proof_fits_" + base][S.slug]; src = "proof_fits_" + base; }
  if (!fit || !fit.local) throw new Error(`no fit for ${name} on ${S.slug}`);
  const g = await loadGLB(ROOT + rec.file);
  const holder = new THREE.Group(); holder.name = "helmet_mount";
  holder.position.fromArray(fit.local.position);
  holder.quaternion.fromArray(fit.local.quaternion_xyzw);
  holder.scale.setScalar(fit.local.scale);
  const m = g.scene.clone(true);
  m.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  if (V && V.tint) m.traverse((o) => {
    if (!o.isMesh) return;
    o.material = o.material.clone();
    o.material.color.setRGB(V.tint[0], V.tint[1], V.tint[2]);
    if (V.roughness != null) o.material.roughness = V.roughness;
  });
  holder.add(m);
  S.bones.get(fit.attach_bone || "mixamorigHead").add(holder);
  HELM.mount = holder;
  const hide = applyHide(fit.hide);
  HELM.info = { helmet: name, body: S.slug, fit_source: src, local: fit.local, hide, triangles: rec.triangles, kb: rec.kb };
  return HELM.info;
}

/**
 * Ground guard (?helmetGuard=0 turns it off): a dead man's crest / plume points into the sand when
 * he lies on his back (measured 0.12 m deep at the end of ss_death_back). When the helmet's lowest
 * point is under y = 0.005 the mount is pitched about its own X axis (through the cavity centre,
 * i.e. the middle of the head) by the smallest angle, either way, up to 20 deg, that clears it, as a
 * crest pressed on the ground tips the helmet; if 20 deg is not enough (the head lies closer to the
 * sand than the shell is thick), the best pitch is kept and the helmet is lifted straight up by the
 * rest. Larger pitches were tried and rejected: the shell uncovers the hidden scalp. No-op while the
 * lowest point is above ground.
 */
const _hv = new THREE.Vector3(), _hm = new THREE.Matrix4(), _hq = new THREE.Quaternion(), _hx = new THREE.Vector3(1, 0, 0);
function helmetSettle() {
  if (!HELM.mount || P.get("helmetGuard") === "0") return 0;
  const m = HELM.mount;
  if (!m.userData.q0) {
    m.userData.q0 = m.quaternion.clone();
    const pts = [];                       // helmet vertices in mount-local space
    m.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(m.matrixWorld).invert();
    m.traverse((o) => { if (!o.isMesh) return; const pa = o.geometry.attributes.position, mm = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
      for (let i = 0; i < pa.count; i += 2) pts.push(new THREE.Vector3().fromBufferAttribute(pa, i).applyMatrix4(mm)); });
    m.userData.pts = pts;
  }
  const q0 = m.userData.q0, pts = m.userData.pts;
  m.quaternion.copy(q0);
  fighter.updateMatrixWorld(true);
  const minY = (a) => {
    m.quaternion.copy(q0).multiply(_hq.setFromAxisAngle(_hx, a));
    m.updateMatrixWorld(true);
    let lo = Infinity;
    for (const p of pts) { _hv.copy(p).applyMatrix4(m.matrixWorld); if (_hv.y < lo) lo = _hv.y; }
    return lo;
  };
  const floor = 0.005;
  m.position.copy(m.userData.p0 || (m.userData.p0 = m.position.clone()));
  if (minY(0) >= floor) { m.userData.settle = 0; m.userData.lift = 0; return 0; }
  let best = null;
  for (const sgn of [1, -1]) {
    if (minY(sgn * 0.35) < floor) continue;           // 20 deg is not enough this way
    let lo = 0, hi = 0.35;
    for (let k = 0; k < 14; k++) { const mid = (lo + hi) / 2; if (minY(sgn * mid) >= floor) hi = mid; else lo = mid; }
    if (best === null || hi < Math.abs(best)) best = sgn * hi;
  }
  let lift = 0;
  if (best === null) {
    // the head itself lies closer to the sand than the shell is thick: pitch to the best angle,
    // then lift the helmet straight up by what is left (reported; the runtime may prefer to knock it off)
    let ba = 0, bv = -Infinity;
    // small pitch only: past ~20 deg the shell uncovers the hidden scalp (looked at: a hole)
    for (let a = -0.35; a <= 0.351; a += 0.0349) { const v = minY(a); if (v > bv + 1e-4) { bv = v; ba = a; } }
    best = ba;
    lift = floor - minY(ba);
    const up = new THREE.Vector3(0, lift, 0);
    const pw = m.parent.matrixWorld;
    const inv = new THREE.Matrix3().setFromMatrix4(pw).invert();   // world -> parent-local direction
    m.position.add(up.applyMatrix3(inv));
  }
  minY(best);
  m.userData.settle = best; m.userData.lift = lift;
  return best;
}

/** Helmet world height + lowest helmet vertex (for the "falls through the ground" check). */
function helmetProbe() {
  if (!HELM.mount) return null;
  HELM.mount.updateMatrixWorld(true);
  let lo = Infinity, hi = -Infinity; const v = new THREE.Vector3();
  HELM.mount.traverse((o) => {
    if (!o.isMesh) return;
    const pa = o.geometry.attributes.position;
    for (let i = 0; i < pa.count; i++) { v.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld); lo = Math.min(lo, v.y); hi = Math.max(hi, v.y); }
  });
  const head = S.bones.get("mixamorigHead").getWorldPosition(new THREE.Vector3());
  const hp = HELM.mount.getWorldPosition(new THREE.Vector3());
  return { helmet_min_y: r3(lo), helmet_max_y: r3(hi), head_bone: head.toArray().map(r3), helmet_origin: hp.toArray().map(r3),
    settle_deg: +((HELM.mount.userData.settle || 0) * 180 / Math.PI).toFixed(1), settle_lift_m: r3(HELM.mount.userData.lift || 0) };
}

// ---------------------------------------------------------------- kit (lane "kit", additive)
// ?kit=1 : every ?weapon / ?shield name resolves to assets/props/kit/<file> from kit.json (names the old
// stand-in maps do not know -- sica, hasta, labrys, round_bronze ... -- resolve to the kit without it).
// Extra mounts: ?offhand=<name> (left-hand grip frame: gladius, net_bundle), ?belt=pugio (kit.json
// bodies.<slug>.belt_dagger), ?arm=scissor_blade (arm-blade frame on LeftForeArm), ?drape=1 (net_drape on
// the head), ?blazon=<variant> (shield texture variant), ?wvar=<variant> (weapon variant, e.g. gladius plain).
// Every kit file is dropped into its frame with NO offset (origin = grip centre / forearm contact).
// __CAST__.kit({weapon, shield, offhand, belt, arm, drape, blazon, wvar}), kitInfo(), kitProbe().
const KIT = { json: null, tex: new Map(), mounts: [], drape: null, info: null };
const KIT_ROSTER = {
  murmillo: { weapon: "gladius", shield: "scutum", blazon: "red_wings" },
  secutor: { weapon: "gladius", shield: "scutum", blazon: "blue_bolts" },
  provocator: { weapon: "gladius", shield: "scutum", blazon: "ochre_border" },
  thraex: { weapon: "sica", shield: "parmula" },
  hoplomachus: { weapon: "hasta", shield: "round_bronze" },
  eques: { weapon: "hasta", shield: "cavalry" },
  retiarius: { weapon: "trident", shield: "none", offhand: "net_bundle", belt: "pugio" },
  dimachaerus: { weapon: "gladius", shield: "none", offhand: "gladius" },
  crupellarius: { weapon: "gladius", shield: "none", wvar: "plain" },
  scissor: { weapon: "sica", shield: "none", arm: "scissor_blade" },
  minotaur: { weapon: "labrys", shield: "none" },
};
const kitOn = () => P.get("kit") === "1";
function kitHas(name) { return !!(KIT.json && name && KIT.json.pieces && KIT.json.pieces[name]); }
function kitUse(name) { return kitHas(name) && (kitOn() || !((name in WEAPONS) || (name in SHIELDS))); }

function kitTex(url, srgb) {
  if (!KIT.tex.has(url)) {
    KIT.tex.set(url, new Promise((res, rej) => new THREE.TextureLoader().load(ROOT + url, (t) => {
      t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; res(t);
    }, undefined, rej)));
  }
  return KIT.tex.get(url);
}

/** A kit file, cloned, with an optional texture variant applied (baseColor / metallicRoughness swap). */
async function kitObject(name, variant) {
  const rec = KIT.json.pieces[name];
  const g = await loadGLB(ROOT + rec.file);
  const root = g.scene.clone(true);
  root.name = "kit_" + name;
  root.userData.kit = { name, variant: variant || rec.default_variant || null };
  const v = variant && rec.variants && rec.variants[variant];
  const maps = v && v.baseColor && !v.baseColor.startsWith("(") ? [await kitTex(v.baseColor, true), v.metallicRoughness && !v.metallicRoughness.startsWith("(") ? await kitTex(v.metallicRoughness, false) : null] : null;
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    if (maps) {
      o.material = o.material.clone();
      o.material.map = maps[0];
      if (maps[1]) { o.material.metalnessMap = maps[1]; o.material.roughnessMap = maps[1]; }
      o.material.needsUpdate = true;
    }
  });
  return root;
}

async function kitWeapon(id) {
  const g = new THREE.Group(); g.name = "weapon_" + id;
  const o = await kitObject(id, P.get("wvar") || (S.gear && S.gear.wvar));
  g.add(o);
  g.userData.grip = { kit: id, offset_m: 0 };
  return g;
}

async function kitShield(id) {
  const g = new THREE.Group(); g.name = "shield_" + id;
  g.add(await kitObject(id, P.get("blazon") || (S.gear && S.gear.blazon)));
  return g;
}

/** Left-hand grip frame (as the sword rule, mirrored) and the arm-blade frame, in the bind pose. */
function attachRuleKit(kind) {
  if (kind === "lgrip") {
    const H = restPos("mixamorigLeftHand");
    const ref = restPos("mixamorigLeftHandMiddle1") || restPos("mixamorigLeftHandIndex1");
    const along = ref ? ref.clone().sub(H).normalize() : new THREE.Vector3(1, 0, 0);
    const i1 = restPos("mixamorigLeftHandIndex1"), p1 = restPos("mixamorigLeftHandPinky1");
    const blade = (i1 && p1) ? i1.clone().sub(p1) : new THREE.Vector3(0, 0, 1);
    blade.addScaledVector(along, -blade.dot(along)).normalize();
    const palm = new THREE.Vector3().crossVectors(along, blade).normalize();
    if (palm.y > 0) palm.negate();
    const pos = H.clone().addScaledVector(along, 0.075).addScaledVector(palm, 0.028);
    const z = new THREE.Vector3().crossVectors(along, blade).normalize();
    return { bone: "mixamorigLeftHand", world: new THREE.Matrix4().makeBasis(along, blade, z).setPosition(pos) };
  }
  // arm blade: origin = LeftHand joint, +Y = elbow -> wrist, +Z = the back of the forearm, +X = Y x Z
  const F = restPos("mixamorigLeftForeArm"), Hh = restPos("mixamorigLeftHand");
  const along = Hh.clone().sub(F).normalize();
  const back = new THREE.Vector3(0, 1, 0).addScaledVector(along, -along.y).normalize();
  const x = new THREE.Vector3().crossVectors(along, back).normalize();
  return { bone: "mixamorigLeftForeArm", world: new THREE.Matrix4().makeBasis(x, along, back).setPosition(Hh.clone()) };
}

function mountKit(obj, rule, name) {
  const bone = S.bones.get(rule.bone);
  const local = new THREE.Matrix4().copy(S.restWorld.get(rule.bone)).invert().multiply(rule.world);
  const holder = new THREE.Group(); holder.name = name;
  local.decompose(holder.position, holder.quaternion, holder.scale);
  holder.add(obj); bone.add(holder); KIT.mounts.push(holder);
  return holder;
}

async function kitExtras(gear) {
  for (const m of KIT.mounts) if (m.parent) m.parent.remove(m);
  KIT.mounts = [];
  if (KIT.drape && KIT.drape.parent) KIT.drape.parent.remove(KIT.drape);
  KIT.drape = null;
  if (!KIT.json || !S.body) return;
  const out = {};
  if (gear.offhand && gear.offhand !== "none" && kitHas(gear.offhand)) {
    mountKit(await kitObject(gear.offhand, gear.offhand === "gladius" ? (P.get("wvar") || gear.wvar) : null), attachRuleKit("lgrip"), "offhand_mount");
    out.offhand = gear.offhand;
  }
  if (gear.arm && gear.arm !== "none" && kitHas(gear.arm)) {
    mountKit(await kitObject(gear.arm), attachRuleKit("arm"), "arm_mount");
    out.arm = gear.arm;
  }
  const bd = KIT.json.bodies && KIT.json.bodies[S.slug] && KIT.json.bodies[S.slug].belt_dagger;
  if (gear.belt && gear.belt !== "none" && kitHas(gear.belt) && bd) {
    const holder = new THREE.Group(); holder.name = "belt_mount";
    holder.position.fromArray(bd.position); holder.quaternion.fromArray(bd.quaternion_xyzw);
    holder.add(await kitObject(gear.belt)); S.bones.get(bd.bone).add(holder); KIT.mounts.push(holder);
    out.belt = gear.belt;
  }
  if (gear.drape && kitHas("net_drape")) {
    KIT.drape = await kitObject("net_drape"); KIT.drape.name = "drape_mount"; scene.add(KIT.drape); kitSync();
    out.drape = true;
  }
  KIT.info = out;
  return out;
}

/** The draped net sits on the crown of the head, upright, turned with the fighter (scaled by height / 1.80). */
function kitSync() {
  if (!KIT.drape) return;
  const ht = S.bones.get("mixamorigHeadTop_End") || S.bones.get("mixamorigHead");
  S.body.updateMatrixWorld(true);
  ht.getWorldPosition(KIT.drape.position);
  KIT.drape.rotation.set(0, fighter.rotation.y, 0);
  const H = (S.bodies && S.slug) ? S.bodies.bodies[S.slug].mesh_top_m : 1.8;
  KIT.drape.scale.setScalar(H / 1.8);
}

const _yAxis = new THREE.Vector3(0, 1, 0);
let _dom = null;
function domBones() {
  if (_dom && _dom.slug === S.slug) return _dom.names;
  const si = S.mesh.geometry.attributes.skinIndex, sw = S.mesh.geometry.attributes.skinWeight, bones = S.mesh.skeleton.bones;
  const names = new Array(si.count);
  for (let v = 0; v < si.count; v++) {
    let best = 0, bw = -1;
    for (let k = 0; k < 4; k++) { const w = sw.getComponent(v, k); if (w > bw) { bw = w; best = si.getComponent(v, k); } }
    names[v] = bones[best].name;
  }
  _dom = { slug: S.slug, names };
  return names;
}

/**
 * Measurements in the current pose (call after setTime):
 *  weapon: body vertices inside a capsule round the blade (base -> tip) / the whole shaft (butt -> tip),
 *          the holding hand's own vertices excluded; the worst bones named.
 *  shield: body vertices in front of the board's back surface inside its outline (= through the board).
 *  hands : left grip point -> the shield's grip bar; left grip point -> the polearm shaft line (and where along it).
 *  arm   : left-hand / forearm vertices outside the scissor tube's inner section.
 */
function kitProbe() {
  if (!S.body) return null;
  S.body.updateMatrixWorld(true);
  const names = domBones(), n = S.mesh.geometry.attributes.position.count;
  const pos = new Array(n);
  for (let v = 0; v < n; v++) { const p = new THREE.Vector3(); S.mesh.getVertexPosition(v, p); p.applyMatrix4(S.mesh.matrixWorld); pos[v] = p; }
  const out = {};
  const tally = (list) => { const c = {}; for (const v of list) c[names[v]] = (c[names[v]] || 0) + 1; return Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, x]) => `${k.replace("mixamorig", "")}:${x}`); };
  const leftGrip = () => {
    const r = attachRuleKit("lgrip"), b = S.bones.get(r.bone);
    const local = new THREE.Matrix4().copy(S.restWorld.get(r.bone)).invert().multiply(r.world);
    return new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().multiplyMatrices(b.matrixWorld, local));
  };
  const wm = S.body.getObjectByName("sword_mount");
  const wk = wm && wm.getObjectByName && (() => { let k = null; wm.traverse((o) => { if (o.userData.kit) k = o.userData.kit; }); return k; })();
  if (wm && wk) {
    const rec = KIT.json.pieces[wk.name];
    const W = wm.matrixWorld;
    const a = new THREE.Vector3().fromArray(rec.butt || rec.base || [0, 0, 0]).applyMatrix4(W);
    const b = new THREE.Vector3().fromArray(rec.head_centre || rec.tip || [0, 0.5, 0]).applyMatrix4(W);
    const rad = rec.shaft_line ? rec.shaft_line.radius_m + 0.006 : 0.016;
    const ab = b.clone().sub(a), L2 = ab.lengthSq(), hit = [];
    for (let v = 0; v < n; v++) {
      if (/RightHand/.test(names[v])) continue;
      const t = Math.max(0, Math.min(1, pos[v].clone().sub(a).dot(ab) / L2));
      if (pos[v].distanceTo(a.clone().addScaledVector(ab, t)) < rad) hit.push(v);
    }
    out.weapon = { piece: wk.name, through_body_vertices: hit.length, bones: tally(hit), capsule_radius_m: +rad.toFixed(3), tip_y_m: +b.y.toFixed(3) };
    if (rec.shaft_line) {
      const lg = leftGrip(), d = b.clone().sub(a).normalize();
      const o = new THREE.Vector3().setFromMatrixPosition(W);
      const s = lg.clone().sub(o).dot(d);
      out.front_hand = { along_shaft_m: +s.toFixed(3), off_shaft_m: +lg.distanceTo(o.clone().addScaledVector(d, s)).toFixed(3) };
    }
  }
  const sm = S.body.getObjectByName("shield_mount");
  let sk = null; if (sm) sm.traverse((o) => { if (o.userData.kit) sk = o.userData.kit; });
  if (sm && sk) {
    const rec = KIT.json.pieces[sk.name], bs = rec.back_surface;
    const inv = new THREE.Matrix4().copy(sm.matrixWorld).invert(), hit = [], q = new THREE.Vector3();
    for (let v = 0; v < n; v++) {
      if (/LeftHand/.test(names[v])) continue;
      q.copy(pos[v]).applyMatrix4(inv);
      let inside = false, zb = 0;
      if (bs.type === "arc") {
        if (bs.rotation_y_rad || bs.offset_z) { q.z -= bs.offset_z || 0; q.applyAxisAngle(_yAxis, -(bs.rotation_y_rad || 0)); }
        inside = Math.abs(q.x - bs.cx) < bs.half_w - 0.01 && Math.abs(q.y - bs.cy) < bs.half_h - 0.01;
        zb = bs.centre_z + Math.sqrt(Math.max(0, bs.R_back * bs.R_back - (q.x - bs.cx) ** 2));
      } else {
        const rho = Math.hypot(q.x - bs.cx, q.y - bs.cy);
        inside = rho < bs.r - 0.01;
        const h = (rho < bs.rc && bs.sag > 0) ? Math.sqrt(bs.Rs * bs.Rs - rho * rho) - (bs.Rs - bs.sag) : 0;
        zb = -(bs.y0 - h + bs.thick);
      }
      if (inside && q.z > zb + 0.002 && q.z < zb + 0.4) hit.push(v);
    }
    const bar = new THREE.Vector3().fromArray(rec.grip_bar.centre).applyMatrix4(sm.matrixWorld);
    out.shield = { piece: sk.name, variant: sk.variant, through_board_vertices: hit.length, bones: tally(hit), left_grip_to_bar_m: +leftGrip().distanceTo(bar).toFixed(3) };
  }
  const am = S.body.getObjectByName("arm_mount");
  if (am) {
    const rec = KIT.json.pieces.scissor_blade, tb = rec.tube.inner_rx_rz;   // [blender z = glTF y, rx, rz]
    const inv = new THREE.Matrix4().copy(am.matrixWorld).invert(), q = new THREE.Vector3(), out_ = [];
    for (let v = 0; v < n; v++) {
      if (!/LeftHand|LeftForeArm/.test(names[v])) continue;
      q.copy(pos[v]).applyMatrix4(inv);
      if (q.y < tb[0][0] || q.y > tb[tb.length - 1][0]) continue;
      let k = 0; while (k < tb.length - 2 && q.y > tb[k + 1][0]) k++;
      const f = (q.y - tb[k][0]) / (tb[k + 1][0] - tb[k][0]);
      const rx = tb[k][1] + (tb[k + 1][1] - tb[k][1]) * f, rz = tb[k][2] + (tb[k + 1][2] - tb[k][2]) * f;
      if ((q.x / rx) ** 2 + (q.z / rz) ** 2 > 1.0) out_.push(v);
    }
    out.arm = { piece: "scissor_blade", outside_tube_vertices: out_.length, bones: tally(out_) };
  }
  const om = S.body.getObjectByName("offhand_mount");
  if (om) out.offhand = KIT.info && KIT.info.offhand;
  return out;
}

// ---------------------------------------------------------------- camera
const camTarget = new THREE.Vector3(0, 1.15, 0);
function cam(preset = S.camPreset) {
  S.camPreset = preset;
  S.body && S.body.updateMatrixWorld(true);
  const fwd = new THREE.Vector3(Math.sin(fighter.rotation.y), 0, Math.cos(fighter.rotation.y));
  const left = new THREE.Vector3(fwd.z, 0, -fwd.x);
  const base = fighter.position.clone();
  const bw = (n) => { const b = S.bones.get(n); return b ? b.getWorldPosition(new THREE.Vector3()) : base.clone().setY(1); };
  const H = (S.bodies && S.slug) ? S.bodies.bodies[S.slug].mesh_top_m : 1.8;
  let pos, look;
  switch (preset) {
    case "full":   // whole body, front three-quarter
      look = base.clone().setY(H * 0.5);
      pos = look.clone().addScaledVector(fwd, H * 1.55).addScaledVector(left, -H * 0.55).setY(H * 0.62);
      break;
    case "side":
      look = base.clone().setY(H * 0.5);
      pos = look.clone().addScaledVector(left, -H * 1.7).setY(H * 0.6);
      break;
    case "head": {
      const k = H / 1.8;          // the minotaur's head is ~1.3x a man's
      look = bw("mixamorigHead").addScaledVector(fwd, 0.1 * k).add(new THREE.Vector3(0, 0.05 * k, 0));
      pos = look.clone().addScaledVector(fwd, 0.75 * k).addScaledVector(left, -0.25 * k).add(new THREE.Vector3(0, -0.02 * k, 0));
      break;
    }
    case "helmFront":   // lane "helmets": head close-up, straight in front of the face
    case "helm34":      // ... and from his right-front three-quarter (45 deg)
    case "helmLeft": {  // ... and from his left side (for a man lying on the sand)
      const k = H / 1.8;
      const a = preset === "helm34" ? -Math.PI / 4 : preset === "helmLeft" ? Math.PI / 2 : 0;
      look = bw("mixamorigHead").add(new THREE.Vector3(0, 0.09 * k, 0));
      const dir = fwd.clone().multiplyScalar(Math.cos(a)).addScaledVector(left, Math.sin(a));
      pos = look.clone().addScaledVector(dir, 0.95 * k).add(new THREE.Vector3(0, 0.08 * k, 0));
      break;
    }
    case "lhand": {  // lane "kit": the left hand / forearm from his left-front (shield arm, net, second sword)
      look = bw("mixamorigLeftHand");
      pos = look.clone().addScaledVector(fwd, 0.6).addScaledVector(left, 0.55).add(new THREE.Vector3(0, 0.18, 0));
      break;
    }
    case "shieldBack": {  // lane "kit": behind his left shoulder, looking at the back of the shield and the hand on the bar
      look = bw("mixamorigLeftForeArm").lerp(bw("mixamorigLeftHand"), 0.6);
      pos = look.clone().addScaledVector(fwd, -0.55).addScaledVector(left, 0.75).add(new THREE.Vector3(0, 0.35, 0));
      break;
    }
    case "lhip": {  // lane "kit": his left hip from the left-front (the dagger at the belt)
      look = bw("mixamorigHips").addScaledVector(left, 0.12);
      pos = look.clone().addScaledVector(fwd, 0.7).addScaledVector(left, 0.6).add(new THREE.Vector3(0, 0.15, 0));
      break;
    }
    case "kitWide": {  // lane "kit": whole figure, front three-quarter from his right, a little closer than "full"
      look = base.clone().setY(H * 0.55);
      pos = look.clone().addScaledVector(fwd, H * 1.25).addScaledVector(left, -H * 0.75).setY(H * 0.75);
      break;
    }
    case "hand": {   // sword hand from his right-front, wide enough to show fist + hilt + forearm
      look = bw("mixamorigRightHand");
      pos = look.clone().addScaledVector(fwd, 0.55).addScaledVector(left, -0.55).add(new THREE.Vector3(0, 0.15, 0));
      break;
    }
    case "wide":   // action shot that keeps a moving / falling fighter in frame
      look = bw("mixamorigHips").setY(0.8);
      pos = look.clone().addScaledVector(fwd, 3.2).addScaledVector(left, -1.6).setY(1.9);
      break;
    default:       // "fight": the game's bout camera, ~6.5 m out, 2.9 m up, looking at 1.15 m
      look = base.clone().setY(1.15);
      pos = look.clone().addScaledVector(fwd, 5.6).addScaledVector(left, -3.3).setY(2.9);
  }
  camera.position.copy(pos); camera.lookAt(look); camTarget.copy(look);
  sun.target.position.copy(base); sun.position.copy(base).add(new THREE.Vector3(4, 8, 5));
}

// ---------------------------------------------------------------- measurement
const FOOT = { L: ["mixamorigLeftFoot", "mixamorigLeftToeBase", "mixamorigLeftToe_End"], R: ["mixamorigRightFoot", "mixamorigRightToeBase", "mixamorigRightToe_End"] };
function footVerts() {
  if (S.footVerts) return S.footVerts;
  const geo = S.mesh.geometry, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, bones = S.mesh.skeleton.bones;
  const idx = { L: new Set(FOOT.L.map((n) => bones.findIndex((b) => b.name === n))), R: new Set(FOOT.R.map((n) => bones.findIndex((b) => b.name === n))) };
  const out = { L: [], R: [] };
  for (let v = 0; v < si.count; v++) {
    let best = -1, bw = 0;
    for (let k = 0; k < 4; k++) { const w = sw.getComponent(v, k); if (w > bw) { bw = w; best = si.getComponent(v, k); } }
    if (idx.L.has(best)) out.L.push(v); else if (idx.R.has(best)) out.R.push(v);
  }
  return (S.footVerts = out);
}
const _p = new THREE.Vector3();
function vertY(list) {
  let lo = Infinity;
  for (const v of list) { S.mesh.getVertexPosition(v, _p); _p.applyMatrix4(S.mesh.matrixWorld); if (_p.y < lo) lo = _p.y; }
  return lo;
}
function allVertsMinMax() {
  let lo = Infinity, hi = -Infinity;
  const n = S.mesh.geometry.attributes.position.count;
  for (let v = 0; v < n; v++) { S.mesh.getVertexPosition(v, _p); _p.applyMatrix4(S.mesh.matrixWorld); if (_p.y < lo) lo = _p.y; if (_p.y > hi) hi = _p.y; }
  return [lo, hi];
}
const r3 = (v) => (v === null || v === undefined || !isFinite(v)) ? v : +v.toFixed(3);
const inWin = (wins, t) => (wins || []).some(([a, b]) => t >= a - 1e-6 && t <= b + 1e-6);

async function measure(name, { hz = 60 } = {}) {
  const { rec } = await getClip(name);
  await play(name, { fade: 0, loop: false });
  const a = S.action, dur = rec.seconds;
  const rmWas = S.rootMotion; S.rootMotion = false; fighter.position.set(0, S.lift, 0); fighter.rotation.y = 0;
  const fv = footVerts();
  const bones = S.mesh.skeleton.bones;
  const out = { clip: name, action: rec.action, seconds: dur, loop: rec.loop, hz, body: S.slug, hips_scale: r3(S.hipsScale), lift_m: r3(S.lift),
    dropped_tracks: S.clips.get(name).userData.dropped };
  let nan = 0, scaleBad = 0, maxScaleDev = 0;
  let soleMin = Infinity, soleMinT = 0, toeBoneMin = Infinity, footBoneMin = Infinity;
  let plantedMin = Infinity, plantedMax = -Infinity, plantedN = 0, plantedOut = 0;
  const hand = []; const tip = []; const head = [];
  const N = Math.max(2, Math.round(dur * hz));
  for (let k = 0; k <= N; k++) {
    const t = Math.min(dur, k / hz);
    a.time = t; S.mixer.update(0); S.body.updateMatrixWorld(true);
    for (const b of bones) {
      const e = b.matrixWorld.elements;
      for (let i = 0; i < 16; i++) if (!Number.isFinite(e[i])) { nan++; break; }
      b.matrixWorld.decompose(_v, _q, _s);
      const dev = Math.max(Math.abs(_s.x - 1), Math.abs(_s.y - 1), Math.abs(_s.z - 1));
      if (dev > maxScaleDev) maxScaleDev = dev;
      if (dev > 0.05) scaleBad++;
    }
    const yl = vertY(fv.L), yr = vertY(fv.R);
    const lo = Math.min(yl, yr);
    if (lo < soleMin) { soleMin = lo; soleMinT = t; }
    for (const n of ["mixamorigLeftToeBase", "mixamorigRightToeBase"]) { const b = S.bones.get(n); if (b) toeBoneMin = Math.min(toeBoneMin, b.getWorldPosition(_v).y); }
    for (const n of ["mixamorigLeftFoot", "mixamorigRightFoot"]) { const b = S.bones.get(n); if (b) footBoneMin = Math.min(footBoneMin, b.getWorldPosition(_v).y); }
    const fp = rec.foot_plants || {};
    for (const [side, y] of [["left", yl], ["right", yr]]) {
      if (inWin(fp[side], t)) { plantedN++; plantedMin = Math.min(plantedMin, y); plantedMax = Math.max(plantedMax, y); if (y < -0.03 || y > 0.05) plantedOut++; }
    }
    const h = S.bones.get("mixamorigRightHand").getWorldPosition(new THREE.Vector3());
    hand.push([t, h]);
    if (S.tip) tip.push([t, S.tip.getWorldPosition(new THREE.Vector3())]);
    head.push([t, S.bones.get("mixamorigHead").getWorldPosition(new THREE.Vector3()).y]);
  }
  Object.assign(out, {
    nan_bone_samples: nan, scale_bad_samples: scaleBad, max_bone_scale_dev: +maxScaleDev.toExponential(2),
    sole_min_m: r3(soleMin), sole_min_t: r3(soleMinT), toe_bone_min_m: r3(toeBoneMin), foot_bone_min_m: r3(footBoneMin),
    planted: plantedN ? { samples: plantedN, sole_min_m: r3(plantedMin), sole_max_m: r3(plantedMax), out_of_band_samples: plantedOut, band: [-0.03, 0.05] } : null,
  });
  const st = rec.strike;
  if (st) {
    const rmAt = (t) => rootAt(rec, t, 0);
    const win = hand.filter(([t]) => t >= Math.max(0, st.windup_end_t - 0.4) && t <= st.recovery_start_t);
    let path = 0; for (let i = 1; i < win.length; i++) path += win[i][1].distanceTo(win[i - 1][1]);
    const zs = hand.filter(([t]) => t <= st.recovery_start_t).map(([, p]) => p.z);
    const zsRM = hand.filter(([t]) => t <= st.recovery_start_t).map(([t, p]) => p.z + rmAt(t).z);
    const at = (arr, t) => arr.reduce((b, x) => Math.abs(x[0] - t) < Math.abs(b[0] - t) ? x : b);
    const hS = at(hand, st.strike_t)[1];
    const tS = S.tip ? at(tip, st.strike_t)[1] : null;
    // tip speed peak (sword actually attached) — independent check of the manifest strike_t
    let vmax = 0, vT = null;
    for (let i = 1; i < tip.length; i++) { const v = tip[i][1].distanceTo(tip[i - 1][1]) * hz; if (v > vmax && tip[i][1].z > 0.35) { vmax = v; vT = tip[i][0]; } }
    // bearing of the blade tip from the fighter's origin (deg, + = to his left); the sim's hit
    // cone is +-35.5 deg (combat.js halfAngle 0.62 rad). cone_t = the moment inside the swing
    // window where the tip (>= 0.35 m in front) is closest to dead ahead.
    const bearing = (p) => Math.atan2(p.x, p.z) * 180 / Math.PI;
    let cone = null;
    if (S.tip) {
      for (let i = 1; i < tip.length; i++) {
        const [t, p] = tip[i];
        if (t < st.windup_end_t - 0.15 || t > st.recovery_start_t + 0.15 || p.z < 0.35) continue;
        const b = Math.abs(bearing(p)), v = p.distanceTo(tip[i - 1][1]) * hz;
        if (!cone || b < cone.abs) cone = { abs: b, t, bearing_deg: +bearing(p).toFixed(1), speed_mps: +v.toFixed(1), tip_fwd_left_up_m: [r3(p.z), r3(p.x), r3(p.y)] };
      }
    }
    out.attack = {
      tip_bearing_at_strike_deg: tS ? +bearing(tS).toFixed(1) : null, in_sim_cone_at_strike: tS ? Math.abs(bearing(tS)) <= 35.5 && tS.z > 0 : null,
      cone_t: cone ? r3(cone.t) : null, cone: cone ? { bearing_deg: cone.bearing_deg, speed_mps: cone.speed_mps, tip_fwd_left_up_m: cone.tip_fwd_left_up_m } : null,
      strike_t: st.strike_t, windup_end_t: st.windup_end_t, recovery_start_t: st.recovery_start_t,
      hand_path_m: r3(path), hand_fwd_travel_m: r3(Math.max(...zs) - Math.min(...zs)), hand_fwd_travel_with_root_m: r3(Math.max(...zsRM) - Math.min(...zsRM)),
      hand_at_strike_fwd_left_up_m: [r3(hS.z), r3(hS.x), r3(hS.y)],
      tip_at_strike_fwd_left_up_m: tS ? [r3(tS.z), r3(tS.x), r3(tS.y)] : null,
      tip_peak_speed_mps: r3(vmax), tip_peak_t: r3(vT), root_fwd_at_strike_m: r3(rmAt(st.strike_t).z),
    };
  }
  if (/death/.test(rec.action)) {
    const tail = head.filter(([t]) => t >= dur - 0.3).map(([, y]) => y);
    a.time = dur; S.mixer.update(0); S.body.updateMatrixWorld(true);
    const [lo, hi] = allVertsMinMax();
    // hold past the end (clampWhenFinished) and re-sample: must not move
    a.setLoop(THREE.LoopOnce, 1); S.mixer.update(0.5); S.body.updateMatrixWorld(true);
    const after = S.bones.get("mixamorigHead").getWorldPosition(new THREE.Vector3()).y;
    out.death = { head_end_m: r3(head[head.length - 1][1]), head_max_last_0p3s_m: r3(Math.max(...tail)), head_after_hold_0p5s_m: r3(after),
      mesh_min_end_m: r3(lo), mesh_top_end_m: r3(hi), head_ok: Math.max(...tail) < 0.5 && after < 0.5 };
  }
  // rest-pose sole check (bind pose)
  S.rootMotion = rmWas;
  setStatus();
  return out;
}

/** Per-body ground fit: the constant lift that puts the lowest sole of the body's guard idle on
 *  y = 0 (the clips leave soles 1-9 cm under the ground: each body's thigh:shin ratio differs
 *  from the X Bot's). Cheap enough to run at load in the runtime (foot vertices only). */
async function fitGround(guardClip) {
  const keep = S.lift; S.lift = 0;
  await play(guardClip, { fade: 0, loop: true });
  const fv = footVerts(); let lo = Infinity;
  fighter.position.set(0, 0, 0); fighter.rotation.y = 0;
  for (let k = 0; k <= 10; k++) {
    S.action.time = S.rec.seconds * k / 10; S.mixer.update(0); S.body.updateMatrixWorld(true);
    lo = Math.min(lo, vertY(fv.L), vertY(fv.R));
  }
  S.lift = keep;
  return -lo;
}

function info() {
  const b = S.bodies.bodies[S.slug];
  S.mesh.updateMatrixWorld(true);
  return {
    slug: S.slug, file: b.file, kb: b.kb, bones: S.mesh.skeleton.bones.length, boneNames: S.mesh.skeleton.bones.map((x) => x.name),
    hips_height_m: S.hipsH, hips_scale: S.hipsScale, bindMatrixIdentity: S.mesh.bindMatrix.equals(new THREE.Matrix4()),
    meshWorldIdentity: S.mesh.matrixWorld.equals(new THREE.Matrix4()), attach: S.attach, drawCalls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles, body_primitives: (() => { let n = 0; S.body.traverse((o) => { if (o.isSkinnedMesh) n++; }); return n; })(),
    material: S.mesh.material && { type: S.mesh.material.type, map: !!S.mesh.material.map, normalMap: !!S.mesh.material.normalMap, metalness: S.mesh.material.metalness, roughness: S.mesh.material.roughness },
  };
}

/** Rest-pose (bind) checks: soles on y=0, facing +Z, his left +X. */
function restCheck() {
  S.mixer.stopAllAction(); S.mesh.skeleton.pose(); fighter.position.set(0, 0, 0); fighter.rotation.y = 0;
  S.body.updateMatrixWorld(true);
  const fv = footVerts();
  const [lo, hi] = allVertsMinMax();
  const toe = S.bones.get("mixamorigLeftToeBase").getWorldPosition(new THREE.Vector3());
  const ank = S.bones.get("mixamorigLeftFoot").getWorldPosition(new THREE.Vector3());
  const lu = S.bones.get("mixamorigLeftUpLeg").getWorldPosition(new THREE.Vector3());
  return { sole_L: r3(vertY(fv.L)), sole_R: r3(vertY(fv.R)), mesh_min: r3(lo), mesh_top: r3(hi), toe_ahead_of_ankle_m: r3(toe.z - ank.z), left_upleg_x: r3(lu.x), footVerts: [fv.L.length, fv.R.length] };
}

// ---------------------------------------------------------------- loop + UI
const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.1);
  if (S.mixer && !S.paused) { S.mixer.update(dt); applyRoot(); helmetSettle(); }
  if (S.camPreset === "fight" || S.camPreset === "wide" || S.camPreset === "full") cam(S.camPreset);
  renderer.render(scene, camera);
  if (S.action && !S.paused) { const r = document.getElementById("rngT"); r.value = S.action.time / S.rec.seconds; }
  requestAnimationFrame(frame);
}
function setStatus() {
  const el = document.getElementById("status");
  if (!el) return;
  el.textContent = `${S.slug || "-"} | ${S.clipName || "-"} | hips x${S.hipsScale.toFixed(3)} | ${S.paused ? "paused" : "playing"} | errors ${errors.length}`;
}
addEventListener("resize", () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); cam(S.camPreset); });

function defaultGear(slug) {
  const roster = { murmillo: ["gladius", "scutum"], secutor: ["gladius", "scutum"], provocator: ["gladius", "scutum"],
    thraex: ["gladius", "parmula"], hoplomachus: ["gladius", "parmula"], eques: ["gladius", "parmula"],
    retiarius: ["trident", "none"], dimachaerus: ["gladius", "none"], crupellarius: ["gladius", "none"],
    scissor: ["gladius", "none"], minotaur: ["spatha", "none"] }[slug] || ["gladius", "scutum"];
  if (kitOn()) {                       // lane "kit": the type's full kit, each part overridable by its URL param
    const k = KIT_ROSTER[slug] || {};
    const g = {};
    for (const key of ["weapon", "shield", "offhand", "belt", "arm", "blazon", "wvar"]) g[key] = P.get(key) || k[key] || (key === "shield" ? "none" : null);
    g.drape = P.get("drape") === "1";
    return g;
  }
  return { weapon: P.get("weapon") || roster[0], shield: P.get("shield") || roster[1], offhand: P.get("offhand"), belt: P.get("belt"), arm: P.get("arm"),
    blazon: P.get("blazon"), wvar: P.get("wvar"), drape: P.get("drape") === "1" };
}

const ready = (async () => {
  [S.manifest, S.bodies] = await Promise.all([getJSON(ROOT + "assets/cast/clips/manifest.json"), getJSON(ROOT + "assets/cast/bodies.json")]);
  KIT.json = await getJSON(ROOT + "assets/props/kit/kit.json").catch(() => null);      // lane "kit" (optional)
  const selB = document.getElementById("selBody"), selC = document.getElementById("selClip");
  for (const s of Object.keys(S.bodies.bodies)) selB.add(new Option(s, s));
  for (const c of Object.keys(S.manifest.clips)) selC.add(new Option(c, c));
  const slug = P.get("body") || "murmillo";
  S.gear = defaultGear(slug);
  await load(slug);
  await equip(S.gear);
  if (HELM.want) await helmet(HELM.want);
  const clip = P.get("clip") || "ss_guard_idle";
  await play(clip, { fade: 0 });
  if (P.has("t")) setTime(+P.get("t"));
  selB.value = slug; selC.value = clip;
  selB.onchange = async () => { const c = S.clipName; S.gear = defaultGear(selB.value); await load(selB.value); await equip(S.gear); if (HELM.want) await helmet(HELM.want).catch((e) => errors.push(e.message)); await play(c, { fade: 0 }); };
  selC.onchange = () => play(selC.value);
  document.getElementById("btnPause").onclick = () => { S.paused = !S.paused; setStatus(); };
  document.getElementById("rngT").oninput = (e) => { S.paused = true; setTime(+e.target.value * S.rec.seconds); setStatus(); };
  cam(S.camPreset);
  setStatus();
  return true;
})();
ready.catch((e) => { errors.push("boot: " + e.message); const el = document.getElementById("status"); if (el) el.textContent = "BOOT FAILED " + e.message; });
requestAnimationFrame(frame);

window.__CAST__ = {
  ready, errors, S, THREE,
  load: async (slug, gear) => { await load(slug); await equip(gear || defaultGear(slug)); if (HELM.want) await helmet(HELM.want); return info(); },
  helmet, helmetProbe, helmetInfo: () => HELM.info,
  show_helmet: (b = true) => { if (HELM.mount) HELM.mount.visible = b; return !!HELM.mount; },
  play, setTime, measure, info, restCheck, equip, cam, fitGround,
  setLift: (m) => { S.lift = +m || 0; applyRoot(); return S.lift; },
  pause: (b = true) => { S.paused = b; setStatus(); },
  rootMotion: (b = true) => { S.rootMotion = b; applyRoot(); },
  show: ({ weapon = true, shield = true } = {}) => {
    for (const [n, v] of [["sword_mount", weapon], ["shield_mount", shield]]) { const o = S.body.getObjectByName(n); if (o) o.visible = v; }
    return true;
  },
  render: () => { helmetSettle(); kitSync(); cam(S.camPreset); renderer.render(scene, camera); return true; },
  // lane "kit"
  kit: async (gear) => { S.gear = { ...S.gear, ...gear }; return equip(S.gear); }, kitProbe, kitInfo: () => ({ extras: KIT.info, attach: S.attach }),
  kitShow: (names = {}) => { for (const [n, v] of Object.entries(names)) { const o = S.body.getObjectByName(n) || scene.getObjectByName(n); if (o) o.visible = v; } return true; },
};
// Lane "beasts": ?beast=<file>[&beastSpecies=<name>][&beastClip=<clip>][&beastT=<s>] puts an animal next to the
// gladiator (tools/cast/beast_bench.js -> window.__CAST__.beast). Nothing changes without ?beast=.
Object.assign(window.__CAST__, { scene, camera, renderer });
if (P.has("beast")) {
  window.__CAST__.beastReady = false;
  import("./beast_bench.js").then((m) => m.install(window.__CAST__)).catch((e) => errors.push("beast: " + (e && e.message || e)));
}
