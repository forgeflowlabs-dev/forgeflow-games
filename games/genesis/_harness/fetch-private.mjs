// GENESIS — the recordings: cuts, loops, levels and packs them for the game.
//
//   node _harness/fetch-private.mjs [--store=<clone of forgeflow-private-sounds>] [--cache=<dir>]
//       -> private/sound.pack     (ignored by git: this repository is PUBLIC and these recordings may not be passed on)
//   node _harness/fetch-private.mjs --set=open [--store=<clone of forgeflow-sdk>]
//       -> src/audio/recordings/open.pack   (CC0 / CC BY pieces: in the repository, with their credit lines)
//
// The private store holds professional recordings (Sonniss GDC Game Audio bundles) the owner may use INSIDE his finished
// games: never as loose files, never in a public repository, never for training AI. So: this script writes them to
// `private/` alone (it refuses when git would not ignore the output), as ONE packed file; `vite build` takes that file
// into the build when it is there (src/audio/field.ts). Without it the game builds and plays with the open pieces and the
// synthesized sound. Nothing here writes to the stores, and the stores' raw files only ever touch the cache directory
// (default: a fresh directory under the system's temp dir, removed at the end).
//
// Needs `git` and `ffmpeg` with libopus. The stores may be clones without files (`git clone --filter=blob:none
// --no-checkout`): each file is read with `git show`. Every source is checked against the sha256 below first.
//
// The pack: 'GSP1', u32 length of the JSON, the JSON (see `index` at the end), then the Ogg Opus clips one after the
// other, all bytes after the header XORed with a fixed pattern (so that the file is not a bag of playable sound files).

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const SET = arg('set', 'private');
const SONNISS = 'Sonniss GDC Game Audio licence (royalty-free, no attribution, not for AI training)';

// ───────────────────────────── the cuts ─────────────────────────────
// loop: [from, to, crossfade] seconds, made seamless by folding the crossfade's end over the start
// shots: [[from, to], …] each a variant (id.0, id.1, …); onsets: blows found near these times, `len` seconds each
// ch / sr: how the game decodes it (memory = seconds x ch x sr x 4 bytes); af: ffmpeg filters before the cut is levelled
const PRIVATE = [
  // ── water ──
  { src: 'water-shore/WATRSurf_Ocean Medium to Large Rocks 02 Loop_Cascadia Shore Waves.wav', sha: 'bcb526141a7e896df8b95ec97c7adba5bc7be2b24b5ac38d13689202be953992',
    parts: ['large/water-shore/WATRSurf_Ocean Medium to Large Rocks 02 Loop_Cascadia Shore Waves.wav.part00', 'large/water-shore/WATRSurf_Ocean Medium to Large Rocks 02 Loop_Cascadia Shore Waves.wav.part01'],
    cuts: [{ id: 'sea.surf', loop: [22, 66, 4], ch: 1, sr: 24000, af: 'highpass=f=70,bass=g=-9:f=160:w=0.8,treble=g=7:f=2600:w=0.7' }] },
  { src: 'water-shore/WATRLap_Lake Small Sandy Beach Loop_Cascadia Shore Waves.wav', sha: '4139a537ea9192ab8938c8b7000917f24ecdb3963b1aefbc9a26d2b907fc5f22', cuts: [{ id: 'sea.lap', loop: [30, 66, 3], lufs: -22, ch: 1, sr: 32000, af: 'highpass=f=140' }] },
  { src: 'water-shore/WATRSurf_Ocean Hydrophone In Sand Large Near Single 01 _Cascadia Shore Waves.wav', sha: 'a32e71506d1240649a3c8052eb43fd8d44ff0bf16f5ca34088b7f46000fffffa', cuts: [{ id: 'sea.under', loop: [14.5, 35, 4], ch: 1, sr: 12000, af: 'highpass=f=40' }] },
  { src: 'water-stream/Stream - LIGHT - Medium Speed - Flow - Left-Heavy Trickles.wav', sha: 'd1ca77169ee89b387496dff639e70f14e9cbe73e7533a8562fb4efeedff1563c', cuts: [{ id: 'water.stream', loop: [1.5, 30.5, 3], ch: 1, sr: 32000, af: 'highpass=f=260,treble=g=4:f=3000:w=0.7' }] },
  { src: 'water-stream/River_02.wav', sha: '658d15927699c179a82cecc7a64918424ba87018843951f4f7e29dfc6b0ebd43', cuts: [{ id: 'water.river', loop: [20, 52, 3], ch: 1, sr: 32000, af: 'highpass=f=120' }] },
  { src: 'water-stream/Stream - STRONG - Medium Speed - Flow - Gush - Thick Surge with Tonal Burbling.wav', sha: '7b9e14f38e3e46b008305d6611ed6677d5f6fc881cff1b47ab587df0927ac928', cuts: [{ id: 'water.rapid', loop: [2, 29, 3], ch: 1, sr: 24000, af: 'highpass=f=60' }] },
  { src: 'water-foley/WATRImpt_Impact20_InMotionAudio_Submerge.wav', sha: '2d49354c429074cf79a5a5bd9724aaab83ef466f434e27bd6c32bc6be1c08a46', cuts: [{ id: 'splash', shots: [[0, 1.85]], ch: 1, sr: 24000 }] },
  // ── birds and insects ──
  { src: 'ambience-forest-fantasy/AMBForst_Spring Afternoon Edge of Mixed Forest Yellowhammer Eurasian Blackcap Tree Pipit Insects_JSE_FA.wav', sha: '23e7dc1aa4431a953d898ae5c9b0f36ca20fef9dc144cdb74a3f39180e9afded',
    cuts: [
      { id: 'birds.forest', loop: [4, 46, 4], ch: 2, sr: 24000, af: 'highpass=f=1300,highpass=f=1300' },
      { id: 'bird.field', shots: [[1.55, 3.3], [49.2, 50.9], [51.9, 54.8], [33.2, 35.5], [72.9, 74.1]], ch: 1, sr: 32000, af: 'highpass=f=2200,highpass=f=2200,afftdn=nr=18:nf=-46' },
    ] },
  { src: 'ambience-forest-fantasy/AMBForst_Forest04_InMotionAudio_TheForestSamples.wav', sha: 'dcde96fb6147cfb870347e5a29b730e961b64a9e3444606f2fb84d6154a8b60f', cuts: [{ id: 'birds.taiga', loop: [12, 50, 4], ch: 2, sr: 24000, af: 'highpass=f=1000,highpass=f=1000' }] },
  { src: 'ambience-forest-fantasy/AMBBird_Cicadas, Crickets, Insects, Birds, Nature,_Jake Fielding_Sounds of Spain_02.wav', sha: '4284928e6bc0b0da70351003991c6443369820c5c08dd03f2235394385c09893',
    cuts: [
      { id: 'insects.night', loop: [25, 56, 3], ch: 1, sr: 32000, af: 'highpass=f=3000,highpass=f=3000,lowpass=f=9500' },
      { id: 'insects.day', loop: [93, 121, 3], ch: 1, sr: 32000, af: 'highpass=f=2200,highpass=f=2200,lowpass=f=9500' },
    ] },
  { src: 'bird/BIRDSong_Bird, Nature, Isolated, Spain_Jake Fielding_Sounds of Spain.wav', sha: 'c075745ab27c3e2297137f652860274d8243cd783d642fde803b35eef54a657a',
    cuts: [{ id: 'bird.song', shots: [[0.05, 1.8], [3.5, 5.15], [6.65, 8.4], [9.38, 11.6], [13.65, 14.9], [15.95, 18.8], [20.4, 23.1], [27.5, 29.7], [30.5, 33], [39, 40.85]], ch: 1, sr: 32000, af: 'highpass=f=1200' }] },
  { src: 'bird/BIRDMisc_Green Woodpeckers Calling On Lakeshore Far Away_JSE_FoN.wav', sha: '1670e12b4db7ca8b19488b7be5e9bc02a64592fb4bf706dfff78432716d293c2', cuts: [{ id: 'bird.pecker', shots: [[2.7, 5.5], [7.4, 9], [10.55, 12.2], [14.15, 15.6], [22.65, 24.2]], ch: 1, sr: 24000, af: 'highpass=f=500' }] },
  { src: 'bird/BIRDPrey_Red Kite Call, Screech, Bird of Prey, Hawk,_Jake Fielding_Red Kite_02.wav', sha: '99f61c8671a0c056df3ded5192c3009a067303bf600f4e26074fe254de04c5ed', cuts: [{ id: 'bird.raptor', shots: [[0.1, 2.15], [5.35, 7.3], [12.75, 14.6], [15.2, 17.1]], ch: 1, sr: 24000, af: 'highpass=f=900' }] },
  // ── animals ──
  { src: 'animal/BIRDFowl_Rooster Call-12_MWSFX_FA.wav', sha: '90265fd5240f1b2a68520c0fc68710cfc3c039c9ac64916f6f942a7f303c918d', cuts: [{ id: 'animal.rooster', shots: [[0, 2.5]], ch: 1, sr: 24000, af: 'highpass=f=300' }] },
  { src: 'animal/ANMLFarm_Pig Squeal and Snort-18_MWSFX_FA.wav', sha: '59a32eb923386fd8449011bcbf164ba712b74c13a201890d661d9e51ac67fc26', cuts: [{ id: 'animal.pig', shots: [[0, 1.55]], ch: 1, sr: 24000, af: 'highpass=f=120' }] },
  { src: 'animal/ANMLHors_Horse, Quarter Horse, Mare, Snort_Uberduo_HORS_Stereo-001.wav', sha: '609e0c2d120be4ce4242f229b545b3964cb13075f2d45912584d19d154d81dc7', cuts: [{ id: 'animal.horse', shots: [[0, 1]], ch: 1, sr: 24000, af: 'highpass=f=80' }] },
  { src: 'animal/ANMLHors_Horse, Quarter Horse, Mare, Snort_Uberduo_HORS_Mono-002.wav', sha: '7c092518862bf92471d5b711ab3b0a75fd9d88c3a9297928036476ea38ce0db1', cuts: [{ id: 'animal.horse2', shots: [[0, 0.74]], ch: 1, sr: 24000, af: 'highpass=f=80' }] },
  // ── air, rain, thunder, fire ──
  { src: 'weather-wind/WIND_Wind, Soft Wind Howling, Soft Leaves Rustle on Concrete_KS_Spatial Counstryside-Stereo_KSL_KS011.wav', sha: '77fcc3cee261816076cf56037380aa40ea722e386ee56b8cead422f16d8b3dce', cuts: [{ id: 'wind.leaves', loop: [45, 84, 4], ch: 1, sr: 24000, af: 'highpass=f=280,highpass=f=280' }] },
  { src: 'weather-wind/VEGEMisc_CornStalkMovements20_InMotionAudio_SoundoftheCorn.wav', sha: 'dc27f32b00c737c54087163b7343f509fdbbfd62b86141b7562196a601def58c', cuts: [{ id: 'wind.crops', loop: [0.1, 9.2, 1.2], ch: 1, sr: 32000, af: 'highpass=f=400' }] },
  { src: 'weather-rain-thunder/RAINMetl_Rain, Water Gurgling and Spraying in Gutter during Rainstorm, Distant Thunder Rumble_KS_Spatial Rain & Thunders-Surround_KSL_KS010.wav', sha: '65dfeb5716bef74cb6e18ace12363760b1183df2de9fa3dd41b2a40818645d62', cuts: [{ id: 'rain', loop: [62, 95, 3], ch: 1, sr: 32000, af: 'pan=mono|c0=0.5*c0+0.5*c1,highpass=f=750,highpass=f=750' }] },
  { src: 'weather-rain-thunder/RAIN_Distant Thunder and Rain Long Thunderstorm C_BOLT_BackyardRain_UsiPro.wav', sha: 'c3d3089ff4a212f65dd416b015c6644641091b8eae02913f1f2b89a3d58177c0', cuts: [{ id: 'thunder.far', shots: [[2.9, 9.4], [75.2, 84], [107.8, 117], [39.7, 45]], ch: 1, sr: 12000, af: 'highpass=f=35' }] },
  { src: 'fire/FIREMisc_Fire Crackling In A Woodstove_UberDuo_WOOD.wav', sha: '94e204a918003f163ca05afb2d22fbf7d27783d5ca9c269d4c811f9ddae54dac', cuts: [{ id: 'fire', loop: [0.1, 14.9, 1], lufs: -27, ch: 1, sr: 32000, af: 'highpass=f=250,treble=g=-8:f=5000:w=0.6' }] },
  // ── stone, wood, doors, rope, shields ──
  { src: 'rumble-earthquake/Bluezone_BC0292_alien_tripod_debris_rock_collapse_earthquake_rumble_large_005.wav', sha: '78a08c9aafd139c50b887e2b81d40006498019b270bf776a28f578625376cc19', cuts: [{ id: 'collapse', shots: [[0, 5.6]], ch: 1, sr: 24000, af: 'highpass=f=35' }] },
  { src: 'impact-stone/Bluezone_BC0297_stone_impact_015.wav', sha: '6db60f6559e180ffcb0addeacfa3394bb5734ec8ff0025f77dafb8d121de05cb', cuts: [{ id: 'stone', shots: [[0, 1.3]], ch: 1, sr: 32000 }] },
  { src: 'impact-stone/Bluezone_BC0297_stone_impact_041.wav', sha: '5fc936f32689e387cd14545d9f805dfe1363b7b30a26e015938155f12ef0e3fd', cuts: [{ id: 'stone', shots: [[0, 1.5]], ch: 1, sr: 32000 }] },
  { src: 'impact-stone/Bluezone_BC0297_stone_impact_hammer_015.wav', sha: 'f3d57b4446f7805219122d1f9ae73db3c271379c34eaba4f091b72b118acd4d9', cuts: [{ id: 'stone', shots: [[0, 0.65]], ch: 1, sr: 32000 }] },
  { src: 'impact-wood/WOODImpt_Drops20_InMotionAudio_Wood.wav', sha: 'df61a70400e3a504bb656d253bcc813c9056b6fef5e547cf2e0a77346e31e243', cuts: [{ id: 'wood', shots: [[0, 0.55]], ch: 1, sr: 32000 }] },
  { src: 'impact-wood/WOODFric_Scrapes09_InMotionAudio_Wood.wav', sha: '266a78885ce27d7e8991d21465306d2369a2ce103ceef29e2acc23d0417f3ec8', cuts: [{ id: 'wood', shots: [[0, 0.58]], ch: 1, sr: 32000, gain: 0.6 }] },
  { src: 'impact-wood/WOODBrk_Snap09_InMotionAudio_Wood.wav', sha: 'c8ca96d19dba70c7e1c186c9026fe6ac01e2e49241626d9eef8f3a800fc24a0c', cuts: [{ id: 'wood.snap', shots: [[0.08, 0.85]], ch: 1, sr: 32000 }] },
  { src: 'impact-wood/WOODBrk_Tree Crack and Fall-13_MWSFX_TJ.wav', sha: '1dd1862533856730b24d6c18694aeb75ba3f2e0380dbe18c24626bc3a426a947', cuts: [{ id: 'tree.fall', shots: [[0, 4.6]], ch: 1, sr: 32000 }] },
  { src: 'explosion-destruction/WOODCrsh_Designed Wood Crash And Debris 13_DDUMAIS_NONE.wav', sha: '6e03c323dd0f56c1b20bf327f2d1f4d693caf35e91951f68a2173b8e5e4635c3', cuts: [{ id: 'wood.crash', shots: [[0, 1.6]], ch: 1, sr: 32000, af: 'highpass=f=50' }] },
  // single blows only: no voices, no crowd (cut between the hammer's strokes)
  { src: 'ambience-crowd-sport/AMBCnst_Hammering, Tools, Tent, Reverb_JF_Circus.wav', sha: 'da7232735cccd0cf31a5e37a5697124c2da4566849f11bd66d1538523d46a92f', cuts: [{ id: 'hammer', onsets: [91.53, 94.46, 101.29, 102.97, 105.09], len: 0.36, ch: 1, sr: 32000, af: 'highpass=f=350' }] },
  { src: 'weapon-melee/WEAPArmr_Metal Shield Block Hits_JSE_MW.wav', sha: '14c1084c159fe13a420bdaa6a451fad61dbc07073c7354c714037ef91c86ff45', cuts: [{ id: 'shield', shots: [[0, 0.9], [2.4, 3.4], [4.78, 5.7], [7.22, 8.2], [9.6, 10.6]], ch: 1, sr: 32000, af: 'highpass=f=90' }] },
  { src: 'door-gate/DOORCreak_Wooden Door, Opening and Closing 09_RogueWaves_CreakingDoor.wav', sha: '9262188d52113c98925748c83355d9c9a872a356d96a96803c8bf05798f62c52', cuts: [{ id: 'door', shots: [[0.72, 2.3], [3.1, 4.66]], ch: 1, sr: 24000, af: 'highpass=f=200' }, { id: 'door.shut', shots: [[4.66, 5.9]], ch: 1, sr: 24000, af: 'highpass=f=70' }] },
  { src: 'door-gate/DOORGate_Wooden Metal Hinge Creaks_Jake Fielding_Squeaky Gates.wav', sha: 'a2b0266afb4aa65a63482d8dd739ef7f4fdbead0fad1c0bdba88e3a38a13038d', cuts: [{ id: 'hinge', shots: [[9.7, 10.4], [11.5, 12.0]], ch: 1, sr: 24000, af: 'highpass=f=250' }] },
  { src: 'ambience-harbour-ship/BOATMech_EXT Small yacht, rope moving through metal_RogueWaves_YachtMarina.wav', sha: '4601f48840235f2d90545929570a81dd340a14cad910a2288741acdd21f8b550', cuts: [{ id: 'rope', shots: [[0.2, 1.4], [2.35, 3.75], [4, 4.85], [7, 8.3]], ch: 1, sr: 24000, af: 'highpass=f=120' }] },
];

const OCULUS = '"Oculus Audio Pack 01" by Oculus VR, LLC (https://developers.meta.com/vr/downloads/package/oculus-audio-pack-1/), CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/); cut, looped and levelled for GENESIS';
const RED = '"Red Library" sound effects, USC School of Cinematic Arts and Sunset Editorial, preserved by Craig Smith (archive.org), CC0 1.0';
const OPEN = [
  { src: 'oap-loop-creek.ogg', sha: 'a48062908ad32ef336e78163cbebe83ab021e48b4c055afe74a3525ae195908e', lic: 'CC BY 4.0', credit: OCULUS, cuts: [{ id: 'water.stream', loop: [1, 25, 3], ch: 1, sr: 32000, af: 'highpass=f=260' }] },
  { src: 'oap-loop-river.ogg', sha: 'd820a72939f6249e04a1748b376143fc3bd7ce820fbbe93c6109072d1fbc0967', lic: 'CC BY 4.0', credit: OCULUS, cuts: [{ id: 'water.river', loop: [1, 25, 3], ch: 1, sr: 32000, af: 'highpass=f=120' }] },
  { src: 'oap-loop-lapping.ogg', sha: '6c1e67b5bc808062df348607ce9245c575c56e676d5b5fd2d948c79531638c94', lic: 'CC BY 4.0', credit: OCULUS, cuts: [{ id: 'sea.lap', loop: [14, 41, 3], lufs: -22, ch: 1, sr: 32000, af: 'highpass=f=140' }] },
  { src: 'oap-loop-waterfall.ogg', sha: 'bde389f0f3aa22bc7f92c4777de3240ccc20d87f9fffbf2848c247248693a87b', lic: 'CC BY 4.0', credit: OCULUS, cuts: [{ id: 'water.rapid', loop: [2, 20, 3], ch: 1, sr: 24000, af: 'highpass=f=90' }] },
  { src: 'oga-loop-birds.ogg', sha: '359e4e3f9da9d75aac64cede511c7e3ef8b461f9d9f8c230f8f80e44c4b3e35f', lic: 'CC0 1.0', credit: 'Ambient Bird Sounds by isaiah658 (OpenGameArt.org), CC0 1.0', cuts: [{ id: 'birds.forest', loop: [0, 29.9, 1], ch: 2, sr: 24000, af: 'highpass=f=1200' }] },
  { src: 'rpg-chop.ogg', sha: 'd00c2b3c9fff07e376145c8c8c45c90e5084ec192f6ce0387db233f7b86f1486', lic: 'CC0 1.0', credit: 'RPG Audio by Kenney (www.kenney.nl), CC0 1.0', cuts: [{ id: 'chop', shots: [[0, 0.25]], ch: 1, sr: 32000 }] },
  { src: 'impact-wood-heavy-000.ogg', sha: '15ff82332f342c30e469215539e1cc57e11b221aa2cf7e11e811d313a9927f3d', lic: 'CC0 1.0', credit: 'Impact Sounds by Kenney (www.kenney.nl), CC0 1.0', cuts: [{ id: 'chop', shots: [[0, 0.4]], ch: 1, sr: 32000 }] },
  ...[['red-shield-1', '4c964f538043b05ea1a3b953a1948ee4fc5aa722fd67286a5f06ef77582fcdea'], ['red-shield-2', '31c62b48a45eddd7973e5ff6f6aebcf9db915071539822db261f6cdbdddc5cdc'], ['red-shield-3', 'be15fab09d9eeddb85b79d037c665abfca27ab49bb6406f9d2007020149c8351'], ['red-shield-4', '97387536469bf2e81b75310dde9f7ac6fb46da49374b866ba08a0a992f10ae49']].map(([n, sha]) => ({ src: `${n}.wav`, sha, lic: 'CC0 1.0', credit: RED, cuts: [{ id: 'blow', shots: [[0, 0.5]], ch: 1, sr: 32000 }] })),
  ...[['red-clash-1', '1e5cdf865c9dcda8394468b2fa0792f7a59d467209ef589b8efc8ce7658016c4'], ['red-clash-2', 'd4af95ceaace108a17d8805e5dee659087ebd4523a2aecb20d4bc7f7d9a7614a']].map(([n, sha]) => ({ src: `${n}.wav`, sha, lic: 'CC0 1.0', credit: RED, cuts: [{ id: 'clash', shots: [[0, 0.65]], ch: 1, sr: 32000 }] })),
];

// ───────────────────────────── tools ─────────────────────────────

const SR = 48000;
const ff = (args, input) => execFileSync('ffmpeg', ['-v', 'error', '-nostdin', ...args], { input, maxBuffer: 1 << 30 });
const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const f32 = (b) => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.byteLength & ~3)));

/** seconds [from, to] of a file as interleaved 48 kHz floats */
function read(file, from, to, ch, af) {
  const lead = Math.min(from, 1); // filters settle before the cut
  const a = f32(ff(['-ss', String(from - lead), '-t', String(to - from + lead), '-i', file, '-af', `${af ? `${af},` : ''}aformat=channel_layouts=${ch === 2 ? 'stereo' : 'mono'},aresample=${SR}:resampler=soxr:precision=28`, '-f', 'f32le', '-']));
  return a.subarray(Math.round(lead * SR) * ch, Math.round((to - from + lead) * SR) * ch);
}

/** a seamless loop: the last `xf` seconds fold over the first with equal power; returns the loop's samples */
function fold(a, ch, xf) {
  const n = Math.floor(a.length / ch), x = Math.round(xf * SR), m = n - x, out = new Float32Array(m * ch);
  out.set(a.subarray(0, m * ch));
  for (let i = 0; i < x; i++) {
    const k = (i / x) * Math.PI / 2, up = Math.sin(k), dn = Math.cos(k);
    for (let c = 0; c < ch; c++) out[i * ch + c] = a[i * ch + c] * up + a[(m + i) * ch + c] * dn;
  }
  return out;
}

/** loudness of a cut, LUFS (ffmpeg's BS.1770 meter): gated whole (I) and the loudest 400 ms (M); short cuts are padded */
function loud(a, ch) {
  const pad = new Float32Array(a.length + Math.round(0.4 * SR) * ch); pad.set(a);
  const t = execFileSync('ffmpeg', ['-v', 'error', '-f', 'f32le', '-ar', String(SR), '-ac', String(ch), '-i', '-', '-af', 'ebur128=metadata=1,ametadata=mode=print:file=-', '-f', 'null', '-'], { input: Buffer.from(pad.buffer, 0, pad.byteLength), maxBuffer: 1 << 28 }).toString();
  const get = (k) => [...t.matchAll(new RegExp(`lavfi\\.r128\\.${k}=(-?[\\d.]+|-inf|nan)`, 'g'))].map((m) => Number(m[1])).filter(Number.isFinite);
  const I = get('I'), M = get('M');
  return { I: I.length ? I[I.length - 1] : -70, M: M.length ? Math.max(...M) : -70 };
}

function encode(a, ch, kbps) {
  const dir = mkdtempSync(join(tmpdir(), 'gsp-')), out = join(dir, 'x.ogg');
  try {
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(SR), '-ac', String(ch), '-i', '-', '-c:a', 'libopus', '-b:a', `${kbps}k`, '-vbr', 'on', '-application', 'audio', '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact', out], { input: Buffer.from(a.buffer, a.byteOffset, a.byteLength) });
    return readFileSync(out);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** the byte pattern over the clips (src/audio/field.ts `unmask` is the same) */
export const maskByte = (i) => (i * 167 + (i >> 8) * 59 + 91) & 255;

// ───────────────────────────── the run ─────────────────────────────

function main() {
  const open = SET === 'open';
  const store = resolve(arg('store', open ? '/home/user/forgeflow-sdk' : '/home/user/forgeflow-private-sounds'));
  const rev = arg('rev', open ? 'origin/claude/keen-sagan-x5es64' : 'HEAD');
  const out = open ? join(ROOT, 'src/audio/recordings/open.pack') : join(ROOT, 'private/sound.pack');
  if (!open) {
    try { execFileSync('git', ['-C', ROOT, 'check-ignore', '-q', out]); } catch { console.error(`STOP: git does not ignore ${out}; the private recordings may not go there`); process.exit(2); }
  }
  if (!existsSync(store)) { console.error(`no store at ${store}: git clone --filter=blob:none --no-checkout <store> and pass --store=`); process.exit(2); }
  const keep = arg('cache', '');
  const cache = keep ? resolve(keep) : mkdtempSync(join(tmpdir(), 'genesis-snd-'));
  if (cache.startsWith(ROOT) && !open) { console.error('STOP: the cache may not lie in the repository'); process.exit(2); }
  mkdirSync(cache, { recursive: true });
  const git = (p) => execFileSync('git', ['-c', 'gc.auto=0', '-C', store, 'show', `${rev}:${p}`], { maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'inherit'] });
  const list = JSON.parse(git(open ? 'store/list.json' : 'list.json').toString());
  const clips = [], blobs = [], counts = new Map();
  let at = 0;
  for (const e of open ? OPEN : PRIVATE) {
    const meta = open ? list.files[`assets/audio/${e.src}`] : list.find((x) => x.file === e.src);
    const want = e.sha;
    const file = join(cache, `${sha256(e.src).slice(0, 12)}.${e.src.split('.').pop()}`);
    if (!existsSync(file)) writeFileSync(file, open ? git(`store/files/audio/${e.src}`) : Buffer.concat((e.parts ?? meta?.parts ?? [e.src]).map(git)));
    const got = sha256(readFileSync(file));
    if (!want || got !== want) { console.error(`STOP: ${e.src}\n  sha256 ${got}\n  wanted ${want}`); process.exit(3); }
    for (const c of e.cuts) {
      const spans = c.loop ? [[c.loop[0], c.loop[1]]] : c.onsets ? c.onsets.map((t) => onset(file, t, c)) : c.shots;
      for (const [a, b] of spans) {
        let pcm = read(file, a, b, c.ch, c.af);
        let info;
        if (c.loop) {
          pcm = fold(pcm, c.ch, c.loop[2]);
          // every loop sits at the same loudness (-20 LUFS unless it says otherwise): the game's gains then mean the same
          // for all of them; lone clicks (a drip on tin, a dry leaf) are held down by a soft limiter, not the whole loop
          const L = loud(pcm, c.ch);
          scale(pcm, 10 ** (((c.lufs ?? -20) - L.I) / 20));
          limit(pcm, c.ch, 0.7);
          // a quarter of a second of the loop's other end on both sides: an encoder's or decoder's few milliseconds of
          // padding then move the seam inside continuous sound
          const n = pcm.length, pad = Math.round(0.25 * SR) * c.ch, w = new Float32Array(n + 2 * pad);
          w.set(pcm.subarray(n - pad), 0); w.set(pcm, pad); w.set(pcm.subarray(0, pad), pad + n);
          info = { loop: [0.25, round(0.25 + n / c.ch / SR)] };
          pcm = w;
        } else {
          fade(pcm, c.ch, 0.004, Math.min(0.12, (b - a) * 0.2));
          // one-shots: the loudest 400 ms at -18 LUFS, never over -0.5 dBFS
          const L = loud(pcm, c.ch);
          scale(pcm, gainTo(pcm, -18 - L.M, 0.94) * (c.gain ?? 1));
          info = {};
        }
        const k = counts.get(c.id) ?? 0;
        counts.set(c.id, k + 1);
        const blob = encode(pcm, c.ch, c.kbps ?? (c.ch === 2 ? 112 : c.sr <= 12000 ? 32 : 64));
        clips.push({ id: c.loop ? c.id : `${c.id}.${k}`, at, len: blob.length, ch: c.ch, sr: c.sr, dur: round(pcm.length / c.ch / SR), ...info });
        blobs.push(blob);
        at += blob.length;
      }
    }
    process.stdout.write('.');
  }
  const credits = open ? [...new Set(OPEN.map((e) => e.credit))] : [SONNISS];
  const index = Buffer.from(JSON.stringify({ v: 1, set: SET, clips, credits }));
  const head = Buffer.alloc(8); head.write('GSP1', 0, 'latin1'); head.writeUInt32LE(index.length, 4);
  const body = Buffer.concat(blobs);
  for (let i = 0; i < body.length; i++) body[i] ^= maskByte(i);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, Buffer.concat([head, index, body]));
  if (!open) writeFileSync(join(ROOT, 'private/sound.json'), JSON.stringify(PRIVATE.map((e) => ({ file: e.src, licence: SONNISS, clips: e.cuts.map((c) => c.id) })), null, 1));
  if (!keep) rmSync(cache, { recursive: true, force: true });
  const mem = clips.reduce((s, c) => s + c.dur * c.ch * c.sr * 4, 0);
  console.log(`\n${out}\n${clips.length} clips, ${(8 + index.length + body.length) / 1e6} MB to download, ${(mem / 1e6).toFixed(1)} MB if all were decoded at once`);
}

/** the blow nearest to `t`: [its onset - 3 ms, + len] */
function onset(file, t, c) {
  const a = read(file, t - 0.12, t + 0.12, 1, c.af), h = 96;
  let best = 0, bi = 0;
  for (let i = h * 4; i + h < a.length; i += h) { let p = 1e-6, q = 0; for (let k = 0; k < h; k++) q += a[i + k] ** 2; for (let k = 1; k <= h * 3; k++) p += a[i - k] ** 2 / 3; if (q / p * Math.sqrt(q) > best) { best = q / p * Math.sqrt(q); bi = i; } }
  const s = t - 0.12 + bi / SR - 0.003;
  return [s, s + c.len];
}
function gainTo(a, db, ceil) { let pk = 1e-9; for (let i = 0; i < a.length; i++) { const v = Math.abs(a[i]); if (v > pk) pk = v; } return Math.min(10 ** (db / 20), ceil / pk); }
/** a look-ahead limiter on a loop (it runs round the seam): 4 ms ahead, 80 ms back */
function limit(a, ch, ceil) {
  const n = a.length / ch, look = Math.round(0.004 * SR), rel = Math.exp(-1 / (0.08 * SR)), g = new Float32Array(n).fill(1);
  for (let i = 0; i < n; i++) { let p = 0; for (let c = 0; c < ch; c++) p = Math.max(p, Math.abs(a[i * ch + c])); if (p > ceil) { const k = ceil / p; for (let j = 0; j <= look; j++) { const q = (i - j + n) % n; if (k < g[q]) g[q] = k; } } }
  let e = 1;
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < n; i++) { e = Math.min(g[i], 1 - (1 - e) * rel); g[i] = e; }
  // soften the attack: a short average of the gain
  const w = look, sm = new Float32Array(n); let sum = 0;
  for (let j = 0; j < w; j++) sum += g[j];
  for (let i = 0; i < n; i++) { sm[i] = sum / w; sum += g[(i + w) % n] - g[i]; }
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) a[i * ch + c] = Math.max(-0.98, Math.min(0.98, a[i * ch + c] * Math.min(sm[i], g[i] * 1.2)));
}
function scale(a, g) { for (let i = 0; i < a.length; i++) a[i] *= g; }
function fade(a, ch, i0, o0) {
  const n = a.length / ch, i1 = Math.round(i0 * SR), o1 = Math.round(o0 * SR);
  for (let i = 0; i < n; i++) { const g = Math.min(1, i / i1, (n - 1 - i) / o1); if (g < 1) for (let c = 0; c < ch; c++) a[i * ch + c] *= Math.max(0, g); }
}
function round(x) { return Math.round(x * 1e5) / 1e5; }

main();
