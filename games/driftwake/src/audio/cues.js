/**
 * DRIFTWAKE — the cue sounds: every short sound that is not a footstep, a
 * spell or an impact.
 *
 * Synthesised, not recorded: `renderCue()` is a pure function from a name and a
 * sample rate to a Float32Array, so the node suite can measure each one (peak,
 * length, onset, spectrum) without a browser, and nothing here needs a file or
 * a licence. A buffer is rendered once, on idle time after unlock (or on first
 * use), and played through a small pool.
 *
 * Deterministic: noise comes from a seeded LCG, never Math.random.
 */

const TAU = Math.PI * 2;

// ------------------------------------------------------------------ synthesis

/** A mono scratch buffer with the few operations every recipe needs. */
class Tape {
    constructor(sec, sr, seed) {
        this.sr = sr;
        this.d = new Float32Array(Math.ceil(sec * sr));
        this.s = seed >>> 0 || 1;
        /** Steps still to run, in order, and the running one. */
        this.steps = [];
        this.job = null;
    }

    tone(o) { this.steps.push(o, false); return this; }
    noise(o) { this.steps.push(o, true); return this; }

    /**
     * Work through the steps for about this many samples. Long cues cost 0.1 s
     * and more in one go, which was a visible stop; in slices nobody sees them.
     * @param {number} samples
     * @returns {boolean} true when nothing is left
     */
    run(samples) {
        while (samples > 0) {
            if (!this.job) {
                if (!this.steps.length) return true;
                const o = this.steps.shift(), noisy = this.steps.shift();
                this.job = { o, noisy, i: 0, ph: 0, lo: 0, band: 0 };
            }
            const j = this.job, from = j.i;
            if (j.noisy ? this._noise(j, samples) : this._tone(j, samples)) this.job = null;
            samples -= j.i - from + 1;
        }
        return !this.job && !this.steps.length;
    }

    rnd() {
        this.s = (Math.imul(this.s, 1664525) + 1013904223) >>> 0;
        return this.s / 2147483648 - 1;
    }

    /**
     * A partial gliding f0 -> f1 (exponential) with attack / exponential decay.
     * @param {{at?:number,dur:number,f0:number,f1?:number,g:number,a?:number,
     *          k?:number,shape?:string,vib?:number,vrate?:number}} o
     *        k = decay steepness over the duration (0 = held)
     */
    _tone(j, most) {
        const o = j.o, sr = this.sr, n = Math.floor(o.dur * sr), i0 = Math.floor((o.at || 0) * sr);
        const f1 = o.f1 || o.f0, ratio = f1 / o.f0, a = Math.max(0.001, o.a || 0.004) * sr;
        const k = o.k === undefined ? 4 : o.k, rel = Math.min(n * 0.3, 0.03 * sr);
        const last = Math.min(n, this.d.length - i0), stop = Math.min(last, j.i + most);
        let ph = j.ph;
        for (let i = j.i; i < stop; i++) {
            const u = i / n;
            let f = ratio === 1 ? o.f0 : o.f0 * Math.pow(ratio, u);
            if (o.vib) f *= 1 + o.vib * Math.sin(TAU * (o.vrate || 6) * i / sr);
            ph += TAU * f / sr;
            let e = (i < a ? i / a : 1) * Math.exp(-k * u);
            if (i > n - rel) e *= (n - i) / rel;
            let v = Math.sin(ph);
            if (o.shape === "saw") v = (Math.sin(ph) + Math.sin(2 * ph) / 2 + Math.sin(3 * ph) / 3 + Math.sin(4 * ph) / 4 + Math.sin(5 * ph) / 5) * 0.55;
            else if (o.shape === "square") v = (Math.sin(ph) + Math.sin(3 * ph) / 3 + Math.sin(5 * ph) / 5) * 0.85;
            this.d[i0 + i] += v * e * o.g;
        }
        j.i = Math.max(j.i, stop); j.ph = ph;
        return stop >= last;
    }

    /** Glass bell: inharmonic partials. */
    bell(at, f, dur, g) {
        this.tone({ at, dur, f0: f, g, k: 5 });
        this.tone({ at, dur: dur * 0.6, f0: f * 2.76, g: g * 0.3, k: 6 });
        if (f * 5.4 < this.sr * 0.45) this.tone({ at, dur: dur * 0.3, f0: f * 5.4, g: g * 0.14, k: 7 });
        return this;
    }

    /**
     * Noise through a swept state-variable bandpass.
     * @param {{at?:number,dur:number,f0:number,f1?:number,q?:number,g:number,
     *          a?:number,k?:number,rise?:boolean}} o
     */
    _noise(j, most) {
        const o = j.o, sr = this.sr, n = Math.floor(o.dur * sr), i0 = Math.floor((o.at || 0) * sr);
        const f1 = o.f1 || o.f0, q = 1 / (o.q || 1), a = Math.max(0.001, o.a || 0.003) * sr;
        const k = o.k === undefined ? 4 : o.k, rel = Math.min(n * 0.3, 0.02 * sr);
        const last = Math.min(n, this.d.length - i0), stop = Math.min(last, j.i + most);
        let lo = j.lo, band = j.band;
        for (let i = j.i; i < stop; i++) {
            const u = i / n;
            const f = 2 * Math.sin(Math.PI * Math.min(sr * 0.16, o.f0 * Math.pow(f1 / o.f0, u)) / sr);
            lo += f * band;
            const hi = this.rnd() - lo - q * band;
            band += f * hi;
            let e = o.rise ? u * u : (i < a ? i / a : 1) * Math.exp(-k * u);
            if (i > n - rel) e *= (n - i) / rel;
            this.d[i0 + i] += band * e * o.g * Math.min(1, q * 1.4);
        }
        j.i = Math.max(j.i, stop); j.lo = lo; j.band = band;
        return stop >= last;
    }

    /** Normalise to `peak`, and end on true silence. */
    done(peak) {
        const d = this.d;
        let m = 1e-9;
        for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i]));
        const g = peak / m, f = Math.min(d.length, Math.floor(0.008 * this.sr));
        for (let i = 0; i < d.length; i++) d[i] *= g;
        for (let i = 0; i < f; i++) d[d.length - 1 - i] *= i / f;
        return d;
    }
}

// --------------------------------------------------------------------- recipes

/**
 * name -> [seconds, peak, priority, min gap s, build(tape), duck]
 * priority: 3 warnings and the player's life, 2 moments, 1 combat, 0 interface.
 * duck: how far the music steps back while it sounds (0 = not at all).
 */
export const CUES = {
    // ---- the player's body
    dodge: [0.3, 0.40, 1, 0.1, (t) => t.noise({ dur: 0.26, f0: 700, f1: 3200, q: 1.1, g: 1, a: 0.04, k: 3 }).noise({ dur: 0.12, f0: 240, q: 1, g: 0.6 })],
    slip: [0.9, 0.55, 2, 0.2, (t) => t.noise({ dur: 0.45, f0: 5200, f1: 900, q: 2.5, g: 0.7, k: 3 }).bell(0.02, 1318.5, 0.8, 0.6).bell(0.09, 1975.5, 0.7, 0.45), 0.25],
    heartbeat: [0.5, 0.55, 3, 0.4, (t) => t.tone({ dur: 0.14, f0: 120, f1: 52, g: 1, k: 3 }).noise({ dur: 0.05, f0: 180, q: 1, g: 0.3 }).tone({ at: 0.2, dur: 0.18, f0: 105, f1: 46, g: 0.72, k: 3 })],
    spell_notready: [0.16, 0.30, 0, 0.18, (t) => t.tone({ dur: 0.07, f0: 260, f1: 215, g: 1, shape: "square", k: 3 }).tone({ at: 0.075, dur: 0.07, f0: 215, f1: 180, g: 0.7, shape: "square", k: 3 })],
    no_mana: [0.36, 0.34, 0, 0.3, (t) => t.tone({ dur: 0.3, f0: 440, f1: 150, g: 1, shape: "saw", k: 2.5 }).noise({ dur: 0.28, f0: 1800, f1: 300, q: 1.5, g: 0.5 })],

    // ---- lock-on
    lock_on: [0.22, 0.32, 0, 0.08, (t) => t.tone({ dur: 0.06, f0: 880, g: 0.8 }).tone({ at: 0.06, dur: 0.13, f0: 1318.5, g: 1 }).noise({ dur: 0.02, f0: 6000, q: 2, g: 0.5 })],
    lock_off: [0.2, 0.24, 0, 0.08, (t) => t.tone({ dur: 0.06, f0: 1046.5, g: 0.8 }).tone({ at: 0.06, dur: 0.11, f0: 698.5, g: 0.7 })],
    lock_switch: [0.09, 0.32, 0, 0.07, (t) => t.tone({ dur: 0.05, f0: 1174.7, g: 1 }).noise({ dur: 0.015, f0: 5000, q: 2, g: 0.6 })],

    // ---- interface
    ui_hover: [0.06, 0.12, 0, 0.05, (t) => t.tone({ dur: 0.045, f0: 2093, g: 1, k: 5 })],
    ui_confirm: [0.26, 0.30, 0, 0.08, (t) => t.bell(0, 1046.5, 0.18, 1).bell(0.055, 1568, 0.2, 0.8).noise({ dur: 0.02, f0: 3000, q: 1, g: 0.3 })],
    ui_deny: [0.22, 0.28, 0, 0.12, (t) => t.tone({ dur: 0.09, f0: 196, g: 1, shape: "square", k: 2 }).tone({ at: 0.1, dur: 0.11, f0: 155.6, g: 1, shape: "square", k: 2 })],
    ui_open: [0.3, 0.24, 0, 0.15, (t) => t.noise({ dur: 0.22, f0: 500, f1: 2600, q: 1.4, g: 0.8, a: 0.08 }).tone({ at: 0.04, dur: 0.2, f0: 523, f1: 784, g: 0.5 })],
    ui_close: [0.26, 0.20, 0, 0.15, (t) => t.noise({ dur: 0.2, f0: 2400, f1: 450, q: 1.4, g: 0.8, a: 0.02 }).tone({ dur: 0.18, f0: 660, f1: 392, g: 0.5 })],

    // ---- progress
    quest_step: [1.0, 0.38, 2, 0.6, (t) => t.bell(0, 587.3, 0.8, 1).bell(0.14, 880, 0.85, 0.85), 0.2],
    quest_done: [1.7, 0.46, 2, 0.8, (t) => t.bell(0, 587.3, 1.2, 1).bell(0.13, 740, 1.2, 0.9).bell(0.26, 880, 1.2, 0.9).bell(0.42, 1174.7, 1.2, 1), 0.3],
    shrine: [2.6, 0.52, 2, 1.0, (t) => {
        t.tone({ dur: 2.5, f0: 146.8, g: 0.5, a: 0.3, k: 2 }).tone({ dur: 2.5, f0: 220, g: 0.35, a: 0.5, k: 2 });
        t.bell(0, 587.3, 0.8, 0.45).noise({ dur: 1.1, f0: 300, f1: 3600, q: 2, g: 0.35, rise: true });
        for (let i = 0; i < 4; i++) t.bell(0.9 + i * 0.12, [587.3, 880, 1174.7, 1760][i], 1.5, 0.6 - i * 0.07);
        return t;
    }, 0.4],
    cache: [1.3, 0.48, 2, 0.6, (t) => {
        t.noise({ dur: 0.18, f0: 420, q: 3, g: 1 }).tone({ dur: 0.18, f0: 130, f1: 70, g: 0.8 });
        for (let i = 0; i < 6; i++) t.bell(0.16 + i * 0.075, [784, 988, 1175, 1568, 1976, 2349][i], 0.75, 0.45);
        return t;
    }, 0.3],
    relic: [2.2, 0.50, 2, 0.8, (t) => t.tone({ dur: 2.0, f0: 293.7, g: 0.4, a: 0.4, vib: 0.006, k: 2 }).bell(0, 880, 1.8, 0.8).bell(0.2, 1108.7, 1.7, 0.7).bell(0.4, 1318.5, 1.6, 0.7).noise({ dur: 1.4, f0: 7000, q: 4, g: 0.18, a: 0.4, k: 2 }), 0.3],
    levelup: [2.4, 0.56, 2, 1.0, (t) => {
        const run = [293.7, 440, 587.3, 740, 880, 1174.7];
        for (let i = 0; i < run.length; i++) t.tone({ at: i * 0.085, dur: 0.5, f0: run[i], g: 0.5, shape: "saw", k: 4 }).bell(i * 0.085, run[i] * 2, 0.9, 0.3);
        for (const f of [293.7, 440, 587.3, 740]) t.tone({ at: 0.52, dur: 1.8, f0: f, g: 0.3, shape: "saw", a: 0.05, k: 3 });
        return t;
    }, 0.45],
    art: [1.8, 0.48, 2, 0.6, (t) => t.bell(0, 329.6, 0.5, 0.6).noise({ dur: 0.5, f0: 250, f1: 4200, q: 3, g: 0.5, rise: true }).bell(0.45, 659.3, 1.3, 1).bell(0.45, 987.8, 1.3, 0.8).tone({ at: 0.45, dur: 1.1, f0: 164.8, g: 0.7, k: 3 }), 0.3],
    coin: [0.5, 0.34, 0, 0.12, (t) => t.bell(0, 1760, 0.3, 1).bell(0.07, 2637, 0.4, 0.7)],

    // ---- bosses
    boss_intro: [3.4, 0.72, 3, 2.0, (t) => {
        t.noise({ dur: 1.0, f0: 90, f1: 1100, q: 1.6, g: 0.8, rise: true });
        for (const f of [73.4, 77.8, 110]) t.tone({ at: 0.98, dur: 2.3, f0: f, g: 0.6, shape: "saw", a: 0.02, k: 2.2 });
        t.tone({ at: 0.98, dur: 1.2, f0: 92, f1: 34, g: 1.1, k: 2 }).noise({ at: 0.98, dur: 0.5, f0: 900, f1: 120, q: 0.8, g: 0.9 });
        t.bell(1.0, 311.1, 2.2, 0.35);
        return t;
    }, 0.65],
    boss_rise: [2.4, 0.66, 3, 1.5, (t) => {
        t.noise({ dur: 1.3, f0: 180, f1: 5200, q: 2.5, g: 0.8, rise: true });
        t.tone({ dur: 1.3, f0: 110, f1: 440, g: 0.45, shape: "saw", a: 0.9, k: 0 });
        t.tone({ at: 1.3, dur: 1.0, f0: 98, f1: 40, g: 1.1, k: 2.5 }).bell(1.3, 233.1, 1.0, 0.6);
        return t;
    }, 0.6],
    boss_fall: [3.6, 0.72, 3, 2.0, (t) => {
        t.tone({ dur: 2.2, f0: 196, f1: 36, g: 0.8, shape: "saw", k: 1.6 }).noise({ dur: 2.0, f0: 1400, f1: 90, q: 0.9, g: 1, k: 2.5 });
        t.tone({ at: 0.9, dur: 1.4, f0: 70, f1: 30, g: 1.2, k: 3 }).noise({ at: 0.9, dur: 0.6, f0: 300, q: 0.7, g: 1 });
        for (let i = 0; i < 4; i++) t.bell(1.5 + i * 0.16, [587.3, 740, 880, 1174.7][i], 1.8, 0.35);
        return t;
    }, 0.6],
    stance_break: [1.1, 0.66, 3, 0.4, (t) => {
        t.noise({ dur: 0.1, f0: 2800, q: 0.7, g: 1.2, k: 3 }).tone({ dur: 0.5, f0: 160, f1: 45, g: 1, k: 3 });
        for (let i = 0; i < 7; i++) t.bell(0.03 + i * 0.045, 2400 - i * 230 + (i % 2) * 610, 0.55, 0.4);
        return t;
    }, 0.4],

    // ---- hazard warnings: one short shape per kind, each unlike the others
    /** circle on the ground: two quick pips on the same high note */
    tell_disc: [0.3, 0.50, 3, 0.16, (t) => t.tone({ dur: 0.09, f0: 1244.5, g: 1, shape: "square", k: 3 }).tone({ at: 0.13, dur: 0.11, f0: 1244.5, g: 1, shape: "square", k: 3 }), 0.45],
    /** a ring to jump: a rising whoop (up = jump) */
    tell_ring: [0.45, 0.54, 3, 0.25, (t) => t.tone({ dur: 0.4, f0: 330, f1: 1320, g: 1, shape: "saw", a: 0.02, k: 1 }).noise({ dur: 0.4, f0: 600, f1: 3000, q: 4, g: 0.35, k: 1 }), 0.45],
    /** a sweep in front of him: a falling two-tone brassy bark */
    tell_cone: [0.4, 0.52, 3, 0.2, (t) => t.tone({ dur: 0.15, f0: 622, g: 1, shape: "saw", k: 2 }).tone({ at: 0.15, dur: 0.22, f0: 415, f1: 392, g: 1, shape: "saw", k: 2.5 }), 0.45],
    /** a lane: a fast rattling buzz */
    tell_line: [0.38, 0.50, 3, 0.2, (t) => {
        for (let i = 0; i < 5; i++) t.tone({ at: i * 0.06, dur: 0.045, f0: 880 + i * 45, g: 1, shape: "square", k: 1 });
        return t;
    }, 0.45],

    // ---- enemies by size: the wind-up before a blow, and the fall
    windup_s: [0.2, 0.46, 1, 0.09, (t) => t.tone({ dur: 0.16, f0: 1050, f1: 1700, g: 0.8, vib: 0.06, vrate: 34, k: 2 }).noise({ dur: 0.14, f0: 3600, q: 4, g: 0.5 })],
    windup_m: [0.34, 0.46, 1, 0.1, (t) => t.tone({ dur: 0.3, f0: 320, f1: 520, g: 0.8, shape: "saw", vib: 0.05, vrate: 24, a: 0.08, k: 1.5 }).noise({ dur: 0.3, f0: 900, f1: 1700, q: 3, g: 0.45, a: 0.1, k: 1 })],
    windup_l: [0.55, 0.46, 2, 0.14, (t) => t.tone({ dur: 0.52, f0: 88, f1: 150, g: 1, shape: "saw", vib: 0.04, vrate: 17, a: 0.15, k: 1 }).noise({ dur: 0.5, f0: 260, f1: 620, q: 2, g: 0.7, a: 0.2, k: 1 }), 0.15],
    death_s: [0.35, 0.50, 1, 0.07, (t) => t.tone({ dur: 0.18, f0: 900, f1: 280, g: 0.7, k: 3 }).noise({ dur: 0.3, f0: 4200, f1: 1200, q: 1.3, g: 0.9, k: 5 })],
    death_m: [0.6, 0.54, 1, 0.09, (t) => t.tone({ dur: 0.34, f0: 330, f1: 80, g: 0.9, shape: "saw", k: 3 }).noise({ dur: 0.55, f0: 2200, f1: 300, q: 1, g: 1, k: 4 })],
    death_l: [1.3, 0.58, 2, 0.15, (t) => t.tone({ dur: 0.8, f0: 160, f1: 34, g: 1, shape: "saw", k: 2.5 }).noise({ dur: 1.0, f0: 900, f1: 70, q: 0.8, g: 1, k: 3 }).tone({ at: 0.32, dur: 0.6, f0: 64, f1: 32, g: 0.9, k: 3 }), 0.2],

    // ---- the world
    portal_open: [3.0, 0.56, 2, 2.0, (t) => {
        t.noise({ dur: 2.6, f0: 140, f1: 2600, q: 3, g: 0.6, a: 1.2, k: 1.5 });
        t.tone({ dur: 2.9, f0: 98, f1: 196, g: 0.6, a: 1.0, vib: 0.02, vrate: 5, k: 1.2 });
        for (let i = 0; i < 6; i++) t.bell(0.7 + i * 0.22, [392, 587.3, 784, 1175, 1568, 2349][i], 1.2, 0.3);
        return t;
    }, 0.4],
    portal_enter: [1.4, 0.56, 2, 1.0, (t) => t.noise({ dur: 1.3, f0: 4000, f1: 160, q: 1.6, g: 1, a: 0.25, k: 2 }).tone({ dur: 1.2, f0: 660, f1: 110, g: 0.5, k: 2 }), 0.4],
    // ---- the story: people, errands, scenes
    voice: [0.55, 0.26, 1, 0.5, (t) => t.tone({ dur: 0.5, f0: 392, g: 0.6, a: 0.05, vib: 0.008, k: 3 }).tone({ at: 0.03, dur: 0.45, f0: 588, g: 0.35, a: 0.06, k: 3.5 }).noise({ dur: 0.35, f0: 2600, f1: 1700, q: 3, g: 0.22, a: 0.08 })],
    scene: [2.8, 0.42, 2, 2.0, (t) => {
        t.tone({ dur: 2.7, f0: 73.4, g: 0.8, a: 0.5, k: 1.6 }).tone({ dur: 2.7, f0: 110, g: 0.5, a: 0.7, k: 1.8 });
        return t.noise({ dur: 2.0, f0: 260, f1: 1500, q: 1.6, g: 0.4, a: 0.9, k: 1.6 }).bell(0.55, 440, 1.8, 0.3);
    }, 0.25],
    errand: [1.3, 0.44, 2, 0.8, (t) => t.bell(0, 440, 0.9, 0.9).bell(0.16, 660, 1.0, 0.8).tone({ dur: 1.1, f0: 220, g: 0.45, a: 0.12, k: 2.5 }).noise({ dur: 0.7, f0: 500, f1: 3000, q: 2.5, g: 0.35, a: 0.2, k: 2 }), 0.2],
    errand_mark: [0.6, 0.42, 2, 0.12, (t) => t.bell(0, 880, 0.55, 1).bell(0.05, 1320, 0.5, 0.5).noise({ dur: 0.12, f0: 2400, q: 2, g: 0.3 })],
    errand_bad: [0.6, 0.42, 3, 1.2, (t) => t.tone({ dur: 0.26, f0: 330, f1: 294, g: 1, shape: "saw", a: 0.01, k: 2 }).tone({ at: 0.24, dur: 0.34, f0: 247, f1: 220, g: 1, shape: "saw", a: 0.01, k: 2.5 })],
    errand_done: [2.0, 0.50, 2, 1.0, (t) => t.bell(0, 440, 1.2, 0.9).bell(0.14, 554.4, 1.2, 0.8).bell(0.28, 660, 1.3, 0.8).bell(0.46, 880, 1.5, 0.9).tone({ dur: 1.8, f0: 110, g: 0.5, a: 0.15, k: 2.2 }), 0.3],
    choice: [2.4, 0.52, 2, 1.0, (t) => t.tone({ dur: 2.2, f0: 98, g: 0.9, a: 0.03, k: 2.4 }).tone({ dur: 2.2, f0: 146.8, g: 0.5, a: 0.2, k: 2.2 }).bell(0.1, 587.3, 1.9, 0.7).bell(0.34, 880, 1.8, 0.6), 0.4],
    // ---- riding fights and errands
    ride_pass: [0.45, 0.42, 1, 0.12, (t) => t.noise({ dur: 0.42, f0: 520, f1: 3800, q: 2.2, g: 1, a: 0.12, k: 2 }).tone({ at: 0.05, dur: 0.32, f0: 392, f1: 784, g: 0.4, a: 0.05, k: 2 })],
    ride_carve: [0.5, 0.46, 1, 0.1, (t) => t.noise({ dur: 0.46, f0: 3400, f1: 700, q: 1.1, g: 1, a: 0.01, k: 3 }).noise({ at: 0.02, dur: 0.3, f0: 240, q: 1, g: 0.8 })],
    front_rumble: [1.5, 0.50, 2, 1.1, (t) => t.noise({ dur: 1.45, f0: 95, f1: 70, q: 1.2, g: 1, a: 0.5, k: 0.8 }).tone({ dur: 1.4, f0: 46, f1: 41, g: 0.6, a: 0.5, vib: 0.05, vrate: 7, k: 0.8 })],
    vent_hiss: [0.9, 0.30, 1, 0.7, (t) => t.noise({ dur: 0.86, f0: 5200, f1: 3400, q: 0.8, g: 1, a: 0.25, k: 1.5 })],
    way_post: [0.45, 0.36, 2, 0.4, (t) => t.noise({ dur: 0.05, f0: 1500, q: 1.5, g: 1 }).tone({ dur: 0.08, f0: 330, f1: 240, g: 0.8, k: 3 }).bell(0.09, 987.8, 0.34, 0.6)],
    // ---- the board
    ride_land: [0.7, 0.46, 2, 0.25, (t) => t.tone({ dur: 0.22, f0: 120, f1: 46, g: 1, k: 3 }).noise({ dur: 0.62, f0: 900, f1: 4200, q: 1.2, g: 0.9, a: 0.05, k: 3 }).bell(0.05, 1174.7, 0.5, 0.18)],
    ride_throw: [0.9, 0.46, 2, 0.6, (t) => t.noise({ dur: 0.8, f0: 380, f1: 3600, q: 1.5, g: 1, a: 0.12, k: 2 }).tone({ dur: 0.6, f0: 196, f1: 587, g: 0.55, a: 0.06, k: 2 })],
    trial_start: [0.7, 0.45, 2, 0.5, (t) => t.tone({ dur: 0.14, f0: 587.3, g: 1, shape: "square", k: 3 }).tone({ at: 0.16, dur: 0.14, f0: 587.3, g: 1, shape: "square", k: 3 }).tone({ at: 0.32, dur: 0.34, f0: 1174.7, g: 1, shape: "square", k: 3 })],
    trial_gate: [0.5, 0.40, 1, 0.08, (t) => t.bell(0, 1318.5, 0.45, 1).noise({ dur: 0.18, f0: 1200, f1: 4800, q: 2, g: 0.45 })],
    medal: [1.8, 0.52, 2, 0.8, (t) => {
        for (let i = 0; i < 4; i++) t.bell(i * 0.11, [784, 988, 1175, 1568][i], 1.2, 0.7);
        t.tone({ at: 0.33, dur: 1.2, f0: 392, g: 0.35, shape: "saw", k: 3 }).tone({ at: 0.33, dur: 1.2, f0: 587.3, g: 0.3, shape: "saw", k: 3 });
        return t;
    }, 0.35],
    trial_fail: [0.8, 0.40, 2, 0.5, (t) => t.tone({ dur: 0.3, f0: 392, f1: 370, g: 1, shape: "saw", k: 2 }).tone({ at: 0.28, dur: 0.48, f0: 277, f1: 247, g: 1, shape: "saw", k: 2.5 })],
};

export const CUE_NAMES = Object.keys(CUES);

/** A tape holding every step of the cue, not yet run. */
function openCue(name, sampleRate) {
    const c = CUES[name];
    let seed = 2166136261;
    for (let i = 0; i < name.length; i++) seed = Math.imul(seed ^ name.charCodeAt(i), 16777619) >>> 0;
    const t = new Tape(c[0], sampleRate, seed);
    c[4](t);
    return t;
}

/** Render one cue to mono PCM. Pure. */
export function renderCue(name, sampleRate) {
    const t = openCue(name, sampleRate);
    while (!t.run(1e9));
    return t.done(CUES[name][1]);
}

// ------------------------------------------------------------------- playback

/** Simultaneous cue voices. A new cue takes a free slot, else the oldest of
 *  the lowest priority; it is dropped if everything sounding outranks it. */
export const CUE_VOICES = 10;

/** Work per tick while the cues are made ahead of time. */
const SLICE_MS = 5, SLICE_SAMPLES = 6000;
/** Nearly every sound card runs at this; the browser converts for the rest. */
const WARM_RATE = 48000;
/** What a new run plays first is made first. */
const FIRST = ["ui_confirm", "ui_hover", "shrine", "quest_step", "quest_done", "heartbeat", "windup_s", "death_s", "levelup"];
const WARM_ORDER = FIRST.concat(CUE_NAMES.filter((n) => !FIRST.includes(n)));

export class CueBank {
    constructor() {
        this.ctx = null;
        this.master = null;
        this.buffers = new Map();
        this.voices = [];
        this._last = Object.create(null);
        /** Times each cue was asked for and allowed (probe surface). */
        this.counts = Object.create(null);
        for (const n of CUE_NAMES) { this.counts[n] = 0; this._last[n] = -99; }
        this.dropped = 0;
        this._applied = 1;
        /** @type {(depth:number, seconds:number)=>void} music ducking hook */
        this.onDuck = null;
        this._warm = 0;
        /** Finished sound data waiting for its buffer, and the cue being made. */
        this._pcm = new Map();
        this._open = null;
        this._ticking = false;
    }

    attach(ctx, dest) {
        if (this.ctx) return;
        this.ctx = ctx;
        this.master = ctx.createGain();
        this.master.connect(dest);
        for (let i = 0; i < CUE_VOICES; i++) {
            const p = ctx.createStereoPanner();
            p.connect(this.master);
            const g = ctx.createGain();
            g.connect(p);
            this.voices.push({ g, p, src: null, until: 0, prio: 0, start: 0 });
        }
        this.warm();
    }

    /** Make every cue ahead of time, a few milliseconds a tick. Starts at the
     *  title, before there is an audio context, so play begins with them ready. */
    warm() {
        if (this._ticking) return;
        this._ticking = true;
        this._warmStep();
    }

    _warmStep() {
        const end = performance.now() + SLICE_MS;
        do {
            if (!this._open) {
                while (this._warm < WARM_ORDER.length && this._has(WARM_ORDER[this._warm])) this._warm++;
                if (this._warm >= WARM_ORDER.length) { this._ticking = false; return; }
                this._begin(WARM_ORDER[this._warm]);
            }
            if (this._open.tape.run(SLICE_SAMPLES)) this._finish();
        } while (performance.now() < end);
        setTimeout(() => this._warmStep(), 16);
    }

    _has(name) { return this._pcm.has(name) || this.buffers.has(name); }

    _begin(name) {
        const sr = this.ctx ? this.ctx.sampleRate : WARM_RATE;
        this._open = { name, sr, tape: openCue(name, sr) };
    }

    _finish() {
        const o = this._open;
        this._open = null;
        while (!o.tape.run(1e9));
        this._pcm.set(o.name, { sr: o.sr, d: o.tape.done(CUES[o.name][1]) });
    }

    buffer(name) {
        let b = this.buffers.get(name);
        if (!b) {
            // Asked for before its turn: finish it now, and go back to the other one after.
            if (!this._pcm.has(name)) {
                const other = this._open && this._open.name !== name ? this._open : null;
                if (!this._open || other) this._begin(name);
                this._finish();
                this._open = other;
            }
            const p = this._pcm.get(name);
            b = this.ctx.createBuffer(1, p.d.length, p.sr);
            b.getChannelData(0).set(p.d);
            this.buffers.set(name, b);
            this._pcm.delete(name);
        }
        return b;
    }

    setVolume(v) {
        if (!this.master || Math.abs(v - this._applied) < 0.001) return;
        this._applied = v;
        this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
    }

    /**
     * @param {string} name
     * @param {{pan?:number,gain?:number,rate?:number,delay?:number}} [o]
     * @returns {boolean} true if it was allowed (counted)
     */
    play(name, o) {
        const c = CUES[name];
        if (!c) return false;
        const ctx = this.ctx;
        const now = ctx ? ctx.currentTime : Date.now() / 1000;
        const delay = (o && o.delay) || 0;
        if (now + delay - this._last[name] < c[3]) return false;
        this._last[name] = now + delay;
        this.counts[name]++;
        if (!ctx || ctx.state !== "running") return true;
        const prio = c[2];
        let v = null;
        for (const s of this.voices) if (s.until <= now) { v = s; break; }
        if (!v) {
            for (const s of this.voices) {
                if (s.prio <= prio && (!v || s.prio < v.prio || (s.prio === v.prio && s.start < v.start))) v = s;
            }
            if (!v) { this.dropped++; return true; }
        }
        if (v.src) { try { v.src.stop(); } catch (e) { /* ended */ } v.src.disconnect(); }
        const src = ctx.createBufferSource();   // single-use by spec
        src.buffer = this.buffer(name);
        const rate = (o && o.rate) || 1;
        src.playbackRate.value = rate;
        src.connect(v.g);
        v.g.gain.cancelScheduledValues(now);
        v.g.gain.setValueAtTime(o && o.gain !== undefined ? o.gain : 1, now);
        v.p.pan.setValueAtTime(Math.max(-1, Math.min(1, (o && o.pan) || 0)), now);
        src.start(now + delay);
        v.src = src; v.prio = prio; v.start = now;
        v.until = now + delay + src.buffer.duration / rate;
        if (c[5] && this.onDuck) this.onDuck(c[5], delay + Math.min(1.6, src.buffer.duration));
        return true;
    }

    get live() {
        if (!this.ctx) return 0;
        let n = 0;
        for (const v of this.voices) if (v.until > this.ctx.currentTime) n++;
        return n;
    }

    silence(now) {
        for (const v of this.voices) {
            if (v.src) { try { v.src.stop(now); } catch (e) { /* ended */ } }
            v.until = 0;
        }
    }
}
