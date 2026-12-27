/**
 * Lane STORY: the six Wardens' words over the six REAL fights (the bot and the
 * world of qa_bossfights_node.mjs). Each must speak before, at the turn and at
 * the fall, once each and in that order, with the right name.
 *   node --import ./_harness/node_three_register.mjs _harness/qa_story_wardens_node.mjs [realm kind level]
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const SIX = [["cold", "mini", 7], ["cold", "realm", 9], ["sand", "mini", 13], ["sand", "realm", 17], ["ash", "mini", 22], ["ash", "realm", 27]];
const me = fileURLToPath(import.meta.url), reg = new URL("./node_three_register.mjs", import.meta.url).href;
if (process.argv.length < 5) {
    const runs = await Promise.all(SIX.map((a) => new Promise((res) => {
        const p = spawn(process.execPath, ["--import", reg, me, ...a.map(String)]); let o = "";
        p.stdout.on("data", (d) => { o += d; }); p.stderr.on("data", (d) => { o += d; });
        p.on("close", (c) => { process.stdout.write(o); res(c); });
    })));
    const bad = runs.filter((c) => c !== 0).length;
    console.log(bad ? `FAILED: ${bad} of 6 Wardens` : "=== 6 / 6 Wardens speak PASS ===");
    process.exit(bad ? 1 : 0);
}
const { build, step, setSeed, setLevel, bossBot, bus } = await import("./boss_sim_world.mjs");
const { StoryDirector } = await import("../src/quests/storyDirector.js");
const { STORY } = await import("../src/quests/storyText.js");
const [realm, kind, L] = [process.argv[2], process.argv[3], +process.argv[4]];
setSeed(977 + L);
const w = build(); w.noPacks = true;
if (realm !== "cold") w.enterRealm(realm);
setLevel(w, L);
w.bot = bossBot({ react: 0.45, miss: 0.25, noise: 0.035, spells: true, circle: true, adds: true });
w.character.position.set(120, w.terrain.heightAt(120, 100), 100); step(w);
const said = [], phases = []; let deaths = 0;
bus.on("dialogue", (p) => { if (p && p.bark) said.push({ part: p.id.split(".").pop(), who: p.speaker, t: w.t }); });
bus.on("boss:phase", (p) => phases.push(p.phase));
bus.on("player:died", () => deaths++);
const D = new StoryDirector({ bus, bosses: w.bosses, character: w.character, getRealm: () => realm });
D._sayEl = { classList: { contains: () => false } };      // the DOM shim has no descendant selectors
let last = w.t;
w.each = () => { D.update(w.t - last); last = w.t; };
w.bosses.spawnBoss(kind);
const k0 = w.bosses.kills, t0 = w.t;
while (w.bosses.kills === k0 && w.t - t0 < 420) { w.goal = { x: w.bosses.ax, z: w.bosses.az }; step(w); }
for (let i = 0; i < 90; i++) step(w);
const name = STORY.wardens[realm + "." + kind].name, parts = said.map((s) => s.part);
// A fight begun again after a fall may turn again: the turn is said again, the greeting is not.
const once = parts.filter((p, i) => p !== "phase" || parts[i - 1] !== "phase").join();
const ok = once === "before,phase,fall" && parts.length <= 3 + deaths && said.every((s) => s.who === name) && phases[0] === 2;
console.log((ok ? "PASS " : "FAIL ") + realm + " " + kind + ": " + name + " said " + parts.join(", ") + "; phases " + phases.join() + "; falls " + deaths);
process.exit(ok ? 0 : 1);
