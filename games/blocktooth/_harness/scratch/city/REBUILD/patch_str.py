p = r'C:\Users\TestRun\Claude Claw\forgeflow-games\games\blocktooth\src\data\strings.ts'
s = open(p, encoding='utf-8').read()
def rep(old, new):
    global s
    assert s.count(old) == 1, old[:80]
    s = s.replace(old, new, 1)
rep("""      chest: 'HALVARD SUPPLY CRATE LOST TO SUBJECT; COMPANY LISTS IT AS "DELIVERED"',
    },""", """      chest: 'HALVARD SUPPLY CRATE LOST TO SUBJECT; COMPANY LISTS IT AS "DELIVERED"',
      /** REPAIR CREWS: the first crew of the run sets up (citysim rebuild 'start' n = 1) */
      crews: 'WARD-7 PUBLIC WORKS DISPATCHES REPAIR CREWS — "WE WILL REBUILD," SAYS DEPARTMENT, "OVER THERE"',
      /** REPAIR CREWS: every REBUILD_WIRE_EVERY-th building topped out ({n} = buildings rebuilt this run), in rotation */
      rebuilt: [
        'PUBLIC WORKS TOPS OUT BUILDING NO. {n}; RIBBON-CUTTING POSTPONED UNTIL IT IS STILL STANDING',
        'BUILDING NO. {n} REBUILT TO CODE; CODE AMENDED TO INCLUDE "TEETH"',
        'REPAIR CREWS FINISH BUILDING NO. {n} — FOREMAN: "SAME AS THE OLD ONE, BUT NEWER"',
        'CITY HAS NOW REBUILT {n} BUILDINGS; COUNCIL RECLASSIFIES SKYLINE AS "A RENEWABLE RESOURCE"',
        'BUILDING NO. {n} REOPENS; TENANTS OFFERED VERY SHORT LEASES',
        'PERMIT OFFICE APPROVES REBUILD NO. {n} IN RECORD TIME, CITING "RECURRING DEMAND"',
      ],
    },""")
rep("""  'HALVARD SPOKESPERSON: "WE HAVE A PLAN. WE ALSO HAVE A BIGGER PLAN."',
];""", """  'HALVARD SPOKESPERSON: "WE HAVE A PLAN. WE ALSO HAVE A BIGGER PLAN."',
  'PUBLIC WORKS: "IF IT EATS IT, WE BUILD IT AGAIN." BUDGET REQUEST UNDER REVIEW',
  'CONSTRUCTION CRANES NOW OUTNUMBER PIGEONS FOR THE FIRST TIME SINCE RECORDS BEGAN',
  'HARD HATS ISSUED TO ALL RESIDENTS; DEPARTMENT DESCRIBES THEM AS "MOSTLY SYMBOLIC"',
];""")
open(p, 'w', encoding='utf-8', newline='').write(s)

p = r'C:\Users\TestRun\Claude Claw\forgeflow-games\games\blocktooth\src\ui\hud.ts'
s = open(p, encoding='utf-8').read()
rep("""        case 'gateEscalate':
          this.pushWire(STR_GATE.wire.escalate);
          break;""", """        case 'gateEscalate':
          this.pushWire(STR_GATE.wire.escalate);
          break;
        // REPAIR CREWS (city/citysim.ts rebuild): the first crew of the run, then every 8th building topped out
        case 'rebuild':
          if (e.stage === 'start' && e.n === 1) this.pushWire(STR.hud.wire.crews);
          else if (e.stage === 'done' && e.n > 0 && e.n % 8 === 0) {
            const L = STR.hud.wire.rebuilt;
            this.pushWire(fmt(L[Math.floor(e.n / 8 - 1) % L.length], { n: e.n }));
          }
          break;""")
open(p, 'w', encoding='utf-8', newline='').write(s)
print('ok')
