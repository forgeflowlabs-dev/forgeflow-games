// Rules additions to sim/chess.js: under-promotion, SAN (disambiguation + check/mate marks),
// threefold repetition, same-colour-bishop draws, undo bookkeeping.   node chess_rules.test.cjs
"use strict";
require("./chess.js");   // side-effect: Node treats it as ESM, so read the API off globalThis (same as chess.test.cjs)
const ChessGame = globalThis.FFG.sim.Chess;
let pass = 0, fail = 0;
const ok = (c, name) => { if (c) pass++; else { fail++; console.log("FAIL:", name); } };
const eq = (a, b, name) => ok(a === b, name + "  (got " + JSON.stringify(a) + ", want " + JSON.stringify(b) + ")");

// ── under-promotion ─────────────────────────────────────────────────────────
{
  const g = new ChessGame().setPosition([{ sq: "a7", p: "wP" }, { sq: "e1", p: "wK" }, { sq: "h8", p: "bK" }], "w");
  const r = g.move("a7", "a8", "N");
  ok(r.ok && r.promotion === "N", "promote to knight accepted");
  eq(g.get(0 + 56), "wN", "knight stands on a8");
  eq(r.san, "a8=N", "SAN of knight promotion");
  g.undo(); eq(g.get(48), "wP", "undo restores the pawn");
  const r2 = g.move("a7", "a8");   // default = queen
  eq(r2.promotion, "Q", "default promotion is queen");
  const g3 = new ChessGame().setPosition([{ sq: "b7", p: "wP" }, { sq: "e1", p: "wK" }, { sq: "c8", p: "bR" }, { sq: "h8", p: "bK" }], "w");
  const r3 = g3.move("b7", "c8", "B"); ok(r3.ok && r3.promotion === "B" && g3.get(58) === "wB", "capture-promotion to bishop");
}
// ── SAN: disambiguation, check, mate ────────────────────────────────────────
{
  const g = new ChessGame().setPosition([{ sq: "b1", p: "wN" }, { sq: "f1", p: "wN" }, { sq: "e1", p: "wK" }, { sq: "e8", p: "bK" }], "w");
  eq(g.move("b1", "d2").san, "Nbd2", "file disambiguation");
  const h = new ChessGame().setPosition([{ sq: "a1", p: "wR" }, { sq: "a5", p: "wR" }, { sq: "e1", p: "wK" }, { sq: "h8", p: "bK" }], "w");
  eq(h.move("a1", "a3").san, "R1a3", "rank disambiguation");
  const m = new ChessGame().setPosition([{ sq: "g6", p: "wK" }, { sq: "f1", p: "wQ" }, { sq: "h8", p: "bK" }], "w");
  eq(m.move("f1", "f8").san, "Qf8#", "mate marked #");
  const c = new ChessGame().setPosition([{ sq: "e1", p: "wK" }, { sq: "a1", p: "wR" }, { sq: "e8", p: "bK" }], "w");
  eq(c.move("a1", "e1".replace("e1", "a8")).san, "Ra8+", "check marked +");
  const f = new ChessGame(); f.move("e2", "e4"); f.move("d7", "d5");
  eq(f.move("e4", "d5").san, "exd5", "pawn capture SAN");
  eq(f.move("d8", "d5").san, "Qxd5", "queen capture SAN");
}
// ── threefold repetition ────────────────────────────────────────────────────
{
  const g = new ChessGame();
  const cyc = [["g1", "f3"], ["g8", "f6"], ["f3", "g1"], ["f6", "g8"]];
  let drawAt = -1;
  for (let rep = 0; rep < 3 && drawAt < 0; rep++) for (const [a, b] of cyc) { const r = g.move(a, b); if (r.draw && g.status().repetition) { drawAt = g.history.length; break; } }
  eq(drawAt, 8, "third occurrence of the start position (after 8 plies) is a draw");
  const st = g.status(); ok(st.draw && st.repetition && st.gameOver && st.result === "1/2-1/2", "status reports repetition draw");
  g.undo(); ok(!g.status().repetition, "undo clears the repetition");
  const h = new ChessGame(); h.move("e2", "e4"); h.move("e7", "e5"); h.move("g1", "f3"); h.move("g8", "f6"); h.move("f3", "g1"); h.move("f6", "g8");
  ok(!h.status().draw, "only 2 occurrences is not yet a draw");
}
// ── castling rights are part of the key (same placement, different rights != repetition) ──
{
  const a = new ChessGame().setPosition([{ sq: "e1", p: "wK" }, { sq: "h1", p: "wR" }, { sq: "e8", p: "bK" }], "w", { castling: { wK: true, wQ: false, bK: false, bQ: false } });
  const b = new ChessGame().setPosition([{ sq: "e1", p: "wK" }, { sq: "h1", p: "wR" }, { sq: "e8", p: "bK" }], "w", { castling: { wK: false, wQ: false, bK: false, bQ: false } });
  ok(a._posKey() !== b._posKey(), "castling rights differ in the position key");
}
// ── insufficient material ───────────────────────────────────────────────────
{
  const same = new ChessGame().setPosition([{ sq: "e1", p: "wK" }, { sq: "c1", p: "wB" }, { sq: "e8", p: "bK" }, { sq: "f8", p: "bB" }], "w");   // c1 dark, f8 dark
  ok(same.status().insufficient, "K+B vs K+B (same colour) is a dead draw");
  const diff = new ChessGame().setPosition([{ sq: "e1", p: "wK" }, { sq: "c1", p: "wB" }, { sq: "e8", p: "bK" }, { sq: "c8", p: "bB" }], "w");  // c1 dark, c8 light
  ok(!diff.status().insufficient, "K+B vs K+B (opposite colours) is not auto-drawn");
  const nn = new ChessGame().setPosition([{ sq: "e1", p: "wK" }, { sq: "b1", p: "wN" }, { sq: "g1", p: "wN" }, { sq: "e8", p: "bK" }], "w");
  ok(!nn.status().insufficient, "K+N+N vs K is not auto-drawn");
}
// ── en passant captures still resolve and undo ──────────────────────────────
{
  const g = new ChessGame(); g.move("e2", "e4"); g.move("a7", "a6"); g.move("e4", "e5"); g.move("d7", "d5");
  const r = g.move("e5", "d6"); ok(r.ok && r.enPassant && r.captured === "bP", "en passant works"); eq(r.san, "exd6", "en passant SAN");
  g.undo(); eq(g.get(35), "bP", "undo restores the e.p. victim");
}
console.log("chess rules extras: " + pass + " passed, " + fail + " failed.");
process.exit(fail ? 1 : 0);
