/**
 * A PLAIN GARRISON [M10 MISSION]: used only while combat/garrisons.js is not
 * there (node suites, an early build). Same handle, same three events.
 */
import { enemyLevelFor } from "../combat/combatData.js";

const MOST = 18, NEXT_AT = 2;

export class PlainGarrisons {
    /** @param {any} ctx */
    constructor(ctx) { this.ctx = ctx; this.live = null; }

    start(o) {
        this.stop();
        const total = o.waves.reduce((a, w) => a + w.reduce((b, q) => b + q[1], 0), 0) + (o.captain ? 1 : 0);
        const h = this.live = { o, alive: 0, wave: 0, waves: o.waves.length, total, killed: 0, state: "idle", ids: [], due: [], t: 0 };
        this._next(h);
        return h;
    }

    stop() {
        const h = this.live, E = this.ctx.enemies, R = this.ctx.registry;
        if (!h) return;
        for (const id of h.ids) { const s = R.slot(id); if (s >= 0 && R.hp[s] > 0) E.despawn(id); }
        this.live = null;
    }

    _next(h) {
        const bus = this.ctx.bus, o = h.o;
        if (h.wave < h.waves) {
            for (const [k, n] of o.waves[h.wave]) for (let i = 0; i < n; i++) h.due.push(k);
            h.wave++; h.state = "fight";
            bus.emit("garrison:wave", { id: o.id, wave: h.wave, waves: h.waves });
        } else if (o.captain && h.state !== "captain") {
            h.due.push(o.captain); h.state = "captain";
            bus.emit("garrison:captain", { id: o.id, name: o.captain });
        } else if (h.state !== "won") { h.state = "won"; bus.emit("garrison:won", { id: o.id }); }
    }

    update(dt) {
        const h = this.live;
        if (!h || !(dt > 0) || h.state === "won") return;
        const R = this.ctx.registry, E = this.ctx.enemies;
        h.t += dt;
        for (let i = h.ids.length - 1; i >= 0; i--) {
            const s = R.slot(h.ids[i]);
            if (s < 0 || R.hp[s] <= 0) { h.ids.splice(i, 1); h.killed++; }
        }
        if (h.due.length && h.ids.length < MOST) {
            const k = h.due[0], n = h.killed + h.ids.length, a = n * 2.4, r = h.state === "captain" ? 9 : 17 + (n % 3) * 3;
            const lv = enemyLevelFor(h.o.realm, h.o.level, 0.5, h.state === "captain" ? "elite" : "regular");
            const id = E.spawn(k, h.o.x + Math.sin(a) * r, h.o.z - Math.cos(a) * r, lv);
            if (id > 0) { h.ids.push(id); h.due.shift(); }
        }
        h.alive = h.ids.length;
        if (!h.due.length && h.alive <= (h.wave < h.waves ? NEXT_AT : 0)) this._next(h);
    }
}
