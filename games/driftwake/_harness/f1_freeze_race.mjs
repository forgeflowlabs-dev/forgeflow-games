// f1_freeze_race.mjs -- lane F1 proof for hunt bug 5 (boon pick vs ending
// freeze race). Same trigger frame as _harness/hunt_freeze_race.mjs (the
// queued offer's 1.5 s delay runs out on the frame 'ending:begin' fires,
// quests.update before boonPick.update), then played to the END: the pick
// must WAIT for the ending, open after it, and the clock must be released
// exactly once. Scenario B overlaps the two holders the other way round and
// closes them out of order (pick first, then the ending) to prove the shared
// counter is order-independent.
//
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/f1_freeze_race.mjs
//
// INVARIANT checked on every logged state: never "time running while a
// modal-like screen is up" (freezeTime false && anyModalOpen()), and at the
// end of each scenario: freezeTime false, no modal, no panel.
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
const sections = {};
const progression = { save() {}, boons: [], registerSaveSection(n, impl) { sections[n] = impl; impl.deserialize(undefined, { reason: "register", legacy: false }); return () => {}; } };
const ctx = { S, bus, progression, getRealm: () => "cold" };
const boons = new Boons(ctx);
const pick = new BoonPick(ctx);
const ending = new Ending({ S, bus, rig: { yaw: 0, camera: new THREE.PerspectiveCamera() },
    shrine: { positions: [{ x: 5, z: 5.5 }] }, terrain: { heightAt() { return 0; } },
    character: { position: new THREE.Vector3() }, progression, input });

const DT = 1 / 60;
let violations = 0;
const log = (at) => {
    const st = { at, freezeTime: S.freezeTime, boonPickOpen: pick.isOpen, anyModalOpen: anyModalOpen(),
        endingPhase: ending.phase, panel: input.panel, queued: pick._queue.length };
    if (st.freezeTime === false && st.anyModalOpen) violations++;
    console.log(JSON.stringify(st));
    return st;
};

// ------------------------------------------------ A: the hunt's trigger frame, played out
S.freezeTime = false;
bus.emit("boss:killed", { realm: "ash", kind: "realm", key: "x", name: "Volcanic Plate Knight", first: true });
let frames = 0;
while (pick._queue.length && pick._queue[0].t > DT && frames < 500) { pick.update(DT); frames++; }
pick._queue[0].t = DT * 0.5;
log("A0 offer queued, one frame short");
{
    const dt = S.freezeTime ? 0 : DT;
    bus.emit("ending:begin", { echoId: "echo.ash.6", lines: ["a", "b", "c"] });   // quests.update
    pick.update(dt);                                                              // boonPick.update
}
const a1 = log("A1 same frame: ending began, boonPick.update ran");
for (let i = 0; i < 5; i++) pick.update(S.freezeTime ? 0 : DT);
dom.key("Escape");
const a2 = log("A2 Esc skipped the ending");
let opened = -1;
for (let i = 0; i < 10 && !pick.isOpen; i++) { pick.update(S.freezeTime ? 0 : DT); if (pick.isOpen) opened = i + 1; }
const a3 = log("A3 live frames after the ending (pick opened after " + opened + " frame(s))");
dom.key("Digit1");
const a4 = log("A4 Digit1 took a boon");
const chosen = boons.activeIds();
const okA = a1.boonPickOpen === false && a1.anyModalOpen === true && a1.freezeTime === true &&
    a2.freezeTime === false && a2.anyModalOpen === false && a2.queued === 1 &&
    a3.boonPickOpen === true && a3.freezeTime === true &&
    a4.boonPickOpen === false && a4.freezeTime === false && a4.anyModalOpen === false &&
    a4.panel === null && chosen.length === 1;
console.log(JSON.stringify({ scenario: "A", chosen, ok: okA }));

// ------------------------------------------------ B: overlap the other way, close out of order
bus.emit("boss:killed", { realm: "ash", kind: "mini", key: "y", name: "Furnace Guardian", first: true });
for (let i = 0; i < 200 && !pick.isOpen; i++) pick.update(S.freezeTime ? 0 : DT);
const b0 = log("B0 pick open (ash.mini)");
ending.start(["x"]);                       // a second holder while the pick is up
const b1 = log("B1 ending started UNDER the open pick");
pick.choose(1);                            // the FIRST holder closes first
const b2 = log("B2 pick closed first (ending still running)");
ending.skipAll();
const b3 = log("B3 ending closed last");
const okB = b0.boonPickOpen && b0.freezeTime === true &&
    b1.freezeTime === true && b2.freezeTime === true && b2.anyModalOpen === true &&
    b3.freezeTime === false && b3.anyModalOpen === false && b3.panel === null;
console.log(JSON.stringify({ scenario: "B", chosen: boons.activeIds(), ok: okB }));

console.log(JSON.stringify({ invariantViolations: violations }));
const ok = okA && okB && violations === 0;
console.log("VERDICT " + (ok
    ? "FIXED: the pick waits for the ending and opens after it; time is held under every modal and released exactly once, in either close order"
    : "BUG: freeze ownership still races (A " + okA + ", B " + okB + ", violations " + violations + ")"));
process.exit(ok ? 0 : 1);
