/**
 * CONTROLLER (standard mapping).
 *
 * Polled once a frame from `pollInput`. In play it drives the same named
 * actions the keyboard does (core/input.js `press`/`release`), the analog move
 * axes and the look deltas. In a menu it only reports navigation: what each
 * menu does with that is ui/accessNav.js's business.
 *
 *   left stick move (L3 run) · right stick look, flick to switch a locked
 *   target · LT surf · RT bolt · A jump · B dodge · X interact · Y spell 1 ·
 *   RB + A/B/X/Y spells 2-5 · LB or R3 lock on · View map · D-pad up journal ·
 *   Start pause
 */

import { input, analog, press, release, addSource } from "./input.js";
import { options, device, setDevice } from "./bindings.js";

export const BTN = {
    A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, VIEW: 8, START: 9,
    L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15,
};
const MOVE_DEAD = 0.18;
const LOOK_DEAD = 0.12;
const YAW_SPEED = 3.3;     // rad/s at full tilt, sensitivity 1
const PITCH_SPEED = 2.1;
const BOOST = 0.55;        // extra turn speed after holding the stick at the rim
const PLAIN = [
    "jump", "dodge", "interact", "spell1", "lock", null, "surf", "bolt",
    "map", null, "run", "lock", "journal", null, null, null,
];
const WITH_RB = ["spell2", "spell3", "spell4", "spell5"];
const NAV_NAMES = [
    "ok", "back", "x", "y", "prev", "next", "lt", "rt", "view", "start",
    "l3", "r3", "up", "down", "left", "right",
];
const NAV_FIRST = 0.38, NAV_REPEAT = 0.13, NAV_PUSH = 0.6;

/** Radial dead zone with the travel rescaled, so motion starts from zero.
 *  Writes [x, y, magnitude 0..1] into `out`. */
export function deadZone(x, y, dead, out) {
    const m = Math.hypot(x, y);
    if (!(m > dead)) { out[0] = out[1] = out[2] = 0; return out; }
    const n = Math.min(1, (m - dead) / (0.96 - dead));
    out[0] = (x / m) * n;
    out[1] = (y / m) * n;
    out[2] = n;
    return out;
}

/** Look response: fine near the middle, full speed at the rim. */
export function lookCurve(n) { return 0.3 * n + 0.7 * n * n * n; }

const wrap = (a) => {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
};

export class Gamepads {
    /**
     * @param {{mode:()=>("game"|"menu"), nav?:(name:string)=>void,
     *          stick?:(lx:number,ly:number,rx:number,ry:number,dt:number)=>void,
     *          pause?:()=>void, game?:()=>any, now?:()=>number}} hooks
     */
    constructor(hooks) {
        this.hooks = hooks;
        this.now = hooks.now || (() => performance.now());
        this.pad = null;
        /** Set by gamepadconnected; without it the list is only read twice a second. */
        this.present = false;
        this._skip = 0;
        this._last = 0;
        this._was = new Uint8Array(16);
        this._act = new Array(16).fill(null);
        this._move = [0, 0, 0];
        this._look = [0, 0, 0];
        this._navT = new Float32Array(4);
        this._boostT = 0;
        this._flicked = false;
        this._mode = "";
        this._aimT = 0;
        this._hp = -1;
        this._hits = -1;
        this._aim = new Float32Array(3);
        this.stats = { polls: 0, rumbles: 0 };
        if (typeof window !== "undefined" && window.addEventListener) {
            window.addEventListener("gamepadconnected", () => { this.present = true; });
        }
    }

    start() { addSource(() => this.poll()); }

    _read() {
        const nav = globalThis.navigator;
        if (!nav || !nav.getGamepads) return null;
        if (!this.present && this._skip-- > 0) return null;
        this._skip = 30;
        const list = nav.getGamepads();
        for (let i = 0; i < list.length; i++) {
            const p = list[i];
            if (p && p.connected !== false && p.buttons.length >= 12) {
                this.present = true;
                return p;
            }
        }
        this.present = false;
        return null;
    }

    poll() {
        const t = this.now();
        const dt = Math.min(0.05, Math.max(0, (t - this._last) / 1000));
        this._last = t;
        const pad = this._read();
        if (!pad) {
            if (this.pad) {
                this._releaseAll();
                this.pad = null;
                analog.x = analog.z = 0;
                if (device.kind === "pad") setDevice("kbm");
            }
            return;
        }
        this.pad = pad;
        this.stats.polls++;
        const b = pad.buttons, ax = pad.axes;
        const lx = ax[0] || 0, ly = ax[1] || 0, rx = ax[2] || 0, ry = ax[3] || 0;

        // Anything real on the pad makes it the device in use.
        let used = Math.abs(lx) > 0.4 || Math.abs(ly) > 0.4 || Math.abs(rx) > 0.4 || Math.abs(ry) > 0.4;
        for (let i = 0; i < 16 && !used; i++) if (b[i] && (b[i].pressed || b[i].value > 0.4)) used = true;
        if (used) setDevice("pad");

        const mode = this.hooks.mode();
        if (mode !== this._mode) {
            this._releaseAll();
            analog.x = analog.z = 0;
            this._mode = mode;
        }
        if (device.kind !== "pad") { this._edges(b, mode, true); return; }

        this._edges(b, mode, false);
        deadZone(lx, ly, MOVE_DEAD, this._move);
        deadZone(rx, ry, LOOK_DEAD, this._look);
        if (mode === "game") {
            analog.x = this._move[0];
            analog.z = -this._move[1];
            this._lookAt(dt);
            this._feel();
        } else {
            analog.x = analog.z = 0;
            this._navStick(lx, ly, dt);
            if (this.hooks.stick) {
                this.hooks.stick(this._move[0], this._move[1], this._look[0], this._look[1], dt);
            }
        }
    }

    _releaseAll() {
        for (let i = 0; i < 16; i++) {
            if (this._act[i]) { release(this._act[i], "pad:" + i); this._act[i] = null; }
        }
    }

    _edges(b, mode, silent) {
        const rb = !!(b[BTN.RB] && b[BTN.RB].pressed);
        for (let i = 0; i < 16; i++) {
            const btn = b[i];
            if (!btn) continue;
            // Triggers are analog: press and let go at different depths.
            const on = (i === BTN.LT || i === BTN.RT)
                ? btn.value > (this._was[i] ? 0.2 : 0.35) || (btn.value === 0 && btn.pressed)
                : btn.pressed;
            if (on === !!this._was[i]) continue;
            this._was[i] = on ? 1 : 0;
            if (!on) {
                if (this._act[i]) { release(this._act[i], "pad:" + i); this._act[i] = null; }
                continue;
            }
            if (silent) continue;
            if (mode === "game") {
                if (i === BTN.START) { if (this.hooks.pause) this.hooks.pause(); continue; }
                const act = rb && i < 4 ? WITH_RB[i] : PLAIN[i];
                if (act) { this._act[i] = act; press(act, "pad:" + i); }
                else if (i >= BTN.DOWN && this.hooks.nav) this.hooks.nav("mark-" + NAV_NAMES[i]);
            } else if (this.hooks.nav) {
                this.hooks.nav(NAV_NAMES[i]);
            }
        }
    }

    /** Left stick as a d-pad in menus, with key-repeat. */
    _navStick(lx, ly, dt) {
        const dirs = [ly < -NAV_PUSH, ly > NAV_PUSH, lx < -NAV_PUSH, lx > NAV_PUSH];
        for (let i = 0; i < 4; i++) {
            const dpad = !!this._was[BTN.UP + i];
            if (!dirs[i] && !dpad) { this._navT[i] = 0; continue; }
            if (this._navT[i] === 0) {
                // The d-pad's first step already went out with its button edge.
                if (!dpad && this.hooks.nav) this.hooks.nav(NAV_NAMES[BTN.UP + i]);
                this._navT[i] = NAV_FIRST;
                continue;
            }
            this._navT[i] -= dt;
            if (this._navT[i] <= 0) {
                this._navT[i] = NAV_REPEAT;
                if (this.hooks.nav) this.hooks.nav(NAV_NAMES[BTN.UP + i]);
            }
        }
    }

    _lookAt(dt) {
        const l = this._look;
        const g = this.hooks.game ? this.hooks.game() : null;
        const lockOn = g && g.combat ? g.combat.lockOn : null;
        if (lockOn && lockOn.active) {
            // Locked: the lock owns the camera. A flick moves it along.
            if (!this._flicked && Math.abs(l[0]) > 0.65) {
                this._flicked = true;
                input.lookX += Math.sign(l[0]) * 0.2;
            } else if (Math.abs(l[0]) < 0.3) this._flicked = false;
            return;
        }
        this._flicked = false;
        this._boostT = l[2] > 0.95 ? Math.min(1, this._boostT + dt * 2.5) : 0;
        let speed = lookCurve(l[2]) * options.stickSens * (1 + BOOST * this._boostT);
        const soft = options.aimHelp && lockOn && lockOn.softId >= 0;
        if (soft) speed *= 0.65;   // slow down over a body
        if (l[2] > 0) {
            const k = (speed / l[2]) * dt;
            input.lookX += l[0] * k * YAW_SPEED;
            input.lookY += l[1] * k * PITCH_SPEED * (options.invertY ? -1 : 1);
        }
        // Light aim help: while throwing a bolt, ease the view onto a body
        // that is already almost under the crosshair.
        if (options.aimHelp && input.boltHeld && lockOn && g.rig && dt > 0 && !(g.S && g.S.freezeTime)) {
            if (this._aimT-- <= 0) {
                this._aimT = 6;
                this._aimId = lockOn._pick(0.17, 25);
            }
            if (this._aimId >= 0 && lockOn.pointOf(this._aimId, this._aim)) {
                const rig = g.rig;
                const want = Math.atan2(this._aim[0] - rig.pivot.x, -(this._aim[2] - rig.pivot.z));
                const off = wrap(want - rig.yaw);
                if (Math.abs(off) < 0.25) rig.yaw += off * Math.min(1, dt * 2.2);
            }
        }
    }

    /** Rumble when a blow lands, either way. */
    _feel() {
        const g = this.hooks.game ? this.hooks.game() : null;
        if (!g || !g.character) return;
        const hp = g.character.health;
        const hits = g.hitstop && g.hitstop.stats ? g.hitstop.stats.triggers : 0;
        if (this._hp >= 0 && hp < this._hp - 0.5) {
            this.rumble(Math.min(1, 0.35 + (this._hp - hp) / 60), 0.6, 220);
        } else if (this._hits >= 0 && hits > this._hits) {
            this.rumble(0.12, 0.45, 70);
        }
        this._hp = hp;
        this._hits = hits;
    }

    rumble(strong, weak, ms) {
        if (!options.rumble || !this.pad) return;
        const v = this.pad.vibrationActuator;
        if (!v || !v.playEffect) return;
        this.stats.rumbles++;
        try {
            const p = v.playEffect("dual-rumble", { duration: ms, strongMagnitude: strong, weakMagnitude: weak });
            if (p && p.catch) p.catch(() => {});
        } catch (e) { /* no motor */ }
    }
}
