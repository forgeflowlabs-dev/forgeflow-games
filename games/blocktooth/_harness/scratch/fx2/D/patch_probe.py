import io
p = r'C:\Users\TestRun\Claude Claw\forgeflow-games\games\blocktooth\_harness\probe_evolutions.ts'
s = io.open(p, encoding='utf-8').read()
if '1c. fx2/D' in s:
    raise SystemExit('already patched')

def rep(a, b):
    global s
    assert a in s, a[:60]
    s = s.replace(a, b, 1)

rep("""//   9. determinism of a scripted draft session with banish / lock / reroll / evolve
""", """//   9. determinism of a scripted draft session with banish / lock / reroll / evolve
//   1c. fx2/D LATE CALL (data/evolutions.ts EVO_LATE_LEVEL = RANK_LEVELS[3]): from that level a titan with no
//       evolution gets every live recipe half nudged (nothing started), its closest / most-stacked started recipe
//       nudged xEVO_LATE_NUDGE (base included), or a ready evolution in EVERY level-up draft (draw count unchanged)
//   11. real-sim rate (GATE 2 draft bot, bot.ts, probe_sim's draft loop): evolution OFFERED by LV 35 in >= 9 of
//       4 titans x 3 seeds (fresh profile; BT_EVO_META=full for the full profile), reported per titan
""")
rep("const { EVOLUTIONS, EVO_NUDGE, EVO_READY_STACKS, evoReadyStacks } = await import('../src/data/evolutions.ts');\nconst { DRAFT_V2 } = await import('../src/core/config.ts');",
    "const { EVOLUTIONS, EVO_NUDGE, EVO_READY_STACKS, EVO_LATE_LEVEL, EVO_LATE_NUDGE, EVO_ROWS_OF_PART, evoReadyStacks } = await import('../src/data/evolutions.ts');\nconst { DRAFT_V2, RANK_LEVELS, SIM_HZ } = await import('../src/core/config.ts');")
rep("const { TITAN_IDS } = await import('../src/core/types.ts');", "const { TITAN_IDS, BIOME_IDS, EMPTY_RUN_META } = await import('../src/core/types.ts');")
rep("recipeNudge, recipeHint, evolutionProgress } = DR;", "recipeNudge, recipeHint, evolutionProgress, lateCall } = DR;")

sec1c = io.open(p.replace('probe_evolutions.ts', r'scratch\fx2\D\sec1c.frag'), encoding='utf-8').read()
sec11 = io.open(p.replace('probe_evolutions.ts', r'scratch\fx2\D\sec11.frag'), encoding='utf-8').read()
anchor = "// ═══════════════════════════════ 4. LOCK ═══════════════════════════════"
rep(anchor, sec1c.strip('\n') + "\n\n" + anchor)
anchor2 = "\nconsole.log(`\\nRESULT:"
rep(anchor2, "\n" + sec11.rstrip('\n') + "\n" + anchor2)
io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('patched')
