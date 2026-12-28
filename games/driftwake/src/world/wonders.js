/**
 * THE LIVING WORLD [LANE WORLD]: one object main.js builds, feeds and steps.
 *
 * Owns the particles (wondersFx), the small props (wondersProps), the open ride
 * (wondersRide), the secrets, the creatures (life) and the weather's moods.
 * After a realm change it waits for the landmarks, caches and trials to stand,
 * then lays the rest out around them, a couple of milliseconds a frame.
 */
import { S } from "../core/settings.js";
import { bearingRad } from "../core/bearing.js";
import { realmToken } from "./realms.js";
import { WorldFx } from "./wondersFx.js";
import { SmallProps } from "./wondersProps.js";
import { OpenRide } from "./wondersRide.js";
import { WorldSecrets } from "./secrets.js";
import { WorldLife } from "./life.js";
import { WorldField } from "./wondersField.js";
import { WeatherMoods } from "./weatherMoods.js";

const SLICE_MS = 2;
/** Give up waiting for a trial line that will not build. */
const WAIT_S = 12;

export class LivingWorld {
    /** @param {Record<string, any>} ctx the shared ctx; see `attach` for the renderer half */
    constructor(ctx) {
        this.ctx = ctx;
        this.fx = new WorldFx(ctx);
        this.props = new SmallProps(ctx);
        this.ride = new OpenRide(ctx, this.fx, this.props);
        this.secrets = new WorldSecrets(ctx, this.fx, this.props, this.ride);
        this.life = new WorldLife(ctx);
        this.moods = null;
        ctx.living = this;
        this.field = new WorldField(ctx);
        ctx.landmarks.field = this.field;      // solid like the stones are
        ctx.secrets = this.secrets;
        this.stats = { buildMs: 0, maxSliceMs: 0, frames: 0, waited: 0 };
        this.setRealm(ctx.getRealm ? ctx.getRealm() : "cold");
    }

    /** The weather to give moods to, and the depth prepass the small props join. */
    attach(o) {
        if (o.weather) { this.moods = new WeatherMoods({ weather: o.weather, sky: this.ctx.sky, bus: this.ctx.bus }); this.moods.setRealm(this.realm); }
        if (o.depthPass) { this.props.registerPrepass(o.depthPass); this.field.registerPrepass(o.depthPass); }
    }

    get ready() { return this.ride.ready && this.secrets.ready; }

    /** @param {string} token */
    setRealm(token) {
        this.realm = realmToken(token);
        this.props.clear();
        this.ride.setRealm(this.realm);
        this.secrets.setRealm(this.realm);
        this.life.setRealm(this.realm);
        this.field.setRealm(this.realm);
        if (this.moods) this.moods.setRealm(this.realm);
        this.fx.rebuild("", 0, 0);
        this._gen = null; this._done = false; this._wait = 0;
    }

    *_build() {
        const a = bearingRad(S.windDirection);
        this.fx.rebuild(this.realm, Math.sin(a), Math.cos(a));
        yield 0;
        yield* this.ride.build();
        yield* this.secrets.build();
        this.props.upload();
        yield* this.field.build();
    }

    _standing() {
        const c = this.ctx;
        if (!c.landmarks._settled || c.landmarks.realm !== this.realm) return false;
        if (c.caches && c.caches.readyRealm !== this.realm) return false;
        return !c.trials || c.trials.readyRealm === this.realm;
    }

    /** AFTER weather.update (the moods scale this frame's haze). @param {number} dt */
    update(dt) {
        if (this.moods) this.moods.update(dt);
        if (dt > 0 && !this._done) this._step(dt);
        this.fx.update(dt);
        this.ride.update(dt);
        this.secrets.update(dt);
        this.life.update(dt);
        this.field.update(dt);
    }

    _step(dt) {
        if (!this._gen) {
            this._wait += dt;
            if (!this._standing() && this._wait < WAIT_S) return;
            this.stats.waited = +this._wait.toFixed(2); this.stats.buildMs = 0; this.stats.maxSliceMs = 0; this.stats.frames = 0;
            this._gen = this._build();
        }
        const t0 = performance.now();
        let t = t0;
        while (t - t0 < SLICE_MS) {
            const r = this._gen.next();
            t = performance.now();
            if (r.done) { this._done = true; this._gen = null; break; }
        }
        this.stats.buildMs += t - t0; this.stats.frames++;
        if (t - t0 > this.stats.maxSliceMs) this.stats.maxSliceMs = t - t0;
    }

    get warmUpMeshes() { return [this.fx.mesh, this.props.mesh, this.ride.mesh, this.life.mesh]; }

    /** Real triangles in every new pipeline behind the boot screen. */
    warmUpSeed(x, z) {
        const y = this.ctx.terrain.heightAt(x, z);
        this.fx.live(0, "ice", 1, x, y + 1, z, 1, 0, 1, 0, 2, 0.3, 1, 0.2, 1);
        this.life.warmUpSeed(x, z);
        const r = this.ride;
        r._nv = 0; r._ni = 0;
        r._q(r._v(x, y + 1, z, 0, -1, 1, 0), r._v(x + 1, y + 1, z, 1, -1, 1, 0), r._v(x, y + 2, z, 0, 1, 1, 0), r._v(x + 1, y + 2, z, 1, 1, 1, 0));
        r._row(0, 1, 0, 0, 10); r.geo.setDrawRange(0, 6); r.mesh.visible = true;
        r._p.needsUpdate = r._u.needsUpdate = r._i.needsUpdate = true;
        r._gain.value = 1;
    }

    finishWarmUp() {
        this.fx.clearLive(); this.life.finishWarmUp();
        this.ride._rows.fill(0); this.ride.geo.setDrawRange(0, 0); this.ride.mesh.visible = false;
    }

    get draws() { return 2 + (this.ride.mesh.visible ? 1 : 0) + (this.props.mesh.visible ? 3 : 0); }

    get debug() {
        return { realm: this.realm, ready: this.ready, build: this.stats, props: { verts: this.props.nv, tris: this.props.ni / 3 },
            field: this.field.stats, fx: this.fx.stats, ride: this.ride.debug, secrets: this.secrets.debug, life: this.life.stats, mood: this.moods ? this.moods.stats : null };
    }
}
