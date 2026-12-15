/**
 * Crater Kings — Industry-Standard Stylized 3D Heavy Tanks, Upgrade Mods & Ordnance (`runtime/3d/tank_factory.js`).
 *
 * Visual Features:
 * - True tangent-space RGB Normal Map (`getArmorNormalTex`) for crisp beveled armor seams, rivets & vents
 * - Visible 3D Armory Upgrades right on your hull:
 *   - `armorTier >= 2`: Sloped ERA reactive armor blocks + armored side skirts
 *   - `armorTier >= 4` / `isBoss`: Heavy front dozer ram blade + turret slat cage + Boss Sovereign Crown
 *   - `cannonTier >= 2`: Chrome thermal barrel sleeve + multi-baffle tank-destroyer muzzle brake
 *   - `engineTier >= 2`: Twin glowing plasma-blue/amber turbine afterburners
 *   - `shieldActive`: Pulsing translucent cyan Aegis Energy Dome
 * - 5 Distinct Ordnance Meshes: Standard APHE, Cluster MIRV, Bunker Buster (Mach cone), Napalm Thermite, & Railgun HVAP (spinning plasma rings)
 */
import * as THREE from "three";

const _texCache = new Map();
let _contactShadowTex = null;
let _armorNormalTex = null;

const _upVec = new THREE.Vector3(0, 1, 0);
const _normVec = new THREE.Vector3(0, 1, 0);
const _qTilt = new THREE.Quaternion();
const _qHullYaw = new THREE.Quaternion();
const _qInvBody = new THREE.Quaternion();
const _aimWorldDir = new THREE.Vector3();

function getContactShadowTex() {
  if (_contactShadowTex) return _contactShadowTex;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const g = c.getContext("2d");
  const grd = g.createRadialGradient(64, 64, 10, 64, 64, 60);
  grd.addColorStop(0.0, "rgba(0,0,0,0.76)");
  grd.addColorStop(0.55, "rgba(0,0,0,0.40)");
  grd.addColorStop(1.0, "rgba(0,0,0,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  _contactShadowTex = new THREE.CanvasTexture(c);
  return _contactShadowTex;
}

/**
 * Generates a real 256x256 Tangent-Space Normal Map from an armor heightfield (beveled seams, rivets, louvers).
 */
function getArmorNormalTex() {
  if (_armorNormalTex) return _armorNormalTex;
  const N = 256;
  const h = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) h[i] = 0.5;

  // Recessed armor plate weld seams every 64px
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const gx = x % 64;
      const gy = y % 64;
      if (gx < 2 || gx > 62 || gy < 2 || gy > 62) {
        h[y * N + x] = 0.18;
      } else if (gx === 3 || gx === 61 || gy === 3 || gy === 61) {
        h[y * N + x] = 0.68;
      }
      // Raised circular rivets along panel borders
      const rx = ((x - 8) % 16 + 16) % 16 - 4;
      const ry = gy < 12 ? gy - 7 : gy > 52 ? gy - 57 : 99;
      if (rx * rx + ry * ry <= 5) {
        h[y * N + x] = 0.85;
      }
    }
  }

  const data = new Uint8Array(N * N * 4);
  const strength = 2.8;
  for (let y = 0; y < N; y++) {
    const ym = (y - 1 + N) % N;
    const yp = (y + 1) % N;
    for (let x = 0; x < N; x++) {
      const xm = (x - 1 + N) % N;
      const xp = (x + 1) % N;
      const dx = (h[y * N + xp] - h[y * N + xm]) * strength;
      const dy = (h[yp * N + x] - h[ym * N + x]) * strength;
      let nx = -dx;
      let ny = dy;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
      const p = (y * N + x) * 4;
      data[p] = Math.round((nx * 0.5 + 0.5) * 255);
      data[p + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[p + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[p + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  _armorNormalTex = tex;
  return _armorNormalTex;
}

function makeArmorTexture(primaryHex, secondaryHex, emblem) {
  const key = `v3|${primaryHex}|${secondaryHex}|${emblem}`;
  if (_texCache.has(key)) return _texCache.get(key);

  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 512;
  const g = c.getContext("2d");

  const baseGrad = g.createLinearGradient(0, 0, 0, 512);
  baseGrad.addColorStop(0, primaryHex);
  baseGrad.addColorStop(1, "#18202c");
  g.fillStyle = primaryHex;
  g.fillRect(0, 0, 512, 512);
  g.globalAlpha = 0.28;
  g.fillStyle = baseGrad;
  g.fillRect(0, 0, 512, 512);
  g.globalAlpha = 1.0;

  // Bold tactical chevron livery stripes
  g.save();
  g.fillStyle = secondaryHex;
  g.globalAlpha = 0.85;
  if (emblem === "chevron" || emblem === "star" || emblem === "diamond") {
    for (let i = -1; i < 4; i++) {
      g.beginPath();
      const x0 = 65 + i * 118;
      g.moveTo(x0, 0);
      g.lineTo(x0 + 36, 0);
      g.lineTo(x0 - 30, 512);
      g.lineTo(x0 - 66, 512);
      g.closePath();
      g.fill();
    }
  } else {
    g.fillRect(0, 198, 512, 42);
    g.fillRect(0, 260, 512, 16);
  }
  g.restore();

  // Dark recessed seam lines & subtle edge wear
  g.strokeStyle = "rgba(8, 12, 20, 0.58)";
  g.lineWidth = 4;
  for (let p = 64; p < 512; p += 128) {
    g.beginPath();
    g.moveTo(0, p);
    g.lineTo(512, p);
    g.moveTo(p, 0);
    g.lineTo(p, 512);
    g.stroke();
  }

  g.fillStyle = "rgba(255,250,240,0.22)";
  for (let i = 0; i < 180; i++) {
    const rx = ((i * 97) % 496) + 8;
    const ry = ((i * 173) % 496) + 8;
    g.fillRect(rx, ry, 5, 3);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  _texCache.set(key, tex);
  return tex;
}

function makeEmblemMesh(emblem, mat) {
  let geo;
  switch (emblem) {
    case "chevron": {
      const s = new THREE.Shape();
      s.moveTo(-0.34, -0.24);
      s.lineTo(0.0, 0.28);
      s.lineTo(0.34, -0.24);
      s.lineTo(0.18, -0.24);
      s.lineTo(0.0, 0.05);
      s.lineTo(-0.18, -0.24);
      s.closePath();
      geo = new THREE.ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: false });
      break;
    }
    case "ring":
      geo = new THREE.TorusGeometry(0.24, 0.075, 8, 20);
      break;
    case "diamond":
      geo = new THREE.OctahedronGeometry(0.28, 0);
      break;
    case "cross": {
      const s = new THREE.Shape();
      const a = 0.09, b = 0.27;
      s.moveTo(-a, -b); s.lineTo(a, -b); s.lineTo(a, -a); s.lineTo(b, -a);
      s.lineTo(b, a); s.lineTo(a, a); s.lineTo(a, b); s.lineTo(-a, b);
      s.lineTo(-a, a); s.lineTo(-b, a); s.lineTo(-b, -a); s.lineTo(-a, -a);
      s.closePath();
      geo = new THREE.ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: false });
      break;
    }
    case "star":
      geo = new THREE.ConeGeometry(0.28, 0.5, 5);
      break;
    default:
      geo = new THREE.CylinderGeometry(0.27, 0.27, 0.09, 6);
      geo.rotateX(Math.PI * 0.5);
      break;
  }
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  return m;
}

function buildTrackAssembly(chassis, darkSteelMat, rubberMat, trimMat) {
  const grp = new THREE.Group();
  const isSpecter = chassis === "specter";
  const isColossus = chassis === "colossus";
  const zSpread = isColossus ? 1.38 : isSpecter ? 1.06 : 1.18;
  const zOffsets = [-zSpread, zSpread];
  const wheels = [];

  const trackShape = new THREE.Shape();
  const len = isColossus ? 2.04 : isSpecter ? 1.92 : 1.84;
  const h = isSpecter ? 0.36 : isColossus ? 0.48 : 0.42;
  trackShape.absarc(-len * 0.72, h, h, Math.PI * 0.5, Math.PI * 1.5, false);
  trackShape.lineTo(len * 0.72, 0);
  trackShape.absarc(len * 0.72, h, h, -Math.PI * 0.5, Math.PI * 0.5, false);
  trackShape.closePath();

  const beltWidth = isColossus ? 0.62 : isSpecter ? 0.42 : 0.5;
  const beltGeo = new THREE.ExtrudeGeometry(trackShape, {
    depth: beltWidth,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.03,
    bevelSegments: 2,
    curveSegments: 12,
  });
  beltGeo.translate(0, 0, -beltWidth * 0.5);

  const wheelCount = isSpecter ? 6 : isColossus ? 6 : 5;
  const wheelRad = isSpecter ? 0.25 : isColossus ? 0.32 : 0.29;
  const wheelGeo = new THREE.CylinderGeometry(wheelRad, wheelRad, beltWidth + 0.04, 14);
  wheelGeo.rotateX(Math.PI * 0.5);
  const hubGeo = new THREE.CylinderGeometry(0.13, 0.13, beltWidth + 0.08, 8);
  hubGeo.rotateX(Math.PI * 0.5);

  for (const z of zOffsets) {
    const belt = new THREE.Mesh(beltGeo, rubberMat);
    belt.position.set(0, 0.04, z);
    belt.castShadow = true;
    belt.receiveShadow = true;
    grp.add(belt);

    const rail = new THREE.Mesh(new THREE.BoxGeometry(len * 1.46, 0.13, beltWidth + 0.04), darkSteelMat);
    rail.position.set(0, h + 0.12, z);
    grp.add(rail);

    for (let i = 0; i < wheelCount; i++) {
      const t = wheelCount === 1 ? 0 : i / (wheelCount - 1) - 0.5;
      const wx = t * (len * 1.38);
      const wGroup = new THREE.Group();
      wGroup.position.set(wx, wheelRad + 0.08, z);
      const wMesh = new THREE.Mesh(wheelGeo, darkSteelMat);
      const hMesh = new THREE.Mesh(hubGeo, trimMat);
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(wheelRad * 1.45, 0.065, beltWidth + 0.06), trimMat);
      wGroup.add(wMesh, hMesh, spoke);
      grp.add(wGroup);
      wheels.push(wGroup);
    }
  }

  return { group: grp, wheels, zSpread };
}

export function createTankRig(spec = {}) {
  const chassis = spec.chassis || "bastion";
  const isSpecter = chassis === "specter";
  const isColossus = chassis === "colossus";
  const isBastion = !isSpecter && !isColossus;
  const primaryHex = spec.colorHex || "#f59e0b";
  const secondaryHex = spec.secondaryHex || "#fef08a";
  const emblem = spec.emblem || (isColossus ? "star" : isSpecter ? "diamond" : "chevron");
  const armorTier = Number(spec.armorTier) || 1;
  const cannonTier = Number(spec.cannonTier) || 1;
  const engineTier = Number(spec.engineTier) || 1;
  const isBoss = !!spec.isBoss;
  const specKey = `${chassis}|${primaryHex}|${secondaryHex}|${emblem}|${armorTier}|${cannonTier}|${engineTier}|${isBoss ? 1 : 0}`;

  const armorTex = makeArmorTexture(primaryHex, secondaryHex, emblem);
  const normalTex = getArmorNormalTex();

  const hullMat = new THREE.MeshStandardMaterial({
    map: armorTex,
    normalMap: normalTex,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.44,
    metalness: 0.36,
  });
  const gunmetalArmorMat = new THREE.MeshStandardMaterial({
    color: 0x2b3442,
    normalMap: normalTex,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.4,
    metalness: 0.72,
  });
  const chromeBarrelMat = new THREE.MeshStandardMaterial({
    color: cannonTier >= 3 ? 0xdbeafe : 0x64748b,
    roughness: cannonTier >= 3 ? 0.2 : 0.35,
    metalness: 0.88,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(secondaryHex),
    emissive: new THREE.Color(primaryHex),
    emissiveIntensity: 0.25,
    roughness: 0.28,
    metalness: 0.55,
  });
  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: 0x1b222c,
    roughness: 0.46,
    metalness: 0.74,
  });
  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x14161b,
    roughness: 0.88,
    metalness: 0.1,
  });

  const root = new THREE.Group();
  root.name = `tank_${spec.seat ?? 0}_${chassis}`;

  // Soft Ground Contact Shadow
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(isColossus ? 6.6 : 5.8, isColossus ? 5.4 : 4.6),
    new THREE.MeshBasicMaterial({
      map: getContactShadowTex(),
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    })
  );
  shadowPlane.rotation.x = -Math.PI * 0.5;
  shadowPlane.position.y = 0.06;
  root.add(shadowPlane);

  // Translucent Cyan Aegis Energy Shield Dome (`shieldActive`)
  const shieldMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.26,
    wireframe: false,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const shieldDome = new THREE.Mesh(new THREE.SphereGeometry(isColossus ? 2.95 : 2.65, 20, 14), shieldMat);
  shieldDome.position.y = 1.1;
  shieldDome.visible = !!spec.shieldActive;
  const shieldWire = new THREE.Mesh(
    new THREE.IcosahedronGeometry(isColossus ? 2.98 : 2.68, 1),
    new THREE.MeshBasicMaterial({ color: 0x7dd3fc, wireframe: true, transparent: true, opacity: 0.45, depthWrite: false })
  );
  shieldDome.add(shieldWire);
  root.add(shieldDome);

  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const { group: tracksGroup, wheels, zSpread } = buildTrackAssembly(chassis, darkSteelMat, rubberMat, trimMat);
  bodyPivot.add(tracksGroup);

  const hullShape = new THREE.Shape();
  if (isSpecter) {
    // Low-slung stealth recon pike-nose wedge!
    hullShape.moveTo(-1.98, 0.36);
    hullShape.lineTo(1.78, 0.36);
    hullShape.lineTo(2.38, 0.72);
    hullShape.lineTo(1.42, 1.08);
    hullShape.lineTo(-1.52, 1.08);
    hullShape.lineTo(-2.08, 0.78);
    hullShape.closePath();
  } else if (isColossus) {
    // Towering heavy siege juggernaut hull!
    hullShape.moveTo(-2.08, 0.44);
    hullShape.lineTo(1.82, 0.44);
    hullShape.lineTo(2.28, 0.94);
    hullShape.lineTo(1.56, 1.38);
    hullShape.lineTo(-1.62, 1.38);
    hullShape.lineTo(-2.18, 1.04);
    hullShape.closePath();
  } else {
    hullShape.moveTo(-1.92, 0.42);
    hullShape.lineTo(1.64, 0.42);
    hullShape.lineTo(2.08, 0.82);
    hullShape.lineTo(1.32, 1.24);
    hullShape.lineTo(-1.44, 1.24);
    hullShape.lineTo(-2.02, 0.92);
    hullShape.closePath();
  }

  const hullDepth = isColossus ? 2.28 : isSpecter ? 1.66 : 1.9;
  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: hullDepth,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.1,
    bevelSegments: 3,
  });
  hullGeo.translate(0, 0, -hullDepth * 0.5);
  const uv = hullGeo.attributes.uv;
  const pos = hullGeo.attributes.position;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (pos.getX(i) + 2.2) / 4.4, (pos.getY(i) + pos.getZ(i) * 0.35) / 2.3);
  }
  uv.needsUpdate = true;

  const hullMesh = new THREE.Mesh(hullGeo, hullMat);
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  bodyPivot.add(hullMesh);

  // ERA Reactive Armor Bricks (scales visibly with `armorTier`!)
  const eraCount = isColossus ? 5 : armorTier >= 3 || isBoss ? 4 : 3;
  for (let b = 0; b < eraCount; b++) {
    const zOff = (b - (eraCount - 1) * 0.5) * 0.44;
    const era = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.15, 0.4), armorTier >= 3 ? trimMat : gunmetalArmorMat);
    era.position.set(isSpecter ? 1.82 : 1.68, isSpecter ? 0.92 : isColossus ? 1.18 : 1.05, zOff);
    era.rotation.z = -0.45;
    era.castShadow = true;
    bodyPivot.add(era);
  }

  // Heavy Front Bulldozer Siege Blade (`armorTier >= 4`, `isColossus`, or `isBoss`)!
  if (armorTier >= 4 || isColossus || isBoss) {
    const dozer = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.54, isColossus ? 3.05 : 2.55), gunmetalArmorMat);
    dozer.position.set(isColossus ? 2.32 : 2.14, 0.48, 0);
    dozer.rotation.z = 0.28;
    dozer.castShadow = true;
    bodyPivot.add(dozer);
  }

  // Twin LED Headlights
  const lampGlow = new THREE.MeshBasicMaterial({ color: isSpecter ? 0x38bdf8 : 0xe0f2fe });
  for (const lz of [-0.74, 0.74]) {
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.24), darkSteelMat);
    housing.position.set(isSpecter ? 2.02 : 1.86, isSpecter ? 0.76 : 0.88, lz);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.08, 10), lampGlow);
    lens.rotation.z = Math.PI * 0.5;
    lens.position.set(isSpecter ? 2.13 : 1.97, isSpecter ? 0.76 : 0.88, lz);
    bodyPivot.add(housing, lens);
  }

  // Armored Side Fenders, Ballistic Skirts & 3D Faction Emblems
  for (const side of [-1, 1]) {
    const fender = new THREE.Mesh(new THREE.BoxGeometry(3.65, 0.14, isColossus ? 0.64 : 0.52), gunmetalArmorMat);
    fender.position.set(0, isSpecter ? 0.76 : isColossus ? 0.96 : 0.86, side * zSpread);
    fender.castShadow = true;
    bodyPivot.add(fender);

    const skirtH = armorTier >= 2 || isColossus || isBoss ? 0.48 : 0.34;
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(3.42, skirtH, 0.13), hullMat);
    skirt.position.set(0, 0.62, side * (zSpread + 0.26));
    skirt.castShadow = true;
    bodyPivot.add(skirt);

    if (isColossus) {
      // Heavy Armored Side Sponsons on Colossus!
      const sponson = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.42, 0.32), gunmetalArmorMat);
      sponson.position.set(0.15, 0.92, side * (zSpread + 0.32));
      sponson.castShadow = true;
      bodyPivot.add(sponson);
    }

    if (armorTier >= 3 || isBoss) {
      for (let k = -1; k <= 1; k++) {
        const sideEra = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.28, 0.08), gunmetalArmorMat);
        sideEra.position.set(k * 0.98, 0.64, side * (zSpread + 0.34));
        bodyPivot.add(sideEra);
      }
    }

    const badge = makeEmblemMesh(emblem, trimMat);
    badge.position.set(-0.08, isSpecter ? 0.86 : 0.98, side * (zSpread - 0.08));
    if (side < 0) badge.rotation.y = Math.PI;
    bodyPivot.add(badge);
  }

  // Rear Engine Deck + Upgraded Turbine Afterburner Glow
  const engineBlock = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.22, isColossus ? 1.86 : 1.48), gunmetalArmorMat);
  engineBlock.position.set(-1.32, isSpecter ? 1.12 : isColossus ? 1.38 : 1.24, 0);
  bodyPivot.add(engineBlock);

  const exhaustColor = isSpecter || engineTier >= 3 ? 0x38bdf8 : engineTier >= 2 ? 0xfbbf24 : 0xff6b1a;
  const exhaustGlowMat = new THREE.MeshBasicMaterial({ color: exhaustColor });
  const exhaustGrille = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, isColossus ? 1.52 : 1.22), exhaustGlowMat);
  exhaustGrille.position.set(-2.02, 0.84, 0);
  bodyPivot.add(exhaustGrille);

  for (const sz of [-0.54, 0.54]) {
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.64, 12), darkSteelMat);
    drum.rotation.x = Math.PI * 0.5;
    drum.position.set(-1.96, 1.06, sz);
    drum.castShadow = true;
    bodyPivot.add(drum);
  }

  // Full 360° Heavy Turret Yaw Pivot
  const turretYaw = new THREE.Group();
  turretYaw.position.set(-0.02, isSpecter ? 1.12 : isColossus ? 1.42 : 1.28, 0);
  bodyPivot.add(turretYaw);

  const ringCollar = new THREE.Mesh(new THREE.CylinderGeometry(isColossus ? 1.12 : 0.92, isColossus ? 1.18 : 0.98, 0.16, 18), darkSteelMat);
  ringCollar.position.y = 0.05;
  turretYaw.add(ringCollar);

  let radarDish = null;
  if (isSpecter) {
    // Sleek faceted stealth reconnaissance turret + spinning radar dish!
    const tShape = new THREE.Shape();
    tShape.moveTo(-1.18, 0.06);
    tShape.lineTo(1.08, 0.06);
    tShape.lineTo(1.42, 0.32);
    tShape.lineTo(0.55, 0.62);
    tShape.lineTo(-0.98, 0.62);
    tShape.lineTo(-1.32, 0.36);
    tShape.closePath();
    const tGeo = new THREE.ExtrudeGeometry(tShape, {
      depth: 1.18,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 2,
    });
    tGeo.translate(0, 0, -0.59);
    const tMesh = new THREE.Mesh(tGeo, hullMat);
    tMesh.castShadow = true;
    tMesh.receiveShadow = true;
    turretYaw.add(tMesh);

    // Spinning Tactical Recon Radar Dish!
    radarDish = new THREE.Group();
    radarDish.position.set(-0.88, 0.82, 0.28);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.28, 8), darkSteelMat);
    const dish = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.28, 0.68), trimMat);
    dish.position.y = 0.18;
    radarDish.add(mast, dish);
    turretYaw.add(radarDish);

    // Twin whip antennas
    for (const az of [-0.46, 0.46]) {
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.025, 0.95, 6), darkSteelMat);
      ant.position.set(-1.12, 0.92, az);
      ant.rotation.z = 0.18;
      turretYaw.add(ant);
    }
  } else if (isColossus) {
    // Massive Twin-Gun Siege Bunker Turret!
    const tShape = new THREE.Shape();
    tShape.moveTo(-1.32, 0.08);
    tShape.lineTo(1.06, 0.08);
    tShape.lineTo(1.38, 0.46);
    tShape.lineTo(0.82, 0.9);
    tShape.lineTo(-1.05, 0.9);
    tShape.lineTo(-1.42, 0.52);
    tShape.closePath();
    const tGeo = new THREE.ExtrudeGeometry(tShape, {
      depth: 1.78,
      bevelEnabled: true,
      bevelThickness: 0.12,
      bevelSize: 0.09,
      bevelSegments: 2,
    });
    tGeo.translate(0, 0, -0.89);
    const tMesh = new THREE.Mesh(tGeo, hullMat);
    tMesh.castShadow = true;
    tMesh.receiveShadow = true;
    turretYaw.add(tMesh);

    const ammoRack = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.48, 1.56), gunmetalArmorMat);
    ammoRack.position.set(-1.46, 0.52, 0);
    ammoRack.castShadow = true;
    turretYaw.add(ammoRack);
  } else {
    const tShape = new THREE.Shape();
    tShape.moveTo(-1.12, 0.08);
    tShape.lineTo(0.92, 0.08);
    tShape.lineTo(1.24, 0.38);
    tShape.lineTo(0.64, 0.76);
    tShape.lineTo(-0.88, 0.76);
    tShape.lineTo(-1.22, 0.44);
    tShape.closePath();
    const tGeo = new THREE.ExtrudeGeometry(tShape, {
      depth: 1.36,
      bevelEnabled: true,
      bevelThickness: 0.1,
      bevelSize: 0.08,
      bevelSegments: 2,
    });
    tGeo.translate(0, 0, -0.68);
    const tMesh = new THREE.Mesh(tGeo, hullMat);
    tMesh.castShadow = true;
    tMesh.receiveShadow = true;
    turretYaw.add(tMesh);

    const bustle = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.36, 1.2), gunmetalArmorMat);
    bustle.position.set(-1.28, 0.46, 0);
    bustle.castShadow = true;
    turretYaw.add(bustle);
  }

  // Commander Cupola + Laser Rangefinder + Smoke Launchers
  const topY = isSpecter ? 0.68 : isColossus ? 0.96 : 0.82;
  const cupola = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.31, 0.16, 14), gunmetalArmorMat);
  cupola.position.set(-0.28, topY, -0.26);
  turretYaw.add(cupola);

  const opticBox = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.22), darkSteelMat);
  opticBox.position.set(0.38, topY, 0.34);
  const opticLens = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.1, 0.15), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
  opticLens.position.set(0.51, topY, 0.34);
  turretYaw.add(opticBox, opticLens);

  // Boss Dreadnought Golden Sovereign Crown Spikes!
  if (isBoss) {
    const crownMat = new THREE.MeshStandardMaterial({
      color: 0xfde047,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.65,
      metalness: 0.85,
      roughness: 0.2,
    });
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.45, 5), crownMat);
      spike.position.set(-0.28 + Math.cos(a) * 0.28, topY + 0.24, -0.26 + Math.sin(a) * 0.28);
      turretYaw.add(spike);
    }
  }

  for (const side of [-1, 1]) {
    for (let s = 0; s < 2; s++) {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.28, 8), darkSteelMat);
      tube.rotation.z = -0.8;
      tube.position.set(0.45 + s * 0.16, 0.56, side * (isColossus ? 0.96 : 0.78));
      turretYaw.add(tube);
    }
  }

  // Barrel Elevation Pivot & Single / Twin-Barrel Cannon Assembly!
  const barrelPivot = new THREE.Group();
  barrelPivot.position.set(0.56, isSpecter ? 0.36 : isColossus ? 0.5 : 0.44, 0);
  turretYaw.add(barrelPivot);

  const mantlet = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.48, isColossus ? 1.18 : 0.78), gunmetalArmorMat);
  mantlet.position.set(0.12, 0, 0);
  mantlet.castShadow = true;
  barrelPivot.add(mantlet);

  const recoilGroup = new THREE.Group();
  barrelPivot.add(recoilGroup);

  const barrelLen = isSpecter ? 2.62 : cannonTier >= 3 || isColossus || isBoss ? 2.45 : 2.15;
  const barrelRadius = isSpecter ? 0.13 : cannonTier >= 2 || isBoss ? 0.165 : 0.145;
  const barrelZOffsets = isColossus ? [-0.27, 0.27] : [0];
  const tipX = barrelLen + 0.14;

  for (const bz of barrelZOffsets) {
    const tubeGeo = new THREE.CylinderGeometry(barrelRadius * 0.9, barrelRadius * 1.12, barrelLen, 16);
    tubeGeo.rotateZ(-Math.PI * 0.5);
    tubeGeo.translate(barrelLen * 0.5 + 0.1, 0, bz);
    const tube = new THREE.Mesh(tubeGeo, cannonTier >= 2 || isSpecter || isColossus ? chromeBarrelMat : darkSteelMat);
    tube.castShadow = true;
    recoilGroup.add(tube);

    const fume = new THREE.Mesh(new THREE.CylinderGeometry(barrelRadius * 1.48, barrelRadius * 1.48, 0.52, 16), hullMat);
    fume.rotation.z = Math.PI * 0.5;
    fume.position.set(1.18, 0, bz);
    fume.castShadow = true;
    recoilGroup.add(fume);

    if (cannonTier >= 2 || isColossus || isBoss) {
      const heavyBrake = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.32, isColossus ? 0.42 : 0.62), trimMat);
      heavyBrake.position.set(tipX, 0, bz);
      heavyBrake.castShadow = true;
      recoilGroup.add(heavyBrake);
    } else {
      const brake = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.2, 0.44, 6), trimMat);
      brake.rotation.z = Math.PI * 0.5;
      brake.position.set(tipX, 0, bz);
      brake.castShadow = true;
      recoilGroup.add(brake);
    }
  }

  const muzzleTip = new THREE.Object3D();
  muzzleTip.position.set(tipX + 0.24, 0, 0);
  recoilGroup.add(muzzleTip);

  return {
    root,
    bodyPivot,
    turretYaw,
    barrelPivot,
    recoilGroup,
    muzzleTip,
    shieldDome,
    radarDish,
    wheels,
    hullMat,
    trimMat,
    chassis,
    specKey,
    isBastion,
    emblem,
    wheelAngle: 0,
    recoilVal: 0,
    pitchKick: 0,

    setState({
      x = 0,
      y = 0,
      z = 0,
      hullYaw = 0,
      normal = null,
      aimYawDeg = 0,
      aimPitchDeg = 28,
      aimAngleDeg = null,
      alive = true,
      shieldActive = false,
      hitFlash = 0,
      rust = 0,
    }) {
      root.position.set(x, y, z);
      shieldDome.visible = !!(alive && shieldActive);
      if (shieldDome.visible) {
        shieldDome.rotation.y += 0.025;
      }

      if (normal) {
        _normVec.set(normal.nx || 0, normal.ny || 1, normal.nz || 0).normalize();
      } else {
        _normVec.set(0, 1, 0);
      }
      _qTilt.setFromUnitVectors(_upVec, _normVec);
      _qHullYaw.setFromAxisAngle(_upVec, -(hullYaw || 0));
      root.quaternion.multiplyQuaternions(_qTilt, _qHullYaw);

      bodyPivot.rotation.set(0, 0, this.pitchKick);

      const pitchDeg = aimPitchDeg != null ? aimPitchDeg : aimAngleDeg != null ? aimAngleDeg : 28;
      const yawRad = ((aimYawDeg || 0) * Math.PI) / 180;
      const pitchRad = (Math.max(4, Math.min(84, pitchDeg)) * Math.PI) / 180;

      _aimWorldDir.set(
        Math.cos(pitchRad) * Math.cos(yawRad),
        Math.sin(pitchRad),
        Math.cos(pitchRad) * Math.sin(yawRad)
      );

      _qInvBody.copy(root.quaternion).invert();
      _aimWorldDir.applyQuaternion(_qInvBody);

      const localYaw = Math.atan2(-_aimWorldDir.z, _aimWorldDir.x);
      const localElev = Math.atan2(_aimWorldDir.y, Math.hypot(_aimWorldDir.x, _aimWorldDir.z));

      turretYaw.rotation.y = localYaw;
      barrelPivot.rotation.z = Math.max(-0.35, Math.min(Math.PI * 0.49, localElev - this.pitchKick));
      recoilGroup.position.x = -this.recoilVal * 0.72;

      if (!alive) {
        hullMat.color.setHex(0x2d292a);
        trimMat.emissiveIntensity = 0.0;
        bodyPivot.position.y = -0.02;
      } else {
        // v12 rust build-up: livery tints toward oxidised orange-brown and goes matte as exposure rises.
        const r = Math.max(0, Math.min(1, Number(rust) || 0));
        if (r > 0.001) {
          hullMat.color.setRGB(1 - r * 0.33, 1 - r * 0.58, 1 - r * 0.78);
          hullMat.roughness = 0.44 + r * 0.42;
          hullMat.metalness = 0.36 - r * 0.24;
        } else {
          hullMat.color.setHex(0xffffff);
          hullMat.roughness = 0.44;
          hullMat.metalness = 0.36;
        }
        trimMat.emissiveIntensity = hitFlash > 0 ? 1.55 : 0.25;
        bodyPivot.position.y = 0;
      }
    },

    spinWheels(signedDist) {
      this.wheelAngle -= signedDist * 2.5;
      for (const w of this.wheels) w.rotation.z = this.wheelAngle;
    },

    triggerLaunchKick(strength = 1.0) {
      this.recoilVal = Math.min(1.3, 1.02 * strength);
      this.pitchKick = -0.12 * strength;
    },

    triggerHitJolt(dir = 1) {
      this.pitchKick = dir * 0.15;
    },

    tickFeel(dt) {
      const k = Math.min(1, dt * 8.5);
      this.recoilVal += (0 - this.recoilVal) * k;
      this.pitchKick += (0 - this.pitchKick) * Math.min(1, dt * 7.0);
      if (radarDish) {
        radarDish.rotation.y += dt * 2.6;
      }
    },
  };
}

export function createProjectileMesh(weaponId = "standard", colorHex = "#ffd166", secondaryHex = "#ffffff") {
  const grp = new THREE.Group();
  const coreMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(secondaryHex),
    emissive: new THREE.Color(colorHex),
    emissiveIntensity: 1.9,
    roughness: 0.2,
    metalness: 0.3,
  });
  const finMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colorHex),
    emissive: new THREE.Color(colorHex),
    emissiveIntensity: 0.8,
    roughness: 0.35,
  });

  if (weaponId === "railgun") {
    const dart = new THREE.CylinderGeometry(0.04, 0.16, 1.65, 8);
    dart.rotateZ(-Math.PI * 0.5);
    grp.add(new THREE.Mesh(dart, new THREE.MeshBasicMaterial({ color: 0xe0f2fe })));
    for (let r = 0; r < 3; r++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.32 + r * 0.08, 0.035, 6, 16),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 })
      );
      ring.rotation.y = Math.PI * 0.5;
      ring.position.x = -0.25 * r;
      grp.add(ring);
    }
  } else if (weaponId === "napalm") {
    const bomb = new THREE.SphereGeometry(0.36, 12, 10);
    bomb.scale(1.55, 1.0, 1.0);
    grp.add(new THREE.Mesh(bomb, new THREE.MeshBasicMaterial({ color: 0xffedd5 })));
    const fireHalo = new THREE.Mesh(
      new THREE.SphereGeometry(0.52, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xff4500, transparent: true, opacity: 0.65, depthWrite: false })
    );
    grp.add(fireHalo);
  } else if (weaponId === "buster") {
    const body = new THREE.CylinderGeometry(0.28, 0.34, 1.18, 12);
    body.rotateZ(-Math.PI * 0.5);
    const nose = new THREE.ConeGeometry(0.28, 0.62, 12);
    nose.rotateZ(-Math.PI * 0.5);
    nose.translate(0.88, 0, 0);
    grp.add(new THREE.Mesh(body, finMat), new THREE.Mesh(nose, coreMat));
    // Supersonic Mach shock-cone ring!
    const mach = new THREE.Mesh(
      new THREE.ConeGeometry(0.68, 0.85, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false })
    );
    mach.rotation.z = -Math.PI * 0.5;
    mach.position.x = 0.15;
    grp.add(mach);
  } else if (weaponId === "cluster") {
    const can = new THREE.CylinderGeometry(0.26, 0.26, 0.92, 10);
    can.rotateZ(-Math.PI * 0.5);
    const band = new THREE.TorusGeometry(0.28, 0.055, 6, 14);
    band.rotateY(Math.PI * 0.5);
    grp.add(new THREE.Mesh(can, coreMat), new THREE.Mesh(band, finMat));
  } else {
    const dart = new THREE.ConeGeometry(0.24, 1.06, 12);
    dart.rotateZ(-Math.PI * 0.5);
    dart.translate(0.18, 0, 0);
    const tail = new THREE.CylinderGeometry(0.16, 0.24, 0.44, 10);
    tail.rotateZ(-Math.PI * 0.5);
    tail.translate(-0.42, 0, 0);
    grp.add(new THREE.Mesh(dart, coreMat), new THREE.Mesh(tail, finMat));
  }

  return grp;
}
