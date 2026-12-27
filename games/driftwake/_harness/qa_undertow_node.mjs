// THE UNDERTOW (progression/undertow.js), discoveries, "Grow stronger" and the
// flat Driftmarks. Recall checks need the lead's bossEncounters.recall(); until
// it is in, they are printed as SKIP and counted as such, never as passes.
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/qa_undertow_node.mjs
import { build, step, setLevel, input, bus, makeBot, DT, Progression } from "./sim_world.mjs";
const { UNDERTOW, WARDEN_KEYS } = await import("../src/progression/undertow.js");
const { driftmarkCost } = await import("../src/progression/progression.js");
let pass = 0, skip = 0; const bad = [];
const check = (n, ok, d) => { if (ok) pass++; else bad.push(n); console.log((ok ? "PASS " : "FAIL ") + n + "  " + JSON.stringify(d ?? "")); };
const run = (w, s, f) => { for (let i = 0; i < Math.round(s / DT); i++) { if (f) f(i); step(w); } };

const w = build(); w.noPacks = true; w.addActivities(); const U = w.mctx.undertow, P = w.progression, E = w.enemies, R = w.registry;
check("locked before the ending: no tier, no recall, no glass taken", (() => { w.shop.grant(500, "t"); const g = w.shop.glass; return !U.unlocked && !U.setTier(1).ok && !U.recall("mini").ok && w.shop.glass === g; })());
w.quests.endingSeen = true; P.graceUntil = 1e9; setLevel(w, 28, false);
check("after the ending tier I opens and II does not", U.setTier(1).ok && !U.setTier(2).ok && U.open === 1, { open: U.open, tier: U.tier });
const c = w.character.position; const spawn = () => { E.clear(); const id = E.spawn(0, c.x + 30, c.z, 28); run(w, .05); const s = R.slot(id); let i = 0; while (E.id[i] !== id) i++; return { hp: R.hpMax[s], dmg: E.dmgScale[i], level: R.level[s] }; };
U.setTier(0); const calm = spawn(); U.setTier(1); const one = spawn();
check("tier I: +2 levels, HP x1.21, damage x1.14", one.level === calm.level + 2 && Math.abs(one.hp / calm.hp - 1.21) < .005 && Math.abs(one.dmg / calm.dmg - 1.1449) < .005, { calm, one });
{ E.clear(); const id = E.spawn(0, c.x + 30, c.z, 9); run(w, .05); check("an old shard's level 9 creature comes up to the player first", R.level[R.slot(id)] === 30, R.level[R.slot(id)]); E.clear(); }
{   // bounties
    U._reset(); w.bounties.killed = { "bounty.x": true, "bounty.y": true }; U.setTier(1);
    check("first time at a tier: the bounties come back, and what was claimed is remembered", Object.keys(w.bounties.killed).length === 0 && Object.keys(U.claimed).length === 2, U.claimed);
    w.bounties.killed = { "bounty.x": true }; U.setTier(0); U.setTier(1); check("the same tier again does not bring them back twice", w.bounties.killed["bounty.x"] === true);
}
{   // trials
    const g0 = w.shop.glass; const T = (id, medal) => bus.emit("trial:finished", { id, medal, prevMedal: 3 }); T("a", 2); T("a", 3); T("a", 3); T("b", 3);
    check("a gold trial pays 30 glass once per tier", w.shop.glass - g0 === 60, w.shop.glass - g0);
}
{   // the menu's refusals and refund
    const real = w.bosses.recall; const g0 = w.shop.glass; w.bosses.recall = () => false; const r = U.recall("mini"); w.bosses.recall = undefined; const r2 = U.recall("mini"); w.bosses.recall = real; if (!real) delete w.bosses.recall;
    check("a recall that cannot stand gives the glass back", !r.ok && !r2.ok && w.shop.glass === g0 && U.live === null, [r, r2]);
    const st = P.xpNeed; const lv = P.level, x0 = P.xp; U.tier = 1; const g1 = w.shop.glass;
    for (const [k, s] of [["cold.mini", 61.5], ["cold.mini", 50], ["cold.realm", 90], ["sand.mini", 80]]) { const [realm, kind] = k.split("."); bus.emit("boss:killed", { realm, kind, recall: true, seconds: s }); }
    check("wins: 10% of the need each, best time kept, 60 glass for each first win, three Wardens open tier II", U.bestTime("cold.mini") === 50 && U.wins(1) === 3 && U.open === 2 && w.shop.glass - g1 === 180 && (P.level > lv || Math.abs(P.xp - x0 - 4 * Math.round(st * .1)) <= 4), { best: U.best, open: U.open, glass: w.shop.glass - g1, xp: P.xp - x0, need: st });
    P.save(); const keep = JSON.stringify([U.tier, U.open, U.reached, U.best, U.claimed, U.trials]); U._reset(); P.load();
    check("save section \"undertow\" round trips", JSON.stringify([U.tier, U.open, U.reached, U.best, U.claimed, U.trials]) === keep, keep);
}
if (typeof w.bosses.recall === "function") {
    U.setTier(1); for (const r of ["cold", "sand", "ash"]) w.quests.main[r] = 99; w.quests._dirty = true; w.bosses.clearBoss(true); P.bossesKilled["cold:mini"] = true; w.shop.grant(100, "t"); const g0 = w.shop.glass, open0 = !!w.portal.isOpen; const r = U.recall("mini");
    let spare = 0; const xp0 = P.xp, L0 = P.level, need = P.xpNeed; run(w, .5); const mark = w.quests.waypoint, tr = w.quests.tracked.tracker;
    check("LIVE recall: the way and the tracker lead to it", w.bosses.state === "pending" && mark && mark.kind === "boss" && Math.abs(mark.x - w.bosses.ax) < .1 && /Icewall waits/.test(tr), { mark, tr });
    c.set(w.bosses.ax, 0, w.bosses.az + 12); c.y = w.terrain.heightAt(c.x, c.z); run(w, 1);
    const s = R.slot(w.bosses.bossId); const lvl = s >= 0 ? R.level[s] : 0;
    check("LIVE recall: 40 glass, and the Icewall stands two levels above the player", r.ok && g0 - w.shop.glass === 40 && lvl === L0 + 2, { r, level: lvl, player: L0 });
    check("a second recall is refused while it stands", !U.recall("mini").ok);
    let won = null; const off = bus.on("undertow:won", (p) => { won = p; }); run(w, 5); const s2 = R.slot(w.bosses.bossId); if (s2 >= 0) R.damage(w.bosses.bossId, 1e9, null); for (let k = 0; k < 40 && !won; k++) { const q = R.slot(w.bosses.bossId); if (q >= 0) R.damage(w.bosses.bossId, 1e9, null); run(w, .5); } off();
    const gained = P.level > L0 ? need - xp0 + P.xp : P.xp - xp0;
    check("LIVE win: one 10% payment, a time, no new portal", won !== null && won.key === "cold.mini" && won.seconds > 0 && Math.abs(gained - Math.round(need * .1)) <= Math.round(need * .02) && !!w.portal.isOpen === open0 && U.live === null, { won, gained, tenth: Math.round(need * .1) });
} else { skip += 4; console.log("SKIP 4 live recall checks: bossEncounters.recall is not in this tree yet"); }
{   // discoveries + driftmarks
    const v = build(); v.noPacks = true; const Q = v.progression; const t = Q.xpNeed; Q.addXP(1e-9, ""); const got = []; const o = Q.addXP; Q.addXP = (n, why) => { got.push([why, n]); };
    setLevel(v, 12, false); Q.addXP = (n, why) => { got.push([why, n]); }; const n = Q.xpNeed;
    bus.emit("cache:opened", { realm: "cold", site: 0 }); bus.emit("trial:finished", { id: "z", medal: 3, prevMedal: 1 }); bus.emit("trial:finished", { id: "z", medal: 3, prevMedal: 3 });
    const mine = got.filter((g) => g[0] === "cache" || g[0] === "trial"); check("a cache pays 8% of the level, the first gold on a trial 25%, a repeat nothing", JSON.stringify(mine) === JSON.stringify([["cache", Math.round(n * .08)], ["trial", Math.round(n * .25)]]), { mine, need: n });
    check("the first 30 Driftmarks cost the same, then they climb", driftmarkCost(1) === 20000 && driftmarkCost(30) === 20000 && driftmarkCost(31) === 21000, [driftmarkCost(1), driftmarkCost(30), driftmarkCost(31)]);
}
{   // Grow stronger: under a gate the tracker names the nearest work, and moves on when it is done
    const v = build(); v.noPacks = true; v.addActivities(); const Q = v.quests; for (let i = 0; i < 900 && v.caches.readyRealm !== "cold"; i++) step(v);
    v.progression.graceUntil = 1e9; Q.main.cold = 4; Q._dirty = true; setLevel(v, 4); run(v, 2.5); const a = { text: Q.tracked.tracker, label: Q.waypoint && Q.waypoint.label, x: Q.waypoint && Q.waypoint.x, z: Q.waypoint && Q.waypoint.z };
    const isCache = Array.from(v.caches.x).some((x, i) => Math.abs(x - a.x) < .01 && Math.abs(v.caches.z[i] - a.z) < .01);
    // [LANE STORY] the wait is a chapter of three deeds now: an unlit shrine or a trial may be the nearest work too.
    const isShrine = v.shrine.positions.some((p) => Math.abs(p.x - a.x) < .01 && Math.abs(p.z - a.z) < .01 && !v.progression.isShrineLit("cold", p.id));
    const chapter = Q.tracked.chapter ? Q.tracked.chapter.deeds.length : 0;
    v.caches.isOpened = () => true; v.bounties.isKilled = () => true; Q.chapters._choose = () => []; Q.chapters.deserialize(null); run(v, 2.5); const b = { text: Q.tracked.tracker, label: Q.waypoint && Q.waypoint.label };
    check("Grow stronger: below the Icewall's level three deeds are named and the way leads to the nearest; with nothing left, the plain line", /level 6/.test(a.text) && chapter === 3 && (isCache || isShrine) && a.text.length <= 60 && /level 6/.test(b.text) && b.text !== a.text, { a, b, chapter, isCache, isShrine });
}
{   // steady frames
    U.tier = 1; run(w, .5); if (typeof gc === "function") { for (let i = 0; i < 3000; i++) U.update(DT); gc(); const h = process.memoryUsage().heapUsed; for (let i = 0; i < 50000; i++) U.update(DT); gc(); const kb = (process.memoryUsage().heapUsed - h) / 1024; check("allocation: 50,000 updates keep nothing", kb < 64, +kb.toFixed(1)); } else check("allocation (needs --expose-gc)", false);
}
console.log("\n" + pass + " / " + (pass + bad.length) + " Undertow checks PASS, " + skip + " skipped"); for (const b of bad) console.log("FAILED: " + b); process.exit(bad.length ? 1 : 0);
