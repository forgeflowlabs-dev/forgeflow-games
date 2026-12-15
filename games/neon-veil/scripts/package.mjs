// Builds the game and assembles a clean deploy/ folder.
//   deploy/index.html, deploy/assets/<hashed js+css>, thumbnail.png, game_meta.json, forgeflow-sdk.js, game_controls.js, CREDITS.md
// Nothing else ships (no sources, no sourcemaps, no legacy mp3s).
import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const out = join(root, 'deploy');

console.log('[package] vite build');
execSync('npx vite build', { cwd: root, stdio: 'inherit' });

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// entry: the built dev html becomes index.html
let html = readFileSync(join(dist, 'index.dev.html'), 'utf8');
writeFileSync(join(out, 'index.html'), html);
cpSync(join(dist, 'assets'), join(out, 'assets'), { recursive: true });

for (const f of ['thumbnail.png', 'game_meta.json', 'forgeflow-sdk.js', 'game_controls.js', 'CREDITS.md']) {
  if (!existsSync(join(root, f))) throw new Error('missing required file: ' + f);
  cpSync(join(root, f), join(out, f));
}
// the vite build copies nothing from the project root; make sure no dev leftovers slipped in
const list = [];
(function walk(d, p = '') { for (const e of readdirSync(d, { withFileTypes: true })) { if (e.isDirectory()) walk(join(d, e.name), p + e.name + '/'); else list.push(p + e.name); } })(out);
const bad = list.filter((f) => /\.(map|ts|mp3)$/.test(f) || f.includes('node_modules'));
if (bad.length) throw new Error('unexpected files in deploy/: ' + bad.join(', '));
if (!/\.\/assets\/index/.test(html) && !/assets\/index/.test(html)) throw new Error('index.html does not reference hashed assets');
console.log('[package] deploy/ contains:\n  ' + list.join('\n  '));
console.log('\n[package] deploy with (from forgeflow-games/):\n  python pipeline/deploy_game.py --game-dir "games/neon-veil/deploy" --slug neon-veil');
