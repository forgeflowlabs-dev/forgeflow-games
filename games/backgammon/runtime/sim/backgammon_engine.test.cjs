/* Run: node games/backgammon/runtime/sim/backgammon_engine.test.cjs [--strength] */
"use strict";
const _m = require("./backgammon_engine.js");   // repo package.json is "type":"module": the UMD file then publishes on globalThis.FFG.sim
const E = (_m && _m.newState) ? _m : globalThis.FFG.sim.BackgammonEngine;
let fails = 0;
function ok(cond, msg) { if (!cond) { fails++; console.log("FAIL:", msg); } else console.log("ok  :", msg); }
const W = E.W, B = E.B;
function pos(spec, bar, off) {   // spec: {idx: signedCount}
  const p = new Array(24).fill(0); for (const k in spec) p[+k] = spec[k];
  return E.fromArrays(p, bar || [0, 0], off || [0, 0]);
}
const names = (s, side, dice) => E.turns(s, side, dice).map((t) => E.notate(side, t.moves));

// 1. opening position
{
  const s = E.newState();
  ok(E.count(s, W) === 15 && E.count(s, B) === 15, "15 checkers each at the start");
  ok(E.pips(s, W) === 167 && E.pips(s, B) === 167, "167 pips each at the start (" + E.pips(s, W) + "/" + E.pips(s, B) + ")");
  const n31 = names(s, W, [3, 1]);
  ok(n31.includes("8/5 6/5"), "3-1 can make the 5-point (8/5 6/5): " + n31.length + " distinct plays");
  const n65 = names(s, W, [6, 5]);
  ok(n65.some((x) => x === "24/18/13" || x === "24/13"), "6-5 can run a back checker (24/13): " + n65.join(" | "));
  ok(E.turns(s, W, [6, 6]).length > 0 && E.turns(s, W, [6, 6])[0].moves.length === 4, "doubles play four moves");
  ok(E.turns(s, W, [2, 1]).length >= 10, "2-1 has many legal plays (" + E.turns(s, W, [2, 1]).length + ")");
  // every opening turn keeps 15 checkers
  let good = true; for (const r of E.ROLLS) for (const t of E.turns(s, W, r.dice)) if (E.count(t.state, W) !== 15 || E.count(t.state, B) !== 15) good = false;
  ok(good, "every legal opening turn conserves all 30 checkers");
}
// 2. hitting and the bar
{
  const s = pos({ 10: 1, 4: -1, 20: 2, 3: -2 });   // W blot on idx10... B blot on idx4
  const t = E.turns(s, W, [6, 5]);   // 10-6=4 hits
  ok(t.some((x) => x.moves.some((m) => m.hit && m.to === 4)), "a lone blot can be hit");
  const hitT = t.find((x) => x.moves.some((m) => m.hit));
  ok(hitT.state.bar[1] === 1 && hitT.state.p[4] === 1, "the hit checker goes to the bar and the hitter takes the point");
  const blocked = pos({ 5: -2, 20: 1, 21: 1 });   // B holds idx5? W lands 20-?; test landing on 2 enemies
  ok(E.singleMoves(pos({ 7: 1, 4: -2 }), W, 3).length === 0, "cannot land on a point held by two enemy checkers");
}
{
  // on the bar: must enter before anything else; closed board = no move
  const s = pos({ 10: 1, 23: -2, 22: -2, 21: -2, 20: -2, 19: -2, 18: -2 }, [1, 0]);   // W on bar, B owns the whole W entry zone (idx18..23)
  ok(E.turns(s, W, [3, 5]).length === 0, "a closed board: no entry, no legal move");
  const s2 = pos({ 10: 1, 23: -2, 22: -2, 21: -2, 20: -2, 19: -2 }, [1, 0]);   // idx18 open -> die 6
  const t2 = E.turns(s2, W, [6, 2]);
  ok(t2.length > 0 && t2.every((t) => t.moves[0].from === E.BAR), "with a checker on the bar the first move must be the entry");
  ok(t2.length > 0 && t2.every((t) => t.moves.length === 2), "after entering, the other die is played too");
}
// 3. must use both dice if possible / higher die rule
{
  // no legal move at all: both dice blocked
  ok(E.turns(pos({ 9: 1, 3: -2, 7: -2, 20: -1 }), W, [6, 2]).length === 0, "both dice blocked: no legal turn");
  // only the 2 can be played (6 is blocked, and after the 2 the 6 is blocked too)
  const s = pos({ 9: 1, 3: -2, 1: -2, 20: -1 });
  const t = E.turns(s, W, [6, 2]);
  ok(t.length > 0 && t.every((x) => x.moves.length === 1 && x.moves[0].die === 2), "only the playable die is played (the 6 is blocked)");
  // both playable individually but not together: must play the higher die
  const s3 = pos({ 9: 1, 3: -2, 20: -1 }); // die 6 -> idx3 blocked; die 5 -> idx4 ok then 6 from idx4 -> -2 no (not all home)
  const t3 = E.turns(s3, W, [5, 6]);
  ok(t3.length > 0 && t3.every((x) => x.moves[0].die === 5), "if just one die is playable, it is whichever one can be played");
  // both dice individually playable, only one can be played in total -> must be the higher
  const s4 = pos({ 7: 1, 1: -2, 20: -1 });   // die 6 -> idx1 blocked.. adjust: need both playable singly
  const s5 = pos({ 6: 1, 2: -2, 1: -2, 0: -2, 20: -1 });   // die1 -> idx5 ok then more? die 3->idx3 ok then die 1 -> idx2 blocked; die1 first -> idx5 then die 3 -> idx2 blocked
  const t5 = E.turns(s5, W, [3, 1]);
  ok(t5.length > 0 && t5.every((x) => x.moves.length === 2 || x.moves.length === 1), "sanity: sequences exist");
  // construct clean higher-die case: W at idx 9 only. dice 6,2. 6: idx3 open; 2: idx7 open. after 6 -> idx3, 2 -> idx1 BLOCKED; after 2 -> idx7, 6 -> idx1 BLOCKED
  const s6 = pos({ 9: 1, 1: -2, 20: -1 });
  const t6 = E.turns(s6, W, [6, 2]);
  ok(t6.length > 0 && t6.every((x) => x.moves.length === 1 && x.moves[0].die === 6), "only one die playable in total: the higher one (6) must be played");
  // and via the stepwise API
  ok(E.nextMoves(s6, W, [6, 2], [6, 2]).every((m) => m.die === 6), "nextMoves enforces the higher-die rule");
}
// 4. bearing off
{
  const s = pos({ 0: 3, 1: 2, 2: 2, 4: 3, 5: 2 }, [0, 0], [3, 0]);   // 12 checkers home + 3 off
  ok(E.allHome(s, W), "all home -> may bear off");
  const m6 = E.singleMoves(s, W, 6);   // 6 > highest point (idx5 = 6pt exact!) idx5 -> -1 exact
  ok(m6.some((m) => m.from === 5 && m.to === E.OFF), "exact die bears off from the matching point");
  const s2 = pos({ 0: 3, 1: 2, 2: 2 }, [0, 0], [8, 0]);
  const m5 = E.singleMoves(s2, W, 5);
  ok(m5.length === 1 && m5[0].from === 2 && m5[0].to === E.OFF, "a larger die bears off the highest checker only");
  const s3 = pos({ 0: 3, 1: 2, 2: 2, 9: 1 }, [0, 0], [7, 0]);
  ok(E.singleMoves(s3, W, 5).every((m) => m.to !== E.OFF), "no bearing off while a checker is outside the home board");
  const s4 = pos({ 22: -1, 23: -2 }, [0, 0], [0, 12]);   // black: 23 = 1pt
  ok(E.singleMoves(s4, B, 1).some((m) => m.from === 23 && m.to === E.OFF), "black bears off past index 23");
  ok(E.singleMoves(s4, B, 6).filter((m) => m.to === E.OFF).every((m) => m.from === 22), "black: larger die takes the highest (furthest) checker");
}
// 5. results and scoring
{
  const win = pos({ 5: -3 }, [0, 0], [15, 12]);
  let r = E.result(pos({ 20: -3 }, [0, 0], [15, 12])); ok(r && r.winner === W && r.kind === 1, "single win");
  r = E.result(pos({ 20: -3, 21: -12 }, [0, 0], [15, 0])); ok(r && r.winner === W && r.kind === 2, "gammon (loser has borne off nothing)");
  r = E.result(pos({ 2: -3, 20: -12 }, [0, 0], [15, 0])); ok(r && r.winner === W && r.kind === 3, "backgammon (loser still in the winner's home board)");
  r = E.result(pos({ 20: -3 }, [0, 1], [15, 0]).p && pos({ 18: 3 }, [0, 0], [0, 15]) ); ok(r && r.winner === B && r.kind === 3, "black wins; white stuck in black's home = backgammon");
  ok(E.result(E.newState()) === null, "no result at the start");
}
// 6. notation
{
  const s = E.newState();
  const t = E.turns(s, B, [4, 1]);
  ok(t.every((x) => E.notate(B, x.moves).length > 0), "every turn has a notation");
  ok(names(s, B, [6, 5]).some((x) => /^24\/13|^24\/18\/13/.test(x)), "black's 24 point is index 0: black 6-5 can run 24/13");
}
// 7. full random games always finish with 15 each and a result
{
  let finished = 0, bad = 0, plies = 0;
  for (let g = 0; g < 200; g++) {
    let s = E.newState(), side = Math.random() < 0.5 ? W : B, n = 0;
    while (n < 3000) {
      if (E.result(s)) break;
      const dice = E.rollDice(), ts = E.turns(s, side, dice);
      if (ts.length) s = ts[(Math.random() * ts.length) | 0].state;
      if (E.count(s, W) !== 15 || E.count(s, B) !== 15) { bad++; break; }
      side = -side; n++;
    }
    if (E.result(s)) finished++; plies += n;
  }
  ok(finished === 200 && bad === 0, "200 random games all finish with all 30 checkers conserved (avg " + Math.round(plies / 200) + " turns)");
}
// 8. every AI level returns a legal turn quickly
{
  const s = E.newState();
  for (const lv of E.LEVEL_ORDER) {
    const t0 = Date.now(), r = E.chooseTurn(s, W, [3, 1], lv), ms = Date.now() - t0;
    const legal = E.turns(s, W, [3, 1]).some((t) => t.moves.length === r.moves.length && t.moves.every((m, i) => E.sameMove(m, r.moves[i])));
    ok(legal && r.moves.length === 2, lv + " plays a legal 3-1 in " + ms + "ms");
  }
  // takes a free hit & bears off when it can
  const p = pos({ 10: 1, 4: -1, 20: 2, 3: -2, 22: -1 });
  const r = E.chooseTurn(p, W, [6, 5], "expert");
  ok(r.moves.length > 0, "expert plays something on a tactical position");
}
// 9. cube heuristics are sane
{
  const s = E.newState();
  const p0 = E.winProb(s, W);
  ok(Math.abs(p0 - 0.5) < 0.08, "the opening position is about even (" + p0.toFixed(2) + ")");
  const race = pos({ 0: 3, 1: 3, 2: 3, 3: 3, 4: 3 }, [0, 0], [0, 0]);
  const sRace = E.fromArrays(Array.from(race.p), [0, 0], [0, 0]);
  const dom = pos({ 0: 5, 1: 5, 2: 5, 23: -3, 22: -3, 21: -3, 20: -3, 19: -3 });
  ok(E.winProb(dom, W) > 0.5, "a sizeable race lead is favoured (" + E.winProb(dom, W).toFixed(2) + ")");
  const cube = { value: 1, owner: null };
  ok(!E.shouldDouble(s, W, cube), "does not double at the start");
}

// 10. optional strength check
if (process.argv.includes("--strength")) {
  function match(la, lb, games) {
    let winsA = 0;
    for (let g = 0; g < games; g++) {
      let s = E.newState(), side = g % 2 === 0 ? W : B, n = 0; const lv = { [W]: g % 2 === 0 ? la : lb, [B]: g % 2 === 0 ? lb : la };
      while (!E.result(s) && n < 1500) {
        const dice = E.rollDice(), r = E.chooseTurn(s, side, dice, lv[side]);
        if (r.moves.length) { for (const m of r.moves) E.apply(s, side, m); }
        side = -side; n++;
      }
      const res = E.result(s); const aSide = g % 2 === 0 ? W : B;
      if (res && res.winner === aSide) winsA++;
    }
    return winsA + "/" + games;
  }
  const T = +(process.argv.find((a) => /^--games=/.test(a)) || "--games=40").split("=")[1];
  for (const [a, b] of [["casual", "gentle"], ["sharp", "casual"], ["expert", "sharp"], ["gentle", "random"]]) {
    const t0 = Date.now(); console.log(a + " vs " + b + ": " + match(a, b === "random" ? { noise: 0, pickWithin: 0, random: 1, ply: 0, top: 0 } : b, T) + " (" + Math.round((Date.now() - t0) / 1000) + "s)");
  }
}
console.log(fails ? "\n" + fails + " FAILED" : "\nALL PASSED");
process.exit(fails ? 1 : 0);
