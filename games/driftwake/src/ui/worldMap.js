/**
 * THE WORLD MAP (M) — _spec/QUEST_DESIGN.md §7: a full-screen top-down of the
 * current realm with the player, activated vs dormant shrines, discovered
 * relic caches (opened / unopened), the Wake Trials, the known bounties, boss
 * arenas once revealed, the portal once open, and the tracked waypoint. Realm
 * tabs for every unlocked realm. Click a shrine to MARK it: 'waypoint:pin'
 * (quests/events.js lane U block) — the quest tracker then steers the beacon,
 * the compass and the minimap to it until the rider arrives or unmarks it.
 *
 * GROUND: the realm's chart (ui/relief.js), shared with the minimap and baked once
 * per terrain bake. Only the live realm's ground exists, so a realm not ridden
 * this session shows an empty disc that says so.
 *
 * VIEW: wheel, + and -, or the buttons zoom 1x to 5x about the pointer; drag pans;
 * F puts the rider in the middle; 0 shows the whole shard. The chart layer redraws
 * when the view changes, the marks layer at most 15 times a second (the rider
 * still moves), the marker TABLES on open, on a tab and on a bus event.
 *
 * NAMES: placed most important first (goal, shrines, arenas, the wonder), each on
 * the first free side of its mark, and dropped when no side is free. Lesser names
 * appear closer in; pointing at any mark names it. Any mark can be marked.
 *
 * NOT A MODAL (§7): the world keeps its clock. A cursor panel through the
 * input.js panel stack (no game key fires behind it; Esc closes it before the
 * pause menu). Closes itself when a reward modal or the journal opens.
 *
 * KEYS: 1-3 realm tab · wheel, + - 0 F view · C clear the mark · J journal · M, Esc close.
 *
 * MODULE SHAPE: constructor(ctx), update(dt), setRealm(token), open(realm),
 * close(), plus `markers` (the last built table, for probes) and `pinShrine`.
 * ctx: bus, input, overlay, terrain, character, shrine, progression, caches,
 * trials, bounties, bosses, portal, questTracker, realms, getRealm.
 */

import { sayKeys } from "../core/bindings.js";
import {
    input as coreInput, openPanel, closePanel, requestLock,
} from "../core/input.js";
import { bus as coreBus } from "../quests/events.js";
import { STORY } from "../quests/storyText.js";
import { anyModalOpen, esc } from "./boonPick.js";
import { realmLabel, realmAccent, shellPlaying } from "./questTracker.js";
import { ensurePanelCss, panelMayOpen, openRealms } from "./journal.js";
import { liveRelief, keptRelief } from "./relief.js";
import { ensureTheme } from "./theme.js";

/** Marker redraw cadence while open, s (wall-agnostic: game dt or 1/15). */
const MARK_PERIOD = 1 / 15;
/** Shrine click radius, CSS px. */
export const PICK_PX = 16;
const REALMS = ["cold", "sand", "ash"];
const SPAWN = "cold_spawn";
const MEDAL = ["#dcebf6", "#e3a877", "#d9e6f0", "#ffd98a"];
const ZOOM_MAX = 5;
const NO_DASH = [];
/** Mid tone of each realm's chart, laid over it when zoomed out. */
const VEIL = { cold: "#2c4a66", sand: "#6b4a2c", ash: "#33262a" };
/** Label rank by kind (low first) and the zoom from which the name shows unasked. */
const RANK = { portal: 1, boss: 1, shrine: 2, wonder: 3, bounty: 4, trial: 5, place: 6, cache: 7 };
const SHOWN = { portal: 1, boss: 1, shrine: 1, wonder: 1, bounty: 1.7, trial: 1.7, place: 2.3, cache: 9 };
const KIND = { portal: "Portal", boss: "Warden's arena", shrine: "Shrine", wonder: "Wonder", bounty: "Bounty",
    trial: "Wake Trial", place: "Landmark", cache: "Relic cache" };
const MEDAL_NAME = ["no medal yet", "bronze", "silver", "gold"];
const FACE = '"Barlow DW", "Segoe UI", system-ui, sans-serif';

const CSS = `
#dw-map .dwu-card { width: min(1240px, calc(100vw - 24px)); height: min(1000px, calc(100vh - 24px)); }
#dw-map .dwm-realms { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
#dw-map .dwm-wrap { flex: 1; min-height: 0; display: flex; gap: 20px; margin-top: 12px; }
#dw-map .dwm-stage { position: relative; flex: none; border-radius: 2px; overflow: hidden;
  background: radial-gradient(circle at 50% 50%, #0d1722 0%, #070c13 72%); border: 1px solid var(--hair);
  cursor: grab; touch-action: none; }
#dw-map .dwm-stage.hot { cursor: pointer; }
#dw-map .dwm-stage.drag { cursor: grabbing; }
#dw-map .dwm-stage canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
#dw-map .dwm-uncharted { position: absolute; left: 20%; right: 20%; top: 43%; text-align: center;
  font: 400 var(--t-name)/1.4 var(--f-book); color: var(--tx-2); pointer-events: none; display: none; }
#dw-map .dwm-uncharted small { display: block; font: 500 var(--t-small)/1.5 var(--f-read); color: var(--tx-3); margin-top: 4px; }
#dw-map .dwm-stage.uncharted .dwm-uncharted { display: block; }
#dw-map .dwm-view { position: absolute; right: 10px; bottom: 10px; display: flex; flex-direction: column; gap: 4px; }
#dw-map .dwm-btn { width: 36px; height: 36px; padding: 0; cursor: pointer; color: var(--tx-1); font-size: 18px; background: rgba(9, 15, 22, 0.86); }
#dw-map .dwm-btn svg { width: 18px; height: 18px; vertical-align: middle; }
#dw-map .dwm-tip { position: absolute; left: 0; top: 0; max-width: 240px; padding: 8px 11px; pointer-events: none;
  background: rgba(7, 12, 19, 0.95); border: 1px solid var(--hair); border-left: 2px solid var(--dwu-accent); display: none; z-index: 2; }
#dw-map .dwm-tip.on { display: block; }
#dw-map .dwm-tip b { display: block; font: 400 calc(16px * var(--pk, 1))/1.25 var(--f-book); }
#dw-map .dwm-tip i { display: block; font: 500 var(--t-small)/1.4 var(--f-read); font-style: normal; color: var(--tx-2); margin-top: 2px; }
#dw-map .dwm-side { flex: 1; min-width: 220px; overflow-y: auto; padding-right: 6px; }
#dw-map .dwm-h { font: 600 var(--t-label)/1 var(--f-read); letter-spacing: 0.16em; text-transform: uppercase; color: var(--tx-3);
  margin: 20px 0 10px; }
#dw-map .dwm-goal .dwm-h { margin-top: 2px; }
#dw-map .dwm-goal em { font-style: normal; font-variant-numeric: tabular-nums; }
#dw-map .dwm-goal b { display: block; font: 400 calc(20px * var(--pk, 1))/1.25 var(--f-book); }
#dw-map .dwm-goal p { margin-top: 4px; font: 500 var(--t-body)/1.45 var(--f-read); color: var(--tx-2); }
#dw-map .dwm-goal i { display: flex; justify-content: space-between; gap: 10px; margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--hair-2);
  font: 600 var(--t-body)/1.3 var(--f-read); font-style: normal; color: var(--dwu-accent); }
#dw-map .dwm-leg { display: flex; align-items: center; gap: 10px; min-height: 26px;
  font: 500 var(--t-body)/1.3 var(--f-read); color: var(--tx-2); }
#dw-map .dwm-leg svg { width: 18px; height: 18px; flex: none; }
#dw-map .dwm-leg b { margin-left: auto; font-weight: 600; color: var(--tx-1); font-variant-numeric: tabular-nums; }
#dw-map .dwm-leg.none { color: var(--tx-3); }
#dw-map .dwm-leg.none b { font-weight: 500; color: var(--tx-3); }
#dw-map .dwm-mark { margin-top: 16px; padding: 12px 14px; border: 1px solid rgba(232, 192, 120, 0.42);
  border-left: 3px solid var(--brass); background: rgba(44, 33, 15, 0.42); display: none; }
#dw-map .dwm-mark.on { display: block; }
#dw-map .dwm-mark b { display: block; font: 400 calc(16px * var(--pk, 1))/1.3 var(--f-book); color: #ffe6b4; }
#dw-map .dwm-mark i { display: block; font: 500 var(--t-small)/1.45 var(--f-read) !important; font-style: normal; color: var(--tx-2); margin-top: 3px; }
#dw-map .dwm-mark button { margin-top: 10px; cursor: pointer; color: var(--tx-1); padding: 8px 14px; border-radius: 2px;
  font: 600 var(--t-small)/1 var(--f-read); background: rgba(60, 45, 20, 0.7); border: 1px solid rgba(232, 192, 120, 0.5); }
@media (max-width: 760px) {
  #dw-map .dwu-card { padding: 14px 12px 10px; }
  #dw-map .dwu-head { flex-direction: column; align-items: stretch; gap: 10px; }
  #dw-map .dwm-realms { justify-content: flex-start; gap: 4px; }
  #dw-map .dwm-realms .dwu-tab { flex: 1 1 auto; padding-left: 8px; padding-right: 8px; font-size: var(--t-small); }
  #dw-map .dwm-wrap { flex-direction: column; gap: 12px; }
  #dw-map .dwm-stage { align-self: center; }
  #dw-map .dwm-side { width: 100%; }
}
/* a phone on its side: one line of head, no list of keys, the rest is chart */
@media (max-height: 480px) and (min-width: 761px) {
  #dw-map .dwu-card { padding: 10px 14px; }
  #dw-map .dwu-kicker, #dw-map .dwu-foot { display: none; }
  #dw-map .dwu-head { align-items: center; padding-right: 0; }
  #dw-map .dwu-title { font-size: 19px !important; white-space: nowrap; }
  #dw-map .dwm-realms { flex-wrap: nowrap; }
  #dw-map .dwm-realms .dwu-tab { font-size: 12px; padding-top: 8px; padding-bottom: 8px; white-space: nowrap; }
  #dw-map .dwm-wrap { margin-top: 8px; gap: 14px; }
}
`;

let _cssDone = false;
function ensureCss() {
    ensurePanelCss();
    ensureTheme();
    if (_cssDone || typeof document === "undefined") return;
    _cssDone = true;
    const s = document.createElement("style");
    s.id = "dw-map-css";
    s.textContent = CSS;
    document.head.appendChild(s);
}

/** Small legend glyphs (SVG). */
const GLYPH = {
    lit: '<svg viewBox="0 0 18 18"><path d="M9 1.5l6 7.5-6 7.5-6-7.5z" fill="var(--dwu-accent)" stroke="#06121a" stroke-width="1.5"/></svg>',
    dormant: '<svg viewBox="0 0 18 18"><path d="M9 1.5l6 7.5-6 7.5-6-7.5z" fill="none" stroke="rgba(190,210,225,.8)" stroke-width="1.6"/></svg>',
    cache: '<svg viewBox="0 0 18 18"><circle cx="9" cy="9" r="4.5" fill="#ffde96" stroke="#281a08" stroke-width="1.4"/></svg>',
    opened: '<svg viewBox="0 0 18 18"><circle cx="9" cy="9" r="4.5" fill="none" stroke="rgba(255,222,150,.55)" stroke-width="1.6"/></svg>',
    trial: '<svg viewBox="0 0 18 18"><circle cx="9" cy="9" r="6" fill="none" stroke="#dcebf6" stroke-width="2.4"/></svg>',
    bounty: '<svg viewBox="0 0 18 18"><path d="M9 2l7 7-7 7-7-7z" fill="#ff6e50"/><circle cx="9" cy="9" r="2" fill="#1e0804"/></svg>',
    boss: '<svg viewBox="0 0 18 18"><circle cx="9" cy="9" r="6.5" fill="none" stroke="#ff8c5a" stroke-width="2" stroke-dasharray="3 2"/><circle cx="9" cy="9" r="2.4" fill="#ff8c5a"/></svg>',
    portal: '<svg viewBox="0 0 18 18"><ellipse cx="9" cy="9" rx="4.5" ry="7" fill="none" stroke="#c8a6ff" stroke-width="2.2"/></svg>',
    wp: '<svg viewBox="0 0 18 18"><path d="M9 1l2.2 5.8L17 9l-5.8 2.2L9 17l-2.2-5.8L1 9l5.8-2.2z" fill="#ebfaff" stroke="#06121a" stroke-width="1.2"/></svg>',
    place: '<svg viewBox="0 0 18 18"><path d="M3 15l2-9 3 9zM8.5 15L11 2l4 13z" fill="#e6ddc8" stroke="#0a121a" stroke-width="1.2"/></svg>',
    line: '<svg viewBox="0 0 18 18"><path d="M1 13c5 1 6-8 16-8" fill="none" stroke="#9fe6ff" stroke-width="2.4" stroke-linecap="round"/></svg>',
    you: '<svg viewBox="0 0 18 18"><path d="M9 2l5.5 13L9 11.5 3.5 15z" fill="#d5eefc" stroke="#0a121a" stroke-width="1.4"/></svg>',
};

export class WorldMap {
    /** @param {any} ctx */
    constructor(ctx) {
        ensureCss();
        this.ctx = ctx;
        this.bus = ctx.bus || coreBus;
        this.input = ctx.input || coreInput;

        const el = document.createElement("div");
        el.id = "dw-map";
        el.className = "dwu-panel";
        el.innerHTML =
            '<div class="dwu-scrim"></div><div class="dwu-card">' +
            '<div class="dwu-head"><div><div class="dwu-kicker">World Map</div>' +
            '<div class="dwu-title"></div></div><div class="dwm-realms"></div></div>' +
            '<div class="dwm-wrap"><div class="dwm-stage"><canvas class="dwm-t"></canvas>' +
            '<canvas class="dwm-m"></canvas><div class="dwm-uncharted">Not charted yet<small>Ride this realm to draw its ground.</small></div>' +
            '<div class="dwm-tip"><b></b><i></i></div><div class="dwm-view">' +
            '<button class="dwm-btn" data-act="in" title="Closer">+</button><button class="dwm-btn" data-act="out" title="Further">\u2212</button>' +
            '<button class="dwm-btn" data-act="me" title="Find me"><svg viewBox="0 0 18 18"><path d="M9 2l5.5 13L9 11.5 3.5 15z" fill="currentColor"/></svg></button></div></div>' +
            '<div class="dwm-side"><div class="dwm-goal"></div>' +
            '<div class="dwm-mark"><b class="dwm-mn"></b><i class="dwm-ms"></i>' +
            '<button data-act="unpin">Clear mark (C)</button></div><div class="dwm-legend"></div></div></div>' +
            '<div class="dwu-foot">Click a place to mark it · Wheel to zoom, drag to move, F to find yourself · 1-3 realm · C clear mark · J journal · M close</div></div>';
        document.body.appendChild(el);
        this.el = el;
        this._title = el.querySelector(".dwu-title");
        this._realmsEl = el.querySelector(".dwm-realms");
        this._stage = el.querySelector(".dwm-stage");
        this._tc = el.querySelector(".dwm-t");
        this._mc = el.querySelector(".dwm-m");
        this._goal = el.querySelector(".dwm-goal");
        this._tip = el.querySelector(".dwm-tip");
        this._tipB = this._tip.querySelector("b");
        this._tipI = this._tip.querySelector("i");
        this._legend = el.querySelector(".dwm-legend");
        this._markBox = el.querySelector(".dwm-mark");
        this._markName = el.querySelector(".dwm-mn");
        this._markSub = el.querySelector(".dwm-ms");
        this._tctx = this._tc.getContext ? this._tc.getContext("2d") : null;
        this._mctx = this._mc.getContext ? this._mc.getContext("2d") : null;

        this.isOpen = false;
        /** The realm the map shows (a tab may show another than the live one). */
        this.realm = "cold";
        /** CSS size of the square stage, and the marks canvas scale. */
        this._size = 600;
        this._dpr = 1;
        /** The view: zoom and the world point in the middle of the stage. */
        this.zoom = 1; this.cx = 0; this.cz = 0;
        /** Placed names: {t, x, y, k, ink}, canvas px (see _placeNames). */
        this.names = [];
        /** @type {any} the mark under the pointer */
        this.hover = null;
        this._drag = null; this._dragged = false;
        this._pinch = 0; this._touches = new Map();
        this._goalM = -1;
        this._chartFor = "";
        /** The marker table (rebuilt on events): see _buildMarkers. */
        this.markers = null;
        this._dirty = false;
        this._markT = 0;
        this._bossState = "";
        this._portalOpen = false;
        /** Probe surface. */
        this.stats = { opens: 0, closes: 0, bakes: 0, builds: 0, draws: 0, pins: 0, lastPick: null, closedBy: "" };

        this._onKey = (e) => this._key(e);
        el.addEventListener("click", (e) => this._click(e));
        this._wirePointer();

        const B = this.bus;
        const dirty = () => { if (this.isOpen) this._dirty = true; };
        this._offs = [
            B.on("ui:open", (p) => {
                if (!p) return;
                if (p.panel === "map") { if (!this.isOpen) this.open(p.realm); return; }
                if (this.isOpen && (p.panel === "boon" || p.panel === "shrine" || p.panel === "journal")) {
                    this.close(p.panel);
                }
            }),
        ];
        const evs = ["shrine:activated", "cache:discovered", "cache:opened", "trial:finished",
            "bounty:revealed", "bounty:killed", "quest:waypoint", "waypoint:pin", "realm:entered",
            "boss:killed", "portal:entered", "shrine:travelled"];
        for (let i = 0; i < evs.length; i++) this._offs.push(B.on(evs[i], dirty));
        ctx.worldMap = this;
    }

    /** @param {string} [realm] the tab to show (default: the live realm) */
    open(realm) {
        if (this.isOpen) { if (realm) this.showRealm(realm); return true; }
        if (!panelMayOpen(this.ctx)) return false;
        this.isOpen = true;
        this.stats.opens++;
        const live = this._live();
        this.realm = REALMS.indexOf(realm) >= 0 && openRealms(this.ctx).indexOf(realm) >= 0 ? realm : live;
        this.el.classList.add("open");
        openPanel("map", this._onKey, { cursor: true });
        this._setView(1, 0, 0);
        this._layout();
        this._showRealm();
        this.bus.emit("ui:open", { panel: "map", realm: this.realm });
        return true;
    }

    /** @param {string} [by] */
    close(by) {
        if (!this.isOpen) return;
        this.isOpen = false;
        this.stats.closes++;
        this.stats.closedBy = by || "api";
        this.el.classList.remove("open");
        closePanel("map");
        this.bus.emit("ui:close", { panel: "map" });
        if ((by === "key" || by === "click") && !anyModalOpen() && !this.input.panel && shellPlaying()) {
            requestLock();
        }
    }

    toggle(realm) { if (this.isOpen) this.close("key"); else this.open(realm); }

    /** Switch the realm tab. @param {string} realm */
    showRealm(realm) {
        if (openRealms(this.ctx).indexOf(realm) < 0) return false;
        this.realm = realm;
        this._setView(1, 0, 0);
        this._showRealm();
        return true;
    }

    /**
     * Mark a shrine (the click path, exposed for probes / the journal).
     * Marking the already-marked shrine unmarks it.
     * @param {string} realm @param {string} id @returns {boolean} marked
     */
    pinShrine(realm, id) {
        const pos = this.ctx.shrine ? this.ctx.shrine.positions : null;
        let p = null;
        if (pos) for (let i = 0; i < pos.length; i++) if (pos[i].id === id) p = pos[i];
        if (!p) return false;
        const tr = this.ctx.questTracker;
        if (tr && tr.pin.on && tr.pin.id === id && tr.pin.realm === realm) {
            this.bus.emit("waypoint:pin", null);
            this.stats.lastPick = { realm, id, unpinned: true };
            return false;
        }
        const r = STORY.shrines && STORY.shrines[realm] ? STORY.shrines[realm][id] : null;
        this.bus.emit("waypoint:pin", { x: p.x, z: p.z, realm, label: r ? r.name : id, id });
        this.stats.pins++;
        this.stats.lastPick = { realm, id };
        return true;
    }

    /**
     * Mark any place on the map; marking it again clears it.
     * @param {any} m a row of `markers` @returns {boolean} marked
     */
    pinMark(m) {
        if (m.k === "shrine") return this.pinShrine(this.realm, m.id);
        const tr = this.ctx.questTracker, id = m.k + ":" + m.id + ":" + Math.round(m.x);
        if (tr && tr.pin.on && tr.pin.id === id && tr.pin.realm === this.realm) {
            this.bus.emit("waypoint:pin", null);
            this.stats.lastPick = { realm: this.realm, id, unpinned: true };
            return false;
        }
        this.bus.emit("waypoint:pin", { x: m.x, z: m.z, realm: this.realm, label: m.label || KIND[m.k], id });
        this.stats.pins++;
        this.stats.lastPick = { realm: this.realm, id };
        return true;
    }

    /** @param {number} dt */
    update(dt) {
        if (!this.isOpen) {
            if (dt !== 0 && this.input.mapPressed && panelMayOpen(this.ctx) && !this.input.panel) this.open();
            return;
        }
        // An arena arming or a gate opening is not a bus event: two compares.
        const Bo = this.ctx.bosses, G = this.ctx.portal;
        const bs = Bo ? Bo.state : "", po = !!(G && G.isOpen);
        if (bs !== this._bossState || po !== this._portalOpen) {
            this._bossState = bs;
            this._portalOpen = po;
            this._dirty = true;
        }
        if (this._dirty) {
            this._dirty = false;
            this._buildMarkers();
            this._placeNames();
            this._drawMarks();
            return;
        }
        if (this._size !== this._fit()) { this._layout(); this._redraw(); }
        // The rider keeps moving under a non-modal panel: redraw the marks
        // layer (no allocation) at MARK_PERIOD.
        this._markT += dt > 0 ? dt : 0;
        if (this._markT >= MARK_PERIOD && this.realm === this._live()) {
            this._markT = 0;
            this._drawMarks();
            this._goalDist();
        }
    }

    /** @param {string} token */
    setRealm(token) { if (this.isOpen) this._dirty = true; }

    dispose() {
        this.close("api");
        for (let i = 0; i < this._offs.length; i++) this._offs[i]();
        if (this.el.parentNode) this.el.parentNode.removeChild(this.el);
    }

    // ============================================================ internals

    _live() { return this.ctx.getRealm ? this.ctx.getRealm() : "cold"; }

    _R() {
        const T = this.ctx.terrain;
        return T && T.playRadius > 0 ? T.playRadius : 620;
    }

    /** The side of the square stage for this window, CSS px. */
    _fit() {
        const W = typeof window !== "undefined" && window.innerWidth ? window.innerWidth : 1280;
        const H = typeof window !== "undefined" && window.innerHeight ? window.innerHeight : 720;
        const k = this._k = this._textScale();
        const big = H >= 1700 && W >= 2800;
        const cardW = Math.min(big ? 2900 : 1500, W - 24), cardH = big ? Math.min(1960, H - 60) : Math.min(1000, H - 24);
        if (W <= 760) return Math.floor(Math.max(200, Math.min(cardW - 26, cardH * 0.56)));
        if (H <= 480) return Math.floor(Math.max(200, Math.min(cardH - 74, cardW * 0.5)));
        // Beside it: head, foot and padding above and below; the side column.
        return Math.floor(Math.max(200, Math.min(cardH - 84 - 58 * k, cardW - 66 - 236 * (big ? k : Math.min(k, 1.3)))));
    }

    _textScale() {
        const st = typeof document !== "undefined" && document.documentElement ? document.documentElement.style : null;
        const v = st && st.getPropertyValue ? parseFloat(st.getPropertyValue("--dw-ui")) : 1;
        // A 4K screen: the same steps as --pk in ui/face/face.css.
        if (typeof window !== "undefined" && window.innerHeight >= 1700 && window.innerWidth >= 2800) return Math.max(2, Math.min(2.6, (v || 1) * 1.5));
        return v > 0 ? Math.max(1, Math.min(1.5, v)) : 1;
    }

    /** Size the stage to the card and both layers to the screen's own pixels. */
    _layout() {
        this._size = this._fit();
        this._stage.style.width = this._size + "px";
        this._stage.style.height = this._size + "px";
        // The card is no wider than the chart and its column need.
        const wide = typeof window !== "undefined" && window.innerWidth > 760;
        const card = this._stage.parentNode && this._stage.parentNode.parentNode;
        if (card && card.style) card.style.width = wide ? "min(calc(100vw - 24px), " + Math.round(this._size + 66 + 330 * (this._k >= 2 ? this._k : Math.min(this._k, 1.3))) + "px)" : "";
        this._dpr = Math.min(2, typeof window !== "undefined" && window.devicePixelRatio ? window.devicePixelRatio : 1);
        const px = Math.round(this._size * this._dpr);
        this._mc.width = this._mc.height = px;
        this._tc.width = this._tc.height = px;
        const f = Math.round(13.5 * this._k * this._dpr);
        this._font = "600 " + Math.round(f * 1.08) + "px " + FACE;
        this._fontPx = f;
    }

    _showRealm() {
        const realm = this.realm;
        this.el.style.setProperty("--dwu-accent", realmAccent(this.ctx, realm));
        this._title.textContent = realmLabel(this.ctx, realm) + (realm === this._live() ? "" : "  ·  across the Drift");
        // Realm tabs.
        const open = openRealms(this.ctx);
        let h = "";
        for (let i = 0; i < open.length; i++) {
            h += '<button class="dwu-tab' + (open[i] === realm ? " cur" : "") + '" data-realm="' + open[i] +
                '"><span>' + (REALMS.indexOf(open[i]) + 1) + "</span>" + esc(realmLabel(this.ctx, open[i])) + "</button>";
        }
        this._realmsEl.innerHTML = h;
        this._point(null);
        this._chart = this._chartOf(realm);
        this._stage.classList.toggle("uncharted", !this._chart);
        this._buildMarkers();
        this._redraw();
    }

    /** The realm's chart, finished now if it is this one's; null if never ridden. */
    _chartOf(realm) {
        const T = this.ctx.terrain;
        if (realm !== this._live() || !T || !T.heightAt) return keptRelief(realm);
        const c = liveRelief(T, realm);
        const key = realm + ":" + (T.rebakeCount | 0);
        if (key !== this._chartFor) { this._chartFor = key; this.stats.bakes++; }
        c.step(Infinity);
        return c;
    }

    // ------------------------------------------------------------- the view

    _setView(zoom, cx, cz) {
        const R = this._R();
        this.zoom = Math.max(1, Math.min(ZOOM_MAX, zoom));
        const lim = R - R / this.zoom;       // the stage never leaves the chart
        this.cx = Math.max(-lim, Math.min(lim, cx));
        this.cz = Math.max(-lim, Math.min(lim, cz));
    }

    /** Zoom keeping the world point under stage px (sx, sy) where it is. */
    zoomAt(f, sx, sy) {
        const R = this._R(), z0 = this.zoom, z1 = Math.max(1, Math.min(ZOOM_MAX, z0 * f));
        const u = (sx / this._size - 0.5) * 2 * R, v = (sy / this._size - 0.5) * 2 * R;
        this._setView(z1, this.cx + u / z0 - u / z1, this.cz + v / z0 - v / z1);
        this._redraw();
    }

    /** Put the rider in the middle, close enough to plan the next minute. */
    findMe() {
        const c = this.ctx.character;
        if (!c || this.realm !== this._live()) return;
        this._setView(Math.max(this.zoom, 2.6), c.position.x, c.position.z);
        this._redraw();
    }

    _redraw() { this._point(null); this._drawChart(); this._placeNames(); this._drawMarks(); }

    /** The still layer: ground, frame, ride lines. */
    _drawChart() {
        const g = this._tctx;
        if (!g) return;
        const S = this._size * this._dpr, u = this._dpr;
        g.clearRect(0, 0, S, S);
        const c = this._chart, x0 = this._px(0), y0 = this._py(0), rr = this.zoom * S / 2;
        if (c && c.canvas && g.drawImage) {
            g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
            g.drawImage(c.canvas, x0 - rr, y0 - rr, rr * 2, rr * 2);
            // Whole realm in view: every dune at once is noise, so the ground
            // steps back behind the marks. Zoomed in, it comes forward.
            const veil = 0.42 * Math.max(0, 1 - (this.zoom - 1) / 1.6);
            if (veil > 0.01) {
                g.globalAlpha = veil; g.fillStyle = VEIL[this.realm] || VEIL.cold;
                g.beginPath(); g.arc(x0, y0, rr, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
            }
        }
        // The rim: a hairline and compass ticks every 15 degrees.
        g.beginPath(); g.arc(x0, y0, rr - 1.5 * u, 0, Math.PI * 2);
        g.lineWidth = 1.5 * u; g.strokeStyle = "rgba(206, 226, 240, 0.5)"; g.stroke();
        g.beginPath();
        for (let i = 0; i < 24; i++) {
            const a = i * Math.PI / 12, l = (i % 6 === 0 ? 13 : 6) * u;
            g.moveTo(x0 + Math.cos(a) * (rr - 2 * u), y0 + Math.sin(a) * (rr - 2 * u));
            g.lineTo(x0 + Math.cos(a) * (rr - 2 * u - l), y0 + Math.sin(a) * (rr - 2 * u - l));
        }
        g.lineWidth = 1.2 * u; g.stroke();
        this._drawLines(g, u);
    }

    /** The glide lines as wake strokes, and each trial's course. */
    _drawLines(g, u) {
        if (this.realm !== this._live()) return;
        const L = this.ctx.living, ride = L && L.ride;
        if (g.setLineDash) g.setLineDash([]);
        g.lineCap = g.lineJoin = "round";
        if (ride && ride.ready && ride.ln && ride.lx) {
            const n = ride.ln.length, per = (ride.lx.length / n) | 0;
            for (let pass = 0; pass < 2; pass++) {
                g.lineWidth = (pass ? 1.8 : 5) * u;
                g.strokeStyle = pass ? "rgba(190, 240, 255, 0.92)" : "rgba(8, 22, 34, 0.42)";
                for (let i = 0; i < n; i++) {
                    if (!ride.ln[i]) continue;
                    g.beginPath();
                    for (let k = 0; k < ride.ln[i]; k++) {
                        const x = this._px(ride.lx[i * per + k]), y = this._py(ride.lz[i * per + k]);
                        if (k) g.lineTo(x, y); else g.moveTo(x, y);
                    }
                    g.stroke();
                }
            }
        }
        const T = this.ctx.trials, tl = T && T._lines && (!this.ctx.mission || this.ctx.mission.known("trials")) ? T._lines[this.realm] : null;
        if (tl && g.setLineDash) {
            g.setLineDash([1 * u, 5 * u]);
            g.lineWidth = 2.2 * u; g.strokeStyle = "rgba(255, 217, 138, 0.8)";
            for (let i = 0; i < tl.length; i++) {
                const t = tl[i];
                if (!t || !t.gx) continue;
                g.beginPath();
                for (let k = 0; k < t.n; k++) {
                    const x = this._px(t.gx[k]), y = this._py(t.gz[k]);
                    if (k) g.lineTo(x, y); else g.moveTo(x, y);
                }
                g.stroke();
            }
            g.setLineDash([]);
        }
    }

    // ------------------------------------------------------------- the names

    /** Every mark, most important first (event-rate; allocates). */
    _ranked() {
        const m = this.markers, a = [];
        if (!m) return a;
        if (m.portal) a.push(m.portal);
        a.push(...m.bosses, ...m.shrines, ...m.places, ...m.bounties, ...m.trials, ...m.caches);
        const t = this._goalHere();
        const near = (q) => (t && Math.abs(q.x - t.x) + Math.abs(q.z - t.z) < 14 ? 0 : RANK[q.k]);
        a.sort((p, q) => near(p) - near(q));
        return a;
    }

    _goalHere() {
        const tr = this.ctx.questTracker, t = tr ? tr.target : null;
        return t && t.valid && t.realm === this.realm ? t : null;
    }

    /** Place names greedily: each on its first free side, or not at all. */
    _placeNames() {
        const g = this._mctx, out = this.names;
        out.length = 0;
        if (!g || !this.markers) return;
        const u = this._dpr, S = this._size * u, H = this._fontPx, all = this._ranked(), box = [];
        g.font = this._font;
        const wide = (t) => (g.measureText ? g.measureText(t).width : t.length * H * 0.5);
        const hit = (x, y, w, h) => {
            if (x < 4 * u || y < 4 * u || x + w > S - 4 * u || y + h > S - 4 * u) return true;
            for (let i = 0; i < box.length; i += 4) {
                if (x < box[i] + box[i + 2] && x + w > box[i] && y < box[i + 1] + box[i + 3] && y + h > box[i + 1]) return true;
            }
            return false;
        };
        const c = this.ctx.character;
        if (c && this.realm === this._live()) box.push(this._px(c.position.x) - 14 * u, this._py(c.position.z) - 14 * u, 28 * u, 28 * u);
        // The buttons' corner, and every mark's own body.
        box.push(S - 52 * u, S - 134 * u, 52 * u, 134 * u);
        for (let i = 0; i < all.length; i++) {
            const r = (all[i].k === "shrine" ? 9 : 6) * u;
            box.push(this._px(all[i].x) - r, this._py(all[i].z) - r, r * 2, r * 2);
        }
        const t = this._goalHere();
        if (t) box.push(this._px(t.x) - 11 * u, this._py(t.z) - 32 * u, 22 * u, 24 * u);
        for (let i = 0; i < all.length; i++) {
            const q = all[i];
            const goal = t && Math.abs(q.x - t.x) + Math.abs(q.z - t.z) < 14;
            if (!q.label || (!goal && this.zoom < SHOWN[q.k])) continue;
            const x = this._px(q.x), y = this._py(q.z), w = wide(q.label), r = 14 * u, h = H * 1.15;
            const at = [x - w / 2, y + r - 2 * u, x + r, y - h / 2, x - r - w, y - h / 2, x - w / 2, y - r - h];
            for (let k = 0; k < 8; k += 2) {
                if (hit(at[k], at[k + 1], w, h)) continue;
                box.push(at[k] - 3 * u, at[k + 1], w + 6 * u, h);
                out.push({ t: q.label, x: at[k], y: at[k + 1] + H * 0.92, k: q.k,
                    ink: goal ? "#ffeebc" : q.k === "shrine" ? (q.s ? "#ffffff" : "#d8e6f0") : q.k === "bounty" ? "#ffc0ae"
                        : q.k === "trial" ? "#ffe2a4" : "#e9e2d2" });
                break;
            }
        }
    }

    /** The mark nearest a stage point. @returns {any} */
    markAt(px, py) {
        const all = this._ranked(), k = 1 / this._dpr;
        let best = null, bd = PICK_PX * PICK_PX;
        for (let i = 0; i < all.length; i++) {
            const x = this._px(all[i].x) * k - px, y = this._py(all[i].z) * k - py;
            const d = (x * x + y * y) * (all[i].k === "shrine" ? 0.5 : 1);
            if (d < bd) { bd = d; best = all[i]; }
        }
        return best;
    }

    /** Point at a mark (null: at nothing) and say what it is. */
    _point(m) {
        if (m === this.hover) return;
        this.hover = m;
        this._stage.classList.toggle("hot", !!m);
        this._tip.classList.toggle("on", !!m);
        if (!m) return;
        this._tipB.textContent = m.label || KIND[m.k];
        const c = this.ctx.character;
        let s = m.k === "shrine" ? (m.s ? "Free. You can travel here" : m.held ? "Held by the Drift" : "Dormant shrine")
            : m.k === "trial" ? "Wake Trial, " + MEDAL_NAME[Math.min(3, m.s)]
                : m.k === "bounty" ? (m.s ? "Bounty" : "Bounty, claimed")
                    : m.k === "cache" ? (m.s ? "Relic cache" : "Relic cache, opened") : KIND[m.k];
        if (c && this.realm === this._live()) {
            s += "  ·  " + Math.round(Math.hypot(m.x - c.position.x, m.z - c.position.z)) + " m away";
        }
        this._tipI.textContent = s;
        const k = 1 / this._dpr, x = this._px(m.x) * k, y = this._py(m.z) * k, right = x > this._size - 250, low = y > this._size - 80;
        this._tip.style.transform = "translate(" + Math.round(x + (right ? -18 : 18)) + "px," + Math.round(y + (low ? -14 : 14)) +
            "px)" + (right ? " translateX(-100%)" : "") + (low ? " translateY(-100%)" : "");
    }

    _wirePointer() {
        const st = this._stage;
        const at = (e) => {
            const r = st.getBoundingClientRect();
            return [(e.clientX - r.left) * (this._size / (r.width || this._size)), (e.clientY - r.top) * (this._size / (r.height || this._size))];
        };
        const spread = () => {
            const [a, b] = [...this._touches.values()];
            return [Math.hypot(a[0] - b[0], a[1] - b[1]), (a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        };
        st.addEventListener("wheel", (e) => {
            if (e.preventDefault) e.preventDefault();
            const p = at(e);
            this._point(null);
            this.zoomAt(e.deltaY < 0 ? 1.25 : 0.8, p[0], p[1]);
        }, { passive: false });
        st.addEventListener("pointerdown", (e) => {
            if (e.target && e.target.closest && e.target.closest(".dwm-view")) return;
            const p = at(e);
            this._touches.set(e.pointerId, p);
            this._dragged = false;
            this._drag = [p[0], p[1], this.cx, this.cz];
            if (this._touches.size === 2) this._pinch = spread()[0];
            if (st.setPointerCapture) try { st.setPointerCapture(e.pointerId); } catch { /* gone already */ }
        });
        st.addEventListener("pointermove", (e) => {
            const p = at(e), T = this._touches;
            if (T.has(e.pointerId)) {
                T.set(e.pointerId, p);
                if (T.size === 2) {
                    const s = spread();
                    this._dragged = true;
                    if (this._pinch > 0 && s[0] > 0) this.zoomAt(s[0] / this._pinch, s[1], s[2]);
                    this._pinch = s[0];
                    return;
                }
                const D = this._drag;
                if (!D) return;
                const dx = p[0] - D[0], dy = p[1] - D[1];
                if (!this._dragged && dx * dx + dy * dy < 36) return;
                this._dragged = true;
                st.classList.add("drag");
                this._point(null);
                const m = this._R() * 2 / (this._size * this.zoom);
                this._setView(this.zoom, D[2] - dx * m, D[3] - dy * m);
                this._redraw();
                return;
            }
            this._point(this.markAt(p[0], p[1]));
        });
        const up = (e) => {
            this._touches.delete(e.pointerId);
            st.classList.remove("drag");
            // One finger left of two: go on from where it is.
            const rest = [...this._touches.values()][0];
            this._drag = rest ? [rest[0], rest[1], this.cx, this.cz] : null;
        };
        st.addEventListener("pointerup", up);
        st.addEventListener("pointercancel", up);
        st.addEventListener("pointerleave", () => { if (!this._drag) this._point(null); });
    }

    /**
     * The marker table for the shown realm (event-rate; list() calls
     * allocate). Every entry: {k: kind, x, z, s: state, label, id}.
     */
    _buildMarkers() {
        const ctx = this.ctx;
        const realm = this.realm;
        const live = realm === this._live();
        const P = ctx.progression;
        const m = { realm, shrines: [], caches: [], trials: [], bounties: [], bosses: [], places: [], portal: null, counts: {} };
        const LM = ctx.landmarks;
        if (LM && LM.instances) {
            for (let i = 0; i < LM.instances.length; i++) {
                const l = LM.instances[i];
                if (l.realm === realm) m.places.push({ k: l.wonder ? "wonder" : "place", x: l.x, z: l.z, s: 1, label: l.label, id: l.type });
            }
        }
        const pos = ctx.shrine && ctx.shrine.positions ? ctx.shrine.positions : [];
        let lit = 0;
        const holds = ctx.strongholds && ctx.strongholds.list ? ctx.strongholds.list(realm) : null;
        for (let i = 0; i < pos.length; i++) {
            const p = pos[i];
            const on = P && P.isShrineLit ? P.isShrineLit(realm, p.id) : false;
            if (on) lit++;
            const r = STORY.shrines && STORY.shrines[realm] ? STORY.shrines[realm][p.id] : null;
            const h = holds && holds.find((q) => q.id === p.id);
            m.shrines.push({ k: "shrine", x: p.x, z: p.z, s: on ? 1 : 0, label: h ? h.name : r ? r.name : p.id, id: p.id, held: !!h && !on });
        }
        const C = ctx.caches;
        let seen = 0, opened = 0;
        // [M10 FACE] what the rider has not been told of is not on the chart.
        const told = (k) => !ctx.mission || !ctx.mission.known || ctx.mission.known(k);
        if (told("caches") && C && C.list) {
            const L = C.list(realm);
            for (let i = 0; i < L.length; i++) {
                if (L[i].opened) opened++;
                if (!L[i].discovered && !L[i].opened) continue;
                seen++;
                m.caches.push({ k: "cache", x: L[i].x, z: L[i].z, s: L[i].opened ? 0 : 1,
                    label: L[i].landmark || "", id: String(L[i].site) });
            }
        }
        const T = ctx.trials;
        if (told("trials") && T && T.list) {
            const L = T.list(realm);
            for (let i = 0; i < L.length; i++) {
                if (!L[i].built || L[i].x === null) continue;
                m.trials.push({ k: "trial", x: L[i].x, z: L[i].z, s: L[i].medal | 0, label: L[i].name, id: L[i].id });
            }
        }
        const Bn = ctx.bounties;
        const known = !P || !P.isShrineLit || P.isShrineLit(realm, SPAWN);
        if (told("bounties") && Bn && Bn.list && known) {
            const L = Bn.list(realm);
            for (let i = 0; i < L.length; i++) {
                if (L[i].x === null) continue;
                m.bounties.push({ k: "bounty", x: L[i].x, z: L[i].z, s: L[i].killed ? 0 : 1, label: L[i].name, id: L[i].id });
            }
        }
        const Bo = ctx.bosses;
        if (live && Bo && typeof Bo.armedArena === "function") {
            const kinds = ["mini", "realm"];
            for (let i = 0; i < 2; i++) {
                if (!Bo.armedArena(kinds[i])) continue;
                const st = Bo.stats;
                m.bosses.push({ k: "boss", x: Bo.ax, z: Bo.az, s: 1, label: st && st.name ? st.name : "Arena", id: kinds[i] });
            }
        }
        const G = ctx.portal;
        if (live && G && G.isOpen) m.portal = { k: "portal", x: G.x, z: G.z, s: 1, label: "Portal", id: "portal" };
        m.counts = { lit, shrines: pos.length, cachesSeen: seen, cachesOpened: opened,
            trials: m.trials.length, bounties: m.bounties.length, bosses: m.bosses.length, portal: !!m.portal };
        this.markers = m;
        this.stats.builds++;
        this._writeLegend();
    }

    /** The goal's distance, kept live while the map is open. */
    _goalDist() {
        const t = this._goalHere(), c = this.ctx.character, el = this._goalEl;
        if (!t || !c || !el || this.realm !== this._live()) return;
        const m = Math.round(Math.hypot(t.x - c.position.x, t.z - c.position.z));
        if (m !== this._goalM) { this._goalM = m; el.textContent = m + " m"; }
    }

    _writeLegend() {
        const m = this.markers;
        const c = m.counts;
        const live = m.realm === this._live();
        const row = (g, label, n, none) => '<div class="dwm-leg' + (none ? " none" : "") + '">' + g + "<span>" + esc(label) + "</span>" +
            (n !== undefined ? "<b>" + esc(n) + "</b>" : "") + "</div>";
        let medals = 0, left = 0;
        for (let i = 0; i < m.trials.length; i++) if (m.trials[i].s > 0) medals++;
        for (let i = 0; i < m.bounties.length; i++) if (m.bounties[i].s) left++;
        const M = this.ctx.mission, V = M && M.view, holds = V && this.ctx.strongholds ? this.ctx.strongholds.list(m.realm) : null;
        let h = "";
        if (holds) {
            // The one job of the land, as a list: what is yours, what is not, what is next.
            h += '<div class="dwm-h">Strongholds, ' + holds.filter((q) => q.state === "free").length + " of " + holds.length + ' taken</div><div class="fx-holds">';
            const next = live && V.id ? V.id.split(".").pop() : "";
            for (const q of holds) {
                h += '<div class="' + (q.state === "free" ? "free" : q.id === next ? "now" : "") + '"><i></i>' + esc(q.name) + "<em>" +
                    (q.state === "free" ? "Yours" : q.id === next ? "Next" : "Held") + "</em></div>";
            }
            h += "</div>";
        }
        const told = (k) => !M || !M.known || M.known(k);
        if (!holds || told("caches") || told("trials") || c.bosses || c.portal) h += '<div class="dwm-h">In this land</div>';
        if (!holds) h += row(GLYPH.lit, "Shrines awakened", c.lit + " / " + c.shrines);
        if (told("trials")) h += c.trials ? row(GLYPH.trial, "Wake Trials with a medal", medals + " / " + c.trials) : row(GLYPH.trial, "Wake Trials", "none seen", true);
        if (told("bounties")) h += c.bounties ? row(GLYPH.bounty, "Bounties left", left + " / " + c.bounties)
            : row(GLYPH.bounty, "Bounties", "wake the first shrine", true);
        if (told("caches")) h += c.cachesSeen ? row(GLYPH.cache, "Relic caches opened", c.cachesOpened + " / " + c.cachesSeen + " seen")
            : row(GLYPH.cache, "Relic caches", "none seen", true);
        if (c.bosses) h += row(GLYPH.boss, "Warden's arena", "awake");
        if (c.portal) h += row(GLYPH.portal, "Portal", "open");
        h += '<div class="dwm-h">Marks</div>';
        if (live) h += row(GLYPH.you, "You");
        h += row(GLYPH.wp, "Your goal") + (holds ? "" : row(GLYPH.dormant, "Shrine still dormant")) + row(GLYPH.place, "Landmark");
        const ride = this.ctx.living && this.ctx.living.ride;
        if (live && ride && ride.ready && told("lines")) h += row(GLYPH.line, "Glide line: ride it for speed");
        this._legend.innerHTML = h;
        const tr = this.ctx.questTracker;
        const pin = tr ? tr.pin : null;
        const on = !!(pin && pin.on);
        // The goal: what the story asks, and how far.
        const t = this._goalHere();
        const says = (e) => (e && e.textContent ? e.textContent : "");
        const title = V && live ? V.title : tr ? says(tr._title) : "";
        const text = V && live ? V.why + " " + sayKeys(V.what).replace(/\.$/, "") + "." : tr ? says(tr._text) : "";
        this._goal.innerHTML = '<div class="dwm-h">Your goal</div>' + (title
            ? "<b>" + esc(title) + "</b>" + (text ? "<p>" + esc(text) + "</p>" : "") + (t && !on ? "<i><span>" + esc(t.label) + "</span><em></em></i>" : "")
            : '<div class="dw-empty">No task right now. Click any place on the chart to ride there.</div>');
        this._goalEl = this._goal.querySelector ? this._goal.querySelector("em") : null;
        this._goalM = -1;
        this._goalDist();
        this._markBox.classList.toggle("on", on);
        if (on) {
            this._markName.textContent = "Marked · " + pin.label;
            this._markSub.textContent = (pin.realm === this._live() ? "" : realmLabel(this.ctx, pin.realm) + " · ") +
                "The beacon and the compass lead there until you arrive.";
        }
    }

    /** World x, z -> canvas px in the current view. */
    _px(x) { return (((x - this.cx) * this.zoom / this._R()) * 0.5 + 0.5) * this._size * this._dpr; }
    _py(z) { return (((z - this.cz) * this.zoom / this._R()) * 0.5 + 0.5) * this._size * this._dpr; }

    /** Draw every marker + the rider (allocation-free). */
    _drawMarks() {
        const g = this._mctx;
        const m = this.markers;
        if (!g || !m) return;
        this.stats.draws++;
        const S = this._size * this._dpr;
        const u = this._dpr;
        g.clearRect(0, 0, S, S);
        const accent = realmAccent(this.ctx, m.realm);
        const tr = this.ctx.questTracker;
        const t = tr ? tr.target : null, goal = !!(t && t.valid && t.realm === m.realm);
        const c = this.ctx.character, here = !!c && m.realm === this._live();
        g.lineCap = "round";
        // The way there: a dashed line from the rider to the goal.
        if (goal && here && g.setLineDash) {
            const x0 = this._px(c.position.x), y0 = this._py(c.position.z), x1 = this._px(t.x), y1 = this._py(t.z);
            const l = Math.sqrt((x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0));
            if (l > 34 * u) {
                const ax = (x1 - x0) / l * 15 * u, ay = (y1 - y0) / l * 15 * u;
                g.beginPath(); g.moveTo(x0 + ax, y0 + ay); g.lineTo(x1 - ax * 0.7, y1 - ay * 0.7);
                g.lineWidth = 5 * u; g.strokeStyle = "rgba(6, 14, 22, 0.55)"; g.stroke();
                g.setLineDash(this._dash || (this._dash = [8 * u, 7 * u]));
                g.lineWidth = 2.4 * u; g.strokeStyle = t.pinned ? "#ffeeb0" : "#f2fbff"; g.stroke();
                g.setLineDash(NO_DASH);
            }
        }
        // Landmarks: standing stones, under everything that is a task.
        for (let i = 0; i < m.places.length; i++) {
            const l = m.places[i], k = (l.k === "wonder" ? 1.55 : 1) * u;
            const x = this._px(l.x), y = this._py(l.z);
            g.beginPath();
            g.moveTo(x - 6 * k, y + 5 * k); g.lineTo(x - 4 * k, y - 4 * k); g.lineTo(x - 1 * k, y + 5 * k);
            g.moveTo(x, y + 5 * k); g.lineTo(x + 2 * k, y - 8 * k); g.lineTo(x + 5 * k, y + 5 * k);
            g.closePath();
            g.lineWidth = 2.6 * u; g.strokeStyle = "rgba(8, 14, 20, 0.85)"; g.stroke();
            g.fillStyle = l.k === "wonder" ? "#f6e6bc" : "rgba(228, 222, 206, 0.92)"; g.fill();
        }
        // Caches.
        for (let i = 0; i < m.caches.length; i++) {
            const c = m.caches[i];
            const x = this._px(c.x), y = this._py(c.z);
            g.beginPath();
            g.arc(x, y, 4.5 * u, 0, Math.PI * 2);
            if (c.s) {
                g.fillStyle = "#ffde96"; g.fill();
                g.lineWidth = 1.4 * u; g.strokeStyle = "#281a08"; g.stroke();
            } else {
                g.lineWidth = 1.6 * u; g.strokeStyle = "rgba(255, 222, 150, 0.55)"; g.stroke();
            }
        }
        // Trials.
        for (let i = 0; i < m.trials.length; i++) {
            const t = m.trials[i];
            g.beginPath();
            g.arc(this._px(t.x), this._py(t.z), 7 * u, 0, Math.PI * 2);
            g.lineWidth = 2.6 * u; g.strokeStyle = MEDAL[Math.min(3, t.s)]; g.stroke();
        }
        // Bounties.
        for (let i = 0; i < m.bounties.length; i++) {
            const b = m.bounties[i];
            const x = this._px(b.x), y = this._py(b.z);
            g.beginPath();
            g.moveTo(x, y - 7 * u); g.lineTo(x + 7 * u, y); g.lineTo(x, y + 7 * u); g.lineTo(x - 7 * u, y);
            g.closePath();
            g.fillStyle = b.s ? "#ff6e50" : "rgba(150, 150, 150, 0.6)"; g.fill();
            if (b.s) { g.beginPath(); g.arc(x, y, 2 * u, 0, Math.PI * 2); g.fillStyle = "#1e0804"; g.fill(); }
        }
        // Boss arenas.
        for (let i = 0; i < m.bosses.length; i++) {
            const b = m.bosses[i];
            const x = this._px(b.x), y = this._py(b.z);
            g.beginPath(); g.arc(x, y, 11 * u, 0, Math.PI * 2);
            g.lineWidth = 2.4 * u; g.strokeStyle = "#ff8c5a"; g.stroke();
            g.beginPath(); g.arc(x, y, 3.5 * u, 0, Math.PI * 2); g.fillStyle = "#ff8c5a"; g.fill();
        }
        if (m.portal) {
            const x = this._px(m.portal.x), y = this._py(m.portal.z);
            g.beginPath(); g.ellipse(x, y, 6 * u, 10 * u, 0, 0, Math.PI * 2);
            g.lineWidth = 2.6 * u; g.strokeStyle = "#c8a6ff"; g.stroke();
        }
        // Shrines.
        for (let i = 0; i < m.shrines.length; i++) {
            const s = m.shrines[i];
            const x = this._px(s.x), y = this._py(s.z);
            g.beginPath();
            g.moveTo(x, y - 11 * u); g.lineTo(x + 8 * u, y); g.lineTo(x, y + 11 * u); g.lineTo(x - 8 * u, y);
            g.closePath();
            g.lineWidth = 4.5 * u; g.strokeStyle = "rgba(6, 14, 22, 0.8)"; g.stroke();
            g.fillStyle = s.s ? accent : s.held ? "#3a1518" : "rgba(10, 20, 30, 0.72)"; g.fill();
            g.lineWidth = (s.held ? 2.4 : 1.8) * u; g.strokeStyle = s.s ? "#ffffff" : s.held ? "#f0705c" : "#c6d8e6"; g.stroke();
        }
        // Names, already placed clear of the marks and of each other.
        g.font = this._font;
        g.textAlign = "left";
        g.lineWidth = 3.6 * u; g.strokeStyle = "rgba(6, 12, 18, 0.82)"; g.lineJoin = "round";
        for (let i = 0; i < this.names.length; i++) {
            const n = this.names[i];
            g.strokeText(n.t, n.x, n.y);
            g.fillStyle = n.ink; g.fillText(n.t, n.x, n.y);
        }
        const hv = this.hover;
        if (hv) {
            g.beginPath(); g.arc(this._px(hv.x), this._py(hv.z), 15 * u, 0, Math.PI * 2);
            g.lineWidth = 2 * u; g.strokeStyle = "#ffffff"; g.stroke();
        }
        // The tracked waypoint (pin or quest), this realm only.
        if (goal) {
            // A pin: the star rides 16 px above the point on a stem, so it
            // never hides the shrine (or pack, or gate) it marks.
            const x = this._px(t.x), y0 = this._py(t.z), y = y0 - 16 * u;
            g.beginPath();
            g.moveTo(x, y0); g.lineTo(x, y + 6 * u);
            g.lineWidth = 2 * u; g.strokeStyle = t.pinned ? "#ffeeb0" : "#ebfaff"; g.stroke();
            g.beginPath();
            for (let j = 0; j < 8; j++) {
                const a = j * (Math.PI / 4) - Math.PI / 2;
                const r = ((j & 1) ? 4 : 11) * u;
                if (j === 0) g.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
                else g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
            }
            g.closePath();
            g.fillStyle = t.pinned ? "#ffeeb0" : "#ebfaff"; g.fill();
            g.lineWidth = 1.6 * u; g.strokeStyle = "#06121a"; g.stroke();
        }
        // The rider: white on a dark halo, with the way he looks spread before him.
        if (here) {
            const x = this._px(c.position.x), y = this._py(c.position.z);
            const f = c.facing || 0;
            g.save();
            g.translate(x, y);
            // PORT FRAME (minimap.js): forward = (sin f, -cos f); canvas y = world z.
            g.rotate(Math.atan2(-Math.cos(f), Math.sin(f)) + Math.PI / 2);
            g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 36 * u, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5); g.closePath();
            g.fillStyle = "rgba(255, 255, 255, 0.20)"; g.fill();
            g.beginPath();
            g.moveTo(0, -14 * u); g.lineTo(9.5 * u, 10 * u); g.lineTo(0, 4.5 * u); g.lineTo(-9.5 * u, 10 * u);
            g.closePath();
            g.lineWidth = 5 * u; g.strokeStyle = "rgba(5, 11, 17, 0.9)"; g.stroke();
            g.fillStyle = "#ffffff"; g.fill();
            g.lineWidth = 1.6 * u; g.strokeStyle = accent; g.stroke();
            g.restore();
        }
    }

    /**
     * The shrine nearest a stage point (CSS px from the stage's top-left), if
     * within PICK_PX. @param {number} px @param {number} py
     * @returns {{realm:string, id:string}|null}
     */
    shrineAt(px, py) {
        const m = this.markers;
        if (!m) return null;
        let best = null, bd = PICK_PX * PICK_PX;
        for (let i = 0; i < m.shrines.length; i++) {
            const s = m.shrines[i];
            const x = this._px(s.x) / this._dpr - px, y = this._py(s.z) / this._dpr - py;
            if (x * x + y * y < bd) { bd = x * x + y * y; best = { realm: m.realm, id: s.id }; }
        }
        return best;
    }

    /** @param {MouseEvent} e */
    _click(e) {
        const t = /** @type {any} */ (e.target);
        if (!t || !t.closest) return;
        const rb = t.closest("[data-realm]");
        if (rb) { this.showRealm(rb.dataset.realm); return; }
        const a = t.closest("[data-act]");
        if (a && a.dataset.act === "unpin") { this.bus.emit("waypoint:pin", null); return; }
        if (a && (a.dataset.act === "in" || a.dataset.act === "out")) {
            this.zoomAt(a.dataset.act === "in" ? 1.6 : 0.625, this._size / 2, this._size / 2);
            return;
        }
        if (a && a.dataset.act === "me") { this.findMe(); return; }
        if (this._dragged) { this._dragged = false; return; }
        if (t === this._mc || t === this._tc || t === this._stage) {
            const r = this._stage.getBoundingClientRect();
            const px = (e.clientX - r.left) * (this._size / (r.width || this._size));
            const py = (e.clientY - r.top) * (this._size / (r.height || this._size));
            const hit = this.shrineAt(px, py);
            if (hit) { this.pinShrine(hit.realm, hit.id); return; }
            const m = this.markAt(px, py);
            if (m) this.pinMark(m);
            this._point(m);
            return;
        }
        if (t.classList && t.classList.contains("dwu-scrim")) this.close("click");
    }

    /** @param {KeyboardEvent} e */
    _key(e) {
        if (!this.isOpen || e.repeat) return;
        const c = e.code;
        if (c === "Escape" || c === "KeyM") { this.close(c === "Escape" ? "esc" : "key"); return; }
        if (c === "KeyJ") {
            this.close("journal");
            this.bus.emit("ui:open", { panel: "journal" });
            return;
        }
        if (c === "KeyC") { this.bus.emit("waypoint:pin", null); return; }
        const mid = this._size / 2;
        if (c === "Equal" || c === "NumpadAdd") { this.zoomAt(1.5, mid, mid); return; }
        if (c === "Minus" || c === "NumpadSubtract") { this.zoomAt(1 / 1.5, mid, mid); return; }
        if (c === "KeyF") { this.findMe(); return; }
        if (c === "Digit0") { this._setView(1, 0, 0); this._redraw(); return; }
        const d = /^Digit([1-3])$/.exec(c);
        if (d) this.showRealm(REALMS[+d[1] - 1]);
    }
}
