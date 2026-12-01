// Evaluated INSIDE the running game page (tools/cast/bake_ui.mjs injects it).
// Renders interface art from the game's own files, with the game's own loaders:
//   bust(spec)    head-and-shoulders of a gladiator type: his body, his helmet
//                 (when his kit has the galea), his weapon and shield, posed in
//                 his guard idle by the real clip driver (view/cast.js)
//   item(spec)    one weapon / shield / helmet / armour piece, as the shop sells it
//   emblem(spec)  a single-colour profile silhouette (alpha only) of a helmet or a
//                 weapon, used through CSS mask-image as the armatura emblem
//   beast(spec)   head-and-shoulders of a venatio beast (view/actors.js loadBeast)
// Every function returns a data: URL; the node side writes the file.
// A separate WebGLRenderer (own canvas, ACES tone mapping, an in-page studio
// environment) so nothing of the live game's renderer state is touched.
(() => {
  if (window.__UIBAKE__) return "already";
  const B = window.__UIBAKE__ = {};
  const R = "/games/colosseum/runtime/";
  let THREE, C, W, EQ, A, renderer, envTex, ready;

  B.init = async () => {
    if (ready) return ready;
    THREE = await import("three");
    C = await import(R + "view/cast.js");
    W = await import(R + "data/weapons.js");
    EQ = await import(R + "view/equipment.js");
    A = await import(R + "view/actors.js");
    const cv = document.createElement("canvas");
    cv.width = 512; cv.height = 512;
    renderer = new THREE.WebGLRenderer({ canvas: cv, alpha: true, antialias: true, preserveDrawingBuffer: true, premultipliedAlpha: false });
    renderer.setPixelRatio(1);
    renderer.setSize(512, 512, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setClearColor(0x000000, 0);
    // Studio environment: a warm dome over a dark floor with two soft cards,
    // so bronze and iron have something to reflect (no file needed).
    const es = new THREE.Scene();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      vertexShader: "varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: "varying vec3 vP; void main(){ float h = normalize(vP).y; vec3 top = vec3(0.95,0.82,0.62); vec3 mid = vec3(0.36,0.27,0.19); vec3 bot = vec3(0.05,0.04,0.03); vec3 c = h > 0.0 ? mix(mid, top, pow(h, 0.7)) : mix(mid, bot, pow(-h, 0.5)); gl_FragColor = vec4(c * 0.85, 1.0); }",
    }));
    es.add(dome);
    const card = (x, y, z, w, h, col) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); es.add(m); };
    card(-5, 5, 5, 4, 3, new THREE.Color(3.2, 2.7, 2.0));   // key softbox
    card(6, 3, -5, 3, 4, new THREE.Color(1.6, 1.4, 1.1));   // rim softbox
    const pm = new THREE.PMREMGenerator(renderer);
    envTex = pm.fromScene(es, 0.03).texture;
    pm.dispose();
    ready = true;
    return { three: THREE.REVISION };
  };

  function studio(scene, { key = 3.2, rim = 2.6, fill = 0.5 } = {}) {
    scene.environment = envTex;
    scene.environmentIntensity = 0.55;
    const k = new THREE.DirectionalLight(0xffe2bc, key); k.position.set(-1.6, 2.4, 2.6); scene.add(k);
    const r = new THREE.DirectionalLight(0xffc27a, rim); r.position.set(2.2, 1.6, -2.4); scene.add(r);
    const f = new THREE.DirectionalLight(0x9fb4d8, fill); f.position.set(2.0, 0.2, 2.0); scene.add(f);
    scene.add(new THREE.HemisphereLight(0x7a6a55, 0x1a120c, 0.35));
  }

  /** Render the scene; downsample 512 -> size on a 2D canvas (supersampled). */
  function snap(scene, cam, size = 256, { silhouette = false, type = "image/webp", q = 0.9 } = {}) {
    renderer.render(scene, cam);
    const out = document.createElement("canvas");
    out.width = size; out.height = size;
    const ctx = out.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(renderer.domElement, 0, 0, size, size);
    if (silhouette) {
      // keep alpha only, ink it white (CSS tints it)
      const d = ctx.getImageData(0, 0, size, size);
      for (let i = 0; i < d.data.length; i += 4) { d.data[i] = d.data[i + 1] = d.data[i + 2] = 255; }
      ctx.putImageData(d, 0, 0);
      return out.toDataURL("image/png");
    }
    return out.toDataURL(type, q);
  }

  const fakeFighter = (o) => ({ id: "bake", phase: "idle", vx: 0, vz: 0, running: false, stamina: 100, blocking: false,
    swingSeq: 0, hitStop: 0, speed: 0, netCd: 0, netWindupT: 0, alive: true, hp: 100, maxHp: 100, ...o });

  /** A posed actor for an armatura (helmet only when `galea`). */
  async function actorFor({ armatura, weapon, shield, armour, isPlayer = false, relaxed = false, settle = 1.4 }) {
    const a = W.ARMATURAE[armatura] || W.ARMATURAE.murmillo;
    const spec = { armaturaId: armatura, weaponId: weapon !== undefined ? weapon : a.weapon, shieldId: shield !== undefined ? shield : a.shield, armour: armour !== undefined ? armour : a.armour, isPlayer };
    await C.ensureCastSpecs([spec]);
    const f = fakeFighter({ ...spec, running: relaxed });
    const actor = C.spawnCastActor(f);
    if (!actor) throw new Error("no cast actor for " + armatura);
    const dt = 1 / 30;
    for (let t = 0; t < settle; t += dt) { actor.drive(f, dt); actor.update(dt, 0); }
    actor.root.updateMatrixWorld(true);
    return actor;
  }

  // body: render this armatura's portrait on another type's body (the
  // paegniarius has no body of his own and would otherwise be the murmillo's
  // face, i.e. the player's: two identical men on the vs card)
  // player: the player's own body (view/cast.js PLAYER_BODY, since 2026-12-01
  // the same bare body whatever he wears), with the galea fitted to it unless bare
  B.bust = async ({ armatura, bare = false, relaxed = true, yaw = -0.42, size = 256, frame = 1.0, kit = false, body = null, player = false }) => {
    await B.init();
    const a = W.ARMATURAE[armatura] || W.ARMATURAE.murmillo;
    const armour = player ? (bare ? [] : ["galea"]) : bare ? (a.armour || []).filter((x) => x !== "galea") : a.armour;
    // A portrait, not a guard: no shield in front of the face, no blade across it.
    const actor = await actorFor({ armatura: body || armatura, armour: body ? [] : armour, relaxed, isPlayer: !!player, weapon: kit ? undefined : null, shield: kit ? undefined : "none" });
    const scene = new THREE.Scene();
    studio(scene);
    scene.add(actor.root);
    actor.root.updateMatrixWorld(true);
    const head = actor.bones.get("mixamorigHead");
    const neck = actor.bones.get("mixamorigNeck") || head;
    const hp = new THREE.Vector3().setFromMatrixPosition(head.matrixWorld);
    const np = new THREE.Vector3().setFromMatrixPosition(neck.matrixWorld);
    // the head's facing: body faces +Z; turn the camera round to his right
    // head-and-shoulders: crest to mid-chest (~0.75 m) in a 24 deg lens
    const big = armatura === "minotaur" ? 1.3 : 1;
    const helmed = !!(actor.kit && actor.kit.helmet);
    const target = new THREE.Vector3(hp.x, hp.y + (helmed ? 0.05 : -0.04) * big, hp.z);
    const dist = (helmed ? 1.95 : 1.75) * frame * big;
    const cam = new THREE.PerspectiveCamera(24, 1, 0.05, 20);
    cam.position.set(target.x + Math.sin(yaw) * dist, target.y + 0.06, target.z + Math.cos(yaw) * dist);
    cam.lookAt(target);
    const url = snap(scene, cam, size);
    scene.remove(actor.root);
    try { actor.dispose(); } catch (e) { /* */ }
    return url;
  };

  /** The mesh the kit hung on a posed actor, cloned out, centred and laid flat. */
  function pieceFrom(actor, which) {
    const k = actor.kit || {};
    const holder = which === "weapon" ? k.weapon && k.weapon.holder
      : which === "shield" ? (k.shield && (k.shield.holder || k.shield))
      : which === "helmet" ? k.helmet && k.helmet.holder
      : which === "offhand" ? k.offhand && (k.offhand.holder || k.offhand)
      : which === "arm" ? k.arm && k.arm.holder : null;
    if (!holder) return null;
    const g = new THREE.Group();
    for (const c of holder.children) {
      if (c.name === "cast_tip") continue;
      const cl = c.clone(true);
      cl.position.set(0, 0, 0); cl.quaternion.identity();
      if (which === "shield" && c.scale) cl.scale.copy(c.scale);
      g.add(cl);
    }
    return g;
  }

  function frameObject(scene, obj, { dir = [0.35, 0.25, 1], fov = 22, pad = 1.12 } = {}) {
    scene.add(obj);
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    const c = box.getCenter(new THREE.Vector3());
    obj.position.sub(c);
    obj.updateMatrixWorld(true);
    const sphere = new THREE.Box3().setFromObject(obj).getBoundingSphere(new THREE.Sphere());
    const cam = new THREE.PerspectiveCamera(fov, 1, 0.01, 50);
    const d = (sphere.radius * pad) / Math.sin(THREE.MathUtils.degToRad(fov / 2));
    const v = new THREE.Vector3(...dir).normalize();
    cam.position.copy(v.multiplyScalar(d));
    cam.lookAt(0, 0, 0);
    return cam;
  }

  /**
   * spec.kind: weapon | shield | helmet | manica | ocreae | lorica | subligaculum
   * spec.id: sim id (weapon / shield id; helmet: armatura slug)
   */
  /**
   * A close crop of one body part of a gladiator body (the armour that is
   * painted into the body files: the murmillo's manica, his greave, a belt and
   * loincloth). bone: mixamo bone name; span: metres of frame height.
   */
  B.crop = async ({ armatura, bone, bone2 = null, span = 0.5, yaw = -0.5, pitch = 0.0, size = 256, roll = 0, fade = 0, at = 0.5, exposure = 0 }) => {
    await B.init();
    const actor = await actorFor({ armatura, weapon: null, shield: "none", armour: [], relaxed: true });
    const scene = new THREE.Scene();
    studio(scene, { key: 3.4, rim: 3.0, fill: 0.7 });
    scene.add(actor.root);
    actor.root.updateMatrixWorld(true);
    const b1 = actor.bones.get(bone);
    if (!b1) throw new Error("no bone " + bone + " in " + [...actor.bones.keys()].slice(0, 30).join(","));
    const p1 = new THREE.Vector3().setFromMatrixPosition(b1.matrixWorld);
    const b2 = bone2 && actor.bones.get(bone2);
    const target = b2 ? p1.clone().lerp(new THREE.Vector3().setFromMatrixPosition(b2.matrixWorld), at) : p1;
    const fov = 24, dist = (span / 2) / Math.tan(THREE.MathUtils.degToRad(fov / 2));
    const cam = new THREE.PerspectiveCamera(fov, 1, 0.02, 20);
    cam.position.set(target.x + Math.sin(yaw) * Math.cos(pitch) * dist, target.y + Math.sin(pitch) * dist, target.z + Math.cos(yaw) * Math.cos(pitch) * dist);
    cam.lookAt(target);
    if (roll) cam.rotateZ(roll);
    const ex0 = renderer.toneMappingExposure;
    if (exposure) renderer.toneMappingExposure = exposure;
    let url = snap(scene, cam, size);
    renderer.toneMappingExposure = ex0;
    if (fade) {
      // a soft round fade to transparent: the piece reads as an object on the
      // card's own ground, not as a photograph cut out of a body
      const img = new Image();
      await new Promise((res) => { img.onload = res; img.src = url; });
      const c2 = document.createElement("canvas"); c2.width = c2.height = size;
      const x = c2.getContext("2d");
      x.drawImage(img, 0, 0);
      x.globalCompositeOperation = "destination-in";
      const g = x.createRadialGradient(size / 2, size / 2, size * fade * 0.55, size / 2, size / 2, size * fade);
      g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(1, "rgba(0,0,0,0)");
      x.fillStyle = g; x.fillRect(0, 0, size, size);
      url = c2.toDataURL("image/webp", 0.9);
    }
    scene.remove(actor.root);
    try { actor.dispose(); } catch (e) { /* */ }
    return url;
  };

  /**
   * A pole weapon is 2-3 m long: framed whole in a square it is a hairline.
   * tip = the fraction of its length nearest the point to frame (0.36 = the
   * head and the top of the shaft; the shaft runs out of the corner).
   * The weapon lies on the icon diagonal with its point up-right.
   */
  function frameTip(scene, obj, tip, { fov = 22, pad = 1.04 } = {}) {
    scene.add(obj);
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    const c = box.getCenter(new THREE.Vector3());
    obj.position.sub(c);
    obj.updateMatrixWorld(true);
    const sz = box.getSize(new THREE.Vector3());
    const L = Math.hypot(sz.x, sz.y);
    const axis = new THREE.Vector3(sz.x, sz.y, 0).normalize();       // up-right
    const target = axis.clone().multiplyScalar(L * (0.5 - tip / 2));
    const r = (L * tip / 2) * pad;
    const cam = new THREE.PerspectiveCamera(fov, 1, 0.01, 50);
    const d = r / Math.sin(THREE.MathUtils.degToRad(fov / 2));
    cam.position.copy(target).add(new THREE.Vector3(0.12, 0.08, 1).normalize().multiplyScalar(d));
    cam.lookAt(target);
    return cam;
  }

  B.item = async ({ kind, id, arm = "murmillo", size = 256, silhouette = false, rot = null, dir = null, tip = 0 }) => {
    await B.init();
    const scene = new THREE.Scene();
    studio(scene, { key: 3.4, rim: 3.0, fill: 0.7 });
    let obj = null;
    if (kind === "weapon") {
      const actor = await actorFor({ armatura: arm, weapon: id, shield: "none", armour: [], isPlayer: arm === "murmillo", settle: 0.1 });
      obj = pieceFrom(actor, "weapon");
      if (id === "dimachaerus") {
        // the pair, crossed at the forte
        const two = new THREE.Group();
        const a1 = new THREE.Group(), a2 = new THREE.Group();
        a1.add(obj); a2.add(obj.clone(true));
        a1.rotation.z = -0.62; a2.rotation.z = 0.62;
        a1.position.x = -0.06; a2.position.x = 0.06;
        two.add(a1); two.add(a2); obj = two;
      } else obj.rotation.z = -0.78;      // lie the blade on the diagonal
      try { actor.dispose(); } catch (e) { /* */ }
    } else if (kind === "armblade") {
      const actor = await actorFor({ armatura: "scissor", settle: 0.1 });
      obj = pieceFrom(actor, "arm");
      if (obj) obj.rotation.z = -0.78;
      try { actor.dispose(); } catch (e) { /* */ }
    } else if (kind === "shield") {
      const actor = await actorFor({ armatura: "murmillo", weapon: "gladius", shield: id, armour: [], isPlayer: true, settle: 0.1 });
      obj = pieceFrom(actor, "shield");
      try { actor.dispose(); } catch (e) { /* */ }
    } else if (kind === "helmet") {
      const arm = id || "murmillo";
      const actor = await actorFor({ armatura: arm, armour: ["galea"], settle: 0.1 });
      obj = pieceFrom(actor, "helmet");
      try { actor.dispose(); } catch (e) { /* */ }
    } else if (kind === "manica") obj = EQ.makeManica();
    else if (kind === "ocreae") { obj = new THREE.Group(); const l = EQ.makeOcrea(), r = EQ.makeOcrea(); l.position.x = -0.07; r.position.x = 0.07; obj.add(l); obj.add(r); }
    else if (kind === "lorica") {
      const P = await import(R + "view/props.js");
      await P.preloadProps();
      obj = P.makeProp("lorica_musculata", { scaleToWidth: 0.42 }) || EQ.makeLorica();
    }
    else if (kind === "subligaculum") obj = EQ.makeSubligaculum();
    if (!obj) throw new Error(`no object for ${kind}:${id}`);
    if (rot) obj.rotation.set(rot[0], rot[1], rot[2]);
    const wrap = new THREE.Group(); wrap.add(obj);
    if (silhouette) wrap.traverse((o) => { if (o.isMesh) o.material = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }); });
    const cam = tip > 0 ? frameTip(scene, wrap, tip) : frameObject(scene, wrap, { dir: dir || (kind === "helmet" ? (silhouette ? [-1, 0.02, 0] : [-0.6, 0.18, 1]) : kind === "shield" ? [0.25, 0.15, 1] : [0.18, 0.12, 1]), pad: silhouette ? 1.0 : 1.08 });
    const url = snap(scene, cam, size, { silhouette });
    return url;
  };

  B.beast = async ({ id, file, size = 256, yaw = -0.7, clip = null, lead = -0.12, far = 1.55 }) => {
    await B.init();
    const lib = await A.loadBeast(file, { keepPBR: true });
    const root = lib.scene ? (await import("three/addons/utils/SkeletonUtils.js")).clone(lib.scene) : lib.clone(true);
    const scene = new THREE.Scene();
    studio(scene);
    scene.add(root);
    // idle pose: the first clip whose name says idle
    const clips = lib.animations || lib.clips || [];
    const idle = clips.find((c) => /idle/i.test(c.name)) || clips[0];
    if (idle) { const mx = new THREE.AnimationMixer(root); mx.clipAction(idle).play(); mx.update(0.6); }
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const size3 = box.getSize(new THREE.Vector3());
    // head end: the beast faces +Z (bout convention); take the front third
    let headB = null;
    root.traverse((o) => { if (!headB && o.isBone && /head/i.test(o.name) && !/end|top|nub/i.test(o.name)) headB = o; });
    const front = headB ? new THREE.Vector3().setFromMatrixPosition(headB.matrixWorld)
      : new THREE.Vector3((box.min.x + box.max.x) / 2, box.min.y + size3.y * 0.72, box.max.z - size3.z * 0.2);
    // which way the head looks: from the body centre to the head, flattened
    const ctr = box.getCenter(new THREE.Vector3());
    const fwd = new THREE.Vector3(front.x - ctr.x, 0, front.z - ctr.z).normalize();
    const side = new THREE.Vector3(fwd.z, 0, -fwd.x);
    const cam = new THREE.PerspectiveCamera(26, 1, 0.05, 50);
    const dist = size3.y * far;
    const dir = fwd.clone().multiplyScalar(Math.cos(yaw)).add(side.clone().multiplyScalar(Math.sin(yaw))).normalize();
    const aim = front.clone().add(new THREE.Vector3(0, -size3.y * 0.08, 0)).add(fwd.clone().multiplyScalar(size3.y * lead));
    cam.position.copy(aim).add(dir.multiplyScalar(dist)).add(new THREE.Vector3(0, size3.y * 0.06, 0));
    cam.lookAt(aim);
    return { url: snap(scene, cam, size), head: headB && headB.name, clips: clips.map((c) => c.name).slice(0, 8) };
  };
  return "ok";
})();
