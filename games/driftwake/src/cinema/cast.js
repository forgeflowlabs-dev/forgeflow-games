/**
 * THE CAST: the people of the story, seen at last.
 *
 * [M9 PEOPLE] The Echo, Sera, Idris and Maren each have a body of their own
 * (assets/char/people, see people.js): own face, build, clothes and way of
 * standing, on the rider's bone names, so his clips move them. They are solid
 * and lit like the rider; the ghost is only in how they come and go, and in a
 * thin edge of their own light. They blink, and their jaws move while they talk.
 *
 *   ctx.cast.place(id, x, z, {pose, face, form})   stand here (moves if placed)
 *   ctx.cast.ride(id, pathFn)    surf; pathFn(t, out) writes out.x / out.z and
 *                                returns false when the ride is over. Without
 *                                one they ride at the player's shoulder.
 *   ctx.cast.remove(id, now)     dissolve (or vanish at once)
 *   ctx.cast.near(id)            metres to the player, Infinity when absent
 *   ctx.cast.pose(id, name)      stand | look | shift | bow | offer | kneel | cast
 *   ctx.cast.speak(id, seconds)  the mouth moves (the bus "dialogue:line" does it by itself)
 *   ctx.cast.available           false until the bodies are in (and in Node)
 *
 * `face`: radians, "player" (keeps looking at them) or {x, z}.
 * Placed figures are not saved; whoever placed them places them again.
 */

import * as THREE from "three";
import { S } from "../core/settings.js";
import { shader } from "../core/glsl.js";
import { bearingRad } from "../core/bearing.js";
import { emissionGain } from "../shaders/worldact.glsl.js";

import { CROWD_MAX, TRAIL_N, TRAIL_SLOTS, trailVertex, trailFragment } from "./spirit.glsl.js";
import {
    personVertex, personFragment, personDepthVertex, personPrepassVertex, cloakVertex, cloakDepthVertex,
} from "./person.glsl.js";
import { refit } from "./people.js";

const SCALE = 0.97, TALL = 1.90;
/** Display-unit strength of the figures' light. */
const GAIN = 0.62;
const TRAIL_STEP = 0.55, TRAIL_LIFE = 2.6;

/**
 * cloak: [length m, wrap rad, flare m, split, shift rad, hem tatter, shoulder m], dye: outside, lining, border.
 * stance: small standing rotations, so no two hold themselves alike. hip: weight on one leg.
 * ghost: how much light is left in them.
 */
export const CAST = {
    echo: { name: "The Echo", realm: "", tint: [0.70, 0.90, 1.0], scale: 1.03, ghost: 1.0,
        cloak: [1.36, 2.5, 0.34, 0, 0, 0.20, 0.23], dye: [[0.36, 0.45, 0.54], [0.10, 0.17, 0.25], [0.10, 0.27, 0.40]],
        stance: { spine: -0.03, head: 0.07, arms: 0.05, hip: 0.0, yaw: 0 }, idle: "weightshift", pace: 0.42 },
    sera: { name: "Sera", realm: "cold", tint: [0.34, 0.86, 0.94], scale: 0.94, ghost: 0.42,
        cloak: [0.74, 1.5, 0.22, 0, 0.62, 0.10, 0.20], dye: [[0.012, 0.115, 0.15], [0.55, 0.47, 0.36], [0.62, 0.52, 0.38]],
        stance: { spine: -0.06, head: -0.07, arms: 0.16, hip: 0.07, yaw: 0.10 }, idle: "lookaround", pace: 0.80 },
    idris: { name: "Idris", realm: "sand", tint: [1.0, 0.56, 0.16], scale: 1.07, ghost: 0.36,
        cloak: [1.30, 2.3, 0.36, 0, 0, 0.05, 0.30], dye: [[0.030, 0.048, 0.125], [0.36, 0.17, 0.035], [0.60, 0.36, 0.10]],
        stance: { spine: 0.12, head: 0.02, arms: 0.02, hip: 0.0, yaw: 0 }, idle: "weightshift", pace: 0.34 },
    maren: { name: "Maren", realm: "ash", tint: [1.0, 0.36, 0.17], scale: 0.97, ghost: 0.40,
        cloak: [1.12, 2.0, 0.26, 1, 0, 0.14, 0.24], dye: [[0.040, 0.030, 0.028], [0.24, 0.030, 0.015], [0.20, 0.085, 0.035]],
        stance: { spine: 0.03, head: 0.05, arms: 0.22, hip: -0.05, yaw: -0.08 }, idle: "weightshift", pace: 0.62 },
};
/**
 * How each one stands: which way every limb points, in their own frame
 * (x to their left, y up, z ahead). The clips under it are a fighter's guard.
 */
const STANCE = {
    echo: { LeftArm: [0.20, -1, 0.06], LeftForeArm: [-0.16, -1, 0.34], RightArm: [-0.20, -1, 0.06], RightForeArm: [0.16, -1, 0.34],
        LeftUpLeg: [0.05, -1, 0.02], RightUpLeg: [-0.05, -1, 0.02], LeftLeg: [0.02, -1, -0.04], RightLeg: [-0.02, -1, -0.04] },
    sera: { LeftArm: [0.24, -1, -0.06], LeftForeArm: [0.10, -1, 0.26], RightArm: [-0.80, -0.78, -0.36], RightForeArm: [0.80, -0.62, 0.36],
        LeftUpLeg: [0.16, -1, 0.10], RightUpLeg: [-0.06, -1, -0.02], LeftLeg: [0.10, -1, -0.10], RightLeg: [-0.06, -1, -0.06] },
    idris: { LeftArm: [0.34, -1, 0.34], LeftForeArm: [-0.70, -0.42, 0.86], RightArm: [-0.34, -1, 0.34], RightForeArm: [0.70, -0.52, 0.80],
        LeftUpLeg: [0.12, -1, 0.02], RightUpLeg: [-0.12, -1, 0.02], LeftLeg: [0.06, -1, -0.05], RightLeg: [-0.06, -1, -0.05] },
    maren: { LeftArm: [0.40, -0.92, 0.20], LeftForeArm: [-0.86, 0.02, 0.52], RightArm: [-0.40, -0.92, 0.26], RightForeArm: [0.86, 0.10, 0.62],
        LeftUpLeg: [0.10, -1, 0.0], RightUpLeg: [-0.17, -1, 0.12], LeftLeg: [0.05, -1, -0.05], RightLeg: [-0.12, -1, -0.10] },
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
const BONES = ["Spine", "Spine1", "Spine2", "Neck", "Head"];

/** The limbs a standing pose takes over, parents before children. */
const LIMBS = ["Hips", "LeftUpLeg", "LeftLeg", "LeftFoot", "RightUpLeg", "RightLeg", "RightFoot",
    "LeftShoulder", "LeftArm", "LeftForeArm", "LeftHand", "RightShoulder", "RightArm", "RightForeArm", "RightHand"];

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
        /** Seconds of speech left, lids 0..1, next blink. */
        this.talk = 0; this.jaw = 0; this.lids = 0; this.nextBlink = 1.2 + i * 0.9; this.footY = 0; this.rideY = 0; this.kneelY = 0;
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
        const names = {};
        for (const a of this.list) names[a.def.name] = a.id;
        /** Whoever a line belongs to moves their mouth for as long as it takes to say. */
        if (ctx.bus && ctx.bus.on) ctx.bus.on("dialogue:line", (p) => {
            for (const a of this.list) a.talk = 0;
            const id = p && names[p.speaker];
            if (id) this.speak(id, 0.35 + (p.n || 40) / 16);
        });
    }

    /**
     * Dress the loaded bodies. Before the warm-up, so every program links behind
     * the boot screen.
     * @param {{meshChar:any, people:any, sky:any, lights?:any, scene:any, terrain:any, character:any, depthPass?:any}} d
     */
    attach(d) {
        if (this.available || !d.meshChar || !d.meshChar.mesh || !d.people) return false;
        this.d = d;
        const mc = d.meshChar, spellLights = !!mc.material.uniforms.spellLightCount;
        // Light, sky, shadow maps and spell lights are the rider's own uniform objects.
        const lit = Object.assign({}, mc.material.uniforms);
        for (const k of ["boneTexture", "bindMatrix", "baseColorMap", "normalMap", "metalRoughMap", "uWakeGlow"]) delete lit[k];
        const base = Object.assign(lit, { uGain: this._gain });
        const mat = (vs, fs, u, over) => new THREE.RawShaderMaterial(Object.assign({
            glslVersion: THREE.GLSL3, vertexShader: shader(vs), fragmentShader: shader(fs),
            uniforms: Object.assign({}, base, u), side: THREE.DoubleSide,
        }, over));
        const add = (geo, m, order, name) => {
            const o = new THREE.Mesh(geo, m);
            o.name = name; o.frustumCulled = false; o.matrixAutoUpdate = false; o.renderOrder = order;
            o.raycast = () => {};
            d.scene.add(o);
            return o;
        };
        const cloakGeo = cloakLattice(26, 18);
        const bodyFs = personFragment({ spellLights }), cloakFs = personFragment({ cloak: true, spellLights });
        this.trailTints = [];
        easeRider(mc);
        const unit = 1 / (mc._hipsUnit * SCALE);
        for (const a of this.list) {
            const C = a.def, B = d.people[a.id];
            const root = new THREE.Group();
            root.rotation.order = "YXZ";
            root.scale.setScalar(SCALE * C.scale);
            root.add(B.rig);
            a.root = root; a.skeleton = B.skeleton;
            if (a.skeleton.boneTexture === null) a.skeleton.computeBoneTexture();
            a.bones = {};
            for (const n of BONES.concat(LIMBS)) a.bones[n] = a.skeleton.bones.find((b) => b.name.endsWith(n));
            a.ease = standing(a.bones, B.rig, STANCE[a.id]);
            a.stood = a.bones.Hips.position.clone();
            a.mixer = new THREE.AnimationMixer(B.rig);
            a.acts = {};
            const fit = { unit, leg: B.leg, to: a.bones.Hips.position.clone(), from: new THREE.Vector3(-0.00099, -0.00456, -0.05831) };
            for (const n of CLIPS) {
                const act = mc._acts.find((q) => q && q.getClip().name === n);
                if (!act) continue;
                const k = a.mixer.clipAction(refit(act.getClip(), fit));
                k.play();
                k.time = (a.i * 2.7) % act.getClip().duration;
                k.setEffectiveWeight(n === "idle" ? 1 : 0);
                if (n === "cast") { k.setLoop(THREE.LoopOnce, 1); k.clampWhenFinished = true; }
                a.acts[n] = k;
            }
            a.touched = BONES.concat(LIMBS).map((n) => a.bones[n]);
            a.clean = a.touched.map((b) => b.quaternion.clone());
            a.hips = a.bones.Hips.position.clone();
            // Stands in for the rider's own object so the surf stance is his, exactly.
            a.surfRig = { pose: Object.assign({}, mc.pose, { stanceYaw: mc.pose.stanceYaw * (1 + a.i * 0.12) }),
                _bones: a.bones, _hipsUnit: 1 / (SCALE * C.scale), _acts: {}, _weights: {}, _castClip: -1 };
            a.motion = { lean: 0, carve: 0, speed01: 0, airborne: false };
            a.u = {
                uFoot: { value: new THREE.Vector4(0, 0, 0, TALL * SCALE * C.scale) },
                uTint: { value: new THREE.Vector3().fromArray(C.tint) },
                uLife: { value: new THREE.Vector4(1, C.ghost, 0, 1) },
                uFace: { value: new THREE.Vector4() },
                uWind: { value: new THREE.Vector3() },
                uCrowd: { value: new Float32Array(CROWD_MAX * 4) },
            };
            a.u.uCrowd.value[3] = 1;
            const skin = { boneTexture: { value: a.skeleton.boneTexture }, bindMatrix: { value: B.bindMatrix } };
            const geo = shareInstanced(B.geometry), cg = shareInstanced(cloakGeo);
            a.geo = geo; a.cloakGeo = cg;
            a.neck = new THREE.Vector3(); a.back = new THREE.Vector3(0, 0, 1);
            const k = C.cloak, bu = Object.assign({}, a.u, skin);
            const cu = Object.assign({}, a.u, {
                uNeck: { value: a.neck }, uBack: { value: a.back },
                uCut: { value: new THREE.Vector4(k[0] * C.scale, k[1], k[2], k[3]) },
                uCut2: { value: new THREE.Vector4(k[4], k[5], k[6], a.i * 5.3) },
            });
            a.meshes = [
                add(geo, mat(personVertex, bodyFs, Object.assign({ baseColorMap: { value: B.map }, normalMap: { value: B.detail } }, bu)), 0, "castBody"),
                add(cg, mat(cloakVertex, cloakFs, Object.assign({
                    uCloth: { value: new THREE.Vector3().fromArray(C.dye[0]) }, uLining: { value: new THREE.Vector3().fromArray(C.dye[1]) },
                    uTrim: { value: new THREE.Vector3().fromArray(C.dye[2]) } }, cu)), 0, "castCloak"),
            ];
            const sh = mc.shadows;
            if (sh && sh.registerCaster) {
                sh.registerCaster(a.meshes[0], (c) => sh.makeCasterMaterial(personDepthVertex, bu, { defines: { CAST_CASCADE: c } }), 2);
                sh.registerCaster(a.meshes[1], (c) => sh.makeCasterMaterial(cloakDepthVertex, cu, { defines: { CAST_CASCADE: c } }), 2);
            }
            if (d.depthPass) d.depthPass.registerCaster(a.meshes[0], d.depthPass.makeCasterMaterial(personPrepassVertex, bu));
            this.trailTints.push(a.u.uTint.value);
            this._measure(a, B.mesh);
        }
        this._trailData = new Float32Array(TRAIL_N * TRAIL_SLOTS * 2 * 4);
        const tex = new THREE.DataTexture(this._trailData, TRAIL_N, TRAIL_SLOTS * 2, THREE.RGBAFormat, THREE.FloatType);
        tex.internalFormat = "RGBA32F";
        tex.minFilter = tex.magFilter = THREE.NearestFilter;
        tex.generateMipmaps = false;
        this._trailTex = tex;
        this.trailMesh = add(trailLattice(), mat(trailVertex, trailFragment,
            { uTrail: { value: tex }, uTrailTint: { value: this.trailTints } }, { transparent: true, depthTest: true, depthWrite: false,
                blending: THREE.NormalBlending, premultipliedAlpha: true }), 3, "castTrail");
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

    /** How far the root stands over the ground, from the soles in the standing pose. */
    _measure(a, mesh) {
        a.w.idle = 0;
        a.w.skate = 1; a.mode = "ride"; a.speed = 12; a.surf = 1; a.footY = 0;
        this._pose(a, 0);
        const ride = this._lowest(a, mesh);
        a.w.skate = 0; a.w[a.def.idle] = 1; a.mode = "off"; a.speed = 0; a.surf = 0;
        this._pose(a, 0);
        a.rideY = ride; const foot = this._lowest(a, mesh);
        a.kneel = 1; this._pose(a, 0);
        a.kneelY = this._lowest(a, mesh); a.kneel = 0; a.footY = foot;
    }

    _lowest(a, mesh) {
        const n = mesh.geometry.attributes.position.count;
        let low = Infinity;
        for (let i = 0; i < n; i += 2) {
            mesh.getVertexPosition(i, _v);
            // attached skin: bone matrices are already world, the mesh itself stands at the origin
            if (_v.y < low) low = _v.y;
        }
        return a.root.position.y - low;
    }

    /** @param {string} id @param {number} s seconds of talk */
    speak(id, s) { const a = this.actors[id]; if (a) a.talk = s; }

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
            const clip = this._clip(a, name);
            for (const c of CLIPS) a.w[c] = c === clip ? 1 : 0;
        }
        return true;
    }

    /** Each stands in a clip of their own. */
    _clip(a, name) { return name === "stand" || name === "bow" || name === "offer" ? a.def.idle : (POSES[name] || POSES.stand)[0]; }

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
                // on the ground round their feet, not in their faces
                L.add(a.x, a.y + 0.25 + a.lift, a.z, 3.2, T[0], T[1], T[2], 1.5 * k * a.def.ghost);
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
        // the mouth: syllables, with a breath now and then
        let open = 0;
        if (a.talk > 0) {
            a.talk -= dt;
            const q = this.clock * 1.0 + a.i * 3;
            open = Math.max(0, Math.sin(q * 23) * 0.55 + Math.sin(q * 14.3 + 1) * 0.45) * (Math.sin(q * 3.7) > -0.72 ? 1 : 0.1);
        }
        a.jaw = damp(a.jaw, open, 26, dt);
        a.nextBlink -= dt;
        if (a.nextBlink < -0.16) a.nextBlink = 2.1 + 2.3 * (0.5 + 0.5 * Math.sin(this.clock * 7.7 + a.i * 2.4));
        a.lids = a.nextBlink < 0 ? Math.sin(Math.PI * clamp(-a.nextBlink / 0.16, 0, 1)) : 0;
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
        const pn = a.mode === "ride" ? (riding ? "ride" : "stand") : a.poseName, p = POSES[pn] || POSES.stand, clip = this._clip(a, pn);
        const r = 1 - Math.exp(-5 * dt);
        let sum = 0;
        for (let i = 0; i < CLIPS.length; i++) {
            const c = CLIPS[i];
            a.w[c] += ((c === clip ? 1 : 0) - a.w[c]) * r;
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
            const w = STILL[n], span = w[1] - w[0], u = ((this.clock * a.def.pace + a.i * 1.9) % (span * 2));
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
            for (let i = 0; i < LIMBS.length; i++) b[LIMBS[i]].quaternion.slerp(a.ease[i], loose * (i ? 0.94 : 0.85));
            b.Hips.position.lerp(a.stood, k);
            addRot(b.Spine1, (st.spine + bow * 0.10) * k, 0, 0);
            addRot(b.Spine2, (st.spine * 0.6 + bow * 0.12) * k, -a.look * 0.22 * k, 0);
            addRot(b.Neck, (st.head * 0.5 + bow * 0.28) * k, -a.look * 0.33 * k, 0);
            addRot(b.Head, (st.head * 0.5 + bow * 0.30) * k, -a.look * 0.38 * k, 0);
            // weight on one leg, shoulders answering
            const breath = Math.sin(this.clock * (1.1 + a.i * 0.13) + a.i) * 0.012;
            addRot(b.Hips, 0, st.yaw * k, st.hip * k);
            addRot(b.Spine, breath * k, -st.yaw * 0.6 * k, -st.hip * 1.3 * k);
            addRot(b.LeftUpLeg, 0, 0, -st.hip * k); addRot(b.RightUpLeg, 0, 0, -st.hip * k);
            if (a.talk > 0) {
                // a hand and a nod go with the words
                const m = Math.min(1, a.talk) * k, q = this.clock;
                addRot(b.Head, (Math.sin(q * 3.1 + a.i) * 0.035 + Math.sin(q * 5.3) * 0.02) * m, Math.sin(q * 1.7 + a.i * 2) * 0.06 * m, Math.sin(q * 1.3 + a.i) * 0.035 * m);
                addRot(b.RightForeArm, (-0.42 - 0.22 * Math.sin(q * 2.2 + a.i)) * m * (1 - a.arm), 0, 0);
            }
            addRot(b.LeftArm, 0, 0, st.arms * k);
            addRot(b.RightArm, 0, 0, -st.arms * k);
            if (a.arm > 0.01) this._offer(b, a.arm * k);
            if (a.kneel > 0.01) this._kneel(a, b, a.kneel * k);
        }
        const s = a.root;
        s.position.set(a.x, a.y + a.footY + (a.rideY - a.footY) * a.surf + (a.kneelY - a.footY) * a.kneel + a.lift, a.z);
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
        addRot(b.LeftUpLeg, 1.45 * k, 0, 0); addRot(b.LeftLeg, -1.55 * k, 0, 0);
        addRot(b.RightUpLeg, -0.05 * k, 0, 0); addRot(b.RightLeg, -1.65 * k, 0, 0);
        addRot(b.RightFoot, -0.75 * k, 0, 0);
        addRot(b.Spine, 0.20 * k, 0, 0);
    }

    _publish(a) {
        const u = a.u, wa = bearingRad(S.windDirection), t = this.clock;
        const gust = 4.2 + 1.6 * Math.sin(t * 0.43 + a.i) + 0.9 * Math.sin(t * 1.17 + a.i * 2.1);
        u.uWind.value.set(Math.sin(wa) * gust - a.vx * 0.62, 0.25 + a.speed * 0.03, Math.cos(wa) * gust - a.vz * 0.62);
        const f = u.uFoot.value;
        f.x = a.x; f.y = a.y + a.lift; f.z = a.z;
        const l = u.uLife.value;
        l.x = a.form; l.y = a.def.ghost; l.z = t; l.w = a.alpha;
        a.u.uFace.value.set(a.jaw, a.lids, 0, 0);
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

/** The arms the rider lets hang when nothing is near, solved on his own bones like everyone else's. */
const RIDER_ARMS = { LeftArm: [0.24, -1, 0.02], LeftForeArm: [0.02, -1, 0.30], RightArm: [-0.24, -1, 0.02], RightForeArm: [-0.02, -1, 0.30] };
function easeRider(mc) {
    if (!mc.mesh.skeleton || !mc.root) return;
    const sk = mc.mesh.skeleton, was = sk.bones.map((b) => [b.position.clone(), b.quaternion.clone(), b.scale.clone()]);
    const r = mc.root.rotation.clone(), bones = {};
    for (const n of LIMBS) bones[n] = sk.bones.find((b) => b.name.endsWith(n));
    if (LIMBS.some((n) => !bones[n])) return;
    mc.root.rotation.set(0, 0, 0); mc.root.updateMatrixWorld(true);
    sk.pose();
    // pose() leaves the topmost bone in the space of the whole model; its parent is turned.
    bones.Hips.quaternion.premultiply(bones.Hips.parent.getWorldQuaternion(new THREE.Quaternion()).invert());
    mc.root.updateMatrixWorld(true);
    const all = standing(bones, bones.Hips, RIDER_ARMS), arm = LIMBS.map((n, i) => i).filter((i) => /Shoulder|Arm|Hand/.test(LIMBS[i]));
    mc.easeArms(arm.map((i) => bones[LIMBS[i]]), arm.map((i) => all[i]));
    sk.bones.forEach((b, i) => { b.position.copy(was[i][0]); b.quaternion.copy(was[i][1]); b.scale.copy(was[i][2]); });
    mc.root.rotation.copy(r); mc.root.updateMatrixWorld(true);
}

/** Local turns that point each limb the way `st` says, worked out from the body's rest pose. */
function standing(bones, rig, st) {
    const up = rig.parent, was = up.scale.x;
    up.scale.setScalar(1);
    up.updateMatrixWorld(true);
    const next = { Arm: "ForeArm", ForeArm: "Hand", UpLeg: "Leg", Leg: "Foot" };
    const turned = {}, out = [], a = new THREE.Vector3(), b = new THREE.Vector3(), q = new THREE.Quaternion();
    for (const n of LIMBS) {
        const w = bones[n].getWorldQuaternion(new THREE.Quaternion()), side = n.startsWith("Left") ? "Left" : "Right", part = n.slice(side.length);
        const p = part === "ForeArm" ? "Arm" : part === "Hand" ? "ForeArm" : part === "Leg" ? "UpLeg" : "";
        if (st[n]) {
            bones[n].getWorldPosition(a); bones[side + next[part]].getWorldPosition(b);
            b.sub(a).normalize();
            // The elbow turns with the upper arm first, so the palm ends up where a palm is.
            if (p && turned[side + p]) { q.copy(turned[side + p]); b.applyQuaternion(q); w.premultiply(q); } else q.identity();
            const add = new THREE.Quaternion().setFromUnitVectors(b, a.fromArray(st[n]).normalize());
            w.premultiply(add);
            turned[n] = add.multiply(q);
        } else if (p && turned[side + p]) w.premultiply(turned[side + p]);
        const parent = bones[n].parent, pn = LIMBS.find((m) => bones[m] === parent);
        const pw = pn ? out[LIMBS.indexOf(pn)].world : parent.getWorldQuaternion(new THREE.Quaternion());
        const local = pw.clone().invert().multiply(w);
        local.world = w;
        out.push(local);
    }
    up.scale.setScalar(was);
    return out;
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
