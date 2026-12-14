// One-shot codemod (B-DET): Math.<transcendental>( -> detmath import in every sim file listed in argv[2].
import fs from 'node:fs'; import path from 'node:path';
const list = fs.readFileSync(process.argv[2], 'utf8').split(/\r?\n/).filter(Boolean);
const root = process.cwd();
const det = path.join(root, 'src/core/detmath.ts');
const NAMES = ['sin', 'cos', 'tan', 'atan2', 'atan', 'asin', 'acos', 'exp', 'log', 'pow', 'hypot'];
const re = new RegExp('\\bMath\\.(' + NAMES.join('|') + ')\\(', 'g');
let total = 0;
for (const rel of list) {
  const f = path.join(root, rel);
  if (path.resolve(f) === path.resolve(det)) continue;
  let src = fs.readFileSync(f, 'utf8');
  const used = new Set(); let n = 0;
  src = src.replace(re, (_m, name) => { used.add(name); n++; return name + '('; });
  if (!n) continue;
  let spec = path.relative(path.dirname(f), det).split(path.sep).join('/');
  if (!spec.startsWith('.')) spec = './' + spec;
  const names = NAMES.filter((x) => used.has(x)).sort();
  const line = `import { ${names.join(', ')} } from '${spec}';`;
  const lines = src.split('\n');
  let at = lines.findIndex((l) => /^import\s/.test(l));
  if (at < 0) {
    at = lines.findIndex((l) => { const t = l.trim(); return t !== '' && !t.startsWith('//') && !t.startsWith('/*') && !t.startsWith('*'); });
  }
  lines.splice(at, 0, line);
  fs.writeFileSync(f, lines.join('\n'));
  total += n;
  console.log(`${rel}: ${n} calls -> ${names.join(',')}`);
}
console.log('total', total);
