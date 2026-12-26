// hunt_title_unload.mjs -- lane HUNT repro: reloading or closing the tab while
// the TITLE MENU is up overwrites the saved run's position AND realm with the
// boot spawn (0, 0) in Cold, so the next CONTINUE starts at the Cold spawn
// instead of where the run ended.
//
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/hunt_title_unload.mjs
//
// REAL: progression/progression.js (save/load/continueRun; save() writes
// `pos` from the `_posFor` provider), character/controller.js, the shim's
// window event dispatch. main.js wiring reproduced verbatim:
//   main.js:431  character.position.set(0, 0, 0)          (boot spawn)
//   main.js:809  progression._posFor = () => ({x, z, facing, realm: realmToken})
//                with `let realmToken = "cold"` (main.js:652) until enterRealm
//   main.js:814  window.addEventListener("beforeunload", () => progression.save())
//   main.js:1675 the title menu runs frames with S.freezeTime (dt 0); only
//                onContinue (main.js:1536) moves the character / realm.
import { installDom } from "./node_dom_shim.mjs";
const dom = installDom();
const { CharacterController } = await import("../src/character/controller.js");
const { Progression, SAVE_KEY } = await import("../src/progression/progression.js");
const terrain = { heightAt() { return 0; }, normalAt(x, z, o) { return o.set(0, 1, 0); } };

// ---- session 1: a run that ended in ASH at (123.5, -45.25)
localStorage.clear();
{
    const c = new CharacterController(terrain);
    const P = new Progression(c, null, null);
    P.newGame();
    P.level = 12; P._refreshNeed();
    c.position.set(123.5, 0, -45.25);
    c.facing = 1.2;
    P._posFor = () => ({ x: c.position.x, z: c.position.z, facing: c.facing, realm: "ash" });
    P.save();
    if (P._unsubRealm) P._unsubRealm();
}
const before = JSON.parse(localStorage.getItem(SAVE_KEY));
console.log("saved run:            " + JSON.stringify({ level: before.level, pos: before.pos }));

// ---- session 2: boot to the title menu, then reload / close the tab there
{
    const character = new CharacterController(terrain);
    character.position.set(0, 0, 0);                         // main.js:431
    const realmToken = "cold";                               // main.js:652
    const progression = new Progression(character, null, null);
    progression._posFor = () => ({                            // main.js:809
        x: character.position.x, z: character.position.z,
        facing: character.facing || 0, realm: realmToken,
    });
    globalThis.addEventListener("beforeunload", () => progression.save());   // main.js:814
    for (let i = 0; i < 120; i++) progression.update(0);     // title frames, frozen
    console.log("title menu, before unload: hasSave=" + progression.hasSave() +
        " CONTINUE caption='" + progression.saveSummary() + "' savedPos=" + JSON.stringify(progression.savedPos));
    globalThis.dispatchEvent(new dom.Event("beforeunload", { bubbles: false }));
    if (progression._unsubRealm) progression._unsubRealm();
}
const after = JSON.parse(localStorage.getItem(SAVE_KEY));
console.log("after title unload:   " + JSON.stringify({ level: after.level, pos: after.pos }));

// ---- session 3: boot -> CONTINUE (main.js onContinue reads savedPos)
let resumed = null;
{
    const c = new CharacterController(terrain);
    const P = new Progression(c, null, null);
    P.continueRun();
    resumed = P.savedPos;
    if (P._unsubRealm) P._unsubRealm();
}
console.log("CONTINUE resumes at:  " + JSON.stringify(resumed));
const lost = before.pos && before.pos.realm === "ash" && resumed && resumed.realm === "cold" &&
    resumed.x === 0 && resumed.z === 0;
console.log("VERDICT " + (lost
    ? "DATA LOSS: unloading on the title screen rewrote the saved realm/position (ash 123.5,-45.25 -> cold 0,0); CONTINUE no longer resumes the run's stand"
    : "position preserved"));
process.exit(0);
