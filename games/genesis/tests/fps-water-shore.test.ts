// Stage 1, lane fps-water, item 6, on the shader the game draws: a gale's sea keeps its whitecaps in patches (it was one
// white sheet), a breeze's is as it was; the water's edge wanders by metres where the cells would cut it straight.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector4, type IUniform, type ShaderMaterial } from 'three';
import { makeOceanMaterial } from '../src/render/planet/ocean.ts';

const scene = Object.fromEntries(['tSceneColor', 'tSceneDepth', 'uResolution', 'tPrevColor', 'uPrevValid', 'uProj', 'uFrame'].map((k) => [k, { value: null }])) as Record<string, IUniform>;
const frag = ((): string => { const m = makeOceanMaterial({}, { value: new Vector4() }, scene) as ShaderMaterial; return m.fragmentShader; })();
/** a GLSL scalar expression of max / min / smoothstep / mix / clamp, run here */
function glsl(expr: string, vars: Record<string, number>): number {
  const ss = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const f = new Function('max', 'min', 'smoothstep', 'mix', 'clamp', ...Object.keys(vars), `return ${expr};`);
  return f(Math.max, Math.min, ss, (a: number, b: number, t: number) => a + (b - a) * t, (x: number, a: number, b: number) => Math.min(b, Math.max(a, x)), ...Object.values(vars)) as number;
}
const grab = (re: RegExp): string => { const m = re.exec(frag); assert.ok(m, String(re)); return m![1]; };

test('whitecaps: patches on the wave tops in a gale, unchanged in a breeze', () => {
  const lo = grab(/float capLo = (.+?), capHi = /), hi = grab(/, capHi = (.+?);/), top = grab(/float capTop = (.+?);/);
  // the noise's two octaves (deviation 0.37 each of snoise, weights 0.55 / 0.3) and the pixel's height on its waves
  const share = (cover: number, crestP: number): number => {
    const a = glsl(lo, { cover }), b = glsl(hi, { cover }), t = glsl(top, { cover, crestP });
    let s = 0, w = 0;
    for (let z = -3.5; z <= 3.5; z += 0.02) {
      const g = Math.exp(-z * z / 2), x = (z * 0.37 * Math.hypot(0.55, 0.3) + t) * 0.5 + 0.5;
      const k = Math.min(1, Math.max(0, (x - a) / (b - a))); s += g * k * k * (3 - 2 * k); w += g;
    }
    return s / w;
  };
  const gale = 0.25 * share(0.35, 0) + 0.5 * share(0.35, 0.25) + 0.25 * share(0.35, 0.6);
  assert.ok(gale > 0.06 && gale < 0.35, `a gale's sea is ${(gale * 100).toFixed(0)} % white`);
  assert.ok(share(0.35, 0.8) > 2.5 * share(0.35, 0.1), 'on the tops, not in the troughs');
  // a breeze (cover 0.05): the ramp is the old one
  assert.ok(Math.abs(glsl(lo, { cover: 0.05 }) - 0.8) < 1e-9 && Math.abs(glsl(hi, { cover: 0.05 }) - 0.92) < 1e-9);
  assert.match(frag, /float crest = smoothstep\(0\.75, 1\.15, crestP\)/, 'the crest foam follows the pixel, not the coarse sheet');
});

test('the edge of the water is eaten by noise as far as 3 m of bank, never more than 0.25 m deep, less on a river', () => {
  const bite = grab(/if \(edgeOn\) bite = (.+?);/).replace('length(gd)', 'slope').replace(/nE\.(\w)/g, '$1');
  const at = (slope: number, n: number, riverK = 0): number => glsl(bite, { slope, riverK, x: n, y: n, z: n });
  // a pond lip where the sheet dives 1 m in 25: between 0 and 3 m of bank
  assert.equal(at(0.04, -1), 0);
  assert.ok(Math.abs(at(0.04, 1) / 0.04 - 3) < 1e-9);
  assert.ok(Math.abs(at(0.04, 0) / 0.04 - 1.5) < 1e-9);
  assert.ok(at(3, 1) <= 0.25);
  assert.ok(at(0.04, 1, 1) / 0.04 < 1.3, 'a river is not pinched off');
  assert.match(frag, /smoothstep\(0\.012, 0\.18, thickE - bite/);
});
