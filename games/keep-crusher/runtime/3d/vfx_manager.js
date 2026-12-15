/**
 * Keep Crusher — AAA Visceral 3D Destruction VFX Manager
 * Features:
 * - Soft Radial-Gradient Volumetric-Style Sprites (ZERO hard-edged white snowman spheres!)
 * - Physically inspired Fireball Color Ramp (White-Hot Core -> Fiery Orange -> Charcoal Soot)
 * - Pre-allocated 4-Light Dynamic PointLight Flash Pool illuminating nearby castle walls
 * - Material-pooled 3D fracture shards, ground scorch decals, mid-air ability bursts & flight wakes
 */

import * as THREE from 'three';

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const rockShardGeo = new THREE.DodecahedronGeometry(0.55, 0);
const unitSphere = new THREE.SphereGeometry(1, 10, 8);
const shockRingGeo = new THREE.RingGeometry(0.72, 1.0, 32);
shockRingGeo.rotateX(-Math.PI * 0.5);
const blastDomeGeo = new THREE.SphereGeometry(1, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55);
const sparkStreakGeo = new THREE.BoxGeometry(0.45, 0.065, 0.065);
const guideCapsuleGeo = new THREE.CylinderGeometry(0.08, 0.125, 0.42, 8);
guideCapsuleGeo.rotateZ(-Math.PI * 0.5);
const scorchPlaneGeo = new THREE.PlaneGeometry(1, 1);
scorchPlaneGeo.rotateX(-Math.PI * 0.5);

function createSoftPuffTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  g.addColorStop(0.38, 'rgba(245,245,245,0.72)');
  g.addColorStop(0.72, 'rgba(210,210,210,0.22)');
  g.addColorStop(1.0, 'rgba(180,180,180,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function createScorchTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  g.addColorStop(0.0, 'rgba(12,10,9,0.88)');
  g.addColorStop(0.55, 'rgba(28,22,18,0.52)');
  g.addColorStop(1.0, 'rgba(28,22,18,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

export class SiegeVfxManager {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.scene.add(this.root);

    this.puffTex = createSoftPuffTexture();
    this.scorchTex = createScorchTexture();
    this.debrisMatCache = new Map();

    this.debris = [];
    this.sprites = [];
    this.sparks = [];
    this.shockwaves = [];
    this.blastDomes = [];
    this.scorchDecals = [];
    this.chainLines = [];
    this.ribbonLines = [];
    this.lightningLines = [];

    // Pre-allocated 4-PointLight Dynamic Flash Pool (intensity = 0 when idle -> zero shader recompilation!)
    this.flashLights = [];
    for (let i = 0; i < 4; i++) {
      const light = new THREE.PointLight(0xff7b1a, 0, 18, 1.7);
      light.position.set(0, -50, 0);
      this.root.add(light);
      this.flashLights.push({ light, ttl: 0, maxTtl: 0.45, peakIntensity: 0 });
    }

    // 1. Short (~0.80s ONLY) Fading Directional Launch Guide Capsules (strictly <= 0.80s)
    this.guideGroup = new THREE.Group();
    this.guideBeads = [];
    for (let i = 0; i < 18; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i < 4 ? 0xfff7cc : i < 10 ? 0xfbbf24 : 0xf97316,
        transparent: true,
        opacity: 0,
        depthWrite: false
      });
      const bead = new THREE.Mesh(guideCapsuleGeo, mat);
      bead.visible = false;
      this.guideGroup.add(bead);
      this.guideBeads.push(bead);
    }
    this.root.add(this.guideGroup);

    // 2. Previous-Shot Faint Dotted Ghost Trail
    this.ghostGroup = new THREE.Group();
    this.ghostBeads = [];
    for (let i = 0; i < 90; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xe2e8f0,
        transparent: true,
        opacity: 0.26,
        depthWrite: false
      });
      const b = new THREE.Mesh(unitSphere, mat);
      b.scale.setScalar(0.11);
      b.visible = false;
      this.ghostGroup.add(b);
      this.ghostBeads.push(b);
    }
    this.root.add(this.ghostGroup);
  }

  _getDebrisMaterial(colorHex) {
    if (!this.debrisMatCache.has(colorHex)) {
      this.debrisMatCache.set(
        colorHex,
        new THREE.MeshStandardMaterial({
          color: colorHex,
          roughness: 0.78,
          metalness: colorHex === 0x3b4048 ? 0.75 : 0.1
        })
      );
    }
    return this.debrisMatCache.get(colorHex);
  }

  _triggerDynamicFlash(pos, colorHex = 0xff7b1a, intensity = 34, distance = 18, duration = 0.48) {
    let slot = this.flashLights.find((f) => f.ttl <= 0);
    if (!slot) {
      slot = this.flashLights.reduce((a, b) => (a.ttl < b.ttl ? a : b));
    }
    slot.light.color.setHex(colorHex);
    slot.light.position.set(pos[0], Math.max(0.8, pos[1] + 0.8), pos[2]);
    slot.light.distance = distance;
    slot.light.intensity = intensity;
    slot.peakIntensity = intensity;
    slot.ttl = duration;
    slot.maxTtl = duration;
  }

  clearAll() {
    for (const d of this.debris) this.root.remove(d.mesh);
    for (const s of this.sprites) {
      this.root.remove(s.sprite);
      s.sprite.material.dispose();
    }
    for (const sp of this.sparks) {
      this.root.remove(sp.mesh);
      sp.mesh.material.dispose();
    }
    for (const sw of this.shockwaves) {
      this.root.remove(sw.mesh);
      sw.mesh.material.dispose();
    }
    for (const bd of this.blastDomes) {
      this.root.remove(bd.mesh);
      bd.mesh.material.dispose();
    }
    for (const sc of this.scorchDecals) {
      this.root.remove(sc);
      sc.material.dispose();
    }
    for (const c of this.chainLines) {
      this.root.remove(c);
      c.geometry.dispose();
    }
    for (const r of this.ribbonLines) {
      this.root.remove(r);
      r.geometry.dispose();
    }
    for (const l of this.lightningLines) {
      this.root.remove(l);
      l.geometry.dispose();
    }
    for (const fl of this.flashLights) {
      fl.ttl = 0;
      fl.light.intensity = 0;
    }
    this.debris = [];
    this.sprites = [];
    this.sparks = [];
    this.shockwaves = [];
    this.blastDomes = [];
    this.scorchDecals = [];
    this.chainLines = [];
    this.ribbonLines = [];
    this.lightningLines = [];
    this.setShortLaunchGuide(null);
    this.setGhostTrail([]);
  }

  setShortLaunchGuide(points) {
    if (!points || points.length === 0) {
      for (const b of this.guideBeads) b.visible = false;
      return;
    }
    for (let i = 0; i < this.guideBeads.length; i++) {
      const b = this.guideBeads[i];
      if (i < points.length && points[i].alpha > 0.02) {
        b.visible = true;
        const [x, y, z] = points[i].pos;
        b.position.set(x, y, z);
        const nextPt = points[Math.min(points.length - 1, i + 1)].pos;
        const prevPt = points[Math.max(0, i - 1)].pos;
        const tx = nextPt[0] - prevPt[0];
        const ty = nextPt[1] - prevPt[1];
        const tz = nextPt[2] - prevPt[2];
        if (tx * tx + ty * ty + tz * tz > 0.0001) {
          b.rotation.y = -Math.atan2(tz, tx);
          b.rotation.z = Math.atan2(ty, Math.hypot(tx, tz));
        }
        const s = 1.05 * (1 - (i / (points.length + 3)) * 0.65);
        b.scale.set(s * 1.15, s, s);
        b.material.opacity = points[i].alpha * 0.92;
      } else {
        b.visible = false;
      }
    }
  }

  spawnSparks(pos, count = 14, colorHex = 0xffb703, speedScale = 1.0) {
    for (let i = 0; i < count; i++) {
      if (this.sparks.length >= 160) {
        const old = this.sparks.shift();
        this.root.remove(old.mesh);
        old.mesh.material.dispose();
      }
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const mesh = new THREE.Mesh(sparkStreakGeo, mat);
      mesh.position.set(
        pos[0] + (Math.random() - 0.5) * 0.5,
        pos[1] + (Math.random() - 0.5) * 0.5,
        pos[2] + (Math.random() - 0.5) * 0.5
      );
      this.root.add(mesh);
      const ang = Math.random() * Math.PI * 2;
      const spd = (5.5 + Math.random() * 11.5) * speedScale;
      this.sparks.push({
        mesh,
        vel: [
          Math.cos(ang) * spd,
          (3.5 + Math.random() * 9.5) * speedScale,
          Math.sin(ang) * spd
        ],
        ttl: 0.55 + Math.random() * 0.45,
        maxTtl: 1.0
      });
    }
  }

  spawnMuzzleBlast(pos, dir = [1, 0.4, 0], engineId = 'trebuchet') {
    const isFire = engineId === 'dragon_fireball' || engineId === 'hellfire_mortar';
    const isCannon = engineId === 'bombard' || engineId === 'hellfire_mortar';
    const isStorm = engineId === 'storm_ballista';
    const col = isStorm ? 0x38bdf8 : isFire || isCannon ? 0xff7b1a : 0xfde047;

    if (isFire || isCannon || isStorm) {
      this._triggerDynamicFlash(pos, col, isCannon ? 28 : 18, 13, 0.25);
    }
    this.spawnSparks(pos, isCannon || isFire ? 16 : 7, col, 0.85);

    const puffCount = isCannon ? 7 : 4;
    for (let i = 0; i < puffCount; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.puffTex,
        color: isStorm ? 0xbae6fd : isFire ? 0xffb703 : 0xe5e7eb,
        transparent: true,
        opacity: isCannon ? 0.52 : 0.26,
        blending: isFire || isStorm ? THREE.AdditiveBlending : THREE.NormalBlending,
        depthWrite: false
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(pos[0], pos[1], pos[2]);
      sprite.scale.setScalar(isCannon ? 1.15 : 0.75);
      this.root.add(sprite);
      const spd = 2.5 + Math.random() * 5.0;
      this.sprites.push({
        sprite,
        vel: [
          dir[0] * spd + (Math.random() - 0.5) * 1.8,
          dir[1] * spd + 0.8 + Math.random() * 1.4,
          dir[2] * spd + (Math.random() - 0.5) * 1.8
        ],
        growRate: isCannon ? 2.4 : 1.3,
        ttl: 0.46,
        maxTtl: 0.46,
        baseOpacity: isCannon ? 0.52 : 0.26,
        colorRamp: isFire ? 'fireball' : null
      });
    }
  }

  setGhostTrail(trailPoints = []) {
    for (let i = 0; i < this.ghostBeads.length; i++) {
      const b = this.ghostBeads[i];
      const srcIdx = i * 2;
      if (srcIdx < trailPoints.length) {
        const [x, y, z] = trailPoints[srcIdx];
        b.position.set(x, y, z);
        b.visible = true;
      } else {
        b.visible = false;
      }
    }
  }

  spawnScorchDecal(pos, radius = 3.5) {
    // Only stamp scorch craters on Fortress Island or Siege Camp plateau
    if (pos[0] < 4.2 || pos[0] > 33.8 || Math.abs(pos[2]) > 15.5) return;
    if (this.scorchDecals.length >= 16) {
      const oldest = this.scorchDecals.shift();
      this.root.remove(oldest);
      oldest.material.dispose();
    }
    const mat = new THREE.MeshBasicMaterial({
      map: this.scorchTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2
    });
    const decal = new THREE.Mesh(scorchPlaneGeo, mat);
    decal.position.set(pos[0], 0.04, pos[2]);
    decal.scale.setScalar(radius * 1.45);
    this.root.add(decal);
    this.scorchDecals.push(decal);
  }

  spawnBlockShatter({ pos, materialId = 'stone_pillar', colorHex = 0x888888, debrisCount = 7, size = [1, 1, 1] }) {
    const count = Math.min(9, debrisCount);
    const sharedMat = this._getDebrisMaterial(colorHex);
    const isStoneOrIce = materialId === 'stone_pillar' || materialId === 'ice_block';

    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(isStoneOrIce ? rockShardGeo : unitBox, sharedMat);
      const sx = isStoneOrIce
        ? Math.max(0.22, size[0] * (0.24 + Math.random() * 0.22))
        : Math.max(0.14, size[0] * (0.35 + Math.random() * 0.3));
      const sy = Math.max(0.12, size[1] * (0.14 + Math.random() * 0.18));
      const sz = Math.max(0.14, size[2] * (0.18 + Math.random() * 0.2));
      mesh.scale.set(sx, sy, sz);
      mesh.position.set(
        pos[0] + (Math.random() - 0.5) * size[0] * 0.65,
        pos[1] + (Math.random() - 0.5) * size[1] * 0.65,
        pos[2] + (Math.random() - 0.5) * size[2] * 0.65
      );
      mesh.castShadow = true;
      this.root.add(mesh);

      this.debris.push({
        mesh,
        sharedMat: true,
        vel: [
          (Math.random() - 0.5) * 12,
          3.5 + Math.random() * 8.5,
          (Math.random() - 0.5) * 12
        ],
        rotVel: [
          (Math.random() - 0.5) * 13,
          (Math.random() - 0.5) * 13,
          (Math.random() - 0.5) * 13
        ],
        ttl: 2.2 + Math.random() * 1.4,
        maxTtl: 3.6
      });
    }

    const sparkCol =
      materialId === 'ice_block'
        ? 0x7dd3fc
        : materialId === 'iron_vault'
        ? 0xfef08a
        : 0xffb703;
    this.spawnSparks(pos, materialId === 'iron_vault' ? 12 : 7, sparkCol, 0.85);
    this.spawnDustPlume(pos, Math.max(0.85, size[0] * 0.55));
  }

  /**
   * Weight for a projectile's first contact (and for a block that is hit but holds): a burst of material-coloured
   * chips thrown out of the hit point, hot sparks, a flat ring and dust. power = 0..1 (speed x mass).
   */
  spawnImpactBurst({ pos, power = 0.5, colorHex = 0x9ca3af, materialId = 'stone_pillar', size = [1, 1, 1] }) {
    const p = Math.max(0.1, Math.min(1, power));
    if (this.debris.length < 240) {
      const sharedMat = this._getDebrisMaterial(colorHex);
      const isStoneOrIce = materialId === 'stone_pillar' || materialId === 'ice_block' || materialId === 'iron_vault';
      const count = Math.round(3 + p * 7);
      for (let i = 0; i < count; i++) {
        const mesh = new THREE.Mesh(isStoneOrIce ? rockShardGeo : unitBox, sharedMat);
        const k = 0.1 + Math.random() * 0.16 * (0.6 + p);
        mesh.scale.set(k * 1.3, k, k * 1.1);
        mesh.position.set(pos[0] + (Math.random() - 0.5) * 0.5, pos[1] + (Math.random() - 0.5) * 0.5, pos[2] + (Math.random() - 0.5) * 0.5);
        mesh.castShadow = false;
        this.root.add(mesh);
        const out = 3.5 + Math.random() * 7.5 * (0.5 + p);
        const ang = Math.random() * Math.PI * 2;
        this.debris.push({
          mesh,
          sharedMat: true,
          // chips fly back toward the siege camp (-x) and sideways: the hit is thrown at the viewer
          vel: [-Math.abs(Math.cos(ang)) * out * 0.9 + (Math.random() - 0.3) * 2, 2 + Math.random() * 6.5 * (0.5 + p), Math.sin(ang) * out],
          rotVel: [(Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16],
          ttl: 0.9 + Math.random() * 0.9,
          maxTtl: 1.8
        });
      }
    }
    this.spawnSparks(pos, Math.round(5 + p * 9), materialId === 'ice_block' ? 0x7dd3fc : 0xffd27a, 0.7 + p * 0.5);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffe9b0, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false });
    const ring = new THREE.Mesh(shockRingGeo, ringMat);
    ring.position.set(pos[0], Math.max(0.12, pos[1]), pos[2]);
    ring.rotation.z = Math.PI * 0.5; // a ring standing on the hit face (normal -x), seen from the siege camp
    this.root.add(ring);
    this.shockwaves.push({ mesh: ring, targetRadius: 0.9 + p * 1.6, ttl: 0.26, maxTtl: 0.26 });
    if (p > 0.35) this._triggerDynamicFlash(pos, 0xffd27a, 10 + p * 16, 9, 0.16);
    if (p > 0.3) this.spawnDustPlume(pos, 0.35 + p * 0.7);
  }

  /** A garrison unit is hit but still standing: a short white-gold spark fan and a small ring. */
  spawnEntityHit(pos, power = 0.5) {
    const p = Math.max(0.15, Math.min(1, power));
    this.spawnSparks(pos, Math.round(6 + p * 8), 0xfff1b8, 0.9 + p * 0.5);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false });
    const ring = new THREE.Mesh(shockRingGeo, ringMat);
    ring.position.set(pos[0], pos[1], pos[2]);
    ring.rotation.z = Math.PI * 0.5;
    this.root.add(ring);
    this.shockwaves.push({ mesh: ring, targetRadius: 0.7 + p * 0.9, ttl: 0.2, maxTtl: 0.2 });
    this._triggerDynamicFlash(pos, 0xfff1b8, 9 + p * 10, 7, 0.14);
  }

  spawnDustPlume(pos, scale = 1.0) {
    for (let i = 0; i < 5; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.puffTex,
        color: 0xd6cfc7,
        transparent: true,
        opacity: 0.28,
        depthWrite: false
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(
        pos[0] + (Math.random() - 0.5) * 1.3,
        pos[1] + Math.random() * 0.7,
        pos[2] + (Math.random() - 0.5) * 1.3
      );
      const s = (1.1 + Math.random() * 0.9) * scale;
      sprite.scale.setScalar(s);
      this.root.add(sprite);
      this.sprites.push({
        sprite,
        vel: [(Math.random() - 0.5) * 2.2, 1.6 + Math.random() * 2.2, (Math.random() - 0.5) * 2.2],
        growRate: 1.5,
        ttl: 0.95 + Math.random() * 0.4,
        maxTtl: 1.35,
        baseOpacity: 0.28,
        colorRamp: null
      });
    }
  }

  spawnExplosion(pos, radius = 7.5, isGreenFire = false) {
    this._triggerDynamicFlash(
      pos,
      isGreenFire ? 0x4ade80 : 0xff7b1a,
      isGreenFire ? 28 : 46,
      radius * 2.5,
      0.52
    );
    if (pos[1] < 3.2) {
      this.spawnScorchDecal(pos, radius * 0.58);
    }

    // 1. Crisp HDR Expanding Shockwave Ring + Translucent 3D Plasma Blast Dome + Velocity Sparks!
    const ringMat = new THREE.MeshBasicMaterial({
      color: isGreenFire ? 0x4ade80 : 0xffb703,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const ring = new THREE.Mesh(shockRingGeo, ringMat);
    ring.position.set(pos[0], Math.max(0.14, pos[1]), pos[2]);
    this.root.add(ring);
    this.shockwaves.push({ mesh: ring, targetRadius: radius * 1.15, ttl: 0.46, maxTtl: 0.46 });

    const domeMat = new THREE.MeshBasicMaterial({
      color: isGreenFire ? 0x4ade80 : 0xff7b00,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const dome = new THREE.Mesh(blastDomeGeo, domeMat);
    dome.position.set(pos[0], Math.max(0.06, pos[1] - 0.25), pos[2]);
    this.root.add(dome);
    this.blastDomes.push({ mesh: dome, targetRadius: radius * 0.78, ttl: 0.34, maxTtl: 0.34 });

    this.spawnSparks(pos, 24, isGreenFire ? 0x86efac : 0xffd166, 1.25);

    // 2. Soft Volumetric-Style Fireball -> Soot Billboard Puffs
    const count = 14;
    for (let i = 0; i < count; i++) {
      const isCore = i < 8;
      const mat = new THREE.SpriteMaterial({
        map: this.puffTex,
        color: isGreenFire ? 0xbbf7d0 : 0xfff7cc,
        transparent: true,
        opacity: isCore ? 0.88 : 0.42,
        blending: isCore ? THREE.AdditiveBlending : THREE.NormalBlending,
        depthWrite: false
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(
        pos[0] + (Math.random() - 0.5) * 1.1,
        pos[1] + (Math.random() - 0.5) * 1.1,
        pos[2] + (Math.random() - 0.5) * 1.1
      );
      sprite.scale.setScalar(isCore ? 1.5 : 1.8);
      this.root.add(sprite);

      const ang = Math.random() * Math.PI * 2;
      const spd = (isCore ? 5.5 : 3.8) + Math.random() * 6.5;
      this.sprites.push({
        sprite,
        vel: [Math.cos(ang) * spd, 2.8 + Math.random() * 6.5, Math.sin(ang) * spd],
        growRate: isCore ? 3.2 : 2.6,
        ttl: isCore ? 0.48 : 1.05,
        maxTtl: isCore ? 0.48 : 1.05,
        baseOpacity: isCore ? 0.88 : 0.42,
        colorRamp: isGreenFire ? 'green_fire' : isCore ? 'fireball' : 'soot'
      });
    }
  }

  spawnFrostNova(pos, radius = 8.8) {
    this._triggerDynamicFlash(pos, 0x38bdf8, 38, radius * 2.4, 0.55);

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const ring = new THREE.Mesh(shockRingGeo, ringMat);
    ring.position.set(pos[0], Math.max(0.2, pos[1]), pos[2]);
    this.root.add(ring);
    this.shockwaves.push({ mesh: ring, targetRadius: radius * 1.15, ttl: 0.5, maxTtl: 0.5 });

    for (let i = 0; i < 12; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.puffTex,
        color: i % 2 === 0 ? 0xe0f2fe : 0x38bdf8,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(pos[0], pos[1], pos[2]);
      sprite.scale.setScalar(1.4);
      this.root.add(sprite);
      const ang = (i / 12) * Math.PI * 2;
      const spd = 6.5 + Math.random() * 5.0;
      this.sprites.push({
        sprite,
        vel: [Math.cos(ang) * spd, 1.5 + Math.random() * 4.5, Math.sin(ang) * spd],
        growRate: 2.2,
        ttl: 0.55,
        maxTtl: 0.55,
        baseOpacity: 0.78,
        colorRamp: null
      });
    }
  }

  syncProjectileRibbons(projectiles) {
    for (const r of this.ribbonLines) {
      this.root.remove(r);
      r.geometry.dispose();
    }
    this.ribbonLines = [];

    for (const proj of projectiles) {
      if (proj.destroyed || proj.hasImpacted || !proj.trailHistory || proj.trailHistory.length < 3) {
        continue;
      }
      const pts = proj.trailHistory.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const isFire =
        proj.payloadId.startsWith('fire') ||
        proj.elementalTrait === 'dragonfire' ||
        proj.elementalTrait === 'hellfire';
      const isStorm =
        proj.payloadId === 'cryo_sphere' || proj.elementalTrait === 'lightning';
      const isGreen = proj.payloadId.startsWith('greek_fire');

      const col = isGreen ? 0x4ade80 : isStorm ? 0x38bdf8 : isFire ? 0xff9f1c : 0xfef08a;
      const mat = new THREE.LineBasicMaterial({
        color: col,
        transparent: true,
        opacity: isFire || isStorm ? 0.85 : 0.45
      });
      const line = new THREE.Line(geo, mat);
      this.root.add(line);
      this.ribbonLines.push(line);
    }
  }

  syncLightningArcs(arcs = []) {
    for (const l of this.lightningLines) {
      this.root.remove(l);
      l.geometry.dispose();
    }
    this.lightningLines = [];

    for (const arc of arcs) {
      const pts = [];
      const segs = 6;
      for (let i = 0; i <= segs; i++) {
        const f = i / segs;
        const jitter = i === 0 || i === segs ? 0 : 0.55;
        pts.push(
          new THREE.Vector3(
            arc.from[0] + (arc.to[0] - arc.from[0]) * f + (Math.random() - 0.5) * jitter,
            arc.from[1] + (arc.to[1] - arc.from[1]) * f + (Math.random() - 0.5) * jitter,
            arc.from[2] + (arc.to[2] - arc.from[2]) * f + (Math.random() - 0.5) * jitter
          )
        );
      }
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({ color: 0x7dd3fc });
      const line = new THREE.Line(geo, mat);
      this.root.add(line);
      this.lightningLines.push(line);
    }
  }

  spawnAbilityBurst(ability, pos) {
    const isGreen = ability === 'pitch_rain';
    const isBlue = ability === 'grapple_yank' || ability === 'tri_split';
    const col = isGreen ? 0x4ade80 : isBlue ? 0x38bdf8 : 0xff9f1c;

    this._triggerDynamicFlash(pos, col, 22, 14, 0.32);

    const ringMat = new THREE.MeshBasicMaterial({
      color: col,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const ring = new THREE.Mesh(shockRingGeo, ringMat);
    ring.position.set(pos[0], pos[1], pos[2]);
    ring.rotation.z = Math.PI * 0.35;
    this.root.add(ring);
    this.shockwaves.push({ mesh: ring, targetRadius: 3.6, ttl: 0.34, maxTtl: 0.34 });

    for (let i = 0; i < 6; i++) {
      this.spawnFlameTongue(pos, isGreen);
    }
  }

  spawnProjectileWake(pos, payloadId) {
    const isGreen = payloadId.startsWith('greek_fire');
    const isFire =
      isGreen || payloadId === 'drill' || payloadId === 'thunder_keg' || payloadId.startsWith('colossus');
    const mat = new THREE.SpriteMaterial({
      map: this.puffTex,
      color: isGreen ? 0x4ade80 : isFire ? 0xffb703 : 0xe2e8f0,
      transparent: true,
      opacity: isFire ? 0.55 : 0.24,
      blending: isFire ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: false
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(pos[0], pos[1], pos[2]);
    sprite.scale.setScalar(isFire ? 0.65 : 0.45);
    this.root.add(sprite);
    this.sprites.push({
      sprite,
      vel: [(Math.random() - 0.5) * 0.8, 0.4, (Math.random() - 0.5) * 0.8],
      growRate: 0.6,
      ttl: 0.28,
      maxTtl: 0.28,
      baseOpacity: isFire ? 0.55 : 0.24,
      colorRamp: isGreen ? 'green_fire' : isFire ? 'fireball' : null
    });
  }

  spawnFlameTongue(pos, isGreen = false) {
    const mat = new THREE.SpriteMaterial({
      map: this.puffTex,
      color: isGreen ? 0x86efac : Math.random() > 0.4 ? 0xff7b00 : 0xffe169,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(
      pos[0] + (Math.random() - 0.5) * 0.85,
      pos[1] + Math.random() * 0.55,
      pos[2] + (Math.random() - 0.5) * 0.85
    );
    sprite.scale.set(0.75, 1.05, 0.75);
    this.root.add(sprite);
    this.sprites.push({
      sprite,
      vel: [(Math.random() - 0.5) * 1.1, 2.5 + Math.random() * 2.2, (Math.random() - 0.5) * 1.1],
      growRate: -0.35,
      ttl: 0.38,
      maxTtl: 0.38,
      baseOpacity: 0.78,
      colorRamp: isGreen ? 'green_fire' : 'fireball'
    });
  }

  spawnCoinBurst(pos, count = 14) {
    const coinMat = this._getDebrisMaterial(0xfbbf24);
    for (let i = 0; i < count; i++) {
      const coin = new THREE.Mesh(unitBox, coinMat);
      coin.scale.set(0.28, 0.28, 0.08);
      coin.position.set(pos[0], pos[1] + 0.5, pos[2]);
      this.root.add(coin);
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 3.5 + Math.random() * 5.5;
      this.debris.push({
        mesh: coin,
        sharedMat: true,
        vel: [Math.cos(ang) * spd, 7.5 + Math.random() * 6.5, Math.sin(ang) * spd],
        rotVel: [8, 14, 6],
        ttl: 1.65,
        maxTtl: 1.65
      });
    }
  }

  spawnMoatSplash(pos, isLava = false) {
    const col = isLava ? 0xff5a00 : 0xbae6fd;
    if (isLava) this._triggerDynamicFlash(pos, 0xff5a00, 18, 10, 0.35);
    const mat = this._getDebrisMaterial(col);
    for (let i = 0; i < 8; i++) {
      const drop = new THREE.Mesh(unitSphere, mat);
      drop.scale.setScalar(0.22);
      drop.position.set(pos[0], -1.35, pos[2]);
      this.root.add(drop);
      const ang = (i / 8) * Math.PI * 2;
      this.debris.push({
        mesh: drop,
        sharedMat: true,
        vel: [Math.cos(ang) * 3.8, 5.5 + Math.random() * 4.0, Math.sin(ang) * 3.8],
        rotVel: [0, 0, 0],
        ttl: 0.75,
        maxTtl: 0.75
      });
    }
  }

  syncGrappleChains(tethers, blockMap) {
    for (const c of this.chainLines) {
      this.root.remove(c);
      c.geometry.dispose();
    }
    this.chainLines = [];

    for (const t of tethers) {
      const blk = blockMap.get(t.blockId);
      if (!blk || blk.destroyed) continue;
      const pts = [
        new THREE.Vector3(t.origin[0], t.origin[1], t.origin[2]),
        new THREE.Vector3(blk.body.position.x, blk.body.position.y + 0.3, blk.body.position.z)
      ];
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({ color: 0x38bdf8 });
      const line = new THREE.Line(geo, mat);
      this.root.add(line);
      this.chainLines.push(line);
    }
  }

  update(dt) {
    // Update dynamic explosion PointLights
    for (const fl of this.flashLights) {
      if (fl.ttl > 0) {
        fl.ttl -= dt;
        if (fl.ttl <= 0) {
          fl.light.intensity = 0;
        } else {
          const frac = fl.ttl / fl.maxTtl;
          fl.light.intensity = fl.peakIntensity * frac * frac;
        }
      }
    }

    // Update 3D fracture debris chunks
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.ttl -= dt;
      if (d.ttl <= 0) {
        this.root.remove(d.mesh);
        if (!d.sharedMat) d.mesh.material.dispose();
        this.debris.splice(i, 1);
        continue;
      }
      d.vel[1] -= 18.0 * dt;
      d.mesh.position.x += d.vel[0] * dt;
      d.mesh.position.y += d.vel[1] * dt;
      d.mesh.position.z += d.vel[2] * dt;
      if (d.mesh.position.y < 0.09 && d.mesh.position.x > 3.5 && d.mesh.position.x < 34.5) {
        d.mesh.position.y = 0.09;
        d.vel[1] *= -0.32;
        d.vel[0] *= 0.72;
        d.vel[2] *= 0.72;
      }
      d.mesh.rotation.x += d.rotVel[0] * dt;
      d.mesh.rotation.y += d.rotVel[1] * dt;
      d.mesh.rotation.z += d.rotVel[2] * dt;
      if (d.ttl < 0.45) {
        d.mesh.scale.multiplyScalar(0.92);
      }
    }

    // Update soft billboard sprites + color temperature ramps
    for (let i = this.sprites.length - 1; i >= 0; i--) {
      const p = this.sprites[i];
      p.ttl -= dt;
      if (p.ttl <= 0) {
        this.root.remove(p.sprite);
        p.sprite.material.dispose();
        this.sprites.splice(i, 1);
        continue;
      }
      const lifeProg = 1.0 - p.ttl / p.maxTtl;
      p.sprite.position.x += p.vel[0] * dt;
      p.sprite.position.y += p.vel[1] * dt;
      p.sprite.position.z += p.vel[2] * dt;
      p.vel[0] *= 0.94;
      p.vel[2] *= 0.94;

      const s = Math.max(0.08, p.sprite.scale.x + p.growRate * dt);
      p.sprite.scale.setScalar(s);
      p.sprite.material.opacity = p.baseOpacity * (1.0 - lifeProg);

      if (p.colorRamp === 'fireball') {
        if (lifeProg < 0.35) p.sprite.material.color.setHex(0xfff3b0);
        else if (lifeProg < 0.7) p.sprite.material.color.setHex(0xff5a00);
        else p.sprite.material.color.setHex(0x3a322d);
      } else if (p.colorRamp === 'soot') {
        p.sprite.material.color.setHex(0x44403c);
      } else if (p.colorRamp === 'green_fire') {
        p.sprite.material.color.setHex(lifeProg < 0.45 ? 0x86efac : 0x15803d);
      }
    }

    // Update shockwave rings
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.ttl -= dt;
      if (sw.ttl <= 0) {
        this.root.remove(sw.mesh);
        sw.mesh.material.dispose();
        this.shockwaves.splice(i, 1);
        continue;
      }
      const prog = 1 - sw.ttl / sw.maxTtl;
      sw.mesh.scale.setScalar(0.5 + prog * sw.targetRadius);
      sw.mesh.material.opacity = (1 - prog) * 0.9;
    }

    // Update 3D plasma blast domes
    for (let i = this.blastDomes.length - 1; i >= 0; i--) {
      const bd = this.blastDomes[i];
      bd.ttl -= dt;
      if (bd.ttl <= 0) {
        this.root.remove(bd.mesh);
        bd.mesh.material.dispose();
        this.blastDomes.splice(i, 1);
        continue;
      }
      const prog = 1 - bd.ttl / bd.maxTtl;
      const ease = 1 - Math.pow(1 - prog, 2.2);
      bd.mesh.scale.setScalar(0.6 + ease * bd.targetRadius);
      bd.mesh.material.opacity = (1 - prog) * 0.65;
    }

    // Update velocity-aligned additive sparks & bouncing embers
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      sp.ttl -= dt;
      if (sp.ttl <= 0) {
        this.root.remove(sp.mesh);
        sp.mesh.material.dispose();
        this.sparks.splice(i, 1);
        continue;
      }
      sp.vel[1] -= 19.5 * dt;
      sp.mesh.position.x += sp.vel[0] * dt;
      sp.mesh.position.y += sp.vel[1] * dt;
      sp.mesh.position.z += sp.vel[2] * dt;
      if (
        sp.mesh.position.y < 0.06 &&
        ((sp.mesh.position.x > 3.5 && sp.mesh.position.x < 34.5) ||
          (sp.mesh.position.x > -38 && sp.mesh.position.x < -14))
      ) {
        sp.mesh.position.y = 0.06;
        sp.vel[1] *= -0.45;
        sp.vel[0] *= 0.78;
        sp.vel[2] *= 0.78;
      }
      const vx = sp.vel[0];
      const vy = sp.vel[1];
      const vz = sp.vel[2];
      const speed = Math.hypot(vx, vy, vz);
      if (speed > 0.2) {
        sp.mesh.rotation.y = -Math.atan2(vz, vx);
        sp.mesh.rotation.z = Math.atan2(vy, Math.hypot(vx, vz));
        sp.mesh.scale.set(Math.min(2.4, 0.55 + speed * 0.09), 1, 1);
      }
      sp.mesh.material.opacity = Math.min(1, (sp.ttl / sp.maxTtl) * 1.35);
    }
  }
}
