/**
 * Cosmic Coils - achievement rules (pure: no DOM, no three.js). game.js feeds it the events the game already has and it files
 * each unlock through the achievements api (runtime/3d/ffg_achievements.js: local copy + portal report for signed-in players,
 * idempotent). Cumulative goals (rounds, coils, biomes, weather) live in that api's own counters, so they survive reloads.
 *
 *   const rules = createRules(ach);
 *   rules.roundStart(mode, biome)           a practice / online round begins          (game.startPractice / startOnlineMatch)
 *   rules.eat(ev, chain)                    the local player ate (ev.tier, chain = eat-combo count)   (game._onEvent "eat")
 *   rules.coil(victimIsPlayer)              the local player made another serpent crash                (game._onEvent "death", killer = me)
 *   rules.died()                            the local player died                                      (game._onEvent "death", slot = me)
 *   rules.tick(dt, s)                       every sim frame while a round runs; s = { alive, mass, boosting, skinId, weather,
 *                                           weatherI, leader (is the local player the longest), biome, online }
 */
export const LEN = (mass) => Math.round(mass * 2.4);          // the length shown to the player (game.js / HUD use mass * 2.4)
export const BIOME_IDS = ["verdant", "ember", "glacier", "dune", "abyss"];
export const WEATHER_KINDS = ["rain", "fireflies", "ashstorm", "emberrain", "blizzard", "aurora", "sandstorm", "heatwave", "sporestorm", "voidstorm"];
export const SEVERE = ["rain", "ashstorm", "emberrain", "blizzard", "sandstorm", "heatwave", "sporestorm", "voidstorm"];   // not the gentle fireflies / aurora
export const GHOST_SKIN = 9;                                   // SKINS[9] = "Ghost"
export const GOAL = { chain: 12, kills3: 3, kills25: 25, storm: 15, survive: 300, crownHold: 20, crownMinLen: 150, rounds10: 10, rounds50: 50 };
export const LENGTHS = [[100, "length_100"], [300, "length_300"], [600, "length_600"], [1200, "length_1200"]];
export const ALL = ["first_gem", "first_boost", "first_coil", "rare_gem", "essence", "length_100", "online_join", "rounds_10", "storm", "length_300",
  "kills_3", "chain_12", "biomes_all", "survive_5min", "ghost", "pacifist", "length_600", "online_kill", "top_dog", "kills_25", "weather_all",
  "rounds_50", "length_1200", "crown"];

export function createRules(ach) {
  const fresh = () => ({ t: 0, kills: 0, boosted: false, stormT: 0, leadT: 0, wasAlive: false });
  let life = fresh();
  let biome = null;

  return {
    roundStart(mode, b) {
      life = fresh(); biome = b || null;
      const n = ach.bump("rounds");
      if (n >= GOAL.rounds10) ach.unlock("rounds_10");
      if (n >= GOAL.rounds50) ach.unlock("rounds_50");
      if (mode === "online") ach.unlock("online_join");
      if (BIOME_IDS.includes(b)) {
        ach.setMax("biome_" + b, 1);
        if (BIOME_IDS.every((x) => ach.get("biome_" + x) > 0)) ach.unlock("biomes_all");
      }
    },
    eat(ev, chain) {
      if (!ev) return;
      ach.unlock("first_gem");
      if (ev.tier === 3) ach.unlock("rare_gem");
      if (ev.tier === 9) ach.unlock("essence");
      if (chain >= GOAL.chain) ach.unlock("chain_12");
    },
    coil(victimIsPlayer) {
      ach.unlock("first_coil");
      life.kills++;
      if (life.kills >= GOAL.kills3) ach.unlock("kills_3");
      if (ach.bump("coils") >= GOAL.kills25) ach.unlock("kills_25");
      if (victimIsPlayer) ach.unlock("online_kill");
    },
    died() { life = fresh(); },
    tick(dt, s) {
      if (!s || !s.alive) { life.wasAlive = false; life.leadT = 0; return; }
      if (!life.wasAlive) { life = fresh(); life.wasAlive = true; }           // a new life (first spawn or respawn)
      life.t += dt;
      const len = LEN(s.mass);
      for (const [n, slug] of LENGTHS) if (len >= n) ach.unlock(slug);
      if (s.boosting) { ach.unlock("first_boost"); life.boosted = true; }
      if (len >= 100 && s.skinId === GHOST_SKIN) ach.unlock("ghost");
      if (len >= 200 && !life.boosted) ach.unlock("pacifist");
      if (life.t >= GOAL.survive) ach.unlock("survive_5min");
      // weather
      if (s.weather && WEATHER_KINDS.includes(s.weather) && (s.weatherI || 0) >= 0.5) {
        ach.setMax("wx_" + s.weather, 1);
        if (WEATHER_KINDS.every((k) => ach.get("wx_" + k) > 0)) ach.unlock("weather_all");
      }
      if (s.weather && SEVERE.includes(s.weather) && (s.weatherI || 0) >= 0.3) {
        life.stormT += dt;
        if (life.stormT >= GOAL.storm) ach.unlock("storm");
      }
      // longest serpent on the planet
      if (s.leader && len >= GOAL.crownMinLen) {
        life.leadT += dt;
        if (life.leadT >= GOAL.crownHold) {
          ach.unlock("top_dog");
          if (BIOME_IDS.includes(s.biome || biome)) {
            ach.setMax("crown_" + (s.biome || biome), 1);
            if (BIOME_IDS.every((x) => ach.get("crown_" + x) > 0)) ach.unlock("crown");
          }
        }
      } else life.leadT = 0;
    },
  };
}
