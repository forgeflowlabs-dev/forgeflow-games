# offline sanity sim of StreetRunner: titan follows the held keys at its walk (instant turns), dashes 2.2 H in 0.2 s
# every 3 s when asked; the rig pursues at the §2.4 hunt speed. Not a gate — a smoke test of the decision logic.
import sys, os, math, random
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..")))
from playtest_gate import StreetRunner
c = s = math.sqrt(0.5)
def keys_to_world(keys):
    ix = (1 if "KeyD" in keys else 0) - (1 if "KeyA" in keys else 0)
    iy = (1 if "KeyW" in keys else 0) - (1 if "KeyS" in keys else 0)
    mx, mz = c * ix - s * iy, -s * ix - c * iy
    m = math.hypot(mx, mz) or 1; return mx / m, mz / m
grid = dict(blocksX=14, blocksZ=14, pitch=72, roadW=14, sidewalkW=3, originX=-504, originZ=-504,
            bounds=dict(minX=-512, maxX=512, minZ=-512, maxZ=512), walk=17.9, R=5.9, dashM=2.2*12, H=10.77, bandMaxH=3.5)
fails = 0
for trial in range(20):
    rnd = random.Random(trial)
    r = StreetRunner(grid)
    tx, tz = 0.0 + rnd.uniform(-5, 5), 0.0 + rnd.choice([0, 36])
    tx = round(tx / 72) * 72 if tz == 36 else tx
    ang = rnd.uniform(0, 2 * math.pi); bx, bz = tx + 40 * math.sin(ang), tz + 40 * math.cos(ang)
    t = 0.0; dt = 0.1; ign = 0.0; dash_cd = 0.0; hd = 0.0; minD = 1e9; P = 0; pign = 0
    while t < 45:
        T = dict(x=tx, z=tz, heading=hd, dashCharges=1 if dash_cd <= 0 else 0, dashT=0)
        keys, mode = r.step(T, dict(x=bx, z=bz), t, P)
        vx, vz = keys_to_world(keys); hd = math.atan2(vx, vz)
        sp = 17.9
        if r.want_dash(T, dict(x=bx, z=bz)): tx += vx * 26; tz += vz * 26; dash_cd = 3.0
        dash_cd -= dt
        tx += vx * sp * dt; tz += vz * sp * dt
        tx = min(512 - 5.9, max(-512 + 5.9, tx)); tz = min(512 - 5.9, max(-512 + 5.9, tz))
        d = math.hypot(tx - bx, tz - bz)
        v = r.hunt_speed(d, P >= 2); st = min(d, v * dt); bx += (tx - bx) / d * st; bz += (tz - bz) / d * st
        d = math.hypot(tx - bx, tz - bz); minD = min(minD, d) if t > 3 else minD
        if d > r.edge: ign += dt; pign += dt
        if pign >= 20 and P < 3: P += 1; pign = 0
        t += dt
    ok = P >= 2
    fails += not ok
    print("trial %2d P %d ignored %.1f minD(after 3 s) %.1f m (edge %.1f) turns %d replans %d" % (trial, P, ign, minD, r.edge, r.turns, r.replans))
print("fails", fails)
