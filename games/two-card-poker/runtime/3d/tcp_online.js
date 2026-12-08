/**
 * FFG runtime - 3d/tcp_online.js (ES module)
 * Online Duel for two players, on the existing ffg_online turn machine (lobby, room codes, 15 s clock, move relay over Supabase
 * Realtime broadcast). This module adds what a hidden-information game needs on top of that dumb relay:
 *
 *   hi    {name,v}              greeting (queued messages are replayed once both sides are in the game)
 *   d1    {n,deck}              host: his 52 locked, shuffled cards            (commutative encryption, see sim/tcp_mental.js)
 *   d2    {n,deck}              guest: relocked + reshuffled deck
 *   deal  {n,pos[],vals[]}      "I removed MY lock from these positions; they are yours to unlock"
 *   rdy   {n}                   my two hole cards decoded, ready to bet
 *   mv    {p:{t,to?,c?}}        betting / swap actions (through ffg_online: clock + strict alternation)
 *   rev   {n,key,drop,nonce}    showdown: my lock key + which card I swapped away + the commitment nonce
 *   bye                         leaving
 *
 * Nobody (host included) ever holds another player's hidden card: the host does NOT shuffle for the guest. The relay (and anyone
 * who learns the room code) sees only locked values. Limits are documented in DESIGN.md.
 */
const _V = new URL(import.meta.url).search;
const { installOnline } = await import("../net/ffg_online.js" + _V);

export function createOnline({ M, hooks, parent, gameId }) {
  const S = { host: false, mySeat: 0, started: false, hi: false, peerHi: false, queue: [], hand: null, name: "" };
  let api = null, ctl = null;
  const log = (...a) => { if (window.__TCP_NETDEBUG) console.log("[tcp-net]", ...a); };

  const iface = {
    gameId: gameId || "two-card-poker", parent,
    onLobbyOpen() { hooks.onLobbyOpen && hooks.onLobbyOpen(); }, onLobbyBack() { hooks.onLobbyBack && hooks.onLobbyBack(); },
    startGame(isHost) { S.host = !!isHost; S.mySeat = isHost ? 0 : 1; S.started = true; S.hi = false; S.peerHi = false; send("hi", { name: S.name, v: 1 }); hooks.onMatchStart({ host: S.host, mySeat: S.mySeat }); flush(); },
    isMyTurn() { return hooks.isMyTurn(); }, isOver() { return hooks.isOver(); },
    async applyRemoteMove(p) { await hooks.onRemoteAction(p); },
    randomMove() { hooks.onTimeout(); },
    setStatus(s) { hooks.setStatus && hooks.setStatus(s); },
    end(victory, sub) { hooks.onPeerLeft && hooks.onPeerLeft(sub); },
    onError(m) { hooks.onError && hooks.onError(m); },
    onPeerMessage(t, d) { if (!S.started) { S.queue.push([t, d]); return; } handle(t, d); },
  };
  function send(t, d) { try { ctl.sendRaw(t, d); } catch (e) { /* */ } }
  function flush() { const q = S.queue; S.queue = []; q.forEach(([t, d]) => handle(t, d)); }

  // ---------- one hand ----------
  function newHand(n) { return { n, me: new M.MentalPlayer(), deck1: null, deck2: null, mine: [], repl: null, peerRdy: false, myRdy: false, commit: null, nonce: null, drop: null, peerKey: null, peerDrop: null, peerNonce: null, peerCommit: null, revSent: false, revDone: false, early: [] }; }
  const my = () => S.mySeat, opp = () => 1 - S.mySeat;
  const holePos = (seat) => (seat === 0 ? M.POS.host.hole : M.POS.guest.hole), replPos = (seat) => (seat === 0 ? M.POS.host.repl : M.POS.guest.repl);

  /** both clients call this at the start of every hand (same n); the host kicks off the deal */
  async function dealHand(n) {
    const h = S.hand = newHand(n); h.mine = []; log("dealHand", n, S.host ? "host" : "guest");
    if (S.host) { const d1 = await h.me.lockDeck(); if (S.hand !== h) return; h.deck1 = d1; send("d1", { n, deck: d1 }); }
    // guest waits for d1; both then wait for the opponent's strips
    const early = S.pending; S.pending = []; if (early) early.forEach(([t, d]) => handle(t, d));
  }
  S.pending = [];
  async function handle(t, d) {
    if (t === "hi") { if (!S.peerHi) { S.peerHi = true; hooks.onPeerHi && hooks.onPeerHi(d); send("hi", { name: S.name, v: 1 }); } return; }
    if (t === "bye") return;
    const h = S.hand;
    if ((t === "d1" || t === "d2" || t === "deal" || t === "rdy" || t === "rev") && (!h || d.n !== h.n)) { if (!h || d.n > h.n) S.pending.push([t, d]); return; }
    try {
      if (t === "d1" && !S.host) {
        h.deck1 = d.deck; const d2 = await h.me.relock(d.deck); if (S.hand !== h) return; h.deck2 = d2; send("d2", { n: h.n, deck: d2 });
        send("deal", { n: h.n, pos: holePos(0), vals: holePos(0).map((p) => h.me.strip(d2[p])) });       // strip MY lock from the host's two hole cards
        maybeDecoded(h);
      } else if (t === "d2" && S.host) {
        h.deck2 = d.deck; if (d.deck.length !== 52) throw new Error("bad deck");
        send("deal", { n: h.n, pos: holePos(1), vals: holePos(1).map((p) => h.me.strip(d.deck[p])) });
        maybeDecoded(h);
      } else if (t === "deal") {
        for (let i = 0; i < d.pos.length; i++) {
          const card = h.me.open(d.vals[i]); if (card === null) throw new Error("dealt value is not a card");
          if (d.pos[i] === replPos(my())) h.repl = card; else if (holePos(my()).includes(d.pos[i])) h.mine[holePos(my()).indexOf(d.pos[i])] = card; else throw new Error("unexpected position");
        }
        maybeDecoded(h);
      } else if (t === "rdy") { h.peerRdy = true; maybeStart(h); }
      else if (t === "rev") { h.peerKey = d.key; h.peerDrop = d.drop; h.peerNonce = d.nonce; await maybeAudit(h); }
    } catch (e) { console.warn("[tcp-net] protocol error", e); hooks.onCheat && hooks.onCheat("protocol: " + (e && e.message || e)); }
  }
  function maybeDecoded(h) { if (h.mine.length === 2 && h.mine[0] != null && h.mine[1] != null && !h.myRdy) { h.myRdy = true; send("rdy", { n: h.n }); maybeStart(h); } }
  function maybeStart(h) { if (h.myRdy && h.peerRdy && !h.started) { h.started = true; hooks.onHandReady(h.n, h.mine.slice()); } }

  // ---------- swap: the swapper commits to which card was dropped; the opponent unlocks the replacement ----------
  async function commitSwap(dropIdx) {
    const h = S.hand; h.drop = dropIdx; h.nonce = M.newNonce(); h.commit = await M.commit(dropIdx, h.nonce); return h.commit;
  }
  /** the opponent announced a swap (mv {t:'swap', c}): unlock their replacement card for them */
  function serveReplacement(commit) { const h = S.hand; h.peerCommit = commit; const p = replPos(opp()); send("deal", { n: h.n, pos: [p], vals: [h.me.strip(h.deck2[p])] }); }
  function awaitReplacement() { const h = S.hand; return new Promise((res) => { const t0 = Date.now(); const iv = setInterval(() => { if (h.repl != null) { clearInterval(iv); res(h.repl); } else if (Date.now() - t0 > 30000 || S.hand !== h) { clearInterval(iv); res(null); } }, 40); }); }

  // ---------- showdown ----------
  /** both clients: after the last bet, reveal my key + drop choice. resolves with the audited result. */
  function reveal(swapped) {
    const h = S.hand; h.swappedFlags = swapped; h.revSent = true; send("rev", { n: h.n, key: h.me.reveal(), drop: h.drop, nonce: h.nonce });
    return new Promise((res) => { h.revResolve = res; const to = setTimeout(() => { if (!h.revDone) { h.revDone = true; res({ ok: false, error: "opponent did not reveal in time", timeout: true }); } }, 14000); h.revTimer = to; maybeAudit(h); });
  }
  async function maybeAudit(h) {
    if (h.revDone || !h.revSent || h.peerKey == null) return; h.revDone = true; clearTimeout(h.revTimer);
    const hostKey = S.host ? h.me.reveal() : h.peerKey, guestKey = S.host ? h.peerKey : h.me.reveal();
    const a = await M.audit(h.deck1, h.deck2, { host: hostKey, guest: guestKey }, [0, 1, 2, 3, 4, 5]);
    if (!a.ok) { h.revResolve && h.revResolve({ ok: false, error: a.error }); return; }
    // verify my own cards match what I decoded, and the opponent's swap commitment
    const flags = h.swappedFlags || [false, false]; const hands = [], c = a.cards;
    const peerSeat = opp(); let cheat = null;
    if (h.mine[0] !== c[holePos(my())[0]] || h.mine[1] !== c[holePos(my())[1]]) cheat = "my cards differ from the audit";
    const hole = (s) => [c[holePos(s)[0]], c[holePos(s)[1]]];
    const fin = (s, dropIdx) => (flags[s] ? [hole(s)[1 - dropIdx], c[replPos(s)]] : hole(s));
    const myDrop = flags[my()] ? h.drop : null;
    (async () => {
      if (flags[peerSeat]) { const chk = await M.commit(h.peerDrop, h.peerNonce); if (h.peerDrop !== 0 && h.peerDrop !== 1) cheat = "bad drop index"; else if (chk !== h.peerCommit) cheat = "swap commitment does not match"; }
      const res = { ok: !cheat, error: cheat, hands: [null, null], dropped: [null, null] };
      if (!cheat) { for (const s of [0, 1]) { const dr = s === my() ? myDrop : h.peerDrop; res.hands[s] = fin(s, dr); res.dropped[s] = flags[s] ? hole(s)[dr] : null; } res.cards = c; res.keysRevealed = true; }
      h.revResolve && h.revResolve(res);
    })();
  }

  // ---------- public ----------
  function open(name) { S.name = name || ""; if (!api) { api = installOnline(iface); ctl = api.controller; const _lm = ctl.localMoved.bind(ctl); ctl.localMoved = (p) => { _lm(p); if (!ctl.ended && hooks.isMyTurn() && !hooks.isOver()) ctl._myTurnStart(); }; } ctl.ended = false; ctl.inGame = false; api.openLobby(); }
  const sendAction = (p) => { ctl.localMoved(p); };
  const startClock = () => { if (ctl && !ctl.ended) ctl._myTurnStart(); };
  const stopClock = () => { if (ctl) ctl.clock.stop(); };
  function leave() { try { if (ctl && ctl.net) { ctl.net.send("bye", {}); } } catch (e) { /* */ } try { ctl && ctl.teardown(); ctl && ctl.closeLobby(); } catch (e) { /* */ } S.started = false; S.hand = null; if (ctl) { ctl.ended = true; } }
  function finish() { if (ctl) ctl.finish(); }
  return { open, dealHand, commitSwap, serveReplacement, awaitReplacement, reveal, sendAction, startClock, stopClock, leave, finish, state: S, get controller() { return ctl; }, get hand() { return S.hand; } };
}
