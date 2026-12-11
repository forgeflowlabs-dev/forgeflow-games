/**
 * Poker - hand evaluator (pure, deterministic; no DOM, no network, no Math.random).
 * Works as a classic <script> (window.FFG.sim.PKEval) and as CommonJS (node tests).
 *
 *  cards : id 0..51, rank = 2 + id % 13 (14 = Ace), suit = floor(id / 13)  (0 spades, 1 hearts, 2 diamonds, 3 clubs)
 *  score : a single integer, bigger = better.  score = category * 0x100000 + 5 packed nibbles (tie-break ranks, most significant first).
 *          category 0 High card, 1 Pair, 2 Two pair, 3 Three of a kind, 4 Straight, 5 Flush, 6 Full house, 7 Four of a kind, 8 Straight flush.
 *          Suits never break ties; two hands with equal score split the pot.
 *  Two independent implementations live here on purpose so they can be tested against each other:
 *    eval5(cards)   - slow, obviously-correct reference for exactly 5 cards (sort by group size then rank)
 *    scoreN(cards)  - fast evaluator for 5..7 cards (rank/suit counters + bit masks), used by the game and the AI
 *    bestOf(cards)  - brute force: the best eval5 over every 5-card subset (the reference for 6 and 7 cards)
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof window !== "undefined") { window.FFG = window.FFG || {}; window.FFG.sim = window.FFG.sim || {}; window.FFG.sim.PKEval = api; }
  else if (root) { root.PKEval = api; }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const SUITS = ["spades", "hearts", "diamonds", "clubs"], SUIT_CH = ["s", "h", "d", "c"], SUIT_GLYPH = ["♠", "♥", "♦", "♣"];
  const RANK_CH = { 2: "2", 3: "3", 4: "4", 5: "5", 6: "6", 7: "7", 8: "8", 9: "9", 10: "T", 11: "J", 12: "Q", 13: "K", 14: "A" };
  const RANK_NAME = { 2: "Two", 3: "Three", 4: "Four", 5: "Five", 6: "Six", 7: "Seven", 8: "Eight", 9: "Nine", 10: "Ten", 11: "Jack", 12: "Queen", 13: "King", 14: "Ace" };
  const RANK_PLURAL = { 2: "Twos", 3: "Threes", 4: "Fours", 5: "Fives", 6: "Sixes", 7: "Sevens", 8: "Eights", 9: "Nines", 10: "Tens", 11: "Jacks", 12: "Queens", 13: "Kings", 14: "Aces" };
  const CAT_NAME = ["High Card", "Pair", "Two Pair", "Three of a Kind", "Straight", "Flush", "Full House", "Four of a Kind", "Straight Flush"];
  const HIGH = 0, PAIR = 1, TWO_PAIR = 2, TRIPS = 3, STRAIGHT = 4, FLUSH = 5, FULL_HOUSE = 6, QUADS = 7, STRAIGHT_FLUSH = 8;

  const rankOf = (id) => 2 + (id % 13), suitOf = (id) => Math.floor(id / 13);
  const cardId = (rank, suit) => suit * 13 + (rank - 2);
  const cardCode = (id) => RANK_CH[rankOf(id)] + SUIT_CH[suitOf(id)];
  const cardName = (id) => RANK_NAME[rankOf(id)] + " of " + SUITS[suitOf(id)][0].toUpperCase() + SUITS[suitOf(id)].slice(1);
  const parseCard = (s) => { const r = Object.keys(RANK_CH).find((k) => RANK_CH[k] === s[0].toUpperCase()), su = SUIT_CH.indexOf(s[1].toLowerCase()); if (!r || su < 0) throw new Error("bad card " + s); return cardId(+r, su); };
  const parseCards = (str) => str.trim().split(/\s+/).filter(Boolean).map(parseCard);

  const pack = (cat, a, b, c, d, e) => cat * 0x100000 + ((a || 0) << 16) + ((b || 0) << 12) + ((c || 0) << 8) + ((d || 0) << 4) + (e || 0);
  const catOf = (score) => score >>> 20;

  // ---------- reference evaluator: exactly 5 cards ----------
  function eval5(cards) {
    if (cards.length !== 5) throw new Error("eval5 needs exactly 5 cards");
    const ranks = cards.map(rankOf), suits = cards.map(suitOf), flush = suits.every((s) => s === suits[0]);
    const cnt = {}; ranks.forEach((r) => { cnt[r] = (cnt[r] || 0) + 1; });
    // groups sorted by (count desc, rank desc)
    const groups = Object.keys(cnt).map((r) => ({ r: +r, n: cnt[r] })).sort((x, y) => y.n - x.n || y.r - x.r);
    const shape = groups.map((g) => g.n).join("");
    const rs = groups.map((g) => g.r);
    let straightHigh = 0;
    if (groups.length === 5) { const s = rs.slice().sort((a, b) => b - a); if (s[0] - s[4] === 4) straightHigh = s[0]; else if (s[0] === 14 && s[1] === 5 && s[2] === 4 && s[3] === 3 && s[4] === 2) straightHigh = 5; }
    if (straightHigh && flush) return pack(STRAIGHT_FLUSH, straightHigh);
    if (shape === "41") return pack(QUADS, rs[0], rs[1]);
    if (shape === "32") return pack(FULL_HOUSE, rs[0], rs[1]);
    if (flush) return pack(FLUSH, rs[0], rs[1], rs[2], rs[3], rs[4]);
    if (straightHigh) return pack(STRAIGHT, straightHigh);
    if (shape === "311") return pack(TRIPS, rs[0], rs[1], rs[2]);
    if (shape === "221") return pack(TWO_PAIR, rs[0], rs[1], rs[2]);
    if (shape === "2111") return pack(PAIR, rs[0], rs[1], rs[2], rs[3]);
    return pack(HIGH, rs[0], rs[1], rs[2], rs[3], rs[4]);
  }
  /** all 5-card subsets of `cards` (n <= 9) */
  function* subsets5(cards) { const n = cards.length; const idx = [0, 1, 2, 3, 4]; for (;;) { yield idx.map((i) => cards[i]); let k = 4; while (k >= 0 && idx[k] === n - 5 + k) k--; if (k < 0) return; idx[k]++; for (let j = k + 1; j < 5; j++) idx[j] = idx[j - 1] + 1; } }
  function bestOf(cards) { let best = -1; for (const s of subsets5(cards)) { const v = eval5(s); if (v > best) best = v; } return best; }
  /** the 5 cards that make the best hand (first subset reaching the best score; kickers included) */
  function bestFive(cards) { let best = -1, pick = null; for (const s of subsets5(cards)) { const v = eval5(s); if (v > best) { best = v; pick = s; } } return pick; }

  // ---------- fast evaluator: 5..7 cards ----------
  // STRAIGHT_TOP[mask13]: top rank of the best straight inside a 13-bit rank mask (bit r-2), 0 if none. The wheel (A-2-3-4-5) has top 5.
  const STRAIGHT_TOP = new Uint8Array(8192);
  for (let m = 0; m < 8192; m++) {
    let top = 0;
    for (let h = 14; h >= 6 && !top; h--) { const need = 31 << (h - 6); if ((m & need) === need) top = h; }   // h-4..h  -> bits (h-6)..(h-2)
    if (!top && (m & 0x1000) && (m & 15) === 15) top = 5;                                                    // A + 2,3,4,5
    STRAIGHT_TOP[m] = top;
  }
  const cnt = new Int8Array(15), scnt = new Int8Array(4), smask = new Int32Array(4);
  function scoreN(cards) {
    const n = cards.length; cnt.fill(0); scnt.fill(0); smask.fill(0); let all = 0;
    for (let i = 0; i < n; i++) { const id = cards[i], r = 2 + (id % 13), s = (id / 13) | 0; cnt[r]++; scnt[s]++; smask[s] |= 1 << (r - 2); all |= 1 << (r - 2); }
    let fs = -1; for (let s = 0; s < 4; s++) if (scnt[s] >= 5) { fs = s; break; }
    if (fs >= 0) { const t = STRAIGHT_TOP[smask[fs]]; if (t) return pack(STRAIGHT_FLUSH, t); }
    let q = 0, t1 = 0, t2 = 0, p1 = 0, p2 = 0, p3 = 0;   // quads rank, two highest trips, three highest pairs
    for (let r = 14; r >= 2; r--) { const c = cnt[r]; if (c === 4) { if (!q) q = r; else if (!t1) t1 = r; } else if (c === 3) { if (!t1) t1 = r; else if (!t2) t2 = r; } else if (c === 2) { if (!p1) p1 = r; else if (!p2) p2 = r; else if (!p3) p3 = r; } }
    if (q) { let k = 0; for (let r = 14; r >= 2; r--) if (r !== q && cnt[r]) { k = r; break; } return pack(QUADS, q, k); }
    // a second quad rank in 7 cards (4+3) was placed in t1 above and is a trips-or-better for the full house: handled by treating it as trips
    if (t1 && (t2 || p1)) { const pr = Math.max(t2, p1); return pack(FULL_HOUSE, t1, pr); }
    if (fs >= 0) { let a = [], m = smask[fs]; for (let r = 14; r >= 2 && a.length < 5; r--) if (m & (1 << (r - 2))) a.push(r); return pack(FLUSH, a[0], a[1], a[2], a[3], a[4]); }
    const st = STRAIGHT_TOP[all]; if (st) return pack(STRAIGHT, st);
    if (t1) { let k1 = 0, k2 = 0; for (let r = 14; r >= 2; r--) if (r !== t1 && cnt[r]) { if (!k1) k1 = r; else { k2 = r; break; } } return pack(TRIPS, t1, k1, k2); }
    if (p2) { let k = 0; for (let r = 14; r >= 2; r--) if (r !== p1 && r !== p2 && cnt[r]) { k = r; break; } return pack(TWO_PAIR, p1, p2, k); }
    if (p1) { let k1 = 0, k2 = 0, k3 = 0; for (let r = 14; r >= 2; r--) if (r !== p1 && cnt[r]) { if (!k1) k1 = r; else if (!k2) k2 = r; else { k3 = r; break; } } return pack(PAIR, p1, k1, k2, k3); }
    let a = [], r = 14; for (; r >= 2 && a.length < 5; r--) if (cnt[r]) a.push(r);
    return pack(HIGH, a[0], a[1], a[2], a[3], a[4]);
  }

  // ---------- naming ----------
  const nib = (score, i) => (score >>> (16 - 4 * i)) & 15;
  function handName(score) {
    const c = catOf(score), a = nib(score, 0), b = nib(score, 1);
    switch (c) {
      case STRAIGHT_FLUSH: return a === 14 ? "Royal Flush" : "Straight Flush, " + RANK_NAME[a] + "-high";
      case QUADS: return "Four of a Kind, " + RANK_PLURAL[a];
      case FULL_HOUSE: return "Full House, " + RANK_PLURAL[a] + " full of " + RANK_PLURAL[b];
      case FLUSH: return "Flush, " + RANK_NAME[a] + "-high";
      case STRAIGHT: return "Straight, " + RANK_NAME[a] + "-high";
      case TRIPS: return "Three of a Kind, " + RANK_PLURAL[a];
      case TWO_PAIR: return "Two Pair, " + RANK_PLURAL[a] + " and " + RANK_PLURAL[b];
      case PAIR: return "Pair of " + RANK_PLURAL[a];
      default: return RANK_NAME[a] + "-high";
    }
  }
  /** short form for tight UI ("Pair of Kings", "Flush", "Full House") */
  function shortName(score) { const c = catOf(score), a = nib(score, 0); return c === STRAIGHT_FLUSH && a === 14 ? "Royal Flush" : c === PAIR ? "Pair of " + RANK_PLURAL[a] : c === HIGH ? RANK_NAME[a] + " High" : CAT_NAME[c]; }
  /** describe(score) -> {cat, name, short, kickers:[ranks]} */
  function describe(score) { return { cat: catOf(score), name: handName(score), short: shortName(score), ranks: [0, 1, 2, 3, 4].map((i) => nib(score, i)).filter(Boolean) }; }

  /** compare two scores: 1, -1, 0 */
  const cmp = (a, b) => (a > b ? 1 : a < b ? -1 : 0);

  // ---------- deck + rng ----------
  function mkRng(seed) { let a = seed >>> 0; const f = function () { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; f.int = (n) => Math.floor(f() * n); return f; }
  function shuffle(arr, rng) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  const freshDeck = () => Array.from({ length: 52 }, (_, i) => i);
  const newShuffledDeck = (rng) => shuffle(freshDeck(), rng);

  // ---------- known distributions (for tests and the odds screen) ----------
  /** number of distinct 5-card hand classes per category (sums to 7462) and number of 5-card combinations per category (sums to 2,598,960) */
  const CLASSES5 = [1277, 2860, 858, 858, 10, 1277, 156, 156, 10];
  const COMBOS5 = [1302540, 1098240, 123552, 54912, 10200, 5108, 3744, 624, 40];
  /** 7-card combinations per category over all 133,784,560 deals (straight flush includes the 4,324 royal flushes) */
  const COMBOS7 = [23294460, 58627800, 31433400, 6461620, 6180020, 4047644, 3473184, 224848, 41584];

  return {
    SUITS, SUIT_CH, SUIT_GLYPH, RANK_CH, RANK_NAME, RANK_PLURAL, CAT_NAME, HIGH, PAIR, TWO_PAIR, TRIPS, STRAIGHT, FLUSH, FULL_HOUSE, QUADS, STRAIGHT_FLUSH,
    rankOf, suitOf, cardId, cardCode, cardName, parseCard, parseCards, catOf, eval5, bestOf, bestFive, subsets5, scoreN, handName, shortName, describe, cmp,
    mkRng, shuffle, freshDeck, newShuffledDeck, CLASSES5, COMBOS5, COMBOS7, STRAIGHT_TOP,
  };
});
