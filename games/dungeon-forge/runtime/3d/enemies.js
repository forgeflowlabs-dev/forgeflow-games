/**
 * Dungeon Forge — runtime/3d/enemies.js
 * Visual layer for sim enemies: skinned GLB clones with animation mixers
 * (idle/walk/attack/death per Quaternius clip names), procedural hover for
 * rigless models (android, drone), HP pips, hurt flash and death fade.
 */
import * as THREE from "three";

const V = new URL(import.meta.url).search;
const D = await import("../sim/dungeon.js" + V);
const { Assets, creatureClips, makeCreature, findArmBones, relaxArms, makeBlobShadow } = await import("./assets.js" + V);

const FLOOR_H = 4.4;
const _eSwing = new THREE.Vector3(); // scratch: enemy right-vector for gait arm-swing
const _eIce = new THREE.Color(0x8fd0ff);
let _tellDisc = null, _tellRing = null;   // shared geometry for the wind-up danger zone

// Threat colour by (enemyLevel − playerLevel) — the Diablo-style con system:
// green = way below you, white = neutral/safe, yellow = a bit above, orange =
// clearly above, red = will probably kill you. Returns {hex, deadly}.
function threatOf(delta) {
  if (delta <= -3) return { hex: 0x4fd44f, deadly: false }; // green
  if (delta <= 0)  return { hex: 0xdfe4ee, deadly: false }; // white
  if (delta <= 2)  return { hex: 0xf2d43a, deadly: false }; // yellow
  if (delta <= 4)  return { hex: 0xff8a1e, deadly: false }; // orange
  return { hex: 0xff2e2e, deadly: true };                    // red — deadly
}

export class EnemyPool {
  constructor(game, root, dungeon) {
    this.g = game;
    this.root = root;
    this.d = dungeon;
    this.views = new Map(); // enemy id → view
  }

  async init(run) {
    this.tpls = await this.g.assets.enemies(this.d.theme);
    for (const e of run.enemies) this._make(e);
  }

  _make(e) {
    const tpl = this.tpls[e.etype] || Object.values(this.tpls)[0];
    if (!tpl) return;
    const grp = new THREE.Group();
    const K = e.K || {};
    const H = { spider: 1.15, drone: 0.95, slime: 1.2, turret: 1.6, imp: 1.35, myconid: 1.45, cyclops: 2.3, blob: 1.5, warbot: 2.1, xeno: 2.3,
                cultist: 1.85, ogre: 2.3, cyborg: 1.9, sentinel: 2.2,
                bat: 0.85, skull: 1.0, wisp: 0.9, frog: 1.1, cactoro: 1.5, gargoyle: 1.7, ninja: 1.8, cthulhu: 2.0, brute: 1.95, yeti: 2.15, giant: 2.6,
                xenosmall: 1.0, floater: 1.1, striker: 2.0, warframe: 2.1, xenobig: 2.25 };
    const h = K.boss ? 2.7 : (H[e.etype] || 1.75);
    const made = makeCreature(this.g.assets, tpl, h, THREE);
    const obj = made.obj;
    this.g.lightActor(obj, 0.7);
    grp.add(obj);

    let mixer = made.mixer, actions = {};
    if (mixer && tpl.animations && tpl.animations.length) {
      const clips = creatureClips(tpl.animations);
      for (const k of Object.keys(clips)) if (clips[k]) actions[k] = mixer.clipAction(clips[k]);
    }
    // rigless: procedural bob/hover
    const hover = K.fly || e.etype === "android" || e.etype === "drone";
    if (hover) obj.position.y += 0.9;

    // key badge (carries a bound key)
    if (e.key) {
      const badge = this._emojiSprite("🗝️", 1.0);
      badge.position.y = h + 0.7;
      grp.add(badge);
      grp.userData.badge = badge;
    }
    // hp bar
    const bar = makeBar();
    bar.grp.position.y = h + 0.35;
    grp.add(bar.grp);
    // threat-con ring at the feet — colour reflects this foe's level vs yours
    const threat = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.74, 28),
      new THREE.MeshBasicMaterial({ color: 0xdfe4ee, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }));
    threat.rotation.x = -Math.PI / 2; threat.position.y = 0.05; threat.renderOrder = 2;
    grp.add(threat);
    // soft contact shadow (sized to the creature; flyers get a fainter, wider one)
    grp.add(makeBlobShadow(Math.max(0.45, Math.min(1.5, h * 0.33)), hover ? 0.3 : 0.5));

    this.root.add(grp);
    const view = { e, grp, obj, mixer, actions, cur: null, oneshotT: 0, hover, bar, threat, dead: false, fade: 1,
      // combat feel (1.16.0): all visual-only, the sim position is never touched
      h, base: obj.scale.x, ox: 0, oz: 0, kvx: 0, kvz: 0, flash: 0, tellGlow: 0, heat: 0, leanHit: 0, leanWind: 0, leanStrike: 0,
      windT: 0, windMax: 0, lx: e.x, lz: e.z, mats: null };
    // Meshy enemies ship walk/run but no idle clip → relax arms to the sides while standing
    if (tpl.meshy) { view.armBones = findArmBones(obj); view.relaxW = 0; }
    if (actions.idle) this._play(view, "idle");
    this.views.set(e.id, view);
    grp.position.set(e.x, e.f * FLOOR_H, e.z);
    return view;
  }

  _emojiSprite(ch, s) {
    const c = document.createElement("canvas"); c.width = c.height = 96;
    const g = c.getContext("2d"); g.font = "72px serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(ch, 48, 54);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    spr.scale.set(s, s, 1);
    return spr;
  }

  _play(v, name, oneshot) {
    const act = v.actions[name] || v.actions.idle;
    if (!act) return;
    if (oneshot) {
      act.reset(); act.setLoop(THREE.LoopOnce); act.clampWhenFinished = true; act.timeScale = 1; act.play();
      if (v.cur && v.cur !== act) v.cur.crossFadeTo(act, 0.08, false);
      v.oneshotT = (act.getClip().duration || 0.6) * 0.9;
      v.osAct = act;
      return;
    }
    if (v.cur === act) return;
    act.reset(); act.setLoop(THREE.LoopRepeat); act.play();
    if (v.cur) v.cur.crossFadeTo(act, 0.16, false);
    v.cur = act;
  }

  /** Clone this view's materials ONCE (so a hit flash never bleeds into the shared
   *  template or its siblings) and remember their resting colours. Lazy: an enemy
   *  that is never hit or telegraphing never pays for it. */
  _prepMats(v) {
    if (v.mats) return v.mats;
    const list = [];
    v.obj.traverse((m) => {
      if (!m.isMesh || !m.material) return;
      const cl = (mat) => {
        const c = mat.clone();
        if (c.emissive) { c.userData.e0 = c.emissive.clone(); c.userData.i0 = c.emissiveIntensity != null ? c.emissiveIntensity : 1; list.push(c); }
        if (c.color) c.userData.c0 = c.color.clone();
        return c;
      };
      m.material = Array.isArray(m.material) ? m.material.map(cl) : cl(m.material);
      if (!Array.isArray(m.material) && !m.material.emissive) list.push(m.material);
    });
    v.mats = list.filter((m) => m.emissive);
    v.tintMats = []; v.obj.traverse((m) => { if (m.isMesh && m.material) for (const mm of Array.isArray(m.material) ? m.material : [m.material]) if (mm.userData.c0) v.tintMats.push(mm); });
    return v.mats;
  }

  /** Per-frame emissive = resting glow + hit flash + attack tell + death heat. */
  _applyGlow(v) {
    const f = v.flash, t = v.tellGlow, h = v.heat;
    const on = f > 0.01 || t > 0.01 || h > 0.01;
    if (!on && !v.glowOn) return;
    const mats = this._prepMats(v);
    if (!on) { for (const m of mats) { m.emissive.copy(m.userData.e0); m.emissiveIntensity = m.userData.i0; } v.glowOn = false; return; }
    v.glowOn = true;
    const r = Math.min(1, f * 1.0 + t * 1.0 + h * 1.0), g = Math.min(1, f * 0.30 + t * 0.42 + h * 0.34), b = Math.min(1, f * 0.22 + t * 0.06 + h * 0.06);
    for (const m of mats) {
      const e0 = m.userData.e0, i0 = m.userData.i0;
      m.emissive.setRGB(e0.r * i0 + r * 0.9, e0.g * i0 + g * 0.9, e0.b * i0 + b * 0.9);
      m.emissiveIntensity = 1;
    }
  }

  /** Hit reaction: red-white flash, recoil lean, knockback shove, flinch clip (not on a
   *  boss mid-swing: bosses have super-armour so a tell is never silently cancelled). */
  onHit(ev) {
    const v = this.views.get(ev.id);
    if (!v || v.dead) return;
    const heavy = !!(v.e.K && v.e.K.boss);
    const mid = v.windT > 0 || v.oneshotT > 0.12 && v.osAct === v.actions.attack;
    if (!(heavy && mid)) this._play(v, "hit", true);
    v.flash = 1;
    v.leanHit = heavy ? 0.45 : 1;
    // the shove is applied by Combat.react (it knows who hit); a DoT tick gives none
  }

  /** Visual knockback: impulse velocity away from (fx,fz). Never moves the sim. */
  knock(id, fx, fz, power) {
    const v = this.views.get(id);
    if (!v || v.dead) return;
    let dx = v.e.x - fx, dz = v.e.z - fz; const l = Math.hypot(dx, dz) || 1;
    const k = power * ((v.e.K && v.e.K.boss) ? 0.35 : v.h > 2 ? 0.6 : 1);
    v.kvx += dx / l * k; v.kvz += dz / l * k;
  }

  /** Enemy wind-up begins (sim "ewind"): play the strike clip fitted so its contact
   *  frame lands with the sim's hit, glow orange, and draw the danger zone. */
  onWind(ev) {
    const v = this.views.get(ev.id);
    if (!v || v.dead) return;
    v.windT = v.windMax = ev.dur;
    v.boss = !!ev.boss;
    const act = v.actions.attack;
    if (act) {
      const dur = act.getClip().duration || 0.8;
      act.reset(); act.setLoop(THREE.LoopOnce); act.clampWhenFinished = true;
      act.timeScale = Math.max(0.6, dur / (ev.dur * 2.0));
      act.play();
      if (v.cur && v.cur !== act) v.cur.crossFadeTo(act, 0.08, false);
      v.oneshotT = (dur / act.timeScale) * 0.92; v.osAct = act; v.windClip = true;
    } else v.windClip = false;
    // danger zone on the floor (shared geometry; built on the first wind-up only)
    if (!v.tellDisc) {
      _tellDisc = _tellDisc || new THREE.CircleGeometry(1, 36).rotateX(-Math.PI / 2);
      _tellRing = _tellRing || new THREE.RingGeometry(0.94, 1, 36).rotateX(-Math.PI / 2);
      const mk = (geo, op) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xff3a1c, transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })); m.renderOrder = 3; m.position.y = 0.07; m.visible = false; v.grp.add(m); return m; };
      v.tellDisc = mk(_tellDisc, 0.3); v.tellRing = mk(_tellRing, 0.8);
    }
    const R = Math.min(4.6, ((v.e.K && v.e.K.atkR) || 1.6) * 1.3);
    v.tellR = R; v.tellDisc.visible = v.tellRing.visible = true;
    v.tellRing.scale.set(R, 1, R); v.tellDisc.scale.set(0.01, 1, 0.01);
    this.g.audio.sfx(ev.boss ? "ewind_boss" : "ewind");
  }

  /** The sim landed (or whiffed) the blow: snap the lean forward + a short lunge. */
  onAttack(ev) {
    const v = this.views.get(ev.id);
    if (!v || v.dead) return;
    if (!(v.windClip && v.oneshotT > 0)) this._play(v, "attack", true);   // no wind-up clip was started → play it now (old behaviour)
    v.windT = 0; v.windClip = false;
    v.leanStrike = 1; v.tellGlow = 0; v.flash = Math.max(v.flash, 0.25);
    const yaw = v.e.yaw; const k = v.boss ? 2.6 : 3.4;
    v.kvx += Math.sin(yaw) * k; v.kvz += Math.cos(yaw) * k;    // forward lunge
    if (v.tellDisc) v.tellDisc.visible = v.tellRing.visible = false;
  }
  onWhiff(ev) {
    const v = this.views.get(ev.id);
    if (!v) return;
    v.windT = 0; v.windClip = false; v.tellGlow = 0;
    if (v.tellDisc) v.tellDisc.visible = v.tellRing.visible = false;
  }

  /** Show a status aura on an enemy (burn/frost/poison/stun). */
  setStatus(id, kind, dur) {
    const v = this.views.get(id);
    if (!v) return;
    v.status = v.status || {};
    v.status[kind] = performance.now() / 1000 + (dur || 2);
    if (kind === "frost") v.frosted = true;      // tint applied/released in update() on the cloned materials
  }

  onDeath(ev) {
    const v = this.views.get(ev.id);
    if (!v || v.dead) return;
    v.dead = true; v.dt = 0; v.windT = 0;
    v.bar.grp.visible = false;
    if (v.threat) v.threat.visible = false;
    if (v.tellDisc) v.tellDisc.visible = v.tellRing.visible = false;
    if (v.grp.userData.badge) v.grp.userData.badge.visible = false;
    v.flash = 1; v.tellGlow = 0;
    this._prepMats(v);
    if (v.actions.death) { this._play(v, "death", true); v.deathDur = (v.actions.death.getClip().duration || 1) / Math.max(0.01, v.actions.death.timeScale || 1); }
    else v.deathDur = 0;
    const e = v.e, boss = !!(e.K && e.K.boss);
    if (this.g.combat) this.g.combat.deathBurst(e.x, e.f * FLOOR_H + 0.1, e.z, v.h, boss);
  }

  update(dt, run, me) {
    const t = performance.now() / 1000;
    for (const e of run.enemies) {
      const v = this.views.get(e.id);
      if (!v) continue;
      // distant enemies: skip skinning/anim cost (they still move via sim)
      // freeze the skeleton only for GENUINELY distant enemies (80u / 20 cells).
      // The old 45u cut froze enemies the player can still clearly see, making them
      // GLIDE (e.g. the ogre across a big room) — owner report.
      const far = me && !v.dead && ((e.x - me.x) ** 2 + (e.z - me.z) ** 2) > 6400;
      if (v.mixer && !far) v.mixer.update(dt);
      if (v.dead) {
        if (v.gone) continue;
        v.dt += dt;
        // lie there for a beat (death clip, or a procedural topple), then burn away:
        // the body heats to ember-orange, shrinks into the floor and sheds rising embers
        const T0 = v.deathDur ? Math.min(1.4, v.deathDur * 0.85) : 0.5;
        if (!v.deathDur) { const k = Math.min(1, v.dt / 0.32); v.obj.rotation.x = -(k * k) * 1.35; v.flash = Math.max(0, v.flash - dt * 4); }
        else v.flash = Math.max(0, v.flash - dt * 4);
        if (v.dt > T0) {
          const u = Math.min(1, (v.dt - T0) / 0.75);
          v.heat = Math.min(1, u * 2.2) * (1 - Math.max(0, u - 0.8) * 5);
          v.obj.scale.setScalar(v.base * (1 - u * u * 0.85));
          v.grp.position.y = e.f * FLOOR_H + (v.surfY || 0) - u * u * 0.5;
          const fx = this.g.fx, n = (fx.cnt(60) * dt) + (v._emAcc || 0); let m = Math.floor(n); v._emAcc = n - m;
          while (m-- > 0) fx.spawnXYZ(e.x + (Math.random() - .5) * 0.9, e.f * FLOOR_H + (v.surfY || 0) + Math.random() * v.h * 0.8 * (1 - u * 0.6), e.z + (Math.random() - .5) * 0.9,
            (Math.random() - .5) * 0.6, 1.2 + Math.random() * 1.6, (Math.random() - .5) * 0.6, 0.6 + Math.random() * 0.5, 1.8 + Math.random() * 1.6, Math.random() < 0.6 ? 0xff7a22 : 0xffd069, -0.6);
          if (u >= 1) { v.grp.visible = false; v.gone = true; v.heat = 0; }
        }
        v.grp.position.x = e.x + v.ox; v.grp.position.z = e.z + v.oz;
        this._applyGlow(v);
        continue;
      }
      const ct = D.cellType(this.d, e.f, Math.floor(e.x / 4), Math.floor(e.z / 4));
      // liquids submerge enemies to chest depth too (matches the player swim)
      const inLiquid = ct === D.CT.WATER || ct === D.CT.LAVA;
      const surfY = D.surfaceHeightAt(this.d, e.f, e.x, e.z) + (inLiquid ? -0.7 : 0);
      v.surfY = v.surfY == null ? surfY : v.surfY + (surfY - v.surfY) * Math.min(1, dt * 10);
      const swimBob = inLiquid && v.surfY < -0.3 ? Math.sin(t * 4.6 + e.x * 2) * 0.06 : 0;
      // visual knockback / lunge: velocity integrates into an offset that springs back to the sim position
      if (v.kvx || v.kvz || v.ox || v.oz) {
        v.ox += v.kvx * dt; v.oz += v.kvz * dt;
        const kd = Math.exp(-dt * 13), od = Math.exp(-dt * 7);
        v.kvx *= kd; v.kvz *= kd; v.ox *= od; v.oz *= od;
        if (Math.abs(v.kvx) + Math.abs(v.kvz) + Math.abs(v.ox) + Math.abs(v.oz) < 0.002) v.kvx = v.kvz = v.ox = v.oz = 0;
      }
      v.spd = Math.hypot(e.x - v.lx, e.z - v.lz) / Math.max(dt, 1e-3); v.lx = e.x; v.lz = e.z;
      v.grp.position.set(e.x + v.ox, e.f * FLOOR_H + v.surfY + swimBob, e.z + v.oz);
      v.grp.rotation.y = e.yaw;   // creature rigs face +Z = yaw dir (the stray +PI made enemies walk BACKWARDS)
      v.grp.visible = me ? e.f === me.f : true;   // only the current floor renders (owner)
      // threat-con ring colour by this foe's level vs the local player's level
      if (v.threat) {
        const th = threatOf((e.level || 1) - (me ? (me.level || 1) : 1));
        v.threat.material.color.setHex(th.hex);
        v.threat.material.opacity = th.deadly ? 0.42 + 0.3 * (0.5 + 0.5 * Math.sin(t * 5)) : 0.5; // deadly pulses
        v.threat.visible = v.grp.visible;
      }
      // wind-up: glow ramps, danger zone fills, body rocks back (anticipation)
      if (v.windT > 0) {
        v.windT -= dt;
        const k = 1 - Math.max(0, v.windT) / (v.windMax || 0.3);
        v.tellGlow = 0.25 + 0.75 * k;
        v.leanWind = k;
        if (v.tellDisc && v.tellDisc.visible) { const q = Math.max(0.01, k * v.tellR); v.tellDisc.scale.set(q, 1, q); v.tellRing.material.opacity = 0.55 + 0.4 * Math.sin(t * 24); }
        if (v.windT <= 0) { v.windT = 0; v.leanWind = 0; }
      } else if (v.tellGlow > 0) v.tellGlow = Math.max(0, v.tellGlow - dt * 6);
      if (v.flash > 0) v.flash = Math.max(0, v.flash - dt * 7);
      if (v.leanHit > 0.002) v.leanHit *= Math.exp(-dt * 9);
      if (v.leanStrike > 0.002) v.leanStrike *= Math.exp(-dt * 10);
      if (!v.dead && !v.obj.userData.noLean) v.obj.rotation.x = -(v.leanHit * 0.3 + v.leanWind * 0.2) + v.leanStrike * 0.28;
      // frost: tint the (cloned) materials while the status lasts, restore after
      if (v.frosted) {
        const live = v.status && v.status.frost && v.status.frost > t;
        this._prepMats(v);
        if (live !== !!v.iced) { v.iced = !!live; for (const m of v.tintMats) { if (live) m.color.copy(m.userData.c0).lerp(_eIce, 0.55); else m.color.copy(m.userData.c0); } if (!live) v.frosted = false; }
      }
      this._applyGlow(v);
      if (far) { v.bar.grp.visible = false; continue; }
      if (v.hover) v.obj.position.y = 0.9 + Math.sin(t * 3 + e.x) * 0.18;
      if (e.etype === "slime" && !v.mixer) v.obj.scale.y = 1 + Math.sin(t * 6) * 0.06;
      // anim state
      if (v.oneshotT > 0) {
        v.oneshotT -= dt;
        if (v.oneshotT <= 0 && v.cur) { const _ph = v.cur.time; v.cur.reset().play(); v.cur.time = _ph; if (v.osAct) v.osAct.crossFadeTo(v.cur, 0.14, false); }
      } else if (v.actions.walk || v.actions.run) {
        const moving = e.state === "chase" || e.moving;
        const running = moving && e.state === "chase" && v.actions.run;
        this._play(v, moving ? (running ? "run" : "walk") : "idle");
        // gait speed follows real ground speed (frost-slowed foes visibly wade, hasted ones scurry)
        if (moving && v.cur) { const ratio = v.spd / Math.max(0.5, (e.K && e.K.speed) || 2.5); v.cur.timeScale = 0.55 + 0.45 * Math.min(1.4, ratio); }
        else if (v.cur) v.cur.timeScale = 1;
        e.moving = false;
        // Meshy enemies were auto-rigged in an A-pose (arms flung out in every
        // clip). Pull the arms to the sides EVERY frame — idle and while moving —
        // with a procedural gait swing so walking still reads. Fades during
        // attack/hit one-shots so those clips play unmodified.
        if (v.armBones && v.oneshotT <= 0) {
          v.relaxW += (1 - v.relaxW) * Math.min(1, dt * 10);
          if (v.relaxW > 0.02) {
            v.obj.updateMatrixWorld(true);
            relaxArms(v.armBones, v.relaxW);
            if (moving) {
              v.gait = (v.gait || 0) + dt * (running ? 12 : 8);
              const sw = Math.sin(v.gait) * (running ? 0.55 : 0.4) * v.relaxW;
              _eSwing.set(1, 0, 0).applyQuaternion(v.grp.quaternion);
              v.armBones.rArm.rotateOnWorldAxis(_eSwing, sw);  v.armBones.rArm.updateMatrixWorld(true);
              v.armBones.lArm.rotateOnWorldAxis(_eSwing, -sw); v.armBones.lArm.updateMatrixWorld(true);
            }
          }
        }
      } else if (!v.hover) {
        // No walk/run clip at all → it would GLIDE. Give a procedural step: a body
        // bob + slight side-to-side waddle while moving so locomotion reads even
        // without a baked walk clip. Idle plays if present. (Hover enemies excluded
        // — line above owns their float.)
        const moving = e.state === "chase" || e.moving; e.moving = false;
        if (v.actions.idle && v.cur !== v.actions.idle && v.oneshotT <= 0) this._play(v, "idle");
        if (moving) {
          v.gait = (v.gait || 0) + dt * 9;
          v.obj.position.y = Math.abs(Math.sin(v.gait)) * 0.13;   // step bob
          v.obj.rotation.z = Math.sin(v.gait * 0.5) * 0.05;       // waddle
        } else if (v.obj) { v.obj.position.y *= 0.82; v.obj.rotation.z *= 0.82; }
      }
      // status auras: fire embers / poison bubbles / frost drips / stun stars
      if (v.status) {
        const now = t;
        for (const kind of ["burn", "poison", "frost", "stun"]) {
          if (v.status[kind] && v.status[kind] < now) {
            delete v.status[kind];
            continue;
          }
          if (!v.status[kind]) continue;
          const gp = v.grp.position, fx = this.g.fx, rnd = Math.random;
          if (kind === "burn" && rnd() < 0.4) fx.spawnXYZ(gp.x + (rnd() - .5) * .7, gp.y + 1.0 + rnd() * .8, gp.z + (rnd() - .5) * .7, (rnd() - .5) * .3, 1.4 + rnd(), (rnd() - .5) * .3, 0.45, 1.8, rnd() < .6 ? 0xff6a1f : 0xffc23a, -0.5);
          if (kind === "poison" && rnd() < 0.3) fx.spawnXYZ(gp.x + (rnd() - .5) * .7, gp.y + 1.0 + rnd() * .9, gp.z + (rnd() - .5) * .7, (rnd() - .5) * .2, .6 + rnd() * .5, (rnd() - .5) * .2, 0.7, 1.6, 0x8fe04a, 0);
          if (kind === "frost" && rnd() < 0.2) fx.spawnXYZ(gp.x + (rnd() - .5) * .6, gp.y + 1.0 + rnd() * .8, gp.z + (rnd() - .5) * .6, 0, -0.6, 0, 0.6, 1.4, 0xbfeeff);
          if (kind === "stun" && rnd() < 0.25) { const a = t * 6 + rnd(); fx.spawnXYZ(gp.x + Math.cos(a) * 0.5, gp.y + v.h + 0.15, gp.z + Math.sin(a) * 0.5, 0, 0.2, 0, 0.35, 1.5, 0xffe27a, 0); }
        }
      }
      // hp bar faces camera + fills
      const frac = Math.max(0, e.hp / (e.K.hp * (0.85 + 0.15 * (this.d.difficulty || 1))));
      v.bar.set(frac);
      v.bar.grp.visible = frac < 1 && v.grp.visible;
      v.bar.grp.quaternion.copy(this.g.camera.quaternion);
    }
  }
}

function makeBar() {
  const grp = new THREE.Group();
  const back = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.14), new THREE.MeshBasicMaterial({ color: 0x111118, transparent: true, opacity: 0.8, depthTest: false }));
  const fill = new THREE.Mesh(new THREE.PlaneGeometry(1.26, 0.1), new THREE.MeshBasicMaterial({ color: 0xff4455, depthTest: false }));
  fill.position.z = 0.001;
  grp.add(back, fill);
  return {
    grp,
    set(frac) {
      fill.scale.x = Math.max(0.001, frac);
      fill.position.x = -(1 - Math.max(0.001, frac)) * 1.26 / 2;
    },
  };
}
