/**
 * MENUS WITH A CONTROLLER. Finds whatever menu is on top and turns d-pad,
 * stick and A/B into what that menu already understands: a button press for
 * DOM menus, the shipped keys for panels that run on keys, and a pointer for
 * the world map.
 */

const FOCUSABLE = "button:not([disabled]), input[type=range], input[type=checkbox], select";

const KEY_OF = {
    Escape: "Escape", Enter: "Enter", Space: " ", Backspace: "Backspace",
    ArrowUp: "ArrowUp", ArrowDown: "ArrowDown", ArrowLeft: "ArrowLeft", ArrowRight: "ArrowRight",
};

export function sendKey(code) {
    // From the body, not from window: then the menus' capture listeners run
    // first, as they do for a real key, and can keep it from the game. The
    // key-up keeps anything that did hear it from holding the key down.
    const init = { code, key: KEY_OF[code] || code.replace("Key", "").toLowerCase(), bubbles: true, cancelable: true };
    document.body.dispatchEvent(new KeyboardEvent("keydown", init));
    document.body.dispatchEvent(new KeyboardEvent("keyup", init));
}

const ARROW = { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight" };

function visible(el) {
    if (!el.getClientRects().length) return false;
    return getComputedStyle(el).visibility !== "hidden";
}

/**
 * Which way is the next item? Distance along the arrow first, sideways drift
 * counted double. Pure, so it is checked in Node.
 * @param {{x:number,y:number}[]} pts @returns {number} index or -1
 */
export function nextInDirection(pts, from, dir) {
    const a = pts[from];
    let best = -1, bs = Infinity;
    for (let i = 0; i < pts.length; i++) {
        if (i === from) continue;
        const dx = pts[i].x - a.x, dy = pts[i].y - a.y;
        const along = dir === "up" ? -dy : dir === "down" ? dy : dir === "left" ? -dx : dx;
        if (along < 4) continue;
        const across = dir === "up" || dir === "down" ? Math.abs(dx) : Math.abs(dy);
        const score = along + across * 2;
        if (score < bs) { bs = score; best = i; }
    }
    return best;
}

export class MenuNav {
    constructor() {
        this.focused = null;
        this.cursor = null;
        this.cx = 0;
        this.cy = 0;
        this._kind = "";
    }

    game() { return globalThis.SNOWFLOW || null; }

    /** The menu on top, or null while the game itself has the input. */
    surface() {
        const g = this.game();
        const shell = globalThis.FFG && globalThis.FFG.shell;
        if (shell && shell.ov && shell.ov.style.display !== "none" && shell.phase !== "playing") return "shell";
        if (!g || !g.ui) return null;
        if (g.ui.ending && g.ui.ending.active) return "ending";
        if (g.ui.introCard && g.ui.introCard.isOpen) return "intro";
        if (g.rewards.shrineMenu.isOpen) return "shrine";
        if (g.rewards.boonPick.isOpen) return "boon";
        const J = g.quests && g.quests.journeys;
        if (J && J.pick && J.pick.isOpen) return "journeypick";
        if (g.ui.journal.isOpen) return "journal";
        if (g.ui.worldMap.isOpen) return "map";
        return null;
    }

    /** @param {string} name a button name from core/gamepad.js */
    nav(name) {
        const kind = this.surface();
        if (name.startsWith("mark-")) {
            const g = this.game();
            const t = g && g.rewards && g.rewards.driftToast;
            const code = name === "mark-left" ? "KeyZ" : name === "mark-down" ? "KeyX" : name === "mark-right" ? "KeyC" : "";
            if (t && t.visible && code) sendKey(code);
            return;
        }
        if (kind === "shell") this._shell(name);
        // A stick still pushed forward from the ride must not skip the picture.
        else if (kind === "ending") { if (!ARROW[name]) sendKey(name === "back" || name === "start" ? "Escape" : "Space"); }
        else if (kind === "intro") { if (name === "ok" || name === "back" || name === "start") sendKey("Space"); }
        else if (kind === "shrine") this._shrine(name);
        else if (kind === "boon" || kind === "journeypick") this._boon(name);
        else if (kind === "journal") this._journal(name);
        else if (kind === "map") this._map(name);
    }

    _shrine(name) {
        const m = this.game().rewards.shrineMenu;
        if (ARROW[name]) sendKey(ARROW[name]);
        else if (name === "ok") sendKey("Enter");
        else if (name === "back") sendKey(m.zone === "pane" ? "Backspace" : "Escape");
        else if (name === "start" || name === "view") sendKey("Escape");
    }

    _boon(name) {
        if (ARROW[name]) sendKey(ARROW[name]);
        else if (name === "ok") sendKey("Enter");
        else if (name === "back" || name === "start") sendKey("Escape");
    }

    _journal(name) {
        if (ARROW[name]) sendKey(ARROW[name]);
        else if (name === "prev") sendKey("ArrowLeft");
        else if (name === "next") sendKey("ArrowRight");
        else if (name === "ok") { if (this.game().ui.journal.tab === "journeys") sendKey("KeyF"); }
        else if (name === "view") sendKey("KeyM");
        else if (name === "back" || name === "start") sendKey("Escape");
    }

    _map(name) {
        const m = this.game().ui.worldMap;
        if (ARROW[name]) {
            this._moveCursor(name === "left" ? -22 : name === "right" ? 22 : 0,
                name === "up" ? -22 : name === "down" ? 22 : 0);
        } else if (name === "ok") {
            const el = document.elementFromPoint(this.cx, this.cy);
            if (el) {
                el.dispatchEvent(new MouseEvent("click",
                    { bubbles: true, clientX: this.cx, clientY: this.cy }));
            }
        } else if (name === "prev" || name === "next") {
            const tabs = [...m.el.querySelectorAll("[data-realm]")];
            if (!tabs.length) return;
            const i = Math.max(0, tabs.findIndex((t) => t.classList.contains("cur")));
            tabs[(i + (name === "next" ? 1 : tabs.length - 1)) % tabs.length].click();
        } else if (name === "x") sendKey("KeyC");
        else if (name === "back" || name === "view" || name === "start") sendKey("Escape");
    }

    _stage() {
        const m = this.game().ui.worldMap;
        return m.el.querySelector(".dwm-stage").getBoundingClientRect();
    }

    _moveCursor(dx, dy) {
        const r = this._stage();
        this.cx = Math.min(r.right - 2, Math.max(r.left + 2, this.cx + dx));
        this.cy = Math.min(r.bottom - 2, Math.max(r.top + 2, this.cy + dy));
        this.cursor.style.transform = "translate(" + this.cx + "px," + this.cy + "px)";
    }

    /** Sticks in a menu: move the map pointer, scroll the journal. */
    stick(lx, ly, rx, ry, dt) {
        const kind = this.surface();
        if (kind === "map" && (lx || ly)) this._moveCursor(lx * 520 * dt, ly * 520 * dt);
        else if (ry) {
            const sel = kind === "journal" ? ".dwu-body" : kind === "shrine" ? ".dwr-pane" : "";
            const el = sel ? document.querySelector(sel) : null;
            if (el) el.scrollTop += ry * 700 * dt;
        }
    }

    _items() {
        const ov = globalThis.FFG.shell.ov;
        return [...ov.querySelectorAll(FOCUSABLE)].filter(visible);
    }

    focus(el) {
        if (this.focused === el) return;
        if (this.focused) this.focused.classList.remove("dw-focus");
        this.focused = el;
        if (!el) return;
        el.classList.add("dw-focus");
        el.scrollIntoView({ block: "nearest" });
    }

    _shell(name) {
        const shell = globalThis.FFG.shell;
        if (name === "back" || name === "start") {
            if (shell._sub) shell._back();
            else if (shell.phase === "paused") shell.resume();
            this.focus(null);
            this.sync();
            return;
        }
        const items = this._items();
        if (!items.length) return;
        if (!items.includes(this.focused)) { this.focus(items[0]); if (name !== "ok") return; }
        const el = this.focused;
        if (name === "ok") {
            if (el.type !== "range") el.click();
            this.sync();
            return;
        }
        if (el.type === "range" && (name === "left" || name === "right")) {
            const step = Math.max(Number(el.step) || 1, (el.max - el.min) / 20);
            el.value = String(Number(el.value) + (name === "right" ? step : -step));
            el.dispatchEvent(new Event("input", { bubbles: true }));
            return;
        }
        if (!ARROW[name]) return;
        const pts = items.map((b) => {
            const r = b.getBoundingClientRect();
            return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        });
        const i = nextInDirection(pts, items.indexOf(el), name);
        if (i >= 0) this.focus(items[i]);
    }

    /** Once a frame while a controller is in use: keep something picked. */
    sync(padInUse = true) {
        const kind = padInUse ? this.surface() : null;
        if (kind === "shell") {
            if (!this.focused || !this.focused.isConnected) {
                // A settings page rebuilds itself: stay on the tab just picked.
                const page = this.focused && this.focused.dataset.page;
                const items = this._items();
                this.focus((page && items.find((e) => e.dataset.page === page)) || items[0] || null);
            }
        } else if (this.focused) this.focus(null);
        const onMap = kind === "map";
        if (onMap && this._kind !== "map") {
            if (!this.cursor) {
                this.cursor = document.createElement("div");
                this.cursor.id = "dw-cursor";
                document.body.appendChild(this.cursor);
            }
            const r = this._stage();
            this.cx = r.left + r.width / 2;
            this.cy = r.top + r.height / 2;
            this._moveCursor(0, 0);
        }
        if (this.cursor) this.cursor.classList.toggle("on", onMap);
        this._kind = kind || "";
    }
}
