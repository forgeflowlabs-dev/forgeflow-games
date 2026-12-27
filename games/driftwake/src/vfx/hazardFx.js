/**
 * HAZARD FX — draws `combat/bosses/hazards.js`, and nothing else decides where.
 *
 * One mesh, one draw, up to 32 shapes. Each frame the live slots are packed
 * into the first columns of the uniform arrays and the draw range is cut to
 * them, so an empty arena costs nothing and three discs cost three discs.
 *
 * A slot that is freed early (a phase change clears the floor, a scar is
 * quenched) does not blink out: its last picture fades over FADE_S. That ghost
 * is harmless and it is dimming, which is what it should look like.
 *
 * Wiring: construct after the terrain, call `update(dt)` straight after
 * `hazards.update(dt)`. Strict no-op at dt 0. Allocation per frame: none.
 */

import * as THREE from "three";

import { S } from "../core/settings.js";
import { shader } from "../core/glsl.js";
import { HAZ_MAX, HAZ, HAZ_STATE } from "../combat/bosses/hazards.js";
import {
    vertex, fragment, HAZ_COLUMNS, HAZ_U, HAZ_V, HAZ_SPRITES,
} from "../shaders/hazard.glsl.js";

/** Seconds a slot that was freed early takes to fade. */
const FADE_S = 0.22;
const IDX_PER = HAZ_U * HAZ_V * 6 + HAZ_SPRITES * 6;

export class HazardFx {
    /**
     * @param {THREE.Scene} scene
     * @param {Record<string, {value:any}>} globals the `lib/common` block
     * @param {import("../terrain/terrain.js").Terrain} terrain its uniform boxes
     *   (height, deform, sky, cascades) are shared by reference
     * @param {import("../combat/bosses/hazards.js").Hazards} hazards read only
     */
    constructor(scene, globals, terrain, hazards) {
        this.hazards = hazards;
        this.enabled = true;
        this.stats = { active: 0, draws: 0 };

        const f = () => new Float32Array(HAZ_COLUMNS * 4);
        /** Packed columns — THE uniform storage. */
        this._u = [f(), f(), f(), f(), f()];
        /** Per slot, so a freed slot can fade from its last picture. */
        this._s = [f(), f(), f(), f(), f()];
        this._vis = new Float32Array(HAZ_MAX);
        this._gen = new Int32Array(HAZ_MAX).fill(-1);

        this._unit = { value: 1 };
        this._pattern = { value: 0 };

        this.geometry = buildGeometry();
        this.material = new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3,
            vertexShader: shader(vertex),
            fragmentShader: shader(fragment),
            uniforms: Object.assign({}, terrain.material.uniforms, globals,
                terrain.clipUniforms, terrain.deformUniforms, {
                    uHazA: { value: this._u[0] },
                    uHazB: { value: this._u[1] },
                    uHazC: { value: this._u[2] },
                    uHazD: { value: this._u[3] },
                    uHazE: { value: this._u[4] },
                    uHazUnit: this._unit,
                    uHazPattern: this._pattern,
                }),
            side: THREE.DoubleSide,
            transparent: true,
            depthTest: true,
            depthWrite: false,
            // Premultiplied: cover and glow through one blend.
            blending: THREE.CustomBlending,
            blendEquation: THREE.AddEquation,
            blendSrc: THREE.OneFactor,
            blendDst: THREE.OneMinusSrcAlphaFactor,
        });

        this.mesh = new THREE.Mesh(this.geometry, this.material);
        this.mesh.name = "bossHazards";
        this.mesh.frustumCulled = false;
        this.mesh.matrixAutoUpdate = false;
        this.mesh.renderOrder = 2;      // the ground-fx band
        this.mesh.visible = false;
        scene.add(this.mesh);
    }

    /** Stripes and dots as well as colour, for players who cannot use the hue. */
    setPatternSafe(on) { this._pattern.value = on ? 1 : 0; }

    /** @param {number} dt */
    update(dt) {
        if (dt <= 0) return;
        const h = this.hazards;
        const [sA, sB, sC, sD, sE] = this._s;
        const u = this._u;
        let n = 0;
        this._unit.value = 1 / Math.max(0.02, /** @type {number} */ (S.exposure));

        for (let i = 0; i < HAZ_MAX; i++) {
            const o = i * 4;
            const st = h.state[i];
            if (st !== HAZ_STATE.FREE) {
                if (this._gen[i] !== h.gen[i]) {
                    this._gen[i] = h.gen[i];
                    sD[o + 3] = (h.gen[i] * 0.618034 + i * 0.377 + 0.13) % 1;
                }
                this._vis[i] = 1;
                sA[o] = h.x[i]; sA[o + 1] = h.z[i];
                sA[o + 2] = h.yaw[i]; sA[o + 3] = h.kind[i];
                sB[o] = h.r0[i]; sB[o + 1] = h.r[i];
                sB[o + 2] = h.half[i]; sB[o + 3] = Math.max(0.1, h.len[i]);
                sC[o] = st; sC[o + 1] = h.fill[i];
                sC[o + 2] = h.live[i]; sC[o + 3] = h.tint[i];
                sD[o] = st === HAZ_STATE.TELE ? -1
                    : h.fired[i] ? 0
                    : st === HAZ_STATE.ACTIVE ? h.t[i] : h.active[i] + h.t[i];
                sD[o + 1] = h.active[i];
                sD[o + 2] = (h.burn[i] > 0 ? 1 : 0) + (h.jumpable[i] ? 2 : 0);
                sE[o] = h.kind[i] !== HAZ.RING ? 0
                    : st === HAZ_STATE.TELE ? h.r0[i]
                    : st === HAZ_STATE.ACTIVE ? h.front(i) : h.r[i];
                sE[o + 2] = h.tele[i]; sE[o + 3] = h.linger[i];
            } else if (this._vis[i] > 0) {
                // Ran its course: nothing left to fade. Cut short: dim out.
                if (sC[o] === HAZ_STATE.LINGER && sC[o + 2] < 0.12) this._vis[i] = 0;
                else this._vis[i] = Math.max(0, this._vis[i] - dt / FADE_S);
                if (sD[o] >= 0) sD[o] += dt;
            }
            if (this._vis[i] <= 0) continue;
            sE[o + 1] = this._vis[i];
            const q = n * 4;
            for (let k = 0; k < 5; k++) {
                const s = this._s[k], d = u[k];
                d[q] = s[o]; d[q + 1] = s[o + 1]; d[q + 2] = s[o + 2]; d[q + 3] = s[o + 3];
            }
            n++;
        }

        this.geometry.setDrawRange(0, n * IDX_PER);
        this.mesh.visible = this.enabled && n > 0;
        this.stats.active = n;
        this.stats.draws = this.mesh.visible ? 1 : 0;
    }

    /** Drop everything now, ghosts included (realm change, respawn). */
    clear() {
        this._vis.fill(0);
        this._gen.fill(-1);
        this.mesh.visible = false;
        this.stats.active = 0;
        this.stats.draws = 0;
    }

    /** Draw one shape for the warm-up frames so the pipeline specialises. */
    warmUpSeed(x, z) {
        const u = this._u;
        u[0].set([x, z, 0, 0]); u[1].set([0, 2, 1, 1]);
        u[2].set([HAZ_STATE.LINGER, 1, 1, 0]); u[3].set([0.1, 0.1, 1, 0.3]);
        u[4].set([0, 1, 1, 1]);
        this.geometry.setDrawRange(0, IDX_PER);
        this.mesh.visible = true;
    }

    dispose() {
        if (this.mesh.parent) this.mesh.parent.remove(this.mesh);
        this.geometry.dispose();
        this.material.dispose();
    }
}

/** @returns {THREE.BufferGeometry} */
function buildGeometry() {
    const side = HAZ_V + 1;
    const lat = (HAZ_U + 1) * side;
    const per = lat + HAZ_SPRITES * 4;
    const pos = new Float32Array(HAZ_COLUMNS * per * 3);
    const idx = new Uint32Array(HAZ_COLUMNS * IDX_PER);
    let v = 0, k = 0;
    for (let c = 0; c < HAZ_COLUMNS; c++) {
        const base = c * per;
        for (let a = 0; a <= HAZ_U; a++) {
            for (let b = 0; b <= HAZ_V; b++) { pos[v++] = c; pos[v++] = a; pos[v++] = b; }
        }
        for (let s = 0; s < HAZ_SPRITES; s++) {
            for (let q = 0; q < 4; q++) { pos[v++] = c; pos[v++] = 1000 + s; pos[v++] = q; }
        }
        for (let a = 0; a < HAZ_U; a++) {
            for (let b = 0; b < HAZ_V; b++) {
                const o = base + a * side + b;
                idx[k++] = o; idx[k++] = o + side; idx[k++] = o + side + 1;
                idx[k++] = o; idx[k++] = o + side + 1; idx[k++] = o + 1;
            }
        }
        for (let s = 0; s < HAZ_SPRITES; s++) {
            const o = base + lat + s * 4;
            idx[k++] = o; idx[k++] = o + 1; idx[k++] = o + 3;
            idx[k++] = o; idx[k++] = o + 3; idx[k++] = o + 2;
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.setDrawRange(0, 0);
    return g;
}
