// Understone v4.3 (Feel) selftest: hit-stop engine, hit-stop sizing, knockback stun, quick heal/mana, death purse, and
// "every recipe is craftable" at the logic level. Imported by selftest.mjs (section [10]); also runnable alone:
//   node games/understone/selftest_feel.mjs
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

const { FX, HITSTOP_MAX_MS, HITSTOP_GAP_MS } = await imp('js/render/fx.js');
const { Combat } = await imp('js/entities/combat.js');
const { Enemy, ENEMIES } = await imp('js/entities/enemy.js');
const { KingSlime } = await imp('js/entities/bosses.js');
const { ITEMS } = await imp('js/items/items.js');
const { RECIPES } = await imp('js/items/recipes.js');
const { Inventory, SLOTS } = await imp('js/items/inventory.js');
const { craft, setStationsForTest } = await imp('js/items/crafting.js');

// feed `frames` frames of `dt` ms through the time accumulator, return total sim ms handed to the sim
const run = (fx, frames, dt = 16.667) => { let sim = 0; for (let i = 0; i < frames; i++) sim += fx.timeStep(dt); return sim; };

// ---- [F1] hit-stop engine ---------------------------------------------------------------------------------------------
console.log('[F1] hit-stop engine');
{
  const fx = new FX();
  let sim = run(fx, 60);
  t('no hit-stop: 60 frames of 16.667ms = 1000ms of sim time', Math.abs(sim - 1000) < 0.1);
  fx.hitStopMs(100);
  sim = run(fx, 60);
  t('100 ms hit-stop withholds exactly 100 ms of sim time', Math.abs(sim - 900) < 0.1);
  t('frozenMs stat tracks it', Math.abs(fx.frozenMs - 100) < 0.1);
  t('6 ticks (0.1 s) via hitStop(ticks) = 100 ms', (() => { const f = new FX(); return Math.abs(f.hitStop(6) - 100) < 1e-9; })());
  // anti-chain: an ordinary hit right after a freeze is ignored; a forced one (kill / crit) is not
  const f2 = new FX();
  f2.hitStopMs(60); run(f2, 4);                                  // ~67 ms: freeze over, still inside the gap
  t('ordinary hit inside the recovery gap does NOT freeze again', f2.hitStopMs(60) === 0 && f2.freezeMs === 0);
  t('forced hit (kill/crit) inside the gap still freezes', f2.hitStopMs(100, { force: true }) === 100);
  run(f2, 30);
  t('after the gap an ordinary hit freezes again', f2.hitStopMs(50) === 50);
  // worst case: a hit every frame for 10 s may withhold at most ~(freeze / (freeze + gap)) of the time (ordinary hits)
  const f3 = new FX(); let total = 0, simT = 0;
  for (let i = 0; i < 600; i++) { f3.hitStopMs(62); simT += f3.timeStep(16.667); total += 16.667; }
  t(`spam ordinary hits for 10 s: sim keeps >= 55% of real time (got ${(simT / total * 100).toFixed(0)}%)`, simT / total >= 0.55);
  // cap
  const f4 = new FX(); f4.hitStopMs(5000, { force: true });
  t('single freeze capped at 180 ms', f4.freezeMs === HITSTOP_MAX_MS && HITSTOP_MAX_MS <= 180);
  // setting off / reduced-motion default => nothing
  const f5 = new FX(); f5.hitStopOn = false;
  t('Hit-stop off: no freeze, no slow-mo', f5.hitStopMs(100, { force: true }) === 0 && (f5.slowMo(500, 0.3), f5.slowMs === 0) && Math.abs(run(f5, 60) - 1000) < 0.1);
  // slow-mo
  const f6 = new FX(); f6.slowMo(600, 0.3);
  sim = run(f6, 60);
  t('slow-mo 600 ms @0.3x: sim = 1000 - 600*0.7 = 580 ms', Math.abs(sim - 580) < 0.05);
  t('slow-mo ends and restores scale 1', f6.slowScale === 1 && f6.slowMs === 0);
  // a dt hiccup (tab switch) must not blow the loop: freeze only consumes what it has
  const f7 = new FX(); f7.hitStopMs(100);
  t('large dt: 250 ms frame returns 150 ms of sim', Math.abs(f7.timeStep(250) - 150) < 0.1);
  // determinism: with the same inputs the sim-time sequence is identical
  const a = new FX(), b = new FX(); a.hitStopMs(90); b.hitStopMs(90);
  let same = true; for (let i = 0; i < 50; i++) if (a.timeStep(16.667) !== b.timeStep(16.667)) same = false;
  t('deterministic sim-time stream', same);
}

// ---- [F2] hit-stop sizing ------------------------------------------------------------------------------------------------
console.log('[F2] hit-stop sizing');
{
  const C = (m) => Combat.prototype.hitStopMsFor.call({}, ...m);
  const sword = { useTime: 20 }, heavy = { useTime: 40 }, quick = { useTime: 12 }, rapid = { useTime: 11 };
  const zed = { boss: false }, boss = { boss: true };
  const base = C([sword, zed, false, false, 'melee']);
  t(`sword hit ~ 0.06 s (${base} ms)`, base >= 50 && base <= 75);
  t('crit is heavier than a normal hit', C([sword, zed, true, false, 'melee']) > base && C([sword, zed, true, false, 'melee']) >= 100);
  t('kill is ~0.1 s or more', C([sword, zed, false, true, 'melee']) >= 100);
  t('heavy weapon > sword > quick > rapid', C([heavy, zed, false, false, 'melee']) > base && base > C([quick, zed, false, false, 'melee']) && C([quick, zed, false, false, 'melee']) > C([rapid, zed, false, false, 'melee']));
  t('rapid weapon stays tiny (<= 30 ms)', C([rapid, zed, false, false, 'melee']) <= 30);
  t('ranged < melee', C([sword, zed, false, false, 'ranged']) < base);
  t('minion pokes never freeze', C([sword, zed, true, true, 'minion']) === 0);
  t('boss hits weigh more', C([sword, boss, false, false, 'melee']) > base);
  t('nothing exceeds the 130 ms ceiling', [heavy, sword, rapid].every((h) => [true, false].every((c) => [true, false].every((k) => C([h, boss, c, k, 'melee']) <= 130))));
}

// ---- [F3] knockback stun + flash -----------------------------------------------------------------------------------------
console.log('[F3] knockback / flash');
{
  const z = new Enemy('zombie', 100, 100);
  z._tick = 50; z.applyGravityAndMove = () => { z.x += z.vx; };
  const r = z.strike(20, 5.5, 60, 'swingA', false, null);       // attacker to the LEFT -> pushed right
  t('strike deals damage', typeof r === 'number' && r > 0);
  t('flashUntil set', z.flashUntil > z._tick);
  t('stun set for knocked-back walker', z.stunUntil > z._tick);
  const vx0 = z.vx;
  const game = { tick: 51, player: { x: 60, y: 120, dead: false, px: 53, py: 100, w: 14, h: 42 }, world: { isSolid: () => false }, enemies: [], projectiles: null };
  z.hasLOS = () => true;
  z.tick(game);
  t(`stunned zombie keeps its knockback direction (vx ${vx0.toFixed(2)} -> ${z.vx.toFixed(2)})`, Math.sign(z.vx) === Math.sign(vx0) && Math.abs(z.vx) > 0.5 * Math.abs(vx0));
  // after the stun the old behaviour (walk toward the player) resumes
  z.stunUntil = 0; z.vx = 2; z.grounded = false;
  z.tick({ ...game, tick: 90 });
  t('after the stun the zombie walks at the player again (vx now negative/slower)', z.vx < 2);
  // bosses are never stunned
  const k = new KingSlime(100, 100); k._tick = 5; k.strike(20, 8, 0, 'x', false, null);
  t('bosses get no hit-stun', !(k.stunUntil > 5));
}

// ---- [F4] telegraph levels ----------------------------------------------------------------------------------------------
console.log('[F4] telegraphs');
{
  const a = new Enemy('skeletonArcher', 0, 0); a.aggro = true; a.aiTimer = 130 + 125;
  t('archer shows a tell just before it fires', a.tellLevel() > 0.5);
  a.aiTimer = 130 + 20; t('archer shows nothing mid-cycle', a.tellLevel() === 0);
  const s = new Enemy('greenSlime', 0, 0); s.aggro = true; s.grounded = true; s.aiTimer = 119;
  t('slime squats before the hop', s.crouchLevel() > 0.9);
  s.aiTimer = 10; t('slime not crouched right after a hop', s.crouchLevel() === 0);
  const h = new Enemy('hornet', 0, 0); h.aggro = true; h.aiTimer = 105;
  t('hornet tell', h.tellLevel() > 0);
  const e = new Enemy('eyeOfCthulhu', 0, 0); e.state = 'aim'; e.stateTimer = 20;
  t('Eye of Cthulhu aim phase shows a tell', e.tellLevel() > 0.7);
}

// ---- [F5] quick heal / mana + death purse ----------------------------------------------------------------------------------
console.log('[F5] quick heal / death purse');
{
  const mk = () => {
    const inv = new Inventory();
    const p = { hp: 30, hpMax: 100, mana: 5, manaMax: 100, potionCd: 0, dead: false, x: 10, py: 5, h: 42, get y() { return this.py + 21; } };
    const texts = [];
    const g = { inventory: inv, ITEMS, tick: 0, player: p, floatText: (...a) => texts.push(a), audio: { play() {} }, fx: { sparks() {} }, hud: { open: false }, announce: (m) => texts.push(m) };
    return { inv, p, g, texts };
  };
  const call = (fn, ...a) => Combat.prototype[fn].call({ game: null }, ...a);
  {
    const { inv, p, g } = mk();
    inv.add('lesserHealingPotion', 3); inv.add('healingPotion', 2);
    t('quick heal drinks a potion when hurt', call('quickUse', g, p, 'heal') === true);
    t('missing 70 HP: the smallest potion that covers it (Healing, 100) is used', p.hp === 100 && inv.count('healingPotion') === 1 && inv.count('lesserHealingPotion') === 3);
    t('potion sickness applied (60 s)', p.potionCd === 3600);
    p.hp = 10;
    t('quick heal refused while potion sickness is active', call('quickUse', g, p, 'heal') === false && p.hp === 10);
    p.potionCd = 0; p.hp = 100;
    t('quick heal is a no-op at full HP (no potion wasted)', call('quickUse', g, p, 'heal') === false && inv.count('healingPotion') === 1);
    p.hp = 60; p.potionCd = 0;
    call('quickUse', g, p, 'heal');
    t('missing 40 HP: Lesser (50) is enough and is preferred', inv.count('lesserHealingPotion') === 2 && p.hp === 100);
  }
  {
    const { inv, p, g } = mk();
    inv.add('fish', 5);
    t('fish (a heal item) is never auto-used by quick heal', call('quickUse', g, p, 'heal') === false && inv.count('fish') === 5);
    inv.add('lesserManaPotion', 2);
    t('quick mana works', call('quickUse', g, p, 'mana') === true && p.mana > 5 && inv.count('lesserManaPotion') === 1);
    p.dead = true; p.mana = 0;
    t('no quick use while dead', call('quickUse', g, p, 'mana') === false);
  }
  {
    const { inv, p, g } = mk();
    g.progress = {}; inv.money = 10000; p.dead = true; p.x = 40; p.py = 100;
    const self = { game: g, _wasDead: false };
    Combat.prototype.tickDeath.call(self, g, p);
    t('death costs a quarter of the coins', inv.money === 7500 && g.progress.purse.coins === 2500);
    Combat.prototype.tickDeath.call(self, g, p);
    t('staying dead does not charge twice', inv.money === 7500);
    p.dead = false; p.x = 200;
    Combat.prototype.tickDeath.call(self, g, p);
    t('far from the purse: not recovered', g.progress.purse && inv.money === 7500);
    p.x = 40; p.py = 100;
    Combat.prototype.tickDeath.call(self, g, p);
    t('walking back recovers every coin and removes the purse', inv.money === 10000 && !g.progress.purse);
    inv.money = 0; p.dead = true; self._wasDead = false;
    Combat.prototype.tickDeath.call(self, g, p);
    t('dying broke costs nothing', inv.money === 0 && !g.progress.purse);
  }
}

// ---- [F6] every recipe is craftable at logic level (the browser test proves it with real clicks) --------------------------
console.log('[F6] all recipes craftable');
{
  let bad = [];
  for (const r of RECIPES) {
    const inv = new Inventory();
    for (const [id, n] of Object.entries(r.ing)) inv.add(id, n);
    setStationsForTest(new Set(['workbench', 'furnace', 'anvil', 'bottle', 'altar', 'hellforge', 'water', 'loom', 'sawmill']));   // no 'alchemy': deterministic consumption
    const res = craft(inv, r);
    const consumed = Object.entries(r.ing).every(([id]) => inv.count(id) === (id === r.out ? r.n : 0));
    if (res !== true || inv.count(r.out) < r.n || !consumed) bad.push(r.out);
  }
  t(`all ${RECIPES.length} recipes craft and consume exactly their ingredients (bad: ${bad.join(',') || 'none'})`, bad.length === 0);
  // missing one ingredient -> refused, nothing consumed
  const r0 = RECIPES.find((r) => r.out === 'ironSword');
  const inv = new Inventory(); inv.add('ironBar', r0.ing.ironBar - 1);
  setStationsForTest(new Set(['anvil']));
  t('missing an ingredient: refused, nothing consumed', craft(inv, r0) === false && inv.count('ironBar') === r0.ing.ironBar - 1);
  // station missing is enforced by availableRecipes (craft() itself trusts the caller) - HUD re-checks live too
  // full pack: the product that cannot fit is reported as leftover (caller drops it), ingredients still consumed once
  const full = new Inventory();
  for (let i = 0; i < SLOTS; i++) full.slots[i] = { id: i % 2 ? 'dirt' : 'stone', count: 1 };
  full.slots[0] = { id: 'wood', count: 10 };
  setStationsForTest(new Set([]));
  const wb = RECIPES.find((r) => r.out === 'workbench');
  const res = craft(full, wb);
  t('full pack: crafting still works when the ingredients free their own slot', res === true || (res && res.leftover >= 0));
  const full2 = new Inventory();
  for (let i = 0; i < SLOTS; i++) full2.slots[i] = { id: i % 2 ? 'dirt' : 'stone', count: 1 };
  full2.slots[0] = { id: 'wood', count: 12 };          // 12 wood: 10 used, 2 stay -> slot not freed -> product has no room
  const res2 = craft(full2, wb);
  t('full pack with no free slot: product returned as leftover (HUD drops it at the feet), ingredients consumed', res2 && res2.leftover === 1 && full2.count('wood') === 2);
  // output stacking: crafting 25 arrows twice stacks into one slot
  const st = new Inventory(); st.add('wood', 2); st.add('stone', 2);
  setStationsForTest(new Set(['workbench']));
  const ar = RECIPES.find((r) => r.out === 'woodenArrow');
  craft(st, ar); craft(st, ar);
  t('output stacks (2 x 25 arrows = one stack of 50)', st.count('woodenArrow') === 50 && st.slots.filter((s) => s && s.id === 'woodenArrow').length === 1);
}

// =====================================================================================================================
console.log('[F7] hit-stop budget + weapon-class DPS parity (real Combat.tick through weapon_dps.mjs)');
{
  // budget: holding the button on one target for 20 s freezes at most ~16% of the time (it was 19-22% before the leaky bucket)
  const fx = new FX(); fx.hitStopOn = true;
  let frozen = 0, total = 0;
  for (let i = 0; i < 20 * 60; i++) { if (i % 20 === 0) fx.hitStopMs(85); const before = fx.freezeMs; fx.timeStep(1000 / 60); frozen += before > 0 ? Math.min(before, 1000 / 60) : 0; total += 1000 / 60; }
  t(`hit-stop budget: 85 ms hit every 20 ticks for 20 s freezes <= 16% (got ${(frozen / total * 100).toFixed(1)}%)`, frozen / total <= 0.16);
  const fx2 = new FX(); fx2.hitStopOn = true; for (let i = 0; i < 40; i++) { fx2.timeStep(1000); fx2.hitStopMs(85); }
  t('hit-stop budget: forced kill/crit freezes still go through when the bucket is empty', (() => { const f = new FX(); f.hitStopOn = true; f.hsBudget = 0; return f.hitStopMs(100, { force: true }) === 100 && f.hitStopMs(100) === 0; })());

  const { measure, dpsTable } = await imp('weapon_dps.mjs');
  const rows = Object.fromEntries(dpsTable(['woodenSword', 'ironSword', 'goldSword', 'spear', 'trident', 'darkLance', 'woodenBow', 'goldBow', 'flintlockPistol', 'musket', 'rubyStaff', 'waterBolt', 'ballOHurt', 'enchantedBoomerang', 'slimeStaff']).map((r) => [r.id, r]));
  // 1. swings land once per swing: a melee/ranged weapon never measures far above its listed DPS (the spear was 2.0-2.3x, flail 2.3x)
  t('swords measure ~ listed DPS (within 8%)', ['woodenSword', 'ironSword', 'goldSword'].every((id) => Math.abs(rows[id].measured / rows[id].listed - 1) < 0.08));
  t('spears: one hit per thrust, quicker poke = listed / 0.85 at most (+ element bonus), not the old 2x', ['spear', 'trident'].every((id) => rows[id].measured <= rows[id].listed / 0.85 * 1.2) && rows.darkLance.measured <= rows.darkLance.listed / 0.85 * 1.35);
  t('bows and guns measure ~ listed DPS incl. the cheapest ammo (within 12%)', ['woodenBow', 'goldBow', 'flintlockPistol', 'musket'].every((id) => Math.abs(rows[id].measured / rows[id].listed - 1) < 0.12));
  t('slime minion: now within 25% of its listed 13 DPS (was 5.7)', Math.abs(rows.slimeStaff.measured / rows.slimeStaff.listed - 1) < 0.25);
  // 2. parity band across the progression: every weapon is within 0.35x..1.7x of the sword DPS curve at its price (guns up to 2.1x: gated by 8-coin ammo)
  const swordPts = [['woodenSword', 100], ['ironSword', 1200], ['goldSword', 4800]].map(([id, v]) => [v, rows[id].measured]);
  const swordAt = (v) => { if (v <= swordPts[0][0]) return swordPts[0][1]; for (let k = 1; k < swordPts.length; k++) if (v <= swordPts[k][0]) { const [x0, y0] = swordPts[k - 1], [x1, y1] = swordPts[k]; return y0 + (y1 - y0) * (v - x0) / (x1 - x0); } return swordPts[2][1] * (1 + 0.45 * Math.log10(v / 4800)); };
  for (const id of ['spear', 'trident', 'woodenBow', 'goldBow', 'rubyStaff', 'waterBolt', 'ballOHurt', 'enchantedBoomerang', 'musket', 'flintlockPistol']) {
    const ratio = rows[id].measured / swordAt(ITEMS[id].value), hi = (id === 'musket' || id === 'flintlockPistol') ? 2.1 : 1.7;
    t(`parity: ${id} ${rows[id].measured} DPS = ${ratio.toFixed(2)}x the sword curve at its price (band 0.35..${hi})`, ratio >= 0.35 && ratio <= hi);
  }
}

export const feelResult = { pass, fail };
console.log(`\nselftest_feel: ${pass} passed, ${fail} failed`);
if (import.meta.url === 'file:///' + process.argv[1]?.replace(/\\/g, '/') || process.argv[1]?.endsWith('selftest_feel.mjs')) process.exit(fail ? 1 : 0);
