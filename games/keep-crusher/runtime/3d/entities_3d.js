/**
 * Keep Crusher — AAA Gothic Castle Architecture & Articulated Medieval Garrison Characters
 * Builds:
 * - Crenellated Castle Ramparts & Merlons, Recessed Gothic Arrow-Slits, Stepped Capitals & Gilded Keystones
 * - Pitched Slate Gable Roofs with Overhanging Oak Rafters, Stone Coping, Chimneys & Weathervane Finials
 * - Riveted Vault-Wheel Iron Vaults, 3D Cross-Braced Scaffolding, Iron-Strapped Timbers & Crystal-Core Ice
 * - Fully Articulated Medieval Characters (Guards, Plumed Shield-Captains, Potion-Bandolier Alchemists & The Iron King)
 */

import * as THREE from 'three';

const steelMat = new THREE.MeshStandardMaterial({ color: 0xb2becd, roughness: 0.25, metalness: 0.86 });
const darkIronMat = new THREE.MeshStandardMaterial({ color: 0x333a47, roughness: 0.32, metalness: 0.86 });
const matteArrowSlitMat = new THREE.MeshStandardMaterial({ color: 0x0b0e13, roughness: 0.95, metalness: 0.05 });
const leatherMat = new THREE.MeshStandardMaterial({ color: 0x4a2c16, roughness: 0.82, metalness: 0.05 });
const goldMat = new THREE.MeshStandardMaterial({
  color: 0xfbbf24,
  emissive: 0x6b4400,
  emissiveIntensity: 0.32,
  roughness: 0.22,
  metalness: 0.88
});
const crimsonMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.64, metalness: 0.1 });
const royalBlueMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.64, metalness: 0.1 });
const emeraldMat = new THREE.MeshStandardMaterial({
  color: 0x15803d,
  emissive: 0x0f3d20,
  emissiveIntensity: 0.28,
  roughness: 0.62
});
const vialGlowMat = new THREE.MeshStandardMaterial({
  color: 0x86efac,
  emissive: 0x22c55e,
  emissiveIntensity: 2.35,
  roughness: 0.15
});
const furnaceGlowMat = new THREE.MeshStandardMaterial({
  color: 0xff8800,
  emissive: 0xff4500,
  emissiveIntensity: 2.5,
  roughness: 0.25
});
const frostCoreMat = new THREE.MeshStandardMaterial({
  color: 0xe0f2fe,
  emissive: 0x0ea5e9,
  emissiveIntensity: 0.85,
  roughness: 0.15
});
const skinMat = new THREE.MeshStandardMaterial({ color: 0xe5b899, roughness: 0.7 });
const oakMat = new THREE.MeshStandardMaterial({ color: 0x784a27, roughness: 0.76 });

const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);

const gableShape = new THREE.Shape();
gableShape.moveTo(-0.5, -0.5);
gableShape.lineTo(0.5, -0.5);
gableShape.lineTo(0.5, -0.1);
gableShape.lineTo(0.0, 0.5);
gableShape.lineTo(-0.5, -0.1);
gableShape.closePath();
const gableRoofGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 1, bevelEnabled: false });
gableRoofGeo.translate(0, 0, -0.5);

const barrelProfile = [
  new THREE.Vector2(0.0, -0.5),
  new THREE.Vector2(0.41, -0.5),
  new THREE.Vector2(0.48, -0.22),
  new THREE.Vector2(0.5, 0.0),
  new THREE.Vector2(0.48, 0.22),
  new THREE.Vector2(0.41, 0.5),
  new THREE.Vector2(0.0, 0.5)
];
const bulgedBarrelGeo = new THREE.LatheGeometry(barrelProfile, 16);
// Module-level geometries are shared by every block: never dispose them with a block.
unitBoxGeo.userData.shared = true;
gableRoofGeo.userData.shared = true;
bulgedBarrelGeo.userData.shared = true;

let heraldicBannerTex = null;
function getHeraldicBannerTexture() {
  if (heraldicBannerTex) return heraldicBannerTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 192;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#991b1b';
  ctx.fillRect(0, 0, 128, 192);
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 112, 176);
  // Diagonal heraldic chevron + Golden Iron-Crown Emblem
  ctx.fillStyle = 'rgba(251, 191, 36, 0.22)';
  ctx.beginPath();
  ctx.moveTo(8, 148);
  ctx.lineTo(64, 118);
  ctx.lineTo(120, 148);
  ctx.lineTo(120, 170);
  ctx.lineTo(64, 140);
  ctx.lineTo(8, 170);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#fbbf24';
  ctx.beginPath();
  ctx.moveTo(28, 114);
  ctx.lineTo(100, 114);
  ctx.lineTo(94, 68);
  ctx.lineTo(75, 90);
  ctx.lineTo(64, 58);
  ctx.lineTo(53, 90);
  ctx.lineTo(34, 68);
  ctx.closePath();
  ctx.fill();
  heraldicBannerTex = new THREE.CanvasTexture(c);
  heraldicBannerTex.colorSpace = THREE.SRGBColorSpace;
  return heraldicBannerTex;
}

/**
 * Creates a rich Gothic architectural 3D visual mesh matching blk.size [sx, sy, sz] 1:1 with physics!
 */
export function createBlockVisualMesh(blk, materialLib) {
  const [sx, sy, sz] = blk.size;
  const primaryMat = materialLib.getBlockMaterial(blk.materialId, true);

  // 1. Pitched Slate Castle Roof with Oak Rafters, Gable Coping, Spire Finial & Chimney!
  if (blk.materialId === 'slate_roof') {
    const group = new THREE.Group();
    const roofMesh = new THREE.Mesh(gableRoofGeo, primaryMat);
    roofMesh.scale.set(sx, sy, sz);
    roofMesh.castShadow = true;
    roofMesh.receiveShadow = true;

    const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, sz * 1.05), oakMat);
    ridge.position.y = sy * 0.49;

    const eave = new THREE.Mesh(new THREE.BoxGeometry(sx * 1.05, sy * 0.18, sz * 1.04), darkIronMat);
    eave.position.y = -sy * 0.41;

    // Gilded Roof Crest Spire Finial
    const finialStem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.48, 6), goldMat);
    finialStem.position.y = sy * 0.5 + 0.22;
    const finialOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), goldMat);
    finialOrb.position.y = sy * 0.5 + 0.48;
    group.add(roofMesh, ridge, eave, finialStem, finialOrb);

    // Overhanging Oak Rafter Tails along eaves
    const rafterCount = Math.min(5, Math.max(2, Math.floor(sz / 0.8)));
    for (let i = 0; i < rafterCount; i++) {
      const rz = -sz * 0.4 + (rafterCount > 1 ? (i / (rafterCount - 1)) * sz * 0.8 : 0);
      const rafter = new THREE.Mesh(new THREE.BoxGeometry(sx * 1.09, 0.1, 0.12), oakMat);
      rafter.position.set(0, -sy * 0.44, rz);
      group.add(rafter);
    }

    // Stone Chimney Stack on wide hall roofs
    if (sx >= 2.4 && sz >= 2.2) {
      const chim = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, sy * 0.72, 0.46),
        materialLib.getBlockMaterial('stone_pillar', false)
      );
      chim.position.set(sx * 0.22, sy * 0.34, sz * 0.22);
      chim.castShadow = true;
      const chimCap = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.1, 0.56), darkIronMat);
      chimCap.position.set(sx * 0.22, sy * 0.7, sz * 0.22);
      group.add(chim, chimCap);
    }

    group.userData.primaryMaterial = primaryMat;
    group.userData.baseColor = primaryMat.color.clone();
    return group;
  }

  // 2. Explosive Alchemist Powder Barrel with Riveted Hoops & Fuse Plug
  if (blk.materialId === 'alchemist_barrel') {
    const group = new THREE.Group();
    const cask = new THREE.Mesh(bulgedBarrelGeo, primaryMat);
    cask.scale.set(sx, sy, sz);
    cask.castShadow = true;
    cask.receiveShadow = true;
    for (const hy of [-0.3 * sy, 0, 0.3 * sy]) {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(sx * 0.48, 0.036, 6, 18), darkIronMat);
      hoop.rotation.x = Math.PI * 0.5;
      hoop.position.y = hy;
      group.add(hoop);
    }
    const bung = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.14, 8), goldMat);
    bung.position.y = sy * 0.52;
    group.add(cask, bung);
    group.userData.primaryMaterial = primaryMat;
    group.userData.baseColor = primaryMat.color.clone();
    return group;
  }

  // 3. Hanging Wrought-Iron Fire Brazier
  if (blk.materialId === 'hanging_brazier') {
    const group = new THREE.Group();
    const basket = new THREE.Mesh(
      new THREE.CylinderGeometry(sx * 0.54, sx * 0.26, sy * 0.74, 8),
      darkIronMat
    );
    basket.castShadow = true;
    const coals = new THREE.Mesh(new THREE.DodecahedronGeometry(sx * 0.4, 0), primaryMat);
    coals.position.y = sy * 0.2;
    const flame = new THREE.Mesh(new THREE.ConeGeometry(sx * 0.26, sy * 0.55, 6), furnaceGlowMat);
    flame.position.y = sy * 0.46;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(sx * 0.52, 0.048, 6, 14), goldMat);
    ring.rotation.x = Math.PI * 0.5;
    ring.position.y = sy * 0.3;
    group.add(basket, coals, flame, ring);
    group.userData.primaryMaterial = primaryMat;
    group.userData.baseColor = primaryMat.color.clone();
    return group;
  }

  const group = new THREE.Group();
  const core = new THREE.Mesh(unitBoxGeo, primaryMat);
  core.scale.set(sx, sy, sz);
  core.castShadow = true;
  core.receiveShadow = true;
  group.add(core);

  // 4. Glacier Ice Block: Glowing Internal Crystal Frost Core!
  if (blk.materialId === 'ice_block') {
    const innerCrystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(Math.min(sx, sy, sz) * 0.34, 0),
      frostCoreMat
    );
    group.add(innerCrystal);
  }

  // 5. Reinforced Iron Vault: Riveted Corner Brackets & Brass Vault-Wheel Lock!
  if (blk.materialId === 'iron_vault') {
    for (const fy of [-sy * 0.5 + 0.08, sy * 0.5 - 0.08]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(sx * 1.04, 0.14, sz * 1.04), darkIronMat);
      band.position.y = fy;
      group.add(band);
    }
    if (sx >= 0.8 && sy >= 0.8) {
      for (const sideX of [-sx * 0.51, sx * 0.51]) {
        const wheel = new THREE.Mesh(
          new THREE.TorusGeometry(Math.min(sy, sz) * 0.24, 0.035, 6, 14),
          goldMat
        );
        wheel.rotation.y = Math.PI * 0.5;
        wheel.position.set(sideX, 0, 0);
        group.add(wheel);
      }
    }
  }

  // 6. Timber Beam & Plank Scaffolding: Forged Iron Straps & 3D Cross-Braces!
  if (blk.materialId === 'timber_beam') {
    const isVertical = sy > Math.max(sx, sz) * 1.25;
    if (isVertical) {
      for (const ey of [-sy * 0.44, sy * 0.44]) {
        const strap = new THREE.Mesh(new THREE.BoxGeometry(sx * 1.06, 0.14, sz * 1.06), darkIronMat);
        strap.position.y = ey;
        group.add(strap);
      }
    } else {
      const spanAxisX = sx >= sz;
      const len = spanAxisX ? sx : sz;
      for (const off of [-len * 0.43, len * 0.43]) {
        const strap = new THREE.Mesh(
          new THREE.BoxGeometry(
            spanAxisX ? 0.14 : sx * 1.06,
            sy * 1.06,
            spanAxisX ? sz * 1.06 : 0.14
          ),
          darkIronMat
        );
        strap.position.set(spanAxisX ? off : 0, 0, spanAxisX ? 0 : off);
        group.add(strap);
      }
    }
  } else if (blk.materialId === 'plank_scaffold' && sy >= 0.6) {
    const diag = new THREE.Mesh(new THREE.BoxGeometry(sx * 1.03, 0.1, sz * 1.03), oakMat);
    diag.rotation.z = 0.35;
    group.add(diag);
  }

  // 7. Cut Stone Pillars & Crenellated Castle Ramparts!
  if (blk.materialId === 'stone_pillar') {
    if (sy > sx * 1.35) {
      // Vertical Gothic Column: Stepped Plinth, Corbel Capital, Recessed Arrow-Slit & Gilded Keystone!
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(sx * 1.15, 0.24, sz * 1.15), primaryMat);
      plinth.position.y = -sy * 0.5 + 0.12;
      plinth.castShadow = true;
      const capital = new THREE.Mesh(new THREE.BoxGeometry(sx * 1.16, 0.24, sz * 1.16), primaryMat);
      capital.position.y = sy * 0.5 - 0.12;
      capital.castShadow = true;
      group.add(plinth, capital);

      // Recessed Dark Gothic Arrow-Slit Embrasure on substantial tower columns
      if (sx >= 0.85 && sy >= 2.2) {
        const slit = new THREE.Mesh(
          new THREE.BoxGeometry(sx * 1.03, Math.min(1.1, sy * 0.38), 0.14),
          matteArrowSlitMat
        );
        slit.position.y = sy * 0.08;
        const crossSlit = new THREE.Mesh(new THREE.BoxGeometry(sx * 1.03, 0.13, 0.34), matteArrowSlitMat);
        crossSlit.position.y = sy * 0.14;
        group.add(slit, crossSlit);
      }

      if (blk.isKeystone) {
        const band = new THREE.Mesh(new THREE.BoxGeometry(sx * 1.08, 0.2, sz * 1.08), goldMat);
        const gem = new THREE.Mesh(new THREE.OctahedronGeometry(Math.min(sx, sz) * 0.22, 0), goldMat);
        gem.position.x = -sx * 0.54;
        group.add(band, gem);
      }
    } else if (Math.max(sx, sz) >= sy * 1.45 && Math.max(sx, sz) >= 1.8) {
      // Horizontal Castle Wall / Lintel: Add Crenellated Castle Merlon Battlements along top!
      const alongX = sx >= sz;
      const span = alongX ? sx : sz;
      const thick = Math.min(0.36, (alongX ? sz : sx) * 0.42);
      const merlonCount = Math.min(6, Math.max(2, Math.floor(span / 0.95)));
      for (let i = 0; i < merlonCount; i++) {
        const posAlong = -span * 0.4 + (merlonCount > 1 ? (i / (merlonCount - 1)) * span * 0.8 : 0);
        const merlon = new THREE.Mesh(
          new THREE.BoxGeometry(alongX ? 0.42 : thick, 0.24, alongX ? thick : 0.42),
          primaryMat
        );
        merlon.position.set(
          alongX ? posAlong : -sx * 0.5 + thick * 0.5,
          sy * 0.5 + 0.11,
          alongX ? -sz * 0.5 + thick * 0.5 : posAlong
        );
        merlon.castShadow = true;
        group.add(merlon);
      }
    }
  }

  group.userData.primaryMaterial = primaryMat;
  group.userData.baseColor = primaryMat.color.clone();
  return group;
}

export function createEntityMesh(type = 'guard', teamVariant = 0) {
  const group = new THREE.Group();

  if (type === 'chest') {
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.56, 0.74), oakMat);
    box.position.y = -0.1;
    box.castShadow = true;
    const lid = new THREE.Mesh(
      new THREE.CylinderGeometry(0.37, 0.37, 1.06, 14, 1, false, 0, Math.PI),
      oakMat
    );
    lid.rotation.z = Math.PI * 0.5;
    lid.rotation.y = Math.PI * 0.5;
    lid.position.y = 0.17;
    lid.castShadow = true;
    for (const tx of [-0.36, 0, 0.36]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.78, 0.8), goldMat);
      strap.position.x = tx;
      group.add(strap);
    }
    const lockGem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.13, 0),
      new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xdc2626, emissiveIntensity: 1.5 })
    );
    lockGem.position.set(0, 0.14, 0.42);
    group.add(box, lid, lockGem);
    return group;
  }

  if (type === 'crown_vault') {
    const core = new THREE.Mesh(new THREE.BoxGeometry(1.42, 1.52, 1.42), darkIronMat);
    core.castShadow = true;
    for (const cy of [-0.62, 0.62]) {
      const brace = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.24, 1.52), goldMat);
      brace.position.y = cy;
      group.add(brace);
    }
    for (const cx of [-0.68, 0.68]) {
      for (const cz of [-0.68, 0.68]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.56, 8), goldMat);
        post.position.set(cx, 0, cz);
        group.add(post);
      }
    }
    const gem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.58, 0),
      new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        emissive: 0xf59e0b,
        emissiveIntensity: 1.95,
        roughness: 0.14,
        metalness: 0.55
      })
    );
    gem.position.y = 0.42;
    const crownBand = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.11, 8, 20), goldMat);
    crownBand.rotation.x = Math.PI * 0.5;
    crownBand.position.y = 0.86;
    group.add(core, gem, crownBand);
    group.userData.spinGem = gem;
    return group;
  }

  if (type === 'banner') {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.46, 0.28, 12), darkIronMat);
    base.position.y = -0.97;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 2.22, 10), oakMat);
    pole.castShadow = true;
    const cross = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.16, 8), goldMat);
    cross.rotation.x = Math.PI * 0.5;
    cross.position.y = 0.86;
    const clothGeo = new THREE.PlaneGeometry(0.98, 1.42, 6, 7);
    const clothMat = new THREE.MeshStandardMaterial({
      map: getHeraldicBannerTexture(),
      color: teamVariant === 1 ? 0x93c5fd : 0xffffff,
      side: THREE.DoubleSide,
      roughness: 0.68
    });
    const cloth = new THREE.Mesh(clothGeo, clothMat);
    cloth.position.set(0, 0.14, 0);
    cloth.rotation.y = Math.PI * 0.5;
    cloth.castShadow = true;
    const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), goldMat);
    finial.position.y = 1.12;
    group.add(base, pole, cross, cloth, finial);
    group.userData.bannerCloth = cloth;
    return group;
  }

  // ==================== ARTICULATED MEDIEVAL GARRISON CHARACTERS ====================
  const scale = type === 'iron_king' ? 1.42 : type === 'captain' ? 1.15 : 1.0;
  const surcoatMat =
    type === 'iron_king'
      ? darkIronMat
      : type === 'alchemist'
      ? emeraldMat
      : type === 'captain'
      ? goldMat
      : teamVariant === 1
      ? royalBlueMat
      : crimsonMat;
  const armorTrimMat = type === 'iron_king' ? darkIronMat : type === 'captain' ? goldMat : steelMat;

  // Articulated Armored Legs + Steel Knee Poleyn + Sabaton Boots
  for (const bz of [-0.15 * scale, 0.15 * scale]) {
    const greave = new THREE.Mesh(
      new THREE.CylinderGeometry(0.095 * scale, 0.105 * scale, 0.38 * scale, 10),
      darkIronMat
    );
    greave.position.set(0, -0.48 * scale, bz);
    greave.castShadow = true;
    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.105 * scale, 8, 8), armorTrimMat);
    knee.position.set(-0.04 * scale, -0.32 * scale, bz);
    const sabaton = new THREE.Mesh(
      new THREE.BoxGeometry(0.26 * scale, 0.11 * scale, 0.15 * scale),
      armorTrimMat
    );
    sabaton.position.set(-0.05 * scale, -0.64 * scale, bz);
    group.add(greave, knee, sabaton);
  }

  // Torso Cuirass / Surcoat + Leather Belt + Gold Buckle
  const torso = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28 * scale, 0.33 * scale, 0.68 * scale, 12),
    surcoatMat
  );
  torso.position.y = -0.04 * scale;
  torso.castShadow = true;
  const belt = new THREE.Mesh(
    new THREE.CylinderGeometry(0.315 * scale, 0.315 * scale, 0.09 * scale, 12),
    leatherMat
  );
  belt.position.y = -0.18 * scale;
  const buckle = new THREE.Mesh(
    new THREE.BoxGeometry(0.08 * scale, 0.12 * scale, 0.14 * scale),
    goldMat
  );
  buckle.position.set(-0.31 * scale, -0.18 * scale, 0);
  group.add(torso, belt, buckle);

  // Layered Shoulder Pauldrons
  for (const sz of [-0.33 * scale, 0.33 * scale]) {
    const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.155 * scale, 10, 8), armorTrimMat);
    pauldron.position.set(0, 0.22 * scale, sz);
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.145 * scale, 0.028 * scale, 6, 12),
      goldMat
    );
    rim.rotation.x = Math.PI * 0.5;
    rim.position.set(0, 0.18 * scale, sz);
    group.add(pauldron, rim);
  }

  // Articulated Head & Sculpted Helmet Group
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.44 * scale, 0);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2 * scale, 12, 10), skinMat);
  const helm = new THREE.Mesh(
    new THREE.CylinderGeometry(0.23 * scale, 0.25 * scale, 0.28 * scale, 12),
    type === 'alchemist' ? emeraldMat : armorTrimMat
  );
  helm.position.y = 0.06 * scale;
  helm.castShadow = true;
  const helmDome = new THREE.Mesh(
    new THREE.ConeGeometry(0.24 * scale, 0.22 * scale, 12),
    type === 'alchemist' ? emeraldMat : armorTrimMat
  );
  helmDome.position.y = 0.28 * scale;
  const visor = new THREE.Mesh(
    new THREE.BoxGeometry(0.14 * scale, 0.065 * scale, 0.3 * scale),
    type === 'iron_king' ? furnaceGlowMat : type === 'alchemist' ? vialGlowMat : darkIronMat
  );
  visor.position.set(-0.19 * scale, 0.02 * scale, 0);
  headGroup.add(head, helm, helmDome, visor);
  group.add(headGroup);

  // Articulated Left & Right Arms (animated live in scene_renderer.js!)
  const leftArm = new THREE.Group();
  leftArm.position.set(0, 0.18 * scale, 0.34 * scale);
  const leftGauntlet = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08 * scale, 0.075 * scale, 0.44 * scale, 8),
    armorTrimMat
  );
  leftGauntlet.position.set(-0.14 * scale, -0.14 * scale, 0);
  leftGauntlet.rotation.z = -0.55;
  leftArm.add(leftGauntlet);

  const rightArm = new THREE.Group();
  rightArm.position.set(0, 0.18 * scale, -0.34 * scale);
  const rightGauntlet = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08 * scale, 0.075 * scale, 0.44 * scale, 8),
    armorTrimMat
  );
  rightGauntlet.position.set(-0.14 * scale, -0.14 * scale, 0);
  rightGauntlet.rotation.z = -0.45;
  rightArm.add(rightGauntlet);

  group.add(leftArm, rightArm);

  if (type === 'guard') {
    // Heraldic Heater Shield on Left Arm + Steel Halberd on Right Arm
    const shield = new THREE.Mesh(
      new THREE.BoxGeometry(0.09, 0.64, 0.48),
      teamVariant === 1 ? royalBlueMat : crimsonMat
    );
    shield.position.set(-0.3, -0.18, 0.06);
    shield.castShadow = true;
    const shieldTrim = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.68, 0.52), steelMat);
    shieldTrim.position.set(-0.28, -0.18, 0.06);
    const boss = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), goldMat);
    boss.position.set(-0.35, -0.16, 0.06);
    leftArm.add(shieldTrim, shield, boss);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 1.68, 8), oakMat);
    pole.position.set(-0.2, 0.15, -0.04);
    const spearTip = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.34, 6), steelMat);
    spearTip.position.set(-0.2, 1.12, -0.04);
    const axeBlade = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.26, 0.04), steelMat);
    axeBlade.position.set(-0.34, 0.82, -0.04);
    rightArm.add(pole, spearTip, axeBlade);
  } else if (type === 'captain') {
    const plume = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.3, 0.1), crimsonMat);
    plume.position.set(0.04, 0.36, 0);
    headGroup.add(plume);

    const pavise = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.88, 0.58), goldMat);
    pavise.position.set(-0.34, -0.2, 0.08);
    pavise.castShadow = true;
    const innerCrest = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.66, 0.38), crimsonMat);
    innerCrest.position.set(-0.35, -0.2, 0.08);
    leftArm.add(pavise, innerCrest);

    // Cruciform Broadsword on Right Arm
    const hilt = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.34), goldMat);
    hilt.position.set(-0.28, -0.08, -0.04);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.92, 0.04), steelMat);
    blade.position.set(-0.28, 0.42, -0.04);
    rightArm.add(hilt, blade);

    const cape = new THREE.Mesh(
      new THREE.PlaneGeometry(0.62, 0.86),
      new THREE.MeshStandardMaterial({ color: 0xb91c1c, side: THREE.DoubleSide, roughness: 0.65 })
    );
    cape.position.set(0.34, -0.08, 0);
    cape.rotation.y = Math.PI * 0.5;
    group.add(cape);
    group.userData.capeMesh = cape;
  } else if (type === 'alchemist') {
    // Bandolier of 3 Glowing Green Alchemical Vials across Chest!
    for (let v = -1; v <= 1; v++) {
      const vial = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.16, 8), vialGlowMat);
      vial.position.set(-0.29, -0.02 + v * 0.13, v * 0.14);
      vial.rotation.x = 0.4;
      group.add(vial);
    }
    const flask = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), vialGlowMat);
    flask.position.set(-0.3, -0.12, 0.06);
    leftArm.add(flask);

    const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.045, 1.45, 8), darkIronMat);
    staff.position.set(-0.22, 0.08, -0.05);
    const staffOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.15, 0), vialGlowMat);
    staffOrb.position.set(-0.22, 0.86, -0.05);
    rightArm.add(staff, staffOrb);
  } else if (type === 'iron_king') {
    // Glowing Molten Furnace Core inside Breastplate + 5-Spike Dread Crown + Flanged War-Mace!
    const furnaceRibs = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.34, 0.34),
      furnaceGlowMat
    );
    furnaceRibs.position.set(-0.38, 0.04, 0);
    group.add(furnaceRibs);

    const crown = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.075, 8, 18), furnaceGlowMat);
    crown.rotation.x = Math.PI * 0.5;
    crown.position.y = 0.28;
    headGroup.add(crown);
    for (let s = 0; s < 5; s++) {
      const ang = (s / 5) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.28, 5), goldMat);
      spike.position.set(Math.cos(ang) * 0.28, 0.42, Math.sin(ang) * 0.28);
      headGroup.add(spike);
    }

    const cape = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 1.25),
      new THREE.MeshStandardMaterial({ color: 0x7f1d1d, side: THREE.DoubleSide, roughness: 0.68 })
    );
    cape.position.set(0.45, -0.1, 0);
    cape.rotation.y = Math.PI * 0.5;
    group.add(cape);
    group.userData.capeMesh = cape;

    const maceShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 1.62, 8), darkIronMat);
    maceShaft.position.set(-0.28, 0.16, -0.08);
    const maceHead = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), goldMat);
    maceHead.position.set(-0.28, 0.96, -0.08);
    const maceCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 0), furnaceGlowMat);
    maceCore.position.set(-0.28, 0.96, -0.08);
    rightArm.add(maceShaft, maceHead, maceCore);
  }

  group.userData.animRig = {
    headGroup,
    leftArm,
    rightArm
  };
  return group;
}
