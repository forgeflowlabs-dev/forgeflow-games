// GENESIS — credits and licences (the title's "Credits & licences", the game menu's): who made the game, and every
// third-party work shipped inside it with its notice and licence text, as the licences require — three.js (MIT), the
// Cormorant Garamond and Inter fonts (SIL Open Font License 1.1, packaged by Fontsource), and Vite's small runtime
// helper (MIT), and the webgl-noise simplex GLSL (MIT, Ashima Arts / Stefan Gustavson). The licence texts are the
// packages' own files, read at build time and loaded only when this window opens (webgl-noise's is quoted below).
// The recordings (audio/field.ts) follow: the CC BY pack with what was changed, as its licence asks, the CC0 ones by
// courtesy, and the licensed library only in a build that carries it.

import { Panel } from './panel.ts';
import { h, clear } from './dom.ts';
import { packUrls } from '../audio/field.ts';

interface Work { name: string; what: string; licence: string; notice: string; url: string; text: () => Promise<string> }

const raw = (m: Promise<{ default: string }>): Promise<string> => m.then((x) => x.default).catch(() => '');

/** webgl-noise ships no npm package here (its GLSL is adapted in render/shaders/noise.glsl.ts), so its notice is quoted */
const WEBGL_NOISE_LICENSE = `Copyright (C) 2011 by Ashima Arts (Simplex noise)
Copyright (C) 2011-2016 by Stefan Gustavson (Classic noise and others)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.`;

const WORKS: Work[] = [
  {
    name: 'three.js', what: 'the 3D engine every world is drawn with', licence: 'MIT License', notice: 'Copyright © 2010–2026 three.js authors',
    url: 'https://threejs.org', text: () => raw(import('../../node_modules/three/LICENSE?raw')),
  },
  {
    name: 'Cormorant Garamond', what: 'the serif of titles and names (via Fontsource)', licence: 'SIL Open Font License 1.1',
    notice: 'Copyright 2015 The Cormorant Project Authors (github.com/CatharsisFonts/Cormorant)', url: 'https://github.com/CatharsisFonts/Cormorant',
    text: () => raw(import('../../node_modules/@fontsource/cormorant-garamond/LICENSE?raw')),
  },
  {
    name: 'Inter', what: 'the sans of the interface (via Fontsource)', licence: 'SIL Open Font License 1.1',
    notice: 'Copyright 2016 The Inter Project Authors (github.com/rsms/inter)', url: 'https://rsms.me/inter/',
    text: () => raw(import('../../node_modules/@fontsource/inter/LICENSE?raw')),
  },
  {
    name: 'Vite', what: 'the build: a small module-preload helper ships inside the game', licence: 'MIT License',
    notice: 'Copyright (c) 2019-present, VoidZero Inc. and Vite contributors', url: 'https://vite.dev',
    text: () => raw(import('../../node_modules/vite/LICENSE.md?raw')).then((t) => t.split(/\n#{1,2} /)[0].replace(/^# Vite core license\s*/, '').trim()),
  },
  {
    name: 'webgl-noise', what: 'the simplex noise in the terrain, cloud and water shaders (its mod289 / permute / taylorInvSqrt helpers)', licence: 'MIT License',
    notice: 'Copyright (C) 2011 Ashima Arts (simplex noise), Copyright (C) 2011–2016 Stefan Gustavson; author Ian McEwan', url: 'https://github.com/stegu/webgl-noise',
    text: () => Promise.resolve(WEBGL_NOISE_LICENSE),
  },
  {
    name: 'Universal Animation Library and Mesh2Motion', what: 'how the people move (carried over to the game’s own figures)', licence: 'CC0 1.0 (public domain)',
    notice: 'Quaternius, quaternius.com; the Mesh2Motion authors, mesh2motion.org', url: 'https://creativecommons.org/publicdomain/zero/1.0/',
    text: () => Promise.resolve('Movement clips dedicated to the public domain under CC0 1.0: https://creativecommons.org/publicdomain/zero/1.0/'),
  },
  {
    name: 'Basis Universal', what: 'unpacks the photographed surfaces for the graphics card', licence: 'Apache License 2.0', notice: 'Copyright Binomial LLC; the transcoder as shipped with three.js, unchanged',
    url: 'https://github.com/BinomialLLC/basis_universal', text: () => raw(import('../../node_modules/typescript/LICENSE?raw')),
  },
  {
    name: 'Poly Haven', what: 'photographs of leaves, and of ground, bark, walls and roofs', licence: 'CC0 1.0 (public domain)', notice: 'polyhaven.com; levelled and packed for GENESIS',
    url: 'https://polyhaven.com', text: () => Promise.resolve('Photographed surfaces by the artists of Poly Haven (polyhaven.com), dedicated to the public domain under CC0 1.0: https://creativecommons.org/publicdomain/zero/1.0/'),
  },
];

/** the village things (lane town, render/life/things.ts): title, author, the id of its page on sketchfab.com */
const THINGS: [string, string, string][] = [
  ['Old Barrel', 'Alex Krush', '3a43551344fb4ef58c2fe9dc83efb627'],
  ['Rowboat', 'sofiemhoffmann', '496e7294637b43dd8979898745056137'],
  ['Medieval wooden cart', 'rakutin', 'c4ee19920e9b45aaa6ebe37839b1ad2a'],
  ['Medieval Well', 'GetDeadEntertainment', 'a418c9a0d9344ff5ac698b991c4b268f'],
  ['Campfire', 'Mandrake', '1f6834effb514d4c8a0fd34accb88251'],
  ['Ancient Clay Pot', 'AO-INTERACTIVE', 'd43e8a36001043c99e7e6c8549a4d7a7'],
  ['Sack Model and Texture', 'mAB_d', '6096e553446f4e21a232e1b0dcbe9ea2'],
  ['Vintage Basket Low', 'Daniyal Malik', 'a0cb29e815204d0b94346602e7736e6f'],
  ['Old wooden bucket', '_ (the name given on its page)', '7649d45e7d6f408b9b5929ab51895dfa'],
  ['Realistic boulder', 'Luke.G', '620936a382274ab5bc108e1a64e17adc'],
  ['Mossy rock pack', 'BigAngrySkyGames', '30bc3e883739403a9fde8c97b1d63471'],
  ['Log-001-lp', 'waffen2009', 'fc7c6c8d7f29405f86491680756cf0cb'],
  ['Wooden stump photogrammetry low poly', 'Control Shifté', 'ba9db574f58947d592a08c2a4d94547b'],
  ['Wooden Trough With Stone Stand. Lowpoly', 'Hakan Unlu', '673baf17c3bb43e8affd610eaf31cc8a'],
  ['Medieval stall', 'Cyril43', '4a5a40e78e4b481bafbb576303f992cd'],
  ['Rustic Wooden Dock', 'Evan16', 'a2d3be37c4184bc79480912a625a50f1'],
  ['Medieval Plough', 'Andy Woodhead', 'cd6921ec6eae484b93a31919d7fb106d'],
  ['Anvil', 'Josué Borghi', 'acd8d49956d544ce88a1d9cdfcad4ba5'],
  ['Bellows', 'Josué Borghi', '3fa6246868c94c38b4ba7e5ef586bdce'],
  ['Nordic Shield', 'Seth Santos', 'a9d087439546462ebfd266ae549e7554'],
  ['Tribal Drum (Free)', 'wolfgar74', '8d2f579dc5274a4f8a05210f3ba1ba22'],
  ['Tribal spear (Game ready)', 'PT34', '9fad84bca52d44a8ad66cfaf77c6a54d'],
];
WORKS.push({
  name: 'Village things', what: 'the barrels, jars, sacks, baskets, carts, wells, stalls, boats and tools that stand about the towns', licence: 'CC BY 4.0',
  notice: `models by ${[...new Set(THINGS.map((t) => t[1].replace(/ \(.*/, '')))].join(', ')}; made smaller and laid on one picture for GENESIS`,
  url: 'https://creativecommons.org/licenses/by/4.0/',
  text: () => Promise.resolve(`${THINGS.map(([t, by, id]) => `“${t}” by ${by}\nhttps://sketchfab.com/3d-models/${id}`).join('\n\n')}\n\nEach is licensed under the Creative Commons Attribution 4.0 International licence: https://creativecommons.org/licenses/by/4.0/\n\nChanged for GENESIS: fewer triangles, real sizes, all their pictures on one sheet, some colours toned down.`),
});

const CC0 = 'CC0 1.0 (public domain)';
const CC0_URL = 'https://creativecommons.org/publicdomain/zero/1.0/';
const cc0 = (name: string, by: string, from: string): Promise<string> => Promise.resolve(`${name}, ${by} (${from}).\n\nDedicated to the public domain under CC0 1.0: ${CC0_URL}\n\nCut and levelled for GENESIS.`);

/** the recordings a build can carry (_harness/fetch-private.mjs: the same credits stand in the packs) */
const SOUNDS: Work[] = [
  {
    name: 'Oculus Audio Pack 01', what: 'streams, a river, rapids and lake water', licence: 'CC BY 4.0', notice: '© Oculus VR, LLC; cut, looped and levelled for GENESIS',
    url: 'https://creativecommons.org/licenses/by/4.0/',
    text: () => Promise.resolve('“Oculus Audio Pack 01” by Oculus VR, LLC\nhttps://developers.meta.com/vr/downloads/package/oculus-audio-pack-1/\n\nLicensed under the Creative Commons Attribution 4.0 International License: https://creativecommons.org/licenses/by/4.0/\n\nChanges: cut, looped, levelled and compressed for GENESIS. Provided as it is, without warranty.'),
  },
  { name: 'Ambient Bird Sounds', what: 'birds of the forest', licence: CC0, notice: 'isaiah658, OpenGameArt.org', url: CC0_URL, text: () => cc0('Ambient Bird Sounds', 'isaiah658', 'opengameart.org') },
  { name: 'RPG Audio and Impact Sounds', what: 'blows of an axe', licence: CC0, notice: 'Kenney, kenney.nl', url: CC0_URL, text: () => cc0('RPG Audio and Impact Sounds', 'Kenney', 'kenney.nl') },
  { name: 'Red Library', what: 'shields and blades', licence: CC0, notice: 'USC School of Cinematic Arts and Sunset Editorial, preserved by Craig Smith, archive.org', url: CC0_URL, text: () => cc0('The “Red Library” of sound effects', 'USC School of Cinematic Arts and Sunset Editorial, preserved by Craig Smith', 'archive.org') },
];
/** only in a build that has them */
const LICENSED: Work = {
  name: 'Sonniss GDC Game Audio', what: 'sea, rivers, birds, insects, rain, fire, thunder, wood and stone', licence: 'Royalty-free licence', notice: 'recordings of many sound designers, for use inside the finished game only',
  url: 'https://sonniss.com/gameaudiogdc', text: () => Promise.resolve('Recordings from the Sonniss GDC Game Audio Bundles, licensed royalty-free for use inside games. They are part of this game and are not offered by themselves; they may not be taken out of it, passed on as sounds, or used to train machine-learning systems.\n\nhttps://sonniss.com/gameaudiogdc'),
};

export class Credits {
  readonly panel: Panel;
  private body: HTMLDivElement;

  constructor(parent: HTMLElement) {
    this.panel = new Panel(parent, { name: 'credits', title: 'Credits & licences', subtitle: 'who made it, and what it is made with', icon: 'credits', place: 'center', veil: true });
    this.body = h('div', { class: 'gn-credits' });
    this.panel.body.append(this.body);
    this.panel.onOpen = () => { this.render(); this.panel.body.scrollTop = 0; };
  }

  get isOpen(): boolean { return this.panel.isOpen; }
  open(): void { this.panel.open(); }
  close(): void { this.panel.close(); }

  private render(): void {
    clear(this.body);
    this.body.append(
      h('div', { class: 'gn-cr-game' },
        h('div', { class: 'gn-cr-mark', text: 'GENESIS' }),
        h('p', { text: 'A ForgeFlow game. Light a star, breathe air onto a dead world, pour seas, seed life — and watch a people find their own way.' }),
        h('p', { class: 'gn-cr-dim', text: 'The worlds and their weather, their peoples and animals, the light and much of the sound are made in code as you play. The music was composed for GENESIS and rendered from its own scores: the title theme “First Light”, a piece for each age of the people (stone, bronze, the middle ages, engines) with its day, night and tension voices, and four short calls between the god and the people (a prayer answered, a prophecy fulfilled, a sign, wrath). The sounds of water, birds, rain, fire, wood and stone are recordings, named below. The photographs of ground, walls and leaves and the things that stand about the towns are by others, named below; no music by others is used.' })),
      h('div', { class: 'gn-set-h', text: 'Third-party software and fonts' }));
    this.list(WORKS);
    this.body.append(h('div', { class: 'gn-set-h', text: 'Recorded sounds' }));
    this.list(packUrls().length > 1 ? [LICENSED, ...SOUNDS] : SOUNDS);
    this.body.append(h('p', { class: 'gn-cr-dim', text: 'The fonts are used under the SIL Open Font License 1.1 and may be used, studied, modified and redistributed with their notices; they are not sold by themselves. Open each entry for its full licence.' }));
  }

  private list(works: Work[]): void {
    for (const w of works) {
      const pre = h('pre', { class: 'gn-cr-text', text: 'Reading the licence…' });
      const details = h('details', { class: 'gn-cr-work' },
        h('summary', {},
          h('span', { class: 'gn-cr-name', text: w.name }),
          h('span', { class: 'gn-cr-lic', text: w.licence }),
          h('small', { text: `${w.what} · ${w.notice}` })),
        pre);
      let loaded = false;
      details.addEventListener('toggle', () => {
        if (!details.open || loaded) return;
        loaded = true;
        void w.text().then((t) => { pre.textContent = t || `${w.notice}. ${w.licence}: ${w.url}`; });
      });
      this.body.append(details);
    }
  }
}
