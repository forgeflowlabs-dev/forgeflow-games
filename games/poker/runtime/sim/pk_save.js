/** Poker - local save + free play-chip economy (pure; storage is injected so it can be unit-tested).
 *  PLAY CHIPS ONLY: no purchase, no currency, no ads. Chips come back free: a daily top-up to 1000 and a bankruptcy rescue to 500.
 *  Published save key: "ffg_pk_save_v1" (never rename; add fields, keep reading old ones). */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof window !== "undefined") { window.FFG = window.FFG || {}; window.FFG.sim = window.FFG.sim || {}; window.FFG.sim.PKSave = api; }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const KEY = "ffg_pk_save_v1", START = 1000, DAILY_FLOOR = 1000, RESCUE = 500, MIN_BUYIN = 40;
  const blank = () => ({ v: 1, chips: START, best: START, lastDaily: "", rescues: 0, escrow: 0, seenRules: false, seenHelper: false,
    cos: { back: "classic", felt: "emerald", deck: "classic", seen: "", migrated: false },   // table look (pk_cosmetics.js); added after the first release, old saves simply gain it
    stats: { hands: 0, wins: 0, folds: 0, showdowns: 0, showdownWins: 0, vpip: 0, pfr: 0, biggestPot: 0, biggestWin: 0, net: 0, streak: 0, bestStreak: 0,
      cats: [0, 0, 0, 0, 0, 0, 0, 0, 0], bluffWins: 0, allinWins: 0, sessions: 0, tourneys: 0, tourneyWins: 0, tourneyCashes: 0, bestPlace: 0, knockouts: 0, hotseatHands: 0, onlineHands: 0, onlineWins: 0, splitPots: 0, comebacks: 0 } });
  function merge(base, src) { if (!src || typeof src !== "object") return base; for (const k of Object.keys(base)) { if (src[k] === undefined) continue; if (base[k] && typeof base[k] === "object" && !Array.isArray(base[k])) base[k] = merge(base[k], src[k]); else if (Array.isArray(base[k])) { if (Array.isArray(src[k])) base[k] = base[k].map((d, i) => (typeof src[k][i] === "number" ? src[k][i] : d)); } else if (typeof src[k] === typeof base[k]) base[k] = src[k]; } return base; }
  const todayStamp = (d) => { d = d || new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  function load(storage) { try { const raw = storage && storage.getItem(KEY); return merge(blank(), raw ? JSON.parse(raw) : null); } catch (e) { return blank(); } }
  function save(storage, s) { try { storage.setItem(KEY, JSON.stringify(s)); return true; } catch (e) { return false; } }
  /** returns {topped, rescued, added}. Mutates s. */
  function refill(s, today) {
    const r = { topped: false, rescued: false, added: 0 };
    if (s.chips < MIN_BUYIN) { r.added = RESCUE - s.chips; s.chips = RESCUE; s.rescues++; r.rescued = true; }
    if (s.lastDaily !== today) { s.lastDaily = today; if (s.chips < DAILY_FLOOR) { r.added += DAILY_FLOOR - s.chips; s.chips = DAILY_FLOOR; r.topped = true; } }
    return r;
  }
  function addChips(s, n) { s.chips = Math.max(0, s.chips + n); if (s.chips > s.best) s.best = s.chips; }
  /** record one finished hand for the human. info: {won, folded, showdown, vpip, pfr, potWon, net, cat, bluff, allin, split, hotseat, online} */
  function recordHand(s, info) {
    const t = s.stats; t.hands++; if (info.vpip) t.vpip++; if (info.pfr) t.pfr++;
    if (info.folded) t.folds++; if (info.showdown) { t.showdowns++; if (info.won) t.showdownWins++; }
    if (info.won) { t.wins++; t.streak++; if (t.streak > t.bestStreak) t.bestStreak = t.streak; if (info.net > t.biggestWin) t.biggestWin = info.net; if (info.potWon > t.biggestPot) t.biggestPot = info.potWon; if (info.bluff) t.bluffWins++; if (info.allin) t.allinWins++; if (info.split) t.splitPots++; } else if (!info.split) t.streak = 0;
    t.net += info.net || 0;
    if (info.won && info.showdown && typeof info.cat === "number" && info.cat >= 0 && info.cat < 9) t.cats[info.cat]++;
    if (info.hotseat) t.hotseatHands++; if (info.online) { t.onlineHands++; if (info.won) t.onlineWins++; }
    return t;
  }
  return { KEY, START, DAILY_FLOOR, RESCUE, MIN_BUYIN, blank, load, save, refill, addChips, todayStamp, recordHand };
});
