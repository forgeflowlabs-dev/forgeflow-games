/**
 * DRIFTWAKE — the music director.
 *
 * `direct()` is the whole musical judgement and is pure: a snapshot of the game
 * in, the cue that should be sounding out. `Score` is the playback around it:
 * lazy loading, crossfades, ducking, the MUSIC slider.
 *
 * It runs on its own 200 ms timer, not on the frame: the title screen, the
 * pause menu and a held clock all still have music.
 *
 * The music is original (src/audio/compose_score.py), plus the recorded bed the
 * game already shipped, which stays one of the Cold pieces and stays the
 * fallback: the shell's element is only stopped once a cue here is audible.
 */

/** Seconds of wrap-around padding either side of every composed loop. */
const PAD = 1.0;

const loop = (name, len, gain = 1) => ({ url: "../../assets/audio/score/" + name + ".mp3", from: PAD, len, gain });
const once = (name, len, gain = 1) => ({ url: "../../assets/audio/score/" + name + ".mp3", from: 0, len, gain, once: true });

export const TRACKS = {
    title: loop("title", 48),
    cold_a: loop("cold_a", 48),
    cold_b: loop("cold_b", 48),
    // the shipped 60 s bed, -11.4 LUFS on disk: trimmed to sit with the others
    cold_c: { url: "../../assets/audio/music/hollow-wave.mp3", from: 0, len: 0, gain: 0.47 },
    sand_a: loop("sand_a", 48),
    sand_b: loop("sand_b", 48),
    ash_a: loop("ash_a", 48),
    ash_b: loop("ash_b", 48),
    combat_a: loop("combat_a", 36.923084),
    combat_b: loop("combat_b", 36.923084),
    boss_a: loop("boss_a", 33.103447),
    boss_b: loop("boss_b", 33.103447),
    victory: once("victory", 7.55),
    death: once("death", 6.9),
    ending: once("ending", 55.35),
};

/** Exploring, per realm: [cue or null for quiet, seconds]. It cycles. */
export const EXPLORE = {
    cold: [["cold_a", 96], [null, 24], ["cold_b", 96], [null, 32], ["cold_c", 60], [null, 20]],
    sand: [["sand_a", 96], [null, 22], ["sand_b", 96], [null, 34]],
    ash: [["ash_a", 96], [null, 26], ["ash_b", 96], [null, 30]],
};

export const RULES = {
    engageS: 0.5,     // enemies must stay on you this long before the drums
    disengageS: 6,    // and be gone this long before they stop
    bossLeaveS: 3,
    afterStingS: 4,   // quiet after victory / death before the land returns
};

export function newMemory() {
    return {
        realm: "", step: 0, played: 0, lastT: -1,
        engagedSince: -1, calmSince: -1, combat: false, fights: 0,
        boss: false, bossGoneSince: -1,
        sting: null, stingUntil: -1, quietUntil: -1,
        ending: false, endSince: -1,
    };
}

/**
 * @param {{phase:string,realm:string,engaged:boolean,boss:boolean,bossPhase:number,
 *          ending:boolean,died:boolean,won:boolean}} s `died` / `won` are one-shot
 *          edges: this function clears them.
 * @param {ReturnType<newMemory>} m @param {number} t seconds
 * @param {{cue:string|null,fade:number,sync:boolean,state:string}} [out]
 */
export function direct(s, m, t, out = { cue: null, fade: 3, sync: false, state: "" }) {
    out.sync = false;
    // time since the last look; a held context or a fight is not listening time
    const since = m.lastT < 0 ? 0 : Math.min(0.5, Math.max(0, t - m.lastT));
    m.lastT = t;
    const set = (state, cue, fade) => { out.state = state; out.cue = cue; out.fade = fade; return out; };

    if (s.ending) {
        if (!m.ending) { m.ending = true; m.endSince = t; }
        m.sting = null;
        // a slow reader outlasts the piece: the theme takes over as it closes
        return t - m.endSince < TRACKS.ending.len - 3 ? set("ending", "ending", 3) : set("ending", "title", 4);
    }
    if (m.ending) { m.ending = false; m.realm = ""; }
    if (s.phase === "menu") {
        m.combat = m.boss = false; m.sting = null; m.realm = ""; m.quietUntil = -1;
        s.died = s.won = false;
        return set("title", "title", 2.5);
    }

    if (s.died) {
        s.died = false;
        m.sting = "death"; m.stingUntil = t + TRACKS.death.len - 1;
        m.quietUntil = m.stingUntil + RULES.afterStingS;
        m.combat = m.boss = false; m.engagedSince = -1;
    }
    if (s.won) {
        s.won = false;
        m.sting = "victory"; m.stingUntil = t + TRACKS.victory.len - 1;
        m.quietUntil = m.stingUntil + RULES.afterStingS;
        m.combat = m.boss = false; m.engagedSince = -1;
    }
    if (m.sting) {
        if (t < m.stingUntil) return set(m.sting, m.sting, 0.25);
        m.sting = null;
    }

    // ---- boss
    if (s.boss) {
        m.boss = true; m.bossGoneSince = -1; m.quietUntil = -1;
        const cue = s.bossPhase >= 2 ? "boss_b" : "boss_a";
        out.sync = cue === "boss_b";
        return set(cue === "boss_b" ? "boss2" : "boss", cue, 1.5);
    }
    if (m.boss) {
        if (m.bossGoneSince < 0) m.bossGoneSince = t;
        if (t - m.bossGoneSince < RULES.bossLeaveS) return set("boss", out.cue || "boss_a", 1.5);
        m.boss = false; m.combat = false;
    }

    // ---- combat, with hysteresis both ways
    if (s.engaged) {
        m.calmSince = -1;
        if (m.engagedSince < 0) m.engagedSince = t;
        if (!m.combat && t - m.engagedSince >= RULES.engageS) {
            m.combat = true; m.fights++; m.quietUntil = -1;
        }
    } else {
        m.engagedSince = -1;
        if (m.combat) {
            if (m.calmSince < 0) m.calmSince = t;
            if (t - m.calmSince >= RULES.disengageS) m.combat = false;
        }
    }
    if (m.combat) return set("combat", m.fights % 2 ? "combat_a" : "combat_b", 1.5);

    // ---- exploring
    const realm = EXPLORE[s.realm] ? s.realm : "cold";
    const list = EXPLORE[realm];
    if (m.realm !== realm) { m.realm = realm; m.step = 0; m.played = 0; }
    if (t < m.quietUntil) { m.played = 0; return set("quiet", null, 3); }
    // only time actually spent exploring counts against the piece
    if (s.phase === "playing") m.played += since;
    if (m.played >= list[m.step][1]) { m.step = (m.step + 1) % list.length; m.played = 0; }
    const cue = list[m.step][0];
    return set(cue ? "explore" : "quiet", cue, 4);
}

/** Decoded buffers kept (about 17 MB each at 48 s stereo). */
const KEEP = 4;
/** Slider 0..1 to bus gain, under audio.js's 0.8 master. */
export const MUSIC_GAIN = 2.0;

export class Score {
    constructor() {
        this.ctx = null;
        this.bus = null;
        this.duckNode = null;
        this.buffers = new Map();   // name -> AudioBuffer
        this._loading = new Set();
        this.failed = new Map();    // name -> reason
        /** @type {{name:string,src:AudioBufferSourceNode,g:GainNode,start:number}|null} */
        this.deck = null;
        this.memory = newMemory();
        this.snapshot = { phase: "menu", realm: "cold", engaged: false, boss: false, bossPhase: 1, ending: false, died: false, won: false };
        this.want = { cue: null, fade: 3, sync: false, state: "" };
        this._applied = -1;
        this._duckUntil = 0;
        this._duckDepth = 0;
        this._timer = null;
        this._audible = false;
        /** Fills `snapshot`; set by watch.js. */
        this.sense = null;
        /** Called once, when the first cue starts (retire the shell's element). */
        this.onTakeover = null;
    }

    attach(ctx, dest) {
        if (this.ctx) return;
        this.ctx = ctx;
        this.duckNode = ctx.createGain();
        this.duckNode.connect(dest);
        this.bus = ctx.createGain();
        this.bus.gain.value = 0;
        this.bus.connect(this.duckNode);
        this._timer = setInterval(() => {
            try { this.tick(); } catch (e) { this.error = String(e && e.message || e); }
        }, 200);
    }

    /** True once this director, not the shell's element, is making the music. */
    owns() { return this._audible; }

    _volume() {
        const F = globalThis.FFG;
        const v = F && F.shell && typeof F.shell.musicVolume === "number" ? F.shell.musicVolume : 0.3;
        return v > 0 ? Math.min(1, v) : 0;
    }

    tick() {
        const ctx = this.ctx;
        if (!ctx || ctx.state !== "running") return;
        const now = ctx.currentTime;
        if (this.sense) this.sense(this.snapshot);
        const paused = this.snapshot.phase === "paused";
        const v = this._volume() * MUSIC_GAIN * (paused ? 0.6 : 1);
        if (Math.abs(v - this._applied) > 0.001) {
            this._applied = v;
            this.bus.gain.setTargetAtTime(v, now, 0.08);
        }
        if (paused) return;   // hold the piece that was playing
        const w = direct(this.snapshot, this.memory, now, this.want);
        const cur = this.deck ? this.deck.name : null;
        if (w.cue === cur) return;
        // a sting plays out by itself; do not restart it
        if (!w.cue) { this._fadeOut(w.fade); return; }
        const buf = this.buffers.get(w.cue);
        if (buf) this._play(w.cue, buf, w.fade, w.sync);
        else if (!this.failed.has(w.cue)) this._load(w.cue);
        else if (this.deck) this._fadeOut(w.fade);
    }

    _load(name) {
        if (this._loading.has(name) || !this.ctx) return;
        this._loading.add(name);
        const t = TRACKS[name];
        let url;
        try { url = new URL(t.url, import.meta.url).href; } catch (e) { url = t.url.replace("../../", ""); }
        fetch(url).then((r) => {
            if (!r.ok) throw new Error("HTTP " + r.status);
            return r.arrayBuffer();
        }).then((raw) => this.ctx.decodeAudioData(raw)).then((buf) => {
            this._loading.delete(name);
            this.buffers.set(name, buf);
            this._evict(name);
            // the second boss layer is needed the instant the phase turns
            if (name === "boss_a") this._load("boss_b");
        }).catch((err) => {
            this._loading.delete(name);
            this.failed.set(name, String(err && err.message || err));
        });
    }

    _evict(justLoaded) {
        for (const k of this.buffers.keys()) {
            if (this.buffers.size <= KEEP) break;
            if (k !== justLoaded && !(this.deck && this.deck.name === k)) this.buffers.delete(k);
        }
    }

    _play(name, buf, fade, sync) {
        const ctx = this.ctx, now = ctx.currentTime, t = TRACKS[name];
        const old = this.deck;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, now);
        g.gain.linearRampToValueAtTime(t.gain * 0.72, now + fade * 0.5);
        g.gain.linearRampToValueAtTime(t.gain, now + fade);
        src.connect(g);
        g.connect(this.bus);
        const len = t.len || buf.duration;
        let offset = t.from, start = now;
        if (!t.once) {
            src.loop = true;
            src.loopStart = t.from;
            src.loopEnd = Math.min(buf.duration, t.from + len);
            // the boss's second layer comes in on the same beat of the same bar
            if (sync && old && TRACKS[old.name].len === t.len) {
                const at = (now - old.start) % len;
                offset = t.from + at;
                start = now - at;
            }
        }
        src.start(now, offset);
        this._fadeOut(fade);
        this.deck = { name, src, g, start };
        this._audible = true;
        if (this.onTakeover) { const f = this.onTakeover; this.onTakeover = null; f(); }
    }

    _fadeOut(fade) {
        const d = this.deck;
        if (!d) return;
        this.deck = null;
        const now = this.ctx.currentTime, p = d.g.gain, v = p.value;
        p.cancelScheduledValues(now);
        p.setValueAtTime(v, now);
        p.linearRampToValueAtTime(v * 0.6, now + fade * 0.5);
        p.linearRampToValueAtTime(0, now + fade);
        d.src.stop(now + fade + 0.05);
        d.src.onended = () => { d.src.disconnect(); d.g.disconnect(); };
    }

    /** Step the music back so a spell or a warning is heard. */
    duck(depth, seconds) {
        const ctx = this.ctx;
        if (!ctx || !this.duckNode) return;
        const now = ctx.currentTime;
        if (now < this._duckUntil && depth <= this._duckDepth && now + seconds <= this._duckUntil + 0.15) return;
        this._duckDepth = now < this._duckUntil ? Math.max(depth, this._duckDepth) : depth;
        this._duckUntil = Math.max(this._duckUntil, now + seconds);
        const p = this.duckNode.gain;
        p.cancelScheduledValues(now);
        p.setTargetAtTime(1 - this._duckDepth, now, 0.04);
        p.setTargetAtTime(1, this._duckUntil, 0.35);
    }

    get stats() {
        return {
            state: this.want.state, want: this.want.cue,
            playing: this.deck ? this.deck.name : null, owns: this._audible,
            volume: this._applied, loaded: Array.from(this.buffers.keys()),
            failed: Object.fromEntries(this.failed),
        };
    }
}

export const score = new Score();
