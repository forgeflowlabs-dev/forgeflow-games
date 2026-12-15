// LuminaScape achievements: achievements.json == ach_defs.js == the slugs the rules can unlock; every slug FIRES on the right play and
// stays QUIET on the wrong one; and every call site in index.html (one big WebGL module, not headless) is proven statically.
//   node ach_rules.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as R from './ach_rules.js';
import { ACH_DEFS } from './ach_defs.js';

const root = path.dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };

let posts = [], listeners = [];
class El { constructor() { this.style = {}; this.children = []; this.isConnected = true; } setAttribute() {} appendChild(c) { this.children.push(c); } remove() {} addEventListener() {} querySelector() { return new El(); }
  set innerHTML(v) { this.children = [new El(), new El(), new El()]; } }
function env() {
  posts = []; listeners = [];
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  globalThis.window = { parent: { postMessage: (m) => posts.push(m) }, addEventListener: (t, f) => listeners.push([t, f]), removeEventListener() {} };
  globalThis.document = { createElement: () => new El(), getElementById: () => null, body: new El() };
  globalThis.requestAnimationFrame = (f) => f();
  globalThis.setTimeout = () => 0;
}
env();
const { createAchievements } = await import('./ffg_achievements.js');
const fresh = () => { env(); const ach = createAchievements({ game: 'luminascape', defs: ACH_DEFS }); posts.length = 0; return { ach, rules: R.createRules(ach) }; };
const got = () => posts.filter((m) => m.type === 'forgeflow:achievement').map((m) => m.achievementSlug);
const all = new Set();
const fires = (label, slug, fn) => { const c = fresh(); fn(c.rules, c.ach); const g = got(); ok(g.includes(slug), 'FIRES ' + label + ' -> ' + slug + ' (got ' + JSON.stringify(g) + ')'); g.forEach((x) => all.add(x)); };
const quiet = (label, slug, fn) => { const c = fresh(); fn(c.rules, c.ach); ok(!got().includes(slug), 'QUIET ' + label + ' -> not ' + slug + ' (got ' + JSON.stringify(got()) + ')'); };

// ---- lists agree
const json = JSON.parse(fs.readFileSync(path.join(root, 'achievements.json'), 'utf8'));
const POINTS = { bronze: 5, silver: 15, gold: 30, diamond: 60 };
ok(JSON.stringify(ACH_DEFS) === JSON.stringify(json.map(({ slug, name, description, tier }) => ({ slug, name, description, tier }))), 'ach_defs.js equals achievements.json');
const slugs = json.map((a) => a.slug);
ok(new Set(slugs).size === slugs.length && slugs.length >= 16 && slugs.length <= 26, 'unique slugs, 16..26 (' + slugs.length + ')');
ok(JSON.stringify(R.ALL.slice().sort()) === JSON.stringify(slugs.slice().sort()), 'rules module covers exactly the published slugs');
for (const a of json) {
  ok(/^[a-z][a-z0-9_]*$/.test(a.slug) && a.slug.length <= 64, 'slug format ' + a.slug);
  ok(POINTS[a.tier] === a.points, 'points match tier ' + a.slug);
  ok(typeof a.secret === 'boolean' && a.name && a.description && a.name.length <= 80 && a.description.length <= 240, 'fields ' + a.slug);
  ok(!/\b(bots?|ai|a\.i\.|computer|cpu|npcs?)\b/i.test(a.name + ' ' + a.description), 'no bot/AI wording ' + a.slug);
}
const tiers = {}; json.forEach((a) => { tiers[a.tier] = (tiers[a.tier] || 0) + 1; });
const secrets = json.filter((a) => a.secret).length;
ok(tiers.diamond >= 1 && tiers.diamond <= 3 && secrets >= 2 && secrets <= 3, 'diamond 1-3, secret 2-3: ' + JSON.stringify(tiers) + ' secret ' + secrets);

// ---- play-by-play
const BASE = { trees: 0, buildings: 0, animals: 0, total: 0, species: 0, speciesTotal: 129, biome: 'x', season: [0, 0, 0, 0], elev: 1, storm: 0 };
const snap = (o) => ({ ...BASE, ...o });
for (const m of R.SCULPT_MODES) fires('sculpt ' + m, 'first_sculpt', (r) => r.stroke(m));
quiet('paint is not sculpt', 'first_sculpt', (r) => r.stroke('paint')); quiet('brush off', 'first_sculpt', (r) => r.stroke('off'));
fires('paint', 'first_paint', (r) => r.stroke('paint')); quiet('sculpt is not paint', 'first_paint', (r) => r.stroke('raise'));
fires('50 strokes', 'strokes_50', (r) => { for (let i = 0; i < 50; i++) r.strokeEnd(); }); quiet('49 strokes', 'strokes_50', (r) => { for (let i = 0; i < 49; i++) r.strokeEnd(); });
fires('river', 'first_river', (r) => r.river()); fires('road', 'first_road', (r) => r.road()); fires('fence', 'first_fence', (r) => r.fence());
quiet('road is not a river', 'first_river', (r) => r.road());
fires('3 ponds', 'ponds_3', (r) => { r.pond(); r.pond(); r.pond(); }); quiet('2 ponds', 'ponds_3', (r) => { r.pond(); r.pond(); });
fires('named save', 'named_world', (r) => r.named()); quiet('no save', 'named_world', (r) => r.river());
fires('10 undos', 'second_thoughts', (r) => { for (let i = 0; i < 10; i++) r.undo(); }); quiet('9 undos', 'second_thoughts', (r) => { for (let i = 0; i < 9; i++) r.undo(); });
fires('erase 25 (area)', 'clean_slate', (r) => r.erased(25)); fires('erase 25 one by one', 'clean_slate', (r) => { for (let i = 0; i < 25; i++) r.erased(1); });
quiet('erase 24', 'clean_slate', (r) => r.erased(24)); quiet('erase 0', 'clean_slate', (r) => { for (let i = 0; i < 40; i++) r.erased(0); });
const tick = (o) => (r) => r.tick(snap(o));
fires('a tree', 'first_tree', tick({ trees: 1 })); quiet('no trees', 'first_tree', tick({}));
fires('50 trees', 'forest_50', tick({ trees: 50 })); quiet('49 trees', 'forest_50', tick({ trees: 49 }));
fires('a building', 'first_building', tick({ buildings: 1 })); fires('25 buildings', 'metropolis_25', tick({ buildings: 25 })); quiet('24 buildings', 'metropolis_25', tick({ buildings: 24 }));
fires('an animal', 'first_animal', tick({ animals: 1 })); fires('40 animals', 'menagerie_40', tick({ animals: 40 })); quiet('39 animals', 'menagerie_40', tick({ animals: 39 }));
quiet('animals are not trees', 'first_tree', tick({ animals: 50 }));
fires('300 things', 'world_300', tick({ total: 300 })); quiet('299 things', 'world_300', tick({ total: 299 }));
fires('10 species', 'guide_10', tick({ species: 10 })); quiet('9 species', 'guide_10', tick({ species: 9 }));
fires('50 species', 'guide_50', tick({ species: 50 })); quiet('49 species', 'guide_50', tick({ species: 49 }));
fires('every species', 'guide_all', tick({ species: 129, speciesTotal: 129 })); quiet('all but one', 'guide_all', tick({ species: 128, speciesTotal: 129 }));
quiet('empty guide catalogue', 'guide_all', tick({ species: 0, speciesTotal: 0 }));
fires('night', 'night', tick({ elev: -0.5 })); quiet('noon', 'night', tick({ elev: 1 })); quiet('dusk', 'night', tick({ elev: -0.1 }));
fires('storm', 'storm', tick({ storm: 0.85 })); quiet('drizzle', 'storm', tick({ storm: 0.15 }));
fires('all 6 climates', 'climates_all', (r) => { for (const b of R.BIOME_IDS) r.tick(snap({ biome: b })); });
quiet('5 climates', 'climates_all', (r) => { for (const b of R.BIOME_IDS.slice(1)) r.tick(snap({ biome: b })); });
quiet('same climate twice', 'climates_all', (r) => { for (let i = 0; i < 9; i++) r.tick(snap({ biome: 'meadow' })); });
fires('all 4 seasons', 'seasons_all', (r) => { for (let i = 0; i < 4; i++) { const w = [0, 0, 0, 0]; w[i] = 1; r.tick(snap({ season: w })); } });
quiet('3 seasons', 'seasons_all', (r) => { for (let i = 0; i < 3; i++) { const w = [0, 0, 0, 0]; w[i] = 1; r.tick(snap({ season: w })); } });
quiet('blended seasons never settle', 'seasons_all', (r) => { for (let i = 0; i < 20; i++) r.tick(snap({ season: [0.5, 0.5, 0.5, 0.5] })); });
fires('3 disasters', 'nature_3', (r) => { r.event('tsunami'); r.event('volcano'); r.event('earthquake'); });
quiet('same disaster 5 times', 'nature_3', (r) => { for (let i = 0; i < 5; i++) r.event('tsunami'); }); quiet('2 disasters', 'nature_3', (r) => { r.event('tsunami'); r.event('blizzard'); });
quiet('unknown event', 'nature_3', (r) => { r.event('fire'); r.event('lightning'); r.event('x'); });
fires('all 4 disasters', 'apocalypse', (r) => { for (const e of R.EVENTS) r.event(e); }); quiet('3 of 4 disasters', 'apocalypse', (r) => { for (const e of R.EVENTS.slice(0, 3)) r.event(e); });
// counters survive a reload; an unlock is posted once; guests re-send on sign-in
{
  env(); const a1 = createAchievements({ game: 'luminascape', defs: ACH_DEFS }); const r1 = R.createRules(a1); for (let i = 0; i < 49; i++) r1.strokeEnd();
  const a2 = createAchievements({ game: 'luminascape', defs: ACH_DEFS }); const r2 = R.createRules(a2); posts.length = 0; r2.strokeEnd();
  ok(got().includes('strokes_50'), 'stroke count survives a reload'); r2.strokeEnd(); ok(got().filter((s) => s === 'strokes_50').length === 1, 'an unlock is posted once');
  posts.length = 0; listeners.filter((l) => l[0] === 'message').pop()[1]({ data: { type: 'forgeflow:identity', signedIn: true } });
  ok(got().includes('strokes_50'), 'guest-earned unlocks are re-sent on sign-in');
}

// ---- call sites in index.html (needs WebGL, so each hook is proven statically, inside the right function)
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const wire = fs.readFileSync(path.join(root, 'luminascape_ach.js'), 'utf8');
ok(/createAchievements\(\{ game: "luminascape", defs: ACH_DEFS \}\)/.test(wire) && /createRules/.test(wire), 'wiring file creates the luminascape api + rules');
ok(/import\('\.\/luminascape_ach\.js'\)\.then\(m=>\{ _achR=m\.createLuminaAchievements\(\); \}\)\.catch\(/.test(html), 'index.html loads the wiring with a guarded dynamic import');
const fn = (head) => { const i = html.indexOf(head); if (i < 0) return ''; const rest = html.slice(i + head.length); const m = rest.search(/\n(?:async function |function |const [A-Za-z_]+\s*=|let |\/\*)/); return head + (m < 0 ? rest : rest.slice(0, m)); };
const site = (head, needle, label) => { const b = fn(head); ok(b.length > 40 && b.includes(needle), 'call site: ' + label + ' (in ' + head.trim() + ')'); };
site('function applyAt(x,z){', "_ach('stroke',brush.mode)", 'brush stroke (first_sculpt, first_paint)');
site('function doUndo(){', "_ach('undo')", 'undo (second_thoughts)');
site('async function saveWorldAs(name){', "if(ok)_ach('named')", 'named save (named_world)');
site('function eraseAt(cx,cy,deferUndo){', "_ach('erased',1)", 'erase one (clean_slate)');
site('function eraseArea(wx,wz,r){', "_ach('erased',rem.length)", 'erase area (clean_slate)');
site('function _eraseAreaStroke(wx,wz){', "_ach('erased',1)", 'erase stroke (clean_slate)');
for (const [k, mark] of [['tsunami', "toast('🌊 Tsunami!'); _ach('event','tsunami')"], ['blizzard', "toast('❄️ Blizzard!'); _ach('event','blizzard')"], ['volcano', "_eruptAt(x,z); toast('🌋 Eruption!'); _ach('event','volcano')"], ['earthquake', "_quakeAt(x,z); toast('🌎 Earthquake!'); _ach('event','earthquake')"]])
  site('function triggerEvent(kind,x,z){', mark, 'disaster ' + k + ' (nature_3, apocalypse)');
ok(/if\(brush\.mode!=='off'\)_ach\('strokeEnd'\); _paintPrev=null;/.test(html), 'stroke end counted on pointerup (strokes_50)');
ok(/const _m=buildRiver\(_riverPts\); if\(_m\)_ach\('river'\)/.test(html), 'river committed by the player, not by loading a save (first_river)');
ok(/if\(np\)_ach\('pond'\);/.test(html), 'pond dug by the player (ponds_3)');
ok(/if\(buildFence\(_fencePts\)\)_ach\('fence'\)/.test(html), 'fence built by the player (first_fence)');
ok(/if\(buildRoad\(_roadPts, brush\.roadKind, brush\.roadHalf\)\)_ach\('road'\)/.test(html), 'road laid by the player (first_road)');
for (const k of ['river', 'road', 'fence', 'pond']) ok((html.match(new RegExp("_ach\\('" + k + "'\\)", 'g')) || []).length === 1, 'exactly one ' + k + ' hook (the player commit, not a save load)');
ok(/^\s*if\(_river\)\{ _river=false;.*_ach\('river'\)/m.test(html), 'river hook sits in the pointer-up commit, where the player finishes drawing');
const tk = fn('function _achTick(){');
ok(/g==='Trees'/.test(tk) && /g==='Buildings'/.test(tk) && /g==='Animals'/.test(tk) && /placedObjects/.test(tk), 'tick counts Trees / Buildings / Animals from placedObjects');
ok(/species:Object\.keys\(_discovered\)\.length, speciesTotal:_fgCatalog\(\)\.length/.test(tk) && /biome:_biomeId/.test(tk) && /season:SEASON\.w/.test(tk) && /elev:Math\.sin\(\(DN\.t-0\.25\)\*Math\.PI\*2\)/.test(tk) && /storm:weather\.storm/.test(tk), 'tick snapshot fields (species, climate, season, sun, storm)');
ok(/setInterval\(\(\)=>\{ try\{ _achTick\(\); \}catch\(e\)\{\} \},1000\);/.test(html), 'tick runs once a second');

// ---- facts the rules rely on, read from the game source
const groupsOk = ['Trees:[', 'Buildings:[', 'Animals:['].every((g) => html.includes('  ' + g));
ok(groupsOk, 'PLACEABLES has Trees / Buildings / Animals groups');
const biomeIds = [...html.slice(html.indexOf('const BIOMES={'), html.indexOf("let _biomeId='meadow'")).matchAll(/^  ([a-z]+):\{ name:/gm)].map((m) => m[1]);
ok(JSON.stringify(biomeIds) === JSON.stringify(R.BIOME_IDS), 'BIOMES ids == rules BIOME_IDS: ' + JSON.stringify(biomeIds));
ok(/const SEASON_NAMES=\['Spring','Summer','Autumn','Winter'\]/.test(html) && /w:\[0,1,0,0\]/.test(html), 'four seasons, weights SEASON.w');
ok(/const elev=Math\.sin\(\(T-0\.25\)\*Math\.PI\*2\)/.test(html), 'game computes sun elevation with the same formula as the tick');
ok(/thunderstorm:\{wind:0\.6,rain:0\.85,storm:0\.85/.test(html) && /hurricane:\{wind:1\.0,rain:1\.0,storm:1\.0/.test(html), 'storm presets reach weather.storm >= 0.6');
ok(/function _fgIsLiving/.test(html) && /_fgDiscover\(name\)/.test(html) && /_fgDiscover\(key\)/.test(html), 'field guide discovers on placement (guide_*)');

// ---- slugs in achievements.json == slugs the rules unlocked
const a = [...all].sort(), b = slugs.slice().sort();
ok(JSON.stringify(a) === JSON.stringify(b), 'slugs unlocked by the driven rules == achievements.json (' + a.length + ' vs ' + b.length + '; missing ' + JSON.stringify(b.filter((x) => !all.has(x))) + ', extra ' + JSON.stringify(a.filter((x) => !b.includes(x))) + ')');
console.log('luminascape ach_rules.test: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
