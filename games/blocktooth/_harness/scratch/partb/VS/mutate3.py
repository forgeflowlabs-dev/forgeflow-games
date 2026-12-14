import subprocess, shutil, os, sys
BASE = os.path.abspath('_harness/scratch/partb/VS/nc')
SRC = os.path.abspath('src')
muts = [
 ('N1 countdown not pinned', 'src/vs/phase.ts', "    T.x = T.px; T.z = T.pz; T.heading = T.pheading;", "    T.heading = T.pheading;"),
 ('N4 flee even if rival is hurter', 'src/vs/bot/brain.ts', "    if (rh > hpFrac + 0.05) healthier++;", "    healthier++;"),
]
results = []
for name, f, old, new in muts:
    # fresh copy of the touched file
    dst = os.path.join(BASE, f)
    shutil.copyfile(os.path.join(os.path.dirname(SRC), f), dst)
    s = open(dst, encoding='utf-8').read()
    if old not in s:
        results.append((name, 'PATTERN NOT FOUND')); continue
    open(dst, 'w', encoding='utf-8').write(s.replace(old, new, 1))
    r = subprocess.run(['node', '_harness/probe_vsrules.ts', '--quick'], cwd=BASE, capture_output=True, text=True, timeout=900)
    out = r.stdout + r.stderr
    fails = [l.strip() for l in out.splitlines() if l.strip().startswith('FAIL')]
    tail = [l for l in out.splitlines() if 'checks passed' in l]
    results.append((name, f"rc={r.returncode} {len(fails)} FAIL: " + ' | '.join(x[:90] for x in fails[:2]) if fails else f"rc={r.returncode} NO FAIL {tail}"))
    shutil.copyfile(os.path.join(os.path.dirname(SRC), f), dst)
for n, r in results: print(n, '->', r)
