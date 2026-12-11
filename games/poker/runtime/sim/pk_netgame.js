/**
 * Poker - online hand protocol (pure: no DOM, no network, no timers except the injected clock).  window.FFG.sim.PKNetGame | CommonJS.
 *
 * Every client runs the SAME engine (pk_engine) from the same session; this module carries the two things that must cross the wire:
 *   - the dealing (pk_mental: shuffle chain, hole-card strips, board strips, end-of-hand audit), and
 *   - the betting actions, each stamped with the sender's engine sequence number and a hash of the public table state AFTER the action,
 *     so a client that drifts out of sync (or a peer that lies about its state) is noticed immediately.
 * Envelope (JSON): { k: "m" | "act", n: handNumber, d: payload }.  The transport supplies the sender's peer id; the sender's seat is looked up
 * from it, never read from the message (a peer cannot speak for another seat).
 *
 *   const c = new NetClient({ me, ids, send(env), M, rand, fast, onCheat(msg, seat), timeouts:{deal, act, audit} });
 *   c.recv(peerId, env);                                  // every message from the transport
 *   const hole = await c.beginHand(hand, map, inv, no);   // my two cards (rejects with {void:true, ...} if the deal stalls)
 *   await c.needBoard(hand);                              // when hand.awaiting: runs the strip chain and calls hand.provideBoard
 *   const a = await c.remoteAct(hand, ei);                // the action seat ei took (or the default after the clock ran out)
 *   c.afterAct(hand, ei, act, remote);                    // broadcast mine / verify the state hash of theirs
 *   const audit = await c.finishHand(hand);               // reveal keys, audit everything, give hand.setHole() the live players' cards
 */
(function (root, factory) {
  const isNode = typeof module === "object" && module.exports;
  const api = factory();
  if (isNode) module.exports = api;
  if (typeof window !== "undefined") { window.FFG = window.FFG || {}; window.FFG.sim = window.FFG.sim || {}; window.FFG.sim.PKNetGame = api; }
  else if (root) { root.PKNetGame = api; }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const DEFAULT_T = { deal: 45000, act: 40000, audit: 30000, board: 30000 };

  class NetClient {
    constructor(o) {
      this.me = o.me; this.ids = o.ids.slice(); this.send = o.send; this.M = o.M; this.rand = o.rand; this.fast = !!o.fast; this.onCheat = o.onCheat || (() => {});
      this.T = Object.assign({}, DEFAULT_T, o.timeouts || {}); this.setTimeout = o.setTimeout || ((f, ms) => setTimeout(f, ms)); this.clearTimeout = o.clearTimeout || ((t) => clearTimeout(t));   // (wrapped: a bare window.setTimeout called as a method throws "Illegal invocation" in browsers)
      this.seatOf = new Map(this.ids.map((id, i) => [id, i])); this.future = new Map(); this.no = 0; this.cur = null; this.gone = new Set();
    }
    _env(k, d) { this.send({ k, n: this.no, d }); }
    /** a message from peer `peerId` */
    recv(peerId, env) {
      if (!env || typeof env !== "object") return; const ts = this.seatOf.get(peerId); if (ts == null || ts === this.me) return;
      if (env.k === "bye") { this.gone.add(ts); return; }
      if (env.k !== "m" && env.k !== "act") return;
      if (this.cur && env.n === this.no) this._deliver(ts, env);
      else if (env.n > this.no || !this.cur) { const a = this.future.get(env.n) || []; a.push([ts, env]); this.future.set(env.n, a); }
    }
    _deliver(ts, env) {
      const C = this.cur; if (!C) return;
      if (env.k === "m") { const ei = C.inv[ts]; if (ei == null || ei < 0) return; C.mental.recv(ei, env.d); }
      else if (env.k === "act") { C.actQ.push({ ts, d: env.d }); if (C.actWake) { const w = C.actWake; C.actWake = null; w(); } }
    }
    /** start a hand: hand (engine, no deck), map[engineSeat] = table seat, inv[tableSeat] = engineSeat or -1, no = hand number */
    beginHand(h, map, inv, no) {
      this.no = no; const n = h.n, myEI = inv[this.me];
      const C = this.cur = { h, map, inv, myEI, mental: null, hole: null, boards: {}, boardWait: {}, actQ: [], actWake: null, audit: null, auditWait: null, dead: false, errors: [] };
      return new Promise((resolve, reject) => {
        const fail = (reason, blame) => { if (C.dead) return; C.dead = true; reject({ void: true, reason, blame: blame == null ? null : map[blame], seats: [] }); };
        const timer = this.setTimeout(() => fail("The deal took too long: a player stopped responding", null), this.T.deal);
        C.mental = new this.M.MentalHand({
          n, me: myEI, button: h.button, fast: this.fast, rand: this.rand,
          send: (msg) => this._env("m", msg),
          onHole: (cards) => { C.hole = cards; this.clearTimeout(timer); if (!C.dead) { h.setHole(myEI, cards); resolve(cards); } },
          onBoard: (st, cards) => { C.boards[st] = cards; if (C.boardWait[st]) C.boardWait[st](cards); },
          onAudit: (res) => { C.audit = res; if (C.auditWait) C.auditWait(res); },
          onError: (msg, blame) => { C.errors.push({ msg, blame }); this.clearTimeout(timer); if (C.auditWait) C.auditWait({ ok: false, error: msg, blame }); else if (!C.hole) fail(msg, blame); this.onCheat(msg, blame == null ? null : map[blame]); },
        });
        C.mental.start();
        const early = this.future.get(no) || []; this.future.delete(no); early.forEach(([ts, env]) => this._deliver(ts, env));
        for (const k of Array.from(this.future.keys())) if (k < no) this.future.delete(k);
      });
    }
    /** the engine waits for a community street */
    needBoard(h) {
      const C = this.cur, st = h.street; if (!h.awaiting) return Promise.resolve();
      return new Promise((resolve, reject) => {
        const done = (cards) => { this.clearTimeout(t); try { h.provideBoard(cards); resolve(); } catch (e) { reject({ void: true, reason: "bad board: " + e.message }); } };
        const t = this.setTimeout(() => reject({ void: true, reason: "The flop, turn or river never arrived: a player stopped responding" }), this.T.board);
        C.boardWait[st] = done; if (C.boards[st]) done(C.boards[st]);
        C.mental.needBoard(st);
      });
    }
    /** wait for the action of engine seat ei (matching the engine's sequence number); a missed clock gives the default action */
    remoteAct(h, ei) {
      const C = this.cur, ts = C.map[ei];
      const take = () => { for (let i = 0; i < C.actQ.length; i++) { const m = C.actQ[i]; if (m.ts === ts && m.d && m.d.seq === h.seq && m.d.seat === ei) { C.actQ.splice(i, 1); C.lastHash = m.d.hash; return m.d.a; } } return null; };
      return new Promise((resolve) => {
        const first = take(); if (first) return resolve(first);
        const L = h.legal(ei); const dflt = L && L.check ? { t: "check" } : { t: "fold" };
        const t = this.setTimeout(() => { C.actWake = null; C.lastHash = null; resolve(Object.assign({ timedOut: true }, dflt)); }, this.T.act);
        C.actWake = () => { const a = take(); if (a) { this.clearTimeout(t); resolve(a); } else C.actWake = () => { const b = take(); if (b) { this.clearTimeout(t); resolve(b); } }; };
        // (a wake with a message that is not for us leaves the wait in place)
        const wake = () => { const a = take(); if (a) { this.clearTimeout(t); C.actWake = null; resolve(a); } else C.actWake = wake; }; C.actWake = wake;
      });
    }
    /** after the engine applied `act` for seat ei */
    afterAct(h, ei, act, remote) {
      const C = this.cur;
      if (!remote) { this._env("act", { seq: h.seq - 1, seat: ei, a: { t: act.t, to: act.to }, hash: h.hash() }); return true; }
      const want = C.lastHash; C.lastHash = null;
      if (want != null && want !== h.hash()) { const err = { desync: true, seat: C.map[ei], reason: "Out of sync with " + C.map[ei] }; return err; }
      return true;
    }
    /** end of the hand: reveal my key, audit the whole deal, hand the live players' hole cards to the engine */
    finishHand(h) {
      const C = this.cur; C.mental.endHand();
      return new Promise((resolve) => {
        const done = (res) => { this.clearTimeout(t); if (res && res.ok) { for (const p of h.P) { if (!p.folded && res.holeOf && res.holeOf[p.i]) { if (p.i === C.myEI && p.hole && (p.hole[0] !== res.holeOf[p.i][0] || p.hole[1] !== res.holeOf[p.i][1])) { res = { ok: false, error: "my cards differ from the audited deal", blame: null }; break; } if (p.i !== C.myEI) h.setHole(p.i, res.holeOf[p.i].slice()); } } } resolve(res); };
        const t = this.setTimeout(() => { C.auditWait = null; resolve({ ok: false, error: "A player did not reveal his key in time", timeout: true }); }, this.T.audit);
        C.auditWait = done; if (C.audit) done(C.audit);
      });
    }
    end() { if (this.cur) this.cur.dead = true; this.cur = null; }
    bye() { this.send({ k: "bye", n: this.no, d: {} }); }
  }
  return { NetClient, DEFAULT_T };
});
