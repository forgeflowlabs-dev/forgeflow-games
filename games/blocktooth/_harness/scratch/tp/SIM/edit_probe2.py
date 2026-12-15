p = '_harness/probe_titan.ts'
s = open(p, encoding='utf-8', newline='').read()
s = s.replace('\r\n', '\n')
anchor = "console.log(failures ? `\\nprobe_titan: ${failures} FAILURE(S)` : '\\nprobe_titan: OK');"
assert s.count(anchor) == 1
block = """{
  // TITAN PASS: every number a titan card states is the code's number (the MOLO card said 10 dmg while the bite did 22).
  // Each card fact is derived from the kit constants here, so a retune that forgets the card fails this probe.
  console.log('\\n[unit] titan cards = kit constants');
  const TD = (await import('../src/data/titans.ts')).TITANS;
  const { MOLO } = await import('../src/titans/kits/molo.ts');
  const { VOLT } = await import('../src/titans/kits/voltkite.ts');
  const { HEARTH } = await import('../src/titans/kits/hearthback.ts');
  const { BRIAR } = await import('../src/titans/kits/briarwick.ts');
  const pct = (f: number) => `${Math.round(f * 100)}%`;
  const facts: [TitanId, 'auto' | 'hook' | 'dash', string][] = [
    ['molo', 'auto', `Every ${MOLO.biteEveryS} s`], ['molo', 'auto', `(${MOLO.biteHalfDeg}° each side), ${MOLO.biteDmg} dmg`],
    ['molo', 'auto', `within ${MOLO.biteAimDeg}°`], ['molo', 'auto', `${MOLO.pulseDmg} dmg foot-pulse`],
    ['molo', 'hook', `${MOLO.vacChannelS} s inhale over ${MOLO.vacRH} body-heights`], ['molo', 'hook', `${MOLO.vacDps} dmg/s`],
    ['molo', 'hook', `${pct(MOLO.vacShieldBase)} max HP + ${Math.round(MOLO.vacShieldPer * 1000) / 10}% per pickup swallowed (max ${pct(MOLO.vacShieldCap)})`],
    ['molo', 'hook', `+${pct(MOLO.vacMassMul - 1)} XP`], ['molo', 'hook', `${MOLO.vacCdS} s cooldown`],
    ['voltkite', 'auto', `Every ${VOLT.arcEveryS} s`], ['voltkite', 'auto', `within ${VOLT.arcRangeH} body-heights`],
    ['voltkite', 'auto', `${VOLT.arcDmg} dmg, −${pct(1 - VOLT.arcFalloff)} per jump`],
    ['voltkite', 'auto', `Every ${VOLT.groundEvery === 2 ? '2nd' : VOLT.groundEvery + 'th'} strike GROUNDS`],
    ['voltkite', 'hook', `${VOLT.detDmg} dmg along each wire + ${VOLT.detPerSec} per second`],
    ['voltkite', 'hook', `${VOLT.burstDmg} dmg static burst`], ['voltkite', 'hook', `${VOLT.detCdS} s cooldown`],
    ['voltkite', 'dash', `${VOLT.wireDps} dmg/s over ${TD.voltkite.base.wireDuration} s (up to ${VOLT.wireCap} wires)`],
    ['hearthback', 'auto', `Every ${HEARTH.stompEveryS} s`], ['hearthback', 'auto', `up to ${HEARTH.stompRangeH} body-heights`],
    ['hearthback', 'auto', `${TD.hearthback.base.stompDelay} s later for ${HEARTH.stompDmg} dmg`],
    ['hearthback', 'hook', `${pct(HEARTH.shellStoreFrac)} of damage taken`],
    ['hearthback', 'hook', `(${HEARTH.ventDmg} + ${HEARTH.ventPerStored} per point)`],
    ['hearthback', 'hook', `heals ${pct(HEARTH.ventHealFrac)}`], ['hearthback', 'hook', `${HEARTH.ventCdS} s cooldown`],
    ['briarwick', 'auto', `Every ${BRIAR.lashEveryS.toFixed(1)} s`],
    ['briarwick', 'auto', `${BRIAR.lashLenH} body-heights long (${(BRIAR.lashLenH * BRIAR.size1LenMul).toFixed(1)} at Size I), ${BRIAR.lashDmg} dmg`],
    ['briarwick', 'auto', `ripen in ${BRIAR.ripenS} s`], ['briarwick', 'auto', `${BRIAR.burstDmg} dmg, tangles`],
    ['briarwick', 'auto', `hits ${pct(BRIAR.linkBonus)} harder`],
    ['briarwick', 'hook', `(${BRIAR.ringDmg} dmg, tangles ${BRIAR.ringTangleS} s), ${BRIAR.volleyN} ripe seeds`],
    ['briarwick', 'hook', `within ${BRIAR.hookRH} body-heights`], ['briarwick', 'hook', `${BRIAR.hookCdS} s cooldown`],
    ['briarwick', 'dash', `drops ${BRIAR.dashPods} seed pods`],
  ];
  let bad = 0;
  for (const [t, part, fact] of facts) {
    const desc = TD[t][part].desc;
    if (!desc.includes(fact)) { bad++; fail(`${t} ${part} card does not state the code's "${fact}": ${desc}`); }
  }
  for (const t of TITANS) {
    const d = TD[t].base.dashDistance;
    if (!TD[t].dash.desc.includes(`${d} body-heights`) && t !== 'voltkite' && t !== 'hearthback') { bad++; fail(`${t} dash card does not state dashDistance ${d}`); }
  }
  if (TD.briarwick.base.turretCap !== 10) { bad++; fail(`briarwick base turretCap ${TD.briarwick.base.turretCap} (kit C: 10)`); }
  if (TD.voltkite.base.armor !== 12) { bad++; fail(`voltkite base armor ${TD.voltkite.base.armor} (TITAN PASS: 12)`); }
  console.log(`  ${facts.length} card facts + dash distances + base stats checked, ${bad} mismatch(es)`);
}

"""
s = s.replace(anchor, block + anchor)
s = s.replace('\n', '\r\n')
open(p, 'w', encoding='utf-8', newline='').write(s)
print('ok')
