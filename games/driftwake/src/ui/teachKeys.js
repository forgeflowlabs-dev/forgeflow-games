/**
 * THE ONE PLACE A KEY'S NAME COMES FROM (lane STORY).
 *
 * Every lesson, prompt, level card and "skip" label asks `keyName(action)` at
 * the moment it is shown, so a rebound key, a controller button or a touch
 * button prints its own name. The names themselves live in core/bindings.js;
 * this file adds the story layer's words ("move", "arc", "skip") and one
 * override seam.
 *
 * ACTIONS: move run jump surf dodge bolt arc wave bloom spikes vortex lock
 * target interact journal map skip, plus any id core/bindings.js knows.
 *
 * "skip" (move the Echo along) is not a bound action: it is the first key of
 * SKIP_CODES the player has not put to other use, and never the interact key.
 */

import { labelFor, codeLabel, actionFor, device, onControlsChange } from "../core/bindings.js";

const ALIAS = {
    arc: "spell1", wave: "spell2", bloom: "spell3", spikes: "spell4", vortex: "spell5",
};

/** Internal spell id (input.spellPressed) -> action. */
export const SPELL_ACTION = { 6: "bolt", 7: "arc", 1: "wave", 3: "bloom", 4: "spikes", 5: "vortex" };

/** Keys the skip may live on, best first. */
export const SKIP_CODES = ["KeyX", "KeyT", "KeyR", "Enter"];

/** @type {((action: string) => string)|null} */
let _override = null;

/** Another lane may answer first; an empty answer falls through.
 *  @param {((action: string) => string)|null} fn */
export function setKeyNames(fn) { _override = typeof fn === "function" ? fn : null; }

/** The code the skip key is on right now. @returns {string} */
export function skipCode() {
    for (let i = 0; i < SKIP_CODES.length; i++) if (!actionFor(SKIP_CODES[i])) return SKIP_CODES[i];
    return "";
}

/** On a controller or a touch screen there is no spare button: the Use button
 *  moves the Echo along when nothing is in reach (ui/interact.js). */
export function skipIsInteract() { return device.kind !== "kbm"; }

/** What to print for an action now. @param {string} action @returns {string} */
export function keyName(action) {
    if (_override) {
        const s = _override(action);
        if (s) return s;
    }
    if (action === "skip") return skipIsInteract() ? labelFor("interact") : codeLabel(skipCode());
    if (action === "move") {
        if (device.kind !== "kbm") return labelFor("forward");
        const k = labelFor("forward") + labelFor("left") + labelFor("back") + labelFor("right");
        return k.length <= 4 ? k.split("").join(" ")
            : [labelFor("forward"), labelFor("left"), labelFor("back"), labelFor("right")].join(" ");
    }
    return labelFor(ALIAS[action] || action) || "";
}

/** Told when a label may have changed (a rebind, another device).
 *  @param {() => void} fn @returns {() => void} */
export function onKeyNames(fn) {
    return onControlsChange((what) => { if (what === "bind" || what === "device") fn(); });
}
