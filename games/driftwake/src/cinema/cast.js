/**
 * THE CAST [M8 SCENES]: the people of the story, seen at last.
 *
 * The Echo and three fallen Wakecasters stand in the world as wake-light. They
 * wear the rider's own rigged mesh and clips (they were riders too), so nothing
 * new is loaded: each has its own skeleton copy, tint, height, cut of cloak and
 * way of standing. A figure costs two skinned draws and a cloak, only while it
 * is on screen.
 *
 *   ctx.cast.place(id, x, z, {pose, face, form})   stand here (moves if placed)
 *   ctx.cast.ride(id, pathFn)    surf; pathFn(t, out) writes out.x / out.z and
 *                                returns false when the ride is over. Without
 *                                one the spirit rides at the player's shoulder.
 *   ctx.cast.remove(id, now)     dissolve (or vanish at once)
 *   ctx.cast.near(id)            metres to the player, Infinity when absent
 *   ctx.cast.pose(id, name)      stand | look | shift | bow | offer | kneel | cast
 *   ctx.cast.available           false until the rider's mesh is in (and in Node)
 *
 * `face`: radians, "player" (keeps looking at them) or {x, z}.
 * Placed figures are not saved; whoever placed them places them again.
 */

import * as THREE from "three";
import { clone as cloneRig } from "../../assets/vendor/three/examples/jsm/utils/SkeletonUtils.js";
import { S } from "../core/settings.js";
import { shader } from "../core/glsl.js";
import { bearingRad } from "../core/bearing.js";
import { emissionGain } from "../shaders/worldact.glsl.js";
import {
    CROWD_MAX, TRAIL_N, TRAIL_SLOTS, bodyVertex, bodyDepthFragment, bodyFragment,
    cloakVertex, cloakFragment, trailVertex, trailFragment,
} from "./spirit.glsl.js";

const SCALE = 0.97, TALL = 1.90;
/** Display-unit strength of the figures' light. */
const GAIN = 0.62;
const TRAIL_STEP = 0.55, TRAIL_LIFE = 2.6;

/**
 * cloak: [length m, wrap rad, flare m, split, shift rad, hem tatter, shoulder m]
 * stance: small standing rotations, so no two hold themselves alike.
 */
export const CAST = {
    echo: { name: "The Echo", realm: "", tint: [0.70, 0.90, 1.0], scale: 1.04, torn: 0.85, deep: 0.42,
        cloak: [1.46, 3.5, 0.42, 0, 0, 0.30, 0.24], stance: { spine: -0.03, head: 0.06, arms: 0.02 } },
    sera: { name: "Sera", realm: "cold", tint: [0.34, 0.86, 0.94], scale: 0.95, torn: 0.45,
        cloak: [0.92, 1.9, 0.30, 0, 0.75, 0.22, 0.20], stance: { spine: -0.05, head: -0.05, arms: 0.10 } },
    idris: { name: "Idris", realm: "sand", tint: [1.0, 0.56, 0.16], scale: 1.09, torn: 0.55, deep: 0.40,
        cloak: [1.62, 4.3, 0.56, 0, 0, 0.12, 0.31], stance: { spine: 0.13, head: 0.10, arms: -0.02 } },
    maren: { name: "Maren", realm: "ash", tint: [1.0, 0.36, 0.17], scale: 0.99, torn: 0.65,
        cloak: [1.20, 2.6, 0.34, 1, 0, 0.26, 0.27], stance: { spine: 0.02, head: 0.0, arms: 0.16 } },
};
export const CAST_IDS = Object.keys(CAST);

const POSES = {
    stand: ["weightshift", 0, 0, 0], look: ["lookaround", 0, 0, 0], shift: ["weightshift", 0, 0, 0],
    bow: ["weightshift", 1, 0, 0], offer: ["weightshift", 0, 1, 0], kneel: ["weightshift", 0.45, 0, 1],
    cast: ["cast", 0, 0, 0], ride: ["skate", 0, 0, 0],
};
/** The upright middle of each idle clip; the ends drop back into a guard. */
const STILL = { weightshift: [3.0, 7.2], lookaround: [2.4, 5.6] };
const CLIPS = ["idle", "lookaround", "weightshift", "cast", "skate"];
const BONES = ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head", "LeftUpLeg", "LeftLeg", "RightUpLeg", "RightLeg",
    "LeftFoot", "RightFoot", "LeftArm", "LeftForeArm", "RightArm", "RightForeArm"];

/** Loosened by the walk's own hanging arms: every standing clip is a fighting stance. */
const ARMS = ["LeftShoulder", "LeftArm", "LeftForeArm", "LeftHand", "RightShoulder", "RightArm", "RightForeArm", "RightHand"];

const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _v = new THREE.Vector3();
const _out = { x: 0, z: 0 };
const TAU = Math.PI * 2;
const wrap = (a) => a - Math.round(a / TAU) * TAU;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const len2 = (x, z) => Math.sqrt(x * x + z * z);
const damp = (from, to, rate, dt) => to + (from - to) * Math.exp(-rate * dt);
function addRot(b, x, y, z) { b.quaternion.multiply(_q.setFromEuler(_e.set(x, y, z))); }

class Actor {
    constructor(id, i) {
        this.id = id; this.i = i; this.def = CAST[id];
        this.mode = "off";          // off | place | ride
        this.x = 0; this.y = 0; this.z = 0; this.facing = 0;
        this.vx = 0; this.vz = 0; this.speed = 0; this.lean = 0;
        this.form = 0; this.want = 0; this.rate = 0.9;
        this.poseName = "stand"; this.bow = 0; this.arm = 0; this.kneel = 0; this.surf = 0;
        this.face = null; this.look = 0;
        this.t = 0; this.path = null; this.alpha = 1;
        /** A scene may lift a figure off the ground or hold it there. */
        this.lift = 0;
        this.crowd = 1;
        // trail ring
        this.tn = 0; this.tAlong = 0; this.tx = 0; this.tz = 0; this.trail = 0;
        this.w = {};
        for (const c of CLIPS) this.w[c] = c === "idle" ? 1 : 0;
    }
}

export class Cast {
    /** @param {any} ctx */
    constructor(ctx) {
        this.ctx = ctx;
        this.available = false;
        this.clock = 0;
        this.actors = {};
        this.list = [];
        for (let i = 0; i < CAST_IDS.length; i++) {
            const a = new Actor(CAST_IDS[i], i);
            this.actors[a.id] = a;
            this.list.push(a);
        }
        this._gain = { value: 1 };
        this._ages = new Float32Array(TRAIL_N * TRAIL_SLOTS);
        this.stats = { placed: 0, rides: 0, removed: 0, drawn: 0 };
        ctx.cast = this;
    }

    /**
     * Build the figures from the loaded rider. Before the warm-up, so every
     * program links behind the boot screen.
     * @param {{meshChar:any, sky:any, lights?:any, scene:any, terrain:any, character:any}} d
     */
    attach(d) {
        if (this.available || !d.meshChar || !d.meshChar.mesh) return false;
        this.d = d;
        const mc = d.meshChar, src = mc.mesh.geometry;
        const base = Object.assign({}, mc.globals, d.sky.uniforms, { uGain: this._gain });
        const mat = (vs, fs, u, over) => new THREE.RawShaderMaterial(Object.assign({
            glslVersion: THREE.GLSL3, vertexShader: shader(vs), fragmentShader: shader(fs),
            uniforms: Object.assign({}, base, u), transparent: true, depthTest: true, depthWrite: false,
            blending: THREE.NormalBlending, premultipliedAlpha: true,
        }, over));
        const add = (geo, m, order, name) => {
            const o = new THREE.Mesh(geo, m);
            o.name = name; o.frustumCulled = false; o.matrixAutoUpdate = false; o.renderOrder = order;
            o.raycast = () => {};
            d.scene.add(o);
            return o;
        };
        const cloakGeo = cloakLattice(22, 16);
        this.trailTints = [];
        const rest = hanging(mc._acts.find((q) => q && q.getClip().name === "walk").getClip());
        for (const a of this.list) {
            const C = a.def;
            const root = new THREE.Group();
            root.rotation.order = "YXZ";
            root.scale.setScalar(SCALE * C.scale);
            const rig = cloneRig(mc.root.children[0]);
            root.add(rig);
            let sk = null;
            rig.traverse((o) => { if (!sk && o.isSkinnedMesh) sk = o; });
            sk.visible = false;
            a.root = root; a.skeleton = sk.skeleton;
            if (a.skeleton.boneTexture === null) a.skeleton.computeBoneTexture();
            a.bones = {};
            for (const n of BONES.concat(ARMS)) a.bones[n] = a.skeleton.bones.find((b) => b.name.endsWith(n));
            a.mixer = new THREE.AnimationMixer(rig);
            a.acts = {};
            for (const n of CLIPS) {
                const act = mc._acts.find((q) => q && q.getClip().name === n);
                if (!act) continue;
                const k = a.mixer.clipAction(act.getClip());
                k.play();
                k.time = (a.i * 2.7) % act.getClip().duration;
                k.setEffectiveWeight(n === "idle" ? 1 : 0);
                if (n === "cast") { k.setLoop(THREE.LoopOnce, 1); k.clampWhenFinished = true; }
                a.acts[n] = k;
            }
            a.ease = rest;
            a.touched = BONES.concat(ARMS).map((n) => a.bones[n]);
            a.clean = a.touched.map((b) => b.quaternion.clone());
            a.hips = a.bones.Hips.position.clone();
            // Stands in for the rider's own object so the surf stance is his, exactly.
            a.surfRig = { pose: Object.assign({}, mc.pose, { stanceYaw: mc.pose.stanceYaw * (1 + a.i * 0.12) }),
                _bones: a.bones, _hipsUnit: mc._hipsUnit, _acts: {}, _weights: {}, _castClip: -1 };
            a.motion = { lean: 0, carve: 0, speed01: 0, airborne: false };
            a.u = {
                uFoot: { value: new THREE.Vector4(0, 0, 0, TALL * SCALE * C.scale) },
                uTint: { value: new THREE.Vector3().fromArray(C.tint) },
                uLife: { value: new THREE.Vector4(1, C.torn, 0, 1) },
                uWind: { value: new THREE.Vector3() },
                uDeep: { value: C.deep || 0.9 },
                uCrowd: { value: new Float32Array(CROWD_MAX * 4) },
            };
            a.u.uCrowd.value[3] = 1;
            const skin = { boneTexture: { value: a.skeleton.boneTexture }, bindMatrix: { value: sk.bindMatrix },
                baseColorMap: { value: mc._maps[0] } };
            const geo = shareInstanced(src);
            const cg = shareInstanced(cloakGeo);
            a.geo = geo; a.cloakGeo = cg;
            a.neck = new THREE.Vector3(); a.back = new THREE.Vector3(0, 0, 1);
            const k = C.cloak;
            const cu = Object.assign({}, a.u, {
                uNeck: { value: a.neck }, uBack: { value: a.back },
                uCut: { value: new THREE.Vector4(k[0] * C.scale, k[1], k[2], k[3]) },
                uCut2: { value: new THREE.Vector4(k[4], k[5], k[6], a.i * 5.3) },
            });
            a.meshes = [
                add(geo, mat(bodyVertex, bodyDepthFragment, a.u && Object.assign({}, a.u, skin),
                    { colorWrite: false, depthWrite: true, side: THREE.DoubleSide }), 4, "castDepth"),
                add(geo, mat(bodyVertex, bodyFragment, Object.assign({}, a.u, skin),
                    { depthFunc: THREE.LessEqualDepth, side: THREE.DoubleSide }), 5, "castBody"),
                add(cg, mat(cloakVertex, cloakFragment, cu, { side: THREE.DoubleSide }), 6, "castCloak"),
            ];
            this.trailTints.push(a.u.uTint.value);
        }
        this._trailData = new Float32Array(TRAIL_N * TRAIL_SLOTS * 2 * 4);
        const tex = new THREE.DataTexture(this._trailData, TRAIL_N, TRAIL_SLOTS * 2, THREE.RGBAFormat, THREE.FloatType);
        tex.internalFormat = "RGBA32F";
        tex.minFilter = tex.magFilter = THREE.NearestFilter;
        tex.generateMipmaps = false;
        this._trailTex = tex;
        this.trailMesh = add(trailLattice(), mat(trailVertex, trailFragment,
            { uTrail: { value: tex }, uTrailTint: { value: this.trailTints } }, { side: THREE.DoubleSide }), 3, "castTrail");
        this.available = true;
        // Stand them where the warm-up camera can see them; the first frame hides them.
        const c = d.character.position;
        for (const a of this.list) {
            a.x = c.x + 2 + a.i; a.z = c.z + 5; a.y = d.terrain.heightAt(a.x, a.z);
            a.form = 1; this._pose(a, 0); this._publish(a);
        }
        for (let s = 0; s < TRAIL_SLOTS; s++) this._mark(this.list[s], 1), this._mark(this.list[s], 1);
        tex.needsUpdate = true;
        return true;
    }

    get warmUpMeshes() {
        const o = [];
        for (const a of this.list) if (a.meshes) o.push(...a.meshes);
        if (this.trailMesh) o.push(this.trailMesh);
        return o;
    }

    // ---------------------------------------------------------------- the API

    /** @returns {boolean} */
    place(id, x, z, o) {
        const a = this.actors[id];
        if (!this.available || !a) return false;
        const fresh = a.mode === "off" || a.want === 0;
        a.mode = "place"; a.path = null;
        a.x = x; a.z = z; a.y = this.d.terrain.heightAt(x, z);
        a.vx = a.vz = a.speed = 0; a.lift = 0; a.alpha = 1; a.crowd = 1;
        a.want = 1; a.rate = 0.75;
        if (fresh) a.form = o && o.form !== undefined ? o.form : 0;
        this.face(id, o ? o.face : "player", true);
        this.pose(id, (o && o.pose) || "stand", true);
        this.stats.placed++;
        return true;
    }

    /** @param {((t:number, out:{x:number,z:number})=>any)|null} [pathFn] @returns {boolean} */
    ride(id, pathFn) {
        const a = this.actors[id];
        if (!this.available || !a) return false;
        const fresh = a.mode === "off" || a.want === 0;
        a.mode = "ride"; a.path = pathFn || null; a.t = 0;
        a.want = 1; a.rate = 1.4; a.poseName = "ride"; a.lift = 0; a.alpha = 1; a.crowd = 1;
        if (fresh) { a.form = 0; a.surf = 1; this._where(a, 0); a.x = _out.x; a.z = _out.z; a.tn = 0; }
        this.stats.rides++;
        return true;
    }

    remove(id, now) {
        const a = this.actors[id];
        if (!a || a.mode === "off") return false;
        a.want = 0; a.rate = 0.7;
        if (now) { a.form = 0; a.mode = "off"; }
        this.stats.removed++;
        return true;
    }

    near(id) {
        const a = this.actors[id];
        if (!this.available || !a || a.mode === "off" || a.want === 0) return Infinity;
        const c = this.d.character.position;
        return len2(a.x - c.x, a.z - c.z);
    }

    pose(id, name, snap) {
        const a = this.actors[id];
        if (!a || !POSES[name]) return false;
        a.poseName = name;
        if (name === "cast" && a.acts && a.acts.cast) a.acts.cast.reset().play();
        if (snap) {
            const p = POSES[name];
            a.bow = p[1]; a.arm = p[2]; a.kneel = p[3]; a.surf = name === "ride" ? 1 : 0;
            for (const c of CLIPS) a.w[c] = c === p[0] ? 1 : 0;
        }
        return true;
    }

    face(id, f, snap) {
        const a = this.actors[id];
        if (!a) return;
        a.face = f === undefined ? "player" : f;
        if (snap) { a.facing = this._faceAngle(a); a.look = 0; }
    }

    clear() { for (const a of this.list) { a.mode = "off"; a.form = 0; a.want = 0; a.tn = 0; } this._ages.fill(9); }

    // -------------------------------------------------------------- the frame

    _faceAngle(a) {
        const f = a.face;
        if (typeof f === "number") return f;
        const p = f && typeof f === "object" ? f : this.d.character.position;
        return Math.atan2(p.x - a.x, -(p.z - a.z));
    }

    /** Where a riding spirit is asked to be. */
    _where(a, dt) {
        const c = this.d.character;
        _out.x = a.x; _out.z = a.z;
        if (a.path) return a.path(a.t, _out, dt) !== false;
        const f = c.facing, sx = Math.cos(f), sz = Math.sin(f), side = a.i & 1 ? 1 : -1;
        const w = 4.4 + Math.sin(a.t * 0.6 + a.i) * 1.3, h = 2.6 + Math.sin(a.t * 0.37 + a.i * 2) * 2.2;
        _out.x = c.position.x + sx * w * side + Math.sin(f) * h;
        _out.z = c.position.z + sz * w * side - Math.cos(f) * h;
        return true;
    }

    /**
     * @param {number} dt seconds; 0 moves nothing (a figure out of use is still hidden)
     */
    update(dt) {
        if (!this.available) return;
        if (dt > 0) this.clock += dt;
        const g = emissionGain(GAIN, S);
        if (this._gain.value !== g) this._gain.value = g;
        let drawn = 0, lights = 0;
        for (let i = 0; i < this.list.length; i++) {
            const a = this.list[i];
            if (a.mode !== "off" && dt > 0) this._step(a, dt);
            const on = a.mode !== "off" && a.form > 0.002 && a.alpha > 0.01;
            if (a.meshes[0].visible !== on) for (let k = 0; k < a.meshes.length; k++) a.meshes[k].visible = on;
            if (!on) continue;
            drawn++;
            if (dt > 0) this._pose(a, dt);
            this._publish(a);
            const L = this.d.lights;
            if (L && dt > 0 && lights < 2 && a.crowd === 1) {
                const T = a.def.tint, k = a.form * a.alpha * (0.85 + 0.15 * Math.sin(this.clock * 2.1 + i));
                L.add(a.x, a.y + 1.1 + a.lift, a.z, 5.2, T[0], T[1], T[2], 3.4 * k);
                lights++;
            }
        }
        if (lights > 0) this._relight();
        this._trails(dt);
        this.stats.drawn = drawn;
    }

    /** The spells published this frame's lights already: publish again with ours. */
    _relight() {
        const s = this.d.spells, L = this.d.lights;
        L.commit();
        if (s && s._consumers) for (let i = 0; i < s._consumers.length; i++) L.apply(s._consumers[i]);
    }

    _step(a, dt) {
        a.t += dt;
        a.form = a.want > a.form ? Math.min(a.want, a.form + a.rate * dt) : Math.max(a.want, a.form - a.rate * dt);
        if (a.form <= 0 && a.want === 0) { a.mode = "off"; return; }
        const T = this.d.terrain;
        if (a.mode === "ride") {
            const px = a.x, pz = a.z;
            const more = this._where(a, dt);
            if (!more && a.want > 0) { a.want = 0; a.rate = 0.9; }
            const k = a.path ? 1 : 1 - Math.exp(-3.4 * dt);
            a.x += (_out.x - a.x) * k; a.z += (_out.z - a.z) * k;
            const vx = (a.x - px) / dt, vz = (a.z - pz) / dt;
            a.vx = damp(a.vx, vx, 9, dt); a.vz = damp(a.vz, vz, 9, dt);
            a.speed = len2(a.vx, a.vz);
            if (a.speed > 0.8) {
                const d = wrap(Math.atan2(a.vx, -a.vz) - a.facing), turn = d * Math.min(1, 7 * dt);
                a.facing = wrap(a.facing + turn);
                a.lean = damp(a.lean, clamp(turn / dt * 0.55, -1, 1), 4, dt);
            }
            a.y = damp(a.y, T.heightAt(a.x, a.z), 16, dt);
            const low = T.heightAt(a.x, a.z) - 0.05;
            if (a.y < low) a.y = low;
        } else {
            a.speed = 0; a.lean = damp(a.lean, 0, 4, dt);
            a.y = T.heightAt(a.x, a.z);
            const d = wrap(this._faceAngle(a) - a.facing);
            if (Math.abs(d) > 0.75) a.turning = true;
            if (a.turning) { a.facing = wrap(a.facing + clamp(d, -1.5 * dt, 1.5 * dt)); if (Math.abs(d) < 0.12) a.turning = false; }
            a.look = damp(a.look, clamp(wrap(this._faceAngle(a) - a.facing), -1.0, 1.0), 2.6, dt);
        }
    }

    _pose(a, dt) {
        const riding = a.mode === "ride" && a.speed > 1.5;
        const p = POSES[a.mode === "ride" ? (riding ? "ride" : "stand") : a.poseName] || POSES.stand;
        const r = 1 - Math.exp(-5 * dt);
        let sum = 0;
        for (let i = 0; i < CLIPS.length; i++) {
            const c = CLIPS[i];
            a.w[c] += ((c === p[0] ? 1 : 0) - a.w[c]) * r;
            sum += a.w[c];
        }
        // The weights always add to one: anything less blends toward the T.
        for (let i = 0; i < CLIPS.length; i++) if (a.acts[CLIPS[i]]) a.acts[CLIPS[i]].setEffectiveWeight(a.w[CLIPS[i]] / sum);
        const slow = 1 - Math.exp(-2.6 * dt);
        a.bow += (p[1] - a.bow) * slow; a.arm += (p[2] - a.arm) * slow; a.kneel += (p[3] - a.kneel) * slow;
        a.surf += ((riding ? 1 : 0) - a.surf) * r;
        // The mixer only writes what its clips changed, so the layer below is taken off first.
        const tb = a.touched, tc = a.clean;
        for (let i = 0; i < tb.length; i++) tb[i].quaternion.copy(tc[i]);
        a.bones.Hips.position.copy(a.hips);
        for (const n in STILL) {
            const w = STILL[n], span = w[1] - w[0], u = ((this.clock * 0.55 + a.i * 1.9) % (span * 2));
            if (a.acts[n]) a.acts[n].time = w[0] + (u > span ? span * 2 - u : u);
        }
        a.mixer.update(dt);
        for (let i = 0; i < tb.length; i++) tc[i].copy(tb[i].quaternion);
        a.hips.copy(a.bones.Hips.position);

        const b = a.bones, st = a.def.stance, calm = 1 - a.surf;
        if (a.surf > 0.01) {
            const m = a.motion;
            m.lean = a.lean; m.carve = a.lean; m.speed01 = clamp(a.speed / 16, 0, 1);
            this.d.meshChar._applySurfPose.call(a.surfRig, a.surf, m);
        }
        if (calm > 0.01) {
            const k = calm, bow = a.bow, loose = k * (1 - a.w.cast);
            for (let i = 0; i < ARMS.length; i++) if (a.ease[i]) b[ARMS[i]].quaternion.slerp(a.ease[i], loose);
            addRot(b.Spine1, (st.spine + bow * 0.10) * k, 0, 0);
            addRot(b.Spine2, (st.spine * 0.6 + bow * 0.12) * k, -a.look * 0.22 * k, 0);
            addRot(b.Neck, (st.head * 0.5 + bow * 0.28) * k, -a.look * 0.33 * k, 0);
            addRot(b.Head, (st.head * 0.5 + bow * 0.30) * k, -a.look * 0.38 * k, 0);
            addRot(b.LeftArm, 0, 0, st.arms * k);
            addRot(b.RightArm, 0, 0, -st.arms * k);
            if (a.arm > 0.01) this._offer(b, a.arm * k);
            if (a.kneel > 0.01) this._kneel(a, b, a.kneel * k);
        }
        const s = a.root;
        s.position.set(a.x, a.y + this.d.meshChar._footY * a.def.scale + a.lift, a.z);
        s.rotation.y = Math.PI - a.facing;
        s.rotation.z = a.lean * (0.06 + 0.35 * a.surf);
        s.rotation.x = 0.10 * a.surf;
        s.updateMatrixWorld(true);
        a.skeleton.update();
        b.Neck.getWorldPosition(a.neck);
        a.back.set(-Math.sin(a.facing), 0, Math.cos(a.facing));
        a.neck.y -= 0.02;
    }

    /** The right hand held out, palm up. */
    _offer(b, k) {
        addRot(b.RightArm, -0.75 * k, 0, 0.15 * k);
        addRot(b.RightForeArm, -0.75 * k, 0, 0);
    }

    /** Down on one knee. */
    _kneel(a, b, k) {
        b.Hips.position.y -= 0.60 * a.surfRig._hipsUnit * k;
        addRot(b.LeftUpLeg, -1.45 * k, 0, 0); addRot(b.LeftLeg, 1.55 * k, 0, 0);
        addRot(b.RightUpLeg, 0.05 * k, 0, 0); addRot(b.RightLeg, 1.65 * k, 0, 0);
        addRot(b.RightFoot, 0.75 * k, 0, 0);
        addRot(b.Spine, 0.20 * k, 0, 0);
    }

    _publish(a) {
        const u = a.u, wa = bearingRad(S.windDirection), t = this.clock;
        const gust = 4.2 + 1.6 * Math.sin(t * 0.43 + a.i) + 0.9 * Math.sin(t * 1.17 + a.i * 2.1);
        u.uWind.value.set(Math.sin(wa) * gust - a.vx * 0.62, 0.25 + a.speed * 0.03, Math.cos(wa) * gust - a.vz * 0.62);
        const f = u.uFoot.value;
        f.x = a.x; f.y = a.y + a.lift; f.z = a.z;
        const l = u.uLife.value;
        l.x = a.form; l.y = a.def.torn; l.z = t; l.w = a.alpha;
        if (a.geo.instanceCount !== a.crowd) { a.geo.instanceCount = a.crowd; a.cloakGeo.instanceCount = a.crowd; }
    }

    /** One figure drawn `n` times, each copy on its own ground. For far shots.
     *  @param {string} id @param {ArrayLike<number>} off x, z, alpha per copy */
    crowd(id, off) {
        const a = this.actors[id], n = Math.min(CROWD_MAX, 1 + off.length / 3), v = a.u.uCrowd.value, T = this.d.terrain;
        a.crowd = n;
        for (let i = 1; i < n; i++) {
            const o = (i - 1) * 3;
            v[i * 4] = off[o]; v[i * 4 + 2] = off[o + 1]; v[i * 4 + 3] = off[o + 2];
            v[i * 4 + 1] = T.heightAt(a.x + off[o], a.z + off[o + 1]) - a.y;
        }
    }

    // ------------------------------------------------------------- the trails

    /** One more sample at the figure's feet. */
    _mark(a, k) {
        const D = this._trailData, W = TRAIL_N * 4, r0 = a.i * 2 * W, r1 = r0 + W, A = this._ages, ao = a.i * TRAIL_N;
        D.copyWithin(r0 + 4, r0, r0 + W - 4);
        D.copyWithin(r1 + 4, r1, r1 + W - 4);
        A.copyWithin(ao + 1, ao, ao + TRAIL_N - 1);
        A[ao] = 0;
        if (a.tn < TRAIL_N) a.tn++;
        this._head(a, k);
    }

    _head(a, k) {
        const D = this._trailData, r0 = a.i * 2 * TRAIL_N * 4, r1 = r0 + TRAIL_N * 4;
        D[r0] = a.x; D[r0 + 1] = this.d.terrain.heightAt(a.x, a.z); D[r0 + 2] = a.z; D[r0 + 3] = 0;
        D[r1] = Math.cos(a.facing); D[r1 + 1] = Math.sin(a.facing); D[r1 + 2] = k; D[r1 + 3] = a.tAlong;
    }

    _trails(dt) {
        let live = 0;
        for (let s = 0; s < TRAIL_SLOTS; s++) {
            const a = this.list[s];
            if (a.mode === "ride" && dt > 0) {
                const dx = a.x - a.tx, dz = a.z - a.tz, d = len2(dx, dz);
                if (d > 12) { a.tn = 0; this._ages.fill(9, s * TRAIL_N, (s + 1) * TRAIL_N); a.tx = a.x; a.tz = a.z; }
                const k = a.form * a.alpha * clamp((a.speed - 1.5) / 6, 0, 1);
                if (d > TRAIL_STEP || a.tn === 0) { a.tAlong += Math.min(d, 4); a.tx = a.x; a.tz = a.z; this._mark(a, k); }
                else this._head(a, k);
            }
            if (a.tn === 0) continue;
            const D = this._trailData, A = this._ages, r0 = s * 2 * TRAIL_N * 4, r1 = r0 + TRAIL_N * 4, ao = s * TRAIL_N;
            let any = false;
            for (let i = 0; i < TRAIL_N; i++) {
                if (i >= a.tn) { D[r1 + i * 4 + 2] = 0; continue; }
                if (dt > 0) A[ao + i] += dt;
                const g = A[ao + i] / TRAIL_LIFE;
                D[r0 + i * 4 + 3] = g > 1 ? 1 : g;
                if (g < 1) any = true;
            }
            if (any) live++; else a.tn = 0;
        }
        const on = live > 0;
        if (this.trailMesh.visible !== on) this.trailMesh.visible = on;
        if (on && dt > 0) this._trailTex.needsUpdate = true;
    }
}

/** The middle of the arm swing over one stride. */
function hanging(clip) {
    return ARMS.map((name) => {
        // His right hand is carried up, ready to cast: the left hangs, so both use it.
        const right = name.startsWith("Right"), n = right ? "Left" + name.slice(5) : name;
        const tr = clip.tracks.find((t) => t.name.endsWith(n + ".quaternion"));
        if (!tr) return null;
        const it = tr.createInterpolant(), sum = [0, 0, 0, 0];
        let f = null;
        for (let i = 0; i < 16; i++) {
            const v = it.evaluate(i / 16 * clip.duration);
            if (!f) f = Array.from(v);
            const s = v[0] * f[0] + v[1] * f[1] + v[2] * f[2] + v[3] * f[3] < 0 ? -1 : 1;
            for (let q = 0; q < 4; q++) sum[q] += v[q] * s;
        }
        return new THREE.Quaternion(sum[0], right ? -sum[1] : sum[1], right ? -sum[2] : sum[2], sum[3]).normalize();
    });
}

/** The same buffers under a geometry that can be drawn several times at once. */
function shareInstanced(src) {
    const g = new THREE.InstancedBufferGeometry();
    for (const k in src.attributes) g.setAttribute(k, src.attributes[k]);
    if (src.index) g.setIndex(src.index);
    g.instanceCount = 1;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
    return g;
}

function grid(cols, rows, put) {
    const idx = [];
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) put(i, j);
    for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
        const a = j * cols + i;
        idx.push(a, a + 1, a + cols, a + 1, a + cols + 1, a + cols);
    }
    return idx;
}

function cloakLattice(cols, rows) {
    const p = [], g = new THREE.BufferGeometry();
    g.setIndex(grid(cols, rows, (i, j) => p.push(i / (cols - 1) * 2 - 1, j / (rows - 1))));
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(p), 2));
    return g;
}

function trailLattice() {
    const p = [], idx = [], W = 9;
    for (let s = 0; s < TRAIL_SLOTS; s++) {
        const at = p.length / 3;
        for (const k of grid(TRAIL_N, W, (i, j) => p.push(i, j / (W - 1) * 2 - 1, s))) idx.push(k + at);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(p), 3));
    g.setIndex(idx);
    return g;
}
