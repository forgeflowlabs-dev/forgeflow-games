/**
 * BOSS INTRODUCTION + the fight's own voice.
 *
 *   'boss:intro'  -> on a first meeting: bars close, the camera swings to the
 *                    boss, his name and one line; then back to the player. On a
 *                    rematch: the name only, no camera, no waiting.
 *   say(text)     -> one short line under the boss bar ("The visor is open!").
 *                    These carry the mechanics, so they are never decorative.
 *
 * SPACE, a click or any spell key skips. The boss cannot act or be hurt until
 * the introduction ends (bossEncounters.introT), and skipping ends both.
 * `hold()` runs before the controller reads input, `drive()` right after
 * `rig.update`. Players who ask the system for reduced motion get no camera move.
 */

import { eyeFor } from "../cinema/shots.js";
import { bus as coreBus } from "../quests/events.js";
import * as THREE from "three";

const IN_S = 0.8, OUT_S = 0.7;
/** Seconds a fight line stays up. */
const SAY_S = 3.4;

const CSS = `
#dw-boss { position: fixed; inset: 0; pointer-events: none; z-index: 34; }
#dw-boss .bi-bar { position: absolute; left: 0; right: 0; height: 9vh; background: #04070a;
  transition: transform 520ms cubic-bezier(.2,.7,.2,1); }
#dw-boss .bi-bar.t { top: 0; transform: translateY(-101%); }
#dw-boss .bi-bar.b { bottom: 0; transform: translateY(101%); }
#dw-boss.cine .bi-bar { transform: none; }
body.dw-cine #hud, body.dw-cine #spellbar, body.dw-cine #enemybars, body.dw-cine #minimap,
body.dw-cine #crosshair, body.dw-cine #lockret, body.dw-cine #hint, body.dw-cine #dw-dialogue,
body.dw-cine #dw-prompt, body.dw-cine #dw-banner { opacity: 0 !important; }
body.dw-cine #dw-tracker, body.dw-cine #dw-compass,
body.dw-boss #dw-tracker, body.dw-boss #dw-compass, body.dw-boss #dw-hints { opacity: 0 !important; pointer-events: none; }
#dw-boss .bi-card { position: absolute; left: 7vw; bottom: 17vh; max-width: min(680px, 84vw);
  opacity: 0; transform: translateY(10px); transition: opacity 420ms ease, transform 420ms ease; }
/* A rematch plays under the HUD, so the name keeps clear of the minimap. */
#dw-boss:not(.cine) .bi-card { left: 0; right: 0; bottom: 46vh; margin: 0 auto; text-align: center; }
#dw-boss:not(.cine) .bi-line { display: none; }
#dw-boss .bi-card.on { opacity: 1; transform: none; }
#dw-boss .bi-name { font: 300 clamp(28px, 4.6vw, 58px)/1.05 "Segoe UI", system-ui, sans-serif;
  letter-spacing: .02em; color: #f4f9fc; text-shadow: 0 2px 18px rgba(0,0,0,.85); text-wrap: balance; }
#dw-boss .bi-line { margin-top: 12px; font: 400 clamp(15px, 1.5vw, 19px)/1.45 "Segoe UI", system-ui, sans-serif;
  color: rgba(226, 238, 246, .92); text-shadow: 0 1px 10px rgba(0,0,0,.9); }
#dw-boss .bi-say { position: absolute; left: 50%; top: 104px; transform: translateX(-50%);
  width: max-content; max-width: min(620px, 88vw); text-wrap: balance; text-align: center; padding: 7px 16px; border-radius: 10px;
  background: rgba(7, 12, 17, .62); font: 600 16px/1.35 "Segoe UI", system-ui, sans-serif; color: #f2f8fc;
  text-shadow: 0 1px 3px rgba(0,0,0,.9); opacity: 0; transition: opacity 180ms ease; }
#dw-boss .bi-say.on { opacity: 1; }
#dw-boss.cine .bi-say { opacity: 0; }
@media (max-width: 720px) { #dw-boss .bi-say { font-size: 14px; top: 92px; } }
@media (prefers-reduced-motion: reduce) { #dw-boss .bi-bar { transition: none; } }
`;

/** Where the entrance cuts from his feet to the whole of him. */
const CUT = 0.42;
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _look = new THREE.Vector3();
const _m = new THREE.Matrix4(), _up = new THREE.Vector3(0, 1, 0);
const ease = (k) => { const t = k < 0 ? 0 : k > 1 ? 1 : k; return t * t * (3 - 2 * t); };

export class BossIntro {
    /** @param {{rig:any, terrain:any, input:any, bosses:any, controller:any, bus?:any}} ctx */
    constructor(ctx) {
        this.ctx = ctx;
        const st = document.createElement("style");
        st.textContent = CSS;
        document.head.appendChild(st);
        const el = document.createElement("div");
        el.id = "dw-boss";
        el.innerHTML = '<div class="bi-bar t"></div><div class="bi-bar b"></div>' +
            '<div class="bi-card"><div class="bi-name"></div><div class="bi-line"></div></div>' +
            '<div class="bi-say" role="status" aria-live="polite"></div>';
        document.body.appendChild(el);
        this.el = el;
        this._card = el.querySelector(".bi-card");
        this._name = el.querySelector(".bi-name");
        this._line = el.querySelector(".bi-line");
        this._say = el.querySelector(".bi-say");
        /** cinema/scenes.js, once the game is up: its three frame calls ride on ours. */
        this.scenes = null;
        this.cine = false;
        this.t = 0; this.len = 0; this.sayT = 0; this.cardT = 0;
        this._queue = [];
        this._ang = 0; this._side = 0; this._shot = 0;
        this.stats = { intros: 0, skipped: 0, says: 0 };
        this._reduced = typeof matchMedia === "function" &&
            matchMedia("(prefers-reduced-motion: reduce)").matches;
        const bus = ctx.bus || coreBus;
        this._offs = [
            bus.on("boss:intro", (p) => this._start(p)),
            bus.on("boss:reset", () => { this._end(); document.body.classList.remove("dw-boss"); this.sayT = 0; this._unsay(); }),
            bus.on("boss:killed", () => { this._end(); document.body.classList.remove("dw-boss"); }),
            bus.on("realm:entered", () => { this._end(); document.body.classList.remove("dw-boss"); }),
        ];
    }

    _start(p) {
        this.stats.intros++;
        this.len = p.seconds;
        this.t = 0;
        this._name.textContent = p.name;
        this._line.textContent = p.line;
        this.cine = p.first && !this._reduced;
        this._shot = 0;
        // His name waits for the shot that shows him whole.
        this._card.classList.toggle("on", !this.cine);
        this.cardT = p.seconds + (p.first ? 0 : 1.2);
        this.el.classList.toggle("cine", this.cine);
        document.body.classList.toggle("dw-cine", this.cine);
        document.body.classList.toggle("dw-cinematic", this.cine);   // ending.js: every HUD element
        if (this.cine && this.scenes) this.scenes._signs(false);
        this._hint = p.hint;
        document.body.classList.add("dw-boss");
        // A rematch gets no camera, but he is still the target.
        const f = this.ctx.bosses.fight;
        if (!this.cine && this.ctx.targeting && f && f.on) this.ctx.targeting.select(f.id);
    }

    _end() {
        if (this.cine && this.scenes) this.scenes._signs(true);
        this.cine = false;
        this.cardT = 0;
        this.el.classList.remove("cine");
        document.body.classList.remove("dw-cine", "dw-cinematic");
        this._card.classList.remove("on");
    }

    /** Shoot from the player's side, a little round, low. And turn the player's
     *  own view to the boss behind the shot, so control returns looking at him. */
    _face(f) {
        const e = this.ctx.bosses.enemies, c = this.ctx.controller.position, rig = this.ctx.rig;
        const dx = e.x[f.i] - c.x, dz = e.z[f.i] - c.z;
        const near = Math.atan2(-dx, dz);
        this._ang = near + 0.5;
        const H = f.u.height;
        if (this.scenes && this.scenes.available)
            this._ang = eyeFor(this.scenes, e.x[f.i], e.z[f.i], { d: H * 1.3 + 5, h: 1.2, tall: H, sun: 0.55, near, nearW: 5 });
        rig.yaw = Math.atan2(dx, -dz);
        rig.pitch = 0.12;
        rig._first = true;
        // He is the target from the first second; the player can let go of him.
        if (this.ctx.targeting) this.ctx.targeting.select(f.id);
        // Shot two must not stand behind the rider's legs.
        const off = this._ang - near, w = off - Math.round(off / (Math.PI * 2)) * Math.PI * 2;
        this._side = Math.abs(w) < 0.6 ? (w < 0 ? -1 : 1) * (0.6 - Math.abs(w)) : 0;
    }

    /** One line, now. The newest wins: a fight's news goes stale fast. */
    say(text) {
        this.stats.says++;
        this._say.textContent = text;
        this._say.classList.add("on");
        this.sayT = SAY_S;
        // Everything else that speaks (lessons, a Warden's lines) sits below
        // this line while it is up: storyStage.js publishes --st-top on the
        // root, and a value on the body wins for all of them.
        const r = this._say.getBoundingClientRect();
        if (r.height > 0) document.body.style.setProperty("--st-top", Math.round(r.bottom + 10) + "px");
    }

    _unsay() {
        this._say.classList.remove("on");
        document.body.style.removeProperty("--st-top");
    }

    /** Before the controller reads input: hold the player, listen for a skip. */
    hold() {
        if (this.scenes) this.scenes.hold();
        if (!this.cine) return;
        const i = this.ctx.input, b = this.ctx.bosses;
        if (this.t > 0.5 && (i.jumpPressed || i.spellPressed)) {
            this.stats.skipped++;
            b.introT = Math.min(b.introT, OUT_S);
            this.len = Math.min(this.len, this.t + OUT_S);
        }
        i.moveX = 0; i.moveZ = 0; i.moving = false;
        i.lookX = 0; i.lookY = 0;
        i.jumpPressed = false; i.dodgePressed = false; i.lockPressed = false;
        i.spellPressed = 0;
    }

    /** After `rig.update`: pose the camera. @param {number} dt */
    drive(dt) {
        if (this.scenes) this.scenes.drive(dt);
        if (!this.cine) return;
        const b = this.ctx.bosses, f = b.fight;
        if (this.t === 0 && f && f.on) this._face(f);
        this.t += dt;
        if (this.t >= this.len || !f || !f.on) { this._end(); if (this._hint) this.say(this._hint); this._hint = null; return; }
        const T = this.ctx.terrain, cam = this.ctx.rig.camera, H = f.u.height;
        const bx = this.ctx.bosses.enemies.x[f.i], bz = this.ctx.bosses.enemies.z[f.i];
        const g = T.heightAt(bx, bz);
        // Two shots: his weight first, close to the ground; then all of him, and his name.
        const cut = this.len * CUT, low1 = this.t < cut;
        const k = low1 ? this.t / cut : (this.t - cut) / (this.len - cut);
        if (!low1 && !this._shot) { this._shot = 1; this._card.classList.add("on"); }
        const a = this._ang + (low1 ? -0.55 + k * 0.12 : this._side + 0.10 - k * 0.16), d = low1 ? H * 0.62 + 2.6 - k * 0.5 : H * 1.05 + 4.2 - k * 1.0;
        _p.set(bx + Math.sin(a) * d, 0, bz - Math.cos(a) * d);
        _p.y = Math.max(T.heightAt(_p.x, _p.z) + 0.55, low1 ? g + 0.5 : g + H * 0.24);
        _look.set(bx, g + H * (low1 ? 0.16 + 0.44 * ease(k) : 0.60), bz);
        // Off centre, so the name has the empty side.
        if (!low1) { _look.x += Math.cos(a) * H * 0.34; _look.z += Math.sin(a) * H * 0.34; }
        _m.lookAt(_p, _look, _up);
        _q.setFromRotationMatrix(_m);
        const w = Math.min(ease(this.t / IN_S), ease((this.len - this.t) / OUT_S));
        cam.position.lerp(_p, w);
        cam.quaternion.slerp(_q, w);
        // Never cut through a dune on the way over.
        const low = T.heightAt(cam.position.x, cam.position.z) + 0.6;
        if (cam.position.y < low) cam.position.y = low;
        cam.updateMatrixWorld(true);
    }

    /** @param {number} dt */
    update(dt) {
        if (this.scenes) this.scenes.update(dt);
        if (dt <= 0) return;
        if (this.cardT > 0) {
            this.cardT -= dt;
            if (this.cardT <= 0) {
                this._card.classList.remove("on");
                if (!this.cine && this._hint) { this.say(this._hint); this._hint = null; }
            }
        }
        if (this.sayT > 0) {
            this.sayT -= dt;
            if (this.sayT <= 0) this._unsay();
        }
    }

    dispose() { for (const o of this._offs) if (o) o(); this.el.remove(); }
}
