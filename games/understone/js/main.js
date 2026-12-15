// Understone — boot + fixed-timestep game loop.
// Physics runs at 60 ticks/sec (Terraria-accurate); rendering is decoupled with interpolation.

import { NEW_WORLD_START_TICK } from './config.js';

export const TPS = 60;
export const TICK_MS = 1000 / TPS;
const MAX_CATCHUP_TICKS = 5; // spiral-of-death guard when tab was backgrounded

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d', { alpha: false });

// Menu-button styling lives in the document head (NOT inside the title-screen div): the in-game
// pause menu reuses .us-menu-btn but outlives the title DOM, so scoping this to the title left the
// pause buttons (Resume, Save…) unstyled — black text on the dark overlay, effectively invisible.
{
  const s = document.createElement('style');
  s.textContent = `
    .us-menu-btn { padding:10px 34px;margin:7px;border:2px solid #3a415c;border-radius:8px;color:#e8e8f0;
      font-size:17px;cursor:pointer;background:rgba(20,24,40,0.85);min-width:220px;text-align:center;
      transition: all .15s; user-select:none; }
    .us-menu-btn:hover { border-color:#e8d9a0;color:#e8d9a0;box-shadow:0 0 12px rgba(232,217,160,.3); }
    .us-menu-btn.disabled { opacity:.35;cursor:default;pointer-events:none; }`;
  document.head.appendChild(s);
}

// Horizontal-mirror a sprite once and cache it. Used for the axe, whose icon art is drawn
// blade-on-the-left: mirroring the SPRITE (rather than flipping the canvas X during the swing)
// points the blade forward WITHOUT reversing the swing rotation the way a scale(-1) would.
const _hflipCache = new WeakMap();
function hflipSprite(img) {
  if (!img) return img;
  let f = _hflipCache.get(img);
  if (!f) {
    f = document.createElement('canvas');
    f.width = img.width; f.height = img.height;
    const fc = f.getContext('2d');
    fc.imageSmoothingEnabled = false;
    fc.translate(img.width, 0); fc.scale(-1, 1);
    fc.drawImage(img, 0, 0);
    _hflipCache.set(img, f);
  }
  return f;
}

// Rotate a sprite's PIXELS once (cached), expanding the canvas so nothing clips. Used to normalise
// a DIAGONAL weapon icon (e.g. the sword, drawn blade-↗) to point straight UP, so the held-render's
// rotate()+facing-mirror behaves the same as it does for the vertical pickaxe/axe (otherwise the
// diagonal flips under scale(-1) and the sword renders upside-down when facing left).
const _rotCache = new WeakMap();
function rotateSprite(img, rad) {
  if (!img || !rad) return img;
  let byRad = _rotCache.get(img);
  if (!byRad) { byRad = new Map(); _rotCache.set(img, byRad); }
  let f = byRad.get(rad);
  if (!f) {
    const w = img.width, h = img.height, d = Math.ceil(Math.hypot(w, h));
    f = document.createElement('canvas');
    f.width = d; f.height = d;
    const fc = f.getContext('2d');
    fc.imageSmoothingEnabled = false;
    fc.translate(d / 2, d / 2);
    fc.rotate(rad);
    fc.drawImage(img, -w / 2, -h / 2);
    byRad.set(rad, f);
  }
  return f;
}

// Material tint for procedurally-drawn tool sprites (wood tools have no bespoke PNG). Kept
// distinct so wood reads as WOOD (brown), not copper (orange). Mirrors hud.js's inventory map.
const MAT_TINT = { wood: '#8a5e34', copper: '#d47a30', iron: '#c2c6cf', silver: '#e2e7ef', gold: '#ffd24a', shadow: '#8a6ab0', molten: '#ff7a3c', nightmare: '#b06adf', jungle: '#7aa83a', ranger: '#5a8a4a' };
function matTint(id) { const m = Object.keys(MAT_TINT).find((k) => (id || '').startsWith(k)); return MAT_TINT[m] ?? '#c9ccd8'; }

// ---- canvas size + zoom ------------------------------------------------------------------------
// Zoom is stored in CSS pixels per world pixel and multiplied by the device-pixel ratio, so a tile looks the same
// physical size on a 1x monitor, a 2x laptop and a phone. (It used to be a raw device-pixel zoom of 2, which drew
// every tile at HALF size on any hi-DPI screen.)
const ZOOM_KEY = 'understone.zoom.v1';
const MIN_ZOOM = 1.0, MAX_ZOOM = 6.0;
const clampZoom = (z) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
let userZoom = (() => { try { const v = parseFloat(localStorage.getItem(ZOOM_KEY)); return v > 0 ? clampZoom(v) : null; } catch (_) { return null; } })();
const dprNow = () => Math.min(window.devicePixelRatio || 1, 2);
// phones: pick the zoom that shows ~26 tiles across in landscape / ~15 in portrait, so tiles are finger-sized
function autoZoom() {
  const vw = window.innerWidth, vh = window.innerHeight;
  if (Math.min(vw, vh) >= 600) return 2;
  return Math.max(1.5, Math.min(2.6, vw / ((vw > vh ? 26 : 15) * 16)));
}
function fitCanvas() {
  const dpr = dprNow();
  canvas.width = Math.max(1, Math.floor(window.innerWidth * dpr));
  canvas.height = Math.max(1, Math.floor(window.innerHeight * dpr));
  if (game.camera) game.camera.zoom = (userZoom ?? autoZoom()) * dpr;
}
window.addEventListener('resize', fitCanvas);
window.addEventListener('orientationchange', () => setTimeout(fitCanvas, 120));

const bootFill = document.getElementById('boot-fill');
const bootMsg = document.getElementById('boot-msg');
export function bootProgress(frac, msg) {
  if (bootFill) bootFill.style.width = `${Math.round(frac * 100)}%`;
  if (bootMsg && msg) bootMsg.textContent = msg;
}
export function bootDone() {
  const boot = document.getElementById('boot');
  if (!boot) return;
  boot.style.opacity = '0';
  setTimeout(() => boot.remove(), 450);
}

// --- game state registry (filled in by systems as they come online) ---
export const game = {
  canvas, ctx,
  tick: 0,           // world ticks elapsed
  updaters: [],      // fn(game) called once per tick, in order
  renderers: [],     // fn(game, alpha) called once per frame, in order
  paused: false,
};

game.getZoom = () => userZoom ?? autoZoom();
game.setZoom = (z, persist = true) => {
  userZoom = clampZoom(z);
  if (game.camera) game.camera.zoom = userZoom * dprNow();
  if (persist) { try { localStorage.setItem(ZOOM_KEY, userZoom.toFixed(3)); } catch (_) { /* ignore */ } }
};
fitCanvas();

// ---- error containment ----------------------------------------------------------------------------
// One throwing system must never freeze the whole game (an exception in an updater used to skip the remaining
// updaters AND consumeTick(), leaving keys stuck; one in a renderer blanked everything drawn after it).
const errCount = new Map();
function guarded(fn, label, g, a) {
  try { fn(g, a); }
  catch (e) {
    const n = (errCount.get(label) ?? 0) + 1; errCount.set(label, n);
    if (n === 1 || n === 100) console.error(`[understone] ${label} threw (x${n})`, e);
    if (n === 1) game.announce?.('A game system hit an error — your world is safe.');
  }
}

let acc = 0;
let last = performance.now();
let fpsFrames = 0, fpsLast = last;
game.fps = 0;
function frame(now) {
  requestAnimationFrame(frame);
  fpsFrames++;
  if (now - fpsLast >= 500) { game.fps = Math.round((fpsFrames * 1000) / (now - fpsLast)); fpsFrames = 0; fpsLast = now; }
  const dt = Math.min(now - last, 250);   // a backgrounded tab must not bank seconds of hit-stop/slow-mo bookkeeping
  last = now;
  // v4.3 hit-stop / slow-mo: the FX engine converts real elapsed time into SIM time (0 while frozen, <1 in slow-mo). The sim
  // below is still the same fixed 60 Hz stepper, so it stays deterministic; the render (and WebAudio) keep running at full rate
  // and the interpolation alpha simply holds while frozen (no shimmer).
  acc += game.paused || !game.fx ? dt : game.fx.timeStep(dt);
  let ticks = 0;
  while (acc >= TICK_MS && ticks < MAX_CATCHUP_TICKS) {
    if (!game.paused) {
      const U = game.updaters;
      for (let i = 0; i < U.length; i++) guarded(U[i], 'updater#' + i, game);
      game.tick++;
    }
    acc -= TICK_MS;
    ticks++;
  }
  if (ticks === MAX_CATCHUP_TICKS) acc = 0; // drop backlog rather than freeze
  const alpha = acc / TICK_MS; // interpolation factor for renderers
  const R = game.renderers;
  for (let i = 0; i < R.length; i++) guarded(R[i], 'renderer#' + i, game, alpha);
}

// paint hint that cannot hang: RAF when visible, timeout fallback when the tab is hidden
const paintBreak = () => new Promise((r) => { const t = setTimeout(r, 60); requestAnimationFrame(() => { clearTimeout(t); r(); }); });

async function boot() {
  bootProgress(0.05, 'Waking the world…');
  const [{ initInput, consumeTick }, { World, TILES, T, W_ }, { generateWorld }, { Camera }, { Background }, { TileRenderer }, { Player }] =
    await Promise.all([
      import('./core/input.js'),
      import('./world/world.js'),
      import('./world/worldgen.js'),
      import('./render/camera.js'),
      import('./render/background.js'),
      import('./render/renderer.js'),
      import('./entities/player.js'),
    ]);
  const { Lighting } = await import('./world/lighting.js');
  const { Liquids } = await import('./world/liquids.js');
  const [{ ITEMS, STARTER_ITEMS }, { Inventory }, { Drops }, { HUD }, inputMod] = await Promise.all([
    import('./items/items.js'),
    import('./items/inventory.js'),
    import('./entities/drops.js'),
    import('./ui/hud.js'),
    import('./core/input.js'),
  ]);
  const [{ Spawner }, { Projectiles }, { Combat }, { summonBossFactory }, { loadAssets, makeTileDrawer, makeWallDrawer, itemIcon, toolFallbackSprite, arcSprite, character }] = await Promise.all([
    import('./entities/spawner.js'),
    import('./entities/projectile.js'),
    import('./entities/combat.js'),
    import('./entities/bosses.js'),
    import('./core/assets.js'),
  ]);

  const [{ Chests }, { FallingTiles }, saveMod] = await Promise.all([
    import('./items/chests.js'),
    import('./world/falling.js'),
    import('./core/save.js'),
  ]);
  game.save = saveMod;
  const { loadSettings, saveSettings, loadBinds, buildSettings, prefersReducedMotion } = await import('./ui/settings.js');
  loadBinds(inputMod.binds);          // player's remapped keys (persisted separately from settings)
  const SETTINGS = loadSettings();
  game.settings = game.settings || {};
  const persistSettings = () => saveSettings(SETTINGS);

  initInput(canvas);
  const world = new World();
  game.world = world;

  bootProgress(0.5, 'Painting the world…');
  const assets = await loadAssets();
  game.assets = assets;

  const camera = new Camera(world, canvas);
  game.camera = camera;
  fitCanvas();                         // applies the saved / device-appropriate zoom now that a camera exists
  const background = new Background(world, camera, assets);
  const tileRenderer = new TileRenderer(world);
  tileRenderer.drawTileHook = makeTileDrawer(world, assets);
  tileRenderer.drawWallHook = makeWallDrawer(assets);
  game.tileRenderer = tileRenderer;

  const player = new Player(world);
  game.player = player;
  game.T = T; game.TILES = TILES;
  camera.follow(player);
  window.__US__ = game; // debug/verification handle (same convention as __FFG_GAME__)

  const chests = new Chests(world);
  world.chests = chests;
  const falling = new FallingTiles(world);
  game.falling = falling;

  // inventory / drops / HUD must exist before loadGame can restore into them
  const inventory = new Inventory();
  game.inventory = inventory;
  const drops = new Drops(world);
  game.drops = drops;
  const hud = new HUD(game, player, inventory);
  game.hud = hud;
  game.openChest = (tx, ty) => hud.openChest(tx, ty);

  // ---- title menu: New World / Continue -------------------------------------------
  bootProgress(1, 'Ready');
  bootDone();
  const { AudioEngine } = await import('./core/audio.js');
  const audio = new AudioEngine();
  game.audio = audio;
  const applyAudio = () => {
    const m = SETTINGS.master ?? 1;
    const music = (SETTINGS.music ?? 0.35) * m, sfx = (SETTINGS.sfx ?? 0.7) * m;
    audio.musicVolume = music; if (audio.musicGain) audio.musicGain.gain.value = music;
    audio.sfxVolume = sfx; if (audio.sfxGain) audio.sfxGain.gain.value = sfx;
  };
  applyAudio();
  const WS = await import('./world/world.js').then((m) => m.WORLD_SIZES);
  const pick = await showTitle(saveMod.hasSave(), { audio, SETTINGS, buildSettings, binds: inputMod.binds, applyAudio, sizes: WS, saveSettings: persistSettings });
  const choice = pick.choice;
  const bootEl2 = document.createElement('div');   // re-show a mini progress line
  bootEl2.id = 'genmsg';
  bootEl2.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(10,10,18,0.85);color:#cfd6e6;font:16px Segoe UI;z-index:90;';
  bootEl2.textContent = 'Shaping the world…';
  document.body.appendChild(bootEl2);
  await paintBreak();
  await paintBreak();

  const liquids = new Liquids(world);
  game.liquids = liquids;

  const { NPCManager, NPC } = await import('./entities/npc.js');
  const npcs = new NPCManager(game);
  game.npcs = npcs;
  game.npcInteract = (tx, ty) => npcs.interactAt(tx, ty);

  // Continue: a save that cannot be read (corrupt JSON, truncated, a world size from an older build) must NEVER silently
  // destroy the player's world. Keep the raw text under a backup key and say so; only then start fresh.
  let loadedFromSave = false, loadNotice = null;
  if (choice === 'continue') {
    try { loadedFromSave = !!saveMod.loadGame(game); }
    catch (e) { console.error('[understone] loadGame threw', e); loadedFromSave = false; }
    if (!loadedFromSave) {
      // core/save.js has already stashed the unreadable text as a backup key (best effort); just tell the player
      loadNotice = 'Your saved world could not be read (a backup copy was kept). Started a new world.';
      // loadGame may have half-restored state: put the player/inventory back to blank before the fresh start
      inventory.slots.fill(null); for (const k of Object.keys(inventory.armor)) inventory.armor[k] = null; inventory.accessories.fill(null);
      inventory.hands = { mainhand: null, offhand: null }; inventory.selected = 0; inventory.money = 0;
      game.tick = 0;
    }
  }
  if (loadedFromSave) {
    // world restored from save; restore town NPCs
    for (const rec of game._savedNpcs ?? []) {
      const n = new NPC(rec.type, rec.x + 9, rec.y + 40);   // +9/+40 undo the NPC ctor offset so x/y round-trip exactly (no per-save drift)
      n.homeX = rec.homeX ?? rec.x;
      npcs.npcs.push(n);
    }
    if (!npcs.npcs.some(n => n.type === 'guide')) npcs.spawnGuide();
  } else {
    // fresh world: clear any prior save so autosave/Continue reflect THIS world, not a stale one
    // world-size / seed picked on the title screen (core/save.js adopts the SAVE's own size on Continue)
    if (WS && pick.size && WS[pick.size] && (WS[pick.size].w !== world.w)) world.resize(WS[pick.size].w, WS[pick.size].h);
    if (pick.seed != null) world.seed = pick.seed;
    saveMod.deleteSave();     // (an unreadable save was already stashed as a backup by core/save.js before it returned false)
    await new Promise((r) => setTimeout(r, 0));
    generateWorld(world, (f, msg) => { bootEl2.textContent = `${msg ?? 'Shaping the world…'} ${Math.round(f * 100)}%`; });
    game.tick = NEW_WORLD_START_TICK;              // start in the morning: tick 0 is pitch-dark dawn (light 0.08) — a black first minute
    chests.seedWorldLoot();
    player.respawn();
    for (const [id, n] of STARTER_ITEMS) inventory.add(id, n);
    npcs.spawnGuide();
    // settlement residents (underground miners, far-outpost wizard)
    for (const rec of world.townNpcs ?? []) {
      const n = new NPC(rec.type, rec.x + 9, rec.y + 40);   // +9/+40 undo the NPC ctor offset so x/y round-trip exactly (no per-save drift)
      n.homeX = rec.x;
      npcs.npcs.push(n);
    }
  }
  liquids.settleAll();
  camera.x = player.x; camera.y = player.y; camera.px = camera.x; camera.py = camera.y;
  bootEl2.remove();

  // dug tiles → world drops
  player.onDig.push((tx, ty, info, extra) => {
    if (extra?.wall) { if (ITEMS[info.name]) drops.spawnFromTile(tx, ty, info.name, 1); return; }   // v4.2: a hammered-off background wall gives its item back
    if (extra?.wood) {
      drops.spawnFromTile(tx, ty, 'wood', extra.wood);
      if (Math.random() < 0.5) drops.spawnFromTile(tx, ty, 'acorn', 1 + (Math.random() < 0.3 ? 1 : 0));
      return;
    }
    if (info.name === 'pot') {
      const roll = Math.random();
      if (roll < 0.4) inventory.money += 30 + (Math.random() * 120) | 0;
      else if (roll < 0.65) drops.spawnFromTile(tx, ty, 'torch', 3 + (Math.random() * 5) | 0);
      else if (roll < 0.85) drops.spawnFromTile(tx, ty, 'woodenArrow', 8 + (Math.random() * 12) | 0);
      else drops.spawnFromTile(tx, ty, 'bomb', 1 + (Math.random() * 3) | 0);
      return;
    }
    if (info.drops && ITEMS[info.drops]) drops.spawnFromTile(tx, ty, info.drops, 1);
  });

  // held item adapter: inventory slot → the shape player.updateTool expects
  const syncHeld = () => {
    const def = inventory.heldDef();
    if (!def) { player.heldItem = null; return; }
    const cb = inventory.classBonus();
    const isMelee = ['sword', 'shortsword', 'spear', 'flail', 'boomerang'].includes(def.weapon);
    let dmgMult = isMelee ? cb.meleeDmg : def.weapon === 'bow' ? cb.rangedDmg : def.weapon === 'magic' ? cb.magicDmg : 1;
    // reforge modifier (Blacksmith): stored on the STACK, persists in saves
    const mod = inventory.held()?.mod;
    let speedMult = isMelee ? cb.meleeSpeed : 1;
    if (mod) {
      dmgMult *= mod.dmg ?? 1;
      speedMult *= mod.speed ?? 1;
    }
    player.heldItem = {
      name: mod ? `${mod.name} ${def.name}` : def.name,
      critBonus: (mod?.crit ?? 0) + inventory.accessoryEffects().critBonus,
      type: def.tool ?? def.type,
      pickPower: def.pickPower, axePower: def.axePower, hammerPower: def.hammerPower,
      useTime: Math.max(6, Math.round((def.useTime ?? 20) * speedMult)),
      damage: def.damage != null ? Math.round(def.damage * dmgMult) : def.damage,
      knockback: def.knockback != null ? def.knockback * (mod?.kb ?? 1) : def.knockback,
      placeTile: def.placeTile != null ? T[def.placeTile] : null,
      placeWall: def.placeWall != null ? W_[def.placeWall] : null,
      use: def.use, boss: def.boss, weapon: def.weapon, ammo: def.ammo,
      element: def.element ?? null, proc: def.proc ?? null,
      mana: def.mana != null && def.type !== 'consumable' ? Math.max(1, Math.round(def.mana * cb.manaCost)) : def.mana,
      heal: def.heal, bolt: def.bolt, blastTiles: def.blastTiles, fuse: def.fuse,
      consume: (def.type === 'block' || def.type === 'wall' || def.type === 'consumable' || def.type === 'summon')
        ? () => inventory.consumeHeld(1) : null,
    };
  };

  game.updaters.push(() => {
    // hotbar selection: number keys (mouse wheel is dedicated to camera zoom — see wheel handler)
    const hb = inputMod.hotbarPressed();
    if (hb >= 0) { inventory.selected = hb; inventory.changed(); }
    // don't trigger panel keys while typing in the recipe search box
    const typing = document.activeElement && document.activeElement.id === 'us-search';
    if (!typing) {
      if (inputMod.wasPressed('inventory')) hud.toggle();
      else if (inputMod.wasPressed('crafting')) hud.toggle();   // just open the panel — don't auto-focus the recipe search
    }
    syncHeld();
  });
  // ---- combat: enemies, spawner, projectiles, bosses ----------------------------
  game.enemies = [];
  game.ITEMS = ITEMS;
  game.bloodMoon = false;
  const spawner = new Spawner(world, game.enemies);
  const projectiles = new Projectiles(world);
  game.projectiles = projectiles;
  const combat = new Combat(game);
  game.combat = combat;
  game.summonBoss = summonBossFactory(game);
  player.getDefense = () => inventory.defense();

  // ---- fx: particles, hit-stop, screenshake ---------------------------------------
  const { FX } = await import('./render/fx.js');
  const fx = new FX();
  game.fx = fx;
  game.updaters.push(() => {
    fx.update();
    // ambient flames on visible torches / furnaces / hellforges
    if (!fx.throttled() && game.tick % 2 === 0) {
      const [x0, y0, x1, y1] = camera.visibleTileRange(1, 0);
      let emitted = 0;
      for (let ty = y0; ty <= y1 && emitted < 14; ty++) {
        for (let tx = x0; tx <= x1 && emitted < 14; tx++) {
          const id = world.tiles[ty * world.w + tx];
          if (id === T.torch) { fx.fire(tx * 16 + 8, ty * 16 + 4, 1, 22); emitted++; }
          else if (id === T.campfire) { fx.fire(tx * 16 + 8, ty * 16 + 6, 2, 26); emitted++; }
          else if (id === T.candle && (game.tick & 2)) { fx.fire(tx * 16 + 8, ty * 16 + 3, 1, 12); emitted++; }
          else if (id === T.furnace || id === T.hellforge) { if (Math.random() < 0.5) { fx.fire(tx * 16 + 8, ty * 16 + 11, 1, 16); emitted++; } }
        }
      }
    }
  });
  game.renderers.push((g, alpha) => {
    let [sx, sy] = game.settings?.screenShake === false ? [0, 0] : fx.shakeOffset();
    if (fx.freezeMs > 0 && game.settings?.screenShake !== false) { sx += (Math.random() < 0.5 ? -2 : 2); sy += (Math.random() < 0.5 ? -1 : 0); }   // v4.3: the frozen frame trembles (impact vibration)
    camera.shakeX = sx; camera.shakeY = sy;
  });

  // ---- audio ---------------------------------------------------------------------
  player.onDig.push((tx, ty, info, extra) => {
    if (extra?.wood) audio.play('chop', { volume: 0.9 });
    else audio.play(`dig${(Math.random() * 3) | 0}`, { volume: 0.8 });
    fx.digDust(tx * 16 + 8, ty * 16 + 8, info.color && info.color !== 'transparent' ? info.color : '#9a7a5a');
  });
  player.onHurt.push((dmg) => {          // v4.3: being hit scales with how hard (fraction of max HP); only BIG hits freeze, and only briefly
    const frac = dmg / Math.max(1, player.hpMax);
    fx.addTrauma(Math.min(0.8, 0.25 + frac * 1.8));
    if (frac >= 0.2 || dmg >= 40) fx.hitStopMs(frac >= 0.35 ? 75 : 45, { force: true });
    game.hurtFlashUntil = performance.now() + 220;
  });
  game.renderers.push((g) => {         // brief red edge flash when hurt
    const left = (g.hurtFlashUntil ?? 0) - performance.now();
    if (left <= 0 || g.settings?.hitStop === false) return;
    const c = g.ctx, W = g.canvas.width, H = g.canvas.height;
    const gr = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.7);
    gr.addColorStop(0, 'rgba(200,0,0,0)'); gr.addColorStop(1, `rgba(200,20,20,${(0.45 * left / 220).toFixed(3)})`);
    c.fillStyle = gr; c.fillRect(0, 0, W, H);
  });
  player.onHurt.push(() => audio.play('hurt'));
  drops.onPickup.push((itemId, count) => {
    audio.play('pickup', { volume: 0.55, throttleMs: 90 });
    // Terraria-style rising pickup text: "Wood (3)"
    const def = ITEMS[itemId];
    if (def) game.floatText?.(player.x, player.py - 6, count > 1 ? `${def.name} (${count})` : def.name, '#9ecbff');
  });
  inventory.onChange.push(() => { /* craft sound handled in HUD */ });
  {
    // music selection by context (checked every 2s of ticks)
    const { LAYERS, WORLD_H } = await import('./config.js');
    const { isDay } = await import('./render/background.js');
    game.updaters.push(() => {
      if (game.tick % 120 !== 0 || !audio.ctx) return;
      const pty = player.py / 16, ptx = player.px / 16;
      const inCorruption = (world.corruption ?? []).some(([a, b]) => ptx >= a && ptx <= b);
      let track;
      if (game.enemies.some(e => e.boss)) track = 'boss';
      else if (pty > WORLD_H * LAYERS.underworld) track = 'hell';
      else if (inCorruption && pty < WORLD_H * LAYERS.underground) track = 'corruption';
      else if (pty > WORLD_H * LAYERS.underground) track = 'underground';
      else track = isDay(game.tick) ? 'day' : 'night';
      // Don't twitch between tracks: a track holds for ≥45 s, and a new context must persist ≥8 s
      // before we switch (so bobbing across the underground line or a corruption edge doesn't flip
      // the music). Combat (boss) overrides instantly; leaving combat returns promptly.
      const cur = audio.currentMusic?.name;
      if (track === cur) { game._musicWant = null; return; }
      if (track === 'boss') { audio.music('boss'); game._musicStartTick = game.tick; game._musicWant = null; return; }
      if (game._musicWant !== track) { game._musicWant = track; game._musicWantSince = game.tick; return; }
      const wantedFor = game.tick - (game._musicWantSince ?? game.tick);
      const playedFor = game.tick - (game._musicStartTick ?? -1e9);
      const minPlay = cur === 'boss' ? 0 : 60 * 45;   // seconds → ticks
      if (wantedFor >= 60 * 8 && playedFor >= minPlay) {
        audio.music(track); game._musicStartTick = game.tick; game._musicWant = null;
      }
    });
  }

  // announcement banner (top center, fades)
  const announceEl = document.createElement('div');
  announceEl.style.cssText = `position:fixed;top:70px;left:50%;transform:translateX(-50%);
    font:600 18px 'Segoe UI',sans-serif;color:#f0d8a0;text-shadow:0 2px 6px #000;
    opacity:0;transition:opacity .4s;pointer-events:none;z-index:60;`;
  document.getElementById('hud').appendChild(announceEl);
  let announceTimer = null;
  game.announce = (msg) => {
    announceEl.textContent = msg;
    announceEl.style.opacity = '1';
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => { announceEl.style.opacity = '0'; }, 3500);
  };

  game.updaters.push(() => player.tick(game));
  game.updaters.push(() => combat.tick());
  game.updaters.push(() => npcs.tick());
  game.updaters.push(() => spawner.tick(game));
  game.updaters.push(() => projectiles.tick(game));
  game.updaters.push(() => drops.tick(player, inventory));
  game.updaters.push(() => liquids.tick());
  { const { HerbNature } = await import('./world/herbnature.js'); const herbNature = new HerbNature(world); game.herbNature = herbNature; game.updaters.push(() => herbNature.tick(game)); }   // v4.2 World: wild herbs regrow
  { const { DungeonSystem } = await import('./world/traps.js'); const ds = new DungeonSystem(game); game.updaters.push(() => ds.tick()); }   // v4.3 Dungeons: traps, rosters, hints, QA helper
  // portal achievements: an optional layer (game.ach is only ever called with optional chaining); lifetime counters sit in the helper's
  // own localStorage key, so the published save format is untouched
  try {
    const [{ createAchievements }, { ACH_DEFS }, { createAchGlue }, { craft: craftFn }] = await Promise.all([
      import('./ui/ffg_achievements.js'), import('./core/achievements.js'), import('./core/ach_glue.js'), import('./items/crafting.js')]);
    const achPortal = createAchievements({ game: 'understone', defs: ACH_DEFS });
    const achGlue = createAchGlue({ game, ach: achPortal });
    game.ach = achGlue; game.achPortal = achPortal;
    player.onDig.push((tx, ty, info, extra) => achGlue.dug(tx, ty, info, extra));
    craftFn.onCraft = () => achGlue.crafted();
    game.updaters.push(() => achGlue.tick());
  } catch (e) { console.warn('[understone] achievements unavailable', e); }
  game.updaters.push(() => falling.tick());
  game.updaters.push(() => camera.tick());
  // Each chunk is a 512x512 canvas (~1 MB). Without eviction, exploring a whole 3400x600 world kept ~2000 of them (~2 GB) alive —
  // phones were killed by the OS long before that. Keep only chunks near the view.
  game.updaters.push(() => {
    if (game.tick % 180 !== 0) return;
    const r = camera.visibleTileRange(1, 0);
    const cs = 32;
    tileRenderer.evictOutside((r[0] / cs) | 0, (r[1] / cs) | 0, (r[2] / cs) | 0, (r[3] / cs) | 0, 3);
  });
  game.updaters.push(() => hud.tick());
  game.updaters.push(() => consumeTick()); // must stay LAST updater

  // death jingle on the tick the player dies
  let wasDead = false;
  game.updaters.push(() => {
    if (player.dead && !wasDead) audio.play('death', { volume: 0.9 });
    wasDead = player.dead;
  });

  // fallen stars: rain at night near the player, vanish at dawn (mana progression!)
  {
    const { isDay } = await import('./render/background.js');
    game.updaters.push(() => {
      if (game.tick % 60 !== 0) return;
      const night = !isDay(game.tick);
      if (night && Math.random() < 0.045 && !player.dead) {
        const tx = Math.floor(player.x / 16) + ((Math.random() * 160) | 0) - 80;
        if (tx > 5 && tx < world.w - 5) {
          const skyY = Math.max(2, (world.surface[tx] ?? 100) - 40);
          game.drops.spawn('fallenStar', 1, tx * 16 + 8, skyY * 16, false);
          const d = game.drops.items[game.drops.items.length - 1];
          if (d?.id === 'fallenStar') { d.star = true; d.vy = 2; d.vx = (Math.random() - 0.5) * 0.6; }
        }
      }
      if (!night) {
        // stars evaporate in daylight (Terraria rule)
        for (let i = game.drops.items.length - 1; i >= 0; i--) {
          if (game.drops.items[i].star) game.drops.items.splice(i, 1);
        }
      }
    });
  }

  // sapling growth: every ~5s one random sapling tries to become a tree
  const saplings = new Set();
  world.onTileChanged.push((tx, ty) => {
    const k = ty * world.w + tx;
    if (world.tiles[k] === T.sapling) saplings.add(k); else saplings.delete(k);
  });
  game.updaters.push(() => {
    if (game.tick % 300 !== 0 || saplings.size === 0) return;
    const arr = [...saplings];
    const k = arr[(Math.random() * arr.length) | 0];
    const tx = k % world.w, ty = (k / world.w) | 0;
    if (world.tiles[k] !== T.sapling) { saplings.delete(k); return; }
    if (Math.random() > 0.3) return;
    const height = 6 + (Math.random() * 7 | 0);
    for (let t = 0; t <= height + 2; t++) {
      if (ty - t < 0 || (t > 0 && world.tileAt(tx, ty - t) !== T.air)) return; // no room
    }
    const ground = world.tileAt(tx, ty + 1);
    if (ground !== T.grass && ground !== T.dirt && ground !== T.snow && ground !== T.jungleGrass) return;
    saplings.delete(k);
    for (let t = 0; t <= height; t++) world.setTile(tx, ty - t, T.treeTrunk);
    for (let ly = -2; ly <= 1; ly++) for (let lx = -2; lx <= 2; lx++) {
      const yy = ty - height - 1 + ly, xx = tx + lx;
      if (Math.abs(lx) + Math.abs(ly) <= 3 && world.tileAt(xx, yy) === T.air) world.setTile(xx, yy, T.treeLeaves);
    }
  });

  // ---- v4.1 UI modules: minimap/world map, touch, gamepad ------------------------------------------
  const { WorldMap } = await import('./ui/minimap.js');
  const { TouchControls } = await import('./ui/touch.js');
  const { GamepadControls } = await import('./ui/gamepad.js');
  const worldMap = new WorldMap(game, document.getElementById('hud'));
  if (!loadedFromSave) worldMap.reset();            // a new world starts with a blank (unexplored) map
  game.map = worldMap;
  game.updaters.push(() => worldMap.tick());
  const touch = new TouchControls(game);
  game.touch = touch;
  const pad = new GamepadControls(game);
  game.renderers.push(() => pad.poll());

  // ---- pause menu (Esc) + settings + autosave ---------------------------------------------------------
  const pauseEl = document.createElement('div');
  pauseEl.style.cssText = `position:fixed;inset:0;display:none;align-items:center;justify-content:center;
    background:rgba(8,10,18,0.72);z-index:80;font-family:'Segoe UI',sans-serif;`;
  // toggleable on-screen FPS counter (separate from the F3 debug panel)
  const fpsEl = document.createElement('div');
  fpsEl.style.cssText = `position:fixed;top:40px;left:12px;z-index:69;pointer-events:none;font:600 12px monospace;color:#8fd0ff;text-shadow:0 1px 2px #000;display:none;`;
  document.body.appendChild(fpsEl);
  game.renderers.push((g) => { if (fpsEl.style.display !== 'none') fpsEl.textContent = 'FPS ' + g.fps; });
  const applyVideo = () => {
    game.settings.screenShake = SETTINGS.screenShake ?? !prefersReducedMotion();
    game.settings.hitStop = SETTINGS.hitStop ?? !prefersReducedMotion();
    fx.hitStopOn = game.settings.hitStop;
    game.settings.smoothLighting = SETTINGS.smoothLighting !== false;
    if (game.lighting) game.lighting.smooth = game.settings.smoothLighting;
    fpsEl.style.display = SETTINGS.showFps ? 'block' : 'none';
    fx.quality = SETTINGS.particles ?? 'full';
    worldMap.setMiniVisible(SETTINGS.minimap !== false);
    game.settings.dungeonMarkers = SETTINGS.dungeonMarkers !== false;
    hud.setUiScale(SETTINGS.uiScale ?? 1);
    touch.setPref(SETTINGS.touch ?? 'auto');
  };
  const applySetting = (key) => {
    if (key === 'master' || key === 'music' || key === 'sfx') { applyAudio(); if (key === 'sfx') audio.play('pickup', { volume: 0.4 }); }
    else if (key === 'zoom') game.setZoom(SETTINGS.zoom ?? 2);
    else applyVideo();
  };
  applyVideo();

  // wheel zoom (also stored); pinch is handled in touch.js via game.setZoom
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    game.setZoom(game.getZoom() * (e.deltaY < 0 ? 1.12 : 1 / 1.12));
    SETTINGS.zoom = game.getZoom(); persistSettings();
  }, { passive: false });

  pauseEl.innerHTML = `<div id="us-pause-box" style="text-align:center;width:min(380px,94vw);max-height:94vh;overflow:auto;padding:4px;-webkit-overflow-scrolling:touch">
    <h2 style="color:#e8d9a0;letter-spacing:6px;margin:6px 0 10px">PAUSED</h2>
    <div id="us-resume" class="us-menu-btn">Resume</div>
    <div id="us-settings-host" style="margin:10px auto 8px;padding:6px 16px 14px;background:rgba(20,24,40,.72);border:1px solid #3a415c;border-radius:10px;width:calc(100% - 34px);max-width:340px;text-align:left"></div>
    <div id="us-fullscreen" class="us-menu-btn" style="font-size:14px;padding:8px 20px">Toggle Fullscreen</div>
    <div id="us-reset" class="us-menu-btn" style="font-size:12px;padding:6px 14px;color:#e0a0a0;min-width:0">Reset settings to defaults</div>
    <div id="us-save" class="us-menu-btn">Save World</div>
    <div id="us-savequit" class="us-menu-btn">Save &amp; Quit to Title</div>
    <div id="us-savemsg" style="color:#8ac88a;font-size:13px;margin:8px 0 14px;min-height:16px"></div>
  </div>`;
  document.body.appendChild(pauseEl);
  pauseEl.style.pointerEvents = 'auto';   // panel is outside #hud, keep it clickable
  pauseEl.querySelector('#us-settings-host').appendChild(buildSettings(SETTINGS, { apply: applySetting, binds: inputMod.binds, inGame: true }));
  const setPaused = (on) => {
    game.paused = on;
    pauseEl.style.display = on ? 'flex' : 'none';
    if (on) {
      touch.releaseAll(); audio.music('title');
      SETTINGS.zoom = game.getZoom();     // keep the zoom slider in step with wheel / pinch changes
      const host = pauseEl.querySelector('#us-settings-host');
      host.replaceChildren(buildSettings(SETTINGS, { apply: applySetting, binds: inputMod.binds, inGame: true }));
    } // gentle menu theme; auto-selector restores on resume
  };
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Escape' || e.defaultPrevented) return;
    if (game.map?.full) return;                 // the map closes itself
    if (hud.open) { hud.toggle(false); return; }
    setPaused(!game.paused);
  });
  pauseEl.querySelector('#us-fullscreen').onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else (document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen)?.call(document.documentElement);
  };
  pauseEl.querySelector('#us-reset').onclick = () => { for (const k of Object.keys(SETTINGS)) delete SETTINGS[k]; persistSettings(); try { localStorage.removeItem(ZOOM_KEY); } catch (_) { /* ignore */ } location.reload(); };
  pauseEl.querySelector('#us-resume').onclick = () => setPaused(false);
  const doSave = () => { const ok = saveMod.saveGame(game); worldMap.save(); return ok; };
  pauseEl.querySelector('#us-save').onclick = () => {
    const ok = doSave();
    pauseEl.querySelector('#us-savemsg').textContent = ok ? 'World saved.' : 'Save failed (browser storage full?). Free some space and try again.';
    pauseEl.querySelector('#us-savemsg').style.color = ok ? '#8ac88a' : '#e08a8a';
  };
  pauseEl.querySelector('#us-savequit').onclick = () => {
    if (!doSave() && !confirm('Saving failed (browser storage may be full). Quit anyway and lose recent progress?')) return;
    location.reload();
  };
  setInterval(() => {
    if (!game.paused && !player.dead && game.tick > 600) doSave();
  }, 120000); // autosave every 2 min
  // phones kill background tabs without warning and never fire beforeunload: save whenever the page is hidden
  document.addEventListener('visibilitychange', () => { if (document.hidden && game.tick > 600 && !player.dead) doSave(); });
  window.addEventListener('pagehide', () => { if (game.tick > 600 && !player.dead) doSave(); });
  window.addEventListener('beforeunload', () => { if (game.tick > 600) doSave(); });
  // always-visible settings/menu button (top-left) so the menu is discoverable, not just Esc
  const gear = document.createElement('div');
  gear.id = 'us-gear';
  gear.textContent = '☰ Menu';
  gear.style.cssText = `position:fixed;top:10px;left:12px;z-index:70;pointer-events:auto;cursor:pointer;
    font:600 13px 'Segoe UI',sans-serif;color:#e8d9a0;background:rgba(12,16,28,.6);border:1px solid #3a415c;
    border-radius:8px;padding:8px 12px;user-select:none;touch-action:manipulation;`;
  gear.onclick = () => setPaused(!game.paused);
  document.body.appendChild(gear);
  if (loadNotice) setTimeout(() => game.announce?.(loadNotice), 800);

  // ---- movement / event sound effects (jump, landing, splash, low health) ------------------------------
  {
    let prevVy = 0, prevWet = false, lowHpT = 0;
    game.updaters.push(() => {
      if (player.dead || game.paused) { prevVy = 0; return; }
      const vy = player.vy;
      if (prevVy === 0 && vy < -1 && !player.grapple) audio.play('jump', { volume: 0.35, throttleMs: 120 });
      if (prevVy > 3.2 && vy === 0) audio.play('land', { volume: Math.min(1, prevVy / 9), rate: 1, throttleMs: 150 });
      prevVy = vy;
      const tx = (player.x / 16) | 0, ty = ((player.py + player.h * 0.5) / 16) | 0;
      const wet = world.inBounds(tx, ty) && world.liquid[ty * world.w + tx] > 80;
      if (wet !== prevWet) { audio.play('splash', { volume: 0.7, throttleMs: 200 }); prevWet = wet; }
      if (player.hp > 0 && player.hp / player.hpMax < 0.25 && ++lowHpT >= 70) { lowHpT = 0; audio.play('lowHp', { volume: 0.8, throttleMs: 0 }); }
    });
  }

  game.renderers.push((g, alpha) => background.draw(g.ctx, g, alpha));
  game.renderers.push((g, alpha) => tileRenderer.draw(g.ctx, camera, alpha));

  // player sprite (Grok-generated; block fallback while art is missing)
  game.renderers.push((g, alpha) => {
    const c = g.ctx;
    const [ox, oy] = camera.frameOrigin(alpha);
    const [px, py] = player.renderPos(alpha);
    const z = camera.zoom;
    if (player.dead) return;
    const sx = (px - ox) * z, sy = (py - oy) * z;
    if (player.iFrames > 0 && (g.tick & 4)) c.globalAlpha = 0.4;
    // fishing line + bobber
    if (player.bobber) {
      const b = player.bobber;
      c.strokeStyle = 'rgba(220,220,230,0.6)';
      c.lineWidth = Math.max(1, z * 0.7);
      c.beginPath();
      c.moveTo((player.x + player.facing * 8 - ox) * z, (player.py + 8 - oy) * z);
      c.lineTo((b.x - ox) * z, (b.y - oy) * z);
      c.stroke();
      c.fillStyle = b.biting > 0 ? '#ff4a4a' : '#e04a4a';
      c.beginPath(); c.arc((b.x - ox) * z, (b.y - oy) * z, (b.biting > 0 ? 4 : 3) * z, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#f0f0f0';
      c.beginPath(); c.arc((b.x - ox) * z, (b.y - 2 - oy) * z, 1.5 * z, 0, Math.PI * 2); c.fill();
    }
    // grapple chain + hook (drawn under the player)
    if (player.grapple) {
      const gp = player.grapple;
      c.strokeStyle = '#8a8a96';
      c.lineWidth = Math.max(1, 1.5 * z);
      c.setLineDash([3 * z, 2 * z]);
      c.beginPath();
      c.moveTo((player.x - ox) * z, (player.py + 20 - oy) * z);
      c.lineTo((gp.x - ox) * z, (gp.y - oy) * z);
      c.stroke();
      c.setLineDash([]);
      c.fillStyle = '#c9ccd8';
      c.fillRect((gp.x - ox) * z - 2 * z, (gp.y - oy) * z - 2 * z, 4 * z, 4 * z);
    }
    // PixelLab animated hero (walk/attack/jump/idle) with Grok static fallback.
    // Equipped armor is VISIBLE: full matching set swaps in the armored variant.
    const ARMOR_VARIANT = { copper: 'heroCopper', iron: 'heroIron', silver: 'heroSilver', gold: 'heroGold', shadow: 'heroShadow', molten: 'heroMolten' };
    let heroName = 'hero';
    {
      const a = inventory.armor;
      if (a.chest) {
        const prefix = a.chest.id.replace(/(Chainmail|Breastplate|Scalemail).*/, '');
        if (ARMOR_VARIANT[prefix]) heroName = ARMOR_VARIANT[prefix];
      }
    }
    const heroChar = character(heroName) ?? character('hero');
    const walking = Math.abs(player.vx) > 0.3 && player.vy === 0;
    let frameImg = null;
    if (heroChar) {
      const pick = (name) => heroChar.anims[name]?.length ? heroChar.anims[name] : null;
      let frames, idx;
      if (player.swinging > 0) {
        frames = pick('attack') ?? pick('cross-punch');
        const useT = player.heldItem?.useTime || 20;
        idx = frames ? Math.min(frames.length - 1, Math.floor((1 - player.swinging / useT) * frames.length)) : 0;
      } else if (player.vy !== 0) {
        frames = pick('jump');
        idx = frames ? (player.vy < 0 ? 1 : Math.max(0, frames.length - 2)) : 0;
      } else if (walking) {
        frames = pick('walk') ?? pick('walking-8-frames');
        idx = frames ? Math.floor(g.tick * 0.22 * (Math.abs(player.vx) / 3 + 0.4)) % frames.length : 0;
      } else {
        frames = pick('breathing-idle') ?? pick('idle');
        idx = frames ? Math.floor(g.tick * 0.05) % frames.length : 0;
      }
      frameImg = frames ? frames[idx] : heroChar.base;
    }
    const spr = frameImg ?? game.assets?.sprites?.player;
    if (spr) {
      const bob = !frameImg && walking ? Math.sin(g.tick * 0.35) * 1.2 * z : 0;
      const lean = !frameImg && walking ? Math.sin(g.tick * 0.35) * 0.05 : 0;
      // scale so the OPAQUE figure (content box) matches the hitbox height + anchor feet
      let dh, dw, cy;
      const cx = sx + (player.w * z) / 2;
      if (frameImg && heroChar?.content) {
        const scale = (player.h * 1.06) / heroChar.content.h;    // figure ≈ hitbox height
        dh = frameImg.height * scale * z;
        dw = frameImg.width * scale * z;
        // content bottom sits at hitbox bottom
        const contentBottomFrac = (heroChar.content.y + heroChar.content.h) / frameImg.height;
        cy = sy + player.h * z - dh * contentBottomFrac + dh / 2;
      } else {
        dh = player.h * z;
        dw = spr.width * (dh / spr.height);
        cy = sy + (player.h * z) / 2 + bob;
      }
      c.save();
      c.translate(cx, cy);
      c.scale(player.facing > 0 ? 1 : -1, 1);
      c.rotate(lean * (player.facing > 0 ? 1 : -1));
      if (!frameImg && player.swinging > 0) c.rotate(0.18);
      c.imageSmoothingEnabled = false;
      const sq = player.crouching ? 0.68 : 1;   // crouch: squash the figure, feet stay planted
      c.drawImage(spr, -dw / 2, dh / 2 - dh * sq, dw, dh * sq);
      c.restore();
      // ---- equipped armor overlays: show each worn piece (helmet/chest/greaves) on the body,
      // tinted by material. Drawn only over the plain hero (heroName==='hero'); a supported chest
      // already swaps in a full armored-variant sprite above, so we don't double it. ----
      if (heroName === 'hero' && (inventory.armor.head || inventory.armor.chest || inventory.armor.legs)) {
        const A = inventory.armor;
        const MAT = { wood: '#8a6038', copper: '#c8814a', iron: '#b6bbc6', silver: '#dfe4ec', gold: '#ffd24a', shadow: '#7a5aa8', molten: '#ff7a3c', jungle: '#7aa83a', ranger: '#5a8a4a' };
        const tint = (it) => it ? (MAT[Object.keys(MAT).find((m) => it.id.startsWith(m))] ?? '#b6bbc6') : null;
        const bh = player.h * z, top = sy, bw = dw * 0.46, bx = cx;
        c.save(); c.imageSmoothingEnabled = false;
        if (A.legs) { c.fillStyle = tint(A.legs); const ly = top + bh * 0.58, lh = bh * 0.28, lw = bw * 0.24; c.fillRect(bx - bw * 0.28, ly, lw, lh); c.fillRect(bx + bw * 0.04, ly, lw, lh); }
        if (A.chest) { c.fillStyle = tint(A.chest); const cyt = top + bh * 0.27, chh = bh * 0.30, cw = bw * 0.72; c.fillRect(bx - cw * 0.5, cyt, cw, chh); c.fillStyle = 'rgba(255,255,255,0.20)'; c.fillRect(bx - cw * 0.5, cyt, cw, Math.max(1, bh * 0.035)); }
        if (A.head) { c.fillStyle = tint(A.head); const hy = top + bh * 0.04, hw = bw * 0.62, hh = bh * 0.18; c.fillRect(bx - hw * 0.5, hy + hh * 0.45, hw, hh * 0.55); c.fillRect(bx - hw * 0.36, hy, hw * 0.72, hh * 0.5); c.fillStyle = 'rgba(255,255,255,0.18)'; c.fillRect(bx - hw * 0.36, hy, hw * 0.72, Math.max(1, bh * 0.03)); }
        c.restore();
      }
      // ---- held item: visibly swung around the hand anchor (research 07 P0-4) ----
      const held = player.heldItem;
      const heldDef = game.inventory.heldDef();
      // only WIELDABLES render in-hand — tools, weapons, placeables. Raw materials (gel, ore, bars)
      // and ammo are carried, not brandished, so they don't render as a big swung item.
      const wieldable = heldDef && (heldDef.tool || heldDef.weapon || heldDef.placeTile != null || heldDef.placeWall != null);
      if (held && wieldable && !held.use && !held.boss) {
        const useT = held.useTime || 20;
        const swinging = player.swinging > 0;
        const prog = swinging ? Math.min(1, Math.max(0, 1 - player.swinging / useT)) : 1;
        // Anchor ON the sprite's actual hand: the near arm's fist sits at the belt line, a couple px
        // toward the facing side (measured against the sprite, not the narrow hitbox). The item draws
        // on top of that hand so it reads as held.
        const handX = cx + player.facing * 1.0 * z;
        const handY = sy + player.h * z * 0.565;
        const rawSpr = itemIcon(heldDef.id)
          ?? toolFallbackSprite(held.type === 'pickaxe' || held.type === 'axe' || held.type === 'hammer' ? held.type
            : (held.weapon === 'bow' || held.weapon === 'gun') ? 'bow' : held.weapon === 'sword' ? 'sword'
            : held.placeTile != null ? 'block' : 'sword', matTint(heldDef.id));
        // the axe icon is drawn blade-on-the-LEFT (opposite the pickaxe); pre-mirror the SPRITE so its
        // blade points forward. Doing it on the sprite (not via scale(-1)) keeps the swing rotating the
        // SAME way as the sword/pickaxe instead of spinning backwards.
        // sword icon is drawn diagonally (blade ↗); rotate it upright so it mirrors cleanly like the
        // vertical pickaxe/axe instead of flipping upside-down when facing left.
        const isSword = heldDef.weapon === 'sword';
        const sprIt = held.type === 'axe' ? hflipSprite(rawSpr)
          : isSword ? rotateSprite(rawSpr, -0.79)   // upright the diagonal blade so it mirrors cleanly (no upside-down on facing-left)
          : rawSpr;
        const isz = (isSword ? 23 : 17) * z;         // sword canvas grew ~√2 when rotated upright — scale up to keep its visible size
        // mirror FIRST so "forward" == facing, then rotate. Rest angle 1.2 rad = up-forward "ready"
        // hold: the head/blade reaches up and forward out of the hand. Swing sweeps windup→forward chop.
        // Bows aim forward (roughly horizontal), not swung overhead like melee/tools.
        // v4.3 feel: bows and guns follow the AIM (they used to sit at a fixed -0.15 rad whatever you pointed at), the bow is centred on the hand
        // (grip in the fist, limbs above/below), the musket is drawn bigger than the pistol, and a gun kicks back for a few ticks after each shot.
        const isBow = heldDef.weapon === 'bow', isGun = heldDef.weapon === 'gun', aimed = isBow || isGun;
        let angle = aimed ? -0.15 : swinging ? (-2.2 + prog * 3.0) : 1.2;
        if (aimed && game.canvas && game.camera) {
          const m = inputMod.mouse, [awx, awy] = camera.screenToWorld(m.x * (game.canvas.width / game.canvas.clientWidth), m.y * (game.canvas.height / game.canvas.clientHeight));
          const handWX = player.x + player.facing * 1, handWY = player.py + player.h * 0.565;
          angle = Math.max(-1.0, Math.min(1.0, Math.atan2(awy - handWY, Math.max(8, Math.abs(awx - handWX)))));
        }
        const gunKick = isGun && swinging ? Math.max(0, 1 - prog * 3) * 3 * z : 0;     // px of recoil in the first third of the use time
        const sizeMul = heldDef.id === 'musket' ? 1.45 : isGun ? 1.15 : isBow ? 1.25 : 1;
        const dsz = isz * sizeMul;
        c.save();
        c.translate(handX, handY);
        c.scale(player.facing > 0 ? 1 : -1, 1);
        c.rotate(angle);
        c.imageSmoothingEnabled = false;
        if (isBow) c.drawImage(sprIt, -dsz * 0.62, -dsz * 0.5, dsz, dsz);                 // ")" icon: belly toward the target, grip at the hand
        else if (isGun) c.drawImage(sprIt, -dsz * 0.34 - gunKick, -dsz * 0.5, dsz, dsz);  // grip/stock at the hand, muzzle forward
        else c.drawImage(sprIt, -isz * 0.5, -isz * 0.86, isz, isz);                       // grip the icon at its handle end (bottom-centre) so it sits IN the fist, head reaching out
        c.restore();
        // white/element arc flash, alpha peaks mid-swing (research 10 §5a)
        if (held.weapon === 'sword') {
          const tint = held.element === 'fire' ? '#ffca7a' : held.element === 'ice' ? '#bfe9ff'
            : held.element === 'lightning' ? '#dfe4ff' : held.element === 'shadow' ? '#c78aff'
            : held.element === 'water' ? '#9fd0ff' : '#ffffff';
          const arc = arcSprite(Math.round(30 * z), tint);
          c.save();
          c.globalCompositeOperation = 'lighter';
          c.globalAlpha = Math.sin(prog * Math.PI) * 0.7;
          c.translate(handX, handY);
          c.scale(player.facing > 0 ? 1 : -1, 1);
          c.rotate(-1.2 + prog * 2.2);
          c.drawImage(arc, -arc.width / 2, -arc.height / 2);
          c.restore();
          c.globalAlpha = 1;
          c.globalCompositeOperation = 'source-over';
        }
      }
    } else {
      c.fillStyle = '#c8956c'; c.fillRect(sx + 4 * z, sy, 12 * z, 10 * z);
      c.fillStyle = '#3a6ea5'; c.fillRect(sx + 2 * z, sy + 10 * z, 16 * z, 20 * z);
      c.fillStyle = '#2d4739';
      c.fillRect(sx + 3 * z, sy + 30 * z, 6 * z, 12 * z);
      c.fillRect(sx + 11 * z, sy + 30 * z, 6 * z, 12 * z);
    }
    c.globalAlpha = 1;
  });

  // NPCs + enemies + projectiles + falling tiles + world item drops
  game.renderers.push((g, alpha) => npcs.draw(g.ctx, camera, alpha, g.assets));
  game.renderers.push((g, alpha) => {
    const c = g.ctx, soft = g.settings?.hitStop === false;
    for (const e of g.enemies) {
      const flash = e.flashUntil > (e._tick ?? 0);       // v4.3 hit flash (a brightened sprite, not a coloured box)
      if (flash) c.filter = soft ? 'brightness(1.4)' : 'brightness(2.6) saturate(0.5)';
      e.draw(c, camera, alpha, g.assets);
      if (flash) c.filter = 'none';
      e.drawTell?.(c, camera, alpha);
    }
  });
  game.renderers.push((g, alpha) => projectiles.draw(g.ctx, camera, alpha));
  game.renderers.push((g, alpha) => g.dungeons?.draw(g.ctx, camera, alpha));   // v4.3 trap darts / lava drops / falling boulders
  game.renderers.push((g, alpha) => falling.draw(g.ctx, camera, alpha, g.assets));
  game.renderers.push((g, alpha) => drops.draw(g.ctx, camera, alpha));

  // lighting (multiply overlay) — after entities, before cursor/HUD
  const lighting = new Lighting(world);
  game.lighting = lighting;
  game.renderers.push((g, alpha) => {
    lighting.compute(camera, g.tick, alpha);
    lighting.draw(g.ctx, camera, alpha);
  });

  // particles + bolts render above lighting (flames/zaps are self-lit)
  game.renderers.push((g, alpha) => fx.draw(g.ctx, camera, alpha));

  // floating damage numbers (above lighting so they stay readable)
  game.renderers.push((g, alpha) => combat.draw(g.ctx, camera, alpha));

  // ---- F3 debug overlay: X/Y, FPS, velocity, biome, entity counts, cursor tile -------
  game.debug = false;
  window.addEventListener('keydown', (e) => {
    if (e.code === 'F3') { e.preventDefault(); game.debug = !game.debug; }
  });
  game.renderers.push((g) => {
    if (!g.debug) return;
    const c = g.ctx, p = player;
    const ptx = Math.floor(p.x / 16), pty = Math.floor(p.y / 16);
    let biome = 'forest', band = 'surface';
    try { biome = spawner.biomeAt(ptx); band = spawner.depthBand(pty); } catch (_) { /* ignore */ }
    const m = inputMod.mouse;
    const [cwx, cwy] = camera.screenToWorld(m.x * (g.canvas.width / g.canvas.clientWidth), m.y * (g.canvas.height / g.canvas.clientHeight));
    const ctx_tx = Math.floor(cwx / 16), ctx_ty = Math.floor(cwy / 16);
    const underCursor = world.inBounds(ctx_tx, ctx_ty) ? (TILES[world.tileAt(ctx_tx, ctx_ty)]?.name ?? 'air') : 'oob';
    const lines = [
      'UNDERSTONE — F3 debug',
      `FPS ${g.fps}   tick ${g.tick}`,
      `X ${ptx}   Y ${pty}   layer:${band}`,
      `px ${p.px.toFixed(1)}, ${p.py.toFixed(1)}   vel ${p.vx.toFixed(2)}, ${p.vy.toFixed(2)}`,
      `grounded ${p.grounded()}   facing ${p.facing > 0 ? 'R' : 'L'}`,
      `biome ${biome}`,
      `HP ${p.hp}/${p.hpMax}   MP ${Math.floor(p.mana)}/${p.manaMax}`,
      `enemies ${g.enemies.length}   npcs ${npcs.npcs.length}`,
      `cursor ${ctx_tx},${ctx_ty} = ${underCursor}`,
      `held ${p.heldItem?.name ?? '-'}   seed ${world.seed ?? '?'}`,
    ];
    c.save();
    c.font = '12px monospace';
    const bw = 264, bh = lines.length * 15 + 12;
    c.fillStyle = 'rgba(0,0,0,0.62)';
    c.fillRect(8, 8, bw, bh);
    c.textAlign = 'left'; c.textBaseline = 'top';
    lines.forEach((ln, i) => { c.fillStyle = i === 0 ? '#8fd0ff' : '#c8f0c0'; c.fillText(ln, 16, 14 + i * 15); });
    c.restore();
  });

  // death overlay
  game.renderers.push((g) => {
    if (!player.dead) return;
    const c = g.ctx;
    c.fillStyle = 'rgba(60,0,0,0.35)';
    c.fillRect(0, 0, g.canvas.width, g.canvas.height);
    c.fillStyle = '#f0d0d0';
    c.font = `bold ${28 * Math.min(window.devicePixelRatio || 1, 2)}px 'Segoe UI', sans-serif`;   // cap matches the canvas backing store
    c.textAlign = 'center';
    c.fillText('You were slain…', g.canvas.width / 2, g.canvas.height / 2 - 20);
    c.font = `${16 * Math.min(window.devicePixelRatio || 1, 2)}px 'Segoe UI', sans-serif`;   // cap matches the canvas backing store
    c.fillText(`Respawning in ${Math.ceil(player.respawnTimer / 60)}…`, g.canvas.width / 2, g.canvas.height / 2 + 16);
    c.textAlign = 'left';
  });

  // cursor target tile outline + mining cracks — DEV
  game.renderers.push((g, alpha) => {
    const c = g.ctx;
    const { tx, ty, inReach } = player.targetTile(g);
    if (!world.inBounds(tx, ty)) return;
    const [ox, oy] = camera.frameOrigin(alpha);
    const z = camera.zoom;
    const sx = (tx * 16 - ox) * z, sy = (ty * 16 - oy) * z;
    c.strokeStyle = inReach ? 'rgba(255,255,180,0.85)' : 'rgba(255,80,80,0.4)';
    c.lineWidth = Math.max(1, z);
    c.strokeRect(sx + 0.5, sy + 0.5, 16 * z, 16 * z);
    if (player.miningTile === ty * world.w + tx && player.miningDamage > 0) {
      c.fillStyle = `rgba(0,0,0,${0.15 + 0.35 * (player.miningDamage / 100)})`;
      c.fillRect(sx, sy, 16 * z, 16 * z);
    }
  });

  requestAnimationFrame((t) => { last = t; requestAnimationFrame(frame); });
}

// ---------------------------------------------------------------------------
// Title screen: New World / Continue / Settings / Credits. Resolves with the choice.
// ---------------------------------------------------------------------------
function showTitle(canContinue, ctx) {
  return new Promise((resolve) => {
    const { audio, SETTINGS, buildSettings, binds, applyAudio } = ctx;
    const el = document.createElement('div');
    el.style.cssText = `position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;
      justify-content:center;background:linear-gradient(rgba(8,12,24,.62),rgba(8,14,12,.82)),url('keyart.png') center/cover no-repeat,linear-gradient(#0e1526,#1c2c22);
      z-index:95;font-family:'Segoe UI',sans-serif;padding:12px;box-sizing:border-box;overflow:auto`;
    el.innerHTML = `
      <h1 style="font-size:clamp(30px,10.5vw,56px);letter-spacing:clamp(3px,2.4vw,12px);color:#e8d9a0;margin:0 0 6px;text-shadow:0 0 28px rgba(232,217,160,.4),0 3px 6px #000;text-align:center;max-width:100%">UNDERSTONE</h1>
      <div style="color:#b4bcd6;margin-bottom:28px;font-size:14px;text-shadow:0 1px 3px #000">dig · build · craft · survive</div>
      <div class="us-menu-btn" id="us-new">New World</div>
      <div class="us-menu-btn ${canContinue ? '' : 'disabled'}" id="us-continue">Continue</div>
      <div class="us-menu-btn" id="us-title-settings" style="font-size:15px">Settings</div>
      <div class="us-menu-btn" id="us-title-credits" style="font-size:15px">Credits</div>
      <div style="color:#7d86a6;font-size:11px;margin-top:14px;text-align:center;max-width:320px;line-height:1.6" class="desktop-only">A/D move · Space jump · click to mine &amp; fight · C inventory · M map<br>Controller &amp; touch supported</div>`;
    document.body.appendChild(el);
    // menu music needs a user gesture: start it on the first touch/click anywhere on the title screen
    el.addEventListener('pointerdown', async () => { try { await audio.init(); audio.music('title'); } catch (_) { /* audio is optional */ } }, { once: true });
    el.querySelector('#us-new').onclick = () => {
      // New World dialog: size + optional seed. A saved world exists → say it will be replaced (single save slot).
      const box = document.createElement('div');
      box.style.cssText = `position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(6,9,16,.9);z-index:120;font-family:'Segoe UI',sans-serif;padding:10px;box-sizing:border-box`;
      let size = ctx.SETTINGS.worldSize && ctx.sizes?.[ctx.SETTINGS.worldSize] ? ctx.SETTINGS.worldSize : 'medium';
      const sizeBtns = Object.entries(ctx.sizes ?? { medium: { label: 'Medium', w: 3400 } }).map(([k, v]) =>
        `<div class="us-menu-btn us-size" data-k="${k}" style="min-width:0;flex:1;margin:0;padding:10px 6px;font-size:14px">${v.label}<div style="font-size:10px;color:#8a93b0;margin-top:2px">${v.w} wide</div></div>`).join('');
      box.innerHTML = `<div style="width:380px;max-width:100%;padding:20px;background:rgba(18,22,38,.97);border:1px solid #3a415c;border-radius:12px;text-align:center">
        <div style="color:#e8d9a0;font-size:20px;margin-bottom:6px;letter-spacing:2px">NEW WORLD</div>
        ${canContinue ? '<div style="color:#e0a0a0;font-size:12.5px;margin-bottom:10px;line-height:1.5">This replaces your saved world. Choose <b>Continue</b> on the title screen to keep it.</div>' : ''}
        <div style="color:#9aa3c0;font-size:12px;margin:8px 0 6px;text-align:left">World size</div>
        <div id="us-sizes" style="display:flex;gap:8px">${sizeBtns}</div>
        <div style="color:#9aa3c0;font-size:12px;margin:12px 0 6px;text-align:left">Seed (optional — same seed, same world)</div>
        <input id="us-seed" placeholder="random" autocomplete="off" style="width:100%;box-sizing:border-box;padding:9px;border-radius:6px;border:1px solid #3a415c;background:rgba(0,0,0,.4);color:#e8e8f0;font:14px 'Segoe UI'">
        <div id="us-create" class="us-menu-btn" style="margin:16px auto 4px">Create World</div>
        <div id="us-cancel" class="us-menu-btn" style="margin:0 auto;font-size:13px;padding:6px 20px">Cancel</div></div>`;
      el.appendChild(box);
      const paint = () => box.querySelectorAll('.us-size').forEach((b2) => { const on = b2.dataset.k === size; b2.style.borderColor = on ? '#e8d9a0' : '#3a415c'; b2.style.color = on ? '#e8d9a0' : '#e8e8f0'; });
      paint();
      box.querySelectorAll('.us-size').forEach((b2) => { b2.onclick = () => { size = b2.dataset.k; paint(); }; });
      box.querySelector('#us-cancel').onclick = () => box.remove();
      box.querySelector('#us-create').onclick = () => {
        const txt = box.querySelector('#us-seed').value.trim();
        let seed = null;
        if (txt) { seed = /^-?\d+$/.test(txt) ? (parseInt(txt, 10) >>> 0) : [...txt].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0, 7); }
        ctx.SETTINGS.worldSize = size; ctx.saveSettings?.();
        el.remove(); resolve({ choice: 'new', size, seed });
      };
    };
    el.querySelector('#us-continue').onclick = () => { el.remove(); resolve({ choice: 'continue' }); };
    const overlay = (inner) => {
      const ov = document.createElement('div');
      ov.style.cssText = `position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(6,9,16,.82);z-index:110;font-family:'Segoe UI',sans-serif;padding:10px;box-sizing:border-box`;
      const card = document.createElement('div');
      card.style.cssText = 'width:400px;max-width:100%;max-height:94vh;overflow:auto;padding:20px;background:rgba(18,22,38,.97);border:1px solid #3a415c;border-radius:12px;-webkit-overflow-scrolling:touch';
      card.appendChild(inner);
      const back = document.createElement('div'); back.className = 'us-menu-btn'; back.textContent = 'Back';
      back.style.cssText += ';margin:16px auto 0;min-width:120px;font-size:14px;display:block;width:max-content';
      back.onclick = () => ov.remove(); card.appendChild(back);
      ov.appendChild(card); document.body.appendChild(ov);
    };
    el.querySelector('#us-title-settings').onclick = () => {
      const wrap = document.createElement('div');
      wrap.innerHTML = `<h2 style="color:#e8d9a0;letter-spacing:5px;margin:0 0 4px;text-align:center">SETTINGS</h2>`;
      wrap.appendChild(buildSettings(SETTINGS, { binds, inGame: false, apply: (k) => { if (k === 'master' || k === 'music' || k === 'sfx') applyAudio(); } }));
      overlay(wrap);
    };
    el.querySelector('#us-title-credits').onclick = () => {
      const wrap = document.createElement('div');
      wrap.style.cssText = 'text-align:center;color:#c8d0e8';
      wrap.innerHTML = `<h2 style="color:#e8d9a0;letter-spacing:6px;margin:0 0 16px">UNDERSTONE</h2>
        <div style="font-size:13px;line-height:1.9">A 2D dig-build-craft-survive sandbox in the Terraria tradition.<br>
        Built by Forge Flow Labs.<br>Pixel art via PixelLab &amp; Grok Imagine · Music via Suno · Engine: vanilla JS.<br>
        <span style="color:#7480a0">Mine deep, build tall, beware the night.</span><br>
        <span style="color:#7480a0;font-size:11.5px">Full asset &amp; licence list: ATTRIBUTION.md</span></div>`;
      overlay(wrap);
    };
  });
}

boot();
