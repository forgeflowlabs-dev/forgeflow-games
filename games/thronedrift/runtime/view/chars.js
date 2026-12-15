// Thronedrift — character/enemy model loading + Actor animation wrapper.
// Heroes are Meshy auto-rigged humanoids (base.glb + armature-only clips)
// retargeted by bone name. Recipe (proven in Dungeon Forge): strip baked
// .scale tracks (idle bakes Hips scale → model shrinks on walk) and strip
// Shoulder/Arm/Hand .position tracks (they raise shoulders → permanent shrug).

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { clone as skClone } from "three/addons/utils/SkeletonUtils.js";

const _tdDraco = new DRACOLoader();
_tdDraco.setDecoderPath("assets/vendor/three/examples/jsm/libs/draco/");
_tdDraco.setDecoderConfig({ type: "js" });
const loader = new GLTFLoader();
loader.setDRACOLoader(_tdDraco);
const CACHE = {};

function load(rel) {
  if (!CACHE[rel]) CACHE[rel] = new Promise((res, rej) => loader.load(`assets/${rel}`, res, undefined, rej));
  return CACHE[rel];
}

function cleanClip(clip, name) {
  const c = clip.clone();
  c.tracks = c.tracks.filter((t) => !/\.scale$/.test(t.name) && !/(Shoulder|Arm|Hand)\.position$/.test(t.name));
  c.name = name;
  return c;
}

function prepScene(scene) {
  scene.traverse((o) => {
    if (o.isLight) { o.removeFromParent(); return; }  // GLB punctual lights tank fps
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false; }
  });
  return scene;
}

// ---------- hero + enemy libraries ---------------------------------------

const HERO_CLIPS = {
  knight: ["slash1", "slash2", "finisher", "parry", "hit", "death"],
  barbarian: ["slash1", "slash2", "finisher", "hit", "death"],
  sorceress: ["melee", "cast1", "cast2", "hit", "death"],
  rogue: ["slash1", "slash2", "finisher", "hit", "death"],
};

export async function loadHeroes(names, onProgress) {
  const out = {};
  let done = 0;
  await Promise.all(names.map(async (n) => {
    const base = await load(`chars/meshy/${n}/base.glb`);
    const anims = [];
    const add = async (rel, name) => {
      const g = await load(rel).catch(() => null);
      if (g && g.animations && g.animations[0]) { anims.push(cleanClip(g.animations[0], name)); return true; }
      return false;
    };
    if (!(await add(`chars/meshy/${n}/anim_idle.glb`, "Idle")) && base.animations[0])
      anims.push(cleanClip(base.animations[0], "Idle"));
    await add(`chars/meshy/${n}/walk_arm.glb`, "Walk");
    await add(`chars/meshy/${n}/run_arm.glb`, "Run");
    await Promise.all((HERO_CLIPS[n] || []).map((cn) => add(`chars/meshy/${n}/anim_${cn}.glb`, "C_" + cn)));
    out[n] = { scene: prepScene(base.scene), animations: anims };
    onProgress && onProgress(++done / names.length);
  }));
  return out;
}

/** static weapon props (Meshy-generated). Returns {} entries that loaded. */
export async function loadProps(names) {
  const out = {};
  await Promise.all(names.map(async (n) => {
    try {
      const g = await load(`props/${n}.glb`);
      out[n] = prepScene(g.scene);
    } catch (e) { console.warn("[chars] prop load failed:", n, e); }
  }));
  return out;
}

/**
 * Normalize a generated shaft-like prop for attachWeapon: longest bbox axis
 * rotated onto +Y, scaled to targetLen, centered so the shaft spans 0..len.
 */
export function normalizeShaftProp(scene, targetLen = 1.15) {
  const wrap = new THREE.Group();
  const inner = scene.clone(true);
  wrap.add(inner);
  const box = new THREE.Box3().setFromObject(inner);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  inner.position.sub(center);                      // center at origin
  const axes = [["x", size.x], ["y", size.y], ["z", size.z]].sort((a, b) => b[1] - a[1]);
  const longest = axes[0][0];
  if (longest === "x") inner.rotation.z = Math.PI / 2;
  else if (longest === "z") inner.rotation.x = -Math.PI / 2;
  const len = axes[0][1];
  const s = targetLen / Math.max(0.001, len);
  wrap.scale.setScalar(s);
  const inner2 = new THREE.Group();                // shift so shaft spans 0..targetLen (grip math expects +Y span)
  wrap.position.y = targetLen / 2;
  const holder = new THREE.Group();
  holder.add(wrap);
  return holder;
}

export async function loadEnemyModels(names, onProgress) {
  const out = {};
  let done = 0;
  await Promise.all(names.map(async (n) => {
    try {
      const g = await load(`enemies/${n}.glb`);
      out[n] = { scene: prepScene(g.scene), animations: g.animations || [] };
    } catch (e) { console.warn("[chars] enemy load failed:", n, e); }
    onProgress && onProgress(++done / names.length);
  }));
  return out;
}

// ---------- actor ----------------------------------------------------------

export class Actor {
  constructor(lib, { height = 1.7, tint = null } = {}) {
    this.root = new THREE.Group();                 // world transform lives here
    this.model = skClone(lib.scene);
    this.root.add(this.model);
    this.height = height;

    if (tint) this.model.traverse((o) => {
      if (o.isMesh && o.material) {
        o.material = o.material.clone();
        o.material.color && o.material.color.lerp(new THREE.Color(tint), 0.22);
      }
    });

    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {};
    for (const clip of lib.animations) this.actions[clip.name] = this.mixer.clipAction(clip);
    this.current = null;
    this._oneShot = null;
    this.armBones = findArmBones(this.model);   // Meshy humanoids only; null for creatures
    this.relaxW = 0;

    // find generic locomotion clips for library enemies (clip names vary)
    if (!this.actions.Walk) {
      for (const clip of lib.animations) {
        const n = clip.name.toLowerCase();
        if (/walk|run|move|fly/.test(n) && !this.actions.Walk) this.actions.Walk = this.mixer.clipAction(clip);
        if (/idle|stand/.test(n) && !this.actions.Idle) this.actions.Idle = this.mixer.clipAction(clip);
        if (/attack|bite|punch|hit(?!_react)/.test(n) && !this.actions.C_attack) this.actions.C_attack = this.mixer.clipAction(clip);
      }
      if (!this.actions.Idle && lib.animations[0]) this.actions.Idle = this.mixer.clipAction(lib.animations[0]);
      if (!this.actions.Walk) this.actions.Walk = this.actions.Idle;
    }

    // move-and-shoot layering: split clips into disjoint track sets so the
    // legs can keep running while the arms play an attack. Lower = hips+legs,
    // upper = everything else. Non-overlapping tracks blend cleanly at once.
    this._buildLayers();

    // --- normalize to target height, feet at y=0 -------------------------
    // Meshy/library skinned rigs: geometry bounds are bind-pose garbage and
    // Box3 ignores bone transforms — pose one frame, then measure from BONE
    // world positions (padded; bones carry no mesh volume). Static meshes
    // fall back to Box3. (Dungeon Forge poseRig recipe.)
    const probe = this.actions.Idle || Object.values(this.actions)[0];
    if (probe) { probe.play(); this.mixer.update(0.05); }
    this.model.updateMatrixWorld(true);
    let minY = Infinity, maxY = -Infinity, hasBones = false;
    const v = new THREE.Vector3();
    this.model.traverse((o) => {
      if (o.isBone) { hasBones = true; o.getWorldPosition(v); minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y); }
    });
    let srcH, groundY;
    if (hasBones) {
      srcH = Math.max(0.25, maxY - minY) * 1.25;
      groundY = Math.min(0, minY);
    } else {
      const box = new THREE.Box3().setFromObject(this.model);
      srcH = Math.max(0.2, box.max.y - box.min.y);
      groundY = box.min.y;
    }
    const s = height / srcH;
    this.model.scale.setScalar(s);
    this.model.position.y = -groundY * s;
    if (probe) probe.stop();
  }

  play(name, { fade = 0.12, timeScale = 1 } = {}) {
    const a = this.actions[name];
    if (!a || a === this.current) { if (a) a.timeScale = timeScale; return; }
    a.reset().setEffectiveTimeScale(timeScale).setEffectiveWeight(1).fadeIn(fade).play();
    if (this.current) this.current.fadeOut(fade);
    this.current = a;
  }

  /** play a combat clip once, then resume locomotion; returns clip duration/timeScale */
  playOnce(name, { timeScale = 1, fade = 0.06 } = {}) {
    const a = this.actions[name];
    if (!a) return 0.4;
    a.reset().setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true;
    a.setEffectiveTimeScale(timeScale).setEffectiveWeight(1).fadeIn(fade).play();
    if (this.current && this.current !== a) this.current.fadeOut(fade);
    this._oneShot = a; this.current = a;
    return a.getClip().duration / timeScale;
  }

  update(dt) {
    this.mixer.update(dt); if (this.hasBowRig) this.updateBowRig();
    if (this._flashT > 0) this._tickFlash(dt);
  }

  /** hit flash / status tint: emissive pulse over the whole model (lazily clones materials once per actor) */
  _ensureMats() {
    if (this._mats) return this._mats;
    this._mats = [];
    this.model.traverse((o) => {
      if (!o.isMesh || !o.material || o.userData.__tdWeapon || o.userData.__tdOutline) return;
      if (!o.material.__tdOwn) { o.material = o.material.clone(); o.material.__tdOwn = true; this._patchDissolve(o.material); }
      if (o.material.emissive) this._mats.push({ m: o.material, e: o.material.emissive.clone(), i: o.material.emissiveIntensity });
    });
    return this._mats;
  }
  /** death dissolve: noise-threshold discard with a glowing burn edge. One shared uniform set per actor, so it
   *  costs nothing until setDissolve(>0) and every enemy of a kind reuses one compiled program. */
  _patchDissolve(m) {
    if (m.__tdDis || !m.isMeshStandardMaterial) return;
    m.__tdDis = true;
    const U = this._disU || (this._disU = { uDis: { value: 0 }, uDisCol: { value: new THREE.Color(0xff6a20) } });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uDis = U.uDis; sh.uniforms.uDisCol = U.uDisCol;
      sh.vertexShader = "varying vec3 vTdP;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vTdP = transformed;");
      sh.fragmentShader = "varying vec3 vTdP; uniform float uDis; uniform vec3 uDisCol;\n" +
        "float tdH(vec3 p){return fract(sin(dot(p,vec3(12.9898,78.233,37.719)))*43758.5453);}\n" +
        "float tdN(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(tdH(i),tdH(i+vec3(1,0,0)),f.x),mix(tdH(i+vec3(0,1,0)),tdH(i+vec3(1,1,0)),f.x),f.y),mix(mix(tdH(i+vec3(0,0,1)),tdH(i+vec3(1,0,1)),f.x),mix(tdH(i+vec3(0,1,1)),tdH(i+vec3(1,1,1)),f.x),f.y),f.z);}\n" +
        sh.fragmentShader
          .replace("void main() {", "void main() {\n float tdn = tdN(vTdP*5.0)*0.7 + tdN(vTdP*15.0)*0.3; if (uDis > 0.0 && tdn < uDis) discard;")
          .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n if (uDis > 0.0) totalEmissiveRadiance += uDisCol * smoothstep(uDis + 0.07, uDis, tdn) * 1.7;");
    };
    m.customProgramCacheKey = () => "tdDis";
  }
  setDissolve(f, color) {
    this._ensureMats();
    if (!this._disU) return;
    this._disU.uDis.value = f;
    if (color != null) this._disU.uDisCol.value.set(color);
  }
  flash(strength = 1, color = 0xffffff, dur = 0.12) {
    this._flashT = Math.max(this._flashT || 0, dur); this._flashDur = dur; this._flashK = strength;
    this._flashCol = this._flashCol || new THREE.Color(); this._flashCol.set(color);
  }
  /** persistent tint (burn/frost/shock glow) — pass null to clear */
  setStatusGlow(color, k = 0.5) { this._glowCol = color == null ? null : new THREE.Color(color); this._glowK = k; if (color != null || this._mats) this._applyGlow(0); }
  _tickFlash(dt) { this._flashT = Math.max(0, this._flashT - dt); this._applyGlow(this._flashT > 0 ? this._flashK * (this._flashT / this._flashDur) : 0); }
  _applyGlow(f) {
    const mats = this._ensureMats();
    const gc = this._glowCol, fc = this._flashCol;
    for (const r of mats) {
      r.m.emissive.copy(r.e);
      let k = 1;
      if (gc && this._glowK) { r.m.emissive.lerp(gc, Math.min(1, this._glowK)); r.m.emissiveIntensity = Math.max(r.i, 0.6); }
      if (f > 0 && fc) { r.m.emissive.copy(fc); r.m.emissiveIntensity = 0.36 * f + r.i * (1 - f); }
      else if (!gc) r.m.emissiveIntensity = r.i;
    }
  }

  // ---- two-handed bow rig: a live string + nocked arrow spanning the bow
  //      tips and the DRAW hand, so archery clips read as a real bow draw ----
  attachBowRig(holder) {
    if (!holder) return;
    this._bowHolder = holder;
    const mesh = holder.children[0];
    // tip markers on the bow (mesh-local; calibrated to the limb ends)
    this._bowTop = new THREE.Object3D(); this._bowTop.position.y = 1.12;
    this._bowBot = new THREE.Object3D(); this._bowBot.position.y = 0.08;
    mesh.add(this._bowTop, this._bowBot);
    this._drawBone = this._findBone("Right", /Hand/) || this._findBone("Right", /hand|wrist/i);
    const strMat = new THREE.MeshBasicMaterial({ color: 0xeadfbe });
    this._bowSeg = [
      new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 1, 5), strMat),
      new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 1, 5), strMat),
    ];
    this._bowArrow = makeArrow(0xffc060);
    this.root.add(this._bowSeg[0], this._bowSeg[1], this._bowArrow);
    this.hasBowRig = true;
  }

  updateBowRig() {
    if (!this._drawBone) return;
    this.root.updateMatrixWorld(true);
    // STABILIZE the bow: keep it vertical (+Y up) and yawed to the character's
    // facing, so it stops tumbling with every hand-animation frame. The hand
    // still provides the grip POSITION; we only override its rotation.
    if (this._bowHolder) {
      this.root.getWorldQuaternion(_bq1);
      _be.setFromQuaternion(_bq1, "YXZ");
      _be.set(0, _be.y + Math.PI, 0);   // vertical bow, arc facing forward
      _bq2.setFromEuler(_be);
      const hb = this._bowHolder.parent;
      hb.getWorldQuaternion(_bq3);
      this._bowHolder.quaternion.copy(_bq3.invert().multiply(_bq2));
      this.root.updateMatrixWorld(true);
    }
    const top = this.root.worldToLocal(this._bowTop.getWorldPosition(_bv1));
    const bot = this.root.worldToLocal(this._bowBot.getWorldPosition(_bv2));
    const draw = this.root.worldToLocal(this._drawBone.getWorldPosition(_bv3));
    this._stretchSeg(this._bowSeg[0], top, draw);
    this._stretchSeg(this._bowSeg[1], draw, bot);
    // nocked arrow rides the draw hand, pointing FORWARD (character facing) —
    // straight through the bow grip toward the target, not at the bow center
    this._bowArrow.position.copy(draw);
    _bv5.set(0, 0, 1).applyQuaternion(_bq1);   // world forward (from stabilize step)
    this.root.getWorldQuaternion(_bq2);
    _bv5.applyQuaternion(_bq2.invert());        // → root-local forward
    this._bowArrow.quaternion.setFromUnitVectors(_bz, _bv5.normalize());
    // hide the string/arrow when face-down (death) so it doesn't float
    const show = this.model.visible;
    this._bowSeg[0].visible = this._bowSeg[1].visible = this._bowArrow.visible = show;
  }

  _stretchSeg(cyl, a, b) {
    _bv6.copy(a).add(b).multiplyScalar(0.5); cyl.position.copy(_bv6);
    _bv7.copy(b).sub(a); const len = Math.max(0.001, _bv7.length());
    cyl.scale.set(1, len, 1);
    cyl.quaternion.setFromUnitVectors(_by, _bv7.divideScalar(len));
  }

  // ---- move-and-shoot layering ----------------------------------------
  /** build lower-body loco variants + upper-body attack variants by track
   *  filtering (bone name). Silent no-op when a source clip is absent. */
  _buildLayers() {
    const LOWER = /(Hips|UpLeg|Leg|Knee|Shin|Thigh|Foot|Ankle|Toe)/i;
    const mk = (src, dst, keepLower) => {
      const a = this.actions[src];
      if (!a || this.actions[dst]) return;
      const clip = a.getClip();
      const tracks = clip.tracks.filter((t) => {
        const bone = t.name.split(".")[0];
        return keepLower ? LOWER.test(bone) : !LOWER.test(bone);
      });
      if (!tracks.length) return;
      const nc = new THREE.AnimationClip(dst, clip.duration, tracks);
      this.actions[dst] = this.mixer.clipAction(nc);
    };
    mk("Idle", "Idle__L", true);
    mk("Walk", "Walk__L", true);
    mk("Run", "Run__L", true);
    for (const name of Object.keys(this.actions)) {
      if (name.startsWith("C_") && !name.endsWith("__U")) mk(name, name + "__U", false);
    }
    this._lowerLoop = null; this._layered = false;
  }

  /** returns true if this actor can layer the given attack over locomotion */
  canLayer(attackName) { return !!this.actions[attackName + "__U"]; }

  /** lower loco (hips+legs) + upper attack (torso+arms), played together */
  playLayered(attackName, locoName, { timeScale = 1, fade = 0.05, lowerTS = 1 } = {}) {
    const upper = this.actions[attackName + "__U"];
    const lower = this.actions[locoName + "__L"];
    if (!upper || !lower) return this.playOnce(attackName, { timeScale, fade });
    this._setLower(lower, lowerTS, fade);
    if (this.current) { this.current.fadeOut(fade); this.current = null; }
    upper.reset().setLoop(THREE.LoopOnce, 1); upper.clampWhenFinished = true;
    upper.setEffectiveTimeScale(timeScale).setEffectiveWeight(1).fadeIn(fade).play();
    this._oneShot = upper; this._layered = true;
    return upper.getClip().duration / timeScale;
  }

  /** keep the layered legs alive + retimed while the upper attack clamps */
  updateLower(locoName, lowerTS) {
    const lower = this.actions[locoName + "__L"];
    if (lower) this._setLower(lower, lowerTS, 0.1);
  }

  _setLower(lower, ts, fade) {
    if (this._lowerLoop !== lower) {
      if (this._lowerLoop) this._lowerLoop.fadeOut(fade);
      lower.reset().setEffectiveWeight(1).fadeIn(fade).play();
      this._lowerLoop = lower;
    }
    lower.setEffectiveTimeScale(ts);
  }

  /** drop the layered lower loop and return to single-clip playback */
  clearLayer(fade = 0.1) {
    if (this._lowerLoop) { this._lowerLoop.fadeOut(fade); this._lowerLoop = null; }
    this._layered = false;
  }

  /**
   * Per-frame arm relax + procedural gait swing (Dungeon Forge recipe).
   * Meshy auto-rigged every clip in an A-pose — idle/walk/run all fling the
   * arms outward, which reads as "broken". Pull the arms down EVERY frame,
   * fading to 0 while combat one-shots play so swing clips run unmodified.
   * Call AFTER mixer.update().
   */
  updateRelax(dt, target, moving, sprint) {
    if (!this.armBones) return;
    this.relaxW += (target - this.relaxW) * Math.min(1, dt * 12);
    if (this.relaxW <= 0.02) return;
    this.model.updateMatrixWorld(true);
    relaxArms(this.armBones, this.relaxW);
    if (moving) {
      this.gait = (this.gait || 0) + dt * (sprint ? 12.5 : 8.5);
      const sw = Math.sin(this.gait) * (sprint ? 0.6 : 0.42) * this.relaxW;
      this.root.getWorldQuaternion(_gq);
      _swingAxis.set(1, 0, 0).applyQuaternion(_gq); // world right-vector
      const b = this.armBones;
      b.rArm.rotateOnWorldAxis(_swingAxis, sw); b.rArm.updateMatrixWorld(true);
      b.lArm.rotateOnWorldAxis(_swingAxis, -sw); b.lArm.updateMatrixWorld(true);
      b.rFore.rotateOnWorldAxis(_swingAxis, sw * 0.35);
      b.lFore.rotateOnWorldAxis(_swingAxis, -sw * 0.35);
    }
  }

  _findBone(side, rx) {
    let bone = null;
    this.model.traverse((o) => { if (!bone && o.isBone && o.name.includes(side) && rx.test(o.name)) bone = o; });
    return bone;
  }

  /**
   * Grip a +Y-shafted weapon in the fist (DF _gripMount): place its grip point
   * at the hand, cancel the bone's TRUE world scale (Meshy armatures bind at
   * ~0.01 — countering only the model normalization leaves props ~100× small),
   * and orient the shaft along cfg.rest from the hand bone's real world basis,
   * computed at the posed idle stance so it follows every animation.
   */
  attachWeapon(mesh, side, cfg) {
    const bone = this._findBone(side, /Hand/) || this._findBone(side, /hand|wrist/i);
    if (!bone) { this.root.add(mesh); return null; }
    // snapshot the hand basis at the AUTHORED idle pose (settled mid-clip) —
    // the idle clip is what plays at rest, so the grip must be computed there.
    // (No relaxArms here: relax now only runs during walk/run.)
    if (this.actions.Idle) { this.actions.Idle.reset().play(); this.mixer.update(cfg.poseT ?? 0.35); }
    this.model.updateMatrixWorld(true);
    mesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(mesh);
    const h = Math.max(0.001, box.max.y - box.min.y);
    mesh.position.y -= box.min.y + h * (cfg.gripFrac ?? 0.2);   // grip → holder origin
    if (cfg.roll) mesh.rotation.y = cfg.roll;                   // spin about the shaft (bow arc facing, edge alignment)
    const counter = boneCounterScale(bone);
    const holder = new THREE.Group();
    holder.scale.setScalar(counter * (cfg.scale || 1));
    // hand-bone origin = wrist joint; push the grip into the palm along the
    // bone's local axis (scaled back up into bone-local units)
    holder.position.y = (cfg.palm ?? 0.1) * counter;
    holder.add(mesh);
    bone.add(holder);
    this.model.updateMatrixWorld(true);
    bone.getWorldQuaternion(_gq);                                // hand world orientation
    _gv.fromArray(cfg.rest).normalize();                         // desired shaft dir
    _gq2.setFromUnitVectors(_gy, _gv);                           // +Y → rest (world)
    holder.quaternion.copy(_gq.invert().multiply(_gq2));         // → bone local
    return holder;
  }

  /** strap a shield to the left hand (counter-scaled holder, DF offsets) */
  attachShield(mesh) {
    const bone = this._findBone("Left", /Hand/) || this._findBone("Left", /hand|wrist/i);
    if (!bone) { this.root.add(mesh); return null; }
    const holder = new THREE.Group();
    holder.scale.setScalar(boneCounterScale(bone));
    mesh.position.set(0, 0.12, 0.03);
    holder.add(mesh);
    bone.add(holder);
    return holder;
  }

  /** inverted-hull silhouette outline (skinned or static meshes; weapons skipped). worldW is in world units. */
  addOutline(color = 0x0a0610, worldW = 0.028) {
    if (this._outlines) { for (const o of this._outlines) o.material.color.set(color); return; }
    this._outlines = [];
    // The offset is applied in each mesh's OWN object space, so the width must be divided by that mesh's real
    // world scale (rigs whose meshes sit under a 100x Armature node would otherwise get a 100x-thick black shell
    // - a huge black blob around the Vulkar boss). One shared material per distinct scale.
    this.model.updateMatrixWorld(true);
    const mats = new Map(), _ws = new THREE.Vector3(), _wq = new THREE.Quaternion(), _wp = new THREE.Vector3();
    const matFor = (w) => {
      const key = w.toPrecision(4);
      let mat = mats.get(key);
      if (mat) return mat;
      mat = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide, fog: true });
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uOutW = { value: w };
        sh.vertexShader = sh.vertexShader.replace("void main() {", "uniform float uOutW;" + String.fromCharCode(10) + "void main() {")
          .replace("#include <skinning_vertex>", `#include <skinning_vertex>
          #ifdef USE_SKINNING
            transformed += normalize(objectNormal) * uOutW;
          #else
            transformed += normalize(normal) * uOutW;
          #endif`);
      };
      mat.customProgramCacheKey = () => "td-outline";
      mats.set(key, mat);
      return mat;
    };
    const targets = [];
    this.model.traverse((o) => { if ((o.isSkinnedMesh || o.isMesh) && !o.userData.__tdOutline && o.geometry && o.geometry.attributes.normal) targets.push(o); });
    for (const o of targets) {
      // skip weapon/prop meshes hanging off bones (they are plain Meshes under a Bone)
      if (!o.isSkinnedMesh && o.parent && o.parent.isBone) continue;
      o.matrixWorld.decompose(_wp, _wq, _ws);
      const mat = matFor(worldW / Math.max(1e-4, _ws.x));
      let om;
      if (o.isSkinnedMesh) { om = new THREE.SkinnedMesh(o.geometry, mat); om.bind(o.skeleton, o.bindMatrix); }
      else om = new THREE.Mesh(o.geometry, mat);
      om.position.copy(o.position); om.quaternion.copy(o.quaternion); om.scale.copy(o.scale);
      om.userData.__tdOutline = true; om.frustumCulled = false; om.castShadow = false;
      o.parent.add(om); this._outlines.push(om);
    }
    this._outlineMats = [...mats.values()];
  }
  removeOutline() { if (!this._outlines) return; for (const o of this._outlines) o.removeFromParent(); this._outlines = null; }

  dispose() {
    this.mixer.stopAllAction();
    this.root.removeFromParent();
    if (this._outlineMats) for (const m of this._outlineMats) m.dispose();
  }
}

// ---------- Meshy rig helpers (ported from Dungeon Forge assets.js) ---------

const _gq = new THREE.Quaternion(), _gq2 = new THREE.Quaternion();
const _gv = new THREE.Vector3(), _gy = new THREE.Vector3(0, 1, 0);
const _swingAxis = new THREE.Vector3();
const _bv1 = new THREE.Vector3(), _bv2 = new THREE.Vector3(), _bv3 = new THREE.Vector3();
const _bv4 = new THREE.Vector3(), _bv5 = new THREE.Vector3(), _bv6 = new THREE.Vector3(), _bv7 = new THREE.Vector3();
const _by = new THREE.Vector3(0, 1, 0), _bz = new THREE.Vector3(0, 0, 1);
const _bq1 = new THREE.Quaternion(), _bq2 = new THREE.Quaternion(), _bq3 = new THREE.Quaternion();
const _be = new THREE.Euler();
const _rp1 = new THREE.Vector3(), _rp2 = new THREE.Vector3(), _rt = new THREE.Vector3();
const _rq1 = new THREE.Quaternion(), _rq2 = new THREE.Quaternion(), _rq3 = new THREE.Quaternion();

/** Cancel a bone's ACTUAL world scale (Meshy armatures bind bones at ~0.01). */
function boneCounterScale(bone) {
  bone.matrixWorld.decompose(_rp1, _rq1, _rt);
  return 1 / Math.max(1e-5, _rt.x);
}

/** Cache the six arm-chain bones (by Meshy rig name) for relaxArms(). */
export function findArmBones(root) {
  const b = {};
  root.traverse((o) => {
    if (!o.isBone) return;
    switch (o.name) {
      case "RightArm": b.rArm = o; break;
      case "RightForeArm": b.rFore = o; break;
      case "RightHand": b.rHand = o; break;
      case "LeftArm": b.lArm = o; break;
      case "LeftForeArm": b.lFore = o; break;
      case "LeftHand": b.lHand = o; break;
    }
  });
  return (b.rArm && b.lArm) ? b : null;
}

function _relaxOne(arm, fore, tx, ty, tz, blend) {
  if (!arm || !fore) return;
  arm.getWorldPosition(_rp1); fore.getWorldPosition(_rp2);
  _rp2.sub(_rp1); if (_rp2.lengthSq() < 1e-8) return;
  _rp2.normalize(); _rt.set(tx, ty, tz).normalize();
  _rq1.setFromUnitVectors(_rp2, _rt);        // world-space correction (current → target dir)
  arm.getWorldQuaternion(_rq2);
  _rq1.multiply(_rq2);                        // new desired world quat
  arm.parent.getWorldQuaternion(_rq3);
  _rq3.invert().multiply(_rq1);               // → local space of the arm bone
  arm.quaternion.slerp(_rq3, blend);
  arm.updateMatrixWorld(true);
}

/** Force the arms to hang relaxed at the sides (amount 0..1 blends). */
export function relaxArms(b, amount) {
  if (!b) return;
  const a = amount == null ? 1 : Math.max(0, Math.min(1, amount));
  if (a <= 0) return;
  _relaxOne(b.rArm, b.rFore, -0.28, -1, 0.02, 0.92 * a);
  _relaxOne(b.lArm, b.lFore, 0.28, -1, 0.02, 0.92 * a);
  _relaxOne(b.rFore, b.rHand, -0.08, -1, 0.05, 0.85 * a);
  _relaxOne(b.lFore, b.lHand, 0.08, -1, 0.05, 0.85 * a);
}

// ---------- weapon props (thronedrift styling: crimson / steel / gold) -------

const steel = () => new THREE.MeshStandardMaterial({ color: 0xc8ccd8, metalness: 0.85, roughness: 0.3 });
const gold = () => new THREE.MeshStandardMaterial({ color: 0xe8b83a, metalness: 0.95, roughness: 0.25 });
const ember = () => new THREE.MeshStandardMaterial({ color: 0xff5a2a, emissive: 0xff3a10, emissiveIntensity: 1.6 });
const wood = () => new THREE.MeshStandardMaterial({ color: 0x4a2e1a, roughness: 0.9 });

export function makeGreatblade() {
  const g = new THREE.Group();
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.55, 8), wood()); grip.position.y = 0.15;
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.1), gold()); guard.position.y = 0.46;
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.5, 0.045), steel()); blade.position.y = 1.24;
  const edge = new THREE.Mesh(new THREE.ConeGeometry(0.115, 0.3, 4), steel()); edge.scale.z = 0.28; edge.position.y = 2.06; edge.rotation.y = Math.PI / 4;
  const core = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.4, 0.055), ember()); core.position.y = 1.24;
  const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), gold()); pommel.position.y = -0.14;
  g.add(grip, guard, blade, edge, core, pommel);
  return g;
}

export function makeSword() {
  const g = new THREE.Group();
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.26, 8), wood()); grip.position.y = 0.08;
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.045, 0.07), gold()); guard.position.y = 0.24;
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.95, 0.03), steel()); blade.position.y = 0.75;
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.18, 4), steel()); tip.scale.z = 0.3; tip.position.y = 1.31; tip.rotation.y = Math.PI / 4;
  g.add(grip, guard, blade, tip);
  return g;
}

export function makeShield() {
  const g = new THREE.Group();
  const face = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.05, 24),
    new THREE.MeshStandardMaterial({ color: 0x7a1f1a, metalness: 0.55, roughness: 0.45 }));
  face.rotation.x = Math.PI / 2;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.03, 8, 28), gold());
  const boss = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), gold()); boss.position.z = 0.05;
  const sig = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.018, 6, 20), ember()); sig.position.z = 0.04;
  g.add(face, rim, boss, sig);
  g.rotation.y = Math.PI / 2;
  return g;
}

export function makeBow() {
  const g = new THREE.Group();
  const limb = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.024, 8, 24, Math.PI * 0.85), wood());
  limb.rotation.z = -Math.PI * 0.925;   // arc symmetric about the string (+Y)
  const stringMat = new THREE.MeshBasicMaterial({ color: 0xf2e8c8 });
  const str = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.92, 4), stringMat);
  const tipA = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), gold()); tipA.position.y = 0.46;
  const tipB = tipA.clone(); tipB.position.y = -0.46;
  g.add(limb, str, tipA, tipB);
  return g;
}

/** real arrow (shaft + steel head + fletching), built along +Z for lookAt flight */
export function makeArrow(tint = 0xffc060) {
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.72, 6),
    new THREE.MeshBasicMaterial({ color: 0x8a5c30 }));
  shaft.rotation.x = Math.PI / 2;
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.16, 6),
    new THREE.MeshBasicMaterial({ color: 0xd8dce8 }));
  head.rotation.x = Math.PI / 2; head.position.z = 0.42;
  const fMat = new THREE.MeshBasicMaterial({ color: tint, side: THREE.DoubleSide });
  for (let i = 0; i < 3; i++) {
    const f = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.16), fMat);
    f.position.z = -0.3;
    f.rotation.z = (i / 3) * Math.PI * 2;
    f.rotation.x = 0.25;
    g.add(f);
  }
  g.add(shaft, head);
  return g;
}

/** spinning blade-trail ring for Whirlwind (additive arc sweep, spun by the sim) */
export function makeSpinTrail(color = 0xff5a3a) {
  const g = new THREE.Group();
  const mk = (rad, h, op) => {
    const geo = new THREE.CylinderGeometry(rad, rad, h, 40, 1, true, 0, Math.PI * 1.35);
    const mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: op, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    return new THREE.Mesh(geo, mat);
  };
  const outer = mk(2.9, 0.5, 0.55); outer.position.y = 1.0;
  const inner = mk(2.1, 0.32, 0.35); inner.position.y = 1.15; inner.rotation.y = Math.PI * 0.8;
  const gold = mk(3.1, 0.14, 0.7); gold.material.color = new THREE.Color(0xffd24a); gold.position.y = 0.95;
  g.add(outer, inner, gold);
  return g;
}

/** one-shot crescent swipe arc (2H swings / sword strikes) — sim fades+sweeps it */
export function makeSwipeArc(color = 0xff5a3a, radius = 2.6, arc = 2.4) {
  const geo = new THREE.RingGeometry(radius * 0.45, radius, 28, 1, -arc / 2, arc);
  const mat = new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0.85, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const m = new THREE.Mesh(geo, mat);
  m.rotation.x = -Math.PI / 2;
  return m;
}

export function makeStaff() {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, 1.55, 8), wood()); pole.position.y = 0.5;
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 12),
    new THREE.MeshStandardMaterial({ color: 0x9a5dff, emissive: 0x8a4dff, emissiveIntensity: 2.6 }));
  orb.position.y = 1.36;
  const cage = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.02, 8, 20), gold()); cage.position.y = 1.36;
  const cage2 = cage.clone(); cage2.rotation.x = Math.PI / 2;
  g.add(pole, orb, cage, cage2);
  return g;
}
