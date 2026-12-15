/**
 * FFG runtime — sim/backgammon_engine.js   (classic script: works in a page, a Web Worker, and node)
 *
 * Backgammon rules + a heuristic / 2-ply expectimax AI. One source of truth for the game, the hint
 * button, the worker and the tests.
 *
 * State: { p:Int8Array(24), bar:[w,b], off:[w,b] }   (side index 0 = White, 1 = Black)
 *   p[i] > 0 = that many White checkers, p[i] < 0 = Black. White moves high index -> low (i-d),
 *   home = 0..5, enters from the bar on 24-d, bears off past index 0. Black moves low -> high (i+d),
 *   home = 18..23, enters on d-1, bears off past index 23.
 * Side: W = 1, B = -1.
 *
 * Move (one die): { from, to, die, hit }  from = point index or BAR (-1); to = point index or OFF (-2).
 * Turn: an array of Moves using the roll. Rules enforced: forced bar entry, hitting a lone blot,
 * no landing on 2+ enemy checkers, bear-off only when all fifteen are home (exact die, or a larger
 * die from the highest occupied point), doubles = four moves, the player MUST use as many dice as
 * possible, and if only one die can be played it must be the higher one when both could be.
 *
 * Point numbers for notation are the mover's own (24 = your back point, 1 = your last home point).
 */
(function (root) {
  "use strict";

  var W = 1, B = -1, BAR = -1, OFF = -2;
  var si = function (side) { return side === W ? 0 : 1; };

  function newState() {
    var p = new Int8Array(24);
    p[0] = -2; p[5] = 5; p[7] = 3; p[11] = -5; p[12] = 5; p[16] = -3; p[18] = -5; p[23] = 2;
    return { p: p, bar: [0, 0], off: [0, 0] };
  }
  function clone(s) { return { p: Int8Array.from(s.p), bar: [s.bar[0], s.bar[1]], off: [s.off[0], s.off[1]] }; }
  function keyOf(s) { return Array.prototype.join.call(s.p, ",") + "|" + s.bar[0] + "," + s.bar[1] + "|" + s.off[0] + "," + s.off[1]; }
  function fromArrays(pts, bar, off) { return { p: Int8Array.from(pts), bar: (bar || [0, 0]).slice(), off: (off || [0, 0]).slice() }; }
  function count(s, side) { var n = s.bar[si(side)] + s.off[si(side)]; for (var i = 0; i < 24; i++) if (s.p[i] * side > 0) n += Math.abs(s.p[i]); return n; }

  function allHome(s, side) {
    if (s.bar[si(side)] > 0) return false;
    var i;
    if (side === W) { for (i = 6; i < 24; i++) if (s.p[i] > 0) return false; }
    else { for (i = 0; i < 18; i++) if (s.p[i] < 0) return false; }
    return true;
  }
  // is there one of my checkers further from bearing off than point i?
  function farther(s, side, i) {
    var j;
    if (side === W) { for (j = i + 1; j <= 5; j++) if (s.p[j] > 0) return true; }
    else { for (j = 18; j < i; j++) if (s.p[j] < 0) return true; }
    return false;
  }

  /** every legal single-die move for `side` with die value d */
  function singleMoves(s, side, d) {
    var out = [], i, t;
    if (s.bar[si(side)] > 0) {
      t = side === W ? 24 - d : d - 1;
      if (s.p[t] * side >= -1) out.push({ from: BAR, to: t, die: d, hit: s.p[t] * side === -1 });
      return out;
    }
    var home = allHome(s, side);
    for (i = 0; i < 24; i++) {
      if (s.p[i] * side < 1) continue;
      t = side === W ? i - d : i + d;
      if (t >= 0 && t <= 23) { if (s.p[t] * side >= -1) out.push({ from: i, to: t, die: d, hit: s.p[t] * side === -1 }); }
      else if (home) {
        var exact = side === W ? (i - d === -1) : (i + d === 24);
        if (exact || !farther(s, side, i)) out.push({ from: i, to: OFF, die: d, hit: false });
      }
    }
    return out;
  }
  /** apply one move in place */
  function apply(s, side, m) {
    if (m.from === BAR) s.bar[si(side)]--; else s.p[m.from] -= side;
    if (m.to === OFF) { s.off[si(side)]++; return; }
    if (m.hit) { s.p[m.to] = 0; s.bar[si(-side)]++; }
    s.p[m.to] += side;
  }
  function diceList(dice) { return dice[0] === dice[1] ? [dice[0], dice[0], dice[0], dice[0]] : [dice[0], dice[1]]; }
  function without(dl, d) { var a = dl.slice(); a.splice(a.indexOf(d), 1); return a; }

  // most dice that can still be played from here
  function maxDepth(s, side, dl) {
    if (!dl.length) return 0;
    var best = 0, seen = {}, k, ms, j, ns, sub;
    for (k = 0; k < dl.length; k++) {
      var d = dl[k]; if (seen[d]) continue; seen[d] = 1;
      ms = singleMoves(s, side, d);
      for (j = 0; j < ms.length; j++) {
        ns = clone(s); apply(ns, side, ms[j]);
        sub = 1 + maxDepth(ns, side, without(dl, d));
        if (sub > best) best = sub;
        if (best >= dl.length) return best;
      }
    }
    return best;
  }

  /** a turn in progress: what may be played next. dl = dice still unused, total = dice in the full roll (non-double: roll as given) */
  function nextMoves(s, side, dl, roll) {
    var full = maxDepth(s, side, dl);
    if (full === 0) return [];
    var out = [], seen = {}, k, ms, j, ns;
    for (k = 0; k < dl.length; k++) {
      var d = dl[k]; if (seen[d]) continue; seen[d] = 1;
      ms = singleMoves(s, side, d);
      for (j = 0; j < ms.length; j++) {
        ns = clone(s); apply(ns, side, ms[j]);
        if (1 + maxDepth(ns, side, without(dl, d)) === full) out.push(ms[j]);
      }
    }
    // only one die can be played this turn: it must be the higher if that one is playable
    if (full === 1 && roll && roll[0] !== roll[1] && dl.length === 2) {
      var hi = Math.max(roll[0], roll[1]);
      if (out.some(function (m) { return m.die === hi; })) out = out.filter(function (m) { return m.die === hi; });
    }
    return out;
  }
  function hasMoves(s, side, dice) { return nextMoves(s, side, diceList(dice), dice).length > 0; }

  /** every distinct full turn (deduplicated by resulting position): [{moves, state}] */
  function turns(s, side, dice, dlOverride) {
    var dl0 = dlOverride || diceList(dice), frontier = [{ s: s, dl: dl0, moves: [] }], best = null, depth = 0;
    var full = maxDepth(s, side, dl0);
    if (full === 0) return [];
    while (depth < full) {
      var next = {}, list = [];
      for (var f = 0; f < frontier.length; f++) {
        var node = frontier[f], cand = depth === 0 ? nextMoves(node.s, side, node.dl, dice) : nextFrom(node.s, side, node.dl, full - depth);
        for (var j = 0; j < cand.length; j++) {
          var ns = clone(node.s); apply(ns, side, cand[j]);
          var rem = without(node.dl, cand[j].die), key = keyOf(ns) + "#" + rem.join("");
          if (!next[key]) { next[key] = 1; list.push({ s: ns, dl: rem, moves: node.moves.concat([cand[j]]) }); }
        }
      }
      frontier = list; depth++;
    }
    // final dedupe by position
    var res = [], seen = {};
    for (var i = 0; i < frontier.length; i++) { var k2 = keyOf(frontier[i].s); if (seen[k2]) continue; seen[k2] = 1; res.push({ moves: frontier[i].moves, state: frontier[i].s }); }
    return res;
  }
  // moves that still allow `need` more dice to be played
  function nextFrom(s, side, dl, need) {
    var out = [], seen = {}, k, ms, j, ns;
    for (k = 0; k < dl.length; k++) {
      var d = dl[k]; if (seen[d]) continue; seen[d] = 1;
      ms = singleMoves(s, side, d);
      for (j = 0; j < ms.length; j++) {
        ns = clone(s); apply(ns, side, ms[j]);
        if (1 + maxDepth(ns, side, without(dl, d)) >= need) out.push(ms[j]);
      }
    }
    return out;
  }

  // ── results / scoring ───────────────────────────────────────────────────────
  /** null while the game is on; else {winner, kind:1|2|3 (single/gammon/backgammon), loser} */
  function result(s) {
    var win = s.off[0] === 15 ? W : (s.off[1] === 15 ? B : 0);
    if (!win) return null;
    var lose = -win, kind = 1;
    if (s.off[si(lose)] === 0) {
      kind = 2;
      var i, inHome = s.bar[si(lose)] > 0;
      if (win === W) { for (i = 0; i < 6; i++) if (s.p[i] < 0) inHome = true; }
      else { for (i = 18; i < 24; i++) if (s.p[i] > 0) inHome = true; }
      if (inHome) kind = 3;
    }
    return { winner: win, loser: lose, kind: kind };
  }

  // ── notation ────────────────────────────────────────────────────────────────
  function ptNum(side, i) { return i === BAR ? "bar" : i === OFF ? "off" : String(side === W ? i + 1 : 24 - i); }
  /** "24/18 13/11*" — consecutive steps of one checker are chained ("24/20/14*") */
  function notate(side, moves) {
    var parts = [], i, m, last = null;
    for (i = 0; i < moves.length; i++) {
      m = moves[i];
      var seg = ptNum(side, m.from) + "/" + ptNum(side, m.to) + (m.hit ? "*" : "");
      var tgt = last && parts.length ? parts[parts.length - 1] : null;
      if (tgt && last.to === m.from && m.from !== BAR) { tgt.txt += "/" + ptNum(side, m.to) + (m.hit ? "*" : ""); tgt.to = m.to; last = tgt; }
      else { var o = { txt: seg, to: m.to }; parts.push(o); last = o; }
    }
    // merge identical pieces: "13/11 13/11" -> "13/11(2)"
    var counts = {}, order = [];
    parts.forEach(function (p) { if (!counts[p.txt]) { counts[p.txt] = 0; order.push(p.txt); } counts[p.txt]++; });
    return order.map(function (t) { return counts[t] > 1 ? t + "(" + counts[t] + ")" : t; }).join(" ") || "no move";
  }
  function sameMove(a, b) { return a.from === b.from && a.to === b.to && a.die === b.die; }

  // ── evaluation ──────────────────────────────────────────────────────────────
  function pips(s, side) {
    var n = s.bar[si(side)] * 25, i, c;
    for (i = 0; i < 24; i++) { c = s.p[i] * side; if (c > 0) n += c * (side === W ? i + 1 : 24 - i); }
    return n;
  }
  function contact(s) {
    // White moves down, Black moves up: contact lasts while some White checker sits above (higher index than) a Black one, or anyone is on the bar
    if (s.bar[0] || s.bar[1]) return true;
    var i, maxW = -1, minBb = 99;
    for (i = 0; i < 24; i++) { if (s.p[i] > 0 && i > maxW) maxW = i; if (s.p[i] < 0 && i < minBb) minBb = i; }
    return maxW > minBb;
  }
  // number of the 36 rolls with which `hitter` can hit a checker of the other side standing alone on point i
  function shots(s, owner, i) {
    var hitter = -owner, rolls = 0, d1, d2;
    var dist = [];   // hitter's distances to the target
    var hbar = s.bar[si(hitter)] > 0, j;
    if (hbar) {
      var e = hitter === W ? 24 - i : i + 1;    // die needed to enter exactly on i
      if (e >= 1 && e <= 6) dist.push(e);
      // entering elsewhere then continuing
      for (var d = 1; d <= 6; d++) { var t = hitter === W ? 24 - d : d - 1; if (s.p[t] * hitter >= -1 && s.p[t] * owner < 2) { var rest = hitter === W ? t - i : i - t; if (rest >= 1 && rest <= 6 && s.bar[si(hitter)] === 1) dist.push(d * 10 + rest); } }
    } else {
      for (j = 0; j < 24; j++) { if (s.p[j] * hitter > 0) { var dd = hitter === W ? j - i : i - j; if (dd >= 1 && dd <= 24) dist.push(dd); } }
    }
    if (!dist.length) return 0;
    var open = function (pt) { return s.p[pt] * owner < 2; };   // can the hitter land on pt?
    var stepPt = function (from, k) { return hitter === W ? from - k : from + k; };
    var from0 = function (dd) { return hitter === W ? i + dd : i - dd; };
    for (d1 = 1; d1 <= 6; d1++) for (d2 = 1; d2 <= 6; d2++) {
      var hit = false;
      for (var q = 0; q < dist.length && !hit; q++) {
        var D = dist[q];
        if (hbar) {
          if (D <= 6) { if (D === d1 || D === d2) hit = true; }
          else { var ent = (D / 10) | 0, rst = D % 10; if ((ent === d1 && rst === d2) || (ent === d2 && rst === d1)) hit = true; }
          continue;
        }
        if (s.bar[si(hitter)] > 0) continue;
        if (D === d1 || D === d2) { hit = true; break; }
        var fp = from0(D);
        if (d1 === d2) { for (var k = 2; k <= 4; k++) { if (D === d1 * k) { var okp = true; for (var m = 1; m < k; m++) if (!open(stepPt(fp, d1 * m))) { okp = false; break; } if (okp) hit = true; } } }
        else if (D === d1 + d2) { if (open(stepPt(fp, d1)) || open(stepPt(fp, d2))) hit = true; }
      }
      if (hit) rolls++;
    }
    return rolls;
  }
  /** static evaluation from `side`'s point of view; larger = better for `side` (≈ pips) */
  function evaluate(s, side) {
    var opp = -side, me = si(side), op = si(opp);
    var myPips = pips(s, side), opPips = pips(s, opp);
    var score = (opPips - myPips);
    if (!contact(s)) {    // pure race: bear off efficiently
      score += (s.off[me] - s.off[op]) * 6;
      var wasteMe = 0, wasteOp = 0;
      for (var q = 0; q < 24; q++) { var cc = s.p[q] * side; if (cc > 1) wasteMe += (cc - 1) * 0.5; var co = s.p[q] * opp; if (co > 1) wasteOp += (co - 1) * 0.5; }
      return score - wasteMe + wasteOp;
    }
    var i, c, rel;
    var myMade = 0, run = 0, bestRun = 0, oRun = 0, oBest = 0;
    for (i = 0; i < 24; i++) {
      c = s.p[i] * side; rel = side === W ? i : 23 - i;   // rel 0..5 = my home board, 18..23 = opp home (my start)
      if (c >= 2) {
        myMade++;
        score += 3 + (rel <= 5 ? 3 : 0) + (rel === 4 || rel === 5 || rel === 6 ? 2 : 0) + (rel >= 18 ? 1.5 : 0);   // made points, esp. 5/4/bar points; anchors
        if (c > 4) score -= (c - 4) * 1.5;   // heavy stacks
        run++; if (run > bestRun) bestRun = run;
      } else run = 0;
      var oc = s.p[i] * opp;
      if (oc >= 2) { oRun++; if (oRun > oBest) oBest = oRun; } else oRun = 0;
      if (c === 1) {   // my blot: how likely is it to be hit and how much does it cost
        var sh = shots(s, side, i), cost = (side === W ? i + 1 : 24 - i) + 10 + (rel <= 5 ? 6 : 0);   // pips lost + tempo
        score -= (sh / 36) * cost * 1.15;
      } else if (oc === 1) {   // an enemy blot in my sights
        var sh2 = shots(s, opp, i);
        score += (sh2 / 36) * ((side === W ? 24 - i : i + 1) + 8) * 0.55;
      }
    }
    score += bestRun * bestRun * 1.4;       // primes
    score -= oBest * oBest * 1.1;           // being primed
    score -= s.bar[me] * 14; score += s.bar[op] * 10;
    // opponent on the bar facing a strong home board
    if (s.bar[op] > 0) { var closed = 0; for (i = 0; i < 6; i++) if (s.p[side === W ? i : 23 - i] * side >= 2) closed++; score += closed * 2.5; }
    if (s.bar[me] > 0) { var closedO = 0; for (i = 0; i < 6; i++) if (s.p[opp === W ? i : 23 - i] * opp >= 2) closedO++; score -= closedO * 2.5; }
    score += (s.off[me] - s.off[op]) * 4;
    return score;
  }

  // ── AI ──────────────────────────────────────────────────────────────────────
  var ROLLS = [];
  for (var a = 1; a <= 6; a++) for (var b = a; b <= 6; b++) ROLLS.push({ dice: [a, b], w: a === b ? 1 : 2 });
  var LEVELS = {
    gentle: { noise: 22, pickWithin: 38, random: 0.22, ply: 0, top: 0 },
    casual: { noise: 9, pickWithin: 12, random: 0.04, ply: 0, top: 0 },
    sharp:  { noise: 4, pickWithin: 2, random: 0, ply: 2, top: 5 },
    expert: { noise: 0, pickWithin: 0, random: 0, ply: 2, top: 20 },
  };
  var LEVEL_ORDER = ["gentle", "casual", "sharp", "expert"];
  function randn() { return (Math.random() + Math.random() + Math.random() - 1.5) * 1.6; }

  // average over the opponent's 21 distinct rolls of the best score they can reach, seen from `side`
  function twoPly(s, side) {
    var total = 0, wsum = 0, opp = -side;
    for (var r = 0; r < ROLLS.length; r++) {
      var ts = turns(s, opp, ROLLS[r].dice), best = -1e9;
      if (!ts.length) best = -evaluate(s, opp);
      else for (var t = 0; t < ts.length; t++) { var v = evaluate(ts[t].state, opp); if (v > best) best = v; }
      total += (-best) * ROLLS[r].w; wsum += ROLLS[r].w;
    }
    return total / wsum;
  }
  /** choose a full turn for `side`. Returns {moves, score, count} (moves = [] when nothing can be played) */
  function chooseTurn(s, side, dice, level, opt) {
    opt = opt || {};
    var L = typeof level === "string" ? (LEVELS[level] || LEVELS.casual) : (level || LEVELS.casual);
    var ts = turns(s, side, dice, opt.dl);
    if (!ts.length) return { moves: [], score: 0, count: 0 };
    var scored = ts.map(function (t) { return { t: t, v: evaluate(t.state, side), r: result(t.state) }; });
    scored.forEach(function (x) { if (x.r && x.r.winner === side) x.v += 10000 * x.r.kind; });
    scored.sort(function (a, b) { return b.v - a.v; });
    if (L.random && Math.random() < L.random) { var rr = ts[(Math.random() * ts.length) | 0]; return { moves: rr.moves, score: 0, count: ts.length }; }
    if (L.ply >= 2 && scored.length > 1 && !(scored[0].r)) {
      var n = Math.min(scored.length, L.top || 8);
      for (var i = 0; i < n; i++) { if (scored[i].r) continue; scored[i].v2 = twoPly(scored[i].t.state, side) * 0.8 + scored[i].v * 0.2; }
      var top = scored.slice(0, n).filter(function (x) { return x.v2 != null; });
      top.sort(function (a, b) { return b.v2 - a.v2; });
      for (var k = 0; k < top.length; k++) top[k].v = top[k].v2 + (L.noise ? randn() * L.noise : 0);
      top.sort(function (a, b) { return b.v - a.v; });
      return { moves: top[0].t.moves, score: top[0].v, count: ts.length };
    }
    if (L.noise) scored.forEach(function (x) { x.v += randn() * L.noise; });
    scored.sort(function (a, b) { return b.v - a.v; });
    return { moves: scored[0].t.moves, score: scored[0].v, count: ts.length };
  }

  // ── doubling cube ───────────────────────────────────────────────────────────
  /** rough probability that `side` wins from here (side NOT yet on roll is irrelevant: it is a static estimate) */
  function winProb(s, side) {
    var opp = -side, myP = pips(s, side), opP = pips(s, opp);
    if (!contact(s)) {
      // race: lead as a share of the pip count (Thorp-like). ~ +8% lead = a 70-75% favourite
      var lead = (opP - myP) / Math.max(10, myP);
      var p = 1 / (1 + Math.exp(-lead * 9));
      return Math.max(0.01, Math.min(0.99, p));
    }
    var d = (evaluate(s, side) - evaluate(s, opp)) / 2;   // evaluate() counts the pip lead twice (once per side): halve the difference
    return Math.max(0.03, Math.min(0.97, 1 / (1 + Math.exp(-d / 30))));
  }
  /** should the computer (`side`, on roll, before rolling) offer the cube? */
  function shouldDouble(s, side, cube) {
    var p = winProb(s, side), noRace = contact(s);
    if (cube.owner !== null && cube.owner !== side) return false;
    if (cube.value >= 64) return false;
    return p >= (noRace ? 0.74 : 0.76) && p < 0.92;
  }
  /** should the computer (`side`) take a double? (take point ≈ 25%) */
  function shouldTake(s, side) { return winProb(s, side) >= 0.26; }

  // ── a plain random roll and a seeded one (for the tests) ────────────────────
  function rollDie(rand) { return 1 + Math.floor((rand || Math.random)() * 6); }
  function rollDice(rand) { return [rollDie(rand), rollDie(rand)]; }

  var API = {
    W: W, B: B, BAR: BAR, OFF: OFF, LEVELS: LEVELS, LEVEL_ORDER: LEVEL_ORDER,
    newState: newState, clone: clone, keyOf: keyOf, fromArrays: fromArrays, count: count, allHome: allHome,
    singleMoves: singleMoves, apply: apply, diceList: diceList, maxDepth: maxDepth, nextMoves: nextMoves, hasMoves: hasMoves, turns: turns,
    result: result, notate: notate, ptNum: ptNum, sameMove: sameMove, pips: pips, contact: contact, shots: shots, evaluate: evaluate,
    chooseTurn: chooseTurn, winProb: winProb, shouldDouble: shouldDouble, shouldTake: shouldTake, rollDie: rollDie, rollDice: rollDice, ROLLS: ROLLS,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  var g = root || (typeof self !== "undefined" ? self : this);
  g.FFG = g.FFG || {}; g.FFG.sim = g.FFG.sim || {}; g.FFG.sim.BackgammonEngine = API;
})(typeof globalThis !== "undefined" ? globalThis : (typeof self !== "undefined" ? self : this));
