/**
 * Node self-test for sim/chess_engine.js (+ chess_engine_worker.js) - run with:
 *     node runtime/sim/chess_engine.test.cjs            (full, a few minutes)
 *     node runtime/sim/chess_engine.test.cjs --quick    (smaller samples, ~1 min)
 * Exits non-zero on any failure.
 *
 * Covers: API shape, load paths (classic script / CommonJS / worker global, no DOM or Node-only APIs),
 * perft on five reference positions, incremental-state consistency, a legality cross-check against
 * sim/chess.js (the game's rules authority) over hundreds of random games, draw/mate detection,
 * Zobrist/transposition behaviour, mate-in-1/2/3 (certified by an exhaustive solver), won-material
 * tactics, the six strength levels' guarantees (mate-in-1, no stalemating a won game, no queen hangs,
 * response time), the opening book, search limits, and the worker message protocol.
 *
 * Like chess.test.cjs: the repo's package.json is "type":"module", so require() of the UMD files may publish
 * on globalThis.FFG.sim instead of module.exports - both paths are handled.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const QUICK = process.argv.indexOf("--quick") >= 0 || !!process.env.FFG_ENGINE_QUICK;
const ENGINE_SRC = path.join(__dirname, "chess_engine.js");
const WORKER_SRC = path.join(__dirname, "chess_engine_worker.js");

const engMod = require("./chess_engine.js");
const E = (engMod && typeof engMod.createEngine === "function") ? engMod : (globalThis.FFG && globalThis.FFG.sim && globalThis.FFG.sim.ChessEngine);
if (!E || typeof E.createEngine !== "function") { console.error("FATAL: chess engine did not load (no module.exports and no FFG.sim.ChessEngine)"); process.exit(2); }
const cgMod = require("./chess.js");
const ChessGame = (cgMod && cgMod.ChessGame) || (globalThis.FFG && globalThis.FFG.sim && globalThis.FFG.sim.Chess);
if (!ChessGame) { console.error("FATAL: chess.js did not load"); process.exit(2); }

let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; } else { fail++; console.error("  FAIL:", msg); } }
function eq(a, b, msg) { ok(a === b, `${msg} (expected ${b}, got ${a})`); }
const t00 = Date.now();
function section(name) { console.log("\n• " + name + "  [" + ((Date.now() - t00) / 1000).toFixed(0) + "s]"); }
function note(msg) { console.log("    " + msg); }

const FILES = "abcdefgh";
const sqn = (s) => (s < 0 ? "--" : FILES[s & 7] + ((s >> 3) + 1));
const uci = (m) => sqn(m.from) + sqn(m.to) + (m.promotion ? m.promotion.toLowerCase() : "");
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function parseUci(u) { return { from: FILES.indexOf(u[0]) + (u.charCodeAt(1) - 49) * 8, to: FILES.indexOf(u[2]) + (u.charCodeAt(3) - 49) * 8, promotion: u.length > 4 ? u[4].toUpperCase() : null }; }
function engineAt(fen, seed) { const e = E.createEngine({ hashMB: 8, seed: seed == null ? 1 : seed }); if (fen) e.setFen(fen); return e; }

// ── 1. API shape ─────────────────────────────────────────────────────────────
section("API shape and levels");
{
  eq(JSON.stringify(E.LEVEL_ORDER), JSON.stringify(["novice", "intermediate", "advanced", "expert", "master", "grandmaster"]), "LEVEL_ORDER");
  let prevElo = 0;
  E.LEVEL_ORDER.forEach((id) => {
    const L = E.LEVELS[id];
    ok(L && L.id === id && typeof L.label === "string" && L.label.length > 0, "level " + id + " has id + label");
    ok(L && typeof L.approxElo === "number" && L.approxElo > prevElo, "level " + id + " approxElo increases");
    ok(L && L.nodes > 0 && L.depth > 0 && L.movetime > 0, "level " + id + " has depth / nodes / movetime caps");
    prevElo = L ? L.approxElo : prevElo;
  });
  eq(Object.keys(E.LEVELS).length, 6, "exactly six levels");
  eq(E.LEVELS.novice.bookDepth, 0, "novice uses no book");
  ok(E.LEVELS.grandmaster.movetime >= 2400 && E.LEVELS.grandmaster.movetime <= 3000, "grandmaster movetime cap ~2.5-3s");
  const eng = E.createEngine({ hashMB: 1 });
  ["newGame", "setPosition", "setFen", "legalMoves", "perft", "search", "stop", "evaluate"].forEach((m) => eq(typeof eng[m], "function", "engine." + m));
  eng.newGame();
  eq(eng.legalMoves().length, 20, "20 legal moves at the start");
  const e0 = eng.evaluate();
  ok(Math.abs(e0) < 40, "start position evaluation is ~balanced (" + e0 + ")");
  let threw = false;
  try { eng.setPosition([[12, 36, null], [12, 36, null]]); } catch (e) { threw = true; }
  ok(threw, "setPosition throws on an illegal move");
  threw = false;
  try { eng.search({ level: "nope" }); } catch (e) { threw = true; }
  ok(threw, "unknown level id throws");
}

// ── 2. Load paths and syntax level ───────────────────────────────────────────
section("Load paths (classic script / CommonJS / worker global) and ES2017 syntax");
{
  const src = fs.readFileSync(ENGINE_SRC, "utf8");
  // classic <script> / worker: a bare global that only has `self` - any unguarded window/document/require/process/module use would throw
  const ctx1 = vm.createContext({}); ctx1.self = ctx1;
  let err = null;
  try { vm.runInContext(src, ctx1, { filename: "chess_engine.js" }); } catch (e) { err = e; }
  ok(!err, "loads in a worker-like global with only `self`" + (err ? ": " + err.message : ""));
  ok(ctx1.FFG && ctx1.FFG.sim && typeof ctx1.FFG.sim.ChessEngine.createEngine === "function", "registers self.FFG.sim.ChessEngine");
  // window-only global (classic <script> on the main thread)
  const ctx2 = vm.createContext({}); ctx2.window = ctx2;
  err = null; try { vm.runInContext(src, ctx2); } catch (e) { err = e; }
  ok(!err && ctx2.FFG && ctx2.FFG.sim.ChessEngine, "loads with only `window`");
  // CommonJS
  const ctx3 = vm.createContext({ module: { exports: {} } });
  err = null; try { vm.runInContext(src, ctx3); } catch (e) { err = e; }
  ok(!err && typeof ctx3.module.exports.createEngine === "function", "CommonJS: module.exports.createEngine");
  // nothing at all
  const ctx4 = vm.createContext({}); err = null; try { vm.runInContext(src, ctx4); } catch (e) { err = e; }
  ok(!err, "loads in an empty global (falls back to globalThis)");
  // an engine from the sandbox really works
  const se = ctx1.FFG.sim.ChessEngine.createEngine({ hashMB: 1 });
  eq(se.perft(3), 8902, "sandboxed engine perft(3)");

  // static scan: no DOM / Node-only globals, no post-ES2017 syntax
  const stripped = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:'"])\/\/.*$/gm, "$1").replace(/"(?:\\.|[^"\\\n])*"/g, '""').replace(/'(?:\\.|[^'\\\n])*'/g, "''");
  [["window", /\bwindow\b/], ["document", /\bdocument\b/], ["process", /\bprocess\b/], ["require(", /\brequire\s*\(/], ["Buffer", /\bBuffer\b/],
   ["BigInt", /\bBigInt\b/], ["optional chaining", /\?\.(?!\d)/], ["nullish coalescing", /\?\?/], ["object spread", /\{\s*\.\.\./], ["import()", /\bimport\s*\(/],
   ["fromEntries", /fromEntries/], ["flatMap/flat()", /\.flatMap\(|\.flat\(/], ["trimStart/End", /trimStart|trimEnd/], ["catch without binding", /catch\s*\{/]].forEach(([name, re]) => {
    // `self`/`module`/`window` appear ONLY inside the UMD wrapper guarded by typeof
    if (name === "window") ok(/typeof window/.test(stripped) && !/[^f ]\s*window\./.test(stripped), "window is referenced only through typeof");
    else ok(!re.test(stripped), "no use of " + name);
  });
  try {
    const es = require("esbuild");       // available in the repo's devDependencies; skipped quietly if absent
    es.transformSync(src, { target: "es2017", loader: "js" });
    es.transformSync(fs.readFileSync(WORKER_SRC, "utf8"), { target: "es2017", loader: "js" });
    ok(true, "esbuild accepts engine + worker at target es2017");
  } catch (e) {
    if (e && /Cannot find module/.test(String(e.message))) note("(esbuild not installed - skipped the es2017 syntax gate)");
    else ok(false, "ES2017 syntax gate: " + (e && e.message));
  }
  ok(src.split("\n").length < 2600, "single file stays readable (" + src.split("\n").length + " lines)");
}

// ── 3. Perft ─────────────────────────────────────────────────────────────────
section("Perft (move generation exactness)");
{
  const T = [
    ["start", null, [20, 400, 8902, 197281, 4865609]],
    ["Kiwipete", "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq -", [48, 2039, 97862, 4085603]],
    ["position 3", "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - -", [14, 191, 2812, 43238, 674624]],
    ["position 4", "r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq -", [6, 264, 9467, 422333]],
    ["position 5", "rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ -", [44, 1486, 62379, 2103487]],
  ];
  const eng = E.createEngine({ hashMB: 1 });
  T.forEach(([name, fen, counts]) => {
    if (fen) eng.setFen(fen); else eng.newGame();
    const t0 = Date.now(); const got = [];
    counts.forEach((c, i) => { got.push(eng.perft(i + 1)); });
    ok(JSON.stringify(got) === JSON.stringify(counts), `${name}: perft 1-${counts.length} = ${got.join(",")} (expected ${counts.join(",")})`);
    note(name + ": " + got.join(" / ") + "  (" + (Date.now() - t0) + " ms)");
    const v = eng.verify(); ok(v.length === 0, name + ": incremental state consistent after perft " + v.join("; "));
  });
}

// ── 4. Internal consistency ──────────────────────────────────────────────────
section("Incremental state (hash / eval / piece lists) and check-detection shortcuts");
{
  const eng = E.createEngine({ hashMB: 1 });
  const FENS = [null, "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq -", "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - -",
                "r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq -", "rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ -"];
  FENS.forEach((f) => {
    if (f) eng.setFen(f); else eng.newGame();
    const r = eng.selfCheck(3);
    eq(r.errors, 0, "selfCheck(3) on " + (f || "startpos").slice(0, 28) + " (" + r.nodes + " moves) " + r.messages.join("|"));
  });
  // random walks: play random moves then undo them all - the hash must return exactly, verify() must stay clean
  const rnd = mulberry(99);
  let bad = 0, walks = QUICK ? 40 : 200;
  for (let w = 0; w < walks; w++) {
    eng.newGame();
    const h0 = eng.hash(), fen0 = eng.fen();
    let n = 0;
    for (let i = 0; i < 80; i++) {
      const ms = eng.legalMoves(); if (!ms.length) break;
      const m = ms[(rnd() * ms.length) | 0];
      eng.play(m.from, m.to, m.promotion || (m.promotion === undefined ? null : m.promotion)); n++;
      if (eng.verify().length) { bad++; break; }
    }
    while (n-- > 0) eng.undo();
    if (eng.hash() !== h0 || eng.fen() !== fen0 || eng.verify().length) bad++;
  }
  eq(bad, 0, "make/undo round trips restore hash + FEN and keep incremental state valid (" + walks + " walks)");
  // transposition: same position by two move orders hashes identically; different side to move does not
  const a = E.createEngine({ hashMB: 1 }), b = E.createEngine({ hashMB: 1 });
  a.setPosition([[6, 21, null], [62, 45, null], [1, 18, null], [57, 42, null]]);   // Nf3 Nf6 Nc3 Nc6
  b.setPosition([[1, 18, null], [57, 42, null], [6, 21, null], [62, 45, null]]);   // Nc3 Nc6 Nf3 Nf6
  eq(a.hash(), b.hash(), "transposed move orders give the same hash");
  b.setPosition([[1, 18, null], [57, 42, null], [6, 21, null]]);
  ok(a.hash() !== b.hash(), "different side to move gives a different hash");
  // en-passant file only enters the hash when a capture is possible
  const c = engineAt("rnbqkbnr/pppp1ppp/8/8/4Pp2/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1"), d = engineAt("rnbqkbnr/pppp1ppp/8/8/4Pp2/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1");
  ok(c.hash() !== d.hash(), "capturable en-passant square changes the hash");
  const c2 = engineAt("rnbqkbnr/pppp1ppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1"), d2 = engineAt("rnbqkbnr/pppp1ppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1");
  eq(c2.hash(), d2.hash(), "uncapturable en-passant square does not change the hash");
}

// ── 5. Cross-check against sim/chess.js ──────────────────────────────────────
section("Legality cross-check vs ChessGame (random games, every ply)");
{
  const GAMES = QUICK ? 60 : 320, MAXPLY = 120;
  const rnd = mulberry(20261012);
  const eng = E.createEngine({ hashMB: 1 });
  const ends = { mate: 0, stalemate: 0, fifty: 0, insufficient: 0, plyCap: 0 };
  let replayBad = 0, replayN = 0, plies = 0, mismatches = 0, promoDests = 0, promoBad = 0, stateMismatch = 0, endMismatch = 0, bishopPairNote = 0;
  const ckeyOf = (cg) => (cg.castling.wK ? "K" : "") + (cg.castling.wQ ? "Q" : "") + (cg.castling.bK ? "k" : "") + (cg.castling.bQ ? "q" : "") || "-";
  const placementOf = (cg) => {
    let s = "";
    for (let r = 7; r >= 0; r--) {
      let e = 0;
      for (let f = 0; f < 8; f++) {
        const p = cg.board[r * 8 + f];
        if (!p) e++; else { if (e) { s += e; e = 0; } s += p[0] === "w" ? p[1] : p[1].toLowerCase(); }
      }
      if (e) s += e;
      if (r) s += "/";
    }
    return s;
  };
  for (let g = 0; g < GAMES; g++) {
    const cg = new ChessGame(); eng.newGame();
    const record = [];
    for (let ply = 0; ply < MAXPLY; ply++) {
      const theirs = cg.allLegalMoves();
      const tk = new Set(theirs.map((m) => m.from + ">" + m.to));
      const mine = eng.legalMoves();
      const mk = new Set(mine.map((m) => m.from + ">" + m.to));
      plies++;
      let bad = tk.size !== mk.size; for (const k of tk) if (!mk.has(k)) bad = true;
      const byDest = {};
      mine.forEach((m) => { if (m.promotion) (byDest[m.from + ">" + m.to] = byDest[m.from + ">" + m.to] || []).push(m.promotion); });
      for (const k in byDest) { promoDests++; if (byDest[k].slice().sort().join("") !== "BNQR") promoBad++; }
      if (bad) { mismatches++; if (mismatches < 4) note("MISMATCH g" + g + " ply " + ply + " " + eng.fen()); break; }
      // full position agreement (placement, side, castling rights, en-passant square)
      const fp = eng.fen().split(" ");
      if (fp[0] !== placementOf(cg) || fp[1] !== cg.turn || (fp[2] !== ckeyOf(cg)) || (fp[3] !== "-") !== (cg.enPassant >= 0) || (cg.enPassant >= 0 && fp[3] !== sqn(cg.enPassant))) {
        stateMismatch++; if (stateMismatch < 4) note("STATE g" + g + " ply " + ply + " engine=" + eng.fen() + " game=" + placementOf(cg) + " " + cg.turn + " " + ckeyOf(cg) + " " + cg.enPassant); break;
      }
      const st = cg.status(), es = eng.status();
      if (es.legalCount !== mine.length) { endMismatch++; note("legalCount " + es.legalCount + " != legalMoves().length " + mine.length); break; }
      if (st.checkmate !== es.checkmate || st.stalemate !== es.stalemate || st.fiftyMove !== es.fiftyMove || (st.insufficient && !es.insufficient) || st.inCheck !== es.inCheck || st.legalCount !== mk.size) {
        endMismatch++; if (endMismatch < 4) note("STATUS g" + g + " ply " + ply + " " + JSON.stringify(st) + " vs " + JSON.stringify(es) + " " + eng.fen()); break;
      }
      if (es.insufficient && !st.insufficient) bishopPairNote++;            // KB v KB same colour: engine is stricter than chess.js, allowed
      if (st.checkmate) { ends.mate++; break; }
      if (st.stalemate) { ends.stalemate++; break; }
      if (st.fiftyMove) { ends.fifty++; break; }
      if (st.insufficient) { ends.insufficient++; break; }
      if (ply === MAXPLY - 1) ends.plyCap++;
      let pool = theirs;
      if (rnd() < 0.4) { const caps = theirs.filter((m) => m.capture); if (caps.length) pool = caps; }
      const m = pool[(rnd() * pool.length) | 0];
      const promo = m.isPromo ? "QRBN"[(rnd() * 4) | 0] : null;
      const r = cg.move(m.from, m.to, promo || undefined);
      if (!r.ok) { mismatches++; note("chess.js refused " + JSON.stringify(m)); break; }
      eng.play(m.from, m.to, promo);
      record.push([m.from, m.to, promo]);
    }
    if (g % 6 === 0) {       // the same game replayed through setPosition() must reach the identical position
      const rep = E.createEngine({ hashMB: 1 }); rep.setPosition(record);
      if (rep.fen() !== eng.fen() || rep.hash() !== eng.hash()) { replayBad++; note("setPosition replay differs in game " + g); }
      replayN++;
    }
  }
  eq(replayBad, 0, "setPosition(moves) replays " + replayN + " random games (incl. promotions, castling, en passant) to the identical position");
  eq(mismatches, 0, "legal move sets identical to ChessGame.allLegalMoves() at every ply");
  eq(stateMismatch, 0, "board / side / castling / en-passant identical to ChessGame");
  eq(endMismatch, 0, "check / mate / stalemate / 50-move / insufficient agree with ChessGame.status()");
  eq(promoBad, 0, "every promotion destination offers exactly Q,R,B,N (" + promoDests + " destinations)");
  ok(plies >= (QUICK ? 5000 : 30000), "checked " + plies + " plies");
  ok(ends.mate > 0 && ends.stalemate > 0, "random games reached mate (" + ends.mate + ") and stalemate (" + ends.stalemate + ")");
  note("games " + GAMES + ", plies checked " + plies + ", mismatches " + (mismatches + stateMismatch + endMismatch) + ", under-promotion destinations " + promoDests + ", ends " + JSON.stringify(ends));
  // hand-built end positions
  const END = [
    ["mate", "7k/6Q1/6K1/8/8/8/8/8 b - -", { checkmate: true }],
    ["stalemate", "7k/5Q2/6K1/8/8/8/8/8 b - -", { stalemate: true }],
    ["fool's mate", "rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq -", { checkmate: true }],
    ["K vs K", "8/8/4k3/8/8/3K4/8/8 w - -", { insufficient: true }],
    ["K+B vs K", "8/8/4k3/8/8/3KB3/8/8 w - -", { insufficient: true }],
    ["K+N vs K", "8/8/4k3/8/8/3KN3/8/8 b - -", { insufficient: true }],
    ["K+R vs K", "8/8/4k3/8/8/3KR3/8/8 b - -", { insufficient: false }],
    ["K+P vs K", "8/8/4k3/8/8/3KP3/8/8 b - -", { insufficient: false }],
    ["50-move", "8/8/4k3/8/8/3KR3/8/8 b - - 100 90", { fiftyMove: true }],
    ["49.5-move", "8/8/4k3/8/8/3KR3/8/8 b - - 99 90", { fiftyMove: false }],
  ];
  END.forEach(([name, fen, want]) => {
    const e = engineAt(fen), s = e.status();
    for (const k in want) eq(s[k], want[k], "status(" + name + ")." + k);
    if (want.checkmate || want.stalemate) eq(s.legalCount, 0, name + ": no legal moves");
  });
  // threefold repetition from game history
  const e3 = E.createEngine({ hashMB: 1 });
  e3.setPosition([[6, 21, null], [62, 45, null], [21, 6, null], [45, 62, null]]);
  eq(e3.status().threefold, false, "start position seen twice: not yet a threefold");
  e3.setPosition([[6, 21, null], [62, 45, null], [21, 6, null], [45, 62, null], [6, 21, null], [62, 45, null], [21, 6, null], [45, 62, null]]);
  eq(e3.status().threefold, true, "start position seen three times: threefold");
  eq(e3.status().draw, true, "threefold is a draw");
}

// ── 6. Exhaustive solver helpers (independent of the search) ─────────────────
function isMated(e) { return e.inCheck() && e.legalMoves().length === 0; }
function mateIn(e, n) {      // the side to move can force mate within n of its own moves? returns a first move or null
  const ms = e.legalMoves();
  for (const m of ms) {
    e.play(m.from, m.to, m.promotion);
    let good = false;
    const replies = e.legalMoves();
    if (replies.length === 0) good = e.inCheck();
    else if (n > 1) {
      good = true;
      for (const r of replies) { e.play(r.from, r.to, r.promotion); const sub = mateIn(e, n - 1) !== null; e.undo(); if (!sub) { good = false; break; } }
    }
    e.undo();
    if (good) return m;
  }
  return null;
}
function mateDistance(e, max) { for (let n = 1; n <= max; n++) if (mateIn(e, n)) return n; return 0; }
function matingMoves(e) { return e.legalMoves().filter((m) => { e.play(m.from, m.to, m.promotion); const r = isMated(e); e.undo(); return r; }); }

// ── 7. Tactics ───────────────────────────────────────────────────────────────
const MATE1 = [
  ["back rank", "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - -", ["a1a8"]],
  ["Scholar's mate", "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq -", ["h5f7"]],
  ["smothered mate", "6rk/6pp/8/6N1/8/8/8/6K1 w - -", ["g5f7"]],
  ["queen + king", "7k/5Q2/6K1/8/8/8/8/8 w - -", ["f7g7"]],
  ["fool's mate (Black)", "rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq -", ["d8h4"]],
  ["promotion mate", "7k/5P2/6K1/8/8/8/8/8 w - -", ["f7f8q", "f7f8r"]],
  ["rook ladder", "k7/8/1K6/8/8/8/8/7R w - -", ["h1h8"]],
];
const MATE2 = [
  "4k3/1rpp4/1p6/1P6/4N1pP/2BK4/8/3nR3 w - - 1 41",
  "5k2/p5p1/b2p1BK1/Pp1N4/1Pr3P1/8/2P5/4R3 w - - 1 46",
  "r1b1N3/pp1nr3/6p1/1P6/P1B1k2P/4P3/3P2P1/5RKR w - - 3 28",
  "1rb3n1/3R2p1/4k3/n3p2p/7P/p3P3/P1P3BK/6QR w - - 1 31",
  "3Q4/k7/4B3/2N1p3/4P3/p7/P2K4/8 w - - 7 73",
  "7k/8/8/p2P3K/P1pP3p/1p6/5R1N/6R1 w - - 2 67",
  "6k1/5R2/8/p2P3K/P1pP3p/5R2/b6N/8 w - - 6 74",
  "3B1b1r/2p2k1p/r2p4/pb1P2P1/1p2QN2/1P2PRPP/8/1R2K3 w - - 3 28"
];
const MATE3 = [
  "8/2p2R2/2p5/3Pk3/2P2p2/1rP2P2/P1K1P1R1/5B2 w - - 1 52",
  "r1b4r/pp1n3p/4k1p1/1P3N2/P1p4Q/7P/3PP1P1/R4BKR w - - 2 20",
  "1Nnkr3/6bp/5p2/3p4/4R3/p3PP2/2KQ2P1/2B5 w - - 3 44",
  "2br3k/8/8/1P5p/2p1P2P/2P5/3R1B2/K5R1 w - - 8 69",
  "2k5/7R/6B1/4p2P/2N1P3/p7/P7/5K2 w - - 0 54",
  "6k1/8/8/p2P3K/P1pP3p/1p6/5R1N/R7 w - - 0 66",
  "5Q1n/2k5/8/6P1/p1PPK2p/P4P2/1R2B3/8 w - - 3 56",
  "8/7p/n2p2k1/2p1Q3/2P5/1p5R/4PP1P/1R3K2 w - - 1 52"
];
// [label, FEN, accepted best moves]. WAC.* are classic Win-At-Chess shots, "shot N" were found by comparing a full-strength
// reference engine's best move against its second best (>= 250 cp better); every entry was confirmed by that reference engine.
const TACTICS = [
  [
    "WAC.001 Qg6 (mate in 2)",
    "2rr3k/pp3pp1/1nnqbN1p/3pN3/2pP4/2P3Q1/PPB4P/R4RK1 w - -",
    [
      "g3g6"
    ]
  ],
  [
    "WAC.003 Rg3",
    "5rk1/1ppb3p/p1pb4/6q1/3P1p1r/2P1R2P/PP1BQ1P1/5RKN w - -",
    [
      "e3g3"
    ]
  ],
  [
    "WAC.004 Qxh7+ (mate in 2)",
    "r1bq2rk/pp3pbp/2p1p1pQ/7P/3P4/2PB1N2/PP3PPR/2KR4 w - -",
    [
      "h6h7"
    ]
  ],
  [
    "WAC.005 Qc4+ (mate in 2)",
    "5k2/6pp/p1qN4/1p1p4/3P4/2PKP2Q/PP3r2/3R4 b - -",
    [
      "c6c4"
    ]
  ],
  [
    "WAC.006 Rb7",
    "7k/p7/1R5K/6r1/6p1/6P1/8/8 w - -",
    [
      "b6b7"
    ]
  ],
  [
    "WAC.007 Ne3 (fork)",
    "rnbqkb1r/pppp1ppp/8/4P3/6n1/7P/PPPNPPP1/R1BQKBNR b KQkq -",
    [
      "g4e3"
    ]
  ],
  [
    "WAC.008 Rf7",
    "r4q1k/p2bR1rp/2p2Q1N/5p2/5p2/2P5/PP3PPP/R5K1 w - -",
    [
      "e7f7"
    ]
  ],
  [
    "WAC.010 Rxh7",
    "2br2k1/2q3rn/p2NppQ1/2p1P3/Pp5R/4P3/1P3PPP/3R2K1 w - -",
    [
      "h4h7"
    ]
  ],
  [
    "shot 1 (Nxe4)",
    "4k2r/4bpp1/3np2p/8/1P2QBP1/1R6/5P1P/6K1 b k - 0 29",
    [
      "d6e4"
    ]
  ],
  [
    "shot 2",
    "R3k2r/4bp2/4pn1p/6p1/1P3BP1/5P2/7P/6K1 b k - 1 32",
    [
      "e7d8"
    ]
  ],
  [
    "shot 3",
    "6r1/3Rb3/1k3p1p/4P2P/pp3pP1/8/5K2/R7 w - - 3 52",
    [
      "d7e7"
    ]
  ],
  [
    "shot 4 (Qxf7+)",
    "r1bq1b1r/pppp2kp/nn2p2N/7Q/3P3P/4P1P1/PPP2PB1/RN2KR2 w Q - 1 13",
    [
      "h5f7"
    ]
  ],
  [
    "shot 5",
    "r1b2k1r/5pp1/p1Rp3p/q2Pb2P/1Q2P1n1/p2N1N2/1P3PP1/4KBR1 b - - 1 23",
    [
      "a5b4"
    ]
  ],
  [
    "shot 6",
    "r1b2k1r/5p2/p1Rp2pp/3PN2P/1N2P1n1/3B4/1p3PP1/4K1R1 b - - 0 26",
    [
      "g4e5"
    ]
  ],
  [
    "shot 7",
    "1k1r4/3b1p2/1p6/p3B3/Pbq2PP1/3RP1P1/4K1Q1/8 b - - 2 35",
    [
      "b8a7"
    ]
  ],
  [
    "shot 8",
    "3k1b1r/rp3ppp/3p4/p3p3/Pn6/8/R2K4/1NBR1B2 b - - 0 23",
    [
      "b4a2"
    ]
  ],
  [
    "shot 9",
    "5r1r/1ppq1pk1/p5p1/2P4p/PP6/2nB1P2/3Q1P1P/1R3RK1 b - - 3 23",
    [
      "c3b1"
    ]
  ],
  [
    "shot 10",
    "8/1p6/p1p1R1pk/P1P2p2/1P3P1p/7P/2B2PK1/4r3 b - - 0 44",
    [
      "e1e6"
    ]
  ],
  [
    "shot 11",
    "4B2r/p4Q1p/P2p3k/p2p3P/2q3pb/2N1P3/1PP3P1/2B1K3 w - - 3 31",
    [
      "e1d1"
    ]
  ],
  [
    "shot 12",
    "5k1r/pp2bpp1/8/P1p1n1N1/2P5/5Q2/3r1P1P/R5KR b - - 0 26",
    [
      "e5f3"
    ]
  ]
];
section("Tactics: mate in 1 / 2 / 3 and won-material shots");
{
  MATE1.forEach(([name, fen, best]) => {
    const e = engineAt(fen);
    const mating = matingMoves(e).map(uci);
    ok(best.every((m) => mating.indexOf(m) >= 0) && mating.length >= 1, "solver: '" + name + "' really is mate in 1 (mating moves: " + mating.join(",") + ")");
    E.LEVEL_ORDER.filter((id) => id !== "novice").forEach((id) => {
      const r = engineAt(fen, 5).search({ level: id });
      ok(mating.indexOf(uci(r)) >= 0 && r.mate === 1, `${id} finds mate-in-1 '${name}' (got ${uci(r)} mate=${r.mate})`);
    });
  });
  // certified deeper mates (the exhaustive solver proves the distance; the engine must find a move that really forces it)
  function movePreservesMate(fen, r, n) {      // after the engine's move, EVERY reply must allow mate in n-1 (or the move mates)
    const e = engineAt(fen);
    e.play(r.from, r.to, r.promotion);
    const replies = e.legalMoves();
    if (replies.length === 0) return e.inCheck() && n === 1;
    if (n === 1) return false;
    for (const rp of replies) { e.play(rp.from, rp.to, rp.promotion); const sub = mateIn(e, n - 1) !== null; e.undo(); if (!sub) return false; }
    return true;
  }
  [[2, MATE2], [3, MATE3]].forEach(([n, list]) => {
    const found = { master: 0, grandmaster: 0, expert: 0 }, sound = { master: 0, grandmaster: 0, expert: 0 };
    let total = 0, slow = 0;
    list.forEach((fen) => {
      eq(mateDistance(engineAt(fen), n), n, "solver certifies mate in exactly " + n + ": " + fen);
      total++;
      ["expert", "master", "grandmaster"].forEach((id) => {
        const r = engineAt(fen, 3).search({ level: id });
        if (r.mate === n) found[id]++;
        if (movePreservesMate(fen, r, n)) sound[id]++;
        if (id === "grandmaster" && r.time > 3600) slow++;
      });
    });
    eq(found.grandmaster, total, `grandmaster reports mate in ${n} for ${total}/${total} positions`);
    eq(sound.grandmaster, total, `grandmaster's move really forces the mate in ${n} (${total}/${total})`);
    eq(sound.master, total, `master's move forces the mate in ${n} (${sound.master}/${total})`);
    ok(sound.expert >= Math.ceil(total * (n === 2 ? 0.85 : 0.6)), `expert forces the mate in ${n} in ${sound.expert}/${total}`);
    ok(slow === 0, "grandmaster stays inside its time budget on mates in " + n);
  });

  // won-material tactics (verified against a full-strength reference engine when this list was built)
  const lvlHit = { master: 0, grandmaster: 0, expert: 0 };
  TACTICS.forEach(([name, fen, best]) => {
    ["expert", "master", "grandmaster"].forEach((id) => {
      const r = engineAt(fen, 11).search({ level: id });
      if (best.indexOf(uci(r)) >= 0) lvlHit[id]++;
      else if (id !== "expert") note(id + " missed '" + name + "' (played " + uci(r) + ", wanted " + best.join("/") + ", score " + r.score + ")");
    });
  });
  ok(lvlHit.grandmaster >= TACTICS.length - 2, "grandmaster finds " + lvlHit.grandmaster + "/" + TACTICS.length + " tactical shots (>= " + (TACTICS.length - 2) + ")");
  ok(lvlHit.master >= Math.floor(TACTICS.length * 0.8), "master finds " + lvlHit.master + "/" + TACTICS.length + " tactical shots (>= 80%)");
  ok(lvlHit.expert >= Math.floor(TACTICS.length * 0.6), "expert finds " + lvlHit.expert + "/" + TACTICS.length + " tactical shots (>= 60%)");
  note("tactical shots found: expert " + lvlHit.expert + ", master " + lvlHit.master + ", grandmaster " + lvlHit.grandmaster + " of " + TACTICS.length);

  // every level takes a free queen and a hanging rook
  {
    const free = [["free queen", "rnb1kbnr/pppp1ppp/8/4q3/8/5N2/PPPPPPPP/RNBQKB1R w KQkq -", "f3e5"], ["free rook", "4k3/8/8/3r4/8/8/3R4/4K3 w - -", "d2d5"]];
    free.forEach(([name, fen, want]) => {
      E.LEVEL_ORDER.forEach((id) => {
        const r = engineAt(fen, 21).search({ level: id });
        if (id === "novice") return;
        if (id === "intermediate" && E.LEVELS.intermediate.blunder > 0) return;     // may blunder by design - covered statistically below
        ok(uci(r) === want, `${id} takes the ${name} (played ${uci(r)})`);
      });
    });
  }

  // 'grandmaster never misses a mate in one': random positions where a mating move exists (found by brute force)
  const rnd = mulberry(4242), eng = E.createEngine({ hashMB: 4, seed: 9 });
  const want = QUICK ? 60 : 200;
  const fens = []; let guard = 0;
  while (fens.length < want && guard++ < 4000) {
    eng.newGame();
    for (let ply = 0; ply < 140 && fens.length < want; ply++) {
      const ms = eng.legalMoves(); if (!ms.length) break;
      if (ply > 8 && matingMoves(eng).length) { fens.push(eng.fen()); }
      let pool = ms; const x = rnd();
      if (x < 0.5) { const chk = ms.filter((m) => { eng.play(m.from, m.to, m.promotion); const c = eng.inCheck(); eng.undo(); return c; }); if (chk.length) pool = chk; }
      else if (x < 0.75) { const caps = ms.filter((m) => { const b = eng.see(m.from, m.to); return b !== null; }); if (caps.length) pool = caps; }
      const m = pool[(rnd() * pool.length) | 0];
      eng.play(m.from, m.to, m.promotion);
    }
  }
  ok(fens.length >= want, "generated " + fens.length + " random positions with a mate in one (wanted " + want + ")");
  let miss = 0, missOther = { intermediate: 0, advanced: 0, expert: 0, master: 0 };
  fens.forEach((fen, i) => {
    const e = engineAt(fen, i + 1), mm = matingMoves(e).map(uci);
    const r = e.search({ level: "grandmaster" });
    if (mm.indexOf(uci(r)) < 0 || r.mate !== 1) { miss++; note("GM missed mate-in-1 in " + fen + " played " + uci(r)); }
    for (const id of ["intermediate", "advanced", "expert", "master"]) {
      const r2 = engineAt(fen, i + 100).search({ level: id });
      if (mm.indexOf(uci(r2)) < 0) missOther[id]++;
    }
  });
  eq(miss, 0, "grandmaster finds the mate in one in all " + fens.length + " random mating positions");
  E.LEVEL_ORDER.slice(1, 5).forEach((id) => eq(missOther[id], 0, id + " never misses a mate in one (" + fens.length + " positions)"));
  // novice may miss it only through its blunder roll (statistical bound: mean + 4 sigma)
  {
    const pb = E.LEVELS.novice.blunder, sample = fens.slice(0, QUICK ? 40 : 80), reps = 5; let nmiss = 0, trials = 0;
    sample.forEach((fen, i) => {
      const mm = matingMoves(engineAt(fen)).map(uci);
      for (let k = 0; k < reps; k++) { trials++; if (mm.indexOf(uci(engineAt(fen, 1000 + i * 17 + k).search({ level: "novice" }))) < 0) nmiss++; }
    });
    const bound = Math.ceil(trials * pb + 4 * Math.sqrt(trials * pb * (1 - pb)));
    ok(nmiss <= bound, "novice misses a mate in one only through its blunder roll (" + nmiss + " of " + trials + ", blunder rate " + pb + ", bound " + bound + ")");
    ok(nmiss > 0 || pb === 0, "novice's blunder roll is live (it does sometimes miss: " + nmiss + ")");
  }
}

// ── 8. Level behaviour ───────────────────────────────────────────────────────
section("Level behaviour: speed, no free queen hangs, no stalemating a won game");
{
  const rnd = mulberry(777);
  // a bag of opening / early-middlegame positions: book-line prefixes plus 1-2 random plies (so the book cannot answer)
  const bag = []; const gen = E.createEngine({ hashMB: 1 });
  for (let g = 0; bag.length < (QUICK ? 30 : 80); g++) {
    gen.newGame();
    const toks = E.BOOK_LINES[(rnd() * E.BOOK_LINES.length) | 0].split(" ").slice(0, 5 + ((rnd() * 7) | 0));
    toks.forEach((t) => { const m = parseUci(t); gen.play(m.from, m.to, m.promotion); });
    for (let i = 1 + ((rnd() * 2) | 0); i > 0; i--) { const ms = gen.legalMoves(); if (!ms.length) break; const m = ms[(rnd() * ms.length) | 0]; gen.play(m.from, m.to, m.promotion); }
    if (gen.legalMoves().length > 3 && !gen.status().gameOver) bag.push(gen.fen());
  }
  const timing = {}, hangs = {};
  E.LEVEL_ORDER.forEach((id) => { timing[id] = 0; hangs[id] = 0; });
  // a "queen hang": the engine moves the queen onto a square where it is lost for (at most) a minor piece
  const hangsQueen = (fen, r) => {
    const e = engineAt(fen);
    const rows = fen.split(" ")[0].split("/"), row = rows[7 - (r.from >> 3)]; let f = 0, piece = null;
    for (const ch of row) { if (ch >= "1" && ch <= "8") f += +ch; else { if (f === (r.from & 7)) piece = ch; f++; } }
    if (!piece || piece.toLowerCase() !== "q") return false;
    const g = e.see(r.from, r.to);                          // exchange value of the queen move itself (captures only)
    if (g !== null) return g <= -500;
    // quiet queen move: lost if an enemy pawn / minor attacks the target square
    e.play(r.from, r.to, r.promotion);
    return e.legalMoves().some((m) => { const x = e.see(m.from, m.to); return x !== null && x >= 700 && m.to === r.to; });
  };
  // warm-up so JIT compilation does not pollute the timing
  E.LEVEL_ORDER.slice(0, 3).forEach((id) => { for (let i = 0; i < 6; i++) engineAt(bag[i], i).search({ level: id }); });
  E.LEVEL_ORDER.forEach((id) => {
    const lim = id === "grandmaster" ? 4 : id === "master" ? 3 : id === "expert" ? 6 : 40;
    bag.slice(0, id === "grandmaster" || id === "master" ? 4 : id === "expert" ? 10 : bag.length).forEach((fen, i) => {
      const e = engineAt(fen, i + 31);
      const t0 = Date.now(); const r = e.search({ level: id }); const dt = Date.now() - t0;
      timing[id] = Math.max(timing[id], dt);
      if (hangsQueen(fen, r)) { hangs[id]++; note(id + " queen hang in " + fen + " -> " + uci(r)); }
    });
  });
  note("max think time (ms): " + E.LEVEL_ORDER.map((id) => id + "=" + timing[id]).join("  "));
  ["novice", "intermediate", "advanced"].forEach((id) => ok(timing[id] < 300, id + " answers in < 300 ms (max " + timing[id] + " ms)"));
  ok(timing.expert < 800, "expert answers in < 800 ms (max " + timing.expert + ")");
  ok(timing.master < 1600, "master answers in < 1.6 s (max " + timing.master + ")");
  ok(timing.grandmaster < 3300, "grandmaster stays inside ~3 s (max " + timing.grandmaster + ")");
  note("queen-hanging moves per level over the sample: " + JSON.stringify(hangs));
  ["advanced", "expert", "master", "grandmaster"].forEach((id) => eq(hangs[id], 0, id + " never throws its queen away (" + bag.length + " sampled positions)"));
  ok(hangs.intermediate <= Math.ceil(bag.length * 0.06), "intermediate rarely hangs the queen (" + hangs.intermediate + ")");
  ok(hangs.novice <= Math.ceil(bag.length * 0.3), "novice hangs the queen no more often than its blunder rate allows (" + hangs.novice + ")");

  // do not stalemate a won K+Q v K ending (levels above novice): positions with at least one stalemating move
  const eng = E.createEngine({ hashMB: 1 });
  const traps = [];
  let guard = 0;
  while (traps.length < (QUICK ? 12 : 30) && guard++ < 20000) {
    const wk = (rnd() * 64) | 0, bk = (rnd() * 64) | 0, wq = (rnd() * 64) | 0;
    if (wk === bk || wk === wq || bk === wq) continue;
    if (Math.abs((wk & 7) - (bk & 7)) <= 1 && Math.abs((wk >> 3) - (bk >> 3)) <= 1) continue;
    const rows = [];
    for (let r = 7; r >= 0; r--) { let s = "", e = 0; for (let f = 0; f < 8; f++) { const sq = r * 8 + f; const ch = sq === wk ? "K" : sq === bk ? "k" : sq === wq ? "Q" : ""; if (!ch) e++; else { if (e) s += e; e = 0; s += ch; } } if (e) s += e; rows.push(s); }
    const fen = rows.join("/") + " w - -";
    let e; try { e = engineAt(fen); } catch (x) { continue; }
    if (e.inCheck() || e.status().gameOver) continue;
    if (engineAt(fen.replace(" w ", " b ")).inCheck()) continue;      // the side NOT to move must not be in check (illegal position)
    const stale = e.legalMoves().filter((m) => { e.play(m.from, m.to, m.promotion); const s = e.status().stalemate; e.undo(); return s; });
    const mates = matingMoves(e);
    if (stale.length && !mates.length) traps.push([fen, stale.map(uci)]);
  }
  ok(traps.length >= (QUICK ? 6 : 15), "built " + traps.length + " K+Q v K positions with a stalemating move and no mate in one");
  ["intermediate", "advanced", "expert", "master", "grandmaster"].forEach((id) => {
    let bad = 0;
    traps.forEach(([fen, stalemates], i) => { const r = engineAt(fen, i + 7).search({ level: id }); if (stalemates.indexOf(uci(r)) >= 0) bad++; });
    eq(bad, 0, id + " never stalemates a won K+Q v K position (" + traps.length + " traps)");
  });
}

// ── 9. Opening book ──────────────────────────────────────────────────────────
section("Opening book");
{
  const lines = E.BOOK_LINES;
  ok(lines.length >= 40, "book has " + lines.length + " lines (>= 40)");
  let illegal = 0, plyMin = 99, plyMax = 0;
  const firstMoves = {};
  const replies = {};
  lines.forEach((line, li) => {
    const toks = line.split(" "); plyMin = Math.min(plyMin, toks.length); plyMax = Math.max(plyMax, toks.length);
    const e = E.createEngine({ hashMB: 1 }); e.newGame();
    const cg = new ChessGame();
    toks.forEach((t, i) => {
      const m = parseUci(t);
      const mine = e.legalMoves().some((x) => x.from === m.from && x.to === m.to && (x.promotion || null) === m.promotion);
      const theirs = cg.allLegalMoves().some((x) => x.from === m.from && x.to === m.to);
      if (!mine || !theirs) { illegal++; if (illegal < 4) note("illegal book move " + t + " at ply " + i + " in line " + li); return; }
      e.play(m.from, m.to, m.promotion); cg.move(m.from, m.to, m.promotion || undefined);
    });
    firstMoves[toks[0]] = true;
    (replies[toks[0]] = replies[toks[0]] || {})[toks[1]] = true;
  });
  eq(illegal, 0, "every book line replays through BOTH the engine's and ChessGame's move generators");
  eq(E.createEngine({ hashMB: 1 }).bookErrors().length, 0, "engine reports no unplayable book lines");
  ok(plyMin >= 8 && plyMax <= 12, "line depth " + plyMin + ".." + plyMax + " plies (8-12)");
  ["e2e4", "d2d4", "c2c4", "g1f3"].forEach((fm) => {
    ok(firstMoves[fm], "book covers 1." + fm);
    ok(Object.keys(replies[fm] || {}).length >= 2, "book has Black replies to " + fm + " (" + Object.keys(replies[fm] || {}).join(",") + ")");
  });
  ok(Object.keys(replies.e2e4).length >= 6, "1.e4 answered by >= 6 defences (Sicilian, French, Caro-Kann, e5, ...)");
  // behaviour: book moves at the start; none for novice; deeper levels play more book
  const seenFirst = {};
  for (let i = 0; i < 80; i++) { const e = engineAt(null, i + 1); e.newGame(); const r = e.search({ level: "master" }); if (!r.book) ok(false, "master should use the book at move 1"); seenFirst[uci(r)] = true; }
  ok(Object.keys(seenFirst).length >= 3, "randomised book: master opens with " + Object.keys(seenFirst).join(", "));
  const e = engineAt(null, 5); e.newGame();
  eq(e.search({ level: "novice" }).book, false, "novice never uses the book");
  const e2 = engineAt(null, 6); e2.newGame(); e2.setPosition([[12, 28, null], [52, 36, null]]);     // 1.e4 e5
  const r2 = e2.search({ level: "grandmaster" });
  eq(r2.book, true, "reply to 1.e4 e5 comes from the book");
  eq(r2.depth, 0, "book answers report depth 0");
  // beyond the book: deviating early leaves the book
  const e4 = engineAt(null, 8); e4.newGame(); e4.setPosition([[1, 18, null], [49, 33, null], [18, 35, null]]);   // 1.Nc3 b5 2.Nd5?!
  eq(e4.search({ level: "master" }).book, false, "after a non-book line the engine searches");
  // book depth is per level: advanced (8 plies) must not use the book at ply 10
  const e5 = engineAt(null, 9); e5.newGame(); e5.setPosition("e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7".split(" ").map(parseUci).map((m) => [m.from, m.to, null]));
  eq(e5.search({ level: "advanced" }).book, false, "advanced (book depth 8) is out of book at ply 10");
  eq(e5.search({ level: "master" }).book, true, "master (book depth 12) is still in book at ply 10");
}

// ── 10. Search API, limits and determinism ───────────────────────────────────
section("Search limits and API");
{
  const fen = "r1bq1rk1/pp2ppbp/2np1np1/8/3NP3/2N1BP2/PPPQ2PP/R3KB1R w KQ - 0 9";
  let e = engineAt(fen, 3), infos = [];
  let r = e.search({ level: "grandmaster", depth: 6, movetime: 20000, onInfo: (i) => infos.push(i) });
  eq(r.depth, 6, "depth limit honoured");
  ok(infos.length >= 4 && infos.every((x, k) => k === 0 || x.depth > infos[k - 1].depth), "onInfo fires once per completed iteration with increasing depth (" + infos.length + ")");
  ok(infos[infos.length - 1].pv.length >= 2 && typeof infos[0].pv[0].from === "number", "info carries a principal variation");
  ok(r.pv.length >= 1 && r.pv[0].from === r.from && r.pv[0].to === r.to, "result pv starts with the best move");
  ok(r.nodes > 0 && r.nps > 0 && typeof r.score === "number" && (r.mate === null), "result has nodes / nps / score / mate=null");
  const eN = engineAt(fen, 3);
  r = eN.search({ level: "grandmaster", nodes: 30000, movetime: 20000 });
  ok(r.nodes < 30000 * 1.05 + 5000, "node limit honoured (" + r.nodes + ")");
  const eT = engineAt(fen, 3); const t0 = Date.now();
  r = eT.search({ level: "grandmaster", movetime: 300 });
  ok(Date.now() - t0 < 600, "movetime honoured: asked 300 ms, took " + (Date.now() - t0) + " ms");
  const eS = engineAt(fen, 3); let seen = 0;
  r = eS.search({ level: "grandmaster", movetime: 20000, onInfo: () => { seen++; if (seen === 3) eS.stop(); } });
  ok(seen === 3 && r.depth === 3, "stop() from onInfo ends the search after that iteration (iterations " + seen + ")");
  const eSV = engineAt(fen, 3);
  r = eSV.search({ level: { depth: 5, nodes: 0, movetime: 0, bookDepth: 0 } });
  eq(r.depth, 5, "custom parameter object accepted");
  // determinism: same seed, same stochastic level -> same move; different seeds eventually differ
  const seq = (seed) => { const x = []; for (const f of [fen, "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1"]) x.push(uci(engineAt(f, seed).search({ level: "intermediate" }))); return x.join(","); };
  eq(seq(5), seq(5), "same seed gives the same moves at a stochastic level");
  const variety = {}; for (let s = 1; s <= 12; s++) variety[seq(s)] = true;
  ok(Object.keys(variety).length >= 2, "different seeds give different intermediate moves (" + Object.keys(variety).length + " variants)");
  // no legal moves
  const mated = engineAt("7k/6Q1/6K1/8/8/8/8/8 b - -").search({ level: "master" });
  eq(mated.from, -1, "checkmated side: from = -1");
  const stale = engineAt("7k/5Q2/6K1/8/8/8/8/8 b - -").search({ level: "master" });
  eq(stale.from, -1, "stalemated side: from = -1");
  // single legal move is returned at once
  const forced = engineAt("7k/8/6K1/8/8/8/8/R7 b - -"); const t1 = Date.now(); const fr = forced.search({ level: "grandmaster" });
  ok(fr.from >= 0 && Date.now() - t1 < 200, "forced move returned immediately");
}

// ── 11. Draw-seeking and mate-avoiding ───────────────────────────────────────
section("Draw handling inside the search");
{
  const up = engineAt("r5k1/5ppp/8/8/8/8/5PPP/6K1 b - -");       // Black is a rook up
  const ur = up.search({ level: "master" });
  ok(ur.score > 300, "side a rook up is recognised as winning (" + ur.score + ")");
  const fifty = engineAt("8/8/4k3/8/8/3KQ3/8/8 w - - 99 120");           // white to move, one ply from the 50-move claim: any non-pawn, non-capture move reaches 100
  const fr = fifty.search({ level: "master" });
  ok(fr.score > 600 || fr.mate !== null, "KQ v K far from the rule is still winning (" + fr.score + ")");
  const dead = engineAt("8/8/4k3/8/8/3KB3/8/8 w - -");
  eq(dead.search({ level: "master" }).score, 0, "insufficient material: score 0");
  const kr = engineAt("8/8/4k3/8/8/3KR3/8/8 b - -");
  ok(Math.abs(kr.evaluate()) > 150, "K+R v K is clearly better for the rook side (" + kr.evaluate() + ")");
  // KBN v K and KR v K are converted by the engine (mop-up knowledge + search)
  const conv = E.createEngine({ hashMB: 4, seed: 4 }); conv.setFen("8/8/8/4k3/8/8/2R5/4K3 w - -");
  let plies = 0;
  while (plies < 120) {
    const st = conv.status(); if (st.gameOver) break;
    const rr2 = conv.search({ level: { depth: 8, nodes: 60000, movetime: 400, bookDepth: 0 } });
    conv.play(rr2.from, rr2.to, rr2.promotion); plies++;
  }
  ok(conv.status().checkmate, "engine mates with K+R v K itself (in " + plies + " plies)");
}

// ── 12. Worker protocol ──────────────────────────────────────────────────────
section("Web Worker protocol (simulated worker global)");
{
  function host(prelude, query) {
    const posted = [], imports = [];
    const ctx = vm.createContext({});
    ctx.self = ctx; ctx.location = { search: query == null ? "?v=123" : query };
    ctx.postMessage = (m) => posted.push(JSON.parse(JSON.stringify(m)));
    ctx.importScripts = function (u) { imports.push(u); const file = String(u).split("?")[0]; vm.runInContext(fs.readFileSync(path.join(__dirname, file), "utf8"), ctx, { filename: file }); };
    let err = null;
    try { vm.runInContext((prelude || "") + fs.readFileSync(WORKER_SRC, "utf8"), ctx, { filename: "chess_engine_worker.js" }); } catch (e) { err = e; }
    return { ctx, posted, imports, err, send: (d) => ctx.onmessage({ data: d }) };
  }
  const h = host();
  ok(!h.err, "worker script loads with only self / importScripts / postMessage / location" + (h.err ? ": " + h.err.message : ""));
  eq(JSON.stringify(h.posted[0]), JSON.stringify({ type: "ready" }), "worker posts {type:'ready'} first");
  eq(JSON.stringify(h.imports), JSON.stringify(["chess_engine.js?v=123"]), "importScripts('chess_engine.js' + self.location.search)");
  h.send({ id: 1, cmd: "newgame" });
  eq(JSON.stringify(h.posted[h.posted.length - 1]), JSON.stringify({ id: 1, type: "ok" }), "newgame -> {id, type:'ok'}");
  // search from the start after 1.e4 (book is allowed: bestmove must still carry every field)
  let n0 = h.posted.length;
  h.send({ id: 2, cmd: "search", moves: [[12, 28, null]], level: "master" });
  let last = h.posted[h.posted.length - 1];
  eq(last.type, "bestmove", "search -> bestmove");
  eq(last.id, 2, "bestmove carries the request id");
  ok(Number.isInteger(last.from) && Number.isInteger(last.to) && last.from >= 0 && last.to < 64, "bestmove has integer from/to (" + last.from + "," + last.to + ")");
  ["promotion", "score", "mate", "depth", "nodes", "nps", "book", "pv"].forEach((k) => ok(k in last, "bestmove has '" + k + "'"));
  eq(typeof last.book, "boolean", "bestmove.book is a boolean");
  // a real search (no book) posts info messages per iteration, then bestmove
  n0 = h.posted.length;
  h.send({ id: 3, cmd: "search", moves: [[6, 21, null], [57, 42, null], [1, 18, null], [62, 45, null], [11, 27, null], [52, 44, null]], level: { depth: 6, bookDepth: 0 }, movetime: 5000 });
  const got = h.posted.slice(n0);
  const infos = got.filter((m) => m.type === "info");
  ok(infos.length >= 3 && infos.every((m) => m.id === 3 && typeof m.depth === "number" && Array.isArray(m.pv) && typeof m.score === "number" && typeof m.nodes === "number"), "info messages per completed iteration (" + infos.length + ")");
  eq(got[got.length - 1].type, "bestmove", "info messages are followed by exactly one bestmove");
  eq(got.filter((m) => m.type === "bestmove").length, 1, "one bestmove per search");
  ok(got[got.length - 1].depth === 6 && got[got.length - 1].pv.length >= 1 && "from" in got[got.length - 1].pv[0], "bestmove depth + pv entries {from,to,promotion}");
  // illegal move in the game record -> error
  n0 = h.posted.length;
  h.send({ id: 4, cmd: "search", moves: [[12, 28, null], [12, 28, null]], level: "master" });
  last = h.posted[h.posted.length - 1];
  ok(last.type === "error" && last.id === 4 && typeof last.message === "string" && last.message.length > 0, "illegal move -> {id, type:'error', message}");
  // no legal moves -> from = to = -1
  h.send({ id: 5, cmd: "search", moves: [[13, 21, null], [52, 36, null], [14, 30, null], [59, 31, null]], level: "master" });   // 1.f3 e5 2.g4 Qh4#
  last = h.posted[h.posted.length - 1];
  ok(last.type === "bestmove" && last.id === 5 && last.from === -1 && last.to === -1, "mated side: bestmove from=to=-1");
  // custom level object and unknown command
  h.send({ id: 6, cmd: "search", moves: [], level: { depth: 3, nodes: 2000, movetime: 200, bookDepth: 0 } });
  last = h.posted[h.posted.length - 1];
  ok(last.type === "bestmove" && last.depth >= 1 && last.depth <= 3, "custom level object accepted");
  h.send({ id: 7, cmd: "dance" });
  ok(h.posted[h.posted.length - 1].type === "error", "unknown cmd -> error");
  h.send({ id: 8, cmd: "levels" });
  last = h.posted[h.posted.length - 1];
  ok(last.type === "levels" && last.order.length === 6 && last.levels.master, "levels command lists the ladder");
  // a game replayed through the worker after newgame resets repetition/TT state
  h.send({ id: 9, cmd: "newgame" });
  eq(h.posted[h.posted.length - 1].type, "ok", "newgame again");

  // Blob fallback: engine inlined in front of the worker, importScripts is a no-op
  const eng = fs.readFileSync(ENGINE_SRC, "utf8"), wrk = fs.readFileSync(WORKER_SRC, "utf8");
  const posted2 = []; const ctx2 = vm.createContext({}); ctx2.self = ctx2; ctx2.location = { search: "" }; ctx2.postMessage = (m) => posted2.push(JSON.parse(JSON.stringify(m)));
  let err2 = null;
  try { vm.runInContext("self.importScripts=function(){};\n" + eng + "\n;\n" + wrk, ctx2); } catch (e) { err2 = e; }
  ok(!err2 && posted2[0] && posted2[0].type === "ready", "inlined (Blob) worker starts without importScripts");
  ctx2.onmessage({ data: { id: 1, cmd: "search", moves: [], level: { depth: 2, bookDepth: 0 } } });
  ok(posted2[posted2.length - 1].type === "bestmove", "inlined worker answers searches");
  // failed load surfaces as errors, not silence
  const posted3 = []; const ctx3 = vm.createContext({}); ctx3.self = ctx3; ctx3.location = { search: "" }; ctx3.postMessage = (m) => posted3.push(m); ctx3.importScripts = function () { throw new Error("blocked"); };
  vm.runInContext(wrk, ctx3);
  ctx3.onmessage({ data: { id: 1, cmd: "search", moves: [] } });
  ok(posted3.some((m) => m.type === "error" && m.id === 1), "engine load failure -> every request answered with an error");
}

// ── 13. Speed (informational) ────────────────────────────────────────────────
section("Speed (informational)");
{
  const fens = ["r1bq1rk1/pp2ppbp/2np1np1/8/3NP3/2N1BP2/PPPQ2PP/R3KB1R w KQ - 0 9", "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1",
                "r2q1rk1/ppp2ppp/2np1n2/2b1p1B1/2B1P1b1/2NP1N2/PPP2PPP/R2QK2R w KQ - 0 1", "2rq1rk1/pp1bppbp/2np1np1/8/3NP3/1BN1BP2/PPPQ2PP/2KR3R w - - 0 1"];
  const eng = E.createEngine({ hashMB: 16, seed: 1 });
  let best = 0;
  for (let round = 0; round < 3; round++) {
    let nodes = 0, time = 0;
    fens.forEach((f) => { eng.newGame(); eng.setFen(f); const r = eng.search({ level: "grandmaster", nodes: 400000, movetime: 20000 }); nodes += r.nodes; time += r.time; });
    best = Math.max(best, Math.round(nodes * 1000 / time));
  }
  note("search speed on 4 middlegame positions: " + best + " nodes/s (target >= 500000 on a quiet machine)");
  ok(best > 50000, "search speed is sane (" + best + " nps)");
}

console.log("\n================================================");
console.log(`Chess engine self-test: ${pass} passed, ${fail} failed.   (${((Date.now() - t00) / 1000).toFixed(0)} s${QUICK ? ", quick mode" : ""})`);
console.log("================================================");
process.exit(fail ? 1 : 0);
