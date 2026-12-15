// Thronedrift — ONLINE DUEL lobby screen (mixed into HUD.prototype).
import { CLASSES } from "../data/abilities.js";
import { ARENAS } from "../data/arenas.js";
import { SFX } from "../core/audio.js";
import { save } from "../core/util.js";

const GOLD = "#e8b83a";
const frame = `background:rgba(16,8,26,0.92);border:2px solid ${GOLD};border-radius:14px;box-shadow:0 0 18px rgba(122,77,207,.45),inset 0 0 24px rgba(122,77,207,.18);color:#f2e8d8;`;
const btn = (col = GOLD, on = true) => `${frame}min-height:48px;display:inline-flex;align-items:center;justify-content:center;padding:8px 22px;font-size:15px;font-weight:900;cursor:pointer;border-color:${on ? col : "rgba(232,184,58,.3)"};color:${on ? col : "#8a7aa8"};`;

export function installOnlineUI(HUD) {
  const P = HUD.prototype;

  P.showOnline = function () {
    this._stopLobby && this._stopLobby();
    if (this._online) { this._online.close(); this._online = null; }
    const L = this._onl = this._onl || { classId: save.get("net_class", "warrior"), arenaIdx: Math.floor(Math.random() * ARENAS.length), code: "" };
    L.status = "idle"; L.info = {};
    this._renderOnline();
  };

  P._renderOnline = function () {
    const L = this._onl, st = L.status, info = L.info || {};
    const idle = st === "idle" || st === "error" || st === "timeout";
    const chips = Object.entries(CLASSES).map(([id, c]) => `
      <div class="ol-cls" data-cls="${id}" style="${btn(c.uiColor, L.classId === id)}padding:6px 16px;font-size:14px;${idle ? "" : "pointer-events:none;opacity:.6"}">${c.portrait} ${c.name}</div>`).join("");
    const statusText = {
      connecting: "Connecting to the game server\u2026",
      searching: "Searching for an opponent\u2026 (up to 60 seconds)",
      waiting: `Room created. Tell your friend this code, then wait here.`,
      joining: `Joining room ${L.code}\u2026`,
      matched: `Opponent found${info.opp ? ": <b>" + info.opp + "</b>" : ""} \u2014 starting\u2026`,
      error: info.text, timeout: info.text,
    }[st] || "";
    const codeBox = st === "waiting" ? `<div style="font-size:56px;font-weight:900;letter-spacing:12px;color:#7dff9a;margin:10px 0;font-family:Consolas,monospace;text-shadow:0 0 18px rgba(125,255,154,.5)">${info.code}</div>` : "";
    const cancel = !idle ? `<div id="ol-cancel" style="${btn("#ff8a8a")}margin-top:14px">CANCEL</div>` : "";
    this._menu(`
      <div style="${frame}width:min(600px,94vw);padding:22px 26px;text-align:center;position:relative;z-index:2;max-height:92vh;overflow-y:auto">
        <div style="font-size:30px;font-weight:900;color:#ff9ab0;font-family:Georgia,serif">\uD83C\uDF10 ONLINE DUEL</div>
        <div style="font-size:12px;color:#8a7aa8;margin-top:2px">1v1 \u00B7 best of 5 \u00B7 real player vs real player \u00B7 you only take damage your own screen agrees with</div>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:14px">${chips}</div>
        ${idle ? `
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:16px">
          <div id="ol-quick" style="${btn("#7dff9a")}">\u26A1 QUICK MATCH</div>
          <div id="ol-create" style="${btn()}">\uD83D\uDD12 CREATE ROOM</div>
        </div>
        <div style="display:flex;gap:8px;justify-content:center;align-items:center;margin-top:12px">
          <input id="ol-code" maxlength="4" placeholder="CODE" value="${L.code}" autocomplete="off" autocapitalize="characters" spellcheck="false"
            style="width:120px;height:48px;font-size:22px;font-weight:900;letter-spacing:6px;text-align:center;text-transform:uppercase;border-radius:10px;border:2px solid ${GOLD};background:#120a1e;color:#fff;font-family:Consolas,monospace">
          <div id="ol-join" style="${btn("#7dbaff")}">JOIN FRIEND</div>
        </div>` : ""}
        ${codeBox}
        <div style="font-size:14px;margin-top:14px;min-height:20px;color:${st === "error" || st === "timeout" ? "#ff9a8a" : "#cbbfe0"}">${statusText}</div>
        ${cancel}
        ${idle ? `<div id="ol-back" style="${btn("#cbbfe0", false)}margin-top:14px;font-size:13px">\u2190 BACK</div>` : ""}
      </div>`);
    const M = this.layerMenu;
    for (const c of M.querySelectorAll(".ol-cls")) c.onclick = () => { L.classId = c.dataset.cls; save.set("net_class", L.classId); SFX.play("ui"); this._renderOnline(); };
    const go = (kind) => {
      SFX.unlock && SFX.unlock(); SFX.play("ui_big");
      const code = (M.querySelector("#ol-code") || {}).value || "";
      L.code = code.toUpperCase();
      if (kind === "join" && L.code.length < 4) { L.status = "error"; L.info = { text: "Enter the 4-letter room code your friend gave you." }; this._renderOnline(); return; }
      const s = this._online = this.cb.makeOnline({
        state: (state, i) => { if (state === "playing") { this._online = s; return; } L.status = state; L.info = i || {}; if (this.layerMenu.style.display !== "none") this._renderOnline(); },
      });
      const local = { classId: L.classId };
      if (kind === "quick") s.quick(local, L.arenaIdx);
      else if (kind === "create") s.create(local, L.arenaIdx);
      else s.join(local, L.code);
    };
    const q = M.querySelector("#ol-quick"); if (q) q.onclick = () => go("quick");
    const c = M.querySelector("#ol-create"); if (c) c.onclick = () => go("create");
    const j = M.querySelector("#ol-join"); if (j) j.onclick = () => go("join");
    const cx = M.querySelector("#ol-cancel"); if (cx) cx.onclick = () => { SFX.play("ui"); if (this._online) this._online.close(); this._online = null; this.showOnline(); };
    const bk = M.querySelector("#ol-back"); if (bk) bk.onclick = () => { SFX.play("ui"); this.showVersusModes(); };
    const inp = M.querySelector("#ol-code"); if (inp) inp.oninput = () => { inp.value = inp.value.toUpperCase().replace(/[^A-Z]/g, ""); L.code = inp.value; };
  };
}
