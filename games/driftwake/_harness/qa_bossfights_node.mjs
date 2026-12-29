/**
 * The six boss fights, played headless by a bot that reads the floor the way a
 * person does (0.45 s to react, misses a quarter of the marks).
 *   node --import ./_harness/node_three_register.mjs _harness/qa_bossfights_node.mjs [realm kind level [seed]]
 * With no arguments it plays each of the six with eight fixed seeds (lead's
 * decision, 2026-12-29: one seed made one unlucky fall look like a hard Warden).
 * Length and deaths are judged by the MEAN of the eight, against the limits the one
 * fight had; the worst may cost three falls and must still end. All else holds in
 * every single fight. Needs the baked heightfields in _harness/_wa_heights.
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const SIX = [["cold", "mini", 7], ["cold", "realm", 9], ["sand", "mini", 13], ["sand", "realm", 17], ["ash", "mini", 22], ["ash", "realm", 27]];
const me = fileURLToPath(import.meta.url), reg = new URL("./node_three_register.mjs", import.meta.url).href;

if (process.argv.length < 5) {
    const jobs = [], got = SIX.map(() => []);
    for (let s = 0; s < 8; s++) SIX.forEach((a, i) => jobs.push([i, [...a, s]]));
    const one = ([i, a]) => new Promise((res) => {
        const p = spawn(process.execPath, ["--import", reg, me, ...a.map(String)]); let o = "";
        p.stdout.on("data", (d) => { o += d; }); p.stderr.on("data", (d) => { o += d; });
        p.on("close", (c) => { const m = /L\d+: (\d+) s, (\d+) deaths/.exec(o); got[i].push({ s: a[3], c, o, T: m ? +m[1] : 420, D: m ? +m[2] : 9 }); res(); });
    });
    await Promise.all(Array.from({ length: 8 }, async () => { while (jobs.length) await one(jobs.shift()); }));
    let bad = 0;
    SIX.forEach((a, i) => {
        const g = got[i].sort((x, y) => x.s - y.s), T = g.reduce((n, q) => n + q.T, 0) / 8, D = g.reduce((n, q) => n + q.D, 0) / 8, top = Math.max(...g.map((q) => q.D)), f = [];
        for (const q of g) if (q.c !== 0) f.push(`seed ${q.s}: ${q.o.trim().split("<- ").pop()}`);
        if (!(T > 35 && T < 300)) f.push(`mean length ${T.toFixed(0)} s outside 35-300`);
        if (D > 1) f.push(`mean ${D.toFixed(2)} deaths for an average player`);
        if (top > 3) f.push(`${top} deaths in the worst of eight`);
        if (f.length) bad++;
        console.log(`${f.length ? "FAIL" : "PASS"} ${a[0]} ${a[1]} L${a[2]}: mean ${T.toFixed(0)} s and ${D.toFixed(2)} deaths over 8 seeds (${g.map((q) => q.T + "s/" + q.D).join(" ")})${f.length ? "  <- " + f.join("; ") : ""}`);
    });
    console.log(bad ? `FAILED: ${bad} of 6 fights` : "=== 6 / 6 boss fights PASS ===");
    process.exit(bad ? 1 : 0);
}

const { build, step, setSeed, setLevel, bossBot, bus } = await import("./boss_sim_world.mjs");
const [realm, kind, L] = [process.argv[2], process.argv[3], +process.argv[4]];
// The Knight's sword chain is one string: its first cut warns in full and the
// next follow at a steady 0.42 s, so those are held to 0.4 s and not to 0.8.
const CHAIN = 0.4;
setSeed(977 + L + (+process.argv[5] || 0) * 101);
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
// length and deaths: judged over the eight, above
need(phases === F.def.phases.length + 1, `only phase ${phases} of ${F.def.phases.length + 1} seen`);
need(Object.keys(moves).length >= 4, "fewer than 4 different moves: " + JSON.stringify(moves));
// 0.8 s, less the two 1/60 s steps between the order and the look.
need(minWarn >= 0.76, `a mark showed only ${minWarn.toFixed(2)} s before it hit`);
need(early === 0, "hurt during his introduction");
need(H.stats.dropped === 0, H.stats.dropped + " marks dropped (pool full)");
console.log(`${fails.length ? "FAIL" : "PASS"} ${realm} ${kind} L${L}: ${T.toFixed(0)} s, ${deaths} deaths, ${phases} phases, ${Object.keys(moves).length} moves, shortest warning ${minWarn.toFixed(2)} s${fails.length ? "  <- " + fails.join("; ") : ""}`);
process.exit(fails.length ? 1 : 0);
