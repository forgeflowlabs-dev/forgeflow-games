/**
 * Poker - table session: seats, dealer button, blind schedule, busts, tournament places and payouts, cash-game bot refills.
 * Pure (no DOM / network / Date / Math.random: every random choice uses the injected rng).  window.FFG.sim.PKSession | CommonJS.
 *
 *   const s = PKSession.create({ mode:'cash'|'tourney', rng, seats:[{id,name,kind,persona,level,stack}], sb, bb, ante, ... });
 *   const { hand, map } = s.startHand(deck);   // map[engineSeat] = table seat index
 *   ... play the hand (hand.act / hand.settle) ...
 *   const sum = s.finishHand(hand);            // updates stacks, busts, places; sum = {busted:[], levelUp, over, winner, places}
 */
(function (root, factory) {
  const isNode = typeof module === "object" && module.exports;
  const api = factory(isNode ? require("./pk_eval.js") : (typeof window !== "undefined" ? window.FFG.sim.PKEval : root.PKEval), isNode ? require("./pk_engine.js") : (typeof window !== "undefined" ? window.FFG.sim.PKEngine : root.PKEngine));
  if (isNode) module.exports = api;
  if (typeof window !== "undefined") { window.FFG = window.FFG || {}; window.FFG.sim = window.FFG.sim || {}; window.FFG.sim.PKSession = api; }
  else if (root) { root.PKSession = api; }
})(typeof globalThis !== "undefined" ? globalThis : this, function (E, ENG) {
  "use strict";

  // ---------- tournament structure ----------
  const BLIND_LEVELS = [[10, 20, 0], [15, 30, 0], [25, 50, 0], [50, 100, 0], [75, 150, 0], [100, 200, 25], [150, 300, 25], [200, 400, 50], [300, 600, 75], [400, 800, 100], [600, 1200, 150], [1000, 2000, 250], [1500, 3000, 400], [2500, 5000, 600]];
  const TOURNEY = { startStack: 1500, handsPerLevel: 8, buyIns: [500, 1000, 2000], sizes: [6, 9] };
  /** payout fractions by field size (top 2 of 6, top 3 of 9, winner-takes-all heads-up) */
  const PAY_SHARES = { 2: [1], 3: [1], 4: [0.7, 0.3], 5: [0.65, 0.35], 6: [0.65, 0.35], 7: [0.5, 0.3, 0.2], 8: [0.5, 0.3, 0.2], 9: [0.5, 0.3, 0.2] };
  /** integer prizes that always add up to the pool exactly; the remainder goes to first place */
  function payouts(n, pool) { const sh = PAY_SHARES[n] || [1]; const out = sh.map((f) => Math.floor(pool * f)); out[0] += pool - out.reduce((a, b) => a + b, 0); return out; }
  function levelBlinds(level) { if (level < BLIND_LEVELS.length) { const b = BLIND_LEVELS[level]; return { sb: b[0], bb: b[1], ante: b[2] }; } const k = level - BLIND_LEVELS.length + 1, m = Math.pow(1.5, k), b = BLIND_LEVELS[BLIND_LEVELS.length - 1]; const r = (x) => Math.max(1, Math.round((x * m) / 50) * 50); return { sb: r(b[0]), bb: r(b[1]), ante: r(b[2]) }; }

  // ---------- random bot names ----------
  const FIRST = ["Ada", "Ben", "Cleo", "Dax", "Elio", "Faye", "Gus", "Hana", "Ivo", "Juno", "Kit", "Lena", "Milo", "Nora", "Oz", "Pia", "Quin", "Rex", "Sia", "Theo", "Uma", "Vic", "Wren", "Xan", "Yara", "Zed", "Marta", "Otis", "Priya", "Ravi", "Sven", "Tamsin", "Una", "Viggo", "Wade", "Ximena", "Yusuf", "Zoe", "Bram", "Colm", "Dara", "Esme", "Finn", "Greta", "Hugo", "Iris", "Jax", "Kai", "Lior", "Mara", "Nico", "Odalys", "Pablo", "Reya", "Silas", "Tova", "Ugo", "Vera", "Wells", "Yuki"];
  // the same number of entries as before (so a seeded table draws the same random numbers); 2026-12 dropped the gamer-tag suffixes
  // ("_77", "Plays", "99"...), which made a table of opponents read like a list of accounts instead of people
  const SUFFIX = ["", "", "", "", " K.", " R.", " M.", " T.", " B.", " S.", " L.", " D.", " P.", " W."];
  function randomName(rng, taken) { for (let i = 0; i < 40; i++) { const f = FIRST[Math.floor(rng() * FIRST.length)], s = SUFFIX[Math.floor(rng() * SUFFIX.length)]; const n = (s && s[0] !== " " && s[0] !== "_" && /[A-Z]/.test(s[0]) ? f + s : f + s).trim(); if (!taken || !taken.has(n)) return n; } return FIRST[Math.floor(rng() * FIRST.length)] + Math.floor(rng() * 90 + 10); }

  class Session {
    constructor(cfg) {
      this.mode = cfg.mode || "cash"; this.rng = cfg.rng; this.level = 0; this.handNo = 0; this.handsThisLevel = 0; this.button = -1; this.over = false; this.winner = -1;
      this.fixed = { sb: cfg.sb || 5, bb: cfg.bb || 10, ante: cfg.ante || 0 }; this.handsPerLevel = cfg.handsPerLevel || TOURNEY.handsPerLevel; this.startStack = cfg.startStack || TOURNEY.startStack;
      this.buyIn = cfg.buyIn || 0; this.cashBuyIn = cfg.cashBuyIn || 0; this.pool = cfg.pool || 0; this.persona = cfg.persona || {};
      this.seats = cfg.seats.map((s, i) => Object.assign({ idx: i, out: false, place: null, rebuys: 0, kind: "bot", level: "medium", persona: "tag", name: "Seat " + (i + 1) }, s, { id: s.id == null ? "s" + i : s.id }));
      this.entrants = this.seats.length; this.places = []; this.chipTotal = this.seats.reduce((a, s) => a + s.stack, 0); this.lastResult = null;
      this.prizes = this.mode === "tourney" ? payouts(this.entrants, this.pool || this.buyIn * this.entrants) : [];
    }
    blinds() { return this.mode === "tourney" ? levelBlinds(this.level) : this.fixed; }
    active() { return this.seats.filter((s) => !s.out && s.stack > 0); }
    /** deal a new hand. deck optional (online passes none and supplies cards later). returns {hand, map} */
    startHand(deck, forceButton) {
      const act = this.active(); if (act.length < 2) throw new Error("need two players with chips");
      // move the button to the next active seat (strictly after the previous one)
      const n = this.seats.length; let b;
      if (forceButton != null) b = forceButton; else if (this.button < 0) b = act[Math.floor(this.rng() * act.length)].idx; else { b = this.button; for (let k = 1; k <= n; k++) { const c = (this.button + k) % n; if (!this.seats[c].out && this.seats[c].stack > 0) { b = c; break; } } }
      this.button = b; this.handNo++; const map = act.map((s) => s.idx), engBtn = map.indexOf(b);
      const bl = this.blinds(); if (deck === undefined) deck = E.newShuffledDeck(this.rng);
      this.startStacks = this.seats.map((s) => s.stack);
      const hand = ENG.newHand({ players: act.map((s) => ({ id: s.id, stack: s.stack })), button: engBtn, sb: bl.sb, bb: bl.bb, ante: bl.ante, deck: deck || null });
      this.current = { hand, map }; return { hand, map, blinds: bl };
    }
    /** apply a settled hand to the seats. Returns a summary. */
    finishHand(hand, opts) {
      opts = opts || {}; const res = hand.settle(), map = this.current.map, busted = [], before = this.active().length;
      const startOf = (si) => this.startStacks[si];
      hand.P.forEach((p, ei) => { this.seats[map[ei]].stack = p.stack; });
      this.lastResult = res;
      if (this.mode === "tourney") {
        const out = hand.P.map((p, ei) => ({ si: map[ei], start: startOf(map[ei]), stack: p.stack })).filter((x) => x.stack === 0);
        out.sort((a, b) => a.start - b.start || b.si - a.si);          // worst start stack busts first (gets the worse place); equal stacks: later seat is worse
        let place = before; for (const x of out) { const s = this.seats[x.si]; s.out = true; s.place = place--; s.prize = this.prizes[s.place - 1] || 0; busted.push(x.si); this.places.push(x.si); }
        const alive = this.active();
        if (alive.length === 1) { const w = alive[0]; w.place = 1; w.prize = this.prizes[0] || 0; this.over = true; this.winner = w.idx; }
      } else {
        for (const p of hand.P.map((p, ei) => ({ p, si: map[ei] }))) if (p.p.stack === 0) busted.push(p.si);
        // cash: a busted bot sits down again with a fresh stack (same seat, new random name and personality); a busted human is left for the controller to rebuy / leave
        for (const si of busted) { const s = this.seats[si]; if (s.kind === "bot") this.refillBot(si); }
      }
      this.handsThisLevel++; let levelUp = false;
      if (this.mode === "tourney" && !this.over && this.handsThisLevel >= this.handsPerLevel) { this.level++; this.handsThisLevel = 0; levelUp = true; }
      return { result: res, busted, levelUp, over: this.over, winner: this.winner, level: this.level, blinds: this.blinds() };
    }
    refillBot(si, taken) {
      const s = this.seats[si], names = new Set(this.seats.map((x) => x.name)); const stack = this.cashBuyIn || s.start || 1000;
      s.name = randomName(this.rng, names); s.stack = Math.max(Math.round(this.fixed.bb * 40), Math.round(stack * (0.6 + this.rng() * 0.9) / this.fixed.bb) * this.fixed.bb); s.rebuys++; s.fresh = true;
      if (this.persona.pool) s.persona = this.persona.pool[Math.floor(this.rng() * this.persona.pool.length)];
      this.chipTotal += s.stack; return s;
    }
    rebuy(si, amount) { const s = this.seats[si]; s.stack += amount; s.rebuys++; s.out = false; this.chipTotal += amount; }
    chipsInPlay() { return this.seats.reduce((a, s) => a + s.stack, 0); }
  }
  const create = (cfg) => new Session(cfg);
  return { Session, create, payouts, levelBlinds, BLIND_LEVELS, TOURNEY, PAY_SHARES, randomName, FIRST };
});
