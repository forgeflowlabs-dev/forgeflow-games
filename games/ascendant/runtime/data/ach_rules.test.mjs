// Ascendant achievements: achievements.json == JS defs, every slug unlocks through the REAL event path
// (Save + the same four calls game.js makes), stays quiet on the wrong play, and game.js really makes those calls.
//   node runtime/data/ach_rules.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as R from './ach_rules.js';
import { ACH_DEFS } from './achievement_defs.js';
import { WORLDS, ALL_STAGE_IDS, getStage } from './index.js';
import { Save } from '../core/save.js';
import { Ach } from '../net/achievements.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const json = JSON.parse(fs.readFileSync(path.join(root, 'achievements.json'), 'utf8'));
const gameSrc = fs.readFileSync(path.join(root, 'runtime', 'game.js'), 'utf8').replace(/\r\n/g, '\n');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const POINTS = { bronze: 5, silver: 15, gold: 30, diamond: 60 };
const TEXT = /\b(bots?|ai|computer|cpu|npc)\b/i;

// ---- lists agree, seeder fields valid, owner wording rule
ok(JSON.stringify(ACH_DEFS) === JSON.stringify(json.map(({ slug, name, description, tier }) => ({ slug, name, description, tier }))), 'JS defs equal achievements.json');
const slugs = json.map((a) => a.slug);
ok(new Set(slugs).size === slugs.length, 'slugs unique');
ok(JSON.stringify(R.ALL.slice().sort()) === JSON.stringify(slugs.slice().sort()), 'rules module covers exactly the published slugs');
ok(json.length >= 16 && json.length <= 26, 'count 16..26 (' + json.length + ')');
for (const a of json) {
  ok(/^[a-z][a-z0-9_]*$/.test(a.slug) && a.slug.length <= 64, 'slug format ' + a.slug);
  ok(POINTS[a.tier] === a.points, 'points match tier ' + a.slug);
  ok(typeof a.secret === 'boolean' && a.name && a.description && a.name.length <= 80 && a.description.length <= 240, 'text/secret ' + a.slug);
  ok(!TEXT.test(a.name + ' ' + a.description), 'no bot/AI wording ' + a.slug);
}
ok(json.filter((a) => a.secret).length >= 2, 'at least 2 secrets');
// facts the descriptions state
let orbTotal = 0; const orbsOf = {}, parOf = {};
for (const id of ALL_STAGE_IDS) { const d = await getStage(id); orbsOf[id] = d.coins.length; parOf[id] = d.par; orbTotal += d.coins.length; }
ok(WORLDS.length === 5 && WORLDS.every((w) => w.stages.length === 3) && ALL_STAGE_IDS.length === 15, '5 worlds x 3 stages = 15 (descriptions say so)');
ok(orbTotal >= 40 && ALL_STAGE_IDS.every((id) => parOf[id] > 0), 'orbs_40 reachable (' + orbTotal + ' orbs), every stage has a par');

// ---- drive the real path: Save (real module, in-memory) + the Ach glue, exactly the calls game.js makes
const fired = new Map();     // slug -> order
const tracker = { unlock(s) { if (fired.has(s)) return false; fired.set(s, fired.size); return true; } };
function fresh() { fired.clear(); Save.reset(); Save.registerWorlds(WORLDS); Ach._configure({ tracker, save: Save, stats: R.emptyStats() }); }
const got = () => new Set(fired.keys());
// game.js equivalents
const load = (id) => Ach.onStageLoaded(id, { coinTotal: orbsOf[id], par: parOf[id] });
const coin = (id, i) => { if (Save.collectCoin(id, i)) { } Ach.onCoin(id, orbsOf[id]); };
const die = (id, cause) => { Save.addDeath(id); Ach.onDeath(cause); };
const clear = (id, ms, deaths, coins) => { Save.clearStage(id, ms); Ach.onClear({ stageId: id, timeMs: ms, deaths, underPar: ms <= parOf[id], coinTotal: orbsOf[id], coins: coins || 0 }); };
const only = (slug) => ok(got().has(slug) && !!slug, 'fires: ' + slug);
const quiet = (slug, why) => ok(!got().has(slug), 'quiet: ' + slug + ' ' + why);

fresh(); load('neon-1');
for (const s of slugs) quiet(s, 'on a fresh save');
// first_orb
coin('neon-1', 0); only('first_orb'); quiet('first_clear', 'before any clear'); quiet('full_orbs_stage', '1 of 3 orbs');
// first_death / floor_is_lava
die('neon-1', 'void'); only('first_death'); quiet('floor_is_lava', 'void death'); quiet('every_way', '1 cause');
die('neon-1', 'manual'); quiet('floor_is_lava', 'manual kill');
die('neon-1', 'lava'); only('floor_is_lava');
// every_way: remaining four
for (const c of ['spike', 'laser', 'crush']) { quiet('every_way', 'before ' + c); die('neon-1', c); }
quiet('every_way', 'saw missing'); die('neon-1', 'saw'); only('every_way');
// full_orbs_stage + first_clear + clean_clear stays quiet after a death run
coin('neon-1', 1); quiet('full_orbs_stage', '2 of 3'); coin('neon-1', 2); only('full_orbs_stage');
clear('neon-1', parOf['neon-1'] + 5000, 7, 3); only('first_clear'); quiet('clean_clear', 'cleared with 7 deaths'); quiet('under_par', 'over par');
// stubborn: 7 + 5 earlier deaths = 12 in neon-1 (quiet), then to 25
quiet('stubborn', '12 deaths'); while (Save.stage('neon-1').deaths < 24) die('neon-1', 'void'); quiet('stubborn', '24 deaths'); die('neon-1', 'void'); only('stubborn');
// clean + par on neon-2
load('neon-2'); clear('neon-2', parOf['neon-2'], 0, 0); only('clean_clear'); only('under_par');
quiet('clean_5', '1 clean'); quiet('par_5', '1 par'); quiet('clean_world', '2 of 3 neon not clean');
// neon-3 clean -> clean_world needs neon-1 clean too (it was not): stays quiet
load('neon-3'); clear('neon-3', parOf['neon-3'] + 1, 0, 0); quiet('clean_world', 'neon-1 not clean');
// world_neon: neon-1,2,3 all cleared -> fires
only('world_neon'); quiet('clears_5', '3 clears'); quiet('world_foundry', 'foundry untouched');
// a later clean clear of neon-1 completes clean_world
clear('neon-1', parOf['neon-1'] + 1, 0, 0); only('clean_world');
// deaths_50 : total deaths so far
const td = Save.totals().deaths; if (td >= 50) { only('deaths_50'); } else { quiet('deaths_50', td + ' deaths'); while (Save.totals().deaths < 49) die('neon-3', 'void'); quiet('deaths_50', '49'); die('neon-3', 'void'); only('deaths_50'); }
// worlds + counts: clear everything cleanly, under par, all orbs
fresh();
let n = 0;
for (const id of ALL_STAGE_IDS) {
  load(id);
  for (let i = 0; i < orbsOf[id]; i++) coin(id, i);
  clear(id, parOf[id] - 1, 0, orbsOf[id]);
  n++;
  if (n === 4) { quiet('clears_5', '4 clears'); }
  if (n === 5) { only('clears_5'); only('clean_5'); only('par_5'); only('full_orbs_5'); }
  if (id === 'foundry-2') quiet('world_foundry', 'foundry-3 pending');
  if (id === 'rainbow-2') { quiet('world_rainbow', 'rainbow-3 pending'); quiet('all_orbs', '14 of 15'); quiet('all_par', '14 of 15'); }
}
for (const s of ['world_neon', 'world_foundry', 'world_spire', 'world_temple', 'world_rainbow', 'clean_world', 'all_orbs', 'all_par', 'orbs_40', 'full_orbs_5', 'par_5', 'clean_5']) only(s);
// every slug except the death-only ones fired in this clean run; the death-only ones fired above
quiet('first_death', 'a perfect run never dies'); quiet('stubborn', 'perfect run'); quiet('floor_is_lava', 'perfect run');
// orbs_40 boundary
fresh(); { let c = 0; for (const id of ALL_STAGE_IDS) { load(id); for (let i = 0; i < orbsOf[id] && c < 39; i++, c++) coin(id, i); } quiet('orbs_40', '39 orbs'); const id = ALL_STAGE_IDS[ALL_STAGE_IDS.length - 1]; coin(id, orbsOf[id] - 1); coin(ALL_STAGE_IDS[0], 0); }
// catch-up from an older save: cleared + best under par + orbs banked, then just entering a stage credits them
fresh(); Save.clearStage('neon-1', parOf['neon-1'] - 100); Save.setBest('neon-1', parOf['neon-1'] - 100); for (let i = 0; i < orbsOf['neon-1']; i++) Save.collectCoin('neon-1', i);
load('neon-1'); only('first_clear'); only('under_par'); only('full_orbs_stage'); quiet('clean_clear', 'old saves cannot prove a clean run');
// old / broken stats never throw
ok(R.normalizeStats(undefined).causes.length === 0 && R.normalizeStats({ causes: 'x', cleanStages: [1, 'neon-1', 'nope'] }).cleanStages.join() === 'neon-1', 'normalizeStats copes with bad data');
// undriveable-from-here: none. Static proof the real game makes each call, in the right place
const has = (re, m) => ok(re.test(gameSrc), 'game.js: ' + m);
has(/import \{ Ach \} from '\.\/net\/achievements\.js'/, 'imports Ach');
has(/save\.addDeath\(this\.stageId\)[^\n]*\n[^\n]*ach\.onDeath\(c\)/, 'onDeath right after save.addDeath');
has(/save\.collectCoin\(this\.stageId, idx\)[^\n]*\n[^\n]*ach\.onCoin\(this\.stageId/, 'onCoin right after save.collectCoin');
has(/save\.clearStage\(this\.stageId, ms\)[\s\S]*?this\._clearSummary = summary;\n\s*safe\(\(\) => this\.ach && this\.ach\.onClear\(summary\)/, 'onClear after save.clearStage with the summary');
has(/ach\.onStageLoaded\(this\.stageId, \{ coinTotal: coinCount/, 'onStageLoaded in loadStage');
ok(!/ascendant\.save\.v\d/.test(fs.readFileSync(path.join(root, 'runtime', 'net', 'achievements.js'), 'utf8').replace(/'ascendant\.save\.v1'/g, '')) , 'published save key not touched/renamed');
ok(fs.readFileSync(path.join(root, 'runtime', 'core', 'save.js'), 'utf8').includes("const KEY = 'ascendant.save.v1';"), 'save key unchanged');

console.log('ascendant achievements: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
