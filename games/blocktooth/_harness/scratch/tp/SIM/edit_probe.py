p = '_harness/probe_titan.ts'
s = open(p, encoding='utf-8', newline='').read()
assert '\r\n' in s
s = s.replace('\r\n', '\n')


def R(a, b):
    global s
    assert s.count(a) == 1, a
    s = s.replace(a, b)


R("""// hurtTitan (armor, iframes, shield, god, death), healTitan, dash charges,
// the CAISSON-4 winch leash (pull + resisting it), the HEARTHBACK shell store and acceleration feel.""",
"""// hurtTitan (armor, iframes, shield, god, death), healTitan, dash charges,
// the CAISSON-4 winch leash (pull + resisting it), the HEARTHBACK shell store and acceleration feel.
// TITAN PASS: BRIARWICK kit C (seed pods: planted, burst, chained, POP-UP PARK cascade >= 4 pods, `rooted`
// events) replaces the old BLOOM TURRET asserts; VOLT-KITE GROUNDING lays wires with the dash never pressed.""")
R("""  arcMaxHits: number; seeds: number; maxShield: number;
}""", """  arcMaxHits: number; seeds: number; maxShield: number;
  /** BRIARWICK pods: bursts, deepest chain link, most bursts inside one POP-UP PARK press window, foes rooted */
  bursts: number; maxLink: number; maxPressBursts: number; rooted: number;
}

/** A POP-UP PARK press's cascade: bursts within this many seconds after the press count toward it
 *  (fuse 0.15 s + 0.06 s per rank: 20 pods ~ 1.35 s). */
const PRESS_WINDOW_S = 1.5;""")
R("function run(titan: TitanId): RunResult {", "function run(titan: TitanId, opts: { noDash?: boolean } = {}): RunResult {")
R("""  let arcMaxHits = 0, maxShield = 0;
""", """  let arcMaxHits = 0, maxShield = 0;
  let bursts = 0, maxLink = 0, maxPressBursts = 0, rooted = 0, pressT = -1, pressN = 0;
""")
R("""    input.dash = i % 90 === 45;                                 // a dash every 3 s""",
"""    input.dash = !opts.noDash && i % 90 === 45;                 // a dash every 3 s (never, for the GROUNDING run)""")
R("""      if (e.type === 'rankUp') rankT.push(`${['I', 'II', 'III', 'IV', 'V'][e.rank]}@${w.t.toFixed(1)}s`);
    }""", """      if (e.type === 'rankUp') rankT.push(`${['I', 'II', 'III', 'IV', 'V'][e.rank]}@${w.t.toFixed(1)}s`);
      if (e.type === 'ability') { maxPressBursts = Math.max(maxPressBursts, pressN); pressT = w.t; pressN = 0; }
      if (e.type === 'bloomBurst') {
        bursts++; maxLink = Math.max(maxLink, e.link);
        if (pressT >= 0 && w.t - pressT <= PRESS_WINDOW_S + 1e-9) pressN++;
      }
      if (e.type === 'rooted') rooted++;
    }""")
R("""  return {
    hash: titanHash(w), dist, ev, attacks, abilities, dashes, nanAt, w, pickedUpgrades: picked,
    maxWires, maxTurrets, maxStored, stompExpl, vacuumTicks, maxHazards, rankT,
    arcMaxHits, seeds: seedIds.size, maxShield,
  };""", """  maxPressBursts = Math.max(maxPressBursts, pressN);
  return {
    hash: titanHash(w), dist, ev, attacks, abilities, dashes, nanAt, w, pickedUpgrades: picked,
    maxWires, maxTurrets, maxStored, stompExpl, vacuumTicks, maxHazards, rankT,
    arcMaxHits, seeds: seedIds.size, maxShield, bursts, maxLink, maxPressBursts, rooted,
  };""")
R("""| longest arc ${r.arcMaxHits} hits | seeds fired ${r.seeds}`);""",
"""| longest arc ${r.arcMaxHits} hits | seeds fired ${r.seeds}`);
  if (id === 'briarwick') console.log(`  pods: planted ${ev('bloomSpawn')} | bursts ${r.bursts} | deepest chain link ${r.maxLink} | most bursts in one POP-UP PARK window ${r.maxPressBursts} | foes rooted ${r.rooted}`);""")
R("""    case 'briarwick':
      if (ev('vine') === 0) fail('briarwick: no vine events');
      if (ev('bloomSpawn') === 0) fail('briarwick: no bloom turret');
      if (ev('spore') === 0) fail('briarwick: no spores');
      if (r.seeds === 0) fail('briarwick: bloom turrets never fired a seed');
      break;""", """    case 'briarwick':
      // kit C (TITAN PASS): the old turret asserts (bloomSpawn turret, spore, seeds fired) tested the retired
      // BLOOM TURRETS / SOW kit; their replacements test the pods that took over both jobs
      if (ev('vine') === 0) fail('briarwick: no vine events');
      if (ev('bloomSpawn') === 0) fail('briarwick: no seed pod planted');
      if (r.bursts === 0) fail('briarwick: no pod ever burst');
      if (r.maxLink < 2) fail(`briarwick: no pod chain reached 2 links (deepest ${r.maxLink})`);
      if (r.maxPressBursts < 4) fail(`briarwick: no POP-UP PARK press detonated 4 pods (best ${r.maxPressBursts})`);
      if (r.rooted === 0) fail('briarwick: TANGLE never rooted a foe (no rooted events)');
      break;""")
R("""  const again = run(id);
  if (again.hash !== r.hash) fail(`${id}: NOT deterministic\\n    ${r.hash}\\n    ${again.hash}`);
  else console.log(`  deterministic ✓ (${r.hash.slice(0, 48)}…)`);
}""", """  const again = run(id);
  if (again.hash !== r.hash) fail(`${id}: NOT deterministic\\n    ${r.hash}\\n    ${again.hash}`);
  else console.log(`  deterministic ✓ (${r.hash.slice(0, 48)}…)`);
  if (id === 'voltkite') {
    // GROUNDING (TITAN PASS): every 2nd arc that strikes a foe / boss part lays a short LIVE WIRE, so the same
    // drive with the dash NEVER pressed must still put wires on the ground (RECAST has something real to blow)
    const g = run('voltkite', { noDash: true });
    const gw = g.maxHazards.get('wire') ?? 0;
    console.log(`  GROUNDING (dash never pressed): dashes ${g.dashes} | max live wires ${g.maxWires} | max wire hazards ${gw} | detonations ${g.ev.get('wireDetonate') ?? 0}`);
    if (g.dashes !== 0) fail('voltkite GROUNDING run: the dash was pressed');
    if (!(g.maxWires > 0 && gw > 0)) fail('voltkite: GROUNDING laid no wire without a dash');
  }
}

{
  // BRIARWICK POP-UP PARK, isolated: no spawns, one foe beside the horns, one press. The ring TANGLES the foe for
  // ringTangleS (a `rooted` event carrying that time), the 4-pod volley lands ripe and the cascade detonates every
  // pod outward, link 0, 1, 2, 3 ...
  console.log('\\n[unit] BRIARWICK POP-UP PARK');
  const w = WM.createWorld({ titan: 'briarwick', biome: 'grideast', seed: 21 });
  w.cheats.noSpawns = true;
  const T = w.titan;
  const EN = await import('../src/ai/enemies.ts');
  const BW = await import('../src/titans/kits/briarwick.ts');
  const foe = EN.spawnEnemy(w, 'android', T.x + Math.sin(T.heading) * 0.8 * T.height, T.z + Math.cos(T.heading) * 0.8 * T.height);
  foe.hp = foe.maxHp = 1e9;                                     // survives the ring so its stun is observable
  const idle: TitanInput = { mx: 0, mz: 0, ability: false, abilityHeld: false, dash: false };
  WM.stepWorld(w, { ...idle, ability: true, abilityHeld: true });
  const pressEv = w.events.filter((e) => e.type === 'ability').length;
  let rootN = 0, rootT = -1;
  for (const e of w.events as SimEvent[]) if (e.type === 'rooted') { rootN++; if (e.id === foe.id) rootT = e.t; }
  const chain = T.kit.chain;
  const links: number[] = [];
  let burstsSeen = 0;
  for (let i = 0; i < Math.ceil(PRESS_WINDOW_S * HZ); i++) {
    WM.stepWorld(w, idle);
    for (const e of w.events as SimEvent[]) if (e.type === 'bloomBurst') { burstsSeen++; links.push(e.link); }
  }
  const maxL = links.length ? Math.max(...links) : -1;
  console.log(`  press: ability events ${pressEv} | rooted events ${rootN} (foe t ${rootT.toFixed(2)} s, want ${BW.BRIAR.ringTangleS}) | cascade size ${chain} | bursts in ${PRESS_WINDOW_S} s ${burstsSeen} (links ${links.join(',')}) | cd ${T.abilityCd.toFixed(2)} s`);
  if (pressEv !== 1) fail('POP-UP PARK: one press should emit exactly one ability event');
  if (Math.abs(rootT - BW.BRIAR.ringTangleS) > 1e-9) fail('POP-UP PARK: the horn-stamp ring should root the adjacent foe for ringTangleS');
  if (!(chain >= BW.BRIAR.volleyN)) fail(`POP-UP PARK: cascade ${chain} < the ${BW.BRIAR.volleyN}-pod volley`);
  if (!(burstsSeen >= 4)) fail(`POP-UP PARK: detonated ${burstsSeen} pods (want >= 4)`);
  if (!(maxL >= 3)) fail(`POP-UP PARK: the cascade never reached link 3 (deepest ${maxL})`);
}""")
s = s.replace('\n', '\r\n')
open(p, 'w', encoding='utf-8', newline='').write(s)
print('ok')
