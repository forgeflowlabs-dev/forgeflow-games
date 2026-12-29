/**
 * THE GREAT CARDS [M10 FACE]: a chapter opens, a stronghold is taken on, a
 * captain comes, an anchor is free. One at a time, by the stage's rules
 * (ui/storyStage.js); short ones may speak over a fight, chapters may not.
 */
import { uiSound } from "./uiSound.js";

const LIFE = { chapter: 4.6, start: 2.8, captain: 2.6, done: 4.2 };

export class MissionCards {
    constructor(ctx) {
        this.ctx = ctx;
        const el = this.el = document.createElement("div");
        el.id = "fx-card"; el.setAttribute("role", "status"); el.setAttribute("aria-live", "polite");
        el.innerHTML = '<div class="fc-k"></div><div class="fc-t"></div><div class="fc-w"></div><div class="fc-l"></div><div class="fc-r"></div>';
        document.body.appendChild(el);
        const q = (s) => el.querySelector(s);
        this._k = q(".fc-k"); this._t = q(".fc-t"); this._l = q(".fc-l"); this._r = q(".fc-r");
        /** @type {{kind:string,k:string,t:string,l:string,r:string}[]} */
        this.queue = []; this.now = null; this.left = 0; this.stats = { shown: 0, last: "" };
        const B = ctx.bus, add = (kind, k, t, l, r) => {
            // A newer word on the same matter replaces one nobody has read yet.
            this.queue = this.queue.filter((c) => c.kind !== kind);
            this.queue.push({ kind, k, t, l: l || "", r: r || "" });
        };
        this._offs = [
            B.on("mission:chapter", (p) => add("chapter", "Chapter " + p.chapter, p.title, p.line)),
            B.on("stronghold:start", (p) => add("start", p.again ? "Once more" : "Stronghold", p.name || p.title || "", p.line || (ctx.mission ? ctx.mission.view.what : ""))),
            B.on("garrison:captain", (p) => add("captain", "The captain comes", p.name, "")),
            B.on("mission:done", (p) => add("done", p.kind === "anchor" ? "Anchor taken back" : p.kind === "warden" ? "Warden beaten" : "Done", p.title, p.line, p.reward)),
            B.on("run:loaded", () => { this.queue.length = 0; this._end(); }),
            // "Chapter 1, The Cold" is no news to somebody who has just stepped into the Sand
            B.on("realm:entered", () => { this.queue = this.queue.filter((c) => c.kind === "done"); if (this.now && this.now.kind !== "done") this._end(); }),
        ];
        this.part = ctx.stage ? ctx.stage.add({
            name: "mission", rank: 4, long: false,
            wants: () => this.left > 0 || this.queue.length > 0,
            may: (combat) => { const c = this.now || this.queue[0]; return !combat || !c || c.kind !== "chapter"; },
            cut: () => this.queue.length > 0 && this.queue[0].kind !== "chapter",
            broken: () => this._end(),
            skip: () => { if (this.left > 0.4) this.left = 0.4; return true; },
        }) : null;
    }

    _end() { this.left = 0; this.now = null; this.el.classList.remove("in", "up"); document.body.classList.remove("fx-card"); }

    update(dt) {
        if (!(dt > 0) || !this.ctx.stage || !this.ctx.stage.on("mission")) return;
        if (!this.now) {
            const c = this.queue.shift();
            if (!c) return;
            this.now = c; this.left = LIFE[c.kind]; this.stats.shown++; this.stats.last = c.t;
            this._k.textContent = c.k; this._t.textContent = c.t; this._l.textContent = c.l; this._r.textContent = c.r;
            this.el.classList.toggle("small", c.kind === "start" || c.kind === "captain");
            this.el.classList.add("up"); document.body.classList.toggle("fx-card", c.kind !== "start"); void this.el.offsetWidth; this.el.classList.add("in");
            uiSound(c.kind === "done" ? "done" : "card");
            return;
        }
        this.left -= dt;
        if (this.left <= 0.42) this.el.classList.remove("in");
        if (this.left <= 0) this._end();
    }
}
