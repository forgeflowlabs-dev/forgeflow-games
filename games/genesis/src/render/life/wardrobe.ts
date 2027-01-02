// GENESIS — what people wear and how they look (stage 1, lane life): skin, hair and cloth colours per person. The first
// clothes are hides and furs; weaving brings undyed wool and linen (cream, oat, grey, brown, near black by the sheep); dyes
// come slowly — the town's own first (STYLE dye: madder, indigo, weld, walnut), to its leaders before the rest — and the
// tailored eras wear dark wool. The same colour at every distance. Linear RGB, no state: a hash of the person's id.
import { AgentFlag } from '../../sim/types.ts';
import { hashFloat } from '../../sim/core/rng.ts';
import type { SpeciesLook } from './catalog.ts';

type RGB = readonly [number, number, number];
const lin = (h: string): RGB => [1, 3, 5].map((i) => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }) as unknown as RGB;
const P = (...h: string[]): RGB[] => h.map(lin);

const SKIN = P('#3b2c24', '#584133', '#775846', '#967357', '#b39076', '#caab91');
const HAIR = P('#120f0e', '#1d1613', '#2c201a', '#42301f', '#654a2e', '#6e3c22', '#8d7248');
const HIDE = P('#95886f', '#6a5f50', '#4b4239', '#837d72', '#aca18a', '#39322c', '#776a55');
const WOOL = P('#cdbd9b', '#b09b7a', '#8b7e6b', '#6a5846', '#473c33', '#bfae8c', '#8d8a7c', '#d8ccb1');
/** by the town's dye (STYLE dye bits): madder, indigo, weld, walnut and bleached linen */
const DYED: RGB[][] = [P('#85443b', '#9a5d52', '#6d3632'), P('#4c5a69', '#3b4753', '#74808a'), P('#a8965c', '#83794a', '#67704c'), P('#54463a', '#d9cfba', '#6b5b46')];
const TAILORED = P('#303338', '#3a424d', '#473f3a', '#59564f', '#414a40', '#563834', '#77726a', '#2b2b2d');
const RANK = P('#6f2c2c', '#2c4263', '#8a7436', '#4d3350'), LINEN = lin('#ded4be');
/** the colours a war band goes out in, and its shields (shader sideDye: the same list) */
export const SIDE = ['#86382f', '#3c4c5e', '#a08549', '#cfc8b6', '#4c5c42', '#4a3b34'];
export const SIDE_LIN: RGB[] = SIDE.map(lin);

/** share of clothes dyed in the town's colour, by era index (stone .. space) */
const DYE_SHARE = [0, 0, 0.12, 0.25, 0.38, 0.45, 0.5, 0.5, 0.3, 0.3, 0.35];

/** people whose bodies are of the natural human range (not the sea folk's green, not the pale furred cold folk) */
const human = (sp: SpeciesLook): boolean => sp.plan === 'biped' && !sp.furred && sp.skin[0] > sp.skin[1] * 1.15 && sp.skin[1] > sp.skin[2] * 1.1;
const put = (o: Float32Array | number[], c: RGB, k: number): void => { o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k; };
const mix = (o: Float32Array | number[], a: RGB, b: RGB, t: number, k: number): void => { for (let i = 0; i < 3; i++) o[i] = (a[i] + (b[i] - a[i]) * t) * k; };

/** skin and hair of a person into `skin`, `hair` */
export function bodyColours(id: number, sp: SpeciesLook, elder: boolean, skin: Float32Array | number[], hair: Float32Array | number[]): void {
  const k = 0.94 + 0.12 * hashFloat(id, 53);
  if (human(sp)) {
    // (most in the middle of the range, few at its ends)
    const t = (hashFloat(id, 51) * 0.6 + hashFloat(id, 52) * 0.4) * (SKIN.length - 1), i = Math.min(SKIN.length - 2, Math.floor(t));
    mix(skin, SKIN[i], SKIN[i + 1], t - i, k);
    // (light hair only with lighter skin)
    const h = hashFloat(id, 55), top = t > 3.3 ? HAIR.length : t > 2 ? 5 : 3;
    put(hair, HAIR[Math.floor(Math.pow(h, 1.5) * top)], 0.9 + 0.3 * hashFloat(id, 56));
  } else {
    put(skin, sp.skins[Math.floor(hashFloat(id, 51) * sp.skins.length)] ?? sp.skin, k);
    put(hair, sp.hairs[Math.floor(hashFloat(id, 55) * sp.hairs.length)] ?? sp.hair, 1);
  }
  const grey = elder ? 0.45 + 0.5 * hashFloat(id, 57) : 0;
  hair[0] += (0.42 - hair[0]) * grey; hair[1] += (0.4 - hair[1]) * grey; hair[2] += (0.38 - hair[2]) * grey;
}

/** the cloth colour of a person on two legs into `out`; `dye` 0..3: the town's dye, `side` -1 or an index into SIDE */
export function clothColour(id: number, era: number, dye: number, flags: number, side: number, out: Float32Array | number[]): void {
  const k = 0.9 + 0.2 * hashFloat(id, 58), h = hashFloat(id, 59), pick = (l: RGB[], s: number): RGB => l[Math.floor(hashFloat(id, s) * l.length)];
  if (side >= 0) { mix(out, SIDE_LIN[side], era <= 1 ? pick(HIDE, 60) : pick(WOOL, 60), era <= 1 ? 0.45 : 0.15, k); return; }
  if (era <= 1) { put(out, pick(HIDE, 60), k); return; }
  if (flags & AgentFlag.priest) { put(out, LINEN, 0.95); return; }
  if (flags & AgentFlag.leader) { put(out, RANK[era >= 4 && dye === 3 ? 3 : dye % 3], 1); return; }
  if (h < (DYE_SHARE[era] ?? 0.3)) { put(out, pick(DYED[dye & 3], 61), k); return; }
  put(out, pick(era >= 8 && !(flags & AgentFlag.child) ? TAILORED : WOOL, 62), k);
}
