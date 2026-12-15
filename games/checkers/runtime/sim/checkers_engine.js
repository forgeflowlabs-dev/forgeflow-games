/**
 * FFG runtime — sim/checkers_engine.js   (classic script: works in a page, a Web Worker, and node)
 *
 * American checkers (English draughts) rules + an alpha-beta AI. One source of truth for the game,
 * the hint button, the worker and the tests.
 *
 * Board: Int8Array(64), square index s = y*8 + x. Playable (dark) squares have (x+y) even.
 *   0 empty | 1 red man | 2 red king | -1 black man | -2 black king.
 * Red starts on rows 0-2 and moves toward +y; red moves first. Black starts on rows 5-7.
 * Side: 1 = red, -1 = black.
 *
 * Rules: men step diagonally forward, kings any diagonal; captures are FORCED and a jump that can
 * continue MUST continue (any route, not necessarily the longest); a man that reaches the far row
 * is crowned and its move ends there; no flying kings. A side with no legal move loses.
 * Draws: 40 moves each (80 plies) with no capture and no man moved, or the same position three times.
 *
 * Move: { from, to, path:[sq...], caps:[sq...], crown:bool }  (path[0] = from, last = to)
 * Square numbering for notation (the standard 1-32 scheme, counted from the first mover's side):
 *   row 0 = 1-4, row 1 = 5-8 ... row 7 = 29-32, each row left to right.
 */
(function (root) {
  "use strict";

  var RED = 1, BLK = -1;
  var DX = [1, -1, 1, -1], DY = [1, 1, -1, -1];   // dir 0,1 = toward +y (red forward); 2,3 = toward -y (black forward)

  // ── static tables ──
  var NB = [], JP = [];          // NB[s][d] = adjacent square or -1; JP[s][d] = square two away or -1
  var NUM = new Int8Array(64), SQ_OF_NUM = [0];
  (function init() {
    var n = 0, s, d, x, y;
    for (s = 0; s < 64; s++) {
      x = s & 7; y = s >> 3;
      NB[s] = []; JP[s] = [];
      for (d = 0; d < 4; d++) {
        var ax = x + DX[d], ay = y + DY[d], bx = x + 2 * DX[d], by = y + 2 * DY[d];
        NB[s][d] = (ax >= 0 && ax < 8 && ay >= 0 && ay < 8) ? ay * 8 + ax : -1;
        JP[s][d] = (bx >= 0 && bx < 8 && by >= 0 && by < 8) ? by * 8 + bx : -1;
      }
    }
    // standard 1-32 numbering: each row is counted from x=7 down to x=0 (the board is shown mirrored, so the
    // first mover's dark corner sits at the lower LEFT as on a regulation board)
    for (y = 0; y < 8; y++) for (x = 7; x >= 0; x--) {
      s = y * 8 + x;
      if (((x + y) & 1) === 0) { n++; NUM[s] = n; SQ_OF_NUM[n] = s; } else NUM[s] = 0;
    }
  })();

  // ── zobrist hashing (two 32-bit halves → one 53-bit-safe key) ──
  var Z1 = [], Z2 = [], ZS1 = 0, ZS2 = 0;
  (function zinit() {
    var seed = 0x9e3779b9;
    function rnd() { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed >>> 0; }
    for (var s = 0; s < 64; s++) { Z1[s] = []; Z2[s] = []; for (var p = 0; p < 5; p++) { Z1[s][p] = rnd(); Z2[s][p] = rnd(); } }
    ZS1 = rnd(); ZS2 = rnd();
  })();
  var pidx = function (p) { return p + 2; };   // -2..2 -> 0..4

  function newState() {
    var b = new Int8Array(64);
    for (var s = 0; s < 64; s++) {
      var x = s & 7, y = s >> 3;
      if (((x + y) & 1) !== 0) continue;
      if (y <= 2) b[s] = 1; else if (y >= 5) b[s] = -1;
    }
    var st = { b: b, side: RED, half: 0, h1: 0, h2: 0 };
    rehash(st);
    return st;
  }
  function rehash(st) {
    var h1 = 0, h2 = 0;
    for (var s = 0; s < 64; s++) { var p = st.b[s]; if (p) { h1 ^= Z1[s][pidx(p)]; h2 ^= Z2[s][pidx(p)]; } }
    if (st.side === BLK) { h1 ^= ZS1; h2 ^= ZS2; }
    st.h1 = h1 >>> 0; st.h2 = h2 >>> 0;
  }
  function cloneState(st) { return { b: Int8Array.from(st.b), side: st.side, half: st.half, h1: st.h1, h2: st.h2 }; }
  function keyOf(st) { return (st.h1 & 0x1fffff) * 4294967296 + st.h2; }
  function fromRows(rows, side) {   // rows[y][x] chars: . r R b B  (y=0 first)
    var st = { b: new Int8Array(64), side: side === BLK ? BLK : RED, half: 0, h1: 0, h2: 0 };
    for (var y = 0; y < 8; y++) for (var x = 0; x < 8; x++) {
      var c = rows[y][x]; st.b[y * 8 + x] = c === "r" ? 1 : c === "R" ? 2 : c === "b" ? -1 : c === "B" ? -2 : 0;
    }
    rehash(st); return st;
  }
  function toRows(st) {
    var out = [];
    for (var y = 0; y < 8; y++) { var r = ""; for (var x = 0; x < 8; x++) { var p = st.b[y * 8 + x]; r += p === 1 ? "r" : p === 2 ? "R" : p === -1 ? "b" : p === -2 ? "B" : "."; } out.push(r); }
    return out;
  }

  // ── move generation ──
  function genCaptures(b, s, side, out) {
    var p = b[s], king = p === 2 || p === -2;
    b[s] = 0;                                   // lift the jumper so a king can pass over its own start square
    (function rec(cur, path, caps) {
      var dFrom = king ? 0 : (side === RED ? 0 : 2), dTo = king ? 4 : (side === RED ? 2 : 4);
      var extended = false;
      for (var d = dFrom; d < dTo; d++) {
        var mid = NB[cur][d], land = JP[cur][d];
        if (land < 0) continue;
        var m = b[mid];
        if (m === 0 || (m > 0) === (side > 0) || b[land] !== 0) continue;
        extended = true;
        var crown = !king && ((side === RED && (land >> 3) === 7) || (side === BLK && (land >> 3) === 0));
        var np = path.concat(land), nc = caps.concat(mid);
        if (crown) { out.push({ from: s, to: land, path: np, caps: nc, crown: true }); continue; }   // crowning ends the move
        b[mid] = 0;                              // remove as we go: the same piece can never be jumped twice
        rec(land, np, nc);
        b[mid] = m;
      }
      if (!extended && caps.length) out.push({ from: s, to: cur, path: path, caps: caps, crown: false });
    })(s, [s], []);
    b[s] = p;
  }
  function legalMoves(st) {
    var b = st.b, side = st.side, caps = [], s, p;
    for (s = 0; s < 64; s++) { p = b[s]; if (p && (p > 0) === (side > 0)) genCaptures(b, s, side, caps); }
    if (caps.length) return caps;
    var moves = [];
    for (s = 0; s < 64; s++) {
      p = b[s]; if (!p || (p > 0) !== (side > 0)) continue;
      var king = p === 2 || p === -2, dFrom = king ? 0 : (side === RED ? 0 : 2), dTo = king ? 4 : (side === RED ? 2 : 4);
      for (var d = dFrom; d < dTo; d++) {
        var t = NB[s][d];
        if (t >= 0 && b[t] === 0) moves.push({ from: s, to: t, path: [s, t], caps: [], crown: !king && ((side === RED && (t >> 3) === 7) || (side === BLK && (t >> 3) === 0)) });
      }
    }
    return moves;
  }
  function hasCapture(st) {
    var b = st.b, side = st.side, tmp = [];
    for (var s = 0; s < 64; s++) { var p = b[s]; if (p && (p > 0) === (side > 0)) { genCaptures(b, s, side, tmp); if (tmp.length) return true; } }
    return false;
  }

  // ── make / unmake ──
  function make(st, mv) {
    var b = st.b, p = b[mv.from], u = { mv: mv, piece: p, capPieces: [], half: st.half, h1: st.h1, h2: st.h2 };
    var h1 = st.h1, h2 = st.h2;
    h1 ^= Z1[mv.from][pidx(p)]; h2 ^= Z2[mv.from][pidx(p)];
    b[mv.from] = 0;
    for (var i = 0; i < mv.caps.length; i++) {
      var c = mv.caps[i], cp = b[c]; u.capPieces.push(cp);
      h1 ^= Z1[c][pidx(cp)]; h2 ^= Z2[c][pidx(cp)]; b[c] = 0;
    }
    var np = mv.crown ? p * 2 : p;
    b[mv.to] = np; h1 ^= Z1[mv.to][pidx(np)]; h2 ^= Z2[mv.to][pidx(np)];
    h1 ^= ZS1; h2 ^= ZS2;
    st.h1 = h1 >>> 0; st.h2 = h2 >>> 0;
    st.half = (mv.caps.length || p === 1 || p === -1) ? 0 : st.half + 1;
    st.side = -st.side;
    return u;
  }
  function unmake(st, u) {
    var mv = u.mv, b = st.b;
    b[mv.to] = 0; b[mv.from] = u.piece;
    for (var i = 0; i < mv.caps.length; i++) b[mv.caps[i]] = u.capPieces[i];
    st.side = -st.side; st.half = u.half; st.h1 = u.h1; st.h2 = u.h2;
  }

  // ── notation ──
  function notation(mv) { return NUM[mv.from] + (mv.caps.length ? "x" : "-") + NUM[mv.to]; }
  function sameMove(a, b) { if (a.path.length !== b.path.length) return false; for (var i = 0; i < a.path.length; i++) if (a.path[i] !== b.path[i]) return false; return true; }
  function findMove(st, pathSquares) {
    var ms = legalMoves(st);
    for (var i = 0; i < ms.length; i++) { var m = ms[i]; if (m.path.length === pathSquares.length && m.path.every(function (v, j) { return v === pathSquares[j]; })) return m; }
    return null;
  }

  // ── result ──
  function countPieces(st) {
    var c = { r: 0, b: 0, rk: 0, bk: 0 };
    for (var s = 0; s < 64; s++) { var p = st.b[s]; if (p === 1) c.r++; else if (p === 2) { c.r++; c.rk++; } else if (p === -1) c.b++; else if (p === -2) { c.b++; c.bk++; } }
    return c;
  }
  /** null while the game goes on; else {over:true, winner:1|-1|0, reason} (reps = repetition counter of the current key) */
  function result(st, reps) {
    var c = countPieces(st), side = st.side;
    if (side === RED && (c.r === 0 || legalMoves(st).length === 0)) return { over: true, winner: BLK, reason: c.r === 0 ? "all pieces captured" : "no legal moves" };
    if (side === BLK && (c.b === 0 || legalMoves(st).length === 0)) return { over: true, winner: RED, reason: c.b === 0 ? "all pieces captured" : "no legal moves" };
    if (st.half >= 80) return { over: true, winner: 0, reason: "40 moves without a capture or a man moving" };
    if (reps >= 3) return { over: true, winner: 0, reason: "the same position three times" };
    return null;
  }

  // ── evaluation (centipawn-ish, from RED's point of view) ──
  var MAN = 100, KING = 170;
  var CENTER = new Int8Array(64);
  (function () { for (var s = 0; s < 64; s++) { var x = s & 7, y = s >> 3, cx = Math.min(x, 7 - x), cy = Math.min(y, 7 - y); CENTER[s] = (cx >= 2 ? 1 : 0) + (cy >= 2 ? 1 : 0) + (cx >= 1 ? 1 : 0); } })();
  function evalRed(st) {
    var b = st.b, score = 0, nr = 0, nb = 0, kr = [], kb = [], s, p, x, y;
    for (s = 0; s < 64; s++) {
      p = b[s]; if (!p) continue; x = s & 7; y = s >> 3;
      if (p === 1) {
        nr++; score += MAN + y * 5 + (y >= 5 ? 6 : 0) + CENTER[s] * 3;
        if (y === 0) score += (x === 2 || x === 6) ? 12 : 5;          // back-rank guards keep the opponent from crowning
        if (x === 0 || x === 7) score -= 4;                              // edge men have fewer options
        if (y < 7 && ((x > 0 && b[s + 7] === 1) || (x < 7 && b[s + 9] === 1))) score += 2;   // supported from behind
      } else if (p === -1) {
        nb++; score -= MAN + (7 - y) * 5 + (y <= 2 ? 6 : 0) + CENTER[s] * 3;
        if (y === 7) score -= (x === 1 || x === 5) ? 12 : 5;
        if (x === 0 || x === 7) score += 4;
        if (y > 0 && ((x > 0 && b[s - 9] === -1) || (x < 7 && b[s - 7] === -1))) score -= 2;
      } else if (p === 2) { nr++; kr.push(s); score += KING + CENTER[s] * 4; }
      else { nb++; kb.push(s); score -= KING + CENTER[s] * 4; }
    }
    // endgame: the side that is ahead brings its kings toward the enemy (and avoids the long diagonal being held)
    var tot = nr + nb;
    if (tot <= 9 && nr !== nb) {
      var lead = nr > nb ? 1 : -1, hunters = lead > 0 ? kr : kb, prey = lead > 0 ? [] : [];
      for (s = 0; s < 64; s++) { p = b[s]; if (p && (p > 0) !== (lead > 0)) prey.push(s); }
      if (hunters.length && prey.length) {
        var tot2 = 0, cnt = 0;
        for (var i = 0; i < hunters.length; i++) for (var j = 0; j < prey.length; j++) {
          tot2 += Math.max(Math.abs((hunters[i] & 7) - (prey[j] & 7)), Math.abs((hunters[i] >> 3) - (prey[j] >> 3))); cnt++;
        }
        score += lead * (7 - tot2 / cnt) * 6;
      }
    }
    return score;
  }

  // ── search ──
  var INF = 1000000, WIN = 100000;
  var LEVELS = {
    gentle: { label: "Gentle", depth: 2, ms: 120, slip: 0.34, pickWithin: 90 },
    casual: { label: "Casual", depth: 5, ms: 350, slip: 0.12, pickWithin: 35 },
    sharp:  { label: "Sharp",  depth: 9, ms: 1000, slip: 0.0, pickWithin: 10 },
    expert: { label: "Expert", depth: 30, ms: 2600, slip: 0.0, pickWithin: 0 },
  };
  var LEVEL_ORDER = ["gentle", "casual", "sharp", "expert"];

  function Searcher() {
    this.tt = new Map(); this.nodes = 0; this.stop = false; this.deadline = 0; this.hist = new Int32Array(64 * 64);
  }
  Searcher.prototype.clear = function () { this.tt.clear(); this.hist.fill(0); };
  Searcher.prototype.timeUp = function () {
    if ((this.nodes & 1023) === 0 && Date.now() > this.deadline) this.stop = true;
    return this.stop;
  };
  Searcher.prototype.order = function (moves, ttMove) {
    var self = this;
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i], sc = m.caps.length * 1000 + (m.crown ? 500 : 0) + self.hist[m.from * 64 + m.to];
      if (ttMove && m.from === ttMove.from && m.to === ttMove.to && m.path.length === ttMove.path.length) sc += 1e6;
      m._o = sc;
    }
    moves.sort(function (a, c) { return c._o - a._o; });
  };
  // negamax; value from the side-to-move's perspective
  Searcher.prototype.nega = function (st, depth, alpha, beta, ply, reps) {
    this.nodes++;
    if (this.timeUp()) return 0;
    if (st.half >= 80) return 0;
    var moves = legalMoves(st);
    if (moves.length === 0) return -(WIN - ply);
    if (ply >= 60) return st.side * evalRed(st);
    var tcap = moves[0].caps.length > 0;
    if (depth <= 0) { if (!tcap) return st.side * evalRed(st); depth = 1; }   // never stop on a forced-capture position (quiescence)
    var key = keyOf(st), ent = this.tt.get(key), ttMove = null, a0 = alpha;
    if (ent) {
      ttMove = ent.mv;
      if (ent.d >= depth) {
        if (ent.f === 0) return ent.v;
        if (ent.f === 1 && ent.v >= beta) return ent.v;
        if (ent.f === 2 && ent.v <= alpha) return ent.v;
      }
    }
    this.order(moves, ttMove);
    var best = -INF, bestMv = moves[0];
    for (var i = 0; i < moves.length; i++) {
      var mv = moves[i], u = make(st, mv), v;
      // forced single reply = extend a ply (keeps tactics honest)
      v = -this.nega(st, depth - 1, -beta, -alpha, ply + 1);
      unmake(st, u);
      if (this.stop) return 0;
      if (v > best) { best = v; bestMv = mv; }
      if (v > alpha) alpha = v;
      if (alpha >= beta) { if (!mv.caps.length) this.hist[mv.from * 64 + mv.to] += depth * depth; break; }
    }
    this.tt.set(key, { d: depth, v: best, f: best <= a0 ? 2 : best >= beta ? 1 : 0, mv: bestMv });
    return best;
  };

  /**
   * search(st, opts) -> { move, score, depth, nodes, ms, rootScores:[{mv,score}] }
   * opts: level ("gentle"|...|custom object), movetime, depth, rand (function), history: Map(key->count) of positions
   */
  var shared = null;
  function search(st, opts) {
    opts = opts || {};
    var lv = typeof opts.level === "object" && opts.level ? opts.level : (LEVELS[opts.level] || LEVELS.casual);
    var rand = opts.rand || Math.random;
    var moves = legalMoves(st);
    if (!moves.length) return { move: null, score: -WIN, depth: 0, nodes: 0, ms: 0, rootScores: [] };
    if (moves.length === 1) return { move: moves[0], score: 0, depth: 0, nodes: 0, ms: 0, rootScores: [{ mv: moves[0], score: 0 }], forced: true };
    var S = shared || (shared = new Searcher());
    if (S.tt.size > 600000) S.tt.clear();
    S.nodes = 0; S.stop = false;
    var t0 = Date.now(), maxD = Math.min(opts.depth || lv.depth, 40), ms = opts.movetime || lv.ms;
    S.deadline = t0 + ms;
    var work = cloneState(st), scores = null, doneDepth = 0, i;
    var order = moves.slice();
    for (var d = 1; d <= maxD; d++) {
      var cur = [], alpha = -INF, beta = INF, ttBest = scores && scores.length ? scores[0].mv : null;
      S.order(order, ttBest);
      var aborted = false;
      for (i = 0; i < order.length; i++) {
        var mv = order[i], u = make(work, mv);
        var penal = 0;
        if (opts.history) {                         // avoid walking into a repetition when ahead; accept it when behind
          var cnt = opts.history.get(keyOf(work)) || 0;
          if (cnt >= 2) penal = 1;
        }
        var v = -S.nega(work, d - 1, -INF, INF, 1);   // full window per root move: exact scores for the "pick within" logic
        unmake(work, u);
        if (S.stop) { aborted = true; break; }
        if (penal) v = Math.min(v, 0);
        cur.push({ mv: mv, score: v });
      }
      if (aborted && d > 1) break;                  // keep the last completed depth
      if (!aborted) { cur.sort(function (a, b) { return b.score - a.score; }); scores = cur; doneDepth = d; order = cur.map(function (x) { return x.mv; }); }
      if (scores && Math.abs(scores[0].score) > WIN - 100) break;   // proven win/loss
      if (aborted) break;
    }
    if (!scores) { scores = order.map(function (m) { return { mv: m, score: 0 }; }); }
    // choose: best, or (for the softer levels) a random move among those within `pickWithin` of the best; a "slip" plays 2nd/3rd best
    var best = scores[0].score, pool = scores.filter(function (x) { return x.score >= best - (lv.pickWithin || 0); });
    var choice = pool[Math.floor(rand() * pool.length)] || scores[0];
    if (lv.slip && rand() < lv.slip && scores.length > 1) {
      var k = Math.min(scores.length - 1, 1 + Math.floor(rand() * 2));
      if (best < WIN - 100) choice = scores[k];
    }
    return { move: choice.mv, score: choice.score * 1, depth: doneDepth, nodes: S.nodes, ms: Date.now() - t0, rootScores: scores };
  }
  function resetSearch() { if (shared) shared.clear(); }

  // ── perft (for the tests) ──
  function perft(st, depth) {
    if (depth === 0) return 1;
    var ms = legalMoves(st), n = 0;
    if (depth === 1) return ms.length;
    for (var i = 0; i < ms.length; i++) { var u = make(st, ms[i]); n += perft(st, depth - 1); unmake(st, u); }
    return n;
  }

  var API = {
    RED: RED, BLK: BLK, NUM: NUM, SQ_OF_NUM: SQ_OF_NUM, LEVELS: LEVELS, LEVEL_ORDER: LEVEL_ORDER, WIN: WIN,
    newState: newState, cloneState: cloneState, fromRows: fromRows, toRows: toRows, rehash: rehash, keyOf: keyOf,
    legalMoves: legalMoves, hasCapture: hasCapture, make: make, unmake: unmake, findMove: findMove, sameMove: sameMove,
    notation: notation, countPieces: countPieces, result: result, evalRed: evalRed, search: search, resetSearch: resetSearch, perft: perft,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  var g = root || (typeof self !== "undefined" ? self : this);
  g.FFG = g.FFG || {}; g.FFG.sim = g.FFG.sim || {}; g.FFG.sim.CheckersEngine = API;
})(typeof globalThis !== "undefined" ? globalThis : (typeof self !== "undefined" ? self : this));
