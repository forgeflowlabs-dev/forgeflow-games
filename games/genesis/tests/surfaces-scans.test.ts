// GENESIS — lane surfaces: the photographed surfaces' packs, and what the shaders and tree meshes expect of them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readScanPack, unpackLayer, type ScanPack } from '../src/render/gen/scanpack.ts';
import { handed } from '../src/render/gen/scans.ts';
import { treeGeometry } from '../src/render/gen/treegen.ts';
import { WALL_LAYERS, WALL_PICTURE } from '../src/render/life/scanwall.ts';
import { SCAN_GLSL } from '../src/render/planet/scanground.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OPEN = join(ROOT, 'src/render/gen/scans'), OWN = join(ROOT, 'private');
const WANT: Record<string, string[]> = {
  ground: ['turf', 'straw', 'needles', 'leaves', 'soil', 'gravel', 'sand', 'cliff', 'stone', 'snow'],
  bark: ['oak', 'pine', 'birch', 'smooth'],
  walls: [...WALL_LAYERS],
};
const read = (f: string): ScanPack => {
  const b = readFileSync(f);
  const p = readScanPack(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  assert.ok(p, f);
  return p;
};
const files = [OPEN, OWN].flatMap((d) => (existsSync(d) ? readdirSync(d).filter((f) => f.endsWith('.scan')).map((f) => join(d, f)) : []));

test('the repository holds the CC0 set whole, small enough, and no private pack', () => {
  // ('things' is lane town's)
  const names = ['bark.scan', 'ground.scan', 'leaves.scan', 'walls.scan'];
  assert.ok(names.reduce((s, n) => s + statSync(join(OPEN, n)).size, 0) <= 15e6, 'at most 15 MB');
  // (throws when git would not ignore them)
  for (const g of ['ground', 'bark', 'walls']) execFileSync('git', ['check-ignore', '-q', `private/${g}.scan`], { cwd: ROOT });
  assert.equal(execFileSync('git', ['ls-files', 'private'], { cwd: ROOT }).toString().trim(), '');
  for (const n of Object.keys(WANT)) if (existsSync(join(OWN, `${n}.scan`))) {
    assert.notDeepEqual(readFileSync(join(OWN, `${n}.scan`)), readFileSync(join(OPEN, `${n}.scan`)), `${n}: the open pack is not the private one`);
  }
});

test('every pack has the layers the shaders number, 2048 px, and stays within its download', () => {
  let own = 0;
  for (const f of files) {
    const p = read(f);
    if (!WANT[p.group] && p.group !== 'leaves') continue;
    if (WANT[p.group]) assert.deepEqual(p.layers.map((l) => l.id), WANT[p.group], f);
    assert.deepEqual(p.size, p.group === 'leaves' ? [2048, 3072] : [2048, 2048]); // (leaves: six tiles, two across)
    if (f.startsWith(OWN)) own += statSync(f).size;
  }
  assert.ok(own <= 20e6, `private packs ${own}`);
  for (const [i, id] of WANT.ground.entries()) assert.match(SCAN_GLSL, new RegExp(`#define SC_${id.toUpperCase()} ${i}\\n`));
  for (const p of Object.values(WALL_PICTURE)) assert.ok(WALL_LAYERS.includes(p.layer));
});

test('a layer seen from afar is exactly neutral: its smallest mips are 1 in every channel (colours of the biomes stay)', async () => {
  const require = createRequire(import.meta.url);
  const dir = join(ROOT, 'node_modules/three/examples/jsm/libs/basis');
  const BASIS = new Function('module', 'exports', 'require', '__dirname', `${readFileSync(join(dir, 'basis_transcoder.js'), 'utf8')}; return BASIS;`)({ exports: {} }, {}, require, dir) as (o: object) => Promise<any>;
  const b = await BASIS({ wasmBinary: readFileSync(join(dir, 'basis_transcoder.wasm')) });
  b.initializeBasis();
  const lin = (v: number): number => { const a = v / 255; return a <= 0.04045 ? a / 12.92 : ((a + 0.055) / 1.055) ** 2.4; };
  for (const f of files) {
    const p = read(f);
    if (!WANT[p.group]) continue;
    for (const l of p.layers) {
      const k = new b.KTX2File(unpackLayer(p.body, l));
      assert.ok(k.isValid() && k.startTranscoding(), `${f} ${l.id}`);
      assert.equal(k.getLevels(), 12);
      const out = new Uint8Array(k.getImageTranscodedSizeInBytes(7, 0, 0, 13));
      assert.ok(k.transcodeImage(out, 7, 0, 0, 13, 0, -1, -1));
      const m = [0, 0, 0];
      for (let i = 0; i < out.length; i += 4) for (let c = 0; c < 3; c++) m[c] += lin(out[i + c]) * 4 / (out.length / 4);
      for (const v of m) assert.ok(Math.abs(v - 1) < 0.06, `${f} ${l.id}: ${m.map((x) => x.toFixed(3))}`);
      // the two 4-bit formats the cards take (ETC on phones and Macs, BC1 on PCs): 8 bytes a block, every level
      for (const fmt of [0, 2]) for (let lv = 0; lv < 12; lv++) {
        const n = k.getImageTranscodedSizeInBytes(lv, 0, 0, fmt), w = Math.ceil((2048 >> lv) / 4) || 1;
        assert.equal(n, w * w * 8);
        if (lv > 3) assert.ok(k.transcodeImage(new Uint8Array(n), lv, 0, 0, fmt, 0, -1, -1), `${l.id} ${fmt} ${lv}`);
      }
      k.close(); k.delete();
    }
  }
});

test('bark: the picture closes round every stem and each kind takes its own layer', () => {
  const layerOf = { broadleaf: 0, conifer: 1, birch: 2, palm: 3 } as const;
  for (const [kind, layer] of Object.entries(layerOf)) {
    const g = treeGeometry(kind as keyof typeof layerOf, 0, 0);
    const P = g.getAttribute('position').array, U = g.getAttribute('aLeafUv').array, C = g.getAttribute('aCard').array, I = g.getIndex()!.array;
    let bark = 0;
    for (let t = 0; t < I.length; t += 3) {
      if (C[I[t]] !== 0 || U[I[t] * 2] < 0.5) continue;
      bark++;
      const us = [0, 1, 2].map((k) => U[I[t + k] * 2]);
      assert.ok(us.every((u) => Math.floor(u / 8) === layer), `${kind}: layer`);
      // (a triangle that ran backwards over the seam would squeeze the whole picture into one side)
      assert.ok(Math.max(...us) - Math.min(...us) <= 4 / 3 + 1e-6, `${kind}: ${us}`);
    }
    assert.ok(bark > 20, `${kind}: ${bark} bark triangles`);
    // vertices of one place on the seam differ by whole turns
    const at = new Map<string, number>();
    for (let v = 0; v < C.length; v++) {
      if (C[v] !== 0 || U[v * 2] < 0.5) continue;
      const key = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]].map((x) => x.toFixed(6)).join();
      const u0 = at.get(key); const u = U[v * 2];
      if (u0 != null) assert.ok(Math.abs(u - u0 - Math.round(u - u0)) < 1e-5, `${kind}: seam ${u0} ${u}`); else at.set(key, u);
    }
  }
});

test('ground: at most two reads of one layer in a patch border, one elsewhere', () => {
  const body = SCAN_GLSL.slice(SCAN_GLSL.indexOf('vec3 scanAt('), SCAN_GLSL.indexOf('vec3 scan('));
  assert.equal(body.match(/textureGrad\(/g)?.length, 2);
  assert.match(body, /if \(w < 1\.0\) c = textureGrad/);
  assert.match(body, /if \(w > 0\.0\) c \+= textureGrad/);
});

test('a pack that arrives before its surface was first drawn is not overwritten by the placeholder', () => {
  // (three.js uploads a texture whose version is above 0 and not the one it knows: trees had flat grey trunks)
  for (const g of ['ground', 'leaves', 'bark', 'walls'] as const) assert.equal(handed(g).version, 0);
  const src = readFileSync(join(ROOT, 'src/render/gen/scans.ts'), 'utf8');
  assert.match(src, /u\.value = handed\(g\);/);
});

test('near the eye: two reads, only where a tile is magnified within 14 m, and it knows every layer the tiles store', () => {
  const near = SCAN_GLSL.slice(SCAN_GLSL.indexOf('void scanNear('));
  assert.equal(near.match(/textureGrad\(/g)?.length, 2);
  assert.ok(near.indexOf('if (w > 0.01)') > 0 && near.indexOf('if (w > 0.01)') < near.indexOf('textureGrad('), 'behind the weight');
  assert.match(near, /1\.0 - smoothstep\(8\.0, 14\.0, camD\)/);
  // the ids are written / 12 by the bake and read x 12 by the display
  const tc = readFileSync(join(ROOT, 'src/render/planet/tcache.ts'), 'utf8'), tm = readFileSync(join(ROOT, 'src/render/planet/terrainmat.ts'), 'utf8');
  assert.match(tc, /scId \/ 12\.0\)/);
  assert.match(tc, /tcScan = c2\.w;/);
  for (const [, id] of SCAN_GLSL.matchAll(/#define (SCN_\w+)/g)) assert.match(tm, new RegExp(`\\b${id}\\b`), `${id} is set by evalTerrain`);
});
