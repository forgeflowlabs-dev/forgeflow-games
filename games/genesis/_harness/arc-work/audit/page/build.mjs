// Builds the audit report page (static HTML, no script needed to read it): node build.mjs -> index.html
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));

// ── frame cost by system, ms of 98.5 (MAC-ROUND21, medians of 3). [name, sure, upTo, note]
const COST = [
  ['Water', 28.2, 47.9, 'The low figure is what you save by removing it from the full picture. The high one is its cost when it is the only thing left.'],
  ['Ground', 14.4, 34, 'Includes soft contact shadows, which have never been timed alone.'],
  ['Shadows', 15.8, 15.8, '17.6 of the 25 million triangles in each frame.'],
  ['Sky, clouds, glow, screen effects', 0, 16.7, 'Upper limit only: the test hit the 60 fps cap.'],
  ['Trees, plants, people in view', 3.7, 3.7, 'Only in the test view, which had no town or crowd in it.'],
];
// ── frames a second by window. [name, fps, kind]
const FPS = [
  ['Website window, ordinary screen (888 × 500)', 23, 'estimate'],
  ['Our test window (1686 × 963)', 10.1, 'measured'],
  ['Website window, MacBook screen (1776 × 1000)', 9.5, 'estimate'],
  ['Large MacBook window at full sharpness (2720 × 1194)', 5.7, 'estimate'],
  ['1440p, full screen', 5.1, 'estimate'],
  ['4K, full screen', 2.4, 'estimate'],
];
// ── scores out of 10 (reviewers' judgement; 8 = ready to sell)
const SCORE = [
  ['Living world and AI', 6, 'Deep and mostly believable, but the player cannot see much of it.'],
  ['Landscape, sky and water', 6, 'The forest, sunsets and open water are close to professional. Several visible bugs.'],
  ['Audio', 5, 'Good music, too little of it. The sea and wind sound the same.'],
  ['The Book of Ages', 5, 'Fine voice and real names. Some of what it says did not happen.'],
  ['Powers', 5, '229 of them, and they work. Prices do not follow effect.'],
  ['Gameplay depth', 4, 'Clear idea. Waiting beats playing, and choices are rare.'],
  ['Interface', 4, 'Handsome, but it covers a third to two thirds of the website window.'],
  ['First session', 4, 'Beautiful opening with a step that fails.'],
  ['Characters and animation', 4, 'Good at street level. Feet slide and most jobs share one movement.'],
  ['Towns', 3, 'Good houses in a scatter with no streets, and a wall that does not close.'],
  ['Saves and failures', 3, 'One autosave for every world. Crashes leave no way back.'],
  ['Frame rate', 2, '10 fps in the test window, and an estimated 6 in a large MacBook window.'],
  ['Combat', 2, 'A battle is over in one tick and nobody is seen fighting.'],
];

const PERF = [
  ['Critical', 'The game draws far more pixels than we ever tested', 'Ultra has no limit on picture size. Almost every modern graphics card is started on Ultra, and nothing reacts when it then runs at 3 fps. Our test window has 1.6 million pixels; a 4K screen has 8.3 million.', 'Build the “try a lighter picture” offer you approved on 15 November (it does not exist yet), add a picture-size choice, then a modern upscaler.', 'About 2× on a MacBook screen, the largest single gain', 'Medium, then Large'],
  ['Critical', 'Sea and ground are cut into triangles smaller than a pixel', 'Sea triangles average 1.5 pixels. With edge smoothing on, each sea pixel is worked out 2.35 times and each ground pixel 2.2 to 2.6 times. The sea uses the ground’s fine mesh although it is nearly flat.', 'A coarser mesh for deep water, then for ground where the shape does not change.', 'About 9–15 ms from water, 3–8 ms from ground', 'Medium'],
  ['High', 'Most shadows drawn can never be seen', 'Far trees are drawn into all four shadow layers wherever they stand: 10.3 million triangles where 1.2 million are needed. The sea bed is treated as a 120 m tall object, so it is drawn too.', 'Skip what cannot throw a shadow into the picture. 18 million triangles become about 4 million.', 'Up to 12 ms, picture unchanged', 'Medium'],
  ['High', 'Moving the camera stalls the processor', 'In the one recording we have of a zoom, 70 stalls took 6.5 of 15 seconds and the worst frame took 234 ms. 40 to 111 ground pieces were built per frame; the limit is meant to be 24.', 'Hold the limit and keep the old piece on screen until the new one is ready.', 'Smooth zooming; not visible in the average', 'Medium'],
  ['High', 'Trees behind the camera are drawn', 'Over a town 3.8 million tree triangles are drawn and 0.3 million are in view. In a forest it is 7.6 against 2.1 million.', 'Skip trees outside the picture.', 'Unknown until the town and forest test is run', 'Medium'],
  ['High', 'Start-up prepares 179 effects when the first picture needs 36', 'The bar reaches the end, then starts again. This is the likely cause of long loading on Windows, but we have no Windows trace yet.', 'Start the opening after the first 36 and prepare the rest behind it.', 'About 90 % less to prepare before play', 'Large'],
  ['Medium', 'Contact shadows are worked out under the sea, then thrown away', 'They run on the sea bed under every water pixel. More than half of the ground pieces in the test view are deep sea bed.', 'Skip both under deep water.', 'Never timed; in the new test', 'Small'],
  ['Medium', 'Memory is high and nobody has watched a full hour', 'About 0.9 GB on the graphics card and 0.7 GB in the page. Ground data alone takes 0.4 GB of the page.', 'One 60-minute run, then trim the ground data.', 'Safer on 8 GB laptops', 'Small to test'],
  ['Medium', 'High speeds outrun the simulation in large worlds', 'With about 400 people our server manages 190 to 410 steps a second where 3000× asks for 3,000. Your Mac is faster, but it has not been measured. Water flow is one of the largest parts.', 'Let quiet water sleep and spread out the once-an-hour work.', 'Truer fast speeds; no change at 1×', 'Medium'],
];

const CLEARED = [
  ['Physics and AI', 'They run on their own processor thread: 5 to 6 ms per step, and one step a second at normal speed.'],
  ['Draw calls', '919 per frame, costing 0.5 ms.'],
  ['The main processor thread', '9.2 of 98.5 ms with a still camera. The rest is waiting for the graphics card.'],
  ['Textures', 'The ground texture cache alone took the test view from 2.9 to 7.5 fps. With two water fixes it reached 10.1.'],
  ['Download size', 'About 1.6 MB before play begins.'],
];

const GAME = [
  ['Critical', 'Typing a power gives it for free', 'With 0 followers the menu refuses a meteor, an ice age or cracking the world. Typing the same wish does it at once and costs nothing. I re-ran six; all six worked.', 'Send typed wishes through the same gate and price.', 'Small'],
  ['Critical', 'The opening’s “give them fire” step fails', 'It needs 60 worship and a new player has 40. It is refused, yet the text then says “They know of fire now.” Failed in both worlds I re-ran. Our test missed it because it switches the belief rules off.', 'Make the guided steps free and let the text follow the real result.', 'Small'],
  ['High', 'A new world overwrites the last one', 'All worlds share one autosave. The old world is replaced about 90 seconds after you start another.', 'One autosave per world, keeping the last two.', 'Medium'],
  ['High', 'Crashes leave the player stranded', 'If the graphics card resets, the world goes black with no message and the planet never returns. If the simulation dies, the clock keeps running over a dead world.', 'A card that says the world is safe, with a button back to it.', 'Medium'],
  ['High', '“Survivable” wrath is not, and “Always gentle” forbids nothing', 'A 5-worship crater, open from the first minute, killed 30 of 30 people. After promising to be gentle, crater and Death each still killed all 30 and the promise counted as kept.', 'Put crater, Death and razing under the same limits; judge a promise by what happened.', 'Medium'],
  ['High', 'Waiting beats playing', 'A god who acts on day one and then stops becomes Known on day 21. One who acts kindly every day gets there on day 22, a harsh one on day 27.', 'Count only days on which people had a reason to speak of you.', 'Medium'],
  ['High', 'Belief has no tension', 'A town is won in one to three days. One free lightning strike a day takes faith from 0.12 to 0.88 in eight days and never grows old.', 'Repeats earn less, doubters remain for weeks, unanswered need costs trust.', 'Medium'],
  ['High', 'Almost nothing asks the player to decide', 'None or one decision card in 40 to 62 days, which is about two hours at 10×. The game knows only two kinds.', 'First the hints you already approved, then six to eight new kinds of choice.', 'Large'],
  ['High', 'The interface hides the world', 'At the website’s size panels cover 37 % at rest, about 50 % in the opening and up to 68 % while casting. The guide text runs into the god card.', 'A compact layout for small windows, and panels that fold while you aim.', 'Medium'],
  ['High', 'The text box misreads plain wishes', 'Of 151 phrases a newcomer might type, 49 were refused and 14 did something else. “Make it rain over the village” founds a new settlement.', 'Stricter matching, and ask before inventing something new.', 'Medium'],
  ['High', 'War hardly exists', 'In 8 of 8 worlds the towns had no land route to each other, and five long runs produced one war. When I forced a battle, 10 people died in a single tick, nobody was shown fighting, and the defenders went on crafting.', 'Longer routes, then battles that take time and can be watched and stopped.', 'Large'],
  ['High', 'Towns are scatter, not places', 'Houses sit on a spiral with every door facing the middle, and there are no streets. Each wall piece is placed 14 m further out than the last, so it never closes. All four towns of one world have the same 43 buildings.', 'Fix the wall first, then plan streets, a square and districts.', 'Small, then Large'],
  ['High', 'The Book of Ages says things that did not happen', 'It buries the dead after quakes that killed nobody, and leaves out the player’s own tornadoes and earthquakes.', 'Each sentence checks its facts; every age must tell your greatest act and what came of it.', 'Medium'],
  ['High', 'People’s lives are hidden', '57 to 100 % of prayer happens inside a house where you cannot see it. The dead vanish at once and there are no graves. Gifts change moods but not what people do.', 'Pray outdoors, bury the dead, gather around a gift.', 'Medium'],
  ['Medium', 'Pictures that look broken', 'A hard line across the sky near woods, tree trunks hanging in the air, a pier and boat on a lawn, ruler-straight river banks, people sunk into the ground.', 'Causes of the first two are found and small. The sunk people still need a cause.', 'Small to Medium'],
  ['Medium', 'Movement does not match the work', 'Walkers slide about 28 % at normal speed. Digging, farming, foraging and mining share one swing; healers hammer the sick.', 'Match step to speed, then add six or seven work movements.', 'Medium'],
  ['Medium', 'The “heavy wind” is mostly the sea', 'The sea and wind sounds are nearly the same low noise, and the sea never falls quiet. Below about 1.7 fps the music stops and only that noise is left.', 'A real surf sound, quiet when calm. Keep music playing at low frame rates.', 'Small'],
  ['Medium', 'Too little music and no silence', 'One loop of about a minute per era group plays some 35 times an hour. A meteor is barely louder than the background.', 'New pieces beside the approved ones, and rests between them.', 'Large'],
  ['Medium', 'Towns hoard', 'A world of 104 people had 238 storage pits and no food in its capital.', 'Stop gathering and building stores when there is enough.', 'Small'],
  ['Medium', '“Destroy the world” breaks the game', 'It kills everyone, then answers with a program error and leaves no world to play.', 'Check first and refuse.', 'Small'],
  ['Medium', 'Prices do not follow effect', 'All 28 disasters cost 100. An earthquake killed nobody on three worlds, while free lightning impresses people more. About ten powers are sold twice at different prices.', 'Price by measured effect and merge the pairs.', 'Medium'],
  ['Medium', 'Small, faint text', 'More than 100 text styles are under 12 pixels. Contrast is 2.4 to 4.3 where 4.5 is the usual minimum.', 'Raise both.', 'Small'],
  ['Medium', 'The automatic check has never passed', '18 runs on GitHub, no success, and it now watches a branch that does not exist.', 'Point it at the right branch and get one green run.', 'Small'],
];

const PLAN = [
  ['1', 'Repair what is broken', 'Do first. Small, and mostly independent of each other.', [
    ['Typed powers obey the gate', 'High', 'Small', 'Nothing'],
    ['Opening fire step works', 'High', 'Small', 'Decision 1'],
    ['Autosave per world; save confirmed before “Kept”', 'High', 'Medium', 'Nothing'],
    ['Way back after a crash', 'High', 'Medium', 'Autosave per world'],
    ['Crater, Death and razing under wrath; promises that bind', 'High', 'Medium', 'Nothing'],
    ['Sky line, floating trunks, town wall', 'Medium', 'Small', 'Nothing'],
    ['Sea sound; sound that returns after an interruption', 'Medium', 'Small', 'Nothing'],
    ['“Destroy the world” refused; automatic check green', 'Medium', 'Small', 'Nothing'],
  ]],
  ['2', 'Reach 15–25 fps', 'Same picture first, new techniques after.', [
    ['Skip shadows that cannot be seen', 'High', 'Medium', 'Nothing'],
    ['Coarser sea mesh; no work on the deep sea bed', 'High', 'Medium', 'Nothing'],
    ['Skip trees outside the picture', 'Unknown', 'Medium', 'Your town and forest test'],
    ['No stalls while zooming', 'High', 'Medium', 'Nothing'],
    ['Lighter-picture offer, picture-size choice, stricter Auto', 'High', 'Medium', 'Decision 2 for Auto only'],
    ['Upscaler, shown to you side by side', 'High', 'Large', 'Decision 3, and the steps above'],
    ['Start play after the first 36 effects', 'High', 'Large', 'A trace from your friend’s PC'],
  ]],
  ['3', 'Make it worth playing for hours', 'Only means something once typed powers obey the gate.', [
    ['The approved hints and automatic slow-down', 'High', 'Medium', 'Nothing'],
    ['Compact interface for the website window', 'High', 'Medium', 'Nothing'],
    ['Growth counts presence, not waiting', 'High', 'Medium', 'Decision 4'],
    ['Repeated wonders fade, doubt remains', 'High', 'Medium', 'Decision 5'],
    ['A Book that tells the truth', 'High', 'Medium', 'Promises that bind'],
    ['Text box that understands plain wishes', 'Medium', 'Medium', 'Typed powers gate'],
    ['Six to eight new kinds of choice', 'High', 'Large', 'Growth and belief changes; your approval of the wording'],
    ['Prices by effect, duplicates merged', 'Medium', 'Medium', 'Crater and Death fix; your approval of the list'],
  ]],
  ['4', 'Make the world show what it knows', 'The visible leap in quality.', [
    ['Prayer outdoors, burials, gatherings around gifts', 'High', 'Medium', 'Nothing'],
    ['Streets, a square, districts', 'High', 'Large', 'Town wall'],
    ['Movements for each kind of work', 'Medium', 'Medium', 'Nothing'],
    ['Routes between towns, then real battles', 'High', 'Large', 'Work movements'],
    ['Firelight that lights the ground', 'Medium', 'Medium', 'Frame-rate work'],
    ['More music, rests, louder great events', 'Medium', 'Large', 'Your ear'],
  ]],
  ['5', 'Release', 'After stages 1 and 2. Stages 3 and 4 can follow as updates.', [
    ['One-hour run; Safari and Firefox; a Windows PC', 'High', 'Small', 'Stage 2'],
    ['Upload to the live address and list it on the site', 'High', 'Small', 'Your PC or the site key'],
  ]],
];

const ASK = [
  ['May the opening’s guided steps be free?', 'Yes. It is a small exception to “every power costs”, and without it the first session breaks.'],
  ['May Auto judge weak graphics cards more strictly?', 'Yes. Today it starts nearly every card on Ultra, by my estimate even some that would run it at about 4 fps. Ultra itself is unchanged, your Mac keeps it, and anyone can switch back.'],
  ['May I build an upscaler for you to judge?', 'Yes. It draws about 45 % of the pixels and rebuilds the full picture from several frames, as most large games do. Nothing is switched on until you have compared the two side by side.'],
  ['Should only days with a reason to speak of you count toward growth?', 'Yes. The 1, 30, 150 and 360 day steps you set stay the same.'],
  ['Should a repeated wonder lose its effect for a while?', 'Yes. Black & White did something similar and you asked to stay clear of it, so this one is your call.'],
];

const LINK = (q) => 'https://forgeflow-games-cdn.isimcha85.workers.dev/genesis-next/index.html' + q;
const cam = (o) => '&bcam=' + encodeURIComponent(JSON.stringify(o));
const L1 = LINK('?bench=custom&breps=2&bv=town~|noshadow~shadows:0|nofartrees~fartrees:0|nolife~hide:life|noao~gtao:0|high~quality:high|medium~quality:medium|latecity~scenario:twoworlds-late|late100~scenario:twoworlds-late;speed:100|late1000~scenario:twoworlds-late;speed:1000' + cam({ mode: 'orbit', planet: 0, target: { kind: 'settlement', id: 1 }, dist: 160, tilt: 60, hour: 10, blend: 0 }));
const L2 = LINK('?bench=custom&breps=2&scenario=lookdev&source=lookdev&seed=20260&bv=forest~|noshadow~shadows:0|nofartrees~fartrees:0|noveg~hide:veg,cover;shadows:0|noao~gtao:0|nomsaa~msaa:0|high~quality:high|half~rscale:0.5' + cam({ mode: 'orbit', poi: 'forest', dist: 160, tilt: 60, hour: 9.5, blend: 0 }));
export const PROMPT = `GENESIS Mac test, round 23. Do not change any files or code.

1. Quit heavy apps. Plug the Mac in. Use one clean Chrome window with one tab, about 1686 x 963.
2. Open link A and leave the window in front, untouched, until the page shows a results table (about 30 minutes):
${L1}
3. Keep the results text file it downloads.
4. Do the same with link B (about 25 minutes):
${L2}
5. Send me both text files unchanged. If a step says FAILED or INVALID, leave it in.`;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const sev = (s) => `<span class="sev ${s.toLowerCase()}">${s}</span>`;
const costRows = COST.map(([n, a, b, t]) => {
  const label = a === b ? `${a.toFixed(0)} ms` : a === 0 ? `up to ${b.toFixed(0)} ms` : `${a.toFixed(0)}–${b.toFixed(0)} ms`;
  return `<div class="row"><b>${n}</b><div class="track"><i class="sure" style="width:${a * 2}%"></i><i class="may" style="width:${(b - a) * 2}%"></i></div><strong>${label}</strong><small>${t}</small></div>`;
}).join('');
const fpsRows = FPS.map(([n, f, k]) => `<div class="row fps"><b>${n}</b><div class="track"><u></u><i class="sure${k === 'measured' ? ' real' : ''}" style="width:${f * 100 / 30}%"></i></div><strong>${f} fps</strong><small>${k === 'measured' ? 'Measured' : 'Estimate'}</small></div>`).join('');
const scoreRows = SCORE.map(([n, s, t]) => `<div class="row"><b>${n}</b><div class="track"><i class="sure" style="width:${s * 10}%"></i></div><strong>${s}</strong><small>${t}</small></div>`).join('');
const perfRows = PERF.map((r) => `<article>${sev(r[0])}<h3>${r[1]}</h3><p>${r[2]}</p><p><b>Fix.</b> ${r[3]}</p><footer><span>Gain: ${r[4]}</span><span>Effort: ${r[5]}</span></footer></article>`).join('');
const gameRows = GAME.map((r) => `<article>${sev(r[0])}<h3>${r[1]}</h3><p>${r[2]}</p><p><b>Fix.</b> ${r[3]}</p><footer><span>Effort: ${r[4]}</span></footer></article>`).join('');
const planRows = PLAN.map(([n, t, d, items]) => `<section class="stage"><header><h3>Stage ${n}: ${t}</h3><p>${d}</p></header><table class="stack"><thead><tr><th>Work</th><th>Impact</th><th>Effort</th><th>Needs first</th></tr></thead><tbody>${items.map((i) => `<tr>${i.map((c, k) => `<td data-l="${['Work', 'Impact', 'Effort', 'Needs first'][k]}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table></section>`).join('');
const fig = (f, alt, cap) => `<figure><img src="${f}" alt="${alt}" loading="lazy"><figcaption>${cap}</figcaption></figure>`;

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>GENESIS game audit</title>
<meta name="claude:search" content="A two-part audit of the browser god game GENESIS: what makes it slow, measured system by system, and a critical review of graphics, towns, people, combat, interface, sound and story. It ends in a staged roadmap, a list of decisions and a test script to copy. Charts, screenshots and ranked findings.">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500;600&family=Inter:wght@400;500;600&display=swap">
<style>
:root{color-scheme:light dark;--bg:light-dark(#fff,#0d1b1e);--ink:light-dark(#10242a,#e8f0f0);--soft:light-dark(#4b6066,#a3b8bb);--line:light-dark(#d5dfe0,#26393d);--sea:light-dark(#0f4d59,#0f4450);--bar:light-dark(#1b7f92,#3fa9bd);--may:light-dark(#a9d3da,#24565f);--hot:light-dark(#c23b1e,#ff8a68);--tint:light-dark(#eef5f5,#13272b);--band:light-dark(#f7d9cb,#4a2c22)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}html{scroll-padding-top:64px}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 Inter,system-ui,sans-serif;overflow-x:clip}
h1,h2{font-family:"Cormorant Garamond",Georgia,serif;font-weight:600;line-height:1.05;margin:0;text-wrap:balance;font-variant-numeric:lining-nums}
h1{font-size:clamp(34px,5.4vw,56px)}h2{font-size:clamp(30px,3.6vw,42px)}h3{font-size:18px;line-height:1.3;margin:0;font-weight:600}
p{margin:0;max-width:70ch}.wrap{max-width:1160px;margin:0 auto;padding:0 20px}
.hero{background:var(--sea);color:#fff;padding:44px 0 40px}.hero .wrap{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);gap:36px;align-items:center}
.hero p{margin-top:18px;font-size:17px;color:#dcebec}.hero small{display:block;margin-top:18px;color:#b9d4d8;font-size:14px}.hero img{width:100%;display:block;border-radius:6px}
nav{position:sticky;top:0;background:var(--bg);border-bottom:1px solid var(--line);z-index:2}nav .wrap{display:flex;gap:22px;overflow-x:auto}nav a{flex:none;color:var(--ink);text-decoration:none;padding:13px 0;font-size:15px}nav a:hover{color:var(--hot)}
.part{padding:52px 0 8px}.part>.wrap>p{margin:14px 0 24px}
.keys{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:28px;padding:36px 20px 0}.keys div{border-top:2px solid var(--ink);padding-top:12px}.keys b{display:block;font-size:19px;line-height:1.3;margin-bottom:6px}
.chart{background:var(--tint);padding:22px 24px;border-radius:6px;margin-bottom:26px}.chart h3{margin-bottom:4px}.chart>p{color:var(--soft);font-size:15px;margin-bottom:16px}
.row{display:grid;grid-template-columns:minmax(0,15em) minmax(0,1fr) 6.5em;gap:2px 16px;align-items:center;padding:9px 0;border-top:1px solid var(--line)}.row b{font-weight:500}.row strong{font-variant-numeric:tabular-nums;font-weight:600;text-align:right}.row small{grid-column:2/4;font-size:14px;color:var(--soft)}
.track{height:16px;display:flex;position:relative}.track i{height:100%;position:relative}.sure{background:var(--bar)}.may{background:repeating-linear-gradient(135deg,var(--may) 0 5px,transparent 5px 8px);border:1px solid var(--bar);border-left:0}.track i:last-child{border-radius:0 4px 4px 0}
.fps u{position:absolute;inset:-9px auto -9px 50%;width:33.33%;background:var(--band)}.fps .real{background:var(--hot)}
.list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 40px;margin-bottom:30px}article{border-top:1px solid var(--line);padding:18px 0 20px;display:flex;flex-direction:column;gap:7px;align-items:flex-start}article p{font-size:15.5px}article footer{display:flex;flex-wrap:wrap;gap:4px 20px;font-size:14px;color:var(--soft)}
.sev{font-size:13px;font-weight:600;padding:2px 9px;border-radius:4px;border:1px solid currentColor}.critical{background:#b5331a;color:#fff;border-color:#b5331a}.high{color:var(--hot)}.medium{color:var(--soft)}
dl{display:grid;grid-template-columns:minmax(0,13em) minmax(0,1fr);gap:0 24px;margin:16px 0 30px}dt,dd{margin:0;padding:10px 0;border-top:1px solid var(--line)}dt{font-weight:600}
.pics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:22px;margin:4px 0 32px}figure{margin:0}figure img{width:100%;aspect-ratio:16/9;object-fit:cover;display:block;border-radius:4px}figcaption{font-size:14.5px;margin-top:8px;color:var(--soft)}
.stage{margin-bottom:30px}.stage header p{color:var(--soft);margin-top:2px}table{width:100%;border-collapse:collapse;margin-top:10px;font-size:15.5px}th{text-align:start;font-weight:500;color:var(--soft);font-size:14px}th,td{padding:9px 14px 9px 0;border-bottom:1px solid var(--line);vertical-align:top}td:first-child{font-weight:500;width:44%}td:nth-child(2),td:nth-child(3){width:14%}
ol.ask{list-style:none;padding:0;margin:0 0 30px;display:grid;gap:0;counter-reset:n}ol.ask li{border-top:1px solid var(--line);padding:16px 0 16px 44px;position:relative;counter-increment:n}ol.ask li::before{content:counter(n);position:absolute;left:0;top:10px;font:600 28px/1.2 "Cormorant Garamond",Georgia,serif;color:var(--hot)}
pre{background:var(--tint);padding:18px;border-radius:6px;font:13.5px/1.5 ui-monospace,Menlo,monospace;white-space:pre-wrap;overflow-wrap:anywhere;margin:10px 0 0}button{font:500 15px Inter,system-ui,sans-serif;min-height:44px;padding:0 18px;border:0;border-radius:5px;background:var(--sea);color:#fff;cursor:pointer}button:focus-visible,a:focus-visible{outline:3px solid var(--hot);outline-offset:2px}
.end{background:var(--sea);color:#dcebec;margin-top:40px;padding:36px 0}.end h2{color:#fff}.end ul{margin:16px 0 0;padding-left:20px;max-width:75ch}.end li{margin-bottom:7px}
.part a{color:var(--bar)}
@media(max-width:820px){.hero .wrap,.list,.keys{grid-template-columns:minmax(0,1fr)}.pics{grid-template-columns:repeat(2,minmax(0,1fr))}nav{position:static}}
@media(max-width:600px){.row{grid-template-columns:minmax(0,1fr) auto}.row .track{grid-row:2;grid-column:1/3}.row small{grid-column:1/3}.fps u{inset-block:0}.pics,dl{grid-template-columns:minmax(0,1fr)}dd{border:0;padding-top:0}.chart{padding:18px 16px}.stack thead{display:none}.stack tr{display:grid;padding-block:10px;border-bottom:1px solid var(--line)}.stack td,.stack td:first-child{display:flow-root;border:0;padding:3px 0;width:auto}.stack td+td::before{content:attr(data-l);float:left;width:7.5em;color:var(--soft)}}
</style></head><body>
<header class="hero"><div class="wrap"><div><h1>GENESIS is slow because it draws too much, and thin because it rarely asks you to choose</h1>
<p>Water, ground and shadows take about 80 % of each frame. AI, physics and draw calls are not the problem. Behind the frame rate sits a deep simulation that the player can bypass, wait out or fail to notice.</p>
<small>Audit of 22 December 2026, build 6a784da2. No game code was changed.</small></div>
<img src="forest.jpg" alt="A palm forest under a blue sky with one large cloud, drawn by the game"></div></header>
<nav><div class="wrap"><a href="#speed">Frame rate</a><a href="#game">The game</a><a href="#compare">Other games</a><a href="#plan">Roadmap</a><a href="#ask">Your decisions</a><a href="#test">Mac test</a><a href="#limits">Not checked</a></div></nav>
<div class="wrap keys">
<div><b>15 fps is within reach on Ultra, but not everywhere</b>Drawing less that nobody sees should bring the test window from 10 to about 14–16 fps with the same picture. A MacBook or 4K screen at full sharpness also needs an upscaler.</div>
<div><b>Two broken rules undermine the whole game</b>Any power is free if you type it, and the opening’s fire step is refused to every new player. Both are small fixes.</div>
<div><b>The world is richer than it looks</b>People, belief, trade and history work underneath. Little of it reaches the screen: hidden prayer, instant battles, vanishing dead, towns without streets.</div>
</div>
<section class="part" id="speed"><div class="wrap"><h2>Phase 1: where each frame goes</h2>
<p>Your Mac needs 98.5 ms for one frame on Ultra, which is 10 fps. The target of 15–25 fps means 66 to 40 ms. These figures come from switching each system off on your Mac, three times each.</p>
<div class="chart"><h3>Cost per frame by system</h3><p>Solid is certain. Striped is the most it could be, because the parts overlap on the graphics card and do not add up exactly. Full width is 50 ms.</p>${costRows}</div>
<div class="chart"><h3>Frame rate by window size, Ultra on your M5</h3><p>The shaded band is the target. Only the red bar was measured; the others are calculated from two measured sizes.</p>${fpsRows}</div>
<h3>What is not slowing it down</h3><dl>${CLEARED.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl>
<h3>Problems, worst first</h3><p>Gains are estimates from the amount of work removed, until they are timed on your Mac.</p><div class="list">${perfRows}</div></div></section>
<section class="part" id="game"><div class="wrap"><h2>Phase 2: how good is the game?</h2>
<p>Scores out of 10 are judgement, not measurement. 8 means ready to sell beside professional games.</p>
<div class="chart">${scoreRows}</div>
<div class="pics">${fig('trunk.jpg', 'A village with a dark palm trunk hanging in mid-air in the centre', 'A palm trunk hangs over the village. Trees in the way of the camera dissolve in 3 m blocks instead of 25 cm ones.')}${fig('seam.jpg', 'Sunset over the sea with a hard horizontal line across the clouds', 'A hard line cuts across the sunset. The forest haze switches off at one exact angle.')}${fig('wall.jpg', 'A town at night with single wall pieces standing far out on the plain', 'Five wall pieces stand alone on the horizon. Each is placed 14 m further out than the last.')}${fig('city.jpg', 'A late town seen from above with a stone pier and a boat on grass', 'A late-era town: no streets, and a pier with a boat on the lawn.')}${fig('whisper.jpg', 'The opening text drawn across the god card and notices', 'The first session at website size. The guide text runs into the god card and the notices.')}${fig('dusk.jpg', 'A village in low orange light with lit windows', 'What it can be: the same village at dusk.')}</div>
<p>Pictures were made here on Medium with a software renderer. The floating trees and lone wall pieces also appear in your own Ultra screenshots.</p>
<h3>Problems, worst first</h3><div class="list">${gameRows}</div>
<h3>What already works well</h3><p>All 229 powers run, and only one ends in an error. Kind and harsh gods both make progress. No kind of player got stuck. The tower story in “One speech” is the best moment in the game. In one long run a famine led to a town breaking away, a war and a tribute, all without a script. Refusals explain themselves, and damaged saves are turned away safely.</p></div></section>
<section class="part" id="compare"><div class="wrap"><h2>Beside other god games</h2><p>GENESIS already has more under the surface than most of these. What they do better is make the player feel it quickly.</p>
<dl><dt>WorldBox</dt><dd>About 95 % positive on <a href="https://store.steampowered.com/app/1206560/WorldBox__God_Simulator/">Steam</a>. Every power has an instant, visible result. Players complain of limited depth and slow late games. In GENESIS about 3 in 10 powers cast on a town leave people almost unmoved.</dd>
<dt>Black &amp; White</dt><dd>Villagers grow <a href="https://en.wikipedia.org/wiki/Black_%26_White_(video_game)">bored of a repeated miracle</a>, so the player has to vary the show. Here the same free lightning works every day.</dd>
<dt>Godus</dt><dd>Reviewers called it <a href="https://www.pocketgamer.com/godus/review/">dull and repetitive</a>, with powers of little use and little consequence. GENESIS risks the same verdict while waiting is the best strategy and choices are rare.</dd>
<dt>Large 3D games</dt><dd>Upscalers such as <a href="https://gpuopen.com/fsr2/">FSR 2</a> draw about 45 % of the pixels at their Quality setting and rebuild the rest. GENESIS draws every pixel in full.</dd></dl></div></section>
<section class="part" id="plan"><div class="wrap"><h2>Roadmap</h2><p>Stages 1 and 2 make it releasable. Stages 3 and 4 make it worth recommending.</p>${planRows}</div></section>
<section class="part" id="ask"><div class="wrap"><h2>Five decisions for you</h2><ol class="ask">${ASK.map(([q, a]) => `<li><h3>${q}</h3><p>My recommendation: ${a}</p></li>`).join('')}</ol></div></section>
<section class="part" id="test"><div class="wrap"><h2>The Mac test that would settle the rest</h2><p>Almost all of our 163 Mac reports show one view: an empty coast on day 1. These two links time a town, a late city, a forest, the other quality levels and fast speeds without anyone touching the Mac. About an hour in total.</p><button id="copy" type="button">Copy the prompt</button><pre id="prompt">${esc(PROMPT)}</pre></div></section>
<section class="end" id="limits"><div class="wrap"><h2>What this audit did not check</h2><ul>
<li>No Windows PC, no Firefox and no Safari. The cause of your friend’s 3 fps is not proven. The genesis-preview link still holds the older build without the fixes, and I believe that is the one your friend opened.</li>
<li>Towns, forests, storms, night, fast speeds and the lower quality levels have never been timed on a real graphics card with today’s fixes.</li>
<li>The zooming problem rests on one recording.</li>
<li>Late eras and the highest rank were not played through. No real player other than you has been watched.</li>
<li>Seven review areas were started. Five were cut short by the usage limit, so I finished them from their notes. I repeated the two critical game findings, the promise and the battle myself; the remaining findings rest on one reviewer’s test or on reading the code.</li>
<li>All 1,061 automatic tests ran: 1,059 passed. The two simulation speed tests could not be judged, because this server is about 2.3 times slower than the one their limits were set on. Side by side, today’s code is within about 10 % of the older version.</li>
</ul></div></section>
<script>{const b=document.getElementById('copy');b.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(document.getElementById('prompt').textContent);b.textContent='Copied'}catch{b.textContent='Select the text below and copy it'}})}</script>
</body></html>`;
writeFileSync(join(here, 'index.html'), html);
writeFileSync(join(here, '..', 'MAC-ROUND23-prompt.txt'), PROMPT + '\n');
console.log('page', (html.length / 1024).toFixed(0), 'KB');
