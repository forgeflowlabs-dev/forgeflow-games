// Stage 1, lane fps-water: a dragged window edge remakes the full-screen buffers once (src/render/resizer.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ResizeGate } from '../src/render/resizer.ts';

test('a drag of 60 events makes the buffers once, 150 ms after the last, and the shape follows every event', () => {
  const shapes: string[] = [], sizes: string[] = [];
  const g = new ResizeGate({ shape: (w, h) => shapes.push(`${w}x${h}`), size: (w, h, d) => sizes.push(`${w}x${h}@${d}`) });
  g.want(1686, 963, 2, 0);
  assert.deepEqual(sizes, ['1686x963@2'], 'the first size is taken at once');
  let t = 1000;
  for (let i = 1; i <= 60; i++) { t += 16; g.want(1686 - i * 4, 963, 2, t); g.tick(t); }
  assert.equal(sizes.length, 1, 'no buffers while the edge moves');
  assert.equal(shapes.length, 60);
  g.tick(t + 149);
  assert.equal(sizes.length, 1);
  g.tick(t + 151); g.tick(t + 400);
  assert.deepEqual(sizes, ['1686x963@2', '1446x963@2']);
  g.want(1446, 963, 2, t + 500); g.tick(t + 900);
  assert.equal(g.made, 2, 'the same size again is no work');
  // a move to another screen: the same CSS size, another pixel ratio
  g.want(1446, 963, 1, t + 1000); g.tick(t + 1200);
  assert.equal(sizes.at(-1), '1446x963@1');
});

test('the app sizes the renderer only through the gate, and watches the pixel ratio', () => {
  const app = readFileSync(new URL('../src/app.ts', import.meta.url), 'utf8');
  assert.match(app, /sizeGate\.want\(/);
  assert.match(app, /sizeGate\.tick\(now\)/);
  assert.match(app, /watchPixelRatio\(/);
  assert.equal(app.split('renderer.resize(').length, 2, 'one call, inside the gate');
});
