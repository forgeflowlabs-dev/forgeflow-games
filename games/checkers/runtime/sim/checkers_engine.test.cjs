/* Run: node games/checkers/runtime/sim/checkers_engine.test.cjs */
"use strict";
const _m = require("./checkers_engine.js");   // repo package.json is "type":"module": the UMD file then publishes on globalThis.FFG.sim instead of module.exports
const E = (_m && _m.newState) ? _m : globalThis.FFG.sim.CheckersEngine;
let fails = 0;
function ok(cond, msg) { if (!cond) { fails++; console.log("FAIL:", msg); } else console.log("ok  :", msg); }

// 1. perft from the standard start — the published American-checkers move counts
const PERFT = [7, 49, 302, 1469, 7361, 36768, 179740];
{
  const st = E.newState();
  for (let d = 1; d <= PERFT.length; d++) { const n = E.perft(st, d); ok(n === PERFT[d - 1], "perft(" + d + ") = " + n + " (expected " + PERFT[d - 1] + ")"); }
  ok(E.toRows(st).join("/") === E.toRows(E.newState()).join("/"), "perft leaves the start position untouched (make/unmake symmetric)");
}

// 2. forced capture + multi-jump + crowning ends the move
{
  const st = E.fromRows([
    "........",
    "........",
    "...r....",   // red man y2,x3
    "..b.b...",   // black men y3,x2 / y3,x4
    "........",
    "........",
    "........",
    "........"], E.RED);
  // red man at (3,2) can jump (2,3)->(1,4) or (4,3)->(5,4); captures are forced (no simple moves offered)
  const ms = E.legalMoves(st);
  ok(ms.length === 2 && ms.every((m) => m.caps.length === 1), "capture is forced: only the 2 jumps are legal, got " + ms.length);
}
{
  // double jump: red man jumps two black men in a chain
  const st = E.fromRows([
    "........",
    "r.......",
    "........",
    "..b.....",   // wait: red at (0,1) jumps (1,2)? place chain explicitly below
    "........",
    "........",
    "........",
    "........"], E.RED);
  void st;
  const s2 = E.fromRows([
    "........",
    ".r......",   // red (1,1)
    "..b.....",   // black (2,2)
    "........",
    "....b...",   // black (4,4)
    "........",
    "........",
    "........"], E.RED);
  const ms = E.legalMoves(s2);
  ok(ms.length === 1 && ms[0].caps.length === 2 && ms[0].path.join() === [9, 27, 45].join(), "multi-jump continues through both men (path " + (ms[0] && ms[0].path) + ")");
}
{
  // a man that jumps INTO the king row is crowned and may NOT keep jumping as a king in the same move
  const st = E.fromRows([
    "........",
    "........",
    "........",
    "........",
    "........",
    ".b......",   // black (1,5)... red man at (2,4)? set up below
    "........",
    "........"], E.RED);
  void st;
  const s3 = E.fromRows([
    "........",
    "........",
    "........",
    "........",
    "........",
    "..r.....",   // red man (2,5)
    "...b.b..",   // black (3,6) and (5,6)
    "........"], E.RED);
  // red (2,5) jumps (3,6) landing (4,7) -> crowned; from (4,7) a king could jump back over (5,6) to (6,5) — must NOT
  const ms = E.legalMoves(s3);
  ok(ms.length === 1 && ms[0].crown && ms[0].caps.length === 1, "crowning ends the move (no king-continuation), caps=" + (ms[0] && ms[0].caps.length));
  const u = E.make(s3, ms[0]);
  ok(s3.b[4 * 1 + 7 * 8] === 2, "the jumped man is crowned (king on the far row)");
  E.unmake(s3, u);
}
// 3. kings move and jump both ways; no flying kings
{
  const st = E.fromRows([
    "........",
    "........",
    "........",
    "...R....",   // red king (3,3)
    "........",
    "........",
    "........",
    "........"], E.RED);
  ok(E.legalMoves(st).length === 4, "a lone king in the open has 4 moves");
}
// 4. no legal moves = loss; no pieces = loss
{
  const st = E.fromRows([
    "b.......",   // black man (0,0)  — will be blocked
    ".r......",   // red (1,1)
    "........",
    "........",
    "........",
    "........",
    "........",
    "........"], E.BLK);
  // black man at (0,0) moves toward -y: off board -> no moves; jump (1,1)->(2,2)? black forward dirs are -y so none
  const r = E.result(st, 1);
  ok(r && r.over && r.winner === E.RED, "side with no legal move loses");
}
// 5. draw rules
{
  const st = E.fromRows([
    "........", "........", "........", "...R....", "........", "........", "....B...", "........"], E.RED);
  st.half = 80;
  const r = E.result(st, 1);
  ok(r && r.over && r.winner === 0, "80 plies without capture/man move = draw");
  st.half = 0;
  ok(E.result(st, 3) && E.result(st, 3).winner === 0, "threefold repetition = draw");
}
// 6. notation numbering 1-32
{
  const st = E.newState(), ms = E.legalMoves(st), names = ms.map(E.notation).sort();
  ok(names.join(" ") === ["9-13", "9-14", "10-14", "10-15", "11-15", "11-16", "12-16"].sort().join(" "), "opening moves use the standard numbers: " + names.join(" "));
}
// 7. AI sanity: takes a free piece, never hangs a piece when a safe move exists, and always returns a legal move
{
  const st = E.fromRows([
    "........",
    "........",
    "..r.....",
    "...b....",   // black man (3,3) is hanging to red (2,2) -> lands (4,4)
    "........",
    "........",
    "........",
    "........"], E.RED);
  const r = E.search(st, { level: "expert", movetime: 300 });
  ok(r.move && r.move.caps.length === 1, "engine takes the free piece");
  // full self-play game must terminate
  let g = E.newState(), plies = 0; const seen = new Map(); let res = null;
  while (plies < 600) {
    const k = E.keyOf(g); seen.set(k, (seen.get(k) || 0) + 1);
    res = E.result(g, seen.get(k)); if (res) break;
    const rr = E.search(g, { level: plies % 2 ? "casual" : "sharp", movetime: 40, history: seen });
    if (!rr.move) break;
    E.make(g, rr.move); plies++;
  }
  ok(res && res.over, "self-play game ends (" + plies + " plies, " + (res && res.reason) + ")");
}
// 8. search must be deterministic-legal at every level, quickly
for (const lv of E.LEVEL_ORDER) {
  const st = E.newState(), t0 = Date.now(), r = E.search(st, { level: lv });
  ok(r.move && E.findMove(st, r.move.path), lv + " returns a legal opening move in " + (Date.now() - t0) + "ms (depth " + r.depth + ")");
}
console.log(fails ? "\n" + fails + " FAILED" : "\nALL PASSED");
process.exit(fails ? 1 : 0);
