/**
 * Dungeon Forge — runtime/sim/community.js
 * Five hand-authored "by players" dungeons for the play-menu carousel. Pure sim
 * ops (no three.js/DOM) so the node selftest validates every one: schema-valid,
 * key/lock solvable, and the escape sim boots + ticks clean.
 *
 * Each showcases the new systems: floor textures, fire-jet / javelin / secret-pit
 * traps, explosive barrel clusters, water/lava swimming, NPCs and a finale room.
 */
import * as D from "./dungeon.js";

// tiny op helpers shared by every author below
function helpers(d) {
  return {
    F: (f, x, z, w, h, tex) => D.stampRoom(d, f, x, z, w, h, 1, tex),
    O: (f, kind, x, z, props) => D.applyOp(d, { t: "obj+", f, o: Object.assign({ kind, x, z }, props) }),
    L: (f, x, z, ct) => D.applyOp(d, { t: "cell+", f, x, z, ct }),
  };
}

// ── procedural multi-floor generator ───────────────────────────────────────
// Diablo-grade dungeon: one big connected hall per floor, linked by stairs, with
// dense levelled enemy packs (a few elites + a boss on the deepest floor), trap
// clusters, a hazard pool, chests, decor and lights. Deterministic per seed, so
// the node selftest validates + boots every one. Solvable by construction (each
// floor is a single connected room; stairs land inside the next floor's hall).
const POOLS = {
  fantasy: {
    common: ["spider", "skeleton", "zombie", "slime", "bat", "frog", "imp", "wisp", "skull"],
    tough:  ["orc", "cultist", "gargoyle", "ninja", "brute", "myconid", "cactoro", "cthulhu"],
    elite:  ["cyclops", "ogre", "yeti", "giant"],
    boss:   ["dragon", "demon"],
    decor:  ["barrel", "crate", "pot", "urn", "bones", "debris", "bookshelf", "coffin", "pillar", "candles"],
    explosive: "barrel", light: "torch",
  },
  scifi: {
    common: ["drone", "robot", "blob", "xenosmall", "floater"],
    tough:  ["android", "cyborg", "turret", "warbot", "striker"],
    elite:  ["mech", "xeno", "sentinel", "warframe", "xenobig"],
    boss:   ["alien"],
    decor:  ["crate", "canister", "terminal", "barrier", "cables", "lamp"],
    explosive: "canister", light: "lamp",
  },
};
const TRAP_KINDS = ["spikes", "vent", "firejet", "javelin", "pit"];

function gen(cfg) {
  const d = D.newDungeon({ name: cfg.name, theme: cfg.theme, difficulty: cfg.difficulty, author: cfg.author, seed: cfg.seed });
  const { F, O, L } = helpers(d);
  const rnd = D.mulberry(cfg.seed >>> 0);
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const P = POOLS[cfg.theme] || POOLS.fantasy;
  const fant = cfg.theme === "fantasy";
  const floors = Math.max(3, Math.min(6, cfg.floors));
  const tex = cfg.tex || (fant ? "cobble" : "stone");
  const hazardCT = cfg.hazard === "water" ? 3 : cfg.hazard === "lava" ? 2 : 0;
  for (let f = 1; f < floors; f++) D.applyOp(d, { t: "floor+" });

  const HX = 17, HZ = 17, HW = Math.min(28, cfg.hallW || 24), HH = Math.min(22, cfg.hallH || 18);
  const sX = HX + HW - 3, sZ = HZ + HH - 3;   // stairs / exit cell; landing = (sX, sZ+1)
  const used = new Set();
  const uk = (f, x, z) => f + ":" + x + "," + z;
  const place = (f, kind, x, z, props) => {
    if (used.has(uk(f, x, z))) return false;
    const r = O(f, kind, x, z, props);
    if (r && r.ok) { used.add(uk(f, x, z)); return true; }
    return false;
  };
  const rndCell = (f) => {
    for (let t = 0; t < 40; t++) { const x = ri(HX + 1, HX + HW - 2), z = ri(HZ + 1, HZ + HH - 2); if (!used.has(uk(f, x, z))) return [x, z]; }
    return null;
  };

  for (let f = 0; f < floors; f++) {
    F(f, HX, HZ, HW, HH, tex);
    if (f > 0) used.add(uk(f, sX, sZ + 1));        // keep the stair-landing cell clear
    // corner lights
    for (const [cx, cz, col] of [[HX, HZ, "#ffcf7a"], [HX + HW - 1, HZ, "#7ac6ff"], [HX, HZ + HH - 1, "#7ac6ff"], [HX + HW - 1, HZ + HH - 1, "#ffcf7a"]])
      place(f, fant ? "torch" : "light", cx, cz, fant ? undefined : { color: col });
    // hazard pool — constrained to the LEFT/near portion so it never overlaps the
    // stairs/exit cell (sX,sZ) or its landing (a seed-placed pool there = no exit).
    if (hazardCT) { const px = ri(HX + 4, sX - 5), pz = ri(HZ + 4, sZ - 4); for (let x = px; x < px + 3; x++) for (let z = pz; z < pz + 2; z++) { L(f, x, z, hazardCT); used.add(uk(f, x, z)); } }
    // spawn + a merchant on floor 0
    if (f === 0) {
      place(0, "spawn", HX + 1, HZ + 1, { rot: 1 });
      place(0, "npc", HX + 3, HZ + 1, { ntype: pick(["merchant", "blacksmith", "sage"]), stock: fant ? undefined : ["potion", "mana", "charm"] });
    }
    // vertical connector: stairs up (or the exit on the deepest floor)
    if (f < floors - 1) place(f, "stairs", sX, sZ, { rot: 0 });
    else place(f, "exit", sX, sZ);
    // enemy packs — levelled by depth; ~10% elites at +2..4 (orange/red rings)
    const baseLvl = D.defaultEnemyLevel(cfg.difficulty, f);
    const packN = 4 + cfg.difficulty + f * 2;
    for (let i = 0; i < packN; i++) {
      const c = rndCell(f); if (!c) break;
      const roll = rnd();
      const et = roll < 0.6 ? pick(P.common) : roll < 0.9 ? pick(P.tough) : pick(P.elite);
      const lvl = Math.max(1, baseLvl + (roll >= 0.9 ? ri(2, 4) : ri(-1, 1)));
      const keyCarrier = f === 0 && i === 0;     // first foe on floor 0 holds a bonus key
      place(f, "enemy", c[0], c[1], { etype: et, level: lvl });
      if (keyCarrier) place(f, "key", c[0], c[1]);
    }
    // boss on the deepest floor (high level → red con ring)
    if (f === floors - 1) { const c = rndCell(f) || [HX + HW - 4, HZ + 2]; place(f, "enemy", c[0], c[1], { etype: pick(P.boss), level: baseLvl + ri(5, 8), rot: 2 }); }
    // trap cluster
    for (let i = 0, n = 2 + f; i < n; i++) { const c = rndCell(f); if (!c) break; place(f, "trap", c[0], c[1], { ttype: pick(TRAP_KINDS), rot: ri(0, 3) }); }
    // chests (extra on the finale floor)
    for (let i = 0, n = 2 + (f === floors - 1 ? 2 : 1); i < n; i++) { const c = rndCell(f); if (!c) break; place(f, "chest", c[0], c[1], { rot: ri(0, 3) }); }
    // decor scatter — ~35% explosive barrels/canisters
    for (let i = 0, n = 6 + f * 2; i < n; i++) { const c = rndCell(f); if (!c) break; place(f, "decor", c[0], c[1], { dtype: rnd() < 0.35 ? P.explosive : pick(P.decor) }); }
  }
  return d;
}
// wraps gen() as a COMMUNITY entry
function proc(cfg) {
  return { key: cfg.key, name: cfg.name, author: cfg.author, theme: cfg.theme, difficulty: cfg.difficulty, blurb: cfg.blurb, build() { return gen(cfg); } };
}

export const COMMUNITY = [
  {
    key: "drowned-cellars", name: "Cellars of the Drowned King", author: "Mirella", theme: "fantasy",
    difficulty: 1, blurb: "Flooded wine cellars. Mind the tripwire by the vault.",
    build() {
      const d = D.newDungeon({ name: this.name, theme: "fantasy", difficulty: 1, author: this.author, seed: 901001 });
      const { F, O, L } = helpers(d);
      F(0, 20, 20, 7, 5, "cobble");                 // entry cellar
      O(0, "spawn", 21, 22, { rot: 1 });
      O(0, "torch", 20, 20); O(0, "torch", 26, 24);
      O(0, "npc", 25, 21, { ntype: "merchant", stock: D.SHOP_IDS.slice() });
      O(0, "decor", 20, 24, { dtype: "barrel" }); O(0, "decor", 21, 24, { dtype: "barrel" }); // 💥 by the door
      F(0, 27, 21, 4, 2, "wood");                   // plank walkway east
      O(0, "door", 28, 21, { rot: 1 });
      O(0, "trap", 29, 22, { ttype: "spikes" });
      F(0, 31, 18, 7, 8, "cobble");                 // flooded hall
      for (let x = 32; x <= 35; x++) for (let z = 20; z <= 23; z++) L(0, x, z, 3);  // WATER pool — swim it
      O(0, "torch", 31, 18); O(0, "torch", 37, 25);
      O(0, "enemy", 33, 19, { etype: "skeleton" });
      O(0, "enemy", 36, 22, { etype: "slime" });
      O(0, "key", 36, 22);                          // the slime swallowed the vault key
      O(0, "chest", 31, 25, { rot: 1 });
      F(0, 33, 26, 2, 3, "wood");                   // vault corridor south
      O(0, "door", 33, 27, { rot: 0, locked: true });
      O(0, "trap", 34, 28, { ttype: "javelin", rot: 2 }); // tripwire fires back up the corridor
      F(0, 30, 29, 8, 5, "marble");                 // the king's vault
      O(0, "torch", 30, 29); O(0, "torch", 37, 33);
      O(0, "enemy", 34, 31, { etype: "ghost" });
      O(0, "enemy", 31, 32, { etype: "spider" });
      O(0, "chest", 30, 33, { rot: 1 }); O(0, "chest", 37, 29, { rot: 3 });
      O(0, "decor", 36, 33, { dtype: "barrel" });
      O(0, "exit", 36, 31);
      O(0, "light", 33, 31, { color: "#8f6bff" });
      return d;
    },
  },
  {
    key: "ember-foundry", name: "The Ember Foundry", author: "TorchBearer99", theme: "fantasy",
    difficulty: 2, blurb: "Lava channels and fire jets. The blacksmith works late.",
    build() {
      const d = D.newDungeon({ name: this.name, theme: "fantasy", difficulty: 2, author: this.author, seed: 901002 });
      const { F, O, L } = helpers(d);
      F(0, 18, 20, 6, 6, "brick");                  // furnace hall
      O(0, "spawn", 19, 22, { rot: 1 });
      O(0, "torch", 18, 20); O(0, "torch", 23, 25);
      O(0, "npc", 22, 21, { ntype: "blacksmith" });
      O(0, "decor", 18, 25, { dtype: "barrel" });
      F(0, 24, 22, 5, 2, "brick");                  // fire-jet corridor east
      O(0, "trap", 25, 22, { ttype: "firejet", rot: 0 });  // flame washes the corridor
      O(0, "trap", 27, 23, { ttype: "firejet", rot: 2 });
      F(0, 29, 18, 8, 9, "cave");                   // the foundry floor
      for (let z = 19; z <= 25; z++) { L(0, 32, z, 2); L(0, 33, z, 2); }  // LAVA channel down the middle
      O(0, "torch", 29, 18); O(0, "torch", 36, 26);
      O(0, "enemy", 30, 21, { etype: "imp" });
      O(0, "enemy", 30, 24, { etype: "imp" });
      O(0, "enemy", 35, 20, { etype: "orc" });
      O(0, "key", 35, 20);
      O(0, "decor", 35, 24, { dtype: "barrel" }); O(0, "decor", 36, 24, { dtype: "barrel" }); O(0, "decor", 36, 23, { dtype: "barrel" }); // cluster by the orc
      O(0, "chest", 29, 26, { rot: 1 });
      F(0, 37, 21, 3, 2, "brick");                  // vault door east
      O(0, "door", 38, 21, { rot: 1, locked: true });
      F(0, 40, 18, 7, 7, "marble");                 // master smith's vault — boss
      O(0, "torch", 40, 18); O(0, "torch", 46, 24);
      O(0, "enemy", 43, 20, { etype: "cyclops", rot: 3 });
      O(0, "enemy", 41, 23, { etype: "imp" });
      O(0, "chest", 46, 18, { rot: 3 }); O(0, "chest", 40, 24, { rot: 1 });
      O(0, "trap", 44, 23, { ttype: "spikes" });
      O(0, "exit", 45, 21);
      O(0, "light", 43, 22, { color: "#ff9a3c" });
      return d;
    },
  },
  {
    key: "serpents-bathhouse", name: "The Serpent's Bathhouse", author: "Naga", theme: "fantasy",
    difficulty: 2, blurb: "Marble halls, deep pools — and the floor lies.",
    build() {
      const d = D.newDungeon({ name: this.name, theme: "fantasy", difficulty: 2, author: this.author, seed: 901003 });
      const { F, O, L } = helpers(d);
      F(0, 20, 18, 8, 6, "marble");                 // atrium
      O(0, "spawn", 21, 20, { rot: 1 });
      O(0, "torch", 20, 18); O(0, "torch", 27, 23);
      O(0, "npc", 26, 19, { ntype: "sage" });
      F(0, 23, 24, 2, 3, "marble");                 // south corridor — the floor LIES
      O(0, "trap", 23, 25, { ttype: "pit" });       // secret pit on the left tile
      F(0, 19, 27, 10, 7, "marble");                // great bath
      for (let x = 21; x <= 26; x++) for (let z = 29; z <= 32; z++) L(0, x, z, 3);  // the pool
      O(0, "torch", 19, 27); O(0, "torch", 28, 33);
      O(0, "enemy", 23, 30, { etype: "frog" });
      O(0, "enemy", 25, 31, { etype: "slime" });
      O(0, "enemy", 20, 32, { etype: "myconid" });
      O(0, "key", 25, 31);
      O(0, "chest", 19, 33, { rot: 1 });
      O(0, "decor", 28, 27, { dtype: "urn" }); O(0, "decor", 19, 28, { dtype: "pot" });
      F(0, 29, 29, 4, 2, "marble");                 // east passage
      O(0, "door", 30, 29, { rot: 1, locked: true });
      O(0, "trap", 32, 30, { ttype: "javelin", rot: 3 });
      F(0, 33, 26, 7, 8, "flagstone");              // serpent shrine — boss
      O(0, "torch", 33, 26); O(0, "torch", 39, 33);
      O(0, "trap", 35, 28, { ttype: "pit" });       // treasure guarded by a hidden hole
      O(0, "chest", 36, 28, { rot: 2 });
      O(0, "enemy", 36, 30, { etype: "cthulhu", rot: 3 });
      O(0, "enemy", 34, 32, { etype: "frog" });
      O(0, "enemy", 38, 32, { etype: "frog" });
      O(0, "exit", 39, 27);
      O(0, "light", 36, 31, { color: "#59ff9c" });
      return d;
    },
  },
  {
    key: "blackout-sector7", name: "Blackout: Sector 7", author: "VOLTA", theme: "scifi",
    difficulty: 3, blurb: "Power's out. The canisters aren't. Two decks of trouble.",
    build() {
      const d = D.newDungeon({ name: this.name, theme: "scifi", difficulty: 3, author: this.author, seed: 901004 });
      const { F, O, L } = helpers(d);
      // deck 1
      F(0, 20, 20, 6, 5);                           // airlock
      O(0, "spawn", 21, 22, { rot: 1 });
      O(0, "light", 22, 20, { color: "#37e0ff" });
      O(0, "npc", 24, 21, { ntype: "merchant", stock: ["potion", "mana", "charm"] });
      F(0, 26, 21, 4, 2);                           // service corridor
      O(0, "trap", 27, 21, { ttype: "firejet", rot: 0 });  // ruptured gas line
      F(0, 30, 18, 8, 8);                           // reactor bay
      O(0, "light", 33, 19, { color: "#ff3d81" });
      O(0, "enemy", 32, 20, { etype: "drone" });
      O(0, "enemy", 35, 23, { etype: "robot" });
      O(0, "enemy", 31, 24, { etype: "turret" });
      O(0, "key", 35, 23);
      O(0, "decor", 36, 19, { dtype: "canister" }); O(0, "decor", 37, 19, { dtype: "canister" }); O(0, "decor", 37, 20, { dtype: "canister" }); // volatile stack
      O(0, "chest", 30, 25, { rot: 1 });
      O(0, "trap", 33, 24, { ttype: "vent" });
      F(0, 33, 26, 2, 3);                           // stair shaft south
      O(0, "door", 33, 27, { rot: 0, locked: true });
      O(0, "stairs", 33, 28, { rot: 0 });           // up to deck 2 (landing 33,29)
      // deck 2
      D.applyOp(d, { t: "floor+" });
      F(1, 31, 27, 6, 5);                           // landing bay
      O(1, "light", 33, 28, { color: "#59ff9c" });
      O(1, "enemy", 32, 30, { etype: "android" });
      O(1, "decor", 36, 28, { dtype: "canister" });
      F(1, 33, 21, 2, 6);                           // dark spine north — tripwire alley
      O(1, "trap", 33, 24, { ttype: "javelin", rot: 0 });
      O(1, "trap", 34, 22, { ttype: "pit" });       // hull breach under a loose plate
      F(1, 29, 14, 9, 7);                           // command bridge — boss
      O(1, "light", 33, 15, { color: "#ff3d81" }); O(1, "light", 30, 19, { color: "#37e0ff" });
      O(1, "enemy", 33, 16, { etype: "warframe", rot: 0 });
      O(1, "enemy", 30, 18, { etype: "xenosmall" });
      O(1, "enemy", 36, 18, { etype: "xenosmall" });
      O(1, "chest", 29, 14, { rot: 1 }); O(1, "chest", 37, 14, { rot: 3 });
      O(1, "decor", 29, 20, { dtype: "canister" }); O(1, "decor", 30, 20, { dtype: "canister" });
      O(1, "exit", 33, 14);
      return d;
    },
  },
  {
    key: "gauntlet-99", name: "Gauntlet of the 99 Steps", author: "GrimJim", theme: "fantasy",
    difficulty: 3, blurb: "One long road. Everything on it wants you dead.",
    build() {
      const d = D.newDungeon({ name: this.name, theme: "fantasy", difficulty: 3, author: this.author, seed: 901005 });
      const { F, O, L } = helpers(d);
      F(0, 14, 20, 5, 4, "flagstone");              // gate
      O(0, "spawn", 15, 21, { rot: 1 });
      O(0, "torch", 14, 20); O(0, "torch", 18, 23);
      O(0, "npc", 17, 22, { ntype: "sage" });
      F(0, 19, 21, 8, 2, "cobble");                 // leg 1 — fire jets stagger the lane
      O(0, "trap", 20, 21, { ttype: "firejet", rot: 0 });
      O(0, "trap", 23, 22, { ttype: "firejet", rot: 2 });
      O(0, "trap", 25, 21, { ttype: "spikes" });
      F(0, 27, 18, 6, 6, "cave");                   // arena 1
      O(0, "torch", 27, 18); O(0, "torch", 32, 23);
      O(0, "enemy", 29, 20, { etype: "brute" });
      O(0, "enemy", 31, 22, { etype: "bat" });
      O(0, "key", 29, 20);
      O(0, "decor", 32, 18, { dtype: "barrel" }); O(0, "decor", 31, 18, { dtype: "barrel" });
      F(0, 30, 24, 2, 5, "cobble");                 // leg 2 south — javelins + a lying floor
      O(0, "door", 30, 25, { rot: 0, locked: true });
      O(0, "trap", 31, 26, { ttype: "javelin", rot: 0 });
      O(0, "trap", 30, 27, { ttype: "pit" });
      F(0, 27, 29, 8, 6, "flagstone");              // arena 2 — the long hall
      for (let x = 28; x <= 30; x++) { L(0, x, 31, 2); L(0, x, 32, 2); } // lava moat mid-hall
      // interior WOOD partition splits the hall — squeeze through its door under fire
      for (const z of [29, 30, 31, 33, 34]) D.applyOp(d, { t: "wall+", f: 0, x: 31, z, s: 1, wtype: "wood" });
      D.applyOp(d, { t: "wall+", f: 0, x: 31, z: 32, s: 1, wtype: "wood", door: true });
      O(0, "torch", 27, 29); O(0, "torch", 34, 34);
      O(0, "enemy", 29, 30, { etype: "ogre" });
      O(0, "enemy", 33, 32, { etype: "gargoyle" });
      O(0, "enemy", 28, 34, { etype: "ninja" });
      O(0, "chest", 27, 34, { rot: 1 });
      O(0, "npc", 34, 29, { ntype: "blacksmith" });
      F(0, 35, 31, 5, 2, "marble");                 // final approach
      O(0, "trap", 36, 31, { ttype: "firejet", rot: 0 });
      O(0, "trap", 38, 32, { ttype: "javelin", rot: 3 });
      F(0, 40, 28, 8, 8, "marble");                 // the summit — dragon
      O(0, "torch", 40, 28); O(0, "torch", 47, 35); O(0, "torch", 40, 35); O(0, "torch", 47, 28);
      O(0, "enemy", 43, 31, { etype: "dragon", rot: 3 });
      O(0, "enemy", 41, 34, { etype: "skull" });
      O(0, "enemy", 46, 34, { etype: "skull" });
      O(0, "chest", 40, 34, { rot: 1 }); O(0, "chest", 47, 30, { rot: 3 });
      O(0, "decor", 46, 29, { dtype: "barrel" }); O(0, "decor", 46, 28, { dtype: "barrel" });
      O(0, "exit", 45, 31);
      O(0, "light", 43, 33, { color: "#ff5566" });
      return d;
    },
  },
  // ── 12 procedurally-built multi-floor delves (3–6 floors, Diablo-grade) ──────
  proc({ key: "crypt-hollow-king", name: "Crypt of the Hollow King", author: "Sepulcher", theme: "fantasy", difficulty: 2, floors: 4, tex: "flagstone", hazard: "none", hallW: 24, hallH: 18, blurb: "Four floors of restless dead beneath a fallen throne." }),
  proc({ key: "sunken-catacombs", name: "The Sunken Catacombs", author: "Tidewarden", theme: "fantasy", difficulty: 2, floors: 5, tex: "cobble", hazard: "water", hallW: 26, hallH: 18, blurb: "Flooded ossuaries. Swim the deep vaults, five levels down." }),
  proc({ key: "molten-deeps", name: "The Molten Deeps", author: "Cinderhand", theme: "fantasy", difficulty: 3, floors: 5, tex: "cave", hazard: "lava", hallW: 26, hallH: 20, blurb: "Lava caverns and fire jets. The deeper you go, the hotter it gets." }),
  proc({ key: "frostbite-hollow", name: "Frostbite Hollow", author: "Rimewitch", theme: "fantasy", difficulty: 2, floors: 4, tex: "marble", hazard: "water", hallW: 24, hallH: 18, blurb: "Icy marble halls and frozen pools. Wrap up warm." }),
  proc({ key: "thornwood-warren", name: "The Thornwood Warren", author: "Mossback", theme: "fantasy", difficulty: 1, floors: 3, tex: "moss", hazard: "none", hallW: 22, hallH: 16, blurb: "A starter delve — beasts and bandits in an overgrown warren." }),
  proc({ key: "bone-spire", name: "The Bone Spire", author: "GrimJim", theme: "fantasy", difficulty: 3, floors: 6, tex: "brick", hazard: "lava", hallW: 26, hallH: 20, blurb: "Six floors of escalating dread. Elites everywhere. Bring friends." }),
  proc({ key: "drownmarsh-tombs", name: "Drownmarsh Tombs", author: "Bogwalker", theme: "fantasy", difficulty: 2, floors: 4, tex: "dirt", hazard: "water", hallW: 24, hallH: 18, blurb: "Sinking mud-tombs. Toads, myconids, and worse in the murk." }),
  proc({ key: "sanctum-embers", name: "Sanctum of Embers", author: "TorchBearer99", theme: "fantasy", difficulty: 3, floors: 5, tex: "brick", hazard: "lava", hallW: 26, hallH: 20, blurb: "A cultist sanctum ringed in fire. The demon lord waits below." }),
  proc({ key: "derelict-omega", name: "Derelict: Station Omega", author: "VOLTA", theme: "scifi", difficulty: 2, floors: 4, tex: "stone", hazard: "none", hallW: 24, hallH: 18, blurb: "Power's flickering across four decks. The drones still patrol." }),
  proc({ key: "reactor-meltdown", name: "Reactor Meltdown", author: "Fallout", theme: "scifi", difficulty: 3, floors: 5, tex: "stone", hazard: "lava", hallW: 26, hallH: 20, blurb: "Coolant's gone. Plasma pools and war mechs, five decks deep." }),
  proc({ key: "cryo-vault-13", name: "Cryo-Vault 13", author: "Kelvin", theme: "scifi", difficulty: 2, floors: 4, tex: "marble", hazard: "water", hallW: 24, hallH: 18, blurb: "A frozen research vault. Something thawed on the lower decks." }),
  proc({ key: "hive-descent", name: "Hive Descent", author: "Ripley", theme: "scifi", difficulty: 3, floors: 6, tex: "cave", hazard: "lava", hallW: 26, hallH: 20, blurb: "Six levels into the xeno hive. The queen is at the bottom." }),
];

// ── sample dungeons (featured) ────────────────────────────────────────────────
export function sampleDungeon(theme) {
  const d = D.newDungeon({ name: theme === "scifi" ? "Meltdown Facility" : "The Forge Trials", theme, difficulty: 2, author: "ForgeFlow", seed: theme === "scifi" ? 777001 : 777000 });
  const F = (f, x, z, w, h) => D.stampRoom(d, f, x, z, w, h);
  const O = (f, kind, x, z, props) => D.applyOp(d, { t: "obj+", f, o: Object.assign({ kind, x, z }, props) });
  const E1 = theme === "scifi" ? { grunt: "robot", fast: "drone", heavy: "mech", rng: "turret", boss: "alien" } : { grunt: "skeleton", fast: "spider", heavy: "orc", rng: "zombie", boss: "demon" };

  const L = (f, x, z, ct) => D.applyOp(d, { t: "cell+", f, x, z, ct }); // terrain paint

  // floor 0: entry hall → corridor with door → guard room (key on enemy) → locked door → stairs room
  F(0, 20, 20, 6, 5);                    // entry 20..25 × 20..24
  O(0, "spawn", 22, 21, { rot: 0 });
  O(0, "torch", 20, 20); O(0, "torch", 25, 20); O(0, "torch", 20, 24); O(0, "torch", 25, 24);
  O(0, "npc", 24, 23, { rot: 3, stock: D.SHOP_IDS.slice() }); // starter merchant by the entrance
  O(0, "decor", 21, 24, { dtype: theme === "scifi" ? "crate" : "barrel" });
  F(0, 22, 25, 2, 3);                    // corridor north 25..27
  O(0, "door", 22, 26, { rot: 0 });      // unlocked door mid-corridor (breaks LOS)
  O(0, "trap", 23, 26, { ttype: "spikes" });
  F(0, 19, 28, 8, 6);                    // guard room 19..26 × 28..33
  L(0, 19, 29, 3); L(0, 19, 30, 3); L(0, 20, 29, 3); L(0, 20, 30, 3); // WATER pool (wading slows)
  O(0, "torch", 19, 28); O(0, "torch", 26, 28); O(0, "torch", 19, 33); O(0, "torch", 26, 33);
  O(0, "enemy", 21, 30, { etype: E1.grunt });
  O(0, "enemy", 24, 31, { etype: E1.fast });
  O(0, "key", 24, 31);                   // fast enemy carries key #1
  O(0, "chest", 19, 31, { rot: 1 });
  O(0, "decor", 26, 29, { dtype: theme === "scifi" ? "terminal" : "bookshelf", rot: 3 });
  F(0, 27, 30, 4, 2);                    // corridor east 27..30 × 30..31
  O(0, "door", 28, 30, { rot: 1, locked: true }); // LOCKED — needs key #1
  O(0, "trap", 30, 31, { ttype: "vent" });
  F(0, 31, 28, 6, 6);                    // stairs room 31..36 × 28..33
  L(0, 35, 29, 2); L(0, 35, 30, 2); L(0, 35, 31, 2); // LAVA strip — burn or go around
  L(0, 36, 30, 4); L(0, 36, 31, 4);       // RAISED ledge beside it (auto steps)
  O(0, "torch", 31, 28); O(0, "torch", 36, 33);
  O(0, "enemy", 34, 30, { etype: E1.rng });
  O(0, "chest", 36, 28, { rot: 2 });
  O(0, "key", 36, 28);                   // key #2 in chest (for floor 2's locked door)
  O(0, "stairs", 33, 32, { rot: 0 });    // landing at 33,33 on floor 1
  O(0, "light", 33, 29, { color: theme === "scifi" ? "#ff3d81" : "#8f6bff" });

  // floor 1: landing hall → boss lair behind locked door → exit
  D.applyOp(d, { t: "floor+" });
  F(1, 31, 28, 6, 8);                    // hall 31..36 × 28..35 (landing 33,33 inside)
  L(1, 35, 29, 4); L(1, 36, 29, 4); L(1, 35, 30, 4); L(1, 36, 30, 4); // raised treasure ledge
  O(1, "chest", 36, 29, { rot: 3 });     // bonus chest up the little steps
  O(1, "torch", 31, 28); O(1, "torch", 36, 28); O(1, "torch", 31, 35); O(1, "torch", 36, 35);
  O(1, "enemy", 32, 34, { etype: E1.grunt });
  O(1, "decor", 36, 34, { dtype: theme === "scifi" ? "barrier" : "pillar" });
  F(1, 33, 24, 2, 4);                    // corridor south 24..27
  O(1, "door", 33, 25, { rot: 0, locked: true }); // LOCKED — needs key #2
  F(1, 30, 17, 8, 7);                    // boss lair 30..37 × 17..23
  O(1, "torch", 30, 17); O(1, "torch", 37, 17); O(1, "torch", 30, 23); O(1, "torch", 37, 23);
  O(1, "enemy", 33, 19, { etype: E1.boss, rot: 0 });
  O(1, "enemy", 31, 21, { etype: E1.fast });
  O(1, "enemy", 36, 21, { etype: E1.fast });
  O(1, "chest", 30, 19, { rot: 1 });
  O(1, "chest", 37, 19, { rot: 3 });
  O(1, "trap", 34, 22, { ttype: "spikes" });
  O(1, "exit", 33, 17);
  O(1, "light", 33, 21, { color: theme === "scifi" ? "#59ff9c" : "#ff5566" });

  const v = D.validate(d);
  if (!v.ok) (typeof console !== "undefined") && console.warn("[DF] sample dungeon invalid!", v.problems);
  return d;
}

