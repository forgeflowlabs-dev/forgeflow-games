/**
 * WHERE THE INTERFACE ALREADY IS [M10 CLEAR]: the boxes of the panels on show,
 * so that a mark over the world can step out from under them. Measured three
 * times a second, never in the frame that moves them.
 */
const BOX = ["#dw-tracker", "#dw-compass", "#dw-dialogue", "#dw-act", "#dw-prompt", "#fx-card", "#minimap", "#hud", "#spellbar", ".dw-hint", ".st-card", "#enemybars .bossbar",
    "#dw-touch .tc-top", '#dw-touch [data-act="bolt"]', '#dw-touch [data-act="surf"]', '#dw-touch [data-act="dodge"]', '#dw-touch [data-act="jump"]', '#dw-touch [data-act="lock"]', '#dw-touch [data-act="interact"]'];
const EVERY_S = 0.3, MOST = BOX.length;

/** Four numbers a box: left, top, right, bottom. */
export const HUD = { r: new Float32Array(MOST * 4), n: 0, t: 0, rev: 0, ui: 1 };

/** @param {number} dt real seconds */
export function measureHud(dt) {
    HUD.t -= dt;
    if (HUD.t > 0) return;
    HUD.t = EVERY_S; HUD.n = 0;
    HUD.ui = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--dw-ui")) || 1;   // larger text, larger marks
    for (let i = 0; i < MOST; i++) {
        const e = document.querySelector(BOX[i]);
        if (!e) continue;
        const s = getComputedStyle(e);
        if (s.display === "none" || s.visibility === "hidden" || +s.opacity < 0.08) continue;
        const b = e.getBoundingClientRect();
        if (b.width < 8 || b.height < 8 || b.width > innerWidth * 0.9 && b.height > innerHeight * 0.6) continue;
        const o = HUD.n++ * 4;
        HUD.r[o] = b.left; HUD.r[o + 1] = b.top; HUD.r[o + 2] = b.right; HUD.r[o + 3] = b.bottom;
    }
    HUD.rev++;
}

function clear(x, y, r, n, hw, up, dn) {
    for (let i = 0; i < n; i++) { const k = i * 4; if (x > r[k] - hw && x < r[k + 2] + hw && y > r[k + 1] - dn && y < r[k + 3] + up) return false; }
    return true;
}

/**
 * Move a mark to the nearest free place beside the boxes (pure; `o` is changed
 * in place). The mark reaches `hw` to each side, `up` above its point and `dn`
 * below it. Box edges are the only places looked at, so it slides along them.
 * @param {{x:number,y:number}} o @param {ArrayLike<number>} r @param {number} n
 */
export function pushOut(o, r, n, hw, up, dn, w, h) {
    if (clear(o.x, o.y, r, n, hw, up, dn)) return o;
    let bx = o.x, by = o.y, bd = Infinity;
    for (let i = -1; i < n * 2; i++) {
        const x = i < 0 ? o.x : i & 1 ? Math.ceil(r[(i >> 1) * 4 + 2] + hw) : Math.floor(r[(i >> 1) * 4] - hw);
        if (i >= 0 && (x < hw || x > w - hw)) continue;
        for (let j = -1; j < n * 2; j++) {
            const y = j < 0 ? o.y : j & 1 ? Math.ceil(r[(j >> 1) * 4 + 3] + up) : Math.floor(r[(j >> 1) * 4 + 1] - dn);
            if (j >= 0 && (y < up || y > h - dn)) continue;
            const d = (x - o.x) * (x - o.x) + (y - o.y) * (y - o.y);
            if (d < bd && clear(x, y, r, n, hw, up, dn)) { bd = d; bx = x; by = y; }
        }
    }
    o.x = bx; o.y = by;
    return o;
}
