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
const ST_WINDUP = 3, ST_STRIKE = 4, ST_FIRING = 9, ST_ALARM = 11;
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
        /** The SFX layer, for sounds made from recordings. */
        this.sfx = extra.sfx || null;
        this._blowT = 0; this._blowRank = 0; this._wayT = 0;
        this._dodge = false;
        this._slip = -1;
        this._lock = false;
        this._target = -1;
        this._flash = new Float32Array(ENEMY_MAX);
        this._eid = new Int32Array(ENEMY_MAX).fill(-1);
        this._break = new Float32Array(ENEMY_MAX);
        this._st = new Uint8Array(ENEMY_MAX);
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

    /** A fight sound: the recording, or the made cue while it loads. */
    _fight(name, x, z, floor) {
        const F = this.sfx, T = this.g.terrain;
        if (F && F.has && F.has(name)) { F.trigger(name, x, (T ? T.heightAt(x, z) : this.g.character.position.y) + 1, z); return; }
        this.cues.play(name, this._place(x, z, floor));
    }

    /** [M10 PLACE] What he rides into, what his bolts chip, and what happens at a stronghold. */
    _world(on) {
        const F = this.sfx;
        if (!F || !F.has) return;
        const at = (n, d, up) => F.trigger(n, d.x, d.y === undefined ? this.g.terrain.heightAt(d.x, d.z) + (up || 1) : d.y, d.z);
        on("solid:hit", (d) => { if (d.top || d.speed < 1.5) return; if (d.surf && d.speed < 5.5) at("glance", d); else at("hit_" + (d.mat || "stone"), d); });
        on("bolt:stone", (d) => at("bolt_stone", d));
        on("soft:broke", (d) => at("soft_break", d));
        on("form:gate", (d) => at("gate_break", d));
        on("form:pillar", (d) => { at("chain_snap", d); at("pillar_fall", d); });
        on("form:bell", (d) => at("bell_toll", d));
        on("form:release", (d) => { at("chain_snap", d); at("storm_tear", d); at("anchor_lit", d); });
        on("garrison:captain", (d) => { this._cap = d.id; });
        on("garrison:won", (d) => { const S = this.g.strongholdForms, h = S && S.at(d.id); if (h && this._cap === d.id) at("captain_down", h.anchor); this._cap = ""; });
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
            this._fight("death_" + SIZE(p.tier), p.x, p.z, 0.25);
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
        on("wayside:done", () => play("way_post"));
        on("wayside:met", () => { if (this.sfx) this.sfx.trigger("stone_knock"); });
        // what the land gives a rider
        on("leap:thrown", () => play("ride_throw"));
        on("windgate:passed", () => play("trial_gate"));
        on("glide:start", () => play("ride_throw", 0, 0.8));
        on("secret:found", () => play("cache"));
        on("star:taken", () => play("relic"));
        on("spirit:caught", () => play("relic", 0, 1.12));
        on("ui:open", () => play("ui_open"));
        on("ui:close", () => play("ui_close"));
        this._world(on);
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

    /**
     * [M9 PEOPLE] The blows of this frame, from the registry's event ring. Must
     * run while the ring is full: main.js calls it just before endFrame. One
     * blow a frame is voiced, the biggest; a flood of ticks makes one sound.
     */
    blows(dt) {
        const r = this.g.registry, F = this.sfx;
        if (!(dt > 0) || !r || !F) return;
        this._blowT -= dt;
        if (this._blowT <= 0) this._blowRank = 0;
        let hit = -1, rank = 0;
        for (let e = 0; e < r.eventCount; e++) {
            const type = r.evType[e], tier = r.evTier[e], tag = r.evTag[e];
            const x = r.evX[e], y = r.evY[e], z = r.evZ[e];
            if (type === 2) F.trigger(tier >= 3 ? "armour_l" : "armour_s", x, y, z);
            else if (type === 3 && tag !== null) {
                if (tag.startsWith("pass")) {
                    const o = this._place(x, z, 0.5), n = tag.length > 6 ? tag.charCodeAt(6) - 48 : 1;
                    o.rate = Math.pow(1.122, Math.max(0, n - 1));    // a whole tone a pass
                    this.cues.play("ride_pass", o);
                } else if (tag === "guarded") F.trigger("guard_clank", x, y, z);
                else if (tag === "open") F.trigger("guard_open", x, y, z);
            } else if (type === 0) {
                if (tag === "carve") { if (F.has && F.has("board_hit")) F.trigger("board_hit", x, y, z); else this.cues.play("ride_carve", this._place(x, z, 0.5)); continue; }
                if (tag === "bolt" && !r.isHeavy(e)) continue;
                const k = tier >= TIER_BOSS ? 3 : tier >= 3 ? 2 : 1;
                if (k > rank) { rank = k; hit = e; }
            }
        }
        if (hit >= 0 && rank > this._blowRank) {
            this._blowRank = rank; this._blowT = 0.09;
            F.trigger(rank === 3 ? "blow_w" : rank === 2 ? "blow_l" : "blow_s", r.evX[hit], r.evY[hit], r.evZ[hit]);
        }
    }

    /** The storm front behind a rider, and vents about to go. */
    _way(dt) {
        const J = this.g.quests && this.g.quests.journeys, A = J && J.acts;
        if (!A || !A.on || A.phase !== "live") return;
        this._wayT -= dt;
        if (this._wayT > 0) return;
        const o = this._at;
        o.pan = 0; o.rate = 1; o.delay = 0;
        if (A.kind === "front") {
            const lead = Math.max(0, A._along - A.s);
            this._wayT = 1.15;
            o.gain = Math.max(0.12, Math.min(1, 1 - lead / 90)); o.rate = 1 + 0.25 * o.gain;
            this.cues.play("front_rumble", o);
        } else if (A.kind === "vents") { this._wayT = 1.6; o.gain = 0.6; this.cues.play("vent_hiss", o); }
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
        this._way(dt);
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
        const e = this.g.enemies, reg = this.g.registry, F = this.sfx;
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
                    this._fight("stance_break", e.x[i], e.z[i], 0.6);
                }
                const tier = reg.tier[s];
                const st = e.state[i];
                // the same 0.6 the ring on the ground keys its urgency on
                if (tier < TIER_BOSS && this._flash[i] < 0.6 && flash >= 0.6 && (st === ST_WINDUP || st === ST_ALARM)) {
                    this._fight("windup_" + SIZE(tier), e.x[i], e.z[i], 0.3);
                }
            }
            // the blow itself: a swing through the air, a stamp, or something let fly
            const now = e.state[i];
            if (F !== null && now !== this._st[i] && (now === ST_STRIKE || now === ST_FIRING) && reg.hp[s] > 0 && reg.tier[s] < TIER_BOSS) {
                F.trigger(now === ST_FIRING ? "foe_loose" : reg.tier[s] >= 3 ? "foe_stamp" : "foe_swing", e.x[i], e.y[i] + 1, e.z[i]);
            }
            this._st[i] = now;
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
