/**
 * FFG runtime — sim/dominoes_engine.js   (classic script: works in a page, a Web Worker, and node)
 *
 * Double-six dominoes (28 tiles): rules, scoring and a four-level AI. One source of truth for the game,
 * the hint button, the worker and the tests.
 *
 * Tile id = a*7+b with a <= b (so the id of 3-5 is 26). Players are seats 0..n-1 in turn order; the human is seat 0.
 *
 * State (plain JSON, safe to clone / postMessage):
 *   { n, variant:"draw"|"block", hands:[[id]], bone:[id], chain:[{id,l,r}], ends:[L,R]|null, turn, passes, over,
 *     result:{winner,reason,points,pips[]}|null, opener:{p,id}, lacks:[[v]] , drew }
 *   chain[] runs left -> right; entry.l / entry.r are the pip values on the left / right half of that tile as laid,
 *   so chain[i].r === chain[i+1].l always, and ends = [chain[0].l, chain[last].r].
 *
 * Rules (the "draw" game): 7 tiles each (2 players: 14 tiles stay in the boneyard; 3 players: 7; 4 players: none).
 * The holder of the highest double opens with it (no double anywhere: the heaviest tile opens). Then each player in
 * turn plays a tile that matches an open end. Stuck? In the draw game you draw from the boneyard until you can play,
 * and pass only when it is empty; in the block game nobody draws, you just pass. The round ends when someone plays
 * their last tile (domino) or when every player passes in a row (blocked).
 * Scoring: the winner of a domino scores the pips left in all the other hands. A blocked round is won by the lightest
 * hand and scores the other hands' pips minus its own; if the two lightest hands tie nobody scores.
 */
(function (root) {
  "use strict";

  var ALL = [];
  for (var a0 = 0; a0 <= 6; a0++) for (var b0 = a0; b0 <= 6; b0++) ALL.push(a0 * 7 + b0);
  var hiOf = function (id) { return id % 7; };
  var loOf = function (id) { return (id / 7) | 0; };
  var pipsOf = function (id) { return loOf(id) + hiOf(id); };
  var isDouble = function (id) { return loOf(id) === hiOf(id); };
  var hasPip = function (id, v) { return loOf(id) === v || hiOf(id) === v; };
  var tileId = function (x, y) { return x <= y ? x * 7 + y : y * 7 + x; };
  var handPips = function (h) { var t = 0; for (var i = 0; i < h.length; i++) t += pipsOf(h[i]); return t; };

  function rng(seed) {   // mulberry32
    var a = seed >>> 0;
    return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function shuffle(arr, rand) { for (var i = arr.length - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)); var t = arr[i]; arr[i] = arr[j]; arr[j] = t; } return arr; }
  function clone(s) {
    return {
      n: s.n, variant: s.variant, hands: s.hands.map(function (h) { return h.slice(); }), bone: s.bone.slice(),
      chain: s.chain.map(function (c) { return { id: c.id, l: c.l, r: c.r }; }), ends: s.ends ? s.ends.slice() : null,
      turn: s.turn, passes: s.passes, over: s.over, result: s.result ? { winner: s.result.winner, reason: s.result.reason, points: s.result.points, pips: s.result.pips.slice() } : null,
      opener: { p: s.opener.p, id: s.opener.id }, lacks: s.lacks.map(function (l) { return l.slice(); }), drew: s.drew,
    };
  }

  /** The player who opens: highest double, else the heaviest tile (pip total, then higher end). */
  function findOpener(hands) {
    var d, p, i;
    for (d = 6; d >= 0; d--) for (p = 0; p < hands.length; p++) if (hands[p].indexOf(d * 7 + d) >= 0) return { p: p, id: d * 7 + d };
    var best = null, bk = -1;
    for (p = 0; p < hands.length; p++) for (i = 0; i < hands[p].length; i++) { var id = hands[p][i], k = pipsOf(id) * 10 + hiOf(id); if (k > bk) { bk = k; best = { p: p, id: id }; } }
    return best;
  }
  /** Deal a fresh round. opts: {n:2..4, variant, rand, hands?:[[id]] (tests), bone?:[id]} */
  function newRound(opts) {
    opts = opts || {};
    var n = opts.n || 2, rand = opts.rand || Math.random, variant = opts.variant === "block" ? "block" : "draw";
    if (n < 2 || n > 4) throw new Error("2 to 4 players");
    var hands, bone;
    if (opts.hands) { hands = opts.hands.map(function (h) { return h.slice(); }); bone = (opts.bone || []).slice(); }
    else {
      var deck = shuffle(ALL.slice(), rand); hands = [];
      for (var p = 0; p < n; p++) hands.push(deck.slice(p * 7, p * 7 + 7));
      bone = deck.slice(n * 7);
    }
    var op = findOpener(hands);
    var lacks = []; for (var q = 0; q < n; q++) lacks.push([]);
    return { n: n, variant: variant, hands: hands, bone: bone, chain: [], ends: null, turn: op.p, passes: 0, over: false, result: null, opener: op, lacks: lacks, drew: 0 };
  }

  function legalMoves(s, p) {
    if (s.over) return [];
    if (p == null) p = s.turn;
    if (s.chain.length === 0) return p === s.opener.p && s.hands[p].indexOf(s.opener.id) >= 0 ? [{ id: s.opener.id, end: "R" }] : [];
    var out = [], h = s.hands[p], L = s.ends[0], R = s.ends[1];
    for (var i = 0; i < h.length; i++) {
      var id = h[i];
      if (hasPip(id, L)) out.push({ id: id, end: "L" });
      if (hasPip(id, R)) out.push({ id: id, end: "R" });
    }
    return out;
  }
  function canDraw(s) { return !s.over && s.variant === "draw" && s.bone.length > 0 && s.chain.length > 0 && legalMoves(s, s.turn).length === 0; }
  function mustPass(s) { return !s.over && s.chain.length > 0 && legalMoves(s, s.turn).length === 0 && !(s.variant === "draw" && s.bone.length > 0); }
  function sameMove(a, b) { return a.id === b.id && a.end === b.end; }

  function endTurn(s) {
    var h = s.hands[s.turn];
    if (h.length === 0) return finish(s, "domino");
    if (s.passes >= s.n) return finish(s, "blocked");
    s.turn = (s.turn + 1) % s.n; s.drew = 0;
  }
  function finish(s, reason) {
    s.over = true;
    var pips = s.hands.map(handPips), winner = -1, points = 0, i, total = 0;
    for (i = 0; i < s.n; i++) total += pips[i];
    if (reason === "domino") {
      for (i = 0; i < s.n; i++) if (s.hands[i].length === 0) winner = i;
      points = total;
    } else {
      var lo = 1e9, cnt = 0;
      for (i = 0; i < s.n; i++) if (pips[i] < lo) lo = pips[i];
      for (i = 0; i < s.n; i++) if (pips[i] === lo) { cnt++; winner = i; }
      if (cnt > 1) { winner = -1; points = 0; } else points = total - 2 * lo;   // others' pips minus the winner's own
    }
    s.result = { winner: winner, reason: reason, points: points, pips: pips };
  }

  /** Play a legal move for the player on turn (mutates s). Returns the chain entry laid. */
  function play(s, mv) {
    if (s.over) throw new Error("round is over");
    var p = s.turn, h = s.hands[p], idx = h.indexOf(mv.id);
    if (idx < 0) throw new Error("tile not in hand");
    var lm = legalMoves(s, p), ok = false;
    for (var i = 0; i < lm.length; i++) if (sameMove(lm[i], mv)) ok = true;
    if (!ok) throw new Error("illegal move");
    var x = loOf(mv.id), y = hiOf(mv.id), entry;
    if (s.chain.length === 0) { entry = { id: mv.id, l: x, r: y }; s.chain.push(entry); s.ends = [x, y]; }
    else if (mv.end === "L") { var vL = s.ends[0], oL = x === vL ? y : x; entry = { id: mv.id, l: oL, r: vL }; s.chain.unshift(entry); s.ends[0] = oL; }
    else { var vR = s.ends[1], oR = x === vR ? y : x; entry = { id: mv.id, l: vR, r: oR }; s.chain.push(entry); s.ends[1] = oR; }
    h.splice(idx, 1); s.passes = 0;
    endTurn(s);
    return entry;
  }
  /** The player on turn (stuck, boneyard not empty, draw game) takes the next boneyard tile. Returns its id. */
  function draw(s) {
    if (!canDraw(s)) throw new Error("cannot draw");
    var p = s.turn; s.lacks[p] = s.ends.slice();   // stuck on both ends; older knowledge is stale once they hold unseen tiles
    var id = s.bone.pop(); s.hands[p].push(id); s.drew++;
    return id;
  }
  function pass(s) {
    if (!mustPass(s)) throw new Error("cannot pass");
    var p = s.turn; s.lacks[p] = s.ends.slice(); s.passes++;
    endTurn(s);
  }

  /** What an AI at seat p may know: its own hand, the chain, counts, and what passes/draws revealed. Other hands/boneyard are -1. */
  function mask(s, p) {
    var m = clone(s);
    for (var q = 0; q < s.n; q++) if (q !== p) m.hands[q] = s.hands[q].map(function () { return -1; });
    m.bone = s.bone.map(function () { return -1; });
    return m;
  }
  function unseenOf(s, p) {   // tiles p cannot see: not in p's hand, not on the table
    var seen = {}, i; for (i = 0; i < s.hands[p].length; i++) seen[s.hands[p][i]] = 1; for (i = 0; i < s.chain.length; i++) seen[s.chain[i].id] = 1;
    return ALL.filter(function (id) { return !seen[id]; });
  }
  /** A full state consistent with what seat p knows (the others' hands + boneyard filled from the unseen tiles, honouring `lacks`). */
  function determinize(m, p, rand) {
    var un = unseenOf(m, p), tries, q, i;
    for (tries = 0; tries < 30; tries++) {
      var pool = shuffle(un.slice(), rand), hands = [], okAll = true, order = [];
      for (q = 0; q < m.n; q++) if (q !== p) order.push(q);
      shuffle(order, rand);
      var assigned = {};
      var res = {};
      for (var oi = 0; oi < order.length && okAll; oi++) {
        q = order[oi]; var need = m.hands[q].length, mine = [], lk = m.lacks[q];
        for (i = 0; i < pool.length && mine.length < need; i++) {
          var id = pool[i]; if (assigned[id]) continue;
          var bad = false; for (var k = 0; k < lk.length; k++) if (hasPip(id, lk[k])) bad = true;
          if (!bad) { mine.push(id); assigned[id] = 1; }
        }
        if (mine.length < need) okAll = false; else res[q] = mine;
      }
      if (!okAll && tries < 29) continue;
      if (!okAll) { assigned = {}; res = {}; for (q = 0; q < m.n; q++) if (q !== p) { res[q] = []; for (i = 0; i < pool.length && res[q].length < m.hands[q].length; i++) if (!assigned[pool[i]]) { res[q].push(pool[i]); assigned[pool[i]] = 1; } } }
      var f = clone(m);
      for (q = 0; q < m.n; q++) f.hands[q] = q === p ? m.hands[p].slice() : res[q];
      f.bone = pool.filter(function (id) { return !assigned[id]; });
      return f;
    }
    return null;
  }

  // ── AI ──────────────────────────────────────────────────────────────────────
  var LEVEL_ORDER = ["gentle", "casual", "sharp", "expert"];
  var LEVELS = {
    gentle: { label: "Gentle", cap: "Plays tiles at random" },
    casual: { label: "Casual", cap: "Likes heavy tiles and doubles" },
    sharp:  { label: "Sharp",  cap: "Counts tiles, blocks you" },
    expert: { label: "Expert", cap: "Reads your hand, plans ahead" },
  };
  function gauss(rand) { var u = 0, v = 0; while (!u) u = rand(); while (!v) v = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

  /** score one move for seat p. Reads only p's own hand, the table, hand sizes and `lacks` — never another hand. */
  function scoreMove(s, p, mv, mode) {
    var id = mv.id, h = s.hands[p], sc = 0.8 * pipsOf(id);
    if (isDouble(id)) sc += 4;
    if (mode === "basic") return sc;
    var nl, nr, L = s.ends ? s.ends[0] : -1, R = s.ends ? s.ends[1] : -1;
    if (s.chain.length === 0) { nl = loOf(id); nr = hiOf(id); }
    else if (mv.end === "L") { nl = loOf(id) === L ? hiOf(id) : loOf(id); nr = R; }
    else { nr = loOf(id) === R ? hiOf(id) : loOf(id); nl = L; }
    var rest = [], i, k; for (i = 0; i < h.length; i++) if (h[i] !== id) rest.push(h[i]);
    if (rest.length === 0) return 1000;
    var flex = 0, suits = {};
    for (i = 0; i < rest.length; i++) { var t = rest[i]; if (hasPip(t, nl) || hasPip(t, nr)) flex++; suits[loOf(t)] = 1; suits[hiOf(t)] = 1; }
    sc -= 0.4 * pipsOf(id);   // sharp play weighs flexibility more than raw weight until the endgame
    var minOpp = 99; for (var q = 0; q < s.n; q++) if (q !== p && s.hands[q].length < minOpp) minOpp = s.hands[q].length;
    sc += (minOpp <= 2 ? 0.9 : 0.35) * pipsOf(id);
    sc += 1.25 * flex;
    if (flex === 0) sc -= 2.5;
    var nsuits = 0; for (k in suits) nsuits++; sc += 0.5 * nsuits;
    // how many tiles carrying value v are still hidden from me (not in my remaining hand, not on the table)
    var chainHas = {}; for (i = 0; i < s.chain.length; i++) chainHas[s.chain[i].id] = 1; chainHas[id] = 1;
    var mineHas = {}; for (i = 0; i < rest.length; i++) mineHas[rest[i]] = 1;
    function hidden(v) { var c = 0; for (var u = 0; u <= 6; u++) { var tid = tileId(u, v); if (!chainHas[tid] && !mineHas[tid]) c++; } return c; }
    var hl = hidden(nl), hr = hidden(nr);
    sc += 0.55 * (4 - hl) + 0.55 * (4 - hr);
    // opponents who have shown they cannot follow a value
    for (q = 1; q < s.n; q++) {
      var o = (p + q) % s.n, w = q === 1 ? 1 : 0.55, lk = s.lacks[o];
      if (lk.indexOf(nl) >= 0) sc += 2.4 * w;
      if (lk.indexOf(nr) >= 0) sc += 2.4 * w;
    }
    if (nl === nr && flex > 0) sc += 0.8;   // a single hot value I can follow
    return sc;
  }
  function heuristicPick(s, p, level, rand, moves) {
    if (level === "gentle") return moves[Math.floor(rand() * moves.length)];
    var best = null, bv = -1e18, noise = level === "casual" ? 2.6 : (level === "sharp" ? 0.45 : 0.3);
    for (var i = 0; i < moves.length; i++) {
      var v = scoreMove(s, p, moves[i], level === "casual" ? "basic" : "full") + noise * gauss(rand);
      if (v > bv) { bv = v; best = moves[i]; }
    }
    return best;
  }

  function valueFor(s, p) {   // outcome of a finished (simulated) round from seat p's view
    var r = s.result; if (!r || r.winner < 0) return 0;
    var mag = 1 + 0.5 * Math.min(1, r.points / 60);
    return r.winner === p ? mag : -mag;
  }
  function simulate(s, rand) {   // play a full state out with the sharp policy for everyone
    var guard = 0;
    while (!s.over && guard++ < 400) {
      var p = s.turn, moves = legalMoves(s, p);
      if (moves.length) { var mv = moves.length === 1 ? moves[0] : heuristicPick(s, p, "sharp", rand, moves); play(s, mv); }
      else if (canDraw(s)) draw(s);
      else pass(s);
    }
    return s;
  }
  function expertPick(m, p, moves, rand, opts) {
    var samples = opts.samples || 24, deadline = opts.timeMs ? Date.now() + opts.timeMs : 0;
    // distinct candidate plays
    var tot = moves.map(function () { return 0; }), done = 0;
    for (var k = 0; k < samples; k++) {
      var f = determinize(m, p, rand); if (!f) break;
      for (var i = 0; i < moves.length; i++) {
        var g = clone(f); play(g, moves[i]); simulate(g, rand); tot[i] += valueFor(g, p);
      }
      done++;
      if (deadline && Date.now() > deadline && done >= 6) break;
    }
    if (!done) return heuristicPick(m, p, "sharp", rand, moves);
    var best = 0, bv = -1e18;
    for (var j = 0; j < moves.length; j++) { var v = tot[j] / done + 1e-4 * scoreMove(m, p, moves[j], "full"); if (v > bv) { bv = v; best = j; } }
    return moves[best];
  }
  /** Choose a play for seat p from a (possibly full) state — hidden information is masked off first. opts: {rand, samples, timeMs} */
  function chooseMove(s, p, level, opts) {
    opts = opts || {};
    var rand = opts.rand || Math.random, moves = legalMoves(s, p);
    if (!moves.length) return null;
    if (moves.length === 1) return moves[0];
    var m = mask(s, p);
    if (level === "expert") return expertPick(m, p, moves, rand, opts);
    return heuristicPick(m, p, level || "casual", rand, moves);
  }

  function notate(entry, end) { var inner = end === "L" ? entry.r : entry.l, outer = end === "L" ? entry.l : entry.r; return inner + "-" + outer; }

  var API = {
    ALL: ALL, LEVELS: LEVELS, LEVEL_ORDER: LEVEL_ORDER, rng: rng, shuffle: shuffle, clone: clone,
    loOf: loOf, hiOf: hiOf, pipsOf: pipsOf, isDouble: isDouble, hasPip: hasPip, tileId: tileId, handPips: handPips,
    findOpener: findOpener, newRound: newRound, legalMoves: legalMoves, canDraw: canDraw, mustPass: mustPass, sameMove: sameMove,
    play: play, draw: draw, pass: pass, mask: mask, unseenOf: unseenOf, determinize: determinize,
    scoreMove: scoreMove, chooseMove: chooseMove, valueFor: valueFor, simulate: simulate, notate: notate,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  var g = root || (typeof self !== "undefined" ? self : this);
  g.FFG = g.FFG || {}; g.FFG.sim = g.FFG.sim || {}; g.FFG.sim.DominoesEngine = API;
})(typeof globalThis !== "undefined" ? globalThis : (typeof self !== "undefined" ? self : this));
