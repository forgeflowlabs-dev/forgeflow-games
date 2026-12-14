p = r'C:\Users\TestRun\Claude Claw\forgeflow-games\games\blocktooth\_harness\probe_city.ts'
s = open(p, encoding='utf-8').read()
sec = open(r'C:\Users\TestRun\Claude Claw\forgeflow-games\games\blocktooth\_harness\scratch\city\REBUILD\probe_city_section.ts', encoding='utf-8').read()
old = "\nconsole.log(`\\n${checks} checks, ${failures} failures`);"
assert s.count(old) == 1
s = s.replace(old, sec + old, 1)
old2 = "import { CITY, PARCEL_HALF, SIM_DT, TIERS } from '../src/core/config.ts';"
assert s.count(old2) == 1
s = s.replace(old2, "import { CITY, PARCEL_HALF, SIM_DT, TIERS, lootXp } from '../src/core/config.ts';", 1)
old3 = "//    props never block, tier-1 props block enemies), nearestRubble, stepCity re-derivation.\n"
assert s.count(old3) == 1, 'hdr'
s = s.replace(old3, old3 + "// 4. REPAIR CREWS — healthy city gets none; a depleted city (Size IV titan parked at the centre) gets crews only\n//    beyond rebuildStartR, storeys only beyond rebuildNearR, never under the titan, never above REBUILD_MAX_CREWS,\n//    never on a lot younger than REBUILD_MIN_DOWN_S, never dispatched at/above REBUILD_TARGET; first storey\n//    un-collapses (alive 1, full floor HP), topped-out buildings stand full; blocksLeveled never decreases;\n//    deterministic (identical runs -> identical event sequence); a rebuilt building drops normal rubble XP; the crew\n//    downs tools near the titan and next to a live boss; a hit abandons the construction; a heal pickup holds a lot.\n", 1)
open(p, 'w', encoding='utf-8', newline='').write(s)
print('ok')
