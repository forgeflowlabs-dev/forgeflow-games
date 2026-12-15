p = r'C:\Users\TestRun\Claude Claw\forgeflow-games\games\blocktooth\_harness\probe_econ.ts'
s = open(p, encoding='utf-8').read()


def rep(old, new):
    global s
    assert s.count(old) == 1, old[:80]
    s = s.replace(old, new, 1)


rep("""// the top of src/core/config.ts was derived. performance.now() is not used.
""", """// the top of src/core/config.ts was derived. performance.now() is not used.
//
// REPAIR CREWS (city/citysim.ts rebuild): per rank also crews dispatched / storeys rebuilt / buildings topped out,
// the standing-floor fraction at each rank end and at the city-boss spawn, and live ASSERTS on every rebuild event of
// the real run (stepCity runs first in the tick, so the pre-tick titan / boss / standing state is exactly what the
// works department saw): a crew is only dispatched while standing floors (+ the storeys finished that tick) are
// below REBUILD_TARGET, never within rebuildStartR of the titan or of a live boss, never on a lot younger than
// REBUILD_MIN_DOWN_S; a storey is never added within rebuildNearR of the titan. Any violation -> exit code 1.
""")
rep("""import { ENEMIES } from '../src/data/enemies.ts';
""", """import { ENEMIES } from '../src/data/enemies.ts';
import {
  REBUILD_MIN_DOWN_S, REBUILD_TARGET, rebuildBook, rebuildNearR, rebuildStartR,
} from '../src/city/citysim.ts';

/** REPAIR CREWS assert failures across every runEcon call (main exits 1 when > 0). */
export const rebuildFails: string[] = [];
""")
rep("""  hurt: Record<string, number>; boss: Record<string, number>; paint: { fired: number; hit: number };
}""", """  hurt: Record<string, number>; boss: Record<string, number>; paint: { fired: number; hit: number };
  rbStart: number; rbFloors: number; rbDone: number; standEnd: number;
}""")
rep("""  const mk = (t: number): Acc => ({ t0: t, t1: t, src: {}, massGain: 0, xpGain: 0, lv0: w.titan.level, lv1: w.titan.level, dmgTaken: 0, minHp: 1, peakE: 0, kills: 0, drafts: 0, hurt: {}, boss: {}, paint: { fired: 0, hit: 0 } });""",
    """  const mk = (t: number): Acc => ({ t0: t, t1: t, src: {}, massGain: 0, xpGain: 0, lv0: w.titan.level, lv1: w.titan.level, dmgTaken: 0, minHp: 1, peakE: 0, kills: 0, drafts: 0, hurt: {}, boss: {}, paint: { fired: 0, hit: 0 }, rbStart: 0, rbFloors: 0, rbDone: 0, standEnd: 1 });
  // REPAIR CREWS bookkeeping
  let totalFloors = 0;
  for (const b of w.city.buildings) totalFloors += b.floors;
  const standing = (): number => { let s2 = 0; for (const b of w.city.buildings) s2 += b.collapsed ? 0 : b.alive; return s2 / Math.max(1, totalFloors); };
  const footD = (b: { x: number; z: number; w: number; d: number }, x: number, z: number): number =>
    Math.hypot(x - Math.min(Math.max(x, b.x - b.w / 2), b.x + b.w / 2), z - Math.min(Math.max(z, b.z - b.d / 2), b.z + b.d / 2));
  const bk = rebuildBook(w.city);
  const tag = `${titan}/${biome}/${seed}`;
  let standAtCity = NaN;
  const fail = (m: string): void => { if (rebuildFails.length < 40) rebuildFails.push(`${tag} @${w.t.toFixed(1)} s: ${m}`); else rebuildFails.length++; };""")
rep("""      pickUpgrade(w, botPickUpgrade(w, offer));
      cur.drafts++;
    }
    stepWorld(w, botInput(w));
    const T = w.titan;
    for (const ev of w.events) {
      if (ev.type === 'propDestroyed') {""", """      pickUpgrade(w, botPickUpgrade(w, offer));
      cur.drafts++;
    }
    // pre-tick state = what stepCity (first system of the tick) sees
    const preX = w.titan.x, preZ = w.titan.z, preStand = standing();
    const sR = rebuildStartR(w), nR = rebuildNearR(w);
    const boss = w.boss && w.boss.alive ? { x: w.boss.x, z: w.boss.z } : null;
    const downT = bk.downT.slice();
    stepWorld(w, botInput(w));
    const T = w.titan;
    let rbFl = 0, rbStarted = false;
    for (const ev of w.events) {
      if (ev.type !== 'rebuild') continue;
      const b = w.city.buildings[ev.id];
      if (ev.stage === 'floor') {
        rbFl++; cur.rbFloors++;
        if (footD(b, preX, preZ) < nR - 1e-6) fail(`storey on building ${b.id} ${footD(b, preX, preZ).toFixed(1)} m from the titan (< rebuildNearR ${nR.toFixed(1)})`);
      } else if (ev.stage === 'start') {
        rbStarted = true; cur.rbStart++;
        if (footD(b, preX, preZ) < sR - 1e-6) fail(`crew on building ${b.id} ${footD(b, preX, preZ).toFixed(1)} m from the titan (< rebuildStartR ${sR.toFixed(1)})`);
        if (boss && footD(b, boss.x, boss.z) < sR - 1e-6) fail(`crew on building ${b.id} inside a live boss's keep-out`);
        if (downT[b.id] >= 0 && w.t - downT[b.id] < REBUILD_MIN_DOWN_S - 1e-6) fail(`crew on building ${b.id} only ${(w.t - downT[b.id]).toFixed(1)} s after its collapse`);
      } else cur.rbDone++;
    }
    if (rbStarted && preStand + rbFl / Math.max(1, totalFloors) >= REBUILD_TARGET) fail(`crew dispatched at ${(preStand * 100).toFixed(1)} % standing (target ${REBUILD_TARGET * 100} %)`);
    for (const ev of w.events) {
      if (ev.type === 'bossSpawn' && w.boss && w.boss.role === 'main' && Number.isNaN(standAtCity)) standAtCity = standing();
      if (ev.type === 'propDestroyed') {""")
rep("""    cur.t1 = w.t; cur.lv1 = T.level;
    if (T.rank !== rank) {""", """    cur.t1 = w.t; cur.lv1 = T.level;
    if (i % 30 === 0 || T.rank !== rank || w.run.result) cur.standEnd = standing();
    if (T.rank !== rank) {""")
rep("""      console.log('      ' + keys.map((k) => `${k}: n${a.src[k].n} m${a.src[k].mass.toFixed(0)} x${a.src[k].xp.toFixed(0)}`).join(' · '));
    });
  }""", """      console.log('      ' + keys.map((k) => `${k}: n${a.src[k].n} m${a.src[k].mass.toFixed(0)} x${a.src[k].xp.toFixed(0)}`).join(' · '));
      console.log(`      repair crews: dispatched ${a.rbStart} · storeys rebuilt ${a.rbFloors} · topped out ${a.rbDone} · standing floors at rank end ${(a.standEnd * 100).toFixed(0)} %`);
    });
    console.log(`  city boss spawn: standing floors ${Number.isNaN(standAtCity) ? '—' : (standAtCity * 100).toFixed(0) + ' %'} · repair-crew asserts ${rebuildFails.length ? rebuildFails.length + ' FAILED' : 'ok'}`);
  }""")
rep("""  } else for (const t of titans) for (const b of biomes) runEcon(t, b, seed, minutes);
}""", """  } else for (const t of titans) for (const b of biomes) runEcon(t, b, seed, minutes);
  if (rebuildFails.length) {
    console.log(`\\nREPAIR CREWS: FAIL — ${rebuildFails.length} violation(s)`);
    for (const m of rebuildFails.slice(0, 40)) console.log('  ' + m);
    process.exit(1);
  }
  console.log('\\nREPAIR CREWS: PASS (every rebuild event of the run(s) obeyed target / start / near / boss / min-down rules)');
}""")
open(p, 'w', encoding='utf-8', newline='').write(s)
print('ok')
