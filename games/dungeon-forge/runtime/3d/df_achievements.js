/**
 * Dungeon Forge — runtime/3d/df_achievements.js
 * The 25 achievement definitions + the tracker that turns game events into
 * unlocks. games/dungeon-forge/achievements.json is the SAME list (the portal
 * seeder reads that file); runtime/sim/achievements.selftest.cjs fails if the
 * two differ, a tier is invalid, or a slug is never unlocked by this tracker.
 * Tier -> XP (shared module): bronze 5 / silver 15 / gold 30 / diamond 60.
 *
 * Counters (kills, classes escaped, built-in delves escaped) live in the shared
 * module's own localStorage key "ffg_ach_dungeon-forge" — no existing df_* save
 * key is touched.
 */
export const ACH_DEFS = [
  { slug: "first_escape", name: "First Light", description: "Escape any dungeon through its exit portal.", tier: "bronze" },
  { slug: "first_blood", name: "First Blood", description: "Defeat your first monster.", tier: "bronze" },
  { slug: "key_turner", name: "Key Turner", description: "Unlock a locked door with a key.", tier: "bronze" },
  { slug: "treasure_hunter", name: "Treasure Hunter", description: "Open a treasure chest.", tier: "bronze" },
  { slug: "stair_walker", name: "Going Down", description: "Take the stairs to another floor during a run.", tier: "bronze" },
  { slug: "barrel_boom", name: "Kaboom", description: "Blow up an explosive barrel.", tier: "bronze" },
  { slug: "merchant_customer", name: "Valued Customer", description: "Buy something from a merchant.", tier: "bronze" },
  { slug: "architect", name: "Architect", description: "Build a dungeon that passes the solvability check.", tier: "bronze" },
  { slug: "test_run", name: "Test Run", description: "Playtest a dungeon you built.", tier: "bronze" },
  { slug: "share_code", name: "Show and Tell", description: "Create a share code for one of your dungeons.", tier: "bronze" },
  { slug: "deathless", name: "Deathless", description: "Escape a dungeon without dying once.", tier: "silver" },
  { slug: "speedrunner", name: "Speedrunner", description: "Escape a built-in delve in under 2 minutes.", tier: "silver" },
  { slug: "level_5", name: "Seasoned", description: "Reach level 5 in a single run.", tier: "silver" },
  { slug: "slayer_100", name: "Monster Hunter", description: "Defeat 100 monsters in total.", tier: "silver" },
  { slug: "deep_delver", name: "Deep Delver", description: "Escape a dungeon with 4 or more floors.", tier: "silver" },
  { slug: "coop_escape", name: "Better Together", description: "Escape a dungeon in a co-op run with a friend.", tier: "silver" },
  { slug: "boss_slayer", name: "Boss Slayer", description: "Defeat a boss: a Young Dragon, Demon Lord or Hive Alien.", tier: "silver" },
  { slug: "hoarder", name: "Hoarder", description: "Carry 1,000 gold at once.", tier: "silver" },
  { slug: "deadly_escape", name: "Death Defier", description: "Escape a dungeon on Deadly difficulty.", tier: "gold" },
  { slug: "slayer_500", name: "Legendary Slayer", description: "Defeat 500 monsters in total.", tier: "gold" },
  { slug: "level_10", name: "Hero of the Deep", description: "Reach level 10 in a single run.", tier: "gold" },
  { slug: "all_classes", name: "Jack of All Trades", description: "Escape a dungeon as the Knight, Barbarian, Sorceress and Rogue.", tier: "gold" },
  { slug: "into_the_abyss", name: "Into the Abyss", description: "Escape a dungeon with the full six floors.", tier: "gold" },
  { slug: "forge_master", name: "Forge Master", description: "Escape every built-in delve on the Play menu.", tier: "diamond" },
  { slug: "deadly_deathless", name: "Untouchable", description: "Escape a Deadly dungeon without dying once.", tier: "diamond" },
];

const CLASSES = ["knight", "barbarian", "sorceress", "rogue"];

/** Turns escape/builder events into unlocks. Every method is defensive: an
 *  achievement must never be able to break a run. */
export class DfAchTracker {
  constructor(game, ach, builtInKeys) {
    this.g = game; this.ach = ach;
    this.builtIn = builtInKeys || [];       // score keys of every built-in delve
    this.deaths = 0; this.coop = false;
  }

  _u(slug) { try { this.ach.unlock(slug); } catch (e) { /* never break play */ } }

  runStart(esc) {
    this.deaths = 0;
    this.coop = !!(esc.session && esc.run && esc.run.players.length > 1);
  }

  /** One sim/world event as seen by escape._handleEvents. */
  onEvent(ev, esc) {
    try {
      const me = esc.myId;
      switch (ev.type) {
        case "edied": {
          if (ev.by !== me) break;
          this._u("first_blood");
          const n = this.ach.bump("kills");
          if (n >= 100) this._u("slayer_100");
          if (n >= 500) this._u("slayer_500");
          const en = esc.run.enemies.find((e) => e.id === ev.id);
          if (en && en.K && en.K.boss) this._u("boss_slayer");
          break;
        }
        case "unlock": if (ev.by === me) this._u("key_turner"); break;
        case "chest": if (ev.by === me) this._u("treasure_hunter"); break;
        case "floor": if (ev.id === me) this._u("stair_walker"); break;
        case "boom": if (ev.by === me) this._u("barrel_boom"); break;
        case "bought": if (ev.id === me) this._u("merchant_customer"); break;
        case "levelup":
          if (ev.id !== me) break;
          if (ev.level >= 5) this._u("level_5");
          if (ev.level >= 10) this._u("level_10");
          break;
        case "pdied": if (ev.id === me) this.deaths++; break;
        case "escape": if (ev.id === me) this._onEscape(ev, esc); break;
        default: break;
      }
      if (ev.type === "loot" || ev.type === "chest" || ev.type === "edied" || ev.type === "bought") {
        const p = esc.me && esc.me();
        if (p && p.gold >= 1000) this._u("hoarder");
      }
      if (esc.session && esc.run && esc.run.players.length > 1) this.coop = true;
    } catch (e) { /* never break play */ }
  }

  _onEscape(ev, esc) {
    const d = esc.d, p = esc.me && esc.me();
    const key = esc.opts && esc.opts.scoreKey;
    this._u("first_escape");
    if (this.deaths === 0) this._u("deathless");
    const floors = d.floors.length;
    if (floors >= 4) this._u("deep_delver");
    if (floors >= 6) this._u("into_the_abyss");
    if ((d.difficulty | 0) >= 3) {
      this._u("deadly_escape");
      if (this.deaths === 0) this._u("deadly_deathless");
    }
    if (this.coop) this._u("coop_escape");
    if (key && this.builtIn.includes(key) && ev.t < 120) this._u("speedrunner");
    if (p && CLASSES.includes(p.cls)) {
      const mask = this.ach.get("classMask") | (1 << CLASSES.indexOf(p.cls));
      this.ach.setMax("classMask", mask);
      if ((this.ach.get("classMask") & 15) === 15) this._u("all_classes");
    }
    if (key && this.builtIn.includes(key)) {
      const done = new Set((this._doneList()));
      done.add(key);
      try { localStorage.setItem("df_ach_delves", JSON.stringify([...done])); } catch (e) { /* private mode */ }
      if (this.builtIn.every((k) => done.has(k))) this._u("forge_master");
    }
  }

  _doneList() { try { return JSON.parse(localStorage.getItem("df_ach_delves") || "[]") || []; } catch (e) { return []; } }

  // builder / menu hooks
  validated(ok) { if (ok) this._u("architect"); }
  playtest() { this._u("test_run"); }
  shared() { this._u("share_code"); }
}
