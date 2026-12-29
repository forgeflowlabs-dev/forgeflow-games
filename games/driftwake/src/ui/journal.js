/**
 * THE JOURNAL (J) — _spec/QUEST_DESIGN.md §7: tabs Main / Journeys / Side /
 * Lore / Stats.
 *
 *   Main   every realm's chain with done / current / locked — the quest
 *          engine's own snapshot (`quests.journal()`); a realm whose chain is
 *          not open yet is one inviting line (no spoilers past the gate).
 *   Journeys  each realm's fallen Wakecaster: the parts, the choice, how it
 *          came out, and whether the tracker follows it (F or the button).
 *   Side   per open realm: relic caches found x/15 (and how many seen), the
 *          three Wake Trials with their medal and best time, and the bounty
 *          board — listed from the moment the realm's spawn shrine is lit
 *          (§3.3) — with "last seen near …", claimed / at large, and which
 *          one carries the realm's relic.
 *   Lore   the collected shards in order, the others by title with where to
 *          look (ui/hints.js); a realm's
 *          Chronicle page once all twelve of its shards are read (§3.4).
 *   Stats  level, deaths, play time, completion % (and what it counts), plus
 *          the ledgers behind it; the "Wakecaster" title after the ending.
 *
 * NOT A MODAL (§7 names only the boon pick and the shrine menu): the world
 * keeps its clock. It IS a cursor panel — it releases the pointer lock (tabs
 * and the scroll are mouse-driven too) and takes the keyboard through the
 * input.js panel stack, so no spell or move key fires behind it and Esc
 * closes it before the pause menu can open. It closes itself when a reward
 * modal opens ('ui:open' boon / shrine) or the world map opens (M from here
 * switches panels).
 *
 * KEYS: 1-5 or ← → (A D) tab · ↑ ↓ (W S) / PgUp PgDn scroll · J, Esc close ·
 * M the map.
 *
 * Content is built on OPEN, on a tab switch, and on a relevant bus event while
 * open (DOM allocation at event rate); `update()` allocates nothing.
 *
 * MODULE SHAPE: constructor(ctx), update(dt), setRealm(token), open(tab),
 * close(), plus the exported pure `completion(ctx)`. ctx: bus, input, overlay,
 * S, quests, progression, caches, trials, bounties, relics, boons, shop,
 * realms, getRealm. Self-registers as `ctx.journal`.
 */

import {
    input as coreInput, openPanel, closePanel, requestLock,
} from "../core/input.js";
import { bus as coreBus } from "../quests/events.js";
import { STORY } from "../quests/storyText.js";
import { JOURNEY_UI } from "../quests/journeysText.js";
import { device, sayKeys } from "../core/bindings.js";
import { ART_SLOTS } from "../progression/arts.js";
import { UNDERTOW, WARDEN_KEYS } from "../progression/undertow.js";
import { anyModalOpen, esc } from "./boonPick.js";
import { realmLabel, realmAccent, fill, shellPlaying } from "./questTracker.js";
import { fmtTime } from "./toasts.js";
import { loreHints, BEYOND, RUMOUR } from "./hints.js";
import { faceUrl } from "./dialogue.js";

export const TABS = ["main", "journeys", "side", "lore", "stats"];
const REALMS = ["cold", "sand", "ash"];
const SPAWN = "cold_spawn";
const SCROLL_STEP = 64;

/** What completion % counts, and the totals. Exported for probes. */
export const COMPLETION_PARTS = Object.freeze({
    main: 20, shrines: 21, caches: 45, trials: 9, bounties: 9,
});

// ---------------------------------------------------------------------------
// Shared panel CSS (the world map uses it too)
// ---------------------------------------------------------------------------

const PANEL_CSS = `
.dwu-panel {
  position: fixed; inset: 0; z-index: 85;
  display: none; align-items: center; justify-content: center;
  font-family: var(--f-read); color: rgba(240, 248, 253, 0.94);
  --dwu-accent: #a8dcf5;
}
.dwu-panel.open { display: flex; animation: dwu-in 160ms ease-out; }
@keyframes dwu-in { from { opacity: 0; } to { opacity: 1; } }
.dwu-scrim { position: absolute; inset: 0;
  background: radial-gradient(ellipse at center, rgba(6, 12, 20, 0.45), rgba(4, 8, 14, 0.86)); }
.dwu-card {
  position: relative; display: flex; flex-direction: column;
  width: min(980px, calc(100vw - 32px)); height: min(660px, calc(100vh - 40px));
  box-sizing: border-box; padding: 18px 22px 12px; border-radius: 12px;
  background: linear-gradient(180deg, rgba(14, 22, 30, 0.88), rgba(8, 13, 19, 0.94));
  border: 1px solid rgba(160, 205, 235, 0.30);
  box-shadow: 0 12px 44px rgba(0, 0, 0, 0.55), inset 0 0 26px rgba(120, 180, 220, 0.06);
}
.dwu-card::after { content: ""; position: absolute; left: 14px; right: 14px; top: 1px; height: 1px;
  background: rgba(230, 245, 255, 0.28); border-radius: 1px; }
.dwu-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; }
.dwu-kicker { font: 600 11px/1 var(--f-read); letter-spacing: 0.22em;
  text-transform: uppercase; color: var(--dwu-accent); }
.dwu-title { font: 600 21px/1.25 var(--f-read); margin-top: 6px;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.8); }
.dwu-chip-title { font: 600 11px/1 var(--f-read); letter-spacing: 0.16em;
  text-transform: uppercase; padding: 5px 10px; border-radius: 12px; color: #ffe2a6;
  border: 1px solid rgba(255, 214, 140, 0.55); background: rgba(255, 200, 110, 0.08); }
.dwu-tabs { display: flex; gap: 6px; margin: 14px 0 10px; flex-wrap: wrap; }
.dwu-tab {
  cursor: pointer; color: inherit; padding: 8px 16px 8px 30px; position: relative;
  border-radius: 8px; font: 600 13px/1 var(--f-read); letter-spacing: 0.04em;
  background: linear-gradient(180deg, rgba(14, 22, 30, 0.5), rgba(8, 13, 19, 0.6));
  border: 1px solid rgba(160, 205, 235, 0.18);
}
.dwu-tab span { position: absolute; left: 10px; top: 50%; transform: translateY(-50%);
  font: 700 10px/1 var(--f-read); color: rgba(205, 228, 244, 0.55); }
.dwu-tab.cur { border-color: var(--dwu-accent); color: var(--dwu-accent);
  background: linear-gradient(180deg, rgba(24, 38, 52, 0.7), rgba(12, 20, 30, 0.8)); }
.dwu-body { flex: 1; min-height: 0; overflow-y: auto; padding: 2px 8px 8px 2px; }
.dwu-panel ::-webkit-scrollbar { width: 8px; }
.dwu-panel ::-webkit-scrollbar-track { background: rgba(6, 10, 15, 0.35); border-radius: 4px; }
.dwu-panel ::-webkit-scrollbar-thumb { background: rgba(160, 205, 235, 0.32); border-radius: 4px; }
.dwu-panel ::-webkit-scrollbar-thumb:hover { background: rgba(190, 225, 245, 0.5); }
.dwu-panel ::-webkit-scrollbar-button { display: none; height: 0; }
.dwu-body, .dwm-side { scrollbar-width: thin; scrollbar-color: rgba(160, 205, 235, 0.32) rgba(6, 10, 15, 0.35); }
.dwu-foot { margin-top: 8px; text-align: center; font: 500 11px/1.4 var(--f-read);
  letter-spacing: 0.04em; color: rgba(205, 228, 244, 0.6); }
.dwu-sec { margin: 16px 0 8px; display: flex; align-items: baseline; justify-content: space-between; gap: 10px;
  font: 600 11px/1 var(--f-read); letter-spacing: 0.16em; text-transform: uppercase;
  color: rgba(205, 228, 244, 0.7); border-bottom: 1px solid rgba(160, 205, 235, 0.14); padding-bottom: 6px; }
.dwu-sec:first-child { margin-top: 2px; }
.dwu-sec b { color: var(--dwu-accent); font-weight: 700; }
.dwu-sub { margin: 10px 0 6px; font: 600 10.5px/1 var(--f-read);
  letter-spacing: 0.14em; text-transform: uppercase; color: rgba(205, 228, 244, 0.55); }
.dwu-row { display: flex; gap: 10px; align-items: flex-start; padding: 7px 10px; margin-bottom: 4px;
  border-radius: 8px; border: 1px solid rgba(160, 205, 235, 0.10); background: rgba(10, 16, 24, 0.42); }
.dwu-row .ic { flex: none; width: 18px; text-align: center; font: 700 12px/18px var(--f-read);
  color: rgba(205, 228, 244, 0.5); }
.dwu-row .tx { flex: 1; min-width: 0; }
.dwu-row .tx b { display: block; font: 600 13.5px/1.3 var(--f-read); }
.dwu-row .tx i { display: block; font: 500 12px/1.4 var(--f-read); font-style: normal;
  color: rgba(205, 228, 244, 0.72); margin-top: 1px; }
.dwu-row .rt { flex: none; text-align: right; font: 600 11.5px/1.3 var(--f-read);
  color: rgba(205, 228, 244, 0.75); font-variant-numeric: tabular-nums; }
.dwu-row.done .ic { color: #9fe3b0; }
.dwu-row.done .tx b { color: rgba(220, 236, 246, 0.78); }
.dwu-row.cur { border-color: var(--dwu-accent); background: rgba(24, 40, 56, 0.55); }
.dwu-row.cur .ic { color: var(--dwu-accent); }
.dwu-row.lock { opacity: 0.45; }
.dwu-pill { display: inline-block; padding: 2px 7px; border-radius: 9px; font: 700 10px/1.3 var(--f-read);
  letter-spacing: 0.08em; text-transform: uppercase; border: 1px solid rgba(160, 205, 235, 0.35); color: rgba(205, 228, 244, 0.8); }
.dwu-pill.m1 { color: #e3a877; border-color: rgba(227, 168, 119, 0.6); }
.dwu-pill.m2 { color: #d9e6f0; border-color: rgba(217, 230, 240, 0.6); }
.dwu-pill.m3 { color: #ffd98a; border-color: rgba(255, 217, 138, 0.7); }
.dwu-pill.ok { color: #9fe3b0; border-color: rgba(159, 227, 176, 0.55); }
.dwu-pill.bad { color: #ff9a6e; border-color: rgba(255, 154, 110, 0.55); }
.dwu-pill.relic { color: #ffd98a; border-color: rgba(255, 217, 138, 0.55); margin-left: 6px; }
.dwu-lore { padding: 9px 12px; margin-bottom: 6px; border-radius: 8px;
  border: 1px solid rgba(160, 205, 235, 0.12); background: rgba(10, 16, 24, 0.42); }
.dwu-lore b { display: block; font: 600 13px/1.3 var(--f-read); color: var(--dwu-accent); }
.dwu-lore p { margin: 4px 0 0; font: italic 400 13px/1.5 var(--f-read); color: rgba(225, 240, 250, 0.88); }
.dwu-lore.insc p { font-style: normal; letter-spacing: 0.06em; font-variant: small-caps; }
.dwu-lore.lock { opacity: 0.86; background: none; border-style: dashed; padding: 6px 12px; }
.dwu-lore.lock b { color: rgba(225, 238, 247, 0.78); display: inline; margin-right: 10px; }
.dwu-lore.lock i { font: 500 12.5px/1.45 var(--f-read); font-style: normal; color: rgba(205, 228, 244, 0.78); }
.dwu-lore.lock.next { border-color: var(--dwu-accent); border-style: solid; }
.dwu-lore.lock.next b { color: var(--dwu-accent); }
.dwu-far { padding: 10px 14px; margin-bottom: 6px; border-radius: 8px; border: 1px dashed rgba(174, 212, 238, 0.35); }
.dwu-far b { display: block; font: 600 14px/1.4 var(--f-read); }
.dwu-far i { display: block; margin-top: 3px; font: 500 12.5px/1.45 var(--f-read); font-style: normal; color: rgba(205, 228, 244, 0.78); }
.dwj-face { flex: none; width: 58px; height: 58px; border-radius: 8px; background-size: 200% 100%; background-position: 0 0; border: 1px solid var(--dwu-accent); }
.dwj-face.unmet { filter: grayscale(0.85) brightness(0.6) blur(3.5px); border-color: rgba(174, 212, 238, 0.6); }
.dwj-far { display: flex; gap: 14px; align-items: center; }
.dwu-lore.chron { border-color: rgba(255, 214, 140, 0.45); background: rgba(40, 30, 14, 0.35); }
.dwu-lore.chron b { color: #ffd98a; }
.dwu-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 8px; }
.dwu-stat { padding: 10px 12px; border-radius: 8px; border: 1px solid rgba(160, 205, 235, 0.14);
  background: rgba(10, 16, 24, 0.45); }
.dwu-stat i { display: block; font: 600 10px/1 var(--f-read); font-style: normal;
  letter-spacing: 0.16em; text-transform: uppercase; color: rgba(205, 228, 244, 0.6); }
.dwu-stat b { display: block; margin-top: 6px; font: 600 20px/1.1 var(--f-read);
  font-variant-numeric: tabular-nums; }
.dwu-stat small { display: block; margin-top: 3px; font: 500 11px/1.3 var(--f-read);
  color: rgba(205, 228, 244, 0.6); }
.dwu-bar { height: 6px; border-radius: 3px; margin-top: 8px; overflow: hidden;
  background: rgba(6, 10, 15, 0.7); border: 1px solid rgba(160, 205, 235, 0.2); }
.dwu-bar div { height: 100%; background: linear-gradient(90deg, #6cc3ea, var(--dwu-accent)); }
.dwu-note { font: 500 12.5px/1.45 var(--f-read); color: rgba(205, 228, 244, 0.7); }
.dwj { margin-bottom: 18px; }
.dwj-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 14px; margin: 0 2px 10px; }
.dwj-head b { font: 600 18px/1.2 var(--f-read); color: var(--dwu-accent); }
.dwj-head em { font: 500 14px/1.2 var(--f-read); font-style: normal; margin-left: 10px; color: rgba(235, 245, 252, 0.9); }
.dwj-head i { display: block; margin-top: 4px; font: 500 12.5px/1.45 var(--f-read); font-style: normal; color: rgba(205, 228, 244, 0.75); }
.dwj-btn { flex: none; cursor: pointer; color: inherit; padding: 8px 12px; border-radius: 8px; border: 1px solid var(--dwu-accent);
  background: rgba(14, 22, 30, 0.6); font: 600 12px/1.2 var(--f-read); }
.dwj-btn:hover { background: rgba(40, 60, 78, 0.7); }
.dwj-btn span { margin-left: 6px; padding: 1px 6px; border-radius: 4px; border: 1px solid rgba(205, 228, 244, 0.4); font-size: 10.5px; }
@media (max-height: 640px) { .dwu-card { padding-top: 12px; } .dwu-tabs { margin: 10px 0 6px; } }
`;

let _panelCss = false;
/** Inject the shared journal / map panel CSS once. */
export function ensurePanelCss() {
    if (_panelCss || typeof document === "undefined") return;
    _panelCss = true;
    const s = document.createElement("style");
    s.id = "dwu-panel-css";
    s.textContent = PANEL_CSS;
    document.head.appendChild(s);
}

/** May a cursor panel open right now (no modal, shell in play, no overlay)? */
export function panelMayOpen(ctx) {
    if (anyModalOpen() || !shellPlaying()) return false;
    const ov = ctx.overlay;
    return !(ov && ov.visible);
}

/** Realms whose chain is open (cold always; others once unlocked / stood in). */
export function openRealms(ctx) {
    const P = ctx.progression;
    const cur = ctx.getRealm ? ctx.getRealm() : "cold";
    const out = [];
    for (let i = 0; i < REALMS.length; i++) {
        const r = REALMS[i];
        const un = P && Array.isArray(P.realmsUnlocked) && P.realmsUnlocked.indexOf(r) >= 0;
        if (r === "cold" || r === cur || un || (P && P.testMode)) out.push(r);
    }
    return out;
}

/**
 * Completion: main steps + shrines lit + caches opened + trials medalled +
 * bounties claimed, over COMPLETION_PARTS (104). Allocates (a panel call).
 * @param {any} ctx @returns {{pct:number, done:number, total:number, parts:Record<string, number[]>}}
 */
export function completion(ctx) {
    const P = ctx.progression;
    const Q = ctx.quests;
    const parts = {};
    let mainDone = 0;
    if (Q && typeof Q.journal === "function") mainDone = Q.journal().mainDone | 0;
    parts.main = [mainDone, COMPLETION_PARTS.main];
    let lit = 0;
    if (P && typeof P.litShrines === "function") {
        for (let i = 0; i < REALMS.length; i++) lit += P.litShrines(REALMS[i]).length;
    }
    parts.shrines = [Math.min(lit, 21), COMPLETION_PARTS.shrines];
    let caches = 0;
    const C = ctx.caches;
    if (C && typeof C.counts === "function") {
        for (let i = 0; i < REALMS.length; i++) caches += C.counts(REALMS[i]).found;
    }
    parts.caches = [caches, COMPLETION_PARTS.caches];
    let trials = 0;
    const T = ctx.trials;
    if (T && typeof T.record === "function" && STORY.trials) {
        for (let i = 0; i < REALMS.length; i++) {
            const defs = STORY.trials[REALMS[i]] || [];
            for (let k = 0; k < defs.length; k++) if (T.record(defs[k].id).medal > 0) trials++;
        }
    }
    parts.trials = [trials, COMPLETION_PARTS.trials];
    let bounties = 0;
    const B = ctx.bounties;
    if (B && typeof B.isKilled === "function" && STORY.bounties) {
        for (let i = 0; i < REALMS.length; i++) {
            const defs = STORY.bounties[REALMS[i]] || [];
            for (let k = 0; k < defs.length; k++) {
                // The Undertow brings bounties back; a claim still counts.
                if (B.isKilled(defs[k].id) || (ctx.undertow && ctx.undertow.claimed[defs[k].id])) bounties++;
            }
        }
    }
    parts.bounties = [bounties, COMPLETION_PARTS.bounties];
    let done = 0, total = 0;
    for (const k in parts) { done += parts[k][0]; total += parts[k][1]; }
    return { pct: total ? Math.floor((done / total) * 1000) / 10 : 0, done, total, parts };
}

/** h m s for the Stats tab. @param {number} s */
export function fmtPlay(s) {
    s = Math.max(0, Math.floor(s || 0));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return (h > 0 ? h + "h " : "") + (h > 0 || m > 0 ? m + "m " : "") + r + "s";
}

// ---------------------------------------------------------------------------
// The journal
// ---------------------------------------------------------------------------

export class Journal {
    /** @param {any} ctx */
    constructor(ctx) {
        ensurePanelCss();
        this.ctx = ctx;
        this.bus = ctx.bus || coreBus;
        this.input = ctx.input || coreInput;

        const labels = STORY.ui && STORY.ui.journalTabs ? STORY.ui.journalTabs : {};
        const el = document.createElement("div");
        el.id = "dw-journal";
        el.className = "dwu-panel";
        el.innerHTML =
            '<div class="dwu-scrim"></div><div class="dwu-card">' +
            '<div class="dwu-head"><div><div class="dwu-kicker">Journal</div>' +
            '<div class="dwu-title"></div></div><div class="dwu-badge"></div></div>' +
            '<div class="dwu-tabs">' + TABS.map((t, i) =>
                '<button class="dwu-tab" data-tab="' + t + '"><span>' + (i + 1) + "</span>" +
                esc(t === "journeys" ? JOURNEY_UI.tab : labels[t] || t) + "</button>").join("") + "</div>" +
            '<div class="dwu-body"></div>' +
            '<div class="dwu-foot">1-5 or ← → tabs · ↑ ↓ scroll · M map · J or Esc close</div></div>';
        document.body.appendChild(el);
        this.el = el;
        this._title = el.querySelector(".dwu-title");
        this._badge = el.querySelector(".dwu-badge");
        this._body = el.querySelector(".dwu-body");
        this._tabs = el.querySelectorAll(".dwu-tab");

        this.isOpen = false;
        this.tab = "main";
        this._dirty = false;
        this._statsT = 0;
        /** Probe surface. */
        this.stats = { opens: 0, closes: 0, renders: 0, lastTab: "", closedBy: "" };

        this._onKey = (e) => this._key(e);
        el.addEventListener("click", (e) => this._click(e));

        const B = this.bus;
        const dirty = () => { if (this.isOpen) this._dirty = true; };
        this._offs = [
            B.on("ui:open", (p) => {
                if (!p) return;
                if (p.panel === "journal") { if (!this.isOpen) this.open(p.tab); else if (p.tab) this.setTab(p.tab); return; }
                if (this.isOpen && (p.panel === "boon" || p.panel === "shrine" || p.panel === "map")) {
                    this.close(p.panel);
                }
            }),
        ];
        const evs = ["quest:step", "quest:complete", "cache:opened", "cache:discovered",
            "trial:finished", "bounty:killed", "bounty:revealed", "shrine:activated",
            "journey:open", "journey:part", "journey:choice", "glass:changed", "relic:equipped", "boon:chosen", "player:levelup", "ending:done"];
        for (let i = 0; i < evs.length; i++) this._offs.push(B.on(evs[i], dirty));
        ctx.journal = this;
    }

    /**
     * Open at a tab. @param {string} [tab] @returns {boolean}
     */
    open(tab) {
        if (this.isOpen) { if (tab) this.setTab(tab); return true; }
        if (!panelMayOpen(this.ctx)) return false;
        this.isOpen = true;
        this.stats.opens++;
        this.tab = TABS.indexOf(tab) >= 0 ? tab : this.tab;
        const realm = this.ctx.getRealm ? this.ctx.getRealm() : "cold";
        this.el.style.setProperty("--dwu-accent", realmAccent(this.ctx, realm));
        this.el.classList.add("open");
        openPanel("journal", this._onKey, { cursor: true });
        this._render();
        this.bus.emit("ui:open", { panel: "journal", tab: this.tab });
        return true;
    }

    /**
     * @param {string} [by] why it closed ('key' re-locks the pointer;
     *   another panel / modal opening does not)
     */
    close(by) {
        if (!this.isOpen) return;
        this.isOpen = false;
        this.stats.closes++;
        this.stats.closedBy = by || "api";
        this.el.classList.remove("open");
        closePanel("journal");
        this.bus.emit("ui:close", { panel: "journal" });
        if ((by === "key" || by === "click") && !anyModalOpen() && !this.input.panel && shellPlaying()) {
            requestLock();
        }
    }

    toggle(tab) { if (this.isOpen) this.close("key"); else this.open(tab); }

    /** @param {string} tab */
    setTab(tab) {
        if (TABS.indexOf(tab) < 0) return;
        this.tab = tab;
        this._body.scrollTop = 0;
        this._render();
    }

    /** @param {number} dt */
    update(dt) {
        if (!this.isOpen) {
            if (dt !== 0 && this.input.journalPressed && panelMayOpen(this.ctx) && !this.input.panel) {
                this.open();
            }
            return;
        }
        if (this.tab === "stats") {
            this._statsT += dt;
            if (this._statsT >= 1) { this._statsT = 0; this._dirty = true; }
        }
        if (this._dirty) { this._dirty = false; this._render(); }
    }

    /** @param {string} token */
    setRealm(token) {
        this.el.style.setProperty("--dwu-accent", realmAccent(this.ctx, token));
        if (this.isOpen) this._dirty = true;
    }

    dispose() {
        this.close("api");
        for (let i = 0; i < this._offs.length; i++) this._offs[i]();
        if (this.el.parentNode) this.el.parentNode.removeChild(this.el);
    }

    // ============================================================ render

    _render() {
        this.stats.renders++;
        this.stats.lastTab = this.tab;
        for (let i = 0; i < this._tabs.length; i++) {
            this._tabs[i].classList.toggle("cur", this._tabs[i].dataset.tab === this.tab);
        }
        const ctx = this.ctx;
        const Q = ctx.quests;
        const jn = Q && typeof Q.journal === "function" ? Q.journal() : null;
        const realm = ctx.getRealm ? ctx.getRealm() : "cold";
        this._title.textContent = realmLabel(ctx, realm);
        const title = jn && jn.playerTitle ? jn.playerTitle : null;
        this._badge.innerHTML = title ? '<span class="dwu-chip-title">' + esc(title) + "</span>" : "";
        let html = "";
        if (this.tab === "main") html = this._main(jn);
        else if (this.tab === "journeys") html = this._journeys();
        else if (this.tab === "side") html = this._side();
        else if (this.tab === "lore") html = this._lore();
        else html = this._statsTab(jn);
        this._body.innerHTML = html;
    }

    _main(jn) {
        if (!jn) return '<div class="dwu-note">The journal is empty.</div>';
        let h = this._mission();
        for (let r = 0; r < jn.realms.length; r++) {
            const R = jn.realms[r];
            const steps = R.steps;
            const done = Math.min(R.current, steps.length);
            h += '<div class="dwu-sec"><span>' + esc(realmLabel(this.ctx, R.realm)) + "</span><span><b>" +
                done + "</b> / " + steps.length + (R.complete ? " · complete" : "") + "</span></div>";
            if (!R.open && !R.complete && BEYOND[R.realm]) { h += this._beyond(R.realm); continue; }
            for (let i = 0; i < steps.length; i++) {
                const s = steps[i];
                if (!R.open && s.status !== "done") continue;
                const cls = s.status === "done" ? "done" : s.status === "current" ? "cur" : "lock";
                const ic = s.status === "done" ? "✓" : s.status === "current" ? "◆" : "·";
                h += '<div class="dwu-row ' + cls + '" data-step="' + esc(s.id) + '"><div class="ic">' + ic +
                    '</div><div class="tx"><b>' + esc(s.title) + "</b>" +
                    (s.status === "current" ? "<i>" + esc(this._trackerFor(s)) + "</i>" + this._deedsFor(s) : "") +
                    "</div></div>";
            }
        }
        if (jn.endingSeen) {
            h += '<div class="dwu-sec"><span>' + esc(STORY.ending ? STORY.ending.card : "The Drift is mended.") +
                "</span></div><div class=\"dwu-note\">" +
                esc(STORY.trackers && STORY.trackers.postGame ? STORY.trackers.postGame.text : "") + "</div>";
        }
        return h;
    }

    /** [M10 FACE] The one job, why, and the six strongholds of this land. */
    _mission() {
        const M = this.ctx.mission, V = M && M.view, S = this.ctx.strongholds;
        if (!V || !V.title) return "";
        let h = '<div class="dwu-sec"><span>' + esc(V.title) + "</span>" + (V.chapter ? "<span><b>" + V.done + "</b> of 7 anchors free</span>" : "") + "</div>" +
            '<div class="dwu-row cur"><div class="tx"><b>' + esc(sayKeys(V.what)) + "</b><i>" + esc(V.why) + "</i></div></div>";
        if (V.chapter && S && S.list) {
            for (const q of S.list(V.realm)) {
                const next = V.id === "anchor." + V.realm + "." + q.id;
                h += '<div class="dwu-row ' + (q.state === "free" ? "done" : next ? "next" : "") + '"><div class="ic">' + (q.state === "free" ? "✓" : "◆") + '</div><div class="tx"><b>' + esc(q.name) + "</b><i>" +
                    esc(q.state === "free" ? q.reward : q.why) + '</i></div><div class="rt">' + (q.state === "free" ? "Yours" : next ? "Next" : "Held") + "</div></div>";
            }
        }
        return h;
    }

    /** A land still behind its gate. */
    _beyond(realm) {
        const b = BEYOND[realm];
        return '<div class="dwu-far" data-beyond="' + realm + '"><b>' + esc(b.line) + "</b><i>" + esc(b.how) + "</i></div>";
    }

    /** The three deeds of a wait (quests/storyChapters.js), ticked as done. */
    _deedsFor(s) {
        const Q = this.ctx.quests;
        const c = Q && Q.tracked && Q.tracked.stepId === s.id ? Q.tracked.chapter : null;
        if (!c) return "";
        let h = "";
        for (let i = 0; i < c.deeds.length; i++) {
            h += "<i>" + (c.deeds[i].done ? "✓ " : "◇ ") + esc(c.deeds[i].text) + "</i>";
        }
        return h;
    }

    /** The three journeys (quests/journeys.js). */
    _journeys() {
        const K = this.ctx.quests && this.ctx.quests.journeys;
        if (!K) return '<div class="dwu-note">No one to tell you about yet.</div>';
        const U = JOURNEY_UI, here = this.ctx.getRealm ? this.ctx.getRealm() : "cold";
        let h = "";
        // this land's own first
        for (const J of K.journal().sort((a, b) => (b.realm === here) - (a.realm === here))) {
            const land = realmLabel(this.ctx, J.realm);
            if (J.state === "locked") {
                const id = J.id.replace(/\d+$/, "");
                h += '<div class="dwu-sec"><span>' + esc(land) + '</span></div><div class="dwu-far dwj-far" data-unmet="' + esc(id) + '"><div class="dwj-face unmet" style="background-image:url(' + faceUrl(J.name) + ')"></div><div><b>' +
                    esc(RUMOUR[id] || U.locked) + "</b><i>" + esc(fill(U.lockedHint, { realm: land })) + "</i></div></div>";
                continue;
            }
            const n = J.parts.filter((p) => p.status === "done").length;
            h += '<div class="dwj" style="--dwu-accent:' + esc(J.tint) + '" data-journey="' + esc(J.id) + '"><div class="dwu-sec"><span>' + esc(land) + "</span><span>" +
                (J.state === "main" ? "Main quest · " : "") + (J.state === "done" ? "<b>" + esc(U.done) + "</b>" : "<b>" + n + "</b> / " + J.parts.length) + '</span></div>' +
                '<div class="dwj-head"><div class="dwj-face" style="background-image:url(' + faceUrl(J.name) + ')"></div><div style="flex:1"><b>' + esc(J.name) + "</b><em>" + esc(J.title) + "</em><i>" + esc(J.who) + "</i></div>" +
                (J.state === "open" ? '<button class="dwj-btn" data-follow="' + esc(J.book || J.realm) + '">' + esc(J.following ? U.unfollow : U.follow) +
                    (J.realm === here && device.kind !== "touch" ? " <span>" + (device.kind === "pad" ? "A" : "F") + "</span>" : "") + "</button>" : "") + "</div>";
            // how it ended comes first; the parts under it are the way there
            if (J.choice) {
                h += '<div class="dwu-lore chron" data-choice="' + esc(J.id) + '"><b>' + esc(U.choice) + ": " + esc(J.choice.name) + "</b><p>" + esc(J.choice.outcome) +
                    '</p><p style="font-style:normal">' + esc(U.gave) + ": " + esc(J.choice.reward) + ". " + esc(J.choice.effect) + "</p></div>";
            }
            const later = J.parts.filter((p) => p.status === "locked");
            for (const p of J.parts) {
                if (p.status === "locked") continue;
                const cur = p.status === "current";
                h += '<div class="dwu-row ' + (cur ? "cur" : "done") + '"><div class="ic">' + (cur ? "◆" : "✓") + '</div><div class="tx"><b>' + esc(p.title) + "</b>" +
                    (cur ? "<i>" + esc(J.realm === here ? p.tracker : fill(U.elsewhere, { realm: land })) + "</i>" : "") + "</div></div>";
            }
            if (later.length) {
                h += '<div class="dwu-far"><b>Then: ' + esc(later[0].title) + "</b><i>" +
                    (later.length > 1 ? (later.length - 1) + " more after that, and " + esc(J.name) + " has a question for you at the end." : "It ends here, and the choice is yours.") + "</i></div>";
            }
            h += "</div>";
        }
        return h;
    }

    /** The open journey of this land (a land may have two books). */
    _hereBook() {
        const K = this.ctx.quests && this.ctx.quests.journeys, here = this.ctx.getRealm ? this.ctx.getRealm() : "cold";
        const J = K ? K.journal().filter((j) => j.realm === here && j.state === "open") : [];
        return J.length ? J[J.length - 1].book || here : here;
    }

    /** @param {string} r follow or put aside a journey, by its book */
    _follow(r) {
        const K = this.ctx.quests && this.ctx.quests.journeys;
        if (!K || !K.opened(r) || K.finished(r)) return;
        K.follow(r, K.st[r].off);
        this._render();
    }

    /** The live tracker line for the current step (progress-aware). */
    _trackerFor(s) {
        const Q = this.ctx.quests;
        const t = Q && Q.tracked && Q.tracked.stepId === s.id ? Q.tracked : null;
        if (!t) return s.tracker;
        let line = t.underLevel > 0 ? s.tracker + " — " + t.tracker : t.tracker;
        if (t.progress && t.progress.need > 0) line += "  (" + t.progress.have + " / " + t.progress.need + ")";
        return line;
    }

    _side() {
        const ctx = this.ctx;
        const P = ctx.progression;
        const C = ctx.caches, T = ctx.trials, B = ctx.bounties;
        const medals = STORY.ui && STORY.ui.medals ? STORY.ui.medals : ["Bronze", "Silver", "Gold"];
        const side = STORY.ui && STORY.ui.side ? STORY.ui.side : {};
        const realms = openRealms(ctx);
        let h = "";
        for (let r = 0; r < realms.length; r++) {
            const realm = realms[r];
            h += '<div class="dwu-sec"><span>' + esc(realmLabel(ctx, realm)) + "</span></div>";
            // Caches.
            const told = (k) => !ctx.mission || !ctx.mission.known || ctx.mission.known(k);
            if (!told("caches")) { h += '<div class="dwu-note">Nothing here yet. The Echo tells you of side work as you free anchors.</div>'; continue; }
            if (C && typeof C.counts === "function") {
                const n = C.counts(realm);
                h += '<div class="dwu-row"><div class="ic">◇</div><div class="tx"><b>' +
                    esc(fill(side.caches || "Relic caches found {found}/{total}", { found: n.found, total: n.total })) +
                    "</b><i>" + n.seen + " spotted · every unopened cache glints within 90 m</i></div>" +
                    '<div class="rt">' + n.found + " / " + n.total + "</div></div>";
            }
            // Trials.
            h += '<div class="dwu-sub">' + esc(side.trials || "Wake Trials") + "</div>";
            const tl = T && typeof T.list === "function" ? T.list(realm) : (STORY.trials[realm] || []).map((d) => ({
                id: d.id, name: d.name, desc: d.desc, medal: 0, best: null, relic: null }));
            for (let i = 0; i < tl.length; i++) {
                const t = tl[i];
                const m = t.medal | 0;
                h += '<div class="dwu-row' + (m > 0 ? " done" : "") + '" data-trial="' + esc(t.id) +
                    '"><div class="ic">○</div><div class="tx"><b>' + esc(t.name) +
                    (t.relic ? '<span class="dwu-pill relic">Relic on gold</span>' : "") + "</b><i>" + esc(t.desc) +
                    "</i></div><div class=\"rt\">" +
                    (m > 0 ? '<span class="dwu-pill m' + m + '">' + esc(medals[m - 1]) + "</span><br>" +
                        "best " + esc(fmtTime(t.best)) : "not yet run") +
                    (t.par ? "<br>par " + esc(fmtTime(t.par)) : "") + "</div></div>";
            }
            // Bounties: listed from the moment the realm's spawn shrine is lit.
            h += '<div class="dwu-sub">' + esc(side.bounties || "Bounties") + "</div>";
            const known = !P || typeof P.isShrineLit !== "function" || P.isShrineLit(realm, SPAWN);
            if (!known) {
                h += '<div class="dwu-note">Touch this land\'s first shrine to learn who the Drift has sent.</div>';
                continue;
            }
            const bl = B && typeof B.list === "function" ? B.list(realm) : (STORY.bounties[realm] || []).map((d) => ({
                id: d.id, name: d.name, desc: d.desc, killed: false, lastSeen: "", relic: null }));
            for (let i = 0; i < bl.length; i++) {
                const b = bl[i];
                h += '<div class="dwu-row' + (b.killed ? " done" : "") + '" data-bounty="' + esc(b.id) +
                    '"><div class="ic">' + (b.killed ? "✓" : "✕") + '</div><div class="tx"><b>' + esc(b.name) +
                    (b.relic ? '<span class="dwu-pill relic">Carries a relic</span>' : "") + "</b><i>" +
                    esc(b.desc) + "</i>" + (b.lastSeen && !b.killed ? "<i>" + esc(b.lastSeen) + "</i>" : "") +
                    '</div><div class="rt">' + (b.killed ? '<span class="dwu-pill ok">Claimed</span>'
                        : '<span class="dwu-pill bad">At large</span>') + "</div></div>";
            }
        }
        return h;
    }

    _lore() {
        const ctx = this.ctx;
        const C = ctx.caches;
        const open = openRealms(ctx);
        let h = "";
        for (let r = 0; r < REALMS.length; r++) {
            const realm = REALMS[r];
            const shards = STORY.lore[realm] || [];
            const got = C && typeof C.loreCollected === "function" ? C.loreCollected(realm) : [];
            h += '<div class="dwu-sec"><span>' + esc(realmLabel(ctx, realm)) + "</span><span><b>" +
                got.length + "</b> / " + shards.length + "</span></div>";
            if (open.indexOf(realm) < 0 && got.length === 0) {
                h += this._beyond(realm);
                continue;
            }
            const ch = STORY.chronicle ? STORY.chronicle[realm] : null;
            if (ch && got.length >= shards.length && shards.length > 0) {
                h += '<div class="dwu-lore chron" data-chronicle="' + realm + '"><b>' + esc(ch.title) + "</b>" +
                    ch.lines.map((l) => "<p>" + esc(l) + "</p>").join("") + "</div>";
            }
            const left = loreHints(ctx, realm, got);
            for (let i = 0; i < shards.length; i++) {
                const s = shards[i];
                const n = left.findIndex((q) => q.id === s.id);
                if (n >= 0) {
                    h += '<div class="dwu-lore lock' + (n === 0 ? " next" : "") + '"><b>' + esc(s.title) + "</b><i>" + esc(left[n].where) + "</i></div>";
                    continue;
                }
                h += '<div class="dwu-lore' + (s.voice === "inscription" ? " insc" : "") + '" data-lore="' +
                    esc(s.id) + '"><b>' + esc(s.title) + "</b>" + s.lines.map((l) => "<p>" + esc(l) + "</p>").join("") +
                    "</div>";
            }
            if (ch && got.length < shards.length) {
                h += '<div class="dwu-note">Read all ' + shards.length + " shards of this land to unlock its Chronicle.</div>";
            }
        }
        return h;
    }

    _statsTab(jn) {
        const ctx = this.ctx;
        const P = ctx.progression || {};
        const comp = completion(ctx);
        const relics = ctx.relics;
        const boons = ctx.boons;
        const shop = ctx.shop;
        let picks = 0;
        if (boons && boons.picks) for (const k in boons.picks) if (boons.picks[k] === 0 || boons.picks[k] === 1) picks++;
        const surf = jn ? jn.surfM : 0;
        const card = (label, value, small, bar) =>
            '<div class="dwu-stat"><i>' + esc(label) + "</i><b>" + esc(value) + "</b>" +
            (small ? "<small>" + esc(small) + "</small>" : "") +
            (bar !== undefined ? '<div class="dwu-bar"><div style="width:' + Math.max(0, Math.min(100, bar)).toFixed(1) +
                '%"></div></div>' : "") + "</div>";
        const pp = comp.parts;
        let h = '<div class="dwu-sec"><span>Record</span></div><div class="dwu-grid">';
        h += card("Level", String(P.level || 1), P.driftmarks ? P.driftmarks + " Driftmarks" : "");
        h += card("Deaths", String(P.deaths || 0), "");
        h += card("Play time", fmtPlay(P.playTime), "");
        h += card("Completion", comp.pct.toFixed(1) + "%", comp.done + " of " + comp.total, comp.pct);
        h += "</div>";
        h += '<div class="dwu-sec"><span>What completion counts</span></div><div class="dwu-grid">';
        h += card("Main quest", pp.main[0] + " / " + pp.main[1], "steps", (pp.main[0] / pp.main[1]) * 100);
        h += card("Shrines", pp.shrines[0] + " / " + pp.shrines[1], "awakened", (pp.shrines[0] / pp.shrines[1]) * 100);
        h += card("Relic caches", pp.caches[0] + " / " + pp.caches[1], "opened", (pp.caches[0] / pp.caches[1]) * 100);
        h += card("Wake Trials", pp.trials[0] + " / " + pp.trials[1], "with a medal", (pp.trials[0] / pp.trials[1]) * 100);
        h += card("Bounties", pp.bounties[0] + " / " + pp.bounties[1], "claimed", (pp.bounties[0] / pp.bounties[1]) * 100);
        h += "</div>";
        h += '<div class="dwu-sec"><span>Treasury</span></div><div class="dwu-grid">';
        h += card(STORY.ui ? STORY.ui.currency : "Wake Glass", String(shop ? shop.glass : 0),
            shop && shop.rerolls > 0 ? shop.rerolls + " boon reroll token" + (shop.rerolls === 1 ? "" : "s") : "");
        h += card("Relics", (relics && relics.owned ? relics.owned.length : 0) + " / 12",
            relics ? relics.slotCount + " slots" : "");
        h += card("Boons", picks + " / 6", "one per Warden broken");
        h += card("Surfed", surf >= 1000 ? (surf / 1000).toFixed(2) + " km" : Math.round(surf) + " m", "");
        h += "</div>";
        const A = ctx.arts;
        if (A) {
            h += '<div class="dwu-sec"><span>Arts</span></div><div class="dwu-grid">';
            for (let i = 0; i < ART_SLOTS.length; i++) {
                const s = ART_SLOTS[i], art = A.chosen(s.key);
                h += card(A.slotLabel(s.key), art ? art.name : A.stateOf(s.key) === "pending" ? "Waiting" : "Level " + s.level,
                    art ? art.effect : A.stateOf(s.key) === "pending" ? "Choose at a shrine" : "");
            }
            h += "</div>";
        }
        const U = ctx.undertow;
        if (U && U.unlocked) {
            h += '<div class="dwu-sec"><span>' + esc(STORY.undertow.title) + "</span><span>" +
                (U.tier ? "Tier <b>" + U.tier + "</b>" : "Calm") + '</span></div><div class="dwu-grid">';
            for (const k of WARDEN_KEYS) {
                let t = 0, best = 0;
                for (let q = UNDERTOW.tiers; q > 0 && !t; q--) if ((best = U.bestTime(k, q)) > 0) t = q;
                h += card(STORY.undertow.wardens[k], t ? "Tier " + t : "—", best > 0 && best < 9999 ? "Best " + fmtTime(best) : "");
            }
            h += "</div>";
        }
        return h;
    }

    // ============================================================= input

    /** @param {MouseEvent} e */
    _click(e) {
        const t = /** @type {any} */ (e.target);
        if (!t || !t.closest) return;
        const tb = t.closest(".dwu-tab");
        if (tb) { this.setTab(tb.dataset.tab); return; }
        const fb = t.closest(".dwj-btn");
        if (fb) { this._follow(fb.dataset.follow); return; }
        if (t.classList && t.classList.contains("dwu-scrim")) this.close("click");
    }

    /** @param {KeyboardEvent} e */
    _key(e) {
        if (!this.isOpen || e.repeat && !/^(Arrow|Page|Key[WS])/.test(e.code)) return;
        const c = e.code;
        if (c === "Escape" || c === "KeyJ") { this.close(c === "Escape" ? "esc" : "key"); return; }
        if (c === "KeyM") {
            this.close("map");
            this.bus.emit("ui:open", { panel: "map" });
            return;
        }
        const d = /^Digit([1-5])$/.exec(c);
        if (d) { this.setTab(TABS[+d[1] - 1]); return; }
        if (c === "KeyF" && this.tab === "journeys") { this._follow(this._hereBook()); return; }
        const i = TABS.indexOf(this.tab);
        if (c === "ArrowLeft" || c === "KeyA" || c === "KeyQ") { this.setTab(TABS[(i + TABS.length - 1) % TABS.length]); return; }
        if (c === "ArrowRight" || c === "KeyD" || c === "KeyE" || c === "Tab") { this.setTab(TABS[(i + 1) % TABS.length]); return; }
        const b = this._body;
        if (c === "ArrowDown" || c === "KeyS") b.scrollTop += SCROLL_STEP;
        else if (c === "ArrowUp" || c === "KeyW") b.scrollTop -= SCROLL_STEP;
        else if (c === "PageDown") b.scrollTop += SCROLL_STEP * 5;
        else if (c === "PageUp") b.scrollTop -= SCROLL_STEP * 5;
    }
}
