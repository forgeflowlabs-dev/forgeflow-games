/* Run: node games/dominoes/runtime/sim/dominoes_engine.test.cjs [--strength] [--games=N] */
"use strict";
const fs = require("fs"), path = require("path");
const _m = require("./dominoes_engine.js");   // repo package.json is "type":"module": the UMD file then publishes on globalThis.FFG.sim
const E = (_m && _m.newRound) ? _m : globalThis.FFG.sim.DominoesEngine;
let fails = 0;
function ok(cond, msg) { if (!cond) { fails++; console.log("FAIL:", msg); } else console.log("ok  :", msg); }
const id = E.tileId;

function checkInvariants(s, where) {
  const seen = new Set();
  const add = (t) => { if (seen.has(t)) return false; seen.add(t); return true; };
  let good = true;
  for (const h of s.hands) for (const t of h) if (!add(t)) good = false;
  for (const t of s.bone) if (!add(t)) good = false;
  for (const c of s.chain) if (!add(c.id)) good = false;
  if (!good || seen.size !== 28) return where + ": tiles not conserved (" + seen.size + ")";
  for (let i = 0; i < s.chain.length; i++) {
    const c = s.chain[i];
    if (Math.min(c.l, c.r) !== E.loOf(c.id) || Math.max(c.l, c.r) !== E.hiOf(c.id)) return where + ": chain tile pips wrong";
    if (i > 0 && s.chain[i - 1].r !== c.l) return where + ": chain halves do not touch at " + i;
  }
  if (s.chain.length) { if (s.ends[0] !== s.chain[0].l || s.ends[1] !== s.chain[s.chain.length - 1].r) return where + ": ends out of sync"; }
  else if (s.ends) return where + ": ends set on empty chain";
  return null;
}
// play a whole round with a move source; returns {s, log}
function playOut(s, pick, hook) {
  let guard = 0;
  while (!s.over && guard++ < 500) {
    const p = s.turn, moves = E.legalMoves(s, p);
    if (moves.length) { const mv = pick(s, p, moves); E.play(s, mv); if (hook) hook(s); }
    else if (E.canDraw(s)) { E.draw(s); if (hook) hook(s); }
    else { E.pass(s); if (hook) hook(s); }
  }
  return s;
}

// 1. the set
{
  ok(E.ALL.length === 28 && new Set(E.ALL).size === 28, "28 distinct tiles");
  ok(E.ALL.reduce((a, t) => a + E.pipsOf(t), 0) === 168, "168 pips in the double-six set");
  ok(E.ALL.filter(E.isDouble).length === 7, "seven doubles");
  ok(id(5, 3) === id(3, 5) && E.loOf(id(5, 3)) === 3 && E.hiOf(id(5, 3)) === 5, "tile ids are order independent");
  for (let v = 0; v <= 6; v++) if (E.ALL.filter((t) => E.hasPip(t, v)).length !== 7) { ok(false, "7 tiles carry each value"); break; }
  ok(true, "each pip value sits on exactly 7 tiles");
}
// 2. dealing and the opener
{
  const r = E.rng(5);
  for (const n of [2, 3, 4]) {
    const s = E.newRound({ n, rand: r });
    ok(s.hands.length === n && s.hands.every((h) => h.length === 7) && s.bone.length === 28 - 7 * n, n + " players: 7 tiles each, boneyard " + s.bone.length);
    ok(checkInvariants(s, "deal") === null, n + " players: deal is a clean partition of the 28 tiles");
  }
  const s = E.newRound({ n: 2, hands: [[id(1, 2), id(3, 3), id(0, 4), id(5, 6), id(2, 2), id(0, 1), id(1, 1)], [id(6, 6), id(4, 4), id(0, 0), id(2, 3), id(1, 5), id(4, 5), id(3, 6)]], bone: [] });
  ok(s.opener.p === 1 && s.opener.id === id(6, 6) && s.turn === 1, "highest double (6-6) opens and its holder is on turn");
  const s2 = E.newRound({ n: 2, hands: [[id(1, 2), id(0, 4), id(5, 6), id(0, 1), id(2, 4), id(1, 3), id(0, 3)], [id(4, 5), id(0, 2), id(3, 5), id(1, 4), id(2, 6), id(0, 6), id(1, 6)]], bone: [] });
  ok(s2.opener.id === id(5, 6) && s2.opener.p === 0, "no double anywhere: the heaviest tile (5-6) opens");
  const s3 = E.newRound({ n: 2, hands: [[id(4, 6), id(0, 4), id(0, 1), id(1, 2), id(2, 4), id(1, 3), id(0, 3)], [id(5, 5), id(0, 2), id(3, 5), id(1, 4), id(2, 6), id(0, 6), id(1, 6)]], bone: [] });
  ok(s3.opener.id === id(5, 5), "a double beats a heavier plain tile (5-5 over 4-6)");
  ok(E.legalMoves(s, 1).length === 1 && E.legalMoves(s, 1)[0].id === id(6, 6) && E.legalMoves(s, 0).length === 0, "before the opening tile only the opener has a (forced) move");
  let threw = false; try { E.play(s, { id: id(4, 4), end: "R" }); } catch (e) { threw = true; }
  ok(threw, "opening with another tile is rejected");
}
// 3. legal moves, both ends, doubles, laying
{
  const H3 = [[id(6, 6), id(0, 6), id(3, 4), id(1, 2), id(0, 0), id(2, 5), id(1, 3)], [id(4, 6), id(2, 2), id(5, 5), id(4, 4), id(1, 1), id(3, 3), id(0, 5)]];
  const s = E.newRound({ n: 2, hands: H3, bone: E.ALL.filter((t) => !H3[0].includes(t) && !H3[1].includes(t)) });
  E.play(s, { id: id(6, 6), end: "R" });
  ok(s.ends[0] === 6 && s.ends[1] === 6 && s.turn === 1, "after 6-6 both ends read 6 and the other player is up");
  const m = E.legalMoves(s, 1).map((x) => x.id + x.end).sort();
  ok(m.join() === [id(4, 6) + "L", id(4, 6) + "R"].sort().join(), "6-4 can go on either end; nothing else matches 6 (" + m.join() + ")");
  E.play(s, { id: id(4, 6), end: "L" });
  ok(s.ends[0] === 4 && s.ends[1] === 6 && s.chain[0].id === id(4, 6) && s.chain[0].l === 4 && s.chain[0].r === 6, "6-4 laid on the left shows its 4 outward");
  const m0 = E.legalMoves(s, 0).map((x) => x.id + x.end).sort();
  ok(m0.join() === [id(0, 6) + "R", id(3, 4) + "L"].sort().join(), "player 0 matches 4 on the left (3-4) and 6 on the right (0-6): " + m0.join());
  E.play(s, { id: id(0, 6), end: "R" });
  ok(s.ends[1] === 0 && s.chain[s.chain.length - 1].l === 6 && s.chain[s.chain.length - 1].r === 0, "0-6 laid on the right shows its 0 outward");
  let threw = false; try { E.play(s, { id: id(5, 5), end: "L" }); } catch (e) { threw = true; }
  ok(threw, "a tile that matches neither end is rejected");
  threw = false; try { E.play(s, { id: id(4, 4), end: "R" }); } catch (e) { threw = true; }
  ok(threw, "a tile with no pip on that end is rejected (4-4 on a 0 end)");
  ok(checkInvariants(s, "laying") === null, "chain stays consistent after plays");
}
// 4. drawing, passing and the block game
{
  const mk = (variant, bone) => E.newRound({ n: 2, variant, hands: [[id(6, 6), id(1, 1), id(2, 2), id(3, 3), id(4, 4), id(5, 5), id(0, 0)], [id(1, 2), id(2, 3), id(3, 4), id(1, 3), id(2, 4), id(1, 4), id(0, 1)]], bone });
  const d = mk("draw", [id(0, 6), id(0, 2)]);
  E.play(d, { id: id(6, 6), end: "R" });   // opener plays 6-6; player 1 holds no 6
  ok(E.legalMoves(d, 1).length === 0 && E.canDraw(d) && !E.mustPass(d), "stuck with a boneyard in the draw game: draw, do not pass");
  let threw = false; try { E.pass(d); } catch (e) { threw = true; }
  ok(threw, "cannot pass while the boneyard still has tiles");
  const t = E.draw(d);
  ok(t === id(0, 2) && d.hands[1].length === 8 && d.bone.length === 1, "draw takes the top tile of the boneyard");
  ok(d.lacks[1].join() === "6,6", "a draw tells the AI the player had no 6");
  E.draw(d);
  ok(d.bone.length === 0 && E.legalMoves(d, 1).length === 2, "second draw found 0-6 which now fits either 6 end");
  threw = false; try { E.draw(d); } catch (e) { threw = true; }
  ok(threw, "cannot draw when a play exists");
  const b = mk("block", [id(0, 6), id(0, 2)]);
  E.play(b, { id: id(6, 6), end: "R" });
  ok(!E.canDraw(b) && E.mustPass(b), "block game: stuck means pass (the boneyard is never touched)");
  E.pass(b);
  ok(b.turn === 0 && b.passes === 1 && b.bone.length === 2, "pass hands the turn on");
}
// 5. going out (domino) and scoring
{
  const s = E.newRound({ n: 2, hands: [[id(6, 6)], [id(6, 3), id(2, 2)]], bone: [] });
  E.play(s, { id: id(6, 6), end: "R" });
  ok(s.over && s.result.reason === "domino" && s.result.winner === 0 && s.result.points === 9 + 4, "emptying your hand wins and scores the other hand's pips (13)");
  const s3 = E.newRound({ n: 3, hands: [[id(6, 6)], [id(6, 3), id(2, 2)], [id(5, 5)]], bone: [] });
  E.play(s3, { id: id(6, 6), end: "R" });
  ok(s3.over && s3.result.winner === 0 && s3.result.points === 13 + 10, "three players: the winner collects from both hands (23)");
}
// 6. blocked rounds
{
  // 4-4 opens (no 4 anywhere else); both ends 4; p1 and p0 hold no 4 -> pass, pass -> blocked
  const s = E.newRound({ n: 2, variant: "block", hands: [[id(4, 4), id(0, 1), id(0, 0)], [id(1, 2), id(2, 3)]], bone: [] });
  E.play(s, { id: id(4, 4), end: "R" });
  E.pass(s); E.pass(s);
  ok(s.over && s.result.reason === "blocked", "everybody passing in a row blocks the round");
  ok(s.result.winner === 0 && s.result.pips.join() === "1,8" && s.result.points === 7, "blocked: lightest hand (1 pip) wins and scores the other's 8 minus its own 1 = 7 (got " + s.result.points + ")");
  const t = E.newRound({ n: 2, variant: "block", hands: [[id(4, 4), id(0, 3)], [id(1, 2)]], bone: [] });
  E.play(t, { id: id(4, 4), end: "R" }); E.pass(t); E.pass(t);
  ok(t.over && t.result.winner === -1 && t.result.points === 0, "blocked with the two lightest hands tied: nobody scores");
  const u = E.newRound({ n: 3, variant: "block", hands: [[id(4, 4), id(0, 1)], [id(1, 2), id(2, 3)], [id(5, 6)]], bone: [] });
  E.play(u, { id: id(4, 4), end: "R" }); E.pass(u); E.pass(u); E.pass(u);
  ok(u.over && u.result.reason === "blocked" && u.result.winner === 0 && u.result.points === 18, "three-way block: three passes in a row end it; winner scores (8+11)-1 = 18 (got " + u.result.points + ")");
}
// 7. random games keep every invariant (all sizes, both variants)
{
  let bad = null, rounds = 0, ends = { domino: 0, blocked: 0 }, drawGames = 0;
  for (const n of [2, 3, 4]) for (const variant of ["draw", "block"]) for (let g = 0; g < 700 && !bad; g++) {
    const r = E.rng(1000 * n + g + (variant === "draw" ? 7 : 99));
    const s = E.newRound({ n, variant, rand: r });
    bad = checkInvariants(s, "deal") || bad;
    playOut(s, (st, p, mv) => mv[Math.floor(r() * mv.length)], (st) => { bad = bad || checkInvariants(st, n + "p " + variant + " game " + g); });
    rounds++;
    if (!s.over || !s.result) bad = bad || "game did not finish";
    else {
      ends[s.result.reason]++;
      const R = s.result;
      if (R.reason === "domino" && !(R.winner >= 0 && s.hands[R.winner].length === 0)) bad = bad || "domino winner has tiles";
      if (R.reason === "blocked" && s.passes < n) bad = bad || "blocked without n passes";
      if (R.points < 0) bad = bad || "negative score";
      if (variant === "block" && s.bone.length !== 28 - 7 * n) bad = bad || "block game touched the boneyard";
      if (variant === "draw" && s.hands.every((h) => h.length > 0) && s.bone.length > 0 && R.reason === "blocked") bad = bad || "draw game blocked with tiles still in the boneyard";
    }
  }
  ok(!bad, "random play: 4200 rounds, tiles conserved and chain consistent throughout" + (bad ? " -> " + bad : "") + " (" + ends.domino + " domino, " + ends.blocked + " blocked)");
  ok(ends.domino > 0 && ends.blocked > 0, "both ways to end a round occur");
}
// 8. every level always returns a legal move, including expert
{
  let bad = null;
  for (const level of E.LEVEL_ORDER) for (const n of [2, 3, 4]) for (let g = 0; g < (level === "expert" ? 25 : 120) && !bad; g++) {
    const r = E.rng(77 + g * 13 + n);
    const s = E.newRound({ n, variant: g % 3 === 0 ? "block" : "draw", rand: r });
    playOut(s, (st, p, mv) => {
      const c = E.chooseMove(st, p, level, { rand: r, samples: 8 });
      if (!c || !mv.some((x) => E.sameMove(x, c))) bad = bad || level + " returned an illegal move";
      return c || mv[0];
    });
  }
  ok(!bad, "gentle/casual/sharp/expert always pick a legal move in 2-4 player games" + (bad ? " -> " + bad : ""));
  const s = E.newRound({ n: 2, hands: [[id(6, 6)], [id(1, 2)]], bone: [] });
  ok(E.chooseMove(s, 1, "expert") === null, "chooseMove returns null when the seat has no legal move");
}
// 9. the AI never looks at hidden tiles: same decision whatever the other hands hold
{
  let bad = null, checked = 0;
  for (const level of E.LEVEL_ORDER) for (let g = 0; g < 60 && !bad; g++) {
    const s2 = E.newRound({ n: g % 2 ? 3 : 2, rand: E.rng(300 + g) });
    let k = 0, rr = E.rng(9000 + g);
    while (!s2.over && k++ < 5 + (g % 6)) { const mv = E.legalMoves(s2, s2.turn); if (mv.length) E.play(s2, mv[Math.floor(rr() * mv.length)]); else if (E.canDraw(s2)) E.draw(s2); else E.pass(s2); }
    if (s2.over) continue;
    const p = s2.turn, mvs = E.legalMoves(s2, p); if (mvs.length < 2) continue;
    // build a twin: shuffle every tile p cannot see among the other hands and the boneyard (same sizes)
    const twin = E.clone(s2), hidden = [];
    for (let q = 0; q < twin.n; q++) if (q !== p) hidden.push(...twin.hands[q]); hidden.push(...twin.bone);
    E.shuffle(hidden, E.rng(5 + g));
    let o = 0; for (let q = 0; q < twin.n; q++) if (q !== p) twin.hands[q] = hidden.slice(o, o += twin.hands[q].length); twin.bone = hidden.slice(o);
    const a = E.chooseMove(s2, p, level, { rand: E.rng(42 + g), samples: 10 }), b = E.chooseMove(twin, p, level, { rand: E.rng(42 + g), samples: 10 });
    checked++;
    if (!a || !b || a.id !== b.id || a.end !== b.end) bad = level + ": decision changed when only hidden tiles were swapped (game " + g + ")";
  }
  ok(!bad && checked > 100, "decisions depend only on own hand + table + passes (" + checked + " paired positions, all levels)" + (bad ? " -> " + bad : ""));
  // determinize honours lacks and sizes
  const s = E.newRound({ n: 2, rand: E.rng(11) }); s.lacks[1] = [3, 5];
  const m = E.mask(s, 0); let leak = false;
  for (let i = 0; i < 40; i++) { const f = E.determinize(m, 0, E.rng(i)); if (!f) { leak = true; break; } for (const t of f.hands[1]) if (E.hasPip(t, 3) || E.hasPip(t, 5)) leak = true; if (f.hands[1].length !== 7 || f.bone.length !== 14) leak = true; }
  ok(!leak, "sampled opponent hands respect the values they were seen to lack");
}
// 10. achievements: json and module are one source of truth
const ACH_OK = (async () => {
  const dir = path.join(__dirname, "..", "..");
  const json = JSON.parse(fs.readFileSync(path.join(dir, "achievements.json"), "utf8"));
  const mod = await import(require("url").pathToFileURL(path.join(dir, "runtime", "3d", "dominoes_achievements.js")).href);
  ok(JSON.stringify(json) === JSON.stringify(mod.ACH_DEFS), "achievements.json equals the in-game ACH_DEFS (" + json.length + " entries)");
  const tiers = { bronze: 0, silver: 0, gold: 0, diamond: 0 }, slugs = new Set();
  let bad = null;
  for (const a of json) {
    if (!/^[a-z0-9_]{1,40}$/.test(a.slug)) bad = "slug " + a.slug;
    if (!a.name || a.name.length > 40) bad = "name " + a.slug;
    if (!a.description || a.description.length > 240 || !/[.]$/.test(a.description)) bad = "description " + a.slug;
    if (!(a.tier in tiers)) bad = "tier " + a.slug; else tiers[a.tier]++;
    if (Object.keys(a).sort().join() !== "description,name,slug,tier") bad = "fields " + a.slug;
    if (slugs.has(a.slug)) bad = "dup " + a.slug; slugs.add(a.slug);
  }
  ok(!bad && json.length >= 14 && json.length <= 18, "achievement rows are valid (" + JSON.stringify(tiers) + ")" + (bad ? " -> " + bad : ""));
  // every slug is unlocked somewhere in the game code
  const src = fs.readFileSync(path.join(dir, "runtime", "3d", "ffg_dominoes3d.js"), "utf8");
  const missing = json.filter((a) => !src.includes('"' + a.slug + '"')).map((a) => a.slug);
  ok(missing.length === 0, "every achievement slug is referenced by the game code" + (missing.length ? " -> missing " + missing.join() : ""));
})();

// 11. strength ladder
function strength() {
  const T = +(process.argv.find((a) => /^--games=/.test(a)) || "--games=4000").split("=")[1];
  function match(a, b, games, n) {
    let wins = 0;
    for (let g = 0; g < games; g++) {
      const r = E.rng(50000 + g * 31 + n), s = E.newRound({ n: 2, variant: "draw", rand: r }), seatA = g % 2;
      playOut(s, (st, p, mv) => E.chooseMove(st, p, p === seatA ? a : b, { rand: r, samples: 14 }) || mv[0]);
      const w = s.result.winner; wins += w === seatA ? 1 : (w === -1 ? 0.5 : 0);
    }
    return wins / games;
  }
  const out = {};
  for (const [a, b, games] of [["casual", "gentle", T], ["sharp", "casual", T], ["expert", "sharp", Math.max(120, T / 2)], ["expert", "gentle", Math.max(120, T / 2)], ["sharp", "gentle", T]]) {
    const t0 = Date.now(), w = match(a, b, games, 2); out[a + ">" + b] = w;
    console.log(a + " vs " + b + ": " + (w * 100).toFixed(1) + "% of " + games + " rounds (" + Math.round((Date.now() - t0) / 1000) + "s)");
  }
  ok(out["casual>gentle"] > 0.52, "casual beats gentle (" + (out["casual>gentle"] * 100).toFixed(1) + "%)");
  ok(out["sharp>casual"] > 0.52, "sharp beats casual (" + (out["sharp>casual"] * 100).toFixed(1) + "%)");
  ok(out["expert>sharp"] > 0.5, "expert beats sharp (" + (out["expert>sharp"] * 100).toFixed(1) + "%)");
  ok(out["expert>gentle"] > out["sharp>gentle"] - 0.02 && out["sharp>gentle"] > out["casual>gentle"] - 0.02, "ladder is ordered against the weakest level");
}
ACH_OK.then(() => {
  if (process.argv.includes("--strength")) strength();
  console.log(fails ? "\n" + fails + " FAILED" : "\nALL PASSED");
  process.exit(fails ? 1 : 0);
});
