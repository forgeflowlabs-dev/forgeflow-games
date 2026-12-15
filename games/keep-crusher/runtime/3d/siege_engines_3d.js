/**
 * Keep Crusher — Hero-Grade 3D Specialized Siege Launchers, Animated Crew & 9 Ordnance Meshes
 * Launchers:
 *  1. War Trebuchet (Cross-Braced Counterweight A-Frame + Granite Caisson + Ratchet Winch)
 *  2. Dragon-Maw Fireball Launcher (Articulated Fanged Bronze Dragon Head + Eternal Magma Brazier)
 *  3. Dwarven Torsion Catapult (Rune-Boss Heavy Frame + Dual Braided Torsion Skeins + Siege Spikes)
 *  4. Stormcaller Siege Ballista (Twin-Limb Lightning Arbalest + Live Taut Glowing Bowstrings)
 *  5. Imperial Bombard Cannon (Multi-Banded Hollow Bore Artillery + Screw Jack + Munition Rack)
 *  6. Obsidian Hellfire Mortar (Jagged Volcanic Crystal Buttresses + Chained Caldera Mortar)
 */

import * as THREE from 'three';
import { batchStaticSubmeshes, disposeObjectGeometries } from './mesh_batching.js';

const woodMat = new THREE.MeshStandardMaterial({ color: 0x7c4e2b, roughness: 0.72, metalness: 0.08 });
const darkWoodMat = new THREE.MeshStandardMaterial({ color: 0x4b2e19, roughness: 0.78, metalness: 0.09 });
const ironMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.32, metalness: 0.84 });
const darkIronMat = new THREE.MeshStandardMaterial({ color: 0x282e38, roughness: 0.36, metalness: 0.86 });
const obsidianMat = new THREE.MeshStandardMaterial({ color: 0x1a1722, roughness: 0.24, metalness: 0.78 });
const matteBoreMat = new THREE.MeshStandardMaterial({ color: 0x07090c, roughness: 0.96, metalness: 0.08 });
const bronzeMat = new THREE.MeshStandardMaterial({ color: 0xc9943e, roughness: 0.26, metalness: 0.86 });
const crimsonArmorMat = new THREE.MeshStandardMaterial({ color: 0x8a1515, roughness: 0.44, metalness: 0.36 });
const royalBlueClothMat = new THREE.MeshStandardMaterial({ color: 0x1e40af, roughness: 0.68, metalness: 0.08 });
const skinMat = new THREE.MeshStandardMaterial({ color: 0xe2b494, roughness: 0.7 });
const ropeMat = new THREE.MeshStandardMaterial({ color: 0xcbb17d, roughness: 0.85, metalness: 0.04 });
const stoneBallastMat = new THREE.MeshStandardMaterial({ color: 0x8b929c, roughness: 0.84, metalness: 0.06 });

const magmaGlowMat = new THREE.MeshStandardMaterial({
  color: 0xff8800,
  emissive: 0xff5500,
  emissiveIntensity: 2.35,
  roughness: 0.28
});
const stormGlowMat = new THREE.MeshStandardMaterial({
  color: 0xbae6fd,
  emissive: 0x0ea5e9,
  emissiveIntensity: 2.35,
  roughness: 0.18
});

function createSpokedWheel(radius = 0.72, width = 0.26, rimMat = ironMat) {
  const g = new THREE.Group();
  const tire = new THREE.Mesh(new THREE.TorusGeometry(radius, width * 0.34, 10, 28), rimMat);
  const felloe = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.87, width * 0.4, 8, 24), darkWoodMat);
  tire.castShadow = true;
  g.add(tire, felloe);

  // 8 Heavy Radial Oak Spokes
  for (let i = 0; i < 4; i++) {
    const spoke = new THREE.Mesh(
      new THREE.BoxGeometry(radius * 1.74, width * 0.26, width * 0.34),
      woodMat
    );
    spoke.rotation.z = (i * Math.PI) / 4;
    g.add(spoke);
  }

  // Iron Rim Studs
  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI) / 4;
    const stud = new THREE.Mesh(new THREE.SphereGeometry(0.048, 6, 6), bronzeMat);
    stud.position.set(Math.cos(ang) * radius, Math.sin(ang) * radius, width * 0.26);
    g.add(stud);
  }

  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.28, radius * 0.3, width * 1.42, 14),
    bronzeMat
  );
  hub.rotation.x = Math.PI * 0.5;
  const linchPin = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.26, 0.08), darkIronMat);
  linchPin.position.z = width * 0.68;
  g.add(hub, linchPin);
  return g;
}

function createSiegeCrewman(isMaster = true) {
  const crew = new THREE.Group();
  // Boots & legs
  for (const lz of [-0.13, 0.13]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.48, 8), darkIronMat);
    leg.position.set(0, 0.24, lz);
    leg.castShadow = true;
    crew.add(leg);
  }
  // Padded Gambeson Tunic + Leather Belt
  const tunic = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.26, 0.62, 10),
    isMaster ? royalBlueClothMat : crimsonArmorMat
  );
  tunic.position.y = 0.74;
  tunic.castShadow = true;
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.245, 0.245, 0.09, 10), darkWoodMat);
  belt.position.y = 0.62;
  const pauldronL = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), ironMat);
  pauldronL.position.set(0, 0.98, -0.24);
  const pauldronR = pauldronL.clone();
  pauldronR.position.z = 0.24;

  // Head + Medieval Kettle-Helm
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 10), skinMat);
  head.position.y = 1.2;
  const helmBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.3, 0.05, 12), ironMat);
  helmBrim.position.y = 1.28;
  const helmDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
    isMaster ? bronzeMat : ironMat
  );
  helmDome.position.y = 1.27;
  helmDome.castShadow = true;

  // Articulated Action Arm (pulls lanyard / cranks winch!)
  const actionArm = new THREE.Group();
  actionArm.position.set(0.04, 0.96, isMaster ? 0.25 : -0.25);
  const armMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.06, 0.46, 8), royalBlueClothMat);
  armMesh.position.set(0.18, -0.06, 0);
  armMesh.rotation.z = Math.PI * 0.38;
  const tool = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.035, 0.42, 6),
    isMaster ? bronzeMat : woodMat
  );
  tool.position.set(0.36, 0.08, 0);
  actionArm.add(armMesh, tool);

  crew.add(tunic, belt, pauldronL, pauldronR, head, helmBrim, helmDome, actionArm);
  crew.userData.actionArm = actionArm;
  return crew;
}

export function createPayloadMesh(payloadId = 'boulder', elementalTrait = 'none') {
  const group = new THREE.Group();

  if (
    payloadId === 'fireball' ||
    payloadId === 'fireball_sub' ||
    payloadId === 'fireball_meteor'
  ) {
    const r = payloadId === 'fireball_sub' ? 0.46 : 0.65;
    const core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(r * 0.88, 2),
      new THREE.MeshStandardMaterial({
        color: 0xfff3b0,
        emissive: 0xff6200,
        emissiveIntensity: 2.6,
        roughness: 0.22
      })
    );
    const crust = new THREE.Mesh(new THREE.DodecahedronGeometry(r * 0.93, 0), obsidianMat);
    crust.scale.set(1.02, 0.72, 0.85);
    const cage1 = new THREE.Mesh(new THREE.TorusGeometry(r * 0.97, 0.055, 8, 20), bronzeMat);
    const cage2 = cage1.clone();
    cage2.rotation.x = Math.PI * 0.5;
    group.add(core, crust, cage1, cage2);
    return group;
  }

  if (payloadId === 'fire_arrow') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.45, 6), woodMat);
    shaft.rotation.z = -Math.PI * 0.5;
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.38, 6), magmaGlowMat);
    head.rotation.z = -Math.PI * 0.5;
    head.position.x = 0.82;
    const fletch = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.04), crimsonArmorMat);
    fletch.position.x = -0.62;
    group.add(shaft, head, fletch);
    return group;
  }

  if (payloadId === 'cryo_sphere') {
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.56, 1),
      new THREE.MeshStandardMaterial({
        color: 0xe0f2fe,
        emissive: 0x0284c7,
        emissiveIntensity: 2.25,
        roughness: 0.1,
        metalness: 0.32
      })
    );
    const ringA = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.048, 8, 22), stormGlowMat);
    const ringB = ringA.clone();
    ringB.rotation.y = Math.PI * 0.5;
    ringB.rotation.x = Math.PI * 0.25;
    group.add(core, ringA, ringB);
    return group;
  }

  if (payloadId === 'boulder') {
    const geo = new THREE.DodecahedronGeometry(0.68, 1);
    const mat = new THREE.MeshStandardMaterial({ color: 0x979ea8, roughness: 0.8, metalness: 0.08 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    const band1 = new THREE.Mesh(new THREE.TorusGeometry(0.65, 0.05, 8, 18), ironMat);
    const band2 = band1.clone();
    band2.rotation.y = Math.PI * 0.5;
    group.add(mesh, band1, band2);
  } else if (payloadId === 'cluster_sub') {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.46, 18, 14), ironMat);
    ball.castShadow = true;
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.05, 8, 18), bronzeMat);
    group.add(ball, band);
  } else if (payloadId === 'cluster') {
    const offsets = [
      [0, 0.28, 0],
      [-0.26, -0.2, 0.2],
      [0.26, -0.2, -0.2]
    ];
    for (const [ox, oy, oz] of offsets) {
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.36, 16, 12), ironMat);
      ball.position.set(ox, oy, oz);
      ball.castShadow = true;
      group.add(ball);
    }
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.065, 8, 18), bronzeMat);
    const band2 = band.clone();
    band2.rotation.x = Math.PI * 0.5;
    group.add(band, band2);
  } else if (payloadId === 'drill') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 1.22, 12), woodMat);
    body.rotation.z = -Math.PI * 0.5;
    body.castShadow = true;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.84, 12), ironMat);
    cone.rotation.z = -Math.PI * 0.5;
    cone.position.x = 0.98;
    cone.castShadow = true;
    for (const sx of [0.55, 0.78]) {
      const spiral = new THREE.Mesh(new THREE.TorusGeometry(0.3 - (sx - 0.55) * 0.4, 0.052, 6, 14), bronzeMat);
      spiral.rotation.y = Math.PI * 0.5;
      spiral.position.x = sx;
      group.add(spiral);
    }
    for (const fz of [-1, 1]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.06, 0.62), darkIronMat);
      fin.position.set(-0.42, 0, fz * 0.25);
      group.add(fin);
    }
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.32, 0.28, 10), magmaGlowMat);
    nozzle.rotation.z = -Math.PI * 0.5;
    nozzle.position.x = -0.68;
    group.add(body, cone, nozzle);
  } else if (payloadId === 'greek_fire' || payloadId === 'greek_fire_droplet') {
    const r = payloadId === 'greek_fire_droplet' ? 0.34 : 0.6;
    const pot = new THREE.Mesh(
      new THREE.SphereGeometry(r, 16, 12),
      new THREE.MeshStandardMaterial({
        color: 0xa85226,
        emissive: 0x22c55e,
        emissiveIntensity: payloadId === 'greek_fire_droplet' ? 2.2 : 0.65,
        roughness: 0.46
      })
    );
    pot.castShadow = true;
    group.add(pot);
    if (payloadId === 'greek_fire') {
      const neck = new THREE.Mesh(
        new THREE.CylinderGeometry(0.26, 0.32, 0.35, 12),
        new THREE.MeshStandardMaterial({ color: 0x4ade80, emissive: 0x4ade80, emissiveIntensity: 2.2 })
      );
      neck.position.y = 0.54;
      for (const hz of [-0.44, 0.44]) {
        const handle = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.045, 6, 12), bronzeMat);
        handle.position.set(0, 0.28, hz);
        group.add(handle);
      }
      group.add(neck);
    }
  } else if (payloadId === 'thunder_keg') {
    const cask = new THREE.Mesh(
      new THREE.CylinderGeometry(0.52, 0.52, 0.98, 16),
      new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.56 })
    );
    cask.rotation.x = Math.PI * 0.5;
    cask.castShadow = true;
    for (const hz of [-0.3, 0, 0.3]) {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.53, 0.05, 8, 18), ironMat);
      hoop.position.z = hz;
      group.add(hoop);
    }
    const spark = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 8), magmaGlowMat);
    spark.position.set(0, 0.58, 0);
    group.add(cask, spark);
  } else if (payloadId === 'grapple') {
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.46, 0), ironMat);
    core.castShadow = true;
    group.add(core);
    for (let i = 0; i < 3; i++) {
      const ang = (i * Math.PI * 2) / 3;
      const claw = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.075, 8, 14, Math.PI * 1.25), bronzeMat);
      claw.position.set(Math.cos(ang) * 0.28, 0, Math.sin(ang) * 0.28);
      claw.rotation.y = ang;
      group.add(claw);
    }
  } else if (payloadId === 'colossus_anvil' || payloadId === 'colossus_anvil_drop') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.36, 0.82), darkIronMat);
    base.position.y = -0.32;
    const waist = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.42, 0.62), ironMat);
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.38, 0.78), ironMat);
    top.position.y = 0.34;
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.68, 12), bronzeMat);
    horn.rotation.z = -Math.PI * 0.5;
    horn.position.set(0.96, 0.34, 0);
    const crest = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.2, 0),
      new THREE.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xf59e0b, emissiveIntensity: 1.8 })
    );
    crest.position.set(0, 0.02, 0.35);
    base.castShadow = true;
    top.castShadow = true;
    group.add(base, waist, top, horn, crest);
  }

  if (elementalTrait === 'dragonfire' || elementalTrait === 'hellfire') {
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.055, 8, 20), magmaGlowMat);
    group.add(halo);
  } else if (elementalTrait === 'lightning') {
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.74, 0.048, 8, 20), stormGlowMat);
    group.add(halo);
  }

  return group;
}

export class SiegeEngineRig3D {
  constructor(showCompassRing = true) {
    this.root = new THREE.Group();
    this.showCompassRing = showCompassRing;
    this.engineId = null;
    this.armPivot = null;
    this.counterweight = null;
    this.barrelGroup = null;
    this.ballistaLimbL = null;
    this.ballistaLimbR = null;
    this.bowstringLine = null;
    this.screwJack = null;
    this.winchDrum = null;
    this.crewmen = [];
    this.aimCompassGroup = null;
    this.powerArcMat = null;
    this.sightBeamMat = null;
    this.loadedPayloadGroup = new THREE.Group();
    this.fireAnimProgress = 1.0;
    this.currentTension = 0.78;
    this.currentPitchDeg = 34;
    this.currentYawDeg = 0;
    this.time = 0;
    this.setChassis('trebuchet', 'boulder');
  }

  setChassis(engineId = 'trebuchet', payloadId = 'boulder') {
    this.engineId = engineId;
    // Free the previous chassis' GPU geometry (it used to leak on every battle start / hot-swap).
    disposeObjectGeometries(this.root);
    this.root.userData.batchedGeometries = [];
    while (this.root.children.length) {
      this.root.remove(this.root.children[0]);
    }
    this.armPivot = null;
    this.counterweight = null;
    this.barrelGroup = null;
    this.ballistaLimbL = null;
    this.ballistaLimbR = null;
    this.bowstringLine = null;
    this.screwJack = null;
    this.winchDrum = null;
    this.crewmen = [];
    this.loadedPayloadGroup = new THREE.Group();

    if (this.showCompassRing) {
      this._buildAimCompassRing();
      this._buildSiegeCrew();
    }

    if (engineId === 'trebuchet') this._buildTrebuchet();
    else if (engineId === 'dragon_fireball') this._buildDragonFireballLauncher();
    else if (engineId === 'catapult') this._buildCatapult();
    else if (engineId === 'storm_ballista') this._buildStormBallista();
    else if (engineId === 'hellfire_mortar') this._buildHellfireMortar();
    else this._buildBombard();

    this.setLoadedPayload(payloadId, true);

    // Merge static chassis parts (beams, bolts, wheels...) around every animated pivot.
    batchStaticSubmeshes(this.root, {
      keep: [
        this.armPivot,
        this.counterweight,
        this.barrelGroup,
        this.ballistaLimbL,
        this.ballistaLimbR,
        this.bowstringLine,
        this.screwJack,
        this.winchDrum,
        this.aimCompassGroup,
        this.loadedPayloadGroup,
        ...this.crewmen
      ].filter(Boolean)
    });
  }

  _buildSiegeCrew() {
    const master = createSiegeCrewman(true);
    master.position.set(-1.35, 0, 2.38);
    master.rotation.y = -0.25;
    const loader = createSiegeCrewman(false);
    loader.position.set(-1.65, 0, -2.35);
    loader.rotation.y = 0.25;
    this.root.add(master, loader);
    this.crewmen = [master, loader];
  }

  _buildAimCompassRing() {
    this.aimCompassGroup = new THREE.Group();
    this.aimCompassGroup.position.y = 0.04;

    const ringGeo = new THREE.RingGeometry(3.48, 3.74, 56);
    ringGeo.rotateX(-Math.PI * 0.5);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xd99b26,
      transparent: true,
      opacity: 0.46,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    this.aimCompassGroup.add(new THREE.Mesh(ringGeo, ringMat));

    const powerGeo = new THREE.RingGeometry(3.12, 3.36, 36, 1, -Math.PI * 0.3, Math.PI * 0.6);
    powerGeo.rotateX(-Math.PI * 0.5);
    this.powerArcMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.68,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    this.aimCompassGroup.add(new THREE.Mesh(powerGeo, this.powerArcMat));

    // Ground Firing-Plane Sight Strip on the Siege Camp (ends cleanly at camp cliff x = +10.8m — NEVER crosses moat!)
    this.sightBeamMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.38,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    for (let i = 0; i < 5; i++) {
      const dashGeo = new THREE.PlaneGeometry(0.95, 0.22 - i * 0.02);
      dashGeo.rotateX(-Math.PI * 0.5);
      const dash = new THREE.Mesh(dashGeo, this.sightBeamMat);
      dash.position.set(4.3 + i * 1.45, 0.02, 0);
      this.aimCompassGroup.add(dash);
    }

    const arrowGeo = new THREE.ConeGeometry(0.3, 0.68, 4);
    arrowGeo.rotateZ(-Math.PI * 0.5);
    const arrowMesh = new THREE.Mesh(
      arrowGeo,
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.9 })
    );
    arrowMesh.position.set(11.3, 0.05, 0);
    this.aimCompassGroup.add(arrowMesh);

    this.root.add(this.aimCompassGroup);
  }

  setLoadedPayload(payloadId, visible = true) {
    while (this.loadedPayloadGroup.children.length) {
      this.loadedPayloadGroup.remove(this.loadedPayloadGroup.children[0]);
    }
    const trait =
      this.engineId === 'dragon_fireball'
        ? 'dragonfire'
        : this.engineId === 'storm_ballista'
        ? 'lightning'
        : this.engineId === 'hellfire_mortar'
        ? 'hellfire'
        : 'none';
    if (visible && payloadId) {
      this.loadedPayloadGroup.add(createPayloadMesh(payloadId, trait));
    }
    this.loadedPayloadGroup.visible = visible;
  }

  triggerFireAnimation() {
    this.fireAnimProgress = 0.0;
    this.loadedPayloadGroup.visible = false;
  }

  _buildTrebuchet() {
    // Timber Sling Launch Chute Trough down center of frame
    const chuteFloor = new THREE.Mesh(new THREE.BoxGeometry(5.9, 0.14, 1.15), darkWoodMat);
    chuteFloor.position.set(-0.3, 0.18, 0);
    chuteFloor.receiveShadow = true;
    this.root.add(chuteFloor);
    for (const cz of [-0.62, 0.62]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(5.9, 0.28, 0.12), ironMat);
      rail.position.set(-0.3, 0.3, cz);
      this.root.add(rail);
    }

    for (const z of [-1.48, 1.48]) {
      const skid = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.46, 0.52), darkWoodMat);
      skid.position.set(0, 0.23, z);
      skid.castShadow = true;
      skid.receiveShadow = true;

      // Iron Skid End Caps
      for (const sx of [-3.08, 3.08]) {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.5, 0.56), darkIronMat);
        cap.position.set(sx, 0.24, z);
        this.root.add(cap);
      }

      const frontStrut = new THREE.Mesh(new THREE.BoxGeometry(0.38, 4.4, 0.38), woodMat);
      frontStrut.position.set(0.92, 2.15, z);
      frontStrut.rotation.z = 0.25;
      frontStrut.castShadow = true;

      const rearStrut = new THREE.Mesh(new THREE.BoxGeometry(0.38, 4.4, 0.38), woodMat);
      rearStrut.position.set(-0.92, 2.15, z);
      rearStrut.rotation.z = -0.25;
      rearStrut.castShadow = true;

      const upright = new THREE.Mesh(new THREE.BoxGeometry(0.4, 4.15, 0.4), woodMat);
      upright.position.set(0, 2.15, z);
      upright.castShadow = true;

      // Diagonal Lower Knee Braces + Riveted Iron Bearing Gusset
      const kneeF = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.85, 0.24), darkWoodMat);
      kneeF.position.set(1.78, 1.0, z);
      kneeF.rotation.z = 0.68;
      const kneeR = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.85, 0.24), darkWoodMat);
      kneeR.position.set(-1.78, 1.0, z);
      kneeR.rotation.z = -0.68;

      const bearingHousing = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.62, 0.58), darkIronMat);
      bearingHousing.position.set(0, 4.02, z);
      const bearingCap = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.64, 12), bronzeMat);
      bearingCap.rotation.x = Math.PI * 0.5;
      bearingCap.position.set(0, 4.02, z);

      this.root.add(skid, frontStrut, rearStrut, upright, kneeF, kneeR, bearingHousing, bearingCap);
    }

    for (const cx of [-2.45, 0, 2.45]) {
      const cross = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.4, 3.45), darkWoodMat);
      cross.position.set(cx, 0.32, 0);
      this.root.add(cross);
    }

    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 3.7, 14), ironMat);
    axle.rotation.x = Math.PI * 0.5;
    axle.position.set(0, 4.02, 0);

    // Twin Spoked Ratchet Winch Drum + Hand-Spikes
    this.winchDrum = new THREE.Group();
    this.winchDrum.position.set(-2.35, 1.05, 0);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 2.8, 14), ropeMat);
    drum.rotation.x = Math.PI * 0.5;
    this.winchDrum.add(drum);
    for (const wz of [-1.32, 1.32]) {
      const gear = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.14, 14), bronzeMat);
      gear.rotation.x = Math.PI * 0.5;
      gear.position.z = wz;
      const spikeA = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.1, 0.1), woodMat);
      spikeA.position.z = wz;
      const spikeB = spikeA.clone();
      spikeB.rotation.z = Math.PI * 0.5;
      this.winchDrum.add(gear, spikeA, spikeB);
    }
    this.root.add(axle, this.winchDrum);

    // Tapered Throwing Arm + Iron Reinforcing Bands
    this.armPivot = new THREE.Group();
    this.armPivot.position.set(0, 4.02, 0);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.27, 7.1, 10), woodMat);
    beam.rotation.z = Math.PI * 0.5;
    beam.position.set(-1.45, 0, 0);
    beam.castShadow = true;
    this.armPivot.add(beam);

    for (const bx of [-4.2, -2.6, -1.0, 0.8, 1.75]) {
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.18, 10), darkIronMat);
      collar.rotation.z = Math.PI * 0.5;
      collar.position.x = bx;
      this.armPivot.add(collar);
    }

    // Hinged Counterweight Caisson Basket Packed with Cut Granite Ballast Stones!
    this.counterweight = new THREE.Group();
    this.counterweight.position.set(1.75, 0, 0);
    for (const hz of [-0.52, 0.52]) {
      const hanger = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.48, 0.14), darkIronMat);
      hanger.position.set(0, -0.68, hz);
      this.counterweight.add(hanger);
    }
    const cwBox = new THREE.Mesh(new THREE.BoxGeometry(1.52, 1.32, 1.38), darkWoodMat);
    cwBox.position.y = -1.45;
    cwBox.castShadow = true;
    const cwBottomStrap = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.22, 1.44), darkIronMat);
    cwBottomStrap.position.y = -1.98;
    const cwTopRim = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.2, 1.46), bronzeMat);
    cwTopRim.position.y = -0.84;
    this.counterweight.add(cwBox, cwBottomStrap, cwTopRim);

    // Visible Stacked Granite Counterweight Stones crowning the basket
    for (const [sx, sy, sz] of [
      [-0.34, -0.66, -0.28],
      [0.34, -0.66, -0.26],
      [-0.28, -0.66, 0.3],
      [0.32, -0.64, 0.28],
      [0.0, -0.54, 0.0]
    ]) {
      const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), stoneBallastMat);
      stone.position.set(sx, sy, sz);
      this.counterweight.add(stone);
    }
    this.armPivot.add(this.counterweight);

    // Iron Release Prong & Rope Sling Pouch
    const prong = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.46, 8), ironMat);
    prong.position.set(-4.95, 0.24, 0);
    prong.rotation.z = 0.28;
    this.armPivot.add(prong);

    for (const sz of [-0.28, 0.28]) {
      const slingLine = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.72, 6), ropeMat);
      slingLine.position.set(-4.62, 0.24, sz * 0.6);
      slingLine.rotation.x = sz * 0.6;
      this.armPivot.add(slingLine);
    }
    const cradle = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.54, 0.28, 16), ropeMat);
    cradle.position.set(-4.55, 0.36, 0);
    this.armPivot.add(cradle);

    this.loadedPayloadGroup.position.set(-4.55, 0.84, 0);
    this.armPivot.add(this.loadedPayloadGroup);
    this.root.add(this.armPivot);
  }

  _buildDragonFireballLauncher() {
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(5.3, 0.66, 3.28), crimsonArmorMat);
    chassis.position.set(0, 0.76, 0);
    chassis.castShadow = true;
    const brassTrim = new THREE.Mesh(new THREE.BoxGeometry(5.42, 0.16, 3.4), bronzeMat);
    brassTrim.position.set(0, 1.05, 0);
    this.root.add(chassis, brassTrim);

    // Dorsal Bronze Dragon Spine Plates along side rails
    for (let i = 0; i < 4; i++) {
      for (const sz of [-1.58, 1.58]) {
        const spine = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.52, 4), bronzeMat);
        spine.position.set(-1.6 + i * 0.95, 1.32, sz);
        spine.rotation.z = -0.24;
        this.root.add(spine);
      }
    }

    for (const x of [-1.85, 1.85]) {
      for (const z of [-1.78, 1.78]) {
        const w = createSpokedWheel(0.76, 0.28, bronzeMat);
        w.position.set(x, 0.76, z);
        this.root.add(w);
      }
    }

    // Articulated Cast-Bronze Dragon Skull, Fanged Maw, Glowing Eyes & Swept Horns!
    const dragonProw = new THREE.Group();
    dragonProw.position.set(2.48, 1.68, 0);
    const upperSkull = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.58, 1.28), bronzeMat);
    upperSkull.position.y = 0.22;
    upperSkull.castShadow = true;
    const lowerJaw = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.34, 1.12), bronzeMat);
    lowerJaw.position.set(-0.04, -0.34, 0);
    lowerJaw.rotation.z = -0.22;
    const throatCore = new THREE.Mesh(new THREE.SphereGeometry(0.48, 12, 10), magmaGlowMat);
    throatCore.position.set(0.28, -0.06, 0);
    dragonProw.add(upperSkull, lowerJaw, throatCore);

    // Bronze Dragon Fangs
    for (const fz of [-0.46, -0.2, 0.2, 0.46]) {
      const fang = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.28, 6), bronzeMat);
      fang.rotation.x = Math.PI;
      fang.position.set(0.62, -0.08, fz);
      dragonProw.add(fang);
    }

    for (const hz of [-0.54, 0.54]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.2, 1.35, 8), bronzeMat);
      horn.rotation.z = Math.PI * 0.36;
      horn.rotation.x = hz * -0.22;
      horn.position.set(-0.42, 0.72, hz * 1.15);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), magmaGlowMat);
      eye.position.set(0.32, 0.36, hz * 0.96);
      dragonProw.add(horn, eye);
    }
    this.root.add(dragonProw);

    // Eternal Brazier Arch + Twin Flaming Wing Sconces
    for (const z of [-1.38, 1.38]) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.35, 2.85, 12), bronzeMat);
      pillar.position.set(0.92, 2.18, z);
      pillar.castShadow = true;
      const sconceBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.22, 0.36, 10), darkIronMat);
      sconceBowl.position.set(0.92, 3.65, z);
      const sconceFlame = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.65, 8), magmaGlowMat);
      sconceFlame.position.set(0.92, 4.02, z);
      this.root.add(pillar, sconceBowl, sconceFlame);
    }
    const archBar = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.54, 3.36), crimsonArmorMat);
    archBar.position.set(0.92, 3.38, 0);
    this.root.add(archBar);

    this.armPivot = new THREE.Group();
    this.armPivot.position.set(-0.55, 1.24, 0);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.4, 0.52), bronzeMat);
    arm.position.set(-1.95, 0.16, 0);
    arm.castShadow = true;
    const cauldron = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.58, 0.52, 16), darkIronMat);
    cauldron.position.set(-3.88, 0.44, 0);
    const coals = new THREE.Mesh(new THREE.SphereGeometry(0.64, 12, 10), magmaGlowMat);
    coals.scale.set(1, 0.48, 1);
    coals.position.set(-3.88, 0.64, 0);
    this.armPivot.add(arm, cauldron, coals);

    this.loadedPayloadGroup.position.set(-3.88, 1.04, 0);
    this.armPivot.add(this.loadedPayloadGroup);
    this.root.add(this.armPivot);
  }

  _buildCatapult() {
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.6, 3.16), darkWoodMat);
    chassis.position.set(0, 0.74, 0);
    chassis.castShadow = true;
    this.root.add(chassis);

    // Front Iron Siege Plow Spikes & Dwarven Shield Bosses
    for (const sz of [-0.95, 0, 0.95]) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.72, 6), darkIronMat);
      spike.rotation.z = -Math.PI * 0.45;
      spike.position.set(2.75, 0.66, sz);
      this.root.add(spike);
    }
    for (const bz of [-1.62, 1.62]) {
      const boss = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.12, 8), bronzeMat);
      boss.rotation.x = Math.PI * 0.5;
      boss.position.set(0.85, 1.95, bz);
      this.root.add(boss);
    }

    for (const x of [-1.78, 1.78]) {
      for (const z of [-1.74, 1.74]) {
        const w = createSpokedWheel(0.74, 0.27);
        w.position.set(x, 0.74, z);
        this.root.add(w);
      }
    }

    for (const z of [-1.34, 1.34]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.52, 2.65, 0.52), woodMat);
      post.position.set(0.85, 2.12, z);
      post.castShadow = true;
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.34, 2.15, 0.34), darkWoodMat);
      brace.position.set(1.65, 1.68, z);
      brace.rotation.z = 0.54;
      this.root.add(post, brace);
    }
    const crossbar = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.58, 3.28), bronzeMat);
    crossbar.position.set(0.85, 3.16, 0);
    crossbar.castShadow = true;
    const cushion = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 2.2, 12), crimsonArmorMat);
    cushion.rotation.x = Math.PI * 0.5;
    cushion.position.set(0.52, 3.08, 0);
    this.root.add(crossbar, cushion);

    const skein = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 3.05, 16), ropeMat);
    skein.rotation.x = Math.PI * 0.5;
    skein.position.set(-0.65, 1.18, 0);
    this.root.add(skein);

    this.armPivot = new THREE.Group();
    this.armPivot.position.set(-0.65, 1.18, 0);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.38, 0.5), woodMat);
    arm.position.set(-1.95, 0.16, 0);
    arm.castShadow = true;
    const spoon = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.58, 0.4, 16), bronzeMat);
    spoon.position.set(-3.84, 0.4, 0);
    this.armPivot.add(arm, spoon);

    this.loadedPayloadGroup.position.set(-3.84, 0.9, 0);
    this.armPivot.add(this.loadedPayloadGroup);
    this.root.add(this.armPivot);
  }

  _buildStormBallista() {
    const base = new THREE.Mesh(new THREE.BoxGeometry(4.9, 0.66, 2.86), darkWoodMat);
    base.position.set(-0.2, 0.68, 0);
    base.castShadow = true;
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 1.1, 1.48, 14), darkIronMat);
    pedestal.position.set(0.1, 1.46, 0);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.1, 8, 22), bronzeMat);
    collar.rotation.x = Math.PI * 0.5;
    collar.position.set(0.1, 1.95, 0);
    this.root.add(base, pedestal, collar);

    for (const x of [-1.68, 1.48]) {
      for (const z of [-1.58, 1.58]) {
        const w = createSpokedWheel(0.7, 0.25, ironMat);
        w.position.set(x, 0.7, z);
        this.root.add(w);
      }
    }

    this.barrelGroup = new THREE.Group();
    this.barrelGroup.position.set(0.1, 2.25, 0);

    const rail = new THREE.Mesh(new THREE.BoxGeometry(5.75, 0.4, 0.72), darkIronMat);
    rail.position.x = 0.45;
    rail.castShadow = true;
    const runeStrip = new THREE.Mesh(new THREE.BoxGeometry(5.3, 0.09, 0.24), stormGlowMat);
    runeStrip.position.set(0.5, 0.22, 0);
    const rearCrank = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 1.35, 12), bronzeMat);
    rearCrank.rotation.x = Math.PI * 0.5;
    rearCrank.position.set(-2.15, 0.12, 0);
    this.barrelGroup.add(rail, runeStrip, rearCrank);

    this.ballistaLimbL = new THREE.Group();
    this.ballistaLimbL.position.set(2.35, 0.1, -0.5);
    const limbMeshL = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.3, 2.9), bronzeMat);
    limbMeshL.position.z = -1.38;
    limbMeshL.rotation.y = 0.28;
    const coilL = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.76, 12), stormGlowMat);
    this.ballistaLimbL.add(limbMeshL, coilL);

    this.ballistaLimbR = new THREE.Group();
    this.ballistaLimbR.position.set(2.35, 0.1, 0.5);
    const limbMeshR = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.3, 2.9), bronzeMat);
    limbMeshR.position.z = 1.38;
    limbMeshR.rotation.y = -0.28;
    const coilR = coilL.clone();
    this.ballistaLimbR.add(limbMeshR, coilR);

    // Live Taut Glowing Storm-Bowstring connecting both flexing limbs through the bolt nock!
    const strGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(1.6, 0.26, -3.1),
      new THREE.Vector3(-0.3, 0.26, 0),
      new THREE.Vector3(1.6, 0.26, 3.1)
    ]);
    this.bowstringLine = new THREE.Line(
      strGeo,
      new THREE.LineBasicMaterial({ color: 0x7dd3fc, linewidth: 2 })
    );
    this.barrelGroup.add(this.ballistaLimbL, this.ballistaLimbR, this.bowstringLine);

    this.loadedPayloadGroup.position.set(0.6, 0.68, 0);
    this.barrelGroup.add(this.loadedPayloadGroup);
    this.root.add(this.barrelGroup);
  }

  _buildBombard() {
    const carriage = new THREE.Mesh(new THREE.BoxGeometry(4.9, 0.9, 2.88), darkWoodMat);
    carriage.position.set(-0.2, 0.76, 0);
    carriage.castShadow = true;
    this.root.add(carriage);

    for (const cz of [-1.06, 1.06]) {
      const cheek = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.18, 0.44), woodMat);
      cheek.position.set(0.1, 1.66, cz);
      cheek.castShadow = true;
      const trunnionCap = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.52, 12), bronzeMat);
      trunnionCap.rotation.x = Math.PI * 0.5;
      trunnionCap.position.set(0.2, 2.18, cz);
      this.root.add(cheek, trunnionCap);
    }

    // Threaded Brass Elevation Screw Jack + Rear Ready-Munition Tray
    this.screwJack = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 1.15, 10), bronzeMat);
    this.screwJack.position.set(-1.25, 1.52, 0);
    this.root.add(this.screwJack);

    for (const [rx, rz] of [
      [-2.15, -0.75],
      [-2.15, 0.0],
      [-2.15, 0.75]
    ]) {
      const shell = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 10), darkIronMat);
      shell.position.set(rx, 1.38, rz);
      this.root.add(shell);
    }

    for (const x of [-1.66, 1.46]) {
      for (const z of [-1.56, 1.56]) {
        const w = createSpokedWheel(0.7, 0.26);
        w.position.set(x, 0.7, z);
        this.root.add(w);
      }
    }

    this.barrelGroup = new THREE.Group();
    this.barrelGroup.position.set(0.2, 2.15, 0);

    const profile = [
      new THREE.Vector2(0.0, -1.68),
      new THREE.Vector2(0.9, -1.68),
      new THREE.Vector2(0.88, -0.2),
      new THREE.Vector2(0.78, 1.4),
      new THREE.Vector2(0.74, 2.38),
      new THREE.Vector2(0.92, 2.7),
      new THREE.Vector2(0.92, 2.88),
      new THREE.Vector2(0.58, 2.88),
      new THREE.Vector2(0.56, 1.8)
    ];
    const barrelGeo = new THREE.LatheGeometry(profile, 24);
    barrelGeo.rotateZ(-Math.PI * 0.5);
    const barrel = new THREE.Mesh(barrelGeo, darkIronMat);
    barrel.castShadow = true;
    this.barrelGroup.add(barrel);

    const innerBore = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.25, 18), matteBoreMat);
    innerBore.rotation.z = -Math.PI * 0.5;
    innerBore.position.x = 2.26;
    this.barrelGroup.add(innerBore);

    for (const bx of [-1.25, -0.45, 0.45, 1.45, 2.7]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.085, 10, 24), bronzeMat);
      ring.rotation.y = Math.PI * 0.5;
      ring.position.x = bx;
      this.barrelGroup.add(ring);
    }

    const cascabel = new THREE.Mesh(new THREE.SphereGeometry(0.44, 14, 12), bronzeMat);
    cascabel.position.x = -1.96;
    const fuseSpark = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), magmaGlowMat);
    fuseSpark.position.set(-1.35, 0.95, 0);
    this.barrelGroup.add(cascabel, fuseSpark);

    this.loadedPayloadGroup.position.set(2.58, 0, 0);
    this.loadedPayloadGroup.scale.setScalar(0.82);
    this.barrelGroup.add(this.loadedPayloadGroup);
    this.root.add(this.barrelGroup);
  }

  _buildHellfireMortar() {
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.88, 3.75), obsidianMat);
    plinth.position.set(0, 0.44, 0);
    plinth.castShadow = true;
    const trim = new THREE.Mesh(new THREE.BoxGeometry(5.36, 0.18, 3.9), magmaGlowMat);
    trim.position.set(0, 0.88, 0);
    this.root.add(plinth, trim);

    // Jagged Glowing Volcanic Obsidian Crystal Buttresses at all 4 corners!
    for (const [cx, cz, rz] of [
      [-2.35, -1.65, 0.25],
      [-2.35, 1.65, 0.25],
      [2.35, -1.65, -0.25],
      [2.35, 1.65, -0.25]
    ]) {
      const shard = new THREE.Mesh(new THREE.ConeGeometry(0.38, 1.55, 5), obsidianMat);
      shard.position.set(cx, 1.35, cz);
      shard.rotation.z = rz;
      const rune = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), magmaGlowMat);
      rune.position.set(cx, 2.08, cz);
      this.root.add(shard, rune);
    }

    for (const z of [-1.3, 1.3]) {
      const trunnionWall = new THREE.Mesh(new THREE.BoxGeometry(3.3, 1.85, 0.5), obsidianMat);
      trunnionWall.position.set(0, 1.68, z);
      trunnionWall.castShadow = true;
      const trunnionBoss = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.6, 12), bronzeMat);
      trunnionBoss.rotation.x = Math.PI * 0.5;
      trunnionBoss.position.set(0.1, 2.05, z);
      this.root.add(trunnionWall, trunnionBoss);
    }

    this.barrelGroup = new THREE.Group();
    this.barrelGroup.position.set(0.1, 2.05, 0);

    const profile = [
      new THREE.Vector2(0.0, -1.25),
      new THREE.Vector2(1.14, -1.25),
      new THREE.Vector2(1.2, 0.4),
      new THREE.Vector2(1.36, 1.68),
      new THREE.Vector2(1.36, 1.96),
      new THREE.Vector2(0.82, 1.96),
      new THREE.Vector2(0.78, 0.6)
    ];
    const mortarGeo = new THREE.LatheGeometry(profile, 24);
    mortarGeo.rotateZ(-Math.PI * 0.5);
    const mortar = new THREE.Mesh(mortarGeo, obsidianMat);
    mortar.castShadow = true;
    this.barrelGroup.add(mortar);

    const innerGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.78, 0.92, 18), magmaGlowMat);
    innerGlow.rotation.z = -Math.PI * 0.5;
    innerGlow.position.x = 1.4;
    this.barrelGroup.add(innerGlow);

    for (const rx of [-0.68, 0.45, 1.58]) {
      const runeRing = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.085, 8, 24), magmaGlowMat);
      runeRing.rotation.y = Math.PI * 0.5;
      runeRing.position.x = rx;
      this.barrelGroup.add(runeRing);
    }

    this.loadedPayloadGroup.position.set(1.78, 0, 0);
    this.loadedPayloadGroup.scale.setScalar(0.95);
    this.barrelGroup.add(this.loadedPayloadGroup);
    this.root.add(this.barrelGroup);
  }

  update(dt, { yawDeg = 0, pitchDeg = 34, tension = 0.5, isReady = true }) {
    this.time += dt;
    this.currentYawDeg = yawDeg;
    this.currentPitchDeg = pitchDeg;
    this.currentTension = tension;

    // Smooth rotational damping so live 3D mouse aiming feels weighted & silky!
    const targetRotY = -(yawDeg * Math.PI) / 180;
    const rotSmooth = Math.min(1, dt * 18.0);
    this.root.rotation.y += (targetRotY - this.root.rotation.y) * rotSmooth;

    if (this.powerArcMat) {
      this.powerArcMat.color.setHSL(0.32 * (1.0 - tension), 0.92, 0.54);
      this.powerArcMat.opacity = isReady ? 0.38 + tension * 0.52 : 0.16;
    }
    if (this.sightBeamMat) {
      this.sightBeamMat.opacity = isReady ? 0.28 + tension * 0.3 : 0.06;
    }

    if (this.fireAnimProgress < 1.0) {
      this.fireAnimProgress = Math.min(1.0, this.fireAnimProgress + dt * 4.2);
    }

    const firingSnap = this.fireAnimProgress < 1.0 ? Math.sin(this.fireAnimProgress * Math.PI) : 0;
    // Stronger visual pitch linkage so raising/lowering elevation clearly tilts throwing arms too!
    const pitchFactor = (pitchDeg - 32) * 0.0095;

    // Animate Siege Crewmen bracing & pulling the lanyard on fire!
    this.crewmen.forEach((c, idx) => {
      const arm = c.userData.actionArm;
      if (arm) {
        arm.rotation.z = isReady
          ? -0.25 + tension * 0.55 + Math.sin(this.time * 2.8 + idx) * 0.06
          : 0.75 - firingSnap * 1.25;
      }
    });

    if (this.engineId === 'trebuchet' && this.armPivot) {
      const cockAngle = 0.16 + tension * 0.36 + pitchFactor;
      const swingAngle = isReady ? cockAngle : cockAngle - firingSnap * 1.58;
      this.armPivot.rotation.z = swingAngle;
      if (this.counterweight) this.counterweight.rotation.z = -swingAngle;
      if (this.winchDrum) this.winchDrum.rotation.z = tension * 6.5;
    } else if ((this.engineId === 'catapult' || this.engineId === 'dragon_fireball') && this.armPivot) {
      const cockAngle = 0.08 + tension * 0.32 + pitchFactor;
      const swingAngle = isReady ? cockAngle : cockAngle - firingSnap * 1.42;
      this.armPivot.rotation.z = swingAngle;
    } else if (this.engineId === 'storm_ballista' && this.barrelGroup) {
      const pitchRad = (pitchDeg * Math.PI) / 180;
      this.barrelGroup.rotation.z = pitchRad;
      const flex = isReady ? tension * 0.34 : (1 - firingSnap) * 0.06;
      if (this.ballistaLimbL) this.ballistaLimbL.rotation.y = flex;
      if (this.ballistaLimbR) this.ballistaLimbR.rotation.y = -flex;
      if (this.bowstringLine) {
        const drawX = isReady ? 0.6 - tension * 1.9 : 1.75;
        const tipX = 1.8 - flex * 1.3;
        const posArr = this.bowstringLine.geometry.attributes.position.array;
        posArr[0] = tipX;
        posArr[3] = drawX;
        posArr[6] = tipX;
        this.bowstringLine.geometry.attributes.position.needsUpdate = true;
      }
    } else if ((this.engineId === 'bombard' || this.engineId === 'hellfire_mortar') && this.barrelGroup) {
      const pitchRad = (pitchDeg * Math.PI) / 180;
      this.barrelGroup.rotation.z = pitchRad;
      this.barrelGroup.position.x = (this.engineId === 'bombard' ? 0.2 : 0.1) - firingSnap * 0.85;
    }
  }
}
