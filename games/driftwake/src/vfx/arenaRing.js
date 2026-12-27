/**
 * ARENA RING — the edge of a boss arena: a knee-to-head-high wall of blowing
 * ground with standing stones in it. It says "here" without hiding the sky:
 * the storm is dense only along the ground, and it thins out to nothing right
 * in front of the camera.
 *
 *   show(x, z, r, tint)   raise it (eases in over EASE_IN); safe to call again
 *   hide()                let it blow out
 *   update(dt)            every frame; strict no-op at dt 0, free when down
 *   setRealm(token)       powder and stone take the realm's ground
 *
 * Presentation only: the lead's encounter code keeps the player and the boss
 * inside. Terrain heights are sampled on show() (a few hundred `heightAt`
 * calls, once), so the band sits on the ground at every bearing.
 */

import * as THREE from "three";

import { S } from "../core/settings.js";
import { shader } from "../core/glsl.js";
import { stormVertex, stormFragment } from "../shaders/arenaProps.glsl.js";
import { PropLayer, lookUniforms, applyLook, KIND_SHARD, KIND_PEBBLE } from "../world/arenaProps.js";
import { REALMS } from "../world/realms.js";

const SEG = 144;
const ROWS = 7;
const LAYERS = 2;
const STONES = 96;
const EASE_IN = 1.4;
const EASE_OUT = 0.9;

function hash(a, b) {
    let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177) | 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export class ArenaRing {
    /**
     * @param {THREE.Scene} scene
     * @param {Record<string, {value:any}>} globals the `lib/common` block
     * @param {import("../terrain/terrain.js").Terrain} terrain
     */
    constructor(scene, globals, terrain) {
        this.terrain = terrain;
        this.on = false;
        this.ease = 0;
        this.x = 0; this.z = 0; this.r = 1;
        this.stats = { on: false, ease: 0, draws: 0 };

        this.look = lookUniforms();
        this._ring = { value: new THREE.Vector4(0, 0, 1, 0) };
        this._albedo = { value: new THREE.Vector3(1, 1, 1) };
        this._veinU = { value: new THREE.Vector3() };

        // ------------------------------------------------------------ storm
        const nv = LAYERS * (SEG + 1) * (ROWS + 1);
        const pos = new Float32Array(nv * 3);
        this._ground = new Float32Array(nv);
        const idx = new Uint16Array(LAYERS * SEG * ROWS * 6);
        let v = 0, k = 0;
        // Outer layer first: from inside the arena that is back to front.
        for (let l = LAYERS - 1; l >= 0; l--) {
            for (let s = 0; s <= SEG; s++) {
                for (let j = 0; j <= ROWS; j++) {
                    pos[v * 3] = s / SEG; pos[v * 3 + 1] = Math.pow(j / ROWS, 1.4); pos[v * 3 + 2] = l;
                    if (s < SEG && j < ROWS) {
                        const a = v, b = v + ROWS + 1;
                        idx[k++] = a; idx[k++] = b; idx[k++] = b + 1;
                        idx[k++] = a; idx[k++] = b + 1; idx[k++] = a + 1;
                    }
                    v++;
                }
            }
        }
        this.geometry = new THREE.BufferGeometry();
        this.geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
        this._groundAttr = new THREE.BufferAttribute(this._ground, 1);
        this.geometry.setAttribute("aGround", this._groundAttr);
        this.geometry.setIndex(new THREE.BufferAttribute(idx, 1));
        this.material = new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3,
            vertexShader: shader(stormVertex),
            fragmentShader: shader(stormFragment),
            uniforms: Object.assign({}, terrain.material.uniforms, globals, {
                uRing: this._ring, uStormAlbedo: this._albedo, uStormVein: this._veinU,
                uPropUnit: this.look.uPropUnit,
            }),
            side: THREE.DoubleSide,
            transparent: true,
            depthTest: true,
            depthWrite: false,
            blending: THREE.CustomBlending,
            blendEquation: THREE.AddEquation,
            blendSrc: THREE.OneFactor,
            blendDst: THREE.OneMinusSrcAlphaFactor,
        });
        this.mesh = new THREE.Mesh(this.geometry, this.material);
        this.mesh.name = "arenaStorm";
        this.mesh.frustumCulled = false;
        this.mesh.matrixAutoUpdate = false;
        this.mesh.renderOrder = 3;
        this.mesh.visible = false;
        scene.add(this.mesh);

        // ----------------------------------------------------------- stones
        this.stones = new PropLayer(scene, globals, terrain, {}, STONES, STONES * 15, this.look, "arenaStones");
        this._stag = new Float32Array(STONES);
        this._n = 0;
        this.realm = "cold";
        this.setRealm("cold");
    }

    get warmUpMeshes() { return [this.mesh, this.stones.mesh]; }

    /** Optional: the stones cast into the two near cascades. */
    registerShadows(shadows) { this.stones.registerShadows(shadows); }

    /** @param {string} token */
    setRealm(token) {
        this.realm = REALMS[token] ? token : "cold";
        this._vein = applyLook(this.look, this.realm);
        const a = REALMS[this.realm].vfx.sprayAlbedo;
        this._albedo.value.set(a[0], a[1], a[2]);
    }

    /**
     * @param {number} x @param {number} z arena centre
     * @param {number} r metres: the inner lip of the wall
     * @param {number} [tint] HAZ_TINT; the faint light in the foot of the wall.
     *   Omitted, the realm's own.
     */
    show(x, z, r, tint) {
        const t = this.terrain;
        this.x = x; this.z = z; this.r = r;
        this.on = true;
        this.ease = Math.min(this.ease, 0.02);
        this._ring.value.set(x, z, r, 0);
        const vein = tint === undefined || tint < 0 || tint > 2 ? this._vein : tint;
        this._veinU.value.copy(this.look.uVein.value[vein]);

        // Seat the band: the lowest of the ground under its lean.
        let v = 0;
        for (let l = LAYERS - 1; l >= 0; l--) {
            const rad = r + 0.25 + l * 1.5;
            for (let s = 0; s <= SEG; s++) {
                const a = s / SEG * Math.PI * 2;
                const g = t.heightAt(x + Math.sin(a) * rad, z - Math.cos(a) * rad);
                for (let j = 0; j <= ROWS; j++) this._ground[v++] = g;
            }
        }
        this._groundAttr.needsUpdate = true;

        // Stones: about one every two metres, in loose groups, leaning out.
        const n = Math.min(STONES, Math.max(18, Math.round(r * 2 * Math.PI / 2.1)));
        this._n = n;
        const L = this.stones;
        L.beginInstances();
        for (let i = 0; i < n; i++) {
            const h1 = hash(i, 11), h2 = hash(i, 23), h3 = hash(i, 37), h4 = hash(i, 41);
            const a = (i + 0.75 * (h1 - 0.5)) / n * Math.PI * 2;
            const rad = r + 0.55 + 1.5 * h2;
            const px = x + Math.sin(a) * rad, pz = z - Math.cos(a) * rad;
            // Every fourth one stands tall enough to steer by.
            const size = (i % 4 === 0 ? 2.9 + 1.3 * h3 : 0.8 + 1.0 * h3 * h3);
            const lean = 0.10 + 0.22 * h4;
            const ux = Math.sin(a) * lean, uz = -Math.cos(a) * lean;
            const il = 1 / Math.hypot(ux, 1, uz);
            const kind = i % 4 ? KIND_PEBBLE : KIND_SHARD + ((i >> 2) + (h2 * 3 | 0)) % 3;
            L.row(i, 0, px, t.heightAt(px, pz) - 0.05, pz, size);
            L.row(i, 1, h1 * 6.283, 0, 0, 0);
            L.row(i, 2, kind, h2, 0, 0);
            L.row(i, 3, ux * il, il, uz * il, 1.0);
            L.row(i, 4, 0, 0, 0, 0); L.row(i, 5, 0, 0, 0, 0);
            L.row(i, 6, 0, 0.3, vein, this.realm === "cold" ? 1 : 0);
            this._stag[i] = 0.45 * h4;
            L.addInstances(i, kind, 0);
        }
        L.endInstances();
        this._stones(0);
    }

    hide() { this.on = false; }

    _stones(e) {
        const L = this.stones;
        for (let i = 0; i < this._n; i++) {
            const k = Math.min(1, Math.max(0, (e - this._stag[i]) / (1 - this._stag[i])));
            L.data[(L.slots + i) * 4 + 1] = k;
        }
        L.tex.needsUpdate = true;
    }

    /** @param {number} dt */
    update(dt) {
        if (dt <= 0) return;
        const want = this.on ? 1 : 0;
        if (this.ease !== want) {
            this.ease = want ? Math.min(1, this.ease + dt / EASE_IN) : Math.max(0, this.ease - dt / EASE_OUT);
            this._ring.value.w = this.ease;
            this._stones(this.ease);
        }
        const up = this.ease > 0;
        if (up) this.look.uPropUnit.value = 1 / Math.max(0.02, /** @type {number} */ (S.exposure));
        this.mesh.visible = up;
        this.stones.mesh.visible = up;
        this.stats.on = this.on; this.stats.ease = this.ease; this.stats.draws = up ? 2 : 0;
    }

    /** Down at once (realm change, respawn). */
    clear() {
        this.on = false; this.ease = 0;
        this._ring.value.w = 0;
        this.mesh.visible = false;
        this.stones.mesh.visible = false;
        this.stats.on = false; this.stats.ease = 0; this.stats.draws = 0;
    }

    /** Stand it up for the warm-up frames; `clear()` takes it down. */
    warmUpSeed(x, z) {
        this.show(x, z, 6);
        this.ease = 1; this._ring.value.w = 1;
        this._stones(1);
        this.mesh.visible = true;
        this.stones.mesh.visible = true;
    }

    dispose() {
        if (this.mesh.parent) this.mesh.parent.remove(this.mesh);
        this.geometry.dispose(); this.material.dispose(); this.stones.dispose();
    }
}
