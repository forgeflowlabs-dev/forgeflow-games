/**
 * WEATHER MOODS [LANE WORLD]: the sky changes its mind over minutes.
 *
 * vfx/weather.js owns the grains and the realm's haze; this scales both, and
 * the wind that cloak, sound and grains all read (`S.windStrength`). A mood
 * holds for one to three minutes and crosses over in twenty seconds. The haze
 * multiplier is capped so a landmark at 200 m still reads in the worst of it.
 *
 * Emits 'weather:mood' { realm, mood, label, wind } as a mood sets in.
 */
import { S } from "../core/settings.js";
import { REALM_ORDER, realmToken } from "./realms.js";
import { rngNext, rngSeed } from "../core/rng.js";

const CROSS_S = 20;

/** haze, wind, grains, alpha: multipliers on the realm's own weather. */
export const MOODS = {
    cold: [
        { id: "clear", label: "Clear and still", haze: 0.62, wind: 0.65, count: 0.40, alpha: 0.75, w: 3 },
        { id: "wind", label: "A driving wind", haze: 0.95, wind: 1.60, count: 1.00, alpha: 1.00, w: 3 },
        { id: "storm", label: "Snowstorm", haze: 1.25, wind: 2.30, count: 1.70, alpha: 1.30, w: 2 },
    ],
    sand: [
        { id: "clear", label: "Clear and hot", haze: 0.60, wind: 0.60, count: 0.40, alpha: 0.75, w: 3 },
        { id: "wind", label: "Blowing sand", haze: 1.00, wind: 1.40, count: 1.10, alpha: 1.05, w: 3 },
        { id: "haze", label: "Sand haze", haze: 1.15, wind: 0.95, count: 1.60, alpha: 1.15, w: 2 },
    ],
    ash: [
        { id: "still", label: "Still air", haze: 0.65, wind: 0.60, count: 0.55, alpha: 0.85, w: 3 },
        { id: "ashfall", label: "Ash fall", haze: 1.20, wind: 0.80, count: 1.80, alpha: 1.25, w: 2 },
        { id: "embers", label: "Ember wind", haze: 0.85, wind: 1.90, count: 1.40, alpha: 1.35, w: 3 },
    ],
};

export class WeatherMoods {
    /** @param {Record<string, any>} ctx needs `weather` and `sky` */
    constructor(ctx) {
        this.weather = ctx.weather;
        this.sky = ctx.sky;
        this.bus = ctx.bus;
        this._rng = new Uint32Array(1);
        this.haze = 1; this.wind = 1; this.count = 1; this.alpha = 1;
        this._f = new Float32Array(4);
        this._windBase = S.windStrength; this._windPut = S.windStrength;
        this._countBase = 0; this._countPut = -1;
        this._alphaBase = [0, 0, 0]; this._alphaPut = [-1, -1, -1];
        this._applied = -1;
        this.setRealm("cold");
    }

    /** @param {string} token */
    setRealm(token) {
        const t = realmToken(token);
        this.realm = t;
        this._rng[0] = rngSeed(REALM_ORDER.indexOf(t) + 1, 911, 5, 2);
        this.index = 0;
        this.left = 50 + rngNext(this._rng, 0) * 40;
        this.cross = 1;
        const m = MOODS[t][0];
        this.haze = m.haze; this.wind = m.wind; this.count = m.count; this.alpha = m.alpha;
        this._applied = -1;
    }

    get mood() { return MOODS[this.realm][this.index]; }

    /** Set in a mood now (the probe, and the story). @param {string|number} m */
    set(m, seconds) {
        const L = MOODS[this.realm];
        const i = typeof m === "number" ? m : L.findIndex((q) => q.id === m);
        if (i < 0 || i >= L.length) return false;
        this._f[0] = this.haze; this._f[1] = this.wind; this._f[2] = this.count; this._f[3] = this.alpha;
        this.index = i; this.cross = 0;
        this.left = seconds || 65 + rngNext(this._rng, 0) * 110;
        if (this.bus) this.bus.emit("weather:mood", { realm: this.realm, mood: L[i].id, label: L[i].label, wind: L[i].wind });
        return true;
    }

    _next() {
        const L = MOODS[this.realm];
        let sum = 0;
        for (let i = 0; i < L.length; i++) if (i !== this.index) sum += L[i].w;
        let r = rngNext(this._rng, 0) * sum;
        for (let i = 0; i < L.length; i++) {
            if (i === this.index) continue;
            r -= L[i].w;
            if (r <= 0) { this.set(i); return; }
        }
    }

    /** AFTER weather.update: sky.update() rebuilds uFog every frame. */
    update(dt) {
        if (dt > 0) {
            this.left -= dt;
            if (this.left <= 0) this._next();
            if (this.cross < 1) {
                this.cross = Math.min(1, this.cross + dt / CROSS_S);
                const m = MOODS[this.realm][this.index], k = this.cross * this.cross * (3 - 2 * this.cross), f = this._f;
                this.haze = f[0] + (m.haze - f[0]) * k; this.wind = f[1] + (m.wind - f[1]) * k;
                this.count = f[2] + (m.count - f[2]) * k; this.alpha = f[3] + (m.alpha - f[3]) * k;
            }
        }
        this._apply();
    }

    _apply() {
        const W = this.weather;
        this.sky.uniforms.uFog.value.x *= this.haze;
        // A value someone else has written since is the new base.
        if (S.windStrength !== this._windPut) this._windBase = S.windStrength;
        S.windStrength = this._windPut = this._windBase * this.wind;
        if (!W || !W._baseAlpha) return;
        const a = W._baseAlpha;
        let stale = Math.abs(this._applied - this.count) > 0.02;
        if (W._baseCount !== this._countPut) { this._countBase = W._baseCount; stale = true; }
        if (a.x !== this._alphaPut[0] || a.y !== this._alphaPut[1] || a.z !== this._alphaPut[2]) {
            this._alphaBase[0] = a.x; this._alphaBase[1] = a.y; this._alphaBase[2] = a.z; stale = true;
        }
        if (!stale) return;
        this._applied = this.count;
        W._baseCount = this._countPut = Math.min(4096, Math.round(this._countBase * this.count));
        a.set(Math.min(1, this._alphaBase[0] * this.alpha), Math.min(1, this._alphaBase[1] * this.alpha), Math.min(1, this._alphaBase[2] * this.alpha));
        this._alphaPut[0] = a.x; this._alphaPut[1] = a.y; this._alphaPut[2] = a.z;
        W._applyEdge(W.edge01, true);
    }

    get stats() {
        return { realm: this.realm, mood: this.mood.id, left: Math.round(this.left), cross: +this.cross.toFixed(2),
            haze: +this.haze.toFixed(2), wind: +this.wind.toFixed(2), grains: this.weather ? this.weather.count : 0 };
    }
}
