/** Poker - which achievement slugs a moment of play earns.  Pure: pk_game.js passes in what happened, this returns slugs; the game then
 *  calls ach.unlock(slug) (ffg_achievements.js: remembers it on this device, posts forgeflow:achievement to the portal).
 *  Tested one slug at a time in sim/pk_achievements.test.cjs.  window.FFG.sim.PKAchRules | CommonJS. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof window !== "undefined") { window.FFG = window.FFG || {}; window.FFG.sim = window.FFG.sim || {}; window.FFG.sim.PKAchRules = api; }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  /** hole = my two cards as ids (rank = 2 + id % 13), so rank 14 = ace */
  const dealt = (hole) => (hole && hole.length === 2 && 2 + (hole[0] % 13) === 14 && 2 + (hole[1] % 13) === 14 ? ["pocket_rockets"] : []);
  /** one finished hand of the person at the bottom (not hot-seat).
   *  i: { won, showdown (I was in the showdown), cat (hand category 0..8 when showdown), bluff, streak (win streak after this hand), pot (what I won),
   *       split, allin (I went all-in), net, knockedOut (I won and someone who had not folded busted), lowStack (<3 big blinds at the deal), online, folded, goodFold } */
  function hand(i) {
    const out = ["first_hand"];
    if (i.won) out.push("first_pot");
    if (i.folded && i.goodFold) out.push("good_fold");
    if (i.won && i.showdown && i.cat === 5) out.push("flush_win");
    if (i.won && i.showdown && i.cat >= 6) out.push("full_house_win");
    if (i.won && i.showdown && i.cat === 7) out.push("quads_win");
    if (i.won && i.showdown && i.cat === 8) out.push("straight_flush");
    if (i.bluff) out.push("bluff_win");
    if (i.streak >= 5) out.push("hot_streak");
    if (i.pot >= 1000) out.push("big_pot");
    if (i.split) out.push("split_pot");
    if (i.won && i.allin && i.net > 0) out.push("all_in_win");
    if (i.won && i.knockedOut) out.push("table_clear");
    if (i.won && i.lowStack) out.push("comeback");
    if (i.online && i.won) out.push("online_win");
    return out;
  }
  const hotseat = () => ["hotseat_hand"];
  const rules = (seenRules, seenHelper) => (seenRules && seenHelper ? ["read_the_rules"] : []);
  const tourney = (place, cash) => { const o = []; if (cash) o.push("tourney_cash"); if (place === 1) o.push("tourney_win"); return o; };
  const ALL = ["first_hand", "first_pot", "read_the_rules", "pocket_rockets", "good_fold", "flush_win", "full_house_win", "bluff_win", "hot_streak", "big_pot", "split_pot", "all_in_win", "table_clear", "tourney_cash", "tourney_win", "hotseat_hand", "online_win", "straight_flush", "quads_win", "comeback"];
  return { dealt, hand, hotseat, rules, tourney, ALL };
});
