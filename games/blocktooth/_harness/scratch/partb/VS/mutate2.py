import subprocess, shutil, os, sys
BASE = os.path.abspath('_harness/scratch/partb/VS/nc')
SRC = os.path.abspath('src')
muts = [
 ('N1 countdown not pinned', 'src/vs/phase.ts', "    T.x = T.px; T.z = T.pz; T.heading = T.pheading;", "    T.heading = T.pheading;"),
 ('N2 no countdown root', 'src/vs/phase.ts', "rootTitan(w, i, 2 * dt);", ""),
 ('N3 no flee delay', 'src/vs/bot/brain.ts', "if (w.tick - m.data.loseTick >= VSX.botFleeDelayTicks[m.level]) m.fleeUntil", "if (true) m.fleeUntil"),
 ('N4 flee even if rival is hurter', 'src/vs/bot/brain.ts', "    if (rh > hpFrac + 0.05) healthier++;", "    healthier++;"),
 ('N5 no pursue radius', 'src/vs/bot/brain.ts', "if (d > VSX.botPursueH * Math.max(T.height, R.height) * (m.targetSlot === i ? 1.6 : 1) * (crowned ? VSX.botCrownPursueMul : 1)) continue;", ""),
 ('N6 respawn point = always point 0', 'src/vs/ko.ts', "if (near > bestD + 1e-9) { bestD = near; best = k; }", "if (k === 0) { best = 0; }"),
 ('N7 cameraTarget never follows killer', 'src/vs/spectate.ts', "return { slot: k, following: 'killer', backInS: 0 };", "return { slot, following: 'self', backInS: 0 };"),
 ('N8 rematch biome stays', 'src/vs/rematch.ts', "return ROTATION[(i + 1) % ROTATION.length];", "return biome;"),
 ('N9 drain ignores kit-resolved pairs', 'src/vs/pvp.ts', "if (d !== undefined && h.tick - d <= 1) continue;", ""),
 ('N10 stomp scaled by pvpMul', 'src/vs/pvp.ts', "hit.tag === 'uproar' || hit.tag === 'stomp' ? 1 : VSX.pvpMul", "VSX.pvpMul"),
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
