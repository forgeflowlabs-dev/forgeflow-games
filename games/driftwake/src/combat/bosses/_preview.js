/**
 * DEV ONLY — stands boss hazards and arena props up round the player so their
 * look can be judged without a boss. Ships inert: nothing here runs until a
 * console call or `?arenafx=<scene>` asks for it.
 *
 *   SNOWFLOW.arena.show("hazards" | "strike" | "props" | "break" | "throw" |
 *                       "rings" | "cores" | "arena" | "full", {hold, tint})
 *   SNOWFLOW.arena.stop()
 *
 * It only SPAWNS, into the same Hazards and ArenaProps the fights use; whoever
 * owns those keeps updating them. Damage is always 0. Allocation happens on
 * spawn edges only, and an idle preview is a strict no-op.
 */

import { HAZ, HAZ_TINT } from "./hazards.js";
import { PROP } from "./props.js";

const TINT = { cold: HAZ_TINT.ICE, sand: HAZ_TINT.SAND, ash: HAZ_TINT.FIRE };

export class ArenaPreview {
    /**
     * @param {{hazards:import("./hazards.js").Hazards, props:import("./props.js").ArenaProps,
     *   ring?:any, character:any, rig:any, terrain:any, getRealm:()=>string}} o
     */
    constructor(o) {
        this.o = o;
        this.scene = null;
        this.t = 0;
        this._next = 0;
        this._beat = 0;
        this._ids = [];
        if (typeof location !== "undefined") {
            const q = new URLSearchParams(location.search).get("arenafx");
            if (q) this._boot = q;
        }
    }

    /** Point `f` metres ahead of the camera's bearing and `s` to its right. */
    at(f, s) {
        const y = this.yaw;
        return { x: this.x + Math.sin(y) * f + Math.cos(y) * s, z: this.z - Math.cos(y) * f + Math.sin(y) * s };
    }

    /** @param {string} name @param {{hold?:number, tint?:number}} [opt] */
    show(name, opt = {}) {
        this.stop();
        const c = this.o.character.position;
        this.x = c.x; this.z = c.z;
        this.yaw = this.o.rig.yaw;
        this.scene = name; this.opt = opt;
        this.t = 0; this._next = 0; this._beat = 0;
        return name;
    }

    stop() {
        this.scene = null;
        this.o.hazards.clear();
        this.o.props.clear();
        this._ids.length = 0;
        if (this.o.ring) this.o.ring.hide();
    }

    _haz(o) { return this.o.hazards.add(Object.assign({ dmg: 0, tint: this.opt.tint ?? TINT[this.o.getRealm()] }, o)); }
    _prop(kind, f, s, scale = 1, yaw = 0) {
        const p = this.at(f, s);
        const i = this.o.props.add(kind, p.x, p.z, scale, 0, this.yaw + yaw);
        this._ids.push(i);
        return i;
    }

    /** @param {number} dt */
    update(dt) {
        if (dt <= 0) return;
        if (this._boot) { const b = this._boot; this._boot = null; this.show(b); }
        if (!this.scene) return;
        this.t += dt;
        if (this.t < this._next) return;
        const b = this._beat++;
        const tele = this.opt.hold || 1.6;
        const P = this.o.props;
        switch (this.scene) {
            case "hazards":             // one of each shape, on a loop
                this._next = this.t + tele + 3.4;
                this._disc(9, -5, 3.0, tele, 1.6, 0);
                this._disc(8.5, 5.5, 2.6, tele, 3.0, 4);
                this._cone(17, 4.5, 8.5, 0.55, tele);
                this._line(5, 0, 18, 1.1, tele);
                this._haz(Object.assign(this.at(17, -8), { kind: HAZ.DISC, r: 3.2, tele, active: 0.4, linger: 1.2, tint: HAZ_TINT.SAFE }));
                break;
            case "strike":              // one big disc ahead, burning
                this._next = this.t + tele + 6;
                this._disc(11, 0, 5, tele, 5, 5);
                break;
            case "rings":
                this._next = this.t + tele + 2.6;
                this._haz(Object.assign(this.at(13, 0), { kind: HAZ.RING, r0: 1, r: 19, tele, active: 18 / 13, linger: 0.25 }));
                break;
            case "props":
                this._next = 1e9;
                this._prop(PROP.ICE_PILLAR, 13, -8.5, 1, 0.4);
                this._prop(PROP.BRASS_PILLAR, 13, -4.2);
                this._prop(PROP.ANVIL, 10, 0, 1, 0.5);
                this._prop(PROP.BOULDER, 11, 4.2, 1, 0.8);
                this._prop(PROP.SLAB, 8, 6.4, 1, 0.3);
                this._prop(PROP.GEYSER, 14, 8);
                this._prop(PROP.BANNER, 15, 2.2, 1, -0.25);
                this._core(8.5, -2.4, 1);
                break;
            case "cores":
                this._next = 1e9;
                this._core(6.5, -1.4, 0); this._core(6.5, 0, 0.5); this._core(6.5, 1.4, 1);
                break;
            case "break":               // everything goes, then stands up again
                this._next = this.t + (b % 2 ? 2.2 : 3.2);
                if (b % 2 === 0) {
                    this._ids.length = 0;
                    this._prop(PROP.ICE_PILLAR, 11, -5, 1, 0.4);
                    this._prop(PROP.BRASS_PILLAR, 12, 0);
                    this._prop(PROP.BOULDER, 9, 4, 1.2, 0.8);
                    this._prop(PROP.ANVIL, 12, 7.5, 1, 0.5);
                } else for (const i of this._ids) P.shatter(i);
                break;
            case "throw": {
                this._next = this.t + 1.0;
                const from = this.at(22, -5 + (b % 3) * 5);
                const to = this.at(8 + (b % 2) * 3, -5 + (b * 3 % 5) * 2.5);
                const y = this.o.terrain.heightAt(from.x, from.z) + 4;
                P.throwTo(b % 2 ? PROP.SLAB : PROP.BOULDER, from.x, y, from.z, to.x, to.z, 1.5, 7.5, 1);
                this._haz({ kind: HAZ.DISC, x: to.x, z: to.z, r: 2.6, tele: 1.5, linger: 1.0 });
                break;
            }
            case "full":                // the worst frame a fight should ask for
                this._next = this.t + tele + 2.8;
                if (b === 0) {
                    for (let k = 0; k < 6; k++) {
                        const a = (k + 0.5) / 6 * Math.PI * 2;
                        this._prop(k & 1 ? PROP.BRASS_PILLAR : PROP.ICE_PILLAR, 9 + Math.cos(a) * 14, Math.sin(a) * 14);
                    }
                    this._prop(PROP.ANVIL, 15, 0); this._prop(PROP.GEYSER, 9, 6); this._prop(PROP.GEYSER, 9, -6);
                    for (let k = 0; k < 4; k++) this._prop(PROP.BANNER, 26, -9 + k * 6);
                    this._core(12, -2, 1); this._core(12, 2, 1);
                }
                for (let k = 0; k < 8; k++) this._disc(5 + (k >> 1) * 4, k & 1 ? 4 : -4, 2.4, tele, 2.4, k & 2);
                this._cone(20, 0, 12, 0.6, tele);
                this._line(4, 0, 24, 1.2, tele);
                this._haz(Object.assign(this.at(12, 0), { kind: HAZ.RING, r0: 1, r: 20, tele, active: 1.5, linger: 0.25 }));
                // falls through to the wall
            case "arena":               // eslint-disable-line no-fallthrough
                if (this.scene === "arena") this._next = 1e9;
                if (this.o.ring && b === 0) {
                    const c = this.at(this.scene === "full" ? 9 : 12, 0);
                    this.o.ring.show(c.x, c.z, 22);
                }
                break;
            default: this._next = 1e9;
        }
    }

    _disc(f, s, r, tele, linger, burn) {
        this._haz(Object.assign(this.at(f, s), { kind: HAZ.DISC, r, tele, linger, burn }));
    }
    _cone(f, s, r, half, tele) {
        this._haz(Object.assign(this.at(f, s), { kind: HAZ.CONE, r, half, yaw: this.yaw + Math.PI, tele, linger: 1.4 }));
    }
    _line(f, s, len, half, tele) {
        this._haz(Object.assign(this.at(f, s), { kind: HAZ.LINE, len, half, yaw: this.yaw, tele, active: 0.3, linger: 1.6, jumpable: true }));
    }
    _core(f, s, glow) {
        const i = this._prop(PROP.CORE, f, s);
        this.o.props.y[i] += 1.3;
        this.o.props.glow[i] = glow;
        return i;
    }
}
