/**
 * The spell toolbar — six slots along the bottom edge, one per spell, with
 * live keybinds (owner remap 2026-08-08: LMB is the primary BOLT, key 1 holds
 * the Stream, keys 2-5 are Wave / Bloom / Spikes / Vortex).
 *
 * Same construction rules as `ui/crosshair.js`, and deliberately the same
 * frost identity: DOM + CSS only, nothing in the render path; POLLED, not
 * subscribed — `update()` runs once per frame from `main.js`, every DOM
 * write gated behind a cached value, so a steady frame costs a few property
 * reads. The cast flash restarts a CSS animation on the cast EDGE only.
 *
 * States, all CSS classes on the slots:
 *   #spellbar.show   visible — pointer locked, no shell menu, no panel
 *   .sb-slot.held    the Stream while LMB is down: accent glow + charge sheen
 *   .sb-slot.cast    ~340 ms flash, retriggered on that spell's cast edge
 *
 * VISUAL PARITY: '#spellbar' joins '#crosshair' and '#hint' in the harness
 * chrome-hider list (`_harness/shoot.py`), and like the crosshair it can only
 * show under pointer lock, which an automated page never holds.
 */

import { ensureTheme } from "./theme.js";
import { input } from "../core/input.js";

/** Flash duration, ms. Matches the CSS animation. */
const FLASH_MS = 340;

/**
 * Slot order on screen. `id` is the INTERNAL spell id (never remapped);
 * `bind` is the label the player reads. Glyphs are inline SVG strokes.
 */
/**
 * Realm-palette name key per internal spell id — the slot tooltips take the
 * live realm's fiction names (`REALM_PALETTE.*.names`), so cold's LMB reads
 * "Rime Arc" (the frost-arc redesign) while sand's reads "Fulgurite Dart".
 */
const NAME_KEY = { 6: "lmb", 7: "arc", 1: "wave", 3: "bloom",
                   4: "spikes", 5: "vortex" };

/** Spell -> its Art slot (progression/arts.js). */
const ART_KEY = { 6: "bolt", 1: "wave", 3: "bloom", 4: "spikes", 5: "vortex" };

const SLOTS = [
    // The primary bolt (internal id 6). Cooldown 0 and mana 0, so it is
    // deliberately absent from the cooldown-wipe loop below — a wipe on a
    // spell that never cools would strobe at 2.2 Hz forever.
    { id: 6, bind: "LMB", name: "bolt",
      glyph: '<path d="M12 2.6l3.1 6.2v8.4L12 21.4l-3.1-4.2V8.8z"/>' +
             '<path d="M8.9 8.8h6.2"/>' },
    // The frost arc (owner 2026-08-12): a cast edge with a real cooldown,
    // so it wipes like keys 2-5. Realm name from the palette ("Rime Arc").
    { id: 7, bind: "1", name: "arc",
      glyph: '<path d="M4 16A10 8 0 0 1 20 16"/>' +
             '<path d="M7 13l-2 4M12 11v5M17 13l2 4"/>' },
    { id: 1, bind: "2", name: "wave",
      glyph: '<path d="M3 16C6 8 12 5 21 7c-5 1-8 4-9.5 9"/>' +
             '<path d="M5 19.5c4-1.8 8-2 12-.8"/>' },
    { id: 3, bind: "3", name: "bloom",
      glyph: '<circle cx="12" cy="12" r="3.2"/>' +
             '<path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3' +
             'M6 6l2.1 2.1M15.9 15.9L18 18M18 6l-2.1 2.1M8.1 15.9L6 18"/>' },
    { id: 4, bind: "4", name: "spikes",
      glyph: '<path d="M5 20L8 8l2.6 8L14 4l2.8 10L19 12l1 8z"/>' },
    { id: 5, bind: "5", name: "vortex",
      glyph: '<path d="M12 12c0-1.8 2.6-2 3.6-.6 1.3 1.8-.2 4.6-2.6 5' +
             '-3.4.6-6.3-2.4-6-6C7.4 6 11.6 3.8 15.4 5.4c2.9 1.2 4.6 4 4.3 7"/>' },
    // TEMPORARY realm portals (owner 2026-08-13): preview travel until the
    // boss-gated realm doors exist. Press again in that realm to return to
    // Cold. Remove this pair (and the input/main wiring) when real
    // progression travel ships.
    { id: 96, bind: "6", name: "sand portal",
      glyph: '<path d="M3 15c3-4 6-4 9 0s6 4 9 0"/>' +
             '<path d="M3 10c3-4 6-4 9 0s6 4 9 0" opacity="0.5"/>' },
    { id: 97, bind: "7", name: "ash portal",
      glyph: '<path d="M12 3c3 4 6 6.5 6 10a6 6 0 0 1-12 0c0-2 .8-3.6 2-5.4' +
             'C9.2 9.4 12 7 12 3z"/>' },
];

/** Column of each spell in assets/ui/face/icons.webp (six to a row, one row a land). */
export const ICON_COL = { 6: 0, 7: 1, 1: 2, 3: 3, 4: 4, 5: 5 };

/** Shape and place only; the look is in ui/face/face.css. */
const CSS = `
/* The two realm warps are a testing tool. */
body:not(.dw-test) #spellbar .sb-slot[data-spell="96"],
body:not(.dw-test) #spellbar .sb-slot[data-spell="97"] { display: none; }
#spellbar { position: fixed; left: 50%; transform: translateX(-50%); display: flex; z-index: 55; pointer-events: none; opacity: 0; }
.sb-slot { position: relative; }
.sb-slot svg { position: absolute; left: 50%; top: 50%; width: 30px; height: 30px; margin: -15px 0 0 -15px;
  fill: none; stroke: #f3ead8; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.sb-bind { position: absolute; }
.sb-cd { position: absolute; opacity: 0; transition: opacity 140ms ease; pointer-events: none; }
.sb-slot.cooling .sb-cd { opacity: 1; }
.sb-cds { position: absolute; left: 0; right: 0; top: 50%; transform: translateY(-52%); text-align: center; opacity: 0; transition: opacity 140ms ease; }
.sb-slot.cooling .sb-cds { opacity: 1; }
.sb-lock { position: absolute; left: 0; right: 0; text-align: center; display: none; }
.sb-slot.locked .sb-lock { display: block; }
`;

export class SpellBar {
    /**
     * @param {{ overlay?: { visible: boolean },
     *           spells?: { ribbon: { held: boolean } } }} [refs]
     */
    constructor(refs) {
        ensureTheme();
        const style = document.createElement("style");
        style.textContent = CSS;
        document.head.appendChild(style);

        const el = document.createElement("div");
        el.id = "spellbar";
        el.innerHTML = SLOTS.map((s) =>
            `<div class="sb-slot" data-spell="${s.id}">` +
            `<svg viewBox="0 0 24 24" aria-hidden="true">${s.glyph}</svg>` +
            `<div class="sb-pic"${s.id in ICON_COL ? ` style="background-position-x:${ICON_COL[s.id] * 20}%"` : " hidden"}></div>` +
            `<div class="sb-cd"></div><span class="sb-cds"></span>` +
            `<span class="sb-lock"></span>` +
            `<span class="sb-bind">${s.bind}</span></div>`
        ).join("");
        document.body.appendChild(el);
        this.el = el;

        /** @type {Record<number, HTMLElement>} slot elements by spell id. */
        this._slot = {};
        for (const div of el.children) {
            this._slot[+div.dataset.spell] = div;
        }

        this.overlay = refs?.overlay ?? null;
        this.spells = refs?.spells ?? null;

        this._show = false;
        this._held = false;
        /** Deadline of the running flash per spell id; 0 = none. The bolt (6)
         *  is here — it IS a cast edge. The stream (2) is not — it is a hold. */
        this._flashUntil = { 1: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
        /** Cached cooldown fraction + seconds text per spell id. NO 6: the
         *  bolt's cooldown is 0 (combatData SPELLS.LMB) and must never wipe. */
        this._cdFrac = { 1: -1, 3: -1, 4: -1, 5: -1 };
        this._cooling = { 1: 0, 3: 0, 4: 0, 5: 0 };
        this._cdText = { 1: "", 3: "", 4: "", 5: "" };
        /** @type {{unlocked: Set<number>, unlockLevelOf?: (id:number)=>number}|null} */
        this.progression = null;
        this._lockState = { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null };
        /** Last realm `names` row applied to the slot tooltips. The rows are
         *  frozen per realm, so a reference compare is the whole cache. */
        this._names = null;
        this._artRev = -1;
        // Static tooltips for the TEMP portal slots (not realm-named).
        if (this._slot[96]) this._slot[96].title = "TEMP portal: Sand realm (press again there to return to Cold)";
        if (this._slot[97]) this._slot[97].title = "TEMP portal: Ash realm (press again there to return to Cold)";
    }

    /** @param {{ overlay?: any, spells?: any }} refs @returns {void} */
    attach(refs) {
        if (refs.overlay) this.overlay = refs.overlay;
        if (refs.spells) this.spells = refs.spells;
    }

    /** One frame. Pure poll; allocates nothing. @returns {void} */
    update() {
        const shell = globalThis.FFG ? globalThis.FFG.shell : null;
        const shellUp = !!(shell && shell.phase !== "playing");
        const panelUp = !!(this.overlay && this.overlay.visible);
        const show = input.locked && !shellUp && !panelUp;
        if (show !== this._show) {
            this._show = show;
            this.el.classList.toggle("show", show);
        }

        // Tooltips carry the live realm's spell names (fiction layer only —
        // REALM_PALETTE.*.names). Rows are frozen, so this writes the DOM
        // exactly once per realm swap and allocates nothing on steady frames.
        const names = this.spells && this.spells.ctx && this.spells.ctx.realm
            ? this.spells.ctx.realm.names : null;
        const arts = this.spells ? this.spells.arts : null;
        const rev = arts ? arts.rev : 0;
        if (names && (names !== this._names || rev !== this._artRev)) {
            this._names = names;
            this._artRev = rev;
            for (const idStr in this._slot) {
                const nm = names[NAME_KEY[+idStr]];
                if (!nm) continue;
                // The taken Art rides on the tooltip of the spell it changes.
                const art = arts ? arts.chosen(ART_KEY[+idStr]) : null;
                this._slot[+idStr].title = art ? nm + "\n" + art.name + ": " + art.effect : nm;
            }
        }

        // Stream slot mirrors the ribbon hold (LMB), not the raw input, so
        // it agrees with what the spell system actually accepted.
        const held = !!(this.spells && this.spells.ribbon.held);
        if (held !== this._held) {
            this._held = held;
            // Slot 2 (the stream) left the bar 2026-08-12; the ribbon can
            // still be held through the harness pin, so guard the DOM.
            const s2 = this._slot[2];
            if (s2) s2.classList.toggle("held", held);
        }

        // Lock states (progression §7): cached; a ding re-renders at most 5.
        const prog = this.progression;
        if (prog && prog.unlocked) {
            for (const idStr in this._slot) {
                const id = +idStr;
                // The bolt is NEVER locked. It is the level-1 resource-neutral
                // filler (COMBAT_DESIGN §0 "Bolt + Wave at L1"), and
                // `progression.js`'s UNLOCK_LEVEL / save-load guard both stop
                // at id 5 — so its `unlocked` Set will not contain 6 and a
                // bare `has()` would render the primary attack greyed out
                // forever. `spellSystem.cast()` exempts id 6 from the same
                // gate for the same reason; see the note in its docblock.
                // 6 (bolt) AND 7 (arc) are the never-locked filler pair
                // (spellSystem.cast exempts both); 96/97 are the TEMP
                // realm portals — never locked either. Anything else
                // reads progression's live Set.
                const locked = (id === 6 || id === 7 || id >= 96)
                    ? false : !prog.unlocked.has(id);
                if (locked === this._lockState[id]) continue;
                this._lockState[id] = locked;
                const slot = this._slot[id];
                slot.classList.toggle("locked", locked);
                if (locked) {
                    const lv = prog.unlockLevelOf ? prog.unlockLevelOf(id) : "";
                    slot.querySelector(".sb-lock").textContent = lv === "" ? "" : "Lv " + lv;
                }
            }
        }

        // Cooldown wipes: fraction to 2 decimal places (sub-percent writes
        // are invisible), countdown in whole seconds.
        const sp = this.spells;
        if (sp && sp.cooldownFrac) {
            for (const idStr of ["1", "3", "4", "5"]) {
                const id = +idStr;
                const slot = this._slot[id];
                if (!slot) continue;
                const f = Math.round(sp.cooldownFrac(id) * 100) / 100;
                if (f !== this._cdFrac[id]) {
                    this._cdFrac[id] = f;
                    slot.style.setProperty("--cd", f);
                    const was = this._cooling[id];
                    slot.classList.toggle("cooling", f > 0);
                    // Ready again: one bright beat (edge only).
                    if (f > 0) { this._cooling[id] = 1; slot.classList.remove("ready"); }
                    else if (was) { this._cooling[id] = 0; slot.classList.add("ready"); }
                }
                const txt = f > 0 ? String(Math.ceil(sp.cooldownLeft(id))) : "";
                if (txt !== this._cdText[id]) {
                    this._cdText[id] = txt;
                    slot.querySelector(".sb-cds").textContent = txt;
                }
            }
        }

        // Cast flash on the edge. `spellPressed` carries the INTERNAL id and
        // is cleared by endFrame() after us — a keypress, not a per-frame cost.
        const id = input.spellPressed;
        if (id && this._slot[id]) {
            this._flashUntil[id] = performance.now() + FLASH_MS;
            const s = this._slot[id];
            s.classList.remove("cast");
            void s.offsetWidth;
            s.classList.add("cast");
        }
        for (const k in this._flashUntil) {
            const t = this._flashUntil[k];
            if (t !== 0 && performance.now() >= t) {
                this._flashUntil[k] = 0;
                this._slot[k].classList.remove("cast");
            }
        }
    }
}
