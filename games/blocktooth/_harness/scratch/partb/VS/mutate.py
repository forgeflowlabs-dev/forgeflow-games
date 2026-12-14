import subprocess, shutil, os, sys
BASE = os.path.abspath('_harness/scratch/partb/VS/nc')
SRC = os.path.abspath('src')
muts = [
 ('M1 damage in OPEN HOUSE', 'src/vs/clock.ts', "return pvpOnIn(phase) ? 1 : VS.pvp.openHouseMul;", "return 1;"),
 ('M2 no size edge', 'src/vs/formula.ts', "const e = 1 + VS.pvp.edgePerRank * (attRank - vicRank);", "const e = 1;"),
 ('M3 CC budget doubled', 'src/vs/pvp.ts', "const left = D.ccLeft === undefined ? VS.ko.ccMaxS : D.ccLeft;", "const left = D.ccLeft === undefined ? VS.ko.ccMaxS * 2 : D.ccLeft;"),
 ('M4 tiny-victim bounty', 'src/vs/formula.ts', "if (killerRank - victimRank >= VS.ko.tinyVictimRankGap) return 0;", ""),
 ('M5 takeover eliminates', 'src/vs/clock.ts', "return phase === 'final' || phase === 'last';", "return phase === 'takeover' || phase === 'final' || phase === 'last';"),
 ('M6 no crown hysteresis', 'src/vs/comeback.ts', "if (bestX - totalXp(w, cur) < VSX.crownXpMargin * w.players[cur].titan.xpToNext) return cur;", ""),
 ('M7 mortar off', 'src/vs/ring.ts', "if (vs.phase !== 'final' && vs.phase !== 'last') return;", "return;"),
 ('M8 no anti-dogpile', 'src/vs/bot/brain.ts', "if (!crowned && recentAttackers(w, i, slot) >= VS.bots.antiDogpileMax) continue;", ""),
 ('M9 tie-break reversed', 'src/vs/formula.ts', "return a.slot - b.slot;", "return b.slot - a.slot;"),
 ('M10 protection not broken by attacking', 'src/vs/pvp.ts', "    P.vs.spawnProtT = 0;\n    const u = P.ult;", "    const u = P.ult;"),
 ('M11 protection does not block', 'src/vs/pvp.ts', "if (!pvpOnIn(vs.phase) || protectedV) {", "if (!pvpOnIn(vs.phase)) {"),
 ('M12 killer needs no min damage', 'src/vs/ko.ts', "if (killer >= 0 && best < VSX.killMinFrac) killer = -1;", ""),
 ('M13 no hard end', 'src/vs/ko.ts', "if (matchClock(w) >= VS.phase.hardEndS) {", "if (false) {"),
 ('M14 respawn without protection', 'src/vs/ko.ts', "P.vs.spawnProtT = VS.ko.spawnProtS;", "P.vs.spawnProtT = 0;"),
 ('M15 bot ignores ring', 'src/vs/bot/brain.ts', "if (!threatened && ring.active && ring.dist > ring.safeR) {", "if (false) {"),
 ('M16 thorns full strength', 'src/vs/pvp.ts', "const refl = th * lost * VS.pvp.thornsEff;", "const refl = th * lost;"),
 ('M17 uproar no crown mul', 'src/vs/formula.ts', "return victimWearsCrown ? VS.crown.uproarMul : 1;", "return 1;"),
 ('M18 evict never floors Size', 'src/vs/ko.ts', "const xpLost = loseLevels(w, victim, VS.ko.levelsLost);", "const xpLost = loseLevels(w, victim, 0);"),
 ('M19 same-tick all-dead picks worst', 'src/vs/ko.ts', "const winner = group[group.length - 1];", "const winner = group[0];"),
 ('M20 crown before 4:00', 'src/vs/comeback.ts', "matchClock(w) < VS.crown.fromS) return -1;", "false) return -1;"),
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
