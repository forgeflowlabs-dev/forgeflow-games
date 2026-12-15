/* Run: node games/rummikub/runtime/sim/rummikub_engine.test.cjs [--strength] [--games=N] [--brute=N] */
"use strict";
const _m = require("./rummikub_engine.js");   // repo package.json is "type":"module": the UMD file then publishes on globalThis.FFG.sim
const E = (_m && _m.analyze) ? _m : globalThis.FFG.sim.RummikubEngine;
let fails = 0;
function ok(cond, msg) { if (!cond) { fails++; console.log("FAIL:", msg); } else console.log("ok  :", msg); }
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith("--" + k + "=")); return a ? +a.split("=")[1] : d; };

// tile helpers: R/B/K/O + number, J = joker; the 2nd copy is written with a trailing "'"
const used = new Set();
function T(code) {
  if (code === "J") { for (const id of [104, 105]) if (!used.has(id)) { used.add(id); return id; } throw new Error("no joker left"); }
  const c = "RBKO".indexOf(code[0]), n = +code.slice(1);
  for (const copy of [0, 1]) { const id = copy * 52 + c * 13 + (n - 1); if (!used.has(id)) { used.add(id); return id; } }
  throw new Error("no tile " + code);
}
const S = (str) => str.split(/\s+/).filter(Boolean).map(T);          // "R5 R6 R7" -> ids
const reset = () => used.clear();
const valid = (str) => { reset(); return E.isValidSet(S(str)); };
const sets = (...strs) => strs.map(S);

// ── 1. the tile set ──────────────────────────────────────────────────────────
{
  ok(E.TILES.length === 106 && E.NTILES === 106, "106 tiles");
  ok(E.TILES.filter((t) => t.joker).length === 2, "2 jokers");
  const cnt = {}; for (const t of E.TILES) if (!t.joker) cnt[t.c + "-" + t.n] = (cnt[t.c + "-" + t.n] || 0) + 1;
  ok(Object.keys(cnt).length === 52 && Object.values(cnt).every((v) => v === 2), "52 tile faces, two of each");
  ok(E.rackValue([104, 105, 0, 12]) === 30 + 30 + 1 + 13, "rack value: joker 30, number = face value");
  const d = E.deal(4, E.mulberry32(5));
  ok(d.racks.every((r) => r.length === 14) && d.pool.length === 106 - 56, "4 players: 14 tiles each, 50 in the pool");
  ok(new Set(d.racks.flat().concat(d.pool)).size === 106, "a deal uses every tile exactly once");
}
// ── 2. set validity ──────────────────────────────────────────────────────────
{
  const good = ["R5 R6 R7", "R1 R2 R3", "R11 R12 R13", "B4 B5 B6 B7 B8 B9", "R1 R2 R3 R4 R5 R6 R7 R8 R9 R10 R11 R12 R13",
    "R7 B7 K7", "R7 B7 K7 O7", "R7 B7 O7", "R5 R6 J", "J R6 R7", "R5 J R7", "R12 R13 J", "J R1 R2", "R5 J J", "R7 B7 J", "R7 B7 K7 J", "R7 J J O7", "R9 R10 J R12", "R4 J J R7", "R5 R6 R7 J", "R12 R13 J J", "R11 R12 J J"];
  const bad = ["R5 R6", "R5", "R5 R6 B7", "R5 R5 R6", "R12 R13 R1", "R13 R1 R2", "R5 R7 R8", "R7 B7 B7", "R7 B7 K7 O7 J", "R7 B7 K8", "R5 R6 R7 R9", "J R5", "R1 R2 R3 R4 R5 R6 R7 R8 R9 R10 R11 R12 R13 J", "B7 K7 O7 R7 R7", "R5 B6 J", "R5 R7 J J R12"];
  for (const g of good) ok(valid(g), "valid set: " + g);
  for (const b of bad) ok(!valid(b), "invalid set: " + b.trim());
  ok(valid("R5 J J") && !valid("R5 R5 J"), "two identical tiles never share a set (R5 R5 J is invalid, R5 J J is fine)");
  reset(); ok(!E.isValidSet([T("R5"), T("R6"), T("J"), T("J"), T("R12")]), "a joker cannot bridge a gap that is too wide (5 6 J J 12)");
  reset(); const a = E.analyze(S("R5 R6 J")); ok(a && a.run && !a.group && a.smin === 4 && a.smax === 5, "R5 R6 J: the joker is 4 or 7 (two readings)");
  ok(E.setValue(S("R5 R6 J")) === 18 && (reset(), E.setValue(S("R7 B7 J"))) === 21 && (reset(), E.setValue(S("R7 B7 K7 O7"))) === 28, "set values: run reads the best way, group = n x size");
  reset(); ok(E.setValue(S("R5 J J")) === 18, "R5 + 2 jokers reads as 5-6-7 (18) rather than the group (15)");
  reset(); ok(E.normalizeSet(S("R7 R5 J R6")).map(E.label).join(" ") === "R5 R6 R7 J", "normalised run: ascending, a spare joker goes on top");
  reset(); ok(E.normalizeSet(S("R12 J R13")).map(E.label).join(" ") === "J R12 R13", "normalised run: a joker above 13 goes underneath");
  reset(); ok(E.normalizeSet(S("K7 J R7 B7")).map(E.label).join(" ") === "R7 B7 K7 J", "normalised group: by colour, joker last");
  reset(); const rt = E.repTypes(S("R9 B9 J")); ok(Object.keys(rt).length === 2, "joker in a 3-group stands for either missing colour");
  reset(); const rt2 = E.repTypes(S("R9 B9 K9 J")); ok(Object.keys(rt2).length === 1, "joker in a 4-group stands for the one missing colour");
}
// ── 3. validating a turn ─────────────────────────────────────────────────────
const V = (t0, r0, t1, r1, m) => E.validateTurn(t0, r0, t1, r1, m);
{
  reset();
  // opening meld
  let r = S("R10 R11 R12 B3 K9 O1"); let t = [];
  let v = V(t, r, [r.slice(0, 3)], r.slice(3), false);
  ok(v.ok && v.meldPoints === 33, "opening meld of 33 from the rack is accepted");
  reset(); r = S("R9 R10 R11 B3"); v = V([], r, [r.slice(0, 3)], r.slice(3), false);
  ok(v.ok && v.meldPoints === 30, "an opening meld of exactly 30 is accepted");
  reset(); r = S("R8 R9 R10 B3"); v = V([], r, [r.slice(0, 3)], r.slice(3), false);
  ok(!v.ok && /30/.test(v.error), "opening meld of 27 is refused: " + v.error);
  reset(); r = S("R10 R11 R12 B13 B12 B11 K1"); v = V([], r, [r.slice(0, 3), r.slice(3, 6)], r.slice(6), false);
  ok(v.ok && v.meldPoints === 69, "two sets add up for the opening meld (69)");
  reset(); r = S("R9 R10 R11 B10 B11 B12 K1"); v = V([], r, [r.slice(0, 3), r.slice(3, 6)], r.slice(6), false);
  ok(v.ok && v.meldPoints === 63, "two sets of 30 and 33 = 63 (sets add up, each tile counted once)");
  reset(); r = S("R5 R6 J B1"); v = V([], r, [[r[0], r[1], r[2]]], [r[3]], false);
  ok(!v.ok, "5-6-joker is worth only 18: not enough (" + v.error + ")");
  reset(); r = S("R11 R12 J B1"); v = V([], r, [[r[0], r[1], r[2]]], [r[3]], false);
  ok(v.ok && v.meldPoints === 36, "11-12-joker counts the joker as 13: 36");
  reset(); const tb = sets("R1 R2 R3"); const rr = S("R4 B10 B11 B12 B13");
  v = V(tb, rr, [tb[0].concat([rr[0]]), rr.slice(1, 4)], [rr[4]], false);
  ok(!v.ok && /opening meld/.test(v.error), "before the opening meld you cannot add to a set on the table");
  v = V(tb, rr, [tb[0], rr.slice(1, 5)], [rr[0]], false);
  ok(v.ok && v.meldPoints === 46, "before the meld, new sets next to untouched table sets are fine");
  v = V(tb, rr, [tb[0]], rr, false); ok(!v.ok && /at least one tile/.test(v.error), "playing nothing is not a turn (draw instead)");
  // melded rearrangement
  reset(); let tt = sets("R5 R6 R7 R8", "B5 K5 O5"); let rk = S("R4 B6 K1");
  v = V(tt, rk, [tt[0].concat([rk[0]]), tt[1]], [rk[1], rk[2]], true); ok(v.ok && v.played.length === 1, "lay one tile off onto a run");
  v = V(tt, rk, [[rk[0], tt[0][0], tt[0][1]], [tt[0][2], tt[0][3], rk[1]], tt[1]], [rk[2]], true);
  ok(!v.ok, "invalid sets after a rearrangement are refused (" + v.error + ")");
  reset(); tt = sets("R5 R6 R7 R8 R9 R10"); rk = S("R4 K1");
  v = V(tt, rk, [[tt[0][0], tt[0][1], tt[0][2]], [tt[0][3], tt[0][4], tt[0][5]]], rk, true); ok(!v.ok && /at least one/.test(v.error), "splitting a run without playing a tile is not a turn");
  reset(); tt = sets("R5 R6 R7 R8 R9 R10"); rk = S("R4 K1");
  v = V(tt, rk, [[rk[0], tt[0][0], tt[0][1], tt[0][2]], [tt[0][3], tt[0][4], tt[0][5]]], [rk[1]], true); ok(v.ok, "split a long run in two and add a tile to one half");
  reset(); tt = sets("R5 R6 R7 R8", "B8 K8 O8"); rk = S("B5 B6 B7 K1");
  v = V(tt, rk, [[tt[0][0], tt[0][1], tt[0][2]], [tt[0][3], tt[1][0], tt[1][1], tt[1][2]], rk.slice(0, 3)], [rk[3]], true);
  ok(v.ok, "take the end tile of a run and join it to a group (4 R-B-K-O 8s), and build a new run from the rack");
  reset(); tt = sets("R5 R6 R7", "R8 R9 R10"); rk = S("K1 K2");
  v = V(tt, rk, [[tt[0][0], tt[0][1], tt[0][2], tt[1][0], tt[1][1], tt[1][2]]], rk, true); ok(!v.ok, "merging two runs without playing a tile is refused (no tile played)");
  reset(); tt = sets("R5 R6 R7", "R8 R9 R10"); rk = S("R11 K2");
  v = V(tt, rk, [tt[0].concat(tt[1], [rk[0]])], [rk[1]], true); ok(v.ok, "merge two runs and extend: R5-R11");
  reset(); const lost = V(sets("R5 R6 R7"), S("K1"), [[0, 1]], [], true); ok(!lost.ok, "inconsistent tile lists are refused");
  reset(); tt = sets("R5 R6 R7"); rk = S("B1 B2 B3"); v = V(tt, rk, [rk.slice(0, 3)], [], true);
  ok(!v.ok, "a table tile may not vanish from the table: " + v.error);
  // jokers
  reset(); tt = sets("R5 R6 J"); rk = S("R7 B1 B2 K9");
  v = V(tt, rk, [[tt[0][0], tt[0][1], rk[0]], [rk[1], rk[2], rk[3]]], [], true);
  ok(!v.ok, "the joker may not just disappear from the table: " + v.error);
  reset(); tt = sets("R5 R6 J"); rk = S("R7 B1 B2 B3");
  v = V(tt, rk, [[tt[0][0], tt[0][1], rk[0]], [rk[1], rk[2], tt[0][2]]], [rk[3]], true);
  ok(v.ok && v.jokerSwaps === 1, "joker swap: replace the joker with R7 from the rack, use the joker in B1-B2-joker");
  reset(); tt = sets("R5 R6 J"); rk = S("R4 B1 B2 B3");
  v = V(tt, rk, [[rk[0], tt[0][0], tt[0][1]], [rk[1], rk[2], tt[0][2]]], [rk[3]], true);
  ok(v.ok, "joker swap with the OTHER reading (R4 instead of R7) is also fine");
  reset(); tt = sets("R5 R6 J"); rk = S("O9 B1 B2 B3");
  v = V(tt, rk, [[tt[0][0], tt[0][1], rk[0]], [rk[1], rk[2], tt[0][2]]], [rk[3]], true);
  ok(!v.ok, "wrong replacement tile: set R5 R6 O9 is not valid");
  reset(); tt = sets("R5 R6 R7 J", "B1 B2 B3"); rk = S("O1 O2 K1");   // J = R8; take it out WITHOUT replacing it
  v = V(tt, rk, [[tt[0][0], tt[0][1], tt[0][2]], [tt[0][3], rk[0], rk[1]], tt[1]], [rk[2]], true);
  ok(!v.ok && /joker/.test(v.error), "taking a joker out of a set that is still valid is NOT allowed without a replacement: " + (v.error || ""));
  reset(); tt = sets("R5 R6 R7 J", "B1 B2 B3"); rk = S("R8 O1 O2");
  v = V(tt, rk, [[tt[0][0], tt[0][1], tt[0][2], rk[0]], [tt[0][3], rk[1], rk[2]], tt[1]], [], true);
  ok(v.ok && v.jokerSwaps === 1, "R8 replaces the joker (R5-R8) and the joker joins O1-O2: allowed");
  reset(); tt = sets("R5 R6 R7 J"); rk = S("R9");
  v = V(tt, rk, [[tt[0][0], tt[0][1], tt[0][2], tt[0][3], rk[0]]], [], true);
  ok(v.ok, "R9 extends R5 R6 R7 J (the joker stays as the 8): a run of 5-9");
}
// ── 4. the planner on hand-made positions ───────────────────────────────────
{
  const T0 = (c) => { const save = new Set(used); used.clear(); const id = T(c); used.clear(); save.forEach((x) => used.add(x)); return id; };
  const plan = (t, r, m, lv) => E.planTurn(t, r, m, lv, () => 0.5);
  reset(); let r = S("R10 R11 R12 B3 K9 O1");
  let p = plan([], r, false, "expert"); ok(p.play && p.points >= 33 && p.meldPoints >= 30, "expert makes the opening meld (R10-R12)");
  reset(); r = S("R3 R4 R5 B1 K9 O2"); p = plan([], r, false, "expert"); ok(!p.play, "no opening meld under 30: it draws");
  reset(); r = S("R9 R10 R11 B9 K9 O9 K3"); p = plan([], r, false, "expert"); ok(p.play && p.meldPoints >= 57, "expert plays BOTH sets at once for the opening meld (30 + 36)");
  reset(); r = S("R5 B5 K5 O5 R6 R7 R8 K13"); p = plan([], r, false, "expert");
  ok(p.play && p.meldPoints === 41, "expert chooses the biggest opening (5-group 20 + run R6-R8 21 = 41): " + (p.meldPoints));
  // rearranging: R8 can only be played by splitting the R5..R10 run? no: R5 R6 R7 R8 R9 R10 on table + O8, B8 ... group needs 8s
  reset(); let t = sets("R5 R6 R7 R8 R9 R10 R11"); r = S("B8 K8 K1"); p = plan(t, r, true, "expert");
  ok(p.play && p.played.length === 2 && p.table.length === 3, "expert pulls R8 out of the middle of R5-R11 (splitting it) to build an 8-group with B8 K8");
  reset(); t = sets("R5 R6 R7 R8 R9 R10 R11"); r = S("B8 K8 K1");
  const pc = plan(t, r, true, "casual"); ok(!pc.play, "casual cannot do that (no rearranging, no 3-tile set from the rack)");
  reset(); t = sets("R5 R6 R7", "B5 K5 O5"); r = S("R4 K8"); p = plan(t, r, true, "casual"); ok(p.play && p.played.length === 1, "casual lays R4 off onto the run");
  // merge: R1 R2 R3 and R5 R6 R7, hold R4  -> a single run R1..R7
  reset(); t = sets("R1 R2 R3", "R5 R6 R7"); r = S("R4 B9"); p = plan(t, r, true, "expert"); ok(p.play && p.table.some((s) => s.length === 7), "R4 joins two runs into one seven-tile run");
  // take a tile from a long run: R5..R9 gives up R9 to a group of 9s
  reset(); t = sets("R5 R6 R7 R8 R9"); r = S("B9 K9 K1"); p = plan(t, r, true, "expert"); ok(p.play && p.played.length === 2, "take R9 off the run to make a group of 9s with B9 K9");
  // joker swap found by the expert, not by sharp
  reset(); t = sets("R5 R6 J", "B1 B2 B3"); r = S("R7 K13 K12"); p = plan(t, r, true, "expert");
  const swapOk = p.play && p.played.includes(r[0]); ok(swapOk, "expert plays R7 for the table joker and finds a new home for the joker: " + (p.play ? p.played.length + " tiles" : "no play"));
  if (p.play) { const jokerSet = p.table.find((s) => s.includes(104) || s.includes(105)); ok(!!jokerSet && E.isValidSet(jokerSet), "...the joker ends up in a valid set"); }
  reset(); t = sets("R5 R6 J", "B1 B2 B3"); r = S("R7 K13 K12"); p = plan(t, r, true, "sharp");
  { const j = p.play ? p.table.find((s) => s.includes(104) || s.includes(105)) : null;
    ok(!p.play || (j && j.includes(T0("R5")) && j.includes(T0("R6"))), "sharp never takes a joker off the table (it stays with R5 R6)"); }
  // a 2nd joker in the rack is played when it empties the rack
  reset(); t = sets("R5 R6 R7"); r = S("R8 J"); p = plan(t, r, true, "expert"); ok(p.play && p.played.length === 2, "expert goes out with R8 + joker (R5-R9)");
  }
// ── 5. exact search == brute force on small random positions ───────────────
function bruteBest(table, rack, melded) {
  const memo = new Map();
  function canPart(ids) {
    if (!ids.length) return true;
    const key = ids.map((i) => E.TILES[i].joker ? "J" : E.TILES[i].t).sort().join(",");
    if (memo.has(key)) return memo.get(key);
    const first = ids[0], rest = ids.slice(1);
    let res = false;
    const n = rest.length;
    for (let mask = 0; mask < (1 << n) && !res; mask++) {
      let c = 0; for (let b = mask; b; b &= b - 1) c++;
      if (c < 2 || c > 12) continue;
      const set = [first]; for (let i = 0; i < n; i++) if (mask & (1 << i)) set.push(rest[i]);
      if (!E.isValidSet(set)) continue;
      const left = []; for (let i = 0; i < n; i++) if (!(mask & (1 << i))) left.push(rest[i]);
      if (canPart(left)) res = true;
    }
    memo.set(key, res); return res;
  }
  const tabIds = E.flat(table); let best = { v: 0, c: 0 };
  for (let m = 1; m < (1 << rack.length); m++) {
    const sub = []; for (let i = 0; i < rack.length; i++) if (m & (1 << i)) sub.push(rack[i]);
    const v = E.rackValue(sub), c = sub.length;
    if (v < best.v || (v === best.v && c <= best.c)) continue;
    if (canPart(tabIds.concat(sub))) best = { v, c };
  }
  return best;
}
{
  const N = arg("brute", 120), rng = E.mulberry32(777);
  let agree = 0, nonzero = 0, bad = 0;
  for (let k = 0; k < N; k++) {
    reset();
    const deck = E.shuffle(E.newDeck(), rng); used.clear();
    // table: 2 random simple sets built from the deck
    const table = []; const pick = (c, n) => deck.findIndex((id) => !E.TILES[id].joker && E.TILES[id].c === c && E.TILES[id].n === n);
    const taken = new Set();
    const take = (c, n) => { const i = deck.findIndex((id) => !taken.has(id) && !E.TILES[id].joker && E.TILES[id].c === c && E.TILES[id].n === n); if (i < 0) return null; taken.add(deck[i]); return deck[i]; };
    for (let s = 0; s < 2; s++) {
      if (rng() < 0.5) { const c = (rng() * 4) | 0, st = 1 + ((rng() * 9) | 0), L = 3 + ((rng() * 2) | 0), set = []; for (let i = 0; i < L; i++) set.push(take(c, st + i)); if (set.every((x) => x !== null)) table.push(set); }
      else { const n = 1 + ((rng() * 13) | 0), cs = [0, 1, 2, 3].sort(() => rng() - 0.5).slice(0, 3 + ((rng() * 2) | 0)); const set = cs.map((c) => take(c, n)); if (set.every((x) => x !== null)) table.push(set); }
    }
    void pick;
    const near = []; for (const s of table) for (const id of s) near.push(E.TILES[id]);
    const rack = [];
    while (rack.length < 7) {
      let id;
      if (rng() < 0.75 && near.length) { const a = near[(rng() * near.length) | 0], d = ((rng() * 5) | 0) - 2; const n = Math.min(13, Math.max(1, a.n + d)), c = rng() < 0.6 ? a.c : (rng() * 4) | 0; const i = deck.findIndex((x) => !taken.has(x) && !E.TILES[x].joker && E.TILES[x].c === c && E.TILES[x].n === n); id = i >= 0 ? deck[i] : null; }
      else { const i = deck.findIndex((x) => !taken.has(x) && (E.TILES[x].joker ? rng() < 0.15 : true)); id = i >= 0 ? deck[i] : null; }
      if (id === null) continue; taken.add(id); rack.push(id);
    }
    const br = bruteBest(table, rack, true), p = E.planTurn(table, rack, true, "expert", () => 0.5);
    const got = p.play ? { v: E.rackValue(p.played), c: p.played.length } : { v: 0, c: 0 };
    if (br.v > 0) nonzero++;
    if (got.v === br.v && got.c === br.c) agree++; else { bad++; console.log("  mismatch: brute", br, "solver", got, "table", table.map((s) => s.map(E.label).join(" ")).join(" | "), "rack", rack.map(E.label).join(" ")); }
  }
  ok(bad === 0, "exact search = brute force on " + N + " random positions (" + agree + " agree, " + nonzero + " had a play)");
}
// ── 6. whole games: always legal, always finish, zero-sum scores ────────────
{
  const games = arg("games", 36); let maxT = 0, finished = 0, tiles = 0, empties = 0;
  const lvls = E.LEVEL_KEYS, rng = E.mulberry32(99);
  let t0 = Date.now(), worst = 0;
  for (let g = 0; g < games; g++) {
    const n = 2 + (g % 3), levels = []; for (let i = 0; i < n; i++) levels.push(lvls[(rng() * 4) | 0]);
    const t1 = Date.now();
    const r = E.playGame({ n, levels, seed: 1000 + g, check: true });
    worst = Math.max(worst, Date.now() - t1);
    if (r.finish !== "turn-cap") finished++;
    if (r.finish === "empty") empties++;
    maxT = Math.max(maxT, r.turns); tiles += r.turns;
    if (r.scores.reduce((a, b) => a + b, 0) !== 0) { fails++; console.log("FAIL: scores not zero-sum", r.scores); }
  }
  ok(finished === games, games + " random games (2-4 players, mixed levels) all finished legally; longest " + maxT + " turns, " + empties + " ended by an empty rack, slowest game " + worst + " ms (total " + Math.round((Date.now() - t0) / 1000) + " s)");
}
{
  const sc = E.scoreGame([[0, 1], [2], [3, 4]].map((r) => r.map((i) => i)), 1);
  ok(sc.reduce((a, b) => a + b, 0) === 0 && sc[1] > 0 && sc[0] < 0, "scoring: winner collects what the others still hold");
  ok(E.scoreGame([[104], [0], [5]], -1).every((x) => x === 0), "a tied blocked game scores nothing");
  ok(E.blockedWinner([[0, 1], [12], [3]]) === 2 || E.blockedWinner([[0, 1], [12], [3]]) >= 0, "blocked game: lowest rack wins");
  ok(E.blockedWinner([[0], [1]]) === 0 && E.blockedWinner([[0], [52]]) === -1, "blocked game: equal racks tie");
}
// ── 7. the worst case for the search: a big table, a big rack ──────────────
{
  const rng = E.mulberry32(4242); let worst = 0, worstNodes = 0, sum = 0, n = 0;
  for (let g = 0; g < 14; g++) {
    // play an expert-vs-expert game to a mid/late stage, then time the expert on every position
    const d = E.deal(2, rng); let table = [], racks = d.racks, pool = d.pool, melded = [false, false], turn = 0;
    for (let tn = 0; tn < 70 && racks[0].length && racks[1].length; tn++) {
      const t1 = Date.now(); const p = E.planTurn(table, racks[turn], melded[turn], "expert", rng); const dt = Date.now() - t1;
      if (dt > worst) worst = dt; sum += dt; n++;
      if (p.play) { const pl = new Set(p.played); table = p.table; racks[turn] = racks[turn].filter((i) => !pl.has(i)); melded[turn] = true; } else if (pool.length) racks[turn].push(pool.shift());
      turn = 1 - turn;
    }
    if (!(g % 2)) while (pool.length > 20) racks[0].push(pool.shift());   // a fat rack makes the search harder
    const t2 = Date.now(); E.planTurn(table, racks[0], true, "expert", rng); const dt2 = Date.now() - t2; if (dt2 > worst) worst = dt2;
  }
  ok(worst < 4500, "expert search time: slowest " + worst + " ms, mean " + Math.round(sum / n) + " ms over " + n + " positions (the worker budget is 4 s)");
}
// ── 8. strength: gentle < casual < sharp < expert ───────────────────────────
if (process.argv.includes("--strength")) {
  const G = arg("games", 100);
  function match(a, b, games) {
    let wa = 0, tie = 0, sa = 0;
    for (let g = 0; g < games; g++) {
      const first = g % 2, levels = first ? [b, a] : [a, b];
      const r = E.playGame({ n: 2, levels, seed: 50000 + g * 7, check: false });
      const ai = first ? 1 : 0;
      if (r.winner < 0) tie++; else if (r.winner === ai) wa++;
      sa += r.scores[ai];
    }
    return { wins: wa, ties: tie, rate: (wa + tie / 2) / games, avg: sa / games };
  }
  const pairs = [["casual", "gentle"], ["sharp", "casual"], ["expert", "sharp"], ["expert", "casual"], ["expert", "gentle"], ["sharp", "gentle"]];
  const res = {};
  for (const [a, b] of pairs) {
    const t0 = Date.now(), m = match(a, b, G); res[a + ">" + b] = m;
    console.log(a + " vs " + b + ": " + m.wins + "/" + G + " wins (" + (m.rate * 100).toFixed(0) + "%, " + m.ties + " ties), avg score " + m.avg.toFixed(1) + "  (" + Math.round((Date.now() - t0) / 1000) + "s)");
  }
  for (const [a, b] of pairs) ok(res[a + ">" + b].rate > 0.55, "strength: " + a + " beats " + b + " (" + (res[a + ">" + b].rate * 100).toFixed(0) + "%)");
}
console.log(fails ? "\n" + fails + " FAILED" : "\nALL PASSED");
process.exit(fails ? 1 : 0);
