/** Poker - cosmetics catalogue: card backs, table felts and card-face decks, plus the milestone unlock rules.
 *  Pure (no DOM): the drawing lives in 3d/pk_skins.js.  PLAY CHIPS ONLY: everything here is earned by playing or free from the start;
 *  there is nothing to buy.  A choice is stored in the save under `cos` ({back, felt, deck, seen}) - see pk_save.js.
 *  An item is {id, name, need}: need = null (free) or {k: stat key, n: threshold, text}; stat keys are fields of save.stats
 *  (cats[...] allowed as "cats.8").  window.FFG.sim.PKCosmetics | CommonJS. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof window !== "undefined") { window.FFG = window.FFG || {}; window.FFG.sim = window.FFG.sim || {}; window.FFG.sim.PKCosmetics = api; }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const N = (k, n, text) => ({ k, n, text });
  const BACKS = [
    { id: "classic", name: "Claret Lattice", need: null },
    { id: "royal", name: "Royal Navy", need: null },
    { id: "fern", name: "Emerald Fern", need: null },
    { id: "carbon", name: "Carbon Weave", need: N("hands", 25, "Play 25 hands") },
    { id: "sunburst", name: "Sunburst", need: N("wins", 10, "Win 10 hands") },
    { id: "ocean", name: "Deep Ocean", need: N("hands", 100, "Play 100 hands") },
    { id: "circuit", name: "Circuit", need: N("showdownWins", 10, "Win 10 showdowns") },
    { id: "ace", name: "Ace of Spades", need: N("bestStreak", 3, "Win 3 hands in a row") },
    { id: "starfield", name: "Starfield", need: N("hotseatHands", 10, "Play 10 pass-and-play hands") },
    { id: "gold", name: "Gold Foil", need: N("tourneyWins", 1, "Win a tournament") },
    { id: "crown", name: "Crown", need: N("biggestPot", 1000, "Win a pot of 1,000 or more") },
  ];
  /** felts: [centre-light, base, dark] as three colours, same order the table painter uses (base, dark, light) */
  const FELTS = [
    { id: "emerald", name: "Emerald", need: null, c: ["#0e5a3a", "#0a4a2f", "#177250"] },
    { id: "midnight", name: "Midnight", need: null, c: ["#133a68", "#0d2c52", "#1d5290"] },
    { id: "burgundy", name: "Burgundy", need: null, c: ["#6a1629", "#521120", "#8b2339"] },
    { id: "slate", name: "Slate", need: N("hands", 50, "Play 50 hands"), c: ["#3b4656", "#2c3541", "#56657a"] },
    { id: "violet", name: "Violet", need: N("tourneys", 1, "Play a tournament"), c: ["#4a2a78", "#371d5c", "#6a3fa6"] },
    { id: "amber", name: "Amber", need: N("wins", 25, "Win 25 hands"), c: ["#8a5a12", "#6b4309", "#b07a22"] },
  ];
  const DECKS = [
    { id: "classic", name: "Classic", need: null },
    { id: "four", name: "Four-colour", need: null },
    { id: "noir", name: "Noir", need: N("hands", 40, "Play 40 hands") },
    { id: "parchment", name: "Parchment", need: N("showdownWins", 5, "Win 5 showdowns") },
  ];
  const KINDS = { back: BACKS, felt: FELTS, deck: DECKS };
  const statOf = (stats, k) => { if (!stats) return 0; if (k.startsWith("cats.")) return (stats.cats || [])[+k.slice(5)] || 0; return +stats[k] || 0; };
  const isUnlocked = (item, stats) => !item.need || statOf(stats, item.need.k) >= item.need.n;
  const find = (kind, id) => KINDS[kind].find((x) => x.id === id) || null;
  /** the id to use: the saved one if it exists and is unlocked, else the first free one */
  function resolve(kind, id, stats) { const it = find(kind, id); return it && isUnlocked(it, stats) ? it.id : KINDS[kind][0].id; }
  function allUnlocked(stats) { const o = []; for (const kind of Object.keys(KINDS)) for (const it of KINDS[kind]) if (it.need && isUnlocked(it, stats)) o.push(kind + ":" + it.id); return o; }
  /** unlocks reached that the player has not been told about yet; marks them as seen in cos.seen (mutates cos) */
  function takeNew(cos, stats) { const seen = new Set(String(cos.seen || "").split(",").filter(Boolean)), fresh = []; for (const key of allUnlocked(stats)) if (!seen.has(key)) { seen.add(key); fresh.push(key); } cos.seen = Array.from(seen).join(","); return fresh; }
  /** an old save is treated as having already been told about everything it has earned, so nobody is flooded on update */
  function markAllSeen(cos, stats) { cos.seen = allUnlocked(stats).join(","); }
  const nameOf = (key) => { const [kind, id] = key.split(":"); const it = find(kind, id); return it ? { back: "card back", felt: "table felt", deck: "card deck" }[kind] + " " + it.name : key; };
  return { BACKS, FELTS, DECKS, KINDS, isUnlocked, find, resolve, allUnlocked, takeNew, markAllSeen, nameOf, statOf };
});
