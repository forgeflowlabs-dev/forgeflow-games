/**
 * Dungeon Forge — runtime/3d/escape.js
 * ESCAPE MODE: renders the active floor of the dungeon, drives the headless
 * escape sim from player input (pointer-lock mouse look + WASD), third-person
 * chase camera with a first-person toggle, animated player characters and
 * enemies, doors/chests/keys/traps/portal visuals, and multiplayer co-op
 * (own player broadcast; host-fed enemies; relayed world events).
 */
import * as THREE from "three";

const V = new URL(import.meta.url).search;
const TORCH_SLOTS = 8;                 // nearest light sources lit per frame (fixed count — no shader recompiles)
const _kwp = new THREE.Vector3();
const _aimO = new THREE.Vector3(), _aimD = new THREE.Vector3(), _leanW = new THREE.Vector3();
const D = await import("../sim/dungeon.js" + V);
const E = await import("../sim/escape_sim.js" + V);
const { makeInstanced, Assets, charClips, makeTorch, makeWallTorch, makeCellSurfaces, makeNpc, findArmBones, relaxArms, makeDoor, makeSpikes, decorMesh, makeChest, makeBlobShadow, applyMasonry } = await import("./assets.js" + V);
const { Dressing } = await import("./env_art.js" + V);
const { EnemyPool } = await import("./enemies.js" + V);

const FLOOR_H = 4.4;
const CELL = D.CELL;
const CHEST_OPEN_ANGLE = -1.95; // lid hinge angle when a chest is fully open (~112°)
const c2w = E.c2w;
const { landingMarker } = await import("./stair_marker.js" + V);
const _swingAxis = new THREE.Vector3(); // scratch: character right-vector for gait arm-swing

const SKINS = ["knight", "barbarian", "sorceress", "rogue"];
const TIER_COLORS = [0x8a6a4a, 0xcfd6e4, 0xffd769]; // bronze / steel / gold

// Per-class weapon grip: all class weapons are modelled along local +Y. gripFrac
// = where along the weapon's height the fist closes (0 = butt, 1 = tip); rest =
// the desired world direction of the +Y shaft in the character's frame (+Z fwd,
// +Y up) at the idle stance. The grip is placed at the hand and the shaft is
// oriented from the hand-bone's real world basis, so it stops clipping the hip.
// palm = how far to push the grip INTO the fist along the hand bone (Thronedrift's
// missing-in-DF calibration — without it the weapon floats at the wrist joint).
const WEAPON_CFG = {
  knight:    { scale: 1.0, gripFrac: 0.14, palm: 0.12, rest: [0.12, 0.90, 0.42] }, // sword: blade UP-fwd
  barbarian: { scale: 1.0, gripFrac: 0.13, palm: 0.13, rest: [0.10, 0.95, 0.30] }, // greatblade: up
  sorceress: { scale: 1.0, gripFrac: 0.44, palm: 0.12, rest: [0.05, 0.99, 0.14] }, // staff: orb up
  rogue:     { scale: 0.95, gripFrac: 0.20, palm: 0.10, rest: [0.10, 0.55, 0.83] }, // dagger: fwd-up
};
// Rigs regenerated from clean T-pose art: their idle clip stands naturally, so we
// DON'T relaxArms at rest (only during walk/run) and compute the grip on the real
// idle pose. Old rigs + enemies (no idle clip) keep relax-always. Add each class
// here as it is regenerated through meshy_chars_img.py.
const CLEAN_RIGS = new Set(["knight", "barbarian", "sorceress", "rogue"]);
const _wq = new THREE.Quaternion(), _wq2 = new THREE.Quaternion(), _wv = new THREE.Vector3(), _wy = new THREE.Vector3(0, 1, 0), _wz = new THREE.Vector3(0, 0, 1);
const _wp = new THREE.Vector3(), _wsc = new THREE.Vector3();
const _cutP = new THREE.Vector3(), _cutQ = new THREE.Quaternion(), _cutS = new THREE.Vector3(), _cutM = new THREE.Matrix4();
/** Scale a holder to cancel a bone's ACTUAL world scale (Meshy armatures bind
 *  bones at ~0.01 and rigScale does not match it — measure it directly). */
function boneCounterScale(bone) { bone.matrixWorld.decompose(_wp, _wq, _wsc); return 1 / Math.max(1e-5, _wsc.x); }

export class Escape {
  constructor(game) {
    this.g = game;
    this._listeners = [];
    // input/camera state must exist before the first update() — the game loop
    // can tick us mid-load, before the async enter() finishes _bindInput().
    this.keys = {};
    this.camYaw = 0;
    this.camPitch = 0.32;
    this.ready = false;
  }

  // ── lifecycle ──────────────────────────────────────────────────────────────
  async enter(dungeon, opts = {}) {
    this.d = dungeon;
    this.opts = opts;
    this.session = opts.session || null;
    this.returnTo = opts.returnTo || "menu"; // builder test-play returns to builder
    this.fp = false;
    // per-RUN state must start clean: these used to survive into the next run, so
    // after one finished run `_finished` stayed true and the second escape never
    // showed its results (black screen, timer frozen) and Esc-pause stopped working
    this._finished = false;
    this.lockedId = null; this.target = null;
    this._shopOpen = false; this._shopNpc = null;
    this._melee = false; this._special = false; this._specialOnce = false; this._frost = false;
    this._touchDrag = null; this._meleeTapUntil = 0;
    this._chain = false; this._hotkey = null; this._jumpReq = false; this._rmbDrag = null;
    this.wallSets = []; this.landingRings = [];

    const players = opts.players || [{ id: "me", name: opts.playerName || "Adventurer", skin: opts.skin || 0 }];
    this.myId = opts.myId || players[0].id;
    this.run = E.newRun(dungeon, opts.runSeed != null ? opts.runSeed : ((Math.random() * 0xffffffff) >>> 0), players);
    this.simEnemies = this.session ? this.session.isHost() : true;
    this.localIds = new Set([this.myId]);

    this.kit = await this.g.assets.kit(dungeon.theme);
    this.props = await this.g.assets.props(dungeon.theme);
    this.items = await this.g.assets.items();
    this.charTpls = await this.g.assets.chars();

    this.root = new THREE.Group();
    this.g.world.add(this.root);
    this.floorGroups = [];
    this.dress = new Dressing(this, D, CELL, FLOOR_H);   // 1.16.0 environment art (env_art.js)
    await this.dress.ready;                      // CC0 prop GLBs (small); texture sets fade in when loaded
    this.objMeshes = new Map();
    this.doorLeafs = new Map();   // door id → {leaf, bars, mixer, openClip, closeClip, open}
    this.itemMeshes = new Map();  // key id → mesh (floor keys + dropped)
    this.lightPool = [];
    this.lavaMats = []; this.waterMats = []; this.lavaSpots = [];
    this.target = null;           // soft-locked enemy
    for (let f = 0; f < dungeon.floors.length; f++) this.floorGroups.push(this._buildFloor(f));
    // FIXED torch-light slots: the nearest light sources borrow these each tick.
    // (Toggling per-torch lights on/off changed the scene's light count as the
    // player walked, and every change recompiled every lit shader = stutter.)
    this.lightSlots = [];
    for (let k = 0; k < TORCH_SLOTS; k++) {
      const l = new THREE.PointLight(0xffffff, 0, 16, 1.4);
      l.userData.L = null; this.lightSlots.push(l); this.root.add(l);
    }
    this._lightT = 0;
    // the hero carries a soft personal light: characters stay readable between
    // torch pools and the floor around them gains depth (always present -> the
    // light count never changes)
    const scifiL = dungeon.theme === "scifi";
    this.lantern = new THREE.PointLight(scifiL ? 0xa8ecff : 0xffc48a, scifiL ? 3.0 : 3.4, 8.5, 1.8);
    this.root.add(this.lantern);

    // target highlight ring (one shared mesh, repositioned under the lock)
    this.targetRing = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1.05, 28).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xff5566, transparent: true, opacity: 0.85, depthWrite: false }));
    this.targetRing.visible = false;
    this.root.add(this.targetRing);

    // mouse-aim reticle (2026-12-08): ring + centre dot + 4 ticks on the floor under the cursor
    {
      const rg = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.85, depthWrite: false, depthTest: false });
      rg.add(new THREE.Mesh(new THREE.RingGeometry(0.34, 0.42, 32).rotateX(-Math.PI / 2), mat));
      rg.add(new THREE.Mesh(new THREE.CircleGeometry(0.07, 14).rotateX(-Math.PI / 2), mat));
      for (let i = 0; i < 4; i++) { const t = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.2).rotateX(-Math.PI / 2), mat); const a = i * Math.PI / 2; t.position.set(Math.sin(a) * 0.62, 0, Math.cos(a) * 0.62); t.rotation.y = a; rg.add(t); }
      rg.traverse((o) => { o.renderOrder = 998; });
      rg.visible = false; rg.userData.mat = mat;
      this.aimReticle = rg; this._lean = new THREE.Vector3();
      this.root.add(rg);
    }

    // players
    this.actors = new Map();
    for (const p of this.run.players) await this._makeActor(p);

    // enemies
    this.enemies = new EnemyPool(this.g, this.root, this.d);
    await this.enemies.init(this.run);

    // camera
    this.camYaw = this.run.players[0].yaw + Math.PI;
    this.camPitch = 0.42;
    this.camDist = 7.5;

    this._bindInput();
    this.g.hud.showEscape(this);
    if (this.session) this.session.bindEscape(this);
    this._syncFloorVis(true);
    if (this.g.achT) this.g.achT.runStart(this);
    this.ready = true;   // now safe for update() to run the sim + read input
    this.g.audit("escape.enter seed=" + this.run.runSeed);
  }

  exit() {
    this.ready = false;
    this._unbindInput();
    try { this.g.renderer.domElement.style.cursor = ""; } catch (e) {}
    document.exitPointerLock && document.exitPointerLock();
    this.g.hud.hideEscape();
    if (this.session) this.session.bindEscape(null);
    this.g.world.remove(this.root);
    this.objMeshes.clear(); this.doorLeafs.clear(); this.itemMeshes.clear();
  }

  me() { return this.run.players.find((p) => p.id === this.myId); }

  // ── world build (mirrors builder rendering, play-flavored) ─────────────────
  _buildFloor(f) {
    const fl = this.d.floors[f];
    const group = new THREE.Group();
    group.position.y = f * FLOOR_H;
    this.root.add(group);
    const m4 = new THREE.Matrix4();

    // cell surfaces: stone / lava / water / raised+steps
    const surf = makeCellSurfaces(D, this.d, f, this.kit);
    group.add(surf.group);
    if (surf.lavaMat) this.lavaMats.push(surf.lavaMat);
    if (surf.waterMat) this.waterMats.push(surf.waterMat);
    for (const [x, z] of surf.lavaCells) this.lavaSpots.push({ x: x * CELL + CELL / 2, z: z * CELL + CELL / 2, f });

    const segs = D.wallSegments(this.d, f);
    const wInst = makeInstanced(this.kit.wall.scene, Math.max(1, segs.length));
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    const segData = [];
    segs.forEach((s, i) => {
      const dir = D.DIRS[s.side];
      pos.set(s.x * CELL + CELL / 2 + dir.dx * (CELL / 2 - 0.12), 0, s.z * CELL + CELL / 2 + dir.dz * (CELL / 2 - 0.12));
      const yaw = s.side === 0 ? Math.PI : s.side === 1 ? -Math.PI / 2 : s.side === 2 ? 0 : Math.PI / 2;
      q.setFromAxisAngle(up, yaw);
      m4.compose(pos, q, one);
      wInst.setMatrixAt(i, m4);
      segData.push({ wx: pos.x, wz: pos.z, yaw });
    });
    wInst.setCount(segs.length); wInst.commit();
    group.add(wInst.group);
    // manual INTERIOR walls (styled, full height, back-to-back pair per edge)
    const WTINT = { stone: null, brick: 0xb5654a, wood: 0x8a6a42, metal: 0x9aa4b5 };
    const man = D.manualWallSegments(this.d, f);
    const styleBatches = {};
    for (const w of man) { if (!w.door) (styleBatches[w.type] = styleBatches[w.type] || []).push(w); }
    const manSegData = [];
    for (const type of Object.keys(styleBatches)) {
      const list = styleBatches[type];
      const inst = makeInstanced(this.kit.wall.scene, list.length * 2);
      if (WTINT[type]) inst.group.traverse((o) => { if (o.isInstancedMesh) { o.material = applyMasonry(o.material.clone(), this.d.theme); o.material.color = new THREE.Color(WTINT[type]); } });
      list.forEach((w, i) => {
        const mid = D.edgeMid(w.x, w.z, w.s);
        for (let k = 0; k < 2; k++) {
          const off = (k === 0 ? -0.06 : 0.06);
          pos.set(mid.x + (w.s === 1 ? off : 0), 0, mid.z + (w.s === 0 ? off : 0));
          const yaw = (w.s === 0 ? 0 : Math.PI / 2) + k * Math.PI;
          q.setFromAxisAngle(up, yaw);
          m4.compose(pos, q, one);
          inst.setMatrixAt(i * 2 + k, m4);
          manSegData.push({ inst, idx: i * 2 + k, wx: pos.x, wz: pos.z, yaw });
        }
      });
      inst.setCount(list.length * 2); inst.commit();
      group.add(inst.group);
    }
    // edge DOORS: a procedural door set into the wall opening (jambs + styled
    // leaf), hinged so it swings open. Registered in doorLeafs by wall id.
    for (const w of man) {
      if (!w.door) continue;
      const gg = new THREE.Group();
      const mid = D.edgeMid(w.x, w.z, w.s);
      gg.position.set(mid.x, 0, mid.z);
      // the door ALWAYS aligns with its wall: makeDoor spans local X, and an s=0
      // edge runs along X (same mapping as the wall instances above). Rotate =
      // hinge flip only — orientation is dictated by the wall, never freehand.
      gg.rotation.y = w.s === 0 ? 0 : Math.PI / 2;
      const door = makeDoor(w.dtype || "wood", { flip: w.flip });
      gg.add(door);
      const lock = w.locked ? this._sprite("🔒", 1.2, 4.5) : null;
      if (lock) gg.add(lock);
      this.doorLeafs.set(w.id, { grp: gg, hinge: door.userData.leaf, lock, locked: w.locked, targetA: 0, curA: 0, open: false });
      group.add(gg);
      this.objMeshes.set(w.id, gg);
    }
    // wall CUTAWAY state: walls between the chase cam and the player lower
    // themselves (like the builder's low walls) so they never block the view.
    // Manual interior walls join in via per-instance refs.
    this.wallSets = this.wallSets || [];
    this.wallSets[f] = { inst: wInst, segs: segData, cur: new Float32Array(segData.length).fill(1), man: manSegData, manCur: new Float32Array(manSegData.length).fill(1) };

    // ceiling for escape mode (floor tiles of the level above OR a dark plane) — skip: fog + darkness read as ceiling

    for (const o of fl.objects) {
      const mesh = this._objMesh(o, f);
      if (mesh) {
        mesh.position.y += D.surfaceHeightAt(this.d, f, o.x * CELL + CELL / 2, o.z * CELL + CELL / 2); // sit ON the rendered ground (slopes included)
        Object.assign(mesh.userData, { id: o.id, f, kind: o.kind }); // MERGE — _objMesh stashes per-kind refs (jetLight/pitLid/spikes/ventDisc)
        group.add(mesh);
        this.objMeshes.set(o.id, mesh);
      }
    }
    // landing markers: the OTHER end of every staircase renders a descending
    // stairwell + glow ring, so the connection is visible on BOTH floors and the
    // player can see (and walk onto) the spot to go back down.
    this.landingRings = this.landingRings || [];
    for (const L of D.stairLinks(this.d)) {
      if (L.to.f !== f) continue;
      const lm = landingMarker(L, CELL);
      lm.position.set(L.to.x * CELL + CELL / 2, D.surfaceHeightAt(this.d, f, L.to.x * CELL + CELL / 2, L.to.z * CELL + CELL / 2) + 0.02, L.to.z * CELL + CELL / 2);
      group.add(lm);
      if (lm.userData.ring) this.landingRings.push(lm.userData.ring);
    }
    this.dress.buildFloor(f, group, segs, segData);
    return { group, count: Object.keys(fl.cells).length };
  }

  _objMesh(o, f) {
    const A = this.g.assets;
    const grp = new THREE.Group();
    grp.position.set(o.x * CELL + CELL / 2, 0, o.z * CELL + CELL / 2);
    grp.rotation.y = -(o.rot || 0) * Math.PI / 2;
    const add = (tpl, h, foot) => {
      if (!tpl) return null;
      const m = A.clone(tpl);
      if (h) Assets.normalizeH(m, h); else if (foot) Assets.normalizeFoot(m, foot);
      grp.add(m); return m;
    };
    switch (o.kind) {
      case "door": {
        grp.rotation.y = D.doorAxis(this.d, f, o.x, o.z) === 0 ? -Math.PI / 2 : 0; // face the doorway
        add(this.kit.gate);
        const leafTpl = this.kit.gateDoor;
        const leaf = A.clone(leafTpl); grp.add(leaf);
        let mixer = null, openClip = null, closeClip = null;
        if (leafTpl.animations && leafTpl.animations.length) {
          mixer = new THREE.AnimationMixer(leaf);
          openClip = leafTpl.animations.find((a) => a.name === "open") || leafTpl.animations[0];
          closeClip = leafTpl.animations.find((a) => a.name === "close");
        }
        let bars = null;
        if (o.locked) { bars = add(this.kit.gateLocked); bars.position.z += 0.03; }
        const lock = o.locked ? this._sprite("🔒", 1.2, 4.5) : null;
        if (lock) grp.add(lock);
        this.doorLeafs.set(o.id, { grp, leaf, bars, lock, mixer, openClip, closeClip, open: false });
        break;
      }
      case "stairs": {
        const m = add(this.kit.stairs);
        if (m) {
          const b = new THREE.Box3().setFromObject(m); const size = b.getSize(new THREE.Vector3());
          m.scale.multiplyScalar(Math.min((CELL * 2) / Math.max(size.z, 0.01), (FLOOR_H + 0.15) / Math.max(size.y, 0.01)));
          const b2 = new THREE.Box3().setFromObject(m); m.position.y -= b2.min.y;
          m.position.z += CELL / 2;
          // stairs DOWN: same flight flipped — low end at the landing one floor below
          if (o.dir === -1) { m.rotation.y = Math.PI; m.position.y -= FLOOR_H; }
        }
        break;
      }
      case "chest": {
        // Procedural chest with a real hinged LID (grp.userData.lid pivots at the
        // back-top edge) — opening swings ONLY the lid up, not the whole chest.
        const chest = makeChest(this.d.theme);
        grp.add(chest);
        grp.userData.lid = chest.userData.lid;
        grp.userData.lidTarget = 0;             // closed; open event sets CHEST_OPEN_ANGLE
        // if this chest was already looted (rejoin / mid-run render), show it open
        if (this.run && this.run.openedChests && this.run.openedChests.has(o.id)) {
          grp.userData.lid.rotation.x = CHEST_OPEN_ANGLE; grp.userData.lidTarget = CHEST_OPEN_ANGLE;
        }
        // a soft gold glow ring so unopened chests visibly invite "press E"
        const glow = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.07, 8, 24),
          new THREE.MeshBasicMaterial({ color: 0xffd769, transparent: true, opacity: 0.7 }));
        glow.rotation.x = -Math.PI / 2; glow.position.y = 0.12; grp.add(glow);
        grp.userData.chestGlow = glow;
        break;
      }
      case "key": {
        // floor keys only (bound keys appear via chest/enemy)
        const bound = D.objsAt(this.d, f, o.x, o.z).some((c) => c.kind === "chest" || c.kind === "enemy");
        if (!bound) {
          const k = add(this.items.key, null, 1.0);
          if (k) { k.position.y = 0.85; this.g.lightActor(k, 1.0); }
          grp.userData.spinKey = true;          // glow comes from an fx light slot (see update)
          this.itemMeshes.set(o.id, grp);
        } else return null;
        break;
      }
      case "enemy": return null; // EnemyPool owns these
      case "trap": {
        if (o.ttype === "vent") {
          // POISON GAS vent (green) — clearly different from the orange fire jet.
          // A slotted grate over a sickly-green glow.
          const gas = this.d.theme === "scifi" ? 0x66ff33 : 0x4fdd52;
          const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 0.12, 20),
            new THREE.MeshStandardMaterial({ color: 0x232a25, emissive: gas, emissiveIntensity: 0.25 }));
          disc.position.y = 0.06; grp.add(disc);
          const grate = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.09, 6, 18),
            new THREE.MeshStandardMaterial({ color: 0x3a4038, metalness: 0.6, roughness: 0.5 }));
          grate.rotation.x = -Math.PI / 2; grate.position.y = 0.16; grp.add(grate);
          grp.userData.ventDisc = disc;
          grp.userData.ventGas = gas;
        } else if (o.ttype === "firejet") {
          // wall-mounted flame nozzle: bracket + snout aimed down the facing dir
          const rot = -(o.rot || 0) * Math.PI / 2;
          const jet = new THREE.Group();
          const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.3),
            new THREE.MeshStandardMaterial({ color: 0x3a3f4c, metalness: 0.7, roughness: 0.45 }));
          bracket.position.set(0, 1.05, -1.55);
          const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.26, 0.55, 10).rotateX(Math.PI / 2),
            new THREE.MeshStandardMaterial({ color: 0x8a4a1a, emissive: 0xff5a1a, emissiveIntensity: 0.5, metalness: 0.6 }));
          snout.position.set(0, 1.05, -1.2);
          jet.add(bracket, snout);
          jet.rotation.y = rot === 0 ? Math.PI : rot + Math.PI; // snout faces the firing dir
          grp.add(jet);
          const fl = new THREE.PointLight(0xff7a22, 0, 8, 1.6); fl.position.y = 1.2; grp.add(fl);
          grp.userData.jetLight = fl; grp.userData.jetRot = o.rot || 0;
        } else if (o.ttype === "javelin") {
          // squat launcher block with a loaded dart visible in the slot
          const base = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.5, 1.2),
            new THREE.MeshStandardMaterial({ color: 0x4a3a28, roughness: 0.85 }));
          base.position.y = 0.25;
          const slot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 1.3),
            new THREE.MeshStandardMaterial({ color: 0x191512 }));
          slot.position.y = 0.52;
          const dart = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.1, 8).rotateX(Math.PI / 2),
            new THREE.MeshStandardMaterial({ color: 0x9a8a6a, metalness: 0.6, roughness: 0.4 }));
          dart.position.y = 0.56;
          grp.add(base, slot, dart);
          grp.rotation.y = -(o.rot || 0) * Math.PI / 2;
        } else if (o.ttype === "pit") {
          // SECRET tile: nearly invisible — a faint hairline crack (found the hard way)
          const lid = new THREE.Mesh(new THREE.PlaneGeometry(CELL * 0.96, CELL * 0.96).rotateX(-Math.PI / 2),
            new THREE.MeshStandardMaterial({ color: 0x14161f, transparent: true, opacity: 0.16, roughness: 1 }));
          lid.position.y = 0.05;
          grp.add(lid);
          grp.userData.pitLid = lid;
        } else {
          const m = makeSpikes();      // real pointed steel spikes (procedural)
          grp.add(m);
          grp.userData.spikes = m;
          m.position.y = -1.9;         // fully hidden below the floor; thrusts up when active
        }
        break;
      }
      case "torch": {
        grp.add(makeTorch(this.d.theme));
        this._poolLight(grp, f, this.g.look.torch, this.g.look.torchI * 0.35, 18, 1.35, 2.9);
        this.g.fx.attachFlame(grp, this.d.theme, 2.95);
        break;
      }
      case "light": {
        // toned down (was intensity 11 + emissive 2.6 → blinding bloom halos)
        const col = new THREE.Color(o.color || (this.d.theme === "scifi" ? "#37e0ff" : "#ff9a3c"));
        const orb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.1 }));
        orb.position.y = 3.1; grp.add(orb);
        this._poolLight(grp, f, col, 4.5, 15, 1.5, 3.0);
        break;
      }
      case "decor": {
        // light-emitting decor (torch / wall-torch / lantern / candles / lamp)
        // renders its model AND casts a warm point light + flame, so "Light" is
        // just a decor choice now.
        if (D.LIGHT_DECOR.has(o.dtype)) {
          if (o.dtype === "wall-torch") {
            const side = D.nearestWallSide(this.d, f, o.x, o.z);
            const wt = makeWallTorch(this.d.theme); wt.position.y = 2.3;
            if (side >= 0) { const dir = D.DIRS[side]; wt.position.x = dir.dx * (CELL * 0.44); wt.position.z = dir.dz * (CELL * 0.44); wt.rotation.y = Math.atan2(-dir.dx, -dir.dz); }
            grp.add(wt); this.g.fx.attachFlame(grp, this.d.theme, 2.75);
          } else if (o.dtype === "torch") { grp.add(makeTorch(this.d.theme)); this.g.fx.attachFlame(grp, this.d.theme, 2.95); }
          else {
            const m2 = add(this.props[o.dtype], null, D.DECOR_FOOT[o.dtype] || 1.4);
            if (m2) m2.userData.decorId = o.id;
            else { const col = new THREE.Color(this.d.theme === "scifi" ? 0x37e0ff : 0xffd08a); const orb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.1 })); orb.position.y = 2.2; grp.add(orb); }
          }
          const warm = this.d.theme === "scifi" ? 0x37e0ff : this.g.look.torch;
          this._poolLight(grp, f, warm, this.g.look.torchI * 0.32, 16, 1.4, o.dtype === "candles" ? 1.2 : 2.6);
          break;
        }
        // procedural for the broken-texture GLBs (barrel/bookshelf), else the GLB
        const dm = decorMesh(o.dtype, this.d.theme, this.props, (t) => A.clone(t));
        if (dm.mesh) { if (dm.foot === "glb") Assets.normalizeFoot(dm.mesh, D.DECOR_FOOT[o.dtype] || 1.8); grp.add(dm.mesh); dm.mesh.userData.decorId = o.id; }
        break;
      }
      case "npc": {
        const T = D.NPC_TYPES[o.ntype] || D.NPC_TYPES.merchant;
        grp.add(makeNpc(o.ntype, this.d.theme));
        grp.add(this._sprite(T.icon, 0.8, 3.2));
        this._poolLight(grp, f, T.tint || 0xffd769, this.g.look.torchI * 0.3, 12, 1.4, 2.7);
        grp.userData.merchant = true;
        break;
      }
      case "spawn": {
        // spawn marker: a thin, soft rune circle (was a thick opaque-looking green band)
        const ring = new THREE.Mesh(new THREE.RingGeometry(1.25, 1.36, 40).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: 0x59ff9c, transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending }));
        ring.position.y = 0.05; grp.add(ring);
        break;
      }
      case "exit": {
        const torus = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.18, 12, 36),
          new THREE.MeshStandardMaterial({ color: 0x111122, emissive: this.g.look.portal, emissiveIntensity: 3.2 }));
        torus.position.y = 1.8; grp.add(torus);
        const disc = new THREE.Mesh(new THREE.CircleGeometry(1.28, 30),
          new THREE.MeshBasicMaterial({ color: this.g.look.portal, transparent: true, opacity: 0.4, side: THREE.DoubleSide }));
        disc.position.y = 1.8; grp.add(disc);
        const l = new THREE.PointLight(this.g.look.portal, 14, 16, 1.5); l.position.y = 2; grp.add(l);
        grp.userData.portal = torus;
        this.g.fx.attachPortal(grp, this.g.look.portal);
        break;
      }
      default: return null;
    }
    return grp;
  }

  /** Register a light SOURCE (no PointLight of its own) — see lightSlots. */
  _poolLight(grp, f, color, base, dist, decay, y) {
    this.lightPool.push({ grp, f, color: new THREE.Color(color), base, dist, decay, y, wp: new THREE.Vector3() });
  }

  _sprite(ch, scale, y) {
    const c = document.createElement("canvas"); c.width = c.height = 96;
    const g2 = c.getContext("2d"); g2.font = "72px serif"; g2.textAlign = "center"; g2.textBaseline = "middle"; g2.fillText(ch, 48, 54);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    spr.scale.set(scale, scale, 1); spr.position.y = y;
    return spr;
  }

  // ── actors (players) ───────────────────────────────────────────────────────
  async _makeActor(p) {
    const skin = SKINS[(p.skin || 0) % SKINS.length];
    const tpl = this.charTpls[skin] || Object.values(this.charTpls)[0];
    const obj = this.g.assets.clone(tpl);
    // pose before measuring — several of these rigs bind lying flat (see poseRig)
    const { poseRig } = await import("./assets.js" + V);
    const posed = poseRig(obj, tpl.animations, THREE);
    obj.scale.multiplyScalar(1.72 / posed.height);
    obj.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(obj);
    if (isFinite(bb.min.y)) obj.position.y -= Math.max(-2, Math.min(2, bb.min.y));
    const grp = new THREE.Group();
    this.g.lightActor(obj, 0.9);
    grp.add(obj);
    grp.add(makeBlobShadow(0.62, 0.55));

    // find rig attachment bones once (hand for weapons, spine/head for armor)
    const bones = { hand: null, handL: null, spine: null, head: null, shoulderL: null, shoulderR: null };
    obj.traverse((b) => {
      if (!b.isBone) return;
      const n = b.name.toLowerCase();
      if (!bones.hand && /(hand|wrist|fist).*(r|right)|(r|right).*(hand|wrist|fist)/.test(n)) bones.hand = b;
      if (!bones.handL && /(hand|wrist|fist).*(l|left)|(l|left).*(hand|wrist|fist)/.test(n) && !/right/.test(n)) bones.handL = b;
      if (!bones.spine && /spine|chest|torso/.test(n)) bones.spine = b;
      if (!bones.head && /head/.test(n)) bones.head = b;
      if (!bones.shoulderL && /(shoulder|upper_?arm|clavicle).*(l|left)|(l|left).*(shoulder|upper_?arm|clavicle)/.test(n)) bones.shoulderL = b;
      if (!bones.shoulderR && /(shoulder|upper_?arm|clavicle).*(r|right)|(r|right).*(shoulder|upper_?arm|clavicle)/.test(n)) bones.shoulderR = b;
    });

    const mixer = posed.mixer || new THREE.AnimationMixer(obj);
    const clips = charClips(tpl.animations);
    const actions = {};
    for (const k of Object.keys(clips)) if (clips[k]) { actions[k] = mixer.clipAction(clips[k]); }
    // Walk-only rigs: run = walk at higher speed
    if (actions.run && clips.run === clips.walk) actions.run.timeScale = 1.5;
    // Register the Meshy COMBAT clips (C_slash1/C_slash2/C_finisher/C_parry/
    // C_melee/C_cast1/C_cast2/C_hit/C_death) by their raw names — charClips only
    // maps the idle/walk/run/death locomotion set, so without this every attack
    // fell back to the crude procedural swing instead of the real animation.
    for (const clip of (tpl.animations || [])) {
      if (/^C_/.test(clip.name) && !actions[clip.name]) actions[clip.name] = mixer.clipAction(clip);
    }
    const tag = p.id === this.myId ? null : this._nameTag(p.name);
    if (tag) { tag.position.y = 2.3; grp.add(tag); }
    this.root.add(grp);
    const a = { p, grp, obj, mixer, actions, cur: null, oneshotT: 0, bones, armBones: findArmBones(obj), relaxW: 0, rigScale: obj.scale.x, equip: {}, cleanRig: CLEAN_RIGS.has(p.cls), gait: tpl.gait || null };
    this._refreshEquip(a);
    this._playAnim(a, "idle");
    this.actors.set(p.id, a);
    return a;
  }

  /** (Re)build visible equipment on the rig — weapon in hand, armor on body.
   *  Everything parents to BONES so it rides every animation. */
  _refreshEquip(a) {
    const p = a.p;
    // clear old
    for (const k of Object.keys(a.equip)) { const m = a.equip[k]; if (m && m.parent) m.parent.remove(m); delete a.equip[k]; }
    const cls = p.cls || "knight";
    const tierTint = (root) => {
      if (p.weaponTier > 0) {
        const col = TIER_COLORS[Math.min(2, p.weaponTier - 1)];
        root.traverse((m) => { if (m.isMesh && m.material) { m.material = m.material.clone(); m.material.emissive = new THREE.Color(col); m.material.emissiveIntensity = 0.55; } });
      }
    };
    const mount = (mesh, bone, scale) => {
      a.obj.updateMatrixWorld(true);
      const holder = new THREE.Group();
      holder.scale.setScalar(boneCounterScale(bone) * (scale || 1));
      holder.add(mesh);
      bone.add(holder);
      return holder;
    };
    // class weapons — gripped in the fist + oriented from the hand-bone world
    // basis (a blind Euler pointed the Meshy hand's arbitrary axes through the
    // hip). Pose the rig at its idle/relaxed rest first so the grip transform
    // matches how the player actually stands.
    if (a.bones.hand) {
      // settle the idle clip so the grip is computed at how the player really stands.
      // Clean T-pose rigs stand naturally → no relaxArms at rest; old rigs still relax.
      if (a.actions && a.actions.idle) { a.actions.idle.reset().play(); a.mixer.update(a.cleanRig ? 0.35 : 0); }
      a.obj.updateMatrixWorld(true);
      if (a.armBones && !a.cleanRig) { relaxArms(a.armBones, 1); a.obj.updateMatrixWorld(true); }
      const cfg = WEAPON_CFG[cls] || WEAPON_CFG.knight;
      // every class uses a proper procedural weapon now (Thronedrift set) — the
      // knight no longer falls back to the untextured Kenney prop.
      const main = Assets.makeClassWeapon(cls);
      main.scale.setScalar(1 + 0.06 * (p.weaponTier || 0));   // cfg.scale applied by _gripMount
      tierTint(main);
      a.equip.weapon = this._gripMount(a, main, a.bones.hand, cfg);
      if (cls === "rogue" && a.bones.handL) {
        const off = Assets.makeClassWeapon("rogue");
        off.scale.setScalar(1 + 0.06 * (p.weaponTier || 0));
        tierTint(off);
        a.equip.offhand = this._gripMount(a, off, a.bones.handL, cfg);
      }
      if (cls === "knight" && a.bones.handL) {
        // Shield: strap to the off hand, broad face pointing FORWARD. makeShield's
        // face normal is local +Z, so map +Z → the character's forward (rig-independent,
        // unlike the old raw local rotation that assumed the previous rig's hand axes).
        const sh = Assets.makeShield();
        const holder = new THREE.Group();
        a.obj.updateMatrixWorld(true);
        holder.scale.setScalar(boneCounterScale(a.bones.handL));
        holder.add(sh);
        a.bones.handL.add(holder);
        a.obj.updateMatrixWorld(true);
        a.bones.handL.getWorldQuaternion(_wq);
        _wv.set(0.25, 0.05, 1).normalize();                       // forward + slight outward
        _wq2.setFromUnitVectors(_wz, _wv);                        // shield +Z (face) → forward
        holder.quaternion.copy(_wq.invert().multiply(_wq2));
        sh.position.set(0.04, 0, 0.05);
        a.equip.shield = holder;
      }
    }
    // armor — chest plate + shoulder pads once found
    if (p.armorTier > 0 && a.bones.spine) {
      const col = TIER_COLORS[Math.min(2, p.armorTier - 1)];
      const mat = new THREE.MeshStandardMaterial({ color: col, metalness: 0.85, roughness: 0.35, emissive: col, emissiveIntensity: 0.12 });
      a.obj.updateMatrixWorld(true);
      const holder = new THREE.Group();
      holder.scale.setScalar(boneCounterScale(a.bones.spine));
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.3, 0.5, 10, 1, true, -Math.PI * 0.7, Math.PI * 1.4), mat);
      plate.position.set(0, 0.12, 0.1);
      holder.add(plate);
      for (const side of [-1, 1]) {
        const pad = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat);
        pad.position.set(0.3 * side, 0.36, 0.02);
        holder.add(pad);
      }
      a.bones.spine.add(holder);
      a.equip.armor = holder;
    }
  }

  /** Grip a shaft weapon in the fist: place its grip at the hand and point its
   *  +Y shaft along cfg.rest (world dir in the character frame, +Z fwd / +Y up)
   *  using the hand bone's real world basis, computed once at the idle pose so it
   *  then follows every animation without clipping the body. */
  _gripMount(a, mesh, bone, cfg) {
    mesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(mesh);
    const h = Math.max(0.001, box.max.y - box.min.y);
    mesh.position.y -= box.min.y + h * (cfg.gripFrac != null ? cfg.gripFrac : 0.2); // grip → holder origin
    const counter = boneCounterScale(bone);           // cancel the bone's true world scale
    const holder = new THREE.Group();
    holder.scale.setScalar(counter * (cfg.scale || 1));
    // hand-bone origin = the WRIST; push the grip up into the palm/fist along the
    // bone's local +Y (scaled back into bone-local units) so it doesn't float.
    holder.position.y = (cfg.palm != null ? cfg.palm : 0.1) * counter;
    a.obj.updateMatrixWorld(true);
    holder.add(mesh);
    bone.add(holder);
    a.obj.updateMatrixWorld(true);
    bone.getWorldQuaternion(_wq);                     // hand world orientation
    _wv.fromArray(cfg.rest).normalize();              // desired shaft dir (char frame)
    _wq2.setFromUnitVectors(_wy, _wv);                // world quat mapping +Y → rest dir
    holder.quaternion.copy(_wq.invert().multiply(_wq2)); // → hand-bone local, follows animation
    return holder;
  }

  /** Lower every wall segment sitting between the chase camera and the player
   *  (project each wall onto the camera→player line in XZ; near + between →
   *  sink toward 0.14 height, else grow back to 1). Writes only instances whose
   *  scale is actually changing, so the steady-state cost is ~zero. */
  _wallCutaway(dt) {
    const me = this.me();
    if (!me || this.fp) return;                      // first-person needs no cutaway
    const ws = this.wallSets && this.wallSets[me.f];
    if (!ws || !ws.segs.length) return;
    const cam = this.g.camera.position;
    const dx = me.x - cam.x, dz = me.z - cam.z;
    const len2 = dx * dx + dz * dz || 1;
    let dirty = false;
    for (let i = 0; i < ws.segs.length; i++) {
      const s = ws.segs[i];
      const t = ((s.wx - cam.x) * dx + (s.wz - cam.z) * dz) / len2;
      let target = 1;
      if (t > 0.04 && t < 0.94) {
        const qx = cam.x + dx * t, qz = cam.z + dz * t;
        const ddx = s.wx - qx, ddz = s.wz - qz;
        // 5.4u corridor (CELL=4): the intersecting wall AND its neighbors drop, so
        // ~3 segments open up in the view direction (owner: one wall wasn't enough)
        if (ddx * ddx + ddz * ddz < 5.4 * 5.4) target = 0.14;
      }
      const cur = ws.cur[i];
      if (Math.abs(target - cur) < 0.004) continue;
      const nv = cur + (target - cur) * Math.min(1, dt * 9);
      ws.cur[i] = nv;
      _cutP.set(s.wx, 0, s.wz);
      _cutQ.setFromAxisAngle(_wy, s.yaw);
      _cutS.set(1, nv, 1);
      _cutM.compose(_cutP, _cutQ, _cutS);
      ws.inst.setMatrixAt(i, _cutM);
      dirty = true;
    }
    if (dirty) ws.inst.commit();
    // manual interior walls sink too (per-instance refs into their style batches)
    if (ws.man && ws.man.length) {
      const dirtyInsts = new Set();
      for (let i = 0; i < ws.man.length; i++) {
        const s = ws.man[i];
        const t = ((s.wx - cam.x) * dx + (s.wz - cam.z) * dz) / len2;
        let target = 1;
        if (t > 0.04 && t < 0.94) {
          const qx = cam.x + dx * t, qz = cam.z + dz * t;
          const ddx = s.wx - qx, ddz = s.wz - qz;
          if (ddx * ddx + ddz * ddz < 5.4 * 5.4) target = 0.14;
        }
        const cur = ws.manCur[i];
        if (Math.abs(target - cur) < 0.004) continue;
        const nv = cur + (target - cur) * Math.min(1, dt * 9);
        ws.manCur[i] = nv;
        _cutP.set(s.wx, 0, s.wz);
        _cutQ.setFromAxisAngle(_wy, s.yaw);
        _cutS.set(1, nv, 1);
        _cutM.compose(_cutP, _cutQ, _cutS);
        s.inst.setMatrixAt(s.idx, _cutM);
        dirtyInsts.add(s.inst);
      }
      for (const inst of dirtyInsts) inst.commit();
    }
  }

  _nameTag(name) {
    const c = document.createElement("canvas"); c.width = 256; c.height = 64;
    const g = c.getContext("2d");
    g.font = "700 30px system-ui"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = "rgba(0,0,0,.5)"; g.fillRect(20, 8, 216, 46);
    g.fillStyle = "#c9f7ff"; g.fillText((name || "friend").slice(0, 13), 128, 32);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
    spr.scale.set(2.8, 0.7, 1);
    return spr;
  }

  /** Resolve a combat event to this class's Meshy clip name. */
  _clipFor(a, ev, stage) {
    const cls = a.p.cls || "knight";
    if (ev === "swing") {
      if (cls === "sorceress") return "C_melee";
      return stage === 3 ? "C_finisher" : stage === 2 ? "C_slash2" : "C_slash1";
    }
    if (ev === "bash") return "C_parry";
    if (ev === "crush") return "C_finisher";
    if (ev === "fire") return "C_cast1";
    if (ev === "frost") return "C_cast2";
    if (ev === "knife") return "C_slash1";
    if (ev === "hit") return "C_hit";
    if (ev === "death") return "C_death";
    return null;
  }

  /** Combo swing — plays the class's stage-1/2/finisher clip, fit to its cd. */
  _playCombo(a, stage) {
    const M = (E.CLASSES[a.p.cls] || E.CLASSES.knight).melee;
    this._playCombat(a, "swing", stage, (M.cd || 0.5) * 0.95);
  }

  /** Play a combat clip fitted into `fitS` seconds (or procedural fallback). */
  _playCombat(a, ev, stage, fitS) {
    const name = this._clipFor(a, ev, stage);
    const act = name && a.actions[name];
    if (!act) {
      this._procStart(a, ev === "swing" || ev === "crush" ? "attack" : ev === "bash" ? "attack" : ev);
      return;
    }
    const dur = act.getClip().duration || 1;
    act.timeScale = fitS ? Math.max(1, dur / fitS) : 1;
    act.reset(); act.setLoop(THREE.LoopOnce); act.clampWhenFinished = ev === "death"; act.play();
    if (a.cur && a.cur !== act) a.cur.crossFadeTo(act, 0.07, false);
    a.oneshotT = (dur / act.timeScale) * 0.92;
    a.osAct = act;
  }

  _playAnim(a, name, oneshot) {
    const act = a.actions[name];
    if (!act) {
      // Meshy rigs ship Walk/Run/Idle only — attack/hit/death run as
      // procedural bone overlays on top of whatever loop is playing
      if (oneshot && ["attack", "spell", "hit", "death"].includes(name)) this._procStart(a, name);
      if (oneshot) return;
    }
    const fallback = a.actions.idle || Object.values(a.actions)[0];
    const use = act || fallback;
    if (!use || (a.cur === use && !oneshot)) return;
    if (oneshot) {
      use.reset(); use.setLoop(THREE.LoopOnce); use.clampWhenFinished = true; use.play();
      if (a.cur && a.cur !== use) a.cur.crossFadeTo(use, 0.08, false);
      a.oneshotT = (use.getClip().duration || 0.5) * 0.9;
      a.osAct = use;
      return;
    }
    use.reset(); use.setLoop(THREE.LoopRepeat); use.play();
    if (a.cur && a.cur !== use) { a.cur.crossFadeTo(use, 0.18, false); }
    else if (!a.cur) use.fadeIn(0.1);
    a.cur = use;
  }

  /** Procedural one-shots on the rig: weapon swing, flinch, death fall. */
  _procStart(a, name) {
    if (name === "attack" || name === "spell") {
      a.proc = { type: "swing", t: 0, dur: 0.32 };
      if (name === "spell") a.proc.dur = 0.26;
    } else if (name === "hit") {
      a.proc = { type: "flinch", t: 0, dur: 0.3 };
    } else if (name === "death") {
      a.proc = { type: "death", t: 0, dur: 0.85 };
    }
  }

  _procUpdate(a, dt) {
    // recover from death pose on respawn
    if (a.p.alive && a._deadPose) { a._deadPose = false; a.obj.rotation.x = 0; a.obj.position.z = 0; }
    if (!a.proc) return;
    const pr = a.proc;
    pr.t += dt;
    const k = Math.min(1, pr.t / pr.dur);
    if (pr.type === "swing") {
      // arc the weapon holder through a chop
      const w = a.equip.weapon;
      if (w) {
        const swing = Math.sin(k * Math.PI);
        w.rotation.x = -swing * 1.7;
        w.rotation.z = swing * 0.5;
      }
      const arm = a.bones.shoulderR;
      if (arm) arm.rotation.x = -Math.sin(k * Math.PI) * 1.1;
      if (k >= 1) { if (w) { w.rotation.x = 0; w.rotation.z = 0; } if (arm) arm.rotation.x = 0; a.proc = null; }
    } else if (pr.type === "flinch") {
      const s = a.bones.spine;
      if (s) s.rotation.x = Math.sin(k * Math.PI) * 0.35;
      if (k >= 1) { if (s) s.rotation.x = 0; a.proc = null; }
    } else if (pr.type === "death") {
      a.obj.rotation.x = -k * Math.PI / 2;
      if (k >= 1) { a.proc = null; a._deadPose = true; }
    }
  }

  // ── input ──────────────────────────────────────────────────────────────────
  _bindInput() {
    const el = this.g.renderer.domElement;
    const on = (t, fn, tgt) => { (tgt || el).addEventListener(t, fn); this._listeners.push([t, fn, tgt || el]); };
    this.keys = {};
    el.style.touchAction = "none";     // else the browser pans/zooms and cancels the camera drag
    on("pointerdown", (e) => {
      if (this.g.hud.modalOpen) return;
      // PHONE: a real finger on the view (the pad's own buttons send synthetic
      // pointerType "mouse" events) drags the camera like RMB; a quick tap
      // swings once. Without this a phone had no way to turn the camera.
      if (e.pointerType === "touch") {
        if (!this._touchDrag) this._touchDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() };
        return;
      }
      // FIRST-PERSON keeps FPS-style pointer-lock mouse-look; THIRD-PERSON (the
      // default chase cam) uses RMB-drag to orbit — no lock, cursor stays free.
      if (this.fp) { if (document.pointerLockElement !== el) { el.requestPointerLock(); return; } }
      if (e.pointerType !== "touch") { this._mouse = { x: e.clientX, y: e.clientY }; this._aimSrc = "mouse"; }
      if (e.button === 0) this._melee = true;
      if (e.button === 2 && !this.fp) { this._rmbDrag = { x: e.clientX, y: e.clientY, moved: false }; e.preventDefault(); }
      else if (e.button === 2) this._special = true;   // fp: RMB = special
    });
    const touchEnd = (e, cancelled) => {
      const d = this._touchDrag;
      if (!d || d.id !== e.pointerId) return false;
      this._touchDrag = null;
      if (!cancelled && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 12 && performance.now() - d.t < 350) this._meleeTapUntil = performance.now() + 160;   // held briefly so a tap during the swing cooldown still lands
      return true;
    };
    on("pointercancel", (e) => { touchEnd(e, true); });
    on("pointerup", (e) => {
      if (touchEnd(e, false)) return;
      if (e.button === 0) this._melee = false;
      if (e.button === 2) {
        if (this._rmbDrag) { if (!this._rmbDrag.moved) this._specialOnce = true; this._rmbDrag = null; } // a quick RMB tap still fires the special
        else this._special = false;
      }
    });
    on("pointermove", (e) => {
      if (e.pointerType !== "touch") { this._mouse = { x: e.clientX, y: e.clientY }; this._aimSrc = "mouse"; }   // mouse-aim reads this every frame (_aimYaw)
      const s = this.g.settings || { sens: 1, invertY: false };
      const td = this._touchDrag;
      if (td && e.pointerType === "touch") {
        if (td.id !== e.pointerId) return;
        const dx = e.clientX - td.x, dy = e.clientY - td.y;
        td.x = e.clientX; td.y = e.clientY;
        this.camYaw -= dx * 0.008 * s.sens;
        this.camPitch = Math.max(-0.25, Math.min(1.15, this.camPitch + dy * 0.006 * s.sens * (s.invertY ? -1 : 1)));
        return;
      }
      if (this._rmbDrag) {                          // RMB-drag orbits the chase cam
        const dx = e.clientX - this._rmbDrag.x, dy = e.clientY - this._rmbDrag.y;
        this._rmbDrag.x = e.clientX; this._rmbDrag.y = e.clientY;
        if (Math.abs(dx) + Math.abs(dy) > 2) this._rmbDrag.moved = true;
        this.camYaw -= dx * 0.006 * s.sens;
        this.camPitch = Math.max(-0.25, Math.min(1.15, this.camPitch + dy * 0.005 * s.sens * (s.invertY ? -1 : 1)));
        return;
      }
      if (document.pointerLockElement !== el) return;
      this.camYaw -= e.movementX * 0.0024 * s.sens;
      const dyl = e.movementY * 0.0022 * s.sens * (s.invertY ? -1 : 1);
      this.camPitch = Math.max(-0.25, Math.min(1.15, this.camPitch + dyl));
    });
    // industry-standard pause: releasing pointer lock (Esc) opens the pause overlay
    on("pointerlockchange", () => {
      if (document.pointerLockElement !== el && !this.g.hud.modalOpen && !this.run.over && !this._finished) {
        this.g.menu.pauseOverlay(this);
      }
    }, document);
    on("wheel", (e) => { if (!this.fp) this.camDist = Math.max(3.5, Math.min(13, this.camDist * (e.deltaY > 0 ? 1.1 : 0.92))); }, el);
    on("contextmenu", (e) => e.preventDefault(), el);
    on("keydown", (e) => {
      if (e.target && /input|textarea|select/i.test(e.target.tagName)) return;
      if (this.g.hud.modalOpen || e._dfHandled) return;   // menus own the keyboard while open (E in the shop no longer also "interacts")
      this.keys[e.code] = true;
      const p = this.me();
      if (e.code === "KeyE" && p) {
        const merch = E.nearestMerchant(this.run, p);
        if (merch && !this.g.hud.modalOpen) { this._openShop(merch); }
        else p.input.interactDown = true;
      }
      if (e.code === "KeyQ" && p) p.input.potionDown = true;
      if (e.code === "KeyX" && p) p.input.manaDown = true;
      if (e.code === "Space" && p && !e.repeat) { e.preventDefault(); this._jumpReq = true; }
      if (e.code === "KeyV") this.fp = !this.fp;
      if (e.code === "KeyF" && p) this._special = true;
      if (e.code === "KeyR" && p) this._frost = true;
      if (e.code === "KeyC" && !e.repeat && p) this._chain = true; // Sorceress chain lightning (edge-triggered)
      const dm = e.code.match(/^Digit([1-9])$/); // hotbar: number keys fire the mapped slot
      if (dm && p && !e.repeat) { const s = E.hotbar(p)[+dm[1] - 1]; if (s) this._hotkey = s.act; }
      // TAB target cycling: first press locks the nearest enemy, each press cycles
      // outward; past the last one it UNLOCKS and frees the player (owner spec).
      if (e.code === "Tab" && p && !e.repeat) {
        e.preventDefault();
        const near = this.run.enemies
          .filter((x) => x.alive && x.f === p.f && ((x.x - p.x) ** 2 + (x.z - p.z) ** 2) < 16 * 16)
          .sort((a, b) => ((a.x - p.x) ** 2 + (a.z - p.z) ** 2) - ((b.x - p.x) ** 2 + (b.z - p.z) ** 2));
        if (!near.length) { this.lockedId = null; }
        else {
          const i = near.findIndex((x) => x.id === this.lockedId);
          const nxt = i + 1;                    // -1 (none locked) → 0 = nearest
          if (nxt >= near.length) { this.lockedId = null; this.g.audio.sfx("ui"); }
          else { this.lockedId = near[nxt].id; this.g.audio.sfx("confirm"); }
        }
      }
      if (e.code === "Escape" && !this.fp && !this.g.hud.modalOpen && !this.run.over && !this._finished) {
        this.g.menu.pauseOverlay(this);   // third-person has no pointer lock → Esc pauses directly
      }
    }, window);
    on("keyup", (e) => { this.keys[e.code] = false; if (e.code === "KeyF") this._special = false; if (e.code === "KeyR") this._frost = false; }, window);
    // alt-tab / focus loss swallows the keyup → the player kept running and
    // attacking with nothing held. Drop every held input when the window blurs.
    const release = () => { this.keys = {}; this._melee = false; this._special = false; this._frost = false; this._rmbDrag = null; this._touchDrag = null; };
    on("blur", release, window);
    on("visibilitychange", () => { if (document.hidden) release(); }, document);
  }
  _unbindInput() {
    for (const [t, fn, tgt] of this._listeners) tgt.removeEventListener(t, fn);
    this._listeners = [];
  }

  /** Standard-layout gamepad (there was no gamepad support at all).
   *  Left stick move · right stick camera · A jump · X / RT attack · Y / LT special
   *  · B interact · RB frost · LB target lock · d-pad ↑ potion ↓ mana ← chain
   *  · L3 sprint · Start pause. Edge actions replay the keyboard path (synthetic
   *  keydown) so E-merchant, Tab-cycle and Esc-pause logic stay in one place;
   *  held actions feed the same flags the mouse does. */
  _pollPad(dt) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : null;
    let gp = null;
    if (pads) for (const q of pads) if (q && q.connected && q.mapping === "standard") { gp = q; break; }
    const prev = this._padPrev || (this._padPrev = []);
    if (!gp) { if (this._pad) { this._pad = null; this._melee = this._special = this._frost = false; } return; }
    const btn = (i) => !!(gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > 0.5));
    const edge = (i) => btn(i) && !prev[i];
    const key = (code) => { for (const t of ["keydown", "keyup"]) window.dispatchEvent(new KeyboardEvent(t, { code, key: code, bubbles: true })); };
    const dz = (v) => (Math.abs(v) < 0.2 ? 0 : (v - Math.sign(v) * 0.2) / 0.8);
    const modal = this.g.hud.modalOpen;
    if (edge(9) || (modal && edge(1))) {                          // Start: pause / resume · B backs out of a dialog
      if (modal) key("Escape");
      else if (!this.run.over && !this._finished) { document.exitPointerLock && document.exitPointerLock(); this.g.menu.pauseOverlay(this); }
    }
    const pad = this._pad = { mx: 0, mz: 0, sprint: false };
    if (!modal && !this.run.over && !this._finished) {
      pad.mx = dz(gp.axes[0] || 0); pad.mz = -dz(gp.axes[1] || 0); pad.sprint = btn(10);
      const s = this.g.settings || { sens: 1, invertY: false };
      // Aim mode (default): the RIGHT STICK AIMS the hero (twin-stick); R3 toggles it back to orbiting the camera.
      if (edge(11)) { this._padCam = !this._padCam; this.g.hud.toast(this._padCam ? "Right stick: camera" : "Right stick: aim", "info"); }
      const rx = dz(gp.axes[2] || 0), ry = dz(gp.axes[3] || 0);
      if (s.aim !== "move" && !this.fp && !this._padCam) {
        this._padAim = { x: rx, y: ry };
        if (Math.hypot(rx, ry) > 0.3) this._aimSrc = "pad";
      } else {
        this._padAim = null;
        this.camYaw -= rx * 2.6 * dt * s.sens;
        this.camPitch = Math.max(-0.25, Math.min(1.15, this.camPitch + ry * 1.8 * dt * s.sens * (s.invertY ? -1 : 1)));
      }
      if (edge(0)) this._jumpReq = true;
      if (edge(1)) key("KeyE");
      if (edge(4)) key("Tab");
      if (edge(12)) key("KeyQ");
      if (edge(13)) key("KeyX");
      if (edge(14)) key("KeyC");
      // held: only drive a flag while the pad owns it, so mouse buttons still work
      const atk = btn(2) || btn(7), spc = btn(3) || btn(6), frost = btn(5);
      if (atk || prev.atk) this._melee = atk;
      if (spc || prev.spc) this._special = spc;
      if (frost || prev.frost) this._frost = frost;
      prev.atk = atk; prev.spc = spc; prev.frost = frost;
    }
    for (let i = 0; i < gp.buttons.length; i++) prev[i] = btn(i);
  }

  /** Mouse aim: cast the cursor onto the floor and face it. Returns a yaw, or null to keep the camera facing
   *  (Aim: Movement, first person, touch, no mouse yet). Also stores this._aimPt (chest plane, for the camera
   *  lean) and this._aimGround (floor point under the cursor, for the reticle). */
  _aimYaw(p) {
    const s = this.g.settings || {};
    this._aimPt = null; this._aimGround = null;
    if (s.aim === "move" || this.fp) return null;
    if (this._aimSrc === "pad") {
      const a = this._padAim;
      if (a && Math.hypot(a.x, a.y) > 0.3) {
        const fz = -a.y, fx = a.x, y = this.camYaw;
        this._lastAim = Math.atan2(Math.sin(y) * fz - Math.cos(y) * fx, Math.cos(y) * fz + Math.sin(y) * fx);
      }
      if (this._lastAim == null) return null;
      this._aimPt = { x: p.x + Math.sin(this._lastAim) * 5, z: p.z + Math.cos(this._lastAim) * 5 };
      return this._lastAim;
    }
    const m = this._mouse;
    if (!m) return null;
    if (this._rmbDrag || this._touchDrag) return this._lastAim != null ? this._lastAim : null;   // orbiting the camera: hold the facing
    const cam = this.g.camera, el = this.g.renderer.domElement, r = el.getBoundingClientRect();
    if (r.width < 2) return null;
    const nx = ((m.x - r.left) / r.width) * 2 - 1, ny = -((m.y - r.top) / r.height) * 2 + 1;
    const o = _aimO.setFromMatrixPosition(cam.matrixWorld);
    const dir = _aimD.set(nx, ny, 0.5).unproject(cam).sub(o).normalize();
    if (dir.y > -1e-3) return this._lastAim != null ? this._lastAim : null;
    const a = this.actors && this.actors.get(this.myId);
    const baseY = a ? a.grp.position.y : p.f * FLOOR_H;
    const tc = (baseY + 0.9 - o.y) / dir.y, tg = (baseY - o.y) / dir.y;
    if (tc <= 0) return this._lastAim != null ? this._lastAim : null;
    const hx = o.x + dir.x * tc, hz = o.z + dir.z * tc;
    this._aimPt = { x: hx, z: hz };
    this._aimGround = { x: o.x + dir.x * tg, z: o.z + dir.z * tg, y: baseY };
    const dx = hx - p.x, dz = hz - p.z;
    if (dx * dx + dz * dz < 0.16) return this._lastAim != null ? this._lastAim : null;      // cursor on top of the hero: keep facing
    this._lastAim = Math.atan2(dx, dz);
    return this._lastAim;
  }

  _gatherInput() {
    const p = this.me();
    if (!p) return;
    // camera-relative movement
    let fx = 0, fz = 0;
    if (this.keys["KeyW"] || this.keys["ArrowUp"]) fz += 1;
    if (this.keys["KeyS"] || this.keys["ArrowDown"]) fz -= 1;
    if (this.keys["KeyA"] || this.keys["ArrowLeft"]) fx -= 1;
    if (this.keys["KeyD"] || this.keys["ArrowRight"]) fx += 1;
    if (this._pad) { fx += this._pad.mx; fz += this._pad.mz; }
    const fl = Math.hypot(fx, fz); if (fl > 1) { fx /= fl; fz /= fl; }
    const yaw = this.camYaw;
    p.input.mx = Math.sin(yaw) * fz - Math.cos(yaw) * fx; // fx strafe = camera screen-right (was inverted)
    p.input.mz = Math.cos(yaw) * fz + Math.sin(yaw) * fx;
    p.input.sprint = !!(this.keys["ShiftLeft"] || this.keys["ShiftRight"] || (this._pad && this._pad.sprint));
    p.input.yaw = yaw;                    // face where the camera looks (Aim: Movement / touch / first person)
    const aimY = this._aimYaw(p);         // Aim: Mouse - face the cursor (or the right stick); the sim reads input.yaw, so swings, spells and net state follow it
    const faceYaw = aimY != null ? aimY : yaw;
    if (aimY != null) p.input.yaw = aimY;
    // aim assist / auto-target when an offensive action is triggered this frame
    const hotOff = this._hotkey && (this._hotkey === "melee" || this._hotkey === "special" || this._hotkey === "frost" || this._hotkey === "chain");
    const tapMelee = performance.now() < (this._meleeTapUntil || 0);
    const attacking = this._melee || tapMelee || this._special || this._frost || this._chain || hotOff;
    if (this.target && attacking) {
      const ty = Math.atan2(this.target.x - p.x, this.target.z - p.z);
      if (this.lockedId) {
        // TAB HARD-LOCK: every spell/attack auto-targets the locked enemy,
        // regardless of where the camera faces (owner request).
        p.input.yaw = ty;
      } else {
        // soft assist for the auto-picked target: only snap within a cone
        let d = ty - faceYaw;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        // a precise cursor needs only a light nudge; touch (no cursor) gets a wide cone
        if (Math.abs(d) < (aimY != null ? 0.26 : this.g._touchOn ? 0.9 : 0.55)) p.input.yaw = ty;
      }
    }
    p.input.melee = !!this._melee || tapMelee;
    p.input.special = !!this._special || this._specialOnce; this._specialOnce = false; // RMB-tap one-shot
    p.input.frost = !!this._frost;
    p.input.chain = !!this._chain; this._chain = false; // consume the edge-trigger
    // hotbar number-key: fire the mapped slot's action once
    if (this._hotkey) {
      const act = this._hotkey; this._hotkey = null;
      if (act === "melee") p.input.melee = true;
      else if (act === "special") p.input.special = true;
      else if (act === "frost") p.input.frost = true;
      else if (act === "chain") p.input.chain = true;
      else if (act === "potion") p.input.potionDown = true;
      else if (act === "mana") p.input.manaDown = true;
    }
  }

  /** Interact with an NPC — sage grants a one-time blessing, merchant/blacksmith
   *  open a shop (pointer lock released so the player can click). */
  _openShop(merch) {
    if (this._shopOpen) return;
    const T = D.NPC_TYPES[merch.ntype] || D.NPC_TYPES.merchant;
    if (T.blessing) {
      const res = E.blessPlayer(this.run, this.me(), merch);
      if (res.ok) { this._handleEvents(E.drainEvents(this.run)); this.g.audio.sfx("confirm"); this.g.hud.toast(`📜 The sage blesses you — +${T.blessing.maxHp} max HP!`, "info"); }
      else this.g.hud.toast(res.err === "used" ? "The sage has already blessed you" : "Nothing happens", "warn");
      return;
    }
    this._shopOpen = true;
    this._shopNpc = merch;
    document.exitPointerLock && document.exitPointerLock();
    this.g.audio.sfx("confirm");
    this.g.hud.showShop(this, merch, this.me());
  }
  buy(itemId) {
    const p = this.me();
    const res = E.buyItem(this.run, p, itemId, this._shopNpc);
    if (res.ok) { this._handleEvents(E.drainEvents(this.run)); this.g.audio.sfx("key"); }
    else { this.g.audio.sfx("error"); this.g.hud.toast(res.err === "poor" ? "Not enough gold 💰" : res.err === "maxed" ? "Already at max tier" : "Can't buy that", "warn"); }
    return res;
  }
  closeShop() {
    this._shopOpen = false;
    const el = this.g.renderer.domElement;
    if (this.fp && !this.run.over && !this._finished) el.requestPointerLock && el.requestPointerLock();
  }

  // ── event fan-out: sim events → visuals/audio/net ──────────────────────────
  _handleEvents(evs, fromNet) {
    const g = this.g;
    for (const ev of evs) {
      if (g.achT) g.achT.onEvent(ev, this);
      switch (ev.type) {
        case "door": {
          this._setDoorVisual(ev.id, ev.open);
          g.audio.sfx(ev.open ? "door_open" : "door_close");
          break;
        }
        case "unlock": {
          const dl = this.doorLeafs.get(ev.id);
          if (dl) { if (dl.bars) dl.bars.visible = false; if (dl.lock) dl.lock.visible = false; }
          g.audio.sfx("unlock");
          if (ev.by === this.myId) g.hud.toast("Door unlocked — key used", "info");
          break;
        }
        case "denied": g.audio.sfx("error"); g.hud.toast("Locked. Find a key 🗝️", "warn"); break;
        case "doorBlocked": if (ev.by === this.myId) { g.audio.sfx("error"); g.hud.toast("Something is standing in the doorway", "warn"); } break;
        case "exitSealed":
          if (ev.id === this.myId) { g.audio.sfx("error"); g.hud.toast(`🌀 The portal is sealed — ${ev.left} ${ev.left === 1 ? "enemy" : "enemies"} still alive`, "warn"); }
          break;
        case "chest": {
          const m = this.objMeshes.get(ev.id);
          // set the lid's TARGET angle — update() eases the hinge open (no snap)
          if (m && m.userData.lid) { m.userData.lidTarget = CHEST_OPEN_ANGLE; }
          g.audio.sfx("chest");
          if (ev.by === this.myId) {
            const labels = ev.items.map((i) => i.kind === "gold" ? `💰 ${i.n} gold` : i.kind === "potion" ? "🧪 potion" : i.kind === "mana" ? "🔷 energy" : i.kind === "charm" ? "✨ charm (+20% dmg)" : "🗝️ KEY").join("  ·  ");
            g.hud.toast("Chest: " + labels, "loot");
          }
          const mm = this.objMeshes.get(ev.id);
          if (mm) g.fx.burst(mm.getWorldPosition(new THREE.Vector3()), 0xffd769, 14);
          break;
        }
        case "keyTake": {
          const m = this.itemMeshes.get(ev.id);
          if (m) { m.visible = false; }
          // dropped-key world mesh
          const dm = this.itemMeshes.get("drop:" + ev.id);
          if (dm) dm.visible = false;
          g.audio.sfx("key");
          if (ev.by === this.myId) g.hud.toast("🗝️ Key acquired!", "loot");
          break;
        }
        case "swing": {
          const a = this.actors.get(ev.id);
          if (a) this._playCombo(a, ev.stage);
          if (ev.id === this.myId) g.audio.sfx("swing");
          break;
        }
        case "bash": {
          const a = this.actors.get(ev.id);
          if (a) { this._playCombat(a, "bash", 0, 0.4); const wp = a.grp.position.clone().add(new THREE.Vector3(Math.sin(a.p.yaw) * 1.4, 0.5, Math.cos(a.p.yaw) * 1.4)); g.fx.shockwave(wp, 0xffe08a); }
          g.audio.sfx("bash"); if (ev.id === this.myId) g.hud.shake(0.35);
          break;
        }
        case "crush": {
          const a = this.actors.get(ev.id);
          if (a) { this._playCombat(a, "crush", 0, 0.5); const wp = a.grp.position.clone().add(new THREE.Vector3(Math.sin(a.p.yaw) * 1.5, 0.2, Math.cos(a.p.yaw) * 1.5)); g.fx.shockwave(wp, 0xffaa55); g.fx.burst(wp, 0xffaa55, 16); }
          g.audio.sfx("crush"); if (ev.id === this.myId) g.hud.shake(0.5);
          break;
        }
        case "cast": {
          const a = this.actors.get(ev.id);
          if (a) this._playCombat(a, ev.kind, 0, 0.4);
          g.audio.sfx(ev.kind === "knife" ? "swing" : ev.kind === "fire" ? "fire" : ev.kind === "frost" ? "frost" : "bolt");
          break;
        }
        case "boltHit": {
          const at = new THREE.Vector3(ev.x, ev.f * FLOOR_H + 1.1, ev.z);
          const col = ev.elem === "fire" ? 0xff6a1f : ev.elem === "frost" ? 0x5ad6ff : ev.elem === "knife" ? 0x7dff8f : 0x8f6bff;
          if (ev.elem === "fire") g.fx._fireImpact(at);
          else if (ev.elem === "frost") g.fx._frostImpact(at);
          else g.fx.elementBurst(at, ev.elem || "arcane");
          if (ev.elem === "knife" && !ev.wall) g.fx.poisonCloud(new THREE.Vector3(ev.x, ev.f * FLOOR_H + 1.0, ev.z), 2.0, 4.5);
          if (ev.wall) g.fx.burst(at, col, 6);
          break;
        }
        case "chain": {
          const pts = ev.pts || [];
          const toWorld = (q) => new THREE.Vector3(q.x, (q.f == null ? (ev.f || 0) : q.f) * FLOOR_H + 1.2, q.z);
          for (let i = 0; i < pts.length - 1; i++) g.fx.chainLightning(toWorld(pts[i]), toWorld(pts[i + 1]));
          if (pts.length > 1) { g.audio.sfx("bolt"); if (ev.id === this.myId) g.hud.shake(0.2); }
          break;
        }
        case "estatus": {
          this.enemies.setStatus(ev.id, ev.kind, ev.dur);
          break;
        }
        case "javelin": {
          g.audio.sfx("javelin");
          // a visible launch: a puff of dust + a spray of chips down the firing dir
          const [jdx, jdz] = [[0, 1], [1, 0], [0, -1], [-1, 0]][(ev.rot || 0) % 4];
          const jp = new THREE.Vector3(ev.x, ev.f * FLOOR_H + 0.75, ev.z);
          g.fx.burst(jp, 0xc8b890, 10);
          for (let i = 0; i < 8; i++) g.fx.spawn(jp.clone(),
            new THREE.Vector3(jdx * (4 + Math.random() * 4) + (Math.random() - .5), 0.6 + Math.random() * 1.2, jdz * (4 + Math.random() * 4) + (Math.random() - .5)),
            0.14, 0.6, 0xd8c9a0);
          break;
        }
        case "boom": {
          // barrel explosion: fireball + shockwave ring + smoke + big shake
          const at = new THREE.Vector3(ev.x, ev.f * FLOOR_H + 0.9, ev.z);
          g.fx._fireImpact(at);
          g.fx.burst(at, 0xff7a22, 30); g.fx.burst(at.clone().setY(at.y + 0.5), 0x2a2620, 18);
          const bm = this.objMeshes.get(ev.src);
          if (bm) bm.visible = false;
          g.audio.sfx("explosion");
          const meB = this.me();
          if (meB && ev.f === meB.f && Math.hypot(ev.x - meB.x, ev.z - meB.z) < 14) g.hud.shake(0.5);
          break;
        }
        case "pitWarn": {
          g.audio.sfx("rumble");
          g.fx.burst(new THREE.Vector3(ev.x * CELL + CELL / 2, ev.f * FLOOR_H + 0.2, ev.z * CELL + CELL / 2), 0x8a7a5a, 10); // cracking dust
          break;
        }
        case "pitOpen": {
          g.audio.sfx("rumble");
          const at = new THREE.Vector3(ev.x * CELL + CELL / 2, ev.f * FLOOR_H + 0.3, ev.z * CELL + CELL / 2);
          g.fx.burst(at, 0x6a5a42, 26); g.fx.burst(at, 0x2a2620, 14);
          if (this.me() && ev.f === this.me().f) g.hud.shake(0.35);
          break;
        }
        case "fell": {
          const a = this.actors.get(ev.id);
          if (a) a._fellT = 0.6;             // brief sink-into-the-hole visual
          if (ev.id === this.myId) { g.hud.toast("The floor gives way beneath you!", "warn"); g.audio.sfx("die"); }
          break;
        }
        case "blocked": {
          const a = this.actors.get(ev.id);
          if (a) { g.audio.sfx("hit"); g.fx.burst(a.grp.position.clone().add(new THREE.Vector3(Math.sin(a.p.yaw)*0.6, 1.1, Math.cos(a.p.yaw)*0.6)), 0xcfd6e4, 8); }
          if (ev.id === this.myId) g.hud.toast("🛡 Blocked!", "info");
          break;
        }
        case "ehit": {
          this.enemies.onHit(ev);
          if (ev.by === this.myId) g.audio.sfx("hit");
          const en = this.run.enemies.find((x) => x.id === ev.id);
          const ecol = ev.elem === "burn" ? 0xff7a1f : ev.elem === "poison" ? 0x8fe04a : ev.elem === "frost" ? 0x5ad6ff : 0xffd769;
          if (en && ev.dmg) g.fx.damageNumber(new THREE.Vector3(en.x, en.f * FLOOR_H + 2.1, en.z), Math.round(ev.dmg), ecol);
          if (en) g.fx.burst(new THREE.Vector3(en.x, en.f * FLOOR_H + 1.2, en.z), ecol, 7, 4.6);  // impact sparks
          break;
        }
        case "edied": {
          this.enemies.onDeath(ev);
          g.audio.sfx("edie");
          if (ev.key) this._spawnDroppedKey(ev);
          g.fx.burst(new THREE.Vector3(ev.x, ev.f * FLOOR_H + 1, ev.z), 0xff5566, 20);
          break;
        }
        case "levelup": {
          if (ev.id === this.myId) {
            g.hud.toast(`⭐ Level ${ev.level}! +HP, stronger attacks`, "loot");
            g.audio.sfx("confirm");
          }
          const a = this.actors.get(ev.id);
          if (a && a.grp) g.fx.burst(a.grp.position.clone().setY(a.grp.position.y + 1.1), 0xffe27a, 34);
          break;
        }
        case "decorBreak": {
          if (this.run) this.run.brokenDecor && this.run.brokenDecor.add(ev.id);
          const m = this.objMeshes.get(ev.id);
          if (m) m.visible = false;
          const col = (ev.dtype === "pot" || ev.dtype === "urn") ? 0xb06a3c : ev.dtype === "bones" ? 0xe8e2d0 : ev.dtype === "canister" ? 0x8792a0 : 0x8a5a34;
          const at = new THREE.Vector3(ev.x, ev.f * FLOOR_H + 0.7, ev.z);
          g.fx.burst(at, col, 20);
          g.fx.burst(at.clone().setY(ev.f * FLOOR_H + 0.5), 0xffd769, 8); // gold sparkle
          g.audio.sfx("erase");
          if (ev.by === this.myId && ev.gold) g.hud.toast(`💰 +${ev.gold} gold`, "info");
          break;
        }
        case "phit": {
          if (ev.id === this.myId) { g.hud.damageFlash(); g.audio.sfx("hurt"); }
          const a = this.actors.get(ev.id);
          if (a) {
            this._playCombat(a, "hit", 0, 0.3);
            if (ev.dmg) g.fx.damageNumber(a.grp.position.clone().add(new THREE.Vector3(0, 2.1, 0)), Math.round(ev.dmg), 0xff5566);
            g.fx.burst(a.grp.position.clone().add(new THREE.Vector3(0, 1.1, 0)), 0xff5566, 6, 3.8);  // hit sparks on the player
          }
          break;
        }
        case "pdied": {
          if (ev.id === this.myId) { g.hud.toast("You died — respawning…", "warn"); g.audio.sfx("die"); }
          const a = this.actors.get(ev.id);
          if (a) this._playCombat(a, "death", 0, 0);
          break;
        }
        case "respawn": {
          const a = this.actors.get(ev.id);
          if (a) this._playAnim(a, "idle");
          if (ev.id === this.myId) this.camYaw = this.me().yaw + Math.PI;
          break;
        }
        case "equip": {
          const a = this.actors.get(ev.id);
          if (a) this._refreshEquip(a);
          if (ev.id === this.myId) {
            g.audio.sfx("confirm");
            const it = ev.item, ic = ev.slot === "weapon" ? "⚔" : "🛡";
            g.hud.toast(it ? `${ic} ${it.name}${it.affixes && it.affixes.length ? " · " + it.affixes.map((x) => x.label).join(", ") : ""}`
                           : `${ic} ${ev.slot} tier ${ev.tier}!`, "loot");
          }
          break;
        }
        case "loot": {
          if (ev.id === this.myId && ev.item) g.hud.toast(`📦 ${ev.item.name} → stash`, "info");
          break;
        }
        case "bought": {
          if (ev.id === this.myId) { const s = D.SHOP[ev.item]; g.hud.toast(`Bought ${s ? s.icon + " " + s.label : ev.item} (−${ev.price}💰)`, "loot"); }
          break;
        }
        case "potion": if (ev.id === this.myId) { g.audio.sfx("potion"); g.hud.toast("🧪 +35 HP", "loot"); } break;
        case "manapot": if (ev.id === this.myId) { g.audio.sfx("potion"); g.hud.toast("🔷 +60 Mana", "loot"); } break;
        case "step": if (ev.id === this.myId) g.audio.step(); break;
        case "climb": g.audio.sfx("stairs"); break;
        case "floor": if (ev.id === this.myId) this._syncFloorVis(); break;
        case "aggro": g.audio.sfx("aggro"); break;
        case "eattack": {
          this.enemies.onAttack(ev);
          // audible enemy swings when they're near the player
          const en = this.run.enemies.find((x) => x.id === ev.id), meS = this.me();
          if (en && meS && en.f === meS.f && ((en.x - meS.x) ** 2 + (en.z - meS.z) ** 2) < 12 * 12) g.audio.sfx("eattack");
          break;
        }
        case "eshoot": g.audio.sfx("bolt"); break;
        case "escape": {
          const p = this.run.players.find((pl) => pl.id === ev.id);
          if (ev.id === this.myId) {
            g.audio.sfx("win");
            g.fx.confetti(this.g.camera.position.clone());
          }
          g.hud.toast((p ? p.name : "player") + " escaped in " + fmtTime(ev.t) + "!", "loot");
          break;
        }
        case "runOver": {
          this._finish();
          break;
        }
      }
      // net fan-out: my authoritative events go to peers
      if (this.session && !fromNet) this.session.relayEvent(ev, this.myId);
    }
  }

  _setDoorVisual(id, open) {
    const dl = this.doorLeafs.get(id);
    if (!dl) return;
    dl.open = open;
    if (dl.hinge) { dl.targetA = open ? -1.55 : 0; return; }  // swing the leaf on its hinge
    if (dl.mixer && dl.openClip) {
      dl.mixer.stopAllAction();
      const clip = open ? dl.openClip : (dl.closeClip || dl.openClip);
      const act = dl.mixer.clipAction(clip);
      act.reset(); act.setLoop(THREE.LoopOnce); act.clampWhenFinished = true;
      if (!open && !dl.closeClip) { act.timeScale = -1; act.time = clip.duration; }
      act.play();
    } else if (dl.leaf) {
      dl.leaf.visible = !open;
    }
  }

  _spawnDroppedKey(ev) {
    const grp = new THREE.Group();
    grp.position.set(ev.x, (ev.f || 0) * FLOOR_H, ev.z);
    const k = this.g.assets.clone(this.items.key);
    Assets.normalizeFoot(k, 1.0);
    k.position.y = 0.85;
    grp.add(k);
    grp.userData = { spinKey: true };
    this.root.add(grp);
    this.itemMeshes.set("drop:" + ev.key, grp);
  }

  _syncFloorVis(force) {
    const p = this.me();
    const f = p ? p.f : 0;
    // ONLY the floor you're on renders in play (owner: never see the floor above
    // or any other floor). During a stair climb the sim flips p.f at the tween's
    // half-point, so the destination floor pops in as you arrive — intended.
    this.floorGroups.forEach((gr, i) => { gr.group.visible = i === f; });
    this.g.hud.setFloor(f + 1, this.d.floors.length);
  }

  _finish() {
    if (this._finished) return;
    this._finished = true;
    const res = this.run.result;
    this.g.audio.music("victory");
    // best-time bookkeeping + leaderboard submit happen in hud/menu (cloud.js)
    this.g.hud.showResults(this, res);
  }

  // ── frame ──────────────────────────────────────────────────────────────────
  update(dt) {
    if (!this.run || !this.ready) return;
    // host migration: the lowest peer id sims enemies; if the host leaves, the
    // next-lowest takes over instead of every guest's enemies freezing in place
    if (this.session) this.simEnemies = this.session.isHost();
    this._pollPad(dt);                    // before the pause gate: Start/B must work in the pause menu
    // SOLO pause is a real pause: any open modal (pause menu, settings, shop)
    // freezes the sim + the run clock. It used to keep ticking, so enemies beat
    // on a player who was reading the settings screen. Co-op keeps running.
    if (!this.session && this.g.hud.modalOpen && !this.run.over) return;
    this._gatherInput();
    E.tick(this.run, dt, { simEnemies: this.simEnemies, localIds: this.localIds });
    this._handleEvents(E.drainEvents(this.run));

    // actors follow sim (smooth step up/down onto raised platforms; wade dip in water)
    for (const [id, a] of this.actors) {
      const p = a.p;
      const ct = D.cellType(this.d, p.f, E.w2c(p.x), E.w2c(p.z));
      // SWIMMING: water/lava sinks the body to chest depth (not the old ankle wade)
      const liquid = ct === D.CT.WATER || ct === D.CT.LAVA;
      // surfaceHeightAt = the RENDERED ground (bilinear slope), so feet ride the
      // visible rise instead of popping at cell borders
      const surfY = D.surfaceHeightAt(this.d, p.f, p.x, p.z) + (liquid ? -0.85 : 0);
      a.surfY = a.surfY == null ? surfY : a.surfY + (surfY - a.surfY) * Math.min(1, dt * 10);
      const swimming = liquid && a.surfY < -0.4;
      a._swimT = swimming ? (a._swimT || 0) + dt : 0;
      const bob = swimming ? Math.sin(a._swimT * 5.2) * 0.07 : 0;
      // JUMP (SPACE): a vertical hop on the local player's actor. Sim stays 2D;
      // this is a render-layer arc (jump velocity + gravity). Blocked mid-climb
      // or while swimming so it never fights the stair tween / water sink.
      if (id === this.myId && this._jumpReq) {
        this._jumpReq = false;
        if (!a._jumpV && (a._jumpY || 0) <= 0.001 && !p.climb && !swimming) {
          a._jumpV = 7.2; p.airborne = true; this.g.audio.sfx("jump");
        }
      }
      if (a._jumpV || (a._jumpY || 0) > 0) {
        a._jumpV -= 20 * dt;                 // gravity
        a._jumpY = (a._jumpY || 0) + a._jumpV * dt;
        if (a._jumpY <= 0) { a._jumpY = 0; a._jumpV = 0; if (p.airborne) { p.airborne = false; this.g.audio.sfx("step"); } }
      }
      const y = p.f * FLOOR_H + (p.climb ? climbY(p) : 0) + a.surfY + bob + (a._jumpY || 0);
      a.grp.position.set(p.x, y, p.z);
      if (a._fellT > 0) { a._fellT -= dt; a.grp.position.y -= (0.6 - a._fellT) * 4.5; } // swallowed by the pit
      const movingLq = Math.hypot(p.input.mx, p.input.mz) > 0.01;
      // lean into the stroke while swimming forward; level out on land
      const leanTarget = swimming && movingLq ? 0.5 : 0;
      a._lean = (a._lean || 0) + (leanTarget - (a._lean || 0)) * Math.min(1, dt * 6);
      a.grp.rotation.x = a._lean;
      // entry SPLASH + stroke splashes + lava embers on the swimmer
      if (swimming && !a._wasLiquid) {
        this.g.fx.burst(a.grp.position.clone().setY(p.f * FLOOR_H + 0.35), ct === D.CT.LAVA ? 0xff7a22 : 0x9fd4ff, 22);
        if (id === this.myId) this.g.audio.step();
      }
      a._wasLiquid = swimming;
      if (swimming) {
        if (ct === D.CT.LAVA && Math.random() < 0.35) {
          this.g.fx.spawn(new THREE.Vector3(p.x + (Math.random() - .5) * 0.9, p.f * FLOOR_H + 0.4, p.z + (Math.random() - .5) * 0.9),
            new THREE.Vector3((Math.random() - .5) * .6, 1.6 + Math.random() * 1.2, (Math.random() - .5) * .6), 0.5, 2.0, Math.random() < 0.7 ? 0xff7a22 : 0xffd23a);
        } else if (ct === D.CT.WATER && movingLq && Math.random() < 0.3) {
          this.g.fx.spawn(new THREE.Vector3(p.x + (Math.random() - .5) * 0.7, p.f * FLOOR_H + 0.3, p.z + (Math.random() - .5) * 0.7),
            new THREE.Vector3((Math.random() - .5) * .8, 0.8 + Math.random() * 0.7, (Math.random() - .5) * .8), 0.4, 1.6, 0x9fd4ff);
        }
      }
      a.grp.rotation.y = p.yaw; // Meshy char rigs face +Z = the yaw/look direction (away from the chase cam)
      a.grp.visible = (p.alive || a.proc || a._deadPose) && !p.escaped && (this.me() ? Math.abs(p.f - this.me().f) <= 1 : true);
      a.mixer.update(dt);
      this._procUpdate(a, dt);
      let relaxTarget = 0, locomote = false, sprinting = false;
      if (a.oneshotT > 0) { a.oneshotT -= dt; if (a.oneshotT <= 0 && a.cur) { const _ph = a.cur.time; a.cur.reset().play(); a.cur.time = _ph; if (a.osAct) a.osAct.crossFadeTo(a.cur, 0.15, false); } }
      else {
        locomote = Math.hypot(p.input.mx, p.input.mz) > 0.01 || (p.remote && p.netMoving);
        sprinting = !!p.input.sprint;
        // GAIT (1.16.1 characters): the hero walk/run clips are IN PLACE (root motion stripped by
        // tools/df_retarget_clips.cjs) and gait.json holds each rig's planted-foot speed. Pick walk or
        // run from the measured ground speed (not just the sprint key: the sim's 4.4-5.2 u/s is a jog,
        // far above a walk cycle) and fit timeScale = ground speed / planted-foot speed, so feet plant.
        // Ground speed is smoothed (fast attack) because net-driven positions arrive in steps.
        const gsRaw = a._pp && dt > 1e-4 ? Math.hypot(p.x - a._pp.x, p.z - a._pp.z) / dt : (a._gs || 0);
        a._gs = a._gs == null ? gsRaw : a._gs + (gsRaw - a._gs) * Math.min(1, dt * (gsRaw > a._gs ? 30 : 8));
        let locoName = locomote ? (sprinting ? "run" : "walk") : "idle", locoV = 0;
        if (locomote && a.gait && a.actions.walk && a.actions.run) {
          const wv = a.gait.walk.speed * a.rigScale, rv = a.gait.run.speed * a.rigScale, cross = Math.sqrt(wv * rv);
          const wasRun = a.cur === a.actions.run;
          locoName = a._gs > cross * (wasRun ? 0.85 : 1.1) ? "run" : "walk";
          locoV = locoName === "run" ? rv : wv;
        }
        this._playAnim(a, locoName);
        if (locomote) {
          const act = a.actions[locoName];
          if (act) act.timeScale = locoV ? Math.max(0.5, Math.min(2.4, a._gs / locoV)) : Math.max(0.8, Math.min(2.8, a._gs / 2.3));
        }
        // Old rigs: relax arms at idle AND locomotion (their clips fling arms out).
        // Clean T-pose rigs: idle stands naturally → relax ONLY during locomotion.
        relaxTarget = a.cleanRig ? 0 : 1;   // 1.16.1: retargeted Mixamo clips swing the arms themselves (relax + procedural gait swing fought the legs)
      }
      a._pp = { x: p.x, z: p.z };
      // Meshy auto-rigged every clip in an A-pose: idle, walk AND run all fling
      // the arms out (radial ≥0.9 torso-heights). Pull the arms down to the
      // sides EVERY frame — not just when standing — then add a procedural gait
      // swing so walking/running still reads as motion. Fades to 0 during attack
      // one-shots so the swing clips play unmodified. Skips procedural rigs.
      if (a.armBones && !a.proc) {
        a.relaxW += (relaxTarget - a.relaxW) * Math.min(1, dt * 12);
        if (a.relaxW > 0.02) {
          a.obj.updateMatrixWorld(true);
          relaxArms(a.armBones, a.relaxW);
          if (locomote) {
            a.gait = (a.gait || 0) + dt * (sprinting ? 12.5 : 8.5);
            const sw = Math.sin(a.gait) * (sprinting ? 0.6 : 0.42) * a.relaxW;
            _swingAxis.set(1, 0, 0).applyQuaternion(a.grp.quaternion); // world right-vector
            const b = a.armBones;
            b.rArm.rotateOnWorldAxis(_swingAxis, sw);  b.rArm.updateMatrixWorld(true);
            b.lArm.rotateOnWorldAxis(_swingAxis, -sw); b.lArm.updateMatrixWorld(true);
            b.rFore.rotateOnWorldAxis(_swingAxis, sw * 0.35);
            b.lFore.rotateOnWorldAxis(_swingAxis, -sw * 0.35);
          }
        }
      }
      if (id === this.myId) a.obj.visible = !this.fp;
    }

    // enemies visuals
    this.enemies.update(dt, this.run, this.me());

    // bolts render
    this.g.fx.syncBolts(this.run.bolts, FLOOR_H, this.d.theme);

    // traps animate from sim phase
    for (const t of this.run.traps) {
      const m = this.objMeshes.get(t.id);
      if (!m) continue;
      if (m.userData.spikes) {
        // eruption burst the instant the spikes fire (steel glints + floor dust)
        if (t.state === "on" && m.userData._spkPrev !== "on") {
          const sp = m.getWorldPosition(new THREE.Vector3()); sp.y += 0.4;
          this.g.fx.burst(sp, 0xc8ccd8, 10, 4.2);
          this.g.fx.burst(sp, 0x6a5a42, 6, 2.6);
        }
        m.userData._spkPrev = t.state;
        // fully retracted below the floor (-1.9), a warning peek (-1.5), full thrust (0)
        const target = t.state === "on" ? 0.1 : t.state === "warn" ? -1.5 : -1.9;
        m.userData.spikes.position.y += (target - m.userData.spikes.position.y) * Math.min(1, dt * (t.state === "on" ? 24 : 7));
      }
      if (m.userData.ventDisc) {
        const mat = m.userData.ventDisc.material;
        mat.emissiveIntensity = t.state === "on" ? 2.4 : t.state === "warn" ? 1.1 : 0.25;
        if (t.state === "on") {                       // a rising cloud of sickly-green poison gas
          const base = m.getWorldPosition(new THREE.Vector3());
          for (let i = 0; i < 3; i++) this.g.fx.spawn(
            new THREE.Vector3(base.x + (Math.random() - .5) * 1.8, base.y + 0.2, base.z + (Math.random() - .5) * 1.8),
            new THREE.Vector3((Math.random() - .5) * .5, 1.1 + Math.random() * 0.8, (Math.random() - .5) * .5),
            0.9, 2.2, m.userData.ventGas || 0x4fdd52);
        }
      }
      if (m.userData.jetLight) {
        // FIRE JET: warn = pilot hiss/glow, on = roaring flame cone down the facing dir
        const L = m.userData.jetLight;
        L.intensity = t.state === "on" ? 4 + Math.random() * 2.5 : t.state === "warn" ? 0.8 : 0;
        if (t.state === "on") {
          const [dx, dz] = [[0, 1], [1, 0], [0, -1], [-1, 0]][(m.userData.jetRot || 0) % 4];
          const base = m.getWorldPosition(new THREE.Vector3());
          // Real-fire look: layered flame tongues down the cone — a hot white/yellow
          // core at the nozzle grading to orange, dark smoke curling off the tips,
          // plus a few buoyant embers. Denser + colour-graded by distance for a
          // roaring jet rather than a sparse spray.
          for (let i = 0; i < 11; i++) {
            const t01 = Math.random();
            const along = 0.3 + t01 * 10.5;                 // spans the full ~12u burn cone
            const spread = 0.35 + t01 * 1.15;               // widens with distance (cone)
            const px = base.x + dx * along + (Math.random() - .5) * spread + (dz * (Math.random() - .5) * spread);
            const pz = base.z + dz * along + (Math.random() - .5) * spread + (dx * (Math.random() - .5) * spread);
            const py = base.y + 0.7 + Math.random() * 0.5 + t01 * 0.7;
            // colour by how far along the tongue: core white-hot → yellow → orange → smoke
            const col = t01 < 0.18 ? 0xffe08a : t01 < 0.5 ? 0xffb028 : t01 < 0.82 ? 0xff6a18 : 0x2a2320;
            const spd = 5.5 + Math.random() * 3.5;
            this.g.fx.spawn(
              new THREE.Vector3(px, py, pz),
              new THREE.Vector3(dx * spd, 1.0 + Math.random() * 1.6 + t01 * 1.2, dz * spd), // buoyant lift grows down the tongue
              0.4 + Math.random() * 0.35 + t01 * 0.35, 1.4 + t01 * 0.8, col);
          }
          // a couple of rising embers that pop off the flame
          if (Math.random() < 0.6) this.g.fx.spawn(
            new THREE.Vector3(base.x + dx * (1 + Math.random() * 6), base.y + 1.0, base.z + dz * (1 + Math.random() * 6)),
            new THREE.Vector3((Math.random() - .5) * 1.2, 2.2 + Math.random() * 1.6, (Math.random() - .5) * 1.2),
            0.12, 1.3, 0xffd23a);
          if (t._sfxT == null || t._sfxT < this.run.time - 1.3) { t._sfxT = this.run.time; this.g.audio.sfx("fire"); }
        }
      }
      if (m.userData.pitLid && t.open && !m.userData.pitOpened) {
        // tile falls away → a real HOLE (black shaft + rim), lid gone
        m.userData.pitOpened = true;
        m.userData.pitLid.visible = false;
        const hole = new THREE.Mesh(new THREE.PlaneGeometry(CELL * 0.94, CELL * 0.94).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: 0x000000 }));
        hole.position.y = 0.055;
        const rim = new THREE.Mesh(new THREE.RingGeometry(CELL * 0.44, CELL * 0.5, 4).rotateX(-Math.PI / 2).rotateY(Math.PI / 4),
          new THREE.MeshBasicMaterial({ color: 0x3a3326 }));
        rim.position.y = 0.06;
        m.add(hole, rim);
      }
    }

    // explosive barrels track their sim entity (players shove them around)
    if (this.run.barrels) for (const b of this.run.barrels) {
      if (!b.alive || !b.moved) continue;
      const bm = this.objMeshes.get(b.src);
      if (bm) { bm.position.x = b.x; bm.position.z = b.z; }
    }

    // wall cutaway: any wall between the camera and the player sinks down
    this._wallCutaway(dt);

    // door mixers + hinge swings
    for (const [, dl] of this.doorLeafs) {
      if (dl.mixer) dl.mixer.update(dt);
      if (dl.hinge && Math.abs(dl.targetA - dl.curA) > 0.001) {
        dl.curA += (dl.targetA - dl.curA) * Math.min(1, dt * 9);
        dl.hinge.rotation.y = dl.curA;
      }
    }

    // lava/water sheet animation + lava embers
    const t = performance.now() / 1000;
    for (const m of this.lavaMats) if (m.uniforms) m.uniforms.uTime.value = t;
    for (const m of this.waterMats) if (m.uniforms) m.uniforms.uTime.value = t;
    if (this.dress) this.dress.update(t, dt);
    // pulse the gold ring under unopened chests
    const pulse = 0.55 + 0.35 * (0.5 + 0.5 * Math.sin(t * 3));
    const lidK = 1 - Math.pow(0.0015, dt); // frame-rate independent ease (~0.35s open)
    for (const [id, m] of this.objMeshes) {
      const glow = m.userData && m.userData.chestGlow;
      if (glow) { const opened = this.run.openedChests && this.run.openedChests.has(id); glow.visible = !opened; if (!opened) { glow.material.opacity = pulse; glow.scale.setScalar(1 + 0.06 * Math.sin(t * 3)); } }
      // ease the chest lid toward its target angle (open swings only the lid up)
      const lid = m.userData && m.userData.lid;
      if (lid && m.userData.lidTarget !== undefined && Math.abs(lid.rotation.x - m.userData.lidTarget) > 0.001) {
        lid.rotation.x += (m.userData.lidTarget - lid.rotation.x) * lidK;
      }
    }
    if (this.lavaSpots.length && Math.random() < 0.3) {
      const s = this.lavaSpots[(Math.random() * this.lavaSpots.length) | 0];
      const me0 = this.me();
      if (me0 && s.f === me0.f && Math.abs(s.x - me0.x) < 30 && Math.abs(s.z - me0.z) < 30)
        this.g.fx.spawn(new THREE.Vector3(s.x + (Math.random() - .5) * 2.6, s.f * FLOOR_H + 0.3, s.z + (Math.random() - .5) * 2.6),
          new THREE.Vector3((Math.random() - .5) * .4, 1.4 + Math.random(), (Math.random() - .5) * .4), 0.7, 2.0, 0xff7a22);
    }

    // target lock: TAB hard-lock (cycles nearby enemies) beats the soft auto-pick
    const meT = this.me();
    if (meT && meT.alive && !meT.escaped) {
      if (this.lockedId) {
        const le = this.run.enemies.find((x) => x.id === this.lockedId);
        if (le && le.alive && le.f === meT.f && ((le.x - meT.x) ** 2 + (le.z - meT.z) ** 2) < 20 * 20) this.target = le;
        else { this.lockedId = null; this.target = E.pickTarget(this.run, meT); }
      } else this.target = E.pickTarget(this.run, meT);
      if (this.target) {
        const e = this.target;
        const ect = D.cellType(this.d, e.f, E.w2c(e.x), E.w2c(e.z));
        this.targetRing.visible = true;
        this.targetRing.position.set(e.x, e.f * FLOOR_H + D.cellHeight(this.d, e.f, E.w2c(e.x), E.w2c(e.z)) + 0.06, e.z);
        this.targetRing.material.opacity = 0.6 + Math.sin(t * 6) * 0.25;
        this.g.hud.setTarget(e, this.d);
      } else {
        this.targetRing.visible = false;
        this.g.hud.setTarget(null);
      }
    } else { this.targetRing.visible = false; this.g.hud.setTarget(null); }
    const meK = this.me();
    for (const [, m] of this.itemMeshes) {
      if (!m.userData.spinKey || !m.visible || (m.parent && !m.parent.visible)) continue;
      m.children.forEach((c) => { if (!c.isPointLight) c.rotation.y = t * 1.8; });
      if (meK) {
        m.getWorldPosition(_kwp);
        if ((_kwp.x - meK.x) ** 2 + (_kwp.z - meK.z) ** 2 < 900) { _kwp.y += 1.2; this.g.fx.lightReq(_kwp, 0xffd769, 5, 6); }
      }
    }
    for (const [, m] of this.objMeshes) if (m.userData.portal) m.userData.portal.rotation.z = t;
    // big-map perf: only the ~10 nearest lights burn fragments; the rest sleep
    this._lightT = (this._lightT || 0) - dt;
    const meL = this.me();
    if (meL && this._lightT <= 0) {
      this._lightT = 0.25;
      const scored = this.lightPool.map((L) => {
        L.grp.getWorldPosition(L.wp); L.wp.y += L.y;
        return { L, d2: (L.wp.x - meL.x) ** 2 + (L.wp.z - meL.z) ** 2 + (L.f !== meL.f ? 1e6 : 0) };
      }).filter((s) => s.d2 < 3600).sort((a, b) => a.d2 - b.d2);
      this.lightSlots.forEach((sl, i) => {
        const L = scored[i] ? scored[i].L : null;
        sl.userData.L = L;
        if (L) { sl.position.copy(L.wp); sl.color.copy(L.color); sl.distance = L.dist; sl.decay = L.decay; }
      });
    }
    for (const sl of this.lightSlots) {
      const L = sl.userData.L;
      sl.intensity = L ? L.base * (1 + Math.sin(t * 8.5 + L.grp.position.x * 2.1) * 0.14) : 0;
    }
    const myA = this.actors && this.actors.get(this.myId);
    if (myA && this.lantern) { this.lantern.position.copy(myA.grp.position); this.lantern.position.y += 2.6; }

    // aim reticle (Aim: Mouse, pointer devices only)
    if (this.aimReticle) {
      const ag = this._aimGround, on = !!(ag && !this.g.hud.modalOpen && this.g.settings.aim !== "move" && this._aimSrc === "mouse");
      this.aimReticle.visible = on;
      const el = this.g.renderer.domElement; const want = on ? "crosshair" : ""; if (el.style.cursor !== want) el.style.cursor = want;
      if (on) {
        this.aimReticle.position.set(ag.x, ag.y + 0.08, ag.z);
        const dc = Math.hypot(this.g.camera.position.x - ag.x, this.g.camera.position.z - ag.z), k = (1 + Math.sin(t * 5) * 0.06) * Math.max(1, dc / 8); this.aimReticle.scale.set(k, 1, k);   // keeps a readable size when the cursor is far away
        this.aimReticle.rotation.y = t * 0.6;
        this.aimReticle.userData.mat.color.setHex(this.target && this.target.alive && Math.hypot(this.target.x - ag.x, this.target.z - ag.z) < 1.6 ? 0xff7a7a : 0xffd9a0);
      }
    }
    // camera
    const p = this.me();
    if (p) {
      const py = p.f * FLOOR_H + (p.climb ? climbY(p) : 0);
      if (this.fp) {
        const eye = new THREE.Vector3(p.x, py + 1.62, p.z);
        this.g.camera.position.copy(eye);
        const look = new THREE.Vector3(
          p.x + Math.sin(this.camYaw) * Math.cos(this.camPitch),
          py + 1.62 - Math.sin(this.camPitch),
          p.z + Math.cos(this.camYaw) * Math.cos(this.camPitch));
        this.g.camera.lookAt(look);
      } else {
        const back = new THREE.Vector3(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw));
        const target = new THREE.Vector3(p.x, py + 1.5, p.z);
        // subtle lean toward the cursor (Aim: Mouse): the rig drifts up to ~1.6 u toward where you point
        const ap = this._aimPt;
        if (ap && !this.g.hud.modalOpen) _leanW.set(ap.x - p.x, 0, ap.z - p.z); else _leanW.set(0, 0, 0);
        const ll = _leanW.length(); if (ll > 0.01) _leanW.multiplyScalar(Math.min(1.6, ll * 0.2) / ll);
        if (this._lean) { this._lean.lerp(_leanW, Math.min(1, dt * 3.5)); target.add(this._lean); }
        const desired = target.clone()
          .addScaledVector(back, this.camDist * Math.cos(this.camPitch))
          .add(new THREE.Vector3(0, this.camDist * Math.sin(this.camPitch) * 0.9 + 0.4, 0));
        // simple camera collision: pull in if a wall cell blocks the ray
        this.g.camera.position.lerp(desired, Math.min(1, dt * 10));
        this.g.camera.lookAt(target);
      }
      // net: my state out
      if (this.session) this.session.sendPlayerState(p);
      // HUD
      this.g.hud.updateEscape(this, p);
    }
  }

  // net feeds
  netPlayerState(id, s) {
    const p = this.run.players.find((pl) => pl.id === id);
    if (!p) return;
    p.remote = true;
    p.x = s.x; p.z = s.z; p.yaw = s.yaw; p.f = s.f;
    p.hp = s.hp; p.alive = s.a !== 0; p.escaped = !!s.esc;
    p.netMoving = !!s.mv;
    p.input.sprint = !!s.sp;
    // visible gear follows the wearer across the wire
    if ((s.wt || 0) !== (p.weaponTier || 0) || (s.at || 0) !== (p.armorTier || 0)) {
      p.weaponTier = s.wt || 0; p.armorTier = s.at || 0;
      const a = this.actors.get(id);
      if (a) this._refreshEquip(a);
    }
  }
  netEvent(ev) {
    // phit aimed at ME: the host's enemy sim hit my player — apply the damage
    // to my own (authoritative) sim; the sim will emit its own phit for display
    if (ev.type === "phit" && ev.id === this.myId) {
      const me = this.me();
      if (me) E.damagePlayer(this.run, me, ev.dmg, ev.src);
      return;
    }
    if (ev.type === "eshoot" && ev.bid && !this.simEnemies) {
      // spawn the hostile bolt locally as a visual (damage is host-authority)
      if (!this.run.bolts.some((b) => b.id === ev.bid))
        this.run.bolts.push({ id: ev.bid, owner: ev.id, hostile: true, f: ev.f, x: ev.x, z: ev.z, vx: ev.vx, vz: ev.vz, ttl: 1.6, dmg: 0 });
    }
    this._applyRemoteEventLocal(ev);
    this._handleEvents([ev], true);
  }
  _applyRemoteEventLocal(ev) {
    const st = this.run;
    if (ev.type === "door") { if (ev.open) st.openDoors.add(ev.id); else st.openDoors.delete(ev.id); }
    if (ev.type === "unlock") st.unlockedDoors.add(ev.id);
    if (ev.type === "chest") st.openedChests.add(ev.id);
    if (ev.type === "keyTake") st.takenItems.add(ev.id);
    if (ev.type === "decorBreak") st.brokenDecor && st.brokenDecor.add(ev.id);
    if (ev.type === "ehit") { const e = st.enemies.find((x) => x.id === ev.id); if (e) { e.hp = ev.hp; e.hurtT = 0.25; if (e.hp <= 0 && e.alive) { e.alive = false; if (e.key) { e.droppedKey = e.key; e.key = null; } } } }
    if (ev.type === "edied") { const e = st.enemies.find((x) => x.id === ev.id); if (e && e.alive) { e.alive = false; if (e.key) { e.droppedKey = e.key; e.key = null; } } }
    if (ev.type === "escape") { const p = st.players.find((x) => x.id === ev.by || x.id === ev.id); if (p) p.escaped = true; }
  }

  /** A teammate left the session: drop their player + actor from this run. */
  removeRunPlayer(id) {
    if (!this.run || id === this.myId) return;
    const a = this.actors.get(id);
    if (a) { if (a.grp.parent) a.grp.parent.remove(a.grp); this.actors.delete(id); }
    E.removePlayer(this.run, id);
    this._handleEvents(E.drainEvents(this.run), true);   // may emit runOver → results
  }

  // enemy state from host (guest side)
  netEnemies(list) {
    for (const row of list) {
      const [id, x, z, yaw, hp, alive, state, f] = row;
      const e = this.run.enemies.find((en) => en.id === id);
      if (!e) continue;
      e.x = x; e.z = z; e.yaw = yaw; e.hp = hp; e.f = f;
      e.state = state === 1 ? "chase" : "patrol";
      if (!alive && e.alive) {
        e.alive = false; if (e.key) { e.droppedKey = e.key; e.key = null; }
        this.enemies.onDeath({ id: e.id, x: e.x, z: e.z, f: e.f, key: e.droppedKey });
        if (e.droppedKey && !this.itemMeshes.has("drop:" + e.droppedKey) && !this.run.takenItems.has(e.droppedKey)) this._spawnDroppedKey({ x: e.x, z: e.z, f: e.f, key: e.droppedKey });
      }
      e.moving = true;
    }
  }
  packEnemies() {
    return this.run.enemies.filter((e) => e.alive || e._sentDead !== true).map((e) => {
      if (!e.alive) e._sentDead = true;
      return [e.id, +e.x.toFixed(2), +e.z.toFixed(2), +e.yaw.toFixed(2), Math.round(e.hp), e.alive ? 1 : 0, e.state === "chase" ? 1 : 0, e.f];
    });
  }

  state() {
    const p = this.me();
    return p ? {
      x: p.x, z: p.z, f: p.f, hp: p.hp, keys: p.keys, gold: p.gold, potions: p.potions,
      alive: p.alive, escaped: p.escaped, time: this.run.time,
      enemies: this.run.enemies.filter((e) => e.alive).length,
      doorsOpen: [...this.run.openDoors], over: this.run.over,
    } : null;
  }
}

/** During a stair climb the render Y lerps between the two floors while the
 *  sim's p.f flips at the halfway point — return the offset vs p.f*FLOOR_H. */
function climbY(p) {
  const k = Math.max(0, Math.min(1, p.climb.t));
  const f0 = p.f === p.climb.tf ? (p.climb.up ? p.climb.tf - 1 : p.climb.tf + 1) : p.f;
  const worldY = (f0 + (p.climb.tf - f0) * k) * FLOOR_H;
  return worldY - p.f * FLOOR_H;
}

export function fmtTime(t) {
  const m = Math.floor(t / 60), s = Math.floor(t % 60), ms = Math.floor((t % 1) * 10);
  return (m ? m + ":" + String(s).padStart(2, "0") : s + "") + "." + ms + (m ? "" : "s");
}
