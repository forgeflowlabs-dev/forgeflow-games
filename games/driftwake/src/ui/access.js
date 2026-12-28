/**
 * CONTROLS AND COMFORT, wired into the running game.
 *
 * Owns the controller, the touch layout and the player's comfort settings, and
 * keeps the on-screen prompts naming whatever was touched last. Everything runs
 * from `pollInput` (once a frame) so src/main.js only has to start it.
 */

import { input, addSource } from "../core/input.js";
import {
    options, setOption, device, setDevice, onControlsChange, labelFor, PAD_LABELS,
    ACTIONS, codesOf,
} from "../core/bindings.js";
import { S, set } from "../core/settings.js";
import { Gamepads } from "../core/gamepad.js";
import { TouchControls, isTouchDevice } from "../core/touch.js";
import { MenuNav, sendKey } from "./accessNav.js";
import { accessPanel } from "./accessPanel.js";
import { anyModalOpen } from "./boonPick.js";

const SPELL_ACTION = { 6: "bolt", 7: "spell1", 1: "spell2", 3: "spell3", 4: "spell4", 5: "spell5" };

/**
 * HUD size. 100% is the authored size (smallest text 12 px) up to 1280x720 and
 * grows with the window from there. Pure, checked in Node.
 */
export function hudScale(w, h, userScale) {
    const grow = Math.max(1, Math.min(2, Math.min(w / 1280, h / 720)));
    return Math.round(grow * userScale * 1000) / 1000;
}

export function initControls() {
    const nav = new MenuNav();
    const body = document.body;
    const touchy = isTouchDevice();
    let touch = null;
    let rotateHeld = false;
    let tick = 0;
    let applied = false;
    let lastSurface = null;

    const g = () => globalThis.SNOWFLOW || null;
    const shell = () => (globalThis.FFG ? globalThis.FFG.shell : null);
    /** The run is on screen with nothing over it. */
    const inPlay = () => {
        const s = shell();
        return (!s || s.phase === "playing") && !input.panel && !anyModalOpen() && !nav.surface();
    };
    const pause = () => { const s = shell(); if (s) s.togglePause(); };

    const pads = new Gamepads({
        mode: () => (inPlay() ? "game" : "menu"),
        nav: (n) => nav.nav(n),
        stick: (lx, ly, rx, ry, dt) => nav.stick(lx, ly, rx, ry, dt),
        pause,
        game: g,
    });

    if (touchy) {
        body.classList.add("dw-touch");
        setDevice("touch");
        touch = new TouchControls({ pause });
    }

    // Journal and Map open under the finger. The click the browser makes when it
    // lifts then lands on the new page: it changed the tab, or marked a place.
    if (touchy) {
        let onPlay = false;
        window.addEventListener("pointerdown", (e) => {
            onPlay = !!(e.target && e.target.closest && e.target.closest("#dw-touch, #spellbar"));
        }, true);
        window.addEventListener("click", (e) => {
            if (!onPlay || !e.isTrusted) return;
            onPlay = false;
            e.preventDefault();
            e.stopImmediatePropagation();
        }, true);
    }

    // A finger has no Esc: panels get a Close button, the ending takes a tap.
    const close = document.createElement("button");
    close.id = "dw-close";
    close.type = "button";
    close.textContent = "Close";
    close.addEventListener("click", () => sendKey("Escape"));
    body.appendChild(close);
    window.addEventListener("pointerdown", (e) => {
        if (e.pointerType === "touch" && nav.surface() === "ending") sendKey("Space");
    }, true);

    const rotate = document.createElement("div");
    rotate.id = "dw-rotate";
    rotate.innerHTML = "<div><i></i><b>Turn your phone sideways</b><span>The drift is wide.</span></div>";
    body.appendChild(rotate);

    // ------------------------------------------------------------- settings
    const apply = (what) => {
        const game = g();
        if (!what || what === "uiScale") {
            document.documentElement.style.setProperty("--dw-ui",
                String(hudScale(innerWidth, innerHeight, options.uiScale)));
        }
        if (!what || what === "contrast") body.classList.toggle("dw-contrast", options.contrast);
        if (!what || what === "lowFlash") {
            body.classList.toggle("dw-lowflash", options.lowFlash);
            // Spell light is the other thing that strobes.
            if (options.lowFlash) set("spellLight", 0.45);
            else if (what === "lowFlash") set("spellLight", 1);
        }
        if (!what || what === "master") {
            const FFG = globalThis.FFG || (globalThis.FFG = {});
            FFG.master = options.master;
            window.dispatchEvent(new CustomEvent("masterchange", { detail: { volume: options.master } }));
        }
        if (game && game.arenaFx && (!what || what === "colourSafe")) {
            game.arenaFx.hazardFx.setPatternSafe(options.colourSafe);
        }
        if (what === "surfToggle") input.surf = false;
        if (!what || what === "bind" || what === "device") prompts();
    };
    onControlsChange(apply);
    window.addEventListener("resize", () => apply("uiScale"));

    // ------------------------------------------------------- what is in use
    let touchedAt = -1e9;
    window.addEventListener("touchstart", () => { touchedAt = performance.now(); setDevice("touch"); }, { capture: true, passive: true });
    // the mouse events a browser makes up follow the finger LEAVING, however long it was down
    window.addEventListener("touchend", () => { touchedAt = performance.now(); }, { capture: true, passive: true });
    const kbm = () => { if (performance.now() - touchedAt > 900) setDevice("kbm"); };
    window.addEventListener("pointermove", (e) => {
        if (e.pointerType === "mouse" && (e.movementX || e.movementY)) kbm();
    }, true);
    window.addEventListener("mousedown", (e) => { if (e.isTrusted) kbm(); }, true);
    window.addEventListener("keydown", (e) => {
        if (!e.isTrusted) return;
        kbm();
        nav.focus(null);
    }, true);

    // -------------------------------------------------------------- prompts
    const setText = (sel, text) => {
        for (const e of document.querySelectorAll(sel)) {
            if (e.textContent !== text) e.textContent = text;
        }
    };
    /** A footer that names keys, swapped for one that names pad buttons. */
    const foot = (sel, padText) => {
        for (const e of document.querySelectorAll(sel)) {
            if (e.dataset.kbm === undefined) e.dataset.kbm = e.textContent;
            const want = device.kind === "pad" ? padText
                : device.kind === "touch" ? "Tap to choose" : e.dataset.kbm;
            if (e.textContent !== want) e.textContent = want;
        }
    };
    let hintKey = "";
    let shippedHint = null;
    /** Keyboard and mouse with the shipped keys: nothing needs renaming. */
    const asShipped = () => device.kind === "kbm" &&
        ACTIONS.every((a) => a.def.every((c, i) => codesOf(a.id)[i] === c));
    let stale = false;
    function prompts() {
        stale = !asShipped();
        // The shrine prompt and the Echo's skip key name themselves
        // (ui/teachKeys.js); the cache prompt and the story lines do not yet.
        const use = labelFor("interact");
        setText("#wa-prompt .wa-key", use);
        for (const slot of document.querySelectorAll("#spellbar .sb-slot")) {
            const act = SPELL_ACTION[slot.dataset.spell];
            const b = act && slot.querySelector(".sb-bind");
            if (!b) continue;
            const t = device.kind === "touch" && act === "bolt" ? "" : labelFor(act);
            if (b.textContent !== t) b.textContent = t;
        }
        foot("#dw-map .dwu-foot", "Stick moves the pointer · A mark · LB RB realm · X clear · B close");
        foot(".dwu-card .dwu-foot:not(#dw-map .dwu-foot)", "LB RB tabs · stick scrolls · View map · B close");
        foot("#dw-shrine .dwr-foot", "D-pad move · A choose · B back");
        foot("#dw-boonpick .dwr-foot", "D-pad choose · A take it · B decide later");
        foot("#dw-journeypick .dwr-foot", "D-pad choose · A take it · B think about it first");
        for (const e of document.querySelectorAll("#dw-intro .in-skip")) {
            const want = device.kind === "pad" ? "Press " + PAD_LABELS.jump
                : device.kind === "touch" ? "Tap to go on" : "Press any key";
            if (e.textContent !== want) e.textContent = want;
        }
        // Some story lines are written for the shipped keys: say what is set.
        for (const h of document.querySelectorAll(".dw-hint, #dw-tracker .qt-text")) {
            if (h.textContent !== h.dwShown) h.dwRaw = h.textContent;
            const want = h.dwRaw
                .replace(/\bRMB\b/g, labelFor("surf"))
                .replace(/\bLMB\b/g, labelFor("bolt"))
                .replace(/^1 — /, labelFor("spell1") + " — ")
                .replace(/^J — Journal, M — Map, E — Interact$/,
                    labelFor("journal") + " — Journal, " + labelFor("map") + " — Map, " + use + " — Interact");
            if (h.textContent !== want) h.textContent = want;
            h.dwShown = want;
        }
        // The journal prints quest lines too; swap text only, keep its markup.
        const book = document.getElementById("dw-journal");
        if (book) {
            const walk = document.createTreeWalker(book, 4 /* text */);
            for (let t = walk.nextNode(); t; t = walk.nextNode()) {
                if (t.nodeValue !== t.dwShown) t.dwRaw = t.nodeValue;
                const want = t.dwRaw.replace(/\bRMB\b/g, labelFor("surf")).replace(/\bLMB\b/g, labelFor("bolt"));
                if (t.nodeValue !== want) t.nodeValue = want;
                t.dwShown = want;
            }
        }
        const hint = document.getElementById("hint");
        if (!hint) return;
        if (shippedHint === null) shippedHint = hint.innerHTML;
        if (asShipped()) {
            if (hintKey !== "") { hintKey = ""; hint.innerHTML = shippedHint; }
            return;
        }
        const L = labelFor;
        const move = device.kind === "kbm"
            ? ["forward", "left", "back", "right"].map(L).join("") + " move · mouse look"
            : device.kind === "pad" ? "left stick move · right stick look" : "left side move · right side look";
        const text = [move, L("bolt") + " bolt", L("surf") + " surf", L("jump") + " jump",
            L("dodge") + " dodge", L("lock") + " lock on", L("interact") + " interact",
            L("map") + " map", L("journal") + " journal",
            device.kind === "pad" ? "start pause" : device.kind === "touch" ? "menu pause" : "esc pause"].join("  ·  ");
        if (text !== hintKey) { hintKey = text; hint.textContent = text; }
    }

    // ------------------------------------------------------------ per frame
    const frame = () => {
        const game = g();
        if (!game) return;
        if (!applied) {
            applied = true;
            apply();
            game.bus.on("hint", () => queueMicrotask(prompts));
        }
        const s = shell();
        const playing = !s || s.phase === "playing";
        const clear = playing && !input.panel && !anyModalOpen();

        // HUD and crosshair show while the pointer is "captured". A pad or a
        // finger has no pointer lock, so it is captured while they are in use.
        const virtual = device.kind !== "kbm" && clear;
        if (virtual !== input.virtualLock || (virtual && !input.locked)) {
            input.virtualLock = virtual;
            input.locked = virtual || !!document.pointerLockElement;
        }
        if (touch) {
            const upright = innerHeight > innerWidth;
            const block = upright && playing && s !== null && !anyModalOpen() && !input.panel;
            if (block && !rotateHeld && !S.freezeTime) { rotateHeld = true; S.freezeTime = true; }
            else if (!block && rotateHeld) {
                rotateHeld = false;
                if (playing && !anyModalOpen()) S.freezeTime = false;
            }
            rotate.classList.toggle("on", upright && (block || !playing));
            rotate.classList.toggle("soft", !block);
            touch.show(device.kind === "touch" && inPlay() && !upright);
            const k = nav.surface();
            close.classList.toggle("on", k === "shrine" || k === "boon" || k === "journeypick" || k === "journal" || k === "map");
        }
        body.classList.toggle("dw-playing", playing);
        body.classList.toggle("dw-pad", device.kind === "pad");
        nav.sync(device.kind === "pad");
        // Elements made after the last change still carry the shipped names.
        const up = nav.surface();
        if (stale && (up !== lastSurface || tick++ % 20 === 0)) prompts();
        lastSurface = up;
    };
    pads.start();
    addSource(frame);

    const FFG = globalThis.FFG || (globalThis.FFG = {});
    FFG.accessPanel = accessPanel;
    FFG.master = options.master;
    FFG.setMaster = (v) => setOption("master", v);
    /** For How to Play: the buttons of the thing in the player's hands. */
    FFG.controlsHelp = () => {
        if (device.kind === "kbm") return "";
        if (device.kind === "touch") {
            return "Left side of the screen moves you, the right side turns the view. " +
                "The round buttons bolt, jump, dodge, surf, lock on and use.";
        }
        return "";   // ui/howTo.js prints the pad's own buttons in every row
    };

    return { pads, nav, get touch() { return touch; }, apply, prompts };
}
