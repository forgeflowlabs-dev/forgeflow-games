// Static game data: arena, difficulty, ships, enemies, bosses, upgrade cards, palettes, achievements.
// Pure data + tiny helpers. No DOM, no THREE.
import { TAU } from "./util.js";

export const ARENA = { W: 2800, H: 1600 };
export const VERSION = "2.0.0";

// ---- old + new save keys (published keys are never renamed) -------------------------------
export const KEYS = {
  oldHigh: "vectorStormHighScore",   // published, plain integer - still read AND kept in sync
  oldMaxWave: "vectorStormMaxWave",  // published, plain integer - still read AND kept in sync
  save: "vs2_save",
  settings: "vs2_settings",
  bindings: "vs2_bindings",
};

export const DIFFICULTY = {
  easy:   { id: "easy",   name: "Easy",   budget: 0.72, speed: 0.86, lives: 1, bullet: 0.85, score: 0.6, hp: 0.85, submit: false, blurb: "Learn the storm. +1 life. Scores stay off the global board." },
  normal: { id: "normal", name: "Normal", budget: 1.0,  speed: 1.0,  lives: 0, bullet: 1.0,  score: 1.0, hp: 1.0,  submit: true,  blurb: "The intended experience." },
  hard:   { id: "hard",   name: "Hard",   budget: 1.3,  speed: 1.1,  lives: 0, bullet: 1.15, score: 1.4, hp: 1.2,  submit: true,  blurb: "More enemies, faster bullets. x1.4 score." },
  insane: { id: "insane", name: "Insane", budget: 1.7,  speed: 1.22, lives: -1, bullet: 1.3, score: 2.0, hp: 1.45, submit: true, blurb: "-1 life, relentless waves. x2 score." },
};

// ---- palettes (cosmetic ship colour + trail) and colour-blind remaps -------------------------
// Roles: p = player, p2 = player accent. Enemy colour keys are mapped through ENEMY_COLORS.
export const PALETTES = [
  { id: "neon",    name: "Neon",     level: 1,  p: "#19f2ff", p2: "#7a5cff", trail: ["#19f2ff", "#7a5cff"] },
  { id: "solar",   name: "Solar",    level: 2,  p: "#ffd24a", p2: "#ff7a1a", trail: ["#ffd24a", "#ff4a1a"] },
  { id: "aurora",  name: "Aurora",   level: 4,  p: "#5dffb0", p2: "#3a8bff", trail: ["#5dffb0", "#3a8bff"] },
  { id: "vapor",   name: "Vapor",    level: 5,  p: "#ff7be9", p2: "#5ad7ff", trail: ["#ff7be9", "#5ad7ff"] },
  { id: "crimson", name: "Crimson",  level: 7,  p: "#ff4d6a", p2: "#ffa24a", trail: ["#ff4d6a", "#ffa24a"] },
  { id: "mono",    name: "Mono",     level: 9,  p: "#f2f6ff", p2: "#8ea0c0", trail: ["#f2f6ff", "#8ea0c0"] },
  { id: "gold",    name: "Gilded",   level: 12, p: "#ffe38a", p2: "#ffb300", trail: ["#fff2b8", "#ffb300"] },
  { id: "prism",   name: "Prism",    level: 15, p: "#19f2ff", p2: "#ff4dd2", trail: ["#19f2ff", "#ff4dd2"], cycle: true },
];
export const TRAILS = [
  { id: "ion",    name: "Ion",    level: 1 },
  { id: "comet",  name: "Comet",  level: 5 },
  { id: "ribbon", name: "Ribbon", level: 11 },
];

// enemy colour keys -> hex per colour-blind mode
export const ENEMY_COLORS = {
  off:  { blue: "#3f8bff", pink: "#ff3fd0", green: "#3dff8a", orange: "#ff9a2e", red: "#ff3b4e", yellow: "#ffe83a", violet: "#a05cff", white: "#e8f0ff", teal: "#28ffe0", lime: "#b6ff3a", hostile: "#ff6a5a" },
  deut: { blue: "#2f7bff", pink: "#ffffff", green: "#ffd34a", orange: "#ff8a1f", red: "#d83a8a", yellow: "#fff27a", violet: "#7a5cff", white: "#dfe9ff", teal: "#3de8ff", lime: "#ffe9a0", hostile: "#ff7a3a" },
  trit: { blue: "#3fb2ff", pink: "#ff4d6a", green: "#a0ff4a", orange: "#ff9a2e", red: "#ff2f3f", yellow: "#ffdf3a", violet: "#ff6ad0", white: "#e8f0ff", teal: "#7affd0", lime: "#d4ff4a", hostile: "#ff5a4a" },
  hc:   { blue: "#5aa0ff", pink: "#ffffff", green: "#00ff6a", orange: "#ffae00", red: "#ff2020", yellow: "#ffff00", violet: "#c58bff", white: "#ffffff", teal: "#00ffff", lime: "#ccff00", hostile: "#ff3030" },
};

// ---- ships -------------------------------------------------------------------------------------
export const SHIPS = [
  { id: "delta", name: "DELTA", role: "Balanced all-rounder", unlock: { level: 1 },
    speed: 340, fire: 7.5, dmg: 1, bspeed: 820, bsize: 1, lives: 3, bombs: 3, ability: "dash", abilityCd: 3.6, hull: 1.0,
    blurb: "Reliable guns and a short invulnerable dash.",
    shape: [[1.3, 0], [-0.9, 0.9], [-0.45, 0], [-0.9, -0.9]] },
  { id: "lancer", name: "LANCER", role: "Fast glass cannon", unlock: { level: 3 },
    speed: 410, fire: 9.5, dmg: 0.8, bspeed: 980, bsize: 0.8, lives: 2, bombs: 3, ability: "timeslow", abilityCd: 14, hull: 0.85,
    blurb: "Quick and deadly, but one hit from disaster. Ability: time-slow field.",
    shape: [[1.6, 0], [-0.2, 0.35], [-1, 0.8], [-0.7, 0], [-1, -0.8], [-0.2, -0.35]] },
  { id: "bulwark", name: "BULWARK", role: "Heavy tank", unlock: { level: 6 },
    speed: 285, fire: 6, dmg: 1.45, bspeed: 740, bsize: 1.35, lives: 4, bombs: 3, ability: "pulse", abilityCd: 11, hull: 1.35,
    blurb: "Slow, tough, heavy rounds. Ability: shockwave that cancels bullets.",
    shape: [[1.0, 0], [0.4, 0.95], [-0.9, 0.95], [-1.05, 0], [-0.9, -0.95], [0.4, -0.95]] },
  { id: "phantom", name: "PHANTOM", role: "Blink striker", unlock: { level: 10, orWave: 10 },
    speed: 360, fire: 8, dmg: 1.0, bspeed: 900, bsize: 0.95, lives: 3, bombs: 2, ability: "blink", abilityCd: 2.8, hull: 0.95, startPierce: 1,
    blurb: "Piercing rounds and a blink that cuts through enemies. Unlocks at level 10 or wave 10.",
    shape: [[1.2, 0], [0.2, 0.45], [-0.4, 1.1], [-0.5, 0.2], [-0.9, 0], [-0.5, -0.2], [-0.4, -1.1], [0.2, -0.45]] },
];

// ---- shapes ------------------------------------------------------------------------------------
const reg = (n, r = 1, rot = 0) => Array.from({ length: n }, (_, i) => [Math.cos(rot + (i / n) * TAU) * r, Math.sin(rot + (i / n) * TAU) * r]);
const star = (n, r1, r2, rot = 0) => Array.from({ length: n * 2 }, (_, i) => { const r = i % 2 ? r2 : r1, a = rot + (i / (n * 2)) * TAU; return [Math.cos(a) * r, Math.sin(a) * r]; });
const pinwheel = () => { const o = []; for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; o.push([Math.cos(a), Math.sin(a)]); o.push([0.5 * Math.cos(a + 0.95), 0.5 * Math.sin(a + 0.95)]); } return o; };
const crescent = (a0, a1, r0, r1, n = 8) => { const o = []; for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; o.push([Math.cos(a) * r1, Math.sin(a) * r1]); } for (let i = n; i >= 0; i--) { const a = a0 + (a1 - a0) * i / n; o.push([Math.cos(a) * r0, Math.sin(a) * r0]); } return o; };
const plus = () => [[0.3, 0.3], [1, 0.3], [1, -0.3], [0.3, -0.3], [0.3, -1], [-0.3, -1], [-0.3, -0.3], [-1, -0.3], [-1, 0.3], [-0.3, 0.3], [-0.3, 1], [0.3, 1]];

// shape key -> { pts, solid? }. solid shapes render as one bright fill (no hollow frame).
export const SHAPES = {
  drifter: { pts: reg(4, 1.15, Math.PI / 4) },
  seeker: { pts: reg(4, 1.2, 0) },
  weaver: { pts: [[0.95, 0.95], [0.1, 0.22], [-0.95, 0.95], [-0.95, -0.95], [0.1, -0.22], [0.95, -0.95]] },
  snakehead: { pts: [[1.2, 0], [0.3, 0.85], [-0.9, 0.55], [-0.9, -0.55], [0.3, -0.85]] },
  snakeseg: { pts: reg(6, 1) },
  pinwheel: { pts: pinwheel() },
  shard: { pts: [[1, 0], [-0.7, 0.65], [-0.7, -0.65]] },
  bomber: { pts: reg(8, 1.05, Math.PI / 8) },
  mine: { pts: star(6, 1, 0.55) },
  guardian: { pts: reg(6, 1, 0) },
  shieldarc: { pts: crescent(-1.2, 1.2, 1.28, 1.62), solid: true },
  blinker: { pts: star(3, 1.15, 0.42, Math.PI / 6) },
  prism: { pts: [[1.2, 0], [0, 0.72], [-1.2, 0], [0, -0.72]] },
  well: { pts: reg(28, 1) },
  wellring: { pts: reg(28, 1), ringOnly: true },
  nest: { pts: star(6, 1, 0.8, 0) },
  pod: { pts: reg(5, 1) },
  mimic: { pts: star(5, 1.1, 0.42, -Math.PI / 2) },
  swarm: { pts: [[1, 0], [-0.7, 0.62], [-0.35, 0], [-0.7, -0.62]] },
  kamikaze: { pts: [[1.5, 0], [-0.7, 0.62], [-0.25, 0], [-0.7, -0.62]] },
  sniper: { pts: plus() },
  geom: { pts: reg(4, 1, 0) },
  powerup: { pts: reg(6, 1, 0) },
  life: { pts: plus() },
  drone: { pts: reg(3, 1, 0) },
  // boss bodies
  b_helix: { pts: star(3, 1.1, 0.62, Math.PI / 6) },
  b_leviathan: { pts: [[1.25, 0], [0.5, 0.95], [-0.7, 0.85], [-1.1, 0.3], [-1.1, -0.3], [-0.7, -0.85], [0.5, -0.95]] },
  b_singularity: { pts: reg(36, 1) },
  b_bastion: { pts: reg(4, 1.25, Math.PI / 4) },
  b_hivemind: { pts: star(8, 1, 0.78, 0) },
  b_phantom: { pts: star(5, 1.15, 0.5, -Math.PI / 2) },
  plate: { pts: [[0.2, -1], [0.2, 1], [-0.2, 1], [-0.2, -1]] },
  turret: { pts: reg(4, 1, 0) },
};
for (const s of SHIPS) SHAPES["ship_" + s.id] = { pts: s.shape };

// ---- enemies -------------------------------------------------------------------------------------
// cost = director budget points. weight = chance to be chosen once unlocked (minWave).
export const ENEMIES = {
  drifter:  { name: "Drifter",   shape: "drifter",  col: "blue",   r: 15, hp: 1,  speed: 78,  pts: 25,  geoms: 1, cost: 1,   minWave: 1,  weight: 10, blurb: "Slow square. Drifts toward you." },
  seeker:   { name: "Seeker",    shape: "seeker",   col: "pink",   r: 14, hp: 1,  speed: 170, pts: 40,  geoms: 1, cost: 1.6, minWave: 2,  weight: 8,  blurb: "Diamond that accelerates and homes in." },
  weaver:   { name: "Weaver",    shape: "weaver",   col: "green",  r: 15, hp: 1,  speed: 135, pts: 45,  geoms: 1, cost: 1.8, minWave: 2,  weight: 6,  blurb: "Bowtie that snakes side to side." },
  pinwheel: { name: "Pinwheel",  shape: "pinwheel", col: "orange", r: 22, hp: 2,  speed: 66,  pts: 70,  geoms: 2, cost: 3,   minWave: 3,  weight: 5,  blurb: "Spins. Bursts into four fast shards." },
  snake:    { name: "Snake",     shape: "snakehead",col: "lime",   r: 13, hp: 7,  speed: 140, pts: 160, geoms: 4, cost: 5,   minWave: 3,  weight: 3,  blurb: "Long segmented chaser. Shoot it down piece by piece." },
  kamikaze: { name: "Kamikaze",  shape: "kamikaze", col: "red",    r: 12, hp: 1,  speed: 560, pts: 55,  geoms: 1, cost: 2.2, minWave: 4,  weight: 5,  blurb: "Locks on, flashes, then dashes in a straight line." },
  swarm:    { name: "Swarmling", shape: "swarm",    col: "teal",   r: 8,  hp: 1,  speed: 205, pts: 15,  geoms: 0, cost: 0.4, minWave: 4,  weight: 4,  group: [10, 18], blurb: "Flocks in tight packs." },
  blinker:  { name: "Blinker",   shape: "blinker",  col: "violet", r: 14, hp: 2,  speed: 130, pts: 90,  geoms: 2, cost: 3.2, minWave: 5,  weight: 4,  blurb: "Flickers, then teleports next to you." },
  bomber:   { name: "Bomber",    shape: "bomber",   col: "yellow", r: 19, hp: 4,  speed: 105, pts: 110, geoms: 3, cost: 4.2, minWave: 6,  weight: 3,  blurb: "Lays proximity mines as it roams." },
  mimic:    { name: "Mimic",     shape: "geom",     col: "lime",   r: 12, hp: 2,  speed: 300, pts: 120, geoms: 3, cost: 3.5, minWave: 7,  weight: 3,  blurb: "Poses as a pickup. Do not touch." },
  guardian: { name: "Guardian",  shape: "guardian", col: "teal",   r: 24, hp: 6,  speed: 64,  pts: 150, geoms: 4, cost: 5.5, minWave: 8,  weight: 3,  blurb: "Shield arc blocks fire from the front. Flank it." },
  well:     { name: "Gravity Well", shape: "well",  col: "white",  r: 30, hp: 14, speed: 14,  pts: 320, geoms: 7, cost: 8,   minWave: 6,  weight: 2,  blurb: "Drags you, your bullets and its friends in." },
  prism:    { name: "Prism",     shape: "prism",    col: "red",    r: 17, hp: 4,  speed: 120, pts: 190, geoms: 4, cost: 6,   minWave: 9,  weight: 3,  blurb: "Charges a long laser. Leave the line." },
  sniper:   { name: "Sniper",    shape: "sniper",   col: "yellow", r: 17, hp: 4,  speed: 150, pts: 210, geoms: 4, cost: 6,   minWave: 10, weight: 2.5,blurb: "Hangs back and fires a fast aimed round." },
  nest:     { name: "Spawner Nest", shape: "nest",  col: "orange", r: 34, hp: 16, speed: 22,  pts: 420, geoms: 9, cost: 10,  minWave: 11, weight: 1.6,blurb: "Hatches drifters until destroyed." },
};
export const ENEMY_IDS = Object.keys(ENEMIES);

// ---- bosses (data-driven phases; patterns live in bosses.js) ---------------------------------------
export const BOSSES = [
  { id: "helix", name: "HELIX", sub: "The spinning core", shape: "b_helix", col: "pink", r: 70, hp: 420, pts: 6000, move: "orbit",
    phases: [
      { at: 1.0, atk: [{ p: "spiral", arms: 2, dur: 4.5, rate: 0.085, spd: 260, every: 1.5 }, { p: "ring", n: 14, spd: 230, every: 3.2 }] },
      { at: 0.62, atk: [{ p: "spiral", arms: 3, dur: 4, rate: 0.07, spd: 280, every: 1.2 }, { p: "aimed", n: 3, spread: 0.35, spd: 420, every: 2.4 }, { p: "summon", type: "seeker", n: 4, every: 6 }] },
      { at: 0.3, atk: [{ p: "spiral", arms: 4, dur: 3.5, rate: 0.05, spd: 300, every: 0.8 }, { p: "ring", n: 22, spd: 260, every: 2.4 }, { p: "beam", sweep: 1.2, every: 6 }] },
    ] },
  { id: "leviathan", name: "LEVIATHAN", sub: "Serpent of the void", shape: "b_leviathan", col: "lime", r: 58, hp: 520, pts: 9000, move: "serpent", tail: 14,
    phases: [
      { at: 1.0, atk: [{ p: "aimed", n: 3, spread: 0.3, spd: 440, every: 1.4 }, { p: "charge", every: 6, spd: 620 }] },
      { at: 0.6, atk: [{ p: "aimed", n: 5, spread: 0.55, spd: 480, every: 1.2 }, { p: "charge", every: 4.2, spd: 720 }, { p: "mines", n: 5, every: 5 }] },
      { at: 0.28, atk: [{ p: "ring", n: 18, spd: 300, every: 2 }, { p: "charge", every: 3, spd: 820 }, { p: "aimed", n: 7, spread: 0.8, spd: 520, every: 1.6 }] },
    ] },
  { id: "singularity", name: "SINGULARITY", sub: "A star that forgot how to shine", shape: "b_singularity", col: "violet", r: 80, hp: 600, pts: 12000, move: "hover", pull: 520,
    phases: [
      { at: 1.0, atk: [{ p: "ring", n: 18, spd: 250, every: 2.2 }, { p: "pulse", every: 8 }] },
      { at: 0.62, atk: [{ p: "spiral", arms: 3, dur: 5, rate: 0.08, spd: 260, every: 2 }, { p: "pulse", every: 6.5 }, { p: "summon", type: "pinwheel", n: 3, every: 7 }] },
      { at: 0.3, atk: [{ p: "spiral", arms: 5, dur: 4, rate: 0.06, spd: 280, every: 1.3 }, { p: "pulse", every: 5 }, { p: "wall", gap: 0.18, every: 4.5 }] },
    ] },
  { id: "bastion", name: "BASTION", sub: "Fortress with a closed face", shape: "b_bastion", col: "teal", r: 74, hp: 680, pts: 15000, move: "hover", plates: 4,
    phases: [
      { at: 1.0, atk: [{ p: "aimed", n: 2, spread: 0.2, spd: 460, every: 1.3 }, { p: "summon", type: "sniper", n: 1, every: 9 }] },
      { at: 0.6, atk: [{ p: "wall", gap: 0.2, every: 4 }, { p: "aimed", n: 4, spread: 0.5, spd: 480, every: 1.6 }, { p: "beam", sweep: 1.0, every: 5.5 }] },
      { at: 0.3, atk: [{ p: "wall", gap: 0.16, every: 3.2 }, { p: "beam", sweep: 1.6, every: 4.5 }, { p: "summon", type: "guardian", n: 1, every: 8 }, { p: "ring", n: 20, spd: 280, every: 3 }] },
    ] },
  { id: "hivemind", name: "HIVEMIND", sub: "Mother of the swarm", shape: "b_hivemind", col: "orange", r: 78, hp: 760, pts: 18000, move: "orbit", spawnRate: 1,
    phases: [
      { at: 1.0, atk: [{ p: "summon", type: "swarm", n: 12, every: 5 }, { p: "ring", n: 12, spd: 240, every: 3 }] },
      { at: 0.6, atk: [{ p: "summon", type: "kamikaze", n: 5, every: 5.5 }, { p: "spiral", arms: 3, dur: 4, rate: 0.08, spd: 250, every: 2 }, { p: "summon", type: "swarm", n: 14, every: 7 }] },
      { at: 0.3, atk: [{ p: "summon", type: "drifter", n: 8, every: 3.5 }, { p: "ring", n: 26, spd: 270, every: 2.1 }, { p: "beam", sweep: 1.4, every: 5 }] },
    ] },
  { id: "phantom", name: "ECLIPSE", sub: "It was never where you aimed", shape: "b_phantom", col: "white", r: 60, hp: 860, pts: 25000, move: "blink",
    phases: [
      { at: 1.0, atk: [{ p: "blink", every: 3.2 }, { p: "aimed", n: 5, spread: 0.6, spd: 520, every: 1.4 }] },
      { at: 0.62, atk: [{ p: "blink", every: 2.4 }, { p: "ring", n: 16, spd: 300, every: 2.2 }, { p: "beam", sweep: 1.3, every: 4.5 }, { p: "summon", type: "mimic", n: 2, every: 7 }] },
      { at: 0.3, atk: [{ p: "blink", every: 1.7 }, { p: "spiral", arms: 4, dur: 3, rate: 0.06, spd: 320, every: 1.8 }, { p: "aimed", n: 7, spread: 0.9, spd: 560, every: 1.2 }, { p: "beam", sweep: 1.8, every: 3.8 }] },
    ] },
];

// ---- upgrade cards ---------------------------------------------------------------------------------
// rarity weight: common 10, rare 4, epic 1.4. max = max stack level.
export const CARDS = [
  { id: "spread",   name: "Spread Shot",     cat: "weapon", rarity: "common", max: 4, icon: "spread",  desc: (l) => `+2 bullets in a wider fan (${1 + l * 2} total).` },
  { id: "pierce",   name: "Piercing Rounds", cat: "weapon", rarity: "common", max: 4, icon: "pierce",  desc: (l) => `Bullets pass through ${l} extra enemies.` },
  { id: "homing",   name: "Homing Rounds",   cat: "weapon", rarity: "rare",   max: 3, icon: "homing",  desc: (l) => `Bullets bend toward enemies ahead of them (level ${l}).` },
  { id: "ricochet", name: "Ricochet",        cat: "weapon", rarity: "rare",   max: 3, icon: "ricochet",desc: (l) => `Bullets bounce off walls ${l} time${l > 1 ? "s" : ""}.` },
  { id: "drones",   name: "Orbit Drones",    cat: "weapon", rarity: "rare",   max: 3, icon: "drone",   desc: (l) => `${l} drone${l > 1 ? "s" : ""} orbit you, shoot and block bullets.` },
  { id: "chain",    name: "Chain Lightning", cat: "weapon", rarity: "epic",   max: 3, icon: "chain",   desc: (l) => `Hits arc to ${2 + l} nearby enemies.` },
  { id: "rapid",    name: "Rapid Fire",      cat: "weapon", rarity: "common", max: 5, icon: "rapid",   desc: (l) => `+18% fire rate (now +${l * 18}%).` },
  { id: "heavy",    name: "Heavy Rounds",    cat: "weapon", rarity: "common", max: 4, icon: "heavy",   desc: (l) => `+35% damage and larger bullets (now +${l * 35}%).` },
  { id: "rear",     name: "Rear Guns",       cat: "weapon", rarity: "common", max: 2, icon: "rear",    desc: (l) => l === 1 ? "Fires backward too." : "Fires backward and to both sides." },
  { id: "overdrive",name: "Overdrive",       cat: "weapon", rarity: "rare",   max: 3, icon: "overdrive",desc: (l) => `Every ${Math.max(6, 14 - l * 2)}s: 4s of x1.8 fire rate.` },
  { id: "shield",   name: "Aegis Shield",    cat: "defense",rarity: "rare",   max: 3, icon: "shield",  desc: (l) => `Absorbs one hit, recharges in ${Math.max(8, 26 - l * 6)}s.` },
  { id: "plating",  name: "Hull Plating",    cat: "defense",rarity: "epic",   max: 2, icon: "hull",    desc: () => "+1 life right now." },
  { id: "magnet",   name: "Geom Magnet",     cat: "defense",rarity: "common", max: 4, icon: "magnet",  desc: (l) => `Pickups are drawn from ${120 + l * 90} units away.` },
  { id: "thrusters",name: "Thrusters",       cat: "defense",rarity: "common", max: 4, icon: "speed",   desc: (l) => `+8% move speed (now +${l * 8}%).` },
  { id: "afterburn",name: "Afterburner",     cat: "defense",rarity: "common", max: 3, icon: "dash",    desc: (l) => `Ship ability recharges ${l * 18}% faster.` },
  { id: "laststand",name: "Last Stand",      cat: "defense",rarity: "epic",   max: 2, icon: "heart",   desc: (l) => `After a hit: ${1 + l}s of slow motion and invulnerability.` },
  { id: "singularity",name: "Singularity Bomb",cat:"bomb",   rarity: "rare",   max: 1, icon: "bombS",   desc: () => "Bombs pull everything in, then detonate." },
  { id: "emp",      name: "EMP Bomb",        cat: "bomb",   rarity: "rare",   max: 1, icon: "bombE",   desc: () => "Bombs wipe bullets and freeze enemies for 3s." },
  { id: "cluster",  name: "Cluster Bomb",    cat: "bomb",   rarity: "rare",   max: 1, icon: "bombC",   desc: () => "Bombs scatter eight mini-blasts." },
  { id: "munitions",name: "Munitions",       cat: "bomb",   rarity: "common", max: 3, icon: "bomb",    desc: () => "Refills bombs (max 3) and a larger bomb blast." },
  { id: "bombcore", name: "Bomb Core",       cat: "bomb",   rarity: "epic",   max: 2, icon: "core",    desc: (l) => `Every ${Math.max(40, 90 - l * 25)} kills grants a free bomb.` },
  { id: "keeper",   name: "Chain Keeper",    cat: "economy",rarity: "common", max: 3, icon: "keeper",  desc: (l) => `Combo window +${l * 0.6}s and keep ${l * 25}% multiplier on death.` },
  { id: "prospector",name:"Prospector",      cat: "economy",rarity: "common", max: 3, icon: "geom",    desc: (l) => `Enemies drop ${l * 40}% more geoms.` },
];
export const CARD_BY_ID = Object.fromEntries(CARDS.map((c) => [c.id, c]));
export const RARITY_WEIGHT = { common: 10, rare: 4, epic: 1.4 };

// ---- achievements -------------------------------------------------------------------------------------
// The first 25 are the rows ALREADY LIVE in the portal database (slugs must keep working).
// The rest are new (seed with pipeline/seed_board_achievements.py - ON CONFLICT DO NOTHING).
export const ACHIEVEMENTS = [
  { slug: "first_kill", name: "First Blood", description: "Destroy your first enemy.", tier: "bronze" },
  { slug: "reach_wave_3", name: "Geometric Survivor", description: "Reach Wave 3.", tier: "bronze" },
  { slug: "reach_wave_5", name: "Halfway to Glory", description: "Reach Wave 5.", tier: "silver" },
  { slug: "reach_wave_7", name: "Crystal Storm", description: "Reach Wave 7.", tier: "silver" },
  { slug: "reach_wave_9", name: "Endgame", description: "Reach Wave 9.", tier: "gold" },
  { slug: "boss_world1", name: "Geometry Down", description: "Defeat the first boss, HELIX.", tier: "silver" },
  { slug: "boss_world2", name: "Squid Hunter", description: "Defeat the second boss, LEVIATHAN.", tier: "gold" },
  { slug: "multiplier_25", name: "Combo Climber", description: "Reach a x25 multiplier.", tier: "bronze" },
  { slug: "multiplier_50", name: "Combo Overload", description: "Reach a x50 multiplier.", tier: "silver" },
  { slug: "multiplier_max", name: "Multiplier Master", description: "Cap the multiplier at x99.", tier: "gold" },
  { slug: "score_50k", name: "Half-Million Volts", description: "Score 50,000 points.", tier: "silver" },
  { slug: "score_100k", name: "Six Figures", description: "Score 100,000 points.", tier: "gold" },
  { slug: "first_bomb", name: "Smart Bomb", description: "Detonate your first bomb.", tier: "bronze" },
  { slug: "no_bomb_run", name: "Bombless Survivor", description: "Clear Wave 5 without using a bomb.", tier: "gold" },
  { slug: "multikill_5", name: "Pentakill", description: "Destroy 5 enemies within 1 second.", tier: "silver" },
  { slug: "pinwheel_clear", name: "Pinwheel Slayer", description: "Destroy 20 pinwheels (counts across runs).", tier: "silver" },
  { slug: "gravity_well_kill", name: "Singularity", description: "Destroy a Gravity Well.", tier: "silver" },
  { slug: "extra_life", name: "Spare Heart", description: "Pick up an extra life.", tier: "bronze" },
  { slug: "speed_boost", name: "Lightning Reflexes", description: "Pick up an Overdrive charge.", tier: "bronze" },
  { slug: "wave_skip", name: "Wave Warper", description: "Skip ahead with the N key to a wave you have already reached.", tier: "bronze" },
  { slug: "no_death_world", name: "Untouched World", description: "Clear five waves in a row without losing a life.", tier: "gold" },
  { slug: "long_combo_15s", name: "Sustained Fury", description: "Hold a x10+ multiplier for 15 seconds.", tier: "gold" },
  { slug: "survive_all", name: "Vector God", description: "Survive past Wave 9.", tier: "gold" },
  { slug: "boss_world3", name: "Crystal Shatterer", description: "Defeat the third boss, SINGULARITY.", tier: "gold" },
  { slug: "world_3_no_hit", name: "Crystal Master", description: "Defeat any boss without taking a hit.", tier: "gold" },
  // ---- new in the rebuild ----
  { slug: "tutorial_done", name: "Boot Sequence", description: "Finish the flight school tutorial.", tier: "bronze" },
  { slug: "first_card", name: "Field Upgrade", description: "Pick your first upgrade card.", tier: "bronze" },
  { slug: "boss_hivemind", name: "Hive Cracker", description: "Defeat the fifth boss, HIVEMIND.", tier: "gold" },
  { slug: "boss_eclipse", name: "Total Eclipse", description: "Defeat ECLIPSE, the final boss.", tier: "diamond" },
  { slug: "boss_rush_clear", name: "Rush Hour", description: "Clear Boss Rush.", tier: "gold" },
  { slug: "daily_played", name: "Daily Driver", description: "Finish a Daily Seed run.", tier: "bronze" },
  { slug: "all_ships", name: "Hangar Queen", description: "Unlock all four ships.", tier: "silver" },
  { slug: "chain_lightning_5", name: "Storm Caller", description: "Destroy 5 enemies with a single chain-lightning hit.", tier: "silver" },
  { slug: "drone_squad", name: "Wingmen", description: "Fly with three orbit drones at once.", tier: "silver" },
  { slug: "wave_15", name: "Deep Storm", description: "Reach Wave 15.", tier: "gold" },
  { slug: "wave_25", name: "Eye of the Storm", description: "Reach Wave 25.", tier: "diamond" },
  { slug: "score_500k", name: "Half a Million", description: "Score 500,000 points in one run.", tier: "diamond" },
];
export const ACH_BY_SLUG = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.slug, a]));

// ---- daily mutators (picked from the daily seed) ----------------------------------------------------------
export const MUTATORS = [
  { id: "none", name: "Standard Day", desc: "No modifiers.", mods: {} },
  { id: "swarm", name: "Swarm Day", desc: "Swarmlings and drifters everywhere.", mods: { bias: { swarm: 3, drifter: 2 } } },
  { id: "glass", name: "Glass Cannon", desc: "Bullets do double damage, you have one fewer life.", mods: { dmg: 2, lives: -1 } },
  { id: "heavy", name: "Heavy Hitters", desc: "Tougher enemies worth 1.5x.", mods: { hp: 1.5, score: 1.5 } },
  { id: "bombsquad", name: "Bomb Squad", desc: "Full bombs from the start. Bombers and mines everywhere.", mods: { bombs: 3, bias: { bomber: 3 } } },
  { id: "storm", name: "Gravity Storm", desc: "More wells, faster enemies.", mods: { bias: { well: 3 }, speed: 1.1 } },
];

export const WAVE_BOSS_EVERY = 5;
export const MAX_ENEMIES = 260;
