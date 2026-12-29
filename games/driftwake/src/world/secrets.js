/**
 * SECRETS [LANE WORLD]: four hidden places in every realm.
 *
 * None is listed anywhere until it is found: they lie in hollows and lees, with
 * a faint light over them that shows from about seventy metres. One in each
 * realm is buried: only its top shows, and carving over it brings it up.
 *
 * For the journal and the story: `counts(realm)` -> {found, total, everywhere},
 * `list(realm)` -> [{id, name, text, found}] (name and text empty until found).
 * Emits 'secret:near' {realm, id} once, 'secret:carve' {realm, id, share} as a
 * buried one starts to move, 'secret:found' {realm, id, name, text, found, total}.
 */
import { rngNext, rngSeed } from "../core/rng.js";
import { REALM_ORDER, realmToken } from "./realms.js";
import { SECRET_FORMS } from "./wondersProps.js";

/** Length in the plane. (Math.hypot allocates; these run every frame.) */
const len2 = (x, z) => Math.sqrt(x * x + z * z);

const FIND_R = 4.6, CARVE_R = 7, CARVE_M = 30, NEAR_R = 45;
const GLASS = 10, XP_SHARE = 0.03;

export const SECRETS = {
    cold: [
        { id: "camp", name: "The Small Camp", text: "Three boards, one fire, no tracks leading away." },
        { id: "sleeper", name: "The Rider in the Ice", text: "He sat down to rest. The cold was very gentle about it." },
        { id: "bell", name: "The Bell Under the Snow", text: "They rang it to bring riders home. It still hums a little.", buried: 2.1 },
        { id: "boards", name: "Nine Boards", text: "Nine rode out from here. Someone came back to stand the boards up." },
    ],
    sand: [
        { id: "well", name: "The Dry Well", text: "The bucket is polished from use. The rope never reached the end." },
        { id: "boat", name: "The Lantern Boat", text: "There was a river here once. The lamp has not been told." },
        { id: "face", name: "The Buried Face", text: "The sand kept every line of it. No one is left who knows the name.", buried: 0.85 },
        { id: "flower", name: "The Glass Flower", text: "Lightning struck the dune, and the dune answered." },
    ],
    ash: [
        { id: "forge", name: "The Apprentice's Forge", text: "A small anvil, for small hands. The hammer was put down carefully." },
        { id: "ember", name: "The Kept Ember", text: "Someone cupped the last warm coal, and turned to stone around it." },
        { id: "chain", name: "The Open Link", text: "The Furnace was chained so it could not be moved. One link was let go.", buried: 1.0 },
        { id: "table", name: "Six Cups", text: "Six cups for six Wardens. One is still warm." },
    ],
};

export class WorldSecrets {
    /** @param {Record<string, any>} ctx @param {any} fx @param {any} props @param {any} ride */
    constructor(ctx, fx, props, ride) {
        this.ctx = ctx; this.fx = fx; this.props = props; this.ride = ride;
        this.terrain = ctx.terrain; this.character = ctx.character; this.bus = ctx.bus;
        this.found = { cold: {}, sand: {}, ash: {} };
        this.x = new Float32Array(4); this.z = new Float32Array(4); this.yaw = new Float32Array(4);
        this.up = new Float32Array(4);          // buried ones: 0 under .. 1 out
        this._src = new Int16Array(4).fill(-1);
        this._near = new Uint8Array(4); this._told = new Uint8Array(4);
        this.realm = "cold"; this.ready = false; this.placed = 0;
        const P = ctx.progression;
        this._off = P && P.registerSaveSection ? P.registerSaveSection("wonders", {
            serialize: () => ({
                secrets: Object.fromEntries(REALM_ORDER.map((r) => [r, Object.keys(this.found[r])])),
                lines: Object.keys(ride.firsts.lines), leaps: Object.keys(ride.firsts.leaps),
            }),
            deserialize: (v) => {
                for (const r of REALM_ORDER) {
                    this.found[r] = {};
                    const L = v && v.secrets && Array.isArray(v.secrets[r]) ? v.secrets[r] : [];
                    for (const id of L) if (SECRETS[r].some((s) => s.id === id)) this.found[r][id] = 1;
                }
                const book = (L) => Object.fromEntries((Array.isArray(L) ? L : []).filter((q) => typeof q === "string").map((q) => [q, 1]));
                ride.firsts.lines = book(v && v.lines); ride.firsts.leaps = book(v && v.leaps);
                this._restore();
            },
        }) : null;
    }

    /** @param {string} token */
    setRealm(token) {
        this.realm = realmToken(token);
        this.ready = false; this.placed = 0;
        this._near.fill(0); this._told.fill(0); this._src.fill(-1); this.up.fill(0);
    }

    counts(realm) {
        const t = realmToken(realm || this.realm);
        let all = 0;
        for (const r of REALM_ORDER) all += Object.keys(this.found[r]).length;
        return { found: Object.keys(this.found[t]).length, total: SECRETS[t].length, everywhere: all, of: 12 };
    }

    list(realm) {
        const t = realmToken(realm || this.realm);
        return SECRETS[t].map((s) => (this.found[t][s.id] ? { id: s.id, name: s.name, text: s.text, found: true } : { id: s.id, name: "", text: "", found: false }));
    }

    /** Hollows: ground its surroundings look over, flat enough to stand things on. */
    *build() {
        const T = this.terrain, t = this.realm, ri = REALM_ORDER.indexOf(t), R = new Uint32Array([rngSeed(ri + 1, 4099, 21, 9)]);
        const C = [];
        for (let q = 0; q < 900; q++) {
            if (q % 30 === 0) yield 0;
            const a = rngNext(R, 0) * Math.PI * 2, r = 130 + Math.sqrt(rngNext(R, 0)) * 360, x = Math.sin(a) * r, z = Math.cos(a) * r;
            const y = T.heightAt(x, z);
            let rim = 0, lo = Infinity, flat = 0;
            for (let k = 0; k < 8; k++) {
                const b = k * Math.PI / 4, h = T.heightAt(x + Math.sin(b) * 20, z + Math.cos(b) * 20) - y;
                rim += Math.min(h, 6); lo = Math.min(lo, h);
                flat = Math.max(flat, Math.abs(T.heightAt(x + Math.sin(b) * 3, z + Math.cos(b) * 3) - y));
            }
            if (flat > 0.9 || rim < 8) continue;
            if (!this.ride.clear(x, z, 9) || this.ride._nearLines(x, z, 24, 6)) continue;
            C.push({ x, z, s: rim / 8 + lo * 0.4 - flat, a });
        }
        C.sort((a, b) => b.s - a.s);
        const kept = [];
        for (let gap = 190; gap >= 70 && kept.length < 4; gap -= 40) {
            for (const c of C) {
                if (kept.length >= 4) break;
                if (kept.every((k) => len2(k.x - c.x, k.z - c.z) > gap)) kept.push(c);
            }
        }
        const col = t === "cold" ? "ice" : (t === "sand" ? "gold" : "ember");
        for (let k = 0; k < kept.length; k++) {
            const s = SECRETS[t][k], c = kept[k];
            this.x[k] = c.x; this.z[k] = c.z; this.yaw[k] = c.a + 0.6;
            // rows 1..4 of the lift table: how far under it lies
            this.props.add(SECRET_FORMS[s.id], c.x, c.z, this.yaw[k], 500 + ri * 20 + k, k + 1, k);
            this._src[k] = this.fx.addSource(col, 1, c.x, T.heightAt(c.x, c.z) + 2.2, c.z, 1.1, 0, 0.9, 0, 4.5, 0.12, 2.6, 0.5, 0.9, 95);
            yield 0;
        }
        this.placed = kept.length;
        this.ready = true;
        this._restore();
    }

    /** Put what the save says back on the ground. */
    _restore() {
        if (!this.ready) return;
        const L = SECRETS[this.realm];
        for (let k = 0; k < this.placed; k++) {
            const got = !!this.found[this.realm][L[k].id];
            this.up[k] = got || !L[k].buried ? 1 : 0;
            this._lift(k);
            this.fx.setSourceStrength(this._src[k], got ? 0.25 : 0.9);
        }
    }

    _lift(k) {
        const d = SECRETS[this.realm][k].buried || 0, u = this.up[k];
        this.props.lift.value[k + 1] = -d * (1 - u * u * (3 - 2 * u));
        if (u >= 1) this.props.rise(k + 1);
    }

    /** @param {number} dt */
    update(dt) {
        if (dt <= 0 || !this.ready) return;
        const c = this.character, L = SECRETS[this.realm], F = this.found[this.realm];
        for (let k = 0; k < this.placed; k++) {
            const s = L[k], d = len2(c.position.x - this.x[k], c.position.z - this.z[k]);
            if (d > NEAR_R) continue;
            if (F[s.id]) { if (this.up[k] < 1) { this.up[k] = Math.min(1, this.up[k] + dt * 1.2); this._lift(k); } continue; }
            if (!this._near[k]) { this._near[k] = 1; if (this.bus) this.bus.emit("secret:near", { realm: this.realm, id: s.id, x: this.x[k], z: this.z[k], buried: !!s.buried }); }
            if (s.buried && this.up[k] < 1) {
                if (d < CARVE_R && c.surf > 0.5 && !c.airborne) {
                    this.up[k] = Math.min(1, this.up[k] + c.speed * dt / CARVE_M);
                    this._lift(k);
                    if (!this._told[k]) { this._told[k] = 1; if (this.bus) this.bus.emit("secret:carve", { realm: this.realm, id: s.id, share: +this.up[k].toFixed(2), x: this.x[k], z: this.z[k] }); }
                }
                if (this.up[k] < 1) continue;
            }
            if (d < (s.buried ? CARVE_R : FIND_R)) this._found(k, s, F);
        }
    }

    _found(k, s, F) {
        F[s.id] = 1;
        this.fx.setSourceStrength(this._src[k], 0.25);
        const n = this.counts(this.realm), P = this.ctx.progression;
        if (this.bus) {
            this.bus.emit("secret:found", { realm: this.realm, id: s.id, name: s.name, text: s.text, found: n.found, total: n.total, x: this.x[k], z: this.z[k] });
            this.bus.emit("reward", { kind: "glass", id: "glass", name: "Wake Glass", desc: s.name, amount: GLASS, source: "secret" });
            this.bus.emit("hint", { id: "secret." + this.realm + "." + s.id, text: s.name + ". " + s.text, ttl: 7 });
        }
        if (P && P.xpNeed > 0) P.addXP(Math.max(1, Math.round(P.xpNeed * XP_SHARE)), "secret");
        if (P && P.save) P.save();
    }

    get debug() {
        return { ready: this.ready, placed: this.placed, counts: this.counts(this.realm),
            at: Array.from({ length: this.placed }, (_, k) => ({ id: SECRETS[this.realm][k].id, x: +this.x[k].toFixed(1), z: +this.z[k].toFixed(1), up: +this.up[k].toFixed(2) })) };
    }
}
