/**
 * TOASTS — every beat pays something, and the player sees it paid
 * (_spec/QUEST_DESIGN.md §7 "TOASTS", §4):
 *
 *   QUEST BANNER   "Quest Complete — <title>" top-centre for 3 s, the rewards
 *                  listed under it ('quest:complete'). At top 142 px: below
 *                  the Wake Trial timer (lane W, top 58 px, ~75 px tall) so a
 *                  completion during a run never covers the clock.
 *   TOAST STACK    right column under the quest tracker, newest on top, at
 *                  most four: Shrine Awakened ('shrine:activated' first),
 *                  Relic Found (name + effect), Lore Shard Found, Chronicle
 *                  Unlocked (the realm's 12th shard), <Medal> Medal ('trial:
 *                  finished'), Bounty Claimed ('bounty:killed'), +N Wake Glass
 *                  ('glass:changed' delta > 0, coalesced over 2.5 s so an elite
 *                  trickle is one rolling toast), Wake Trail, Boon Reroll, Boon
 *                  Chosen ('boon:chosen', not a respec).
 *   HINT STRIP     the onboarding prompts ('hint' / 'hint:clear' from the quest
 *                  engine: "Hold RMB to surf", "LMB — Bolt", "1 — Frost Arc",
 *                  "J — Journal, M — Map, E — Interact"), stacked above the
 *                  crosshair; ttl hints expire on their own clock here too.
 *
 * The Driftmark pick toast (§4.4, one click) is lane R's `DriftmarkToast`
 * (ui/boonPick.js) — not duplicated here.
 *
 * Words come from storyText.js (STORY.ui.toasts templates). DOM nodes are
 * created per EVENT (a toast is born) and removed at expiry; lifetimes run on
 * GAME time, so a toast shown just before the boon pick is still there after
 * it. `update()` allocates nothing.
 *
 * WITH A STAGE (ui/storyStage.js, the game) the banner and the toasts take
 * turns with everything else and their clocks run only while they are seen:
 * a banner waits for the end of a fight, toasts that land together show
 * together, Wake Glass picked up in a fight is one toast after it, a shrine
 * that completed the quest step is named on the banner instead of twice, and a
 * lore shard, a level and an Art have cards of their own (ui/storyCards.js).
 *
 * MODULE SHAPE: constructor(ctx), update(dt), setRealm(token). ctx: bus,
 * input, overlay, caches (Chronicle check), relics (relic name resolve),
 * realms, getRealm.
 */

import { input as coreInput } from "../core/input.js";
import { bus as coreBus } from "../quests/events.js";
import { STORY } from "../quests/storyText.js";
import { hudShown, realmAccent, realmLabel, fill } from "./questTracker.js";

/** QUEST §7: the banner holds 3 s. */
export const BANNER_S = 3.0;
/** A stack toast's life, s of game time, and the fade at its end. */
export const TOAST_S = 4.5;
const FADE_S = 0.35;
/** On the stage: a toast's life, and how long after the first of a group
 *  others may still join it. */
export const STAGE_TOAST_S = 3.2;
const JOIN_S = 0.9;
/** A reward unseen for this long goes to the quick line; its banner is old news after STALE_S. */
export const LATE_S = 0.5;
export const STALE_S = 9.5;
const FLASH_S = 3.2, FLASH_MAX = 3;
/** Wake Glass gains this close together share one toast. */
export const GLASS_MERGE_S = 2.5;
const STACK_MAX = 4;

const MEDAL_CLASS = ["", "m1", "m2", "m3"];

const CSS = `
#dw-banner {
  position: fixed; left: 50%; top: 142px;
  transform: translate(-50%, -8px);
  min-width: 300px; max-width: calc(100vw - 32px); box-sizing: border-box;
  z-index: 57; pointer-events: none; text-align: center;
  padding: 10px 26px 12px; border-radius: 10px;
  background: linear-gradient(180deg, rgba(16, 26, 36, 0.80), rgba(8, 13, 19, 0.86));
  border: 1px solid var(--tb-accent, rgba(160, 205, 235, 0.5));
  box-shadow: 0 0 22px rgba(150, 215, 255, 0.22), 0 6px 22px rgba(0, 0, 0, 0.45);
  font-family: var(--f-read); color: rgba(240, 248, 253, 0.96);
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.95);
  opacity: 0; transition: opacity 240ms ease, transform 240ms ease;
  --tb-accent: #a8dcf5;
}
#dw-banner.staged { left: var(--st-x, 50%); top: var(--st-top, 84px); max-width: min(var(--st-w, 560px), calc(100vw - 24px)); }
#dw-toasts.staged { top: var(--st-side, 196px); }
@media (max-width: 1100px) { #dw-toasts.staged { width: 252px; } }
@media (max-height: 480px) { #dw-banner.staged { padding: 7px 16px 8px; } #dw-banner.staged .tb-title { font-size: 15px; margin-top: 4px; } }
#dw-banner.show { opacity: 1; transform: translate(-50%, 0); }
#dw-banner .tb-kick {
  font: 600 10px/1 var(--f-read); letter-spacing: 0.26em;
  text-transform: uppercase; color: var(--tb-accent);
}
#dw-banner .tb-title { font: 600 19px/1.25 var(--f-read); margin-top: 6px; }
#dw-banner .tb-rew {
  margin-top: 6px; font: 600 12px/1.2 var(--f-read);
  color: rgba(214, 236, 248, 0.85); letter-spacing: 0.04em;
}
#dw-banner .tb-rew:empty { display: none; }
#dw-toasts {
  position: fixed; right: 18px; top: 196px; width: 292px;
  z-index: 56; pointer-events: none;
  display: flex; flex-direction: column-reverse; gap: 7px;
  opacity: 0; transition: opacity 180ms ease;
}
#dw-toasts.show { opacity: 1; }
.dw-toast {
  position: relative; box-sizing: border-box;
  padding: 8px 12px 9px 14px; border-radius: 9px;
  background: linear-gradient(180deg, rgba(14, 22, 30, 0.78), rgba(8, 13, 19, 0.86));
  border: 1px solid rgba(160, 205, 235, 0.26);
  box-shadow: 0 1px 8px rgba(0, 0, 0, 0.45);
  font-family: var(--f-read); color: rgba(240, 248, 253, 0.95);
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.95);
  animation: dw-toast-in 220ms ease-out;
  transition: opacity 300ms ease;
}
.dw-toast.out { opacity: 0; }
@keyframes dw-toast-in { from { opacity: 0; transform: translateX(14px); } to { opacity: 1; transform: none; } }
.dw-toast::before {
  content: ""; position: absolute; left: 0; top: 7px; bottom: 7px; width: 3px; border-radius: 2px;
  background: var(--tt-accent, #a8dcf5);
}
.dw-toast .tt-kick {
  font: 600 9.5px/1 var(--f-read); letter-spacing: 0.2em;
  text-transform: uppercase; color: var(--tt-accent, #a8dcf5);
}
.dw-toast .tt-main { font: 600 13.5px/1.3 var(--f-read); margin-top: 4px; }
.dw-toast .tt-sub { font: 500 11.5px/1.35 var(--f-read); color: rgba(205, 228, 244, 0.78); margin-top: 2px; }
.dw-toast .tt-sub:empty { display: none; }
.dw-toast.relic, .dw-toast.m3 { --tt-accent: #ffd98a; border-color: rgba(255, 214, 140, 0.45); }
.dw-toast.m2 { --tt-accent: #d9e6f0; }
.dw-toast.m1 { --tt-accent: #e3a877; }
.dw-toast.bounty { --tt-accent: #ff9a6e; }
.dw-toast.deed { --tt-accent: #9fe3b0; }
/* [M9 PEOPLE] A reward that would have to wait for the stage is said at once, in
   one line under the health bars, where it covers neither the rider nor a foe. */
#dw-flash {
  position: fixed; left: calc(14px + env(safe-area-inset-left)); top: var(--st-hud, 92px);
  z-index: 56; pointer-events: none; display: flex; flex-direction: column; gap: 5px; align-items: flex-start;
  scale: var(--dw-ui, 1); transform-origin: 0 0;
}
#dw-flash > div {
  max-width: min(300px, 40vw); padding: 5px 11px 6px 12px; border-radius: 7px;
  background: linear-gradient(90deg, rgba(10, 18, 26, 0.86), rgba(10, 18, 26, 0.58));
  border-left: 3px solid var(--tb-accent, #a8dcf5);
  font: 600 13px/1.25 var(--f-read); color: #f2f8fc; text-shadow: 0 1px 2px rgba(0, 0, 0, 0.95);
  animation: dw-toast-in 160ms ease-out; transition: opacity 260ms ease;
}
#dw-flash > div i { font-style: normal; color: var(--tb-accent, #a8dcf5); margin-right: 7px; }
#dw-flash > div.out { opacity: 0; }
body.dw-contrast #dw-flash > div { background: #000; }
/* a phone keeps its Menu, Map and Journal buttons there */
body.dw-touch #dw-flash { top: calc(var(--st-hud, 92px) + 42px); }
@media (max-height: 480px) { #dw-flash > div { font-size: 11.5px; padding: 3px 8px 4px 9px; } }
#dw-hints {
  position: fixed; left: 50%; top: calc(50% - 116px);
  transform: translateX(-50%);
  z-index: 56; pointer-events: none;
  display: flex; flex-direction: column; align-items: center; gap: 6px;
  opacity: 0; transition: opacity 200ms ease;
}
#dw-hints.show { opacity: 1; }
.dw-hint {
  padding: 6px 14px 7px; border-radius: 16px; white-space: nowrap;
  background: linear-gradient(180deg, rgba(14, 22, 30, 0.62), rgba(8, 13, 19, 0.74));
  border: 1px solid rgba(174, 232, 255, 0.42);
  box-shadow: 0 0 14px rgba(150, 215, 255, 0.16), 0 1px 6px rgba(0, 0, 0, 0.45);
  font: 600 13px/1.2 var(--f-read); letter-spacing: 0.05em;
  color: rgba(235, 248, 255, 0.96); text-shadow: 0 1px 2px rgba(0, 0, 0, 0.95);
  animation: dw-hint-in 300ms ease-out;
}
@keyframes dw-hint-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
`;

let _cssDone = false;
function ensureCss() {
    if (_cssDone || typeof document === "undefined") return;
    _cssDone = true;
    const s = document.createElement("style");
    s.id = "dw-toasts-css";
    s.textContent = CSS;
    document.head.appendChild(s);
}

/** STORY.ui.toasts[key] filled, with a fallback. */
function tpl(key, fb, v) {
    const T = STORY.ui && STORY.ui.toasts ? STORY.ui.toasts : null;
    return fill(T && T[key] ? T[key] : fb, v || {});
}

/** Format seconds as 29.8 s / 1:04.2. @param {number} s */
export function fmtTime(s) {
    if (!(s >= 0)) return "";
    if (s < 60) return s.toFixed(1) + " s";
    const m = Math.floor(s / 60);
    const r = s - m * 60;
    return m + ":" + (r < 10 ? "0" : "") + r.toFixed(1);
}

export class Toasts {
    /** @param {any} ctx */
    constructor(ctx) {
        ensureCss();
        this.ctx = ctx;
        this.bus = ctx.bus || coreBus;
        this.input = ctx.input || coreInput;

        // Banner.
        const b = document.createElement("div");
        b.id = "dw-banner";
        b.innerHTML = '<div class="tb-kick"></div><div class="tb-title"></div><div class="tb-rew"></div>';
        document.body.appendChild(b);
        this.banner = b;
        this._bKick = b.querySelector(".tb-kick");
        this._bTitle = b.querySelector(".tb-title");
        this._bRew = b.querySelector(".tb-rew");
        /** Pending banners: {kick, title, rew}. */
        this._bq = [];
        this._bT = 0;            // remaining on the banner on screen (0 = none)
        this._bNow = null;       // and which one it is

        // Stack.
        const st = document.createElement("div");
        st.id = "dw-toasts";
        document.body.appendChild(st);
        this.stack = st;
        /** Live toasts, oldest first: {el, t, kind, glass}. */
        this.live = [];

        // The quick line.
        const f = document.createElement("div");
        f.id = "dw-flash";
        document.body.appendChild(f);
        this.flashEl = f;
        /** Quick lines on screen, oldest first: {el, t}. */
        this.flashes = [];

        // Hints.
        const h = document.createElement("div");
        h.id = "dw-hints";
        document.body.appendChild(h);
        this.hintsEl = h;
        /** Live hints: {id, el, ttl (-1 = until 'hint:clear')}. */
        this.hints = [];

        this._show = false;
        const stage = this.stage = ctx.stage || null;
        /** Toasts born while something else holds the stage. */
        this._wait = [];
        this._bShow = false;
        this._hShow = false;
        this._now = 0;
        if (stage) {
            b.classList.add("staged");
            st.classList.add("staged");
            stage.add({ name: "banner", rank: 10, long: true,
                wants: () => this._bT > 0 || this._bq.length > 0,
                // Read already when the fight broke in: not shown twice.
                // Broken off sooner: back in the queue, where it grows old like the rest.
                broken: () => {
                    if (this._bT > BANNER_S - 1.3 && this._bNow) this._bq.unshift(this._bNow);
                    this._bT = 0; this._bNow = null;
                },
                skip: () => { if (this._bT > 0.25) this._bT = 0.25; return true; } });
            stage.add({ name: "toasts", rank: 30, long: false,
                // Holding it, only what is on screen counts. One that came too late
                // to join gives the stage back and asks again: it used to hold it
                // unseen for ever, and no story line or journey's question came.
                wants: () => this.live.length > 0 || (!stage.on("toasts") && this._ready()),
                granted: () => this._admit() });
        }
        /** Probe surface: counts per kind, the last texts. */
        this.stats = { flashes: 0, banners: 0, toasts: 0, hints: 0, byKind: {}, lastBanner: "", lastToast: "" };

        const B = this.bus;
        this._offs = [
            B.on("quest:complete", (p) => this._onQuest(p)),
            B.on("shrine:activated", (p) => {
                if (!p || !p.first) return;
                const r = STORY.shrines && STORY.shrines[p.realm] ? STORY.shrines[p.realm][p.id] : null;
                this.push("shrine", tpl("shrineAwakened", "Shrine Awakened"), r ? r.name : p.id, "");
            }),
            B.on("reward", (p) => this._onReward(p)),
            B.on("glass:changed", (p) => { if (p && p.delta > 0) this._glass(p.delta); }),
            B.on("trial:finished", (p) => this._onTrial(p)),
            B.on("bounty:killed", (p) => {
                if (!p) return;
                this.push("bounty", tpl("bountyClaimed", "Bounty Claimed — {name}", { name: p.name || p.id }), "", "");
            }),
            B.on("art:chosen", (p) => {
                if (!p || p.swap || !p.art || ctx.storyCards) return;
                this.push("boon", tpl("artChosen", "Art Learned — {name}", { name: p.art.name }),
                    p.art.effect || "", "");
            }),
            B.on("deed:done", (p) => {
                if (!p) return;
                this.push("deed", tpl("deedDone", "Done — {have} of {need}", { have: p.have, need: p.need }),
                    p.name || "", p.xp > 0 ? "+" + p.xp + " XP" : "");
            }),
            B.on("undertow:tier", (p) => {
                if (p && p.first) this.push("boon", STORY.undertow.bounties, "", "");
            }),
            B.on("undertow:won", (p) => {
                if (!p) return;
                const U = STORY.undertow;
                this.push("boon", fill(U.won, { name: U.wardens[p.key] || "" }),
                    fill(U.time, { time: fmtTime(p.seconds), tier: p.tier }) +
                    (p.newBest ? " · best yet" : "") +
                    (p.opened ? " · " + fill(U.opened, { tier: p.opened }) : ""), "");
            }),
            B.on("boon:chosen", (p) => {
                if (!p || p.respec || !p.boon) return;
                this.push("boon", tpl("boonChosen", "Boon Chosen — {name}", { name: p.boon.name || p.boon.id }),
                    p.boon.effect || "", "");
            }),
            B.on("hint", (p) => this._onHint(p)),
            B.on("hint:clear", (p) => { if (p) this._dropHint(p.id); }),
        ];
        this.setRealm(ctx.getRealm ? ctx.getRealm() : "cold");
    }

    // ================================================================ API

    /**
     * Push a stack toast. Event-rate (allocates its node).
     * @param {string} kind css + stats key @param {string} kick
     * @param {string} main @param {string} sub @returns {any} the node
     */
    push(kind, kick, main, sub) {
        const el = document.createElement("div");
        el.className = "dw-toast " + kind;
        const k = document.createElement("div"); k.className = "tt-kick"; k.textContent = kick;
        const m = document.createElement("div"); m.className = "tt-main"; m.textContent = main || "";
        const s = document.createElement("div"); s.className = "tt-sub"; s.textContent = sub || "";
        el.appendChild(k);
        if (main) el.appendChild(m);
        el.appendChild(s);
        const t = { el, t: this.stage ? STAGE_TOAST_S : TOAST_S, kind, glass: 0, main: m, kick: k, text: main || "", at: this._now };
        if (this.stage) {
            this._wait.push(t);
            if (this._wait.length > 8) this._wait.shift();
        } else {
            // Newest on top: the stack is a column-REVERSE flexbox.
            this.stack.appendChild(el);
            this.live.push(t);
            while (this.live.length > STACK_MAX) this._remove(0);
        }
        this.stats.toasts++;
        this.stats.byKind[kind] = (this.stats.byKind[kind] || 0) + 1;
        this.stats.lastToast = kick + (main ? " | " + main : "") + (sub ? " | " + sub : "");
        return t;
    }

    /**
     * One line, now, whatever holds the stage. Event-rate.
     * @param {string} kick @param {string} text
     */
    flash(kick, text) {
        const el = document.createElement("div"), k = document.createElement("i");
        k.textContent = kick;
        el.appendChild(k);
        el.appendChild(document.createTextNode(text || ""));
        this.flashEl.appendChild(el);
        this.flashes.push({ el, t: FLASH_S });
        this.stats.flashes++;
        if (this.flashes.length > FLASH_MAX) this.flashes.shift().el.remove();
    }

    /** What has waited longer than a moment is said on the quick line. */
    _late(dt) {
        for (let i = 0; i < this._bq.length; i++) {
            const b = this._bq[i];
            b.age += dt;
            if (!b.told && b.age > LATE_S) { b.told = true; this.flash("Done", b.title + (b.rew ? "  " + b.rew : "")); }
            if (b.told && b.age > STALE_S) { this._bq.splice(i, 1); i--; }     // said; old news by now
        }
        // Between two parts the stage is only changing over: a toast is next, not late.
        const st = this.stage, h = st.holder;
        const kept = st.combat || (h !== null && h.name !== "toasts");
        for (let i = 0; kept && i < this._wait.length; i++) {
            const w = this._wait[i];
            if (w.kind === "glass" || this._now - w.at < LATE_S * 2) continue;
            this._wait.splice(i, 1); i--;
            this.flash(w.kick.textContent, w.text);
        }
        for (let i = this.flashes.length - 1; i >= 0; i--) {
            const q = this.flashes[i], was = q.t;
            q.t -= dt;
            if (was > FADE_S && q.t <= FADE_S) q.el.classList.add("out");
            if (q.t <= 0) { q.el.remove(); this.flashes.splice(i, 1); }
        }
    }

    /** Anything waiting that is worth the stage now? Wake Glass alone waits
     *  until the fight is over. */
    _ready() {
        for (let i = 0; i < this._wait.length; i++) {
            if (this._wait[i].kind !== "glass" || !this.stage.combat) return true;
        }
        return false;
    }

    /** Put waiting toasts on screen, up to the stack's size. */
    _admit() {
        while (this._wait.length > 0 && this.live.length < STACK_MAX) {
            const t = this._wait.shift();
            this.stack.appendChild(t.el);
            this.live.push(t);
        }
    }

    /** update() with a stage: same clocks, only while each part is on. */
    _staged(dt) {
        const st = this.stage;
        const bOn = st.on("banner"), tOn = st.on("toasts");
        if (tOn !== this._show) { this._show = tOn; this.stack.classList.toggle("show", tOn); }
        if (dt > 0) {
            this._now += dt;
            if (st.open) this._late(dt);
            if (bOn) {
                if (this._bT > 0) { this._bT -= dt; if (this._bT < 0) this._bT = 0; }
                if (this._bT === 0 && this._bq.length > 0) { this._bShow = false; this._showBanner(this._bq.shift()); }
            }
            if (tOn) {
                if (this._wait.length > 0 && st.held < JOIN_S) this._admit();
                for (let i = this.live.length - 1; i >= 0; i--) {
                    const t = this.live[i];
                    const before = t.t;
                    t.t -= dt;
                    if (before > FADE_S && t.t <= FADE_S) t.el.classList.add("out");
                    if (t.t <= 0) this._remove(i);
                }
            }
        }
        const b = bOn && this._bT > 0;
        if (b !== this._bShow) { this._bShow = b; this.banner.classList.toggle("show", b); }
    }

    /** @param {number} dt */
    update(dt) {
        if (this.stage) { this._staged(dt); this._tickHints(dt); return; }
        const show = hudShown(this.input, this.ctx.overlay);
        if (show !== this._show) {
            this._show = show;
            this.stack.classList.toggle("show", show);
            this.hintsEl.classList.toggle("show", show);
            if (!show) this.banner.classList.remove("show");
            else if (this._bT > 0) this.banner.classList.add("show");
        }
        if (dt === 0) return;

        // Banner clock.
        if (this._bT > 0) {
            this._bT -= dt;
            if (this._bT <= 0) {
                this._bT = 0;
                this.banner.classList.remove("show");
            }
        } else if (this._bq.length > 0) {
            this._showBanner(this._bq.shift());
        }

        // Stack clocks (oldest first; removal walks backwards).
        for (let i = this.live.length - 1; i >= 0; i--) {
            const t = this.live[i];
            const before = t.t;
            t.t -= dt;
            if (before > FADE_S && t.t <= FADE_S) t.el.classList.add("out");
            if (t.t <= 0) this._remove(i);
        }

        this._tickHints(dt);
    }

    /** Hints the lessons (quests/teachSystem.js) do not cover. */
    _tickHints(dt) {
        if (this.stage) {
            const h = this.stage.open && this.hints.length > 0;
            if (h !== this._hShow) { this._hShow = h; this.hintsEl.classList.toggle("show", h); }
        }
        if (dt === 0) return;
        // Timed hints (indexed walk: no iterator per frame).
        for (let i = this.hints.length - 1; i >= 0; i--) {
            const h = this.hints[i];
            if (h.ttl < 0) continue;
            h.ttl -= dt;
            if (h.ttl <= 0) this._dropHint(h.id);
        }
    }

    /** @param {string} token */
    setRealm(token) {
        this.banner.style.setProperty("--tb-accent", realmAccent(this.ctx, token));
        this.flashEl.style.setProperty("--tb-accent", realmAccent(this.ctx, token));
        this.stack.style.setProperty("--tt-accent", realmAccent(this.ctx, token));
    }

    dispose() {
        for (let i = 0; i < this._offs.length; i++) this._offs[i]();
        for (const el of [this.banner, this.stack, this.hintsEl, this.flashEl]) {
            if (el.parentNode) el.parentNode.removeChild(el);
        }
    }

    // ============================================================= events

    /** @param {any} p 'quest:complete' */
    _onQuest(p) {
        if (!p) return;
        // [M10 FACE] the great cards say what was done; here only what it gave.
        const V = this.ctx && this.ctx.mission && this.ctx.mission.view;
        const parts = [];
        if (p.xp > 0) parts.push("+" + p.xp + " XP");
        const rw = Array.isArray(p.rewards) ? p.rewards : [];
        for (let i = 0; i < rw.length; i++) {
            const r = rw[i];
            if (!r || r.kind === "xp") continue;
            parts.push((r.amount > 1 ? "+" + r.amount + " " : "") + (r.name || r.kind));
        }
        const b = {
            age: 0, told: false,
            // The template's head ("Quest Complete — {title}" -> "Quest
            // Complete"): the banner sets the title on its own line.
            kick: tpl("questComplete", "Quest Complete — {title}", { title: "" }).replace(/\s*—\s*$/, ""),
            title: p.title || "",
            rew: parts.join("  ·  "),
            full: tpl("questComplete", "Quest Complete — {title}", { title: p.title || "" }),
        };
        if (V) { if (parts.length) this.push("deed", parts.join(", "), "", ""); return; }
        this.stats.banners++;
        this.stats.lastBanner = b.full + (b.rew ? " | " + b.rew : "");
        if (this.stage) {
            // The shrine that finished the step is said once, on the banner.
            const w = this._wait.length ? this._wait[this._wait.length - 1] : null;
            if (w && w.kind === "shrine" && w.at === this._now) {
                this._wait.pop();
                b.rew = w.text + " awakened" + (b.rew ? "  ·  " + b.rew : "");
            }
            this._bq.push(b);
        } else if (this._bT > 0 || this._bq.length > 0) this._bq.push(b);
        else this._showBanner(b);
    }

    _showBanner(b) {
        this._bNow = b;
        this._bKick.textContent = b.kick;
        this._bTitle.textContent = b.title;
        this._bRew.textContent = b.rew;
        // Queued completions share the beat: 3 s alone, 2.2 s when stacked.
        this._bT = this._bq.length > 0 ? 2.2 : BANNER_S;
        if (this._show && !this.stage) {
            this.banner.classList.remove("show");
            void this.banner.offsetWidth;
            this.banner.classList.add("show");
        }
    }

    /** @param {any} p 'reward' */
    _onReward(p) {
        if (!p || !p.kind) return;
        switch (p.kind) {
            case "relic": {
                let id = p.id || null;
                const R = this.ctx.relics;
                if (!id && R && typeof R.relicFor === "function") {
                    const r = R.relicFor(p.realm, p.source, p.index);
                    id = r && r.id ? r.id : (typeof r === "string" ? r : null);
                }
                const info = id && STORY.relics ? STORY.relics[id] : null;
                this.push("relic", tpl("relicFound", "Relic Found"),
                    info ? info.name : (p.name || "A relic"), info ? info.effect : (p.desc || ""));
                break;
            }
            case "lore": {
                if (!this.ctx.storyCards) this.push("lore", tpl("loreFound", "Lore Shard Found"), p.name || "", "");
                const C = this.ctx.caches;
                if (C && typeof C.loreCollected === "function") {
                    const realm = C.realm || (this.ctx.getRealm ? this.ctx.getRealm() : "cold");
                    const total = STORY.lore && STORY.lore[realm] ? STORY.lore[realm].length : 12;
                    if (C.loreCollected(realm).length >= total) {
                        const ch = STORY.chronicle ? STORY.chronicle[realm] : null;
                        this.push("lore", tpl("chronicle", "Chronicle Unlocked"),
                            ch ? ch.title : realmLabel(this.ctx, realm), "Read it in the journal (J)");
                    }
                }
                break;
            }
            case "trail": {
                const tr = p.id && STORY.trails ? STORY.trails[p.id] : null;
                this.push("trail", "Wake Trail", tr ? tr.name : (p.name || "A new wake colour"),
                    "Wear it at any shrine's Shop");
                break;
            }
            case "reroll":
                this.push("reroll", "Boon Reroll", "+" + (p.amount || 1) + " token", "Change a boon away from a shrine");
                break;
            default:
                break;   // glass: 'glass:changed' is the single source; xp: the XP bar
        }
    }

    /** Coalesce Wake Glass gains. @param {number} n */
    _glass(n) {
        if (this.stage) {
            for (let i = 0; i < this._wait.length; i++) {
                const w = this._wait[i];
                if (w.kind !== "glass") continue;
                w.glass += n;
                w.kick.textContent = this.stats.lastToast = tpl("wakeGlass", "+{amount} Wake Glass", { amount: w.glass });
                return;
            }
        }
        const top = this.live.length ? this.live[this.live.length - 1] : null;
        const life = this.stage ? STAGE_TOAST_S : TOAST_S;
        if (top && top.kind === "glass" && life - top.t < GLASS_MERGE_S) {
            top.glass += n;
            top.t = life;
            top.el.classList.remove("out");
            top.kick.textContent = tpl("wakeGlass", "+{amount} Wake Glass", { amount: top.glass });
            this.stats.lastToast = top.kick.textContent;
            return;
        }
        const t = this.push("glass", tpl("wakeGlass", "+{amount} Wake Glass", { amount: n }), "", "");
        t.glass = n;
    }

    /** @param {any} p 'trial:finished' */
    _onTrial(p) {
        if (!p || !(p.medal > 0)) return;
        const medals = STORY.ui && STORY.ui.medals ? STORY.ui.medals : ["Bronze", "Silver", "Gold"];
        const sub = fmtTime(p.time) + (p.newBest ? "  ·  new best" : "  ·  best " + fmtTime(p.best));
        this.push("trial " + MEDAL_CLASS[Math.min(3, p.medal)],
            tpl("trialMedal", "{medal} Medal — {name}", { medal: medals[p.medal - 1], name: p.name || p.id }),
            "", sub);
    }

    /** @param {any} p 'hint' */
    _onHint(p) {
        if (!p || !p.id || this._hintIndex(p.id) >= 0) return;
        if (this.ctx.teach && this.ctx.teach.covers(p.id)) return;
        const el = document.createElement("div");
        el.className = "dw-hint";
        el.textContent = p.text || "";
        this.hintsEl.appendChild(el);
        this.hints.push({ id: p.id, el, ttl: p.ttl > 0 ? p.ttl : -1 });
        this.stats.hints++;
    }

    /** @param {string} id */
    _dropHint(id) {
        const i = this._hintIndex(id);
        if (i < 0) return;
        const h = this.hints[i];
        if (h.el.parentNode) h.el.parentNode.removeChild(h.el);
        this.hints.splice(i, 1);
    }

    /** @param {string} id @returns {number} */
    _hintIndex(id) {
        for (let i = 0; i < this.hints.length; i++) if (this.hints[i].id === id) return i;
        return -1;
    }

    /** @param {number} i */
    _remove(i) {
        const t = this.live[i];
        if (t.el.parentNode) t.el.parentNode.removeChild(t.el);
        this.live.splice(i, 1);
    }
}
