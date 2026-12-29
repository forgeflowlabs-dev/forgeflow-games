/**
 * PLACE [M10 PLACE]: what main.js needs from everything that stands in a land.
 *
 *   new Place(ctx)   ctx.depthPass and ctx.spray set; after mctx is filled, before the caches
 *   update(dt)   right after the controller and the edge of the world
 *   looks(dt)    once a frame, pictures only (the title screen too)
 *   setRealm(t)
 *
 * It owns ctx.solids, the camera's stone test, the arena's own stones as solids, and
 * what flies when something hits stone. Sounds listen to the same bus events.
 */
import { Solids } from "./solids.js";
import { StrongholdForms } from "./strongholdForms.js";
import { formFrame } from "./formMesh.js";
import { rngNext } from "../core/rng.js";

/** Metres of air the eye keeps from stone. */
const EYE = 0.35;

export class Place {
    constructor(ctx) {
        this.ctx = ctx;
        const Z = this.solids = ctx.solids = new Solids();
        if (ctx.landmarks) ctx.landmarks.setSolids(Z);
        if (ctx.crystals && ctx.shrine) ctx.shrine.attach(ctx, ctx.depthPass);
        if (ctx.crystals && ctx.portal) ctx.portal.attach(ctx, ctx.depthPass);
        this.forms = ctx.crystals ? new StrongholdForms(ctx, ctx.depthPass) : null;   // a bare test world has nothing to draw on
        this._rng = new Uint32Array([0x51a7e]);
        this._arena = [];
        if (ctx.rig) ctx.rig.stoneHook = (px, py, pz, ex, ey, ez) => {
            const dx = ex - px, dy = ey - py, dz = ez - pz, l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, h = Math.sqrt(dx * dx + dz * dz) || 1;
            // the eye has a width: a stone beside the line would still fill the picture
            const sx = -dz / h * EYE, sz = dx / h * EYE;
            const k = Math.min(Z.ray(px, py, pz, ex, ey, ez), Z.ray(px, py, pz, ex + sx, ey, ez + sz), Z.ray(px, py, pz, ex - sx, ey, ez - sz));
            return k >= 1 ? 1 : Math.max(0, k - EYE / l);
        };
        ctx.bus.on("solid:hit", (d) => { if (!d.top) this._chips(d.x, d.y, d.z, d.nx, d.nz, Math.min(1, d.speed / 12), d.surf); });
        ctx.bus.on("bolt:stone", (d) => this._chips(d.x, d.y, d.z, 0, 0, 0.45, false));
        ctx.bus.on("soft:broke", (d) => this._chips(d.x, d.y + 0.4, d.z, 0, 0, 0.35, true));
        ctx.bus.on("form:gate", (d) => { for (let i = -2; i <= 2; i++) this._chips(d.x + i * 1.6, d.y + 1, d.z, 0, 0, 1, true); });
        ctx.bus.on("form:pillar", (d) => { this._chips(d.x, d.y + 1, d.z, 0, 0, 1, true); this._chips(d.x, d.y + 3, d.z, 0, 0, 1, true); });
    }

    _r() { return rngNext(this._rng, 0); }

    /** The land's own dust off the stone, away from it. */
    _chips(x, y, z, nx, nz, k, low) {
        const P = this.ctx.spray;
        if (!P) return;
        const n = 5 + Math.round(16 * k);
        for (let i = 0; i < n; i++) {
            const a = this._r() * Math.PI * 2, s = 1.2 + 3.4 * this._r() * (0.5 + k), out = 1.5 + 2.5 * k * this._r();
            P.emit(x, y - (low ? 0.5 * this._r() : 0), z, Math.cos(a) * s * 0.7 + nx * out, 0.8 + 3.2 * this._r() * (0.4 + k), Math.sin(a) * s * 0.7 + nz * out,
                0.10 + 0.22 * this._r() * (0.6 + k), 0.45 + 0.5 * this._r(), 0, 1.6);
        }
    }

    /** The stones a boss fight sets up: solid for the rider, and only for him. */
    _sync() {
        const B = this.ctx.bosses, P = B && B.fight && B.fight.on ? B.fight.props : null, A = this._arena, Z = this.solids;
        const n = P ? P.on.length : A.length;
        for (let i = 0; i < n; i++) {
            const q = A[i] || (A[i] = { id: -1, gen: -1, x: 0, z: 0, r: 0 });
            const on = P !== null && P.on[i] === 1 && P.radius[i] > 0 && P.broken[i] === 0;
            if (q.id >= 0 && (!on || q.gen !== P.gen[i] || q.x !== P.x[i] || q.z !== P.z[i] || q.r !== P.radius[i])) { Z.remove(q.id); q.id = -1; }
            if (on && q.id < 0) {
                q.gen = P.gen[i]; q.x = P.x[i]; q.z = P.z[i]; q.r = P.radius[i];
                q.id = Z.add({ x: q.x, z: q.z, r: q.r + 0.05, y0: P.y[i] - 4, top: P.y[i] + Math.max(2.2, P.scale[i] * 2.4), tag: "arena", mat: "stone", rider: true });
            }
        }
    }

    update(dt) {
        if (!(dt > 0)) return;
        this._sync();
        this.solids.mover(this.ctx.character, this.ctx.rig, dt);
        this.ctx.landmarks.touching = this.solids.touching;
    }

    looks(dt) {
        formFrame(dt, this.ctx.character);
        if (this.forms) this.forms.update(dt);
    }

    /** The old land's holds go at once; the new land's are built when it has settled. */
    setRealm() { if (this.forms) this.forms.clear(); }

    get warmUpMeshes() { return [this.ctx.shrine.mesh, this.ctx.portal.mesh, this.ctx.portal.veil, ...this.forms.warmUpMeshes]; }
}
