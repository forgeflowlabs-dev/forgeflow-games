/**
 * FFG runtime — sim/elysium_engine.js   (classic script: works in a page, a Web Worker, and node)
 *
 * ELYSIUM REALMS rules + AI — one source of truth for the game, the hint button, the worker, the online mode and the tests.
 *
 * TILES. Every tile edge is split into 3 "slots" (clockwise).  slot = side*3 + k   (side 0=N 1=E 2=S 3=W, k 0..2 clockwise).
 *   A side is "ccc" (city wall), "frf" (road with a field each side) or "fff" (field). Across a shared edge, slot k of one
 *   tile meets slot 2-k of the neighbour. Segments of a tile (city / road / field / temple) are built from the slots:
 *   neighbouring field slots and neighbouring city slots join around the perimeter, a tile with exactly two road ends joins
 *   them, a `join` pair links two city sides straight through (a band). Rotation r moves side s to side (s+r)%4.
 * DECK. 60 tiles: 1 start tile + 53 standard + 6 Wanderers (see DESIGN.md 2.1). Every tile has a FIXED affinity
 *   (Ember / Tide / Gale / Stone). The bag order is a pure function of the seed (online clients all derive the same draws).
 * TURN. place a tile (edges must match; unplaceable tiles are discarded: the mulligan) -> Wanderer event (if any) ->
 *   deploy one piece on the tile you just placed (or retrieve a Sentinel+ Guardian) -> completed features score.
 * SCORING. road 1/tile; city 2/tile + 2/pennant; temple 9. Realm Affinity: a completed feature whose tiles all share one
 *   affinity "Awakens" (+3 Harmony and every Guardian on it tiers up); otherwise a strict majority affinity gives +1 Resonance.
 *   Majority of pieces scores (ties: all tied score in full); a Guardian counts 2/2/3/3 by tier. At the end: unfinished roads
 *   1/tile, cities 1/tile + 1/pennant, temples 1 + neighbours, and FIELDS pay 3 per completed city they touch.
 *
 * State is plain JSON (safe to clone / postMessage). Public API: see the `API` object at the bottom.
 */
(function (root) {
  "use strict";
  const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
  const AFFS = ["ember", "tide", "gale", "stone"], AFF_CH = { E: "ember", T: "tide", G: "gale", S: "stone" };
  const GW = [2, 2, 3, 3];                         // Guardian majority weight by tier
  const GNAME = ["Guardian", "Warden", "Sentinel", "Ascendant"];
  const LEVELS = { gentle: { label: "Gentle", cap: "Relaxed and forgiving" }, balanced: { label: "Balanced", cap: "A solid, fair opponent" }, fierce: { label: "Fierce", cap: "Plans fields, denies you, uses Guardians" } };
  const LEVEL_ORDER = ["gentle", "balanced", "fierce"];
  const WANDERERS = { merchant: "The Merchant", pilgrim: "The Pilgrim", stormcaller: "The Stormcaller", cartographer: "The Cartographer", warden: "The Warden", reveler: "The Reveler" };
  const KIND_OF = { f: "field", r: "road", c: "city", t: "temple" };

  /* ───────────────────────────── tile set ───────────────────────────── */
  // id, n copies, sides N E S W, options. aff = one letter per copy (E/T/G/S), pen = how many copies carry a pennant.
  const SPEC = [
    { id: "start", n: 1, s: "ccc frf fff frf", aff: "S" },
    { id: "temple", n: 3, s: "fff fff fff fff", temple: 1, aff: "GGS" },
    { id: "temple_road", n: 2, s: "fff fff frf fff", temple: 1, aff: "GS" },
    { id: "straight", n: 8, s: "frf fff frf fff", aff: "TTTTSSGE" },
    { id: "curve", n: 9, s: "frf frf fff fff", aff: "TTTGGGSSE" },
    { id: "tjunction", n: 4, s: "frf frf frf fff", aff: "TTSS" },
    { id: "cross", n: 1, s: "frf frf frf frf", aff: "G" },
    { id: "city_cap", n: 5, s: "ccc fff fff fff", aff: "EEETG", pen: 1 },
    { id: "city_cap_road", n: 4, s: "ccc frf fff frf", aff: "EETS" },
    { id: "city_band", n: 2, s: "ccc fff ccc fff", join: [[0, 2]], aff: "ES", pen: 1 },
    { id: "city_split", n: 1, s: "ccc fff ccc fff", aff: "G" },
    { id: "city_adj", n: 4, s: "ccc ccc fff fff", aff: "EETG", pen: 2 },
    { id: "city_adj_road", n: 3, s: "ccc ccc frf frf", aff: "ESG", pen: 1 },
    { id: "city3", n: 4, s: "ccc ccc fff ccc", aff: "EEST", pen: 2 },
    { id: "city3_road", n: 2, s: "ccc ccc frf ccc", aff: "ES", pen: 1 },
    { id: "city4", n: 1, s: "ccc ccc ccc ccc", aff: "G", pen: 1 },
  ];
  // Wanderers: a real land tile (copy of an archetype) plus a one-shot event.
  const WSPEC = [["merchant", "curve", "T"], ["pilgrim", "straight", "S"], ["stormcaller", "city_cap", "E"], ["cartographer", "city_cap_road", "G"], ["warden", "city_adj", "S"], ["reveler", "temple", "G"]];

  const ARCH = {};      // id -> {id, types[12], segs[], rot[4]:{segs, segOf[12], sideType[4], adj[seg]=[city segs]}, temple}
  function buildArch(sp) {
    const sides = sp.s.split(" "), types = [];
    for (let s = 0; s < 4; s++) for (let k = 0; k < 3; k++) types.push(sides[s][k]);
    const par = []; for (let i = 0; i < 13; i++) par.push(i);
    const f = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; }, u = (a, b) => { par[f(a)] = f(b); };
    for (let p = 0; p < 12; p++) { const q = (p + 1) % 12; if (types[p] === types[q] && (types[p] === "f" || types[p] === "c")) u(p, q); }
    for (const j of sp.join || []) u(j[0] * 3 + 1, j[1] * 3 + 1);
    const roads = []; for (let s = 0; s < 4; s++) if (types[s * 3 + 1] === "r") roads.push(s * 3 + 1);
    if (roads.length === 2) u(roads[0], roads[1]);
    const groups = new Map();
    for (let p = 0; p < 12; p++) { const r = f(p); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(p); }
    let segs = [...groups.values()].map((sl) => ({ type: types[sl[0]], slots: sl })).sort((a, b) => a.slots[0] - b.slots[0]);
    if (sp.temple) segs.push({ type: "t", slots: [] });
    const arch = { id: sp.id, types, segs, temple: !!sp.temple, rot: [] };
    for (let r = 0; r < 4; r++) {
      const mapSlot = (p) => (((p / 3 | 0) + r) % 4) * 3 + (p % 3);
      const rsegs = segs.map((g) => ({ type: g.type, slots: g.slots.map(mapSlot).sort((a, b) => a - b) }));
      const segOf = new Array(12).fill(-1); rsegs.forEach((g, i) => g.slots.forEach((p) => { segOf[p] = i; }));
      const sideType = []; for (let w = 0; w < 4; w++) sideType.push(types[(((w - r) % 4 + 4) % 4) * 3 + 1]);
      const adj = rsegs.map((g, i) => { const out = new Set(); if (g.type === "f") for (const p of g.slots) for (const q of [(p + 11) % 12, (p + 1) % 12]) { const sg = segOf[q]; if (sg >= 0 && rsegs[sg].type === "c") out.add(sg); } return [...out]; });
      arch.rot.push({ segs: rsegs, segOf, sideType, adj });
    }
    return arch;
  }
  SPEC.forEach((sp) => { ARCH[sp.id] = buildArch(sp); });
  // tile instances: id 0 = start; 1..53 standard; 54..59 Wanderers
  const TILES = [];
  SPEC.forEach((sp) => { for (let i = 0; i < sp.n; i++) TILES.push({ arch: sp.id, aff: AFF_CH[sp.aff[i]], pen: sp.pen != null && i < sp.pen, wanderer: null }); });
  WSPEC.forEach((w) => TILES.push({ arch: w[1], aff: AFF_CH[w[2]], pen: false, wanderer: w[0] }));
  const STD = TILES.filter((t) => !t.wanderer).length;   // 54 (incl. start)

  /* ───────────────────────────── helpers ───────────────────────────── */
  function rng(seed) { let a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function shuffle(arr, rand) { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const t = arr[i]; arr[i] = arr[j]; arr[j] = t; } return arr; }
  const clone = (s) => JSON.parse(JSON.stringify(s));
  const K = (x, y) => x + "," + y;
  const parseK = (k) => { const i = k.indexOf(","); return [+k.slice(0, i), +k.slice(i + 1)]; };
  const archOf = (tid) => ARCH[TILES[tid].arch];
  const gweight = (s, m) => (m.kind === "guardian" ? GW[s.gtier[m.seat][m.gi]] : 1);

  /** every point goes through here: score, event and the per-seat breakdown (roads/cities/temples/fields/bonus/wanderers) stay in step */
  function scoreEv(s, ev, e) {
    s.scores[e.seat] += e.pts;
    if (!s.tally) { s.tally = []; for (let q = 0; q < s.n; q++) s.tally.push({ road: 0, city: 0, temple: 0, field: 0, bonus: 0, extra: 0 }); }
    const t = s.tally[e.seat], src = String(e.src || ""), bon = e.bon || 0, base = e.pts - bon;
    const cat = /^road/.test(src) ? "road" : /^city/.test(src) ? "city" : /^temple/.test(src) ? "temple" : /^field/.test(src) ? "field" : null;
    if (cat) { t[cat] += base; t.bonus += bon; } else t.extra += e.pts;
    ev.push(e);
  }
  function newGame(o) {
    o = o || {};
    const n = Math.max(2, Math.min(5, o.n | 0 || 2)), seed = (o.seed == null ? (Math.random() * 4294967296) : o.seed) >>> 0;
    const opts = { wanderers: o.wanderers !== false, affinityDepth: o.affinityDepth !== false, fieldAffinity: !!o.fieldAffinity, draft: !!o.draft };
    const ids = []; for (let i = 1; i < TILES.length; i++) if (opts.wanderers || !TILES[i].wanderer) ids.push(i);
    shuffle(ids, rng(seed));
    const s = { v: 1, n, seed, opts, bag: ids, discard: [], reserved: new Array(n).fill(null), board: {}, order: [], turn: 0, phase: "place", cur: null, offers: null, ev: null,
      meeples: [], gtier: [], scores: new Array(n).fill(0), tally: [], stats: [], turnNo: 0, over: false, result: null, last: null, ev0: [] };
    for (let q = 0; q < n; q++) { s.tally.push({ road: 0, city: 0, temple: 0, field: 0, bonus: 0, extra: 0 }); s.gtier.push([0, 0]); s.stats.push({ aw: 0, cities: 0 }); for (let i = 0; i < 6; i++) s.meeples.push({ id: "s" + q + "f" + i, seat: q, kind: "follower", gi: i, node: null }); for (let g = 0; g < 2; g++) s.meeples.push({ id: "s" + q + "g" + g, seat: q, kind: "guardian", gi: g, node: null }); }
    if (o.board) { /* test hook: caller will set up */ }
    putTile(s, 0, 0, 0, 0, TILES[0].aff);
    s.ev0 = beginTurn(s);
    return s;
  }
  function putTile(s, tid, x, y, rot, aff) { const k = K(x, y); s.board[k] = { t: tid, rot, x, y, aff: aff || TILES[tid].aff, i: s.order.length }; s.order.push(k); }

  /* ───────────────────────────── placement ───────────────────────────── */
  function fits(board, tid, x, y, rot) {
    if (board[K(x, y)]) return false;
    const R = archOf(tid).rot[rot]; let touch = false;
    for (let w = 0; w < 4; w++) {
      const nb = board[K(x + DX[w], y + DY[w])]; if (!nb) continue; touch = true;
      if (archOf(nb.t).rot[nb.rot].sideType[(w + 2) % 4] !== R.sideType[w]) return false;
    }
    return touch;
  }
  function frontier(board) {
    const seen = new Set(), out = [];
    for (const k in board) { const t = board[k]; for (let w = 0; w < 4; w++) { const x = t.x + DX[w], y = t.y + DY[w], kk = K(x, y); if (board[kk] || seen.has(kk)) continue; seen.add(kk); out.push([x, y]); } }
    return out;
  }
  function legalPlacements(s, tid) {
    if (tid == null) tid = s.cur;
    const out = [], fr = frontier(s.board);
    for (const c of fr) for (let r = 0; r < 4; r++) if (fits(s.board, tid, c[0], c[1], r)) out.push({ x: c[0], y: c[1], rot: r });
    return out;
  }
  /** pull the next playable tile for seat s.turn (reserved tile, a draft of 3, or the top of the bag), discarding unplaceable ones. */
  function beginTurn(s) {
    const ev = [];
    let guard = 0;
    while (!s.over && guard++ < 200) {
      const seat = s.turn;
      if (s.reserved[seat] != null) {
        const t = s.reserved[seat]; s.reserved[seat] = null;
        if (legalPlacements(s, t).length) { s.cur = t; s.offers = null; s.phase = "place"; ev.push({ k: "reserved", seat, tile: t }); return ev; }
        s.discard.push(t); ev.push({ k: "mulligan", seat, tile: t }); continue;
      }
      if (!s.bag.length) {
        if (s.reserved.some((r) => r != null)) { s.turn = (s.turn + 1) % s.n; ev.push({ k: "noTile", seat }); continue; }
        ev.push.apply(ev, finishGame(s)); return ev;
      }
      if (s.opts.draft && s.bag.length > 1) {
        const take = s.bag.splice(0, Math.min(3, s.bag.length)), ok = [];
        for (const t of take) { if (legalPlacements(s, t).length) ok.push(t); else { s.discard.push(t); ev.push({ k: "mulligan", seat, tile: t }); } }
        if (!ok.length) continue;
        if (ok.length === 1) { s.cur = ok[0]; s.offers = null; s.phase = "place"; ev.push({ k: "draw", seat, tile: ok[0] }); return ev; }
        s.offers = ok; s.cur = null; s.phase = "draft"; ev.push({ k: "offers", seat, tiles: ok.slice() }); return ev;
      }
      const t = s.bag.shift();
      if (legalPlacements(s, t).length) { s.cur = t; s.offers = null; s.phase = "place"; ev.push({ k: "draw", seat, tile: t }); return ev; }
      s.discard.push(t); ev.push({ k: "mulligan", seat, tile: t });
    }
    return ev;
  }
  /** draft mode: keep offer #i; the others go to the bottom of the bag. */
  function pickOffer(s, i) {
    if (s.phase !== "draft" || i < 0 || i >= s.offers.length) return null;
    const keep = s.offers[i]; for (let j = 0; j < s.offers.length; j++) if (j !== i) s.bag.push(s.offers[j]);
    s.cur = keep; s.offers = null; s.phase = "place"; return [{ k: "draw", seat: s.turn, tile: keep, picked: true }];
  }
  function place(s, x, y, rot) {
    if (s.phase !== "place" || !fits(s.board, s.cur, x, y, rot)) return null;
    const tid = s.cur, ev = [{ k: "place", seat: s.turn, tile: tid, x, y, rot }];
    putTile(s, tid, x, y, rot); s.last = K(x, y); s.cur = null; s.turnNo++;
    const w = TILES[tid].wanderer;
    if (w) { ev.push({ k: "wanderer", seat: s.turn, w }); ev.push.apply(ev, startEvent(s, w)); } else s.phase = "deploy";
    return ev;
  }
  function startEvent(s, w) {
    const seat = s.turn, ev = [];
    s.phase = "deploy"; s.ev = null;
    if (w === "reveler") { for (let q = 0; q < s.n; q++) { const p = q === seat ? 2 : 1; scoreEv(s, ev, { k: "score", seat: q, pts: p, src: "Reveler", why: [] }); } }
    else if (w === "merchant") {
      const an = analyze(s); let c = 0;
      for (const f of an.feats) if (f.type === "road" && !f.complete && f.meeples.some((id) => mById(s, id).seat === seat)) c++;
      if (c) { scoreEv(s, ev, { k: "score", seat, pts: 2 * c, src: "Merchant", why: [c + " open road" + (c > 1 ? "s" : "")] }); }
    } else if (w === "stormcaller") {
      if (s.bag.length) {
        const aff = TILES[s.bag[0]].aff, an = analyze(s), got = new Set();
        for (const f of an.feats) { if (!f.meeples.length) continue; if (f.keys.some((k) => s.board[k].aff === aff)) for (const id of f.meeples) got.add(mById(s, id).seat); }
        ev.push({ k: "reveal", seat, tile: s.bag[0], aff });
        for (const q of [...got].sort((a, b) => a - b)) { scoreEv(s, ev, { k: "score", seat: q, pts: 1, src: "Stormcaller", why: [aff] }); }
      }
    } else if (w === "pilgrim") { if (s.meeples.some((m) => m.seat === seat && m.node)) { s.phase = "event"; s.ev = { w, seat }; ev.push({ k: "askEvent", w }); } }
    else if (w === "cartographer") { if (s.bag.length >= 2) { const two = s.bag.splice(0, 2); s.phase = "event"; s.ev = { w, seat, tiles: two }; ev.push({ k: "askEvent", w, tiles: two.slice() }); } }
    else if (w === "warden") { s.phase = "event"; s.ev = { w, seat }; ev.push({ k: "askEvent", w }); }
    return ev;
  }
  /** choice: pilgrim {recall:id|null} · cartographer {keep:0|1} · warden {key,aff}|null */
  function resolveEvent(s, ch) {
    if (s.phase !== "event" || !s.ev) return null;
    const e = s.ev, seat = e.seat, ev = [];
    if (e.w === "pilgrim") {
      if (ch && ch.recall) { const m = mById(s, ch.recall); if (!m || m.seat !== seat || !m.node) return null; m.node = null; ev.push({ k: "recall", seat, id: m.id }); }
    } else if (e.w === "cartographer") {
      const keep = ch && ch.keep === 1 ? 1 : 0; s.reserved[seat] = e.tiles[keep]; s.bag.push(e.tiles[1 - keep]); ev.push({ k: "reserve", seat, tile: e.tiles[keep] });
    } else if (e.w === "warden") {
      if (ch && ch.key && s.board[ch.key] && AFFS.indexOf(ch.aff) >= 0) { const old = s.board[ch.key].aff; s.board[ch.key].aff = ch.aff; ev.push({ k: "retint", seat, key: ch.key, from: old, aff: ch.aff }); }
    }
    s.ev = null; s.phase = "deploy"; return ev;
  }
  function mById(s, id) { for (let i = 0; i < s.meeples.length; i++) if (s.meeples[i].id === id) return s.meeples[i]; return null; }
  const supply = (s, seat, kind) => s.meeples.filter((m) => m.seat === seat && !m.node && m.kind === kind);

  /* ───────────────────────────── feature graph ───────────────────────────── */
  /** Rebuilds the union-find feature graph of the whole board (60 tiles: ~0.1 ms). */
  function analyze(s) {
    const ord = s.order, nT = ord.length, base = new Int32Array(nT + 1);
    const tiles = new Array(nT);
    let N = 0;
    for (let i = 0; i < nT; i++) { const p = s.board[ord[i]]; tiles[i] = p; base[i] = N; N += archOf(p.t).segs.length; }
    const par = new Int32Array(N); for (let i = 0; i < N; i++) par[i] = i;
    const find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
    for (let i = 0; i < nT; i++) {
      const p = tiles[i], R = archOf(p.t).rot[p.rot];
      for (let w = 1; w <= 2; w++) {
        const nb = s.board[K(p.x + DX[w], p.y + DY[w])]; if (!nb) continue;
        const NR = archOf(nb.t).rot[nb.rot], bj = base[nb.i], v = (w + 2) % 4;
        for (let k = 0; k < 3; k++) { const a = base[i] + R.segOf[w * 3 + k], b = bj + NR.segOf[v * 3 + 2 - k]; par[find(a)] = find(b); }
      }
    }
    const feats = [], byRoot = new Map(), nodeFeat = new Int32Array(N);
    const mk = (type, root) => { const f = { id: feats.length, type, root, nodes: [], keys: [], pen: 0, open: 0, complete: false, meeples: [], tilesI: [] }; feats.push(f); byRoot.set(root, f); return f; };
    for (let i = 0; i < nT; i++) {
      const p = tiles[i], A = archOf(p.t), R = A.rot[p.rot];
      for (let g = 0; g < R.segs.length; g++) {
        const sg = R.segs[g], node = base[i] + g, rt = sg.type === "t" ? node : find(node);
        let f = byRoot.get(rt); if (!f) f = mk(KIND_OF[sg.type], rt);
        f.nodes.push(node); nodeFeat[node] = f.id;
        if (f.tilesI.indexOf(i) < 0) { f.tilesI.push(i); f.keys.push(ord[i]); }
        if (sg.type === "c" && TILES[p.t].pen) f.pen++;
        if (sg.type === "c" || sg.type === "r") for (let w = 0; w < 4; w++) if (sg.slots.indexOf(w * 3 + 1) >= 0 && !s.board[K(p.x + DX[w], p.y + DY[w])]) f.open++;
      }
    }
    for (const f of feats) {
      if (f.type === "road" || f.type === "city") f.complete = f.open === 0;
      else if (f.type === "temple") { const p = tiles[f.tilesI[0]]; let c = 0; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if ((dx || dy) && s.board[K(p.x + dx, p.y + dy)]) c++; f.nb = c; f.complete = c === 8; f.keys = []; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const k = K(p.x + dx, p.y + dy); if (s.board[k]) f.keys.push(k); } }
    }
    const nodeOf = (x, y, seg) => base[s.board[K(x, y)].i] + seg;
    for (const m of s.meeples) if (m.node) { const nd = nodeOf(m.node.x, m.node.y, m.node.seg); feats[nodeFeat[nd]].meeples.push(m.id); }
    return { feats, nodeFeat, base, nodeOf, tiles };
  }
  const featureOf = (an, x, y, seg) => an.feats[an.nodeFeat[an.nodeOf(x, y, seg)]];
  function affinityOf(s, f) {
    const tally = {}; let tot = 0;
    for (const k of f.keys) { const a = s.board[k].aff; tally[a] = (tally[a] || 0) + 1; tot++; }
    let top = null, mx = 0; for (const a of AFFS) if ((tally[a] || 0) > mx) { mx = tally[a]; top = a; }
    return { tally, tot, top, mx, pure: mx === tot && tot > 0 };
  }
  /** points a feature is worth right now. complete=false -> end-of-game rate. Returns {base, aff:{kind,pts,aff}, total} */
  function valueOf(s, f, complete) {
    const nT = f.type === "temple" ? 0 : f.keys.length; let base = 0;
    if (f.type === "road") base = nT; else if (f.type === "city") base = complete ? 2 * nT + 2 * f.pen : nT + f.pen;
    else if (f.type === "temple") base = complete ? 9 : 1 + (f.nb || 0);
    let aff = { kind: "none", pts: 0, aff: null };
    if (f.type !== "field" && !(f.type === "temple" && !complete)) {
      const a = affinityOf(s, f);
      if (a.pure) aff = { kind: "harmony", pts: (f.type === "city" && !complete) ? 1 : 3, aff: a.top };
      else if (s.opts.affinityDepth && a.mx * 2 > a.tot) aff = { kind: "resonance", pts: (f.type === "city" && !complete) ? 0 : 1, aff: a.top };
    }
    return { base, aff, total: base + aff.pts };
  }
  /** majority: seats holding the most weight on a feature -> sorted seat list */
  function majority(s, f) {
    const w = {}; for (const id of f.meeples) { const m = mById(s, id); w[m.seat] = (w[m.seat] || 0) + gweight(s, m); }
    let mx = 0; for (const k in w) if (w[k] > mx) mx = w[k];
    return { weights: w, winners: mx ? Object.keys(w).filter((k) => w[k] === mx).map(Number).sort((a, b) => a - b) : [] };
  }
  function returnPieces(s, f) { for (const id of f.meeples) mById(s, id).node = null; }
  function gtierUp(s, f, ev) {
    for (const id of f.meeples) { const m = mById(s, id); if (m.kind === "guardian" && s.gtier[m.seat][m.gi] < 3) { s.gtier[m.seat][m.gi]++; ev.push({ k: "tier", seat: m.seat, id: m.id, tier: s.gtier[m.seat][m.gi], name: GNAME[s.gtier[m.seat][m.gi]] }); } }
  }
  /** Ascendant Realm Pulse: +2 for each OTHER unfinished feature that `seat` holds a piece on and that touches the scored one. */
  function realmPulse(s, an, scoredKeys, exceptIds, seat, ev) {
    const near = new Set(); for (const k of scoredKeys) { const [x, y] = parseK(k); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) near.add(K(x + dx, y + dy)); }
    let c = 0;
    for (const f of an.feats) { if (f.complete || exceptIds.has(f.id) || f.type === "field") continue; if (!f.meeples.some((id) => mById(s, id).seat === seat)) continue; if (f.keys.some((k) => near.has(k))) c++; }
    if (c) { scoreEv(s, ev, { k: "score", seat, pts: 2 * c, src: "Realm Pulse", why: [c + " nearby"], pulse: true }); }
  }
  function scoreComplete(s, an, f, ev) {
    const v = valueOf(s, f, true), mj = majority(s, f);
    const harmony = v.aff.kind === "harmony";
    ev.push({ k: "done", type: f.type, keys: f.keys.slice(), pts: v.base, aff: v.aff, pen: f.pen, empty: !f.meeples.length, nodes: f.nodes.length });
    if (f.type === "city") for (const q of mj.winners) s.stats[q].cities++;
    const had = f.meeples.map((id) => mById(s, id));
    if (harmony) gtierUp(s, f, ev);
    for (const q of mj.winners) {
      let pts = v.total; const why = [];
      why.push(f.type === "city" ? (f.keys.length + " tiles" + (f.pen ? " + " + f.pen + " pennant" + (f.pen > 1 ? "s" : "") : "")) : f.type === "road" ? f.keys.length + " tiles" : "temple");
      if (v.aff.pts) why.push((harmony ? "Harmony " : "Resonance ") + v.aff.aff + " +" + v.aff.pts);
      const wd = had.some((m) => m.seat === q && m.kind === "guardian" && s.gtier[q][m.gi] >= 1);
      if (wd) { pts += 1; why.push("Warden +1"); }
      if (harmony) s.stats[q].aw++;
      scoreEv(s, ev, { k: "score", seat: q, pts, bon: pts - v.base, src: f.type, why, keys: f.keys.slice(), aff: v.aff.kind !== "none" ? v.aff : null, complete: true, guard: had.some((m) => m.seat === q && m.kind === "guardian") });
      if (had.some((m) => m.seat === q && m.kind === "guardian" && s.gtier[q][m.gi] >= 3)) realmPulse(s, an, f.keys, new Set([f.id]), q, ev);
    }
    returnPieces(s, f);
  }
  /** after the deploy step: score every feature the new tile completed (and temples it finished). */
  function settle(s) {
    const ev = [];
    const an = analyze(s), lastP = s.board[s.last], done = new Set();
    const cands = new Set(); const li = lastP.i, A = archOf(lastP.t), R = A.rot[lastP.rot];
    for (let g = 0; g < R.segs.length; g++) cands.add(an.nodeFeat[an.base[li] + g]);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const q = s.board[K(lastP.x + dx, lastP.y + dy)]; if (!q || !archOf(q.t).temple) continue; const g = archOf(q.t).segs.length - 1; cands.add(an.nodeFeat[an.base[q.i] + g]); }
    const list = [...cands].map((id) => an.feats[id]).filter((f) => f.complete && f.type !== "field").sort((a, b) => a.id - b.id);
    for (const f of list) { if (done.has(f.id)) continue; done.add(f.id); scoreComplete(s, an, f, ev); }
    return ev;
  }
  function finishTurn(s, ev) {
    ev.push.apply(ev, settle(s));
    s.turn = (s.turn + 1) % s.n; s.phase = "place";
    ev.push.apply(ev, beginTurn(s));
    return ev;
  }

  /* ───────────────────────────── deploy / retrieve ───────────────────────────── */
  /** deploy choices on the tile just placed: [{seg, type, canFollower, canGuardian}] (unoccupied features only) */
  function deployOptions(s) {
    if (s.phase !== "deploy") return [];
    const an = analyze(s), p = s.board[s.last], R = archOf(p.t).rot[p.rot], seat = s.turn, out = [], seenF = new Set();
    const hasF = supply(s, seat, "follower").length > 0, hasG = supply(s, seat, "guardian").length > 0;
    if (!hasF && !hasG) return out;
    for (let g = 0; g < R.segs.length; g++) {
      const f = an.feats[an.nodeFeat[an.base[p.i] + g]];
      if (f.meeples.length || seenF.has(f.id)) continue;
      seenF.add(f.id);
      out.push({ seg: g, type: f.type, canFollower: hasF, canGuardian: hasG });
    }
    return out;
  }
  /** Sentinel (tier>=2) Guardians a player may retrieve instead of deploying */
  function retrievable(s, seat) {
    if (seat == null) seat = s.turn;
    return s.meeples.filter((m) => m.seat === seat && m.kind === "guardian" && m.node && s.gtier[seat][m.gi] >= 2).map((m) => m.id);
  }
  function deploy(s, d) {
    if (s.phase !== "deploy") return null;
    const ev = [], seat = s.turn;
    if (d && d.retrieve) {
      if (retrievable(s, seat).indexOf(d.retrieve) < 0) return null;
      const m = mById(s, d.retrieve), an = analyze(s), f = featureOf(an, m.node.x, m.node.y, m.node.seg), v = valueOf(s, f, false);
      let pts = v.total; const why = ["unfinished, " + (f.type === "city" ? "half rate" : "as it stands")];
      ev.push({ k: "retrieve", seat, id: m.id, keys: f.keys.slice() }); scoreEv(s, ev, { k: "score", seat, pts, bon: v.aff.pts, src: f.type + " (retrieved)", why, keys: f.keys.slice() });
      if (s.gtier[seat][m.gi] >= 3) realmPulse(s, an, f.keys, new Set([f.id]), seat, ev);
      m.node = null;
      return finishTurn(s, ev);
    }
    if (d && d.seg != null) {
      const opt = deployOptions(s).find((o) => o.seg === d.seg); if (!opt) return null;
      const piece = d.piece === "guardian" ? "guardian" : "follower";
      if ((piece === "guardian" && !opt.canGuardian) || (piece === "follower" && !opt.canFollower)) return null;
      const m = supply(s, seat, piece)[0], p = s.board[s.last];
      m.node = { x: p.x, y: p.y, seg: d.seg }; ev.push({ k: "deploy", seat, id: m.id, piece, x: p.x, y: p.y, seg: d.seg, type: opt.type });
    }
    return finishTurn(s, ev);
  }

  /* ───────────────────────────── end of game ───────────────────────────── */
  function finishGame(s) {
    const ev = [];
    if (s.over) return ev;
    s.over = true; s.phase = "over"; s.cur = null;
    const an = analyze(s);
    // 1. unfinished roads / cities / temples
    for (const f of an.feats) {
      if (f.type === "field" || f.complete || !f.meeples.length) continue;
      const v = valueOf(s, f, false), mj = majority(s, f);
      ev.push({ k: "endFeature", type: f.type, keys: f.keys.slice(), pts: v.base, aff: v.aff });
      for (const q of mj.winners) { scoreEv(s, ev, { k: "score", seat: q, pts: v.total, bon: v.aff.pts, src: f.type + " (unfinished)", why: [f.keys.length + " tiles" + (v.aff.pts ? ", " + v.aff.kind + " +" + v.aff.pts : "")], keys: f.keys.slice(), end: true }); }
    }
    // 2. fields: 3 per completed city touched
    for (const f of an.feats) {
      if (f.type !== "field") continue;
      const cities = new Set();
      for (const nd of f.nodes) {
        // locate tile + seg of node
        let i = an.base.length - 2; while (an.base[i] > nd) i--;
        const p = an.tiles[i], R = archOf(p.t).rot[p.rot], g = nd - an.base[i];
        for (const cg of R.adj[g]) { const cf = an.feats[an.nodeFeat[an.base[i] + cg]]; if (cf.complete) cities.add(cf.id); }
      }
      if (!f.meeples.length) continue;
      const mj = majority(s, f), cl = [...cities].sort((a, b) => a - b).map((id) => an.feats[id]);
      let pts = 3 * cl.length, why = [cl.length + " completed " + (cl.length === 1 ? "city" : "cities") + " x 3"];
      if (cl.length && s.opts.fieldAffinity && cl.every((c) => { const a = affinityOf(s, c); return a.pure && a.top === affinityOf(s, cl[0]).top; })) { pts += 2; why.push("field affinity +2"); }
      ev.push({ k: "endField", keys: f.keys.slice(), cities: cl.map((c) => c.keys.slice()), pts, winners: mj.winners.slice() });
      if (!pts) continue;
      for (const q of mj.winners) { scoreEv(s, ev, { k: "score", seat: q, pts, bon: pts - 3 * cl.length, src: "field", why, keys: f.keys.slice(), cityKeys: cl.map((c) => c.keys.slice()), end: true }); }
    }
    for (const m of s.meeples) m.node = null;
    // result
    const top = Math.max.apply(null, s.scores); let w = []; for (let q = 0; q < s.n; q++) if (s.scores[q] === top) w.push(q);
    let how = "score";
    if (w.length > 1) { const mx = Math.max.apply(null, w.map((q) => s.stats[q].aw)); const w2 = w.filter((q) => s.stats[q].aw === mx); if (w2.length < w.length) how = "awakened"; w = w2; }
    if (w.length > 1) { const mx = Math.max.apply(null, w.map((q) => s.stats[q].cities)); const w3 = w.filter((q) => s.stats[q].cities === mx); if (w3.length < w.length) how = "cities"; w = w3; }
    s.result = { winners: w, scores: s.scores.slice(), how, stats: s.stats.map((x) => ({ aw: x.aw, cities: x.cities })) };
    ev.push({ k: "over", result: s.result });
    return ev;
  }

  /* ───────────────────────────── AI ───────────────────────────── */
  // unseen-tile statistics for "can this open end still be closed?"
  function unseenCounts(s) {
    const c = {}; const add = (t) => { const a = TILES[t].arch; c[a] = (c[a] || 0) + 1; };
    s.bag.forEach(add); if (s.offers) s.offers.forEach(add); s.reserved.forEach((t) => { if (t != null) add(t); });
    return c;
  }
  function makeCtx(s) { return { un: unseenCounts(s), cache: new Map(), R: Math.max(1, s.bag.length) }; }
  function fitCount(s, ctx, x, y) {
    let sig = ""; for (let w = 0; w < 4; w++) { const nb = s.board[K(x + DX[w], y + DY[w])]; sig += nb ? archOf(nb.t).rot[nb.rot].sideType[(w + 2) % 4] : "-"; }
    let v = ctx.cache.get(sig); if (v != null) return v;
    v = 0;
    for (const a in ctx.un) { const A = ARCH[a]; let ok = false; for (let r = 0; r < 4 && !ok; r++) { const st = A.rot[r].sideType; ok = true; for (let w = 0; w < 4; w++) if (sig[w] !== "-" && sig[w] !== st[w]) { ok = false; break; } } if (ok) v += ctx.un[a]; }
    ctx.cache.set(sig, v); return v;
  }
  function closeProb(s, an, ctx, f) {
    let P = 1; const R = ctx.R;
    for (const nd of f.nodes) {
      let i = an.base.length - 2; while (an.base[i] > nd) i--;
      const p = an.tiles[i], Rr = archOf(p.t).rot[p.rot], g = nd - an.base[i], sg = Rr.segs[g];
      if (sg.type === "c" || sg.type === "r") for (let w = 0; w < 4; w++) if (sg.slots.indexOf(w * 3 + 1) >= 0) {
        const cx = p.x + DX[w], cy = p.y + DY[w]; if (s.board[K(cx, cy)]) continue;
        const fit = fitCount(s, ctx, cx, cy), pe = fit <= 0 ? 0 : 1 - Math.pow(1 - Math.min(1, fit / R), Math.max(1, R * 0.7));
        P *= pe;
      }
    }
    return P;
  }
  const LV = { gentle: { opp: 0, liq: 0.2, fieldInc: 0, fieldDone: 0, tier: 0, noise: 4, shape: 0.8 }, balanced: { opp: 0.3, liq: 0.4, fieldInc: 0.25, fieldDone: 0.9, tier: 0.4, noise: 1.1, shape: 2.3 }, fierce: { opp: 0.6, liq: 0.95, fieldInc: 0.5, fieldDone: 1, tier: 1.1, noise: 0, shape: 3.2 } };
  /** heuristic worth of the position for `me`: points + expected value of everything still on the board */
  function evalPos(s, me, L, ctx) {
    if (typeof L === "string") L = LV[L] || LV.balanced;
    const an = analyze(s), n = s.n, pot = new Array(n).fill(0);
    const fieldCity = (f) => {
      const cities = new Map();
      for (const nd of f.nodes) { let i = an.base.length - 2; while (an.base[i] > nd) i--; const p = an.tiles[i], R = archOf(p.t).rot[p.rot], g = nd - an.base[i]; for (const cg of R.adj[g]) { const cf = an.feats[an.nodeFeat[an.base[i] + cg]]; cities.set(cf.id, cf); } }
      return [...cities.values()];
    };
    for (const f of an.feats) {
      if (!f.meeples.length) continue;
      const mj = majority(s, f); if (!mj.winners.length) continue;
      let ev = 0;
      if (f.type === "field") {
        let dn = 0, inc = 0; for (const c of fieldCity(f)) { if (c.complete) dn++; else inc += closeProb(s, an, ctx, c); }
        ev = 3 * dn * L.fieldDone + 3 * inc * L.fieldInc;
        if (!ctx.endgame) ev *= 1;
      } else if (f.complete) { ev = 0; }
      else {
        const full = valueOf(s, f, true).total + 1, part = valueOf(s, f, false).total, P = closeProb(s, an, ctx, f);
        ev = P * full + (1 - P) * part;
      }
      for (const q of mj.winners) pot[q] += ev;
    }
    const liq = (q) => { let v = supply(s, q, "follower").length * L.liq * Math.min(1, ctx.R / 12); v += s.gtier[q].reduce((a, t) => a + t * L.tier, 0); return v; };
    // board shape: finished features give pieces back and keep the realm tidy; every open end is a promise the bag must keep
    let shape = 0; if (L.shape) { for (const f of an.feats) { if (f.type === "field") continue; if (f.complete) shape += 1.2; else shape -= 0.35 * f.open; } shape *= L.shape; }
    const mine = s.scores[me] + pot[me] + liq(me) + shape;
    let sum = 0, mx = -1e9; for (let q = 0; q < n; q++) if (q !== me) { const v = s.scores[q] + pot[q] + liq(q) * 0.5; sum += v; if (v > mx) mx = v; }
    const avg = sum / (n - 1);
    return mine - L.opp * (0.5 * avg + 0.5 * mx) - (1 - L.opp) * 0 * avg + (L.opp ? 0 : 0);
  }
  /** apply deploy/retrieve + scoring on a clone and return its evaluation */
  function evalCandidate(s0, seat, L, ctx, dep) {
    const s = clone(s0); deploy(s, dep || null);
    return evalPos(s, seat, L, ctx);
  }
  function eventPick(s, seat, level, ctx, rand) {
    const e = s.ev; if (!e) return null;
    if (e.w === "cartographer") {
      const fl = e.tiles.map((t) => legalPlacements(s, t).length), ci = e.tiles.map((t) => (TILES[t].arch.indexOf("city") === 0 ? 1 : 0));
      if (level === "gentle") return { keep: rand() < 0.5 ? 0 : 1 };
      return { keep: (fl[1] + ci[1] * 3) > (fl[0] + ci[0] * 3) ? 1 : 0 };
    }
    if (e.w === "pilgrim") {
      if (level === "gentle") return null;
      const an = analyze(s); let worst = null, wv = 0.35;
      for (const f of an.feats) { if (f.complete || !f.meeples.length) continue; for (const id of f.meeples) { const m = mById(s, id); if (m.seat !== seat) continue; if (f.type === "field") continue; const P = closeProb(s, an, ctx, f); if (P < wv && majority(s, f).winners.indexOf(seat) >= 0) { wv = P; worst = id; } } }
      return worst ? { recall: worst } : null;
    }
    if (e.w === "warden") {
      if (level === "gentle") return null;
      const an = analyze(s); let best = null, bv = 0.01;
      for (const f of an.feats) {
        if (f.type === "field" || f.complete || !f.meeples.length) continue; const mj = majority(s, f); if (mj.winners.indexOf(seat) < 0) continue;
        const a0 = affinityOf(s, f); if (f.keys.length < 2) continue;
        for (const aff of AFFS) { if (aff === a0.top && a0.pure) continue; const off = f.keys.filter((k) => s.board[k].aff !== aff); if (off.length === 1) { const g = (f.type === "city" ? 3 : 3) * closeProb(s, an, ctx, f); if (g > bv) { bv = g; best = { key: off[0], aff }; } } }
      }
      return best;
    }
    return null;
  }
  /** One full turn for the seat to move: {x,y,rot, ev, dep} (dep: {seg,piece}|{retrieve}|null; pick: draft index). Always legal. */
  function planTurn(s0, level, opts) {
    opts = opts || {}; level = LV[level] ? level : "balanced";
    const rand = opts.rand || Math.random, seat = s0.turn, L = Object.assign({}, LV[level], opts.lv || {}), t0 = Date.now(), budget = opts.timeMs || 2500;
    let s = s0;
    let pick = null;
    if (s.phase === "draft") {
      // choose the offer with the best best-placement
      let bv = -1e9;
      for (let i = 0; i < s.offers.length; i++) { const c = clone(s); pickOffer(c, i); const ctx = makeCtx(c), sub = planTurn(c, level === "fierce" ? "balanced" : level, { rand, timeMs: 400 }); const v = (sub ? sub.value : 0) + (level === "gentle" ? rand() * 8 : 0); if (v > bv) { bv = v; pick = i; } }
      s = clone(s0); pickOffer(s, pick);
    }
    const ctx = makeCtx(s), cands = legalPlacements(s, s.cur);
    if (!cands.length) return null;
    let best = null, bv = -1e18;
    // order: try the most promising first so a time cut still returns something good
    for (let ci = 0; ci < cands.length; ci++) {
      if (ci > 6 && Date.now() - t0 > budget) break;
      const c = cands[ci], t = clone(s);
      place(t, c.x, c.y, c.rot);
      let evc = null;
      if (t.phase === "event") { evc = eventPick(t, seat, level, ctx, rand); resolveEvent(t, evc); }
      const options = [null];
      for (const o of deployOptions(t)) {
        if (level === "gentle" && o.type === "field") continue;
        if (o.canFollower) options.push({ seg: o.seg, piece: "follower" });
        if (o.canGuardian && level !== "gentle") options.push({ seg: o.seg, piece: "guardian" });
        else if (o.canGuardian && !o.canFollower) options.push({ seg: o.seg, piece: "guardian" });
      }
      if (level !== "gentle") for (const id of retrievable(t, seat)) options.push({ retrieve: id });
      for (const d of options) {
        let v = evalCandidate(t, seat, L, ctx, d);
        if (d && d.piece === "guardian") v -= (level === "fierce" ? 0.6 : 0.2);
        if (d && level === "gentle") v -= rand() < 0.5 ? 100 : 0;                       // gentle rarely bothers with pieces
        v += (L.noise ? (rand() - 0.5) * 2 * L.noise * 4 : 0);
        if (v > bv) { bv = v; best = { x: c.x, y: c.y, rot: c.rot, ev: evc, dep: d, value: v }; }
      }
    }
    if (best && pick != null) best.pick = pick;
    return best;
  }
  /** apply a plan made by planTurn to the live state; returns the concatenated events (also usable by remote clients) */
  function applyPlan(s, p) {
    let ev = [];
    if (s.phase === "draft") { const e = pickOffer(s, p.pick == null ? 0 : p.pick); if (!e) return null; ev = ev.concat(e); }
    let r = place(s, p.x, p.y, p.rot); if (!r) return null; ev = ev.concat(r);
    if (s.phase === "event") { r = resolveEvent(s, p.ev || null); if (!r) return null; ev = ev.concat(r); }
    r = deploy(s, p.dep || null); if (!r) return null;
    return ev.concat(r);
  }
  /** simple always-legal move (timeouts, fallback) */
  function randomPlan(s, rand) {
    rand = rand || Math.random; const t = clone(s); let pick = null;
    if (t.phase === "draft") { pick = 0; pickOffer(t, 0); }
    const c = legalPlacements(t, t.cur); if (!c.length) return null; const p = c[Math.floor(rand() * c.length)];
    let evc = null; place(t, p.x, p.y, p.rot);
    if (t.phase === "event") { const e = t.ev; if (e.w === "cartographer") evc = { keep: 0 }; }
    const opts = deployOptions(t); let dep = null; if (opts.length && rand() < 0.6) { const o = opts[Math.floor(rand() * opts.length)]; dep = { seg: o.seg, piece: o.canFollower ? "follower" : "guardian" }; }
    return { x: p.x, y: p.y, rot: p.rot, ev: evc, dep, pick };
  }

  /* ───────────────────────────── queries for the UI ───────────────────────────── */
  /** every (tile, segment) a feature spans: [{x,y,seg}] */
  function partsOf(an, f) { const out = []; for (const nd of f.nodes) { let i = an.base.length - 2; while (an.base[i] > nd) i--; const p = an.tiles[i]; out.push({ x: p.x, y: p.y, seg: nd - an.base[i] }); } return out; }
  /** the feature (in a fresh analysis) with this type and exactly this set of tile keys — used to light up a feature an event reports */
  function findFeature(s, type, keys) {
    const an = analyze(s), want = keys.slice().sort().join("|");
    for (const f of an.feats) if (f.type === type && f.keys.slice().sort().join("|") === want) return { an, f, parts: partsOf(an, f) };
    return null;
  }
  /** what completing/closing would pay for a hypothetical placement of the current tile (for the ghost preview) */
  function previewPlacement(s, x, y, rot) {
    const t = clone(s); if (!place(t, x, y, rot)) return null;
    if (t.phase === "event") resolveEvent(t, null);
    const before = t.scores.slice(), seat = s.turn, ev = deploy(t, null) || [];
    const dn = ev.filter((e) => e.k === "done"), done = dn.filter((e) => !e.empty).length; return { gain: t.scores[seat] - before[seat], done, completes: dn.map((e) => ({ type: e.type, tiles: e.keys.length, pts: e.pts + (e.aff ? e.aff.pts : 0), mine: !e.empty })) };
  }
  /** the field a farmer on (x,y,seg) would sit in: the tiles/segments it spans and the completed/open cities it touches */
  function fieldInfo(s, x, y, seg) {
    const an = analyze(s), f = featureOf(an, x, y, seg); if (f.type !== "field") return null;
    const cities = new Map(), parts = [];
    for (const nd of f.nodes) { let i = an.base.length - 2; while (an.base[i] > nd) i--; const p = an.tiles[i], R = archOf(p.t).rot[p.rot], g = nd - an.base[i]; parts.push({ x: p.x, y: p.y, seg: g }); for (const cg of R.adj[g]) { const cf = an.feats[an.nodeFeat[an.base[i] + cg]]; cities.set(cf.id, cf); } }
    const cl = [...cities.values()], done = cl.filter((c) => c.complete);
    return { parts, doneCities: done.length, openCities: cl.length - done.length, would: 3 * done.length, cityKeys: cl.map((c) => ({ keys: c.keys.slice(), complete: c.complete, parts: partsOf(an, c) })) };
  }
  /** feature a segment belongs to: {type, parts:[{x,y,seg}], keys, complete, open, value, majority, meeples} */
  function featureInfo(s, x, y, seg) {
    const an = analyze(s), f = featureOf(an, x, y, seg), parts = [];
    for (const nd of f.nodes) { let i = an.base.length - 2; while (an.base[i] > nd) i--; const p = an.tiles[i]; parts.push({ x: p.x, y: p.y, seg: nd - an.base[i] }); }
    const v = f.type === "field" ? null : valueOf(s, f, f.complete), mj = majority(s, f);
    return { type: f.type, parts, keys: f.keys.slice(), complete: f.complete, open: f.open, value: v ? v.total : 0, aff: v ? v.aff : null, winners: mj.winners, weights: mj.weights, meeples: f.meeples.slice() };
  }
  function boardHash(s) {
    const t = s.order.map((k) => { const p = s.board[k]; return k + ":" + p.t + "." + p.rot + p.aff[0]; }).join("|");
    const m = s.meeples.filter((x) => x.node).map((x) => x.id + "@" + x.node.x + "," + x.node.y + "," + x.node.seg).sort().join(",");
    return t + "||" + m + "||" + s.scores.join(",") + "|" + s.bag.length + "|" + s.turn + "|" + s.phase + "|" + s.gtier.map((g) => g.join("")).join(".");
  }
  /** an independent recount helper used by the tests: complete flood-fill of the slot grid (no union-find). */
  function naiveFeatures(s) {
    // node = "x,y,slot"; links: perimeter + join + road join (via arch segs) and across edges. BFS.
    const adj = new Map(), key = (x, y, p) => x + "," + y + "," + p, add = (a, b) => { if (!adj.has(a)) adj.set(a, new Set()); if (!adj.has(b)) adj.set(b, new Set()); adj.get(a).add(b); adj.get(b).add(a); };
    const cen = [];
    for (const k in s.board) {
      const p = s.board[k], R = archOf(p.t).rot[p.rot];
      for (const g of R.segs) { if (g.type === "t") { cen.push(p); continue; } for (let i = 1; i < g.slots.length; i++) add(key(p.x, p.y, g.slots[0]), key(p.x, p.y, g.slots[i])); if (g.slots.length === 1) add(key(p.x, p.y, g.slots[0]), key(p.x, p.y, g.slots[0])); }
      for (let w = 0; w < 4; w++) { const nb = s.board[K(p.x + DX[w], p.y + DY[w])]; if (!nb) continue; for (let kk = 0; kk < 3; kk++) add(key(p.x, p.y, w * 3 + kk), key(nb.x, nb.y, ((w + 2) % 4) * 3 + 2 - kk)); }
    }
    const seen = new Set(), out = [];
    for (const a of adj.keys()) {
      if (seen.has(a)) continue; const comp = [a]; seen.add(a);
      for (let i = 0; i < comp.length; i++) for (const b of adj.get(comp[i])) if (!seen.has(b)) { seen.add(b); comp.push(b); }
      const [x, y, p] = a.split(",").map(Number), t = archOf(s.board[K(x, y)].t).rot[s.board[K(x, y)].rot].segs.find((g) => g.slots.indexOf(p) >= 0).type;
      const tiles = new Set(comp.map((c) => { const q = c.split(","); return q[0] + "," + q[1]; }));
      let pen = 0, open = 0;
      for (const tk of tiles) { const tp = s.board[tk]; }
      const cityTiles = new Set(); if (t === "c") for (const c of comp) { const q = c.split(","); const tp = s.board[q[0] + "," + q[1]]; if (TILES[tp.t].pen) cityTiles.add(q[0] + "," + q[1]); }
      pen = cityTiles.size;
      for (const c of comp) { const q = c.split(",").map(Number), sl = q[2]; if (sl % 3 === 1 && (t === "c" || t === "r")) { const w = (sl / 3) | 0; if (!s.board[K(q[0] + DX[w], q[1] + DY[w])]) open++; } }
      out.push({ type: KIND_OF[t], tiles: [...tiles].sort(), pen, open, complete: open === 0 && t !== "f", slots: comp });
    }
    return { feats: out, temples: cen.map((p) => { let c = 0; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if ((dx || dy) && s.board[K(p.x + dx, p.y + dy)]) c++; return { x: p.x, y: p.y, nb: c, complete: c === 8 }; }) };
  }

  const API = {
    partsOf, findFeature, SPEC, ARCH, TILES, STD, AFFS, GW, GNAME, LEVELS, LEVEL_ORDER, WANDERERS, KIND_OF, DX, DY,
    LV, rng, shuffle, clone, K, parseK, putTile, newGame, legalPlacements, fits, frontier, place, pickOffer, resolveEvent, deployOptions, deploy, retrievable, beginTurn, finishGame,
    analyze, valueOf, majority, affinityOf, mById, supply, planTurn, applyPlan, randomPlan, evalPos, previewPlacement, fieldInfo, featureInfo, boardHash, naiveFeatures, makeCtx,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  const g = root || (typeof self !== "undefined" ? self : this);
  g.FFG = g.FFG || {}; g.FFG.sim = g.FFG.sim || {}; g.FFG.sim.ElysiumEngine = API;
})(typeof globalThis !== "undefined" ? globalThis : (typeof self !== "undefined" ? self : this));
