/**
 * THE WAYSIDE (lane CAMPAIGN): between two places something small turns up every
 * twenty to thirty seconds of open riding, close to the line the rider is on.
 *
 *   post    a lit post with a line on it; eight a land make a story
 *   loose   a light that bolts ahead of the board; catch it
 *   over    a lamp on a cairn, too high for the ground: take it from the air
 *   beset   one of the people with two of the Drift round them
 *
 * One at a time, never during an activity, a trial or a Warden, never near a
 * stone. Riding past costs nothing and nothing is said about it. Lands differ
 * in what turns up most. Save section "wayside": posts read, people helped.
 *
 * Drawn by one ActProps of its own and the open ride's live lights, which it
 * leaves alone while anyone else is using them. A steady frame allocates nothing.
 * Emits 'wayside:met' {kind, realm, x, z}, 'wayside:done' {kind, realm, n}.
 */
import { rngNext, rngSeed } from "../core/rng.js";
import { bus as sharedBus } from "./events.js";
import { ActProps } from "./journeysProps.js";
import { POSTS, THANKS, WAY_UI } from "./waysideText.js";
import { MARKS, MK, foesNear } from "./journeysMore.js";

const len2 = (x, z) => Math.sqrt(x * x + z * z);
const LANDS = ["cold", "sand", "ash"];
/** What turns up, in turn; the land's own temper. */
const TURN = {
    cold: ["post", "loose", "over", "post", "beset", "loose"],
    sand: ["post", "beset", "over", "loose", "post", "beset"],
    ash: ["over", "beset", "post", "loose", "over", "post"],
};
const TALK = ["loose", "beset", "over"];
const EVERY_S = 10, MORE_S = 7, RIDE_V = 7, AHEAD_M = 82, SIDE_M = 9, GONE_M = 150, LAST_S = 34;
const COL = { cold: "ice", sand: "gold", ash: "ember" };

export class Wayside {
    /** @param {Record<string, any>} ctx @param {any} journeys the engine: its acts lend their foes and their eyes */
    constructor(ctx, journeys) {
        this.ctx = ctx; this.J = journeys; this.bus = ctx.bus || sharedBus;
        this.props = new ActProps(ctx);
        this.kind = ""; this.on = false; this.t = 0; this.next = 12; this.turn = 0; this.mutes = 0;
        this.x = 0; this.z = 0; this.y = 0; this.v = 0; this.hx = 0; this.hz = 1; this.state = 0; this.seen = false;
        this.read = { cold: 0, sand: 0, ash: 0 }; this.helped = 0;
        this._rng = new Uint32Array(1); this._rng[0] = rngSeed(5, 71, 3, 9);
        // the shape ActProps reads
        this.acts = { on: false, kind: "wayside", realm: "cold", marks: new Float32Array(MARKS * MK), mn: 1, need: 1, have: 0, s: 0, form: "post" };
        this.stats = { met: 0, done: 0, byKind: {} };
        this._lit = false;
        this._off = ctx.progression.registerSaveSection("wayside", {
            serialize: () => ({ v: 1, read: { cold: this.read.cold, sand: this.read.sand, ash: this.read.ash }, helped: this.helped }),
            deserialize: (v) => {
                const R = v && typeof v === "object" && v.read && typeof v.read === "object" ? v.read : {};
                for (const r of LANDS) this.read[r] = Number.isInteger(R[r]) ? Math.max(0, Math.min(8, R[r])) : 0;
                this.helped = v && Number.isInteger(v.helped) && v.helped > 0 ? v.helped : 0;
                this.clear();
            },
        });
    }

    dispose() { if (this._off) this._off(); this.props.dispose(); }

    clear() { this.on = false; this.kind = ""; this.acts.on = false; this.props.hide(); this._dark(); this.next = 10; }

    /** Is this a moment for something small? 0 no, 1 all but a post, which has words of its own (someone is talking), 2 anything. */
    _open() {
        const J = this.J, q = J.quests, D = this.ctx.dialogue, P = this.ctx.progression, B = this.ctx.bosses;
        const H = this.ctx.strongholds;
        // [M10 MISSION] nothing beside the road before the first anchor is free, nor near one under siege
        if (H && (H.live || H.near !== "" || H.freedAll < 1)) return 0;
        if (J._held || J.acts.on || P.dead || (q.realm === "cold" && q.main.cold < 3)) return 0;
        if (B && B.state === "pending" && len2(B.ax - this.ctx.character.position.x, B.az - this.ctx.character.position.z) < 120) return 0;
        const st = this.ctx.stage;
        if (st && st.combat) return 0;
        return D && (D.current || D.queue.length) ? 1 : 2;
    }

    /** @param {number} dt @param {string} r */
    update(dt, r) {
        this.props.update(dt, this.acts);
        if (!(dt > 0)) return;
        const c = this.ctx.character;
        if (this.acts.realm !== r) { this.clear(); this.acts.realm = r; }
        if (!this.on) {
            // only riding counts: nothing gathers round one who stands
            const o = c.speed > RIDE_V ? this._open() : 0;
            if (o && (this.next -= dt) <= 0) this._place(r, c, o === 1);
            return;
        }
        this.t += dt;
        const p = c.position, d = len2(p.x - this.x, p.z - this.z);
        if (d < 40) this.seen = true;
        // ridden past: let it go, and something else may come
        if (d > GONE_M || (this.seen && d > 62 && this.state === 0) || this.t > LAST_S && d > 45 || this.J._held || this.J.acts.on) { this._over(); return; }
        this[this.kind](dt, c, d, r);
        if (this.on) this._light(r);
    }

    _place(r, c, mute) {
        const seq = TURN[r];
        let k = "";
        if (mute) k = TALK[this.mutes++ % 3];
        else {
            // what came during talk stands for its like in the list, so the posts get their turn
            const n = this.mutes; let i = 0;
            do k = seq[this.turn++ % seq.length]; while (k !== "post" && i++ < n);
            this.mutes = 0;
        }
        if (k === "post" && this.read[r] >= 8) k = "loose";
        const A = this.J.acts, l = c.speed || 1, hx = c.velocity.x / l, hz = c.velocity.z / l, T = this.ctx.terrain, S = this.ctx.shrine;
        const s0 = rngNext(this._rng, 0) < 0.5 ? -1 : 1;
        let ok = false;
        for (let i = 0; i < 10 && !ok; i++) {
            const m = (k === "loose" ? 34 : AHEAD_M) + (i % 5) * 7, s = s0 * (i > 4 ? -1 : 1) * (k === "loose" ? 3 : SIDE_M);
            const x = p0(c, 0) + hx * m - hz * s, z = p0(c, 1) + hz * m + hx * s;
            if (len2(x, z) > 500 || A.route.solid(x, z, 4)) continue;
            if (Math.abs(T.heightAt(x + 3, z) - T.heightAt(x - 3, z)) > 3 || Math.abs(T.heightAt(x, z + 3) - T.heightAt(x, z - 3)) > 3) continue;
            let near = false;
            for (let j = 0; S && S.positions && j < S.positions.length; j++) if (len2(S.positions[j].x - x, S.positions[j].z - z) < 58) near = true;
            const w = this.J.quests.waypoint;
            if (near || w && len2(w.x - x, w.z - z) < 35) continue;
            this.x = x; this.z = z; ok = true;
        }
        if (!ok) { this.next = 4; return; }
        this.kind = k; this.on = true; this.t = 0; this.state = 0; this.seen = false; this.v = 0; this.hx = hx; this.hz = hz;
        this.y = T.heightAt(this.x, this.z);
        this.next = EVERY_S + rngNext(this._rng, 0) * MORE_S;
        this.stats.met++; this.stats.byKind[k] = (this.stats.byKind[k] || 0) + 1;
        if (k !== "loose") {
            const a = this.acts, M = a.marks;
            M.fill(0); M[0] = this.x; M[1] = this.z; M[4] = Math.atan2(-hx, -hz); M[3] = 1;
            a.form = k === "post" ? "post" : k === "over" ? "cairn" : "person"; a.on = true;
            this.props.begin(a);
        }
        this.bus.emit("wayside:met", { kind: k, realm: r, x: this.x, z: this.z });
    }

    _over() { this.on = false; this.kind = ""; this.acts.on = false; this._dark(); }

    _done(r, glass, desc) {
        const n = this.kind === "post" ? this.read[r] : this.kind === "beset" ? this.helped : 0;
        this.stats.done++;
        this.bus.emit("reward", { kind: "glass", id: "glass", name: "Wake Glass", desc, amount: glass, source: "wayside" });
        this.bus.emit("wayside:done", { kind: this.kind, realm: r, n });
        this._over();
    }

    /* ------------------------------------------------------- the four kinds */

    post(dt, c, d, r) {
        if (d > 6.5) return;
        const n = this.read[r]++, T = POSTS[r];
        this.bus.emit("dialogue", { speaker: T.name + " " + (n + 1) + WAY_UI.of, lines: n === 7 ? [T.lines[n], T.last] : [T.lines[n]], id: "wayside." + r + n, tint: "", aside: true });
        this._done(r, n === 7 ? 40 : 4, n === 7 ? WAY_UI.all : T.name);
        this.ctx.progression.save();
    }

    loose(dt, c, d, r) {
        const p = c.position, T = this.ctx.terrain, A = this.J.acts;
        // it keeps the rider's own way, a little off it, and tires
        const l = c.speed || 1, w = Math.sin(this.t * 1.3) * 0.55, fx = c.velocity.x / l, fz = c.velocity.z / l;
        const ax = fx * Math.cos(w) - fz * Math.sin(w), az = fx * Math.sin(w) + fz * Math.cos(w), e = Math.min(1, dt * 2);
        if (c.speed > 3) { this.hx += (ax - this.hx) * e; this.hz += (az - this.hz) * e; }
        if (A.route.solid(this.x + this.hx * 7, this.z + this.hz * 7, 2)) { const q = this.hx; this.hx -= this.hz * dt * 6; this.hz += q * dt * 6; }
        const to = this.t < 14 ? 13.4 - this.t * 0.38 : 0, go = d > 48 ? 5 : to;
        this.v += (go - this.v) * Math.min(1, dt * 3);
        this.x += this.hx * this.v * dt; this.z += this.hz * this.v * dt; this.y = T.heightAt(this.x, this.z);
        if (this.t > 24) { this._over(); return; }
        if (d < 3.6 && this.t > 0.5) { c.mana = Math.min(c.manaMax, c.mana + c.manaMax * 0.4); void p; this._done(r, 5, WAY_UI.caught); }
    }

    over(dt, c, d, r) {
        if (d < 3.4 && c.airborne) { c.mana = Math.min(c.manaMax, c.mana + c.manaMax * 0.25); this.acts.marks[2] = 2; this._done(r, 6, WAY_UI.over); }
    }

    beset(dt, c, d, r) {
        const A = this.J.acts;
        if (this.state === 0) {
            if (d > 55) return;
            const was = A.realm; A.realm = r; A._send(this.x, this.z, 0, 4.5, 2); A.realm = was;
            this.state = 1; this.t = 0;
            this.bus.emit("dialogue", { speaker: "", lines: [WAY_UI.help], id: "wayside.help", bark: true, tint: "" });
            return;
        }
        if (this.t < 1 || foesNear(A, this.x, this.z, 40) > 0 || d > 14) return;
        const n = this.helped++;
        this.acts.marks[2] = 2;
        c.health = Math.min(c.healthMax, c.health + c.healthMax * 0.12);
        this.bus.emit("dialogue", { speaker: "", lines: [THANKS[r][n % 3]], id: "wayside.thanks", tint: "", aside: true });
        this._done(r, 8, WAY_UI.helped);
        this.ctx.progression.save();
    }

    /* -------------------------------------------------------------- lights */

    _dark() {
        if (!this._lit) return;
        this._lit = false;
        const L = this.ctx.living;
        if (L && L.fx && !this.J.fx._borrowed) for (let i = 6; i < 8; i++) L.fx.live(i, "ice", 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0);
    }

    /** Slots 6 and 7, when neither the engine nor a spirit has them. */
    _light(r) {
        const L = this.ctx.living, F = L && L.fx;
        if (!F || this.J.fx._borrowed || L.ride && (L.ride.star.state || L.ride.spirit.state)) { this._lit = false; return; }
        this._lit = true;
        const post = this.kind === "post", yaw = this.acts.marks[4], col = COL[r];
        const h = this.kind === "over" ? 3.7 : this.kind === "loose" ? 1.2 : post ? 2.3 : 2.6;
        const x = this.x + (post ? Math.cos(yaw) * 0.62 : 0), z = this.z - (post ? Math.sin(yaw) * 0.62 : 0);
        F.live(6, col, 1, x, this.y + h, z, 0.12, 0, 0.3, 0, 0.8, this.kind === "beset" ? 0.2 : 0.46, 0.2, 0.1, 1.4);
        F.live(7, col, 1, x, this.y + h, z, 0.5, 0, this.kind === "loose" ? 0.6 : 2.6, 0, 1.6, 0.14, 0.8, 0.35, 1.1);
    }
}
const p0 = (c, i) => (i ? c.position.z : c.position.x);
