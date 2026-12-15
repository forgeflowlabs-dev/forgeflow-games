// Understone UI / render / audio / UX selftest (v4.1 UI lane). Imported by selftest.mjs; also runnable alone:
//   node games/understone/selftest_ui.mjs
// Pure logic + source-level regression guards (no browser). Anything needing real pixels / touches / a GPU was verified
// in a real browser — see _reports/UX_2026-12-07.md.
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const here = dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
const t = (name, cond) => { if (cond) pass++; else { fail++; console.error(`  FAIL: ${name}`); } };
const imp = (p) => import('file:///' + join(here, p).replace(/\\/g, '/'));
const src = (p) => readFileSync(join(here, p), 'utf8');

if (typeof globalThis.window === 'undefined' || typeof globalThis.window.addEventListener !== 'function') globalThis.window = new EventTarget();
const mem = new Map();
const realLS = globalThis.localStorage;
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); }, removeItem: (k) => { mem.delete(k); } };

const { TILES } = await imp('js/world/world.js');
const input = await imp('js/core/input.js');
const settings = await imp('js/ui/settings.js');
const { sunlight, isDay } = await imp('js/render/background.js');
const { NEW_WORLD_START_TICK, DAY_TICKS } = await imp('js/config.js');
const audioMod = await imp('js/core/audio.js');
const mm = await imp('js/ui/minimap.js');
const { INTERACTIVE } = await imp('js/ui/touch.js');
const { TileRenderer } = await imp('js/render/renderer.js');

// ---- 1. key bindings: the rebind UI can never drift from the real input map ---------------------------------------
for (const [a] of settings.REBINDABLE) t(`rebindable action "${a}" exists in input.binds`, Array.isArray(input.binds[a]));
for (const [a, def] of Object.entries(settings.DEFAULT_BINDS)) t(`DEFAULT_BINDS.${a} matches the shipped default`, JSON.stringify(input.binds[a]) === JSON.stringify(def));
{
  const b = { left: ['KeyA'], right: ['KeyD'], jump: ['Space'], down: ['KeyS'], crouch: ['ShiftLeft'], interact: ['KeyE'], crafting: ['KeyC'] };
  mem.set(settings.BINDS_KEY, '{not json');
  settings.loadBinds(b);
  t('corrupt binds JSON leaves defaults untouched', b.jump[0] === 'Space' && b.left[0] === 'KeyA');
  mem.set(settings.BINDS_KEY, JSON.stringify({ jump: ['KeyJ'], left: 'oops', right: [] }));
  settings.loadBinds(b);
  t('valid saved bind is applied', b.jump[0] === 'KeyJ');
  t('malformed / empty saved binds are ignored', b.left[0] === 'KeyA' && b.right[0] === 'KeyD');
  mem.delete(settings.BINDS_KEY);
  t('keyLabel readable', settings.keyLabel('KeyA') === 'A' && settings.keyLabel('Digit5') === '5' && settings.keyLabel('ArrowLeft') === '←' && settings.keyLabel(undefined) === '—');
  t('SETTINGS key is the published one (never renamed)', settings.SETTINGS_KEY === 'understone.settings.v1');
}

// ---- 2. day/night: a new world must not start in the dark -------------------------------------------------------------
t('new world starts in full daylight', isDay(NEW_WORLD_START_TICK) && sunlight(NEW_WORLD_START_TICK) === 1);
t('tick 0 (the old start) really is the dark dawn this guards against', sunlight(0) < 0.15);
t('night keeps a faint moonlight floor', sunlight(DAY_TICKS + 100) >= 0.08);
{
  let mono = true, prev = 0;
  for (let k = 0; k <= 6480; k += 60) { const v = sunlight(k); if (v < prev - 1e-9) mono = false; prev = v; }
  t('dawn ramp is monotonic', mono);
}

// ---- 3. audio: every sound the code asks for exists as a file or a synth recipe -----------------------------------------
{
  const files = new Set(readdirSync(join(here, 'assets/audio/sfx')).map((f) => f.replace(/\.ogg$/, '')));
  const known = new Set([...audioMod.SFX, ...audioMod.SYNTH_SFX]);
  for (const n of audioMod.SFX) t(`sfx "${n}" has a file`, files.has(n));
  const used = new Set();
  const walk = (dir) => { for (const e of readdirSync(join(here, dir), { withFileTypes: true })) { const p = dir + '/' + e.name; if (e.isDirectory()) walk(p); else if (e.name.endsWith('.js')) { for (const m of src(p).matchAll(/audio\??\.play\('([A-Za-z0-9]+)'/g)) used.add(m[1]); } } };
  walk('js');
  for (const n of used) t(`audio.play('${n}') is a known sound`, known.has(n));
  const musicFiles = new Set(readdirSync(join(here, 'assets/audio/music')).map((f) => f.replace(/\.ogg$/, '')));
  const usedMusic = new Set(); for (const m of src('js/main.js').matchAll(/(?:audio|a)\.music\('([a-z]+)'/g)) usedMusic.add(m[1]);
  for (const n of ['title', 'day', 'night', 'underground', 'corruption', 'boss', 'hell', 'victory']) t(`music track "${n}" exists`, musicFiles.has(n));
  for (const n of usedMusic) t(`music('${n}') has a file`, musicFiles.has(n));
}

// ---- 4. touch / HUD / index.html guards -------------------------------------------------------------------------------
for (const n of INTERACTIVE) t(`touch interactive tile "${n}" exists`, TILES.some((x) => x.name === n));
{
  const html = src('index.html');
  t('index.html disables the shared look-zone overlay (own touch controls)', /touch\s*:\s*false/.test(html));
  t('viewport covers notches (viewport-fit=cover)', /viewport-fit=cover/.test(html));
  const hud = src('js/ui/hud.js');
  t('HUD slots are sized by --slot (no hard-coded 54px grid)', !/repeat\(10,\s*54px\)/.test(hud));
  t('inventory panel sits above the hotbar (hotbar stays reachable)', /us-hud-open #us-hotbar \{ z-index: 101/.test(hud));
  t('pointer drag + click-to-pick both supported', /pickOrigin/.test(hud) && /pointerType === 'touch'/.test(hud));
  const main = src('js/main.js');
  t('main loop isolates throwing systems', /function guarded\(/.test(main));
  t('chunk canvases are evicted (was never called -> unbounded memory)', /tileRenderer\.evictOutside\(/.test(main));
  t('zoom is DPR-aware', /camera\.zoom = \(userZoom \?\? autoZoom\(\)\) \* dpr/.test(main));
  t('autosave on page hide (phones never fire beforeunload)', /visibilitychange[\s\S]{0,120}doSave\(\)/.test(main));
  t('title key art exists', existsSync(join(here, 'keyart.png')));
}

// ---- 5. minimap persistence codec ------------------------------------------------------------------------------------
{
  const a = new Uint8Array(250000); for (let i = 0; i < a.length; i++) a[i] = (i % 977 < 300 || i > 200000) ? 1 : 0;
  const back = mm.unrle(mm.rle(a), a.length);
  t('map RLE round-trips', back.length === a.length && back.every((v, i) => v === a[i]));
  t('map RLE compresses runs', mm.rle(a).length < a.length / 5);
  t('map RLE handles runs > 65535', mm.unrle(mm.rle(new Uint8Array(70000).fill(1)), 70000).every((v) => v === 1));
}

// ---- 6. tile renderer: chunk eviction bounds memory; resize rebuilds geometry -------------------------------------------
{
  const mkCanvas = () => ({ width: 0, height: 0, getContext: () => new Proxy({}, { get: () => () => {} }) });
  const hadDoc = typeof globalThis.document;
  if (hadDoc === 'undefined') globalThis.document = { createElement: mkCanvas };
  const w = { w: 3400, h: 600, onResize: [], dirty: new Set() };
  const tr = new TileRenderer(w);
  for (let cy = 0; cy < 4; cy++) for (let cx = 0; cx < 100; cx++) tr.getChunk(cx, cy);
  t('renderer starts with 400 chunk canvases', tr.chunks.size === 400);
  tr.evictOutside(40, 1, 43, 2, 3);
  t('evictOutside keeps only chunks near the view', tr.chunks.size > 0 && tr.chunks.size <= (4 + 7) * 4 && [...tr.chunks.keys()].every((k) => { const cx = k % 4096; return cx >= 37 && cx <= 46; }));
  w.w = 5000; for (const fn of w.onResize) fn(w);
  t('world.resize() rebuilds chunk geometry', tr.cw === Math.ceil(5000 / 32) && tr.chunks.size === 0);
  if (hadDoc === 'undefined') delete globalThis.document;
}

if (realLS) globalThis.localStorage = realLS; else delete globalThis.localStorage;
console.log(`\nselftest_ui: ${pass} passed, ${fail} failed`);
export const uiResult = { pass, fail };
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(fail ? 1 : 0);
