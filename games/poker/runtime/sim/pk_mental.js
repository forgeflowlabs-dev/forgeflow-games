/**
 * Poker - N-party "mental poker" dealing for online play (2..9 players).  Commutative SRA encryption over a 1024-bit safe prime
 * (the same group and card encoding as the Two Card Poker game; casual-play strength, see DESIGN.md).  No player, and nobody who only
 * watches the relay, can see a hidden card, and nobody (the host included) controls the shuffle:
 *
 *   1. SHUFFLE CHAIN   player 0 locks the 52 card codes with key e0 and shuffles; player 1 locks every element with e1 and shuffles again; ...
 *                      player n-1 produces the final deck F.  F[pos] = E_{n-1}(...E_0(card)).  Every level is broadcast (and kept for the audit).
 *   2. HOLE CARDS      to give player t the cards at his positions, the other players strip their locks in the fixed order t+1, t+2, ... t-1
 *                      (every player works on a different target at the same time, so it takes n-1 hops); the last value is locked only by t,
 *                      who opens it.  Everybody sees the values travel, nobody can read them.
 *   3. COMMUNITY CARDS the players strip in the order 0..n-1; the last one reads the plain cards and broadcasts them.
 *   4. AUDIT           when the hand is over every player reveals his lock key.  Everyone re-checks the whole shuffle chain (each level is exactly the
 *                      previous level locked with that player's key), every hop of every dealing chain, that all dealt positions decode to 52
 *                      DISTINCT real cards, and that what each player was dealt equals what was broadcast.  A failure names the cheater.
 *   Honest limits: 1024-bit / 256-bit exponent is casual strength; a player who drops or stalls voids the hand (the others cannot finish the
 *   dealing without his key); all hole cards of the hand become derivable by every client after the audit (the UI shows only showdown hands).
 */
(function (root, factory) {
  const isNode = typeof module === "object" && module.exports;
  const api = factory(isNode ? require("./pk_engine.js") : (typeof window !== "undefined" ? window.FFG.sim.PKEngine : root.PKEngine));
  if (isNode) module.exports = api;
  if (typeof window !== "undefined") { window.FFG = window.FFG || {}; window.FFG.sim = window.FFG.sim || {}; window.FFG.sim.PKMental = api; }
  else if (root) { root.PKMental = api; }
})(typeof globalThis !== "undefined" ? globalThis : this, function (ENG) {
  "use strict";
  // 1024-bit SAFE prime (p = 2q + 1, q prime); public parameter (same group as tcp_mental.js)
  const P = BigInt("0xec82c3da75c0a69ede2b4ae109c967d5d3e0a0884a2b9a463bc08407192bcaae9e8705b29719a79807dedb9ea258474dd46c4b761dbf15b7a3737190f3ffcbbfa9a70ee3fc9fe92fc9f9c026e917995537b207e1e22a37a95424c7c6a256fdbce14da57f13529f535b45bc0b5b5a63ede9b209ae1afa8a51d3bab96a3c48e86f");
  const Q = (P - 1n) / 2n, PM1 = P - 1n;
  function modPow(b, e, m) { let r = 1n; b %= m; while (e > 0n) { if (e & 1n) r = (r * b) % m; e >>= 1n; if (e) b = (b * b) % m; } return r; }
  function egcd(a, b) { let [or, r] = [a, b], [os, s] = [1n, 0n]; while (r !== 0n) { const q = or / r; [or, r] = [r, or - q * r]; [os, s] = [s, os - q * s]; } return [or, os]; }
  function modInv(a, m) { const [g, x] = egcd(((a % m) + m) % m, m); if (g !== 1n) throw new Error("not invertible"); return ((x % m) + m) % m; }
  const toHex = (n) => n.toString(16), fromHex = (h) => BigInt("0x" + h);
  function defaultRand(n) { const a = new Uint8Array(n); (globalThis.crypto || require("crypto").webcrypto).getRandomValues(a); return a; }
  function randBig(rand, bytes) { const b = rand(bytes); let h = ""; for (const x of b) h += (x < 16 ? "0" : "") + x.toString(16); return BigInt("0x" + h); }
  function randInt(rand, n) { const lim = 0x100000000 - (0x100000000 % n); for (;;) { const b = rand(4), v = ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0; if (v < lim) return v % n; } }
  function shuffled(arr, rand) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = randInt(rand, i + 1); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function newKey(rand) { for (;;) { const e = randBig(rand || defaultRand, 32) | (1n << 255n) | 1n; if (e % Q !== 0n) return { e, d: modInv(e, PM1) }; } }
  const encodeCard = (id) => { const b = BigInt(id + 2); return (b * b) % P; };
  const CODES = Array.from({ length: 52 }, (_, i) => encodeCard(i));
  const DECODE = new Map(CODES.map((c, i) => [c.toString(16), i]));
  const decodeCard = (n) => { const v = DECODE.get(n.toString(16)); return v === undefined ? null : v; };
  const validElem = (n) => n > 1n && n < PM1;
  const tick = () => new Promise((r) => setTimeout(r, 0));

  class MentalHand {
    /** opts: {n, me, rand, send(msg), button, fast, onHole(cards), onBoard(street, cards), onAudit(res), onError(msg, blame)} */
    constructor(o) {
      this.n = o.n; this.me = o.me; this.rand = o.rand || defaultRand; this.send = o.send; this.fast = !!o.fast; this.o = o;
      this.lay = ENG.layout(o.n, o.button || 0); this.key = newKey(this.rand);
      this.levels = new Array(o.n).fill(null); this.F = null; this.strips = {}; this.bd = {}; this.keys = new Array(o.n).fill(null); this.keys[o.me] = null;
      this.hole = null; this.boards = {}; this.boardAsked = {}; this.done = false; this.audited = false; this.pending = []; this.busy = false; this.myKeySent = false; this.sent = { hole: {}, bd: {} };
    }
    async _map(arr, fn) { const out = []; for (let i = 0; i < arr.length; i++) { out.push(fn(arr[i], i)); if (!this.fast && i % 3 === 2) await tick(); } return out; }
    strip(hex) { const v = fromHex(hex); if (!validElem(v)) throw new Error("bad element"); return toHex(modPow(v, this.key.d, P)); }
    /** start the hand: player 0 locks and shuffles the fresh deck */
    async start() { if (this.me === 0) await this._produceLevel(0, CODES.map(toHex)); this._pump(); }
    async _produceLevel(k, input) {
      const locked = await this._map(input, (h) => toHex(modPow(fromHex(h), this.key.e, P)));
      const deck = shuffled(locked, this.rand); this.levels[k] = deck; this.send({ t: "deck", k, deck }); await this._levelKnown(k);
    }
    async _levelKnown(k) {
      if (k === this.n - 1) { this.F = this.levels[k]; await this._startDealing(); }
    }
    async _startDealing() {
      // hop 1 of the hole-card chain for target (me - 1): I am his first stripper
      const t = (this.me - 1 + this.n) % this.n, pos = this.lay.hole[t], vals = pos.map((p) => this.strip(this.F[p]));
      this.strips[t] = this.strips[t] || {}; this.strips[t][1] = vals; this.send({ t: "strip", tg: t, hop: 1, vals });
      await this._afterStrip(t, 1);
    }
    async _afterStrip(tg, hop) {
      const n = this.n, nextStripper = (tg + hop + 1) % n;
      if (hop === n - 1) { // output is locked only by tg: he opens it
        if (tg === this.me) {
          const vals = this.strips[tg][hop], cards = vals.map((h) => { const c = decodeCard(modPow(fromHex(h), this.key.d, P)); return c; });
          if (cards.some((c) => c === null) || cards[0] === cards[1]) { this._err("my dealt cards are not valid cards", (tg + n - 1) % n); return; }
          this.hole = cards; this.o.onHole && this.o.onHole(cards);
        }
        return;
      }
      if (nextStripper === this.me) {
        const vals = await this._map(this.strips[tg][hop], (h) => this.strip(h)); this.strips[tg][hop + 1] = vals; this.send({ t: "strip", tg, hop: hop + 1, vals }); await this._afterStrip(tg, hop + 1);
      }
    }
    /** the engine is waiting for a community street ("flop" | "turn" | "river"). Player 0 starts the strip chain. */
    async needBoard(street) {
      if (this.boardAsked[street] || !this.F) return; this.boardAsked[street] = true;
      if (this.me === 0) { const vals = await this._map(this.lay[street].map((p) => this.F[p]), (h) => this.strip(h)); this.bd[street] = this.bd[street] || {}; this.bd[street][0] = vals; this.send({ t: "bd", street, hop: 0, vals }); if (this.n === 1) return; }
      this._pump();
    }
    /** a message from player `from` */
    recv(from, msg) { this.pending.push([from, msg]); this._pump(); }
    async _pump() {
      if (this.busy) { this.again = true; return; } this.busy = true;
      try {
        do {
          this.again = false;
          for (let i = 0; i < this.pending.length; i++) {
            const [from, m] = this.pending[i]; let used = false;
            try { used = await this._handle(from, m); } catch (e) { this._err("protocol error: " + (e && e.message || e), from); used = true; }
            if (used) { this.pending.splice(i, 1); i = -1; }
          }
        } while (this.again);
      } finally { this.busy = false; }
    }
    /** returns true when the message was consumed (false = not applicable yet, keep it queued) */
    async _handle(from, m) {
      const n = this.n;
      if (m.t === "deck") {
        if (m.k !== from || m.k < 0 || m.k >= n) throw new Error("deck from the wrong player"); if (this.levels[m.k]) return true;
        if (!Array.isArray(m.deck) || m.deck.length !== 52) throw new Error("bad deck");
        const seen = new Set(); for (const h of m.deck) { if (seen.has(h)) throw new Error("duplicate in deck level " + m.k); seen.add(h); if (!validElem(fromHex(h))) throw new Error("bad element"); }
        this.levels[m.k] = m.deck;
        if (m.k === this.me - 1) await this._produceLevel(this.me, m.deck); else await this._levelKnown(m.k);
        return true;
      }
      if (m.t === "strip") {
        if (!this.F) return false; if (!Array.isArray(m.vals) || m.vals.length !== 2) throw new Error("bad strip");
        const tg = m.tg, hop = m.hop; if (!(tg >= 0 && tg < n && hop >= 1 && hop <= n - 1)) throw new Error("bad strip index"); if ((tg + hop) % n !== from) throw new Error("strip from the wrong player");
        this.strips[tg] = this.strips[tg] || {}; if (this.strips[tg][hop]) return true; this.strips[tg][hop] = m.vals;
        // I may have been waiting for this to do my hop
        if (hop === n - 1 || ((tg + hop + 1) % n) === this.me) await this._afterStrip(tg, hop);
        return true;
      }
      if (m.t === "bd") {
        if (!this.F) return false; const st = m.street; if (st !== "flop" && st !== "turn" && st !== "river") throw new Error("bad street"); if (m.hop !== from) throw new Error("board strip from the wrong player");
        this.bd[st] = this.bd[st] || {}; if (this.bd[st][m.hop]) return true; this.bd[st][m.hop] = m.vals;
        if (m.hop + 1 === this.me) {
          const vals = await this._map(m.vals, (h) => this.strip(h)); this.bd[st][this.me] = vals;
          if (this.me === n - 1) { const cards = vals.map((h) => decodeCard(fromHex(h))); if (cards.some((c) => c === null)) { this._err("the " + st + " is not made of valid cards", this.me - 1); return true; } this.send({ t: "board", street: st, cards }); this._board(st, cards); }
          else this.send({ t: "bd", street: st, hop: this.me, vals });
        }
        return true;
      }
      if (m.t === "board") {
        if (from !== n - 1) throw new Error("board announced by the wrong player"); if (!Array.isArray(m.cards) || m.cards.some((c) => !(c >= 0 && c < 52))) throw new Error("bad board cards");
        this._board(m.street, m.cards); return true;
      }
      if (m.t === "keys") {
        if (this.keys[from]) return true; this.keys[from] = m.key; await this._maybeAudit(); return true;
      }
      return true;
    }
    _board(street, cards) { if (this.boards[street]) return; this.boards[street] = cards; this.o.onBoard && this.o.onBoard(street, cards); }
    _err(msg, blame) { if (this.o.onError) this.o.onError(msg, blame); }
    /** the hand is over: reveal my key so everyone can audit */
    async endHand() { if (this.myKeySent) return; this.myKeySent = true; this.keys[this.me] = toHex(this.key.e); this.send({ t: "keys", key: toHex(this.key.e) }); await this._maybeAudit(); }
    async _maybeAudit() {
      if (this.audited || !this.myKeySent || this.keys.some((k) => k == null) || !this.F) return; this.audited = true;
      const res = await audit({ n: this.n, levels: this.levels, keys: this.keys, strips: this.strips, bd: this.bd, lay: this.lay, fast: this.fast, boards: this.boards, hole: this.hole, me: this.me, boardAsked: this.boardAsked });
      this.o.onAudit && this.o.onAudit(res);
    }
  }

  /**
   * full audit with every player's key. Returns {ok, error, blame, cards:{pos:id}, holeOf:[[a,b]...], board:{flop,turn,river}}
   */
  async function audit(a) {
    const n = a.n, ykeys = a.keys.map((h) => fromHex(h)), map = async (arr, fn) => { const out = []; for (let i = 0; i < arr.length; i++) { out.push(fn(arr[i], i)); if (!a.fast && i % 4 === 3) await tick(); } return out; };
    try {
      for (let k = 0; k < n; k++) { const e = ykeys[k]; if (e % 2n === 0n || e % Q === 0n || e < 3n) return { ok: false, error: "player " + k + " revealed a bad key", blame: k }; }
      // 1. every shuffle level is exactly the previous level locked with that player's key
      for (let k = 0; k < n; k++) {
        if (!a.levels[k]) return { ok: false, error: "missing shuffle level " + k, blame: k };
        const input = k === 0 ? CODES : a.levels[k - 1].map(fromHex), expect = new Set(await map(input, (x) => toHex(modPow(x, ykeys[k], P))));
        if (expect.size !== 52 || a.levels[k].some((h) => !expect.has(h)) || new Set(a.levels[k]).size !== 52) return { ok: false, error: "player " + k + "'s shuffle is not a valid re-lock of the deck", blame: k };
      }
      const F = a.levels[n - 1].map(fromHex), D = ykeys.map((e) => modInv(e, PM1)), cards = {};
      const need = []; for (let p = 0; p < a.lay.size; p++) need.push(p);
      const plain = await map(need, (p) => { let x = F[p]; for (let k = 0; k < n; k++) x = modPow(x, D[k], P); return decodeCard(x); });
      for (let i = 0; i < need.length; i++) { if (plain[i] === null) return { ok: false, error: "deck position " + need[i] + " is not a real card", blame: null }; cards[need[i]] = plain[i]; }
      if (new Set(Object.values(cards)).size !== need.length) return { ok: false, error: "a card was dealt twice", blame: null };
      // 2. every hop of every hole-card chain
      for (let t = 0; t < n; t++) {
        let prev = a.lay.hole[t].map((p) => toHex(F[p]));
        for (let hop = 1; hop <= n - 1; hop++) {
          const j = (t + hop) % n, got = a.strips[t] && a.strips[t][hop]; if (!got) return { ok: false, error: "player " + j + " never completed the strip chain for player " + t, blame: j };
          const want = prev.map((h) => toHex(modPow(fromHex(h), D[j], P)));
          if (want[0] !== got[0] || want[1] !== got[1]) return { ok: false, error: "player " + j + " stripped player " + t + "'s cards incorrectly", blame: j };
          prev = got; if (!a.fast) await tick();
        }
      }
      // 3. community chains and what was announced
      const board = {};
      for (const st of ["flop", "turn", "river"]) {
        if (!a.boardAsked[st] && !(a.boards && a.boards[st])) continue;
        const want = a.lay[st].map((p) => cards[p]); board[st] = want;
        if (a.boards[st] && JSON.stringify(a.boards[st]) !== JSON.stringify(want)) return { ok: false, error: "the " + st + " was announced wrongly", blame: n - 1 };
      }
      const holeOf = []; for (let t = 0; t < n; t++) holeOf.push(a.lay.hole[t].map((p) => cards[p]));
      if (a.hole && a.me != null && (a.hole[0] !== holeOf[a.me][0] || a.hole[1] !== holeOf[a.me][1])) return { ok: false, error: "my dealt cards do not match the audit", blame: (a.me + n - 1) % n };
      return { ok: true, cards, holeOf, board };
    } catch (e) { return { ok: false, error: String(e && e.message || e), blame: null }; }
  }

  return { P, Q, modPow, modInv, newKey, encodeCard, decodeCard, MentalHand, audit, shuffled, defaultRand, toHex, fromHex, CODES };
});
