/**
 * THE FRONT DOOR [M10 FACE]: title, pause, settings and how to play, drawn in
 * this game's own look. runtime/ffg_shell.js is shared by other games, so it
 * keeps its rules (phases, storage, music, the restart flag) and only its pages
 * are replaced, on this one shell.
 */
import { sayKeys } from "../../core/bindings.js";
import { uiSound } from "./uiSound.js";

const CHAPTER = { cold: [1, "The Cold"], sand: [2, "The Sand"], ash: [3, "The Ash"] };
const div = (cls, text) => { const e = document.createElement("div"); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const cap = (t) => t[0].toUpperCase() + t.slice(1);

/** "2 h 05 min" @param {number} s */
export function playedFor(s) {
    const m = Math.max(1, Math.round((+s || 0) / 60)), h = Math.floor(m / 60);
    return h > 0 ? h + " h " + String(m % 60).padStart(2, "0") + " min" : m + " min";
}

/** What Continue says about a save (pure). @param {any} b the blob @param {(realm:string,id:string)=>string} nameOf */
export function saveCard(b, nameOf) {
    if (!b) return null;
    const land = b.pos && CHAPTER[b.pos.realm] ? b.pos.realm : "cold";
    const lit = b.shrinesLit && Array.isArray(b.shrinesLit[land]) ? b.shrinesLit[land] : [];
    const last = lit.length ? lit[lit.length - 1] : "";
    return { land, chapter: CHAPTER[land][0], title: CHAPTER[land][1], free: Math.min(7, lit.length), level: b.level | 0,
        place: last ? nameOf(land, last) || "" : "", time: playedFor(b.playTime) };
}

export function readSaveCard(nameOf) {
    try { return saveCard(JSON.parse(localStorage.getItem("driftwake_save") || "null"), nameOf); } catch (e) { return null; }
}

/**
 * @param {any} shell the FFG shell @param {{title:any, notes:Record<string,string>, nameOf:(r:string,i:string)=>string,
 *   mission:()=>any, bus:any}} d
 */
export function dressShell(shell, d) {
    const FFG = globalThis.FFG, o = shell.o;
    shell.ov.classList.add("fx");
    const key = (label, fn, cls) => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "fx-key" + (cls ? " " + cls : ""); b.textContent = label;
        b.onclick = () => fn(b);
        return b;
    };
    // Arrow keys and Enter work without a mouse.
    window.addEventListener("keydown", (e) => {
        if (shell.phase === "playing" || shell.ov.style.display === "none" || (e.code !== "ArrowDown" && e.code !== "ArrowUp")) return;
        const a = document.activeElement;
        if (a && a.type === "range") return;
        const all = [...shell.ov.querySelectorAll("button, input")].filter((b) => b.offsetParent !== null);
        if (!all.length) return;
        e.preventDefault();
        all[(all.indexOf(a) + (e.code === "ArrowDown" ? 1 : all.length - 1) + (a && all.includes(a) ? 0 : e.code === "ArrowDown" ? 0 : 1)) % all.length].focus();
        uiSound("move");
    });
    const wake = () => div("fx-wake");
    const page = (title) => {
        shell.ov.innerHTML = ""; shell._sub = true;
        const p = div("fx-page fx-slab"), h = document.createElement("h2");
        h.textContent = title; p.append(h, wake());
        shell.ov.appendChild(p);
        return p;
    };
    const back = () => key("Back", () => shell._back(), "back");
    const begin = async (cont) => {
        if (shell._leaving) return;
        shell._leaving = true;
        try { await d.title.leave(cont); } finally { shell._leaving = false; }
        shell.hide(); shell.phase = "playing"; shell._playMusic();
        if (cont) o.onContinue(shell.difficulty); else o.onPlay(shell.difficulty);
    };

    shell.menu = function () {
        shell.phase = "menu"; shell._sub = false; shell.ov.dataset.ended = ""; shell.ov.innerHTML = "";
        shell.ov.classList.remove("paused");
        const f = div("fx-front"), logo = div("fx-logo");
        logo.setAttribute("role", "img"); logo.setAttribute("aria-label", "Driftwake");
        f.append(logo, wake());
        const c = o.canContinue && o.canContinue() ? readSaveCard(d.nameOf) : null;
        if (c) {
            const b = key("Continue", () => begin(true), "go fx-run"), s = document.createElement("small"), pips = document.createElement("span");
            pips.className = "fx-pips";
            for (let i = 0; i < 7; i++) { const p = document.createElement("i"); if (i < c.free) p.className = "lit"; pips.appendChild(p); }
            s.append("Chapter " + c.chapter + ": " + c.title + (c.place ? ", near " + c.place : ""), document.createElement("br"), pips,
                c.free + " of 7 anchors free. Level " + c.level + ". " + c.time + " played");
            b.appendChild(s);
            f.appendChild(b);
        }
        const warn = div("fx-warn");
        let asked = false;
        f.append(key(c ? "New journey" : "Play", () => {
            if (c && !asked) { asked = true; warn.textContent = "This erases the journey you have saved. Press again to start over."; uiSound("deny"); return; }
            begin(false);
        }, c ? "" : "go"), warn);
        const duo = div("fx-duo");
        if (o.howTo) duo.appendChild(key("How to play", () => shell.tutorial()));
        duo.appendChild(key("Settings", () => shell.settings()));
        f.appendChild(duo);
        const row = div("fx-row", "Difficulty"), note = div("fx-note");
        const mark = () => { for (const b of row.querySelectorAll("button")) { const on = b.dataset.diff === shell.difficulty; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); } note.textContent = d.notes[shell.difficulty] || ""; };
        for (const n of o.difficulties || []) { const b = key(cap(n), () => { shell.difficulty = n; mark(); }); b.dataset.diff = n; row.appendChild(b); }
        f.append(row, note); mark();
        shell.ov.appendChild(f);
        shell._show();
        d.title.enter();
        const first = f.querySelector("button");
        if (first && !document.body.classList.contains("dw-touch")) first.focus({ preventScroll: true });
        // "New journey" from pause reloads the page and starts at once.
        let rst = null;
        try { rst = sessionStorage.getItem("ffg_restart"); sessionStorage.removeItem("ffg_restart"); } catch (e) { /* no storage */ }
        if (rst) { if ((o.difficulties || []).includes(rst)) shell.difficulty = rst; begin(false); }
    };

    shell._pauseView = function () {
        shell.ov.innerHTML = ""; shell._sub = false;
        shell.ov.classList.add("paused");
        const f = div("fx-front pause"), h = document.createElement("h2"), V = d.mission && d.mission();
        h.textContent = "Paused"; f.append(h, wake());
        if (V && V.title) {
            const j = div("fx-job"), b = document.createElement("b"), p = document.createElement("p"), i = document.createElement("i");
            b.textContent = V.title; p.textContent = V.why; i.textContent = sayKeys(V.what).replace(/\.$/, "") + (V.chapter ? ". " + V.done + " of 7 anchors free" : "");
            j.append(b, p, i); f.appendChild(j);
        }
        f.appendChild(key("Resume", () => shell.resume(), "go"));
        f.appendChild(key("Settings", () => shell.settings()));
        if (o.howTo) f.appendChild(key("How to play", () => shell.tutorial()));
        const saved = o.canContinue && o.canContinue();
        let asked = false;
        f.appendChild(key(saved ? "New journey" : "Restart", (b) => {
            if (saved && !asked) { asked = true; b.textContent = "Erase this journey and start over?"; uiSound("deny"); return; }
            try { sessionStorage.setItem("ffg_restart", shell.difficulty || "1"); } catch (e) { /* no storage */ }
            location.reload();
        }));
        f.appendChild(key("Quit to title", () => { try { sessionStorage.removeItem("ffg_restart"); } catch (e) { /* no storage */ } location.reload(); }));
        shell.ov.appendChild(f);
        shell._show();
    };

    shell.tutorial = function () {
        const p = page("How to play"), s = div("fx-scroll"), g = div("fx-how");
        for (const r of o.howTo || []) { const c = div(), b = document.createElement("b"), t = document.createElement("p"); b.textContent = r.h; t.innerHTML = r.p; c.append(b, t); g.appendChild(c); }
        s.appendChild(g); p.append(s, back()); shell._show();
    };

    const slide = (label, v, fn) => {
        const l = document.createElement("label"), t = document.createElement("span"), n = document.createElement("span"), i = document.createElement("input");
        l.className = "fx-slide"; const w = document.createElement("b"); w.textContent = label; n.textContent = Math.round(v * 100) + "%"; t.append(w, n);
        i.type = "range"; i.min = "0"; i.max = "100"; i.value = String(Math.round(v * 100));
        i.style.setProperty("--v", i.value + "%");
        i.oninput = () => { n.textContent = i.value + "%"; i.style.setProperty("--v", i.value + "%"); fn(+i.value / 100); };
        l.append(t, i); return l;
    };
    shell.settings = function (which) {
        which = which || "sound";
        const p = page("Settings"), tabs = div("fx-tabs"), s = div("fx-scroll ac-panel");
        for (const [id, label] of [["sound", "Sound and picture"], ["comfort", "Comfort"], ["controls", "Controls"]]) {
            const b = key(label, () => shell.settings(id), id === which ? "on" : ""); b.dataset.page = id; tabs.appendChild(b);
        }
        p.append(tabs, s);
        if (which !== "sound" && FFG.accessPanel) FFG.accessPanel(which, s);
        else {
            s.append(slide("Everything", FFG.master != null ? FFG.master : 1, (v) => { if (typeof o.onMasterVolume === "function") o.onMasterVolume(v); else if (FFG.setMaster) FFG.setMaster(v); }),
                slide("Music", shell.musicVolume, (v) => { shell.musicVolume = v; if (shell._music) shell._music.volume = v; if (o.onMusicVolume) o.onMusicVolume(v); shell._persist(); }),
                slide("Sounds", shell.sfxVolume, (v) => { shell.sfxVolume = v; FFG.sfxVolume = v; shell._persist(); }));
            const row = div("fx-row", "Picture");
            const mark = () => { for (const b of row.querySelectorAll("button")) b.classList.toggle("on", b.dataset.q === shell.quality); };
            for (const q of o.qualities || []) {
                const b = key(q === "performance" ? "Fastest" : cap(q), () => { shell.quality = q; if (FFG.applyQuality) FFG.applyQuality(q); shell._persist(); mark(); });
                b.dataset.q = q; b.style.padding = "13px 16px"; row.appendChild(b);
            }
            row.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;align-items:center"; mark(); s.appendChild(row);
        }
        p.appendChild(back()); shell._show();
    };
}
