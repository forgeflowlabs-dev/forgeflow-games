// GENESIS — the surface pictures (ground, bark, walls, roofs): fetches, bakes, compresses and packs them for the game.
//
//   node _harness/fetch-surfaces.mjs [--stores=<folder with the forgeflow-private-scans-N clones>] [--cache=<dir>]
//       -> private/{ground,bark,walls}.scan   (ignored by git: this repository is PUBLIC and the scans may not be passed on)
//   node _harness/fetch-surfaces.mjs --set=open
//       -> src/render/gen/scans/{ground,bark,walls,leaves}.scan   (Poly Haven, CC0: in the repository; the foliage atlas
//          `leaves` is CC0 in every build: surfaces-leaves.py)
//   options: --group=ground,bark   only these packs    --basisu=<encoder>   (default: built from its pinned source, once, in the cache)
//
// The private stores hold Quixel Megascans the owner may use INSIDE his finished games (Epic's permission, confirmed by the
// owner 2027-01-01): never as loose files, never in a public repository. So this script writes them to `private/` alone (it
// refuses when git would not ignore the output), as packed, compressed, colour-neutral layers (surfaces-bake.py), and
// `vite build` takes a private pack into the build in place of the open one when it is there (src/render/gen/scans.ts).
// The list is _harness/surfaces.json: store, folder and sha256 of every file used. The stores may be clones without files
// (`git clone --filter=blob:none --no-checkout`): single files are read with `git show`; nothing is ever written to them.
// The raw scans only touch the cache (default: a fresh folder under the system's temp dir, removed at the end).
//
// Needs `git`, `curl`, python3 with numpy and Pillow; to build the encoder also cmake and a C++ compiler.
//
// The pack: 'GSC1', u32 length of the JSON, the JSON { group, size, layers: [{ id, tile, at, len }] }, then one KTX2 (Basis
// ETC1S, sRGB, mips) per layer, all bytes after the header XORed with the same fixed pattern as the sound pack.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const SET = arg('set', 'private');
if (SET !== 'private' && SET !== 'open') throw new Error('--set=private or --set=open');
const OWN = SET === 'private';
const STORES = resolve(arg('stores', join(ROOT, '../../..')));
const OUT = OWN ? join(ROOT, 'private') : join(ROOT, 'src/render/gen/scans');
const SIZE = [2048, 2048];
/** ETC1S quality: over 130 a 2048 picture of gravel or bark no longer changes to the eye (0.6-0.8 MB a layer); walls and
 *  bark are seen smaller than the ground at the viewer's feet */
const Q = { ground: 130, leaves: 160, bark: 90, walls: 90 };
/** the CC0 set lies in the repository: at most 15 MB */
const OPEN_Q = 0.66;
const BU = { url: 'https://codeload.github.com/BinomialLLC/basis_universal/tar.gz/refs/tags/1.16.4', sha: 'e5740fd623a2f8472c9700b9447a8725a6f27d65b0b47c3e3926a60db41b8a64' };

const sha = (b) => createHash('sha256').update(b).digest('hex');
const maskByte = (i) => (i * 131 + 89 + (i >> 8) * 17) & 255;

if (OWN) {
  for (const g of ['ground', 'bark', 'walls']) execFileSync('git', ['check-ignore', '-q', join(OUT, `${g}.scan`)], { cwd: ROOT });
}
const keep = arg('cache', '');
const cache = keep ? resolve(keep) : mkdtempSync(join(tmpdir(), 'genesis-surfaces-'));
if (resolve(cache).startsWith(resolve(ROOT, '../..'))) throw new Error('the cache must not lie inside the repository');
mkdirSync(cache, { recursive: true });

function encoder() {
  const given = arg('basisu', '');
  if (given) return given;
  const dir = join(cache, 'basis_universal-1.16.4'), bin = join(dir, 'bin/basisu');
  if (existsSync(bin)) return bin;
  const tgz = join(cache, 'basisu.tar.gz');
  execFileSync('curl', ['-sSfL', '-o', tgz, BU.url]);
  if (sha(readFileSync(tgz)) !== BU.sha) throw new Error('the encoder source is not the pinned one');
  execFileSync('tar', ['xzf', tgz, '-C', cache]);
  mkdirSync(join(dir, 'b'), { recursive: true });
  execFileSync('cmake', ['..', '-DCMAKE_BUILD_TYPE=Release'], { cwd: join(dir, 'b'), stdio: 'ignore' });
  execFileSync('make', ['-j2', 'basisu'], { cwd: join(dir, 'b'), stdio: 'ignore' });
  return bin;
}

function have(file, want, get) {
  if (!existsSync(file) || sha(readFileSync(file)) !== want) get(file);
  const got = sha(readFileSync(file));
  if (got !== want) throw new Error(`${file}: sha256 ${got}, expected ${want}`);
  return file;
}

const { layers: list, leaves } = JSON.parse(readFileSync(join(ROOT, '_harness/surfaces.json'), 'utf8'));
const groups = arg('group', OWN ? 'ground,bark,walls' : 'ground,leaves,bark,walls').split(',');
const basisu = encoder();
function write(group, size, layers, out) {
  const parts = []; let at = 0;
  const index = layers.map((j) => {
    const k = j.out.replace(/png$/, 'ktx2');
    execFileSync(basisu, ['-ktx2', '-mipmap', '-q', String(Math.round(Q[group] * (SET === 'open' && group !== 'leaves' ? OPEN_Q : 1))), '-comp_level', '2', j.out, '-output_file', k], { stdio: 'ignore' });
    const b = readFileSync(k); parts.push(b); at += b.length;
    return { id: j.id, tile: j.tile, at: at - b.length, len: b.length };
  });
  const body = Buffer.concat(parts);
  for (let i = 0; i < body.length; i++) body[i] ^= maskByte(i);
  const head = Buffer.from(JSON.stringify({ group, size, layers: index }));
  const h = Buffer.alloc(8); h.write('GSC1', 0, 'latin1'); h.writeUInt32LE(head.length, 4);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, `${group}.scan`), Buffer.concat([h, head, body]));
  console.log(`${group}: ${layers.length} layers, ${(body.length / 1e6).toFixed(2)} MB`);
}
for (const group of groups) {
  if (group === 'leaves') {
    for (const [n, f] of Object.entries(leaves)) have(join(cache, n), f.sha256, (to) => execFileSync('curl', ['-sSfL', '-o', to, f.url]));
    const out = join(cache, 'leaves.png');
    execFileSync('python3', ['-I', join(ROOT, '_harness/surfaces-leaves.py'), cache, out], { stdio: 'inherit' });
    write('leaves', [2048, 3072], [{ id: 'atlas', tile: [1, 1], out }], join(ROOT, 'src/render/gen/scans'));
    continue;
  }
  const layers = list.filter((l) => l.group === group);
  const jobs = layers.map((l) => {
    // (a layer without an `own` entry: the CC0 picture is the better one, in both sets)
    const mine = OWN && l.own != null, s = mine ? l.own : l.open;
    const job = { ...s, files: undefined, id: l.id, size: SIZE, out: join(cache, `${SET}-${l.id}.png`) };
    for (const [m, f] of Object.entries(s.files)) {
      job[m] = mine
        ? have(join(cache, `${s.dir.replaceAll('/', '_')}.${m}.jpg`), f, (to) => writeFileSync(to, execFileSync('git', ['-C', join(STORES, s.store.replace(/-1$/, '')), 'show', `HEAD:${s.dir}/${m}.jpg`], { maxBuffer: 1 << 28 })))
        : have(join(cache, `${s.polyhaven}.${m}.jpg`), f.sha256, (to) => execFileSync('curl', ['-sSfL', '-o', to, f.url]));
    }
    return job;
  });
  writeFileSync(join(cache, 'job.json'), JSON.stringify(jobs));
  execFileSync('python3', ['-I', join(ROOT, '_harness/surfaces-bake.py'), join(cache, 'job.json')], { stdio: 'inherit' });
  write(group, SIZE, jobs, OUT);
}
if (!keep) rmSync(cache, { recursive: true, force: true });
