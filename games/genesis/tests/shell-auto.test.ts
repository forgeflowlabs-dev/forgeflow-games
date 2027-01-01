// GENESIS — stage 1, lane shell (audit B1, B11): Auto weighs the card's name, what a frame-like probe measures and the
// window's pixels; and a slow picture is offered a lighter setting once, after 10 s of play.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoPick } from '../src/render/quality.ts';
import { classifyGpu } from '../src/render/gpuclass.ts';
import { SlowWatch, SETTLE_MS, SLOW_WINDOW_MS } from '../src/ui/slowcard.ts';

const angle = (name: string) => `ANGLE (Vendor, ${name} Direct3D11 vs_5_0 ps_5_0, D3D11)`;
const HD = 2.07e6, UHD4K = 8.29e6;

test('Auto: the audit\'s list of cards', () => {
  const C: [string, number, number, string][] = [
    // name, probe ms/MP (a generous reading), pixels, start
    ['ANGLE (Apple, ANGLE Metal Renderer: Apple M5, Unspecified Version)', 3, 5.94e6, 'ultra'],
    ['ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro, Unspecified Version)', 0.5, HD, 'ultra'],
    ['ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)', 0.6, HD, 'high'],
    [angle('NVIDIA GeForce RTX 5070'), 0.3, UHD4K, 'ultra'],
    [angle('NVIDIA GeForce RTX 3060'), 0.4, UHD4K, 'high'],
    [angle('NVIDIA GeForce RTX 5070'), 0.2, HD, 'ultra'],
    [angle('NVIDIA GeForce GTX 1060 6GB'), 0.7, HD, 'ultra'],
    [angle('NVIDIA GeForce GTX 1060 6GB'), 0.7, UHD4K, 'high'],
    [angle('NVIDIA GeForce GTX 1050'), 0.6, HD, 'high'],
    [angle('Intel(R) UHD Graphics 620'), 0.8, HD, 'medium'],
    [angle('Intel(R) Iris(R) Xe Graphics'), 0.9, HD, 'medium'],
    [angle('AMD Radeon(TM) Vega 8 Graphics'), 1, HD, 'medium'],
    [angle('AMD Radeon 780M Graphics'), 0.5, HD, 'medium'],
    [angle('AMD Radeon 890M Graphics'), 0.5, HD, 'medium'],
    [angle('Intel(R) Arc(TM) 140V GPU'), 0.5, HD, 'medium'],
    [angle('Intel(R) Arc(TM) Graphics'), 0.5, HD, 'medium'],
    [angle('Qualcomm(R) Adreno(TM) X1-85 GPU'), 0.8, HD, 'medium'],
    [angle('Intel(R) UHD Graphics 620'), 30, HD, 'low'],
    ['ANGLE (Google, Vulkan (SwiftShader Device), SwiftShader driver)', 0.1, HD, 'low'],
    // Safari hides the chip: its speed alone decides, the size of the Retina window does not count against it
    ['Apple GPU', 0.9, 5.94e6, 'ultra'],
    ['Apple GPU', 3, 5.94e6, 'high'],
    // a name nobody knows: the probe and the pixels decide
    [angle('Some New Card'), 0.9, HD, 'ultra'],
    [angle('Some New Card'), 0.9, UHD4K, 'high'],
    [angle('Some New Card'), 3, UHD4K, 'medium'],
  ];
  for (const [renderer, msPerMP, pixels, want] of C) assert.equal(autoPick({ renderer, msPerMP, pixels }), want, `${renderer} ${msPerMP} ${pixels}`);
  for (const n of ['AMD Radeon 780M Graphics', 'AMD Radeon 890M Graphics', 'Intel(R) Arc(TM) 140V GPU', 'Intel(R) Arc(TM) Graphics', 'Qualcomm(R) Adreno(TM) X1-85 GPU']) assert.equal(classifyGpu(angle(n)), 'integrated', n);
  assert.equal(classifyGpu(angle('Intel(R) Arc(TM) A770 Graphics')), 'ok');
});

function run(w: SlowWatch, fps: number, ms: number, t0: number, playing = true): number | null {
  let said: number | null = null;
  for (let t = t0; t <= t0 + ms; t += 1000 / fps) said = w.frame(t, playing) ?? said;
  return said;
}

test('the slow watch: 10 s under 12 fps of play, never sooner, never across a pause', () => {
  assert.equal(run(new SlowWatch(), 30, 60_000, 0), null);
  assert.equal(run(new SlowWatch(), 8, SETTLE_MS + SLOW_WINDOW_MS - 1000, 0), null);
  assert.ok(Math.abs(run(new SlowWatch(), 8, SETTLE_MS + SLOW_WINDOW_MS + 500, 0)! - 8) < 0.5);
  const w = new SlowWatch();
  assert.equal(run(w, 8, 20_000, 0), null);
  assert.equal(run(w, 8, 500, 20_000, false), null);
  assert.equal(run(w, 8, 20_000, 21_000), null, 'a window opened: the count begins again');
  assert.equal(run(new SlowWatch(), 0.2, 120_000, 0), null, 'frames further apart than the gap are a stall, not a rate');
});
