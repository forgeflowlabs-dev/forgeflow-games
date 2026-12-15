/**
 * FFG runtime — sim/rummikub_engine.js   (classic script: works in a page, a Web Worker, and node)
 *
 * Rummikub rules + a real "best possible play" solver. One source of truth for the game, the hint button,
 * the worker and the tests.
 *
 * Tiles: 106 = 2 x (4 colours x 1..13) + 2 jokers.  id = copy*52 + colour*13 + (n-1)  (0..103), jokers 104 and 105.
 *   TILES[id] = { id, joker, c (0..3), n (1..13), t (type index (n-1)*4+c, -1 for a joker) }
 * Table = array of sets; a set = array of tile ids.  A rack = array of tile ids.
 *
 * Rules enforced by validateTurn():
 *   - a set is a GROUP (3-4 tiles, one number, different colours) or a RUN (3+ consecutive numbers, one colour, 1..13, no wrap);
 *     jokers stand in for any tile; a set always has at least one real tile.
 *   - a turn must play at least one rack tile, every set on the table must be valid at the end, and every tile that was on
 *     the table must still be on the table (so a joker taken off a set is used again in the same turn).
 *   - the opening meld: before a player has melded, the table cannot be touched; the sets laid down must come only from the
 *     rack and add up to at least 30 (a joker counts as the tile it stands for).
 *   - joker retrieval: a joker that was on the table may only change places if it still stands for a tile it stood for before,
 *     or you replace it with that tile from your rack.
 *   - empty rack wins; scoring = sum of the other racks (joker = 30) for the winner, minus your own rack for a loser.
 *
 * Solver: planTurn(table, rack, melded, level, rng) finds a play. The expert level is an exact search: a memoised profile search over the
 * 52 tile types with every possible set pattern (groups, runs of 3-5 which can always be merged, with 0-2 jokers), maximising the
 * points then the tiles played, and keeping unchanged sets unchanged when the result is otherwise equal.
 */
(function (root) {
  "use strict";

  // ── tiles ───────────────────────────────────────────────────────────────────
  var TILES = [];
  (function () {
    var id = 0;
    for (var copy = 0; copy < 2; copy++) for (var c = 0; c < 4; c++) for (var n = 1; n <= 13; n++) TILES.push({ id: id++, joker: false, c: c, n: n, t: (n - 1) * 4 + c });
    TILES.push({ id: id++, joker: true, c: -1, n: 0, t: -1 });
    TILES.push({ id: id++, joker: true, c: -1, n: 0, t: -1 });
  })();
  var NTYPE = 52, NTILES = 106, JOKER_VALUE = 30;
  var tileValue = function (id) { return TILES[id].joker ? JOKER_VALUE : TILES[id].n; };
  var rackValue = function (ids) { var v = 0; for (var i = 0; i < ids.length; i++) v += tileValue(ids[i]); return v; };
  var label = function (id) { var t = TILES[id]; return t.joker ? "J" : "RBKO".charAt(t.c) + t.n; };   // R(ed) B(lue) K(black) O(range)
  var COLOUR_NAMES = ["Red", "Blue", "Black", "Orange"];

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function newDeck() { var d = []; for (var i = 0; i < NTILES; i++) d.push(i); return d; }
  function shuffle(a, rng) { rng = rng || Math.random; for (var i = a.length - 1; i > 0; i--) { var j = (rng() * (i + 1)) | 0, t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  /** deal(n, rng) -> { racks:[[14 ids]...], pool:[ids] } */
  function deal(nPlayers, rng) {
    var d = shuffle(newDeck(), rng), racks = [];
    for (var p = 0; p < nPlayers; p++) racks.push(d.splice(0, 14));
    return { racks: racks, pool: d };
  }

  // ── sets ────────────────────────────────────────────────────────────────────
  /** analyze(ids) -> null | {group, run, gv, rv, smin, smax, c0, jk, reals, L}. Pure multiset logic: the order of ids does not matter. */
  function analyze(ids) {
    var L = ids.length;
    if (L < 3 || L > 13) return null;
    var jk = 0, reals = [];
    for (var i = 0; i < L; i++) { var t = TILES[ids[i]]; if (!t) return null; if (t.joker) jk++; else reals.push(t); }
    if (!reals.length) return null;
    var group = false, run = false, gv = 0, rv = 0, smin = 0, smax = 0, c0 = reals[0].c, k;
    if (L <= 4) {
      var n0 = reals[0].n, seen = 0, ok = true;
      for (k = 0; k < reals.length; k++) { var b = 1 << reals[k].c; if (reals[k].n !== n0 || (seen & b)) { ok = false; break; } seen |= b; }
      if (ok) { group = true; gv = n0 * L; }
    }
    var ok2 = true, mask = 0, lo = 14, hi = 0;
    for (k = 0; k < reals.length; k++) {
      var r = reals[k], bit = 1 << r.n;
      if (r.c !== c0 || (mask & bit)) { ok2 = false; break; }
      mask |= bit; if (r.n < lo) lo = r.n; if (r.n > hi) hi = r.n;
    }
    if (ok2) {
      smin = Math.max(1, hi - L + 1); smax = Math.min(lo, 14 - L);
      if (smin <= smax) { run = true; rv = L * smax + (L * (L - 1)) / 2; }
    }
    if (!group && !run) return null;
    return { group: group, run: run, gv: gv, rv: rv, smin: smin, smax: smax, c0: c0, jk: jk, reals: reals, L: L };
  }
  var isValidSet = function (ids) { return analyze(ids) !== null; };
  /** the meld value of a set (the largest reading when a joker makes it ambiguous); 0 if invalid */
  function setValue(ids) { var a = analyze(ids); if (!a) return 0; return Math.max(a.group ? a.gv : 0, a.run ? a.rv : 0); }
  function setKind(ids) { var a = analyze(ids); if (!a) return null; return (a.run && (!a.group || a.rv >= a.gv)) ? "run" : "group"; }
  /** canonical display order: runs ascending (jokers fill the gaps, then extend upward), groups by colour then jokers */
  function normalizeSet(ids) {
    var a = analyze(ids); if (!a) return ids.slice();
    var out, i;
    if (a.run && (!a.group || a.rv >= a.gv)) {
      var s = a.smax; out = new Array(a.L); var jokers = [];
      for (i = 0; i < ids.length; i++) { var t = TILES[ids[i]]; if (t.joker) jokers.push(ids[i]); else out[t.n - s] = ids[i]; }
      var ji = 0; for (i = 0; i < a.L; i++) if (out[i] === undefined) out[i] = jokers[ji++];
      return out;
    }
    var reals = [], jk = [];
    for (i = 0; i < ids.length; i++) { if (TILES[ids[i]].joker) jk.push(ids[i]); else reals.push(ids[i]); }
    reals.sort(function (x, y) { return TILES[x].c - TILES[y].c; });
    return reals.concat(jk);
  }
  /** the tile types (type index) a joker in this set could be standing for, under any valid reading */
  function repTypes(ids) {
    var a = analyze(ids), out = {}, i;
    if (!a) return out;
    if (a.group) {
      var n0 = a.reals[0].n, have = 0;
      for (i = 0; i < a.reals.length; i++) have |= 1 << a.reals[i].c;
      for (var c = 0; c < 4; c++) if (!(have & (1 << c))) out[(n0 - 1) * 4 + c] = true;
    }
    if (a.run) {
      var present = {}; for (i = 0; i < a.reals.length; i++) present[a.reals[i].n] = true;
      for (var s = a.smin; s <= a.smax; s++) for (i = 0; i < a.L; i++) if (!present[s + i]) out[(s + i - 1) * 4 + a.c0] = true;
    }
    return out;
  }
  var sigOf = function (ids) { return ids.slice().sort(function (x, y) { return x - y; }).join(","); };
  var flat = function (table) { var r = []; for (var i = 0; i < table.length; i++) for (var j = 0; j < table[i].length; j++) r.push(table[i][j]); return r; };

  // ── turn validation ─────────────────────────────────────────────────────────
  /** validateTurn(table0, rack0, table1, rack1, melded) -> {ok, error?, played[], meldPoints, jokerSwaps} */
  function validateTurn(table0, rack0, table1, rack1, melded) {
    var bad = function (e, extra) { var r = { ok: false, error: e }; if (extra) for (var k in extra) r[k] = extra[k]; return r; };
    var t0 = flat(table0), t1 = flat(table1), i, id;
    var seen = {};
    var all1 = t1.concat(rack1);
    for (i = 0; i < all1.length; i++) { id = all1[i]; if (typeof id !== "number" || !TILES[id]) return bad("Unknown tile."); if (seen[id]) return bad("A tile appears twice."); seen[id] = 1; }
    var all0 = t0.concat(rack0);
    if (all0.length !== all1.length) return bad("Tiles were lost or added.");
    for (i = 0; i < all0.length; i++) if (!seen[all0[i]]) return bad("Tiles were lost or added.");
    var onT1 = {}, onT0 = {}, inRack0 = {};
    for (i = 0; i < t1.length; i++) onT1[t1[i]] = 1;
    for (i = 0; i < t0.length; i++) { onT0[t0[i]] = 1; if (!onT1[t0[i]]) return bad("A tile that was on the table can't go back to your rack."); }
    for (i = 0; i < rack0.length; i++) inRack0[rack0[i]] = 1;
    var played = [];
    for (i = 0; i < t1.length; i++) if (!onT0[t1[i]]) { if (!inRack0[t1[i]]) return bad("A tile came from nowhere."); played.push(t1[i]); }
    if (!played.length) return bad("Play at least one tile from your rack, or draw.");
    for (i = 0; i < table1.length; i++) if (!analyze(table1[i])) return bad("Every set must be a valid group or run.", { badSet: i });
    var res = { ok: true, played: played, meldPoints: 0, jokerSwaps: 0 };
    if (!melded) {
      var want = {};
      for (i = 0; i < table0.length; i++) { var s0 = sigOf(table0[i]); want[s0] = (want[s0] || 0) + 1; }
      var pts = 0;
      for (i = 0; i < table1.length; i++) {
        var s1 = sigOf(table1[i]);
        if (want[s1] > 0) { want[s1]--; continue; }
        for (var j = 0; j < table1[i].length; j++) if (onT0[table1[i][j]]) return bad("You can't touch the table until you have made your opening meld.");
        pts += setValue(table1[i]);
      }
      for (var w in want) if (want[w] > 0) return bad("You can't touch the table until you have made your opening meld.");
      res.meldPoints = pts;
      if (pts < 30) return bad("Your opening meld must be worth at least 30 points (you have " + pts + ").", { meldPoints: pts });
      return res;
    }
    // joker retrieval: a table joker may only change places if it still stands for a tile it stood for, or a played tile replaces it
    var setOf0 = {}, setOf1 = {}, playedSet = {}, jokersOnTable = [];
    for (i = 0; i < table0.length; i++) for (var a = 0; a < table0[i].length; a++) { setOf0[table0[i][a]] = i; if (TILES[table0[i][a]].joker) jokersOnTable.push(table0[i][a]); }
    for (i = 0; i < table1.length; i++) for (var b = 0; b < table1[i].length; b++) setOf1[table1[i][b]] = i;
    for (i = 0; i < played.length; i++) playedSet[played[i]] = 1;
    var usedRepl = {};
    for (i = 0; i < jokersOnTable.length; i++) {
      var jid = jokersOnTable[i], rt0 = repTypes(table0[setOf0[jid]]), rt1 = repTypes(table1[setOf1[jid]]), stays = false, ty;
      for (ty in rt0) if (rt1[ty]) { stays = true; break; }
      if (stays) continue;
      var found = false;
      for (ty in rt0) {
        for (var q = 0; q < played.length; q++) { var pt = TILES[played[q]]; if (!pt.joker && pt.t === +ty && !usedRepl[played[q]]) { usedRepl[played[q]] = 1; found = true; break; } }
        if (found) break;
      }
      if (!found) return bad("A joker can only be taken from the table if you replace it with the tile it stood for.");
      res.jokerSwaps++;
    }
    return res;
  }

  // ── scoring ─────────────────────────────────────────────────────────────────
  /** deltas for a finished game. winner = index, or -1 for a tie (all zero) */
  function scoreGame(racks, winner) {
    var d = [], total = 0, i;
    for (i = 0; i < racks.length; i++) { var v = rackValue(racks[i]); d.push(winner >= 0 && i !== winner ? -v : 0); if (i !== winner) total += v; }
    if (winner >= 0) d[winner] = total;
    return d;
  }
  /** blocked game (pool empty, nobody can play): the lowest rack wins; equal lowest = tie */
  function blockedWinner(racks) {
    var best = -1, bv = 1e9, tie = false;
    for (var i = 0; i < racks.length; i++) { var v = rackValue(racks[i]); if (v < bv) { bv = v; best = i; tie = false; } else if (v === bv) tie = true; }
    return tie ? -1 : best;
  }

  // ── set patterns for the solver ─────────────────────────────────────────────
  var PATS = [], BYLOW = [];
  (function () {
    for (var t = 0; t < NTYPE; t++) BYLOW.push([]);
    var map = {};
    function add(p) {
      var k = p.kind + ":" + p.types.join(",") + ":" + p.jk, ex = map[k];
      if (ex) { if (p.mv > PATS[ex.idx].mv) { p.idx = ex.idx; p.keepSig = PATS[ex.idx].keepSig; PATS[ex.idx] = p; } return; }
      p.idx = PATS.length; p.keepSig = p.types.join(",") + "|" + p.jk;
      map[k] = { idx: p.idx }; PATS.push(p); BYLOW[p.types[0]].push(p.idx);
    }
    var n, c, m, L, s, i;
    for (n = 1; n <= 13; n++) for (m = 1; m < 16; m++) {
      var cols = []; for (c = 0; c < 4; c++) if (m & (1 << c)) cols.push(c);
      for (var jk = 0; jk <= 2; jk++) {
        var size = cols.length + jk; if (size < 3 || size > 4) continue;
        add({ kind: "g", types: cols.map(function (cc) { return (n - 1) * 4 + cc; }), jk: jk, mv: n * size, n: n, cols: cols });
      }
    }
    for (c = 0; c < 4; c++) for (L = 3; L <= 5; L++) for (s = 1; s <= 14 - L; s++) for (m = 0; m < (1 << L); m++) {
      var pc = 0, types = []; for (i = 0; i < L; i++) { if (m & (1 << i)) pc++; else types.push((s + i - 1) * 4 + c); }
      if (pc > 2 || pc >= L) continue;
      add({ kind: "r", types: types, jk: pc, mv: L * s + (L * (L - 1)) / 2, c: c, s: s, L: L, jmask: m });
    }
  })();

  // ── the exact search (profile DP over the 52 tile types) ────────────────────
  var NEG = -1e15, BUDGET = { budget: true };
  /** inp: {req[52], opt[52], jreq, jopt, needMeld, wOpt[52], wJ, keep{}, budget, deadline} -> {score, pats:[idx]} | null (infeasible); throws BUDGET */
  function runDP(inp) {
    var req = inp.req, opt = inp.opt, jreq = inp.jreq, jopt = inp.jopt, needMeld = !!inp.needMeld, wOpt = inp.wOpt, wJ = inp.wJ, keep = inp.keep || {};
    var memo = new Map(), choice = new Map(), nodes = 0, budget = inp.budget || 1e9, deadline = inp.deadline || 0;
    var kbuf = new Uint16Array(NTYPE + 4);
    function key(ptr, mvc) {
      var len = 0;
      kbuf[len++] = 48 + jreq * 3 + jopt; kbuf[len++] = 48 + mvc;
      for (var i = ptr; i < NTYPE; i++) kbuf[len++] = 48 + req[i] * 4 + opt[i];
      return String.fromCharCode.apply(null, kbuf.subarray(0, len));
    }
    function dp(ptr, mvc) {
      while (ptr < NTYPE && req[ptr] + opt[ptr] === 0) ptr++;
      if (ptr >= NTYPE) return (jreq === 0 && (!needMeld || mvc >= 30)) ? 0 : NEG;
      var k = key(ptr, mvc), got = memo.get(k);
      if (got !== undefined) return got;
      if (++nodes > budget) throw BUDGET;
      if (deadline && (nodes & 1023) === 0 && Date.now() > deadline) throw BUDGET;
      var best = NEG, bc = -1, v;
      if (req[ptr] === 0) { opt[ptr]--; v = dp(ptr, mvc); opt[ptr]++; if (v > best) { best = v; bc = -2; } }
      var list = BYLOW[ptr];
      for (var li = 0; li < list.length; li++) {
        var p = PATS[list[li]], types = p.types, ok = p.jk <= jreq + jopt, x, q;
        if (ok) for (q = 0; q < types.length; q++) if (req[types[q]] + opt[types[q]] < 1) { ok = false; break; }
        if (!ok) continue;
        var gain = keep[p.keepSig] || 0, usedOpt = 0;
        for (q = 0; q < types.length; q++) { x = types[q]; if (req[x] > 0) req[x]--; else { opt[x]--; gain += wOpt[x]; usedOpt |= 1 << q; } }
        var jr = Math.min(p.jk, jreq), jo = p.jk - jr; jreq -= jr; jopt -= jo; gain += jo * wJ;
        v = dp(ptr, needMeld ? Math.min(30, mvc + p.mv) : 0);
        jreq += jr; jopt += jo;
        for (q = 0; q < types.length; q++) { x = types[q]; if (usedOpt & (1 << q)) opt[x]++; else req[x]++; }
        if (v > NEG / 2 && gain + v > best) { best = gain + v; bc = p.idx; }
      }
      memo.set(k, best); choice.set(k, bc);
      return best;
    }
    var score = dp(0, 0);
    if (score < NEG / 2) return null;
    // replay the choices
    var pats = [], ptr = 0, mvc = 0;
    for (var guard = 0; guard < 200; guard++) {
      while (ptr < NTYPE && req[ptr] + opt[ptr] === 0) ptr++;
      if (ptr >= NTYPE) break;
      var c = choice.get(key(ptr, mvc));
      if (c === -2) { opt[ptr]--; continue; }
      if (c === undefined || c < 0) return null;
      var p2 = PATS[c];
      for (var q2 = 0; q2 < p2.types.length; q2++) { var x2 = p2.types[q2]; if (req[x2] > 0) req[x2]--; else opt[x2]--; }
      var jr2 = Math.min(p2.jk, jreq); jreq -= jr2; jopt -= p2.jk - jr2;
      if (needMeld) mvc = Math.min(30, mvc + p2.mv);
      pats.push(c);
    }
    return { score: score, pats: pats, nodes: nodes };
  }

  // ── levels ──────────────────────────────────────────────────────────────────
  // gentle  : sees only the single best new set (and one easy lay-off), misses plays 45% of the time
  // casual  : packs the rack exactly into new sets and lays tiles off on the table; never rearranges; misses 10%
  // sharp   : rearranges the table, but only sets near its own tiles, never takes a joker from the table, prefers MORE TILES; misses 3%
  // expert  : exact search over the whole table incl. joker swaps, maximises points then tiles
  var LEVELS = {
    gentle: { miss: 0.45, full: false, single: true },
    casual: { miss: 0.10, full: false },
    sharp: { miss: 0.03, full: true, local: true, jokerSwap: false, countMajor: true, budget: 150000, ms: 700 },
    expert: { miss: 0, full: true, local: false, jokerSwap: true, countMajor: false, budget: 1500000, ms: 2500 },
  };
  var LEVEL_KEYS = ["gentle", "casual", "sharp", "expert"];

  function weightsFor(L) {
    var w = new Float64Array(NTYPE);
    for (var t = 0; t < NTYPE; t++) { var n = (t >> 2) + 1; w[t] = L.countMajor ? 4096 + n : n * 4096 + 64; }
    return { wOpt: w, wJ: L.countMajor ? 4096 + 30 : 30 * 4096 + 64 };
  }
  function keepMap(table) {
    var k = {};
    for (var i = 0; i < table.length; i++) {
      var ts = [], jk = 0;
      for (var j = 0; j < table[i].length; j++) { var t = TILES[table[i][j]]; if (t.joker) jk++; else ts.push(t.t); }
      ts.sort(function (a, b) { return a - b; }); k[ts.join(",") + "|" + jk] = 1;
    }
    return k;
  }

  /** Build the DP input + the id pools from table sets that are "live" (may be rearranged) and the rack. */
  function buildInput(live, rack, melded, L, combo) {
    var req = new Int8Array(NTYPE), opt = new Int8Array(NTYPE), reqPool = [], optPool = [], t, i, j;
    for (t = 0; t < NTYPE; t++) { reqPool.push([]); optPool.push([]); }
    var jreqPool = [], joptPool = [], pinned = combo ? combo.pinned : {}, forced = combo ? combo.forced : {};
    for (i = 0; i < live.length; i++) for (j = 0; j < live[i].length; j++) {
      var id = live[i][j], tl = TILES[id];
      if (tl.joker) {
        if (pinned[id] !== undefined) { req[pinned[id]]++; reqPool[pinned[id]].push(id); } else jreqPool.push(id);
      } else { req[tl.t]++; reqPool[tl.t].push(id); }
    }
    var rackUse = rack;
    if (melded) {   // rack tiles; a forced replacement tile becomes a required tile
      for (i = 0; i < rackUse.length; i++) {
        var rid = rackUse[i], rt = TILES[rid];
        if (rt.joker) { joptPool.push(rid); continue; }
        if (forced[rt.t] && forced[rt.t] > 0 && !(forced._taken && forced._taken[rid])) { forced[rt.t]--; forced._taken = forced._taken || {}; forced._taken[rid] = 1; req[rt.t]++; reqPool[rt.t].push(rid); continue; }
        opt[rt.t]++; optPool[rt.t].push(rid);
      }
    } else {
      for (i = 0; i < rackUse.length; i++) { var r2 = rackUse[i], t2 = TILES[r2]; if (t2.joker) joptPool.push(r2); else { opt[t2.t]++; optPool[t2.t].push(r2); } }
    }
    var wts = weightsFor(L);
    return { req: req, opt: opt, jreq: jreqPool.length, jopt: joptPool.length, needMeld: !melded, wOpt: wts.wOpt, wJ: wts.wJ, reqPool: reqPool, optPool: optPool, jreqPool: jreqPool, joptPool: joptPool };
  }
  function forcedCombos(table, rack, L) {
    // each table joker: stay as a tile it stood for ("pinned"), or be replaced from the rack ("forced")
    var jokers = [], i, j;
    for (i = 0; i < table.length; i++) for (j = 0; j < table[i].length; j++) if (TILES[table[i][j]].joker) jokers.push({ id: table[i][j], set: table[i] });
    var rackTypes = {};
    for (i = 0; i < rack.length; i++) if (!TILES[rack[i]].joker) rackTypes[TILES[rack[i]].t] = (rackTypes[TILES[rack[i]].t] || 0) + 1;
    var opts = jokers.map(function (jk) {
      var rt = repTypes(jk.set), out = [], ty;
      for (ty in rt) { out.push({ id: jk.id, pin: +ty }); if (rackTypes[ty]) out.push({ id: jk.id, repl: +ty }); }
      return out;
    });
    var combos = [{ pinned: {}, forced: {} }];
    for (i = 0; i < opts.length; i++) {
      var next = [];
      for (j = 0; j < combos.length; j++) for (var q = 0; q < opts[i].length; q++) {
        var o = opts[i][q], c = { pinned: Object.assign({}, combos[j].pinned), forced: Object.assign({}, combos[j].forced) };
        if (o.pin !== undefined) c.pinned[o.id] = o.pin; else c.forced[o.repl] = (c.forced[o.repl] || 0) + 1;
        if (c.forced[o.repl] > (rackTypes[o.repl] || 0)) continue;
        next.push(c);
      }
      combos = next;
    }
    return combos;
  }
  function takeFrom(inp, t) { if (inp.reqPool[t].length) return inp.reqPool[t].pop(); return inp.optPool[t].pop(); }
  function patIds(p, inp) {
    var out = [], i;
    var takeJ = function () { return inp.jreqPool.length ? inp.jreqPool.pop() : inp.joptPool.pop(); };
    if (p.kind === "r") {
      for (i = 0; i < p.L; i++) out.push((p.jmask & (1 << i)) ? takeJ() : takeFrom(inp, (p.s + i - 1) * 4 + p.c));
    } else {
      for (i = 0; i < p.types.length; i++) out.push(takeFrom(inp, p.types[i]));
      for (i = 0; i < p.jk; i++) out.push(takeJ());
    }
    return out;
  }
  function copyInput(inp) { return { req: inp.req.slice(), opt: inp.opt.slice(), jreq: inp.jreq, jopt: inp.jopt, needMeld: inp.needMeld, wOpt: inp.wOpt, wJ: inp.wJ }; }
  function clonePools(inp) { return { reqPool: inp.reqPool.map(function (a) { return a.slice(); }), optPool: inp.optPool.map(function (a) { return a.slice(); }), jreqPool: inp.jreqPool.slice(), joptPool: inp.joptPool.slice() }; }

  /** merge neighbouring runs of one colour (3+3 -> 6 ...) for a nicer table; never merges two untouched original sets */
  function mergeRuns(sets, original) {
    var origSigs = {}; for (var i = 0; i < original.length; i++) origSigs[sigOf(original[i])] = (origSigs[sigOf(original[i])] || 0) + 1;
    var changed = true;
    while (changed) {
      changed = false;
      for (var a = 0; a < sets.length && !changed; a++) {
        var A = analyze(sets[a]); if (!A || !A.run || A.group) continue;
        for (var b = 0; b < sets.length; b++) {
          if (a === b) continue;
          var B = analyze(sets[b]); if (!B || !B.run || B.group) continue;
          if (A.c0 !== B.c0 || A.smax + A.L !== B.smax) continue;     // exact readings must touch: A ends right before B starts
          if (A.smin !== A.smax || B.smin !== B.smax) continue;       // only unambiguous readings
          if (origSigs[sigOf(sets[a])] && origSigs[sigOf(sets[b])]) continue;
          var merged = sets[a].concat(sets[b]);
          if (!analyze(merged)) continue;
          sets[a] = normalizeSet(merged); sets.splice(b, 1); changed = true; break;
        }
      }
    }
    return sets;
  }

  /** greedy lay-off: add leftover rack tiles to table sets that stay valid. */
  function layOff(table, leftover, allowJokers, maxTiles) {
    var left = leftover.slice().sort(function (x, y) { return tileValue(y) - tileValue(x); }), laid = [], progress = true, count = 0;
    table = table.map(function (s) { return s.slice(); });
    while (progress && left.length && (maxTiles == null || count < maxTiles)) {
      progress = false;
      for (var i = 0; i < left.length && !progress; i++) {
        var id = left[i]; if (TILES[id].joker && !allowJokers) continue;
        for (var s = 0; s < table.length; s++) {
          var cand = table[s].concat([id]);
          if (analyze(cand)) { table[s] = normalizeSet(cand); left.splice(i, 1); laid.push(id); progress = true; count++; break; }
        }
      }
    }
    return { table: table, left: left, laid: laid };
  }

  /** cheap plan: pack the rack into NEW sets (exact), then lay the rest off. No rearranging. Returns {table, played} or null. */
  function simplePlan(table, rack, melded, L, opts) {
    opts = opts || {};
    var inp = buildInput([], rack, melded, L, null), res;
    try { res = runDP(Object.assign(copyInput(inp), { budget: 400000, keep: {}, deadline: 0 })); } catch (e) { if (e !== BUDGET) throw e; res = null; }
    var newSets = [], used = {}, pools = clonePools(inp), i;
    if (res && res.pats.length) {
      var ctx = { reqPool: pools.reqPool, optPool: pools.optPool, jreqPool: pools.jreqPool, joptPool: pools.joptPool };
      for (i = 0; i < res.pats.length; i++) { var ids = patIds(PATS[res.pats[i]], ctx); newSets.push(normalizeSet(ids)); for (var q = 0; q < ids.length; q++) used[ids[q]] = 1; }
    }
    if (opts.single && newSets.length > 1) {   // gentle: only the best single set
      newSets.sort(function (a, b) { return setValue(b) - setValue(a); });
      newSets = newSets.slice(0, 1); used = {}; newSets[0].forEach(function (id) { used[id] = 1; });
      if (!melded && setValue(newSets[0]) < 30) newSets = [];
    }
    if (!melded) {
      if (!newSets.length) return null;
      var pts = 0; for (i = 0; i < newSets.length; i++) pts += setValue(newSets[i]);
      if (pts < 30) return null;
      return { table: table.map(function (s) { return s.slice(); }).concat(newSets), played: Object.keys(used).map(Number) };
    }
    var leftover = rack.filter(function (id) { return !used[id]; });
    var lo = layOff(table.concat(newSets), leftover, !!opts.layJokers, opts.single ? 1 : null);
    var played = Object.keys(used).map(Number).concat(lo.laid);
    if (!played.length) return null;
    return { table: lo.table, played: played };
  }

  function nearLive(table, rack) {   // sharp's limited sight: sets with a tile close to one of the rack tiles
    var near = [];
    for (var i = 0; i < table.length; i++) {
      var hit = false;
      for (var j = 0; j < table[i].length && !hit; j++) {
        var a = TILES[table[i][j]]; if (a.joker) continue;
        for (var k = 0; k < rack.length; k++) { var b = TILES[rack[k]]; if (b.joker) continue; if (a.n === b.n || (a.c === b.c && Math.abs(a.n - b.n) <= 2)) { hit = true; break; } }
      }
      near.push(hit);
    }
    return near;
  }

  /** the full search. Returns {table, played} | null | "budget" */
  function fullPlan(table, rack, melded, L) {
    var deadline = Date.now() + (L.ms || 3000), live = [], frozen = [], i, j;
    if (!melded) return simplePlan(table, rack, melded, L);   // the table is untouchable before the opening meld
    var near = L.local ? nearLive(table, rack) : null;
    for (i = 0; i < table.length; i++) {
      var hasJoker = false; for (j = 0; j < table[i].length; j++) if (TILES[table[i][j]].joker) hasJoker = true;
      var freeze = (!L.jokerSwap && hasJoker) || (near && !near[i]);
      (freeze ? frozen : live).push(table[i]);
    }
    var liveFlat = flat(live), keep = keepMap(live);
    var combos = L.jokerSwap ? forcedCombos(live, rack, L) : [{ pinned: {}, forced: {} }];
    var best = null, bestScore = NEG;
    for (var ci = 0; ci < combos.length; ci++) {
      var combo = combos[ci], forcedCopy = { _taken: {} };
      for (var f in combo.forced) forcedCopy[f] = combo.forced[f];
      var inp = buildInput(live, rack, true, L, { pinned: combo.pinned, forced: forcedCopy });
      // weight of the forced replacement tiles (they are required now, but they are still rack tiles being played)
      var base = 0; for (var rid in forcedCopy._taken) { var rt = TILES[rid]; base += L.countMajor ? 4096 + rt.n : rt.n * 4096 + 64; }
      var res;
      try { res = runDP(Object.assign(copyInput(inp), { keep: keep, budget: L.budget, deadline: deadline })); } catch (e) { if (e === BUDGET) return "budget"; throw e; }
      if (!res) continue;
      if (res.score + base > bestScore) { bestScore = res.score + base; best = { res: res, inp: inp }; }
    }
    if (!best) return null;
    var pools = clonePools(best.inp), sets = [];
    for (i = 0; i < best.res.pats.length; i++) sets.push(patIds(PATS[best.res.pats[i]], pools));
    sets = mergeRuns(sets.map(normalizeSet), live);
    // keep untouched sets where they were, then the new ones, then the frozen ones in their old places
    var pool = {}; for (i = 0; i < sets.length; i++) { var sg = sigOf(sets[i]); (pool[sg] = pool[sg] || []).push(sets[i]); }
    var out = [], extra = [];
    for (i = 0; i < table.length; i++) {
      if (frozen.indexOf(table[i]) >= 0) { out.push(table[i].slice()); continue; }
      var sg2 = sigOf(table[i]);
      if (pool[sg2] && pool[sg2].length) out.push(pool[sg2].pop()); else out.push(null);
    }
    for (var k in pool) for (var m = 0; m < pool[k].length; m++) extra.push(pool[k][m]);
    var ei = 0, final = [];
    for (i = 0; i < out.length; i++) { if (out[i]) final.push(out[i]); else if (ei < extra.length) final.push(extra[ei++]); }
    while (ei < extra.length) final.push(extra[ei++]);
    var onT = {}; flat(table).forEach(function (id) { onT[id] = 1; });
    var played = flat(final).filter(function (id) { return !onT[id]; });
    if (!played.length) return null;
    void liveFlat;
    return { table: final, played: played };
  }

  var NO_PLAY = { play: false };
  /**
   * planTurn(table, rack, melded, level, rng) -> {play:true, table, played, points} | {play:false}
   * `table`/`rack` are not modified. The result always passes validateTurn.
   */
  function planTurn(table, rack, melded, level, rng) {
    var L = LEVELS[level] || LEVELS.casual; rng = rng || Math.random;
    if (!rack.length) return NO_PLAY;
    if (L.miss && rng() < L.miss) return NO_PLAY;
    var plan = null, base = null;
    if (L.full && melded) {
      base = simplePlan(table, rack, melded, L, {});
      var fp = fullPlan(table, rack, melded, L);
      // an extreme late position (a 25+ tile rack on a crowded table) can outrun the exact search: look at the sets near the rack instead
      if (fp === "budget" && !L.local) fp = fullPlan(table, rack, melded, Object.assign({}, L, { local: true, ms: 1500 }));
      plan = (fp === "budget" || !fp) ? base : fp;
      if (fp && fp !== "budget" && base) {   // never worse than the simple plan
        if (playScore(base.played, L) > playScore(fp.played, L)) plan = base;
      }
    } else {
      plan = simplePlan(table, rack, melded, L, { single: !!L.single, layJokers: false });   // (also the opening meld of every level)
    }
    if (!plan || !plan.played.length) return NO_PLAY;
    var played = plan.played, playedSet = {}; played.forEach(function (id) { playedSet[id] = 1; });
    var newRack = rack.filter(function (id) { return !playedSet[id]; });
    var v = validateTurn(table, rack, plan.table, newRack, melded);
    if (!v.ok) {
      if (typeof console !== "undefined" && console.warn) console.warn("[rummikub] planner produced an invalid play (" + v.error + ") — drawing instead");
      return { play: false, rejected: v.error };
    }
    return { play: true, table: plan.table, played: v.played, points: rackValue(v.played), meldPoints: v.meldPoints };
  }
  function playScore(played, L) { var s = 0; for (var i = 0; i < played.length; i++) s += L.countMajor ? 4096 + (TILES[played[i]].joker ? 30 : TILES[played[i]].n) : tileValue(played[i]) * 4096 + 64; return s; }

  // ── a whole game, headless (tests, strength measurement, the hint of "autoResolve") ──
  /** playGame({n, levels:[...], seed, maxTurns, check}) -> {winner, scores, turns, finish:"empty"|"blocked", ...}; check = verify every move */
  function playGame(o) {
    var n = o.n || 2, rng = mulberry32(o.seed == null ? 1 : o.seed), d = deal(n, rng), racks = d.racks, pool = d.pool, table = [], melded = [], i;
    for (i = 0; i < n; i++) melded.push(false);
    var turn = 0, passes = 0, turns = 0, maxTurns = o.maxTurns || 600, aiRng = mulberry32((o.seed || 1) * 7919 + 13), log = [];
    var winner = -2, finish = "";
    while (turns < maxTurns) {
      turns++;
      var level = (o.levels && o.levels[turn]) || "casual";
      var plan = planTurn(table, racks[turn], melded[turn], level, aiRng);
      if (plan.play) {
        var played = {}; plan.played.forEach(function (id) { played[id] = 1; });
        var newRack = racks[turn].filter(function (id) { return !played[id]; });
        if (o.check) {
          var v = validateTurn(table, racks[turn], plan.table, newRack, melded[turn]);
          if (!v.ok) throw new Error("illegal play by " + level + " on turn " + turns + ": " + v.error);
        }
        table = plan.table; racks[turn] = newRack; melded[turn] = true; passes = 0;
        if (o.log) log.push({ turn: turns, p: turn, played: plan.played.length });
        if (!newRack.length) { winner = turn; finish = "empty"; break; }
      } else if (pool.length) { racks[turn].push(pool.shift()); passes = 0; }
      else { passes++; if (passes >= n) { winner = blockedWinner(racks); finish = "blocked"; break; } }
      if (o.check) {
        var cnt = flat(table).length + pool.length; for (i = 0; i < n; i++) cnt += racks[i].length;
        if (cnt !== NTILES) throw new Error("tile count drifted to " + cnt);
        for (i = 0; i < table.length; i++) if (!analyze(table[i])) throw new Error("invalid set left on the table");
      }
      turn = (turn + 1) % n;
    }
    if (winner === -2) { winner = blockedWinner(racks); finish = "turn-cap"; }
    return { winner: winner, scores: scoreGame(racks, winner), turns: turns, finish: finish, racks: racks.map(rackValue), poolLeft: pool.length, log: log };
  }

  var API = {
    TILES: TILES, NTILES: NTILES, JOKER_VALUE: JOKER_VALUE, COLOUR_NAMES: COLOUR_NAMES, LEVELS: LEVELS, LEVEL_KEYS: LEVEL_KEYS, PATTERN_COUNT: PATS.length,
    tileValue: tileValue, rackValue: rackValue, label: label, mulberry32: mulberry32, newDeck: newDeck, shuffle: shuffle, deal: deal,
    analyze: analyze, isValidSet: isValidSet, setValue: setValue, setKind: setKind, normalizeSet: normalizeSet, repTypes: repTypes, sigOf: sigOf, flat: flat,
    validateTurn: validateTurn, scoreGame: scoreGame, blockedWinner: blockedWinner, planTurn: planTurn, layOff: layOff, playGame: playGame,
    _runDP: runDP, _PATS: PATS,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  var g = root || (typeof self !== "undefined" ? self : this);
  g.FFG = g.FFG || {}; g.FFG.sim = g.FFG.sim || {}; g.FFG.sim.RummikubEngine = API;
})(typeof globalThis !== "undefined" ? globalThis : (typeof self !== "undefined" ? self : this));
