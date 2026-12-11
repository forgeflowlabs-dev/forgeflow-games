/**
 * Keep Crusher — Real 3D Rigid-Body Physics, Structural Fracture, Domino Collapse,
 * Spreading Fire & 7 Mid-Air Active Siege Payload Simulation
 *
 * Powered by cannon-es (runs identically in WebGL Browser & headless Node tests).
 */

import * as CANNON from 'cannon-es';
import { BLOCK_MATERIALS, ENTITY_TYPES } from '../data/materials.js';
import {
  SIEGE_ENGINES,
  PAYLOAD_TYPES,
  WORKSHOP_UPGRADES,
  COMMANDER_WAR_POWERS
} from '../data/siege_arsenal.js';
import { GRAVITY_Y, PHYSICS_SUBSTEP_DT, computeLaunchState } from './ballistics.js';
import { resolveBalance, filterBarrels } from '../data/balance.js';

const MOAT_FALL_Y = -1.1;
/** Armoured garrison figures (3D model front = -x). Everything else in ENTITY_TYPES is a prop. */
export const HUMANOID_ENTITY_TYPES = new Set(['guard', 'captain', 'alchemist', 'iron_king']);

export class SiegePhysicsWorld {
  constructor(levelDef, options = {}) {
    this.levelDef = levelDef;
    this.profile = options.profile || {
      selectedEngine: 'trebuchet',
      upgrades: { tension: 0, mass: 0, blast: 0, quiver: 0 },
      equippedPerks: []
    };
    this.contract = options.contract || {
      id: 'none',
      goldMultiplier: 1.0,
      windMultiplier: 1.0,
      barrelVolatility: 1.0
    };

    this.time = 0;
    this.timeScale = 1.0;
    this.slowMoTimer = 0;

    const wm = this.contract.windMultiplier || 1.0;
    const baseWind = levelDef.wind || [0, 0, 0];
    this.wind = [baseWind[0] * wm, 0, baseWind[2] * wm];

    this.blocks = new Map(); // id -> BlockState
    this.entities = new Map(); // id -> EntityState
    this.projectiles = []; // Active projectile objects
    this.activeConstraints = []; // { constraint, idA, idB, maxForce }
    this.grappleTethers = []; // Visual/physical active grapple pulls
    this.fireZones = []; // Ground/air burning pitch zones
    this.events = []; // Drained each frame by 3D renderer, VFX & Audio
    this.previousGhostTrail = []; // Recorded 3D points of last primary shot
    this.currentShotTrail = [];
    this._pendingContacts = [];
    this._pendingBodyRemovals = new Set();
    this._pendingConstraintRemovals = new Set();

    // Scoring & combo state
    this.score = 0;
    this.rawGold = 0;
    this.blocksTotal = 0;
    this.blocksDestroyed = 0;
    this.chestsTotal = 0;
    this.chestsPlundered = 0;
    this.keystonesBroken = 0;
    this.dominoStreak = 0;
    this.dominoWindowTimer = 0;
    this.maxDominoStreak = 0;
    this.slowMoTriggeredThisShot = false;
    this.shotsFired = 0; // volleys launched (drives the minimum-shots floor)
    this._bracedThisShot = new Set();
    this.fury = 32; // Royal Fury Gauge (0..100%) for Commander War-Powers!
    this.lightningArcs = []; // Active 3D chain-lightning bolt visuals

    // Difficulty constants (barrel mode, structure strength) - one shared module, same on both duel seats
    this.bal = resolveBalance(levelDef);
    this._scoreScale = 1.0; // <1 while a barrel blast resolves (hybrid/retune: no score farming)

    this._initPhysics();
    this._buildCastle(levelDef);
    this._buildSupportGraph();
  }

  _emit(type, payload = {}) {
    this.events.push({ type, time: this.time, ...payload });
  }

  drainEvents() {
    const out = this.events;
    this.events = [];
    return out;
  }

  _initPhysics() {
    const world = new CANNON.World();
    world.gravity.set(0, GRAVITY_Y, 0);
    world.broadphase = new CANNON.SAPBroadphase(world);
    world.allowSleep = true;
    world.solver.iterations = 18;
    world.solver.tolerance = 0.001;

    this.world = world;
    this.cannonMaterials = {
      ground: new CANNON.Material('ground'),
      projectile: new CANNON.Material('projectile')
    };

    for (const [matId, def] of Object.entries(BLOCK_MATERIALS)) {
      const cm = new CANNON.Material(matId);
      this.cannonMaterials[matId] = cm;
      world.addContactMaterial(
        new CANNON.ContactMaterial(this.cannonMaterials.ground, cm, {
          friction: def.friction,
          restitution: def.restitution
        })
      );
      world.addContactMaterial(
        new CANNON.ContactMaterial(this.cannonMaterials.projectile, cm, {
          friction: 0.45,
          restitution: 0.18
        })
      );
    }

    // Structural grip: masonry/timber stacked on masonry/timber used cannon's default (0.3 friction), so
    // slabs slid off their pillars after a single hit. v2 gives block-on-block contacts real friction.
    const grip = this.bal.blockFriction;
    if (grip) {
      const ids = Object.keys(BLOCK_MATERIALS);
      for (let i = 0; i < ids.length; i++) {
        for (let j = i; j < ids.length; j++) {
          const slippery = ids[i] === 'ice_block' || ids[j] === 'ice_block';
          world.addContactMaterial(
            new CANNON.ContactMaterial(this.cannonMaterials[ids[i]], this.cannonMaterials[ids[j]], {
              friction: slippery ? 0.12 : grip,
              restitution: 0.12
            })
          );
        }
      }
    }

    // Ice-on-Stone and Ice-on-Ice ultra-slippery contact materials!
    if (this.cannonMaterials.ice_block) {
      for (const otherId of Object.keys(BLOCK_MATERIALS)) {
        world.addContactMaterial(
          new CANNON.ContactMaterial(this.cannonMaterials.ice_block, this.cannonMaterials[otherId], {
            friction: 0.03,
            restitution: 0.14
          })
        );
      }
    }

    this.entityMaterial = new CANNON.Material('entity');
    world.addContactMaterial(
      new CANNON.ContactMaterial(this.cannonMaterials.ground, this.entityMaterial, {
        friction: 0.72,
        restitution: 0.08
      })
    );

    // Build Siege Camp Plateau (x: [-38, -14], top y = 0, z: [-16, 16])
    const campBody = new CANNON.Body({ mass: 0, material: this.cannonMaterials.ground });
    campBody.addShape(new CANNON.Box(new CANNON.Vec3(12, 3.0, 16)), new CANNON.Vec3(-26, -3.0, 0));
    world.addBody(campBody);

    // Build Fortress Island Plateau (x: [3.5, 34.5], top y = 0, z: [-16.5, 16.5])
    const fortBody = new CANNON.Body({ mass: 0, material: this.cannonMaterials.ground });
    fortBody.addShape(new CANNON.Box(new CANNON.Vec3(15.5, 3.0, 16.5)), new CANNON.Vec3(19.0, -3.0, 0));
    world.addBody(fortBody);

    // Deep Moat / War-Table Catch Floor at y = -4.5
    const moatFloor = new CANNON.Body({ mass: 0, material: this.cannonMaterials.ground });
    moatFloor.addShape(new CANNON.Box(new CANNON.Vec3(60, 1.0, 40)), new CANNON.Vec3(0, -5.5, 0));
    world.addBody(moatFloor);

    // Apply continuous aerodynamic crosswind before EVERY 120Hz internal substep
    // (cannon-es clears body.force after each internalStep, so preStep guarantees 100% exact wind impulse!)
    world.addEventListener('preStep', () => {
      const tensionRank = this.profile.upgrades?.tension || 0;
      const windResist = Math.max(0.55, 1.0 - tensionRank * 0.06);
      const wx = this.wind[0] * 0.65 * windResist;
      const wz = this.wind[2] * 0.65 * windResist;
      if (wx === 0 && wz === 0) return;
      for (const proj of this.projectiles) {
        if (proj.destroyed || proj.hasImpacted) continue;
        proj.body.force.x += wx * proj.body.mass;
        proj.body.force.z += wz * proj.body.mass;
      }
    });

    // Collision listener queues contacts so we never mutate world.bodies mid-narrowphase
    world.addEventListener('beginContact', (ev) => {
      if (!ev.bodyA || !ev.bodyB) return;
      const relVx = ev.bodyA.velocity.x - ev.bodyB.velocity.x;
      const relVy = ev.bodyA.velocity.y - ev.bodyB.velocity.y;
      const relVz = ev.bodyA.velocity.z - ev.bodyB.velocity.z;
      const relSpeed = Math.hypot(relVx, relVy, relVz);
      if (relSpeed >= 1.8) {
        this._pendingContacts.push({
          bodyA: ev.bodyA,
          bodyB: ev.bodyB,
          relSpeed,
          velA: [ev.bodyA.velocity.x, ev.bodyA.velocity.y, ev.bodyA.velocity.z],
          velB: [ev.bodyB.velocity.x, ev.bodyB.velocity.y, ev.bodyB.velocity.z]
        });
      }
    });
  }

  _buildCastle(levelDef) {
    for (const bDef of filterBarrels(levelDef.blocks || [], levelDef)) {
      const mat = BLOCK_MATERIALS[bDef.material] || BLOCK_MATERIALS.stone_pillar;
      const [sx, sy, sz] = bDef.size;
      const vol = sx * sy * sz;
      const mass = bDef.isStaticAnchor ? 0 : Math.max(1.2, vol * mat.density * 0.22 * this.bal.massMult);

      const body = new CANNON.Body({
        mass,
        material: this.cannonMaterials[mat.id] || this.cannonMaterials.stone_pillar,
        linearDamping: 0.06,
        angularDamping: 0.12,
        sleepSpeedLimit: 0.22,
        sleepTimeLimit: 0.45
      });

      if (mat.id === 'alchemist_barrel') {
        body.addShape(new CANNON.Cylinder(sx * 0.48, sx * 0.48, sy, 10));
      } else {
        body.addShape(new CANNON.Box(new CANNON.Vec3(sx * 0.5, sy * 0.5, sz * 0.5)));
      }

      body.position.set(bDef.pos[0], bDef.pos[1], bDef.pos[2]);
      if (bDef.rotY) {
        body.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), bDef.rotY);
      }
      body.sleep();
      body.userData = { kind: 'block', id: bDef.id };
      this.world.addBody(body);

      const baseHp = mat.explosive ? this.bal.barrel.hp : mat.hp;
      const startHp = baseHp * this.bal.hpMult * (bDef.isKeystone ? this.bal.keystoneHpMult : 1);
      this.blocks.set(bDef.id, {
        id: bDef.id,
        materialId: mat.id,
        mat,
        size: [sx, sy, sz],
        initialPos: [...bDef.pos],
        isKeystone: Boolean(bDef.isKeystone),
        hp: startHp,
        maxHp: startHp,
        burning: false,
        frozen: false,
        burnSpreadTimer: 0.55,
        toppled: false,
        destroyed: false,
        supportsAbove: [],
        supportedBy: [],
        body
      });
      this.blocksTotal++;
    }

    for (const eDef of levelDef.entities || []) {
      const typeDef = ENTITY_TYPES[eDef.type] || ENTITY_TYPES.guard;
      const sx = typeDef.size ? typeDef.size[0] : typeDef.radius * 1.85;
      const sy = typeDef.size ? typeDef.size[1] : typeDef.height;
      const sz = typeDef.size ? typeDef.size[2] : typeDef.radius * 1.85;

      const body = new CANNON.Body({
        mass: typeDef.mass,
        material: this.entityMaterial,
        linearDamping: 0.08,
        angularDamping: 0.16,
        sleepSpeedLimit: 0.22,
        sleepTimeLimit: 0.45
      });
      body.addShape(new CANNON.Box(new CANNON.Vec3(sx * 0.5, sy * 0.5, sz * 0.5)));
      body.position.set(eDef.pos[0], eDef.pos[1], eDef.pos[2]);
      // Garrison units are modelled facing -x (visor, shield, boots) = toward the siege camp / player camera, so their
      // spawn yaw is FIXED and level data cannot turn them to face away (old data and share codes carried rotY = PI).
      // Chests, banners and vaults keep the yaw from the level data.
      if (HUMANOID_ENTITY_TYPES.has(typeDef.id)) {
        // identity quaternion = faces the siege camp
      } else if (eDef.rotY) {
        body.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), eDef.rotY);
      }
      body.sleep();
      body.userData = { kind: 'entity', id: eDef.id };
      this.world.addBody(body);

      if (typeDef.isTreasure) this.chestsTotal++;

      this.entities.set(eDef.id, {
        id: eDef.id,
        type: typeDef.id,
        typeDef,
        size: [sx, sy, sz],
        initialPos: [...eDef.pos],
        hp: typeDef.hp,
        maxHp: typeDef.hp,
        defeated: false,
        body
      });
    }

    // Build Rope Bridge & Hanging Brazier physical constraints
    for (const cDef of levelDef.constraints || []) {
      const blkA = this.blocks.get(cDef.bodyA);
      const blkB = this.blocks.get(cDef.bodyB);
      if (!blkA || !blkB) continue;

      const worldMid = new CANNON.Vec3(
        (blkA.body.position.x + blkB.body.position.x) * 0.5,
        (blkA.body.position.y + blkB.body.position.y) * 0.5,
        (blkA.body.position.z + blkB.body.position.z) * 0.5
      );
      const pivotA = blkA.body.pointToLocalFrame(worldMid);
      const pivotB = blkB.body.pointToLocalFrame(worldMid);
      const constraint = new CANNON.PointToPointConstraint(
        blkA.body,
        pivotA,
        blkB.body,
        pivotB,
        cDef.maxForce || 550
      );
      this.world.addConstraint(constraint);
      this.activeConstraints.push({
        constraint,
        idA: cDef.bodyA,
        idB: cDef.bodyB,
        pivotA: pivotA.clone(),
        pivotB: pivotB.clone(),
        maxForce: cDef.maxForce || 550,
        broken: false
      });

      // Wake constrained bodies only if disturbed later; keep asleep at t=0
      blkA.body.sleep();
      blkB.body.sleep();
    }
  }

  _buildSupportGraph() {
    const list = Array.from(this.blocks.values());
    for (let i = 0; i < list.length; i++) {
      const lower = list[i];
      const lTop = lower.initialPos[1] + lower.size[1] * 0.5;
      const lx0 = lower.initialPos[0] - lower.size[0] * 0.52;
      const lx1 = lower.initialPos[0] + lower.size[0] * 0.52;
      const lz0 = lower.initialPos[2] - lower.size[2] * 0.52;
      const lz1 = lower.initialPos[2] + lower.size[2] * 0.52;

      for (let j = 0; j < list.length; j++) {
        if (i === j) continue;
        const upper = list[j];
        const uBot = upper.initialPos[1] - upper.size[1] * 0.5;
        if (Math.abs(uBot - lTop) < 0.18) {
          const ux0 = upper.initialPos[0] - upper.size[0] * 0.52;
          const ux1 = upper.initialPos[0] + upper.size[0] * 0.52;
          const uz0 = upper.initialPos[2] - upper.size[2] * 0.52;
          const uz1 = upper.initialPos[2] + upper.size[2] * 0.52;
          if (lx0 <= ux1 && lx1 >= ux0 && lz0 <= uz1 && lz1 >= uz0) {
            lower.supportsAbove.push(upper.id);
            upper.supportedBy.push(lower.id);
          }
        }
      }
    }
  }

  wakeNearby(pos, radius = 9.0) {
    const r2 = radius * radius;
    for (const blk of this.blocks.values()) {
      if (blk.destroyed) continue;
      const dx = blk.body.position.x - pos[0];
      const dy = blk.body.position.y - pos[1];
      const dz = blk.body.position.z - pos[2];
      if (dx * dx + dy * dy + dz * dz <= r2) {
        blk.body.wakeUp();
        this._wakeSupportTree(blk);
      }
    }
    for (const ent of this.entities.values()) {
      if (ent.defeated) continue;
      const dx = ent.body.position.x - pos[0];
      const dy = ent.body.position.y - pos[1];
      const dz = ent.body.position.z - pos[2];
      if (dx * dx + dy * dy + dz * dz <= r2 * 1.2) {
        ent.body.wakeUp();
      }
    }
  }

  _wakeSupportTree(blk, visited = new Set()) {
    if (visited.has(blk.id)) return;
    visited.add(blk.id);
    blk.body.wakeUp();
    for (const upId of blk.supportsAbove) {
      const up = this.blocks.get(upId);
      if (up && !up.destroyed) {
        this._wakeSupportTree(up, visited);
      }
    }
  }

  /**
   * Launches a siege payload into the 3D physics world!
   */
  firePayload({ payloadId = 'boulder', yawDeg = 0, pitchDeg = 34, tension = 0.78 }) {
    const pDef = PAYLOAD_TYPES[payloadId] || PAYLOAD_TYPES.boulder;
    const engineId = this.profile.selectedEngine || 'trebuchet';
    const engine = SIEGE_ENGINES[engineId] || SIEGE_ENGINES.trebuchet;
    const launch = computeLaunchState({
      engineId,
      yawDeg,
      pitchDeg,
      tension,
      upgrades: this.profile.upgrades || {}
    });

    const massRank = (this.profile.upgrades && this.profile.upgrades.mass) || 0;
    const massMult = engine.massBonus * (1 + massRank * WORKSHOP_UPGRADES.mass.perLevelBonus);
    const bodyMass = pDef.mass * massMult;

    const body = new CANNON.Body({
      mass: bodyMass,
      material: this.cannonMaterials.projectile,
      linearDamping: 0.0,
      angularDamping: 0.03
    });
    body.addShape(new CANNON.Sphere(pDef.radius));
    body.position.set(launch.spawnPos[0], launch.spawnPos[1], launch.spawnPos[2]);
    body.velocity.set(launch.velocity[0], launch.velocity[1], launch.velocity[2]);
    body.angularVelocity.set(0, 0, -4.5);

    const projId = `proj_${Date.now()}_${Math.floor(Math.random() * 9999)}`;
    body.userData = { kind: 'projectile', id: projId };
    this.world.addBody(body);

    const proj = {
      id: projId,
      payloadId: pDef.id,
      def: pDef,
      engine,
      body,
      isPrimary: true,
      abilityUsed: false,
      hasImpacted: false,
      impactTime: null,
      age: 0,
      maxLifetime: pDef.id === 'thunder_keg' ? 5.5 : 8.0,
      fuseTimer: pDef.id === 'thunder_keg' ? 3.5 : null,
      drillCharges: 0,
      elementalTrait: engine.elementalTrait || 'none',
      trailHistory: [[...launch.spawnPos]],
      stoneDamageBonus: engine.stonePierceMult * (this.profile.equippedPerks?.includes('heavy_counterweight') ? 1.2 : 1.0),
      knockbackMult: engine.knockbackMult,
      destroyed: false
    };

    this.projectiles.push(proj);
    this.currentShotTrail = [[...launch.spawnPos]];
    this.slowMoTriggeredThisShot = false;
    this.shotsFired++;
    this._bracedThisShot.clear();

    this._emit('shot_fired', {
      projId,
      payloadId: pDef.id,
      engineId,
      pos: [...launch.spawnPos],
      velocity: [...launch.velocity]
    });

    return proj;
  }

  /**
   * Triggers the active payload's Mid-Air (or Courtyard Command) Siege Ability!
   */
  activatePayloadAbility() {
    const primary = this.projectiles.find((p) => p.isPrimary && !p.destroyed && !p.abilityUsed);
    if (!primary) return { activated: false, reason: 'No active payload eligible' };

    // Only Thunder-Keg can activate AFTER landing; all other payloads activate mid-air before first impact!
    if (primary.hasImpacted && primary.payloadId !== 'thunder_keg') {
      return { activated: false, reason: 'Payload already impacted' };
    }

    primary.abilityUsed = true;
    const pos = [primary.body.position.x, primary.body.position.y, primary.body.position.z];
    const vel = [primary.body.velocity.x, primary.body.velocity.y, primary.body.velocity.z];
    const id = primary.payloadId;

    if (id === 'boulder') {
      // Heavy Spin Slam: steepens downward crush velocity & grants 1.35x stone shatter bonus!
      primary.body.velocity.set(vel[0] * 1.16, Math.min(vel[1] - 15.5, -14.0), vel[2] * 1.16);
      primary.body.angularVelocity.set(0, 0, -28);
      primary.stoneDamageBonus *= 1.35;
      this._emit('ability_activated', { payloadId: id, ability: 'spin_slam', pos });
      return { activated: true, payloadId: id, ability: 'spin_slam', pos };
    }

    if (id === 'fireball') {
      // Meteor Supernova Split: Bursts into 3 screaming blazing fireballs!
      const speed = Math.hypot(vel[0], vel[1], vel[2]) * 1.15;
      const baseYaw = Math.atan2(vel[2], vel[0]);
      const basePitch = Math.min(-0.08, Math.atan2(vel[1], Math.hypot(vel[0], vel[2])) - 0.08);
      primary.body.velocity.set(
        Math.cos(basePitch) * Math.cos(baseYaw) * speed,
        Math.sin(basePitch) * speed,
        Math.cos(basePitch) * Math.sin(baseYaw) * speed
      );
      const offsets = [
        { dYaw: -0.13, dPitch: 0.04 },
        { dYaw: 0.13, dPitch: -0.05 }
      ];
      for (let i = 0; i < offsets.length; i++) {
        const y = baseYaw + offsets[i].dYaw;
        const p = basePitch + offsets[i].dPitch;
        const subBody = new CANNON.Body({
          mass: primary.body.mass * 0.78,
          material: this.cannonMaterials.projectile,
          linearDamping: 0.0
        });
        subBody.addShape(new CANNON.Sphere(0.48));
        subBody.position.set(pos[0], pos[1] + (i === 0 ? 0.4 : -0.4), pos[2] + (i === 0 ? -0.6 : 0.6));
        subBody.velocity.set(
          Math.cos(p) * Math.cos(y) * speed,
          Math.sin(p) * speed,
          Math.cos(p) * Math.sin(y) * speed
        );
        const subId = `${primary.id}_fball_${i}`;
        subBody.userData = { kind: 'projectile', id: subId };
        this.world.addBody(subBody);
        this.projectiles.push({
          ...primary,
          id: subId,
          payloadId: 'fireball_sub',
          body: subBody,
          isPrimary: false,
          abilityUsed: true,
          trailHistory: [[subBody.position.x, subBody.position.y, subBody.position.z]]
        });
      }
      this._emit('ability_activated', { payloadId: id, ability: 'supernova_split', pos });
      return { activated: true, payloadId: id, ability: 'supernova_split', pos };
    }

    if (id === 'cryo_sphere') {
      // Blizzard Flash-Freeze: Detonates an 8.8m arctic shockwave that freezes & embrittles stone/iron!
      const blastMult = 1 + ((this.profile.upgrades?.blast || 0) * WORKSHOP_UPGRADES.blast.perLevelBonus);
      const radius = (primary.def.freezeRadius || 8.8) * blastMult;
      this.freezeArea(pos, radius);
      this._destroyProjectile(primary);
      this._emit('ability_activated', { payloadId: id, ability: 'blizzard_freeze', pos, radius });
      return { activated: true, payloadId: id, ability: 'blizzard_freeze', pos };
    }

    if (id === 'cluster') {
      // Splits into 3 whistling iron balls in a tight 3D fan!
      const speed = Math.hypot(vel[0], vel[1], vel[2]) * 1.12;
      const baseYaw = Math.atan2(vel[2], vel[0]);
      const basePitch = Math.atan2(vel[1], Math.hypot(vel[0], vel[2]));
      primary.body.velocity.set(
        Math.cos(basePitch) * Math.cos(baseYaw) * speed,
        Math.sin(basePitch) * speed,
        Math.cos(basePitch) * Math.sin(baseYaw) * speed
      );

      const offsets = [
        { dYaw: -0.115, dPitch: 0.035 },
        { dYaw: 0.115, dPitch: -0.035 }
      ];
      for (let i = 0; i < offsets.length; i++) {
        const y = baseYaw + offsets[i].dYaw;
        const p = basePitch + offsets[i].dPitch;
        const subBody = new CANNON.Body({
          mass: primary.body.mass * 0.72,
          material: this.cannonMaterials.projectile,
          linearDamping: 0.0
        });
        subBody.addShape(new CANNON.Sphere(primary.def.radius * 0.82));
        subBody.position.set(pos[0], pos[1] + (i === 0 ? 0.35 : -0.35), pos[2] + (i === 0 ? -0.55 : 0.55));
        subBody.velocity.set(
          Math.cos(p) * Math.cos(y) * speed,
          Math.sin(p) * speed,
          Math.cos(p) * Math.sin(y) * speed
        );
        const subId = `${primary.id}_sub_${i}`;
        subBody.userData = { kind: 'projectile', id: subId };
        this.world.addBody(subBody);
        this.projectiles.push({
          ...primary,
          id: subId,
          payloadId: 'cluster_sub',
          body: subBody,
          isPrimary: false,
          abilityUsed: true,
          trailHistory: [[subBody.position.x, subBody.position.y, subBody.position.z]]
        });
      }
      this._emit('ability_activated', { payloadId: id, ability: 'tri_split', pos });
      return { activated: true, payloadId: id, ability: 'tri_split', pos };
    }

    if (id === 'drill') {
      // Ignites black-powder booster: rockets straight forward/downward through 2 walls!
      const horiz = Math.max(0.1, Math.hypot(vel[0], vel[2]));
      const dirX = vel[0] / horiz;
      const dirZ = vel[2] / horiz;
      const divePitch = Math.min(-0.18, Math.atan2(vel[1], horiz) - 0.14);
      const boostSpeed = 42.0;
      primary.body.velocity.set(
        Math.cos(divePitch) * dirX * boostSpeed,
        Math.sin(divePitch) * boostSpeed,
        Math.cos(divePitch) * dirZ * boostSpeed
      );
      primary.drillCharges = 2;
      primary.drillFuse = 1.45;
      this._emit('ability_activated', { payloadId: id, ability: 'drill_booster', pos });
      return { activated: true, payloadId: id, ability: 'drill_booster', pos };
    }

    if (id === 'greek_fire') {
      // Rains 6 blazing pitch droplets across a wide town strip!
      for (let i = 0; i < 6; i++) {
        const frac = (i - 2.5) / 2.5;
        const dropBody = new CANNON.Body({
          mass: 3.5,
          material: this.cannonMaterials.projectile
        });
        dropBody.addShape(new CANNON.Sphere(0.34));
        dropBody.position.set(pos[0] + frac * 0.8, pos[1] - 0.3, pos[2] + frac * 0.9);
        dropBody.velocity.set(
          vel[0] * (0.82 + i * 0.08),
          Math.min(vel[1] - 6.0, -9.5),
          vel[2] + frac * 4.5
        );
        const subId = `${primary.id}_fire_${i}`;
        dropBody.userData = { kind: 'projectile', id: subId };
        this.world.addBody(dropBody);
        this.projectiles.push({
          ...primary,
          id: subId,
          payloadId: 'greek_fire_droplet',
          body: dropBody,
          isPrimary: false,
          abilityUsed: true,
          maxLifetime: 4.5
        });
      }
      // Shatter carrier pot immediately in a bright green-gold airburst!
      this._destroyProjectile(primary);
      this._emit('ability_activated', { payloadId: id, ability: 'pitch_rain', pos });
      return { activated: true, payloadId: id, ability: 'pitch_rain', pos };
    }

    if (id === 'thunder_keg') {
      // Detonates massive 3D shockwave on command!
      const blastMult = 1 + ((this.profile.upgrades?.blast || 0) * WORKSHOP_UPGRADES.blast.perLevelBonus);
      this.triggerExplosion(pos, primary.def.blastRadius * blastMult, primary.def.blastForce, primary.def.baseDamage, 'thunder_keg');
      this._destroyProjectile(primary);
      this._emit('ability_activated', { payloadId: id, ability: 'thunder_detonate', pos });
      return { activated: true, payloadId: id, ability: 'thunder_detonate', pos };
    }

    if (id === 'grapple') {
      // Snaps open 3 weighted hooks that snag upper battlements and yank tall walls outward!
      const candidates = [];
      for (const blk of this.blocks.values()) {
        if (blk.destroyed) continue;
        const bx = blk.body.position.x;
        const by = blk.body.position.y;
        const bz = blk.body.position.z;
        const dist = Math.hypot(bx - pos[0], by - pos[1], bz - pos[2]);
        if (dist <= 16.5 && by >= 1.1) {
          // Prefer higher battlement/pillar blocks
          candidates.push({ blk, score: dist - by * 0.85 });
        }
      }
      candidates.sort((a, b) => a.score - b.score);
      const hooked = candidates.slice(0, 3).map((c) => c.blk);

      for (const blk of hooked) {
        this.wakeNearby([blk.body.position.x, blk.body.position.y, blk.body.position.z], 10);
        // Dynamic inward + forward yank toward activation anchor!
        const anchorX = pos[0] - 6.5;
        const anchorZ = pos[2];
        const pullX = Math.max(-1.0, Math.min(-0.4, (anchorX - blk.body.position.x) / 10.0));
        const pullZ = Math.max(-0.65, Math.min(0.65, (anchorZ - blk.body.position.z) / 8.0));
        const yankImpulse = new CANNON.Vec3(
          pullX * 125 * primary.knockbackMult,
          -24,
          pullZ * 95 * primary.knockbackMult
        );
        const topWorldPoint = new CANNON.Vec3(
          blk.body.position.x,
          blk.body.position.y + blk.size[1] * 0.42,
          blk.body.position.z
        );
        blk.body.applyImpulse(yankImpulse, topWorldPoint);
        this.damageBlock(blk, 110, 'grapple', [blk.body.position.x, blk.body.position.y, blk.body.position.z]);
        this.grappleTethers.push({
          projId: primary.id,
          origin: [...pos],
          blockId: blk.id,
          ttl: 1.05
        });
      }
      // Heavy counter-drag on the grapple claw as its hooks snag the masonry!
      primary.body.velocity.set(vel[0] * 0.28, Math.min(vel[1] * 0.3, -4.0), vel[2] * 0.28);
      this._emit('ability_activated', {
        payloadId: id,
        ability: 'grapple_yank',
        pos,
        hookedCount: hooked.length
      });
      return { activated: true, payloadId: id, ability: 'grapple_yank', pos, hookedCount: hooked.length };
    }

    if (id === 'colossus_anvil') {
      // Drops a 5-ton cast-iron Siege Anvil 90° straight down while carrier canister bounces forward!
      const anvilBody = new CANNON.Body({
        mass: primary.body.mass * 2.1,
        material: this.cannonMaterials.projectile,
        linearDamping: 0.005
      });
      anvilBody.addShape(new CANNON.Box(new CANNON.Vec3(0.85, 0.65, 0.58)));
      anvilBody.position.set(pos[0], pos[1] - 0.6, pos[2]);
      anvilBody.velocity.set(0, -44.0, 0);
      const anvilId = `${primary.id}_anvil`;
      anvilBody.userData = { kind: 'projectile', id: anvilId };
      this.world.addBody(anvilBody);

      this.projectiles.push({
        ...primary,
        id: anvilId,
        payloadId: 'colossus_anvil_drop',
        body: anvilBody,
        isPrimary: false,
        abilityUsed: true,
        drillCharges: 2, // Smashes through upper roof AND floor straight onto inner vault!
        stoneDamageBonus: primary.stoneDamageBonus * 2.1
      });

      // Carrier canister rebounds forward/upward
      primary.body.velocity.set(vel[0] * 0.95, Math.max(6.5, vel[1] * 0.4 + 6.5), vel[2] * 0.95);
      this._emit('ability_activated', { payloadId: id, ability: 'anvil_drop', pos });
      return { activated: true, payloadId: id, ability: 'anvil_drop', pos };
    }

    return { activated: false, reason: 'Unhandled payload' };
  }

  _destroyProjectile(proj) {
    if (proj.destroyed) return;
    proj.destroyed = true;
    if (proj.isPrimary && this.currentShotTrail.length > 2) {
      this.previousGhostTrail = [...this.currentShotTrail];
    }
    this._pendingBodyRemovals.add(proj.body);
  }

  _flushPendingRemovals() {
    if (this._pendingConstraintRemovals.size > 0) {
      for (const c of this._pendingConstraintRemovals) {
        this.world.removeConstraint(c);
      }
      this._pendingConstraintRemovals.clear();
    }
    if (this._pendingBodyRemovals.size > 0) {
      for (const b of this._pendingBodyRemovals) {
        this.world.removeBody(b);
      }
      this._pendingBodyRemovals.clear();
    }
  }

  _handleBeginContact(contact) {
    const { bodyA, bodyB, relSpeed, velA, velB } = contact;
    if (!bodyA || !bodyB || relSpeed < 1.8) return;
    const ua = bodyA.userData || {};
    const ub = bodyB.userData || {};

    // 1. Projectile hitting Block or Entity or Ground
    if (ua.kind === 'projectile' || ub.kind === 'projectile') {
      const pBody = ua.kind === 'projectile' ? bodyA : bodyB;
      const otherBody = ua.kind === 'projectile' ? bodyB : bodyA;
      const proj = this.projectiles.find((p) => p.id === pBody.userData.id);
      if (!proj || proj.destroyed) return;

      const hitPos = [pBody.position.x, pBody.position.y, pBody.position.z];
      const wasFirstImpact = !proj.hasImpacted;
      proj.hasImpacted = true;
      if (wasFirstImpact) {
        pBody.linearDamping = 0.08;
        pBody.angularDamping = 0.14;
      }
      if (proj.impactTime === null) proj.impactTime = this.time;

      // Presentation-only event (the sim ignores it): lets the renderer give every first contact weight, scaled by speed x mass.
      if (wasFirstImpact && relSpeed >= 4) {
        const oData = otherBody.userData || {};
        const oBlk = oData.kind === 'block' ? this.blocks.get(oData.id) : null;
        this._emit('projectile_impact', {
          pos: hitPos,
          speed: relSpeed,
          mass: pBody.mass,
          payloadId: proj.payloadId,
          isPrimary: Boolean(proj.isPrimary),
          targetKind: oData.kind || 'ground',
          materialId: oBlk ? oBlk.materialId : null,
          audioType: oBlk ? oBlk.mat.audioType : oData.kind === 'entity' ? 'iron' : 'stone',
          colorHex: oBlk ? oBlk.mat.colorHex : 0x9ca3af
        });
      }

      if (wasFirstImpact && proj.isPrimary && this.currentShotTrail.length > 2) {
        this.previousGhostTrail = [...this.currentShotTrail];
      }

      this.wakeNearby(hitPos, 11.5);

      // Specialized Launcher Elemental Trait Triggers on First Impact!
      if (wasFirstImpact && proj.isPrimary) {
        if (proj.elementalTrait === 'dragonfire') {
          this.igniteArea(hitPos, 4.4);
          this.triggerExplosion(hitPos, 4.6, 85, 95, 'dragonfire');
        } else if (proj.elementalTrait === 'lightning') {
          this._triggerChainLightning(hitPos);
        } else if (proj.elementalTrait === 'hellfire') {
          this._spawnHellfireSlagMeteors(hitPos);
        }
      }

      // Inferno Fireball / Meteor / Fire-Arrow detonation!
      if (
        proj.payloadId === 'fireball' ||
        proj.payloadId === 'fireball_sub' ||
        proj.payloadId === 'fireball_meteor'
      ) {
        const blastMult = 1 + ((this.profile.upgrades?.blast || 0) * WORKSHOP_UPGRADES.blast.perLevelBonus);
        const rad = (proj.payloadId === 'fireball_sub' ? 4.8 : 6.4) * blastMult;
        this.igniteArea(hitPos, rad * 0.85);
        this.triggerExplosion(hitPos, rad, 140, proj.def.baseDamage || 155, 'fireball');
        this._destroyProjectile(proj);
        return;
      }

      if (proj.payloadId === 'fire_arrow') {
        this.igniteArea(hitPos, 2.8);
        const oUser = otherBody.userData || {};
        if (oUser.kind === 'block') {
          const blk = this.blocks.get(oUser.id);
          if (blk) this.damageBlock(blk, 58, 'fireball', hitPos);
        } else if (oUser.kind === 'entity') {
          const ent = this.entities.get(oUser.id);
          if (ent) this.damageEntity(ent, 52, hitPos);
        }
        this._emit('fire_shatter', { pos: hitPos, radius: 2.2 });
        this._destroyProjectile(proj);
        return;
      }

      if (proj.payloadId === 'cryo_sphere') {
        const blastMult = 1 + ((this.profile.upgrades?.blast || 0) * WORKSHOP_UPGRADES.blast.perLevelBonus);
        this.freezeArea(hitPos, (proj.def.freezeRadius || 8.8) * blastMult);
        this._destroyProjectile(proj);
        return;
      }

      // Greek Fire pot or Pitch Droplet shatters on impact into spreading 3D flames!
      if (proj.payloadId === 'greek_fire' || proj.payloadId === 'greek_fire_droplet') {
        const radius = proj.payloadId === 'greek_fire' ? 5.2 : 3.6;
        const blastMult = 1 + ((this.profile.upgrades?.blast || 0) * WORKSHOP_UPGRADES.blast.perLevelBonus);
        this.igniteArea(hitPos, radius * blastMult);
        const oUser = otherBody.userData || {};
        if (oUser.kind === 'block') {
          const blk = this.blocks.get(oUser.id);
          if (blk) this.damageBlock(blk, proj.def.baseDamage * 0.75, 'greek_fire', hitPos);
        } else if (oUser.kind === 'entity') {
          const ent = this.entities.get(oUser.id);
          if (ent) this.damageEntity(ent, 65, hitPos);
        }
        this._emit('fire_shatter', { pos: hitPos, radius: radius * blastMult });
        this._destroyProjectile(proj);
        return;
      }

      if (proj.payloadId === 'thunder_keg') {
        // Settle rolling damping so the cask rolls into courtyards rather than bouncing off cliffs!
        pBody.linearDamping = 0.22;
        pBody.angularDamping = 0.3;
      }

      const oUser = otherBody.userData || {};
      if (oUser.kind === 'block') {
        const blk = this.blocks.get(oUser.id);
        if (blk && !blk.destroyed) {
          const preDrillVel = ua.kind === 'projectile' ? velA : velB;
          // Split / sub-projectiles inherit their parent payload's material damage multipliers
          const SUB_TO_BASE = {
            cluster_sub: 'cluster',
            fireball_sub: 'fireball',
            fireball_meteor: 'fireball',
            greek_fire_droplet: 'greek_fire',
            colossus_anvil_drop: 'colossus_anvil'
          };
          const basePayloadId = SUB_TO_BASE[proj.payloadId] || proj.payloadId;
          const speedFactor = Math.min(2.1, Math.max(0.45, relSpeed / 22.0));
          // Thunder-Keg bounce deals wooden cask thud (0.28x), saving its main power for detonation!
          const caskMult = proj.payloadId === 'thunder_keg' ? 0.28 : 1.0;
          let dmg = proj.def.baseDamage * speedFactor * caskMult;
          if (blk.materialId === 'stone_pillar' || blk.materialId === 'iron_vault') {
            dmg *= proj.stoneDamageBonus || 1.0;
          }

          // Extra knockback transfer
          const push = new CANNON.Vec3(
            preDrillVel[0] * 0.9 * proj.knockbackMult,
            preDrillVel[1] * 0.45,
            preDrillVel[2] * 0.9 * proj.knockbackMult
          );
          blk.body.applyImpulse(push, blk.body.position);

          this.damageBlock(blk, dmg, basePayloadId, hitPos);

          // Incendiary Shrapnel Perk
          if (this.profile.equippedPerks?.includes('fireproof_shrapnel')) {
            this.igniteArea(hitPos, 2.8);
          }

          // Drill-Ram / Anvil Pierce charges punch clean through the wall!
          if (proj.drillCharges > 0 && blk.destroyed) {
            proj.drillCharges -= 1;
            pBody.velocity.set(preDrillVel[0] * 0.84, preDrillVel[1] * 0.84, preDrillVel[2] * 0.84);
            if (proj.drillCharges === 0 && proj.payloadId === 'drill') {
              // Final drill charge detonates an internal breach charge shortly after!
              proj.drillFuse = Math.min(proj.drillFuse || 0.25, 0.22);
            }
          }
        }
      } else if (oUser.kind === 'entity') {
        const ent = this.entities.get(oUser.id);
        if (ent && !ent.defeated) {
          this.damageEntity(ent, relSpeed * 6.5 + 45, hitPos);
        }
      } else {
        this._emit('ground_impact', { pos: hitPos, speed: relSpeed });
      }
      return;
    }

    // 2. Falling / Tumbling Block crushing Garrison Defenders or other Blocks!
    if (ua.kind === 'entity' || ub.kind === 'entity') {
      const entBody = ua.kind === 'entity' ? bodyA : bodyB;
      const otherBody = ua.kind === 'entity' ? bodyB : bodyA;
      const ent = this.entities.get(entBody.userData.id);
      if (!ent || ent.defeated) return;

      if (relSpeed > 4.2) {
        const crushFactor = otherBody.mass > 0 ? Math.min(3.0, otherBody.mass / 4.0) : 1.15;
        const dmg = (relSpeed - 3.6) * 11.5 * crushFactor;
        this.damageEntity(ent, dmg, [entBody.position.x, entBody.position.y, entBody.position.z]);
      }
      return;
    }

    // 3. Heavy falling masonry or unhooked Hanging Braziers smashing lower blocks!
    if (ua.kind === 'block' && ub.kind === 'block') {
      const blkA = this.blocks.get(ua.id);
      const blkB = this.blocks.get(ub.id);
      if (blkA && blkB && !blkA.destroyed && !blkB.destroyed) {
        const pos = [
          (bodyA.position.x + bodyB.position.x) * 0.5,
          (bodyA.position.y + bodyB.position.y) * 0.5,
          (bodyA.position.z + bodyB.position.z) * 0.5
        ];
        if (relSpeed > 2.6 && (blkA.unhooked || blkB.unhooked)) {
          if (blkA.unhooked && blkA.materialId === 'hanging_brazier') this.damageBlock(blkA, 999, 'boulder', pos);
          if (blkB.unhooked && blkB.materialId === 'hanging_brazier') this.damageBlock(blkB, 999, 'boulder', pos);
          return;
        }
        if (relSpeed > 6.2) {
          const impactDmg = (relSpeed - 5.5) * 8.5 * this.bal.blockImpactMult;
          if (blkA.materialId === 'alchemist_barrel' || blkB.body.mass > blkA.body.mass * 1.3) {
            this.damageBlock(blkA, impactDmg, 'boulder', pos);
          }
          if (blkB.materialId === 'alchemist_barrel' || blkA.body.mass > blkB.body.mass * 1.3) {
            this.damageBlock(blkB, impactDmg, 'boulder', pos);
          }
        }
      }
    }
  }

  damageBlock(blk, rawDamage, payloadId = 'boulder', hitPos = null) {
    if (!blk || blk.destroyed) return;
    const mult = blk.mat.damageMultipliers?.[payloadId] ?? 1.0;
    const brittleMult = blk.frozen ? 2.2 : 1.0;
    const finalDmg = rawDamage * mult * brittleMult;
    blk.hp -= finalDmg;
    blk.body.wakeUp();
    this._wakeSupportTree(blk);

    const pos = hitPos || [blk.body.position.x, blk.body.position.y, blk.body.position.z];

    if (blk.hp > 0) {
      // Structure creak: a keystone or heavy block groans once when it drops below ~45% health (pure feedback)
      if (!blk._creaked && (blk.isKeystone || blk.body.mass > 5) && blk.hp / blk.maxHp < 0.45) {
        blk._creaked = true;
        this._emit('structure_creak', { blockId: blk.id, audioType: blk.mat.audioType, pos, intensity: Math.min(1, 0.35 + blk.body.mass / 24), isKeystone: blk.isKeystone });
      }
      if (finalDmg > 16) {
        this._emit('block_hit', {
          blockId: blk.id,
          audioType: blk.mat.audioType,
          materialId: blk.materialId,
          colorHex: blk.mat.colorHex,
          size: blk.size,
          dmg: finalDmg,
          pos,
          mass: blk.body.mass,
          hpRatio: blk.hp / blk.maxHp
        });
      }
      return;
    }

    // Block shattered!
    blk.destroyed = true;
    this.blocksDestroyed++;
    this._pendingBodyRemovals.add(blk.body);

    // Sever any attached constraints
    for (const c of this.activeConstraints) {
      if (!c.broken && (c.idA === blk.id || c.idB === blk.id)) {
        c.broken = true;
        this._pendingConstraintRemovals.add(c.constraint);
      }
    }

    let pts = Math.round(blk.mat.scoreValue * this._scoreScale);
    let gold = Math.round(blk.mat.goldValue * this._scoreScale);

    if (blk.isKeystone) {
      this.keystonesBroken++;
      const contractBonus = this.contract.keystoneOnlyBonus ? 350 : 0;
      const goldBonus = this.contract.keystoneOnlyBonus ? 40 : 0;
      pts += 250 + contractBonus;
      gold += 35 + goldBonus;
      this._emit('floating_popup', {
        text: `KEYSTONE BREAK! +${250 + contractBonus}`,
        pos,
        style: 'keystone'
      });

      // Impart realistic destabilizing gravity-tilt impulse to upper supported stories!
      for (const upId of blk.supportsAbove) {
        const up = this.blocks.get(upId);
        if (up && !up.destroyed) {
          up.body.wakeUp();
          const dx = up.body.position.x - pos[0];
          const dz = up.body.position.z - pos[2];
          // Tip toward the missing keystone support!
          const tip = this.bal.keystoneTipMult;
          up.body.applyImpulse(
            new CANNON.Vec3((-dx * 8.5 - 6.0) * tip, -4.5, -dz * 8.5 * tip),
            new CANNON.Vec3(pos[0], up.body.position.y + 0.4, pos[2])
          );
        }
      }
    }

    this._registerCollapseEvent(pos);

    this.score += pts;
    this.rawGold += gold;
    this.fury = Math.min(100, this.fury + (blk.isKeystone ? 12 : 4.5));

    this._emit('block_shattered', {
      blockId: blk.id,
      materialId: blk.materialId,
      audioType: blk.mat.audioType,
      colorHex: blk.mat.colorHex,
      debrisCount: blk.mat.debrisCount,
      size: blk.size,
      pos,
      mass: blk.body.mass,
      isKeystone: blk.isKeystone
    });

    // Special block chain effects
    if (blk.mat.explosive) {
      const bp = this.bal.barrel;
      const volMult = this.contract.barrelVolatility || 1.0;
      const blastMult = 1 + ((this.profile.upgrades?.blast || 0) * WORKSHOP_UPGRADES.blast.perLevelBonus);
      this.barrelsDetonated = (this.barrelsDetonated || 0) + 1;
      const prevScale = this._scoreScale;
      this._scoreScale = prevScale * bp.scoreMult;
      this.triggerExplosion(
        pos,
        bp.radius * volMult * blastMult,
        bp.force * volMult,
        bp.damage * volMult,
        'alchemist_barrel',
        {
          local: true,
          falloffExp: bp.falloffExp,
          maxDeltaV: bp.maxDeltaV,
          entityDamageMult: bp.entityDamageMult,
          damageKey: bp.damageKey
        }
      );
      this._scoreScale = prevScale;
      this.igniteArea(pos, bp.igniteRadius * volMult);
    } else if (blk.mat.ignitesOnBreak) {
      this.igniteArea(pos, blk.mat.fireRadius || 4.5);
    }
  }

  damageEntity(ent, dmg, hitPos = null) {
    if (!ent || ent.defeated) return;
    ent.hp -= dmg;
    ent.body.wakeUp();
    if (dmg >= 3) {
      // Presentation-only: a defender that is hit but not yet down still reacts (flinch, spark, clang)
      const ep = ent.body.position;
      this._emit('entity_hit', {
        entityId: ent.id,
        entityType: ent.type,
        pos: hitPos || [ep.x, ep.y + 0.5, ep.z],
        dmg,
        hpRatio: Math.max(0, ent.hp) / ent.maxHp
      });
    }
    if (ent.hp > 0) return;

    // Minimum-shots floor: this volley has already felled its share of the defenders, the rest dive behind cover.
    if (ent.typeDef.isObjective && !this._objectiveMayFall()) {
      ent.hp = 1;
      if (!this._bracedThisShot.has(ent.id)) {
        this._bracedThisShot.add(ent.id);
        const p = ent.body.position;
        this._emit('floating_popup', { text: 'BRACED BEHIND COVER!', pos: [p.x, p.y + 1.2, p.z], style: 'normal' });
      }
      return;
    }

    this._defeatEntity(ent, hitPos || [ent.body.position.x, ent.body.position.y, ent.body.position.z]);
  }

  /**
   * Minimum-shots floor, physical routes (drowning in the moat, toppled banner): the defender scrambles back to
   * cover instead of falling, so a collapse can not skip volleys. Unlimited: repeated rescues pin the unit.
   */
  _rescueEntity(ent, pos) {
    ent._rescues = (ent._rescues || 0) + 1;
    // a defender whose perch collapsed is put back at courtyard height; after 3 rescues in a row it is pinned in place
    // (static) until the floor lifts, so it can not keep falling into the moat
    const y = ent.initialPos[1] > 2.2 ? 0.9 : ent.initialPos[1];
    ent.body.position.set(ent.initialPos[0], y + 0.05, ent.initialPos[2]);
    ent.body.velocity.set(0, 0, 0);
    ent.body.angularVelocity.set(0, 0, 0);
    ent.body.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), ent.rotY || 0);
    ent.hp = Math.max(ent.hp, 1);
    if (ent._rescues >= 3 && !ent._pinned) {
      ent._pinned = true;
      ent._pinMass = ent.body.mass;
      ent.body.type = CANNON.Body.STATIC;
      ent.body.mass = 0;
      ent.body.updateMassProperties();
    }
    if (!this._bracedThisShot.has(ent.id)) {
      this._bracedThisShot.add(ent.id);
      this._emit('floating_popup', { text: 'BRACED BEHIND COVER!', pos: [ent.initialPos[0], y + 1.2, ent.initialPos[2]], style: 'normal' });
    }
  }

  _defeatEntity(ent, pos, reason = 'crushed') {
    if (ent.defeated) return;
    if (ent.typeDef.isObjective && !this._objectiveMayFall()) {
      this._rescueEntity(ent, pos);
      return;
    }
    ent.defeated = true;

    const pts = ent.typeDef.scoreValue;
    const gold = ent.typeDef.goldValue;
    this.score += pts;
    this.rawGold += gold;
    this.fury = Math.min(100, this.fury + 15);

    if (ent.typeDef.isTreasure) {
      this.chestsPlundered++;
      this._pendingBodyRemovals.add(ent.body);
    } else {
      // Launch armored guard / banner into a ragdoll tumble (up + away from the hit) before fading
      ent.body.velocity.y = Math.max(ent.body.velocity.y, 4.5);
      if (pos) {
        const kx = ent.body.position.x - pos[0];
        const kz = ent.body.position.z - pos[2];
        const kl = Math.hypot(kx, kz);
        if (kl > 0.05) {
          ent.body.velocity.x += (kx / kl) * 3.2;
          ent.body.velocity.z += (kz / kl) * 3.2;
        } else {
          ent.body.velocity.x += 2.4;
        }
      }
      ent.body.angularVelocity.set(
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 10,
        (Math.random() - 0.5) * 14
      );
    }

    this._emit('entity_defeated', {
      entityId: ent.id,
      entityType: ent.type,
      isBoss: Boolean(ent.typeDef.isBoss),
      isTreasure: Boolean(ent.typeDef.isTreasure),
      label: `${ent.typeDef.popupLabel} +${pts}`,
      gold,
      reason,
      pos
    });

    if (ent.typeDef.isBoss && !this.slowMoTriggeredThisShot) {
      this._triggerSlowMo(pos, 'boss_shatter');
    }

    if (ent.typeDef.explodesOnDefeat) {
      const al = this.bal.alchemist;
      this.triggerExplosion(pos, al.radius, al.force, al.damage, 'alchemist', {
        local: true,
        maxDeltaV: al.maxDeltaV,
        damageKey: this.bal.structure === 'legacy' ? 'thunder_keg' : 'barrel_blast'
      });
      this.igniteArea(pos, al.igniteRadius);
    }
  }

  triggerExplosion(center, radius = 7.5, force = 150, maxDamage = 220, source = 'explosion', opts = {}) {
    const [cx, cy, cz] = center;
    const falloffExp = opts.falloffExp ?? 1.15;
    const maxDeltaV = opts.maxDeltaV ?? this.bal.payloadMaxDeltaV;
    let entityDmgMult = opts.entityDamageMult ?? 0.85;
    if (!opts.local) {
      // player ordnance blasts (v2 scales them so one shell cannot erase a garrison)
      radius *= this.bal.aoeRadiusMult;
      entityDmgMult *= this.bal.entityAoeMult;
      maxDamage *= this.bal.aoeDamageMult;
    }
    const damageKey = opts.damageKey ?? 'thunder_keg';
    this.wakeNearby(center, radius * 1.45);

    for (const blk of this.blocks.values()) {
      if (blk.destroyed) continue;
      const dx = blk.body.position.x - cx;
      const dy = blk.body.position.y - cy;
      const dz = blk.body.position.z - cz;
      const dist = Math.hypot(dx, dy, dz);
      if (dist <= radius) {
        const falloff = Math.pow(1 - dist / radius, falloffExp);
        const inv = 1 / Math.max(0.35, dist);
        const imp = new CANNON.Vec3(
          dx * inv * force * falloff,
          (dy * inv + 0.45) * force * falloff,
          dz * inv * force * falloff
        );
        // Mass-aware cap: a blast may shove a block at most `maxDeltaV` m/s (a barrel nudges, it does not launch)
        const impMax = blk.body.mass * maxDeltaV;
        const impLen = imp.length();
        if (blk.body.mass > 0 && impLen > impMax) imp.scale(impMax / impLen, imp);
        blk.body.applyImpulse(imp, blk.body.position);
        this.damageBlock(blk, maxDamage * falloff, damageKey, [
          blk.body.position.x,
          blk.body.position.y,
          blk.body.position.z
        ]);
      }
    }

    for (const ent of this.entities.values()) {
      if (ent.defeated) continue;
      const dx = ent.body.position.x - cx;
      const dy = ent.body.position.y - cy;
      const dz = ent.body.position.z - cz;
      const dist = Math.hypot(dx, dy, dz);
      if (dist <= radius * 1.1) {
        const falloff = Math.max(0.15, 1 - dist / (radius * 1.1));
        const inv = 1 / Math.max(0.35, dist);
        const eImp = new CANNON.Vec3(dx * inv * 45 * falloff, 28 * falloff, dz * inv * 45 * falloff);
        const eMax = ent.body.mass * maxDeltaV;
        const eLen = eImp.length();
        if (ent.body.mass > 0 && eLen > eMax) eImp.scale(eMax / eLen, eImp);
        ent.body.applyImpulse(eImp, ent.body.position);
        this.damageEntity(ent, maxDamage * entityDmgMult * falloff, [
          ent.body.position.x,
          ent.body.position.y,
          ent.body.position.z
        ]);
      }
    }

    this._emit('explosion', { pos: [...center], radius, source });
  }

  freezeArea(center, radius = 8.8) {
    const [cx, cy, cz] = center;
    radius *= this.bal.aoeRadiusMult;
    this.wakeNearby(center, radius * 1.25);

    for (const blk of this.blocks.values()) {
      if (blk.destroyed) continue;
      const dx = blk.body.position.x - cx;
      const dy = blk.body.position.y - cy;
      const dz = blk.body.position.z - cz;
      const dist = Math.hypot(dx, dy, dz);
      if (dist <= radius) {
        blk.frozen = true;
        blk.burning = false;
        const falloff = Math.max(0.25, 1 - dist / radius);
        const inv = 1 / Math.max(0.4, dist);
        blk.body.applyImpulse(
          new CANNON.Vec3(dx * inv * 48 * falloff, 14 * falloff, dz * inv * 48 * falloff),
          blk.body.position
        );
        this.damageBlock(blk, 56 * falloff, 'cryo_sphere', [
          blk.body.position.x,
          blk.body.position.y,
          blk.body.position.z
        ]);
      }
    }

    for (const ent of this.entities.values()) {
      if (ent.defeated) continue;
      const dist = Math.hypot(
        ent.body.position.x - cx,
        ent.body.position.y - cy,
        ent.body.position.z - cz
      );
      if (dist <= radius) {
        this.damageEntity(ent, 48 * this.bal.entityAoeMult, [ent.body.position.x, ent.body.position.y, ent.body.position.z]);
      }
    }

    this._emit('frost_nova', { pos: [...center], radius });
    this._emit('floating_popup', { text: 'BLIZZARD FREEZE! (2.2x BRITTLE)', pos: [...center], style: 'domino' });
  }

  _triggerChainLightning(originPos) {
    const targets = [];
    const candidates = [];
    for (const blk of this.blocks.values()) {
      if (blk.destroyed) continue;
      const p = [blk.body.position.x, blk.body.position.y, blk.body.position.z];
      const d = Math.hypot(p[0] - originPos[0], p[1] - originPos[1], p[2] - originPos[2]);
      if (d > 0.5 && d <= 10.5) {
        const metalPref = blk.materialId === 'iron_vault' || blk.materialId === 'hanging_brazier' ? -3.0 : 0;
        candidates.push({ kind: 'block', ref: blk, pos: p, score: d + metalPref });
      }
    }
    for (const ent of this.entities.values()) {
      if (ent.defeated) continue;
      const p = [ent.body.position.x, ent.body.position.y, ent.body.position.z];
      const d = Math.hypot(p[0] - originPos[0], p[1] - originPos[1], p[2] - originPos[2]);
      if (d <= 11.0) {
        candidates.push({ kind: 'entity', ref: ent, pos: p, score: d - 2.0 });
      }
    }
    candidates.sort((a, b) => a.score - b.score);
    for (const c of candidates.slice(0, 3)) {
      targets.push(c.pos);
      if (c.kind === 'block') {
        const dmg = c.ref.materialId === 'iron_vault' ? 145 : 95;
        this.damageBlock(c.ref, dmg, 'drill', c.pos);
      } else {
        this.damageEntity(c.ref, 70, c.pos);
      }
      this.lightningArcs.push({ from: [...originPos], to: [...c.pos], ttl: 0.42 });
    }
    if (targets.length > 0) {
      this._emit('chain_lightning', { origin: [...originPos], targets });
      this._emit('floating_popup', { text: 'CHAIN LIGHTNING!', pos: [...originPos], style: 'domino' });
    }
  }

  _spawnHellfireSlagMeteors(originPos) {
    for (let i = 0; i < 3; i++) {
      const ang = (i * Math.PI * 2) / 3 + Math.random() * 0.5;
      const mBody = new CANNON.Body({
        mass: 6.5,
        material: this.cannonMaterials.projectile
      });
      mBody.addShape(new CANNON.Sphere(0.42));
      mBody.position.set(originPos[0], originPos[1] + 0.9, originPos[2]);
      mBody.velocity.set(Math.cos(ang) * 7.2, 11.5 + Math.random() * 3.5, Math.sin(ang) * 7.2);
      const subId = `slag_${Date.now()}_${i}`;
      mBody.userData = { kind: 'projectile', id: subId };
      this.world.addBody(mBody);
      this.projectiles.push({
        id: subId,
        payloadId: 'fireball_sub',
        def: PAYLOAD_TYPES.fireball,
        engine: SIEGE_ENGINES.hellfire_mortar,
        body: mBody,
        isPrimary: false,
        abilityUsed: true,
        hasImpacted: false,
        impactTime: null,
        age: 0,
        maxLifetime: 4.5,
        fuseTimer: null,
        drillCharges: 0,
        elementalTrait: 'none',
        trailHistory: [[originPos[0], originPos[1] + 0.9, originPos[2]]],
        stoneDamageBonus: 1.25,
        knockbackMult: 1.15,
        destroyed: false
      });
    }
  }

  /**
   * Triggers a Commander War-Power Call-In spending Royal Fury!
   */
  triggerWarPower(powerId, ignoreFuryCost = false) {
    const def = COMMANDER_WAR_POWERS[powerId];
    if (!def) return { ok: false, reason: 'Unknown War-Power' };
    if (!ignoreFuryCost && this.fury < def.furyCost) {
      return { ok: false, reason: 'Insufficient Royal Fury' };
    }
    if (!ignoreFuryCost) {
      this.fury = Math.max(0, this.fury - def.furyCost);
    }

    if (powerId === 'flaming_arrows') {
      // Rain 12 blazing longbow arrows across the enemy stronghold!
      for (let i = 0; i < 12; i++) {
        const targetX = 11.5 + (i % 4) * 3.2 + (Math.random() - 0.5) * 1.6;
        const targetZ = ((Math.floor(i / 4) - 1) * 4.2) + (Math.random() - 0.5) * 2.0;
        const startX = targetX - 18.0;
        const startY = 17.5 + (i % 3) * 2.2;
        const aBody = new CANNON.Body({
          mass: 2.8,
          material: this.cannonMaterials.projectile
        });
        aBody.addShape(new CANNON.Sphere(0.26));
        aBody.position.set(startX, startY, targetZ);
        aBody.velocity.set(22.5, -15.5, (Math.random() - 0.5) * 1.5);
        const aid = `arrow_${Date.now()}_${i}`;
        aBody.userData = { kind: 'projectile', id: aid };
        this.world.addBody(aBody);
        this.projectiles.push({
          id: aid,
          payloadId: 'fire_arrow',
          def: PAYLOAD_TYPES.fireball,
          engine: SIEGE_ENGINES.trebuchet,
          body: aBody,
          isPrimary: false,
          abilityUsed: true,
          hasImpacted: false,
          impactTime: null,
          age: 0,
          maxLifetime: 3.5,
          fuseTimer: null,
          drillCharges: 0,
          elementalTrait: 'none',
          trailHistory: [[startX, startY, targetZ]],
          stoneDamageBonus: 1.0,
          knockbackMult: 0.7,
          destroyed: false
        });
      }
      this._emit('war_power', { powerId, pos: [16.5, 8, 0], label: 'FLAMING ARROW VOLLEY!' });
      return { ok: true, powerId };
    }

    if (powerId === 'seismic_quake') {
      this.wakeNearby([18, 2, 0], 28);
      for (const blk of this.blocks.values()) {
        if (blk.destroyed) continue;
        blk.body.wakeUp();
        const isFoundation = blk.body.position.y < 3.4;
        blk.body.applyImpulse(
          new CANNON.Vec3(
            (Math.random() - 0.5) * 44,
            isFoundation ? 26 : 14,
            (Math.random() - 0.5) * 44
          ),
          blk.body.position
        );
        if (isFoundation) {
          this.damageBlock(blk, 62, 'boulder', [
            blk.body.position.x,
            blk.body.position.y,
            blk.body.position.z
          ]);
        }
      }
      this._emit('war_power', { powerId, pos: [17.5, 1.5, 0], label: 'SEISMIC FOUNDATION TREMOR!' });
      return { ok: true, powerId };
    }

    if (powerId === 'meteor_barrage') {
      const aliveTargets = Array.from(this.entities.values()).filter((e) => !e.defeated);
      for (let i = 0; i < 4; i++) {
        const tgt = aliveTargets[i % Math.max(1, aliveTargets.length)];
        const tx = tgt ? tgt.body.position.x : 14 + i * 2.5;
        const tz = tgt ? tgt.body.position.z : (i - 1.5) * 3.2;
        const sx = tx - 9.0;
        const sy = 25.0 + i * 3.2;
        const mBody = new CANNON.Body({
          mass: 16.0,
          material: this.cannonMaterials.projectile
        });
        mBody.addShape(new CANNON.Sphere(0.68));
        mBody.position.set(sx, sy, tz);
        mBody.velocity.set(14.5, -32.0, 0);
        const mid = `meteor_${Date.now()}_${i}`;
        mBody.userData = { kind: 'projectile', id: mid };
        this.world.addBody(mBody);
        this.projectiles.push({
          id: mid,
          payloadId: 'fireball_meteor',
          def: PAYLOAD_TYPES.fireball,
          engine: SIEGE_ENGINES.hellfire_mortar,
          body: mBody,
          isPrimary: false,
          abilityUsed: true,
          hasImpacted: false,
          impactTime: null,
          age: 0,
          maxLifetime: 4.5,
          fuseTimer: null,
          drillCharges: 0,
          elementalTrait: 'none',
          trailHistory: [[sx, sy, tz]],
          stoneDamageBonus: 1.4,
          knockbackMult: 1.35,
          destroyed: false
        });
      }
      this._emit('war_power', { powerId, pos: [17.5, 10, 0], label: 'CATACLYSM FIREBALL BARRAGE!' });
      return { ok: true, powerId };
    }

    return { ok: false, reason: 'Unhandled power' };
  }

  igniteArea(center, radius = 4.5) {
    const [cx, cy, cz] = center;
    this.fireZones.push({ pos: [...center], radius, ttl: 4.5 });
    for (const blk of this.blocks.values()) {
      if (blk.destroyed || !blk.mat.flammable) continue;
      const dist = Math.hypot(
        blk.body.position.x - cx,
        blk.body.position.y - cy,
        blk.body.position.z - cz
      );
      if (dist <= radius) {
        if (!blk.burning) {
          blk.burnedOut = false;
          blk.burnTime = 0;
        }
        blk.burning = true;
        blk.body.wakeUp();
      }
    }
    for (const ent of this.entities.values()) {
      if (ent.defeated) continue;
      const dist = Math.hypot(
        ent.body.position.x - cx,
        ent.body.position.y - cy,
        ent.body.position.z - cz
      );
      if (dist <= radius * 0.9) {
        this.damageEntity(ent, 32, [ent.body.position.x, ent.body.position.y, ent.body.position.z]);
      }
    }
  }

  _registerCollapseEvent(pos) {
    this.dominoStreak++;
    this.dominoWindowTimer = 2.2;
    if (this.dominoStreak > this.maxDominoStreak) {
      this.maxDominoStreak = this.dominoStreak;
    }

    if (this.dominoStreak === 4 || this.dominoStreak === 8 || this.dominoStreak === 14) {
      const bonus = this.dominoStreak * 75;
      this.score += bonus;
      this.rawGold += Math.round(this.dominoStreak * 10);
      this._emit('floating_popup', {
        text: `${this.dominoStreak}x DOMINO COLLAPSE! +${bonus}`,
        pos,
        style: 'domino'
      });
    }
    if (this.dominoStreak >= 5 && !this.slowMoTriggeredThisShot) {
      this._triggerSlowMo(pos, 'tower_collapse');
    }
  }

  _triggerSlowMo(pos, reason) {
    this.slowMoTriggeredThisShot = true;
    this.slowMoTimer = 1.05;
    this.timeScale = 0.3;
    this._emit('slow_mo_collapse', { pos: [...pos], reason });
  }

  /**
   * Advances the 3D rigid-body & structural simulation by realDt seconds.
   */
  step(realDt = 1 / 60) {
    const clampedRealDt = Math.min(0.05, Math.max(0.001, realDt));

    if (this.slowMoTimer > 0) {
      this.slowMoTimer -= clampedRealDt;
    } else if (this.timeScale < 0.995) {
      // Smooth ramp back from 0.3x slow-motion to 1.0x!
      this.timeScale += (1.0 - this.timeScale) * Math.min(1, clampedRealDt * 7.5);
      if (this.timeScale > 0.995) this.timeScale = 1.0;
    }

    const dt = clampedRealDt * this.timeScale;
    this.time += dt;

    if (this.dominoWindowTimer > 0) {
      this.dominoWindowTimer -= dt;
      if (this.dominoWindowTimer <= 0) {
        this.dominoStreak = 0;
      }
    }

    // Track airborne projectile trails & tick fuses (wind is applied in world preStep at 120Hz!)
    for (const proj of this.projectiles) {
      if (proj.destroyed) continue;
      proj.age += dt;

      if (!proj.hasImpacted) {
        if (proj.trailHistory) {
          proj.trailHistory.push([
            proj.body.position.x,
            proj.body.position.y,
            proj.body.position.z
          ]);
          if (proj.trailHistory.length > 22) proj.trailHistory.shift();
        }
        if (proj.isPrimary && this.currentShotTrail.length < 160) {
          const last = this.currentShotTrail[this.currentShotTrail.length - 1];
          const dx = proj.body.position.x - last[0];
          const dy = proj.body.position.y - last[1];
          const dz = proj.body.position.z - last[2];
          if (dx * dx + dy * dy + dz * dz >= 0.75) {
            this.currentShotTrail.push([
              proj.body.position.x,
              proj.body.position.y,
              proj.body.position.z
            ]);
          }
        }
      }

      if (proj.fuseTimer !== null) {
        proj.fuseTimer -= dt;
        if (proj.fuseTimer <= 0) {
          const pos = [proj.body.position.x, proj.body.position.y, proj.body.position.z];
          const blastMult = 1 + ((this.profile.upgrades?.blast || 0) * WORKSHOP_UPGRADES.blast.perLevelBonus);
          this.triggerExplosion(pos, proj.def.blastRadius * blastMult, proj.def.blastForce, proj.def.baseDamage, 'thunder_keg');
          this._destroyProjectile(proj);
          continue;
        }
      }

      if (proj.drillFuse !== undefined && proj.drillFuse !== null) {
        proj.drillFuse -= dt;
        if (proj.drillFuse <= 0) {
          const pos = [proj.body.position.x, proj.body.position.y, proj.body.position.z];
          this.triggerExplosion(pos, 5.6, 120, 175, 'drill_breach');
          this._destroyProjectile(proj);
          continue;
        }
      }

      if (proj.payloadId === 'thunder_keg' && proj.body.position.y < MOAT_FALL_Y) {
        const pos = [proj.body.position.x, -1.1, proj.body.position.z];
        this._emit('moat_splash', { pos, size: 1.5 });
        this.triggerExplosion(pos, proj.def.blastRadius * 0.65, proj.def.blastForce * 0.65, proj.def.baseDamage * 0.7, 'thunder_keg');
        this._destroyProjectile(proj);
        continue;
      }

      if (proj.age >= proj.maxLifetime || proj.body.position.y < -4.2) {
        this._destroyProjectile(proj);
      }
    }

    this.world.step(PHYSICS_SUBSTEP_DT, dt, 8);

    // Check Rope-Bridge & Hanging-Brazier Constraint Stretch / Impulse Snapping!
    const wPivotA = new CANNON.Vec3();
    const wPivotB = new CANNON.Vec3();
    for (const c of this.activeConstraints) {
      if (c.broken) continue;
      const blkA = this.blocks.get(c.idA);
      const blkB = this.blocks.get(c.idB);
      if (!blkA || !blkB || blkA.destroyed || blkB.destroyed) {
        c.broken = true;
        this._pendingConstraintRemovals.add(c.constraint);
        continue;
      }
      if (
        blkA.body.sleepState !== CANNON.Body.SLEEPING ||
        blkB.body.sleepState !== CANNON.Body.SLEEPING
      ) {
        blkA.body.pointToWorldFrame(c.pivotA, wPivotA);
        blkB.body.pointToWorldFrame(c.pivotB, wPivotB);
        if (wPivotA.distanceTo(wPivotB) > 0.44) {
          c.broken = true;
          this._pendingConstraintRemovals.add(c.constraint);
          blkA.body.wakeUp();
          blkB.body.wakeUp();
          if (blkA.materialId === 'hanging_brazier') blkA.unhooked = true;
          if (blkB.materialId === 'hanging_brazier') blkB.unhooked = true;
          this._emit('constraint_snapped', {
            pos: [wPivotA.x, wPivotA.y, wPivotA.z]
          });
        }
      }
    }

    if (this._pendingContacts.length > 0) {
      const contacts = this._pendingContacts;
      this._pendingContacts = [];
      for (const c of contacts) {
        this._handleBeginContact(c);
      }
    }
    this._flushPendingRemovals();

    // Tick spreading 3D fire, tower topple detection, and moat drops
    const upVec = new CANNON.Vec3(0, 1, 0);
    const worldUp = new CANNON.Vec3();

    for (const blk of this.blocks.values()) {
      if (blk.destroyed) continue;

      // Moat fall check
      if (blk.body.position.y < MOAT_FALL_Y) {
        const splashPos = [blk.body.position.x, -1.2, blk.body.position.z];
        this._emit('moat_splash', { pos: splashPos, size: blk.size[0] });
        this.damageBlock(blk, 9999, 'boulder', splashPos);
        continue;
      }

      // Topple / displacement detection (counts toward domino collapses when a tall pillar tilts > 42° or drops > 1.35m)
      if (!blk.toppled && blk.body.sleepState !== CANNON.Body.SLEEPING) {
        blk.body.quaternion.vmult(upVec, worldUp);
        const dropDist = blk.initialPos[1] - blk.body.position.y;
        if (worldUp.y < 0.72 || dropDist > 1.35) {
          blk.toppled = true;
          this.score += Math.round(blk.mat.scoreValue * 0.45);
          this._registerCollapseEvent([
            blk.body.position.x,
            blk.body.position.y,
            blk.body.position.z
          ]);
        }
      }

      // Burning timber / ice melt & 3D fire spread!
      if (blk.burning) {
        blk.burnSpreadTimer -= dt;
        const fire = this.bal.fire;
        blk.burnTime = (blk.burnTime || 0) + dt;
        if (blk.burnTime > fire.duration) {
          blk.burning = false; // the flames die down (v2); the block keeps whatever damage it took
          blk.burnedOut = true; // spreading fire cannot re-light it (a fresh incendiary shot can)
          blk.burnTime = 0;
          continue;
        }
        if (blk.burnSpreadTimer <= 0) {
          blk.burnSpreadTimer = fire.spreadInterval;
          // Spread to adjacent flammable blocks within the fire spread radius
          for (const other of this.blocks.values()) {
            if (other.destroyed || other.burning || other.burnedOut || !other.mat.flammable) continue;
            const d = Math.hypot(
              other.body.position.x - blk.body.position.x,
              other.body.position.y - blk.body.position.y,
              other.body.position.z - blk.body.position.z
            );
            if (d <= fire.spreadRadius) {
              other.burning = true;
              other.burnTime = 0;
              other.body.wakeUp();
            }
          }
        }
        this.damageBlock(blk, blk.mat.burnRate * fire.rateMult * dt, fire.dmgKey, [
          blk.body.position.x,
          blk.body.position.y,
          blk.body.position.z
        ]);
      }
    }

    // Tick Garrison Entities (moat splash, banner topple, high-speed fall impact)
    for (const ent of this.entities.values()) {
      if (ent.defeated) continue;

      if (ent._pinned && this.objectiveAllowance() === Infinity) {
        ent._pinned = false;
        ent.body.type = CANNON.Body.DYNAMIC;
        ent.body.mass = ent._pinMass || 1;
        ent.body.updateMassProperties();
        ent.body.wakeUp();
      }

      if (ent.body.position.y < MOAT_FALL_Y) {
        const splashPos = [ent.body.position.x, -1.2, ent.body.position.z];
        this._emit('moat_splash', { pos: splashPos, size: 1.2 });
        this._defeatEntity(ent, splashPos, 'moat');
        continue;
      }

      // Banners count as felled once knocked past their topple angle or dropped >= 1.6m!
      if (ent.type === 'banner') {
        ent.body.quaternion.vmult(upVec, worldUp);
        const dropDist = ent.initialPos[1] - ent.body.position.y;
        if (worldUp.y < Math.cos(ent.typeDef.toppleAngleRad) || dropDist > 1.65) {
          this._defeatEntity(
            ent,
            [ent.body.position.x, ent.body.position.y, ent.body.position.z],
            'toppled'
          );
          continue;
        }
      }

      // Defenders knocked completely off their tower or tumbled on their side from high elevation
      if (ent.initialPos[1] - ent.body.position.y > 2.6 && Math.hypot(ent.body.velocity.x, ent.body.velocity.y, ent.body.velocity.z) > 5.0) {
        this.damageEntity(ent, 30 * dt * 15, [ent.body.position.x, ent.body.position.y, ent.body.position.z]);
      }
    }

    // Tick active visual grapple tethers (tracking live falling anchor ball!) & fire zones
    for (let i = this.grappleTethers.length - 1; i >= 0; i--) {
      const t = this.grappleTethers[i];
      t.ttl -= clampedRealDt;
      if (t.ttl <= 0) {
        this.grappleTethers.splice(i, 1);
        continue;
      }
      if (t.projId) {
        const p = this.projectiles.find((pr) => pr.id === t.projId && !pr.destroyed);
        if (p) {
          t.origin = [p.body.position.x, p.body.position.y, p.body.position.z];
        }
      }
    }
    for (let i = this.fireZones.length - 1; i >= 0; i--) {
      this.fireZones[i].ttl -= dt;
      if (this.fireZones[i].ttl <= 0) this.fireZones.splice(i, 1);
    }
    for (let i = this.lightningArcs.length - 1; i >= 0; i--) {
      this.lightningArcs[i].ttl -= clampedRealDt;
      if (this.lightningArcs[i].ttl <= 0) this.lightningArcs.splice(i, 1);
    }

    this._flushPendingRemovals();
  }

  /**
   * Exports authoritative post-volley state diff for 1v1 Online Duel sync!
   */
  exportSyncState() {
    const destroyedBlocks = [];
    const blockHp = {};
    for (const [id, blk] of this.blocks.entries()) {
      if (blk.destroyed) destroyedBlocks.push(id);
      else if (blk.hp < blk.maxHp) blockHp[id] = Number(blk.hp.toFixed(1));
    }
    const defeatedEntities = [];
    for (const [id, ent] of this.entities.entries()) {
      if (ent.defeated) defeatedEntities.push(id);
    }
    return {
      score: this.score,
      destroyedBlocks,
      blockHp,
      defeatedEntities
    };
  }

  applySyncState(sync) {
    if (!sync) return;
    this.score = Math.max(this.score, sync.score || 0);
    for (const id of sync.destroyedBlocks || []) {
      const blk = this.blocks.get(id);
      if (blk && !blk.destroyed) {
        blk.destroyed = true;
        this.blocksDestroyed++;
        this._pendingBodyRemovals.add(blk.body);
      }
    }
    if (sync.blockHp) {
      for (const [id, hp] of Object.entries(sync.blockHp)) {
        const blk = this.blocks.get(id);
        if (blk && !blk.destroyed) blk.hp = hp;
      }
    }
    for (const id of sync.defeatedEntities || []) {
      const ent = this.entities.get(id);
      if (ent && !ent.defeated) {
        ent.defeated = true;
        if (ent.typeDef.isTreasure) this._pendingBodyRemovals.add(ent.body);
      }
    }
    this._flushPendingRemovals();
  }

  /** Objectives that may be defeated so far, given volleys fired (Infinity = no floor on this level). */
  objectiveAllowance() {
    const min = this.levelDef.minShots;
    if (!min || this.shotsFired >= min) return Infinity;
    const { total } = this.getRemainingObjectives();
    return Math.ceil((total * Math.max(1, this.shotsFired)) / min);
  }

  _objectiveMayFall() {
    const allowance = this.objectiveAllowance();
    if (allowance === Infinity) return true;
    const { remaining, total } = this.getRemainingObjectives();
    return total - remaining < allowance;
  }

  getRemainingObjectives() {
    let remaining = 0;
    let total = 0;
    for (const ent of this.entities.values()) {
      if (ent.typeDef.isObjective) {
        total++;
        if (!ent.defeated) remaining++;
      }
    }
    return { remaining, total };
  }

  isTurnSettled() {
    // Active un-detonated projectiles still moving?
    for (const p of this.projectiles) {
      if (!p.destroyed) {
        const sp = p.body.velocity.length();
        if (!p.hasImpacted || sp > 0.85 || p.fuseTimer !== null) {
          return false;
        }
      }
    }
    // Any burning blocks actively collapsing?
    for (const blk of this.blocks.values()) {
      if (!blk.destroyed && (blk.burning || blk.body.velocity.length() > 0.75)) {
        return false;
      }
    }
    return true;
  }

  getDestructionPercent() {
    if (this.blocksTotal === 0) return 100;
    let damagedCredit = 0;
    for (const blk of this.blocks.values()) {
      if (blk.destroyed || blk.toppled) {
        damagedCredit += 1;
      } else {
        damagedCredit += (1 - blk.hp / blk.maxHp) * 0.6;
      }
    }
    return Math.min(100, Math.round((damagedCredit / this.blocksTotal) * 100));
  }
}
