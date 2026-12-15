// Wave director: a pure, seeded plan for each wave (what spawns when, boss waves, mini-events).
import { ENEMIES, ENEMY_IDS, DIFFICULTY, WAVE_BOSS_EVERY, BOSSES } from "./data.js";
import { RNG, hashStr } from "./util.js";

export const EVENTS = {
  blackout: { name: "BLACKOUT", sub: "The lights are failing. Trust your glow.", minWave: 4, dur: 18 },
  gravstorm: { name: "GRAVITY STORM", sub: "Anomalies are dragging everything.", minWave: 6, dur: 20 },
  surge: { name: "ENEMY SURGE", sub: "Double spawns. Double points.", minWave: 3, dur: 16 },
  rain: { name: "GEOMETRY RAIN", sub: "Shards falling. Watch the lines.", minWave: 4, dur: 18 },
};

export function isBossWave(wave, mode) {
  if (mode === "bossrush") return true;
  return wave > 0 && wave % WAVE_BOSS_EVERY === 0;
}
export function bossIndexFor(wave, mode) {
  if (mode === "bossrush") return (wave - 1) % BOSSES.length;
  return ((Math.floor(wave / WAVE_BOSS_EVERY) - 1) % BOSSES.length + BOSSES.length) % BOSSES.length;
}
export function bossCycleFor(wave, mode) {
  if (mode === "bossrush") return Math.floor((wave - 1) / BOSSES.length);
  return Math.floor((Math.floor(wave / WAVE_BOSS_EVERY) - 1) / BOSSES.length);
}

export function waveBudget(wave, diffId) {
  const d = DIFFICULTY[diffId] || DIFFICULTY.normal;
  return (8 + wave * 3.6 + Math.pow(wave, 1.3)) * d.budget * 1.4;   // +40%: owner asked for more enemies per wave
}

/** Pure plan. Same (seed, wave, mode, difficulty, mutator) -> identical plan. */
export function planWave(seed, wave, mode = "survival", diffId = "normal", mutator = null) {
  const rng = new RNG((seed ^ hashStr("wave" + wave)) >>> 0);
  const boss = isBossWave(wave, mode);
  const plan = { wave, boss, bossIndex: boss ? bossIndexFor(wave, mode) : -1, bossCycle: boss ? bossCycleFor(wave, mode) : 0, event: null, groups: [], budget: 0, span: 0 };
  let budget = waveBudget(wave, diffId);
  if (mode === "bossrush") budget = 0;
  else if (boss) budget *= 0.38;
  plan.budget = budget;
  plan.span = 18 + Math.min(wave, 22) * 0.75;
  const bias = (mutator && mutator.mods && mutator.mods.bias) || {};

  // event (never on boss waves, never in wave < 3)
  if (!boss && mode !== "bossrush" && wave >= 3) {
    const prev = new RNG((seed ^ hashStr("wave" + (wave - 1))) >>> 0);
    const chance = Math.min(0.55, 0.22 + wave * 0.012);
    if (rng.chance(chance)) {
      const opts = Object.keys(EVENTS).filter((k) => wave >= EVENTS[k].minWave);
      if (opts.length) plan.event = rng.pick(opts);
    }
    void prev;
  }

  const unlocked = ENEMY_IDS.filter((id) => ENEMIES[id].minWave <= wave);
  const caps = { well: 1 + Math.floor(wave / 12), nest: 1 + Math.floor(wave / 16), snake: 2 + Math.floor(wave / 6), guardian: 2 + Math.floor(wave / 5), prism: 2 + Math.floor(wave / 6), sniper: 2 + Math.floor(wave / 7), bomber: 3 + Math.floor(wave / 6) };
  const used = {};
  let spent = 0, i = 0, guard = 0;
  const groups = [];
  if (wave <= 1 && mode !== "bossrush") {
    // gentle opener
    groups.push({ type: "drifter", n: 6 });
    spent = 6;
  }
  while (spent < budget && guard++ < 400) {
    const remain = budget - spent;
    let cands = unlocked.filter((id) => ENEMIES[id].cost <= Math.max(remain, 1) && (used[id] || 0) < (caps[id] || 99));
    if (!cands.length) break;
    // newest enemy types get a spotlight so each wave introduces something
    const typ = rng.weighted(cands, (id) => {
      const e = ENEMIES[id];
      let w = e.weight * (1 + (bias[id] || 0));
      if (e.minWave === wave) w *= 2.4;
      return w;
    });
    const def = ENEMIES[typ];
    let n = 1;
    if (def.group) n = rng.int(def.group[1] - def.group[0] + 1) + def.group[0];
    else if (def.cost <= 2) n = 2 + rng.int(4);
    else if (def.cost <= 4) n = 1 + rng.int(3);
    const cost = def.cost * n;
    if (cost > remain * 1.4 && n > 1) n = Math.max(1, Math.floor(remain / def.cost));
    used[typ] = (used[typ] || 0) + n;
    groups.push({ type: typ, n });
    spent += def.cost * n;
    i++;
  }
  // schedule: front-loaded spacing over span
  const N = groups.length;
  groups.forEach((g, k) => {
    g.t = round1(plan.span * Math.pow(k / Math.max(1, N), 0.92) + rng.range(0, 1.2));
    g.pattern = def2pattern(g.type, rng);
  });
  plan.groups = groups.sort((a, b) => a.t - b.t);
  return plan;
}
const round1 = (v) => Math.round(v * 10) / 10;
function def2pattern(type, rng) {
  if (type === "swarm") return rng.pick(["edge", "corner"]);
  if (type === "pinwheel" || type === "kamikaze") return rng.pick(["edge", "ring"]);
  return rng.pick(["edge", "edge", "ring", "corner"]);
}

/** Next unseen enemy type announcement for a wave (for the "NEW" banner). */
export function newTypesAt(wave) { return ENEMY_IDS.filter((id) => ENEMIES[id].minWave === wave); }
