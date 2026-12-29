/**
 * STAGED SCENES [M8 SCENES]: a few seconds of film inside the running game.
 *
 *   ctx.scenes.play(id)   -> bool. "opening", "arrive.sand", "arrive.ash",
 *                            "meet.sera", "meet.idris", "meet.maren"
 *   ctx.scenes.active        true while one is up
 *   ctx.scenes.seen(id)      played (or skipped) in this run
 *   ctx.scenes.warden(p)     a Warden's last words where he fell
 *   'scene:begin' / 'scene:end' {id, skipped} on the bus
 *
 * THE WORLD KEEPS MOVING (snow, cloth and wake are the picture); the player is
 * held instead: no input reaches the controller and no blow lands. Any key,
 * click, tap or pad button ends a scene. A scene is remembered the moment it
 * starts, in the save section "scenes"; a run from before scenes existed counts
 * the opening, and every land it has already walked, as seen.
 *
 * WHERE IT RUNS (from modules main.js already calls): `hold()` before the
 * controller reads input, `drive(dt)` straight after the camera rig, `update(dt)`
 * after the fight and the spells, before anything is drawn.
 */

import * as THREE from "three";
import { S } from "../core/settings.js";
import { input as coreInput, openPanel, closePanel } from "../core/input.js";
import { bus as coreBus } from "../quests/events.js";
import { anyModalOpen } from "../ui/boonPick.js";
import { Cast, CAST, CAST_IDS } from "./cast.js";
import { loadPeople } from "./people.js";
import { Talk } from "./talk.js";
import { SceneStage } from "./stage.js";
import { Breaking } from "./breaking.js";
import { SPEAKER } from "./sceneText.js";
import { buildScene, HOSTS } from "./shots.js";

/** Keys pressed in the heat of riding must not throw a scene away unseen. */
const DEAF_S = 0.7;
const BACK_S = 1.1;
const HOST_SHOW = 95, HOST_HIDE = 130, HOST_TALK = 11;
const DT_MAX = 0.05;
/** An arrival that cannot start waits this long for a free moment. */
const QUEUE_S = 30;

const ease = (k) => { const t = k < 0 ? 0 : k > 1 ? 1 : k; return t * t * (3 - 2 * t); };
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _l = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

export class Scenes {
    /** @param {any} ctx the shared meaning-layer context */
    constructor(ctx) {
        this.ctx = ctx;
        this.bus = ctx.bus || coreBus;
        this.input = ctx.input || coreInput;
        this.cast = new Cast(ctx);
        this.talk = new Talk(ctx);
        /** Their bodies come down with the rest of the boot. */
        this._people = ctx.scene ? loadPeople(CAST_IDS) : null;
        this.stage = null;
        this.available = false;
        this.id = "";
        this._seen = {};
        /** The pose a shot writes: eye, look-at, fov, roll. */
        this.pose = { x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, fov: 42, roll: 0, shake: 0 };
        this.shots = null; this.i = 0; this.t = 0; this.total = 0; this._sub = 0;
        this._cues = 0;
        /** What the player's rider is told to do: null = stand still. */
        this.steer = null;
        this._back = 0; this._backS = 0;
        this._eye = new THREE.Vector3(); this._quat = new THREE.Quaternion(); this._fov = 50;
        this._dip = 0;
        this._queue = ""; this._queueT = 0;
        this._host = ""; this._hostT = 0; this._closing = 0;
        /** Lane CAMPAIGN may take the fallen over: set false. */
        this.hosts = true;
        /** ?test boots are other people's experiments: nothing starts by itself. */
        this.auto = !(ctx.progression && ctx.progression.testMode);
        this.reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
        this.stats = { plays: 0, skipped: 0, done: 0, shots: 0, lowest: 99 };
        ctx.scenes = this;

        this._onKey = (e) => { if (!e || !e.repeat) this.skip(); };
        this._onClick = () => { if (this.id) this.skip(); };
        this._offs = [
            this.bus.on("realm:entered", (p) => {
                this.cast.clear(); this._host = "";
                if (this.id) this._end(true, true);
                if (p && this.auto && !this._seen["arrive." + p.realm]) { this._queue = "arrive." + p.realm; this._queueT = 0.35; }
            }),
            this.bus.on("run:loaded", () => { this.cast.clear(); this._host = ""; this._queue = ""; }),
        ];
        const P = ctx.progression;
        if (P && P.registerSaveSection) {
            this._offs.push(P.registerSaveSection("scenes", {
                serialize: () => ({ v: 1, seen: Object.assign({}, this._seen) }),
                deserialize: (v, info) => this._load(v, info),
            }));
        }
    }

    _load(v, info) {
        this._seen = {};
        const s = v && typeof v === "object" ? v.seen : null;
        if (s && typeof s === "object") {
            for (const k in s) if (s[k]) this._seen[k] = 1;
            // Closed during the opening: it is only ever offered to a new run.
            if (!info || info.reason !== "new") this._seen.opening = 1;
            return;
        }
        if (info && (info.reason === "new" || !(info.schemaVer > 0))) return;
        // A run from before there were scenes.
        this._seen.opening = 1;
        const P = this.ctx.progression, lit = (r) => P && P.litShrines && P.litShrines(r).length > 0;
        if (lit("sand") || lit("ash")) this._seen["arrive.sand"] = 1;
        if (lit("ash")) this._seen["arrive.ash"] = 1;
    }

    /**
     * The rest of the game, once the rider is loaded. Before the warm-up.
     * @param {{meshChar:any, bossIntro:any, audio?:any, weather?:any, landmarks?:any, depthPass?:any, people?:any}} d
     */
    async attach(d) {
        const people = d.people || await this._people;
        const c = this.ctx;
        this.d = Object.assign({
            scene: c.scene, terrain: c.terrain, character: c.character, rig: c.rig, sky: c.sky, spells: c.spells,
            lights: c.spells && c.spells.lights, shrine: c.shrine, landmarks: c.landmarks, wake: c.wake,
        }, d, { people });
        if (!this.cast.attach(this.d)) return false;
        this.stage = new SceneStage();
        this.stage.onLine = (who, n) => this.bus.emit("dialogue:line", { speaker: who, bark: false, n });
        if (d.bossIntro) d.bossIntro.scenes = this;
        if (!this._seen.opening || (c.progression && !c.progression.testMode)) this._makeBreaking();
        if (typeof addEventListener === "function") addEventListener("pointerdown", this._onClick, true);
        this.available = true;
        return true;
    }

    /** The old world's props. Built at boot so nothing links mid-scene. */
    _makeBreaking() {
        if (this.breaking) return;
        this.breaking = new Breaking(this.d);
        const p = this.d.character.position;
        this.breaking.seed(p.x + 3, p.y + 1, p.z + 4);
        this._breakSeed = true;
    }

    get active() { return this.id !== ""; }
    seen(id) { return !!this._seen[id]; }

    /** Waypoint light, race gates and cache sparkle are signs for the player, not part of the picture. */
    _signs(on) {
        const c = this.ctx, L = c.living, P = L && (L.paths || L.ride);
        const m = [c.beacon && c.beacon.mesh, c.trials && c.trials.mesh, c.caches && c.caches.glintMesh, P && P.mesh];
        for (const x of m) if (x && x.layers) { if (on) x.layers.enable(0); else x.layers.disable(0); }
    }

    cue(name, o) {
        const a = this.d && this.d.audio;
        if (a && a.cues) a.cues.play(name, o);
    }

    // ----------------------------------------------------------------- playing

    /** @param {string} id @param {any} [arg] @returns {boolean} */
    play(id, arg) {
        if (!this.available || this.id || !this.d.character || !this._free()) return false;
        const sc = buildScene(id, this, arg);
        if (!sc) return false;
        this.id = id; this.sc = sc; this.shots = sc.shots;
        if (!sc.repeat) this._seen[id] = 1;
        this.i = -1; this.t = 0; this.total = 0; this._back = 0; this._closing = 0;
        this.steer = null;
        this.stats.plays++;
        this.stage.open(sc.letter);
        this.stage.black(sc.fade ? 1 : 0);
        this._dip = sc.fade ? 1 : 0;
        openPanel("scene", this._onKey);
        this._signs(false);
        this.bus.emit("scene:begin", { id });
        if (sc.begin) sc.begin();
        this._next();
        return true;
    }

    /** Nothing else has the screen, and the rider is on their feet. */
    _free() {
        const b = this.ctx.bosses, P = this.ctx.progression;
        return !S.freezeTime && !anyModalOpen() && !this.input.panel && !(P && P.dead) && !(b && b.state === "live");
    }

    _next() {
        const from = this.shots[this.i];
        if (from && from.off) from.off();
        this.i++; this.t = 0; this._sub = 0; this._cues = 0; this.stats.shots++;
        if (this.i >= this.shots.length) { this._end(false); return; }
        const s = this.shots[this.i];
        this.stage.sub(null);                       // a line belongs to its own picture
        if (s.on) s.on();
        // Straight to the first frame: a cut must never show the last shot's eye.
        this.pose.roll = 0; this.pose.shake = 0;
        s.cam(0, 0, this.pose);
    }

    skip() {
        if (!this.id || this.total < DEAF_S) return false;
        this.stats.skipped++;
        this._end(true);
        return true;
    }

    /** @param {boolean} skipped @param {boolean} [now] no hand-back shot */
    _end(skipped, now) {
        if (!this.id) return;
        const id = this.id, sc = this.sc, s = this.shots[this.i];
        if (s && s.off) s.off();
        this.id = ""; this.shots = null; this.steer = null; this.sc = null;
        if (sc.end) sc.end(skipped);
        if (this.ctx.enemies) this.ctx.enemies.truce = false;
        closePanel("scene");
        this._signs(true);
        this.stage.close(false);
        this._closing = 0.8;
        const cam = this.d.rig.camera, rig = this.d.rig;
        rig._first = true;
        if (rig.pivotVel) rig.pivotVel.set(0, 0, 0);
        const far = cam.position.distanceTo(this.d.character.position) > 45;
        if (now || this.reduced) this._back = 0;
        else if (skipped || far || sc.cut) { this._back = 0; this._dip = 1; this.stage.black(1); }
        else {
            this._back = this._backS = sc.back || BACK_S;
            this._eye.copy(cam.position); this._quat.copy(cam.quaternion); this._fov = cam.fov;
        }
        if (skipped) this.stats.skippedLast = id; else this.stats.done++;
        const P = this.ctx.progression;
        if (P && P.save && !sc.repeat) P.save();
        this.bus.emit("scene:end", { id, skipped: !!skipped });
    }

    // --------------------------------------------------------------- the frame

    /** Before the controller: nobody steers the rider but the scene. */
    hold() {
        if (!this.id) return;
        const i = this.input, st = this.steer;
        i.moveX = 0; i.moveZ = st ? st.go : 0; i.moving = !!st && st.go > 0;
        i.surf = !!(st && st.surf);
        i.lookX = 0; i.lookY = 0; i.zoomDelta = 0; i.jump = false; i.boltHeld = false;
        i.jumpPressed = i.dodgePressed = i.lockPressed = i.targetCycle = i.interactPressed = false;
        i.journalPressed = i.mapPressed = false;
        i.spellPressed = 0;
        if (st) this.d.rig.yaw = st.yaw;
        const e = this.ctx.enemies;
        if (e) e.truce = true;
        if (e && e._pIFrameUntil < e._time + 0.5) e._pIFrameUntil = e._time + 0.5;
        // A boon is chosen after the scene, never under it.
        const q = this.ctx.boonPick && this.ctx.boonPick._queue;
        if (q) for (let k = 0; k < q.length; k++) if (q[k].t < 0.8) q[k].t = 0.8;
    }

    /** After the rig: this frame's eye. @param {number} dt */
    drive(dt) {
        const cam = this.d && this.d.rig.camera;
        if (!cam) return;
        if (this.id) {
            const shell = globalThis.FFG && globalThis.FFG.shell;
            if (shell && shell.phase !== "playing") { this._end(true, true); return; }
            const step = dt > DT_MAX * 2 ? DT_MAX * 2 : dt;
            this.t += step; this.total += step;
            let s = this.shots[this.i];
            if (this.t >= s.s) { this._next(); if (!this.id) { this._blend(cam, 0); return; } s = this.shots[this.i]; }
            const k = Math.min(1, this.t / s.s);
            s.cam(this.reduced ? 0.5 : k, this.reduced ? s.s * 0.5 : this.t, this.pose);
            if (s.tick) s.tick(step, this.t);
            this._words(s);
            this.stage.skip(this.total > DEAF_S + 0.6);
            this._fades(s, step);
            this._aim(cam, step);
            return;
        }
        // A menu that holds time lies under the black: it goes at once.
        if (S.freezeTime && (this._dip > 0 || this._closing > 0)) { this._dip = 0; this._closing = 0; this.stage.hide(); }
        if (this._back > 0 || this._dip > 0 || this._closing > 0) this._blend(cam, dt);
    }

    _words(s) {
        const L = s.say;
        if (L) while (this._sub < L.length && this.t >= L[this._sub][0]) {
            const l = L[this._sub++];
            if (!l[2]) this.stage.sub(null);
            else this.stage.sub(l[2], l[1] === "" ? "" : (SPEAKER[l[1]] || l[1]), l[3] || (CAST[l[1]] ? CAST[l[1]].tint : null));
        }
        const C = s.cues;
        if (C) while (this._cues < C.length && this.t >= C[this._cues][0]) { const c = C[this._cues++]; this.cue(c[1], c[2]); }
    }

    _fades(s, dt) {
        let want = 0;
        if (s.fadeOut && this.t > s.s - s.fadeOut) want = 1 - (s.s - this.t) / s.fadeOut;
        const inS = s.fadeIn || (this._dip > 0 ? 0.7 : 0);
        if (inS && this.t < inS) want = Math.max(want, 1 - this.t / inS);
        this._dip = want;
        this.stage.black(ease(want));
    }

    /** Put the eye there: never under the snow, never inside stone. */
    _aim(cam, dt) {
        const P = this.pose, T = this.d.terrain;
        const floor = T.heightAt(P.x, P.z) + 0.32;
        if (P.y < floor) P.y = floor;
        if (P.y - floor < this.stats.lowest) this.stats.lowest = P.y - floor;
        let sx = 0, sy = 0;
        if (P.shake > 0 && !this.reduced && S.shake !== false) {
            sx = (Math.sin(this.total * 47) + Math.sin(this.total * 71 + 1)) * 0.5 * P.shake;
            sy = (Math.sin(this.total * 53 + 2) + Math.sin(this.total * 83)) * 0.5 * P.shake;
        }
        _p.set(P.x, P.y, P.z);
        _l.set(P.lx + sx, P.ly + sy, P.lz);
        _m.lookAt(_p, _l, _up);
        cam.position.copy(_p);
        cam.quaternion.setFromRotationMatrix(_m);
        if (P.roll) { _q.setFromAxisAngle(_l.set(0, 0, 1), P.roll); cam.quaternion.multiply(_q); }
        this._setFov(cam, P.fov);
        cam.updateMatrixWorld(true);
    }

    /** Tall phone screens would crop a frame composed wide. */
    _setFov(cam, fov) {
        const a = cam.aspect || 1.78;
        const f = a < 1.5 ? 2 * Math.atan(Math.tan(fov * Math.PI / 360) * Math.min(1.9, 1.5 / a)) * 180 / Math.PI : fov;
        if (Math.abs(cam.fov - f) > 1e-3) { cam.fov = f; cam.updateProjectionMatrix(); }
    }

    /** Give the view back: glide home, or come up out of black. */
    _blend(cam, dt) {
        if (this._closing > 0) { this._closing -= dt; if (this._closing <= 0) this.stage.hide(); }
        if (this._dip > 0) { this._dip = Math.max(0, this._dip - dt / 0.45); this.stage.black(ease(this._dip)); }
        if (this._back <= 0) return;
        this._back -= dt;
        const w = ease(this._back / this._backS);
        if (w <= 0) return;
        cam.position.lerp(this._eye, w);
        cam.quaternion.slerp(this._quat, w);
        const low = this.d.terrain.heightAt(cam.position.x, cam.position.z) + 0.4;
        if (cam.position.y < low) cam.position.y = low;
        this._setFov(cam, cam.fov + (this._fov - cam.fov) * w);
        cam.updateMatrixWorld(true);
    }

    /** After the fight, before the draw. @param {number} dt */
    update(dt) {
        this.talk.update(dt);
        if (!this.available) return;
        if (this._breakSeed) { this._breakSeed = false; this.breaking.quiet(); this.breaking.show(false); this.cast.clear(); }
        this.cast.update(dt);
        if (this.breaking && dt > 0 && this.id === "opening") this.breaking.step(dt);
        if (dt <= 0 || this.id) return;
        if (this._queue) {
            this._queueT -= dt;
            // A map or a card in the way: it waits a while, it is not lost.
            if (this._queueT <= 0 && (this._free() || this._queueT < -QUEUE_S)) { const q = this._queue; this._queue = ""; if (!this._seen[q]) this.play(q); }
            return;
        }
        this._hostT -= dt;
        if (this._hostT <= 0) { this._hostT = 0.3; this._hosts(); }
    }

    /** The fallen keep to one place in their own land; come close and they speak. */
    _hosts() {
        if (!this.hosts || !this.auto || !this._seen.opening) return;
        const realm = this.ctx.getRealm ? this.ctx.getRealm() : "cold", h = HOSTS[realm];
        if (!h) return;
        const at = h.spot(this);
        if (!at) return;
        const p = this.d.character.position, dx = at.x - p.x, dz = at.z - p.z, d = Math.sqrt(dx * dx + dz * dz);
        if (this._host === h.id) {
            if (d > HOST_HIDE) { this.cast.remove(h.id); this._host = ""; return; }
        } else if (d < HOST_SHOW && this.cast.near(h.id) === Infinity) {
            this._host = h.id;
            this.cast.place(h.id, at.x, at.z, { pose: h.pose, face: this._seen["meet." + h.id] ? "player" : at.face });
        }
        if (d < HOST_TALK && !this._seen["meet." + h.id] && this.calm(24)) this.play("meet." + h.id);
    }

    /** Nothing alive and hostile within r metres. */
    calm(r) {
        const R = this.ctx.registry, c = this.d.character;
        if (c.airborne) return false;
        if (R) for (let i = 0; i < R.count; i++) {
            if (R.hp[i] <= 0 || R.kind[i] === "dummy") continue;
            const dx = R.x[i] - c.position.x, dz = R.z[i] - c.position.z;
            if (dx * dx + dz * dz < r * r) return false;
        }
        return true;
    }

    /** A Warden has fallen for the first time. @returns {boolean} the scene has his last line */
    warden(p) {
        if (!this.auto || !p || !p.first || p.recall) return false;
        return this.play("fall", p);
    }

    dispose() { for (const o of this._offs) if (o) o(); this._offs.length = 0; if (this.stage) this.stage.dispose(); }
}
