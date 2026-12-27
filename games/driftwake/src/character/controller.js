/**
 * Character locomotion + snow-surf physics.
 *
 * Port of `snowflow_demo/src/character/controller.js`.
 *
 * This owns motion only — the visual rig, the cloth, the fur, the wake, the
 * camera and the contact system all read the state it produces. Two modes share
 * one integrator:
 *
 *  - WALK: camera-relative desired velocity, eased facing, and a gait phase
 *    driven by DISTANCE TRAVELLED so footfalls land where the feet actually are.
 *  - SURF: momentum-carrying. Thrust along facing, steering from mouse yaw,
 *    strong lateral grip that bleeds into a drift as the carve is pushed, and
 *    slope-driven acceleration so dropping down a dune face feels like a gain.
 *
 * Blending between them is eased in both directions; there is no snap.
 *
 * This object is what `SNOWFLOW.character` must point at (ARCHITECTURE.md §2):
 * the harness writes `position`, `velocity` and `surfActive` on it directly, so
 * `surfActive` is re-read from `input.surf` every frame rather than cached, and
 * `position` / `velocity` are never reassigned — only mutated in place.
 *
 * ===========================================================================
 * HANDEDNESS
 * ===========================================================================
 *
 * The port's world is the reference's mirrored in z (see `core/camera.js`), with
 * the same yaw parameter. So wherever the reference writes
 *
 *     forward = ( sin f, 0,  cos f )      right = ( cos f, 0, -sin f )
 *
 * this file writes
 *
 *     forward = ( sin f, 0, -cos f )      right = ( cos f, 0,  sin f )
 *
 * which is exactly `CameraRig.getFlatForward` / `getFlatRight`, so `facing` and
 * `rig.yaw` are directly comparable and the surf steer's `angleDelta(facing,
 * rig.yaw)` means what it says. Five lines carry it and each is marked
 * PORT FRAME. `atan2(wish.x, wish.z)` becomes `atan2(wish.x, -wish.z)` for the
 * same reason: it is the inverse of the forward formula.
 */

import * as THREE from "three";
import { input } from "../core/input.js";
import { expDamp } from "../core/camera.js";

const _wish = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _n = new THREE.Vector3();

const WALK_SPEED = 2.5;
const RUN_SPEED = 5.4;
const WALK_ACCEL = 26;
const WALK_DECEL = 30;

/**
 * Jump. Tuned as a pair, because only the pair is meaningful: the apex is
 * `JUMP_VEL^2 / (2*GRAVITY)` = 0.63 m and the hang time is `2*JUMP_VEL/GRAVITY`
 * = 0.50 s. That is a deliberate, readable hop — high enough that the trail
 * clearly stops and restarts, short enough that it never reads as floating.
 * Gravity is well above the real 9.81: a physically-scaled jump of this height
 * hangs for 0.72 s and feels like the moon.
 */
const JUMP_VEL = 5.0;
const GRAVITY = 20.0;
/**
 * Surf ollie impulse, as a multiplier on JUMP_VEL — OWNER DECISION 2026-08-04.
 * At 1.35 the take-off velocity is 6.75 m/s: apex 1.14 m against the walk
 * jump's 0.63 m, hang 0.675 s against 0.50 s. The arc reads bigger than the
 * multiplier suggests because the carve's full horizontal velocity (up to
 * 19.5 m/s) is carried through the air — see `_surfAirStep`. Scaled by the
 * eased surf blend at take-off so a jump taken mid-transition gets an
 * intermediate boost rather than a step at the 0.5 threshold.
 */
const OLLIE_MULT = 1.35;
/** Releasing SPACE early clips the remaining rise — a variable-height hop. */
const JUMP_CUT = 0.45;
/**
 * Fraction of ground acceleration available in the air. Deliberately small: at
 * 1.0 the character steers mid-flight like a camera, which is the single
 * fastest way to make a jump feel weightless.
 */
const AIR_CONTROL = 0.24;
/**
 * THE DODGE (Q). A short committed burst with i-frames, on foot or on the
 * board. The invulnerable part is shorter than the move, so it answers a blow
 * that is landing NOW and cannot be mashed through a volley.
 *
 * SLIPSTREAM: a blow that would have landed during the i-frames pays mana and a
 * short damage window. That is the reason to read a tell instead of leaving.
 */
const DODGE_S = 0.40;
const DODGE_IFRAME_S = 0.30;
const DODGE_CD_S = 0.85;
/** Launch speed; it falls to DODGE_END over the move (about 4 m in all). */
const DODGE_SPEED = 14.5;
const DODGE_END = 5;
/** On the board the burst is sideways and rides on top of the carve. */
const DODGE_SURF = 11;
const SLIP_S = 2.5;
const SLIP_MANA = 12;
/** Descent rate, m/s, that reads as a full-strength landing. */
const LAND_REF = 7.0;

/**
 * Surf top speed — OWNER DIRECTIVE 2026-08-11: "SURFING is too fast, slow it
 * by 30%." Was 19.5; 19.5 * 0.7 = 13.65. The thrust/drag equilibrium (~34.7
 * m/s) sits well above both values, so this hard cap IS the steady-state top
 * speed on flat ground and the x0.7 lands exactly on the measured speed.
 */
const SURF_MAX = 13.65;
const SURF_THRUST = 11.0;
/** Slope gain, m/s^2 per unit of the ground normal's horizontal component
 *  along the heading (~2.65 g): a 0.25 grade adds, or removes, ~6.3 m/s^2. */
const SURF_SLOPE = 26;
/**
 * The CLIMB GOVERNOR. A driven carve's drive never falls below
 *     SURF_THRUST_FLOOR * (1 - v / SURF_CRAWL)      v = forward speed
 * so a board can start up any face and settles at ~8 m/s on the steepest,
 * half again as fast as running it (it was 5.4, a run, which read as a ride
 * stopping dead). Never pushes backward. Numbers: f2_slope_node.mjs PLANES.
 */
const SURF_THRUST_FLOOR = 6.0;
const SURF_CRAWL = 10.5;
/**
 * FLOW, 0..1: speed a descent earns past the cap is kept, not thrown away.
 * One full flow is FLOW_DV m/s of push. A climb spends it to hold speed; it
 * lifts the top speed by up to FLOW_OVER and fades on the flat.
 */
const FLOW_DV = 10;
const FLOW_FILL = 0.075;   // per s, per m/s^2 of downhill pull
const FLOW_FADE = 0.10;    // per s
const FLOW_OVER = 0.16;
/** A crest throws the board when the ground falls away this far below its
 *  free flight, m, LIP_LOOK_S ahead. LIP_POP is the lift the lip gives. */
const LIP_LOOK_S = 0.45;
const LIP_GAP_M = 1.2;
const LIP_SPEED = 8.5;
const LIP_POP = 1.0;
/** SPACE this long after leaving a lip still jumps, and this long before
 *  touching down jumps on landing, s. */
const LIP_GRACE_S = 0.22;
const JUMP_BUFFER_S = 0.13;
/** Air time that counts as a leap, s, and the flow a clean landing pays. */
const LEAP_MIN_S = 0.45;
const LEAP_FLOW = 0.45;
const SURF_DRAG = 0.42;
const SURF_TURN = 2.35; // rad/s at full steer
/** Under a lock the board turns harder, or it cannot hold a circle. */
const LOCK_TURN = 1.35;
/** Radii a held A/D will circle at, m. Close enough that every
 *  spell and a boss's opening are in reach. */
const ORBIT_MIN = 9;
const ORBIT_MAX = 14;
const SURF_GRIP = 7.5;  // 1/s lateral velocity kill rate

/** Gait: metres of travel per full stride cycle, scaled by speed. */
const STRIDE_BASE = 1.55;

function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
}

export class CharacterController {
    /**
     * @param {{heightAt(x:number,z:number):number,
     *          normalAt(x:number,z:number,out:THREE.Vector3):THREE.Vector3}} terrain
     */
    constructor(terrain) {
        this.terrain = terrain;

        this.position = new THREE.Vector3(0, 0, 0);
        this.velocity = new THREE.Vector3(0, 0, 0);
        this.prevVelocity = new THREE.Vector3(0, 0, 0);
        this.acceleration = new THREE.Vector3(0, 0, 0);

        /** Yaw, radians. Deliberately never wrapped. */
        this.facing = 0;
        this.speed = 0;
        /** Normalised against SURF_MAX, for FOV, wind and streaks. */
        this.speed01 = 0;

        /** 0 = walking, 1 = fully surfing. Eased, asymmetrically. */
        this.surf = 0;
        this.surfActive = false;

        /**
         * 0 = not casting, 1 = fully in the bending stance. Written by the spell
         * system, read by the figure. It lives here rather than on the spell
         * system because the figure already reads the controller for everything
         * else it poses from, and a second source of "what is this character
         * doing" is how the arms and the legs end up disagreeing about which
         * frame it is.
         */
        this.cast = 0;
        this.castAimX = 0;
        this.castAimY = 0;
        this.castAimZ = 1;

        /** Signed lean, -1..1 (right positive), from lateral acceleration. */
        this.lean = 0;
        /** Signed carve amount for wake shaping. Positive = turning right. */
        this.carve = 0;
        /**
         * 0..1, how hard the screen-space speed streaks read. Deadbanded well
         * above walking pace: streaks at a jog make the demo feel cheap.
         */
        this.streak01 = 0;

        // ------------------------------------------------------------- gait
        this.gaitPhase = 0;
        /**
         * True when the legs should be running a gait at all. ONE flag, read by
         * the figure and by the contact system, because three copies of "is this
         * character walking" is three chances for the feet to disagree with the
         * footprints.
         */
        this.stepping = true;

        // ---------------------------------------------- combat resources
        /**
         * Health and mana (owner 2026-08-05, battle prep). The pools, regen
         * and every spell's cost are PLACEHOLDERS pending the combat design
         * doc — the HUD reads these, the spell system gates casts on mana,
         * and nothing damages the player until enemies exist.
         */
        /** [LANE R] reward modifiers (progression/modifiers.js) — null = identity.
         *  Read by the `healthMax`/`manaMax` accessors, the mana regen tick,
         *  the surf cap and the ollie impulse; nothing else. */
        this.mods = null;
        /** Progression-written bases behind the `healthMax`/`manaMax` accessors. */
        this._healthMaxBase = 100;
        this._manaMaxBase = 100;
        this.health = 100;
        this.healthMax = 100;
        this.mana = 100;
        this.manaMax = 100;
        /** Mana per second. */
        this.manaRegen = 9;
        /** Set true for exactly one frame when a foot plants. */
        this.footfall = false;
        /** 0 = left foot, 1 = right foot — which foot just planted. */
        this.footIndex = 0;
        /** World position of the foot that just planted. */
        this.footPos = new THREE.Vector3();
        /** Impact strength, scales spray and deformation depth. */
        this.footImpact = 0;
        /**
         * True while the mesh rider owns the footstep clock (main.js sets it
         * with `S.meshCharacter`). The distance-driven gait below then stops
         * emitting footfalls — meshChar.js writes the same footfall contract
         * from its clips' measured plant phases instead, so the sound and the
         * prints follow the feet the player actually sees.
         */
        this.clipGait = false;
        /** One frame true when the mesh body starts a landing roll —
         *  meshChar.js raises it; the audio layer voices the second contact. */
        this.rolled = false;
        /** One frame true when spell 1 fires — meshChar plays the 2H cast. */
        this.castWave = false;
        /** Idle hand-wave blend 0..1, written by meshChar — gates the water
         *  play FX the spell system emits in the palms. */
        this.idleFx = 0;

        // ------------------------------------------------------------- dodge
        /** Seconds left of the dodge / of its i-frames / until the next one. */
        this.dodgeT = 0;
        this.iframeT = 0;
        this.dodgeCd = 0;
        this._dodgeX = 0;
        this._dodgeZ = 0;
        /** One frame true when a dodge starts (rider clip, sound, FX). */
        this.dodged = false;
        /** Set by whatever would have dealt damage; consumed here. */
        this.slipped = false;
        /** Slipstream seconds left (spellHits.js reads it), and a counter the
         *  HUD, the sound and the hit-stop poll. */
        this.slipT = 0;
        this.slipPulse = 0;
        this._slipPaid = false;
        /** Heading of a locked target, or null (combat/lockOn.js). While set,
         *  the board steers by the stick, relative to the camera. */
        this.lockYaw = null;
        /** Metres to it, and the radius a held A/D is circling at (0 = none). */
        this.lockDist = 0;
        this._orbitR = 0;

        // -------------------------------------------------------------- jump
        /** True from the take-off frame until the landing frame, inclusive of neither end's ambiguity. */
        this.airborne = false;
        /** Seconds since take-off. 0 while grounded. */
        this.airTime = 0;
        /** Vertical velocity, m/s, +ve up. 0 while grounded. */
        this.vertVel = 0;
        /**
         * Height above the ground surface, metres. **Exactly** 0 while grounded,
         * which is what lets `figure.js` add it to a terrain-derived root height
         * without perturbing the grounded pose by so much as a float ulp.
         */
        this.airHeight = 0;
        /** True for exactly one frame, on the frame the character touches down. */
        this.landed = false;
        /** 0..1 from the descent rate at touchdown. Latched at each landing. */
        this.landImpact = 0;
        /** Latches the release-cut so a rise can only be clipped once. */
        this._jumpCut = false;

        this.groundY = 0;
        this.groundNormal = new THREE.Vector3(0, 1, 0);

        this._prevSpeed = 0;

        /** Stored speed, 0..1 (see FLOW_DV). */
        this.flow = 0;
        /** One frame true when a leap lands along the slope, and its air time. */
        this.cleanLand = false;
        this.leapAir = 0;
        /** True in the air after a crest threw the board (no key press). */
        this.thrown = false;
        /** Set while a Warden fights: no crest takes the feet off the ground. */
        this.planted = false;
        this._lipT = 0;
        this._jumpBuf = 0;
    }

    /** How fast the ground under the current heading rises, m/s. */
    _rise() {
        this.terrain.normalAt(this.position.x, this.position.z, _n);
        return -(_n.x * this.velocity.x + _n.z * this.velocity.z) / Math.max(_n.y, 0.2);
    }

    /** Take off with `v` m/s over the ground's own rise, so a jump is the same
     *  height on any slope and a leap off a rising face flies further. */
    takeOff(v) {
        // Off a lip that has just thrown the board the jump adds to the throw.
        this.vertVel = this.airborne ? this.vertVel + v * 0.7 : v + this._rise();
        this.airborne = true;
        this.airTime = 0;
        this._jumpCut = false;
    }

    /** Does the ground drop away faster than a free flight would? */
    _lip() {
        const p = this.position, v = this.velocity, T = this.terrain;
        const y = T.heightAt(p.x, p.z);
        const r = (y - T.heightAt(p.x - v.x * 0.1, p.z - v.z * 0.1)) / 0.1;
        const t = LIP_LOOK_S, u = 0.12;   // u: it must be falling away already
        if (y + r * t - 0.5 * GRAVITY * t * t - T.heightAt(p.x + v.x * t, p.z + v.z * t) < LIP_GAP_M) return false;
        if (y + r * u - 0.5 * GRAVITY * u * u - T.heightAt(p.x + v.x * u, p.z + v.z * u) < 0.02) return false;
        this.vertVel = r + LIP_POP;
        return true;
    }

    /**
     * ARCHITECTURE.md §2 names this member `yaw` — "radians, the figure's
     * facing; readable and writable" — and the comparison harness poses the
     * character through `SNOWFLOW.character`. Internally the field is `facing`,
     * which is the reference's name and the one every consumer in this port
     * already reads, so the contract is satisfied with an alias rather than by
     * renaming and touching five files. Deliberately not wrapped, exactly like
     * `facing`: a pose that writes 3*PI must not snap the figure round the
     * short way on the next `angleDamp`.
     * @returns {number}
     */
    get yaw() {
        return this.facing;
    }

    set yaw(v) {
        this.facing = v;
    }

    /**
     * [LANE R] Max pools = the base progression writes (`_applyLevelStats`
     * assigns through the setter) × the reward multiplier (boons, relics,
     * shop ranks, Driftmarks). Rounded like the base, so the HUD's "x / max"
     * stays a whole number. Identity while `mods` is null.
     * @returns {number}
     */
    get healthMax() {
        const m = this.mods;
        return m === null ? this._healthMaxBase : Math.round(this._healthMaxBase * m.maxHp);
    }

    set healthMax(v) {
        this._healthMaxBase = v;
    }

    /** @returns {number} see `healthMax` */
    get manaMax() {
        const m = this.mods;
        return m === null ? this._manaMaxBase : Math.round(this._manaMaxBase * m.maxMana);
    }

    set manaMax(v) {
        this._manaMaxBase = v;
    }

    /**
     * @param {number} dt
     * @param {import("../core/camera.js").CameraRig} rig
     * @returns {void}
     */
    update(dt, rig) {
        // SUBSTEPS below 30 fps. The step used to be CLAMPED to 1/30 instead,
        // so on a slow machine the player moved in slow motion while every
        // enemy (which integrates the whole dt) did not: at 17 fps, 57% speed
        // against full-speed attackers. At 30 fps and above this is one step
        // of the frame's own dt, exactly as before.
        const n = Math.max(1, Math.ceil(dt * 30 - 1e-6));
        if (n === 1) { this._update(dt, rig); return; }
        const h = dt / n;
        let landed = false, footfall = false, dodged = false, clean = false, impact = 0;
        for (let i = 0; i < n; i++) {
            this._update(h, rig);
            // One-frame edges belong to the FRAME, not to the last substep.
            if (this.cleanLand) clean = true;
            if (this.landed) { landed = true; impact = this.landImpact; }
            if (this.footfall) footfall = true;
            if (this.dodged) dodged = true;
        }
        if (landed) { this.landed = true; this.landImpact = impact; }
        if (footfall) this.footfall = true;
        if (clean) this.cleanLand = true;
        if (dodged) this.dodged = true;
    }

    /** One integration step. @param {number} h seconds, at most 1/30 */
    _update(h, rig) {

        // Mana ticks back on the integration step (placeholder rate — see the
        // combat-resources block in the constructor).
        this.mana = Math.min(this.manaMax, this.mana + this.manaRegen *
            (this.mods === null ? 1 : this.mods.manaRegen) * h);   // [LANE R] Warm Hands

        this.prevVelocity.copy(this.velocity);
        // Re-read every frame: the harness pins `input.surf` with a getter and a
        // cached local would never see it (ARCHITECTURE.md §2).
        this.surfActive = input.surf;

        // Ease the surf blend — entering and exiting are transitions, not
        // switches, and the two directions are deliberately different rates.
        this.surf = expDamp(this.surf, this.surfActive ? 1 : 0, this.surfActive ? 2.6 : 3.4, h);

        // One-frame edge; every consumer gates on it, so it must be cleared
        // before anything can set it this frame.
        this.landed = false;
        this.cleanLand = false;
        if (this._lipT > 0) this._lipT -= h;
        if (this._jumpBuf > 0) this._jumpBuf -= h;
        const pressed = input.jumpPressed;
        const off = !this.airborne || this._lipT > 0;
        if (pressed && !off) this._jumpBuf = JUMP_BUFFER_S;

        // TAKE-OFF. Ground only. Off the board it is a SURF OLLIE — higher and
        // faster than the walk jump, carrying the carve's horizontal velocity
        // through the air. (Owner decision 2026-08-04, reversing the earlier
        // hard block on jumping out of a carve.)
        if (off && (pressed || (this._jumpBuf > 0 && input.jump))) {
            this.takeOff(JUMP_VEL * (1 + (OLLIE_MULT - 1) * this.surf) *
                // [LANE R] Dune Runner — the surf ollie only, blended like OLLIE_MULT.
                (this.mods === null ? 1 : 1 + (this.mods.surfJumpVel - 1) * this.surf));
            this._lipT = 0;
            this._jumpBuf = 0;
            this.thrown = false;
        }

        rig.getFlatForward(_fwd);
        rig.getFlatRight(_right);
        this._dodge(h);

        // Airborne on the board (the ollie), `_surfAirStep` carries the carve's
        // momentum untouched; airborne off it, `_walkStep` runs and scales
        // itself by AIR_CONTROL.
        if (this.dodgeT > 0 && this.surf <= 0.5) {
            const v = DODGE_END + (DODGE_SPEED - DODGE_END) * (this.dodgeT / DODGE_S);
            this.velocity.x = this._dodgeX * v;
            this.velocity.z = this._dodgeZ * v;
        } else if (this.surf > 0.5) {
            if (this.airborne) this._surfAirStep(h, rig);
            else this._surfStep(h, rig);
        } else {
            this._walkStep(h);
        }

        if (this.surf <= 0.5) this.flow = Math.max(0, this.flow - h);
        else if (!this.airborne && h > 0 && this.speed > LIP_SPEED && input.moveZ >= 0 &&
            this.lockYaw === null && !this.planted && this._lip()) {
            this.airborne = true;
            this.thrown = true;
            this.airTime = 0;
            this._jumpCut = true;            // no key is held: nothing to cut
            this._lipT = LIP_GRACE_S;
        }

        // ---------------------------------------------------- integrate + snap
        const y0 = this.airborne ? this.terrain.heightAt(this.position.x, this.position.z) : 0;
        this.position.x += this.velocity.x * h;
        this.position.z += this.velocity.z * h;

        this.groundY = this.terrain.heightAt(this.position.x, this.position.z);
        this.terrain.normalAt(this.position.x, this.position.z, this.groundNormal);

        if (this.airborne) {
            // Variable height: releasing SPACE on the way up clips the rest of
            // the rise. Latched, so it can only ever cost one multiplication.
            if (!input.jump && this.vertVel > 0 && !this._jumpCut) {
                this.vertVel *= JUMP_CUT;
                this._jumpCut = true;
            }

            this.vertVel -= GRAVITY * h;
            // A true arc: the ground moves under it.
            this.airHeight += this.vertVel * h - (this.groundY - y0);
            this.airTime += h;

            // The descent test is `vertVel <= 0`, not just `airHeight <= 0`.
            // With `S.freezeTime` the step `h` is exactly 0, so `airHeight` never
            // leaves 0 on the take-off frame — without the velocity term the
            // character would "land" the instant it jumped, every frozen frame,
            // firing a landing brush and a spray burst on each one.
            // Falling is measured against the ground, which may be falling too.
            const vRel = this.vertVel - this._rise();
            if (this.airHeight < 0 && vRel > 0) this.airHeight = 0;
            if (this.airHeight <= 0 && vRel <= 0) {
                this.airHeight = 0;
                this.landed = true;
                this.landImpact = clamp(-vRel / (LAND_REF * (1 + 0.5 * this.surf)), 0, 1);
                this.leapAir = this.airTime;
                // Down the far side of a crest: the fall becomes speed.
                if (this.surf > 0.5 && this.airTime > LEAP_MIN_S && this.vertVel - vRel < -1.5) {
                    this.cleanLand = true;
                    this.flow = Math.min(1, this.flow + LEAP_FLOW * Math.min(1, this.airTime));
                }
                this.thrown = false;
                this._lipT = 0;
                this.airborne = false;
                this.vertVel = 0;
                this.airTime = 0;
                this._jumpCut = false;
                this.position.y = this.groundY;
            } else {
                // Exact, not damped: the arc is the point, and smoothing it
                // would cost apex height and blur the take-off.
                this.position.y = this.groundY + this.airHeight;
            }
        } else {
            // Snap with a little softness, so micro-ripples do not jitter the rig.
            this.position.y = expDamp(this.position.y, this.groundY, 26, h);
        }

        // --------------------------------------------------------- bookkeeping
        this.speed = Math.hypot(this.velocity.x, this.velocity.z);
        this.speed01 = clamp(this.speed / SURF_MAX, 0, 1);

        // `S.freezeTime` makes dt — and therefore h — exactly 0, and with the
        // step frozen the velocity delta is exactly 0 too, so this division is
        // 0/0 = NaN on the freeze frame. The NaN is not local: it reaches
        // `lean` and `carve` through `leanWant` below (expDamp cannot repair it
        // — `target + (cur - target) * 1` is NaN when the target is), then
        // `rig.roll` and the camera quaternion, and the whole frame stops
        // rasterising. It is also STICKY — unfreezing never clears it, because
        // every consumer now damps toward a value that is already NaN.
        //
        // Over a zero-length step the acceleration is undefined, and the value
        // that makes freezing a no-op is the one the last real step measured:
        // `figure` and the fur droop read `acceleration` directly, undamped, so
        // zeroing it would visibly change the pose at the instant of the freeze.
        // Holding it means the frozen frame is the running frame.
        //
        // The WebGPU reference has the identical division (reference
        // `src/character/controller.js:142-143`) and the identical failure —
        // measured on https://snowflow-lilac.vercel.app/, where setting
        // `S.freezeTime` drops the frame to a mean of 1.5/255 with
        // `character.acceleration` reading NaN. This is a port-side fix to a
        // shared defect, not a divergence from a working reference behaviour.
        if (h > 0) {
            this.acceleration.x = (this.velocity.x - this.prevVelocity.x) / h;
            this.acceleration.z = (this.velocity.z - this.prevVelocity.z) / h;
        }

        // Lateral acceleration -> lean. Project accel onto the character's right.
        // PORT FRAME: right = (cos f, 0, sin f).
        const rx = Math.cos(this.facing);
        const rz = Math.sin(this.facing);
        const latAcc = this.acceleration.x * rx + this.acceleration.z * rz;
        const leanWant = clamp(latAcc / 26, -1, 1) * (0.35 + 0.65 * this.surf);
        this.lean = expDamp(this.lean, leanWant, 6.5, h);
        this.carve = expDamp(this.carve, leanWant, 9, h);

        this.streak01 = this.surf * clamp((this.speed - 7) / 11, 0, 1);

        this._gait(h);
    }

    /**
     * Dodge clocks and the take-off edge. The direction is the stick's, camera
     * relative; with no stick it is a step BACK from the view, which under a
     * lock is away from the target.
     * @param {number} h @returns {void}
     */
    _dodge(h) {
        this.dodged = false;
        if (h <= 0) return;
        if (this.dodgeT > 0) this.dodgeT = Math.max(0, this.dodgeT - h);
        if (this.iframeT > 0) this.iframeT = Math.max(0, this.iframeT - h);
        if (this.dodgeCd > 0) this.dodgeCd = Math.max(0, this.dodgeCd - h);
        if (this.slipT > 0) this.slipT = Math.max(0, this.slipT - h);
        if (this.slipped) {
            this.slipped = false;
            if (!this._slipPaid) {
                this._slipPaid = true;       // one reward per dodge
                this.slipT = SLIP_S;
                this.slipPulse = (this.slipPulse + 1) & 0xffff;
                this.mana = Math.min(this.manaMax, this.mana + SLIP_MANA);
            }
        }
        if (!input.dodgePressed || this.dodgeCd > 0) return;
        let x = _fwd.x * input.moveZ + _right.x * input.moveX;
        let z = _fwd.z * input.moveZ + _right.z * input.moveX;
        let l = Math.hypot(x, z);
        if (this.surf > 0.5) {
            // Off the edge, sideways to travel: the stick picks the side, and
            // without one the board goes the way it is already leaning.
            const rx = Math.cos(this.facing), rz = Math.sin(this.facing);
            const side = l > 0.01 ? x * rx + z * rz : this.lean;
            const k = side < 0 ? -1 : 1;
            this.velocity.x += rx * k * DODGE_SURF;
            this.velocity.z += rz * k * DODGE_SURF;
            x = rx * k; z = rz * k;
        } else {
            if (l <= 0.01) { x = -_fwd.x; z = -_fwd.z; l = 1; }
            x /= l; z /= l;
            this.facing = Math.atan2(x, -z);
        }
        this._dodgeX = x;
        this._dodgeZ = z;
        this.dodgeT = DODGE_S;
        this.iframeT = DODGE_IFRAME_S;
        this.dodgeCd = DODGE_CD_S;
        this.dodged = true;
        this._slipPaid = false;
    }

    _walkStep(h) {
        const maxSpeed = input.sprint ? RUN_SPEED : WALK_SPEED;
        // Exactly 1 on the ground, so every grounded number below is unchanged.
        const air = this.airborne ? AIR_CONTROL : 1;

        _wish.set(
            _fwd.x * input.moveZ + _right.x * input.moveX,
            0,
            _fwd.z * input.moveZ + _right.z * input.moveX
        );

        const wishLen = Math.hypot(_wish.x, _wish.z);
        if (wishLen > 0.001) {
            _wish.x = (_wish.x / wishLen) * maxSpeed;
            _wish.z = (_wish.z / wishLen) * maxSpeed;

            const a = WALK_ACCEL * air * h;
            this.velocity.x += clamp(_wish.x - this.velocity.x, -a, a);
            this.velocity.z += clamp(_wish.z - this.velocity.z, -a, a);

            // Face the direction of travel, eased. Slower in the air, where a
            // body has nothing to turn against — an 11/s yaw mid-flight lets the
            // player pirouette on the way up.
            // PORT FRAME: the inverse of forward = (sin f, 0, -cos f).
            const want = Math.atan2(_wish.x, -_wish.z);
            this.facing = angleDamp(this.facing, want, this.airborne ? 3.2 : 11, h);
        } else {
            // Air drag, not braking: releasing the stick mid-flight should not
            // stop the character dead over the take-off point.
            const d = WALK_DECEL * air * h;
            const s = Math.hypot(this.velocity.x, this.velocity.z);
            if (s > 0.0001) {
                const k = Math.max(0, s - d) / s;
                this.velocity.x *= k;
                this.velocity.z *= k;
            }
        }
    }

    _surfStep(h, rig) {
        // Steer from the mouse (camera yaw drift) plus explicit A/D.
        const locked = this.lockYaw !== null;
        const steer = this._surfSteer(rig);
        this.facing += steer * SURF_TURN * (locked ? LOCK_TURN : 1) * h;

        // Camera shake, and only from the one thing that earns it: an edge loaded
        // up at speed. Added as a RATE rather than an impulse, so it reaches an
        // equilibrium against the rig's own decay — a hard carve at top speed
        // settles around 0.4 trauma, a couple of centimetres of rig movement.
        const load = Math.abs(steer) * (this.speed / SURF_MAX);
        if (load > 0.25) rig.addTrauma((load - 0.25) * 1.35 * h);

        // PORT FRAME: forward = (sin f, 0, -cos f).
        const fx = Math.sin(this.facing);
        const fz = -Math.cos(this.facing);

        // Slope: heading downhill adds speed, uphill scrubs it. The ground
        // normal is (-dH/dx, 1, -dH/dz) normalised (heightfield.js normalAt —
        // the y = H(x, z) identity), so its horizontal part points DOWN the
        // fall line and `n . forward` is POSITIVE heading downhill: the gain is
        // +(n . f), no minus.
        //
        // [F2 2026-10-04] From its first commit (8707c4d0) the port wrote
        // `-(n . f) * 26` here, which braked every descent and drove every
        // climb. Measured on the real ground (f2_slope_node.mjs) and in the
        // live game (f2_slope_live.py), from rest over 2 s, mean speed Cold
        // down 6.18 / flat 8.67 / up 10.24 m/s. That one sign was the root of
        // the band-aids around it: the owner's "goes BACKWARDS / pulls me back"
        // (2026-08-13, "headings 180/225 from spawn" — both DOWNHILL there,
        // grade -0.37 / -0.63 over 10 m) and Sand "cannot START" (2026-08-20,
        // the ride +X from the spawn shrine, which FALLS 0.375 over its first
        // 10 m). See SURF_THRUST_FLOOR for what the floor became.
        this.terrain.normalAt(this.position.x, this.position.z, _n);
        const slopeAssist = (_n.x * fx + _n.z * fz) * SURF_SLOPE;

        let thrust = SURF_THRUST + slopeAssist;
        if (input.moveZ < 0 && !locked) {
            // Pull back to scrub speed. The edge is dug in, so a descent's
            // gain is not added while scrubbing: with it, S held on a 0.25
            // downhill nets +3.7 m/s^2 and the board never slows (measured,
            // f2_slope_node.mjs PULLBACK). A climb's loss still adds to it.
            thrust = SURF_THRUST + (slopeAssist < 0 ? slopeAssist : 0) - 14;
        } else {
            // The climb governor (see SURF_THRUST_FLOOR), on forward speed.
            const vf = this.velocity.x * fx + this.velocity.z * fz;
            const floor = SURF_THRUST_FLOOR * (1 - vf / SURF_CRAWL);
            if (thrust < floor) thrust = floor;
            // Flow: spent on what the climb is short of, earned going down.
            if (slopeAssist < 0 && this.flow > 0) {
                const need = 0.02 * SURF_DRAG * vf * vf + 0.9 + 1.5 - thrust;
                if (need > 0 && vf > 5) {
                    thrust += need;
                    this.flow = Math.max(0, this.flow - need * h / FLOW_DV);
                }
            } else if (slopeAssist > 1.5 && vf > SURF_MAX * 0.85) {
                this.flow = Math.min(1, this.flow + slopeAssist * FLOW_FILL * h);
            }
        }
        this.flow = Math.max(0, this.flow - (input.moveZ < 0 ? 0.6 : FLOW_FADE) * h);

        this.velocity.x += fx * thrust * h;
        this.velocity.z += fz * thrust * h;

        // Lateral grip: kill sideways velocity, but not entirely — the residual
        // is what reads as a drift when the turn is overcooked.
        // PORT FRAME: right = (cos f, 0, sin f).
        const rx = Math.cos(this.facing);
        const rz = Math.sin(this.facing);
        const lat = this.velocity.x * rx + this.velocity.z * rz;
        // A dodge slides on a flat board: no edge, so the burst carries.
        const grip = this.dodgeT > 0 ? 0 : Math.min(1, SURF_GRIP * h);
        this.velocity.x -= rx * lat * grip;
        this.velocity.z -= rz * lat * grip;

        // Quadratic drag -> a natural terminal speed.
        const s = Math.hypot(this.velocity.x, this.velocity.z);
        if (s > 0.0001) {
            const drag = SURF_DRAG * s * s * 0.02 + 0.9;
            const k = Math.max(0, s - drag * h) / s;
            this.velocity.x *= k;
            this.velocity.z *= k;
        }
        // [LANE R] the cap IS the flat-ground top speed (see SURF_MAX), so the
        // reward multiplier (Sandstep, Keel, Driftmarks) scales exactly it.
        const smax = SURF_MAX * (this.mods === null ? 1 : this.mods.surfSpeed) * (1 + FLOW_OVER * this.flow);
        if (s > smax && this.dodgeT <= 0) {
            const k = smax / s;
            this.velocity.x *= k;
            this.velocity.z *= k;
        }

        // A driven carve never moves BACKWARD along its own facing — an edged
        // board digs in rather than sliding back down the hill. Since the
        // slope sign fix [F2 2026-10-04] this is a GUARD, not the fix: the
        // climb governor keeps the drive positive below SURF_CRAWL, so no
        // grade reverses the carve, and f2_slope_node.mjs prints IDENTICAL
        // output with and without this block (every realm, every site, the
        // spawn fan, the 75 s owner ride). It stays because removing BOTH it
        // and the governor slides the carve back down a face (Cold -7.35 m,
        // Sand -1.57 m from spawn) — the owner's 2026-08-13 bug, which was the
        // inverted slope term reversing the carve on the DOWNHILL headings
        // 180/225 from spawn. It removes exactly the negative-forward
        // component and only while the input drives forward: the pull-back
        // scrub (moveZ < 0) keeps its full braking authority, and any carve
        // with positive forward speed is bit-for-bit untouched.
        if (input.moveZ >= 0 || locked) {
            const fwd = this.velocity.x * fx + this.velocity.z * fz;
            if (fwd < 0) {
                this.velocity.x -= fx * fwd;
                this.velocity.z -= fz * fwd;
            }
        }
    }

    /**
     * The ollie's flight — airborne with the board still under the feet.
     *
     * The horizontal velocity vector is deliberately NOT touched: no thrust
     * (nothing to push against), no lateral grip (no edge in the snow), no
     * drag — the carve's speed at take-off is the speed at landing, which is
     * what "continues the effect" means. The only authority left is a sliver
     * of the surf turn rate (AIR_CONTROL, the same fraction the walk jump
     * uses) so the arc is committed rather than steerable. Landing with RMB
     * still held drops straight back into `_surfStep`, whose grip then
     * resolves any facing/velocity mismatch the air turn built up — the same
     * drift mechanic an overcooked grounded carve already uses.
     */
    _surfAirStep(h, rig) {
        this.facing += this._surfSteer(rig) * SURF_TURN * AIR_CONTROL * h;
    }

    /**
     * Board steering, -1..1. Free: the camera leads and A/D lean on it. LOCKED:
     * the camera belongs to the target, so following it would drive the board
     * straight into the enemy; the stick names a heading on screen instead (A/D
     * circle the target, W closes, S breaks away) and no stick holds the line.
     */
    _surfSteer(rig) {
        if (this.lockYaw === null) {
            return clamp(
                input.moveX * 0.85 + angleDelta(this.facing, rig.yaw) * 1.25,
                -1, 1);
        }
        if (!input.moving) { this._orbitR = 0; return 0; }
        // Off the target's true bearing, not the camera's eased one.
        const d = Math.max(this.lockDist, 1);
        const bx = Math.sin(this.lockYaw), bz = -Math.cos(this.lockYaw);
        const stick = Math.atan2(input.moveX, input.moveZ);
        let want = this.lockYaw + stick;
        if (Math.abs(input.moveZ) < 0.3) {
            // Pure A/D holds the radius it started at. A tangent alone always
            // spirals out, because the board's own drift points outward.
            if (this._orbitR === 0) this._orbitR = clamp(d, ORBIT_MIN, ORBIT_MAX);
            want -= Math.sign(input.moveX) * clamp((d - this._orbitR) * 0.1, -0.5, 0.7);
        } else this._orbitR = 0;
        // Lead the turn by the rate the bearing itself is swinging.
        const swing = (this.velocity.x * -bz + this.velocity.z * bx) / d;
        return clamp(angleDelta(this.facing, want) * 1.9 -
            swing / (SURF_TURN * LOCK_TURN), -1, 1);
    }

    /**
     * Distance-driven gait. Phase advances with ground TRAVELLED, not with time,
     * which is what keeps feet planted instead of sliding: stride length and
     * ground speed become the same number by construction, at any frame rate.
     */
    _gait(h) {
        this.footfall = false;
        this.rolled = false;
        // `castWave` is set by the spell system AFTER meshChar's update in
        // the frame, so the mesh consumes-and-clears it a frame later in
        // _step; clearing it here would eat it before it was ever seen.
        // Only the legacy path (no mesh gait) clears it unconsumed.
        if (!this.clipGait) this.castWave = false;

        // Feet stay on the board while surfing — and for the run-out afterwards.
        // The surf blend eases to zero in a fifth of a second, but the momentum
        // takes two thirds of one to bleed off, and in between the character is
        // travelling at nineteen metres a second. A distance-driven gait answered
        // that with a twelve-hertz cadence and the legs blurred. A sprint is the
        // fastest anyone walks; above it, glide.
        // Airborne there is no gait at all — nothing to step on. This is the ONE
        // flag the figure and the contact system both read, so gating it here
        // gates the pose and the footprints from a single decision.
        this.stepping =
            !this.airborne && this.surf <= 0.5 && this.speed <= RUN_SPEED * 1.2;
        if (!this.stepping) {
            this.gaitPhase = 0;
            return;
        }

        // The mesh rider owns the footstep clock: its clips' measured plant
        // phases emit the footfall events (meshChar._emitFootfalls), so the
        // distance-driven clock below would double-fire every step. `stepping`
        // above stays live — it is the shared is-the-gait-running gate.
        if (this.clipGait) {
            this.gaitPhase = 0;
            return;
        }

        const dist = this.speed * h;
        const stride = STRIDE_BASE * (0.72 + 0.28 * Math.min(1, this.speed / RUN_SPEED));
        const prev = this.gaitPhase;
        this.gaitPhase = (this.gaitPhase + dist / stride) % 1;   // <- the whole point

        if (this.speed < 0.15) return;

        // Two plants per cycle, at phase 0.0 and 0.5.
        const crossed = (prev < 0.5 && this.gaitPhase >= 0.5) || this.gaitPhase < prev;
        if (!crossed) return;

        this.footfall = true;
        this.footIndex = this.gaitPhase < 0.5 ? 0 : 1;
        this.footImpact = clamp(0.35 + this.speed / RUN_SPEED, 0, 1.3);

        // Offset the plant to the correct side of the body.
        // PORT FRAME: right = (cos f, 0, sin f).
        const side = this.footIndex === 0 ? -0.17 : 0.17;
        const rx = Math.cos(this.facing);
        const rz = Math.sin(this.facing);
        this.footPos.set(
            this.position.x + rx * side,
            this.position.y,
            this.position.z + rz * side
        );
    }
}

// ------------------------------------------------------------------ helpers

/** Shortest signed delta from a to b, wrapped to [-PI, PI]. */
export function angleDelta(a, b) {
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
}

/** Framerate-independent easing across the shortest arc. */
export function angleDamp(cur, target, rate, dt) {
    return cur + angleDelta(cur, target) * (1 - Math.exp(-rate * dt));
}
