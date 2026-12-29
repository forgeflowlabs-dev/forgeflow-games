/**
 * WEIGHT: what a blow does to the body it lands on, as a picture.
 *
 * Every hit throws the body back from the rider and lets it swing upright again:
 * far for an imp, a few degrees for a Warden, and more for a Wave than a bolt.
 * A broken stance throws pieces of armour, then the body hangs forward, open,
 * until the moment is over. Nothing here moves a hit box or changes a number.
 *
 * The registry's event ring says what landed; `update` writes the lean straight
 * into the renderer's arrays (meshEnemies.js `leanX/leanZ/drop`).
 */
import { PROP } from "./bosses/props.js";
import { rngSeed, rngNext } from "../core/rng.js";
import { ENEMY_MAX } from "./pool.js";

const N = ENEMY_MAX;
/** Radians at the peak of the swing for a full blow, by tier: imp .. Warden. */
const LEAN = [0.62, 0.55, 0.44, 0.32, 0.27, 0.21];
/** The rider looks along the blow, where a body falling straight back hardly
 *  shows: so it is thrown a little to one side as well, left and right in turn. */
const ASIDE = 0.75;
/** How long a body takes to come back, by tier: big things are slow. */
const BACK_S = [0.34, 0.36, 0.42, 0.52, 0.60, 0.78];
/** How much of a full blow each spell is. */
const PUSH = { bolt: 0.42, splash: 0.18, whip: 0.30, wave: 1, bloom: 1, spikes: 0.9, fling: 1.1, carve: 1, shatter: 0.8 };
/** Metres a Bloom or a Vortex throw lifts the picture of a small body. */
const HOP = { bloom: 0.75, spikes: 0.35, carve: 0.4 };
const RISE_S = 0.045;
const SLUMP = 0.24, SLUMP_BIG = 0.17;
/** Pieces of armour a broken stance sheds, by tier. */
const BITS = [0, 0, 2, 3, 4, 6];

export class Weight {
    /** @param {import("./enemies.js").Enemies} e */
    constructor(e) {
        this.e = e;
        const f = () => new Float32Array(N);
        this.t = f().fill(9); this.a = f(); this.dx = f(); this.dz = f();
        this.hop = f(); this.shiver = f(); this.slump = f();
        this.rng = new Uint32Array(1);
        this.rng[0] = rngSeed(77, 13, 5, 1);
        /** Counters for the checks. */
        this.stats = { blows: 0, breaks: 0, bits: 0 };
    }

    reset(i) { this.t[i] = 9; this.a[i] = this.hop[i] = this.shiver[i] = this.slump[i] = 0; }

    /** Is this spell one that always staggers the picture of a body? */
    heavy(tag) { return (PUSH[tag] || 0) >= 0.8; }

    /** Event `ev` of the registry landed on body `i`. */
    blow(i, ev) {
        const e = this.e, reg = e.registry, type = reg.evType[ev], tier = reg.evTier[ev], tag = reg.evTag[ev];
        const p = e.controller.position;
        let k;
        if (type === 2) { k = 1.25; this.stats.breaks++; this._shed(i, tier); }
        else if (type !== 0) return;
        else if (tag === "vortex") { this.shiver[i] = 0.22; return; }
        else {
            k = PUSH[tag] === undefined ? 0.3 : PUSH[tag];
            // A blow that takes a real share of it throws it further.
            k *= 0.85 + Math.min(0.5, reg.evShare[ev] * 1.5);
        }
        const a = LEAN[tier] * k;
        // A small hit never cuts a big swing short.
        if (this.t[i] < BACK_S[tier] && a < this.a[i] * (1 - this.t[i] / BACK_S[tier])) return;
        const dx = e.x[i] - p.x, dz = e.z[i] - p.z, l = Math.sqrt(dx * dx + dz * dz) || 1;
        const q = this.stats.blows & 1 ? ASIDE : -ASIDE;
        this.t[i] = 0; this.a[i] = a; this.dx[i] = (dx - dz * q) / l; this.dz[i] = (dz + dx * q) / l;
        if (type === 0 && tier >= 3 && this.heavy(tag)) this._chip(i, tier, dx / l, dz / l, q);
        this.hop[i] = tier <= 2 && HOP[tag] !== undefined ? HOP[tag] * (1 - tier * 0.25) : 0;
        this.stats.blows++;
    }

    /** A heavy blow on a big body knocks dust and splinters off the struck side. */
    _chip(i, tier, dx, dz, q) {
        const e = this.e, u = e.units[e.unitOf[i]];
        if (!e.spray) return;
        for (let k = 0; k < 4 + tier * 2; k++) {
            const a = rngNext(this.rng, 0) * 2 - 1, v = 2.5 + rngNext(this.rng, 0) * 3;
            e.spray.emit(e.x[i] - dx * u.radius, e.y[i] + u.height * (0.45 + 0.35 * rngNext(this.rng, 0)), e.z[i] - dz * u.radius,
                (-dz * (q + a) - dx * 0.4) * v, 1.5 + rngNext(this.rng, 0) * 3, (dx * (q + a) - dz * 0.4) * v, 0.05 + 0.014 * tier, 0.6, 1, 1.4);
        }
    }

    /** Plates, or shards of the land they are made of, fly off the far side. */
    _shed(i, tier) {
        const e = this.e, P = e.props, u = e.units[e.unitOf[i]];
        const h = u.height, n = BITS[tier];
        if (e.spray) for (let k = 0; k < 6 + tier * 3; k++) {
            const a = rngNext(this.rng, 0) * Math.PI * 2, v = 2 + rngNext(this.rng, 0) * 3;
            e.spray.emit(e.x[i], e.y[i] + h * 0.65, e.z[i], Math.sin(a) * v, 2 + rngNext(this.rng, 0) * 3, Math.cos(a) * v, 0.05 + 0.012 * tier, 0.7, 1, 1.2);
        }
        if (P === null || n === 0) return;
        const kind = e.vis && e.vis.realm === "cold" ? PROP.CORE : PROP.BOULDER;
        const s = (0.10 + 0.05 * tier) * (kind === PROP.CORE ? 1.3 : 0.55);
        for (let k = 0; k < n; k++) {
            const a = (k + rngNext(this.rng, 0)) / n * Math.PI * 2, r = u.radius + 1.6 + rngNext(this.rng, 0) * 2.4;
            const x = e.x[i], z = e.z[i];
            if (P.throwTo(kind, x + Math.sin(a) * u.radius, e.y[i] + h * (0.45 + 0.4 * rngNext(this.rng, 0)), z - Math.cos(a) * u.radius,
                x + Math.sin(a) * r, z - Math.cos(a) * r, 0.45 + rngNext(this.rng, 0) * 0.25, 0.8, s) >= 0) this.stats.bits++;
        }
    }

    /** @param {number} dt */
    update(dt) {
        const e = this.e, vis = e.vis;
        if (dt <= 0 || !vis || !vis.leanX) return;
        const reg = e.registry;
        for (let i = 0; i < N; i++) {
            if (!e.alive[i]) continue;
            const s = reg.slot(e.id[i]);
            if (s < 0) { vis.leanX[i] = vis.leanZ[i] = vis.drop[i] = 0; continue; }
            const tier = reg.tier[s], back = BACK_S[tier], dead = reg.hp[s] <= 0;
            this.t[i] += dt;
            const t = this.t[i];
            let k = 0, up = 0;
            if (t < RISE_S) k = t / RISE_S;
            else if (t < RISE_S + back) {
                // Back through upright, a little past it, and still.
                const u = (t - RISE_S) / back;
                k = (1 - u) * (1 - u) * Math.cos(u * 5.2);
            }
            if (this.hop[i] > 0) { const u = t / 0.42; if (u < 1) up = this.hop[i] * 4 * u * (1 - u); else this.hop[i] = 0; }
            let lx = this.dx[i] * this.a[i] * k, lz = this.dz[i] * this.a[i] * k;
            if (this.shiver[i] > 0) {
                this.shiver[i] -= dt;
                const q = LEAN[tier] * 0.22;
                lx += Math.sin(e._time * 31 + i) * q; lz += Math.cos(e._time * 27 + i * 2) * q;
            }
            const broken = !dead && reg.time < reg.breakUntil[s];
            // Down quickly, up slowly, and up before the window has closed.
            const want = broken && reg.breakUntil[s] - reg.time > 0.3 ? 1 : 0;
            this.slump[i] += (want - this.slump[i]) * Math.min(1, dt * (want ? 9 : 5));
            const m = this.slump[i];
            if (m > 0.002) {
                const q = (tier >= 4 ? SLUMP_BIG : SLUMP) * m * (1 + 0.12 * Math.sin(e._time * 4.2));
                lx += Math.sin(e.yaw[i]) * q; lz -= Math.cos(e.yaw[i]) * q;
                up -= 0.045 * m * e.units[e.unitOf[i]].height;
                if (vis.hitGlow) vis.hitGlow[i] = Math.max(vis.hitGlow[i], m * (0.16 + 0.10 * Math.sin(e._time * 9)));
            }
            vis.leanX[i] = lx; vis.leanZ[i] = lz; vis.drop[i] = up;
        }
    }
}
