/* node tcp_sim.cjs [rounds=4000000] - headless Monte-Carlo: do the dealt games' house edges match the exact theory?
   Uses the same resolveDealer() the game uses. Writes ../../_reports/sim_results.json */
const T = require("./tcp_core.js"), fs = require("fs"), path = require("path");
const N = +process.argv[2] || 4000000, rng = T.mkRng(20261208), out = { rounds: N, seed: 20261208, ruleset: {} };
function runDealer(ruleset) {
  const A = T.dealerAnalysis(ruleset); const ANTE = 1;
  let sum = 0, sum2 = 0, wag = 0, pps = 0, pps2 = 0, plays = 0, dnq = 0, wins = 0, ties = 0, loses = 0, pairs = 0, bonus = 0;
  const alt = { alwaysPlay: 0 }, ppc = {};
  for (let n = 0; n < N; n++) {
    const d = T.newShuffledDeck(rng), p = [d[0], d[1]], dl = [d[2], d[3]];
    const play = T.advise(p, ruleset).play ? ANTE : 0;
    const r = T.resolveDealer(p, dl, { ante: ANTE, play, pp: 1 }, ruleset);
    const main = r.main; sum += main; sum2 += main * main; wag += ANTE + play; pps += r.side; pps2 += r.side * r.side;
    if (play) plays++; if (r.outcome === "dnq") dnq++; if (r.outcome === "win") wins++; if (r.outcome === "tie") ties++; if (r.outcome === "lose") loses++; if (r.player.cat === T.PR) pairs++; bonus += r.bonus;
    alt.alwaysPlay += T.resolveDealer(p, dl, { ante: ANTE, play: ANTE }, ruleset).main;
    ppc[r.player.name.split(",")[0]] = (ppc[r.player.name.split(",")[0]] || 0) + 1;
  }
  const mean = sum / N, sd = Math.sqrt(sum2 / N - mean * mean), se = sd / Math.sqrt(N), pmean = pps / N, psd = Math.sqrt(pps2 / N - pmean * pmean), pse = psd / Math.sqrt(N);
  const th = -A.edgePerAnte, pth = -T.pairPlusAnalysis(ruleset).edge;
  const res = {
    ante_play: { simulated_edge_per_ante: -mean, theory: A.edgePerAnte, stderr: se, z: (mean - th) / se, within_4_sigma: Math.abs(mean - th) < 4 * se, edge_per_wagered_sim: -sum / wag, theory_per_wagered: A.edgePerWagered, play_rate: plays / N, dealer_no_qualify_rate: dnq / N, theory_dnq_rate_given_optimal: null, avg_bonus_per_ante: bonus / N },
    always_play_strategy: { simulated_edge_per_ante: -alt.alwaysPlay / N, theory: A.edgeAlwaysPlay },
    pair_plus: { simulated_edge: -pmean, theory: -pth, stderr: pse, z: (pmean - pth) / pse, within_4_sigma: Math.abs(pmean - pth) < 4 * pse },
    hand_frequencies: Object.fromEntries(Object.entries(ppc).map(([k, v]) => [k, v / N])),
  };
  return res;
}
for (const rs of T.RULESETS) { const t0 = Date.now(); out.ruleset[rs] = runDealer(rs); out.ruleset[rs].seconds = (Date.now() - t0) / 1000; }
// Duel: AI strength ladder (button alternates; heads-up, 100 antes deep, reset when someone busts); result in antes per hand
function duelMatch(lv0, lv1, hands, seed) {
  const r = T.mkRng(seed); let stacks = [1000, 1000], button = 0, net = [0, 0], folds = 0, swaps = 0, showdowns = 0;
  for (let n = 0; n < hands; n++) {
    if (stacks[0] < 20 || stacks[1] < 20) stacks = [1000, 1000];
    const deck = T.newShuffledDeck(r), hh = [[deck[0], deck[1]], [deck[2], deck[3]]], repl = [deck[4], deck[5]], lv = [lv0, lv1]; let s = T.duelNew(stacks, button);
    while (!s.over) {
      const seat = s.toAct, act = T.aiDecide({ state: s, seat, hand: hh[seat], level: lv[seat], ruleset: "classic", rng: r, oppSwapped: s.swapped[1 - seat] });
      if (s.phase === "swap" && act.t === "swap") { hh[seat] = [hh[seat][1 - act.drop], repl[seat]]; swaps++; }
      s = T.duelAct(s, seat, act);
    }
    const res = T.duelSettle(s, hh, "classic"); net[0] += res.net[0]; net[1] += res.net[1]; if (s.folded != null) folds++; else showdowns++; stacks = res.stacks; button = 1 - button;
  }
  return { hands, a_vs_b: lv0 + " vs " + lv1, net_antes_per_hand_A: net[0] / hands / 10, net_antes_per_hand_B: net[1] / hands / 10, fold_rate: folds / hands, swap_rate_per_hand: swaps / hands };
}
out.duel = [duelMatch("hard", "easy", 40000, 1), duelMatch("medium", "easy", 40000, 2), duelMatch("hard", "medium", 40000, 3), duelMatch("hard", "hard", 40000, 4)];
const rr = path.join(__dirname, "..", "..", "_reports"); fs.mkdirSync(rr, { recursive: true }); fs.writeFileSync(path.join(rr, "sim_results.json"), JSON.stringify(out, null, 1));
for (const rs of T.RULESETS) { const x = out.ruleset[rs]; console.log("[" + rs + "] ante+play edge sim " + (x.ante_play.simulated_edge_per_ante * 100).toFixed(3) + "% vs theory " + (x.ante_play.theory * 100).toFixed(3) + "% (z=" + x.ante_play.z.toFixed(2) + ")  pair plus sim " + (x.pair_plus.simulated_edge * 100).toFixed(3) + "% vs " + (x.pair_plus.theory * 100).toFixed(3) + "% (z=" + x.pair_plus.z.toFixed(2) + ")  always-play " + (x.always_play_strategy.simulated_edge_per_ante * 100).toFixed(3) + "% vs " + (x.always_play_strategy.theory * 100).toFixed(3) + "%"); }
for (const d of out.duel) console.log(d.a_vs_b + ": A nets " + d.net_antes_per_hand_A.toFixed(3) + " antes/hand over " + d.hands + " hands (fold rate " + d.fold_rate.toFixed(2) + ")");
const bad = T.RULESETS.some((rs) => !out.ruleset[rs].ante_play.within_4_sigma || !out.ruleset[rs].pair_plus.within_4_sigma); console.log(bad ? "SIM FAIL: outside 4 sigma" : "SIM PASS: simulated house edges match theory within 4 standard errors"); process.exit(bad ? 1 : 0);
