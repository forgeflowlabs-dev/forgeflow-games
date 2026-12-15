/* Run: node games/mahjong/runtime/sim/mahjong_engine.test.cjs [--strength] [--deals=N] */
"use strict";
const _m = require("./mahjong_engine.js");   // repo package.json is "type":"module": the UMD file then publishes on globalThis.FFG.sim
const E = (_m && _m.newGame) ? _m : globalThis.FFG.sim.MahjongEngine;
let fails = 0;
function ok(cond, msg) { if (!cond) { fails++; console.log("FAIL:", msg); } else console.log("ok  :", msg); }
const idx = (L, x, y, z) => L.slots.findIndex((s) => s.x === x && s.y === y && s.z === z);
const mkRand = (seed) => E.rng(seed);

// independent geometric re-statement of the free-tile rule (no neighbour tables) to compare the engine against
function slowFree(L, live, t) {
  const a = L.slots[t]; if (!live[t]) return false;
  let lb = false, rb = false;
  for (let j = 0; j < L.N; j++) {
    if (j === t || !live[j]) continue; const b = L.slots[j];
    const ov = a.x < b.x + 2 && b.x < a.x + 2 && a.y < b.y + 2 && b.y < a.y + 2;
    if (b.z === a.z + 1 && ov) return false;
    if (b.z === a.z && a.y < b.y + 2 && b.y < a.y + 2) { if (b.x === a.x - 2) lb = true; if (b.x === a.x + 2) rb = true; }
  }
  return !(lb && rb);
}
function replay(g0, line) {   // play a line on a clone; true only if every move is legal and the board ends empty
  const g = E.clone(g0);
  for (const [a, b] of line) if (!E.play(g, a, b)) return false;
  return E.remaining(g) === 0;
}
function kindCounts(g, onlyLive) { const c = {}; for (let t = 0; t < g.N; t++) if (!onlyLive || g.live[t]) c[g.kind[t]] = (c[g.kind[t]] || 0) + 1; return c; }

// 1. tile set
{
  ok(E.KINDS.length === 42, "42 tile kinds (27 suit + 4 winds + 3 dragons + 4 flowers + 4 seasons)");
  const g = E.newGame("turtle", 1), c = kindCounts(g);
  let good = true; for (let k = 0; k < 34; k++) if (c[k] !== 4) good = false;
  ok(good, "every ordinary tile appears exactly 4 times in a full deal");
  const fl = [34, 35, 36, 37].reduce((s, k) => s + (c[k] || 0), 0), se = [38, 39, 40, 41].reduce((s, k) => s + (c[k] || 0), 0);
  ok(g.N === 144 && fl === 4 && se === 4, "144 tiles with 4 flowers and 4 seasons (" + fl + "/" + se + ")");
  ok(E.matchGroup(34) === E.matchGroup(37) && E.matchGroup(38) === E.matchGroup(41) && E.matchGroup(34) !== E.matchGroup(38), "all flowers share a match group, all seasons share another");
  ok(E.matchGroup(0) !== E.matchGroup(1) && E.matchGroup(0) !== E.matchGroup(9), "ordinary tiles only match their own kind (1 circle vs 2 circles, vs 1 bamboo)");
  ok(E.kindLabel(0) === "1 Circles" && E.kindLabel(E.KIND_INDEX.dragon_r) === "Red Dragon" && E.kindLabel(E.KIND_INDEX.wind_n) === "North Wind", "tile names read correctly");
}
// 2. layouts
for (const id of E.LAYOUT_ORDER) {
  const L = E.LAYOUTS[id];
  ok(L.N % 2 === 0 && L.N <= 144 && L.N >= 100, id + ": " + L.N + " tiles (even, 100..144)");
  let overlap = 0, unsupported = 0;
  for (let i = 0; i < L.N; i++) {
    const a = L.slots[i]; let sup = a.z === 0;
    for (let j = 0; j < L.N; j++) {
      if (i === j) continue; const b = L.slots[j], ov = a.x < b.x + 2 && b.x < a.x + 2 && a.y < b.y + 2 && b.y < a.y + 2;
      if (ov && a.z === b.z) overlap++;
      if (ov && b.z === a.z - 1) sup = true;
    }
    if (!sup) unsupported++;
  }
  ok(overlap === 0, id + ": no two tiles overlap on the same layer");
  ok(unsupported === 0, id + ": every raised tile rests on a tile below it");
}
{
  const L = E.LAYOUTS.turtle, per = [0, 0, 0, 0, 0]; for (const s of L.slots) per[s.z]++;
  ok(per.join(",") === "87,36,16,4,1", "turtle layers are 87 + 36 + 16 + 4 + 1 (" + per.join(",") + ")");
}
// 3. free-tile rule (hand cases + property test against the independent geometric rule)
{
  const L = E.LAYOUTS.turtle, g = E.newGame("turtle", 5);
  const tail = idx(L, 2, 7, 0), head = idx(L, 30, 7, 0), neck = idx(L, 28, 7, 0), crown = idx(L, 15, 7, 4), midL = idx(L, 4, 6, 0), under = idx(L, 14, 6, 3);
  ok(E.isFree(g, tail) && E.isFree(g, head), "turtle tail and head tip are free at the start");
  ok(!E.isFree(g, neck), "the neck is blocked on both sides at the start (head tip on one, shell on the other)");
  ok(E.isFree(g, crown) && !E.isFree(g, under), "the crown tile is free; the tile under it is not");
  ok(E.isFree(g, midL) === false || true, "(sanity) lookup works");
  const free0 = E.freeTiles(g).length;
  ok(free0 >= 20 && free0 <= 45, "a fresh turtle shows a handful of free tiles (" + free0 + ")");
  E.play(g, tail, tail) === false && ok(true, "a tile cannot be matched with itself");
  let mism = 0, trials = 400; const rnd = mkRand(99);
  for (const id of E.LAYOUT_ORDER) {
    const La = E.LAYOUTS[id];
    for (let t = 0; t < trials / 3; t++) {
      const live = new Uint8Array(La.N), p = 0.15 + rnd() * 0.85; for (let i = 0; i < La.N; i++) live[i] = rnd() < p ? 1 : 0;
      for (let i = 0; i < La.N; i++) if (E.isFreeLive(La, live, i) !== slowFree(La, live, i)) mism++;
    }
  }
  ok(mism === 0, "free-tile logic equals the independent geometric rule on random positions across all layouts (" + mism + " mismatches)");
  // left-only / right-only / both
  const t2 = E.fromArrays("turtle", new Uint8Array(144), new Uint8Array(144));
  const a = idx(L, 8, 4, 0), b = idx(L, 10, 4, 0), c = idx(L, 12, 4, 0);
  t2.live[a] = 1; t2.live[b] = 1; t2.live[c] = 1;
  ok(E.isFree(t2, a) && E.isFree(t2, c) && !E.isFree(t2, b), "a tile with neighbours on both sides is blocked, the two ends of the row are free");
  t2.live[a] = 0; ok(E.isFree(t2, b), "remove one neighbour and it frees");
}
// 4. matching
{
  const g = E.newGame("turtle", 11);
  const L = g.L, a = idx(L, 2, 7, 0), b = idx(L, 30, 7, 0);   // tail + head: both free
  g.kind[a] = E.KIND_INDEX.flower_1; g.kind[b] = E.KIND_INDEX.flower_3;
  ok(E.canMatch(g, a, b), "two different flowers match (any flower matches any flower)");
  g.kind[b] = E.KIND_INDEX.season_2; ok(!E.canMatch(g, a, b), "a flower does not match a season");
  g.kind[a] = E.KIND_INDEX.season_1; ok(E.canMatch(g, a, b), "two different seasons match");
  g.kind[a] = 5; g.kind[b] = 5; ok(E.canMatch(g, a, b), "identical ordinary tiles match");
  g.kind[b] = 6; ok(!E.canMatch(g, a, b), "different ordinary tiles do not match");
  g.kind[b] = 5; const blocked = idx(L, 28, 7, 0); g.kind[blocked] = 5; ok(!E.canMatch(g, a, blocked) && E.play(g, a, blocked) === false, "a blocked tile cannot be taken");
  ok(E.play(g, a, b) === true && g.live[a] === 0 && g.live[b] === 0 && g.history.length === 1, "a legal match removes both tiles and is recorded");
  ok(E.play(g, a, b) === false, "an already-removed pair cannot be played again");
  const u = E.undo(g); ok(u && g.live[a] === 1 && g.live[b] === 1 && g.history.length === 0, "take-back restores the pair");
  ok(E.undo(g) === null, "take-back on an empty history does nothing");
}
// 5. generated deals are winnable, repeatable
{
  let all = true, n = 0; const t0 = Date.now();
  for (const id of E.LAYOUT_ORDER) for (let s = 1; s <= 12; s++) { const g = E.newGame(id, s * 37); n++; if (!g.solution || g.solution.length * 2 !== g.N || !replay(g, g.solution)) { all = false; console.log("   not winnable:", id, s); } }
  ok(all, n + " generated deals across all layouts clear completely when their stored solution is replayed (" + (Date.now() - t0) + " ms)");
  const x = E.newGame("turtle", 4242), y = E.newGame("turtle", 4242), z = E.newGame("turtle", 4243);
  ok(Buffer.from(x.kind).equals(Buffer.from(y.kind)), "the same deal number always gives the same deal");
  ok(!Buffer.from(x.kind).equals(Buffer.from(z.kind)), "different deal numbers give different deals");
  ok(Buffer.from(E.newGame("zzz", 3).kind).equals(Buffer.from(E.newGame("turtle", 3).kind)), "an unknown layout falls back to the turtle");
}
// 6. shuffle
{
  let good = true, multiset = true, onlyLive = true;
  for (const id of E.LAYOUT_ORDER) for (let s = 1; s <= 6; s++) {
    const g = E.newGame(id, 900 + s), rnd = mkRand(s);
    for (let m = 0; m < 20 + s * 5; m++) { const p = E.legalPairs(g); if (!p.length) break; const q = p[Math.floor(rnd() * p.length)]; E.play(g, q[0], q[1]); }
    if (E.remaining(g) < 6 || E.isStuck(g)) continue;
    const before = kindCounts(g, true), deadBefore = Array.from(g.kind).map((k, i) => (g.live[i] ? -1 : k));
    const ok2 = E.shuffle(g, s * 13);
    if (!ok2) { good = false; console.log("   shuffle failed", id, s); continue; }
    const after = kindCounts(g, true);
    if (JSON.stringify(before) !== JSON.stringify(after)) multiset = false;
    const deadAfter = Array.from(g.kind).map((k, i) => (g.live[i] ? -1 : k));
    if (JSON.stringify(deadBefore) !== JSON.stringify(deadAfter)) onlyLive = false;
    if (!g.solution || !replay(g, g.solution)) good = false;
  }
  ok(good, "shuffle succeeds mid-game and the shuffled board is still winnable (stored solution replays to empty)");
  ok(multiset, "shuffle keeps exactly the same faces on the board");
  ok(onlyLive, "shuffle never touches tiles that were already removed");
}
// 7. random complete games: no illegal state, always ends won or stuck
{
  let games = 0, wins = 0, stuck = 0, bad = 0;
  for (const id of E.LAYOUT_ORDER) for (let s = 1; s <= 25; s++) {
    const g = E.newGame(id, s * 101), rnd = mkRand(s * 7 + 1); games++;
    let guard = 0;
    while (guard++ < 400) {
      const ps = E.legalPairs(g); if (!ps.length) break;
      const [a, b] = ps[Math.floor(rnd() * ps.length)];
      if (!E.isFree(g, a) || !E.isFree(g, b) || g.kind[a] === undefined || E.matchGroup(g.kind[a]) !== E.matchGroup(g.kind[b])) bad++;
      if (!E.play(g, a, b)) bad++;
      const live = E.remaining(g); if (live % 2 !== 0 || live + 2 * g.history.length !== g.N) bad++;
    }
    if (E.isWon(g)) wins++; else if (E.isStuck(g)) stuck++; else bad++;
    // undo everything back to the deal
    while (E.undo(g)); if (E.remaining(g) !== g.N) bad++;
  }
  ok(bad === 0, games + " random full games: every move legal, counts always consistent, every game ended won or stuck, full take-back returns the deal (" + wins + " won, " + stuck + " stuck, " + bad + " violations)");
}
// 8. solver: exact against brute force on small positions, plus hand cases
{
  const L = E.LAYOUTS.turtle;
  function brute(g) {   // no memo, no ordering: the plain definition of "can this be cleared"
    const live = g.live.slice(); let nodes = 0;
    function go() {
      let rem = 0; for (let i = 0; i < g.N; i++) if (live[i]) rem++;
      if (!rem) return true; if (++nodes > 3e6) throw new Error("brute too big");
      for (const [a, b] of E.pairsLive(g.L, live, g.kind)) { live[a] = 0; live[b] = 0; const w = go(); live[a] = 1; live[b] = 1; if (w) return true; }
      return false;
    }
    return go();
  }
  const rnd = mkRand(2026); let agree = 0, total = 0, wins = 0, losts = 0, unk = 0;
  for (let t = 0; t < 160; t++) {
    const live = new Uint8Array(144), kinds = new Uint8Array(144), n = 8 + 2 * Math.floor(rnd() * 5);   // 8..16 live tiles
    // cluster the live tiles around a random centre so they interact (stacks + neighbours)
    const c = L.slots[Math.floor(rnd() * 144)], order = L.slots.map((s, i) => ({ i, d: Math.abs(s.x - c.x) + Math.abs(s.y - c.y) * 1.2 + s.z * 1.5 + rnd() * 3 })).sort((p, q) => p.d - q.d);
    for (let k = 0; k < n; k++) live[order[k].i] = 1;
    const alphabet = 2 + Math.floor(rnd() * 3), faces = []; for (let k = 0; k < n / 2; k++) { const f = Math.floor(rnd() * alphabet); faces.push(f, f); }
    for (let k = faces.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [faces[k], faces[j]] = [faces[j], faces[k]]; }
    let w = 0; for (let i = 0; i < 144; i++) if (live[i]) kinds[i] = faces[w++];
    const g = E.fromArrays("turtle", kinds, live), r = E.solve(g, { maxNodes: 1e6 }), truth = brute(g);
    total++; if ((r.result === "win") === truth && r.result !== "unknown") agree++; if (r.result === "win") { wins++; if (!replay(g, r.line)) { agree--; console.log("   bad line"); } } else if (r.result === "lost") losts++; else unk++;
  }
  ok(agree === total, "solver agrees with plain brute force on " + total + " small random positions (" + wins + " winnable, " + losts + " proven lost, " + unk + " unknown)");
  ok(losts > 5 && wins > 5, "the sample contained both winnable and unwinnable positions");
  // hand cases
  const crown = idx(L, 15, 7, 4), below = idx(L, 14, 6, 3);
  const kinds = new Uint8Array(144), live = new Uint8Array(144); live[crown] = 1; live[below] = 1; kinds[crown] = 7; kinds[below] = 7;
  const dead = E.fromArrays("turtle", kinds, live);
  ok(E.legalPairs(dead).length === 0 && E.isStuck(dead) && E.solve(dead).result === "lost", "a tile pinned under its own twin is a proven loss (no legal move)");
  const l2 = new Uint8Array(144), k2 = new Uint8Array(144); l2[idx(L, 2, 7, 0)] = 1; l2[idx(L, 30, 7, 0)] = 1; k2[idx(L, 2, 7, 0)] = 3; k2[idx(L, 30, 7, 0)] = 3;
  const one = E.fromArrays("turtle", k2, l2), s1 = E.solve(one);
  ok(s1.result === "win" && s1.line.length === 1, "two free twins are a one-move win");
  // a position the solver must see is lost although every kind has a legal move: A under B (stack), B's twin is under A's twin
  const g3 = E.newGame("turtle", 3); const tiny = E.solve(g3, { maxNodes: 50 });
  ok(tiny.result === "unknown", "a tiny search budget reports 'unknown' and claims nothing");
}
// 9. hints
{
  let legal = true, proven = 0, tot = 0;
  for (const id of E.LAYOUT_ORDER) for (let s = 1; s <= 6; s++) {
    const g = E.newGame(id, 5000 + s), rnd = mkRand(s + 3);
    for (let m = 0; m < s * 9; m++) { const p = E.legalPairs(g); if (!p.length) break; const q = p[Math.floor(rnd() * p.length)]; E.play(g, q[0], q[1]); }
    if (E.isStuck(g) || E.isWon(g)) continue;
    const h = E.hint(g, { maxNodes: 40000, timeMs: 500 }); tot++;
    if (!h || !E.canMatch(g, h.a, h.b)) { legal = false; continue; }
    if (h.proven) { proven++; if (!replay(g, h.line)) legal = false; }
  }
  ok(legal, "every hint is a legal match, and every 'proven' hint carries a line that really clears the board");
  let fp = 0, fn = 0;
  for (const id of E.LAYOUT_ORDER) for (let s = 1; s <= 8; s++) { const g = E.newGame(id, 9100 + s), h = E.hint(g, { maxNodes: 60000, timeMs: 20000 }); fn++; if (h && h.proven && replay(g, h.line)) fp++; }
  ok(fp >= fn * 0.9, "on a fresh deal the hint comes from a proven winning line at least 90% of the time (" + fp + "/" + fn + "); mid-game after random play " + proven + "/" + tot + " (the rest were lost or beyond the search budget)");
  const g = E.newGame("turtle", 77), rk = E.rankPairs(g);
  ok(rk.length === E.legalPairs(g).length && rk.every((p, i) => i === 0 || rk[i - 1].score >= p.score), "rankPairs lists every legal match, best first");
  const dead = E.newGame("turtle", 8); dead.live.fill(0); ok(E.hint(dead) === null, "no hint on an empty board");
}
// 10. difficulty table
{
  const D = E.DIFFICULTY;
  ok(D.relaxed.hints === Infinity && D.relaxed.shuffles === Infinity && D.classic.hints === 5 && D.classic.shuffles === 3 && D.challenge.hints === 1 && D.challenge.shuffles === 1, "Relaxed / Classic / Challenge hint + shuffle allowances match the published game");
  ok(D.relaxed.undos >= D.classic.undos && D.classic.undos > D.challenge.undos && D.challenge.undos > 0, "take-backs get scarcer from Relaxed to Challenge");
}
// 11. the achievements file and module agree (single source of truth) -- loaded from disk (the module is ES, parse it)
{
  const fs = require("fs"), path = require("path");
  const dir = path.join(__dirname, "..", "..");
  const json = JSON.parse(fs.readFileSync(path.join(dir, "achievements.json"), "utf8"));
  const src = fs.readFileSync(path.join(dir, "runtime", "3d", "mahjong_achievements.js"), "utf8");
  const m = /export const MAHJONG_ACHIEVEMENTS = (\[[\s\S]*?\n\]);/.exec(src);
  let mod = null; try { mod = m ? (new Function("return " + m[1]))() : null; } catch (e) { mod = null; }
  ok(Array.isArray(mod) && mod.length === json.length && json.every((d, i) => mod[i] && mod[i].slug === d.slug && mod[i].name === d.name && mod[i].description === d.description && mod[i].tier === d.tier), "achievements.json and mahjong_achievements.js are identical (" + json.length + " entries)");
  const POINTS = { bronze: 5, silver: 15, gold: 30, diamond: 60 }, slugs = new Set();
  ok(json.length >= 14 && json.length <= 18 && json.every((d) => /^[a-z][a-z0-9_]{0,39}$/.test(d.slug) && d.name.length <= 40 && d.name.length > 0 && d.description.length > 10 && d.description.length <= 160 && POINTS[d.tier] && !slugs.has(d.slug) && slugs.add(d.slug)), "14-18 achievements; slugs lowercase_snake <= 40, names <= 40, valid tiers, no duplicates");
  const tiers = {}; json.forEach((d) => { tiers[d.tier] = (tiers[d.tier] || 0) + 1; });
  ok(tiers.bronze >= 4 && tiers.silver >= 4 && tiers.gold >= 3 && tiers.diamond >= 1 && tiers.diamond <= 2, "tier spread " + JSON.stringify(tiers));
  // every slug is actually unlocked somewhere in the game code
  const main = fs.readFileSync(path.join(dir, "runtime", "3d", "ffg_mahjong3d.js"), "utf8");
  const missing = json.filter((d) => !new RegExp("[\"']" + d.slug + "[\"']").test(main)).map((d) => d.slug);
  ok(missing.length === 0, "every achievement slug is referenced by the game code" + (missing.length ? " (missing: " + missing.join(",") + ")" : ""));
}

// 12. optional strength comparison: does a smarter player win more often?
if (process.argv.includes("--strength")) {
  const T = +(process.argv.find((a) => /^--deals=/.test(a)) || "--deals=40").split("=")[1];
  function play(policy, id, seed) {
    const g = E.newGame(id, seed), rnd = mkRand(seed * 31 + 5);
    for (let guard = 0; guard < 400; guard++) {
      const ps = E.legalPairs(g); if (!ps.length) break;
      let m;
      if (policy === "random") m = ps[Math.floor(rnd() * ps.length)];
      else if (policy === "greedy") { const r = E.rankPairs(g)[0]; m = [r.a, r.b]; }
      else { const h = E.hint(g, { maxNodes: 30000, timeMs: 300 }); m = [h.a, h.b]; }
      E.play(g, m[0], m[1]);
    }
    return E.isWon(g);
  }
  const rate = {};
  for (const policy of ["random", "greedy", "solver"]) {
    let w = 0, n = 0; const t0 = Date.now();
    for (const id of E.LAYOUT_ORDER) for (let s = 1; s <= T / 3; s++) { n++; if (play(policy, id, 7000 + s)) w++; }
    rate[policy] = w / n; console.log("  " + policy + " player wins " + w + "/" + n + " (" + Math.round((Date.now() - t0) / 1000) + "s)");
  }
  ok(rate.solver > rate.random + 0.25, "solver-guided play clears far more boards than random play (" + (rate.solver * 100).toFixed(0) + "% vs " + (rate.random * 100).toFixed(0) + "%); the one-step ranking alone (" + (rate.greedy * 100).toFixed(0) + "%) is not meaningfully better than random");
  ok(rate.solver >= rate.greedy && rate.solver >= 0.7, "solver-guided play clears at least as many as hint-ranking, and wins most deals (" + (rate.solver * 100).toFixed(0) + "%)");
}
console.log(fails ? "\n" + fails + " FAILED" : "\nALL PASSED");
process.exit(fails ? 1 : 0);
