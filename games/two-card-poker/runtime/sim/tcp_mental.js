/**
 * Two Card Poker - "mental poker" dealing for online play (commutative SRA encryption over a 1024-bit safe prime).
 * Neither player, and no spectator of the relay channel, can learn a hidden card: the deck is shuffled and locked by BOTH players.
 *
 *   1. host  : E_h(card_i) for all 52 cards, shuffled          -> deck1  (sent to guest)
 *   2. guest : E_g(deck1[j]) for all j, shuffled again         -> deck2  (sent to host)   deck2[pos] = E_g(E_h(card))
 *   3. dealing: to give the HOST the card at pos, the GUEST strips his lock (D_g) and sends the result; the host strips his
 *               own (D_h) and reads the card. The guest only ever sees a value still locked by the host. And vice versa.
 *   4. showdown: both players reveal their lock keys; everyone re-derives and audits the whole deck (valid 52 cards, no duplicates,
 *               the revealed cards sit at the claimed positions). A hand that ends in a fold is not audited (nothing is revealed).
 * Cards are encoded as quadratic residues ((id+2)^2 mod p) so the Legendre symbol of a ciphertext leaks nothing.
 * Honest limits: 1024-bit group / 256-bit exponents are CASUAL strength (fine for play chips, not for money); a peer can still
 * abort mid-hand; see DESIGN.md "Online hidden information".
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof window !== "undefined") { window.FFG = window.FFG || {}; window.FFG.sim = window.FFG.sim || {}; window.FFG.sim.TCPMental = api; }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  // 1024-bit SAFE prime (p = 2q + 1, q prime), generated with node:crypto generatePrimeSync({safe:true}); public parameter.
  const P = BigInt("0xec82c3da75c0a69ede2b4ae109c967d5d3e0a0884a2b9a463bc08407192bcaae9e8705b29719a79807dedb9ea258474dd46c4b761dbf15b7a3737190f3ffcbbfa9a70ee3fc9fe92fc9f9c026e917995537b207e1e22a37a95424c7c6a256fdbce14da57f13529f535b45bc0b5b5a63ede9b209ae1afa8a51d3bab96a3c48e86f");
  const Q = (P - 1n) / 2n, PM1 = P - 1n;

  function modPow(b, e, m) { let r = 1n; b %= m; while (e > 0n) { if (e & 1n) r = (r * b) % m; e >>= 1n; if (e) b = (b * b) % m; } return r; }
  function egcd(a, b) { let [or, r] = [a, b], [os, s] = [1n, 0n]; while (r !== 0n) { const q = or / r; [or, r] = [r, or - q * r]; [os, s] = [s, os - q * s]; } return [or, os]; }
  function modInv(a, m) { const [g, x] = egcd(((a % m) + m) % m, m); if (g !== 1n) throw new Error("not invertible"); return ((x % m) + m) % m; }
  const toHex = (n) => n.toString(16);
  const fromHex = (h) => BigInt("0x" + h);
  function isMR(n, rounds) {
    if (n < 4n) return n === 2n || n === 3n; if (n % 2n === 0n) return false;
    let d = n - 1n, r = 0; while (d % 2n === 0n) { d /= 2n; r++; }
    const bases = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n].slice(0, rounds || 12);
    outer: for (const a of bases) { let x = modPow(a, d, n); if (x === 1n || x === n - 1n) continue; for (let i = 0; i < r - 1; i++) { x = (x * x) % n; if (x === n - 1n) continue outer; } return false; }
    return true;
  }
  /** rand(nBytes) -> Uint8Array of random bytes (injectable so tests are reproducible; production = crypto.getRandomValues) */
  function defaultRand(n) { const a = new Uint8Array(n); (globalThis.crypto || require("crypto").webcrypto).getRandomValues(a); return a; }
  function randBig(rand, bytes) { const b = rand(bytes); let h = ""; for (const x of b) h += (x < 16 ? "0" : "") + x.toString(16); return BigInt("0x" + h); }
  function randInt(rand, n) { // unbiased 0..n-1
    const lim = 0x100000000 - (0x100000000 % n); for (;;) { const b = rand(4), v = ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0; if (v < lim) return v % n; }
  }
  function shuffled(arr, rand) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = randInt(rand, i + 1); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function newKey(rand) {
    for (;;) { const e = randBig(rand || defaultRand, 32) | (1n << 255n) | 1n; if (e % Q !== 0n) return { e, d: modInv(e, PM1) }; }
  }
  const encodeCard = (id) => { const b = BigInt(id + 2); return (b * b) % P; };
  const CODES = Array.from({ length: 52 }, (_, i) => encodeCard(i));
  const DECODE = new Map(CODES.map((c, i) => [c.toString(16), i]));
  const decodeCard = (n) => { const v = DECODE.get(n.toString(16)); return v === undefined ? null : v; };
  /** map that yields to the event loop every few items so the page stays responsive during the heavy modular maths */
  async function mapY(arr, fn) { const out = []; for (let i = 0; i < arr.length; i++) { out.push(fn(arr[i])); if (i % 3 === 2) await new Promise((r) => setTimeout(r, 0)); } return out; }
  const validElem = (n) => n > 1n && n < PM1;

  class MentalPlayer {
    constructor(rand) { this.rand = rand || defaultRand; this.key = newKey(this.rand); }
    /** host step 1 */
    async lockDeck() { return shuffled(await mapY(CODES, (c) => toHex(modPow(c, this.key.e, P))), this.rand); }
    /** guest step 2: validates the host's deck (52 distinct group elements), locks and reshuffles it */
    async relock(deck1) {
      if (!Array.isArray(deck1) || deck1.length !== 52) throw new Error("bad deck1");
      const seen = new Set(), vals = deck1.map((h) => { if (seen.has(h)) throw new Error("duplicate in deck1"); seen.add(h); const v = fromHex(h); if (!validElem(v)) throw new Error("bad element"); return v; });
      return shuffled(await mapY(vals, (v) => toHex(modPow(v, this.key.e, P))), this.rand);
    }
    /** remove MY lock from a value */
    strip(hex) { const v = fromHex(hex); if (!validElem(v)) throw new Error("bad element"); return toHex(modPow(v, this.key.d, P)); }
    /** remove my lock and read the card (the value must be locked only by me). null when it does not decode to a card (cheating) */
    open(hex) { return decodeCard(fromHex(this.strip(hex))); }
    reveal() { return toHex(this.key.e); }
  }

  /** audit after a showdown. keysHex = {host, guest}. Returns {ok, cards:{pos:id}, error}. */
  async function audit(deck1, deck2, keysHex, positions) {
    try {
      const eh = fromHex(keysHex.host), eg = fromHex(keysHex.guest);
      if (eh % 2n === 0n || eg % 2n === 0n || eh % Q === 0n || eg % Q === 0n) return { ok: false, error: "bad key" };
      const s1 = new Set(deck1), s2 = new Set(deck2);
      if (s1.size !== 52 || s2.size !== 52) return { ok: false, error: "deck size" };
      const expect1 = new Set(await mapY(CODES, (c) => toHex(modPow(c, eh, P))));
      for (const h of s1) if (!expect1.has(h)) return { ok: false, error: "host deck is not the 52 real cards" };
      const expect2 = new Set(await mapY(deck1, (h) => toHex(modPow(fromHex(h), eg, P))));
      for (const h of s2) if (!expect2.has(h)) return { ok: false, error: "guest relock mismatch" };
      const dh = modInv(eh, PM1), dg = modInv(eg, PM1), cards = {};
      for (const pos of positions || []) { const c = decodeCard(modPow(modPow(fromHex(deck2[pos]), dg, P), dh, P)); if (c === null) return { ok: false, error: "position " + pos + " is not a card" }; cards[pos] = c; }
      return { ok: true, cards };
    } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  }

  /** commitment to a private choice (e.g. which hole card was kept): sha-256 hex of "<value>|<nonce>" */
  async function commit(value, nonceHex) {
    const data = new TextEncoder().encode(String(value) + "|" + nonceHex);
    const h = await (globalThis.crypto || require("crypto").webcrypto).subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  function newNonce(rand) { return toHex(randBig(rand || defaultRand, 16)); }

  /** the fixed deck positions of a heads-up hand: host hole 0,1  guest hole 2,3  host replacement 4  guest replacement 5 */
  const POS = { host: { hole: [0, 1], repl: 4 }, guest: { hole: [2, 3], repl: 5 } };

  return { P, Q, modPow, modInv, isMR, MentalPlayer, audit, commit, newNonce, newKey, encodeCard, decodeCard, POS, defaultRand, shuffled, fromHex, toHex };
});
