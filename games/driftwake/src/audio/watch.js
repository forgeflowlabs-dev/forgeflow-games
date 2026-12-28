/**
 * DRIFTWAKE — the listener: turns what happens in the game into cue sounds and
 * tells the music director what is going on.
 *
 * Read only. It subscribes to the bus for the facts that have an event and
 * polls public fields for the ones that do not (dodge, lock-on, a refused
 * spell, a boss's warnings, a stance break, a gate opening, low health). It
 * never writes game state.
 *
 * `frame()` runs from audio.update, BEFORE endFrame(), so the one-frame input
 * edges are still there; it does nothing at dt 0. `sense()` and the interface
 * sounds do not depend on the frame, because menus hold time.
 */

import { ENEMY_MAX } from "../combat/enemies.js";
import { HAZ_MAX, HAZ_STATE } from "../combat/bosses/hazards.js";

/** Enemy states (enemies.js) that mean "this one is fighting you". */
const FIGHTING = [false, false, true, true, true, true, true, true, false, true, false, true, false, true, false];
const ST_WINDUP = 3, ST_ALARM = 11;
const TIER_BOSS = 5;
const ENGAGE_M = 45;
const TELL = ["tell_disc", "tell_ring", "tell_cone", "tell_line"];
const KEYS = [1, 2, 3, 4, 5, 7];
const SIZE = (tier) => (tier <= 1 ? "s" : tier === 2 ? "m" : "l");
const UI_SEL = "button, [role=button], [data-act], [data-tab], [data-choice], select, input[type=checkbox]";

/** Each speaker keeps one pitch, so a voice is known before the name is read. */
const PITCH = { Sera: 1.26, Idris: 0.75, Maren: 1.06 };
const pitchOf = (who) => PITCH[who] || 0.9;

export class Watch {
    /**
     * @param {{play:(name:string,o?:object)=>boolean}} cues
     * @param {object} ctx the meaning layer's mctx: enemies, registry, bosses,
     *   portal, spells, character, rig, progression, input, getRealm, bus
     * @param {{lockOn?:object, hazards?:object, score?:object}} [extra]
     */
    constructor(cues, ctx, extra = {}) {
        this.cues = cues;
        this.g = ctx;
        this.lockOn = extra.lockOn || null;
        this.hazards = extra.hazards || null;
        this.score = extra.score || null;
        this._dodge = false;
        this._slip = -1;
        this._lock = false;
        this._target = -1;
        this._flash = new Float32Array(ENEMY_MAX);
        this._eid = new Int32Array(ENEMY_MAX).fill(-1);
        this._break = new Float32Array(ENEMY_MAX);
        this._gen = new Int32Array(HAZ_MAX).fill(-1);
        this._nearD = new Float32Array(4);
        this._nearI = new Int32Array(4);
        this._cool = new Float32Array(8);
        this._mana = 0;
        this._portal = false;
        this._phase = 1;
        this._beat = 0;
        this._ending = false;
        this._won = false;
        this._died = false;
        this._shellPhase = "";
        this._hover = null;
        this._off = [];
        // reused by every positional cue: no object per sound
        this._at = { pan: 0, gain: 1, rate: 1, delay: 0 };
        if (ctx.bus) this._subscribe(ctx.bus);
    }

    // ------------------------------------------------------------ positional

    _place(x, z, floor) {
        const c = this.g.character, o = this._at;
        o.rate = 1; o.delay = 0;
        const dx = x - c.position.x, dz = z - c.position.z;
        const d = Math.hypot(dx, dz);
        o.gain = Math.max(floor, Math.min(1, 14 / Math.max(14, d)));
        o.pan = d > 1.5 ? Math.sin(Math.atan2(dx, -dz) - ((this.g.rig && this.g.rig.yaw) || 0)) * 0.8 : 0;
        return o;
    }

    // ---------------------------------------------------------------- events

    _subscribe(bus) {
        const on = (type, fn) => this._off.push(bus.on(type, fn));
        const play = (name, delay, rate) => {
            const o = this._at;
            o.pan = 0; o.gain = 1; o.rate = rate || 1; o.delay = delay || 0;
            this.cues.play(name, o);
        };
        on("quest:step", (p) => { if (p && p.reason === "progress") play("quest_step"); });
        on("quest:complete", () => play("quest_done", 0.15));
        on("deed:done", () => play("quest_step", 0.1));
        on("shrine:activated", (p) => { if (p && p.first) play("shrine"); else play("ui_confirm"); });
        on("cache:opened", () => play("cache"));
        on("reward", (p) => { if (p && p.kind === "relic") play("relic", 0.6); });
        on("player:levelup", () => play("levelup"));
        on("art:chosen", () => play("art"));
        on("boon:chosen", () => play("art"));
        on("driftmark:chosen", () => play("art"));
        on("undertow:won", () => play("relic", 0.5));
        on("shop:bought", () => play("coin"));
        on("trial:started", () => play("trial_start"));
        on("trial:gate", (p) => { if (p && p.gate > 1) play("trial_gate", 0, 1 + Math.min(12, p.gate - 2) * 0.035); });
        on("trial:finished", (p) => {
            if (p && p.medal > 0) play("medal", 0, 0.9 + p.medal * 0.07);
            else play("quest_step");
        });
        on("trial:failed", () => play("trial_fail"));
        on("bounty:revealed", () => play("trial_start", 0, 0.7));
        on("bounty:killed", () => play("quest_done"));
        on("portal:entered", () => play("portal_enter"));
        on("boss:intro", () => play("boss_intro"));
        on("boss:killed", () => { play("boss_fall"); this._won = true; });
        on("player:died", () => { this._died = true; });
        on("ending:begin", () => { this._ending = true; });
        on("ending:done", () => { this._ending = false; });
        on("run:loaded", () => { this._ending = false; this._died = this._won = false; });
        on("enemy:killed", (p) => {
            if (!p || p.tier >= TIER_BOSS) return;
            this.cues.play("death_" + SIZE(p.tier), this._place(p.x, p.z, 0.25));
        });
        // people, errands, scenes: they all used to happen in silence
        on("dialogue:line", (p) => play("voice", 0, pitchOf(p && p.speaker)));
        on("scene:begin", () => play("scene"));
        on("journey:open", () => play("errand"));
        on("journey:choice", () => play("choice"));
        on("activity:start", () => play("errand"));
        on("activity:touch", (p) => play("errand_mark", 0, 1 + 0.12 * Math.min(6, (p && p.have) || 0)));
        on("activity:trouble", () => play("errand_bad"));
        on("activity:done", () => play("errand_done"));
        // what the land gives a rider
        on("leap:thrown", () => play("ride_throw"));
        on("windgate:passed", () => play("trial_gate"));
        on("glide:start", () => play("ride_throw", 0, 0.8));
        on("secret:found", () => play("cache"));
        on("star:taken", () => play("relic"));
        on("spirit:caught", () => play("relic", 0, 1.12));
        on("ui:open", () => play("ui_open"));
        on("ui:close", () => play("ui_close"));
    }

    /** Interface sounds, by delegation: every panel, present and future. */
    bindDom(doc) {
        const find = (e) => {
            const el = e.target && e.target.closest ? e.target.closest(UI_SEL) : null;
            return el && el.closest(".tc-btn") ? null : el;   // touch action buttons are not menu clicks
        };
        const off = (el) => el.disabled || el.getAttribute("aria-disabled") === "true" ||
            /(^|\s|-)(locked|disabled)(\s|$)/.test(String(el.className || ""));
        const over = (e) => {
            const el = find(e);
            if (el === this._hover) return;
            this._hover = el;
            if (el && !off(el)) this.cues.play("ui_hover");
        };
        // pointerdown, not click: a disabled button never fires click
        const down = (e) => {
            const el = find(e);
            if (!el || (e.button !== undefined && e.button !== 0)) return;
            if (off(el)) { this.cues.play("ui_deny"); return; }
            const label = String(el.textContent || "").trim();
            this.cues.play(/^(×|✕|x)$|back|close|resume|cancel/i.test(label) ? "ui_close" : "ui_confirm");
        };
        doc.addEventListener("pointerover", over, true);
        doc.addEventListener("pointerdown", down, true);
        this._off.push(() => {
            doc.removeEventListener("pointerover", over, true);
            doc.removeEventListener("pointerdown", down, true);
        });
    }

    // ----------------------------------------------------------------- frame

    frame(dt) {
        if (!(dt > 0)) return;
        const g = this.g, c = g.character;
        if (!c) return;
        this._player(dt, c);
        this._spells(c);
        if (g.enemies && g.registry) this._enemies();
        if (this.hazards) this._tells();
        const open = !!(g.portal && g.portal._open);
        if (open && !this._portal) this.cues.play("portal_open");
        this._portal = open;
        const f = g.bosses && g.bosses.fight;
        const phase = f && f.on ? f.phase : 1;
        if (phase > this._phase) this.cues.play("boss_rise");
        this._phase = phase;
    }

    _player(dt, c) {
        const at = this._at;
        at.pan = 0; at.gain = 1; at.rate = 1; at.delay = 0;
        const dodged = c.dodged === true;
        if (dodged && !this._dodge) this.cues.play("dodge", at);
        this._dodge = dodged;
        if (this._slip >= 0 && c.slipPulse !== this._slip) this.cues.play("slip", at);
        this._slip = c.slipPulse | 0;

        if (c.cleanLand === true) { at.gain = 0.6 + 0.4 * Math.min(1, c.leapAir || 0); this.cues.play("ride_land", at); at.gain = 1; }

        const L = this.lockOn;
        if (L) {
            const on = L.active === true;
            const id = on && L.targeting ? L.targeting.targetId : -1;
            if (on !== this._lock) this.cues.play(on ? "lock_on" : "lock_off", at);
            else if (on && id !== this._target) this.cues.play("lock_switch", at);
            this._lock = on;
            this._target = id;
        }

        const max = c.healthMax || 100;
        const frac = c.health / max;
        if (c.health > 0 && frac < 0.3) {
            this._beat -= dt;
            if (this._beat <= 0) {
                this._beat = 0.62 + frac * 1.8;   // quickens as it drops
                this.cues.play("heartbeat", at);
            }
        } else this._beat = 0;
    }

    /** A press that bought nothing: compare with LAST frame's cooldown and mana. */
    _spells(c) {
        const s = this.g.spells, input = this.g.input;
        if (!s || !input) return;
        const key = input.spellPressed | 0;
        const at = this._at;
        at.pan = 0; at.gain = 1; at.rate = 1; at.delay = 0;
        if (key && key !== 6) {
            const free = key === 7;
            if (!free && s.unlocked && !s.unlocked.has(key)) this.cues.play("spell_notready", at);
            else if (key === 2) { if (this._mana <= 1) this.cues.play("no_mana", at); }
            else if (this._cool[key] > 0.12) this.cues.play("spell_notready", at);
            else if (!free && s.manaCost && this._mana < s.manaCost(key) - 0.5) this.cues.play("no_mana", at);
        }
        if (s.cooldownLeft) for (let i = 0; i < KEYS.length; i++) this._cool[KEYS[i]] = s.cooldownLeft(KEYS[i]);
        this._mana = c.mana;
    }

    _enemies() {
        const e = this.g.enemies, reg = this.g.registry;
        for (let i = 0; i < ENEMY_MAX; i++) {
            if (!e.alive[i]) { this._eid[i] = -1; continue; }
            const s = reg.slot(e.id[i]);
            if (s < 0) continue;
            const until = reg.breakUntil[s], flash = e.flash[i];
            if (this._eid[i] !== e.id[i]) {
                this._eid[i] = e.id[i];
                this._flash[i] = flash;
                this._break[i] = until;
                continue;
            }
            if (reg.hp[s] > 0) {
                if (until > this._break[i] && until > reg.time) {
                    this.cues.play("stance_break", this._place(e.x[i], e.z[i], 0.6));
                }
                const tier = reg.tier[s];
                const st = e.state[i];
                // the same 0.6 the ring on the ground keys its urgency on
                if (tier < TIER_BOSS && this._flash[i] < 0.6 && flash >= 0.6 && (st === ST_WINDUP || st === ST_ALARM)) {
                    this.cues.play("windup_" + SIZE(tier), this._place(e.x[i], e.z[i], 0.3));
                }
            }
            this._flash[i] = flash;
            this._break[i] = until;
        }
    }

    /** One warning per kind per frame: the nearest new shape of that kind. */
    _tells() {
        const h = this.hazards, c = this.g.character;
        for (let k = 0; k < 4; k++) this._nearI[k] = -1;
        for (let i = 0; i < HAZ_MAX; i++) {
            if (h.gen[i] === this._gen[i]) continue;
            this._gen[i] = h.gen[i];
            if (h.state[i] !== HAZ_STATE.TELE) continue;
            const k = h.kind[i];
            const dx = h.x[i] - c.position.x, dz = h.z[i] - c.position.z;
            const d = dx * dx + dz * dz;
            if (this._nearI[k] < 0 || d < this._nearD[k]) { this._nearI[k] = i; this._nearD[k] = d; }
        }
        for (let k = 0; k < 4; k++) {
            const i = this._nearI[k];
            if (i >= 0) this.cues.play(TELL[k], this._place(h.x[i], h.z[i], 0.6));
        }
    }

    // ----------------------------------------------------------- the director

    /** Fill the music director's snapshot, and sound the pause menu's edges. */
    sense(s) {
        const g = this.g;
        const shell = globalThis.FFG && globalThis.FFG.shell;
        const phase = shell ? shell.phase : "playing";
        if (phase !== this._shellPhase) {
            if (this._shellPhase === "playing" && phase === "paused") this.cues.play("ui_open");
            else if (this._shellPhase === "paused" && phase === "playing") this.cues.play("ui_close");
            this._shellPhase = phase;
        }
        s.phase = phase;
        s.realm = g.getRealm ? g.getRealm() : "cold";
        s.ending = this._ending;
        if (this._died) { s.died = true; this._died = false; }
        if (this._won) { s.won = true; this._won = false; }
        const f = g.bosses && g.bosses.fight;
        s.boss = !!(f && f.on);
        s.bossPhase = s.boss ? f.phase : 1;
        let engaged = false;
        const e = g.enemies, c = g.character;
        if (e && c) {
            const reg = g.registry;
            for (let i = 0; i < ENEMY_MAX && !engaged; i++) {
                if (!e.alive[i] || !FIGHTING[e.state[i]]) continue;
                const slot = reg.slot(e.id[i]);
                if (slot < 0 || !(reg.hp[slot] > 0)) continue;
                const dx = e.x[i] - c.position.x, dz = e.z[i] - c.position.z;
                engaged = dx * dx + dz * dz < ENGAGE_M * ENGAGE_M;
            }
        }
        s.engaged = engaged;
    }

    dispose() {
        for (const off of this._off) off();
        this._off.length = 0;
    }
}
