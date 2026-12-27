/**
 * The six boss fights, played headless by a bot that reads the floor the way a
 * person does (0.45 s to react, misses a quarter of the marks).
 *   node --import ./_harness/node_three_register.mjs _harness/qa_bossfights_node.mjs [realm kind level]
 * With no arguments it plays all six at once, one process each. Needs the baked
 * heightfields in _harness/_wa_heights (git-ignored).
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
    console.log(bad ? `FAILED: ${bad} of 6 fights` : "=== 6 / 6 boss fights PASS ===");
    process.exit(bad ? 1 : 0);
}

const { build, step, setSeed, setLevel, bossBot, bus } = await import("./boss_sim_world.mjs");
const [realm, kind, L] = [process.argv[2], process.argv[3], +process.argv[4]];
// The Knight's sword chain is one string: its first cut warns in full and the
// next follow at a steady 0.42 s, so those are held to 0.4 s and not to 0.8.
const CHAIN = 0.4;
setSeed(977 + L);
const w = build(); w.noPacks = true;
if (realm !== "cold") w.enterRealm(realm);
setLevel(w, L);
w.bot = bossBot({ react: 0.45, miss: 0.25, noise: 0.035, spells: true, circle: true, adds: true });
w.character.position.set(120, w.terrain.heightAt(120, 100), 100); step(w);
let deaths = 0, phases = 1, moves = {}, early = 0, minWarn = 9, on = new Map();
bus.on("player:died", () => deaths++);
const F = w.bosses.fight, H = F.hazards;
const ok = w.bosses.spawnBoss(kind), k0 = w.bosses.kills;
const hp0 = w.registry.hp[w.registry.slot(F.id)];
w.each = () => {
    if (!F.on) return;
    phases = Math.max(phases, F.phase); moves = F.stats.moves;
    if (F.mode === "intro" && w.registry.hp[w.registry.slot(F.id)] < hp0) early++;   // hurt before he may be
    for (let i = 0; i < H.state.length; i++) {
        const id = i + ":" + H.gen[i];
        if (H.state[i] === 1 && !on.has(id)) { on.set(id, 1); if (H.dmg[i] > 0) minWarn = Math.min(minWarn, H.tele[i] + (F.moveName === "chain" ? CHAIN : 0)); }
    }
};
let t0 = w.t;
while (w.bosses.kills === k0 && w.t - t0 < 420) { w.goal = { x: w.bosses.ax, z: w.bosses.az }; step(w); }
const T = w.t - t0, fails = [];
const need = (c, m) => { if (!c) fails.push(m); };
need(ok, "did not spawn: " + w.bosses.lastRefusal);
need(w.bosses.kills > k0, "not beaten in 420 s");
need(T > 35 && T < 300, `length ${T.toFixed(0)} s outside 35-300`);
need(deaths <= 1, deaths + " deaths for an average player");
need(phases === F.def.phases.length + 1, `only phase ${phases} of ${F.def.phases.length + 1} seen`);
need(Object.keys(moves).length >= 4, "fewer than 4 different moves: " + JSON.stringify(moves));
// 0.8 s, less the two 1/60 s steps between the order and the look.
need(minWarn >= 0.76, `a mark showed only ${minWarn.toFixed(2)} s before it hit`);
need(early === 0, "hurt during his introduction");
need(H.stats.dropped === 0, H.stats.dropped + " marks dropped (pool full)");
console.log(`${fails.length ? "FAIL" : "PASS"} ${realm} ${kind} L${L}: ${T.toFixed(0)} s, ${deaths} deaths, ${phases} phases, ${Object.keys(moves).length} moves, shortest warning ${minWarn.toFixed(2)} s${fails.length ? "  <- " + fails.join("; ") : ""}`);
process.exit(fails.length ? 1 : 0);
