// Colosseum — THE SHOWCASE: the player's own gladiator between bouts.
//
// Outside a bout (title, ludus hub, armoury ARMS / SMITH / TRAINING, the bout
// list, settings, credits, the result card) the player's man stands on the
// sand. Under the new cast (the default; ?cast=old keeps the old showcase in
// boot.js untouched) he is built here from exactly what a bout would field:
// view/cast.js buildShowcaseActor -> the same body (his matched armatura,
// else the murmillo), the same clip class, the same kit and helmet rule as
// spawnCastActor, driven by the same CastActor in its relaxed idle.
//
// What this module owns:
//   * WHO stands there: rebuilt whenever the inventory's loadout changes
//     (polled, so every path — armoury, smith, new career, test hooks — is
//     covered), or while an item is previewed. A rebuild picks up the idle
//     where the man he replaces left it (CastActor.standEasy), so a new helmet
//     appears on a still body, not a popped one.
//   * WHERE the camera looks, on every screen outside a bout:
//       arena  (title, bout list, settings, credits, result card): the wide
//              slow orbit of boot.js's camRig — he is small in the arena, the
//              mood shot;
//       hero   (ludus hub, armoury): he faces the camera three-quarter on,
//              lit by the sun key (camera on the sun side), framed head to
//              feet in the widest strip of the screen that no panel covers
//              (measured from the DOM, so a re-laid-out menu still frames
//              him); SMITH closes in on the upper body, weapon and shield;
//              TRAINING frames wider and runs a cut and a block as it opens.
//     Changes of shot glide (1.1 s); drag in the free strip turns him.
//
// API for the interface lane (window.__FFG3D__.showcase; all optional — the
// showcase reads the armoury's open state and tab by itself):
//   focus(tab)        "hub" | "arms" | "smith" | "training" | null (null = automatic)
//   preview(item)     show an item on him without buying it: an id ("parmula",
//                     "galea", "hasta") or { kind: "weapon"|"shield"|"armour", id };
//                     null (or preview() with no argument) = back to what he owns
//   hover(item)       preview() with a short debounce, for mouseenter/mouseleave
//   drill(kind)       "cut" | "block": play one drill now (TRAINING does it itself on open)
//   rotate(rad)       turn him (the drag does this)
//   setFreeRect(r)    { left, right } in px of the viewport: declare the free strip
//                     instead of measuring it; null = measure again
//   state()           diagnostics
//
// Nothing here runs during a bout: boot.js hides the man at startMatch and
// shows him again at endMatch, exactly as it did for the old showcase.

import * as THREE from "three";
import { castIsNew, buildShowcaseActor, castClassFor } from "./cast.js";
import { WEAPONS, SHIELDS, ARMOUR, ARMATURAE } from "../data/weapons.js";
import { SLOT_ARMOUR } from "../sim/inventory.js";
import { clamp, lerp, smoothstep } from "../core/util.js";

/** Where he stands: inside the centre circle every preset keeps in direct sun. */
export const SHOWCASE_HOME = { x: -6, z: 2.5 };

/** Shots. fov in degrees; the subject box runs from y0 (m above the sand) to
 *  his measured top + `top`; `r` scales his measured half-width; `turn` is the
 *  three-quarter turn away from the lens (rad); ndcY = where the box sits
 *  vertically on screen (-1 bottom .. 1 top). */
// (turn < 0: he turns his right side — the sword arm — toward the lens; the
// relaxed idles carry the left forearm across the chest, so a scutum turned
// toward the lens hides the whole man: photographed, 2026-12-01)
const SHOTS = {
  // the title: the mood shot — he stands in the lower half of the free strip
  // beside the menu, the arena wide behind him, the lens drifting slowly
  title: { fov: 40, y0: -0.05, top: 0.05, r: 1.3, turn: -0.25, pitch: 0.16, ndcY: [-0.9, 0.05], drift: 0.3 },
  hub: { fov: 30, y0: -0.05, top: 0.05, r: 1.3, turn: -0.25, pitch: 0.07, ndcY: [-0.84, 0.66] },
  arms: { fov: 30, y0: -0.05, top: 0.05, r: 1.0, turn: -0.25, pitch: 0.07, ndcY: [-0.80, 0.66] },
  smith: { fov: 26, y0: 0.55, top: 0.04, r: 1.0, turn: -0.1, pitch: 0.12, ndcY: [-0.78, 0.62] },
  training: { fov: 32, y0: -0.05, top: 0.15, r: 1.35, turn: -0.25, pitch: 0.06, ndcY: [-0.80, 0.66] },
};
const GLIDE = 1.1;            // s, one shot to the next
/** His held stance between bouts (CastActor.idleClip): null = his class's relaxed idle,
 *  played as a bout's ceremony plays it, except where the table below holds
 *  that idle to a window. ss_idle_relaxed (sword, sword-and-shield, spear,
 *  axe classes) looks round over its shoulder from 1.5 to 2.7 s — the back of
 *  his head to the camera for a third of every cycle in the armoury (photographed
 *  2026-12-01): only its first 1.3 s, the weight and the breath, are played,
 *  to and fro. gs_idle_relaxed holds its line all through: as authored. */
const IDLE = null;
const IDLE_WINDOWS = { ss_idle_relaxed: { from: 0.1, to: 1.3, rate: 0.5 } };
/** Per weapon class: a stance other than the class's own idle. The netman's
 *  gs_idle_relaxed (a great-sword take) tucks the trident away behind his
 *  shoulder; the sword-and-shield window holds it out to his side, the net in
 *  the other fist (three stances photographed side by side, 2026-12-01). */
const STANCE_BY_CLASS = { trident_net: { name: "ss_idle_relaxed", ...IDLE_WINDOWS.ss_idle_relaxed } };
const BAND_MARGIN = 0.08;     // of the free strip, each side

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _m = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);

/** Same rule as Inventory.matchedArmatura, for a loadout that is only previewed. */
function matchArmatura(lw) {
  for (const id in ARMATURAE) {
    const a = ARMATURAE[id];
    if (a.weapon !== lw.weapon || a.shield !== lw.shield) continue;
    if ([...a.armour].sort().join(",") === [...lw.armour].sort().join(",")) return a;
  }
  return null;
}

function normItem(item) {
  if (!item) return null;
  if (typeof item === "object" && item.id) {
    const kind = item.kind || (WEAPONS[item.id] ? "weapon" : SHIELDS[item.id] ? "shield" : ARMOUR[item.id] ? "armour" : null);
    return kind ? { kind, id: item.id } : null;
  }
  const id = String(item);
  if (WEAPONS[id]) return { kind: "weapon", id };
  if (SHIELDS[id]) return { kind: "shield", id };
  if (ARMOUR[id]) return { kind: "armour", id };
  return null;
}

export class Showcase {
  /**
   * @param {object} o
   *   scene, camera, sky, inventory, actors (boot's { player, beast }: the
   *   showcase writes actors.player), canvas (renderer.domElement),
   *   isBusy()      a bout owns the sand
   *   getScreen()   menu.screen
   *   getArmoury()  the Armoury ({ open, tab })
   *   fallback()    called once if the cast cannot build him (boot shows the old man)
   */
  constructor(o) {
    Object.assign(this, o);
    this.enabled = castIsNew();
    this.actor = null;
    this.key = null;
    this._token = 0;
    this._building = false;
    this._failed = false;
    this._override = null;
    this._hoverT = null;
    this._focus = null;
    this._userYaw = 0;
    this._poll = 0;
    this._band = null;            // { x0, x1 } fractions of the viewport width
    this._bandFixed = null;
    this._bandT = 0;
    this._shotKey = null;
    this._from = null;            // camera pose at the start of a glide
    this._glide = 1;
    this._lastTab = null;
    this._drills = [];
    this.baseFov = this.camera.fov;
    this._top = 1.9; this._r = 0.45;
    this.hero = false;
    this.mode = "arena";
    this._rigPos = new THREE.Vector3(); this._rigQ = new THREE.Quaternion();
    this._pos = new THREE.Vector3(); this._q = new THREE.Quaternion();
    if (this.enabled) this._wireDrag();
  }

  // -- who stands there -------------------------------------------------------

  /** His spec from the inventory (+ the previewed item): the shape a bout's Fighter has. */
  spec() {
    const inv = this.inventory;
    const lw = inv.loadout();
    let weapon = lw.weapon, shield = lw.shield, armour = [...lw.armour];
    const o = this._override;
    if (o) {
      if (o.kind === "weapon") weapon = o.id;
      else if (o.kind === "shield") shield = o.id;
      else if (o.kind === "armour") {
        const slot = Object.keys(SLOT_ARMOUR).find((s) => SLOT_ARMOUR[s].includes(o.id));
        const same = slot ? SLOT_ARMOUR[slot] : [o.id];
        armour = armour.filter((a) => !same.includes(a));
        armour.push(o.id);
      }
    }
    const arm = o ? matchArmatura({ weapon, shield, armour }) : inv.matchedArmatura();
    return { armaturaId: arm ? arm.id : "murmillo", weaponId: weapon, shieldId: shield, armour };
  }

  /** Rebuild if what he should wear differs from what he wears. */
  refresh() {
    if (!this.enabled || this._failed) return;
    const s = this.spec();
    const key = `${s.armaturaId}|${s.weaponId}|${s.shieldId}|${[...s.armour].sort().join(",")}`;
    if (key === this.key) return;
    this.key = key;
    this._build(s);
  }

  /** Test hook: another held stance ({ name, from, to, rate } of a manifest clip; null = the default). */
  setIdle(cfg) { this.idle = cfg || IDLE; this.key = null; this.refresh(); return this.idle; }

  async _build(spec) {
    const token = ++this._token;
    this._building = true;
    const idle = this.idle || IDLE || STANCE_BY_CLASS[castClassFor(spec)] || null;
    const actor = await buildShowcaseActor(spec, { name: "player", clips: idle && idle.name ? [idle.name] : [] });
    if (actor) {
      const base = actor.set.slot.idle;
      const pick = idle && idle.name ? idle : (IDLE_WINDOWS[base] ? { name: base, ...IDLE_WINDOWS[base] } : null);
      const prev = this.actor && this.actor.idleClip;
      if (pick) actor.idleClip = { ...pick, t: prev && prev.name === pick.name ? prev.t : 0 };
      // the shield at his side, not across his chest (CastActor._shieldAtSide)
      actor.shieldRest = true;
      // the blade low at his right side, not up by his face; his eyes on the lens
      // (CastActor._bladeAtSide / _lookAtLens)
      actor.bladeRest = true;
      actor.lookAt = this.camera.position;
      // (born in that pose: a rebuild for a new helmet must not swing the arms)
      actor._srW = actor.kit.shield ? 1 : 0;
      actor._brW = actor.kit.weapon && !actor.kit.weapon.long ? 1 : 0;
      actor._lkW = 1;
    }
    if (token !== this._token) { if (actor) actor.dispose(); return; }
    this._building = false;
    if (!actor) {
      if (!this.actor && !this._failed) { this._failed = true; if (this.fallback) this.fallback(); }
      return;
    }
    const old = this.actor;
    actor.pos.set(SHOWCASE_HOME.x, 0, SHOWCASE_HOME.z);
    const f = old ? old.facing : this._facing();
    actor.facing = f; actor.visualFacing = f;
    actor.update(0, 0);                       // root to the sand, before the first draw
    actor.standEasy(old ? old.idleTime() : 0);
    actor.root.visible = old ? old.root.visible : !(this.isBusy && this.isBusy());
    this.scene.add(actor.root);
    this.actor = actor;
    this.actors.player = actor;
    this._measure(actor);
    if (old) old.dispose();
  }

  /** His standing top (head or weapon tip) and half-width, measured once per build. */
  _measure(a) {
    a.root.updateMatrixWorld(true);
    const P = a.root.position;
    let top = 0, r = 0.3;
    const see = (o, pad = 0) => {
      if (!o) return;
      o.getWorldPosition(_v);
      top = Math.max(top, _v.y - P.y);
      r = Math.max(r, Math.hypot(_v.x - P.x, _v.z - P.z) + pad);
    };
    const ht = a.bones.get("mixamorigHeadTop_End");
    see(ht || a.bones.get("mixamorigHead"), 0.1);
    if (!ht) top += 0.13;                     // (head joint -> crown)
    top = Math.max(top, (a.height || 1.8) - 0.02);
    for (const n of ["mixamorigLeftHand", "mixamorigRightHand", "mixamorigLeftForeArm", "mixamorigRightForeArm"]) see(a.bones.get(n), 0.06);
    const k = a.kit || {};
    if (k.helmet) { k.helmet.holder.updateWorldMatrix(true, true); const b = new THREE.Box3().setFromObject(k.helmet.holder); if (isFinite(b.max.y)) top = Math.max(top, b.max.y - P.y); }
    if (k.shield) see(k.shield.holder, 0.36);
    // the blade may reach past him: it is framed up to a hand above his head
    // and a little to the side, never at the cost of the man (a trident or a
    // spear would otherwise shrink him to a figure in the distance)
    const head = top, rBody = r;
    if (k.weapon) { see(k.weapon.holder, 0.05); see(k.weapon.tip, 0.03); }
    if (k.offhand) { see(k.offhand.holder, 0.05); see(k.offhand.tip, 0.03); }
    top = Math.min(top, head + 0.3);
    r = Math.min(r, rBody + 0.25);
    this._top = clamp(top, 1.4, 2.6);
    this._r = clamp(r, 0.35, 0.9);
  }

  // -- the API ----------------------------------------------------------------

  focus(tab) { this._focus = tab || null; return this._focus; }
  preview(item) {
    clearTimeout(this._hoverT);
    this._override = normItem(item);
    this.refresh();
    return this._override;
  }
  hover(item) {
    clearTimeout(this._hoverT);
    this._hoverT = setTimeout(() => this.preview(item), item ? 120 : 250);
    return true;
  }
  drill(kind = "cut") { return this.actor ? this.actor.drill(kind) : 0; }
  /** Test hook: hold the lens at pos looking at target ([x,y,z]); null = back to the shots. */
  debugCamera(pos, target, fov = 40) { this._debugCam = pos && target ? { pos, target, fov } : null; this._shotKey = null; return !!this._debugCam; }
  rotate(rad) { this._userYaw += rad; return this._userYaw; }
  setFreeRect(r) {
    this._bandFixed = r && r.right > r.left ? { x0: r.left / innerWidth, x1: r.right / innerWidth } : null;
    this._bandT = 0;
    return this._bandFixed;
  }
  state() {
    const a = this.actor;
    return {
      enabled: this.enabled, mode: this.mode, shot: this._shot(), band: this._band && { x0: +this._band.x0.toFixed(3), x1: +this._band.x1.toFixed(3), yb: +(this._band.yb ?? 1).toFixed(3) },
      key: this.key, building: this._building, failed: this._failed, preview: this._override,
      slug: a ? a.slug : null, cls: a ? a.cls : null, clip: a ? a.currentName : null, visible: a ? a.root.visible : null,
      top: +this._top.toFixed(2), r: +this._r.toFixed(2), userYaw: +this._userYaw.toFixed(2),
      kit: a && a.kit ? Object.fromEntries(Object.entries(a.kit).filter(([, v]) => v).map(([k, v]) => [k, v.piece || v.name || v.id || true])) : null,
      fov: +this.camera.fov.toFixed(1),
    };
  }

  // -- per frame --------------------------------------------------------------

  /** Which screen: "hub" | "arms" | "smith" | "training" | null (arena). */
  _shot() {
    if (this.isBusy && this.isBusy()) return null;
    const am = this.getArmoury && this.getArmoury();
    const open = !!(am && am.open);
    if (this._focus && (open || this._focus === "hub")) return this._focus;
    if (open) return ["arms", "smith", "training"].includes(am.tab) ? am.tab : "arms";
    const scr = this.getScreen && this.getScreen();
    return scr === "hub" ? "hub" : scr === "title" ? "title" : null;
  }

  /** The direction (sin, cos convention) from him to the lens: on the sun side. */
  _camAz() {
    const d = this.sky && this.sky.sunDir;
    const S = d ? Math.atan2(d.x, d.z) : -2.3;
    return S + 0.45;
  }
  _facing(turn = SHOTS.hub.turn) { return this._camAz() - turn + this._userYaw; }
  /** The title lens's slow drift (rad). He turns with it (0.03 rad/s, far
   *  under a step): a lens drifting round to his shield side hid a scutum man
   *  completely behind his board (photographed, 2026-12-01). */
  _drift(S) { return S && S.drift ? Math.sin((this._clock || 0) * 0.11) * S.drift : 0; }

  /** Animation step (boot's stepSim, outside bouts). */
  update(dt) {
    if (!this.enabled) return;
    if ((this._poll -= dt) <= 0) {
      this._poll = 0.25;
      // a preview ends with the armoury: he walks out in what he owns
      const am = this.getArmoury && this.getArmoury();
      if (this._override && !(am && am.open)) { clearTimeout(this._hoverT); this._override = null; }
      this.refresh();
    }
    const a = this.actor;
    if (!a) return;
    const shot = this._shot();
    const S = shot ? SHOTS[shot] : SHOTS.hub;
    a.facing = this._facing(S.turn) + this._drift(shot ? S : null);
    // TRAINING: a cut, then a block, as the tab opens
    if (shot !== this._lastTab) {
      this._drills.length = 0;
      if (shot === "training") this._drills.push({ t: 0.7, kind: "cut" }, { t: 3.0, kind: "block" });
      if (this._lastTab !== null || shot !== null) this._userYaw = 0;
      this._lastTab = shot;
    }
    for (let i = this._drills.length - 1; i >= 0; i--) {
      const d = this._drills[i];
      if ((d.t -= dt) <= 0) { a.drill(d.kind); this._drills.splice(i, 1); }
    }
    a.update(dt, 0);
  }

  /**
   * The camera, outside bouts. Returns true when it wrote the camera; false
   * leaves boot's camRig in charge (the wide orbit, once a glide is over).
   */
  updateCamera(dt, camRig) {
    if (!this.enabled) return false;
    if (this._debugCam) {
      // test hook (debugCamera): a fixed lens for close looks at the sand
      const d = this._debugCam, cam = this.camera;
      cam.position.fromArray(d.pos); cam.lookAt(new THREE.Vector3().fromArray(d.target));
      if (cam.fov !== d.fov) { cam.fov = d.fov; cam.updateProjectionMatrix(); }
      return true;
    }
    const shot = this.actor ? this._shot() : null;
    this.mode = shot ? "hero" : "arena";
    this.hero = !!shot;
    if (shot && ((this._bandT -= dt) <= 0)) { this._bandT = 0.25; this._bandRaw = this._bandFixed || this._measureBand(); }
    // the free strip eases to a new measurement (a panel sliding in, a resize):
    // the lens follows it, it never restarts a glide
    if (this._bandRaw) {
      if (!this._band || !shot || this._shotKey === "arena") this._band = { ...this._bandRaw };
      else {
        const k = 1 - Math.exp(-6 * dt);
        this._band.x0 += (this._bandRaw.x0 - this._band.x0) * k; this._band.x1 += (this._bandRaw.x1 - this._band.x1) * k;
        this._band.yb = (this._band.yb ?? 1) + ((this._bandRaw.yb ?? 1) - (this._band.yb ?? 1)) * k;
      }
    }
    // the title tiger is the mood shot's: off the sand while the lens is on the man
    const tiger = this.actors && this.actors.beast;
    if (tiger && !(this.isBusy && this.isBusy())) tiger.root.visible = !shot || shot === "title";
    this._clock = (this._clock || 0) + dt;
    const key = shot || "arena";
    const cam = this.camera;
    if (key !== this._shotKey) {
      // a glide starts from wherever the lens is now (a bout's last frame included)
      const first = this._shotKey === null;
      this._shotKey = key;
      this._from = { pos: cam.position.clone(), q: cam.quaternion.clone(), fov: cam.fov };
      this._glide = first ? 1 : 0;
      if (shot) { this._yb = null; this._bandRaw = this._bandFixed || this._measureBand(); this._band = this._bandRaw && { ...this._bandRaw }; this._bandT = 0.25; }
    }
    // where the lens wants to be
    let fov;
    if (shot) {
      fov = this._hero(SHOTS[shot], this._pos, this._q);
    } else {
      if (this._glide >= 1) {
        if (cam.fov !== this.baseFov) { cam.fov = this.baseFov; cam.updateProjectionMatrix(); }
        return false;
      }
      if (camRig.auto) camRig.theta += dt * 0.055;
      const ce = Math.cos(camRig.phi);
      this._pos.set(camRig.target.x + Math.cos(camRig.theta) * camRig.dist * ce,
        camRig.target.y + Math.sin(camRig.phi) * camRig.dist,
        camRig.target.z + Math.sin(camRig.theta) * camRig.dist * ce);
      _m.lookAt(this._pos, camRig.target, UP);
      this._q.setFromRotationMatrix(_m);
      fov = this.baseFov;
    }
    this._glide = Math.min(1, this._glide + dt / GLIDE);
    if (this._glide < 1 && this._from) {
      const e = smoothstep(this._glide);
      cam.position.lerpVectors(this._from.pos, this._pos, e);
      cam.quaternion.slerpQuaternions(this._from.q, this._q, e);
      fov = lerp(this._from.fov, fov, e);
    } else {
      cam.position.copy(this._pos);
      cam.quaternion.copy(this._q);
    }
    if (Math.abs(cam.fov - fov) > 1e-3) { cam.fov = fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
    return true;
  }

  /** The hero framing: lens on the sun side, his box fitted into the free strip. */
  _hero(S, outPos, outQ) {
    const a = this.actor, P = a.root.position, cam = this.camera;
    const A = this._camAz() + this._drift(S);
    const ch = Math.cos(S.pitch), sh = Math.sin(S.pitch);
    const f = _v.set(-Math.sin(A) * ch, -sh, -Math.cos(A) * ch).normalize();
    const r = _w.crossVectors(f, UP).normalize();
    const u = new THREE.Vector3().crossVectors(r, f).normalize();
    const tanV = Math.tan(THREE.MathUtils.degToRad(S.fov) / 2), tanH = tanV * cam.aspect;
    const R = this._r * S.r;
    const y0 = S.y0, y1 = this._top + S.top;
    const Hy = (y1 - y0) * u.y + 2 * R * sh;
    const Wx = 2 * R;
    const band = this._band || { x0: 0.25, x1: 0.75 };
    const m = (band.x1 - band.x0) * BAND_MARGIN;
    const bx0 = (band.x0 + m) * 2 - 1, bx1 = (band.x1 - m) * 2 - 1;
    let [by0, by1] = S.ndcY;
    // (a panel low in the free strip: his feet stand above its top edge)
    if (band.yb != null && band.yb < 1) by0 = Math.min(by1 - 0.9, Math.max(by0, 1 - 2 * band.yb + 0.04));
    const Z = Math.max(Wx / ((bx1 - bx0) * tanH), Hy / ((by1 - by0) * tanV)) + R;
    const xm = (bx0 + bx1) / 2, ym = (by0 + by1) / 2;
    const c = new THREE.Vector3(P.x, P.y + (y0 + y1) / 2, P.z);
    outPos.copy(c).addScaledVector(f, -Z).addScaledVector(r, -xm * Z * tanH).addScaledVector(u, -ym * Z * tanV);
    if (outPos.y < 0.35) outPos.y = 0.35;
    _m.makeBasis(r, u, f.clone().negate());
    outQ.setFromRotationMatrix(_m);
    return S.fov;
  }

  /**
   * The widest horizontal strip of the viewport that no panel covers, as
   * fractions of the width. A column is covered when, at 28 / 50 / 72 % of the
   * height, the element under it is anything but the canvas or a full-screen
   * backdrop (pointer-events:none layers are skipped by the browser itself).
   */
  _measureBand() {
    if (typeof document === "undefined" || !document.elementFromPoint) return null;
    const W = innerWidth, H = innerHeight, N = 64;
    const free = new Array(N).fill(true);
    for (let i = 0; i < N; i++) {
      const x = (i + 0.5) * W / N;
      for (const fy of [0.28, 0.5, 0.72]) {
        const el = document.elementFromPoint(x, fy * H);
        if (!el || el === this.canvas || el === document.body || el === document.documentElement) continue;
        const b = el.getBoundingClientRect();
        if (b.width >= 0.9 * W && b.height >= 0.9 * H) continue;
        free[i] = false; break;
      }
    }
    let best = null, s = -1;
    for (let i = 0; i <= N; i++) {
      if (i < N && free[i]) { if (s < 0) s = i; continue; }
      if (s >= 0) { if (!best || i - s > best.n) best = { s, n: i - s }; s = -1; }
    }
    // (a narrow strip still beats standing behind a card: at 1280x720 the
    // ludus card leaves 0-12 % free, and the old 12 % floor put him centre
    // screen, hidden behind it)
    const band = !best || best.n < N * 0.06 ? { x0: 0.3, x1: 0.7 } : { x0: best.s / N, x1: (best.s + best.n) / N };
    // ...and how far down that strip stays free: a bar or card sitting low in
    // it (the armoury's mobility bar) must not stand over his shins (critic)
    // (that bar is pointer-events:none, which elementFromPoint looks through:
    // the painted boxes low on the screen are read from the layout instead,
    // once a second)
    if ((this._ybN = (this._ybN || 0) + 1) % 4 === 1 || this._yb == null) this._yb = this._lowPanelTop(band, W, H);
    band.yb = this._yb;
    return band;
  }

  /** Top (fraction of the height) of the highest painted box in the lower
   *  half of the screen that overlaps the middle half of the strip; 1 = none. */
  _lowPanelTop(band, W, H) {
    let yb = 1;
    const xa = (band.x0 + (band.x1 - band.x0) * 0.25) * W, xb = (band.x0 + (band.x1 - band.x0) * 0.75) * W;
    const all = document.body ? document.body.getElementsByTagName("*") : [];
    for (let i = 0; i < all.length; i++) {
      const el = all[i];
      if (el === this.canvas || el.tagName === "CANVAS") continue;
      const r = el.getBoundingClientRect();
      if (r.width < 40 || r.height < 16 || r.top < 0.55 * H || r.top >= H || r.right <= xa || r.left >= xb || r.width >= 0.9 * W) continue;
      if (r.top / H >= yb) continue;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility !== "visible" || +cs.opacity < 0.05) continue;
      const painted = (cs.backgroundColor && !/rgba\(.*,\s*0\)$|transparent/.test(cs.backgroundColor)) || (cs.backgroundImage && cs.backgroundImage !== "none") || parseFloat(cs.borderTopWidth) > 0;
      if (!painted) continue;
      // an ancestor faded out hides it too
      let hidden = false;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const ps = getComputedStyle(p); if (ps.display === "none" || +ps.opacity < 0.05 || ps.visibility === "hidden") { hidden = true; break; } }
      if (!hidden) yb = r.top / H;
    }
    return yb;
  }

  /** Drag in the free strip turns him (the hub, the armoury). */
  _wireDrag() {
    if (typeof window === "undefined") return;
    let drag = null;
    window.addEventListener("pointerdown", (e) => {
      if (!this.hero || !this.actor || e.button !== 0) return;
      if (e.target && e.target.closest && e.target.closest("button,input,select,textarea,a,label,[role=button]")) return;
      const b = this._band || { x0: 0.3, x1: 0.7 }, fx = e.clientX / innerWidth;
      if (fx < b.x0 || fx > b.x1) return;
      drag = { x: e.clientX, id: e.pointerId };
    });
    window.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      this._userYaw += (e.clientX - drag.x) * 0.012;
      drag.x = e.clientX;
    });
    const end = (e) => { if (drag && e.pointerId === drag.id) drag = null; };
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }
}
