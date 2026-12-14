p = r'C:\Users\TestRun\Claude Claw\forgeflow-games\games\blocktooth\src\audio\sfx.ts'
s = open(p, encoding='utf-8').read()
def rep(old, new):
    global s
    assert s.count(old) == 1, old[:80]
    s = s.replace(old, new, 1)
rep("""  revive: 2, endlessBoss: 6,
""", """  revive: 2, endlessBoss: 6,
  // REPAIR CREWS (city/citysim.ts rebuild): a storey bolted on (rivet clank), a building topped out (works chime)
  rbFloor: 0.3, rbDone: 2.5,
""")
rep("""      case 'endlessBoss': if (this.gate('endlessBoss', now) && this.gate('siren', now)) this.bossSiren(); break;
""", """      case 'endlessBoss': if (this.gate('endlessBoss', now) && this.gate('siren', now)) this.bossSiren(); break;
      case 'rebuild':
        if (e.stage === 'floor') { if (this.gate('rbFloor', now)) this.rebuildClank(e.x, e.z); }
        else if (e.stage === 'done') { if (this.gate('rbDone', now)) this.rebuildChime(e.x, e.z); }
        break;
""")
rep("""  private objectiveChime(x: number, z: number): void {""", """  /** REPAIR CREWS: a storey goes on -- a rivet-gun rattle + a girder clank, far away and small (positional only:
   *  crews work away from the titan, so this is texture from the edge of the screen, never a wall of noise). */
  private rebuildClank(x: number, z: number): void {
    const s = this.spatial(x, z);
    if (s.g < 0.05) return;
    const b = this.voice('rbFloor', 1, 0.6, 0.22 * s.g, s.pan, 0.3); if (!b) return;
    const t = b.t, o = b.o;
    for (let i = 0; i < 4; i++) burst(b, o, t + i * 0.045, 'white', 'bandpass', 3200, 3, 0.001, 0.025, 0.35);
    clang(b, o, t + 0.2, 610, 1.41, 2.2, 0.32, 0.4);
  }

  /** REPAIR CREWS: a building tops out -- the WARD-7 Public Works two-tone chime (civic, a little smug) over a
   *  ratchet. Soft floor gain so a site at the edge of the frame still registers. */
  private rebuildChime(x: number, z: number): void {
    const s = this.spatial(x, z);
    const b = this.voice('rbDone', 2, 1.6, 0.3 * Math.max(0.35, s.g), s.pan * 0.6, 0.4); if (!b) return;
    const t = b.t, o = b.o;
    tinkle(b, o, t, 5, 0.22, 1400, 2600, 0.18, 0.05);
    bell(b, o, t + 0.25, mtof(79), 0.9, 0.4, 2.0, 0.7);
    bell(b, o, t + 0.55, mtof(74), 1.1, 0.42, 2.0, 0.7);
  }

  private objectiveChime(x: number, z: number): void {""")
open(p, 'w', encoding='utf-8', newline='').write(s)
print('ok')
