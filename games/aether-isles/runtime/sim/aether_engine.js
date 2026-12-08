/**
 * FFG runtime - sim/aether_engine.js   (classic script: works in a page, a Web Worker and node)
 *
 * AETHER ISLES rules engine: a Catan-style hex resource / trade / build game on floating sky isles.
 * One source of truth for the game, the AI, the hint button, the worker, online replay and the tests.
 * No THREE, no DOM. The state is plain JSON (safe to clone / postMessage / save); the board is a pure function of
 * state.seed (boardFor) and is NOT inside the state.
 *
 * RULES (designed in DESIGN.md + 06_AETHER_SPECIAL_CARDS.md, scaled to a win at WIN = 8 stars)
 *  - 19 isles (radius-2 hex), 18 number tokens (no two 6/8 side by side), one Aether Rift (desert). 9 skyports.
 *  - Setup: snake draft, 2 outposts + 2 bridges each; the SECOND outpost pays one card per adjacent isle.
 *  - Turn: [round-start: a new AETHER CURRENT] -> (play a Relic) -> roll 2d6 -> produce / 7 -> trade + build -> end turn.
 *  - Production: outpost 1, citadel 2. The bank holds 20 of each resource; a shortage pays nobody if 2+ players are
 *    owed, or the remainder if one player is owed (Catan rule).
 *  - A 7: everyone holding more than 7 cards discards half (rounded down); the roller moves the STORM SPIRIT to another
 *    isle (it blocks that isle) and then either PROVOKES (steals 1 random card from a rival there) or APPEASES (pays 1
 *    card, the spirit is sent to the Rift, and - unless you are the sole leader - you draw a free Relic).
 *  - Aether Currents (one per round, round 1 is always Calm): Calm, Tailwind (+1 on the scarcest good), Trade Wind
 *    (bank/port trades cost 1 less, min 2), Crosswind (one free 1:1 swap with the bank each turn), Surge (2 glowing
 *    isles pay double), Doldrums (the sole leader produces 1 less per outpost).
 *  - Relics (20-card deck, 1 Relic per turn, never the turn it was bought): Storm-Ward (move the spirit + steal;
 *    3 played = Storm Warden +2 stars, strictly more steals it), Skybridge (2 free bridges), Bounty (any 2 cards from
 *    the bank), Tithe (all of one good from every rival), Crown (secret +1 star).
 *  - Skyroad: longest bridge path >= 5 = +2 stars; an enemy outpost on a vertex breaks the path; ties keep the holder.
 *  - First to WIN stars ON THEIR OWN TURN wins.
 *
 * Randomness never lives inside apply(): every move that needs it carries it in mv.rng (made by genRng on the acting
 * client) so an online replay, an undo and a saved game stay identical.
 */
(function (root) {
  "use strict";
  var RES = ["lumber", "brick", "wool", "grain", "ore"];
  var COST = { road: { lumber: 1, brick: 1 }, settlement: { lumber: 1, brick: 1, wool: 1, grain: 1 }, city: { grain: 2, ore: 3 }, relic: { ore: 1, grain: 1, wool: 1 } };
  var WIN = 8, BANK_EACH = 20, LIMIT = { road: 15, settlement: 5, city: 4 }, HAND_LIMIT = 7, SKYROAD_MIN = 5, WARDEN_MIN = 3;
  var RELIC_TYPES = ["stormWard", "sigil", "leyLine", "bounty", "levy"];
  var RELIC_BAG = { stormWard: 10, sigil: 2, leyLine: 3, bounty: 3, levy: 2 };
  var CURRENTS = ["calm", "tailwind", "tradewind", "crosswind", "surge", "doldrums"];
  var LEVELS = { gentle: { label: "Gentle", cap: "Learning the isles" }, balanced: { label: "Balanced", cap: "A fair rival" }, fierce: { label: "Fierce", cap: "Plays to win" } };
  var LEVEL_ORDER = ["gentle", "balanced", "fierce"];
  var SQRT3 = Math.sqrt(3);

  function rng(seed) { var a = (seed >>> 0) || 1; return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function shuffle(arr, r) { var a = arr.slice(); for (var i = a.length - 1; i > 0; i--) { var j = (r() * (i + 1)) | 0; var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function pips(n) { return n ? 6 - Math.abs(7 - n) : 0; }
  function emptyHand() { return { lumber: 0, brick: 0, wool: 0, grain: 0, ore: 0 }; }
  function total(h) { var n = 0; for (var i = 0; i < 5; i++) n += h[RES[i]] || 0; return n; }
  function holds(h, bag) { for (var k in bag) if ((h[k] || 0) < bag[k]) return false; return true; }
  function bagN(b) { var n = 0; for (var k in b) n += b[k] | 0; return n; }

  /* ================================ BOARD (pure function of the seed) ================================ */
  var _boards = {};
  function boardFor(seed) { seed = (seed >>> 0) || 1; return _boards[seed] || (_boards[seed] = genBoard(seed)); }
  function genBoard(seed) {
    var r = rng(seed ^ 0xA37E1E5), coords = [];
    for (var q = -2; q <= 2; q++) for (var rr = Math.max(-2, -q - 2); rr <= Math.min(2, -q + 2); rr++) coords.push({ q: q, r: rr });
    var vmap = {}, verts = [], edges = [], emap = {};
    function vert(x, z) { var k = Math.round(x * 100) / 100 + "|" + Math.round(z * 100) / 100; if (vmap[k] == null) { vmap[k] = verts.length; verts.push({ id: verts.length, x: x, z: z, hexes: [], adj: [], edges: [] }); } return vmap[k]; }
    var hexes = coords.map(function (c, i) {
      var cx = 1.5 * c.q, cz = SQRT3 * (c.r + c.q / 2), cs = [];
      for (var k = 0; k < 6; k++) { var a = Math.PI / 3 * k; cs.push(vert(cx + Math.cos(a), cz + Math.sin(a))); }
      for (var e = 0; e < 6; e++) {
        var A = cs[e], B = cs[(e + 1) % 6], lo = Math.min(A, B), hi = Math.max(A, B), ek = lo + "-" + hi;
        if (emap[ek] == null) { emap[ek] = edges.length; edges.push({ id: edges.length, a: lo, b: hi, hexes: [] }); verts[A].adj.push(B); verts[B].adj.push(A); verts[A].edges.push(emap[ek]); verts[B].edges.push(emap[ek]); }
        edges[emap[ek]].hexes.push(i);
      }
      cs.forEach(function (v) { if (verts[v].hexes.indexOf(i) < 0) verts[v].hexes.push(i); });
      return { q: c.q, r: c.r, cx: cx, cz: cz, res: null, token: 0, corners: cs };
    });
    var hexAdj = hexes.map(function (h, i) { var out = []; hexes.forEach(function (g, j) { if (j === i) return; var sh = 0; g.corners.forEach(function (v) { if (h.corners.indexOf(v) >= 0) sh++; }); if (sh === 2) out.push(j); }); return out; });
    var TOK = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12], ok = false;
    function tokOk(i, t, strict) {
      for (var j = 0; j < hexAdj[i].length; j++) { var o = hexes[hexAdj[i][j]].token; if (!o) continue;
        if ((t === 6 || t === 8) && (o === 6 || o === 8)) return false;
        if (strict && (o === t || ((t === 2 || t === 12) && (o === 6 || o === 8)) || ((o === 2 || o === 12) && (t === 6 || t === 8)))) return false; }
      return true;
    }
    for (var attempt = 0; attempt < 400 && !ok; attempt++) {
      var bag = shuffle(["desert", "lumber", "lumber", "lumber", "lumber", "brick", "brick", "brick", "wool", "wool", "wool", "wool", "grain", "grain", "grain", "grain", "ore", "ore", "ore"], r), tk = shuffle(TOK, r);
      hexes.forEach(function (h, i) { h.res = bag[i] === "desert" ? null : bag[i]; h.token = 0; });
      var land = []; hexes.forEach(function (h, i) { if (h.res) land.push(i); });
      var steps = 0, strict = attempt < 300;
      (function place(k, left) {
        if (k === land.length) return true; if (++steps > 4000) return false;
        for (var q = 0; q < left.length; q++) {
          if (q > 0 && left[q] === left[q - 1]) continue; var t = left[q]; if (!tokOk(land[k], t, strict)) continue;
          hexes[land[k]].token = t; var rest = left.slice(0, q).concat(left.slice(q + 1));
          if (place(k + 1, rest)) return true; hexes[land[k]].token = 0;
        }
        return false;
      })(0, tk);
      ok = land.every(function (i) { return hexes[i].token; });
      if (ok) for (var v = 0; v < verts.length && ok; v++) { var p = 0; verts[v].hexes.forEach(function (h) { p += pips(hexes[h].token); }); if (p > 13) ok = false; }
    }
    // every isle of one kind must not form a 4-clump of the same resource: cheap check handled by retries above
    var rift = hexes.findIndex(function (h) { return !h.res; });
    var rim = edges.filter(function (e) { return e.hexes.length === 1; }).map(function (e) { var A = verts[e.a], B = verts[e.b]; e.mx = (A.x + B.x) / 2; e.mz = (A.z + B.z) / 2; return e; }).sort(function (x, y) { return Math.atan2(x.mz, x.mx) - Math.atan2(y.mz, y.mx); });
    var types = shuffle(["any", "any", "any", "any", "lumber", "brick", "wool", "grain", "ore"], r), pos = [0, 3, 6, 10, 13, 16, 20, 23, 26], ports = [], vport = verts.map(function () { return -1; });
    for (var pi = 0; pi < 9; pi++) { var e2 = rim[pos[pi] % rim.length]; ports.push({ id: pi, type: types[pi], ratio: types[pi] === "any" ? 3 : 2, edge: e2.id, vertices: [e2.a, e2.b], x: e2.mx, z: e2.mz }); vport[e2.a] = pi; vport[e2.b] = pi; }
    return { seed: seed, hexes: hexes, verts: verts, edges: edges, ports: ports, vport: vport, hexAdj: hexAdj, rift: rift };
  }

  /* ================================ STATE ================================ */
  /** cfg: {seed, n, seats:[{ai,level,name}], first?} */
  function newGame(cfg) {
    var n = cfg.n || (cfg.seats ? cfg.seats.length : 3), seed = (cfg.seed >>> 0) || 1, B = boardFor(seed);
    var first = cfg.first != null ? cfg.first : ((seed >>> 3) % n), order = [], i;
    for (i = 0; i < n; i++) order.push((first + i) % n);
    for (i = n - 1; i >= 0; i--) order.push((first + i) % n);
    var seats = [];
    for (i = 0; i < n; i++) { var s = (cfg.seats && cfg.seats[i]) || {}; seats.push({ ai: !!s.ai, level: s.level || "balanced", name: s.name || "Player " + (i + 1) }); }
    var bank = {}, hands = [], relics = [], played = [], used = [];
    RES.forEach(function (r) { bank[r] = BANK_EACH; });
    for (i = 0; i < n; i++) { hands.push(emptyHand()); relics.push([]); played.push({ stormWard: 0, sigil: 0, leyLine: 0, bounty: 0, levy: 0 }); }
    return {
      v: 1, seed: seed, n: n, seats: seats, first: first, phase: "setup", sub: "settle", winner: -1, end: null,
      setup: { order: order, idx: 0, pend: -1 }, cur: order[0], turn: 0, round: 0, current: { type: "calm" },
      hands: hands, bank: bank, bld: {}, roads: {}, spirit: B.rift, relics: relics, played: played, relicBag: clone(RELIC_BAG), relicId: 0,
      roadHolder: -1, wardenHolder: -1, roadLen: new Array(n).fill(0), rolled: false, roll: null, usedRelic: false, swapUsed: false,
      disc: {}, via: "seven", ret: "pre", free: 0, offer: null, offerCount: 0, stats: { rolls: 0, sevens: 0 },
    };
  }

  /* ================================ GEOMETRY QUERIES ================================ */
  function vertFree(S, B, v) { if (S.bld[v]) return false; var a = B.verts[v].adj; for (var i = 0; i < a.length; i++) if (S.bld[a[i]]) return false; return true; }
  function roadTouches(S, B, e, seat) {
    var E = B.edges[e], ends = [E.a, E.b];
    for (var k = 0; k < 2; k++) {
      var v = ends[k], b = S.bld[v];
      if (b) { if (b.seat === seat) return true; continue; }                      // an enemy outpost blocks the way through
      var ed = B.verts[v].edges; for (var j = 0; j < ed.length; j++) if (ed[j] !== e && S.roads[ed[j]] === seat) return true;
    }
    return false;
  }
  function seatRoadVerts(S, B, seat) { var set = {}; for (var e in S.roads) if (S.roads[e] === seat) { set[B.edges[e].a] = 1; set[B.edges[e].b] = 1; } return set; }
  function legalSettleVerts(S, seat, setup) {
    var B = boardFor(S.seed), out = [], rv = setup ? null : seatRoadVerts(S, B, seat);
    for (var v = 0; v < B.verts.length; v++) if (vertFree(S, B, v) && (setup || rv[v])) out.push(v);
    return out;
  }
  function legalRoadEdges(S, seat) { var B = boardFor(S.seed), out = []; for (var e = 0; e < B.edges.length; e++) if (S.roads[e] == null && roadTouches(S, B, e, seat)) out.push(e); return out; }
  function countOf(S, seat, kind) { var n = 0; for (var v in S.bld) if (S.bld[v].seat === seat && S.bld[v].kind === kind) n++; return n; }
  function roadCount(S, seat) { var n = 0; for (var e in S.roads) if (S.roads[e] === seat) n++; return n; }
  function legalCityVerts(S, seat) { var out = []; for (var v in S.bld) if (S.bld[v].seat === seat && S.bld[v].kind === "s") out.push(+v); return out; }

  /** longest simple path of `seat`'s bridges; an enemy outpost on a vertex stops the path there. */
  function longestRoad(S, seat) {
    var B = boardFor(S.seed), adj = {}, count = 0;
    for (var e in S.roads) if (S.roads[e] === seat) { var E = B.edges[e]; (adj[E.a] = adj[E.a] || []).push([+e, E.b]); (adj[E.b] = adj[E.b] || []).push([+e, E.a]); count++; }
    if (!count) return 0;
    var best = 0, used = {};
    function dfs(v, len) {
      if (len > best) best = len;
      var b = S.bld[v]; if (len > 0 && b && b.seat !== seat) return;       // arrived at an enemy outpost: cannot continue
      var l = adj[v] || [];
      for (var i = 0; i < l.length; i++) { if (used[l[i][0]]) continue; used[l[i][0]] = 1; dfs(l[i][1], len + 1); used[l[i][0]] = 0; }
    }
    for (var v in adj) dfs(+v, 0);
    return best;
  }
  function publicStars(S, seat) {
    var n = 0; for (var v in S.bld) if (S.bld[v].seat === seat) n += S.bld[v].kind === "c" ? 2 : 1;
    return n + (S.roadHolder === seat ? 2 : 0) + (S.wardenHolder === seat ? 2 : 0);
  }
  function totalStars(S, seat) { return publicStars(S, seat) + S.played[seat].sigil; }
  /** the sole leader on visible stars (>=3), else -1 */
  function leaderSeat(S) {
    var best = -1, bv = 2, tie = false;
    for (var s = 0; s < S.n; s++) { var p = publicStars(S, s); if (p > bv) { bv = p; best = s; tie = false; } else if (p === bv && best >= 0) tie = true; }
    return tie ? -1 : best;
  }
  function updateAwards(S, ev) {
    var i, lens = [], max = 0;
    for (i = 0; i < S.n; i++) { lens[i] = longestRoad(S, i); if (lens[i] > max) max = lens[i]; }
    S.roadLen = lens; var h = S.roadHolder, nh = h;
    if (max < SKYROAD_MIN) nh = -1;
    else { var c = []; for (i = 0; i < S.n; i++) if (lens[i] === max) c.push(i); nh = (h >= 0 && c.indexOf(h) >= 0) ? h : (c.length === 1 ? c[0] : -1); }
    if (nh !== h) { S.roadHolder = nh; ev.push({ k: "award", what: "road", seat: nh, from: h }); }
    var wh = S.wardenHolder, wc = wh >= 0 ? S.played[wh].stormWard : 0, bs = wh, bc = wc;
    for (i = 0; i < S.n; i++) if (S.played[i].stormWard >= WARDEN_MIN && S.played[i].stormWard > bc) { bc = S.played[i].stormWard; bs = i; }
    if (bc < WARDEN_MIN) bs = -1;
    if (bs !== wh) { S.wardenHolder = bs; ev.push({ k: "award", what: "warden", seat: bs, from: wh }); }
  }

  /* ================================ RULE HELPERS ================================ */
  function tradeRate(S, seat, give) {
    var B = boardFor(S.seed), rate = 4;
    for (var v in S.bld) if (S.bld[v].seat === seat) { var p = B.vport[v]; if (p >= 0) { var t = B.ports[p].type; if (t === give) rate = Math.min(rate, 2); else if (t === "any") rate = Math.min(rate, 3); } }
    if (S.current.type === "tradewind") rate = Math.max(2, rate - 1);
    return rate;
  }
  function hexProduces(S, hi) { return hi !== S.spirit && boardFor(S.seed).hexes[hi].res; }
  function pay(S, seat, cost) { var h = S.hands[seat]; for (var k in cost) { h[k] -= cost[k]; S.bank[k] += cost[k]; } }
  function canPay(S, seat, cost) { return holds(S.hands[seat], cost); }
  function pickCard(S, victim, u) { var h = S.hands[victim], t = total(h); if (!t) return null; var x = Math.min(t - 1, Math.floor(u * t)); for (var i = 0; i < 5; i++) { var c = h[RES[i]]; if (x < c) return RES[i]; x -= c; } return null; }
  function drawRelicType(S, u) { var t = 0; RELIC_TYPES.forEach(function (k) { t += S.relicBag[k]; }); if (!t) return null; var x = Math.min(t - 1, Math.floor(u * t)); for (var i = 0; i < RELIC_TYPES.length; i++) { var c = S.relicBag[RELIC_TYPES[i]]; if (x < c) return RELIC_TYPES[i]; x -= c; } return null; }
  function relicLeft(S) { var t = 0; RELIC_TYPES.forEach(function (k) { t += S.relicBag[k]; }); return t; }
  function spiritVictims(S, seat, hex) {
    var B = boardFor(S.seed), out = [];
    B.hexes[hex].corners.forEach(function (v) { var b = S.bld[v]; if (b && b.seat !== seat && total(S.hands[b.seat]) > 0 && out.indexOf(b.seat) < 0) out.push(b.seat); });
    return out;
  }
  function giveCard(S, seat, res, n, ev) { S.hands[seat][res] += n; S.bank[res] -= n; ev.push({ k: "gain", seat: seat, res: res, n: n }); }
  /** the Aether Current for a new round from two shipped uniforms */
  function makeCurrent(S, u1, u2) {
    var B = boardFor(S.seed), face = 1 + Math.floor(u1 * 6), t = CURRENTS[Math.min(5, face - 1)], c = { type: t };
    if (t === "tailwind") {
      var sup = {}, tot = 0; RES.forEach(function (r) { sup[r] = 0; });
      for (var v in S.bld) B.verts[v].hexes.forEach(function (hi) { var h = B.hexes[hi]; if (h.res) sup[h.res] += pips(h.token) * (S.bld[v].kind === "c" ? 2 : 1); });
      var w = RES.map(function (r) { var x = 1 / (1 + sup[r]); tot += x; return x; }), x2 = u2 * tot, i = 0;
      while (i < 4 && x2 >= w[i]) { x2 -= w[i]; i++; }
      c.res = RES[i];
    } else if (t === "surge") {
      var land = []; B.hexes.forEach(function (h, i) { if (h.res) land.push(i); });
      var a = land[Math.min(land.length - 1, Math.floor(u2 * land.length))], nb = B.hexAdj[a].filter(function (j) { return B.hexes[j].res; }), f = (u2 * 977) % 1;
      c.isles = [a, nb[Math.min(nb.length - 1, Math.floor(f * nb.length))]];
    } else if (t === "doldrums" && leaderSeat(S) < 0) c.type = "calm";
    return c;
  }

  /* ================================ MOVES ================================ */
  /** which random numbers a move needs: call on the ACTING client, then ship the result as mv.rng */
  function genRng(S, mv, rnd) {
    switch (mv.t) {
      case "roll": return { d: [1 + Math.floor(rnd() * 6), 1 + Math.floor(rnd() * 6)] };
      case "provoke": case "appease": case "buyRelic": return { u: rnd() };
      case "endTurn": { var nx = (S.cur + 1) % S.n; return nx === S.first ? { cur: [rnd(), rnd()] } : null; }
    }
    return null;
  }
  function err(m) { return { ok: false, err: m }; }

  /** apply one move. Returns {ok:true, ev:[...]} or {ok:false, err}. Mutates S only when ok. */
  function apply(S, mv) {
    var B = boardFor(S.seed), ev = [], seat = mv.seat, T = mv.t, i, r;
    if (S.phase === "over") return err("over");
    if (T === "resign") return doResign(S, seat, ev);
    // ---------- setup ----------
    if (S.phase === "setup") {
      if (seat !== S.cur) return err("not your turn");
      if (T === "setupSettle") {
        if (S.sub !== "settle" || !vertFree(S, B, mv.v)) return err("illegal outpost");
        S.bld[mv.v] = { seat: seat, kind: "s" }; S.setup.pend = mv.v; S.sub = "road"; ev.push({ k: "build", what: "settlement", seat: seat, v: mv.v });
        if (S.setup.idx >= S.n) B.verts[mv.v].hexes.forEach(function (hi) { var h = B.hexes[hi]; if (h.res && S.bank[h.res] > 0) giveCard(S, seat, h.res, 1, ev); });
        return { ok: true, ev: ev };
      }
      if (T === "setupRoad") {
        if (S.sub !== "road") return err("place an outpost first");
        var E = B.edges[mv.e]; if (!E || S.roads[mv.e] != null || (E.a !== S.setup.pend && E.b !== S.setup.pend)) return err("illegal bridge");
        S.roads[mv.e] = seat; ev.push({ k: "build", what: "road", seat: seat, e: mv.e });
        S.setup.idx++; S.setup.pend = -1; S.sub = "settle";
        if (S.setup.idx >= S.setup.order.length) { S.phase = "turn"; S.cur = S.first; S.turn = 1; S.round = 1; S.sub = "pre"; S.current = { type: "calm" }; S.rolled = false; ev.push({ k: "start", seat: S.cur }); ev.push({ k: "current", cur: S.current }); }
        else S.cur = S.setup.order[S.setup.idx];
        updateAwards(S, ev); return { ok: true, ev: ev };
      }
      return err("setup move expected");
    }
    // ---------- trade responses / discards can come from other seats ----------
    if (T === "discard") {
      if (S.sub !== "discard" || !S.disc[seat]) return err("no discard due");
      var need = S.disc[seat], c = mv.cards || {}; if (bagN(c) !== need || !holds(S.hands[seat], c)) return err("wrong discard");
      for (var k in c) { if (c[k] < 0) return err("bad"); S.hands[seat][k] -= c[k]; S.bank[k] += c[k]; }
      delete S.disc[seat]; ev.push({ k: "discard", seat: seat, cards: c });
      if (!Object.keys(S.disc).length) { S.sub = "spirit"; S.via = "seven"; ev.push({ k: "spiritTurn" }); }
      return { ok: true, ev: ev };
    }
    if (T === "respond") {
      var o = S.offer; if (!o || seat === o.from || (o.to != null && o.to !== seat)) return err("no offer for you");
      o.resp[seat] = mv.accept ? 1 : 0; ev.push({ k: "respond", seat: seat, accept: !!mv.accept }); return { ok: true, ev: ev };
    }
    if (seat !== S.cur) return err("not your turn");
    if (S.sub === "discard") return err("waiting for discards");
    // ---------- the 7: spirit flow ----------
    if (T === "moveSpirit") {
      if (S.sub !== "spirit" || mv.hex === S.spirit || !B.hexes[mv.hex]) return err("illegal isle");
      S.spirit = mv.hex; ev.push({ k: "spirit", hex: mv.hex, seat: seat });
      var vic = spiritVictims(S, seat, mv.hex), canApp = total(S.hands[seat]) > 0 && mv.hex !== B.rift;
      if (vic.length || canApp) S.sub = "spiritAct"; else endSpirit(S, ev);
      return { ok: true, ev: ev };
    }
    if (T === "provoke") {
      if (S.sub !== "spiritAct") return err("not now");
      if (spiritVictims(S, seat, S.spirit).indexOf(mv.victim) < 0) return err("no such victim");
      var card = pickCard(S, mv.victim, mv.rng ? mv.rng.u : 0); S.hands[mv.victim][card]--; S.hands[seat][card]++;
      ev.push({ k: "steal", from: mv.victim, to: seat, res: card }); endSpirit(S, ev); return afterMove(S, ev);
    }
    if (T === "appease") {
      if (S.sub !== "spiritAct" || RES.indexOf(mv.res) < 0 || S.hands[seat][mv.res] < 1 || S.spirit === B.rift) return err("cannot appease");
      S.hands[seat][mv.res]--; S.bank[mv.res]++; S.spirit = B.rift; ev.push({ k: "appease", seat: seat, res: mv.res });
      if (leaderSeat(S) !== seat && relicLeft(S) > 0) { var ty = drawRelicType(S, mv.rng ? mv.rng.u : 0); giveRelic(S, seat, ty, ev, "appease"); }
      else ev.push({ k: "noBoon", seat: seat });
      endSpirit(S, ev); return afterMove(S, ev);
    }
    if (T === "spiritSkip") { if (S.sub !== "spiritAct") return err("not now"); endSpirit(S, ev); return { ok: true, ev: ev }; }
    if (S.sub === "spirit" || S.sub === "spiritAct") return err("move the Storm Spirit first");
    // ---------- before the roll ----------
    if (T === "roll") {
      if (S.sub !== "pre" || S.rolled) return err("already rolled");
      var d = mv.rng && mv.rng.d; if (!d || d[0] < 1 || d[0] > 6 || d[1] < 1 || d[1] > 6) return err("no dice");
      S.rolled = true; S.roll = [d[0], d[1]]; S.stats.rolls++; var sum = d[0] + d[1]; ev.push({ k: "roll", d: S.roll, sum: sum });
      if (sum === 7) {
        S.stats.sevens++; S.disc = {}; var any = false;
        for (i = 0; i < S.n; i++) { var tt = total(S.hands[i]); if (tt > HAND_LIMIT) { S.disc[i] = Math.floor(tt / 2); any = true; } }
        S.via = "seven"; S.sub = any ? "discard" : "spirit"; ev.push({ k: any ? "discardTurn" : "spiritTurn" });
      } else { produce(S, sum, ev); S.sub = "main"; }
      return afterMove(S, ev);
    }
    // ---------- relics ----------
    if (T === "playStorm" || T === "playBounty" || T === "playLevy" || T === "playLeyLine") return playRelic(S, mv, ev);
    if (S.sub === "free") {
      if (T === "freeRoad") {
        if (S.roads[mv.e] != null || !B.edges[mv.e] || !roadTouches(S, B, mv.e, seat) || roadCount(S, seat) >= LIMIT.road) return err("illegal bridge");
        S.roads[mv.e] = seat; S.free--; ev.push({ k: "build", what: "road", seat: seat, e: mv.e, free: true }); updateAwards(S, ev);
        if (S.free <= 0 || !legalRoadEdges(S, seat).length || roadCount(S, seat) >= LIMIT.road) { S.free = 0; S.sub = S.ret; }
        return afterMove(S, ev);
      }
      if (T === "endFree") { S.free = 0; S.sub = S.ret; return { ok: true, ev: ev }; }
      return err("place your free bridges");
    }
    if (S.sub === "pre") return err("roll first");
    // ---------- main phase ----------
    if (T === "buildRoad") {
      if (S.roads[mv.e] != null || !B.edges[mv.e] || !roadTouches(S, B, mv.e, seat) || !canPay(S, seat, COST.road) || roadCount(S, seat) >= LIMIT.road) return err("cannot build that bridge");
      pay(S, seat, COST.road); S.roads[mv.e] = seat; ev.push({ k: "build", what: "road", seat: seat, e: mv.e }); updateAwards(S, ev); return afterMove(S, ev);
    }
    if (T === "buildSettlement") {
      var rv = seatRoadVerts(S, B, seat);
      if (!B.verts[mv.v] || !vertFree(S, B, mv.v) || !rv[mv.v] || !canPay(S, seat, COST.settlement) || countOf(S, seat, "s") >= LIMIT.settlement) return err("cannot build there");
      pay(S, seat, COST.settlement); S.bld[mv.v] = { seat: seat, kind: "s" }; ev.push({ k: "build", what: "settlement", seat: seat, v: mv.v }); updateAwards(S, ev); return afterMove(S, ev);
    }
    if (T === "buildCity") {
      var b = S.bld[mv.v]; if (!b || b.seat !== seat || b.kind !== "s" || !canPay(S, seat, COST.city) || countOf(S, seat, "c") >= LIMIT.city) return err("cannot upgrade");
      pay(S, seat, COST.city); b.kind = "c"; ev.push({ k: "build", what: "city", seat: seat, v: mv.v }); return afterMove(S, ev);
    }
    if (T === "buyRelic") {
      if (!canPay(S, seat, COST.relic) || relicLeft(S) < 1) return err("cannot buy a relic");
      pay(S, seat, COST.relic); var ty2 = drawRelicType(S, mv.rng ? mv.rng.u : 0); giveRelic(S, seat, ty2, ev, "buy"); return afterMove(S, ev);
    }
    if (T === "bankTrade") {
      if (RES.indexOf(mv.give) < 0 || RES.indexOf(mv.get) < 0 || mv.give === mv.get) return err("bad trade");
      var rate = tradeRate(S, seat, mv.give); if (S.hands[seat][mv.give] < rate || S.bank[mv.get] < 1) return err("cannot trade");
      S.hands[seat][mv.give] -= rate; S.bank[mv.give] += rate; S.hands[seat][mv.get]++; S.bank[mv.get]--; S.btCount = (S.btCount || 0) + 1; ev.push({ k: "bankTrade", seat: seat, give: mv.give, get: mv.get, rate: rate }); return { ok: true, ev: ev };
    }
    if (T === "swap") {
      if (S.current.type !== "crosswind" || S.swapUsed || RES.indexOf(mv.give) < 0 || RES.indexOf(mv.get) < 0 || mv.give === mv.get || S.hands[seat][mv.give] < 1 || S.bank[mv.get] < 1) return err("cannot swap");
      S.hands[seat][mv.give]--; S.bank[mv.give]++; S.hands[seat][mv.get]++; S.bank[mv.get]--; S.swapUsed = true; ev.push({ k: "bankTrade", seat: seat, give: mv.give, get: mv.get, rate: 1, swap: true }); return { ok: true, ev: ev };
    }
    if (T === "offer") {
      var gv = mv.give || {}, wn = mv.want || {};
      if (bagN(gv) < 1 || bagN(wn) < 1 || !holds(S.hands[seat], gv)) return err("bad offer");
      for (var k2 in gv) if (wn[k2] || gv[k2] < 0 || RES.indexOf(k2) < 0) return err("bad offer");
      for (var k3 in wn) if (wn[k3] < 0 || RES.indexOf(k3) < 0) return err("bad offer");
      if (mv.to != null && (mv.to === seat || mv.to < 0 || mv.to >= S.n)) return err("bad target");
      S.offer = { from: seat, give: clone(gv), want: clone(wn), to: mv.to == null ? null : mv.to, resp: {} }; S.offerCount++; ev.push({ k: "offer", seat: seat }); return { ok: true, ev: ev };
    }
    if (T === "cancelOffer") { S.offer = null; ev.push({ k: "offerEnd" }); return { ok: true, ev: ev }; }
    if (T === "commit") {
      var of = S.offer; if (!of || !of.resp[mv.with] || !holds(S.hands[seat], of.give) || !holds(S.hands[mv.with], of.want)) return err("cannot complete the trade");
      for (var g in of.give) { S.hands[seat][g] -= of.give[g]; S.hands[mv.with][g] += of.give[g]; }
      for (var w in of.want) { S.hands[mv.with][w] -= of.want[w]; S.hands[seat][w] += of.want[w]; }
      ev.push({ k: "trade", from: seat, to: mv.with, give: of.give, want: of.want }); S.offer = null; return { ok: true, ev: ev };
    }
    if (T === "endTurn") {
      if (!S.rolled || S.sub !== "main") return err("cannot end the turn yet");
      S.offer = null; var nx = (S.cur + 1) % S.n; S.cur = nx; S.turn++; S.rolled = false; S.roll = null; S.usedRelic = false; S.swapUsed = false; S.sub = "pre"; S.offerCount = 0; S.btCount = 0;
      ev.push({ k: "endTurn", seat: nx });
      if (nx === S.first) { S.round++; var cr = mv.rng && mv.rng.cur; S.current = cr ? makeCurrent(S, cr[0], cr[1]) : { type: "calm" }; ev.push({ k: "current", cur: S.current }); }
      if (totalStars(S, nx) >= WIN) { S.phase = "over"; S.winner = nx; S.end = { reason: "stars" }; ev.push({ k: "win", seat: nx }); }
      return { ok: true, ev: ev };
    }
    return err("unknown move " + T);
  }

  function afterMove(S, ev) {
    updateAwardsIfNeeded(S, ev);
    if (S.phase === "turn" && totalStars(S, S.cur) >= WIN) { S.phase = "over"; S.winner = S.cur; S.end = { reason: "stars" }; ev.push({ k: "win", seat: S.cur }); }
    return { ok: true, ev: ev };
  }
  function updateAwardsIfNeeded(S, ev) { updateAwards(S, ev); }
  function endSpirit(S, ev) { S.sub = S.via === "relic" ? S.ret : "main"; }
  function giveRelic(S, seat, type, ev, how) {
    S.relicBag[type]--; S.relicId++;
    if (type === "sigil") { S.played[seat].sigil++; ev.push({ k: "relic", seat: seat, type: type, how: how, id: S.relicId }); }
    else { S.relics[seat].push({ id: S.relicId, type: type, bought: S.turn }); ev.push({ k: "relic", seat: seat, type: type, how: how, id: S.relicId }); }
  }
  function produce(S, sum, ev) {
    var B = boardFor(S.seed), owed = {}, cur = S.current, leader = cur.type === "doldrums" ? leaderSeat(S) : -1;
    B.hexes.forEach(function (h, hi) {
      if (h.token !== sum || !h.res || hi === S.spirit) return;
      h.corners.forEach(function (v) {
        var b = S.bld[v]; if (!b) return;
        var amt = b.kind === "c" ? 2 : 1;
        if (cur.type === "tailwind" && cur.res === h.res) amt += 1;
        if (cur.type === "surge" && cur.isles.indexOf(hi) >= 0) amt *= 2;
        if (b.seat === leader) amt = Math.max(0, amt - 1);
        if (!amt) return;
        var o = owed[h.res] = owed[h.res] || {}; o[b.seat] = (o[b.seat] || 0) + amt;
      });
    });
    ev.push({ k: "produce", hexes: B.hexes.map(function (h, i) { return h.token === sum && h.res && i !== S.spirit ? i : -1; }).filter(function (x) { return x >= 0; }) });
    for (var res in owed) {
      var seats = Object.keys(owed[res]), tot = 0; seats.forEach(function (s) { tot += owed[res][s]; });
      if (S.bank[res] >= tot) seats.forEach(function (s) { giveCard(S, +s, res, owed[res][s], ev); });
      else if (seats.length === 1 && S.bank[res] > 0) giveCard(S, +seats[0], res, S.bank[res], ev);
      else ev.push({ k: "shortage", res: res });
    }
  }
  function playRelic(S, mv, ev) {
    var seat = mv.seat, idx = S.relics[seat].findIndex(function (c) { return c.id === mv.card; }), card = S.relics[seat][idx];
    var want = { playStorm: "stormWard", playBounty: "bounty", playLevy: "levy", playLeyLine: "leyLine" }[mv.t];
    if (!card || card.type !== want) return err("no such relic");
    if (card.bought >= S.turn) return err("that relic is still charging");
    if (S.usedRelic) return err("one relic per turn");
    if (S.sub !== "pre" && S.sub !== "main") return err("not now");
    var B = boardFor(S.seed);
    if (want === "bounty") {
      var p = mv.picks || [], need = {}; if (p.length !== 2) return err("pick two"); for (var i = 0; i < 2; i++) { if (RES.indexOf(p[i]) < 0) return err("bad pick"); need[p[i]] = (need[p[i]] || 0) + 1; }
      for (var k in need) if (S.bank[k] < need[k]) return err("the bank is out of that");
      for (var k2 in need) giveCard(S, seat, k2, need[k2], ev);
    } else if (want === "levy") {
      if (RES.indexOf(mv.res) < 0) return err("bad resource"); var took = 0;
      for (var s = 0; s < S.n; s++) if (s !== seat) { var a = S.hands[s][mv.res]; if (a) { S.hands[s][mv.res] = 0; S.hands[seat][mv.res] += a; took += a; ev.push({ k: "steal", from: s, to: seat, res: mv.res, n: a }); } }
      ev.push({ k: "levy", seat: seat, res: mv.res, n: took });
    } else if (want === "leyLine") {
      if (!legalRoadEdges(S, seat).length || roadCount(S, seat) >= LIMIT.road) return err("no room for bridges");
      S.ret = S.sub; S.sub = "free"; S.free = Math.min(2, LIMIT.road - roadCount(S, seat));
    } else {
      S.ret = S.sub; S.sub = "spirit"; S.via = "relic"; ev.push({ k: "spiritTurn" }); S.played[seat].stormWard++;
    }
    S.relics[seat].splice(idx, 1); S.usedRelic = true; if (want !== "stormWard") S.played[seat][want]++;
    ev.push({ k: "playRelic", seat: seat, type: want }); return afterMove(S, ev);
  }
  function doResign(S, seat, ev) {
    S.seats[seat].resigned = true; var humans = 0; for (var i = 0; i < S.n; i++) if (!S.seats[i].ai && i !== seat) humans++;
    if (humans > 0) { S.seats[seat].ai = true; S.seats[seat].level = "balanced"; ev.push({ k: "resign", seat: seat, handed: true }); }
    else { var best = -1, bv = -1; for (var j = 0; j < S.n; j++) if (j !== seat && totalStars(S, j) > bv) { bv = totalStars(S, j); best = j; } S.phase = "over"; S.winner = best; S.end = { reason: "resign", seat: seat }; ev.push({ k: "resign", seat: seat, handed: false }); }
    return { ok: true, ev: ev };
  }

  /* ================================ PENDING ACTORS ================================ */
  /** who must act next: [{seat, kind}] kind = discard | respond | act */
  function pending(S) {
    var out = [];
    if (S.phase === "over") return out;
    if (S.sub === "discard") { for (var k in S.disc) out.push({ seat: +k, kind: "discard" }); return out; }
    if (S.offer) for (var s = 0; s < S.n; s++) if (s !== S.offer.from && (S.offer.to == null || S.offer.to === s) && S.offer.resp[s] == null) out.push({ seat: s, kind: "respond" });
    out.push({ seat: S.cur, kind: "act" });
    return out;
  }

  /* ================================ AI ================================ */
  var SPOT_W = { lumber: 1, brick: 1, wool: 0.85, grain: 1.05, ore: 1.05 };
  function spotInfo(S, B, v, seat) {
    var have = {}, p = 0; RES.forEach(function (r) { have[r] = 0; });
    for (var q in S.bld) if (S.bld[q].seat === seat) B.verts[q].hexes.forEach(function (hi) { var h = B.hexes[hi]; if (h.res) have[h.res] += pips(h.token); });
    var sc = 0, kinds = {};
    B.verts[v].hexes.forEach(function (hi) {
      var h = B.hexes[hi]; if (!h.res) return; var pp = pips(h.token), w = SPOT_W[h.res] * (have[h.res] === 0 ? 1.35 : have[h.res] < 6 ? 1.1 : 0.9);
      if (hi === S.spirit) w *= 0.5; sc += pp * w; kinds[h.res] = 1; p += pp;
    });
    var nk = Object.keys(kinds).length, port = B.vport[v], pv = 0;
    if (port >= 0) { var t = B.ports[port].type; pv = t === "any" ? 0.9 : (have[t] >= 5 || kinds[t] ? 2.2 : 0.8); }
    var room = 0; B.verts[v].adj.forEach(function (a) { B.verts[a].adj.forEach(function (b) { if (b !== v && !S.bld[b] && vertFree(S, B, b)) room += 0.15; }); });
    return { score: sc + nk * 1.1 + pv + Math.min(room, 1.2), pips: p, kinds: nk };
  }
  function bestSpots(S, seat, setup, verts) {
    var B = boardFor(S.seed), list = (verts || legalSettleVerts(S, seat, setup)).map(function (v) { return { v: v, s: spotInfo(S, B, v, seat).score }; });
    list.sort(function (a, b) { return b.s - a.s; }); return list;
  }
  function pickNoisy(list, noise, rnd, key) {   // list sorted best-first; noise = chance of settling for a worse one
    if (!list.length) return null; var i = 0;
    while (i < list.length - 1 && rnd() < noise) i++;
    return list[i];
  }
  function levelOf(S, seat) { return S.seats[seat].level || "balanced"; }
  var NOISE = { gentle: 0.55, balanced: 0.3, fierce: 0 };
  /** best reachable spot (<=2 bridges away) value from a vertex set, for road direction */
  function roadTarget(S, B, seat, fromV) {
    var best = { s: -1, e: -1 }, ev = fromV != null ? [fromV] : Object.keys(seatRoadVerts(S, B, seat)).map(Number);
    var rv = seatRoadVerts(S, B, seat);
    ev.forEach(function (v0) {
      B.verts[v0].edges.forEach(function (e1) {
        if (S.roads[e1] != null) return; var E = B.edges[e1], v1 = E.a === v0 ? E.b : E.a; if (S.bld[v1] && S.bld[v1].seat !== seat) return;
        var cand = [[v1, 1]]; B.verts[v1].edges.forEach(function (e2) { if (e2 !== e1 && S.roads[e2] == null) { var F = B.edges[e2], v2 = F.a === v1 ? F.b : F.a; if (!(S.bld[v2] && S.bld[v2].seat !== seat)) cand.push([v2, 2]); } });
        cand.forEach(function (c) { var v = c[0]; if (S.bld[v] || !vertFree(S, B, v)) return; var s = spotInfo(S, B, v, seat).score - (c[1] - 1) * 1.2; if (s > best.s) best = { s: s, e: e1, v: v }; });
      });
    });
    return best;
  }
  function needVec(S, seat, kind) { var h = S.hands[seat], c = COST[kind], need = {}, m = 0; for (var k in c) { var x = Math.max(0, c[k] - h[k]); if (x) { need[k] = x; m += x; } } return { need: need, missing: m }; }
  /** plan bank trades so `seat` can afford `kind`; returns list of {give,get} or null. Never trades away needed goods. */
  function planTrades(S, seat, kind, allowSpare) {
    var h = Object.assign({}, S.hands[seat]), c = COST[kind], trades = [], guard = 0;
    for (;;) {
      var lack = null; for (var k in c) if (h[k] < c[k]) { lack = k; break; } if (!lack) return trades;
      if (guard++ > 6) return null;
      var give = null, gr = 99;
      RES.forEach(function (r) { var keep = c[r] || 0, rate = tradeRate(S, seat, r); if (h[r] - keep >= rate && S.bank[lack] > 0 && rate < gr) { gr = rate; give = r; } });
      if (!give) return null;
      h[give] -= gr; h[lack]++; trades.push({ give: give, get: lack });
    }
  }
  function goalValue(S, seat, kind) {
    var B = boardFor(S.seed);
    if (kind === "city") return countOf(S, seat, "s") && countOf(S, seat, "c") < LIMIT.city ? 2.3 : 0;
    if (kind === "settlement") { if (countOf(S, seat, "s") >= LIMIT.settlement) return 0; var sp = bestSpots(S, seat, false); return sp.length ? 1.6 + Math.min(sp[0].s, 12) * 0.03 : 0; }
    if (kind === "relic") return relicLeft(S) ? 0.95 : 0;
    return 0;
  }
  function evalOffer(S, me, from, give, want, level) {      // me RECEIVES `give`, hands over `want`
    var P = { gentle: { help: 0.15, greed: 0.6, fear: 0.2, min: -0.7 }, balanced: { help: 0.6, greed: 0.9, fear: 1.0, min: 0 }, fierce: { help: 1.15, greed: 1.15, fear: 1.8, min: 0.25 } }[level] || { help: 0.6, greed: 0.9, fear: 1, min: 0 };
    if (!holds(S.hands[me], want)) return { accept: false, score: -99 };
    function goalScore(h) { var best = 0; ["city", "settlement", "relic", "road"].forEach(function (kd) { var c = COST[kd], m = 0; for (var k in c) m += Math.max(0, c[k] - (h[k] || 0)); var wv = kd === "city" ? 2 : kd === "settlement" ? 1 : kd === "relic" ? 0.9 : 0.35; best = Math.max(best, wv / (1 + m)); }); return best; }
    var a = S.hands[me], b = Object.assign({}, a), f = S.hands[from], g = Object.assign({}, f), k;
    for (k in give) b[k] += give[k]; for (k in want) b[k] -= want[k];
    for (k in want) g[k] += want[k]; for (k in give) g[k] -= give[k];
    var gain = (goalScore(b) - goalScore(a)) * 3 - 0.08 * bagN(want) + 0.05 * bagN(give), help = (goalScore(g) - goalScore(f)) * 3;
    var lead = Math.max(0, totalStars(S, from) - totalStars(S, me)), nearWin = publicStars(S, from) >= WIN - 2 ? 2.2 : 1;
    var score = gain * P.greed - Math.max(0, help) * P.help * (1 + P.fear * lead * 0.35) * nearWin;
    var accept = score >= P.min && gain > -0.2;
    // a plainly good swap is taken unless the proposer is a real threat (about to win, or well ahead of me and the swap helps them at least as much as me)
    if (!accept && level !== "gentle" && gain >= (level === "fierce" ? 0.3 : 0.15) && publicStars(S, from) < WIN - 2 && !(lead >= 2 && help > gain)) accept = true;
    // a fair swap out of my own surplus costs me nothing: hand over what I hold plenty of for at least as many cards back
    if (!accept && level !== "gentle" && bagN(give) >= bagN(want) && gain >= -0.12 && publicStars(S, from) < WIN - 2 && !(lead >= 2)) { var surplus = true; for (k in want) if (a[k] - want[k] < 2) surplus = false; if (surplus) accept = true; }
    return { accept: accept, score: score, gain: gain, help: help };
  }

  function aiDiscard(S, seat) {
    var need = S.disc[seat], h = Object.assign({}, S.hands[seat]), out = {}, goalK = bestGoal(S, seat) || "settlement", c = COST[goalK];
    for (var i = 0; i < need; i++) {
      var pick = null, ps = -9; RES.forEach(function (r) { if (h[r] < 1) return; var s = h[r] - (c[r] || 0) * 1.5 + (c[r] ? -2 : 0); if (s > ps) { ps = s; pick = r; } });
      h[pick]--; out[pick] = (out[pick] || 0) + 1;
    }
    return out;
  }
  function bestGoal(S, seat) {
    var best = null, bs = 0;
    ["city", "settlement", "relic"].forEach(function (kd) { var gv = goalValue(S, seat, kd); if (!gv) return; var nv = needVec(S, seat, kd), s = gv / (1 + nv.missing * 0.9); if (s > bs) { bs = s; best = kd; } });
    return best;
  }
  function aiSpiritHex(S, seat, rnd) {
    var B = boardFor(S.seed), lvl = levelOf(S, seat), lead = leaderSeat(S), best = -1, bs = -1e9;
    var opts = []; B.hexes.forEach(function (h, hi) {
      if (hi === S.spirit) return; var s = 0, mine = 0;
      h.corners.forEach(function (v) { var b = S.bld[v]; if (!b) return; var w = (b.kind === "c" ? 2 : 1) * pips(h.token); if (b.seat === seat) mine += w; else { var f = 1 + total(S.hands[b.seat]) * 0.04 + publicStars(S, b.seat) * 0.12; if (b.seat === lead) f += lvl === "fierce" ? 0.9 : 0.4; s += w * f; } });
      if (!h.res) s = -1;
      opts.push({ hi: hi, s: s - mine * 1.7 + rnd() * 0.01 });
    });
    opts.sort(function (a, b) { return b.s - a.s; });
    if (lvl === "gentle") return opts[Math.min(opts.length - 1, Math.floor(rnd() * opts.length))].hi;
    return opts[0].hi;
  }
  function relicPlayable(S, seat, c, pre) { return c.bought < S.turn && !S.usedRelic && (S.sub === "main" || (S.sub === "pre" && pre !== false)); }

  /** the AI's next move for `seat` (discard / respond / act). Returns a move WITHOUT rng, or null. */
  function aiMove(S, seat, rnd, kind) {
    rnd = rnd || Math.random; var B = boardFor(S.seed), lvl = levelOf(S, seat), noise = NOISE[lvl], h = S.hands[seat], i, k;
    if (kind === "discard") return { t: "discard", seat: seat, cards: aiDiscard(S, seat) };
    if (kind === "respond") { var o = S.offer, ev2 = evalOffer(S, seat, o.from, o.give, o.want, lvl); return { t: "respond", seat: seat, accept: ev2.accept }; }
    if (S.phase === "setup") {
      if (S.sub === "settle") {
        var sp = bestSpots(S, seat, true), pk;
        if (lvl === "fierce" && S.setup.idx >= S.n) {   // second outpost: complement what the first one lacks
          pk = sp[0]; var cover = {}; for (var q in S.bld) if (S.bld[q].seat === seat) B.verts[q].hexes.forEach(function (hi) { if (B.hexes[hi].res) cover[B.hexes[hi].res] = 1; });
          sp.slice(0, 6).forEach(function (c) { B.verts[c.v].hexes.forEach(function (hi) { var r = B.hexes[hi].res; if (r && !cover[r]) c.s += 0.7; }); }); sp.sort(function (a, b) { return b.s - a.s; });
        }
        pk = pickNoisy(sp, noise, rnd); return { t: "setupSettle", seat: seat, v: pk.v };
      }
      var pv = S.setup.pend, es = B.verts[pv].edges.filter(function (e) { return S.roads[e] == null; });
      var bestE = es[0], bsc = -9; es.forEach(function (e) { var E = B.edges[e], o2 = E.a === pv ? E.b : E.a, sc = 0; if (lvl !== "gentle") { var t = roadTarget(Object.assign({}, S, { bld: Object.assign({}, S.bld) }), B, seat, pv); sc = t.e === e ? 5 : 0; var oo = B.verts[o2].adj.filter(function (a) { return a !== pv && vertFree(S, B, a); }).length; sc += oo * 0.2; } sc += rnd() * (lvl === "gentle" ? 3 : 0.05); if (sc > bsc) { bsc = sc; bestE = e; } });
      return { t: "setupRoad", seat: seat, e: bestE };
    }
    if (S.sub === "spirit") return { t: "moveSpirit", seat: seat, hex: aiSpiritHex(S, seat, rnd) };
    if (S.sub === "spiritAct") {
      var vic = spiritVictims(S, seat, S.spirit), lead = leaderSeat(S);
      if (vic.length) { vic.sort(function (a, b) { return (b === lead ? 20 : 0) + total(S.hands[b]) - ((a === lead ? 20 : 0) + total(S.hands[a])); }); if (lvl !== "gentle" || rnd() < 0.8) return { t: "provoke", seat: seat, victim: vic[0] }; }
      if (lvl !== "gentle" && lead !== seat && total(h) >= 2 && S.spirit !== B.rift && relicLeft(S) > 0) { var spare = RES.slice().sort(function (a, b) { return h[b] - h[a]; })[0]; if (h[spare] > 0) return { t: "appease", seat: seat, res: spare }; }
      return { t: "spiritSkip", seat: seat };
    }
    if (S.sub === "free") { var fe = legalRoadEdges(S, seat), tgt = roadTarget(S, B, seat, null); var pick = fe.indexOf(tgt.e) >= 0 ? tgt.e : fe[Math.floor(rnd() * fe.length)]; return pick == null ? { t: "endFree", seat: seat } : { t: "freeRoad", seat: seat, e: pick }; }
    if (S.sub === "pre") {
      var sw = S.relics[seat].filter(function (c) { return relicPlayable(S, seat, c, true); });
      var hit = S.spirit >= 0 && B.hexes[S.spirit].corners.some(function (v) { return S.bld[v] && S.bld[v].seat === seat; });
      var sc0 = sw.filter(function (c) { return c.type === "stormWard"; })[0];
      if (sc0 && (lvl === "fierce" ? hit || (leaderSeat(S) >= 0 && leaderSeat(S) !== seat && rnd() < 0.5) : lvl === "balanced" ? hit : rnd() < 0.2)) return { t: "playStorm", seat: seat, card: sc0.id };
      return { t: "roll", seat: seat };
    }
    // ----- main -----
    var lead2 = leaderSeat(S);
    function can(kind) { return canPay(S, seat, COST[kind]); }
    if (lvl !== "gentle" || rnd() < 0.7) {
      // 1. cities, settlements
      if (can("city") && countOf(S, seat, "c") < LIMIT.city && legalCityVerts(S, seat).length) {
        var cv = legalCityVerts(S, seat).map(function (v) { return { v: v, s: spotInfo(S, B, v, seat).score }; }).sort(function (a, b) { return b.s - a.s; });
        return { t: "buildCity", seat: seat, v: pickNoisy(cv, noise * 0.5, rnd).v };
      }
      if (can("settlement") && countOf(S, seat, "s") < LIMIT.settlement) { var ss = bestSpots(S, seat, false); if (ss.length) return { t: "buildSettlement", seat: seat, v: pickNoisy(ss, noise, rnd).v }; }
    } else if (can("settlement") && countOf(S, seat, "s") < LIMIT.settlement) { var sg = bestSpots(S, seat, false); if (sg.length) return { t: "buildSettlement", seat: seat, v: sg[0].v }; }
    // 2. relics already in hand
    var rl = S.relics[seat].filter(function (c) { return relicPlayable(S, seat, c, false); });
    for (i = 0; i < rl.length; i++) {
      var c0 = rl[i];
      if (c0.type === "leyLine" && lvl !== "gentle" && legalRoadEdges(S, seat).length && roadCount(S, seat) <= 13 && (roadTarget(S, B, seat, null).e >= 0 || S.roadLen[seat] >= 3)) return { t: "playLeyLine", seat: seat, card: c0.id };
      if (c0.type === "bounty") { var g = bestGoal(S, seat) || "settlement", nv = needVec(S, seat, g), picks = []; for (k in nv.need) for (var z = 0; z < nv.need[k] && picks.length < 2; z++) picks.push(k); if (picks.length === 2 || (picks.length === 1 && nv.missing <= 2)) { while (picks.length < 2) picks.push("ore"); if (picks.every(function (p) { return S.bank[p] >= 1; })) return { t: "playBounty", seat: seat, card: c0.id, picks: picks }; } }
      if (c0.type === "levy") { var bestR = null, bn = (lvl === "gentle" ? 1 : 3); RES.forEach(function (r) { var nn = 0; for (var s = 0; s < S.n; s++) if (s !== seat) nn += S.hands[s][r]; if (nn >= bn) { bn = nn; bestR = r; } }); if (bestR) return { t: "playLevy", seat: seat, card: c0.id, res: bestR }; }
      if (c0.type === "stormWard" && (lvl === "gentle" ? rnd() < 0.3 : true) && (lvl !== "fierce" || S.wardenHolder !== seat || true)) { var hit2 = B.hexes[S.spirit].corners.some(function (v) { return S.bld[v] && S.bld[v].seat === seat; }); if (hit2 || S.played[seat].stormWard >= 1 || lvl === "gentle" || (lead2 >= 0 && lead2 !== seat)) return { t: "playStorm", seat: seat, card: c0.id }; }
    }
    // 3. bank trades toward the best goal
    if ((S.btCount || 0) < 4 && (lvl !== "gentle" || (bestGoal(S, seat) && needVec(S, seat, bestGoal(S, seat)).missing === 1))) {
      var goal = bestGoal(S, seat), gk = goal;
      if (gk) { var tr = planTrades(S, seat, gk); if (tr && tr.length && !can(gk)) return { t: "bankTrade", seat: seat, give: tr[0].give, get: tr[0].get }; }
      if (S.current.type === "crosswind" && !S.swapUsed && gk) { var nv2 = needVec(S, seat, gk); var lk = Object.keys(nv2.need)[0]; if (lk && nv2.missing <= 2 && S.bank[lk] > 0) { var sg2 = RES.filter(function (r) { return r !== lk && h[r] > (COST[gk][r] || 0); }).sort(function (a, b) { return h[b] - h[a]; })[0]; if (sg2) return { t: "swap", seat: seat, give: sg2, get: lk }; } }
    }
    // 3b. boxed in (no outpost spot reachable): swap spare goods for bridge materials rather than sit on them
    if ((S.btCount || 0) < 6 && roadCount(S, seat) < LIMIT.road && countOf(S, seat, "s") < LIMIT.settlement && !legalSettleVerts(S, seat, false).length && !can("road") && legalRoadEdges(S, seat).length && (lvl !== "gentle" || rnd() < 0.5)) {
      var trR = planTrades(S, seat, "road"); if (trR && trR.length) return { t: "bankTrade", seat: seat, give: trR[0].give, get: trR[0].get };
    }
    // 4. relic purchase / roads
    var wantRelic = can("relic") && relicLeft(S) > 0 && (lvl === "fierce" ? (!bestGoal(S, seat) || bestGoal(S, seat) === "relic" || total(h) >= 7 || S.roadHolder < 0 && false) : lvl === "balanced" ? (total(h) >= 5 || !can("settlement")) : total(h) >= 8);
    if (wantRelic && (lvl === "gentle" ? rnd() < 0.3 : true)) return { t: "buyRelic", seat: seat };
    if (can("road") && roadCount(S, seat) < LIMIT.road) {
      var tgt2 = roadTarget(S, B, seat, null), gp = bestGoal(S, seat), race = lvl === "fierce" && S.roadLen[seat] >= 3 && (S.roadHolder !== seat);
      var keepForCity = gp === "city" && needVec(S, seat, "city").missing <= 2 && (h.lumber + h.brick) < 4;
      var boxedIn = !legalSettleVerts(S, seat, false).length && countOf(S, seat, "s") < LIMIT.settlement;   // no outpost spot is reachable: bridges are how to expand
      if (!keepForCity && (tgt2.e >= 0 && tgt2.s > 4 || race || boxedIn && tgt2.e >= 0 || (lvl === "gentle" && rnd() < 0.5) || total(h) >= 6)) {
        var re = legalRoadEdges(S, seat), pe = tgt2.e >= 0 && re.indexOf(tgt2.e) >= 0 ? tgt2.e : null;
        if (pe == null) { var bl = -1; re.forEach(function (e) { var tt = Object.assign({}, S.roads); tt[e] = seat; var s2 = Object.assign({}, S, { roads: tt }); var L = longestRoad(s2, seat) + rnd() * 0.5 + (spotAfter(S, B, e, seat) * 0.2); if (L > bl) { bl = L; pe = e; } }); }
        if (pe != null) return { t: "buildRoad", seat: seat, e: pe };
      }
    }
    // 4b. do not sit on a hand a 7 would halve: put spare goods into the bank toward what we lack
    if (lvl === "fierce" && total(h) > HAND_LIMIT && (S.btCount || 0) < 6) {
      var gk3 = bestGoal(S, seat) || "settlement", cc = COST[gk3], lack3 = null; for (var kk in cc) if (h[kk] < cc[kk]) { lack3 = kk; break; }
      if (!lack3) lack3 = RES.slice().sort(function (a, b) { return h[a] - h[b]; })[0];
      var gv3 = RES.filter(function (r) { return r !== lack3 && h[r] - (cc[r] || 0) >= tradeRate(S, seat, r); }).sort(function (a, b) { return h[b] - h[a]; })[0];
      if (gv3 && S.bank[lack3] > 0) return { t: "bankTrade", seat: seat, give: gv3, get: lack3 };
    }
    // 5. a player trade proposal
    if (lvl !== "gentle" && S.offerCount === 0 && !S.offer) {
      var gl = bestGoal(S, seat); if (gl) { var nv3 = needVec(S, seat, gl); if (nv3.missing >= 1 && nv3.missing <= 2) { var wk = Object.keys(nv3.need)[0], gk2 = RES.filter(function (r) { return r !== wk && h[r] - (COST[gl][r] || 0) >= 2; }).sort(function (a, b) { return h[b] - h[a]; })[0];
        if (gk2) { var others = 0; for (var s3 = 0; s3 < S.n; s3++) if (s3 !== seat && S.hands[s3][wk] > 0) others++; if (others) return { t: "offer", seat: seat, give: obj(gk2, 1), want: obj(wk, 1), to: null }; } } }
    }
    // 6. an open offer that has been answered
    if (S.offer && S.offer.from === seat) {
      var acc = Object.keys(S.offer.resp).filter(function (s) { return S.offer.resp[s] === 1; }).map(Number).filter(function (s) { return holds(S.hands[s], S.offer.want); });
      if (acc.length) { acc.sort(function (a, b) { return totalStars(S, a) - totalStars(S, b); }); return { t: "commit", seat: seat, with: acc[0] }; }
      return { t: "cancelOffer", seat: seat };
    }
    return { t: "endTurn", seat: seat };
  }
  function obj(k, n) { var o = {}; o[k] = n; return o; }
  function spotAfter(S, B, e, seat) { var E = B.edges[e], best = 0; [E.a, E.b].forEach(function (v) { if (!S.bld[v] && vertFree(S, B, v)) best = Math.max(best, spotInfo(S, B, v, seat).score); }); return best; }

  /** HINT for a human: the best next constructive action as a move (no rng), or null */
  function hint(S, seat) {
    if (S.phase === "setup" && S.cur === seat) { var m = aiMove(Object.assign({}, S, { seats: S.seats.map(function (x, i) { return i === seat ? Object.assign({}, x, { level: "fierce" }) : x; }) }), seat, function () { return 0.5; }); return m; }
    if (S.phase !== "turn" || S.cur !== seat || S.sub !== "main") return null;
    var s2 = Object.assign({}, S, { seats: S.seats.map(function (x, i) { return i === seat ? Object.assign({}, x, { level: "fierce" }) : x; }) });
    var m2 = aiMove(s2, seat, function () { return 0.5; }); return m2 && m2.t !== "endTurn" && m2.t !== "offer" ? m2 : null;
  }

  var API = {
    RES: RES, COST: COST, WIN: WIN, LIMIT: LIMIT, HAND_LIMIT: HAND_LIMIT, RELIC_TYPES: RELIC_TYPES, RELIC_BAG: RELIC_BAG, CURRENTS: CURRENTS, LEVELS: LEVELS, LEVEL_ORDER: LEVEL_ORDER, BANK_EACH: BANK_EACH,
    rng: rng, shuffle: shuffle, clone: clone, pips: pips, total: total, holds: holds, emptyHand: emptyHand,
    boardFor: boardFor, newGame: newGame, apply: apply, genRng: genRng, pending: pending,
    vertFree: vertFree, legalSettleVerts: legalSettleVerts, legalRoadEdges: legalRoadEdges, legalCityVerts: legalCityVerts, countOf: countOf, roadCount: roadCount,
    longestRoad: longestRoad, publicStars: publicStars, totalStars: totalStars, leaderSeat: leaderSeat, tradeRate: tradeRate, spiritVictims: spiritVictims, relicLeft: relicLeft,
    spotInfo: spotInfo, bestSpots: bestSpots, aiMove: aiMove, aiDiscard: aiDiscard, evalOffer: evalOffer, hint: hint, makeCurrent: makeCurrent, canPay: canPay,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  var g = root || (typeof self !== "undefined" ? self : this);
  g.FFG = g.FFG || {}; g.FFG.sim = g.FFG.sim || {}; g.FFG.sim.AetherEngine = API;
})(typeof globalThis !== "undefined" ? globalThis : (typeof self !== "undefined" ? self : this));
