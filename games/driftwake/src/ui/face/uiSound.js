/** Sounds the page listener (audio/watch.js) cannot hear by itself [M10 FACE]. A missing cue is silence, never an error. */
const CUE = { move: "ui_hover", press: "ui_confirm", deny: "ui_deny", open: "ui_open", card: "ui_open", done: "quest_done" };
let audio = null;
export function setUiAudio(a) { audio = a; }
/** @param {"move"|"press"|"deny"|"open"|"card"|"done"} k */
export function uiSound(k) {
    try { if (audio && audio.cues) audio.cues.play(CUE[k]); } catch (e) { /* silence */ }
}
