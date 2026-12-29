/**
 * DIALOGUE — the Echo's voice on screen (_spec/QUEST_DESIGN.md §1, §7):
 * the speaker's name over typewriter text. It auto-advances after a reading
 * time, and it NEVER pauses gameplay.
 *
 * WITH A STAGE (ui/storyStage.js, the game): it speaks only while it holds the
 * stage, in the clear sky above the rider; the skip key (teachKeys "skip")
 * finishes the line being typed, then moves on. Three kinds of speech:
 *   the Echo's story lines   wait for a calm moment, then go first
 *   asides (`aside: true`, and a shrine's own line)   go after lessons, and
 *                            are dropped once they are old news
 *   barks (`bark: true`)     one short line, now, even in a fight (a Warden);
 *                            what it interrupts carries on afterwards
 * WITHOUT ONE (bare probes): bottom-centre, at once, E skips, as it always was.
 *
 * Fed by the bus 'dialogue' event {speaker, lines, id[, shrine]} (the quest
 * engine: step echoes, shrine first-activation lines). Arrivals queue — a
 * shrine's line and the step echo it completes often land on the same frame
 * — and play in order; the same id is never queued twice in a row.
 *
 * THE TYPEWRITER IS ALLOCATION-FREE. A line is laid out ONCE (one span per
 * character, invisible) when it starts; each frame only adds the class "on"
 * to the newly revealed spans, so the box never reflows while it types and no
 * string is built per frame. Typing runs on GAME time (it freezes with the
 * world under a modal or the pause menu, and resumes where it was).
 *
 * MODULE SHAPE: constructor(ctx), update(dt), setRealm(token), plus `skip()`
 * (returns true when it consumed the press) and `active`. ctx: bus, input,
 * overlay, realms, getRealm.
 */

import { input as coreInput } from "../core/input.js";
import { bus as coreBus } from "../quests/events.js";
import { STORY } from "../quests/storyText.js";
import { hudShown, realmAccent } from "./questTracker.js";
import { keyName } from "./teachKeys.js";

/** Characters per second of game time. */
export const TYPE_CPS = 46;
/** Reading time after a line completes: base + per character, clamped. */
export const READ_BASE = 1.3;
export const READ_PER_CHAR = 0.042;
export const READ_MIN = 2.2;
export const READ_MAX = 6.5;
/** Most dialogues held in the queue (oldest pending dropped beyond it). */
const QUEUE_MAX = 6;

/** An aside older than this is not worth saying, s of game time. */
export const ASIDE_KEEP_S = 50;
/** A bark that could not be said in time is dropped. */
export const BARK_KEEP_S = 8;

/** Reading time for a line of `n` characters, s. @param {number} n */
export function readTime(n) {
    const t = READ_BASE + READ_PER_CHAR * n;
    return t < READ_MIN ? READ_MIN : t > READ_MAX ? READ_MAX : t;
}

const CSS = `
#dw-dialogue {
  position: fixed; left: 50%; bottom: 178px;
  transform: translate(-50%, 6px);
  width: min(600px, calc(100vw - 32px)); box-sizing: border-box;
  z-index: 56; pointer-events: none;
  padding: 10px 18px 12px;
  border-radius: 10px;
  background: linear-gradient(180deg, rgba(14, 22, 30, 0.72), rgba(8, 13, 19, 0.82));
  border: 1px solid rgba(160, 205, 235, 0.26);
  box-shadow: 0 6px 22px rgba(0, 0, 0, 0.45), inset 0 0 16px rgba(120, 180, 220, 0.06);
  font-family: var(--f-read);
  color: rgba(240, 248, 253, 0.95);
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.95);
  opacity: 0; transition: opacity 260ms ease, transform 260ms ease;
  --dl-accent: #a8dcf5;
}
#dw-dialogue.show { opacity: 0.97; transform: translate(-50%, 0); }
#dw-dialogue.staged {
  left: var(--st-x, 50%); top: var(--st-top, 84px); bottom: auto;
  width: min(var(--st-w, 560px), calc(100vw - 24px));
}
#dw-dialogue.bark { border-color: var(--dl-accent); }
#dw-dialogue.bark .dl-more { display: none; }
#dw-dialogue.bark .dl-text { font-style: normal; font-weight: 600; text-align: center; }
#dw-dialogue.bark .dl-who { text-align: center; }
#dw-dialogue .dl-face {
  display: none; position: absolute; left: 9px; top: 9px; width: 62px; height: 62px; border-radius: 8px;
  background-size: 200% 100%; background-position: 0 0; background-color: rgba(120, 160, 190, 0.25);
  box-shadow: 0 0 0 1.5px var(--dl-accent), 0 3px 10px rgba(0, 0, 0, 0.5);
}
#dw-dialogue.faced { padding-left: 86px; min-height: 80px; }
#dw-dialogue.faced .dl-face { display: block; }
#dw-dialogue.faced .dl-face.say { background-position: 100% 0; }
#dw-dialogue.faced.bark .dl-text, #dw-dialogue.faced.bark .dl-who { text-align: left; }
@media (max-height: 480px) {
  #dw-dialogue.faced { padding-left: 62px; min-height: 58px; }
  #dw-dialogue .dl-face { width: 44px; height: 44px; left: 7px; top: 7px; }
  #dw-dialogue { padding: 7px 12px 8px; }
  #dw-dialogue .dl-text { font-size: 13px; margin-top: 4px; }
}
#dw-dialogue::after {
  content: ""; position: absolute; left: 12px; right: 12px; top: 1px; height: 1px;
  background: rgba(230, 245, 255, 0.26); border-radius: 1px;
}
#dw-dialogue .dl-who {
  font: 600 10px/1 var(--f-read);
  letter-spacing: 0.24em; text-transform: uppercase; color: var(--dl-accent);
}
#dw-dialogue .dl-text {
  margin-top: 6px; min-height: 21px;
  font: italic 400 15.5px/1.42 var(--f-read);
}
#dw-dialogue .dl-text span { opacity: 0; transition: opacity 90ms linear; }
#dw-dialogue .dl-text span.on { opacity: 1; }
#dw-dialogue .dl-more {
  position: absolute; right: 12px; top: 8px;
  font: 600 9.5px/1 var(--f-read); letter-spacing: 0.08em;
  color: rgba(205, 228, 244, 0.55);
}
#dw-dialogue .dl-more b {
  display: inline-block; padding: 2px 5px; margin-right: 4px; border-radius: 3px;
  border: 1px solid rgba(160, 205, 235, 0.4); color: rgba(220, 240, 252, 0.85);
}
`;

/** Who has a face to show (assets/ui/people: two frames, mouth shut and open). */
const FACES = { "The Echo": "echo", Sera: "sera", Idris: "idris", Maren: "maren" };
export const faceUrl = (speaker) => (FACES[speaker] ? "./assets/ui/people/" + FACES[speaker] + ".webp?v=1" : "");
/** Characters between two beats of the mouth. */
const MOUTH_CHARS = 4;

let _cssDone = false;
function ensureCss() {
    if (_cssDone || typeof document === "undefined") return;
    _cssDone = true;
    const s = document.createElement("style");
    s.id = "dw-dialogue-css";
    s.textContent = CSS;
    document.head.appendChild(s);
}

export class Dialogue {
    /** @param {any} ctx */
    constructor(ctx) {
        ensureCss();
        this.ctx = ctx;
        this.bus = ctx.bus || coreBus;
        this.input = ctx.input || coreInput;

        const el = document.createElement("div");
        el.id = "dw-dialogue";
        el.innerHTML = '<div class="dl-face"></div><div class="dl-who"></div><div class="dl-text"></div>' +
            '<div class="dl-more"><b>E</b>skip</div>';
        const stage = ctx.stage || null;
        if (stage) el.classList.add("staged");
        document.body.appendChild(el);
        this.el = el;
        this._face = el.querySelector(".dl-face");
        this._mouth = false;
        this._who = el.querySelector(".dl-who");
        this._text = el.querySelector(".dl-text");
        this._key = el.querySelector(".dl-more b");

        /** @type {{speaker:string, lines:string[], id:string}[]} */
        this.queue = [];
        /** The dialogue on screen, or null. */
        this.current = null;
        this.line = 0;
        /** Characters revealed (fractional) and the line's length. */
        this._shown = 0;
        this._len = 0;
        this._revealed = 0;
        /** Reading clock once the line is fully typed (-1 = still typing). */
        this._hold = -1;
        /** @type {any[]} the current line's character spans */
        this._spans = [];
        this._show = false;
        this._lastId = "";
        /** Game clock, for the age of an aside. */
        this._t = 0;
        /** One dialogue just ended: hand the stage back before the next. */
        this._ended = false;
        /** Probe surface. */
        this.stats = { played: 0, lines: 0, skips: 0, dropped: 0, stale: 0, barks: 0 };
        this.stage = stage;
        if (stage) {
            stage.add({
                name: "dialogue", long: true,
                rank: () => { const h = this._head(); return h && h.bark ? 5 : h && h.ride ? 65 : h && h.aside ? 90 : 50; },
                cut: () => !!(this._head() && this._head().bark),
                may: (combat) => !combat || !!(this._head() && this._head().bark),
                wants: () => {
                    if (this._ended) { this._ended = false; return false; }
                    return this._fresh();
                },
                granted: () => {
                    if (!this.current) this._next();
                    else if (this._hold >= 0) this._hold = 0;    // read it again
                },
                broken: () => this._broken(),
                skip: () => this.skip(),
            });
        }

        this._off = this.bus.on("dialogue", (p) => this.say(p));
        // Face to face with the Warden, "it has heard us" is old news.
        this._offBoss = this.bus.on("boss:intro", () => {
            // The one being said ends with its cut and does not come back.
            if (this.current && /^chapter[.].*[.](open|close)$/.test(this.current.id)) this.current.old = true;
            for (let i = this.queue.length - 1; i >= 0; i--) {
                if (/^chapter[.].*[.](open|close)$/.test(this.queue[i].id)) { this.queue.splice(i, 1); this.stats.stale++; }
            }
        });
        // [M10 MISSION] thrown out of a stronghold: what was still to be said about it is not true any more
        this._offLost = this.bus.on("stronghold:lost", (p) => {
            const id = p ? "mission.hold." + p.realm + "." + p.id : "";
            if (id && this.current && this.current.id === id) this.current.old = true;
            for (let i = this.queue.length - 1; i >= 0; i--) if (this.queue[i].id === id) { this.queue.splice(i, 1); this.stats.stale++; }
        });
        this._accent = realmAccent(ctx, ctx.getRealm ? ctx.getRealm() : "cold");
        this.el.style.setProperty("--dl-accent", this._accent);
    }

    /** Is a dialogue on screen or waiting? */
    get active() { return this.current !== null; }

    /** Is the current line still typing? */
    get typing() { return this.current !== null && this._hold < 0; }

    /**
     * Queue a dialogue (the 'dialogue' payload). @param {any} p
     * @returns {boolean} queued
     */
    say(p) {
        if (!p || !Array.isArray(p.lines) || p.lines.length === 0) return false;
        const id = p.id || "";
        const last = this.queue.length ? this.queue[this.queue.length - 1].id
            : (this.current ? this.current.id : "");
        if (id && id === last) return false;
        const d = {
            speaker: p.speaker || (STORY.ui ? STORY.ui.speaker : ""),
            lines: p.lines.slice(0, p.ride ? 8 : 3), id, at: 0, cutOff: false, born: this._t,
            aside: !!(p.aside || p.shrine), bark: !!p.bark, tint: p.tint || "",
            // cinema/talk.js: a speaker and colour a line, how long it may wait, who wants to know
            ride: !!p.ride, who: p.who || null, tints: p.tints || null, keep: p.keep, began: p.began || null, over: p.over || null,
        };
        if (!this.stage) {
            if (this.queue.length >= QUEUE_MAX) { this._tell(this.queue.shift(), false); this.stats.dropped++; }
            this.queue.push(d);
            if (!this.current) this._next();
            return true;
        }
        // Old news: what was to be said about an earlier step once a later one is done, and
        // "there is someone out there" once the rider has met them.
        const step = /^echo[.](\w+)[.](\d+)$/.exec(id), met = /^journey[.]\w+[.]1[.]close$/.test(id);
        if (step || met) for (let i = this.queue.length - 1; i >= 0; i--) {
            const q = this.queue[i], m = step && /^echo[.](\w+)[.](\d+)$/.exec(q.id);
            if (met ? q.id === "journey.call" : m && m[1] === step[1] && +m[2] < +step[2]) { this._tell(this.queue.splice(i, 1)[0], false); this.stats.stale++; }
        }
        // A wait that is over does not open any more: its first words, unsaid,
        // go when its last words come.
        if (id.endsWith(".close")) {
            const open = id.slice(0, -6) + ".open";
            for (let i = this.queue.length - 1; i >= 0; i--) {
                // (what a journey's rider would have said on the way goes too)
                if (this.queue[i].id === open || this.queue[i].id.startsWith(id.slice(0, -5) + "d")) this.queue.splice(i, 1);
            }
        }
        if (this.queue.length >= QUEUE_MAX) {
            // The oldest aside goes first; the story is only dropped last.
            let k = 0;
            for (let i = 0; i < this.queue.length; i++) if (this.queue[i].aside) { k = i; break; }
            this._tell(this.queue.splice(k, 1)[0], false);
            this.stats.dropped++;
        }
        if (d.bark) {
            // Say it now. Whoever was speaking carries on after it.
            const c = this.current;
            if (c && !c.bark) { c.at = this.line; this.queue.unshift(c); }
            this.current = null;
            this._ended = false;
            this.queue.unshift(d);
            this.stats.barks++;
            this._next();
            return true;
        }
        let k = this.queue.length;
        if (!d.aside && !d.ride) for (k = 0; k < this.queue.length && !this.queue[k].aside && !this.queue[k].ride; k++);
        this.queue.splice(k, 0, d);
        return true;
    }

    /** Tell whoever asked for these words that it is over. */
    _tell(d, said) { if (d && d.over) { const f = d.over; d.over = null; f(said); } }

    /** Lines said on the ride (cinema/talk.js) go, wherever they are. */
    dropRide() {
        for (let i = this.queue.length - 1; i >= 0; i--) if (this.queue[i].ride) this._tell(this.queue.splice(i, 1)[0], false);
        if (this.current && this.current.ride) { const c = this.current; this.current = null; this._ended = true; this._tell(c, false); }
    }

    /** What is speaking, or would speak next. */
    _head() { return this.current || (this.queue.length > 0 ? this.queue[0] : null); }

    /** A fight cut in: a line that was read is not said again after it, and
     *  what is left gives way to newer story. */
    _broken() {
        const c = this.current;
        if (!c) return;
        c.cutOff = true;
        if (this._hold < 0.5) return;
        c.at = this.line + 1;
        this.current = null;
        if (c.at < c.lines.length) this.queue.unshift(c); else this._tell(c, true);
    }

    /** Is newer story waiting behind `d`? */
    _newer(d) {
        for (let i = 0; i < this.queue.length; i++) {
            if (this.queue[i] !== d && !this.queue[i].aside && !this.queue[i].bark && !this.queue[i].ride) return true;
        }
        return false;
    }

    /** Drop old news from the front; is anything left to say? */
    _fresh() {
        for (let d = this._head(); d; d = this._head()) {
            const keep = d.keep !== undefined ? d.keep : d.bark ? BARK_KEEP_S : d.aside ? ASIDE_KEEP_S : Infinity;
            // A bark belongs to its moment: half said and cut off, it is gone.
            const begun = d === this.current && this._revealed > 0 && !d.bark;
            const stale = d.cutOff && (d.old || (!d.aside && this._newer(d)));
            if (!stale && (begun || this._t - d.born <= keep)) return true;
            this.stats.stale++;
            if (d === this.current) this.current = null; else this.queue.shift();
            this._tell(d, d.at > 0);
        }
        return false;
    }

    /**
     * The skip press: finish the typing line, else move on.
     * @returns {boolean} true when the press was consumed
     */
    skip() {
        if (!this.current) return false;
        this.stats.skips++;
        if (this._hold < 0) {
            this._reveal(this._len);
            this._shown = this._len;
            this._hold = 0;
        } else {
            this._advance();
        }
        return true;
    }

    /** Drop everything on screen and queued (a realm change does NOT). */
    clear() {
        const all = this.current ? [this.current].concat(this.queue) : this.queue.slice();
        this.queue.length = 0;
        this.current = null;
        for (const d of all) this._tell(d, false);
        this._ended = false;
        this._text.innerHTML = "";
        this._spans = [];
    }

    /** @param {number} dt */
    update(dt) {
        if (dt > 0) this._t += dt;
        const mine = this.stage === null || this.stage.on("dialogue");
        if (dt !== 0 && this.current && mine) {
            if (this._hold < 0) {
                this._shown += TYPE_CPS * dt;
                const n = this._shown >= this._len ? this._len : Math.floor(this._shown);
                if (n !== this._revealed) this._reveal(n);
                if (n >= this._len) this._hold = 0;
            } else {
                this._hold += dt;
                this._speak(false);
                if (this._hold >= readTime(this._len)) this._advance();
            }
        }
        // Visibility LAST, so the frame that ends a dialogue also hides it.
        const show = this.current !== null && mine && hudShown(this.input, this.ctx.overlay);
        if (show !== this._show) {
            this._show = show;
            this.el.classList.toggle("show", show);
        }
    }

    /** @param {string} token */
    setRealm(token) {
        this._accent = realmAccent(this.ctx, token);
        this.el.style.setProperty("--dl-accent", this._accent);
    }

    dispose() {
        if (this._off) this._off();
        if (this._offBoss) this._offBoss();
        if (this._offLost) this._offLost();
        if (this.el.parentNode) this.el.parentNode.removeChild(this.el);
    }

    // ------------------------------------------------------------ internals

    _next() {
        const d = this.queue.shift() || null;
        this.current = d;
        if (!d) { this._text.innerHTML = ""; this._spans = []; return; }
        this._lastId = d.id;
        this.stats.played++;
        if (d.began) { const f = d.began; d.began = null; f(); }
        this._who.textContent = d.speaker;
        if (this.stage) {
            this._key.textContent = keyName("skip");
            this.el.classList.toggle("bark", d.bark);
            this.el.style.setProperty("--dl-accent", d.tint || this._accent);
        }
        this.line = d.at || 0;
        this._startLine();
    }

    _startLine() {
        const s = this.current.lines[this.line] || "";
        this.stats.lines++;
        const c = this.current, who = (c.who && c.who[this.line]) || c.speaker;
        if (c.who) {
            this._who.textContent = who;
            if (this.stage && c.tints) this.el.style.setProperty("--dl-accent", c.tints[this.line] || this._accent);
        }
        const face = faceUrl(who);
        this.el.classList.toggle("faced", !!face);
        if (face) this._face.style.backgroundImage = 'url("' + face + '")';
        this._speak(false);
        this.bus.emit("dialogue:line", { speaker: who, bark: !!this.current.bark, n: s.length });
        // One span per character, laid out once (event-rate allocation).
        this._text.innerHTML = "";
        const spans = new Array(s.length);
        for (let i = 0; i < s.length; i++) {
            const sp = document.createElement("span");
            sp.textContent = s[i];
            this._text.appendChild(sp);
            spans[i] = sp;
        }
        this._spans = spans;
        this._len = s.length;
        this._shown = 0;
        this._revealed = 0;
        this._hold = -1;
    }

    /** Reveal spans up to `n`. @param {number} n */
    _reveal(n) {
        const sp = this._spans;
        for (let i = this._revealed; i < n && i < sp.length; i++) sp[i].classList.add("on");
        this._revealed = n;
        // Shut on a space, else a beat every few letters.
        this._speak(n < this._len && this.current !== null && this.current.lines[this.line][n - 1] !== " " && (Math.floor(n / MOUTH_CHARS) & 1) === 0);
    }

    /** @param {boolean} open the mouth in the small picture; an edge, never a write per frame */
    _speak(open) {
        if (open === this._mouth) return;
        this._mouth = open;
        this._face.classList.toggle("say", open);
    }

    _advance() {
        if (!this.current) return;
        this.line++;
        // The last line of a step leads into the next one. When that is over
        // too (its own words are waiting), the lead-in is old news.
        const n = this.current.lines.length;
        if (this.stage && this.line === n - 1 && !this.current.bark && this._newer(this.current)) this.line++;
        if (this.line < n) this._startLine();
        else if (this.stage) {
            // One at a time: give the stage back, the next asks again. The
            // last words stay in the box while it fades.
            const c = this.current;
            this.current = null;
            this._ended = true;
            this._tell(c, true);
        } else { this._tell(this.current, true); this._next(); }
    }
}
