# applies the case-7 runner realism patch to a probe_gatekeepers copy (argv[1])
import sys
p=sys.argv[1]; s=open(p,encoding='utf-8').read()
def rep(old,new):
    global s
    assert old in s, old[:80]
    s=s.replace(old,new,1)
rep("const AVOID_REPLAN_S = 0.25, AVOID_LOOK_S = 3, AVOID_HEADINGS = 16, AVOID_ROOM_H = 8, AVOID_DASH_H = 1, AVOID_KEEP_H = 1, AVOID_PASS_K = 2;",
    "const AVOID_REPLAN_S = 0.25, AVOID_LOOK_S = 3, AVOID_HEADINGS = 16, AVOID_ROOM_H = 8, AVOID_DASH_H = 1, AVOID_KEEP_H = 1, AVOID_PASS_K = 2;\n"
    "/** A runner reads the street past the end of its run (the whole block is on screen): CONT_K × the best further gain in\n"
    " *  distance from the rig along one of CONT_HEADINGS from that end point (a dead-end pocket scores down). */\n"
    "const AVOID_CONT_K = 0.5, AVOID_CONT_HEADINGS = 8, AVOID_DASH_FREE = 0.8;")
rep("function titanRun(w: World, fx: number, fz: number, len: number, walk: number): [number, number] {\n  const T = w.titan, c = w.city, Bd = c.bounds;",
    "function titanRun(w: World, fx: number, fz: number, len: number, walk: number, ox = w.titan.x, oz = w.titan.z): [number, number] {\n  const T = w.titan, c = w.city, Bd = c.bounds;")
rep("    const px = T.x + fx * s, pz = T.z + fz * s;\n    // the titan's centre is clamped",
    "    const px = ox + fx * s, pz = oz + fz * s;\n    // the titan's centre is clamped")
rep("      sc -= AVOID_PASS_K * Math.max(0, Math.min(keepD, d0) - pass);\n      if (fx * st.hx + fz * st.hz > 0.98) sc += AVOID_KEEP_H * T.height;",
    "      sc -= AVOID_PASS_K * Math.max(0, Math.min(keepD, d0) - pass);\n"
    "      // the street past the end point: a pocket (no way on that gains distance from the rig) scores down\n"
    "      if (cover > 0) {\n"
    "        const dE = Math.hypot(ex - b.x, ez - b.z);\n"
    "        let cont = 0;\n"
    "        for (let j = 0; j < AVOID_CONT_HEADINGS; j++) {\n"
    "          const aj = (j * 2 * Math.PI) / AVOID_CONT_HEADINGS, gx = Math.sin(aj), gz = Math.cos(aj);\n"
    "          const [r2, p2] = titanRun(w, gx, gz, AVOID_LOOK_S * walk, walk, ex, ez);\n"
    "          const c2 = Math.min(r2, Math.max(0, AVOID_LOOK_S - p2) * walk);\n"
    "          cont = Math.max(cont, Math.hypot(ex + gx * c2 - b.x, ez + gz * c2 - b.z) - dE);\n"
    "        }\n"
    "        sc += AVOID_CONT_K * cont;\n"
    "      }\n"
    "      // keeping the current heading is worth a little only while it still has road (a person does not keep walking into a wall)\n"
    "      if (fx * st.hx + fz * st.hz > 0.98 && cover >= T.height) sc += AVOID_KEEP_H * T.height;")
rep("  const dash = T.dashCharges >= 1 && dNow < bandMax + (GATES.engageMarginH + AVOID_DASH_H) * H && w.t - st.dashT > 0.5 && (st.hx !== 0 || st.hz !== 0) && !toward;",
    "  // …and never into a wall: the heading must be free for most of the dash (a dash that stops at a building is wasted)\n"
    "  const dashM = Math.max(0, T.stats.dashDistance || 2.2) * T.height;\n"
    "  const dash = T.dashCharges >= 1 && dNow < bandMax + (GATES.engageMarginH + AVOID_DASH_H) * H && w.t - st.dashT > 0.5 && (st.hx !== 0 || st.hz !== 0) && !toward\n"
    "    && titanRun(w, st.hx, st.hz, AVOID_DASH_FREE * dashM, walk)[0] >= AVOID_DASH_FREE * dashM - 1e-6;")
open(p,'w',encoding='utf-8').write(s)
print('patched',p)
