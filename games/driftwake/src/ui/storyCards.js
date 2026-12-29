/**
 * THREE SMALL CARDS (lane STORY), all on the stage, none of them pausing play:
 *
 *   level    a level reached; a new spell by name, one line on what it does and
 *            its key; an Art once it is chosen, or that one is waiting
 *   lore     the shard just found, to read; the skip key puts it away, the
 *            journal keeps it; an inscription gets a word from the Echo after
 *   lesson   what quests/teachSystem.js has on offer
 *
 * Clocks run only while a card is seen. DOM is written on events. dt 0 = nothing.
 */

import { bus as coreBus } from "../quests/events.js";
import { STORY } from "../quests/storyText.js";
import { ART_SLOTS } from "../progression/arts.js";
import { options, device } from "../core/bindings.js";
import { realmAccent, fill } from "./questTracker.js";
import { ensureStageCss, writeKeys } from "./storyStage.js";
import { keyName, onKeyNames, SPELL_ACTION } from "./teachKeys.js";

const SPELL_S = 5.2, PLAIN_S = 2.4, ART_S = 4.8;
/** All the lesson one fight may show, s. */
const FIGHT_LESSON_S = 6;
/** The spells in the order of their keys. */
const SPELLS = [6, 7, 1, 3, 4, 5];
/** palette `names` key of an action. */
const NAME_KEY = { bolt: "lmb", arc: "arc", wave: "wave", bloom: "bloom", spikes: "spikes", vortex: "vortex" };

/** Reading time of a shard, s. @param {number} chars */
export function loreTime(chars) { return Math.max(5, Math.min(13, 3 + chars * 0.055)); }

const CSS = `
#dw-lore .st-text { font-style: italic; font-size: 15px; line-height: 1.5; }
#dw-lore.insc .st-text { font-style: normal; font-variant: small-caps; letter-spacing: 0.05em; }
#dw-lore .st-text p { margin: 0 0 3px; }
.st-foot { margin-top: 9px; font: 500 12px/1.3 var(--f-read); color: rgba(205, 228, 244, 0.7); }
.st-foot .st-key { padding: 2px 5px; font-size: 12px; }
#dw-level .st-press { margin-top: 8px; font: 600 13px/1.3 var(--f-read); }
#dw-level .st-press:empty, #dw-level .st-text:empty { display: none; }
#dw-lesson { padding: 9px 18px 10px; border-radius: 20px; border-color: rgba(174, 232, 255, 0.5); }
#dw-lesson .ls-text { font: 600 14.5px/1.5 var(--f-read); letter-spacing: 0.02em; }
#dw-lesson.urgent { border-color: rgba(255, 190, 120, 0.85); }
#dw-lesson.did { border-color: rgba(159, 227, 176, 0.9); }
#dw-lesson.did .ls-text { color: #bff0cb; }
`;
let _css = false;

function card(id, html) {
    const el = document.createElement("div");
    el.id = id;
    el.className = "st-card";
    el.innerHTML = html;
    document.body.appendChild(el);
    return el;
}

export class StoryCards {
    /** @param {any} ctx stage (required), progression, spells, arts, teach, caches */
    constructor(ctx) {
        ensureStageCss();
        if (!_css) {
            _css = true;
            const s = document.createElement("style");
            s.id = "dw-storycards-css";
            s.textContent = CSS;
            document.head.appendChild(s);
        }
        this.ctx = ctx;
        this.bus = ctx.bus || coreBus;
        this.stage = ctx.stage;
        ctx.storyCards = this;

        this.level = card("dw-level", '<div class="st-kick"></div><div class="st-title"></div>' +
            '<div class="st-text"></div><div class="st-press"></div>');
        this.lore = card("dw-lore", '<div class="st-kick"></div><div class="st-title"></div>' +
            '<div class="st-text"></div><div class="st-foot"></div>');
        this.lesson = card("dw-lesson", '<div class="ls-text"></div>');

        /** Level cards waiting: {level, action|null, art|null}. */
        this._lq = [];
        this._lT = 0;
        this._lFull = 0;
        this._sFull = 0;
        this._sSeen = 0;
        /** Shards waiting: {id, realm}. */
        this._sq = [];
        this._sT = 0;
        this._sId = "";
        /** A card just ended: hand the stage back before the next one. */
        this._lEnd = false;
        this._sEnd = false;
        this._shown = { level: false, lore: false, lesson: false };
        this._lessonId = "";
        this._lessonDid = false;
        /** Seconds of lesson already shown in this fight. */
        this._fightT = 0;
        this._fightId = "";
        this.stats = { levels: 0, spells: 0, arts: 0, lores: 0, lessons: 0, last: "" };

        const st = this.stage;
        st.add({ name: "level", rank: 15, long: true,
            wants: () => this._wants("_lEnd", this._lT, this._lq),
            granted: () => { if (this._lT <= 0) this._nextLevel(); },
            // Seen when the fight broke in: once is enough.
            broken: () => { if (this._lFull - this._lT > 1.5) this._lT = 0; },
            skip: () => { this._lT = Math.min(this._lT, 0.01); return true; } });
        st.add({ name: "lore", rank: 40, long: true,
            wants: () => !this._racing() && this._wants("_sEnd", this._sT, this._sq),
            granted: () => { if (this._sT <= 0) this._nextLore(); },
            broken: () => {
                // Half read, over all its showings: the journal has the rest.
                if (this._sSeen > this._sFull * 0.5) { this._sT = 0; this._read(); }
                else if (this._sT > 0) this._sT = this._sFull;       // read it from the top
            },
            skip: () => { this._sT = Math.min(this._sT, 0.01); return true; } });
        st.add({ name: "lesson", long: false, yields: true,
            rank: () => (ctx.teach && ctx.teach.now.urgent ? 8 : 70),
            cut: () => !!(ctx.teach && ctx.teach.now.urgent),
            wants: () => this._teaches() });

        const B = this.bus;
        this._offs = [
            B.on("player:levelup", (p) => { if (p) this._onLevel(p.level); }),
            B.on("art:chosen", (p) => {
                if (!p || p.swap || !p.art) return;
                this._lq.push({ level: 0, action: null, art: p });
            }),
            B.on("reward", (p) => { if (p && p.kind === "lore" && p.id) this._sq.push(p.id); }),
            B.on("run:loaded", () => { this._lq.length = 0; this._sq.length = 0; this._lT = 0; this._sT = 0; }),
            onKeyNames(() => { this._lessonId = ""; }),
        ];
        this.setRealm(ctx.getRealm ? ctx.getRealm() : "cold");
    }

    dispose() {
        for (const o of this._offs) o();
        for (const e of [this.level, this.lore, this.lesson]) e.remove();
    }

    /** @param {string} token */
    setRealm(token) {
        const a = realmAccent(this.ctx, token);
        for (const e of [this.level, this.lore, this.lesson]) e.style.setProperty("--sc-accent", a);
    }

    /** @param {number} dt */
    update(dt) {
        const st = this.stage;
        const lv = st.on("level"), lo = st.on("lore"), le = st.on("lesson");
        if (dt > 0) {
            if (lv && this._lT > 0) { this._lT -= dt; if (this._lT <= 0) { this._lT = 0; this._lEnd = true; } }
            if (lo && this._sT > 0) { this._sSeen += dt; this._sT -= dt; if (this._sT <= 0) { this._sT = 0; this._sEnd = true; this._read(); } }
        }
        if (dt > 0 && st.open) this._late(dt);
        if (le && dt > 0 && st.combat) this._fightT += dt;
        if (le) this._drawLesson();
        this._toggle("level", this.level, lv && this._lT > 0);
        this._toggle("lore", this.lore, lo && this._sT > 0);
        this._toggle("lesson", this.lesson, le);
    }

    /** A trial or a job that has to be ridden: a page to read waits until it is over. */
    _racing() {
        const c = this.ctx, T = c.trials, Q = c.quests, A = Q && Q.journeys && Q.journeys.acts;
        return !!((T && T.activeIdx >= 0) || (A && A.on && A.phase === "live"));
    }

    /** @param {"_lEnd"|"_sEnd"} end @param {number} t @param {any[]} q */
    _wants(end, t, q) {
        if (this[end]) { this[end] = false; return false; }
        return t > 0 || q.length > 0;
    }

    _toggle(k, el, on) {
        if (this._shown[k] === on) return;
        this._shown[k] = on;
        el.classList.toggle("show", on);
    }

    /** A new level is told at once on the quick line; a card with something to
     *  learn on it still comes when there is time to read. */
    _late(dt) {
        const T = this.ctx.toasts;
        for (let i = 0; i < this._lq.length; i++) {
            const c = this._lq[i];
            c.age = (c.age || 0) + dt;
            if (c.told || c.age < 0.5 || !c.level || !T || !T.flash) continue;
            c.told = true;
            T.flash("Level " + c.level, c.action ? this.spellName(c.action) + "  [" + keyName(c.action) + "]" : STORY.ui.level.stronger);
            if (!c.action) { this._lq.splice(i, 1); i--; }
        }
    }

    // ---------------------------------------------------------------- level

    /** What the live realm calls a spell. @param {string} action */
    spellName(action) {
        const s = this.ctx.spells && this.ctx.spells.ctx ? this.ctx.spells.ctx.realm : null;
        return (s && s.names && s.names[NAME_KEY[action]]) || STORY.spells[action].name || action;
    }

    _onLevel(level) {
        const P = this.ctx.progression;
        // Two levels at once are one card; the spells of both are kept.
        for (let i = this._lq.length - 1; i >= 0; i--) {
            if (!this._lq[i].action && !this._lq[i].art) this._lq.splice(i, 1);
        }
        let any = false;
        for (const id of SPELLS) {
            if (level > 1 && P.unlockLevelOf(id) === level) {
                this._lq.push({ level, action: SPELL_ACTION[id], art: null });
                any = true;
            }
        }
        if (!any) this._lq.push({ level, action: null, art: null });
    }

    _nextLevel() {
        const c = this._lq.shift();
        if (!c) return;
        const T = STORY.ui.level, el = this.level;
        const w = (s, t) => { el.querySelector(s).textContent = t; };
        this.stats.levels++;
        const press = el.querySelector(".st-press");
        press.textContent = "";
        if (c.art) {
            const s = ART_SLOTS.find((q) => q.key === c.art.slot);
            this.stats.arts++;
            w(".st-kick", T.learned);
            w(".st-title", c.art.art.name);
            w(".st-text", c.art.art.effect);
            const a = s && STORY.spells[s.key] ? s.key : "";
            if (a) writeKeys(press, "[" + keyName(a) + "] " + this.spellName(a));
            this._lT = ART_S;
        } else if (c.action) {
            this.stats.spells++;
            w(".st-kick", fill(T.kick, { level: c.level }) + "  ·  " + T.spell);
            w(".st-title", this.spellName(c.action));
            w(".st-text", STORY.spells[c.action].text);
            writeKeys(press, fill(device.kind === "touch" ? T.press.replace("Press", "Tap") : T.press, { key: keyName(c.action) }));
            this._lT = SPELL_S;
        } else {
            const A = this.ctx.arts, key = A && A.pendingKeys ? A.pendingKeys()[0] : null;
            w(".st-kick", fill(T.kick, { level: c.level }));
            w(".st-title", key ? T.art : T.stronger);
            w(".st-text", key ? fill(T.artText, { name: A.slotLabel(key) }) : T.strongerText);
            this._lT = key ? ART_S : PLAIN_S;
        }
        this._lFull = this._lT;
        this.stats.last = el.querySelector(".st-title").textContent;
    }

    // ----------------------------------------------------------------- lore

    _nextLore() {
        const id = this._sq.shift();
        const realm = id ? id.split(".")[1] : "", all = STORY.lore[realm] || [];
        const n = all.findIndex((s) => s.id === id);
        if (n < 0) return;
        const s = all[n], el = this.lore, U = STORY.ui.lore;
        this._sId = id;
        this.stats.lores++;
        el.classList.toggle("insc", s.voice === "inscription");
        el.querySelector(".st-kick").textContent = fill(U.kick, { n: n + 1, of: all.length });
        el.querySelector(".st-title").textContent = s.title;
        const t = el.querySelector(".st-text");
        t.textContent = "";
        let chars = 0;
        for (const l of s.lines) {
            const p = document.createElement("p");
            p.textContent = l;
            t.appendChild(p);
            chars += l.length;
        }
        writeKeys(el.querySelector(".st-foot"), fill(U.keep, { journal: keyName("journal") }) +
            "  ·  [" + keyName("skip") + "] close");
        this._sT = this._sFull = loreTime(chars);
        this._sSeen = 0;
    }

    /** The shard has been read (or put away). */
    _read() {
        const l = STORY.loreEchoes[this._sId];
        if (l) {
            this.bus.emit("dialogue", { speaker: STORY.ui.speaker, lines: [l],
                id: "loreEcho." + this._sId, aside: true });
        }
        this._sId = "";
    }

    // --------------------------------------------------------------- lesson

    _drawLesson() {
        const n = this.ctx.teach.now;
        if (n.done !== this._lessonDid) { this._lessonDid = n.done; this.lesson.classList.toggle("did", n.done); }
        if (n.id === this._lessonId || n.id === "") return;
        this._lessonId = n.id;
        this.stats.lessons++;
        this.lesson.classList.toggle("urgent", n.urgent);
        writeKeys(this.lesson.querySelector(".ls-text"), this.lessonText(n.id));
    }

    /** Is there a lesson, and is this its moment? Nobody learns to run while
     *  riding, and a fight is not the time to read for long. */
    _teaches() {
        const t = this.ctx.teach, n = t ? t.now : null;
        if (!n || n.id === "") return false;
        const c = this.ctx.character;
        if (n.id === "run" && !n.done && ((c && c.surfActive) || this.stage.combat || t._near < 40)) return false;
        // [M10 CLEAR] six seconds for each lesson, not for all of them: bolt and dodge used up the first
        // fight, and the spell that would have won it was only taught in the next one.
        if (!this.stage.combat || n.id !== this._fightId) { this._fightT = 0; this._fightId = n.id; }
        return n.done || this._fightT < (n.urgent ? 1.5 : 1) * FIGHT_LESSON_S;
    }

    /** The words of a lesson with this player's keys. @param {string} id */
    lessonText(id) {
        const L = STORY.lessons, isSpell = !L[id];
        const v = { hold: options.surfToggle ? "Press" : "Hold",
            letgo: options.surfToggle ? "Press" : "Let go of",
            look: device.kind === "pad" ? "Right stick" : device.kind === "touch" ? "Drag" : "Mouse",
            key: isSpell ? keyName(id) : "", spell: isSpell || id === "arc" ? this.spellName(id) : "" };
        for (const a of ["move", "jump", "run", "surf", "bolt", "arc", "lock", "target", "dodge", "map", "journal", "interact"]) v[a] = keyName(a);
        let text = (isSpell ? L.spell : L[id]).text;
        if (id === "lock" && device.kind === "touch") text = "[{lock}] keeps your eyes on one foe. Swipe sideways to pick another";
        if (id === "dodge" && device.kind === "touch") text = "It is about to strike. Tap [{dodge}]";
        return fill(text, v);
    }
}
