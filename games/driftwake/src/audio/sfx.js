/**
 * The fight's and the world's sounds [M10 PLACE]: a pool of placed voices that play
 * the recordings named in soundTable.js.
 *
 *   sfx.trigger(name, x, y, z)     one event, where it happens
 *   sfx.loopStart / loopStop / loopAt     a held sound
 *
 * A placed sound falls off with distance, arrives late (sound is slow), loses its
 * highs to the air, goes dull behind stone, and comes back once off the nearest
 * stone (world/solids.js). A voice is taken from the least important sound.
 *
 * Runs under audio.js's master (mute, sleep, limiter) and the SOUND FX slider.
 * Only the land he is in is decoded; the next land's recordings load on arrival.
 * Counts every trigger, audible or not: `stats` is what the tests read. No
 * Math.random; one buffer source per sound is the only allocation (they are single
 * use by design), none on a quiet frame.
 */
import { noiseBuffer, looper, osc, gain, filter, panner, hitEnv, holdEnv, releaseEnv, glide } from "./graph.js";
import { COMMON, EVENTS, LANDED } from "./soundTable.js";

const VOICES = 32;
/** The recordings die away long before their files end: past this much of its length a voice is free to take. */
const HEARD = 0.6;
const FAR = 7, REACH = 75;
const LANDS = ["cold", "sand", "ash"];
/** Pitch of what is made on the spot, and of the shared recordings, per land. */
const PITCH = { cold: 1.0, sand: 0.97, ash: 0.92 };
/** Metres a sound travels in a second, a little quick so a far fight still feels tied to its picture. */
const SOUND = 480;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

class SfxSystem {
    constructor() {
        /** @type {AudioContext|null} */
        this.ctx = null;
        this.master = null;
        this._attached = false;
        /** Trigger counters, one fixed slot per event name. */
        this.counts = {}; this._last = {}; this._take = {};
        for (const n in EVENTS) { this.counts[n] = 0; this._last[n] = -9; if (EVENTS[n].set) this._take[EVENTS[n].set] = 0; }
        /** @type {Map<string, AudioBuffer>} decoded, by file */
        this._buffers = new Map();
        this._raw = new Map(); this._asked = new Set();
        this.loaded = 0; this.failed = 0; this.error = null;
        this.voices = []; this._n = 0;
        this._lx = 0; this._ly = 0; this._lz = 0; this._yaw = 0;
        this.land = "cold";
        this._hp = -1; this._char = null;
        this._applied = 1;
        /** Events another layer voices (watch.js): counted here, not played. */
        this.external = null;
        /** @type {((name:string, event:object, level:number)=>void)|null} a voice is about to sound */
        this.onTrigger = null;
        /** @type {import("../world/solids.js").Solids|null} */
        this.solids = null;
        this._loops = {};
        for (const n in EVENTS) if (EVENTS[n].loop) this._loops[n] = { on: false, src: null, g: null, f: null, p: null, x: 0, y: 0, z: 0, placed: false, buf: null };
        this.stolen = 0; this.echoes = 0;
    }

    // ------------------------------------------------------------------ load

    _files(land) {
        const out = [];
        if (land) { for (const s in LANDED) for (let i = 0; i < LANDED[s]; i++) out.push(s + "_" + land + "_" + i); }
        else for (const s in COMMON) for (let i = 0; i < COMMON[s]; i++) out.push(s + "_" + i);
        return out;
    }

    /** Fetch the shared recordings and one land's. Needs no context. */
    prefetch(land) {
        const l = LANDS.includes(land) ? land : this.land;
        for (const f of this._files("").concat(this._files(l))) this._get(f);
    }

    _get(name) {
        if (this._asked.has(name)) return;
        this._asked.add(name);
        let url;
        try { url = new URL("../../assets/sfx/set/" + name + ".ogg", import.meta.url).href; } catch (e) { url = "assets/sfx/set/" + name + ".ogg"; }
        fetch(url).then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.arrayBuffer(); })
            .then((b) => { this._raw.set(name, b); if (this.ctx) this._decode(name); })
            .catch((e) => this._fail(name, e));
    }

    _decode(name) {
        const raw = this._raw.get(name);
        if (!this.ctx || !raw) return;
        this._raw.delete(name);
        this.ctx.decodeAudioData(raw).then((b) => { this._buffers.set(name, b); this.loaded++; }).catch((e) => this._fail(name, e));
    }

    _fail(name, e) { this.failed++; if (!this.error) this.error = name + ": " + (e && e.message ? e.message : String(e)); }

    /** Every recording this land needs is decoded. */
    ready(land) {
        for (const f of this._files("").concat(this._files(land || this.land))) if (!this._buffers.has(f)) return false;
        return true;
    }

    _file(set, k) { return LANDED[set] ? set + "_" + this.land + "_" + k % LANDED[set] : set + "_" + k % COMMON[set]; }

    /** A recording of this event is there to be played. */
    has(name) { const e = EVENTS[name]; return !!(e && e.set && this.ctx && this._buffers.has(this._file(e.set, 0))); }

    /** Another land: its own voice. The one before the last is let go of. */
    setLand(land) {
        if (land === this.land || !LANDS.includes(land)) return;
        const old = this.land;
        this.land = land;
        this.prefetch(land);
        for (const l of LANDS) if (l !== land && l !== old) for (const f of this._files(l)) if (this._buffers.delete(f)) { this._asked.delete(f); this.loaded--; }
        for (const n in this._loops) { const L = this._loops[n]; if (L.on) { this._endLoop(L, 0.3); this._startLoop(n); } }
    }

    // ----------------------------------------------------------------- graph

    /** Build the pool under audio.js's master. Called once, behind the unlock. */
    attach(ctx, dest) {
        if (this._attached) return;
        this._attached = true;
        this.ctx = ctx;
        const F = globalThis.FFG;
        this._applied = F && typeof F.sfxVolume === "number" ? clamp(F.sfxVolume, 0, 1) : 1;
        this.master = gain(ctx, this._applied, dest);
        const white = noiseBuffer(ctx, false, 0x7c3fb2e5);
        for (let i = 0; i < VOICES; i++) {
            const p = panner(ctx, this.master), f = filter(ctx, "lowpass", 20000, 0.5, p), g = gain(ctx, 0, f);
            const v = { p, f, g, src: null, until: 0, pri: -1, at: 0, ng: null, nf: null, nsrc: null, og: null, o: null };
            if (i < 4) {   // four of them can also make a sound on the spot
                v.ng = gain(ctx, 0, f); v.nf = filter(ctx, "bandpass", 1200, 1, v.ng); v.nsrc = looper(ctx, white, 1 + i * 0.07, v.nf);
                v.og = gain(ctx, 0, f); v.o = osc(ctx, "sine", 200, v.og);
            }
            this.voices.push(v);
        }
        for (const n in this._loops) {
            const L = this._loops[n];
            L.p = panner(ctx, this.master); L.f = filter(ctx, "lowpass", 20000, 0.5, L.p); L.g = gain(ctx, 0, L.f);
            if (L.on) this._startLoop(n);
        }
        for (const n of [...this._raw.keys()]) this._decode(n);
    }

    // ----------------------------------------------------------------- frame

    update(dt, character, yaw, land) {
        this._char = character || this._char;
        if (character) {
            if (character.position) { this._lx = character.position.x; this._ly = character.position.y; this._lz = character.position.z; }
            this._hp = character.health;
        }
        this._yaw = yaw || 0;
        this.setLand(land);
        const ctx = this.ctx;
        if (!ctx || !this.master) return;
        const F = globalThis.FFG, v = F && typeof F.sfxVolume === "number" ? clamp(F.sfxVolume, 0, 1) : 1;
        if (Math.abs(v - this._applied) > 0.001) { this._applied = v; this.master.gain.setTargetAtTime(v, ctx.currentTime, 0.05); }
        for (const n in this._loops) {
            const L = this._loops[n];
            if (!L.on) continue;
            if (!L.src) { this._startLoop(n); continue; }
            if (L.placed) { this._hear(L.x, L.y, L.z, EVENTS[n]); L.p.pan.setTargetAtTime(this._pan, ctx.currentTime, 0.05); L.f.frequency.setTargetAtTime(this._lp, ctx.currentTime, 0.08); L.g.gain.setTargetAtTime(EVENTS[n].gain * this._att, ctx.currentTime, 0.12); }
        }
    }

    /** How (x, y, z) sounds from where he stands: _att, _pan, _lp, _d. */
    _hear(x, y, z, e) {
        const dx = x - this._lx, dy = y - this._ly, dz = z - this._lz, d = Math.sqrt(dx * dx + dy * dy + dz * dz), far = e.far || FAR, reach = e.reach || Math.max(REACH, far * 5);
        this._d = d;
        this._att = d <= far ? 1 : (far / d) * clamp((reach - d) / (reach * 0.25), 0, 1);
        this._pan = d > 1.2 ? clamp(Math.sin(Math.atan2(dx, -dz) - this._yaw) * 0.75 * Math.min(1, d / 5), -1, 1) : 0;
        this._lp = 900 + 19000 * Math.exp(-Math.max(0, d - 5) / 42);
        const Z = this.solids;
        if (Z && d > 3 && this._att > 0.02 && Z.ray(this._lx, this._ly + 1.5, this._lz, x, y + 0.8, z) < 0.94) { this._att *= 0.62; this._lp = Math.min(this._lp, 1700); }
    }

    // --------------------------------------------------------------- trigger

    _voice(pri, now) {
        let best = null;
        let bp = 0;
        for (let i = this.voices.length - 1; i >= 0; i--) {
            const v = this.voices[i];
            if (v.until <= now) return v;
            // a tail nobody hears goes before any sound still being heard, whatever it was
            const p = now - v.at > (v.until - v.at) * HEARD ? -1 : v.pri;
            if (p <= pri && (!best || p < bp || (p === bp && v.at < best.at))) { best = v; bp = p; }
        }
        if (best) this.stolen++;
        return best;
    }

    _stop(v, now) {
        if (!v.src) return;
        try { v.src.stop(now); } catch (e) { /* already over */ }
        v.src.disconnect(); v.src = null;
    }

    _play(buf, level, rate, pan, lp, pri, when) {
        const ctx = this.ctx, now = ctx.currentTime, v = this._voice(pri, now);
        if (!v) return false;
        this._stop(v, now);
        const src = ctx.createBufferSource();
        src.buffer = buf; src.playbackRate.value = rate; src.connect(v.g);
        v.p.pan.setValueAtTime(pan, now); v.f.frequency.cancelScheduledValues(now); v.f.frequency.setValueAtTime(clamp(lp, 200, 20000), now);
        v.g.gain.cancelScheduledValues(now); v.g.gain.setValueAtTime(level, now);
        const at = now + when, dur = buf.duration / rate;
        src.start(at); src.stop(at + dur + 0.02);
        v.src = src; v.until = at + dur; v.pri = pri; v.at = now;
        return true;
    }

    /**
     * One event. Always counts; sounds only with a running context, within reach.
     * @param {string} name @param {number} [x] world place (left out: at the player) @param {number} [y] @param {number} [z]
     * @returns {boolean} it is being heard
     */
    trigger(name, x, y, z) {
        let e = EVENTS[name];
        if (!e) return false;
        this.counts[name]++;
        const n = ++this._n;
        if (e.loop) return false;
        if (this.external !== null && this.external[name]) return false;
        const ctx = this.ctx;
        if (!ctx || ctx.state !== "running") return false;
        if (name === "player_hurt" && this._char && this._hp - this._char.health >= (this._char.healthMax || 100) * 0.16) { e = EVENTS.player_hurt_big; name = "player_hurt_big"; }
        const now = ctx.currentTime;
        if (now - this._last[name] < (e.gap || 0)) return false;
        this._att = 1; this._pan = 0; this._lp = 20000; this._d = 0;
        const placed = e.world === true && x !== undefined;
        if (placed) { this._hear(x, y === undefined ? this._ly : y, z, e); if (this._att < 0.012) return false; }
        const h = Math.imul(n ^ 0x9e3779b9, 2654435761) >>> 0, jit = 1 + (((h >>> 9) & 1023) / 1023 - 0.5) * (e.jitter || 0);
        const level = e.gain * this._att, pri = e.pri || 0, late = Math.max(0, this._d - 6) / SOUND, d = this._d;
        let buf = null;
        if (e.set) {
            const takes = LANDED[e.set] || COMMON[e.set];
            // never the same take twice running, whichever event asked for it last
            const k = takes > 1 ? (this._take[e.set] + 1 + ((h >>> 20) % (takes - 1))) % takes : 0;
            this._take[e.set] = k;
            buf = this._buffers.get(this._file(e.set, k)) || null;
        }
        if (!buf && !e.synth) return false;
        this._last[name] = now;
        if (this.onTrigger !== null) this.onTrigger(name, e, this._att);
        if (!buf) return this._make(e, jit, now);
        const rate = clamp((e.rate || 1) * jit * (LANDED[e.set] ? 1 : PITCH[this.land]), 0.25, 4), lp = this._lp;
        const ok = this._play(buf, level, rate, this._pan, lp, pri, late);
        if (ok && e.echo) this._echo(buf, placed, x, y, z, level * e.echo, rate, late, d);
        return ok;
    }

    /** Once off the nearest stone: late by the way there and back, dull, from its side. */
    _echo(buf, placed, x, y, z, level, rate, late, d) {
        const Z = this.solids;
        if (!Z) return;
        const sx = placed ? x : this._lx, sy = (placed ? y : this._ly) + 1.6, sz = placed ? z : this._lz;
        let bd = 1, ba = 0;
        for (let i = 0; i < 6; i++) { const a = this._yaw + i * 1.0471976, k = Z.ray(sx, sy, sz, sx + Math.sin(a) * 34, sy, sz - Math.cos(a) * 34); if (k < bd) { bd = k; ba = a; } }
        if (bd >= 1) return;
        const m = bd * 34;
        if (m < 2.5) return;     // too close to be told from the sound itself
        if (this._play(buf, level * 9 / (9 + m), rate, clamp(Math.sin(ba - this._yaw) * 0.85, -1, 1), 2600 - m * 40, 0, late + 2 * m / SOUND)) this.echoes++;
    }

    _make(e, jit, now) {
        let v = this.voices[0];
        for (let i = 1; i < 4; i++) if (this.voices[i].until < v.until) v = this.voices[i];
        this._stop(v, now);
        const s = e.synth, p = PITCH[this.land];
        v.p.pan.setValueAtTime(this._pan, now); v.f.frequency.setValueAtTime(this._lp, now);
        v.nf.frequency.setValueAtTime(s.band * p, now); v.nf.Q.setValueAtTime(s.q, now); v.nsrc.playbackRate.setValueAtTime(s.rate * jit, now);
        // a band cut from white noise loses about 12 dB, so these peaks look large
        v.until = hitEnv(v.ng.gain, now, s.peak * this._att, 0.006, s.decay);
        v.pri = e.pri || 0; v.at = now;
        const t = e.tone;
        if (t) { glide(v.o.frequency, now, t.f0 * p * jit, t.f1 * p, t.dur * 0.7); v.until = Math.max(v.until, hitEnv(v.og.gain, now, t.peak * this._att, 0.006, t.dur)); }
        return true;
    }

    // ------------------------------------------------------------------ loops

    _startLoop(name) {
        const L = this._loops[name], e = EVENTS[name], b = this._buffers.get(this._file(e.set, 0));
        if (!L.g || !b) return;
        const ctx = this.ctx, src = ctx.createBufferSource();
        src.buffer = b; src.loop = true; src.connect(L.g); src.start();
        L.src = src;
        holdEnv(L.g.gain, ctx.currentTime, e.gain, e.in);
    }

    _endLoop(L, out) {
        const ctx = this.ctx;
        if (!ctx || !L.src) return;
        releaseEnv(L.g.gain, ctx.currentTime, out);
        L.src.stop(ctx.currentTime + out * 1.6 + 0.05); L.src = null;
    }

    /** Start a held sound. Counted once each time it is asked for. */
    loopStart(name) {
        const L = this._loops[name];
        if (!L) return;
        this.counts[name]++; this._n++;
        if (L.on) return;
        L.on = true; L.placed = false;
        this._startLoop(name);
    }

    /** Where a held sound is now. */
    loopAt(name, x, y, z) { const L = this._loops[name]; if (L) { L.x = x; L.y = y; L.z = z; L.placed = true; } }

    loopStop(name) {
        const L = this._loops[name];
        if (!L || !L.on) return;
        L.on = false; this._endLoop(L, EVENTS[name].out);
    }

    // ---------------------------------------------------------- housekeeping

    /** Cut everything (blur, mute). @param {number} now */
    silence(now) {
        for (const v of this.voices) {
            this._stop(v, now);
            for (const g of [v.g, v.ng, v.og]) if (g) { g.gain.cancelScheduledValues(now); g.gain.setValueAtTime(0, now); }
            v.until = 0;
        }
        // a held sound that was cut comes back only when it is asked for again
        for (const n in this._loops) { const L = this._loops[n]; if (L.g) { L.g.gain.cancelScheduledValues(now); L.g.gain.setValueAtTime(0, now); } if (L.src) { try { L.src.stop(now); } catch (e) { /* over */ } L.src = null; } L.on = false; }
    }

    get loopActive() { for (const n in this._loops) if (this._loops[n].on) return true; return false; }

    get voicesActive() {
        if (!this.ctx) return 0;
        const now = this.ctx.currentTime;
        let n = 0;
        for (const k in this._loops) if (this._loops[k].on) n++;
        for (const v of this.voices) if (v.until > now) n++;
        return n;
    }

    /** What a test reads: counters, live voices, the slider's value as applied, load state. */
    get stats() {
        return {
            triggers: this.counts, voicesActive: this.voicesActive, loopActive: this.loopActive, masterGain: this._applied,
            context: this.ctx ? this.ctx.state : "locked", stolen: this.stolen, echoes: this.echoes,
            samples: this.loaded + "/" + this._asked.size + (this.error ? " failed: " + this.error : ""),
        };
    }
}

/** One instance. audio.js owns its life; whatever makes a noise imports it. */
export const sfx = new SfxSystem();
