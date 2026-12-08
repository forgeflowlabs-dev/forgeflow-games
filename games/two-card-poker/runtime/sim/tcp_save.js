/** Two Card Poker - local save + free play-chip economy (pure; storage is injected so it can be unit-tested).
 *  PLAY CHIPS ONLY: no purchase, no currency, no ads. Chips come back free: a daily top-up to 1000 and a bankruptcy rescue to 500.
 *  Published save key: "ffg_tcp_save_v1" (never rename; add fields, keep reading old ones). */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof window !== "undefined") { window.FFG = window.FFG || {}; window.FFG.sim = window.FFG.sim || {}; window.FFG.sim.TCPSave = api; }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const KEY = "ffg_tcp_save_v1", START = 1000, DAILY_FLOOR = 1000, RESCUE = 500, MIN_BET = 5;
  const blank = () => ({ v: 1, chips: START, best: START, lastDaily: "", rescues: 0, seenRules: false, seenCheat: false, lastBets: { ante: 25, pp: 0 }, stats: { hands: 0, wins: 0, losses: 0, pushes: 0, folds: 0, dnq: 0, plays: 0, biggestWin: 0, streak: 0, bestStreak: 0, ppBets: 0, ppHits: 0, net: 0, cats: [0, 0, 0, 0, 0], duelHands: 0, duelWins: 0, duelMatches: 0, duelMatchWins: 0, bluffWins: 0, swapWins: 0 } });
  function merge(base, src) { if (!src || typeof src !== "object") return base; for (const k of Object.keys(base)) { if (src[k] === undefined) continue; if (base[k] && typeof base[k] === "object" && !Array.isArray(base[k])) base[k] = merge(base[k], src[k]); else if (Array.isArray(base[k])) { if (Array.isArray(src[k])) base[k] = base[k].map((d, i) => (typeof src[k][i] === "number" ? src[k][i] : d)); } else if (typeof src[k] === typeof base[k]) base[k] = src[k]; } return base; }
  const todayStamp = (d) => { d = d || new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  function load(storage) { try { const raw = storage && storage.getItem(KEY); return merge(blank(), raw ? JSON.parse(raw) : null); } catch (e) { return blank(); } }
  function save(storage, s) { try { storage.setItem(KEY, JSON.stringify(s)); return true; } catch (e) { return false; } }
  /** returns {topped:boolean, rescued:boolean, added:number}. Mutates s. */
  function refill(s, today) {
    const r = { topped: false, rescued: false, added: 0 };
    if (s.chips < MIN_BET) { r.added = RESCUE - s.chips; s.chips = RESCUE; s.rescues++; r.rescued = true; }
    if (s.lastDaily !== today) { s.lastDaily = today; if (s.chips < DAILY_FLOOR) { r.added += DAILY_FLOOR - s.chips; s.chips = DAILY_FLOOR; r.topped = true; } }
    return r;
  }
  function addChips(s, n) { s.chips = Math.max(0, s.chips + n); if (s.chips > s.best) s.best = s.chips; }
  return { KEY, START, DAILY_FLOOR, RESCUE, MIN_BET, blank, load, save, refill, addChips, todayStamp };
});
