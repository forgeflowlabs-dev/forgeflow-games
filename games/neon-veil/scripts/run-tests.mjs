// Bundles tests/*.test.ts with esbuild (types stripped, three resolved) and runs them with node:test.
import { build } from 'esbuild';
import { readdirSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, '.test-build');
mkdirSync(out, { recursive: true });
const only = process.argv[2];
const entries = readdirSync(join(root, 'tests')).filter((f) => f.endsWith('.test.ts') && (!only || f.includes(only))).map((f) => join(root, 'tests', f));
await build({ entryPoints: entries, outdir: out, bundle: true, platform: 'node', format: 'esm', target: 'node20', outExtension: { '.js': '.mjs' }, logLevel: 'error' });
const files = entries.map((f) => join(out, f.split(/[\\/]/).pop().replace('.ts', '.mjs')));
const r = spawnSync(process.execPath, ['--test', '--test-reporter=spec', ...files], { stdio: 'inherit', timeout: 20 * 60 * 1000 });
process.exit(r.status ?? 1);
