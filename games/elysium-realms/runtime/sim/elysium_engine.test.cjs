/* Run: node games/elysium-realms/runtime/sim/elysium_engine.test.cjs [--fuzz=N] [--strength] [--games=N] */
"use strict";
const _m = require("./elysium_engine.js");   // repo package.json is "type":"module": the UMD file then publishes on globalThis.FFG.sim
const E = (_m && _m.newGame) ? _m : globalThis.FFG.sim.ElysiumEngine;
const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? +a.split("=")[1] : d; };
let fails = 0, passes = 0;
function ok(cond, msg) { if (!cond) { fails++; console.log("FAIL:", msg); } else { passes++; if (process.env.VERBOSE) console.log("ok  :", msg); } }
const eq = (a, b, msg) => { const same = JSON.stringify(a) === JSON.stringify(b); ok(same, msg + (same ? "" : "   got " + JSON.stringify(a) + "  want " + JSON.stringify(b))); };

/* ───────── helpers ───────── */
const used = new Set();
function tid(arch, aff, o) { o = o || {}; for (let i = 1; i < E.TILES.length; i++) { const t = E.TILES[i]; if (used.has(i) || t.arch !== arch || t.aff !== aff) continue; if (o.wanderer ? t.wanderer !== o.wanderer : t.wanderer) continue; if (o.pen != null && t.pen !== o.pen) continue; used.add(i); return i; } throw new Error("no tile " + arch + "/" + aff); }
function blank(n, o) { used.clear(); const s = E.newGame(Object.assign({ n, seed: 1 }, o || {})); s.bag = []; for (let i = 0; i < 25; i++) s.bag.push(35 + i); s.cur = null; s.phase = "place"; s.turn = 0; return s; }   // start tile at 0,0 only
function setCur(s, t, seat) { s.cur = t; s.phase = "place"; s.turn = seat == null ? 0 : seat; }
const segAt = (s, x, y, slot) => { const p = s.board[x + "," + y]; return E.ARCH[E.TILES[p.t].arch].rot[p.rot].segOf[slot]; };
const hold = (s, id, x, y, slot) => { E.mById(s, id).node = { x, y, seg: segAt(s, x, y, slot) }; };
const fol = (seat, i) => "s" + seat + "f" + i, gua = (seat, i) => "s" + seat + "g" + i;
const sumScore = (ev, seat) => ev.filter((e) => e.k === "score" && e.seat === seat).reduce((a, e) => a + e.pts, 0);
/** place tile t at x,y,rot for `seat`; dep = {slot, piece} (slot of the placed tile) or null; ch = event choice */
function turn(s, t, x, y, rot, dep, seat, ch) {
  setCur(s, t, seat); const a = E.place(s, x, y, rot); if (!a) throw new Error("illegal place " + x + "," + y + " r" + rot);
  let ev = a.slice(); if (s.phase === "event") ev = ev.concat(E.resolveEvent(s, ch || null));
  const d = dep ? { seg: segAt(s, x, y, dep.slot), piece: dep.piece || "follower" } : null;
  const r = E.deploy(s, d); if (!r) throw new Error("illegal deploy"); return ev.concat(r);
}
const supplyF = (s, seat) => E.supply(s, seat, "follower").length;

/* ───────── 1. tile set ───────── */
{
  eq([E.TILES.length, E.STD, E.TILES.filter((t) => t.wanderer).length], [60, 54, 6], "60 tiles = 54 standard (incl. start) + 6 Wanderers");
  const aff = {}; E.TILES.filter((t) => !t.wanderer).forEach((t) => { aff[t.aff] = (aff[t.aff] || 0) + 1; });
  eq([aff.ember, aff.tide, aff.gale, aff.stone], [14, 13, 13, 14], "affinity split 14/13/13/14 over the 54 standard tiles");
  ok(E.TILES.filter((t) => t.pen).length === 9, "9 pennants");
  const cnt = {}; E.TILES.forEach((t) => { if (!t.wanderer) cnt[t.arch] = (cnt[t.arch] || 0) + 1; });
  eq(cnt, { start: 1, temple: 3, temple_road: 2, straight: 8, curve: 9, tjunction: 4, cross: 1, city_cap: 5, city_cap_road: 4, city_band: 2, city_split: 1, city_adj: 4, city_adj_road: 3, city3: 4, city3_road: 2, city4: 1 }, "archetype counts");
  ok(E.TILES[0].arch === "start" && E.TILES[0].aff === "stone", "tile 0 is the Stone start tile");
  eq(E.TILES.filter((t) => t.wanderer).map((t) => t.wanderer), ["merchant", "pilgrim", "stormcaller", "cartographer", "warden", "reveler"], "six Wanderers");
  let segOk = true;
  for (const a in E.ARCH) for (let r = 0; r < 4; r++) { const R = E.ARCH[a].rot[r], seen = new Array(12).fill(0); R.segs.forEach((g) => g.slots.forEach((p) => seen[p]++)); if (seen.some((c) => c !== 1)) segOk = false; }
  ok(segOk, "every slot of every tile in every rotation sits in exactly one segment");
  const sg = (a) => E.ARCH[a].segs.map((g) => g.type + g.slots.join("."));
  eq(sg("curve"), ["f0.5.6.7.8.9.10.11", "r1.4", "f2.3"], "curve: outer field, joined road, inner field");
  eq(sg("straight"), ["f0.8.9.10.11", "r1.7", "f2.3.4.5.6"], "straight: two fields split by one road");
  eq(E.ARCH.cross.segs.length, 8, "crossroads: 4 separate road ends + 4 field corners");
  eq(E.ARCH.tjunction.segs.filter((g) => g.type === "r").length, 3, "T-junction: 3 separate road ends");
  eq(sg("city_band"), ["c0.1.2.6.7.8", "f3.4.5", "f9.10.11"], "band: one city across N-S, two side fields");
  eq(sg("city_split"), ["c0.1.2", "f3.4.5", "c6.7.8", "f9.10.11"], "split: two separate cities");
  eq(sg("city_adj"), ["c0.1.2.3.4.5", "f6.7.8.9.10.11"], "adjacent city sides join at the corner");
  eq(sg("temple_road").filter((x) => x[0] === "t" || x[0] === "r"), ["r7", "t"], "temple + road tile has a road end and a temple");
  eq(E.ARCH.city_cap.rot[1].sideType, ["f", "c", "f", "f"], "rotating city_cap by 1 puts the city on the east");
  eq(E.ARCH.curve.rot[2].sideType, ["f", "f", "r", "r"], "curve rotated twice has its roads on S and W");
}

/* ───────── 2. placement rules ───────── */
{
  const s = blank(2), cap = tid("city_cap", "ember", { pen: false });
  ok(E.fits(s.board, cap, 0, -1, 2), "city cap pointing south fits north of the start tile's city");
  ok(!E.fits(s.board, cap, 0, -1, 0), "wrong rotation (city facing away) is rejected");
  ok(!E.fits(s.board, cap, 0, 1, 0) && E.fits(s.board, cap, 0, 1, 2), "south of the start tile only a cap whose city faces AWAY fits (fields meet fields)");
  ok(!E.fits(s.board, cap, 0, 0, 0), "occupied cell rejected");
  ok(!E.fits(s.board, cap, 5, 5, 0), "must touch an existing tile");
  const st = tid("straight", "tide");
  ok(E.fits(s.board, st, 1, 0, 1) && E.fits(s.board, st, 1, 0, 3) && !E.fits(s.board, st, 1, 0, 0), "a straight road joins the start tile's east road only when its road runs east-west");
  eq(E.legalPlacements(s, cap).filter((p) => p.x === 0 && p.y === -1).length, 1, "a lone city cap has exactly one legal rotation north of the start tile");
  eq(E.legalPlacements(s, cap).filter((p) => p.x === 1 && p.y === 0).length, 0, "a city cap can never sit on the start tile's east road (road vs field/city edges)");
  // all abutting edges must match (two neighbours): cap at (1,-1)? neighbours: start is diagonal -> need a second tile
  used.clear(); const s2 = blank(2); E.putTile(s2, tid("city_adj", "tide", { pen: false }), 0, -1, 2);   // city_adj rot2: city S+W
  const g1 = tid("city_cap", "gale", { pen: false }); used.clear(); ok(!E.fits(s2.board, g1, -1, -1, 0), "(-1,-1) needs a city on its east (from the adjacent tile) AND nothing else: cap facing north is rejected");
  ok(E.fits(s2.board, g1, -1, -1, 1), "...but a cap facing east fits");
}

/* ───────── 3. mulligan ───────── */
{
  const s = blank(2); s.board = {}; s.order = []; E.putTile(s, tid("temple", "gale"), 0, 0, 0);
  const four = tid("city4", "gale"), good = tid("straight", "tide");
  s.bag = [four, good]; s.turn = 0; const ev = E.beginTurn(s);
  ok(ev.some((e) => e.k === "mulligan" && e.tile === four) && s.cur === good && s.discard.includes(four), "an unplaceable tile is discarded (mulligan) and the next tile drawn");
  const s2 = blank(2); s2.board = {}; s2.order = []; E.putTile(s2, tid("temple", "stone"), 0, 0, 0); s2.bag = [tid("city4", "gale")]; s2.turn = 0;
  E.beginTurn(s2); ok(s2.over && s2.phase === "over", "the game ends when only unplaceable tiles remain");
}

/* ───────── 4. completion + scoring (hand-computed) ───────── */
{
  // (a) two-tile city with a follower: 2 tiles x 2 = 4, mixed affinity (stone + ember): no bonus
  let s = blank(2), ev = turn(s, tid("city_cap", "ember", { pen: false }), 0, -1, 2, { slot: 7 });
  eq(s.scores, [4, 0], "(a) completed 2-tile city scores 4 to the follower's owner"); ok(supplyF(s, 0) === 6, "(a) the follower returned to the supply"); ok(s.turn === 1, "(a) turn passes");
  eq(ev.filter((e) => e.k === "done").map((e) => [e.type, e.pts]), [["city", 4]], "(a) one completion event");
  // (b) pennant: 2 tiles*2 + 2 = 6
  s = blank(2); turn(s, tid("city_cap", "ember", { pen: true }), 0, -1, 2, { slot: 7 }); eq(s.scores, [6, 0], "(b) pennant adds 2");
  // (c) Harmony: both tiles Stone -> +3 ; Guardian on it tiers up to Warden and adds +1
  s = blank(2); ev = turn(s, tid("city_cap_road", "stone"), 0, -1, 2, { slot: 7, piece: "guardian" });
  eq(s.scores, [8, 0], "(c) 4 base + 3 Harmony + 1 Warden bonus"); eq(s.gtier[0], [1, 0], "(c) the Guardian is now a Warden and keeps its tier"); ok(E.supply(s, 0, "guardian").length === 2, "(c) the Guardian returned to the supply");
  eq(s.stats[0], { aw: 1, cities: 1 }, "(c) tiebreak stats: 1 Awakened feature, 1 completed city");
  s = blank(2); turn(s, tid("city_cap_road", "stone"), 0, -1, 2, { slot: 7 }); eq(s.scores, [7, 0], "(c2) follower on a Harmony city: 4 + 3 = 7, no Guardian");
  // (d) Resonance: majority affinity (2 of 3) -> +1 ; band stone, start stone, cap ember
  s = blank(2); E.putTile(s, tid("city_band", "stone", { pen: false }), 0, -1, 0); hold(s, fol(0, 0), 0, 0, 1); hold(s, fol(1, 0), 0, -1, 1);
  turn(s, tid("city_cap", "ember", { pen: false }), 0, -2, 2, null, 1);
  eq(s.scores, [7, 7], "(d) tie on a Resonance city: both players score the full 3 tiles*2 + 1 = 7");
  s = blank(2); E.putTile(s, tid("city_band", "stone", { pen: false }), 0, -1, 0); hold(s, fol(0, 0), 0, 0, 1); hold(s, fol(0, 1), 0, -1, 1); hold(s, fol(1, 0), 0, -1, 0);
  turn(s, tid("city_cap", "ember", { pen: false }), 0, -2, 2, null, 1); eq(s.scores, [7, 0], "(e) 2 followers beat 1: only the majority scores");
  s = blank(2); E.putTile(s, tid("city_band", "stone", { pen: false }), 0, -1, 0); hold(s, fol(0, 0), 0, 0, 1); hold(s, gua(1, 0), 0, -1, 1);
  turn(s, tid("city_cap", "ember", { pen: false }), 0, -2, 2, null, 1); eq(s.scores, [0, 7], "(f) a tier-0 Guardian counts as 2 followers and beats 1 follower");
  s = blank(2); E.putTile(s, tid("city_band", "stone", { pen: false }), 0, -1, 0); hold(s, fol(0, 0), 0, 0, 1); hold(s, fol(0, 1), 0, -1, 0); hold(s, gua(1, 0), 0, -1, 1);
  turn(s, tid("city_cap", "ember", { pen: false }), 0, -2, 2, null, 1); eq(s.scores, [7, 7], "(g) 2 followers tie a Guardian (2): both score in full");
  // (h) completed but unclaimed city scores nobody
  s = blank(2); turn(s, tid("city_cap", "ember", { pen: false }), 0, -1, 2, null); eq(s.scores, [0, 0], "(h) an unclaimed completed city scores nothing");
  // (i) road: temple-road(-1,0) r3 - start - straight(1,0) - temple-road(2,0) r1 : 4 tiles, mixed affinity
  s = blank(2); E.putTile(s, tid("straight", "tide"), 1, 0, 1);
  turn(s, tid("temple_road", "gale"), -1, 0, 3, { slot: 4 }, 0); ok(s.scores[0] === 0, "(i) road not complete yet");
  turn(s, tid("temple_road", "stone"), 2, 0, 1, null, 1); eq(s.scores, [4, 0], "(i) a 4-tile road scores 4");
  // (j) temple: 9 points + Harmony 3 when all nine tiles share an affinity; monk deployed on the temple tile
  s = blank(2); s.board = {}; s.order = []; const C = [5, 5];
  const T = (x, y, a) => E.putTile(s, tid("temple", a || "gale"), x, y, 0);
  T(5, 5, "gale"); const galeIds = []; E.TILES.forEach((t, i) => { if (i && t.aff === "gale" && !used.has(i) && t.arch !== "temple") galeIds.push(i); });
  [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1]].forEach(([dx, dy], i) => E.putTile(s, galeIds[i], 5 + dx, 5 + dy, 0));
  E.mById(s, fol(0, 0)).node = { x: 5, y: 5, seg: E.ARCH.temple.segs.length - 1 };
  const t8 = tid("temple", "gale");
  E.putTile(s, t8, 6, 6, 0); s.last = "6,6"; s.cur = null; s.phase = "deploy"; s.turn = 1;
  ev = E.deploy(s, null); eq(s.scores, [12, 0], "(j) temple 9 + 3 Harmony (all nine tiles Gale)"); ok(supplyF(s, 0) === 6, "(j) monk returned");
  // incomplete temple at game end: 1 + neighbours
  s = blank(2); s.board = {}; s.order = []; E.putTile(s, tid("temple", "gale"), 5, 5, 0); for (const [dx, dy] of [[0, -1], [1, 0], [1, 1]]) E.putTile(s, tid("straight", "tide"), 5 + dx, 5 + dy, 0);
  E.mById(s, fol(1, 0)).node = { x: 5, y: 5, seg: E.ARCH.temple.segs.length - 1 }; E.finishGame(s); eq(s.scores, [0, 4], "(k) unfinished temple with 3 neighbours pays 1 + 3");
  // unfinished city: 1/tile (+1 pennant) and Harmony halves to +1
  s = blank(2); E.putTile(s, tid("city_band", "ember", { pen: true }), 0, -1, 0); hold(s, fol(0, 0), 0, 0, 1); E.finishGame(s);
  eq(s.scores, [2 + 1, 0], "(l) unfinished city pays 1 per tile + 1 per pennant (2 tiles + 1)");
  s = blank(2); E.putTile(s, tid("city_band", "stone", { pen: false }), 0, -1, 0); hold(s, fol(0, 0), 0, 0, 1); E.finishGame(s);
  eq(s.scores, [2 + 1, 0], "(l2) unfinished pure-affinity city: 2 tiles + halved Harmony (+1)");
  // unfinished road: 1/tile
  s = blank(2); E.putTile(s, tid("straight", "tide"), 1, 0, 1); hold(s, fol(1, 2), 1, 0, 4); E.finishGame(s); eq(s.scores, [0, 2], "(m) unfinished 2-tile road pays 2");
}

/* ───────── 5. fields (end-game farm scoring) ───────── */
{
  const build = (cap3) => {
    const s = blank(2);
    turn(s, tid("city_cap", "ember", { pen: false }), 0, -1, 2, null, 0);                 // city 1 (start + cap) complete
    turn(s, tid("city_cap", "tide", { pen: false }), 0, -2, 0, null, 1);                  // cap facing north, city 2 open
    hold(s, fol(0, 0), 0, -2, 7);                                                          // seat 0 farmer on cap2's south field -> big field F
    if (cap3) { turn(s, tid("city_cap", "gale", { pen: false }), 0, -3, 2, null, 0); hold(s, fol(1, 0), 0, -3, 1); }   // city 2 complete; seat 1 farmer on cap3's field F3
    return s;
  };
  let s = build(false); E.finishGame(s); eq(s.scores, [3, 0], "(n) a field touching one completed city and one open city pays 3");
  s = build(true); E.finishGame(s); eq(s.scores, [6, 3], "(o) field F touches 2 completed cities (6); field F3 touches 1 (3)");
  s = build(true); hold(s, fol(1, 1), 0, -1, 1); E.finishGame(s);
  eq(s.scores, [6, 9], "(p) tied farmers in one field both score in full (6 each); seat 1 also holds F3 (+3)");
  s = build(true); E.mById(s, gua(1, 0)).node = { x: 0, y: -1, seg: segAt(s, 0, -1, 1) }; E.finishGame(s);
  eq(s.scores, [0, 9], "(q) a tier-0 Guardian (2) out-farms 1 follower: seat 1 takes F's 6 and F3's 3");
  const f = E.fieldInfo(build(true), 0, -2, segAt(build(true), 0, -2, 7)); ok(f && f.doneCities === 2 && f.would === 6, "(r) fieldInfo preview: 2 completed cities -> would score 6");
  // Field Affinity (expert): +2 if all completed cities touched are one pure affinity
  s = blank(2, { fieldAffinity: true }); turn(s, tid("city_cap_road", "stone"), 0, -1, 2, null, 0); hold(s, fol(0, 0), 0, -1, 5); E.finishGame(s);
  eq(s.scores[0], 3 + 2, "(s) Field Affinity expert rule: +2 when the touched city is pure");
}

/* ───────── 6. Wanderers ───────── */
{
  let s = blank(3), ev = turn(s, tid("temple", "gale", { wanderer: "reveler" }), 0, 1, 0, null, 0); eq(s.scores, [2, 1, 1], "Reveler: placer +2, everyone else +1");
  s = blank(2); hold(s, fol(0, 0), 0, 0, 10); ev = turn(s, tid("curve", "tide", { wanderer: "merchant" }), 1, 0, 2, null, 0);
  eq(s.scores, [2, 0], "Merchant: +2 per open road the placer's pieces sit on");
  s = blank(2); hold(s, fol(0, 0), 0, 0, 10); setCur(s, tid("straight", "stone", { wanderer: "pilgrim" }), 0); E.place(s, 1, 0, 1);
  ok(s.phase === "event" && s.ev.w === "pilgrim", "Pilgrim asks for a choice"); E.resolveEvent(s, { recall: fol(0, 0) }); ok(supplyF(s, 0) === 6 && s.phase === "deploy", "Pilgrim: recalled a piece to the supply (no points)");
  s = blank(2); setCur(s, tid("city_adj", "stone", { wanderer: "warden" }), 0); E.place(s, 0, -1, 1);
  ok(s.phase === "event" && s.ev.w === "warden", "Warden asks"); E.resolveEvent(s, { key: "0,0", aff: "ember" }); eq(s.board["0,0"].aff, "ember", "Warden retints a tile's affinity");
  s = blank(2); const a = tid("straight", "tide"), b = tid("straight", "gale"); s.bag = [a, b];
  setCur(s, tid("city_cap_road", "gale", { wanderer: "cartographer" }), 0); E.place(s, 0, -1, 2);
  ok(s.phase === "event" && s.ev.w === "cartographer" && s.bag.length === 0, "Cartographer takes two tiles from the bag"); E.resolveEvent(s, { keep: 1 });
  eq([s.reserved[0], s.bag], [b, [a]], "Cartographer keeps one for next turn and returns the other to the bag");
  E.deploy(s, null); ok(s.turn === 1 && s.cur === a, "next seat draws the returned tile"); E.deploy(s, null); // seat 1 places? (needs place) -> do place first
}
{
  let ev, s = blank(2); const a = tid("straight", "tide"), b = tid("straight", "gale"); s.bag = [a, b];
  setCur(s, tid("city_cap_road", "gale", { wanderer: "cartographer" }), 0); E.place(s, 0, -1, 2); E.resolveEvent(s, { keep: 1 }); E.deploy(s, null);
  const lp = E.legalPlacements(s, s.cur)[0]; E.place(s, lp.x, lp.y, lp.rot); E.deploy(s, null);
  ok(s.turn === 0 && s.cur === b, "Cartographer: the reserved tile is seat 0's next draw");
  s = blank(2); s.bag = [tid("straight", "tide")]; hold(s, fol(1, 0), 0, 0, 10); const sc = tid("city_cap", "ember", { wanderer: "stormcaller" });
  ev = turn(s, sc, 0, -1, 2, null, 0); ok(sumScore(ev, 1) === 1 && s.scores[0] === 0 || sumScore(ev, 1) === 0, "Stormcaller resolves (reveal + affinity pay)");
  s = blank(2); s.bag = [tid("straight", "stone")]; hold(s, fol(1, 0), 0, 0, 10); ev = turn(s, tid("city_cap", "ember", { wanderer: "stormcaller" }), 0, -1, 2, null, 0);
  eq(s.scores, [0, 1], "Stormcaller: revealed Stone; seat 1 holds a piece on a feature with a Stone tile -> +1");
}

/* ───────── 7. Guardians ───────── */
{
  let s = blank(2); s.gtier[0][0] = 2; hold(s, fol(0, 1), 0, 0, 10);
  turn(s, tid("city_cap_road", "stone"), 0, -1, 2, { slot: 7, piece: "guardian" });
  eq(s.gtier[0], [3, 0], "Guardian reaches Ascendant on its third Awakening");
  eq(s.scores[0], 4 + 3 + 1 + 2, "Ascendant: 4 base + 3 Harmony + 1 Warden + 2 Realm Pulse for the nearby open road");
  s = blank(2); s.gtier[0][0] = 2; E.mById(s, gua(0, 0)).node = { x: 0, y: 0, seg: segAt(s, 0, 0, 1) };
  E.putTile(s, tid("city_band", "stone", { pen: false }), 0, -1, 0);
  setCur(s, tid("straight", "tide"), 0); const lp = E.legalPlacements(s, s.cur)[0]; E.place(s, lp.x, lp.y, lp.rot);
  ok(E.retrievable(s, 0).includes(gua(0, 0)), "a Sentinel (tier 2) may be retrieved");
  const ev = E.deploy(s, { retrieve: gua(0, 0) }); ok(E.supply(s, 0, "guardian").length === 2, "retrieved Guardian is back in the supply");
  ok(sumScore(ev, 0) === 3 && s.gtier[0][0] === 2, "retrieval pays the unfinished value (2 tiles, +1 halved Harmony) and keeps the tier");
  s = blank(2); s.gtier[0][0] = 1; ok(E.retrievable(s, 0).length === 0, "a Warden (tier 1) cannot retrieve");
  s = blank(2); ok(E.deployOptions(Object.assign(s, { phase: "deploy", last: "0,0" })).length > 0, "deploy options exist on the start tile");
  // supply limits: 6 followers + 2 Guardians
  s = blank(2); for (let i = 0; i < 6; i++) E.mById(s, fol(0, i)).node = { x: 0, y: 0, seg: 0 }; s.phase = "deploy"; s.last = "0,0"; s.turn = 0;
  ok(E.deployOptions(s).every((o) => !o.canFollower), "no follower can be deployed with an empty supply");
}

/* ───────── 8. draft mode ───────── */
{
  const s = E.newGame({ n: 3, seed: 11, draft: true });
  ok(s.phase === "draft" ? s.offers.length >= 2 : s.cur != null, "draft mode offers tiles at turn start");
  if (s.phase === "draft") { const before = s.bag.length, first = s.offers.slice(); E.pickOffer(s, 1); eq(s.bag.length, before + first.length - 1, "draft: the unchosen tiles return to the bag"); ok(s.phase === "place" && s.cur === first[1], "draft: chosen tile becomes current"); }
}

/* ───────── 9. games: invariants, recount, determinism ───────── */
function checkInvariants(s, where) {
  const all = [...s.bag, ...s.discard, ...s.reserved.filter((x) => x != null), ...(s.offers || []), ...(s.cur != null ? [s.cur] : []), ...(s.ev && s.ev.tiles ? s.ev.tiles : []), ...s.order.map((k) => s.board[k].t)];
  const want = s.opts.wanderers ? 60 : 54;
  if (all.length !== want || new Set(all).size !== want) return where + ": tiles not conserved (" + all.length + "/" + new Set(all).size + ")";
  for (let q = 0; q < s.n; q++) { const mine = s.meeples.filter((m) => m.seat === q); if (mine.length !== 8) return where + ": seat " + q + " has " + mine.length + " pieces"; if (mine.filter((m) => m.kind === "guardian").length !== 2) return where + ": guardians"; if (mine.filter((m) => m.node).length + E.supply(s, q, "follower").length + E.supply(s, q, "guardian").length !== 8) return where + ": piece accounting"; }
  for (const m of s.meeples) if (m.node && !s.board[m.node.x + "," + m.node.y]) return where + ": piece on an empty cell";
  for (const k of s.order) { const p = s.board[k]; for (let w = 0; w < 4; w++) { const nb = s.board[(p.x + E.DX[w]) + "," + (p.y + E.DY[w])]; if (nb && E.ARCH[E.TILES[p.t].arch].rot[p.rot].sideType[w] !== E.ARCH[E.TILES[nb.t].arch].rot[nb.rot].sideType[(w + 2) % 4]) return where + ": edge mismatch at " + k; } }
  for (let q = 0; q < s.n; q++) for (let g = 0; g < 2; g++) if (s.gtier[q][g] < 0 || s.gtier[q][g] > 3) return where + ": tier range";
  return null;
}
function recountDone(s, ev) {   // every completion the engine reported must be complete on a flood-fill recount, with the right base value
  const N = E.naiveFeatures(s); let bad = null;
  for (const e of ev) if (e.k === "done") {
    if (e.type === "temple") { const t = N.temples.find((q) => q.complete && e.keys.includes(q.x + "," + q.y) && e.keys.length === 9); if (!t) bad = "temple completion not confirmed"; else if (e.pts !== 9) bad = "temple pts"; continue; }
    const f = N.feats.find((q) => q.type === e.type && JSON.stringify(q.tiles) === JSON.stringify(e.keys.slice().sort()));
    if (!f) { bad = "completed " + e.type + " not found by recount (" + e.keys.join(" ") + ")"; break; }
    if (!f.complete) { bad = "reported complete but recount has open ends"; break; }
    const want = e.type === "road" ? f.tiles.length : 2 * f.tiles.length + 2 * f.pen;
    if (want !== e.pts) { bad = e.type + " base value " + e.pts + " != recount " + want; break; }
  }
  return bad;
}
function recountFields(s0, ev) {   // field payouts recomputed from slot components only
  const N = E.naiveFeatures(s0), city = new Map(); let bad = null;
  N.feats.filter((f) => f.type === "city" && f.complete).forEach((f, i) => f.slots.forEach((sl) => city.set(sl, i)));
  for (const e of ev) if (e.k === "endField") {
    const tiles = new Set(e.keys); const comps = N.feats.filter((f) => f.type === "field" && f.slots.some((sl) => { const q = sl.split(","); return tiles.has(q[0] + "," + q[1]); }) && f.tiles.length === e.keys.length && f.tiles.every((t) => tiles.has(t)));
    if (!comps.length) { bad = "field not found"; break; }
    let best = -1;
    for (const f of comps) { const set = new Set(); for (const sl of f.slots) { const [x, y, p] = sl.split(",").map(Number); for (const q of [(p + 11) % 12, (p + 1) % 12]) { const c = city.get(x + "," + y + "," + q); if (c != null) set.add(c); } } if (set.size * 3 === e.pts) best = e.pts; }
    if (best < 0) { bad = "field payout " + e.pts + " not matched by recount"; break; }
  }
  return bad;
}
function playGame(n, seed, pickers, o) {
  const s = E.newGame({ n, seed, wanderers: !(o && o.noWanderers), draft: !!(o && o.draft), fieldAffinity: !!(o && o.fieldAffinity) });
  const rand = E.rng(seed * 7 + 1), allEv = [], sums = new Array(n).fill(0), plans = []; let guard = 0, inv = null, rc = null;
  allEv.push(...s.ev0);
  while (!s.over && guard++ < 300) {
    const seat = s.turn, pk = pickers[seat % pickers.length];
    inv = inv || checkInvariants(s, "turn " + guard);
    const copy = JSON.parse(JSON.stringify(s));                                  // state must survive JSON between any two actions
    const plan = pk === "random" ? E.randomPlan(copy, rand) : E.planTurn(copy, pk, { rand, timeMs: 400 });
    if (!plan) { inv = inv || "no plan at turn " + guard; break; }
    plans.push(plan);
    const pre = JSON.parse(JSON.stringify(s)), ev = E.applyPlan(s, plan);
    if (!ev) { inv = inv || "plan rejected at turn " + guard; break; }
    for (const e of ev) if (e.k === "score") sums[e.seat] += e.pts;
    rc = rc || recountDone(s, ev.filter((e) => e.k === "done"));
    allEv.push(...ev);
  }
  inv = inv || checkInvariants(s, "end");
  const fev = allEv.filter((e) => e.k === "endField");
  return { s, inv, sums, rc, plans, allEv, ended: s.over, fev };
}
const FUZZ = arg("fuzz", 12);
{
  const t0 = Date.now(); let games = 0, worst = null;
  for (let n = 2; n <= 5; n++) for (let g = 0; g < FUZZ; g++) {
    const seed = 100 + n * 1000 + g, pk = g % 3 === 0 ? ["random"] : g % 3 === 1 ? ["balanced", "gentle", "random", "fierce", "balanced"] : ["gentle", "balanced", "fierce", "random", "gentle"];
    const r = playGame(n, seed, pk, { noWanderers: g % 4 === 3, draft: g % 5 === 4 });
    games++;
    if (!r.ended) { ok(false, "game n=" + n + " seed " + seed + " did not end"); continue; }
    if (r.inv) { ok(false, "n=" + n + " seed " + seed + ": " + r.inv); continue; }
    if (r.rc) { ok(false, "n=" + n + " seed " + seed + ": " + r.rc); continue; }
    for (let q = 0; q < n; q++) if (r.sums[q] !== r.s.scores[q]) { worst = "n=" + n + " seed " + seed + " seat " + q + " events " + r.sums[q] + " vs score " + r.s.scores[q]; }
    // independent field recount (state at the moment before end-game was applied is not kept; recompute from the final board geometry)
    const fin = JSON.parse(JSON.stringify(r.s)); const bad = recountFields(fin, r.fev); if (bad) worst = "n=" + n + " seed " + seed + " " + bad;
    if (!r.s.result || !r.s.result.winners.length) worst = "no result";
  }
  ok(!worst, "all " + games + " random full games (2-5 players, mixed AI levels, draft/no-Wanderer variants): tiles conserved, 8 pieces per seat, edges legal, completions confirmed by flood-fill recount, event points == final scores, field payouts recounted" + (worst ? " -> " + worst : ""));
  console.log("   fuzz: " + games + " games in " + (Date.now() - t0) + " ms");
}
{
  // determinism: same seed + same plans -> identical end; remote clients replaying only the plans stay identical (online parity)
  const a = playGame(4, 4242, ["fierce", "balanced", "gentle", "random"]);
  const b = E.newGame({ n: 4, seed: 4242 }); let same = true;
  for (const p of a.plans) { const hashA = E.boardHash(b); const r = E.applyPlan(b, JSON.parse(JSON.stringify(p))); if (!r) { same = false; break; } }
  ok(same && E.boardHash(b) === E.boardHash(a.s) && JSON.stringify(b.scores) === JSON.stringify(a.s.scores), "a second client replaying only the move payloads reaches the identical board, pieces and scores");
  const a2 = E.newGame({ n: 3, seed: 9 }), a3 = E.newGame({ n: 3, seed: 9 }); eq(a2.bag, a3.bag, "the tile bag order is a pure function of the seed"); ok(JSON.stringify(E.newGame({ n: 3, seed: 10 }).bag) !== JSON.stringify(a2.bag), "different seeds give different bags");
  const t0 = Date.now(); const s = E.newGame({ n: 4, seed: 77 }); const rr = E.rng(5); let mv = 0, mx = 0;
  while (!s.over && mv < 40) { const t1 = Date.now(); const pl = E.planTurn(JSON.parse(JSON.stringify(s)), "fierce", { rand: rr, timeMs: 2500 }); mx = Math.max(mx, Date.now() - t1); E.applyPlan(s, pl); mv++; }
  ok(mx < 2600, "fierce AI move time stays inside its 2.5 s budget (worst " + mx + " ms over " + mv + " moves)"); console.log("   fierce AI worst move " + mx + " ms, avg " + Math.round((Date.now() - t0) / mv) + " ms");
}

/* ───────── 9b. round 2: breakdown rows add up; the realm actually gets finished ───────── */
{
  let bad = null, comp = 0, games = 0, done = 0;
  for (let g = 0; g < 10; g++) {
    const r = playGame(3, 3300 + g, ["balanced"], {}); games++;
    for (let q = 0; q < 3; q++) { const t = r.s.tally[q], sum = t.road + t.city + t.temple + t.field + t.bonus + t.extra; if (sum !== r.s.scores[q]) bad = bad || "seed " + (3300 + g) + " seat " + q + " rows " + sum + " vs total " + r.s.scores[q]; }
    for (const e of r.allEv) if (e.k === "done" && !e.empty) comp++;
    for (const e of r.allEv) if (e.k === "done") done++;
  }
  ok(!bad, "score breakdown rows (roads, cities, temples, fields, bonus, wanderers) add up to each seat's total in every finished game" + (bad ? " -> " + bad : ""));
  ok(comp / games >= 8, "REALM FLOW: balanced 3-player games finish on average >= 8 features that score for a player (got " + (comp / games).toFixed(1) + "; " + (done / games).toFixed(1) + " counting empty ones)");
  // a resigned/early-finished game also adds up
  const s = E.newGame({ n: 3, seed: 12 }), rr = E.rng(3); for (let i = 0; i < 6; i++) E.applyPlan(s, E.planTurn(JSON.parse(JSON.stringify(s)), "balanced", { rand: rr, timeMs: 200 }));
  E.finishGame(s); let rowsOk = true; for (let q = 0; q < 3; q++) { const t = s.tally[q]; if (t.road + t.city + t.temple + t.field + t.bonus + t.extra !== s.scores[q]) rowsOk = false; }
  ok(rowsOk, "finishing a game early (resign after 6 tiles) still leaves breakdown rows equal to the totals");
  let fp = 0; for (let g = 0; g < 8; g++) { const r = playGame(3, 4400 + g, ["balanced"], {}); for (const e of r.allEv) if (e.k === "score" && e.src === "field") fp++; }
  ok(fp >= 8, "Balanced AI does score fields (" + fp + " field payouts over 8 games)");
}

/* ───────── 10. strength (self-play) ───────── */
if (process.argv.includes("--strength")) {
  const G = arg("games", 60);
  const run = (levels, games, label) => {
    const n = levels.length, wins = new Array(n).fill(0), tot = new Array(n).fill(0);
    for (let g = 0; g < games; g++) {
      const rot = g % n, pk = levels.map((_, i) => levels[(i + rot) % n]);       // rotate seats so seat order is fair
      const r = playGame(n, 500 + g * 13, pk, {}); const sc = r.s.scores;
      for (let i = 0; i < n; i++) { const lv = pk[i]; const li = levels.indexOf(lv); tot[li] += sc[i]; }
      for (const w of r.s.result.winners) wins[levels.indexOf(pk[w])] += 1 / r.s.result.winners.length;
    }
    console.log("   " + label + ": " + levels.map((l, i) => l + " " + (100 * wins[i] / games).toFixed(0) + "% wins, avg " + (tot[i] / games).toFixed(1)).join("  |  "));
    return { wins, avg: tot.map((x) => x / games) };
  };
  const three = run(["gentle", "balanced", "fierce"], G * 2, "3 players, one of each level");
  ok(three.wins[2] > three.wins[1] && three.wins[1] > three.wins[0], "STRENGTH: fierce > balanced > gentle by win share in 3-player self-play");
  const fb = run(["balanced", "fierce"], G, "2 players: balanced vs fierce"); ok(fb.avg[1] > fb.avg[0], "STRENGTH: fierce out-scores balanced head to head");
  const bg = run(["gentle", "balanced"], G, "2 players: gentle vs balanced"); ok(bg.avg[1] > bg.avg[0], "STRENGTH: balanced out-scores gentle head to head");
  const fg = run(["gentle", "fierce"], G, "2 players: gentle vs fierce"); ok(fg.avg[1] > fg.avg[0], "STRENGTH: fierce out-scores gentle head to head");
}

console.log(fails ? fails + " FAILED (" + passes + " passed)" : "ELYSIUM ENGINE ALL PASSED (" + passes + " checks)");
process.exit(fails ? 1 : 0);
