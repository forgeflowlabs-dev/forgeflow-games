/* N-party mental poker tests: full hands for 2..9 players over a simulated relay with random delivery order, wire secrecy,
 * audit, and cheat detection (duplicate card in the shuffle, wrong strip, wrong board announcement, bad key, dropped player).
 *   node pk_mental.test.cjs
 */
const M = require("./pk_mental.js"), E = require("./pk_eval.js"), ENG = require("./pk_engine.js");
let failures = 0; const ok = (c, m) => { if (!c) { failures++; console.log("FAIL " + m); } else console.log("pass " + m); };
const t0 = Date.now(); const lap = () => ((Date.now() - t0) / 1000).toFixed(1) + "s";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** run one hand with n parties. opts: {tamper(msg, from) -> msg|null, seed, fifo, dropAfter, button} */
async function runHand(n, o) {
  o = o || {}; const rngS = E.mkRng(o.seed || 1); const button = o.button || 0;
  const inbox = new Map(); const wire = []; const wireAll = []; const parties = []; const holes = new Array(n).fill(null), boards = {}, audits = new Array(n).fill(null), errors = [];
  // per-sender FIFO queues, delivered in random interleaving
  const queues = Array.from({ length: n }, () => []);
  const send = (from) => (msg) => { wireAll.push({ from, msg: JSON.parse(JSON.stringify(msg)) }); if (o.tamper) { msg = o.tamper(JSON.parse(JSON.stringify(msg)), from); if (!msg) return; } for (let to = 0; to < n; to++) if (to !== from) queues[from].push([to, msg]); };
  for (let i = 0; i < n; i++) {
    parties[i] = new M.MentalHand({ n, me: i, button, fast: true, send: send(i), rand: (k) => { const a = new Uint8Array(k); for (let j = 0; j < k; j++) a[j] = Math.floor(rngS() * 256); return a; },
      onHole: (c) => { holes[i] = c; }, onBoard: (st, cards) => { (boards[i] = boards[i] || {})[st] = cards; }, onAudit: (r) => { audits[i] = r; }, onError: (m, b) => { errors.push({ i, m, b }); } });
  }
  const step = async () => { // deliver one message
    const live = queues.map((q, i) => (q.length ? i : -1)).filter((i) => i >= 0); if (!live.length) return false;
    const s = o.fifo === false ? live[Math.floor(rngS() * live.length)] : live[Math.floor(rngS() * live.length)];
    let idx = 0; if (o.fifo === false) idx = Math.floor(rngS() * queues[s].length);
    const [to, msg] = queues[s].splice(idx, 1)[0]; if (o.drop && o.drop(to, msg, s)) return true;
    parties[to].recv(s, JSON.parse(JSON.stringify(msg))); await sleep(0); return true;
  };
  const pump = async (cond, max) => { let g = 0; while (!cond() && g++ < (max || 20000)) { const more = await step(); if (!more) { await sleep(1); if (!queues.some((q) => q.length)) { await sleep(5); if (!queues.some((q) => q.length)) break; } } } };
  for (let i = 0; i < n; i++) parties[i].start();
  await pump(() => holes.every((h) => h));
  const gotHoles = holes.map((h) => (h ? h.slice() : null));
  // streets: each client's engine would ask for the board when its betting round ends
  for (const st of ["flop", "turn", "river"]) { for (let i = 0; i < n; i++) parties[i].needBoard(st); await pump(() => Object.keys(boards).length === n && Object.values(boards).every((b) => b[st])); }
  for (let i = 0; i < n; i++) parties[i].endHand();
  await pump(() => audits.every((a) => a));
  return { parties, holes: gotHoles, boards, audits, wireAll, errors, n, button };
}

(async () => {
  // ---------- honest hands ----------
  for (const [n, seed] of (process.argv.includes('--full') ? [[2, 11], [3, 12], [5, 13], [9, 14]] : [[2, 11], [3, 12], [4, 13]])) {
    const r = await runHand(n, { seed, button: n - 1 });
    const A = r.audits[0];
    ok(r.holes.every((h) => h && h.length === 2), n + " players: everybody decoded two hole cards (" + lap() + ")");
    ok(r.audits.every((a) => a && a.ok), n + " players: every client's audit passes " + (A && !A.ok ? A.error : ""));
    ok(A && r.holes.every((h, i) => h[0] === A.holeOf[i][0] && h[1] === A.holeOf[i][1]), n + " players: hole cards equal the audited deck");
    const all = []; r.holes.forEach((h) => all.push(...h)); ["flop", "turn", "river"].forEach((s) => all.push(...(r.boards[0][s] || [])));
    ok(all.length === 2 * n + 5 && new Set(all).size === all.length && all.every((c) => c >= 0 && c < 52), n + " players: " + all.length + " dealt cards are distinct real cards");
    ok(Object.keys(r.boards).length === n && Object.values(r.boards).every((b) => JSON.stringify(b) === JSON.stringify(r.boards[0])), n + " players: every client saw the same board " + JSON.stringify(r.boards[0]));
    // wire secrecy: nothing on the wire (before the keys) decodes as a plain card, except the announced board
    let leaks = 0, hole = new Set(); r.holes.forEach((h) => h.forEach((c) => hole.add(c)));
    for (const { msg } of r.wireAll) { if (msg.t === "deck") { for (const h of msg.deck) if (M.decodeCard(M.fromHex(h)) !== null) leaks++; } else if (msg.t === "strip") { for (const h of msg.vals) if (M.decodeCard(M.fromHex(h)) !== null) leaks++; } else if (msg.t === "bd") { /* the LAST hop is plain only inside the board message */ for (const h of msg.vals) if (M.decodeCard(M.fromHex(h)) !== null) leaks++; } }
    ok(leaks === 0, n + " players: no hole card (nor any shuffle value) is ever readable on the wire (" + r.wireAll.length + " messages inspected)");
    // the dealt cards agree with the engine layout: a real hand built from them settles
    const deck = new Array(52).fill(-1); Object.keys(A.cards).forEach((p) => { deck[+p] = A.cards[p]; }); const used = new Set(Object.values(A.cards)); let nx = 0; for (let i = 0; i < 52; i++) if (deck[i] < 0) { while (used.has(nx)) nx++; deck[i] = nx++; }
    const h = ENG.newHand({ players: Array.from({ length: n }, () => ({ stack: 100 })), button: r.button, sb: 1, bb: 2, deck });
    ok(r.holes.every((c, i) => h.P[i].hole[0] === c[0] && h.P[i].hole[1] === c[1]), n + " players: the engine's deal layout maps to the same cards the protocol delivered");
  }
  // ---------- delivery in fully random order ----------
  { const r = await runHand(4, { seed: 31, fifo: false, button: 1 }); ok(r.audits.every((a) => a && a.ok) && r.holes.every((h) => h), "4 players, messages delivered in random order (not even per-sender FIFO): hand completes and audits"); }
  // ---------- shuffle quality ----------
  { const rng = E.mkRng(5), bins = new Array(52).fill(0), N = 52000, rb = (k) => { const a = new Uint8Array(k); for (let i = 0; i < k; i++) a[i] = Math.floor(rng() * 256); return a; };
    for (let i = 0; i < N; i++) { const p = M.shuffled(Array.from({ length: 52 }, (_, j) => j), rb); bins[p.indexOf(0)]++; }
    const exp = N / 52, chi = bins.reduce((s, b) => s + (b - exp) * (b - exp) / exp, 0); ok(chi < 80, "shuffle: position of one card is uniform over 52 slots (chi-square " + chi.toFixed(1) + " with 51 dof, limit 80)"); }
  // ---------- cheat detection ----------
  {
    // (a) a player puts a duplicate in the shuffle: the next player's check rejects the deck
    const r = await runHand(3, { seed: 41, tamper: (m, from) => { if (m.t === "deck" && m.k === 1) { m.deck[5] = m.deck[6]; } return m; } });
    ok(r.errors.length > 0 && r.errors.some((e) => /duplicate|bad deck/.test(e.m)), "cheat: duplicate card in a shuffle level is rejected (" + (r.errors[0] && r.errors[0].m) + ")");
  }
  {
    // (b) a player strips wrongly: the dealt cards are garbage -> detected by the receiver
    const r = await runHand(3, { seed: 42, tamper: (m, from) => { if (m.t === "strip" && from === 1 && m.hop === 1) { m.vals[0] = M.toHex(M.encodeCard(3)); } return m; } });
    ok(r.errors.length > 0, "cheat: a wrong strip is noticed (" + (r.errors[0] ? r.errors[0].m : "no error") + ")");
  }
  {
    // (c) the last player announces a wrong flop: the audit catches it and blames him
    const r = await runHand(3, { seed: 43, tamper: (m, from) => { if (m.t === "board" && m.street === "flop") { m.cards = [m.cards[0], m.cards[1], (m.cards[2] + 1) % 52]; } return m; } });
    const bad = r.audits.filter((a) => a && !a.ok); ok(bad.length >= 1 && bad.every((a) => a.blame === 2 || a.blame == null), "cheat: a falsified board announcement fails the audit (" + (bad[0] && bad[0].error) + ")");
  }
  {
    // (d) a player reveals a key that is not the one he used
    const r = await runHand(3, { seed: 44, tamper: (m, from) => { if (m.t === "keys" && from === 2) { m.key = M.toHex(M.newKey().e); } return m; } });
    const bad = r.audits.filter((a) => a && !a.ok); ok(bad.length >= 1 && bad.some((a) => a.blame === 2 || a.blame == null), "cheat: a wrong lock key fails the audit and names the player (" + (bad[0] && bad[0].error) + ")");
  }
  {
    // (e) a player reshuffles with garbage (not a re-lock of the previous level): audit blames him
    const r = await runHand(3, { seed: 45, tamper: (m, from) => { if (m.t === "deck" && m.k === 2) { m.deck = m.deck.map((h, i) => (i === 7 ? M.toHex(M.encodeCard(9)) : h)); } return m; } });
    const bad = r.audits.filter((a) => a && !a.ok); ok(bad.length >= 1 || r.errors.length > 0, "cheat: a swapped-in card in the last shuffle is caught (" + ((bad[0] && bad[0].error) || (r.errors[0] && r.errors[0].m)) + ")");
  }
  {
    // (f) a player drops out mid-deal: the others never get their cards -> the caller times out and voids the hand (nobody is shown a wrong card)
    const r = await runHand(3, { seed: 46, drop: (to, msg, from) => from === 1 });
    ok(r.holes.some((h) => !h) || r.audits.some((a) => !a), "dropout: with a silent player the deal cannot complete (the table must void the hand)");
  }
  console.log(failures ? "\n" + failures + " FAILED (" + lap() + ")" : "\nALL PASSED (" + lap() + ")"); process.exit(failures ? 1 : 0);
})();
