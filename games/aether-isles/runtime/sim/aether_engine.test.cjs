/* Run: node games/aether-isles/runtime/sim/aether_engine.test.cjs [--strength] [--games=N] */
"use strict";
const _m = require("./aether_engine.js");   // repo package.json is "type":"module": the UMD file then publishes on globalThis.FFG.sim
const E = (_m && _m.newGame) ? _m : globalThis.FFG.sim.AetherEngine;
let fails = 0, checks = 0;
function ok(cond, msg) { checks++; if (!cond) { fails++; console.log("FAIL:", msg); } }
const RES = E.RES;

// ---------- helpers ----------
function aiGame(seed, n, levels) { return E.newGame({ seed, n, seats: Array.from({ length: n }, (_, i) => ({ ai: true, level: (levels || [])[i] || "balanced" })) }); }
function step(S, rnd, log) { const a = E.pending(S)[0]; const mv = E.aiMove(S, a.seat, rnd, a.kind); mv.rng = E.genRng(S, mv, rnd); const r = E.apply(S, mv); if (!r.ok) throw new Error("illegal AI move " + JSON.stringify(mv) + " : " + r.err + " (sub " + S.sub + ")"); if (log) log.push(mv); return r; }
function toTurn(seed, n) { const S = aiGame(seed, n), rnd = E.rng(seed + 9); while (S.phase === "setup") step(S, rnd); return S; }
function mv(S, m) { if (!m.rng) m.rng = E.genRng(S, m, E.rng(5)); return E.apply(S, m); }
function giveAll(S, seat, n) { RES.forEach((r) => { const d = Math.min(n, S.bank[r]); S.hands[seat][r] += d; S.bank[r] -= d; }); }
function clearHand(S, seat) { RES.forEach((r) => { S.bank[r] += S.hands[seat][r]; S.hands[seat][r] = 0; }); }
function setHand(S, seat, h) { clearHand(S, seat); for (const k in h) { S.hands[seat][k] = h[k]; S.bank[k] -= h[k]; } }
function conserved(S) { for (const r of RES) { let t = S.bank[r]; for (const h of S.hands) t += h[r]; if (t !== E.BANK_EACH) return r + "=" + t; if (S.bank[r] < 0) return "bank negative " + r; for (const h of S.hands) if (h[r] < 0) return "hand negative " + r; } return null; }

// independent star recount (edge-recursive longest road, written differently from the engine)
function indepLongest(S, B, seat) {
  const mine = []; for (const e in S.roads) if (S.roads[e] === seat) mine.push(B.edges[e]);
  let best = 0;
  function go(vertex, used, len) {
    best = Math.max(best, len);
    for (const e of mine) { if (used.has(e.id)) continue; let other = null; if (e.a === vertex) other = e.b; else if (e.b === vertex) other = e.a; else continue;
      used.add(e.id); const blocker = S.bld[other] && S.bld[other].seat !== seat; if (blocker) best = Math.max(best, len + 1); else go(other, used, len + 1); used.delete(e.id); }
  }
  for (const e of mine) { go(e.a, new Set(), 0); go(e.b, new Set(), 0); }
  return best;
}
function recount(S) {
  const B = E.boardFor(S.seed), n = S.n, stars = new Array(n).fill(0), lens = [];
  for (const v in S.bld) stars[S.bld[v].seat] += S.bld[v].kind === "c" ? 2 : 1;
  for (let s = 0; s < n; s++) lens.push(indepLongest(S, B, s));
  const mx = Math.max.apply(null, lens);
  if (S.roadHolder >= 0) { ok(lens[S.roadHolder] >= 5, "holder has >=5 bridges"); ok(lens[S.roadHolder] === mx, "road holder has the longest path"); stars[S.roadHolder] += 2; } else ok(mx < 5 || lens.filter((x) => x === mx).length > 1, "no Skyroad though someone has a unique >=5 path " + lens);
  if (S.wardenHolder >= 0) stars[S.wardenHolder] += 2;
  for (let s = 0; s < n; s++) stars[s] += S.played[s].sigil;
  return stars;
}

// ===================== 1. board =====================
{
  const B = E.boardFor(12345);
  ok(B.hexes.length === 19 && B.verts.length === 54 && B.edges.length === 72, "19 hexes / 54 vertices / 72 edges");
  const cnt = {}; B.hexes.forEach((h) => { const k = h.res || "desert"; cnt[k] = (cnt[k] || 0) + 1; });
  ok(cnt.desert === 1 && cnt.lumber === 4 && cnt.wool === 4 && cnt.grain === 4 && cnt.brick === 3 && cnt.ore === 3, "isle mix 4/4/4/3/3 + one Rift " + JSON.stringify(cnt));
  const toks = B.hexes.filter((h) => h.token).map((h) => h.token).sort((a, b) => a - b).join();
  ok(toks === "2,3,3,4,4,5,5,6,6,8,8,9,9,10,10,11,11,12", "18 Catan tokens");
  ok(B.hexes.every((h) => h.res || !h.token), "the Rift has no token");
  ok(B.verts.every((v) => v.hexes.length >= 1 && v.hexes.length <= 3 && v.adj.length >= 2 && v.adj.length <= 3), "vertex degrees");
  ok(B.edges.every((e) => e.hexes.length >= 1 && e.hexes.length <= 2), "edge sides");
  ok(B.verts.filter((v) => v.hexes.length === 3).length === 24 && B.verts.filter((v) => v.hexes.length < 3).length === 30, "24 interior + 30 coast vertices");
  ok(B.edges.filter((e) => e.hexes.length === 1).length === 30, "30 coast edges");
  let adj68 = 0; B.hexes.forEach((h, i) => B.hexAdj[i].forEach((j) => { if ((h.token === 6 || h.token === 8) && (B.hexes[j].token === 6 || B.hexes[j].token === 8)) adj68++; }));
  ok(adj68 === 0, "no 6/8 next to a 6/8");
  ok(B.ports.length === 9 && B.ports.filter((p) => p.type === "any").length === 4 && RES.every((r) => B.ports.filter((p) => p.type === r).length === 1), "9 ports: 4 generic + 5 specialist");
  const pv = new Set(); let dup = false; B.ports.forEach((p) => p.vertices.forEach((v) => { if (pv.has(v)) dup = true; pv.add(v); })); ok(!dup && pv.size === 18, "no two ports share a vertex");
  ok(B.ports.every((p) => B.verts[p.vertices[0]].adj.includes(p.vertices[1]) && B.verts[p.vertices[0]].hexes.length < 3), "a port sits on two adjacent coast vertices");
  ok(B.ports.every((p) => p.ratio === (p.type === "any" ? 3 : 2)), "port ratios");
  ok(Math.max.apply(null, B.verts.map((v) => v.hexes.reduce((a, h) => a + E.pips(B.hexes[h].token), 0))) <= 13, "no opening vertex above 13 pips");
  const a = JSON.stringify(E.boardFor(777).hexes.map((h) => [h.res, h.token])), b = JSON.stringify(E.boardFor(777).hexes.map((h) => [h.res, h.token]));
  ok(a === b, "same seed -> same board");
  let differ = 0; for (let s = 1; s < 40; s++) if (JSON.stringify(E.boardFor(s).hexes.map((h) => h.res)) !== a) differ++; ok(differ > 35, "different seeds -> different boards");
  for (let s = 1; s <= 60; s++) { const bb = E.boardFor(s * 7919); let bad = 0; bb.hexes.forEach((h, i) => bb.hexAdj[i].forEach((j) => { if ((h.token === 6 || h.token === 8) && (bb.hexes[j].token === 6 || bb.hexes[j].token === 8)) bad++; })); if (bad) ok(false, "6/8 adjacency on seed " + s); }
  ok(true, "60 seeds checked for 6/8 adjacency");
}

// ===================== 2. setup =====================
{
  const S = aiGame(4242, 4); const order = S.setup.order;
  ok(order.length === 8 && order.slice(0, 4).join() === order.slice(4).reverse().join(), "snake draft order " + order);
  ok(S.cur === order[0] && S.phase === "setup" && S.sub === "settle", "setup starts with the first seat");
  const B = E.boardFor(S.seed);
  ok(E.apply(S, { t: "setupRoad", seat: S.cur, e: 0 }).ok === false, "road before outpost refused");
  const v0 = E.legalSettleVerts(S, S.cur, true)[0]; ok(E.apply(S, { t: "setupSettle", seat: (S.cur + 1) % 4, v: v0 }).ok === false, "wrong seat refused");
  ok(E.apply(S, { t: "setupSettle", seat: S.cur, v: v0 }).ok, "first outpost placed");
  ok(total(S.hands[S.cur]) === 0, "first outpost pays nothing");
  const adj = B.verts[v0].adj[0]; ok(E.apply(S, { t: "setupRoad", seat: S.cur, e: B.verts[v0].edges.find((e) => B.edges[e].a !== v0 && B.edges[e].b !== v0) || 999 }).ok === false, "bridge not touching the new outpost refused");
  const e0 = B.verts[v0].edges[0]; ok(E.apply(S, { t: "setupRoad", seat: S.cur, e: e0 }).ok, "bridge beside the outpost placed");
  const s1 = S.cur; const adjV = B.verts[v0].adj[0]; ok(E.apply(S, { t: "setupSettle", seat: s1, v: adjV }).ok === false, "distance rule: adjacent vertex refused");
  const sp = E.legalSettleVerts(S, S.cur, true); ok(!sp.includes(v0) && !B.verts[v0].adj.some((a) => sp.includes(a)), "legal list respects the distance rule");
  function total(h) { return E.total(h); }
  // finish setup with AI and check second outposts paid
  const rnd = E.rng(3); const paid = [];
  while (S.phase === "setup") { const before = S.setup.idx, cur = S.cur, sub = S.sub; step(S, rnd); }
  ok(S.phase === "turn" && S.cur === S.first && S.turn === 1 && S.sub === "pre", "after setup the first seat starts turn 1");
  for (let s = 0; s < 4; s++) { ok(E.countOf(S, s, "s") === 2 && E.roadCount(S, s) === 2, "seat " + s + " has 2 outposts + 2 bridges"); }
  // starting resources = one per isle touching the SECOND outpost
  const S2 = aiGame(99, 3); const r2 = E.rng(4); const second = {};
  while (S2.phase === "setup") { const idx = S2.setup.idx, cur = S2.cur; const hadBefore = E.total(S2.hands[cur]); const lastV = Object.keys(S2.bld).length; step(S2, r2); if (idx >= 3 && S2.sub === "road") second[cur] = S2.setup.pend; }
  let startOk = true; for (let s = 0; s < 3; s++) { const v = second[s]; const exp = E.boardFor(S2.seed).verts[v].hexes.filter((h) => E.boardFor(S2.seed).hexes[h].res).length; if (E.total(S2.hands[s]) !== exp) startOk = false; }
  ok(startOk, "starting hand = one card per isle touching the second outpost");
  ok(conserved(S) === null && conserved(S2) === null, "bank conserved after setup");
}

// ===================== 3. production =====================
{
  const S = toTurn(31, 3), B = E.boardFor(S.seed); S.current = { type: "calm" };
  // pick a hex that has a building of a seat on it
  let hi = -1, v = -1; for (const vv in S.bld) { const h = B.verts[vv].hexes.find((x) => B.hexes[x].res); if (h != null) { hi = h; v = +vv; break; } }
  const seat = S.bld[v].seat, res = B.hexes[hi].res, tok = B.hexes[hi].token;
  S.cur = seat; S.sub = "pre"; S.rolled = false; S.spirit = B.rift;
  const owed = {}; B.hexes.forEach((h, i) => { if (h.token === tok && h.res) h.corners.forEach((c) => { const b = S.bld[c]; if (b) { const k = b.seat + ":" + h.res; owed[k] = (owed[k] || 0) + (b.kind === "c" ? 2 : 1); } }); });
  const before = S.hands.map((h) => Object.assign({}, h)), bank0 = Object.assign({}, S.bank);
  const d1 = Math.min(6, Math.max(1, tok - 1)), d2 = tok - d1; ok(d1 + d2 === tok && d2 >= 1 && d2 <= 6, "dice split");
  const r = mv(S, { t: "roll", seat, rng: { d: [d1, d2] } }); ok(r.ok, "roll accepted");
  let prodOk = true; for (let s = 0; s < 3; s++) RES.forEach((rr) => { const exp = owed[s + ":" + rr] || 0; if (S.hands[s][rr] - before[s][rr] !== exp) prodOk = false; }); ok(prodOk, "production matches an independent tally (outpost 1, citadel 2)");
  ok(conserved(S) === null, "bank conserved after production");
  // city doubles
  const S3 = toTurn(31, 3); S3.current = { type: "calm" }; S3.cur = seat; S3.sub = "pre"; S3.spirit = B.rift; S3.bld[v].kind = "c";
  const b3 = S3.hands[seat][res]; let want = 0; B.hexes.forEach((h) => { if (h.token === tok && h.res === res) h.corners.forEach((c) => { if (S3.bld[c] && S3.bld[c].seat === seat) want += S3.bld[c].kind === "c" ? 2 : 1; }); });
  mv(S3, { t: "roll", seat, rng: { d: [d1, d2] } }); ok(S3.hands[seat][res] - b3 === want, "a citadel yields 2 (got " + (S3.hands[seat][res] - b3) + ", want " + want + ")");
  // blocked by the Storm Spirit
  const S4 = toTurn(31, 3); S4.current = { type: "calm" }; S4.cur = seat; S4.sub = "pre"; S4.spirit = hi; const b4 = S4.hands[seat][res];
  mv(S4, { t: "roll", seat, rng: { d: [d1, d2] } }); let blockedWant = 0; B.hexes.forEach((h, i) => { if (i !== hi && h.token === tok && h.res === res) h.corners.forEach((c) => { if (S4.bld[c] && S4.bld[c].seat === seat) blockedWant += S4.bld[c].kind === "c" ? 2 : 1; }); });
  ok(S4.hands[seat][res] - b4 === blockedWant, "the Storm Spirit blocks its isle");
  // bank shortage: one player owed more than the bank holds -> gets the remainder; two players owed -> nobody
  const S5 = toTurn(31, 3); S5.current = { type: "calm" }; S5.cur = seat; S5.sub = "pre"; S5.spirit = B.rift;
  const owedSeats = new Set(); B.hexes.forEach((h) => { if (h.token === tok && h.res === res) h.corners.forEach((c) => { if (S5.bld[c]) owedSeats.add(S5.bld[c].seat); }); });
  const have = Object.assign({}, S5.bank); S5.bank[res] = 1; S5.hands[0][res] += have[res] - 1; // keep the totals honest
  const pre = S5.hands.map((h) => h[res]); mv(S5, { t: "roll", seat, rng: { d: [d1, d2] } });
  const gotSeats = S5.hands.map((h, i) => h[res] - pre[i]);
  if (owedSeats.size > 1) ok(gotSeats.every((g) => g === 0), "bank short + 2 players owed -> nobody is paid"); else ok(gotSeats.reduce((a, b) => a + b, 0) <= 1, "bank short + 1 player owed -> gets the remainder");
  ok(conserved(S5) === null, "bank conserved with a shortage");
}

// ===================== 4. Aether Currents =====================
{
  const c = (u1, u2, S) => E.makeCurrent(S || toTurn(8, 3), u1, u2);
  const S = toTurn(8, 3);
  ok(c(0.01, 0.5, S).type === "calm" && c(0.2, 0.5, S).type === "tailwind" && c(0.4, 0.5, S).type === "tradewind" && c(0.55, 0.5, S).type === "crosswind" && c(0.7, 0.5, S).type === "surge", "current die faces 1-5");
  ok(RES.includes(c(0.2, 0.5, S).res), "tailwind names a resource");
  const sg = c(0.7, 0.3, S), B = E.boardFor(S.seed); ok(sg.isles.length === 2 && B.hexAdj[sg.isles[0]].includes(sg.isles[1]) && sg.isles.every((i) => B.hexes[i].res), "surge = two adjacent land isles");
  // doldrums with no leader degrades to calm; with a sole leader it bites
  const D = toTurn(8, 3); ok(E.makeCurrent(D, 0.99, 0.5).type === "calm", "doldrums without a sole leader is calm");
  const sc = scenario(); sc.S.roadHolder = -1; // leader via cities
  function scenario() { const S = toTurn(21, 3); const B = E.boardFor(S.seed); return { S, B }; }
  // tailwind +1
  const T = toTurn(31, 3), TB = E.boardFor(31 >>> 0); let hi = -1, vv = -1; for (const x in T.bld) { const h = E.boardFor(T.seed).verts[x].hexes.find((q) => E.boardFor(T.seed).hexes[q].res); if (h != null) { hi = h; vv = +x; break; } }
  const seat = T.bld[vv].seat, hx = E.boardFor(T.seed).hexes[hi]; T.current = { type: "tailwind", res: hx.res }; T.cur = seat; T.sub = "pre"; T.spirit = E.boardFor(T.seed).rift; const t0 = T.hands[seat][hx.res];
  let want = 0; E.boardFor(T.seed).hexes.forEach((h) => { if (h.token === hx.token && h.res === hx.res) h.corners.forEach((cc) => { if (T.bld[cc] && T.bld[cc].seat === seat) want += (T.bld[cc].kind === "c" ? 2 : 1) + 1; }); });
  const dd = hx.token - Math.min(6, hx.token - 1); mv(T, { t: "roll", seat, rng: { d: [Math.min(6, hx.token - 1), dd] } }); ok(T.hands[seat][hx.res] - t0 === want, "tailwind gives +1 per outpost on that good");
  // surge doubles
  const U = toTurn(31, 3); U.current = { type: "surge", isles: [hi, E.boardFor(U.seed).hexAdj[hi][0]] }; U.cur = seat; U.sub = "pre"; U.spirit = E.boardFor(U.seed).rift; const u0 = U.hands[seat][hx.res];
  let uw = 0; E.boardFor(U.seed).hexes.forEach((h, i) => { if (h.token === hx.token && h.res === hx.res) h.corners.forEach((cc) => { if (U.bld[cc] && U.bld[cc].seat === seat) uw += (U.bld[cc].kind === "c" ? 2 : 1) * (U.current.isles.includes(i) ? 2 : 1); }); });
  mv(U, { t: "roll", seat, rng: { d: [Math.min(6, hx.token - 1), dd] } }); ok(U.hands[seat][hx.res] - u0 === uw, "surge doubles production on the glowing isles");
  // doldrums: sole leader -1
  const L = toTurn(31, 3); L.current = { type: "doldrums" }; L.cur = seat; L.sub = "pre"; L.spirit = E.boardFor(L.seed).rift;
  for (const x in L.bld) if (L.bld[x].seat === seat) L.bld[x].kind = "c"; ok(E.leaderSeat(L) === seat, "city-heavy seat is the sole leader"); const l0 = L.hands[seat][hx.res];
  let lw = 0; E.boardFor(L.seed).hexes.forEach((h) => { if (h.token === hx.token && h.res === hx.res) h.corners.forEach((cc) => { if (L.bld[cc] && L.bld[cc].seat === seat) lw += Math.max(0, (L.bld[cc].kind === "c" ? 2 : 1) - 1); }); });
  mv(L, { t: "roll", seat, rng: { d: [Math.min(6, hx.token - 1), dd] } }); ok(L.hands[seat][hx.res] - l0 === lw, "doldrums: the sole leader produces 1 less per outpost");
  // trade wind + crosswind
  const W = toTurn(12, 3); W.current = { type: "tradewind" }; W.cur = 0; W.sub = "main"; W.rolled = true;
  ok(E.tradeRate(W, 0, "lumber") === Math.max(2, E.tradeRate(Object.assign({}, W, { current: { type: "calm" } }), 0, "lumber") - 1), "trade wind lowers every bank rate by 1 (min 2)");
  const X = toTurn(12, 3); X.current = { type: "crosswind" }; X.cur = 0; X.sub = "main"; X.rolled = true; setHand(X, 0, { lumber: 1 });
  ok(mv(X, { t: "swap", seat: 0, give: "lumber", get: "ore" }).ok && X.hands[0].ore === 1 && X.hands[0].lumber === 0, "crosswind: one free 1:1 swap");
  setHand(X, 0, { lumber: 1 }); ok(!mv(X, { t: "swap", seat: 0, give: "lumber", get: "ore" }).ok, "only one swap per turn");
  const Y = toTurn(12, 3); Y.cur = 0; Y.sub = "main"; Y.rolled = true; setHand(Y, 0, { lumber: 1 }); ok(!mv(Y, { t: "swap", seat: 0, give: "lumber", get: "ore" }).ok, "no swap outside Crosswind");
  // the current changes at round start
  const Z = toTurn(14, 3); Z.cur = (Z.first + 2) % 3; Z.sub = "main"; Z.rolled = true; const rd = Z.round; const r = mv(Z, { t: "endTurn", seat: Z.cur, rng: { cur: [0.2, 0.5] } });
  ok(r.ok && Z.round === rd + 1 && Z.current.type === "tailwind", "a new Current is drawn when a round begins");
  const Z2 = toTurn(14, 3); ok(Z2.current.type === "calm" && Z2.round === 1, "round 1 is always calm");
}

// ===================== 5. building =====================
{
  const S = toTurn(55, 3), B = E.boardFor(S.seed), seat = S.cur; S.current = { type: "calm" }; S.sub = "main"; S.rolled = true;
  const road = E.legalRoadEdges(S, seat)[0]; setHand(S, seat, {});
  ok(!mv(S, { t: "buildRoad", seat, e: road }).ok, "bridge refused without resources");
  setHand(S, seat, { lumber: 1, brick: 1 }); ok(mv(S, { t: "buildRoad", seat, e: road }).ok && S.hands[seat].lumber === 0 && S.roads[road] === seat, "bridge costs lumber + brick");
  ok(conserved(S) === null, "payments return to the bank");
  setHand(S, seat, { lumber: 1, brick: 1 });
  let far = B.edges.find((e) => S.roads[e.id] == null && !E.legalRoadEdges(S, seat).includes(e.id)).id; ok(!mv(S, { t: "buildRoad", seat, e: far }).ok, "an unconnected bridge is refused");
  ok(!mv(S, { t: "buildRoad", seat, e: road }).ok, "an occupied edge is refused");
  // settlement needs a road + distance rule
  setHand(S, seat, { lumber: 2, brick: 2, wool: 2, grain: 2 });
  const sp = E.legalSettleVerts(S, seat, false); const any = B.verts.find((v) => E.vertFree(S, B, v.id) && !sp.includes(v.id));
  if (any) ok(!mv(S, { t: "buildSettlement", seat, v: any.id }).ok, "a settlement not touching your bridges is refused");
  if (sp.length) { ok(mv(S, { t: "buildSettlement", seat, v: sp[0] }).ok && S.bld[sp[0]].seat === seat, "settlement built on a connected free vertex"); ok(!mv(S, { t: "buildSettlement", seat, v: B.verts[sp[0]].adj[0] }).ok, "distance rule in play"); }
  else ok(true, "(no connected spot in this layout - skipped)");
  // city
  setHand(S, seat, { grain: 2, ore: 3 }); const sv = E.legalCityVerts(S, seat)[0]; ok(mv(S, { t: "buildCity", seat, v: sv }).ok && S.bld[sv].kind === "c" && S.hands[seat].ore === 0, "citadel upgrade costs 2 grain + 3 ore");
  setHand(S, seat, { grain: 2, ore: 3 }); ok(!mv(S, { t: "buildCity", seat, v: sv }).ok, "an existing citadel cannot be upgraded again");
  // enemy outpost blocks a road through its vertex
  const T = toTurn(55, 3), tb = E.boardFor(T.seed); const o = (T.cur + 1) % 3; let blocked = false;
  for (const v in T.bld) if (T.bld[v].seat === o) { for (const e of tb.verts[v].edges) { if (T.roads[e] != null) continue; const E2 = tb.edges[e]; const other = E2.a === +v ? E2.b : E2.a; /* road at enemy outpost v from my network? */ if (E.legalRoadEdges(T, T.cur).includes(e)) { /* only legal when my own network reaches the far side */ const touchesMine = (T.bld[other] && T.bld[other].seat === T.cur) || tb.verts[other].edges.some((x) => T.roads[x] === T.cur); if (!touchesMine) blocked = true; } } }
  ok(!blocked, "a bridge never extends THROUGH an enemy outpost");
  // piece limits
  const P = toTurn(56, 2), pseat = P.cur; P.sub = "main"; P.rolled = true; setHand(P, pseat, { lumber: 5, brick: 5, wool: 5, grain: 5, ore: 5 });
  let built = 0; for (let i = 0; i < 40; i++) { const l = E.legalSettleVerts(P, pseat, false); if (!l.length) { const re = E.legalRoadEdges(P, pseat); if (!re.length) break; mv(P, { t: "buildRoad", seat: pseat, e: re[0] }); setHand(P, pseat, { lumber: 5, brick: 5, wool: 5, grain: 5, ore: 5 }); continue; } if (mv(P, { t: "buildSettlement", seat: pseat, v: l[0] }).ok) built++; setHand(P, pseat, { lumber: 5, brick: 5, wool: 5, grain: 5, ore: 5 }); }
  ok(E.countOf(P, pseat, "s") <= 5 && E.roadCount(P, pseat) <= 15, "piece limits: 5 outposts, 15 bridges");
}

// ===================== 6. trading =====================
{
  const S = toTurn(77, 3), B = E.boardFor(S.seed), seat = S.cur; S.current = { type: "calm" }; S.sub = "main"; S.rolled = true;
  const own = new Set(); for (const v in S.bld) if (S.bld[v].seat === seat) own.add(+v);
  const hasPort = (t) => B.ports.some((p) => p.type === t && p.vertices.some((v) => own.has(v)));
  setHand(S, seat, { lumber: 4 }); ok(mv(S, { t: "bankTrade", seat, give: "lumber", get: "ore" }).ok, "bank trade 4:1 (or better)");
  const rate = E.tradeRate(S, seat, "lumber"); ok(rate >= 2 && rate <= 4, "rate between 2 and 4");
  // give the seat a port vertex artificially
  const S2 = toTurn(77, 3); S2.cur = 0; S2.sub = "main"; S2.rolled = true; S2.current = { type: "calm" }; for (const v in S2.bld) if (S2.bld[v].seat === 0) delete S2.bld[v];
  ok(E.tradeRate(S2, 0, "ore") === 4, "no outposts -> 4:1");
  const anyP = B.ports.find((p) => p.type === "any"); S2.bld[anyP.vertices[0]] = { seat: 0, kind: "s" }; ok(E.tradeRate(S2, 0, "ore") === 3, "generic skyport -> 3:1");
  const spP = B.ports.find((p) => p.type === "grain"); S2.bld[spP.vertices[0]] = { seat: 0, kind: "s" }; ok(E.tradeRate(S2, 0, "grain") === 2 && E.tradeRate(S2, 0, "ore") === 3, "specialist skyport -> 2:1 on its own good only");
  setHand(S2, 0, { grain: 2 }); ok(mv(S2, { t: "bankTrade", seat: 0, give: "grain", get: "wool" }).ok && S2.hands[0].wool === 1, "2:1 trade works");
  setHand(S2, 0, { grain: 1 }); ok(!mv(S2, { t: "bankTrade", seat: 0, give: "grain", get: "wool" }).ok, "cannot trade without enough cards");
  S2.bank.ore = 0; setHand(S2, 0, { grain: 2 }); ok(!mv(S2, { t: "bankTrade", seat: 0, give: "grain", get: "ore" }).ok, "bank cannot give what it does not hold");
  // player trade
  const P = toTurn(78, 3); P.cur = 0; P.sub = "main"; P.rolled = true; setHand(P, 0, { lumber: 2 }); setHand(P, 1, { ore: 1 }); setHand(P, 2, { ore: 1 });
  ok(!mv(P, { t: "offer", seat: 0, give: { lumber: 1 }, want: { lumber: 1 } }).ok, "cannot trade a good for itself");
  ok(!mv(P, { t: "offer", seat: 0, give: { ore: 1 }, want: { wool: 1 } }).ok, "cannot offer what you do not hold");
  ok(!mv(P, { t: "offer", seat: 0, give: {}, want: { wool: 1 } }).ok, "an offer needs both sides");
  ok(mv(P, { t: "offer", seat: 0, give: { lumber: 1 }, want: { ore: 1 }, to: null }).ok, "offer open");
  ok(E.pending(P).filter((p) => p.kind === "respond").length === 2, "both rivals are asked");
  ok(!mv(P, { t: "respond", seat: 0, accept: true }).ok, "the proposer cannot answer their own offer");
  ok(mv(P, { t: "respond", seat: 1, accept: false }).ok && mv(P, { t: "respond", seat: 2, accept: true }).ok, "responses recorded");
  ok(!mv(P, { t: "commit", seat: 0, with: 1 }).ok, "cannot complete with someone who declined");
  const before = JSON.stringify(P.hands); ok(mv(P, { t: "commit", seat: 0, with: 2 }).ok && P.hands[0].ore === 1 && P.hands[0].lumber === 1 && P.hands[2].lumber === 1 && P.hands[2].ore === 0, "trade completed with the accepter");
  ok(P.offer === null && conserved(P) === null, "offer cleared, goods conserved");
  mv(P, { t: "offer", seat: 0, give: { lumber: 1 }, want: { ore: 1 }, to: 1 }); ok(!mv(P, { t: "respond", seat: 2, accept: true }).ok, "a targeted offer is only for its target");
  ok(mv(P, { t: "cancelOffer", seat: 0 }).ok && P.offer === null, "offer can be withdrawn");
}

// AI trade answers (round 2): a swap that helps the AI is taken, a fair swap out of surplus is taken, a leader about to win is refused
{
  for (const lvl of ["balanced", "fierce"]) {
    const S = toTurn(61, 3); S.seats[1].level = lvl; setHand(S, 1, { brick: 3, ore: 0, lumber: 1, wool: 1, grain: 1 }); setHand(S, 0, { ore: 2, lumber: 0, brick: 0, wool: 0, grain: 0 });
    const useful = E.evalOffer(S, 1, 0, { lumber: 1 }, { brick: 1 }, lvl); const surplus = E.evalOffer(S, 1, 0, { ore: 1 }, { brick: 1 }, lvl);
    ok(useful.accept, lvl + ": a 1:1 swap that gives the AI a card it lacks for the price of one it holds three of is accepted");
    ok(surplus.accept, lvl + ": a fair 1:1 swap out of the AI's surplus is accepted even when the card it gets is not needed");
    const T = E.clone(S); for (let i = 0; i < 4; i++) T.bld[Object.keys(T.bld).length + 100 + i] = { seat: 0, kind: "c" }; ok(!E.evalOffer(T, 1, 0, { ore: 1 }, { brick: 1 }, lvl).accept || E.publicStars(T, 0) < E.WIN - 2, lvl + ": a rival who is about to win does not get a free surplus swap");
    ok(!E.evalOffer(S, 1, 0, {}, { brick: 1 }, lvl).accept, lvl + ": the AI will not hand a card over for nothing");
  }
}
// ===================== 7. Skyroad (longest bridge) =====================
{
  const S = toTurn(91, 3), B = E.boardFor(S.seed);
  // build a clean synthetic chain for seat 0 along a path of the coast ring
  S.roads = {}; S.bld = {}; S.roadHolder = -1;
  const rim = B.edges.filter((e) => e.hexes.length === 1); const chain = [rim[0].id]; const used = new Set(chain);
  let tail = rim[0].b;
  for (let i = 0; i < 6; i++) { const nx = rim.find((e) => !used.has(e.id) && (e.a === tail || e.b === tail)); if (!nx) break; chain.push(nx.id); used.add(nx.id); tail = nx.a === tail ? nx.b : nx.a; }
  ok(chain.length === 7, "synthetic chain of 7");
  chain.slice(0, 4).forEach((e) => { S.roads[e] = 0; }); const upd = (st) => { const ev = []; return E.apply(Object.assign(st, { phase: "turn", sub: "main", cur: 0, rolled: true }), { t: "endFree", seat: 0 }) };
  function award(st) { st.sub = "free"; st.free = 0; E.apply(st, { t: "endFree", seat: st.cur }); /* run via a free road of nothing */ }
  // use the engine's own award update through a harmless legal build
  function recompute(st) { st.cur = 0; st.phase = "turn"; st.sub = "main"; st.rolled = true; setHand(st, 0, { lumber: 1, brick: 1 }); const w = E.legalRoadEdges(st, 0).find((e) => !chain.includes(e)); if (w != null) E.apply(st, { t: "buildRoad", seat: 0, e: w }); return w; }
  S.roads = {}; chain.slice(0, 5).forEach((e) => { S.roads[e] = 0; }); const w = recompute(S);
  ok(E.longestRoad(S, 0) >= 5, "5+ connected bridges counted (" + E.longestRoad(S, 0) + ")");
  ok(S.roadHolder === 0 && E.publicStars(S, 0) === 2, "the Skyroad (+2 stars) goes to the first player with 5 in a row");
  // 4 bridges is not enough
  const S4 = toTurn(91, 3); S4.roads = {}; S4.bld = {}; chain.slice(0, 3).forEach((e) => { S4.roads[e] = 0; }); recompute(S4); ok(S4.roadHolder === -1 || E.longestRoad(S4, 0) >= 5, "fewer than 5 bridges earn nothing");
  // a rival outpost on the middle vertex breaks the path
  const S5 = toTurn(91, 3); S5.roads = {}; S5.bld = {}; chain.slice(0, 5).forEach((e) => { S5.roads[e] = 0; });
  const mid = B.edges[chain[2]]; const shared = [mid.a, mid.b].find((v) => B.edges[chain[3]].a === v || B.edges[chain[3]].b === v);
  S5.bld[shared] = { seat: 1, kind: "s" }; ok(E.longestRoad(S5, 0) < 5, "an enemy outpost on a middle vertex breaks the path (" + E.longestRoad(S5, 0) + ")");
  ok(E.longestRoad(S5, 0) === indepLongest(S5, B, 0), "engine road length equals the independent count");
  // tie keeps the holder, strictly longer steals
  const S6 = toTurn(91, 3); S6.roads = {}; S6.bld = {}; chain.slice(0, 5).forEach((e) => { S6.roads[e] = 0; }); recompute(S6);
  ok(S6.roadHolder === 0, "holder before challenge");
  const other = B.edges.filter((e) => e.hexes.length === 2 && !chain.includes(e.id)); // seat 1 gets a 5-chain somewhere disjoint from seat 0's vertices
  const g1 = new Set(); chain.slice(0, 6).forEach((e) => { g1.add(B.edges[e].a); g1.add(B.edges[e].b); });
  const inner = []; let ev0 = other.find((e) => !g1.has(e.a) && !g1.has(e.b)); if (ev0) { inner.push(ev0.id); let t = ev0.b; const u = new Set(inner); for (let i = 0; i < 6; i++) { const nx = other.find((e) => !u.has(e.id) && (e.a === t || e.b === t) && !g1.has(e.a) && !g1.has(e.b) && !inner.some((x) => B.edges[x].a === (e.a === t ? e.b : e.a) || B.edges[x].b === (e.a === t ? e.b : e.a))); if (!nx) break; inner.push(nx.id); u.add(nx.id); t = nx.a === t ? nx.b : nx.a; } }
  if (inner.length >= 6) { inner.slice(0, 5).forEach((e) => { S6.roads[e] = 1; }); S6.cur = 1; S6.phase = "turn"; S6.sub = "main"; setHand(S6, 1, { lumber: 1, brick: 1 }); const wl = E.legalRoadEdges(S6, 1).find((e) => e === inner[5]); const lenBefore = E.longestRoad(S6, 1); if (wl != null) { E.apply(S6, { t: "buildRoad", seat: 1, e: wl }); ok(E.longestRoad(S6, 1) >= 6 ? S6.roadHolder === 1 : true, "a strictly longer path steals the Skyroad"); } else ok(true, "(skip steal geometry)"); }
  else ok(true, "(skip steal geometry)");
}

// ===================== 8. the 7, discards, Storm Spirit =====================
{
  const S = toTurn(63, 3), B = E.boardFor(S.seed); S.current = { type: "calm" }; S.cur = 0; S.sub = "pre"; S.rolled = false;
  clearHand(S, 0); clearHand(S, 1); clearHand(S, 2);
  setHand(S, 0, { lumber: 3, brick: 3 }); setHand(S, 1, { ore: 5, grain: 4 }); setHand(S, 2, { wool: 7 });   // 6, 9, 7
  ok(mv(S, { t: "roll", seat: 0, rng: { d: [3, 4] } }).ok && S.sub === "discard", "a 7 starts the discard step");
  ok(E.pending(S).length === 1 && E.pending(S)[0].seat === 1 && S.disc[1] === 4 && !S.disc[0] && !S.disc[2], "only seats holding MORE than 7 discard, half rounded down (9 -> 4)");
  ok(!mv(S, { t: "discard", seat: 1, cards: { ore: 2 } }).ok, "the wrong number of cards is refused");
  ok(!mv(S, { t: "discard", seat: 1, cards: { lumber: 4 } }).ok, "cannot discard cards you do not hold");
  ok(!mv(S, { t: "moveSpirit", seat: 0, hex: 3 }).ok, "the spirit waits for the discards");
  const bk = E.total(S.hands[1]); ok(mv(S, { t: "discard", seat: 1, cards: { ore: 3, grain: 1 } }).ok && E.total(S.hands[1]) === bk - 4 && S.sub === "spirit", "discard goes to the bank and moves on");
  ok(conserved(S) === null, "bank conserved through the discard");
  ok(!mv(S, { t: "moveSpirit", seat: 0, hex: S.spirit }).ok, "the spirit must move to a different isle");
  ok(!mv(S, { t: "roll", seat: 0, rng: { d: [1, 1] } }).ok, "no second roll");
  // put the spirit on an isle where seat 1 has an outpost
  let hex = -1; for (const v in S.bld) if (S.bld[v].seat === 1) { hex = B.verts[v].hexes.find((h) => B.hexes[h].res); if (hex != null) break; }
  const vict = E.spiritVictims(S, 0, hex);
  ok(mv(S, { t: "moveSpirit", seat: 0, hex }).ok && S.spirit === hex, "the spirit moves");
  if (vict.includes(1)) {
    ok(S.sub === "spiritAct", "choose: provoke or appease");
    const before = E.total(S.hands[0]), vb = E.total(S.hands[1]);
    if (!vict.includes(2)) ok(!mv(S, { t: "provoke", seat: 0, victim: 2, rng: { u: 0.1 } }).ok, "cannot steal from someone with no outpost there");   // only when seat 2 really has no outpost on this isle (when it does, that provoke is legal and would spend the action)
    ok(mv(S, { t: "provoke", seat: 0, victim: 1, rng: { u: 0.5 } }).ok && E.total(S.hands[0]) === before + 1 && E.total(S.hands[1]) === vb - 1, "provoke steals exactly 1 card");
    ok(S.sub === "main", "play continues in the main phase");
  } else ok(true, "(layout: no victim on that isle)");
  // appease
  const A = toTurn(63, 3); A.current = { type: "calm" }; A.cur = 0; A.sub = "pre"; A.rolled = false; setHand(A, 0, { wool: 3 });
  mv(A, { t: "roll", seat: 0, rng: { d: [3, 4] } }); const target = B.hexes.findIndex((h, i) => h.res && i !== A.spirit);
  mv(A, { t: "moveSpirit", seat: 0, hex: target }); ok(A.sub === "spiritAct", "act after moving");
  const had = E.relicLeft(A); const cards = A.relics[0].length; const pre = A.hands[0].wool;
  ok(mv(A, { t: "appease", seat: 0, res: "wool", rng: { u: 0.0 } }).ok, "appease accepted");
  ok(A.spirit === B.rift && A.hands[0].wool === pre - 1, "appease: pay 1 card, the spirit goes to the Rift");
  const leaderNow = E.leaderSeat(A) === 0; ok(leaderNow ? A.relics[0].length === cards : (A.relics[0].length === cards + 1 || E.relicLeft(A) === had - 1), "appease boon: a free Relic unless you are the sole leader");
  ok(conserved(A) === null, "bank conserved through appease");
  // leader gets no boon
  const L = toTurn(63, 3); L.current = { type: "calm" }; L.cur = 0; L.sub = "pre"; for (const v in L.bld) if (L.bld[v].seat === 0) L.bld[v].kind = "c"; ok(E.leaderSeat(L) === 0, "seat 0 leads");
  setHand(L, 0, { wool: 3 }); mv(L, { t: "roll", seat: 0, rng: { d: [3, 4] } }); const tg = B.hexes.findIndex((h, i) => h.res && i !== L.spirit); mv(L, { t: "moveSpirit", seat: 0, hex: tg });
  const rc = L.relics[0].length; mv(L, { t: "appease", seat: 0, res: "wool", rng: { u: 0.1 } }); ok(L.relics[0].length === rc, "the sole leader gets no boon from appeasing");
  // no victim + nothing to spend -> play simply continues
  const N = toTurn(64, 3); N.current = { type: "calm" }; N.cur = 0; N.sub = "pre"; clearHand(N, 0); mv(N, { t: "roll", seat: 0, rng: { d: [3, 4] } });
  const empty = B.hexes.findIndex((h, i) => i !== N.spirit && E.spiritVictims(N, 0, i).length === 0 && h.res);
  mv(N, { t: "moveSpirit", seat: 0, hex: empty }); ok(N.sub === "main", "no victims and an empty hand: straight back to the build phase");
}

// ===================== 9. relics =====================
{
  const mk = () => { const S = toTurn(71, 3); S.current = { type: "calm" }; S.cur = 0; S.sub = "pre"; S.rolled = false; S.turn = 10; return S; };
  const S = mk(); setHand(S, 0, { ore: 1, grain: 1, wool: 1 }); S.sub = "main"; S.rolled = true;
  ok(E.relicLeft(S) === 20, "deck holds 20 relics");
  const c0 = E.relicLeft(S); ok(mv(S, { t: "buyRelic", seat: 0, rng: { u: 0.01 } }).ok && E.relicLeft(S) === c0 - 1 && S.hands[0].ore === 0, "buying costs ore + grain + wool and draws one");
  const card = S.relics[0][0] || null;
  if (card) {
    ok(!mv(S, { t: card.type === "stormWard" ? "playStorm" : card.type === "bounty" ? "playBounty" : card.type === "levy" ? "playLevy" : "playLeyLine", seat: 0, card: card.id, picks: ["ore", "ore"], res: "ore" }).ok, "a relic cannot be played the turn it was bought");
  } else ok(S.played[0].sigil === 1, "a Crown is secret and counts straight away");
  // build each relic with a seasoned hand
  function withRelic(type) { const T = mk(); T.relics[0].push({ id: 900, type, bought: 3 }); T.relicBag[type]--; return T; }
  { const T = withRelic("bounty"); T.sub = "main"; T.rolled = true; clearHand(T, 0); ok(mv(T, { t: "playBounty", seat: 0, card: 900, picks: ["ore", "grain"] }).ok && T.hands[0].ore === 1 && T.hands[0].grain === 1 && conserved(T) === null, "Bounty: any 2 cards from the bank");
    ok(T.usedRelic && !mv(T, { t: "playBounty", seat: 0, card: 900, picks: ["ore", "ore"] }).ok, "one relic per turn"); }
  { const T = withRelic("bounty"); T.sub = "main"; T.rolled = true; T.bank.ore = 0; ok(!mv(T, { t: "playBounty", seat: 0, card: 900, picks: ["ore", "ore"] }).ok, "Bounty cannot take what the bank lacks"); }
  { const T = withRelic("levy"); T.sub = "main"; T.rolled = true; clearHand(T, 0); setHand(T, 1, { wool: 3 }); setHand(T, 2, { wool: 2, ore: 4 }); ok(mv(T, { t: "playLevy", seat: 0, card: 900, res: "wool" }).ok && T.hands[0].wool === 5 && T.hands[1].wool === 0 && T.hands[2].wool === 0 && T.hands[2].ore === 4 && conserved(T) === null, "Tithe: every rival hands over all of one good"); }
  { const T = withRelic("leyLine"); T.sub = "main"; T.rolled = true; const e1 = E.legalRoadEdges(T, 0)[0]; ok(mv(T, { t: "playLeyLine", seat: 0, card: 900 }).ok && T.sub === "free" && T.free === 2, "Skybridge starts 2 free bridges"); ok(mv(T, { t: "freeRoad", seat: 0, e: e1 }).ok && T.free === 1, "free bridge 1"); const e2 = E.legalRoadEdges(T, 0)[0]; ok(mv(T, { t: "freeRoad", seat: 0, e: e2 }).ok && T.sub === "main" && conserved(T) === null, "free bridge 2 returns to the build phase"); }
  { const T = withRelic("stormWard"); ok(mv(T, { t: "playStorm", seat: 0, card: 900 }).ok && T.sub === "spirit" && T.played[0].stormWard === 1, "Storm-Ward is playable BEFORE the roll"); const h = E.boardFor(T.seed).hexes.findIndex((x, i) => x.res && i !== T.spirit); mv(T, { t: "moveSpirit", seat: 0, hex: h }); if (T.sub === "spiritAct") mv(T, { t: "spiritSkip", seat: 0 }); ok(T.sub === "pre", "after the Storm-Ward you return to the pre-roll step"); ok(mv(T, { t: "roll", seat: 0, rng: { d: [2, 3] } }).ok, "...and may roll"); }
  { const T = withRelic("sigil"); ok(!mv(T, { t: "playBounty", seat: 0, card: 900, picks: ["ore", "ore"] }).ok, "wrong-type play refused"); }
  // Storm Warden: 3 played = +2 stars, ties keep
  { const T = mk(); T.played[0].stormWard = 2; T.relics[0].push({ id: 901, type: "stormWard", bought: 2 }); T.relicBag.stormWard--; mv(T, { t: "playStorm", seat: 0, card: 901 }); ok(T.wardenHolder === 0 && E.publicStars(T, 0) >= 2, "three Storm-Wards earn the Storm Warden (+2 stars)");
    T.cur = 1; T.sub = "pre"; T.usedRelic = false; T.played[1].stormWard = 2; T.relics[1].push({ id: 902, type: "stormWard", bought: 2 }); T.relicBag.stormWard--; mv(T, { t: "playStorm", seat: 1, card: 902 });
    ok(T.played[1].stormWard === 3 && T.wardenHolder === 0, "a tie (3 v 3) keeps the Storm Warden with its holder");
    T.sub = "pre"; T.usedRelic = false; T.relics[1].push({ id: 903, type: "stormWard", bought: 2 }); T.relicBag.stormWard--; T.sub = "pre"; mv(T, { t: "playStorm", seat: 1, card: 903 });
    ok(T.played[1].stormWard === 4 && T.wardenHolder === 1, "strictly more Storm-Wards (4 v 3) steals the Storm Warden"); }
  // win check: only on the owner's turn
  { const T = toTurn(72, 3), B = E.boardFor(T.seed); T.cur = 0; T.sub = "main"; T.rolled = true; T.bld = {}; T.roads = {}; let placed = 0;
    for (const v of B.verts) if (E.vertFree(T, B, v.id) && placed < 4) { T.bld[v.id] = { seat: 0, kind: "c" }; placed++; }
    ok(E.totalStars(T, 0) === 8, "8 stars of citadels"); setHand(T, 0, { lumber: 1, brick: 1 }); const fe = []; // any legal action by seat 0 triggers the win
    T.sub = "main"; const r = E.apply(T, { t: "bankTrade", seat: 0, give: "lumber", get: "ore" }); ok(r.ok === false || T.phase === "turn", "a trade does not end the game");
    T.cur = 0; const r2 = E.apply(T, { t: "endTurn", seat: 0, rng: null }); ok(T.phase === "turn" && T.winner === -1, "ending your turn on 8 stars does not win for someone else");
    T.cur = 1; T.sub = "main"; T.rolled = true; T.bld = {}; placed = 0; for (const v of B.verts) if (E.vertFree(T, B, v.id) && placed < 4) { T.bld[v.id] = { seat: 2, kind: "c" }; placed++; }
    setHand(T, 1, { lumber: 1, brick: 1 }); E.apply(T, { t: "bankTrade", seat: 1, give: "lumber", get: "ore" }); ok(T.phase === "turn", "reaching 8 stars on a rival's turn does not win yet");
    T.cur = 1; T.sub = "main"; T.rolled = true; E.apply(T, { t: "endTurn", seat: 1, rng: null }); ok(T.cur === 2 && T.phase === "over" && T.winner === 2, "...but the moment the turn reaches them they win"); }
  { const T = toTurn(73, 3), B = E.boardFor(T.seed); T.cur = 0; T.sub = "main"; T.rolled = true; T.bld = {}; T.roads = {}; let placed = 0; for (const v of B.verts) if (E.vertFree(T, B, v.id) && placed < 3) { T.bld[v.id] = { seat: 0, kind: "c" }; placed++; }   // 6 stars
    T.relicBag.stormWard = 0; T.relicBag.leyLine = 0; T.relicBag.bounty = 0; T.relicBag.levy = 0; T.relicBag.sigil = 2; setHand(T, 0, { ore: 1, grain: 1, wool: 1 }); mv(T, { t: "buyRelic", seat: 0, rng: { u: 0.1 } }); ok(T.phase === "turn" && E.totalStars(T, 0) === 7, "a drawn Crown adds a secret star (7)");
    setHand(T, 0, { ore: 1, grain: 1, wool: 1 }); mv(T, { t: "buyRelic", seat: 0, rng: { u: 0.1 } }); ok(T.phase === "over" && T.winner === 0, "the second Crown wins on the spot (8 stars on your own turn)"); }
}

// ===================== 10. resign, AI, serialisation =====================
{
  const S = toTurn(81, 3); S.seats[0].ai = false; S.seats[1].ai = true; S.seats[2].ai = true;
  ok(E.apply(S, { t: "resign", seat: 0 }).ok && S.phase === "over" && S.end.reason === "resign", "the only human resigning ends the game");
  const T = toTurn(81, 3); T.seats[0].ai = false; T.seats[1].ai = false; T.seats[2].ai = true; E.apply(T, { t: "resign", seat: 1 }); ok(T.phase === "turn" && T.seats[1].ai && T.seats[1].resigned, "with another human left, a resigned seat is handed to the AI");
  const J = toTurn(82, 4); ok(JSON.stringify(JSON.parse(JSON.stringify(J))) === JSON.stringify(J), "state survives a JSON round trip");
}

// ===================== 11. full random games for 2-5 players =====================
function playGame(seed, n, levels) {
  const S = aiGame(seed, n, levels), rnd = E.rng(seed * 31 + 7), log = [], init = E.clone(S); let steps = 0, maxHand = 0;
  while (S.phase !== "over" && steps++ < 12000) {
    step(S, rnd, log);
    const c = conserved(S); if (c) { ok(false, "seed " + seed + " n=" + n + " conservation broke: " + c); return null; }
    for (const h of S.hands) maxHand = Math.max(maxHand, E.total(h));
    if (S.phase === "turn" && steps % 7 === 0) { const st = recount(S); for (let s = 0; s < n; s++) if (st[s] !== E.totalStars(S, s)) { ok(false, "seed " + seed + " star recount seat " + s + " engine " + E.totalStars(S, s) + " vs " + st[s]); return null; } }
  }
  return { S, log, init, steps, maxHand };
}
{
  let finished = 0, totalTurns = 0, sevens = 0, relicsPlayed = 0, roadAwards = 0, tradesDone = 0; const wins = new Array(6).fill(0);
  for (let n = 2; n <= 5; n++) for (let g = 0; g < 12; g++) {
    const seed = 3000 + n * 100 + g, r = playGame(seed, n, ["fierce", "balanced", "gentle", "balanced", "fierce"].slice(0, n));
    if (!r) continue;
    ok(r.S.phase === "over" && r.S.winner >= 0, "n=" + n + " seed " + seed + " finished (" + r.steps + " steps)");
    if (r.S.phase === "over") { finished++; totalTurns += r.S.turn; sevens += r.S.stats.sevens; wins[r.S.winner]++; ok(E.totalStars(r.S, r.S.winner) >= E.WIN, "the winner has " + E.WIN + "+ stars"); ok(r.S.winner === r.S.cur || r.S.end.reason !== "stars", "the winner is the seat whose turn it is"); }
    r.S.relics.forEach((h, i) => { relicsPlayed += r.S.played[i].stormWard + r.S.played[i].leyLine + r.S.played[i].bounty + r.S.played[i].levy; });
    if (r.S.roadHolder >= 0) roadAwards++; r.log.forEach((m) => { if (m.t === "commit") tradesDone++; });
    // determinism: replay the logged moves on a fresh game and compare
    const R = E.clone(r.init); let same = true; for (const m of r.log) { const x = E.apply(R, m); if (!x.ok) { same = false; break; } } ok(same && JSON.stringify(R) === JSON.stringify(r.S), "replaying the move log reproduces the game exactly (n=" + n + " seed " + seed + ")");
  }
  ok(finished === 48, "all 48 random games reached a winner (" + finished + ")");
  ok(sevens > 20, "sevens occurred in the sample (" + sevens + ")"); ok(relicsPlayed > 20, "relics were played in the sample (" + relicsPlayed + ")"); ok(roadAwards >= 1, "the Skyroad was awarded in some games (" + roadAwards + ")");
  console.log("info: 48 games, avg turns " + (totalTurns / finished).toFixed(1) + ", sevens " + sevens + ", relics played " + relicsPlayed + ", skyroad games " + roadAwards + ", completed trades " + tradesDone);
}
// determinism of the seed + mv.rng carry: two replays with different local RNGs but the same shipped rng agree
{
  const seed = 9090, a = playGame(seed, 3, ["fierce", "balanced", "gentle"]);
  const R = E.clone(a.init); a.log.forEach((m) => E.apply(R, JSON.parse(JSON.stringify(m)))); ok(JSON.stringify(R) === JSON.stringify(a.S), "online replay: moves + mv.rng alone rebuild the identical game");
  const S1 = aiGame(5, 3), S2 = aiGame(5, 3); ok(JSON.stringify(S1) === JSON.stringify(S2), "same seed -> identical starting state");
}

// ===================== 12. AI strength =====================
function strength() {
  const N = (process.argv.find((a) => a.startsWith("--games=")) || "--games=300").split("=")[1] | 0, wins = { gentle: 0, balanced: 0, fierce: 0 }, lv = ["fierce", "balanced", "gentle"];
  for (let g = 0; g < N; g++) { const rot = g % 3, l = lv.slice(rot).concat(lv.slice(0, rot)); const r = playGame(20000 + g, 3, l); if (r && r.S.winner >= 0) wins[l[r.S.winner]]++; }
  console.log("strength over " + N + " three-player games (seats rotated):", JSON.stringify(wins));
  ok(wins.fierce > wins.balanced && wins.balanced > wins.gentle, "fierce > balanced > gentle (" + JSON.stringify(wins) + ")");
}
if (process.argv.includes("--strength")) strength();

console.log(fails ? fails + " FAILED of " + checks + " checks" : "AETHER ENGINE ALL PASSED (" + checks + " checks)");
process.exit(fails ? 1 : 0);
