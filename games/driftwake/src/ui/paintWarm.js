/**
 * Paints the play screen once behind the loading screen.
 *
 * The browser builds its own drawing programs for shadows, gradients, rings and
 * blurs the first time a page uses each kind. The whole HUD appears in one
 * frame when play starts, and on a machine that has never seen the game that
 * froze the picture for 0.6 to 0.85 s (measured: the time is spent in the
 * browser's painter, none of it in the game). So copies of the HUD, in the
 * states play shows first, are drawn here at an opacity nobody can see, while
 * the shaders link. The copies are inert and are removed before the title.
 */

/** [root, its class while shown, [part, class] pairs that only appear later] */
const LOOKS = [
    ["#crosshair", "show active hit"],
    ["#spellbar", "show", [".sb-slot:nth-child(1)", "cast"], [".sb-slot:nth-child(2)", "cooling"]],
    ["#hud", "show"], ["#minimap", "show"], ["#dw-compass", "show"], ["#xphud", "show ding"],
    ["#floaters", "show", [".flt:nth-child(1) .flt-t", "run flt-normal"], [".flt:nth-child(2) .flt-t", "run flt-kill"]],
    ["#enemybars", "show", [".eb", "on tgt chill brittle break"], [".bossbar", "on"]],
    ["#hurtfx", "show", [".hfx-tick", "run"]],
    ["#dw-tracker", "show prog flash"], ["#dw-banner", "show"], ["#dw-toasts", "show"], ["#dw-hints", "show"],
    ["#dw-dialogue", "show", [".dl-text span", "on"]], ["#dw-prompt", "show"], ["#dw-flow", "on hit"],
    ["#dw-lesson", "show urgent"], ["#dw-level", "show"], ["#lockret", "on"],
    ["#dw-scene", "open letter", [".sc-sub", "on"], [".sc-skip", "on"], [".sc-title", "on"]],
    ["#dw-act", "show"], ["#dw-boss", "cine"], ["#dw-veil", "on"],
];
/** Pools hold dozens of equal children; two of a kind paint the same. */
const POOL_KEEP = 2;
/** Frames the copies stay up. */
const FRAMES = 8;
const NEEDS_TEXT = /title|text|name|kick|who|sub|rew|val|count|flt-t|press|dist/;

/** @returns {() => void} call it to take the copies away */
export function paintWarm() {
    if (typeof document === "undefined" || !document.body) return () => {};
    const box = document.createElement("div");
    box.setAttribute("aria-hidden", "true");
    // Over the loading screen, because what lies under an opaque layer is not drawn.
    box.style.cssText = "position:fixed;inset:0;z-index:2147483000;opacity:.004;pointer-events:none;overflow:hidden";
    for (const [root, cls, ...parts] of LOOKS) {
        const src = document.querySelector(root);
        if (!src) continue;
        const el = /** @type {HTMLElement} */ (src.cloneNode(true));
        el.classList.add(...cls.split(" "));
        if (root === "#floaters" || root === "#enemybars") {
            const kids = [...el.children].filter((c) => !c.classList.contains("bossbar"));
            for (let i = POOL_KEEP; i < kids.length; i++) kids[i].remove();
            for (const k of kids) k.style.transform = "translate(50vw, 50vh)";
        }
        for (const [part, c] of parts) for (const p of el.querySelectorAll(part)) p.classList.add(...c.split(" "));
        for (const leaf of el.querySelectorAll("*")) {
            if (!leaf.firstChild && NEEDS_TEXT.test(String(leaf.getAttribute("class") || ""))) leaf.textContent = "0";
        }
        box.appendChild(el);
    }
    document.body.appendChild(box);
    // Parts that fade in later are still see-through: a see-through part is not painted.
    for (const e of box.querySelectorAll("*")) {
        if (getComputedStyle(e).opacity === "0") /** @type {HTMLElement} */ (e).style.opacity = "1";
    }
    // Drawn once is enough: left up, its animations repaint it all through the linking.
    let n = 0;
    const tick = () => { if (++n < FRAMES) requestAnimationFrame(tick); else box.remove(); };
    requestAnimationFrame(tick);
    return () => { n = FRAMES; box.remove(); };
}
