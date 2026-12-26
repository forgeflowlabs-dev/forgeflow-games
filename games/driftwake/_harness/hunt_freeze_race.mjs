// hunt_freeze_race.mjs -- lane HUNT repro: the boon pick (a modal) and the
// ending (a panel) each save/restore S.freezeTime on their OWN, so when they
// overlap out of order the world runs under the open boon pick and, after both
// close, time stays FROZEN with no menu up.
//
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/hunt_freeze_race.mjs
//
// REAL: ui/boonPick.js (BoonPick.update's open gate: anyModalOpen / shell /
// overlay -- NOT input.panel; modalOpen/modalClose's _freezeBefore),
// ui/ending.js (start -> S.freezeTime = true, _finish -> restores ITS
// _freezeBefore), progression/boons.js (the pending offer), core/input.js
// (initInput + the panel stack's capture listener), quests/events.js.
// STUB: the DOM (node_dom_shim), FFG.shell {phase:'playing'}, flat terrain.
// The frame below is main.js's order for the pieces involved: game dt is 0
// under S.freezeTime (main.js:1105); quests.update (which emits
// 'ending:begin' on the ash.6 touch, questSystem.js:581/609) runs BEFORE
// boonPick.update (main.js:1281 vs :1291). The trigger frame is the one in
// which the queued offer's 1.5 s game-time delay runs out on the same frame
// the ending begins (e.g. the last Warden falls and the ring-closure gate,
// raised on the arena centre, lands the player on the Cold spawn shrine within
// 1.5 s of game time).
import { installDom } from "./node_dom_shim.mjs";
const dom = installDom();
const THREE = await import("three");
const { bus } = await import("../src/quests/events.js");
const { input, initInput } = await import("../src/core/input.js");
const { S } = await import("../src/core/settings.js");
const { Boons } = await import("../src/progression/boons.js");
const { BoonPick, anyModalOpen } = await import("../src/ui/boonPick.js");
const { Ending } = await import("../src/ui/ending.js");

globalThis.FFG = { shell: { phase: "playing" } };
initInput(dom.canvas, {});
dom.lock();
const progression = { save() {}, boons: [] };
const ctx = { S, bus, progression, getRealm: () => "cold" };
const boons = new Boons(ctx);
const pick = new BoonPick(ctx);
const ending = new Ending({ S, bus, rig: { yaw: 0, camera: new THREE.PerspectiveCamera() },
    shrine: { positions: [{ x: 5, z: 5.5 }] }, terrain: { heightAt() { return 0; } },
    character: { position: new THREE.Vector3() }, progression, input });

S.freezeTime = false;
const DT = 1 / 60;
// The last Warden's first kill (bossEncounters emits it, boons.js offers).
bus.emit("boss:killed", { realm: "ash", kind: "realm", key: "x", name: "Volcanic Plate Knight", first: true });
// Run frames until the queued offer is ONE frame short of opening.
let frames = 0;
while (pick._queue.length && pick._queue[0].t > DT && frames < 500) { pick.update(DT); frames++; }
// Float steps leave t ~ DT + epsilon; pin it to half a frame so THIS is the
// frame on which the 1.5 s delay runs out (the alignment the race needs).
pick._queue[0].t = DT * 0.5;
const log = (at) => console.log(JSON.stringify({ at, freezeTime: S.freezeTime, boonPickOpen: pick.isOpen,
    anyModalOpen: anyModalOpen(), endingPhase: ending.phase, panel: input.panel }));
log("after " + frames + " frames: offer queued, " + pick._queue[0].t.toFixed(4) + " s left");

// THE FRAME: dt computed at frame start (not frozen yet) ...
{
    const dt = S.freezeTime ? 0 : DT;
    // quests.update(dt): ash.6 completes -> 'ending:begin'
    bus.emit("ending:begin", { echoId: "echo.ash.6", lines: ["a", "b", "c"] });
    // ... boonPick.update(dt) later in the SAME frame
    pick.update(dt);
}
log("same frame: ending began, then boonPick.update ran");
// Next frames: frozen.
for (let i = 0; i < 5; i++) pick.update(S.freezeTime ? 0 : DT);
// The player presses Esc: the panel stack hands it to the ending (top panel).
dom.key("Escape");
log("Esc (ending skipped) -- the boon pick is still open");
const worldRunsUnderModal = S.freezeTime === false && anyModalOpen();
// The player takes a boon with 1.
dom.key("Digit1");
log("Digit1 (boon chosen, modal closed)");
const stuck = S.freezeTime === true && !anyModalOpen() && !input.panel && ending.phase === "idle";
console.log("VERDICT " + (worldRunsUnderModal && stuck
    ? "BUG: the world ran with the boon pick still open (freezeTime false under a modal), and after both closed S.freezeTime is stuck TRUE with no modal, no panel and no shell pause"
    : "not reproduced"));
process.exit(0);
