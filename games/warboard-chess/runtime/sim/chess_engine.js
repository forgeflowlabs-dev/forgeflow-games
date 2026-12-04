/**
 * FFG runtime - sim/chess_engine.js   (Warboard Chess search engine)
 *
 * A self-contained alpha-beta chess engine: 0x88 mailbox board in typed arrays,
 * incremental Zobrist hash + tapered material/PST evaluation, iterative deepening
 * with aspiration windows + PVS, transposition table, quiescence, null-move,
 * LMR, check extensions, futility / reverse-futility / late-move pruning, killer +
 * history + counter-move ordering, SEE, repetition / 50-move / insufficient
 * material handling, a small transposition-aware opening book, and a ladder of
 * six strength levels (node-budget driven, with human-like imperfection knobs for
 * the weaker ones).
 *
 * UMD, no DOM, no Node-only APIs at load. Loads through a classic <script>, Node
 * require(), or Web Worker importScripts(). The API is attached to
 * module.exports (CommonJS) AND to <global>.FFG.sim.ChessEngine.
 *
 * Squares at the API boundary are integers 0..63, index = rank*8 + file
 * (a1=0, h1=7, a8=56, h8=63) exactly like sim/chess.js. Promotion letters are
 * 'Q','R','B','N'. Internally everything is 0x88 (rank*16 + file).
 *
 *   const E   = require("./chess_engine.js");           // or FFG.sim.ChessEngine
 *   const eng = E.createEngine({ hashMB: 16 });
 *   eng.newGame();
 *   eng.setPosition([[12,28,null],[52,36,null]]);      // 1.e4 e5   (from standard start)
 *   const r = eng.search({ level: "master" });          // {from,to,promotion,score,mate,depth,nodes,nps,pv,book}
 *
 * Original code. The evaluation uses PeSTO-style ideas (tapered material + piece
 * square tables) but every table and constant here was written for this file.
 * ES2017 syntax only (no BigInt, no optional chaining, no object spread).
 */
(function (root, factory) {
  var mod = factory();
  if (typeof module !== "undefined" && module && module.exports) module.exports = mod;   // CommonJS
  if (root) { root.FFG = root.FFG || {}; root.FFG.sim = root.FFG.sim || {}; root.FFG.sim.ChessEngine = mod; } // browser / worker
})(typeof self !== "undefined" ? self : (typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : null)), function () {
  "use strict";

  var VERSION = "1.0.0";

  // ===========================================================================
  // Constants
  // ===========================================================================
  var MAX_PLY = 128;               // search ply limit
  var MAXMOVES = 256;              // move buffer stride per ply
  var MATE = 30000, INF = 32000, MATE_BOUND = MATE - 200;
  var HCAP = 8192 + MAX_PLY + 16;  // game + search history capacity (plies)

  // piece codes: white = type (1..6), black = type | 8.   P N B R Q K
  var WP = 1, WN = 2, WB = 3, WR = 4, WQ = 5, WK = 6;
  var BP = 9, BN = 10, BB = 11, BR = 12, BQ = 13, BK = 14;

  // move int: from(7) | to(7)<<7 | promoType(3)<<14 | flags
  var F_EP = 1 << 17, F_CASTLE = 1 << 18, F_DPUSH = 1 << 19, F_CAP = 1 << 20;
  var TT_LOWER = 1, TT_UPPER = 2, TT_EXACT = 3;

  var KN = new Int8Array([33, 31, 18, 14, -14, -18, -31, -33]);
  var KG = new Int8Array([1, -1, 16, -16, 15, -15, 17, -17]);
  var DIAG = new Int8Array([15, 17, -15, -17]);
  var ORTH = new Int8Array([1, -1, 16, -16]);

  var SEEV = new Int16Array([0, 100, 320, 330, 500, 900, 20000, 0]);   // by piece type
  var PHASE = new Int8Array([0, 0, 1, 1, 2, 4, 0, 0]);                 // game phase weight by type

  var CMASK = new Uint8Array(128);   // castling rights surviving a move touching this square
  (function () {
    var i;
    for (i = 0; i < 128; i++) CMASK[i] = 15;
    CMASK[0] = 15 & ~2; CMASK[4] = 15 & ~3; CMASK[7] = 15 & ~1;
    CMASK[112] = 15 & ~8; CMASK[116] = 15 & ~12; CMASK[119] = 15 & ~4;
  })();

  // DIRT[from - kingSquare + 119] = unit step from the king towards `from` when the two squares share
  // a rank, file or diagonal (else 0). A non-king move from a square NOT on such a line can never expose
  // the own king; otherwise only that one line has to be re-scanned.
  var DIRT = new Int8Array(240);
  (function () {
    for (var rd = -7; rd <= 7; rd++) for (var fd = -7; fd <= 7; fd++) {
      if ((rd === 0 && fd === 0) || !(rd === 0 || fd === 0 || Math.abs(rd) === Math.abs(fd))) continue;
      DIRT[rd * 16 + fd + 119] = (rd > 0 ? 16 : rd < 0 ? -16 : 0) + (fd > 0 ? 1 : fd < 0 ? -1 : 0);
    }
  })();
  // ZN[kingColor*240 + (sq - kingSq) + 119] = 1 for squares in that king's attack zone (3x3 plus the 3 squares two ranks ahead)
  var NATT = new Uint8Array(240);      // NATT[diff + 119] = 1 for the 8 knight offsets
  (function () { [33, 31, 18, 14, -14, -18, -31, -33].forEach(function (o) { NATT[o + 119] = 1; }); })();
  var NEAR3 = new Uint8Array(240);      // NEAR3[diff + 119] = 1 when two squares are at most 3 apart (king distance)
  (function () { for (var rd = -3; rd <= 3; rd++) for (var fd = -3; fd <= 3; fd++) NEAR3[rd * 16 + fd + 119] = 1; })();
  var ZN = new Uint8Array(480);
  (function () {
    for (var kc = 0; kc < 2; kc++) {
      var fwd = kc === 0 ? 1 : -1;
      for (var rd = -2; rd <= 2; rd++) for (var fd = -1; fd <= 1; fd++) {
        if (Math.abs(rd) <= 1 || rd === 2 * fwd) ZN[kc * 240 + rd * 16 + fd + 119] = 1;
      }
    }
  })();

  var PROMO_LETTER = [null, null, "N", "B", "R", "Q"];
  function promoType(letter) {
    return letter === "N" ? 2 : letter === "B" ? 3 : letter === "R" ? 4 : letter === "Q" ? 5 : 0;
  }
  function s64(x) { return (x + (x & 7)) >> 1; }     // 0x88 -> 0..63
  function s88(s) { return ((s >> 3) << 4) | (s & 7); } // 0..63 -> 0x88

  // ===========================================================================
  // Zobrist keys (two 32-bit halves, deterministic seeded PRNG - no BigInt)
  // ===========================================================================
  var ZL = new Int32Array(2048), ZH = new Int32Array(2048);     // [piece<<7 | sq]
  var ZCL = new Int32Array(16), ZCH = new Int32Array(16);       // castling state
  var ZEL = new Int32Array(8), ZEH = new Int32Array(8);         // en-passant file
  var ZSL = 0, ZSH = 0;                                         // side to move
  (function () {
    var st = 0x2545F491 | 0;
    function rnd() {
      st = (st + 0x9E3779B9) | 0;
      var z = st;
      z = Math.imul(z ^ (z >>> 16), 0x85EBCA6B);
      z = Math.imul(z ^ (z >>> 13), 0xC2B2AE35);
      return (z ^ (z >>> 16)) | 0;
    }
    var i;
    for (i = 0; i < 2048; i++) { ZL[i] = rnd(); ZH[i] = rnd(); }
    for (i = 0; i < 16; i++) { ZCL[i] = rnd(); ZCH[i] = rnd(); }
    for (i = 0; i < 8; i++) { ZEL[i] = rnd(); ZEH[i] = rnd(); }
    ZSL = rnd(); ZSH = rnd();
  })();

  // ===========================================================================
  // Evaluation tables (written for this engine; PeSTO-style structure)
  // Visual order: first row = rank 8, last row = rank 1, files a..h (white POV).
  // ===========================================================================
  var MG_VAL = [0, 85, 330, 345, 500, 1000, 0];
  var EG_VAL = [0, 105, 300, 320, 530, 960, 0];

  var T_MG = [null,
    // pawn
    [0, 0, 0, 0, 0, 0, 0, 0,
     58, 58, 58, 58, 58, 58, 58, 58,
     28, 30, 34, 40, 40, 34, 30, 28,
     12, 14, 20, 30, 30, 20, 14, 12,
     2, 4, 12, 26, 26, 12, 4, 2,
     -2, 2, 6, 12, 12, 6, 2, -2,
     -8, 0, 2, -12, -12, 2, 0, -8,
     0, 0, 0, 0, 0, 0, 0, 0],
    // knight
    [-60, -40, -30, -30, -30, -30, -40, -60,
     -40, -20, 0, 5, 5, 0, -20, -40,
     -30, 5, 12, 18, 18, 12, 5, -30,
     -28, 0, 18, 24, 24, 18, 0, -28,
     -28, 5, 18, 24, 24, 18, 5, -28,
     -30, 2, 14, 16, 16, 14, 2, -30,
     -40, -20, 0, 2, 2, 0, -20, -40,
     -60, -40, -30, -30, -30, -30, -40, -60],
    // bishop
    [-20, -10, -10, -10, -10, -10, -10, -20,
     -10, 0, 0, 0, 0, 0, 0, -10,
     -10, 0, 8, 10, 10, 8, 0, -10,
     -10, 4, 8, 12, 12, 8, 4, -10,
     -10, 0, 10, 12, 12, 10, 0, -10,
     -10, 10, 10, 10, 10, 10, 10, -10,
     -10, 8, 0, 0, 0, 0, 8, -10,
     -20, -10, -10, -10, -10, -10, -10, -20],
    // rook
    [4, 6, 8, 10, 10, 8, 6, 4,
     14, 16, 16, 18, 18, 16, 16, 14,
     -4, 0, 2, 4, 4, 2, 0, -4,
     -6, 0, 0, 2, 2, 0, 0, -6,
     -6, 0, 0, 2, 2, 0, 0, -6,
     -6, 0, 0, 2, 2, 0, 0, -6,
     -4, 0, 2, 4, 4, 2, 0, -4,
     -4, -2, 4, 8, 8, 4, -2, -4],
    // queen
    [-12, -8, -6, -4, -4, -6, -8, -12,
     -8, -2, 0, 0, 0, 0, -2, -8,
     -6, 0, 4, 4, 4, 4, 0, -6,
     -4, 0, 4, 6, 6, 4, 0, -4,
     -4, 0, 4, 6, 6, 4, 0, -4,
     -6, 2, 4, 4, 4, 4, 0, -6,
     -8, -2, 2, 0, 0, 0, -2, -8,
     -12, -8, -6, -2, -4, -6, -8, -12],
    // king
    [-45, -50, -55, -60, -60, -55, -50, -45,
     -45, -50, -55, -60, -60, -55, -50, -45,
     -40, -45, -50, -55, -55, -50, -45, -40,
     -35, -40, -45, -50, -50, -45, -40, -35,
     -30, -35, -40, -45, -45, -40, -35, -30,
     -15, -20, -25, -30, -30, -25, -20, -15,
     10, 5, -8, -18, -18, -8, 5, 10,
     18, 30, 12, -8, -4, 6, 34, 20]
  ];

  var T_EG = [null,
    [0, 0, 0, 0, 0, 0, 0, 0,
     85, 85, 85, 85, 85, 85, 85, 85,
     42, 44, 46, 48, 48, 46, 44, 42,
     22, 22, 22, 24, 24, 22, 22, 22,
     10, 10, 10, 12, 12, 10, 10, 10,
     4, 4, 4, 4, 4, 4, 4, 4,
     0, 0, 0, -2, -2, 0, 0, 0,
     0, 0, 0, 0, 0, 0, 0, 0],
    [-50, -38, -28, -24, -24, -28, -38, -50,
     -38, -20, -6, 0, 0, -6, -20, -38,
     -28, -6, 8, 14, 14, 8, -6, -28,
     -24, 0, 14, 22, 22, 14, 0, -24,
     -24, 0, 14, 22, 22, 14, 0, -24,
     -28, -6, 8, 14, 14, 8, -6, -28,
     -38, -20, -6, 0, 0, -6, -20, -38,
     -50, -38, -28, -24, -24, -28, -38, -50],
    [-18, -10, -10, -8, -8, -10, -10, -18,
     -10, -2, 0, 2, 2, 0, -2, -10,
     -10, 0, 6, 8, 8, 6, 0, -10,
     -8, 2, 8, 12, 12, 8, 2, -8,
     -8, 2, 8, 12, 12, 8, 2, -8,
     -10, 0, 6, 8, 8, 6, 0, -10,
     -10, -2, 0, 2, 2, 0, -2, -10,
     -18, -10, -10, -8, -8, -10, -10, -18],
    [6, 6, 8, 8, 8, 8, 6, 6,
     14, 14, 14, 14, 14, 14, 14, 14,
     0, 0, 2, 2, 2, 2, 0, 0,
     0, 0, 2, 2, 2, 2, 0, 0,
     0, 0, 2, 2, 2, 2, 0, 0,
     0, 0, 2, 2, 2, 2, 0, 0,
     0, 0, 2, 2, 2, 2, 0, 0,
     -2, 0, 2, 4, 4, 2, 0, -2],
    [-20, -12, -8, -4, -4, -8, -12, -20,
     -12, -4, 2, 4, 4, 2, -4, -12,
     -8, 2, 8, 10, 10, 8, 2, -8,
     -4, 4, 10, 14, 14, 10, 4, -4,
     -4, 4, 10, 14, 14, 10, 4, -4,
     -8, 2, 8, 10, 10, 8, 2, -8,
     -12, -4, 2, 4, 4, 2, -4, -12,
     -20, -12, -8, -4, -4, -8, -12, -20],
    [-50, -34, -24, -16, -16, -24, -34, -50,
     -34, -14, -2, 6, 6, -2, -14, -34,
     -24, -2, 14, 24, 24, 14, -2, -24,
     -16, 6, 24, 36, 36, 24, 6, -16,
     -16, 6, 24, 36, 36, 24, 6, -16,
     -24, -2, 14, 24, 24, 14, -2, -24,
     -34, -14, -2, 6, 6, -2, -14, -34,
     -50, -34, -24, -16, -16, -24, -34, -50]
  ];

  // PMG/PEG[piece<<7 | sq]: material + PST from WHITE's point of view
  // (black pieces carry negative values), so make/unmake just add/subtract.
  var PMG = new Int16Array(2048), PEG = new Int16Array(2048);
  (function () {
    var t, r, f, wi, bi, sq;
    for (t = 1; t <= 6; t++) {
      for (r = 0; r < 8; r++) {
        for (f = 0; f < 8; f++) {
          sq = r * 16 + f; wi = (7 - r) * 8 + f; bi = r * 8 + f;
          PMG[(t << 7) | sq] = MG_VAL[t] + T_MG[t][wi];
          PEG[(t << 7) | sq] = EG_VAL[t] + T_EG[t][wi];
          PMG[((t | 8) << 7) | sq] = -(MG_VAL[t] + T_MG[t][bi]);
          PEG[((t | 8) << 7) | sq] = -(EG_VAL[t] + T_EG[t][bi]);
        }
      }
    }
  })();

  // pawn structure terms (indexed by relative rank 0..7)
  var PASS_MG = [0, 2, 6, 14, 30, 56, 96, 0];
  var PASS_EG = [0, 6, 12, 24, 46, 80, 130, 0];
  var CONN_MG = [0, 0, 3, 4, 6, 11, 18, 0];
  var CONN_EG = [0, 0, 2, 4, 7, 12, 20, 0];
  var ATT_W = [0, 0, 50, 75, 88, 94, 97, 99];

  // late-move-reduction table: LMR[depth<<6 | moveNumber]
  var LMR = new Int8Array(64 * 64);
  (function () {
    for (var d = 1; d < 64; d++) for (var m = 1; m < 64; m++) LMR[(d << 6) | m] = Math.floor(0.6 + Math.log(d) * Math.log(m) / 2.3);
  })();

  // ===========================================================================
  // Opening book: hand-written lines in coordinate notation. The book is stored
  // by POSITION (so transpositions hit), built by replaying every line through the
  // engine's own move generator - an illegal line is dropped (and the test fails).
  // ===========================================================================
  var BOOK_LINES = [
    // ---- 1.e4 : Sicilian ----
    "e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6 c1e3 e7e5",          // Najdorf, English attack
    "e2e4 c7c5 g1f3 e7e6 d2d4 c5d4 f3d4 g8f6 b1c3 d7d6 f1e2 f8e7",          // Scheveningen
    "e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4 g8f6 b1c3 e7e5 d4b5 d7d6",          // Sveshnikov
    "e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 g7g6 c1e3 f8g7",          // Dragon
    "e2e4 c7c5 g1f3 e7e6 d2d4 c5d4 f3d4 b8c6 b1c3 d8c7 c1e3 a7a6",          // Taimanov
    "e2e4 c7c5 c2c3 g8f6 e4e5 f6d5 d2d4 c5d4 g1f3 b8c6 c3d4 d7d6",          // Alapin
    "e2e4 c7c5 b1c3 b8c6 g2g3 g7g6 f1g2 f8g7 d2d3 d7d6 c1e3 e7e6",          // Closed Sicilian
    "e2e4 c7c5 g1f3 d7d6 f1b5 c8d7 b5d7 d8d7 c2c4 b8c6 b1c3 g8f6",          // Rossolimo-ish (3.Bb5+)
    // ---- 1.e4 : French ----
    "e2e4 e7e6 d2d4 d7d5 b1c3 f8b4 e4e5 c7c5 a2a3 b4c3 b2c3 g8e7",          // Winawer
    "e2e4 e7e6 d2d4 d7d5 b1c3 g8f6 c1g5 f8e7 e4e5 f6d7 g5e7 d8e7",          // Classical
    "e2e4 e7e6 d2d4 d7d5 b1d2 g8f6 e4e5 f6d7 f1d3 c7c5 c2c3 b8c6",          // Tarrasch
    "e2e4 e7e6 d2d4 d7d5 e4e5 c7c5 c2c3 b8c6 g1f3 d8b6 a2a3 c5c4",          // Advance
    // ---- 1.e4 : Caro-Kann ----
    "e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 c8f5 e4g3 f5g6 h2h4 h7h6",          // Classical
    "e2e4 c7c6 d2d4 d7d5 e4e5 c8f5 g1f3 e7e6 f1e2 c6c5 e1g1 b8c6",          // Advance
    "e2e4 c7c6 d2d4 d7d5 e4d5 c6d5 c2c4 g8f6 b1c3 e7e6 g1f3 f8e7",          // Panov
    // ---- 1.e4 e5 ----
    "e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5",          // Ruy Lopez, Closed
    "e2e4 e7e5 g1f3 b8c6 f1b5 g8f6 e1g1 f6e4 d2d4 e4d6 b5c6 d7c6",          // Berlin
    "e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f6e4 d2d4 b7b5",          // Open Ruy
    "e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5c6 d7c6 e1g1 f7f6 d2d4 e5d4",          // Exchange Ruy
    "e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d3 d7d6 e1g1 a7a6",          // Giuoco Pianissimo
    "e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 d2d4 e5d4 e1g1 f6e4 f1e1 d7d5",          // Two Knights / 4.d4
    "e2e4 e7e5 g1f3 b8c6 d2d4 e5d4 f3d4 g8f6 d4c6 b7c6 e4e5 d8e7",          // Scotch
    "e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f3 f6e4 d2d4 d6d5 f1d3 f8e7",          // Petroff
    "e2e4 e7e5 g1f3 d7d6 d2d4 g8f6 b1c3 b8d7 f1c4 f8e7 e1g1 e8g8",          // Philidor
    // ---- 1.e4 : other defences ----
    "e2e4 d7d5 e4d5 d8d5 b1c3 d5a5 d2d4 g8f6 g1f3 c7c6 f1c4 c8f5",          // Scandinavian
    "e2e4 d7d6 d2d4 g8f6 b1c3 g7g6 g1f3 f8g7 f1e2 e8g8 e1g1 c7c6",          // Pirc
    "e2e4 g8f6 e4e5 f6d5 d2d4 d7d6 g1f3 c8g4 f1e2 e7e6 e1g1 f8e7",          // Alekhine
    // ---- 1.d4 : Queen's Gambit family ----
    "d2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7 e2e3 e8g8 g1f3 b8d7",          // QGD Orthodox
    "d2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c4d5 e6d5 c1g5 c7c6 e2e3 f8e7",          // QGD Exchange
    "d2d4 d7d5 c2c4 d5c4 g1f3 g8f6 e2e3 e7e6 f1c4 c7c5 e1g1 a7a6",          // QGA
    "d2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3 d5c4 a2a4 c8f5 e2e3 e7e6",          // Slav
    "d2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3 e7e6 e2e3 b8d7 f1d3 d5c4",          // Semi-Slav
    "d2d4 g8f6 g1f3 e7e6 c2c4 d7d5 b1c3 f8e7 c1g5 e8g8 e2e3 h7h6",          // QGD via Nf3
    // ---- 1.d4 : Indian systems ----
    "d2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 g1f3 e8g8 f1e2 e7e5",          // KID classical
    "d2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 f2f3 e8g8 c1e3 e7e5",          // KID Samisch
    "d2d4 g8f6 c2c4 g7g6 b1c3 d7d5 c4d5 f6d5 e2e4 d5c3 b2c3 f8g7",          // Grunfeld
    "d2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3 e8g8 f1d3 d7d5 g1f3 c7c5",          // Nimzo, Rubinstein
    "d2d4 g8f6 c2c4 e7e6 b1c3 f8b4 d1c2 e8g8 a2a3 b4c3 c2c3 b7b6",          // Nimzo, Classical
    "d2d4 g8f6 c2c4 e7e6 g1f3 b7b6 g2g3 c8b7 f1g2 f8e7 e1g1 e8g8",          // Queen's Indian
    "d2d4 g8f6 c2c4 e7e6 g2g3 d7d5 f1g2 f8e7 g1f3 e8g8 e1g1 d5c4",          // Catalan
    "d2d4 g8f6 c2c4 c7c5 d4d5 e7e6 b1c3 e6d5 c4d5 d7d6 e2e4 g7g6",          // Benoni
    "d2d4 g8f6 g1f3 g7g6 c2c4 f8g7 b1c3 d7d5 c4d5 f6d5 e2e4 d5b6",          // Grunfeld via Nf3
    // ---- 1.d4 : other ----
    "d2d4 d7d5 c1f4 g8f6 e2e3 e7e6 g1f3 c7c5 c2c3 b8c6 b1d2 f8d6",          // London
    "d2d4 f7f5 g2g3 g8f6 f1g2 e7e6 g1f3 f8e7 e1g1 e8g8 c2c4 d7d6",          // Dutch
    // ---- 1.c4 ----
    "c2c4 c7c5 b1c3 b8c6 g2g3 g7g6 f1g2 f8g7 g1f3 e7e6 e1g1 g8e7",          // English symmetrical
    "c2c4 e7e5 b1c3 g8f6 g1f3 b8c6 g2g3 d7d5 c4d5 f6d5 f1g2 d5b6",          // English reversed Sicilian
    "c2c4 g8f6 b1c3 e7e6 e2e4 d7d5 e4e5 d5d4 e5f6 d4c3 b2c3 d8f6",          // Mikenas-style
    "c2c4 c7c6 g1f3 d7d5 e2e3 g8f6 b2b3 e7e6 c1b2 f8e7 f1e2 e8g8",          // Slav setup
    "c2c4 e7e6 b1c3 d7d5 d2d4 g8f6 c1g5 f8e7 e2e3 e8g8 g1f3 b8d7",          // transposes to QGD
    // ---- 1.Nf3 ----
    "g1f3 d7d5 g2g3 g8f6 f1g2 e7e6 e1g1 f8e7 d2d4 e8g8 c2c4 d5c4",          // Reti / Catalan-ish
    "g1f3 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 d2d4 e8g8 f1e2 e7e5",          // into KID
    "g1f3 d7d5 d2d4 g8f6 c2c4 e7e6 b1c3 f8e7 c1g5 h7h6 g5h4 e8g8",          // into QGD
    "g1f3 c7c5 c2c4 g8f6 b1c3 e7e6 g2g3 b7b6 f1g2 c8b7 e1g1 f8e7",          // English-Nf3
    "g1f3 f7f5 g2g3 g8f6 f1g2 g7g6 e1g1 f8g7 d2d3 e8g8 c2c4 d7d6",          // Dutch vs Reti
    "g1f3 g8f6 g2g3 g7g6 f1g2 f8g7 e1g1 e8g8 d2d4 d7d6 c2c4 b8d7"           // fianchetto systems
  ];

  // ===========================================================================
  // Strength levels
  // ===========================================================================
  var DEFAULT_PARAMS = {
    depth: 64,            // iteration cap
    nodes: 0,             // node budget (0 = unlimited)
    movetime: 0,          // hard time cap in ms (0 = unlimited)
    qdepth: 64,           // max quiescence depth in plies (0 = static eval at the horizon)
    nullMove: true, lmr: true, futility: true, lmp: true, rfp: true,
    bookDepth: 12,        // use the opening book for the first N plies of the game
    noise: 0,             // +/- centipawn evaluation noise at the leaves
    rootFull: false,      // score EVERY root move exactly (needed for the human-like pick)
    window: 0,            // human pick: consider root moves within this many cp of the best
    temp: 0,              // human pick: softmax temperature (cp)
    blunder: 0,           // probability of deliberately choosing a clearly worse move
    blunderMin: 150, blunderMax: 600,   // blunder candidates lose between these many cp
    missMate: false       // blunder roll may also skip a mate-in-1 (novice only)
  };

  // approxElo = rough strength label on the Stockfish UCI_Elo yardstick, measured with short-movetime matches against
  // Stockfish 19 (WASM) limited via UCI_LimitStrength (10 games per bracket): a coarse guide, NOT a FIDE rating.
  // novice is anchored only against the legacy depth-2 AI (it scores ~5% against it); grandmaster is an estimate.
  var LEVELS = {
    novice: {
      id: "novice", label: "Novice", approxElo: 600,
      depth: 2, nodes: 500, movetime: 200, qdepth: 0, nullMove: false, lmr: false, futility: false, lmp: false, rfp: false,
      bookDepth: 0, noise: 70, rootFull: true, window: 260, temp: 110, blunder: 0.2, blunderMin: 200, blunderMax: 700, missMate: true
    },
    intermediate: {
      id: "intermediate", label: "Intermediate", approxElo: 1000,
      depth: 3, nodes: 2500, movetime: 200, qdepth: 2, nullMove: false, lmr: false, futility: false, lmp: false, rfp: false,
      bookDepth: 4, noise: 40, rootFull: true, window: 140, temp: 60, blunder: 0.08, blunderMin: 150, blunderMax: 600, missMate: false
    },
    advanced: {
      id: "advanced", label: "Advanced", approxElo: 1550,
      depth: 5, nodes: 12000, movetime: 200, qdepth: 6,
      bookDepth: 8, noise: 22, rootFull: true, window: 70, temp: 35, blunder: 0.03, blunderMin: 150, blunderMax: 500, missMate: false
    },
    expert: {
      id: "expert", label: "Expert", approxElo: 2150,
      depth: 9, nodes: 60000, movetime: 600, qdepth: 16,
      bookDepth: 10, noise: 10, rootFull: false, window: 0, temp: 0, blunder: 0, missMate: false
    },
    master: {
      id: "master", label: "Master", approxElo: 2450,
      depth: 14, nodes: 300000, movetime: 1200, qdepth: 32,
      bookDepth: 12, noise: 0, rootFull: false, window: 0, temp: 0, blunder: 0, missMate: false
    },
    grandmaster: {
      id: "grandmaster", label: "Grandmaster", approxElo: 2500,
      depth: 64, nodes: 60000000, movetime: 2600, qdepth: 64,
      bookDepth: 12, noise: 0, rootFull: false, window: 0, temp: 0, blunder: 0, missMate: false
    }
  };
  var LEVEL_ORDER = ["novice", "intermediate", "advanced", "expert", "master", "grandmaster"];

  function resolveParams(level) {
    var P = {}, k, src = null;
    for (k in DEFAULT_PARAMS) P[k] = DEFAULT_PARAMS[k];
    if (typeof level === "string") {
      if (!LEVELS[level]) throw new Error("unknown level: " + level);
      src = LEVELS[level];
    } else if (level && typeof level === "object") {
      src = level;
    }
    if (src) for (k in src) P[k] = src[k];
    return P;
  }

  // ===========================================================================
  // Engine factory
  // ===========================================================================
  function createEngine(opts) {
    opts = opts || {};

    // ---- board state ----
    var board = new Int8Array(128);
    var side = 0, castle = 0, epSq = -1, halfmove = 0, fullmove = 1;
    var keyLo = 0, keyHi = 0, pawnKey = 0, mgScore = 0, egScore = 0, phase = 0;
    var kingSq = new Int16Array(2);
    var pl = new Int16Array(16 * 12);       // piece lists: pl[piece*12 + i] = square
    var plc = new Int8Array(16);            // piece counts
    var pidx = new Int8Array(128);          // index of the piece on a square within its list

    // ---- history / undo stacks (indexed by hply = plies played from the root position) ----
    var hply = 0;
    var hkLo = new Int32Array(HCAP), hkHi = new Int32Array(HCAP);
    var stCap = new Int8Array(HCAP), stCastle = new Uint8Array(HCAP), stEp = new Int16Array(HCAP);
    var stHalf = new Int16Array(HCAP), stMove = new Int32Array(HCAP);
    var stMg = new Int32Array(HCAP), stEg = new Int32Array(HCAP), stPhase = new Int16Array(HCAP), stPawnKey = new Int32Array(HCAP);

    var gameMoves = [];        // [from64,to64,promoLetter] of the game from the standard start
    var fromStart = true;      // position reached from the standard start (book allowed)
    var playStack = [];        // moves made via play() (tests)

    // ---- search buffers ----
    var mv = new Int32Array((MAX_PLY + 4) * MAXMOVES);
    var msc = new Int32Array((MAX_PLY + 4) * MAXMOVES);
    var pvTable = new Int32Array((MAX_PLY + 2) * (MAX_PLY + 2));
    var pvLen = new Int32Array(MAX_PLY + 2);
    var PVS = MAX_PLY + 2;
    var evalStack = new Int32Array(MAX_PLY + 8);
    var killers = new Int32Array((MAX_PLY + 2) * 2);
    var quietBuf = new Int32Array((MAX_PLY + 2) * 64);
    var hist = new Int32Array(2 * 4096);
    var counter = new Int32Array(16 * 64);
    var HELPER_PLY = MAX_PLY + 1;           // move-buffer slot for helper generation

    // ---- root ----
    var rootMoves = new Int32Array(MAXMOVES), rootScore = new Int32Array(MAXMOVES), rootN = 0;
    var finMoves = new Int32Array(MAXMOVES), finScore = new Int32Array(MAXMOVES), finN = 0;
    var rootBestMove = 0, rootHply = 0, rootInCheck = false;

    // ---- search control ----
    var nodes = 0, nextCheck = 0, nodeLimit = Infinity, deadline = 0, stopped = false, stopFlag = false, firstDone = false;
    var P = resolveParams("grandmaster");
    var useNull = true, useLmr = true, useFut = true, useLmp = true, useRfp = true, qMax = 64, curDepth = 0;
    var noiseOn = false, noiseTab = new Int16Array(1024), noiseSeed = 0;

    // ---- transposition table ----
    var ttBits = 0, ttMask = 0, tt = null, ttAge = 0;
    function allocTT(mb) {
      var entries = 1 << 12;
      var want = Math.max(0.0625, mb || 16) * 1024 * 1024 / 16;
      while (entries * 2 <= want) entries *= 2;
      ttMask = entries - 1;
      tt = new Int32Array(entries * 4);
    }
    allocTT(opts.hashMB == null ? 16 : opts.hashMB);

    // ---- pawn hash ----
    var PH_SIZE = 1 << 14;
    var phKey = new Int32Array(PH_SIZE), phOk = new Uint8Array(PH_SIZE);
    var phMg = new Int16Array(PH_SIZE), phEg = new Int16Array(PH_SIZE);
    var phPass = new Uint8Array(PH_SIZE * 16), phPassN = new Uint8Array(PH_SIZE * 2), phFiles = new Uint8Array(PH_SIZE * 2);
    var fcnt = new Int8Array(20), flo = new Int8Array(20), fhi = new Int8Array(20);

    // ---- eval scratch ----
    var evalStamp = 0;
    var zoneSt = new Int32Array(256), pattSt = new Int32Array(256);

    // ---- PRNG for book / noise / human-like choice ----
    function mix32(x) {         // scramble small / sequential seeds before they reach the xorshift state
      x = Math.imul(x ^ (x >>> 16), 0x85EBCA6B); x = Math.imul(x ^ (x >>> 13), 0xC2B2AE35);
      return (x ^ (x >>> 16)) | 0;
    }
    var rngState = mix32(mix32((opts.seed != null ? opts.seed : (Math.random() * 0x7FFFFFFF)) | 0) ^ 0x2545F491) | 0;
    if (rngState === 0) rngState = 0x1234567;
    function rand() {   // xorshift32 -> [0,1)
      rngState ^= rngState << 13; rngState ^= rngState >>> 17; rngState ^= rngState << 5;
      return (rngState >>> 0) / 4294967296;
    }
    rand(); rand(); rand();

    // =======================================================================
    // piece lists
    // =======================================================================
    function listAdd(piece, sq) { var n = plc[piece]; pl[piece * 12 + n] = sq; pidx[sq] = n; plc[piece] = n + 1; }
    function listDel(piece, sq) {
      var n = plc[piece] - 1, i = pidx[sq], last = pl[piece * 12 + n];
      pl[piece * 12 + i] = last; pidx[last] = i; plc[piece] = n;
    }

    // =======================================================================
    // attack detection
    // =======================================================================
    function attacked(sq, c) {         // is `sq` attacked by color c ?
      var b = board, cb = c << 3, t, p, d, i;
      if (c === 0) {
        t = sq - 15; if (!(t & 0x88) && b[t] === WP) return true;
        t = sq - 17; if (!(t & 0x88) && b[t] === WP) return true;
      } else {
        t = sq + 15; if (!(t & 0x88) && b[t] === BP) return true;
        t = sq + 17; if (!(t & 0x88) && b[t] === BP) return true;
      }
      var kn = cb | 2;
      for (i = 0; i < 8; i++) { t = sq + KN[i]; if (!(t & 0x88) && b[t] === kn) return true; }
      var kg = cb | 6;
      for (i = 0; i < 8; i++) { t = sq + KG[i]; if (!(t & 0x88) && b[t] === kg) return true; }
      var bi = cb | 3, ro = cb | 4, qu = cb | 5;
      for (i = 0; i < 4; i++) {
        d = DIAG[i]; t = sq + d;
        while (!(t & 0x88)) { p = b[t]; if (p !== 0) { if (p === bi || p === qu) return true; break; } t += d; }
        d = ORTH[i]; t = sq + d;
        while (!(t & 0x88)) { p = b[t]; if (p !== 0) { if (p === ro || p === qu) return true; break; } t += d; }
      }
      return false;
    }

    // after a (non-king, non-en-passant) move was made from `from`: is the own king now attacked along the line through `from`?
    function exposedAfter(ksq, from, them) {
      var d = DIRT[from - ksq + 119];
      if (d === 0) return false;
      var b = board, t = ksq + d, p;
      while (!(t & 0x88)) {
        p = b[t];
        if (p !== 0) {
          if ((p >> 3) !== them) return false;
          p &= 7;
          return p === 5 || p === ((d === 1 || d === -1 || d === 16 || d === -16) ? 4 : 3);
        }
        t += d;
      }
      return false;
    }

    // called AFTER makeMove(m) played by colour `us`: is the opponent now in check?
    function givesCheckAfter(m, us) {
      var b = board, to = (m >> 7) & 127, ek = kingSq[us ^ 1];
      if ((m & (F_EP | F_CASTLE)) || ((m >> 14) & 7)) return attacked(ek, us);
      var p = b[to] & 7, d, t;
      if (p === 1) {
        if (us === 0 ? (to + 15 === ek || to + 17 === ek) : (to - 15 === ek || to - 17 === ek)) return true;
      } else if (p === 2) {
        if (NATT[to - ek + 119] === 1) return true;
      } else if (p !== 6) {
        d = DIRT[to - ek + 119];
        if (d !== 0 && (p === 5 || p === ((d === 1 || d === -1 || d === 16 || d === -16) ? 4 : 3))) {
          t = ek + d;
          while (t !== to && b[t] === 0) t += d;
          if (t === to) return true;
        }
      }
      return exposedAfter(ek, m & 127, us);
    }

    // BEFORE making an ordinary move (no castling / en passant / promotion): would it give check? Exact.
    function moveGivesCheck(m, us) {
      var b = board, from = m & 127, to = (m >> 7) & 127, ek = kingSq[us ^ 1], p = b[from] & 7, d, t, q;
      if (p === 1) {
        if (us === 0 ? (to + 15 === ek || to + 17 === ek) : (to - 15 === ek || to - 17 === ek)) return true;
      } else if (p === 2) {
        if (NATT[to - ek + 119] === 1) return true;
      } else if (p !== 6) {
        d = DIRT[to - ek + 119];
        if (d !== 0 && (p === 5 || p === ((d === 1 || d === -1 || d === 16 || d === -16) ? 4 : 3))) {
          t = ek + d;
          while (t !== to && (b[t] === 0 || t === from)) t += d;
          if (t === to) return true;
        }
      }
      // discovered check: one of our sliders stands behind `from` on the line through the enemy king
      d = DIRT[from - ek + 119];
      if (d !== 0) {
        t = ek + d;
        while (t !== from) { if (b[t] !== 0 || t === to) return false; t += d; }
        t += d;
        while (!(t & 0x88)) {
          if (t === to) return false;
          q = b[t];
          if (q !== 0) {
            if ((q >> 3) !== us) return false;
            q &= 7;
            return q === 5 || q === ((d === 1 || d === -1 || d === 16 || d === -16) ? 4 : 3);
          }
          t += d;
        }
      }
      return false;
    }

    // marks (with a fresh stamp) every own piece that is pinned to the own king; returns the stamp
    var pinSt = new Int32Array((MAX_PLY + 4) * 128), pinStamp = 0;
    function computePins(ksq, us, ply) {
      var stamp = ++pinStamp, pb = ply << 7, b = board, them = us ^ 1, k, d, t, p, first, pt;
      for (k = 0; k < 8; k++) {
        d = k < 4 ? DIAG[k] : ORTH[k - 4]; t = ksq + d; first = -1;
        while (!(t & 0x88)) {
          p = b[t];
          if (p !== 0) {
            if (first < 0) { if ((p >> 3) === us) first = t; else break; }
            else {
              if ((p >> 3) === them) { pt = p & 7; if (pt === 5 || pt === (k < 4 ? 3 : 4)) pinSt[pb + first] = stamp; }
              break;
            }
          }
          t += d;
        }
      }
      return stamp;
    }

    // did the opponent's last (quiet) move leave the moved piece attackable with profit? (then static-eval pruning is unsafe)
    function lastMoveHangs(us) {
      var pm = hply > 0 ? stMove[hply - 1] : 0;
      if (pm === 0 || (pm & (F_CAP | F_EP | F_CASTLE)) !== 0 || ((pm >> 14) & 7) !== 0) return false;
      var to = (pm >> 7) & 127;
      if ((board[to] & 7) < 4) return false;            // only rooks / queens: that is where sacrifices for mate come from
      var a = leastAttacker(to, us);
      if (a < 0) return false;
      return see(a | (to << 7) | F_CAP) > 300;
    }

    function epCapturable(ep, c) {     // could color c capture en passant onto `ep` (pseudo-legally)?
      var t;
      if (c === 0) {
        t = ep - 15; if (!(t & 0x88) && board[t] === WP) return true;
        t = ep - 17; if (!(t & 0x88) && board[t] === WP) return true;
      } else {
        t = ep + 15; if (!(t & 0x88) && board[t] === BP) return true;
        t = ep + 17; if (!(t & 0x88) && board[t] === BP) return true;
      }
      return false;
    }

    // =======================================================================
    // move generation (pseudo-legal; legality is verified after make)
    // =======================================================================
    function genMoves(base, caps) {
      var n = base, us = side, them = us ^ 1, cb = us << 3;
      var dir = us === 0 ? 16 : -16, startR = us === 0 ? 1 : 6, lastR = us === 0 ? 6 : 1;
      var i, k, s, t, tp, r, cnt, off, d, piece, fl;

      // ---- pawns ----
      piece = cb | 1; cnt = plc[piece]; off = piece * 12;
      for (i = 0; i < cnt; i++) {
        s = pl[off + i]; r = s >> 4;
        for (k = -1; k <= 1; k += 2) {
          t = s + dir + k;
          if (t & 0x88) continue;
          tp = board[t];
          if (tp !== 0 && (tp >> 3) === them) {
            fl = s | (t << 7) | F_CAP;
            if (r === lastR) {
              mv[n++] = fl | (5 << 14);
              if (!caps) { mv[n++] = fl | (4 << 14); mv[n++] = fl | (3 << 14); mv[n++] = fl | (2 << 14); }
            } else mv[n++] = fl;
          } else if (t === epSq) {
            mv[n++] = s | (t << 7) | F_EP | F_CAP;
          }
        }
        t = s + dir;
        if (board[t] === 0) {
          fl = s | (t << 7);
          if (r === lastR) {
            mv[n++] = fl | (5 << 14);
            if (!caps) { mv[n++] = fl | (4 << 14); mv[n++] = fl | (3 << 14); mv[n++] = fl | (2 << 14); }
          } else if (!caps) {
            mv[n++] = fl;
            if (r === startR && board[t + dir] === 0) mv[n++] = s | ((t + dir) << 7) | F_DPUSH;
          }
        }
      }
      // ---- knights ----
      piece = cb | 2; cnt = plc[piece]; off = piece * 12;
      for (i = 0; i < cnt; i++) {
        s = pl[off + i];
        for (k = 0; k < 8; k++) {
          t = s + KN[k]; if (t & 0x88) continue;
          tp = board[t];
          if (tp === 0) { if (!caps) mv[n++] = s | (t << 7); }
          else if ((tp >> 3) === them) mv[n++] = s | (t << 7) | F_CAP;
        }
      }
      // ---- bishops / rooks / queens ----
      for (piece = cb | 3; piece <= (cb | 5); piece++) {
        cnt = plc[piece]; off = piece * 12;
        var k0 = (piece & 7) === 4 ? 4 : 0, k1 = (piece & 7) === 3 ? 4 : 8;   // direction range in the combined table
        for (i = 0; i < cnt; i++) {
          s = pl[off + i];
          for (k = k0; k < k1; k++) {
            d = k < 4 ? DIAG[k] : ORTH[k - 4];
            t = s + d;
            while (!(t & 0x88)) {
              tp = board[t];
              if (tp === 0) { if (!caps) mv[n++] = s | (t << 7); }
              else { if ((tp >> 3) === them) mv[n++] = s | (t << 7) | F_CAP; break; }
              t += d;
            }
          }
        }
      }
      // ---- king ----
      s = kingSq[us];
      for (k = 0; k < 8; k++) {
        t = s + KG[k]; if (t & 0x88) continue;
        tp = board[t];
        if (tp === 0) { if (!caps) mv[n++] = s | (t << 7); }
        else if ((tp >> 3) === them) mv[n++] = s | (t << 7) | F_CAP;
      }
      if (!caps) {
        if (us === 0) {
          if ((castle & 1) && board[5] === 0 && board[6] === 0 && !attacked(4, 1) && !attacked(5, 1) && !attacked(6, 1))
            mv[n++] = 4 | (6 << 7) | F_CASTLE;
          if ((castle & 2) && board[1] === 0 && board[2] === 0 && board[3] === 0 && !attacked(4, 1) && !attacked(3, 1) && !attacked(2, 1))
            mv[n++] = 4 | (2 << 7) | F_CASTLE;
        } else {
          if ((castle & 4) && board[117] === 0 && board[118] === 0 && !attacked(116, 0) && !attacked(117, 0) && !attacked(118, 0))
            mv[n++] = 116 | (118 << 7) | F_CASTLE;
          if ((castle & 8) && board[113] === 0 && board[114] === 0 && board[115] === 0 && !attacked(116, 0) && !attacked(115, 0) && !attacked(114, 0))
            mv[n++] = 116 | (114 << 7) | F_CASTLE;
        }
      }
      return n;
    }

    // =======================================================================
    // make / unmake
    // =======================================================================
    function makeMove(m) {
      var from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7;
      var us = side, piece = board[from], pt = piece & 7, cap = board[to];
      var h = hply, kl = keyLo, kh = keyHi, mg = mgScore, eg = egScore, ph = phase, pk = pawnKey, i, np, csq;
      stMove[h] = m; stCastle[h] = castle; stEp[h] = epSq; stHalf[h] = halfmove;
      stMg[h] = mg; stEg[h] = eg; stPhase[h] = ph; stPawnKey[h] = pk;

      if (epSq >= 0 && epCapturable(epSq, us)) { kl ^= ZEL[epSq & 7]; kh ^= ZEH[epSq & 7]; }

      if (m & F_EP) {
        csq = to + (us === 0 ? -16 : 16);
        cap = board[csq]; stCap[h] = cap;
        board[csq] = 0; listDel(cap, csq);
        i = (cap << 7) | csq; kl ^= ZL[i]; kh ^= ZH[i]; mg -= PMG[i]; eg -= PEG[i]; pk ^= ZL[i];
      } else if (cap !== 0) {
        stCap[h] = cap; listDel(cap, to);
        i = (cap << 7) | to; kl ^= ZL[i]; kh ^= ZH[i]; mg -= PMG[i]; eg -= PEG[i]; ph -= PHASE[cap & 7];
        if ((cap & 7) === 1) pk ^= ZL[i];
      } else stCap[h] = 0;

      board[from] = 0;
      i = (piece << 7) | from; kl ^= ZL[i]; kh ^= ZH[i]; mg -= PMG[i]; eg -= PEG[i];
      if (promo) {
        np = promo | (us << 3);
        listDel(piece, from); pk ^= ZL[i];
        board[to] = np; listAdd(np, to);
        i = (np << 7) | to; kl ^= ZL[i]; kh ^= ZH[i]; mg += PMG[i]; eg += PEG[i]; ph += PHASE[promo];
      } else {
        board[to] = piece; pl[piece * 12 + pidx[from]] = to; pidx[to] = pidx[from];
        i = (piece << 7) | to; kl ^= ZL[i]; kh ^= ZH[i]; mg += PMG[i]; eg += PEG[i];
        if (pt === 1) pk ^= ZL[(piece << 7) | from] ^ ZL[i];
        else if (pt === 6) kingSq[us] = to;
      }
      if (m & F_CASTLE) {
        var rf, rt;
        if (to > from) { rf = to + 1; rt = to - 1; } else { rf = to - 2; rt = to + 1; }
        var rook = board[rf];
        board[rf] = 0; board[rt] = rook; pl[rook * 12 + pidx[rf]] = rt; pidx[rt] = pidx[rf];
        var a = (rook << 7) | rf, b = (rook << 7) | rt;
        kl ^= ZL[a] ^ ZL[b]; kh ^= ZH[a] ^ ZH[b]; mg += PMG[b] - PMG[a]; eg += PEG[b] - PEG[a];
      }
      var nc = castle & CMASK[from] & CMASK[to];
      if (nc !== castle) { kl ^= ZCL[castle] ^ ZCL[nc]; kh ^= ZCH[castle] ^ ZCH[nc]; castle = nc; }
      if (m & F_DPUSH) {
        epSq = (from + to) >> 1;
        if (epCapturable(epSq, us ^ 1)) { kl ^= ZEL[epSq & 7]; kh ^= ZEH[epSq & 7]; }
      } else epSq = -1;
      halfmove = (pt === 1 || cap !== 0) ? 0 : halfmove + 1;
      if (us === 1) fullmove++;
      side = us ^ 1; kl ^= ZSL; kh ^= ZSH;
      hply = h + 1; hkLo[hply] = kl; hkHi[hply] = kh;
      keyLo = kl; keyHi = kh; mgScore = mg; egScore = eg; phase = ph; pawnKey = pk;
    }

    function unmakeMove(m) {
      var h = --hply;
      var from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7;
      var us = side ^ 1, cap = stCap[h], piece, csq;
      side = us;
      if (promo) {
        listDel(board[to], to); board[to] = 0;
        piece = 1 | (us << 3); board[from] = piece; listAdd(piece, from);
      } else {
        piece = board[to]; board[from] = piece; board[to] = 0;
        pl[piece * 12 + pidx[to]] = from; pidx[from] = pidx[to];
        if ((piece & 7) === 6) kingSq[us] = from;
      }
      if (m & F_EP) { csq = to + (us === 0 ? -16 : 16); board[csq] = cap; listAdd(cap, csq); }
      else if (cap !== 0) { board[to] = cap; listAdd(cap, to); }
      if (m & F_CASTLE) {
        var rf, rt;
        if (to > from) { rf = to + 1; rt = to - 1; } else { rf = to - 2; rt = to + 1; }
        var rook = board[rt];
        board[rt] = 0; board[rf] = rook; pl[rook * 12 + pidx[rt]] = rf; pidx[rf] = pidx[rt];
      }
      castle = stCastle[h]; epSq = stEp[h]; halfmove = stHalf[h];
      mgScore = stMg[h]; egScore = stEg[h]; phase = stPhase[h]; pawnKey = stPawnKey[h];
      keyLo = hkLo[h]; keyHi = hkHi[h];
      if (us === 1) fullmove--;
    }

    function makeNull() {
      var h = hply, kl = keyLo, kh = keyHi;
      stMove[h] = 0; stCap[h] = 0; stCastle[h] = castle; stEp[h] = epSq; stHalf[h] = halfmove;
      if (epSq >= 0 && epCapturable(epSq, side)) { kl ^= ZEL[epSq & 7]; kh ^= ZEH[epSq & 7]; }
      epSq = -1; halfmove++;
      side ^= 1; kl ^= ZSL; kh ^= ZSH;
      hply = h + 1; hkLo[hply] = kl; hkHi[hply] = kh; keyLo = kl; keyHi = kh;
    }
    function unmakeNull() {
      var h = --hply;
      side ^= 1; castle = stCastle[h]; epSq = stEp[h]; halfmove = stHalf[h];
      keyLo = hkLo[h]; keyHi = hkHi[h];
    }

    // =======================================================================
    // position setup
    // =======================================================================
    function rebuild() {
      var sq, p, i;
      plc.fill(0); keyLo = 0; keyHi = 0; pawnKey = 0; mgScore = 0; egScore = 0; phase = 0;
      for (sq = 0; sq < 128; sq++) {
        if (sq & 0x88) continue;
        p = board[sq]; if (p === 0) continue;
        listAdd(p, sq);
        i = (p << 7) | sq;
        keyLo ^= ZL[i]; keyHi ^= ZH[i]; mgScore += PMG[i]; egScore += PEG[i]; phase += PHASE[p & 7];
        if ((p & 7) === 1) pawnKey ^= ZL[i];
        if ((p & 7) === 6) kingSq[p >> 3] = sq;
      }
      keyLo ^= ZCL[castle]; keyHi ^= ZCH[castle];
      if (side === 1) { keyLo ^= ZSL; keyHi ^= ZSH; }
      if (epSq >= 0 && epCapturable(epSq, side)) { keyLo ^= ZEL[epSq & 7]; keyHi ^= ZEH[epSq & 7]; }
      hply = 0; hkLo[0] = keyLo; hkHi[0] = keyHi;
    }

    function setFenInternal(fen) {
      var parts = String(fen).trim().split(/\s+/);
      if (parts.length < 2) throw new Error("bad FEN: " + fen);
      board.fill(0);
      var rows = parts[0].split("/");
      if (rows.length !== 8) throw new Error("bad FEN board: " + fen);
      var r, f, ch, code, k, wk = 0, bk = 0;
      var map = { p: 1, n: 2, b: 3, r: 4, q: 5, k: 6 };
      for (r = 0; r < 8; r++) {
        f = 0;
        var row = rows[r];
        for (k = 0; k < row.length; k++) {
          ch = row.charAt(k);
          if (ch >= "1" && ch <= "8") { f += +ch; continue; }
          code = map[ch.toLowerCase()];
          if (!code || f > 7) throw new Error("bad FEN piece: " + fen);
          if (ch === ch.toLowerCase()) code |= 8;
          board[(7 - r) * 16 + f] = code;
          if (code === WK) wk++; if (code === BK) bk++;
          f++;
        }
        if (f !== 8) throw new Error("bad FEN row: " + fen);
      }
      if (wk !== 1 || bk !== 1) throw new Error("FEN needs exactly one king per side");
      side = parts[1] === "b" ? 1 : 0;
      castle = 0;
      var cs = parts[2] || "-";
      if (cs.indexOf("K") >= 0 && board[4] === WK && board[7] === WR) castle |= 1;
      if (cs.indexOf("Q") >= 0 && board[4] === WK && board[0] === WR) castle |= 2;
      if (cs.indexOf("k") >= 0 && board[116] === BK && board[119] === BR) castle |= 4;
      if (cs.indexOf("q") >= 0 && board[116] === BK && board[112] === BR) castle |= 8;
      epSq = -1;
      if (parts[3] && parts[3] !== "-") {
        var ef = parts[3].charCodeAt(0) - 97, er = parts[3].charCodeAt(1) - 49;
        if (ef >= 0 && ef < 8 && er >= 0 && er < 8) {
          var e88 = er * 16 + ef;
          // keep only if the double-pushed pawn really stands there
          var pawnSq = e88 + (side === 0 ? -16 : 16);
          if (board[pawnSq] === (side === 0 ? BP : WP) && board[e88] === 0) epSq = e88;
        }
      }
      halfmove = parts[4] ? (parseInt(parts[4], 10) || 0) : 0;
      fullmove = parts[5] ? (parseInt(parts[5], 10) || 1) : 1;
      rebuild();
    }

    var START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

    function fenOut() {
      var s = "", r, f, p, e, ch = ".PNBRQK..pnbrqk";
      for (r = 7; r >= 0; r--) {
        e = 0;
        for (f = 0; f < 8; f++) {
          p = board[r * 16 + f];
          if (p === 0) e++;
          else { if (e) { s += e; e = 0; } s += ch.charAt(p); }
        }
        if (e) s += e;
        if (r > 0) s += "/";
      }
      s += side === 0 ? " w " : " b ";
      var c = (castle & 1 ? "K" : "") + (castle & 2 ? "Q" : "") + (castle & 4 ? "k" : "") + (castle & 8 ? "q" : "");
      s += (c || "-") + " ";
      s += epSq >= 0 ? String.fromCharCode(97 + (epSq & 7)) + ((epSq >> 4) + 1) : "-";
      return s + " " + halfmove + " " + fullmove;
    }

    // =======================================================================
    // move helpers
    // =======================================================================
    function moveObj(m) {
      return { from: s64(m & 127), to: s64((m >> 7) & 127), promotion: PROMO_LETTER[(m >> 14) & 7] };
    }
    function isLegalMove(m) {   // pseudo-legal move already generated: make it, test own king, unmake
      var us = side;
      makeMove(m);
      var ok = !attacked(kingSq[us], us ^ 1);
      unmakeMove(m);
      return ok;
    }
    function genLegal(base) {   // fills mv[base..] with LEGAL moves, returns count end index
      var n = genMoves(base, false), w = base, i, m, us = side;
      for (i = base; i < n; i++) {
        m = mv[i];
        makeMove(m);
        if (!attacked(kingSq[us], us ^ 1)) mv[w++] = m;
        unmakeMove(m);
      }
      return w;
    }
    function findMove(from64, to64, promoLetter) {   // legal move matching API args, or 0
      var base = HELPER_PLY * MAXMOVES, n = genLegal(base), i, m, f = s88(from64), t = s88(to64);
      var pt = promoType(promoLetter);
      for (i = base; i < n; i++) {
        m = mv[i];
        if ((m & 127) !== f || ((m >> 7) & 127) !== t) continue;
        var mp = (m >> 14) & 7;
        if (mp === 0) return m;
        if (pt === 0 ? mp === 5 : mp === pt) return m;
      }
      return 0;
    }
    function hasLegalMove() {
      var base = HELPER_PLY * MAXMOVES, n = genMoves(base, false), i, us = side, m, ok = false;
      for (i = base; i < n; i++) {
        m = mv[i];
        makeMove(m);
        if (!attacked(kingSq[us], us ^ 1)) ok = true;
        unmakeMove(m);
        if (ok) return true;
      }
      return false;
    }

    // =======================================================================
    // draw detection
    // =======================================================================
    function isRepetition() {
      var lim = hply - halfmove, i = hply - 4, cnt = 0;
      if (lim < 0) lim = 0;
      for (; i >= lim; i -= 2) {
        if (hkLo[i] === keyLo && hkHi[i] === keyHi) {
          if (i >= rootHply) return true;       // repeated inside the search tree
          if (++cnt >= 2) return true;          // third occurrence including game history
        }
      }
      return false;
    }
    function repetitionCount() {   // occurrences of the current position in the game so far (>=1)
      var lim = hply - halfmove, i = hply - 2, cnt = 1;
      if (lim < 0) lim = 0;
      for (; i >= lim; i -= 2) if (hkLo[i] === keyLo && hkHi[i] === keyHi) cnt++;
      return cnt;
    }
    function insufficient() {
      if (plc[WP] | plc[BP] | plc[WR] | plc[BR] | plc[WQ] | plc[BQ]) return false;
      var wn = plc[WN], wb = plc[WB], bn = plc[BN], bb = plc[BB];
      if (wn + wb + bn + bb <= 1) return true;
      if (wn === 0 && bn === 0 && wb === 1 && bb === 1) {   // KB vs KB, bishops on the same colour
        var a = pl[WB * 12], b = pl[BB * 12];
        return (((a >> 4) + (a & 7)) & 1) === (((b >> 4) + (b & 7)) & 1);
      }
      return false;
    }

    // =======================================================================
    // SEE
    // =======================================================================
    var seeGain = new Int32Array(40), seeSq = new Int32Array(40), seePc = new Int32Array(40);
    function leastAttacker(to, c) {
      var cb = c << 3, t, p, d, i;
      if (c === 0) {
        t = to - 15; if (!(t & 0x88) && board[t] === WP) return t;
        t = to - 17; if (!(t & 0x88) && board[t] === WP) return t;
      } else {
        t = to + 15; if (!(t & 0x88) && board[t] === BP) return t;
        t = to + 17; if (!(t & 0x88) && board[t] === BP) return t;
      }
      var kn = cb | 2;
      for (i = 0; i < 8; i++) { t = to + KN[i]; if (!(t & 0x88) && board[t] === kn) return t; }
      var bi = cb | 3, ro = cb | 4, qu = cb | 5, sb = -1, sr = -1, sq = -1;
      for (i = 0; i < 4; i++) {
        d = DIAG[i]; t = to + d;
        while (!(t & 0x88)) { p = board[t]; if (p !== 0) { if (p === bi) { if (sb < 0) sb = t; } else if (p === qu) { if (sq < 0) sq = t; } break; } t += d; }
        d = ORTH[i]; t = to + d;
        while (!(t & 0x88)) { p = board[t]; if (p !== 0) { if (p === ro) { if (sr < 0) sr = t; } else if (p === qu) { if (sq < 0) sq = t; } break; } t += d; }
      }
      if (sb >= 0) return sb;
      if (sr >= 0) return sr;
      if (sq >= 0) return sq;
      var kg = cb | 6;
      for (i = 0; i < 8; i++) { t = to + KG[i]; if (!(t & 0x88) && board[t] === kg) return t; }
      return -1;
    }
    function see(m) {     // static exchange evaluation of a capture (centipawns, mover's POV)
      var from = m & 127, to = (m >> 7) & 127, piece = board[from], us = piece >> 3;
      var victim = (m & F_EP) ? 1 : (board[to] & 7);
      var d = 0, nrem = 0, c = us ^ 1, a, i;
      seeGain[0] = SEEV[victim];
      var occ = SEEV[piece & 7];
      seeSq[nrem] = from; seePc[nrem] = piece; nrem++; board[from] = 0;
      do {
        d++;
        seeGain[d] = occ - seeGain[d - 1];
        a = leastAttacker(to, c);
        if (a < 0) break;
        occ = SEEV[board[a] & 7];
        seeSq[nrem] = a; seePc[nrem] = board[a]; nrem++; board[a] = 0;
        c ^= 1;
      } while (d < 30);
      while (--d > 0) { var x = 0 - seeGain[d - 1], y = seeGain[d]; seeGain[d - 1] = 0 - (x > y ? x : y); }
      for (i = 0; i < nrem; i++) board[seeSq[i]] = seePc[i];
      return seeGain[0];
    }

    // =======================================================================
    // evaluation
    // =======================================================================
    function computePawns(idx) {
      var c, i, s, f, r, rel, sgn, pawn, n, mg = 0, eg = 0, g, t, isolated, passed;
      for (i = 0; i < 20; i++) { fcnt[i] = 0; flo[i] = 8; fhi[i] = -1; }
      for (c = 0; c < 2; c++) {
        pawn = (c << 3) | 1; n = plc[pawn];
        for (i = 0; i < n; i++) {
          s = pl[pawn * 12 + i]; f = (s & 7) + 1; r = s >> 4;
          fcnt[c * 10 + f]++;
          if (r < flo[c * 10 + f]) flo[c * 10 + f] = r;
          if (r > fhi[c * 10 + f]) fhi[c * 10 + f] = r;
        }
      }
      phPassN[idx * 2] = 0; phPassN[idx * 2 + 1] = 0;
      var fm0 = 0, fm1 = 0;
      for (f = 1; f <= 8; f++) { if (fcnt[f]) fm0 |= 1 << (f - 1); if (fcnt[10 + f]) fm1 |= 1 << (f - 1); }
      phFiles[idx * 2] = fm0; phFiles[idx * 2 + 1] = fm1;
      for (c = 0; c < 2; c++) {
        sgn = c === 0 ? 1 : -1; pawn = (c << 3) | 1; n = plc[pawn];
        var cm = 0, ce = 0;
        for (i = 0; i < n; i++) {
          s = pl[pawn * 12 + i]; f = (s & 7) + 1; r = s >> 4; rel = c === 0 ? r : 7 - r;
          // doubled: a friendly pawn stands further up the same file
          if (c === 0 ? r < fhi[f] : r > flo[10 + f]) { cm -= 8; ce -= 18; }
          // isolated
          isolated = fcnt[c * 10 + f - 1] === 0 && fcnt[c * 10 + f + 1] === 0;
          if (isolated) { cm -= 10; ce -= 14; }
          // passed
          passed = true;
          for (g = f - 1; g <= f + 1; g++) {
            if (c === 0 ? fhi[10 + g] > r : flo[g] < r) { passed = false; break; }
          }
          // support / phalanx
          var supported = false, phalanx = false;
          if (c === 0) {
            t = s - 15; if (!(t & 0x88) && board[t] === WP) supported = true;
            t = s - 17; if (!(t & 0x88) && board[t] === WP) supported = true;
          } else {
            t = s + 15; if (!(t & 0x88) && board[t] === BP) supported = true;
            t = s + 17; if (!(t & 0x88) && board[t] === BP) supported = true;
          }
          t = s + 1; if (!(t & 0x88) && board[t] === pawn) phalanx = true;
          t = s - 1; if (!(t & 0x88) && board[t] === pawn) phalanx = true;
          if (supported || phalanx) { cm += CONN_MG[rel]; ce += CONN_EG[rel]; if (supported && phalanx) { cm += 2; ce += 3; } }
          // backward: not isolated, no friendly pawn level/behind on adjacent files, stop square covered by an enemy pawn
          if (!isolated && !passed && !supported && !phalanx) {
            var behind = c === 0 ? (flo[f - 1] > r && flo[f + 1] > r) : (fhi[10 + f - 1] < r && fhi[10 + f + 1] < r);
            if (behind) {
              var stop = s + (c === 0 ? 16 : -16), a1, a2, bad = false;
              if (c === 0) { a1 = stop + 15; a2 = stop + 17; if ((!(a1 & 0x88) && board[a1] === BP) || (!(a2 & 0x88) && board[a2] === BP)) bad = true; }
              else { a1 = stop - 15; a2 = stop - 17; if ((!(a1 & 0x88) && board[a1] === WP) || (!(a2 & 0x88) && board[a2] === WP)) bad = true; }
              if (bad) { cm -= 8; ce -= 8; }
            }
          }
          if (passed) {
            cm += PASS_MG[rel]; ce += PASS_EG[rel];
            if (supported) { cm += 4; ce += 8; }
            var pn = phPassN[idx * 2 + c];
            phPass[idx * 16 + c * 8 + pn] = s; phPassN[idx * 2 + c] = pn + 1;
          }
        }
        if (c === 0) { mg += cm; eg += ce; } else { mg -= cm; eg -= ce; }
      }
      phMg[idx] = mg; phEg[idx] = eg; phKey[idx] = pawnKey; phOk[idx] = 1;
    }

    function kingShield(c) {      // negative = weak pawn cover (middlegame only)
      var ks = kingSq[c], kr = ks >> 4, rel = c === 0 ? kr : 7 - kr;
      if (rel > 1) return -18;                      // king wandered off the back ranks
      var kf = ks & 7, pen = 0, g, own = c === 0 ? WP : BP, d = c === 0 ? 16 : -16, s1;
      var idx = pawnKey & (PH_SIZE - 1);
      var enMask = phFiles[idx * 2 + (c ^ 1)], ownMask = phFiles[idx * 2 + c];
      for (g = kf - 1; g <= kf + 1; g++) {
        if (g < 0 || g > 7) continue;
        s1 = (kr << 4) + g + d;
        if (board[s1] === own) continue;
        if (board[s1 + d] === own) { pen -= 8; continue; }
        pen -= 20;
        if (!(ownMask & (1 << g)) && !(enMask & (1 << g))) pen -= 8;   // fully open file next to the king
      }
      return pen;
    }

    function evalCore(alpha, beta) {
      var bd = board, mg = mgScore, eg = egScore, c, i, k, s, t, p, d, cnt, hit, n, rel, piece;
      if (plc[WB] >= 2) { mg += 30; eg += 45; }
      if (plc[BB] >= 2) { mg -= 30; eg -= 45; }

      var idx = pawnKey & (PH_SIZE - 1);
      if (!phOk[idx] || phKey[idx] !== pawnKey) computePawns(idx);
      mg += phMg[idx]; eg += phEg[idx];

      var ph = phase > 24 ? 24 : phase;
      if (alpha > -INF) {       // lazy evaluation: the cheap part already decides the node
        var qs = ((mg * ph + eg * (24 - ph)) / 24) | 0, q = side === 0 ? qs : 0 - qs;
        if (q + 300 <= alpha || q - 300 >= beta) { evalExact = false; return q; }
      }

      var pm0 = idx * 2;
      for (c = 0; c < 2; c++) {
        var ec = c ^ 1, cb = c << 3;
        var zo = ec * 240 + 119 - kingSq[ec];          // ZN[zo + t] = 1 when t lies in the enemy king zone
        var attackers = 0, units = 0, mm = 0, me = 0, om = 0, oe = 0, pgm = 0, pge = 0;
        var ownMask = phFiles[pm0 + c], enMask = phFiles[pm0 + ec];
        var pa1 = c === 0 ? 15 : -15, pa2 = c === 0 ? 17 : -17;       // enemy pawn attack offsets towards our piece
        var ep = c === 0 ? BP : WP;

        // knights
        piece = cb | 2; n = plc[piece];
        for (i = 0; i < n; i++) {
          s = pl[piece * 12 + i]; cnt = 0; hit = 0;
          for (k = 0; k < 8; k++) {
            t = s + KN[k]; if (t & 0x88) continue;
            p = bd[t]; if (p !== 0 && (p >> 3) === c) continue;
            cnt++; hit |= ZN[zo + t];
          }
          mm += (cnt - 4) * 4; me += (cnt - 4) * 3;
          if (hit) { attackers++; units += 20; }
          rel = c === 0 ? (s >> 4) : 7 - (s >> 4);
          t = s + pa1; var tp = (!(t & 0x88) && bd[t] === ep) ? 1 : 0;
          t = s + pa2; if (!(t & 0x88) && bd[t] === ep) tp = 1;
          if (tp) { om -= 14; oe -= 8; }
          else if (rel >= 3 && rel <= 5 && (c === 0 ? (bd[s - 15] === WP || bd[s - 17] === WP) : (bd[s + 15] === BP || bd[s + 17] === BP))) { om += 16; oe += 8; }
        }
        // bishops
        piece = cb | 3; n = plc[piece];
        for (i = 0; i < n; i++) {
          s = pl[piece * 12 + i]; cnt = 0; hit = 0;
          for (k = 0; k < 4; k++) {
            d = DIAG[k]; t = s + d;
            while (!(t & 0x88)) {
              p = bd[t];
              if (p === 0) { cnt++; hit |= ZN[zo + t]; }
              else { if ((p >> 3) !== c) { cnt++; hit |= ZN[zo + t]; } break; }
              t += d;
            }
          }
          mm += (cnt - 5) * 3; me += (cnt - 5) * 4;
          if (hit) { attackers++; units += 20; }
          t = s + pa1; if (!(t & 0x88) && bd[t] === ep) { om -= 14; oe -= 8; }
          else { t = s + pa2; if (!(t & 0x88) && bd[t] === ep) { om -= 14; oe -= 8; } }
        }
        // rooks
        piece = cb | 4; n = plc[piece];
        for (i = 0; i < n; i++) {
          s = pl[piece * 12 + i]; cnt = 0; hit = 0;
          for (k = 0; k < 4; k++) {
            d = ORTH[k]; t = s + d;
            while (!(t & 0x88)) {
              p = bd[t];
              if (p === 0) { cnt++; hit |= ZN[zo + t]; }
              else { if ((p >> 3) !== c) { cnt++; hit |= ZN[zo + t]; } break; }
              t += d;
            }
          }
          mm += (cnt - 6) * 2; me += (cnt - 6) * 3;
          if (hit) { attackers++; units += 40; }
          var bit = 1 << (s & 7);
          if (!(ownMask & bit)) { if (!(enMask & bit)) { om += 22; oe += 10; } else { om += 10; oe += 6; } }
          t = s + pa1; if (!(t & 0x88) && bd[t] === ep) { om -= 20; oe -= 14; }
          else { t = s + pa2; if (!(t & 0x88) && bd[t] === ep) { om -= 20; oe -= 14; } }
        }
        // queens: no mobility rays (they cost a lot and add little); king pressure by proximity
        piece = cb | 5; n = plc[piece];
        for (i = 0; i < n; i++) {
          s = pl[piece * 12 + i];
          if (NEAR3[s - kingSq[ec] + 119] === 1) { attackers++; units += 80; }
          t = s + pa1; if (!(t & 0x88) && bd[t] === ep) { om -= 30; oe -= 20; }
          else { t = s + pa2; if (!(t & 0x88) && bd[t] === ep) { om -= 30; oe -= 20; } }
        }
        mm += om; me += oe;
        // king danger (attacks on the ENEMY king by c's pieces) and own pawn shield
        var danger = attackers >= 2 ? ((units * ATT_W[attackers > 7 ? 7 : attackers] / 100) | 0) : 0;
        mm += danger + kingShield(c);

        // dynamic passed-pawn terms
        var pn = phPassN[idx * 2 + c];
        if (pn !== 0) {
          var j, ps, stopSq, dEn, dOwn, rp, ekq = kingSq[ec], okq = kingSq[c], pd = c === 0 ? 16 : -16;
          for (j = 0; j < pn; j++) {
            ps = phPass[idx * 16 + c * 8 + j];
            rp = c === 0 ? (ps >> 4) : 7 - (ps >> 4);
            stopSq = ps + pd;
            if (bd[stopSq] !== 0) { pgm -= PASS_MG[rp] >> 2; pge -= PASS_EG[rp] >> 2; }
            else if (rp >= 4) {
              var free = true, q2 = stopSq + pd;
              while (!(q2 & 0x88)) { if (bd[q2] !== 0) { free = false; break; } q2 += pd; }
              if (free) pge += rp * 6;
            }
            if (rp >= 3) {
              dEn = Math.max(Math.abs((ekq & 7) - (stopSq & 7)), Math.abs((ekq >> 4) - (stopSq >> 4)));
              dOwn = Math.max(Math.abs((okq & 7) - (stopSq & 7)), Math.abs((okq >> 4) - (stopSq >> 4)));
              pge += ((dEn * 4 - dOwn * 2) * (rp - 1)) >> 1;
            }
          }
        }
        if (c === 0) { mg += mm + pgm; eg += me + pge; } else { mg -= mm + pgm; eg -= me + pge; }
      }

      var score = ((mg * ph + eg * (24 - ph)) / 24) | 0;

      // ---- simple endgame knowledge ----
      var wnp = plc[WN] * 3 + plc[WB] * 3 + plc[WR] * 5 + plc[WQ] * 9;
      var bnp = plc[BN] * 3 + plc[BB] * 3 + plc[BR] * 5 + plc[BQ] * 9;
      if (score > 0) {
        if (plc[WP] === 0) {
          if (wnp - bnp <= 3) score = (score / 8) | 0;                         // can't realistically win
          else if (bnp <= 3 && plc[BP] === 0 && wnp - bnp >= 5) score += mopUp(0);
        }
      } else if (score < 0) {
        if (plc[BP] === 0) {
          if (bnp - wnp <= 3) score = (score / 8) | 0;
          else if (wnp <= 3 && plc[WP] === 0 && bnp - wnp >= 5) score -= mopUp(1);
        }
      }
      // opposite-coloured bishops only: heavily drawish
      if (wnp === 3 && bnp === 3 && plc[WB] === 1 && plc[BB] === 1) {
        var a = pl[WB * 12], b = pl[BB * 12];
        if ((((a >> 4) + (a & 7)) & 1) !== (((b >> 4) + (b & 7)) & 1)) score = (score / 2) | 0;
      }
      // side-to-move point of view, plus a small tempo bonus for the mover
      return side === 0 ? score + 10 : 10 - score;
    }

    function mopUp(winner) {      // drive the lone king to the edge/corner and bring our king closer
      var lk = kingSq[winner ^ 1], wk = kingSq[winner];
      var lf = lk & 7, lr = lk >> 4;
      var cd = Math.max(3 - lf, lf - 4) + Math.max(3 - lr, lr - 4);
      var kd = Math.abs((lk & 7) - (wk & 7)) + Math.abs((lk >> 4) - (wk >> 4));
      return cd * 10 + (14 - kd) * 4;
    }

    var evalExact = false, rawEval = 0;
    function noiseNow() { return noiseOn ? noiseTab[(keyLo ^ noiseSeed) & 1023] : 0; }
    function evaluateNode(alpha, beta) {     // static eval used inside the search (adds optional noise)
      evalExact = true;
      var v = evalCore(alpha, beta);
      rawEval = v;
      if (noiseOn) v += noiseTab[(keyLo ^ noiseSeed) & 1023];
      return v;
    }

    // =======================================================================
    // transposition table
    // =======================================================================
    var EV_NONE = -32768;
    var ttHit = false, ttMv = 0, ttSc = 0, ttDp = 0, ttFl = 0, ttEv = EV_NONE;
    function ttProbe(ply) {
      var b = ((keyLo & ttMask) & ~1) << 2;
      var o = -1;
      if (tt[b] === keyHi && ((tt[b + 1] >>> 21) & 3) !== 0) o = b;
      else if (tt[b + 4] === keyHi && ((tt[b + 5] >>> 21) & 3) !== 0) o = b + 4;
      if (o < 0) { ttHit = false; ttEv = EV_NONE; return; }
      ttHit = true;
      var w1 = tt[o + 1], w2 = tt[o + 2], w3 = tt[o + 3];
      ttMv = w1 & 0x1FFFFF; ttFl = (w1 >>> 21) & 3;
      ttSc = (w2 & 0xFFFF) - 32768; ttDp = (w2 >>> 16) & 255;
      if (ttSc >= MATE_BOUND) ttSc -= ply; else if (ttSc <= -MATE_BOUND) ttSc += ply;
      ttEv = (w3 & 0x10000) !== 0 ? (w3 & 0xFFFF) - 32768 : EV_NONE;
    }
    function ttStore(depth, score, flag, move, ply, ev) {
      if (score >= MATE_BOUND) score += ply; else if (score <= -MATE_BOUND) score -= ply;
      var b = ((keyLo & ttMask) & ~1) << 2, o, w3 = ev === EV_NONE ? 0 : ((ev + 32768) | 0x10000);
      var m0 = tt[b] === keyHi && ((tt[b + 1] >>> 21) & 3) !== 0;
      var m1 = tt[b + 4] === keyHi && ((tt[b + 5] >>> 21) & 3) !== 0;
      if (m0 || m1) {
        o = m0 ? b : b + 4;
        var od = (tt[o + 2] >>> 16) & 255;
        if (move === 0) move = tt[o + 1] & 0x1FFFFF;                       // keep the old best move
        if (w3 === 0) w3 = tt[o + 3];                                      // keep the old static eval
        if (depth < od - 3 && flag !== TT_EXACT && ((tt[o + 1] >>> 23) & 255) === ttAge) return;
      } else {
        // slot b = depth-preferred, slot b+4 = always-replace
        var f0 = (tt[b + 1] >>> 21) & 3, d0 = (tt[b + 2] >>> 16) & 255, a0 = (tt[b + 1] >>> 23) & 255;
        o = (f0 === 0 || depth >= d0 || a0 !== ttAge) ? b : b + 4;
      }
      tt[o] = keyHi;
      tt[o + 1] = move | (flag << 21) | (ttAge << 23);
      tt[o + 2] = (score + 32768) | (depth << 16);
      tt[o + 3] = w3;
    }

    // =======================================================================
    // move ordering
    // =======================================================================
    function scoreMoves(base, n, ply, ttMove, cm) {
      var i, m, s, from, to, pr, us = side, k1 = killers[ply * 2], k2 = killers[ply * 2 + 1];
      for (i = base; i < n; i++) {
        m = mv[i];
        if (m === ttMove) { msc[i] = 1 << 30; continue; }
        from = m & 127; to = (m >> 7) & 127; pr = (m >> 14) & 7;
        if (m & F_CAP) {
          var vt = (m & F_EP) ? 1 : (board[to] & 7), at = board[from] & 7;
          s = 1000000 + (vt << 6) - at;
          if (pr) s += 100000 + pr * 100;
        } else if (pr) {
          s = pr === 5 ? 900000 : -400000 + pr;
        } else if (m === k1) s = 800000;
        else if (m === k2) s = 790000;
        else if (m === cm) s = 780000;
        else s = hist[(us << 12) | (s64(from) << 6) | s64(to)];
        msc[i] = s;
      }
    }
    function pickMove(base, n, i) {
      var bi = i, bs = msc[i], j, t;
      for (j = i + 1; j < n; j++) if (msc[j] > bs) { bs = msc[j]; bi = j; }
      if (bi !== i) {
        t = mv[i]; mv[i] = mv[bi]; mv[bi] = t;
        t = msc[i]; msc[i] = msc[bi]; msc[bi] = t;
      }
      return mv[i];
    }

    function checkStop() {
      if (!firstDone) { nextCheck = nodes + 1024; return; }
      if (stopFlag || nodes >= nodeLimit || (deadline !== 0 && Date.now() >= deadline)) stopped = true;
      nextCheck = nodes + 1024;
      if (nodeLimit < nextCheck) nextCheck = nodeLimit;
    }

    // =======================================================================
    // quiescence search
    // =======================================================================
    function qsearch(alpha, beta, ply, qd, inCheck) {
      pvLen[ply] = ply;
      if (++nodes >= nextCheck) { checkStop(); if (stopped) return 0; }
      if (ply >= MAX_PLY - 1) return evaluateNode(-INF, INF);
      if (halfmove >= 100 || (phase <= 2 && insufficient())) return 0;

      var us = side, them = us ^ 1, ksq = kingSq[us];
      var ttMove = 0, isPV = beta - alpha > 1, tev = EV_NONE;
      ttProbe(ply);
      if (ttHit) {
        ttMove = ttMv; tev = ttEv;
        if (!isPV) {
          if (ttFl === TT_EXACT || (ttFl === TT_LOWER && ttSc >= beta) || (ttFl === TT_UPPER && ttSc <= alpha)) return ttSc;
        }
      }
      var best, staticEval = 0;
      if (!inCheck) {
        if (tev !== EV_NONE) staticEval = tev + noiseNow();
        else { staticEval = evaluateNode(alpha, beta); if (evalExact) tev = rawEval; }
        best = staticEval;
        if (best >= beta) return best;
        if (qd >= qMax) return best;
        if (best > alpha) alpha = best;
      } else best = -MATE + ply;

      var base = ply * MAXMOVES, n = genMoves(base, !inCheck), i, m, legal = 0, score, b = board;
      // order: TT move, then MVV-LVA (SEE is applied lazily below)
      for (i = base; i < n; i++) {
        m = mv[i];
        if (m === ttMove) { msc[i] = 1 << 30; continue; }
        var pr0 = (m >> 14) & 7;
        if (m & F_CAP) msc[i] = 1000000 + (((m & F_EP) ? 1 : (b[(m >> 7) & 127] & 7)) << 6) - (b[m & 127] & 7) + (pr0 ? 100000 : 0);
        else msc[i] = pr0 === 5 ? 900000 : -400000 + pr0;
      }
      var origAlpha = alpha, bestMove = 0;
      for (i = base; i < n; i++) {
        m = pickMove(base, n, i);
        if (!inCheck && (m & F_CAP) && ((m >> 14) & 7) === 0) {
          var vt = (m & F_EP) ? 1 : (b[(m >> 7) & 127] & 7), at = b[m & 127] & 7;
          if (staticEval + SEEV[vt] + 200 <= alpha) continue;                  // delta pruning
          if (SEEV[at] > SEEV[vt] && m !== ttMove && see(m) < 0) continue;     // clearly losing capture
        }
        makeMove(m);
        if (inCheck || (m & F_EP) || (b[(m >> 7) & 127] & 7) === 6) {
          if (attacked(kingSq[us], them)) { unmakeMove(m); continue; }
        } else if (exposedAfter(ksq, m & 127, them)) { unmakeMove(m); continue; }
        legal++;
        score = 0 - qsearch(0 - beta, 0 - alpha, ply + 1, qd + 1, givesCheckAfter(m, us));
        unmakeMove(m);
        if (stopped) return 0;
        if (score > best) {
          best = score; bestMove = m;
          if (score > alpha) { alpha = score; if (score >= beta) break; }
        }
      }
      if (inCheck && legal === 0) return -MATE + ply;
      ttStore(0, best, best >= beta ? TT_LOWER : (best > origAlpha ? TT_EXACT : TT_UPPER), bestMove, ply, tev);
      return best;
    }

    // =======================================================================
    // main search
    // =======================================================================
    function search(depth, alpha, beta, ply, canNull, inCheck) {
      pvLen[ply] = ply;
      var isPV = (beta - alpha) > 1, us = side, them = us ^ 1, ksq = kingSq[us];

      if (halfmove >= 4 && isRepetition()) return 0;
      if (halfmove >= 100 || (phase <= 2 && insufficient())) {
        if (halfmove < 100 || !inCheck) return 0;
      }
      if (alpha < -MATE + ply) alpha = -MATE + ply;
      if (beta > MATE - ply - 1) beta = MATE - ply - 1;
      if (alpha >= beta) return alpha;

      if (inCheck && ply < MAX_PLY - 10) depth++;
      if (depth <= 0 || ply >= MAX_PLY - 4) {
        if (qMax === 0 || ply >= MAX_PLY - 4) {
          if (++nodes >= nextCheck) { checkStop(); if (stopped) return 0; }
          return evaluateNode(-INF, INF);
        }
        return qsearch(alpha, beta, ply, 0, inCheck);
      }

      if (++nodes >= nextCheck) { checkStop(); if (stopped) return 0; }

      // ---- transposition table ----
      var ttMove = 0, tev = EV_NONE;
      ttProbe(ply);
      if (ttHit) {
        ttMove = ttMv; tev = ttEv;
        if (!isPV && ttDp >= depth) {
          if (ttFl === TT_EXACT || (ttFl === TT_LOWER && ttSc >= beta) || (ttFl === TT_UPPER && ttSc <= alpha)) return ttSc;
        }
      }

      // static evaluation (pruning decisions only exist off the PV)
      var staticEval = 0, improving = false, hang = 0;       // hang: 0 = not computed, 1 = no, 2 = the opponent just left a piece en prise
      if (inCheck || isPV) evalStack[ply] = -INF;
      else {
        if (tev !== EV_NONE) staticEval = tev + noiseNow();
        else { staticEval = evaluateNode(alpha - 150, beta + 150); if (evalExact) tev = rawEval; }
        evalStack[ply] = staticEval;
        improving = ply >= 2 && evalStack[ply - 2] !== -INF && staticEval > evalStack[ply - 2];
      }

      if (!isPV && !inCheck && beta > -MATE_BOUND && beta < MATE_BOUND) {
        // reverse futility (static null move)
        if (useRfp && depth <= 6 && staticEval - 80 * (depth - (improving ? 1 : 0)) >= beta &&
            (hang || (hang = lastMoveHangs(us) ? 2 : 1)) === 1) return staticEval;
        // null move
        if (useNull && canNull && depth >= 3 && staticEval >= beta && hang !== 2 &&
            (plc[(us << 3) | 2] + plc[(us << 3) | 3] + plc[(us << 3) | 4] + plc[(us << 3) | 5]) > 0) {
          var R = 3 + (depth >> 2) + Math.min(((staticEval - beta) / 180) | 0, 3);
          makeNull();
          var ns = 0 - search(depth - 1 - R, 0 - beta, 1 - beta, ply + 1, false, false);
          unmakeNull();
          if (stopped) return 0;
          if (ns >= beta) return ns >= MATE_BOUND ? beta : ns;
        }
      }
      // internal iterative reduction
      if (ttMove === 0 && depth >= 5 && !inCheck) depth--;

      var base = ply * MAXMOVES, n = genMoves(base, false), b = board;
      var pm = hply > 0 ? stMove[hply - 1] : 0, cm = 0;
      if (pm !== 0) cm = counter[(b[(pm >> 7) & 127] << 6) | s64((pm >> 7) & 127)];
      scoreMoves(base, n, ply, ttMove, cm);

      var best = -INF, bestMove = 0, legal = 0, origAlpha = alpha, i, m, score, quietN = 0, qb = ply * 64;
      var pinNode = 0, canPrune = !isPV && !inCheck, futBase = (canPrune && useFut && depth <= 3) ? staticEval + 80 + 90 * depth : 99999;
      var lmpN = (canPrune && useLmp && depth <= 4) ? (improving ? 6 : 4) + depth * depth * 2 : 9999;
      for (i = base; i < n; i++) {
        m = pickMove(base, n, i);
        var isCap = (m & F_CAP) !== 0, pr = (m >> 14) & 7, quiet = !isCap && pr === 0;

        // quiet-move pruning BEFORE making the move: only for pieces that cannot be pinned (so legality is certain)
        if (canPrune && quiet && legal >= 1 && best > -MATE_BOUND && (futBase <= alpha || legal >= lmpN) && hang !== 2 &&
            (b[m & 127] & 7) !== 6 && (pinSt[(ply << 7) + (m & 127)] !== (pinNode || (pinNode = computePins(ksq, us, ply)))) &&
            (futBase <= alpha || (m !== killers[ply * 2] && m !== killers[ply * 2 + 1])) && !moveGivesCheck(m, us) && ((b[m & 127] & 7) < 4 || see(m) >= -300) && (hang || (hang = lastMoveHangs(us) ? 2 : 1)) === 1) {
          legal++;
          continue;
        }

        if (isCap && pr === 0 && msc[i] > -500000 && m !== ttMove) {
          // lazy SEE: demote losing captures behind the quiet moves
          var vt = (m & F_EP) ? 1 : (b[(m >> 7) & 127] & 7), at = b[m & 127] & 7;
          if (SEEV[at] > SEEV[vt] && see(m) < 0) { msc[i] -= 2000000; i--; continue; }
        }
        // bad-capture pruning at low depth
        if (!isPV && !inCheck && isCap && legal > 0 && depth <= 4 && msc[i] < -500000 && best > -MATE_BOUND && see(m) < -90 * depth) continue;

        // a quiet move onto an attacked square that loses material (a sacrifice) must not be reduced
        var quietSac = (quiet && useLmr && depth >= 3 && legal >= 2 && !inCheck && (b[m & 127] & 7) >= 4 && see(m) < -300);
        makeMove(m);
        if (inCheck || (m & F_EP) || (b[(m >> 7) & 127] & 7) === 6) {
          if (attacked(kingSq[us], them)) { unmakeMove(m); continue; }
        } else if (exposedAfter(ksq, m & 127, them)) { unmakeMove(m); continue; }
        legal++;
        var chk = givesCheckAfter(m, us);

        var nd = depth - 1;
        if (legal === 1) {
          score = 0 - search(nd, 0 - beta, 0 - alpha, ply + 1, true, chk);
        } else {
          var r = 0;
          if (useLmr && depth >= 3 && legal > 2 && quiet && !inCheck && !chk && !quietSac) {
            r = LMR[(depth << 6) | (legal < 63 ? legal : 63)];
            if (isPV) r--;
            if (improving) r--;
            if (m === killers[ply * 2] || m === killers[ply * 2 + 1] || m === cm) r--;
            var hs = hist[(us << 12) | (s64(m & 127) << 6) | s64((m >> 7) & 127)];
            if (hs > 6000) r--; else if (hs < -2000) r++;
            if (r < 0) r = 0;
            if (r > nd - 1) r = nd - 1;
          }
          score = 0 - search(nd - r, ~alpha, 0 - alpha, ply + 1, true, chk);
          if (score > alpha && r > 0) score = 0 - search(nd, ~alpha, 0 - alpha, ply + 1, true, chk);
          if (score > alpha && score < beta) score = 0 - search(nd, 0 - beta, 0 - alpha, ply + 1, true, chk);
        }
        unmakeMove(m);
        if (stopped) return 0;

        if (score > best) {
          best = score; bestMove = m;
          if (score > alpha) {
            alpha = score;
            // principal variation
            pvTable[ply * PVS + ply] = m;
            var cl = pvLen[ply + 1], j;
            for (j = ply + 1; j < cl; j++) pvTable[ply * PVS + j] = pvTable[(ply + 1) * PVS + j];
            pvLen[ply] = cl > ply + 1 ? cl : ply + 1;
            if (score >= beta) {
              if (quiet) {
                if (killers[ply * 2] !== m) { killers[ply * 2 + 1] = killers[ply * 2]; killers[ply * 2] = m; }
                var bonus = depth * depth; if (bonus > 400) bonus = 400;
                var hi = (us << 12) | (s64(m & 127) << 6) | s64((m >> 7) & 127);
                hist[hi] += bonus - ((hist[hi] * bonus / 16384) | 0);
                if (pm !== 0) counter[(b[(pm >> 7) & 127] << 6) | s64((pm >> 7) & 127)] = m;
                var q;
                for (q = 0; q < quietN; q++) {
                  var qm = quietBuf[qb + q], qi = (us << 12) | (s64(qm & 127) << 6) | s64((qm >> 7) & 127);
                  hist[qi] -= bonus + ((hist[qi] * bonus / 16384) | 0);
                }
              }
              break;
            }
          }
        }
        if (quiet && m !== bestMove && quietN < 64) quietBuf[qb + quietN++] = m;
      }

      if (legal === 0) return inCheck ? -MATE + ply : 0;
      ttStore(depth, best, best >= beta ? TT_LOWER : (best > origAlpha ? TT_EXACT : TT_UPPER), bestMove, ply, tev);
      return best;
    }

    // =======================================================================
    // root search
    // =======================================================================
    function searchRoot(depth, alpha, beta) {
      var us = side, them = us ^ 1, origAlpha = alpha, best = -INF, full = P.rootFull, i, m, score, nd = depth - 1;
      rootBestMove = 0; pvLen[0] = 0;
      for (i = 0; i < rootN; i++) {
        m = rootMoves[i];
        var quiet = (m & F_CAP) === 0 && ((m >> 14) & 7) === 0;
        var rootSac = (quiet && useLmr && depth >= 3 && i >= 3 && !rootInCheck && (board[m & 127] & 7) >= 4 && see(m) < -300);   // sacrifices are never reduced
        makeMove(m);
        var chk = givesCheckAfter(m, us);
        if (full) {
          score = 0 - search(nd, -INF, INF, 1, true, chk);
        } else if (i === 0) {
          score = 0 - search(nd, 0 - beta, 0 - alpha, 1, true, chk);
        } else {
          var r = 0;
          if (useLmr && depth >= 3 && i >= 3 && quiet && !rootInCheck && !chk && !rootSac) {
            r = LMR[(depth << 6) | (i < 63 ? i : 63)] - 1;
            if (r < 0) r = 0; if (r > nd - 1) r = nd - 1;
          }
          score = 0 - search(nd - r, ~alpha, 0 - alpha, 1, true, chk);
          if (score > alpha && r > 0) score = 0 - search(nd, ~alpha, 0 - alpha, 1, true, chk);
          if (score > alpha && score < beta) score = 0 - search(nd, 0 - beta, 0 - alpha, 1, true, chk);
        }
        unmakeMove(m);
        if (stopped) return best === -INF ? 0 : best;
        rootScore[i] = score;
        var better = full ? score > best : score > alpha;
        if (score > best) best = score;
        if (better) {
          if (!full) alpha = score;
          rootBestMove = m;
          pvTable[0] = m;
          var cl = pvLen[1], j;
          for (j = 1; j < cl; j++) pvTable[j] = pvTable[PVS + j];
          pvLen[0] = cl > 1 ? cl : 1;
          if (!full && score >= beta) { i++; break; }
        }
      }
      // reorder: best first, rest by score (stable)
      var tmpM = new Int32Array(rootN), tmpS = new Int32Array(rootN), k, a, b;
      for (k = 0; k < rootN; k++) { tmpM[k] = rootMoves[k]; tmpS[k] = k < i || full ? rootScore[k] : -INF; }
      for (a = 1; a < rootN; a++) {
        var mm = tmpM[a], ss = tmpS[a];
        b = a - 1;
        while (b >= 0 && tmpS[b] < ss) { tmpM[b + 1] = tmpM[b]; tmpS[b + 1] = tmpS[b]; b--; }
        tmpM[b + 1] = mm; tmpS[b + 1] = ss;
      }
      for (k = 0; k < rootN; k++) { rootMoves[k] = tmpM[k]; rootScore[k] = tmpS[k]; }
      if (rootBestMove !== 0) {
        // make sure the real best is first (aspiration fail-high may leave ties)
        for (k = 0; k < rootN; k++) if (rootMoves[k] === rootBestMove) break;
        if (k > 0 && k < rootN) {
          var bm = rootMoves[k], bs = rootScore[k];
          for (; k > 0; k--) { rootMoves[k] = rootMoves[k - 1]; rootScore[k] = rootScore[k - 1]; }
          rootMoves[0] = bm; rootScore[0] = bs;
        }
        ttStore(depth, best, best >= beta ? TT_LOWER : (best > origAlpha ? TT_EXACT : TT_UPPER), rootBestMove, 0, EV_NONE);
      }
      return best;
    }

    // =======================================================================
    // opening book (position keyed)
    // =======================================================================
    var bookMap = null;
    function buildBook() {
      bookMap = {};
      var li, mi, toks, ok, key, ent, saved = fenOut();
      for (li = 0; li < BOOK_LINES.length; li++) {
        toks = BOOK_LINES[li].split(" ");
        setFenInternal(START_FEN);
        ok = 0;
        for (mi = 0; mi < toks.length; mi++) {
          var t = toks[mi];
          var f64 = (t.charCodeAt(0) - 97) + (t.charCodeAt(1) - 49) * 8, t64 = (t.charCodeAt(2) - 97) + (t.charCodeAt(3) - 49) * 8;
          var m = findMove(f64, t64, t.length > 4 ? t.charAt(4).toUpperCase() : null);
          if (!m) break;
          key = keyHi + "," + keyLo;
          ent = bookMap[key] || (bookMap[key] = {});
          ent[m] = (ent[m] || 0) + 1;
          makeMove(m);
          ok++;
        }
        if (ok !== toks.length) { bookErrors.push("line " + li + " illegal at ply " + ok + ": " + BOOK_LINES[li]); }
      }
      setFenInternal(saved);
    }
    var bookErrors = [];
    function bookMove(maxPly) {
      if (!bookMap || !fromStart || gameMoves.length >= maxPly) return 0;
      var ent = bookMap[keyHi + "," + keyLo];
      if (!ent) return 0;
      var total = 0, k;
      for (k in ent) total += ent[k];
      var pick = rand() * total;
      for (k in ent) { pick -= ent[k]; if (pick < 0) return +k; }
      return 0;
    }

    // =======================================================================
    // public API plumbing
    // =======================================================================
    function resetHeuristics() {
      killers.fill(0); hist.fill(0); counter.fill(0); evalStack.fill(-INF);
    }
    function clearTT() { tt.fill(0); ttAge = 0; phOk.fill(0); }

    function setStartPosition() { setFenInternal(START_FEN); gameMoves = []; fromStart = true; playStack = []; }

    function newGame() {
      clearTT(); resetHeuristics(); setStartPosition();
    }

    function setPosition(moves) {
      setStartPosition();
      if (!moves) return;
      if (moves.length > HCAP - MAX_PLY - 8) throw new Error("game too long");
      for (var i = 0; i < moves.length; i++) {
        var mvIn = moves[i], from, to, promo;
        if (mvIn && typeof mvIn === "object" && !Array.isArray(mvIn)) { from = mvIn.from; to = mvIn.to; promo = mvIn.promotion || null; }
        else { from = mvIn[0]; to = mvIn[1]; promo = mvIn[2] || null; }
        var m = findMove(from, to, promo);
        if (!m) throw new Error("illegal move at ply " + i + ": " + from + "->" + to + (promo ? "=" + promo : ""));
        gameMoves.push([from, to, ((m >> 14) & 7) ? PROMO_LETTER[(m >> 14) & 7] : null]);
        makeMove(m);
      }
    }

    function setFen(fen) { setFenInternal(fen); gameMoves = []; fromStart = false; playStack = []; }

    function legalMoves() {
      var base = HELPER_PLY * MAXMOVES, n = genLegal(base), out = [];
      for (var i = base; i < n; i++) out.push(moveObj(mv[i]));
      return out;
    }

    function perftRec(depth, ply) {
      var base = ply * MAXMOVES, n = genMoves(base, false), us = side, them = us ^ 1, cnt = 0, i, m;
      for (i = base; i < n; i++) {
        m = mv[i];
        makeMove(m);
        if (!attacked(kingSq[us], them)) cnt += depth === 1 ? 1 : perftRec(depth - 1, ply + 1);
        unmakeMove(m);
      }
      return cnt;
    }
    function perft(depth) { return depth <= 0 ? 1 : perftRec(depth, 0); }

    // test hook: walk the tree and cross-check the fast check/pin/legality shortcuts against the slow full attack test
    var scErrors = 0, scNodes = 0, scMsg = [];
    function selfCheckRec(depth, ply) {
      var base = ply * MAXMOVES, n = genMoves(base, false), us = side, them = us ^ 1, i, m, ksq = kingSq[us];
      var inCheck = attacked(ksq, them), stamp = computePins(ksq, us, ply), b = board;
      for (i = base; i < n; i++) {
        m = mv[i];
        var from = m & 127, ordinary = !(m & (F_EP | F_CASTLE)) && ((m >> 14) & 7) === 0, kingMove = (b[from] & 7) === 6;
        var preCheck = ordinary ? moveGivesCheck(m, us) : null;
        var certainLegal = !inCheck && !kingMove && !(m & F_EP) && pinSt[(ply << 7) + from] !== stamp;
        makeMove(m);
        var illegal = attacked(kingSq[us], them), actual = attacked(kingSq[them], us);
        scNodes++;
        if (givesCheckAfter(m, us) !== actual) { scErrors++; if (scMsg.length < 5) scMsg.push("givesCheckAfter " + fenOut() + " m=" + m); }
        if (preCheck !== null && !illegal && preCheck !== actual) { scErrors++; if (scMsg.length < 5) scMsg.push("moveGivesCheck m=" + m + " pre=" + preCheck + " act=" + actual); }
        if (!inCheck && !kingMove && !(m & F_EP) && exposedAfter(ksq, from, them) !== illegal) { scErrors++; if (scMsg.length < 5) scMsg.push("exposedAfter m=" + m); }
        if (certainLegal && illegal) { scErrors++; if (scMsg.length < 5) scMsg.push("pin shortcut m=" + m); }
        if (!illegal && depth > 1) selfCheckRec(depth - 1, ply + 1);
        unmakeMove(m);
      }
    }
    function selfCheck(depth) { scErrors = 0; scNodes = 0; scMsg = []; selfCheckRec(depth, 0); return { nodes: scNodes, errors: scErrors, messages: scMsg }; }

    function play(from, to, promo) {
      var m = findMove(from, to, promo || null);
      if (!m) throw new Error("illegal move " + from + "->" + to);
      playStack.push(m);
      gameMoves.push([from, to, ((m >> 14) & 7) ? PROMO_LETTER[(m >> 14) & 7] : null]);
      makeMove(m);
      return moveObj(m);
    }
    function undo() {
      if (!playStack.length) return false;
      unmakeMove(playStack.pop()); gameMoves.pop();
      return true;
    }

    function status() {
      var inCheck = attacked(kingSq[side], side ^ 1);
      var has = hasLegalMove();
      var checkmate = inCheck && !has, stalemate = !inCheck && !has;
      var fifty = halfmove >= 100, ins = insufficient(), three = repetitionCount() >= 3;
      var draw = stalemate || fifty || ins || three;
      var n = 0;
      if (has) { var base = HELPER_PLY * MAXMOVES; n = genLegal(base) - base; }
      return { turn: side === 0 ? "w" : "b", inCheck: inCheck, checkmate: checkmate, stalemate: stalemate, fiftyMove: fifty,
               insufficient: ins, threefold: three, draw: draw, gameOver: checkmate || draw, legalCount: n };
    }

    function evaluatePublic() {
      var saved = noiseOn; noiseOn = false;
      var v = evalCore(-INF, INF);
      noiseOn = saved;
      return v;
    }

    // consistency check used by the tests: recompute everything from the board and compare
    function verify() {
      var errs = [], sq, p, i, kl = 0, kh = 0, pk = 0, mg = 0, eg = 0, ph = 0, cnt = new Int32Array(16), ks = [-1, -1];
      for (sq = 0; sq < 128; sq++) {
        if (sq & 0x88) { if (board[sq] !== 0) errs.push("piece off board"); continue; }
        p = board[sq]; if (p === 0) continue;
        i = (p << 7) | sq;
        kl ^= ZL[i]; kh ^= ZH[i]; mg += PMG[i]; eg += PEG[i]; ph += PHASE[p & 7]; cnt[p]++;
        if ((p & 7) === 1) pk ^= ZL[i];
        if ((p & 7) === 6) ks[p >> 3] = sq;
      }
      kl ^= ZCL[castle]; kh ^= ZCH[castle];
      if (side === 1) { kl ^= ZSL; kh ^= ZSH; }
      if (epSq >= 0 && epCapturable(epSq, side)) { kl ^= ZEL[epSq & 7]; kh ^= ZEH[epSq & 7]; }
      if (kl !== keyLo || kh !== keyHi) errs.push("hash mismatch");
      if (hkLo[hply] !== keyLo || hkHi[hply] !== keyHi) errs.push("history key mismatch");
      if (pk !== pawnKey) errs.push("pawn key mismatch");
      if (mg !== mgScore || eg !== egScore) errs.push("incremental eval mismatch");
      if (ph !== phase) errs.push("phase mismatch");
      if (ks[0] !== kingSq[0] || ks[1] !== kingSq[1]) errs.push("king square mismatch");
      for (p = 1; p < 15; p++) {
        if (p === 7 || p === 8) continue;
        if (cnt[p] !== plc[p]) errs.push("count mismatch piece " + p);
        for (i = 0; i < plc[p]; i++) {
          var s2 = pl[p * 12 + i];
          if (board[s2] !== p) errs.push("list/board mismatch piece " + p);
          if (pidx[s2] !== i) errs.push("index mismatch piece " + p);
        }
      }
      return errs;
    }

    // -----------------------------------------------------------------------
    // human-like final move choice
    // -----------------------------------------------------------------------
    function givesMate(m) {
      var us = side;
      makeMove(m);
      var res = attacked(kingSq[us ^ 1], us) && !hasLegalMove();
      unmakeMove(m);
      return res;
    }
    function isStalemateAfter(m) {
      var us = side;
      makeMove(m);
      var res = !attacked(kingSq[us ^ 1], us) && !hasLegalMove();
      unmakeMove(m);
      return res;
    }
    function humanPick(blunderRoll) {
      // finMoves/finScore hold exact scores for EVERY root move of the last completed iteration
      var best = -INF, i, cands = [], weights = [], sum = 0, w;
      for (i = 0; i < finN; i++) if (finScore[i] > best) best = finScore[i];
      if (blunderRoll) {
        if (best >= MATE_BOUND && P.missMate) {
          // novice: a blunder roll may let a forced mate slip - any move that does not walk into a mate
          for (i = 0; i < finN; i++) if (finScore[i] < MATE_BOUND && finScore[i] > -MATE_BOUND && !(isStalemateAfter(finMoves[i]))) cands.push(i);
        } else {
          var capBest = best > 1500 ? 1500 : best;
          for (i = 0; i < finN; i++) {
            var loss = capBest - finScore[i];
            if (loss >= P.blunderMin && loss <= P.blunderMax && finScore[i] > -MATE_BOUND && finScore[i] < MATE_BOUND) {
              if (best > 150 && isStalemateAfter(finMoves[i])) continue;
              if (givesMate(finMoves[i])) continue;
              cands.push(i);
            }
          }
        }
        if (cands.length) return cands[(rand() * cands.length) | 0];
        cands = [];
      }
      var temp = P.temp > 0 ? P.temp : 1;
      for (i = 0; i < finN; i++) {
        if (best - finScore[i] <= P.window) {
          if (best > 150 && finScore[i] < 20 && isStalemateAfter(finMoves[i])) continue;
          w = Math.exp((finScore[i] - best) / temp);
          cands.push(i); weights.push(w); sum += w;
        }
      }
      if (!cands.length) return 0;
      var pick = rand() * sum;
      for (i = 0; i < cands.length; i++) { pick -= weights[i]; if (pick < 0) return cands[i]; }
      return cands[cands.length - 1];
    }

    function mateField(score) {
      if (score >= MATE_BOUND) return (MATE - score + 1) >> 1;
      if (score <= -MATE_BOUND) return -((MATE + score + 1) >> 1);
      return null;
    }
    function pvList() {
      var out = [], n = pvLen[0];
      for (var i = 0; i < n; i++) out.push(moveObj(pvTable[i]));
      return out;
    }

    // -----------------------------------------------------------------------
    // search entry point
    // -----------------------------------------------------------------------
    function doSearch(o) {
      o = o || {};
      P = resolveParams(o.level == null ? "grandmaster" : o.level);
      if (o.depth) P.depth = o.depth;
      if (o.movetime) P.movetime = o.movetime;
      if (o.nodes) P.nodes = o.nodes;
      var t0 = Date.now();

      function result(m, score, depth, pvArr, isBook) {
        var el = Date.now() - t0;
        var mo = moveObj(m);
        return { from: mo.from, to: mo.to, promotion: mo.promotion, score: score, mate: mateField(score), depth: depth,
                 nodes: nodes, nps: el > 0 ? Math.round(nodes * 1000 / el) : nodes * 1000, time: el, pv: pvArr || [mo], book: !!isBook };
      }

      nodes = 0; stopped = false; stopFlag = false; firstDone = false;
      var st = status0();
      if (st.over) return { from: -1, to: -1, promotion: null, score: st.score, mate: null, depth: 0, nodes: 0, nps: 0, time: 0, pv: [], book: false };

      // root legal moves
      var base = HELPER_PLY * MAXMOVES, n = genLegal(base), i;
      rootN = n - base;
      for (i = 0; i < rootN; i++) rootMoves[i] = mv[base + i];
      rootHply = hply;
      rootInCheck = attacked(kingSq[side], side ^ 1);

      // forced move
      if (rootN === 1) { var e1 = evalCore(-INF, INF); return result(rootMoves[0], e1, 0, null, false); }

      var blunderRoll = P.blunder > 0 && rand() < P.blunder;
      var skipMate = blunderRoll && P.missMate;
      // mate in one is always taken (only the novice level may miss it, through its blunder roll)
      if (!skipMate) {
        for (i = 0; i < rootN; i++) if (givesMate(rootMoves[i])) return result(rootMoves[i], MATE - 1, 1, null, false);
      }
      // opening book
      if (!skipMate && P.bookDepth > 0) {
        var bm = bookMove(P.bookDepth);
        if (bm) {
          var legalBook = false;
          for (i = 0; i < rootN; i++) if (rootMoves[i] === bm) { legalBook = true; break; }
          if (legalBook) return result(bm, 0, 0, null, true);
        }
      }

      // ---- set up the search ----
      useNull = P.nullMove; useLmr = P.lmr; useFut = P.futility; useLmp = P.lmp; useRfp = P.rfp; qMax = P.qdepth;
      nodeLimit = P.nodes > 0 ? P.nodes : Infinity;
      deadline = P.movetime > 0 ? t0 + P.movetime : 0;
      var softTime = P.movetime > 0 ? P.movetime * 0.6 : 0;
      noiseOn = P.noise > 0;
      if (noiseOn) {
        for (i = 0; i < 1024; i++) noiseTab[i] = ((rand() * 2 - 1) * P.noise) | 0;
        noiseSeed = (rand() * 0x7FFFFFFF) | 0;
      }
      ttAge = (ttAge + 1) & 255;
      for (i = 0; i < hist.length; i++) hist[i] >>= 1;
      killers.fill(0);
      evalStack.fill(-INF);
      nextCheck = nodeLimit < 1024 ? nodeLimit : 1024;
      if (nextCheck < 1) nextCheck = 1;

      // seed root ordering: TT move first, then captures/promotions
      for (i = 0; i < rootN; i++) mv[base + i] = rootMoves[i];   // the helper area was reused by the mate-in-1 probe
      ttProbe(0);
      scoreMoves(base, base + rootN, 0, ttHit ? ttMv : 0, 0);
      for (i = 0; i < rootN; i++) { rootMoves[i] = mv[base + i]; rootScore[i] = msc[base + i]; }
      // order by the generated scores (descending)
      (function () {
        var a, b, mm, ss;
        for (a = 1; a < rootN; a++) {
          mm = rootMoves[a]; ss = rootScore[a]; b = a - 1;
          while (b >= 0 && rootScore[b] < ss) { rootMoves[b + 1] = rootMoves[b]; rootScore[b + 1] = rootScore[b]; b--; }
          rootMoves[b + 1] = mm; rootScore[b + 1] = ss;
        }
      })();

      var bestMove = rootMoves[0], bestScore = 0, doneDepth = 0, bestPv = [moveObj(bestMove)];
      var maxDepth = Math.min(P.depth, MAX_PLY - 8);
      finN = 0;
      var depth, score = 0;
      for (depth = 1; depth <= maxDepth; depth++) {
        curDepth = depth;
        var alpha = -INF, beta = INF, delta = 16;
        if (depth >= 5 && !P.rootFull && Math.abs(score) < 2000) { alpha = score - delta; beta = score + delta; }
        var iterScore;
        for (;;) {
          iterScore = searchRoot(depth, alpha, beta);
          if (stopped) break;
          if (iterScore <= alpha && alpha > -INF) {
            beta = (alpha + beta) >> 1; alpha = iterScore - delta; delta += (delta >> 1) + 4;
            if (alpha < -2000) alpha = -INF;
          } else if (iterScore >= beta && beta < INF) {
            beta = iterScore + delta; delta += (delta >> 1) + 4;
            if (beta > 2000) beta = INF;
          } else break;
        }
        if (stopped) {
          // adopt a root move that already improved inside the interrupted (non-exhaustive) iteration
          if (!P.rootFull && rootBestMove !== 0 && depth > 1) { bestMove = rootBestMove; bestPv = pvList(); }
          break;
        }
        firstDone = true;
        score = iterScore; bestScore = iterScore; doneDepth = depth;
        if (rootBestMove !== 0) bestMove = rootBestMove; else bestMove = rootMoves[0];
        bestPv = pvList();
        if (bestPv.length === 0) bestPv = [moveObj(bestMove)];
        finN = rootN;
        for (i = 0; i < rootN; i++) { finMoves[i] = rootMoves[i]; finScore[i] = rootScore[i]; }
        var elapsed = Date.now() - t0;
        if (typeof o.onInfo === "function") {
          o.onInfo({ depth: depth, score: iterScore, mate: mateField(iterScore), nodes: nodes, time: elapsed,
                     nps: elapsed > 0 ? Math.round(nodes * 1000 / elapsed) : 0, pv: bestPv });
        }
        if (stopFlag) break;
        if (iterScore >= MATE_BOUND && MATE - iterScore <= depth) break;     // forced mate proven
        if (iterScore <= -MATE_BOUND && MATE + iterScore <= depth) break;
        if (softTime > 0 && elapsed >= softTime) break;
        if (nodeLimit !== Infinity && nodes >= nodeLimit * 0.8 && depth >= 2) break;
      }
      noiseOn = false;

      // ---- final choice ----
      var chosen = bestMove, chosenScore = bestScore, chosenPv = bestPv;
      if (P.rootFull && finN > 1 && (P.window > 0 || P.blunder > 0)) {
        var hi = humanPick(blunderRoll);
        // finMoves[hi] is the index of the chosen root move
        chosen = finMoves[hi]; chosenScore = finScore[hi];
        chosenPv = chosen === bestMove ? bestPv : [moveObj(chosen)];
      }
      return result(chosen, chosenScore, doneDepth, chosenPv, false);
    }

    function status0() {      // game-over check used by search(); score is from the mover's POV
      var inCheck = attacked(kingSq[side], side ^ 1);
      if (hasLegalMove()) return { over: false };
      return { over: true, score: inCheck ? -MATE : 0 };
    }

    // -----------------------------------------------------------------------
    // construct
    // -----------------------------------------------------------------------
    setStartPosition();
    buildBook();
    setStartPosition();

    return {
      newGame: newGame,
      setPosition: setPosition,
      setFen: setFen,
      fen: fenOut,
      legalMoves: legalMoves,
      perft: perft,
      selfCheck: selfCheck,
      search: doSearch,
      stop: function () { stopFlag = true; stopped = true; },
      evaluate: evaluatePublic,
      status: status,
      // ---- test / tooling hooks ----
      play: play,
      undo: undo,
      inCheck: function () { return attacked(kingSq[side], side ^ 1); },
      hash: function () { return keyHi + ":" + keyLo; },
      verify: verify,
      bookErrors: function () { return bookErrors.slice(); },
      see: function (from, to) {
        var base = HELPER_PLY * MAXMOVES, n = genLegal(base);
        for (var i = base; i < n; i++) if ((mv[i] & 127) === s88(from) && ((mv[i] >> 7) & 127) === s88(to) && (mv[i] & F_CAP)) return see(mv[i]);
        return null;
      },
      resize: function (mb) { allocTT(mb); },
      get seed() { return rngState; }
    };
  }

  return {
    version: VERSION,
    createEngine: createEngine,
    LEVELS: LEVELS,
    LEVEL_ORDER: LEVEL_ORDER,
    DEFAULT_PARAMS: DEFAULT_PARAMS,
    BOOK_LINES: BOOK_LINES,
    START_FEN: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
  };
});
