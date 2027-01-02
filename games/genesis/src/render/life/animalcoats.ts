// GENESIS — the coats of the baked animals (lane nature): breeds, sexes and ages, by species. A herd keeps a breed or two; each animal differs a
// little from the next. Colours are linear. The shader's side is animalCoat() in bodymat.ts, the parts' bits stand in _harness/bake-animals.mjs.
import { hashFloat } from '../../sim/core/rng.ts';

type RGB = [number, number, number];
/** patterns of animalCoat() */
export const PAT = { plain: 0, pied: 1, face: 2, fawn: 3, grizzled: 4, brindle: 5, saddle: 6, belt: 7, speckled: 8, stripes: 9, fleece: 10 } as const;
/** the colour of legs, muzzle, tips */
export const TONE = { black: 0, white: 1, own: 2, darker: 3 } as const;

interface Breed { /** how common */ w: number; coat: RGB; second?: RGB; belly?: RGB; pat?: number; tone?: number }
interface Kind { breeds: Breed[]; /** the style bits of a cow, a bull; a young one */ bits: (r: number, young: boolean, male: boolean) => number; young?: Partial<Breed>; /** spread of light and dark */ vary?: number; /** one breed to a herd */ herd?: boolean }

const WHITE: RGB = [0.58, 0.54, 0.47], BLACK: RGB = [0.026, 0.022, 0.02];
const cattleBits = (horn: number) => (_r: number, young: boolean, male: boolean): number => (young ? 0 : horn | (male ? 0 : 8));

const KINDS: Record<string, Kind> = {
  cattle: { herd: true, bits: cattleBits(2), breeds: [
    { w: 4, coat: [0.118, 0.05, 0.025], belly: [0.16, 0.08, 0.044], tone: TONE.own },                                  // red
    { w: 2, coat: [0.11, 0.046, 0.024], second: WHITE, belly: WHITE, pat: PAT.face, tone: TONE.own },                 // red, white faced
    { w: 3, coat: [0.34, 0.215, 0.11], belly: [0.45, 0.34, 0.22], tone: TONE.darker },                                // dun
    { w: 2, coat: BLACK, belly: [0.045, 0.038, 0.032], tone: TONE.own },                                              // black
    { w: 2, coat: BLACK, second: WHITE, belly: WHITE, pat: PAT.pied, tone: TONE.own },                                // black and white
    { w: 2, coat: [0.118, 0.052, 0.028], second: WHITE, belly: WHITE, pat: PAT.pied, tone: TONE.own },                  // red and white
    { w: 2, coat: [0.38, 0.35, 0.3], belly: [0.46, 0.43, 0.38], tone: TONE.black },                                   // grey, dark at the points
    { w: 1, coat: [0.13, 0.065, 0.03], second: [0.03, 0.02, 0.015], belly: [0.18, 0.1, 0.05], pat: PAT.brindle, tone: TONE.darker },
  ] },
  aurochs: { bits: cattleBits(4), breeds: [{ w: 1, coat: [0.055, 0.032, 0.02], belly: [0.13, 0.085, 0.05], tone: TONE.black }, { w: 1, coat: [0.13, 0.06, 0.03], belly: [0.19, 0.11, 0.06], tone: TONE.black }], young: { coat: [0.19, 0.085, 0.04] } },
  horse: { bits: () => 0, breeds: [
    { w: 5, coat: [0.105, 0.047, 0.024], belly: [0.125, 0.06, 0.03], tone: TONE.black },                               // bay
    { w: 3, coat: [0.135, 0.06, 0.029], belly: [0.16, 0.077, 0.038], tone: TONE.own },                                  // chestnut
    { w: 2, coat: [0.11, 0.049, 0.025], second: WHITE, belly: [0.13, 0.062, 0.031], pat: PAT.face, tone: TONE.black }, // bay with a blaze
    { w: 2, coat: [0.31, 0.2, 0.1], belly: [0.4, 0.29, 0.17], tone: TONE.black },                                     // dun
    { w: 2, coat: [0.38, 0.37, 0.35], second: [0.24, 0.235, 0.23], belly: [0.45, 0.44, 0.42], pat: PAT.speckled, tone: TONE.darker }, // dappled grey
    { w: 1, coat: BLACK, belly: BLACK, tone: TONE.black }, { w: 1, coat: [0.115, 0.052, 0.028], second: WHITE, belly: WHITE, pat: PAT.pied, tone: TONE.white },
  ] },
  'wild-horse': { herd: true, bits: () => 0, breeds: [{ w: 3, coat: [0.3, 0.17, 0.075], belly: [0.5, 0.42, 0.29], tone: TONE.black }, { w: 1, coat: [0.24, 0.21, 0.17], belly: [0.4, 0.37, 0.3], tone: TONE.black }] },
  sheep: { herd: true, bits: (r, young, male) => (!young && male ? 2 : 0), breeds: [
    { w: 5, coat: [0.5, 0.455, 0.375], second: [0.045, 0.035, 0.03], pat: PAT.fleece }, { w: 4, coat: [0.52, 0.475, 0.395], second: [0.48, 0.42, 0.35], pat: PAT.fleece },
    { w: 1, coat: [0.13, 0.08, 0.05], second: [0.035, 0.026, 0.02], pat: PAT.fleece }, { w: 1, coat: [0.27, 0.25, 0.23], second: [0.06, 0.05, 0.045], pat: PAT.fleece }], young: { coat: [0.58, 0.54, 0.46] } },
  'wild-sheep': { bits: (r, young, male) => (!young && (male || r < 0.3) ? 2 : 0), breeds: [{ w: 1, coat: [0.17, 0.085, 0.042], belly: [0.45, 0.38, 0.29], tone: TONE.darker }] },
  goat: { bits: (r, young, male) => (young ? 0 : 2 | (male || r < 0.35 ? 8 : 0)), breeds: [
    { w: 3, coat: [0.5, 0.465, 0.4], belly: [0.55, 0.51, 0.44], tone: TONE.own }, { w: 3, coat: [0.2, 0.095, 0.042], belly: [0.15, 0.08, 0.04], tone: TONE.black },
    { w: 2, coat: [0.03, 0.025, 0.022], second: WHITE, belly: WHITE, pat: PAT.pied, tone: TONE.own }, { w: 2, coat: [0.21, 0.1, 0.045], second: WHITE, belly: WHITE, pat: PAT.pied, tone: TONE.own }, { w: 1, coat: [0.17, 0.155, 0.14], belly: [0.3, 0.28, 0.25], tone: TONE.darker }] },
  'wild-goat': { bits: (r, young, male) => (young ? 0 : male ? 4 | 8 : 2), breeds: [{ w: 1, coat: [0.23, 0.15, 0.09], belly: [0.45, 0.38, 0.3], tone: TONE.darker }] },
  pig: { bits: () => 4, breeds: [
    { w: 4, coat: [0.5, 0.33, 0.26], belly: [0.55, 0.37, 0.3], tone: TONE.own }, { w: 3, coat: [0.15, 0.068, 0.034], belly: [0.2, 0.105, 0.062], tone: TONE.darker },
    { w: 2, coat: [0.035, 0.03, 0.028], second: [0.5, 0.34, 0.27], belly: [0.05, 0.04, 0.036], pat: PAT.belt, tone: TONE.own }, { w: 2, coat: [0.47, 0.31, 0.24], second: [0.04, 0.034, 0.03], belly: [0.5, 0.34, 0.28], pat: PAT.pied, tone: TONE.own }] },
  boar: { bits: (r, young) => (young ? 0 : 2), breeds: [{ w: 1, coat: [0.085, 0.064, 0.045], belly: [0.15, 0.115, 0.08], pat: PAT.grizzled, tone: TONE.black }], young: { coat: [0.19, 0.105, 0.05], second: [0.42, 0.3, 0.17], pat: PAT.stripes, tone: TONE.own } },
  deer: { bits: (r, young, male) => (male && !young ? 1 : 0), breeds: [{ w: 3, coat: [0.145, 0.074, 0.037], belly: [0.38, 0.3, 0.205], tone: TONE.black }, { w: 1, coat: [0.16, 0.095, 0.052], belly: [0.4, 0.32, 0.22], tone: TONE.black }], young: { second: [0.58, 0.5, 0.38], pat: PAT.fawn } },
  wolf: { bits: () => 2 | 8, breeds: [{ w: 4, coat: [0.135, 0.114, 0.088], belly: [0.33, 0.29, 0.23], pat: PAT.grizzled, tone: TONE.black }, { w: 1, coat: [0.06, 0.055, 0.05], belly: [0.12, 0.11, 0.1], pat: PAT.grizzled, tone: TONE.black }, { w: 1, coat: [0.38, 0.35, 0.3], belly: [0.55, 0.51, 0.44], pat: PAT.grizzled, tone: TONE.darker }] },
  fox: { bits: () => 2 | 8, breeds: [{ w: 1, coat: [0.32, 0.115, 0.03], belly: [0.58, 0.52, 0.44], tone: TONE.own }] },
  dog: { bits: (r) => (r < 0.35 ? 2 : 4) | (r * 7 % 1 < 0.6 ? 16 : 8), breeds: [
    { w: 3, coat: [0.27, 0.15, 0.065], belly: [0.42, 0.3, 0.18], tone: TONE.own }, { w: 3, coat: [0.24, 0.115, 0.045], second: BLACK, belly: [0.3, 0.17, 0.08], pat: PAT.saddle, tone: TONE.own },
    { w: 2, coat: BLACK, second: WHITE, belly: WHITE, pat: PAT.pied, tone: TONE.own }, { w: 2, coat: [0.46, 0.4, 0.31], belly: [0.55, 0.5, 0.42], tone: TONE.own },
    { w: 1, coat: [0.17, 0.095, 0.05], second: BLACK, belly: [0.24, 0.15, 0.09], pat: PAT.brindle, tone: TONE.own }, { w: 1, coat: [0.13, 0.06, 0.03], second: WHITE, belly: WHITE, pat: PAT.pied, tone: TONE.own }] },
  chicken: { bits: (r, young, male) => (male && !young ? 1 : 2), breeds: [
    { w: 4, coat: [0.14, 0.057, 0.025], belly: [0.185, 0.09, 0.042], tone: TONE.black }, { w: 2, coat: [0.55, 0.52, 0.45], belly: [0.58, 0.55, 0.49], tone: TONE.white },
    { w: 2, coat: [0.5, 0.48, 0.43], second: [0.035, 0.03, 0.028], belly: [0.35, 0.33, 0.3], pat: PAT.speckled, tone: TONE.black }, { w: 1, coat: [0.03, 0.032, 0.03], belly: [0.05, 0.05, 0.045], tone: TONE.black }, { w: 2, coat: [0.36, 0.2, 0.075], belly: [0.42, 0.27, 0.12], tone: TONE.black }] },
  'red-junglefowl': { bits: (r, young, male) => (male && !young ? 1 : 2), breeds: [{ w: 1, coat: [0.24, 0.085, 0.022], belly: [0.05, 0.04, 0.03], tone: TONE.black }] },
  songbird: { bits: () => 0, breeds: [
    { w: 3, coat: [0.13, 0.08, 0.045], belly: [0.42, 0.36, 0.28], tone: TONE.black }, { w: 1, coat: [0.028, 0.027, 0.03], belly: [0.032, 0.03, 0.032], tone: TONE.black },
    { w: 2, coat: [0.14, 0.135, 0.09], belly: [0.5, 0.42, 0.2], tone: TONE.black }, { w: 2, coat: [0.16, 0.13, 0.1], belly: [0.42, 0.17, 0.075], tone: TONE.darker }], vary: 0.14 },
  gull: { bits: () => 0, breeds: [{ w: 1, coat: [0.4, 0.43, 0.46], belly: [0.78, 0.78, 0.76], tone: TONE.black }], vary: 0.1 },
  vulture: { bits: () => 0, breeds: [{ w: 1, coat: [0.115, 0.07, 0.038], belly: [0.42, 0.37, 0.3], tone: TONE.black }] },
  'golden-eagle': { bits: () => 0, breeds: [{ w: 1, coat: [0.09, 0.05, 0.026], belly: [0.3, 0.175, 0.07], tone: TONE.darker }] },
};
/** how many of a hundred are bulls, rams, stags, cocks */
const MALE: Record<string, number> = { cattle: 0.12, sheep: 0.12, goat: 0.25, 'wild-goat': 0.4, 'wild-sheep': 0.4, deer: 0.35, chicken: 0.15, 'red-junglefowl': 0.3 };
const BY_FORM: Record<string, string> = { bird: 'songbird', gull: 'gull', vulture: 'vulture', wolf: 'wolf', boar: 'boar' };

export interface Coat { bits: number; code: number }
/** the coat of one animal: coat, second and belly colours into the arrays; the style bits and the coat's code for the shader */
export function coatOf(id: string, form: string, animal: number, herd: number, young: boolean, second: Float32Array, coat: Float32Array, belly: Float32Array): Coat {
  const K = KINDS[id] ?? KINDS[BY_FORM[form] ?? form] ?? KINDS[form] ?? KINDS.deer;
  // (most of a herd is of its own breed; one in six is not)
  const pick = K.herd && hashFloat(animal, 0x6b) > 0.17 ? hashFloat(herd, 0x6a) : hashFloat(animal, 0x6a);
  let sum = 0; for (const b of K.breeds) sum += b.w;
  let t = pick * sum, B = K.breeds[0];
  for (const b of K.breeds) { if ((t -= b.w) <= 0) { B = b; break; } }
  if (young && K.young) B = { ...B, ...K.young };
  const light = 1 + (K.vary ?? 0.22) * 2 * (hashFloat(animal, 5) - 0.5), warm = (hashFloat(animal, 6) - 0.5) * 0.12;
  const put = (o: Float32Array, c: RGB, k: number): void => { o[0] = c[0] * k * (1 + warm); o[1] = c[1] * k; o[2] = c[2] * k * (1 - warm); };
  put(coat, B.coat, light); put(second, B.second ?? B.coat, 1); put(belly, B.belly ?? B.coat, 0.5 + 0.5 * light);
  const male = hashFloat(animal, 9) < (MALE[id] ?? MALE[form] ?? 0.5);
  // (+ 256 x a seed of at least 1: a code is never 0, which is the older bodies')
  return { bits: K.bits(hashFloat(animal, 11), young, male) | (young ? 512 : 0), code: (B.pat ?? PAT.plain) + 16 * (B.tone ?? TONE.black) + 256 * (1 + Math.floor(hashFloat(animal, 12) * 200)) };
}
