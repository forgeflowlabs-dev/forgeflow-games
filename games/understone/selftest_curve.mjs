// Understone v4.3 (Feel) selftest: ENEMY ROSTER + DIFFICULTY CURVE (early -> mid game).
//   node games/understone/selftest_curve.mjs            (prints the tables, then asserts)
// Imported by selftest.mjs (section [11]) via curveResult.
// Part A: the roster table = what the REAL Spawner picks, by depth band / biome / time of day, with HP, contact damage and
//         the effective hits-to-kill / hits-to-die for each tier's reference gear.
// Part B: a deterministic survival sim (seeded RNG, real Enemy.tick / Player.hurt / iFrames / defense, real Spawner roster):
//         a "fair" player (tier-appropriate gear) must survive a 90 s night of waves in that zone and NOT trivially;
//         a player with NO armor and the wooden sword must take clearly more damage (struggle) in every zone from tier 2 up.
// It is a MODEL (flat floor, melee bot, 2 potions, no terrain): it proves the curve is sane, not that fights feel good.
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
const t = (name, cond) => { if (cond) pass++; else { fail++; console.error(`  FAIL: ${name}`); } };
const imp = (p) => import('file:///' + join(here, p).replace(/\\/g, '/'));
if (typeof document === 'undefined') {
  globalThis.document = { createElement: () => ({ getContext: () => ({}) }) };
  globalThis.window = globalThis;
  globalThis.localStorage = { getItem() { return null; }, setItem() {} };
}
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let x = Math.imul(a ^ a >>> 15, 1 | a); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; }; }
const realRandom = Math.random;
const seeded = (seed, fn) => { Math.random = mulberry32(seed); try { return fn(); } finally { Math.random = realRandom; } };

const { ITEMS } = await imp('js/items/items.js');
const { World, T, TILES } = await imp('js/world/world.js');
const { ENEMIES, Enemy } = await imp('js/entities/enemy.js');
const { Inventory } = await imp('js/items/inventory.js');
const { Player } = await imp('js/entities/player.js');
const { Projectiles } = await imp('js/entities/projectile.js');
const { Spawner } = await imp('js/entities/spawner.js');
const { DAY_TICKS } = await imp('js/config.js');
const quiet = !!process.env.CURVE_QUIET;
const say = (...a) => { if (!quiet) console.log(...a); };

const flatWorld = (w = 400, h = 200, floorTy = 120) => {
  const wd = new World(w, h, 5);
  for (let x = 0; x < w; x++) { wd.surface[x] = floorTy; for (let y = floorTy; y < h; y++) wd.tiles[y * w + x] = y === floorTy ? T.grass : T.dirt; }
  wd.spawnX = w / 2; wd.spawnY = floorTy;
  return wd;
};
const mkGame = (world) => {
  const game = { world, enemies: [], tick: 0, progress: {}, inventory: new Inventory(), announce() {}, floatText() {},
    drops: { items: [], spawn() {}, spawnFromTile() {} }, fx: null, audio: null, ITEMS, TILES };
  game.player = new Player(world); game.player.getDefense = () => game.inventory.defense();
  game.projectiles = new Projectiles(world);
  return game;
};

// ---- zones: the spawner's own rosters; `band` + `biome` + `night` select pickType() exactly as in play ----------------
// tier gear = what the progression gives you BEFORE you walk into that zone (weapon + armor from ITEMS, no invented gear).
const set = (s, chest = 'Chainmail') => ({ head: { id: s + 'Helmet', count: 1 }, chest: { id: s + chest, count: 1 }, legs: { id: s + 'Greaves', count: 1 }, feet: null });
export const ZONES = [
  { id: 'forest_night',    band: 'surface',     biome: 'forest',    night: true,  tier: 1, hp: 100, heal: 50, weapon: 'copperSword', armor: set('copper') },
  { id: 'graveyard_night', band: 'surface',     biome: 'graveyard', night: true,  tier: 2, hp: 120, heal: 50, weapon: 'ironSword',   armor: set('iron') },
  { id: 'desert_night',    band: 'surface',     biome: 'desert',    night: true,  tier: 3, hp: 160, heal: 100, weapon: 'silverSword', armor: set('silver') },
  { id: 'snow_night',      band: 'surface',     biome: 'snow',      night: true,  tier: 4, hp: 200, heal: 100, weapon: 'stormblade',   armor: set('gold') },
  { id: 'underground',     band: 'underground', biome: 'forest',    night: false, tier: 2, hp: 120, heal: 50, weapon: 'ironSword',   armor: set('iron') },
  { id: 'cavern',          band: 'cavern',      biome: 'forest',    night: false, tier: 4, hp: 200, heal: 100, weapon: 'goldSword',   armor: set('gold') },
  { id: 'underworld',      band: 'underworld',  biome: 'forest',    night: false, tier: 5, hp: 300, heal: 100, weapon: 'frostbrand',  armor: set('molten', 'Breastplate') },
];

// ---- Part A: the roster table ------------------------------------------------------------------------------------------
export function rosterTable(zone, n = 6000) {
  const sp = new Spawner(flatWorld(), []);
  sp.biomeAt = () => zone.biome;
  const tick = zone.night ? DAY_TICKS + 1000 : 100;
  const counts = {};
  seeded(7, () => { for (let i = 0; i < n; i++) { const k = sp.pickType(zone.band, tick, false, 100); counts[k] = (counts[k] ?? 0) + 1; } });
  const rows = Object.entries(counts).map(([k, c]) => ({ type: k, pct: c / n * 100, def: ENEMIES[k] })).sort((a, b) => b.pct - a.pct);
  return rows;
}
function gearOf(zone) {
  const inv = new Inventory(); inv.armor = { head: null, chest: null, legs: null, feet: null };
  for (const [slot, it] of Object.entries(zone.armor)) if (it) inv.armor[slot] = { ...it };
  return { defense: inv.defense(), weapon: ITEMS[zone.weapon] };
}
// avg damage per sword hit on an enemy (variance mid, no crit): floor(dmg - def/2), min 1
const hitDmg = (w, e) => Math.max(1, Math.floor(w.damage - e.def * 0.5));
// avg contact hit on the player: floor(dmg - defense/2), min 1
const takeDmg = (e, defense) => Math.max(1, Math.floor(e.dmg - defense * 0.5));

// ---- Part B: survival sim ----------------------------------------------------------------------------------------------
export function survive(zone, { naked = false, seed = 1, seconds = 90 } = {}) {
  return seeded(seed, () => {
    const w = flatWorld(600, 200, 120); const FLOOR = 120 * 16;
    const g = mkGame(w); const p = g.player; const inv = g.inventory;
    inv.armor = { head: null, chest: null, legs: null, feet: null };
    if (!naked) for (const [slot, it] of Object.entries(zone.armor)) if (it) inv.armor[slot] = { ...it };
    const wp = ITEMS[naked ? 'woodenSword' : zone.weapon];
    p.hpMax = zone.hp; p.hp = zone.hp;
    p.px = 300 * 16; p.py = FLOOR - 42; p.vy = 0;
    const sp = new Spawner(w, g.enemies); sp.biomeAt = () => zone.biome;
    const baseTick = zone.night ? DAY_TICKS + 1000 : 100;
    const src = {}; let healCd = 0, potions = 2, useCd = 0, jumpHold = 0, taken = 0, kills = 0, minHp = p.hp, spawnCd = 0; const max = 6;
    const dodgeFly = (e) => ['flyer', 'bat', 'ghost', 'hornet'].includes(e.def.ai);
    for (let ticks = 0; ticks < seconds * 60; ticks++) {
      g.tick = baseTick + ticks; const tk = ticks;
      // wave model: a new zone-roster enemy every ~3 s (spawner is 1/105..1/150 per tick in play; this is a deliberately busy night),
      // up to 6 alive, 330-420 px off to either side, 600+ px for stationary casters
      if (spawnCd > 0) spawnCd--;
      if (spawnCd === 0 && g.enemies.filter((e) => e.hp > 0).length < max) {
        spawnCd = 150 + (Math.random() * 60 | 0);
        let type = sp.pickType(zone.band, g.tick, false, 100);
        if (type === 'piranha' || type === 'harpy') type = 'zombie';
        if (ENEMIES[type]) {
          const side = Math.random() < 0.5 ? -1 : 1, dist = 330 + Math.random() * 90;
          const e = new Enemy(type, p.px + side * dist, FLOOR); g.enemies.push(e);
        }
      }
      const targets = g.enemies.filter((e) => e.hp > 0);
      const tgt = targets.length ? targets.reduce((a, b) => Math.abs(a.cx - p.x) < Math.abs(b.cx - p.x) ? a : b) : null;
      let move = 0, wantJump = false;
      if (tgt) {
        const ddx = tgt.cx - p.x, dd = Math.hypot(ddx, tgt.cy - p.y);
        const reach = 40 + tgt.w / 2;
        if (dd > reach) move = Math.sign(ddx); else if (dd < 22 + tgt.w / 2) move = -Math.sign(ddx);
        if (tgt.cy < p.py - 10 && p.vy === 0 && Math.abs(ddx) < 40) wantJump = true;
        // dodge-jump enemy projectiles heading for us
        for (const pr of g.projectiles.list) if (pr.owner === 'enemy' && p.vy === 0 && Math.hypot(pr.x - p.x, pr.y - p.y) < 70 && Math.sign(pr.vx) === Math.sign(p.x - pr.x)) wantJump = true;
      }
      p.iFrames > 0 && p.iFrames--;
      // potions: the SAME for the geared and the bare player (2 in 90 s: Lesser 50 HP early, Healing 100 HP from tier 3; 60 s potion sickness)
      if (healCd > 0) healCd--;
      if (p.hp < p.hpMax * 0.45 && potions > 0 && healCd === 0) { p.hp = Math.min(p.hpMax, p.hp + zone.heal); potions--; healCd = 3600; }
      const knocked = Math.abs(p.vx) > 3.2;
      if (!knocked) p.vx = move * 3; else p.vx *= 0.9;
      if (wantJump && p.vy === 0) jumpHold = 15;
      if (jumpHold > 0) { p.vy = -5.01; jumpHold--; } else p.vy = Math.min(p.vy + 0.4, 10);
      p.px += p.vx; p.py += p.vy;
      if (p.py + 42 >= FLOOR) { p.py = FLOOR - 42; if (p.vy > 0) p.vy = 0; }
      p.ppx = p.px; p.ppy = p.py;
      if (p.px < 40 * 16) p.px = 40 * 16; if (p.px > 560 * 16) p.px = 560 * 16;
      if (g.tick % 120 === 0 && p.hp < p.hpMax) p.hp++;                   // natural regen (potions below)
      if (useCd > 0) useCd--;
      if (tgt && useCd === 0 && Math.hypot(tgt.cx - p.x, tgt.cy - p.y) < 46 + tgt.w / 2) {
        useCd = wp.useTime;
        const crit = Math.random() < 0.04;
        const r = tgt.strike(wp.damage, wp.knockback ?? 3, p.x, `w${tk}`, crit, wp.element ?? null);
        void r;
      }
      for (const e of [...g.enemies]) {
        e.tick(g);
        if (!p.dead && p.iFrames <= 0 && e.hp > 0) for (const hb of e.hitboxes()) {
          if (p.px < hb.x + hb.w && p.px + p.w > hb.x && p.py < hb.y + hb.h && p.py + p.h > hb.y) {
            const raw = e.contactDamage ? e.contactDamage() : e.def.dmg;
            const d = Math.max(1, Math.floor(raw * (0.85 + Math.random() * 0.3) - inv.defense() * 0.5));
            if (p.hurt(d, hb.x + hb.w / 2)) { e.onHitPlayer?.(g); taken += d; src[e.type] = (src[e.type] ?? 0) + d; } break;
          }
        }
      }
      g.projectiles.tick(g);
      for (const e of g.enemies) if (e.hp <= 0 && !e._counted) { e._counted = true; kills++; }
      g.enemies = g.enemies.filter((e) => e.hp > 0 && !e.despawn);
      minHp = Math.min(minHp, p.hp);
      if (p.hp <= 0) return { died: true, at: ticks / 60, taken, kills, minHp: 0, hpMax: zone.hp, src };
      void dodgeFly;
    }
    return { died: false, at: seconds, taken, kills, minHp, hpMax: zone.hp, src };
  });
}

// =====================================================================================================================
const SEEDS = [11, 12, 13, 14, 15];
export const results = {};
for (const z of ZONES) {
  const gear = gearOf(z);
  say(`\n== ${z.id}  (tier ${z.tier}, ${z.hp} HP, ${z.weapon} dmg ${gear.weapon.damage}, defense ${gear.defense}) ==`);
  say('   enemy             pct   hp  dmg def | hits to kill | hits to die (this gear)');
  const rows = rosterTable(z);
  for (const r of rows.slice(0, 8)) {
    const d = r.def;
    say(`   ${r.type.padEnd(17)} ${r.pct.toFixed(0).padStart(3)}% ${String(d.hp).padStart(4)} ${String(d.dmg).padStart(4)} ${String(d.def).padStart(3)} | ${String(Math.ceil(d.hp / hitDmg(gear.weapon, d))).padStart(8)}      | ${String(Math.ceil(z.hp / takeDmg(d, gear.defense))).padStart(5)}`);
  }
  const fair = SEEDS.map((s) => survive(z, { seed: s }));
  const bare = SEEDS.map((s) => survive(z, { seed: s, naked: true }));
  const avg = (a, k) => a.reduce((x, r) => x + r[k], 0) / a.length;
  results[z.id] = { fair, bare };
  say(`   fair  (tier gear): died ${fair.filter((r) => r.died).length}/${fair.length}, damage taken ${avg(fair, 'taken').toFixed(0)}/${z.hp} HP, kills ${avg(fair, 'kills').toFixed(1)}, lowest HP ${avg(fair, 'minHp').toFixed(0)}`);
  { const tot = {}; for (const r of fair) for (const [k, v] of Object.entries(r.src)) tot[k] = (tot[k] ?? 0) + v / fair.length; say('   fair damage by source: ' + Object.entries(tot).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ' ' + v.toFixed(0)).join(', ') + ' | died at ' + fair.map((r) => r.died ? r.at.toFixed(0) + 's' : 'alive').join('/')); }
  say(`   bare  (no armor, wooden sword): died ${bare.filter((r) => r.died).length}/${bare.length}, damage taken ${avg(bare, 'taken').toFixed(0)}, kills ${avg(bare, 'kills').toFixed(1)}, lowest HP ${avg(bare, 'minHp').toFixed(0)}`);
}

// ---- assertions ---------------------------------------------------------------------------------------------------------
for (const z of ZONES) {
  const { fair, bare } = results[z.id];
  const avg = (a, k) => a.reduce((x, r) => x + r[k], 0) / a.length;
  t(`${z.id}: a fair, tier-geared player survives a 90 s night (>= 3/5 runs)`, fair.filter((r) => !r.died).length >= 3);
  t(`${z.id}: ... and it is not a free walk (takes damage)`, avg(fair, 'taken') > 0);
  if (z.tier >= 2) {
    const fairLoss = avg(fair, 'taken') / (avg(fair, 'kills') || 1), bareLoss = avg(bare, 'taken') / (avg(bare, 'kills') || 1);
    t(`${z.id}: no armor + wooden sword struggles (more damage taken per kill, or dies)`, bare.some((r) => r.died) || bareLoss > fairLoss * 1.25);
  }
}
{
  // curve monotonic on the surface ring: the enemy HP the roster throws at you rises with tier (forest < graveyard < desert/snow)
  const avgHp = (z) => rosterTable(z).reduce((s, r) => s + r.def.hp * r.pct / 100, 0);
  const f = avgHp(ZONES[0]), g2 = avgHp(ZONES[1]), s = avgHp(ZONES[3]);
  say(`\nroster avg HP: forest ${f.toFixed(0)}, graveyard ${g2.toFixed(0)}, snow ${s.toFixed(0)}`);
  t('surface ring is a curve: forest roster avg HP < graveyard < snow', f < g2 && g2 < s);
  const avgDmg = (z) => rosterTable(z).reduce((s2, r) => s2 + r.def.dmg * r.pct / 100, 0);
  t('forest roster hits softer than the snow roster', avgDmg(ZONES[0]) < avgDmg(ZONES[3]));
  t('underground < cavern < underworld in average contact damage', avgDmg(ZONES[4]) < avgDmg(ZONES[5]) && avgDmg(ZONES[5]) < avgDmg(ZONES[6]));
}
console.log(`curve selftest: ${pass} passed, ${fail} failed`);
export const curveResult = { pass, fail };
if (process.argv[1] && process.argv[1].endsWith('selftest_curve.mjs')) process.exit(fail ? 1 : 0);
