/** Everything of the interface that lives beside the shared modules [M10 FACE]: made once by main.js, ticked once a frame. */
import { GoalMarker } from "./goalMarker.js";
import { TaskMarks } from "./taskMarks.js";
import { measureHud } from "./hudRects.js";
import { MissionCards } from "./missionCards.js";
import { TitleScene } from "./titleScene.js";
import { dressShell } from "./frontDoor.js";
import { setUiAudio } from "./uiSound.js";

export class Face {
    /** @param {any} d mctx, audio, enterRealm, rig, character, terrain, sky, savedLand, notes, nameOf */
    constructor(d) {
        this.d = d; this.ctx = d.mctx;
        setUiAudio(d.audio);
        this.goal = new GoalMarker(d.mctx);
        this.tasks = new TaskMarks(d.mctx);
        this.cards = new MissionCards(d.mctx);
        this.title = new TitleScene({ rig: d.rig, character: d.character, terrain: d.terrain, sky: d.sky, meaning: d.mctx, enterRealm: d.enterRealm,
            getRealm: d.mctx.getRealm, savedLand: d.savedLand, reduced: () => matchMedia("(prefers-reduced-motion: reduce)").matches });
        // A fall used to be a zero in a corner and a jump to a stone.
        const f = this._fall = document.createElement("div");
        f.id = "fx-fall"; f.setAttribute("role", "status"); f.innerHTML = "<b>You fell</b><span></span>";
        document.body.appendChild(f); this._down = false; this._upT = 0;
        this._land = ""; this._calm = null; this._fight = null;
        d.mctx.face = this;
        this._pages();
    }

    /** Reading holds the world: nobody is struck down behind the map or the journal. */
    _pages() {
        const C = this.ctx, B = C.bus, reads = (p) => !!p && (p.panel === "map" || p.panel === "journal");
        if (!B || !B.on) return;
        let held = false;
        B.on("ui:open", (p) => { if (reads(p) && C.S && !C.S.freezeTime) held = C.S.freezeTime = true; });
        B.on("ui:close", (p) => {
            if (!held || !reads(p)) return;
            held = false;
            const sh = globalThis.FFG && globalThis.FFG.shell;      // a pause taken meanwhile keeps its own hold
            if (!sh || sh.phase === "playing") C.S.freezeTime = false;
        });
    }

    dress(shell) { dressShell(shell, { title: this.title, notes: this.d.notes, nameOf: this.d.nameOf, bus: this.ctx.bus, mission: () => this.ctx.mission && this.ctx.mission.view }); }

    /** Every frame, after the modules it reads. */
    update(dt) {
        const C = this.ctx, land = C.getRealm();
        // Until a land is on show, the page keeps the colours of the save (index.html).
        const T = this.title, live = (T.on && !T._busy) || C.input.locked;
        if (live && land !== this._land) { this._land = land; document.documentElement.dataset.land = land; }
        const c = C.character, fight = !!(C.stage && C.stage.combat);
        const calm = !fight && !!c && c.health >= c.healthMax * 0.995 && c.mana >= c.manaMax * 0.985;
        if (fight !== this._fight) { this._fight = fight; document.body.classList.toggle("fx-fight", fight); }
        if (calm !== this._calm) { this._calm = calm; document.body.classList.toggle("fx-calm", calm); }
        const down = !!(C.progression && C.progression.dead);
        if (down !== this._down) {
            this._down = down;
            if (down) { this._fall.lastChild.textContent = C.progression.camp ? "You wake outside the walls. Try again" : "The last anchor you touched calls you back"; this._fall.classList.add("on"); }
            else this._upT = 0.9;
        }
        if (this._upT > 0 && dt > 0) { this._upT -= dt; if (this._upT <= 0) this._fall.classList.remove("on"); }
        const held = !!(C.S && C.S.freezeTime);
        if (held !== this._held) { this._held = held; document.body.classList.toggle("fx-held", held); }
        measureHud(dt);
        this.tasks.update(dt);
        this.goal.update(dt);
        this.cards.update(dt);
    }
}
