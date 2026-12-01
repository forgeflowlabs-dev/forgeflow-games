"""Hand-authored clips for the big cats (lane "beasts"), built from poses of their own clips.

The panther / tiger files ship no standing idle, no flinch and no death (their "idle" lies down, the tiger's
"hit" is a howl, the "deaths" are a sit-and-stand and an eating loop). These three clips are authored
in glTF node space from poses the files already contain:

  stand_idle   2.4 s loop: a standing pose (one frame of a clip, or frames of a walk averaged), breathing
               (spine pitch), tail sway, head turn
  flinch       0.42 s: recoil (body yaw + slide back), head thrown up, back to the stand
  death_side   1.6 s: stagger, roll onto the right side about the long axis (pivot at the ground on that side),
               legs relaxing toward the lying pose, head down; the lowest skinned vertex is kept on the sand at
               every key (measured with the file's own skin)

The roll and the ground correction animate the `<species>_facing` node (a TRS node build_beasts adds above
the file's matrix root, so the cats face +Z like every other actor). Everything else is local rotations of
the existing joints. All keys LINEAR; the clips go through the same key reduction as the source clips.
"""
import math

import numpy as np

import beast_glb as G


def rest_trs(j):
    out = []
    for n in j["nodes"]:
        if "matrix" in n:
            out.append(None)
            continue
        out.append([np.array(n.get("translation", [0, 0, 0]), float), np.array(n.get("rotation", [0, 0, 0, 1]), float),
                    np.array(n.get("scale", [1, 1, 1]), float)])
    return out


def read(pk, ai):
    a = pk.j["accessors"][ai]
    vi = a.get("bufferView")
    if vi is not None and vi in pk.new:
        tmp = {"accessors": [dict(a, bufferView=0)], "bufferViews": [{"byteOffset": 0, "byteLength": len(pk.new[vi])}]}
        return G.acc_read(tmp, pk.new[vi], 0)
    return G.acc_read(pk.j, pk.binb, ai)


def pose_of(pk, clip, frac):
    """Full local TRS list (None for matrix nodes) of `clip` at fraction `frac` of its duration."""
    j = pk.j
    an = next(a for a in j["animations"] if a.get("name") == clip)
    dur = max(float(read(pk, s["input"]).max()) for s in an["samplers"])
    t = dur * frac
    P = rest_trs(j)
    P = [None if x is None else [v.copy() for v in x] for x in P]
    for ch in an["channels"]:
        s = an["samplers"][ch["sampler"]]
        path = ch["target"]["path"]
        if path == "weights":
            continue
        times = read(pk, s["input"]).ravel().astype(float)
        vals = read(pk, s["output"]).astype(float)
        v = G.sample(times, vals, np.array([t]), path, s.get("interpolation", "LINEAR"))[0]
        k = {"translation": 0, "rotation": 1, "scale": 2}[path]
        P[ch["target"]["node"]][k] = v
    return P


def worlds(j, P):
    ov = {i: {"translation": p[0], "rotation": p[1], "scale": p[2]} for i, p in enumerate(P) if p is not None}
    return G.world_mats(j, ov)


def qmul(a, b):
    x1, y1, z1, w1 = a
    x2, y2, z2, w2 = b
    return np.array([w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2, w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2,
                     w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2, w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2])


def qaxis(axis, ang):
    axis = np.asarray(axis, float) / np.linalg.norm(axis)
    return np.array([*(axis * math.sin(ang / 2)), math.cos(ang / 2)])


def m2q(m):
    m = np.asarray(m, float)
    u, _, vt = np.linalg.svd(m)
    m = u @ vt
    tr = np.trace(m)
    if tr > 0:
        s = math.sqrt(tr + 1.0) * 2
        return np.array([(m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s, 0.25 * s])
    i = int(np.argmax(np.diag(m)))
    if i == 0:
        s = math.sqrt(1.0 + m[0, 0] - m[1, 1] - m[2, 2]) * 2
        return np.array([0.25 * s, (m[0, 1] + m[1, 0]) / s, (m[0, 2] + m[2, 0]) / s, (m[2, 1] - m[1, 2]) / s])
    if i == 1:
        s = math.sqrt(1.0 + m[1, 1] - m[0, 0] - m[2, 2]) * 2
        return np.array([(m[0, 1] + m[1, 0]) / s, 0.25 * s, (m[1, 2] + m[2, 1]) / s, (m[0, 2] - m[2, 0]) / s])
    s = math.sqrt(1.0 + m[2, 2] - m[0, 0] - m[1, 1]) * 2
    return np.array([(m[0, 2] + m[2, 0]) / s, (m[1, 2] + m[2, 1]) / s, 0.25 * s, (m[1, 0] - m[0, 1]) / s])


def world_rot(j, P, node, axis_world, ang):
    """Rotate `node` by a WORLD-space rotation about its own origin (keeps the parent chain)."""
    par = G.parents(j)
    W = worlds(j, P)
    pw = W[par[node]][:3, :3] if node in par else np.eye(3)
    pw = pw / np.linalg.norm(pw, axis=0, keepdims=True)
    qp = m2q(pw)
    qpi = qp * np.array([-1, -1, -1, 1])
    qr = qaxis(axis_world, ang)
    P[node][1] = G.qnorm(qmul(qmul(qpi, qmul(qr, qp)), P[node][1]))


def blend(P0, P1, w, nodes):
    out = [None if x is None else [v.copy() for v in x] for x in P0]
    for n in nodes:
        if out[n] is None or P1[n] is None:
            continue
        out[n][0] = out[n][0] * (1 - w) + P1[n][0] * w
        out[n][1] = G.slerp(P0[n][1][None], P1[n][1][None], np.array([w]))[0]
    return out


def lowest_y(j, P, skin):
    pos, J, Wt, joints, ibm = skin
    W = worlds(j, P)
    S = np.stack([W[n] @ ibm[k] for k, n in enumerate(joints)])           # (nj,4,4)
    v = np.hstack([pos, np.ones((len(pos), 1))])
    out = np.zeros((len(pos), 3))
    for k in range(4):
        M = S[J[:, k]]                                                     # (n,4,4)
        out += Wt[:, k:k + 1] * np.einsum("nij,nj->ni", M, v)[:, :3]
    return float(out[:, 1].min()), out


def add_clip(pk, name, keys, nodes):
    """keys: [(time, P)]; one rotation (+ translation where it changes) channel per node in `nodes`."""
    j = pk.j
    an = {"name": name, "channels": [], "samplers": []}
    T = np.array([k[0] for k in keys], np.float32)
    for n in nodes:
        if keys[0][1][n] is None:
            continue
        R = np.stack([k[1][n][1] for k in keys]).astype(np.float32)
        for i in range(1, len(R)):
            if np.dot(R[i], R[i - 1]) < 0:
                R[i] = -R[i]
        ia = pk.add_accessor(T.reshape(-1, 1), "SCALAR", minmax=True)
        oa = pk.add_accessor(R, "VEC4")
        an["samplers"].append({"input": ia, "output": oa, "interpolation": "LINEAR"})
        an["channels"].append({"sampler": len(an["samplers"]) - 1, "target": {"node": n, "path": "rotation"}})
        Tr = np.stack([k[1][n][0] for k in keys]).astype(np.float32)
        ia = pk.add_accessor(T.reshape(-1, 1), "SCALAR", minmax=True)
        oa = pk.add_accessor(Tr, "VEC3")
        an["samplers"].append({"input": ia, "output": oa, "interpolation": "LINEAR"})
        an["channels"].append({"sampler": len(an["samplers"]) - 1, "target": {"node": n, "path": "translation"}})
    j["animations"].append(an)


def stand_pose(pk, stand):
    """`stand` is (clip, frac), or a list of them: the poses are averaged (every node, equal weights). Two
    frames half a stride apart of a walk average to a four-square stance: legs under the body, back level
    (fix-3, 2026-11-30: the leopard's stand was the first frame of 'sits', chest high and haunches low; from
    the man's side, facing him, it read as a cat sitting up on its haunches)."""
    if not isinstance(stand[0], (list, tuple)):
        return pose_of(pk, *stand)
    Ps = [pose_of(pk, *x) for x in stand]
    nodes = [i for i, x in enumerate(Ps[0]) if x is not None]
    P = Ps[0]
    for i, Q in enumerate(Ps[1:], 2):
        P = blend(P, Q, 1.0 / i, nodes)
    return P


def author(pk, facing, stand, lying, names, skin_arrays):
    """facing: index of the TRS facing node (world space = its local space; the animal faces +Z, up +Y).
    stand / lying: (clip, frac). names: {"spine": [...], "neck": [...], "head": [...], "tail": [...], "legs": [...]}
    (node names). skin_arrays: (POSITION, JOINTS_0, WEIGHTS_0) of the final mesh. Returns a report."""
    j = pk.j
    idx = {n.get("name"): i for i, n in enumerate(j["nodes"])}
    nn = {k: [idx[x] for x in v if x in idx] for k, v in names.items()}
    animated = sorted({c["target"]["node"] for a in j["animations"] for c in a["channels"]})
    nodes = animated + [facing]
    sk = j["skins"][0]
    ibm = read(pk, sk["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1).astype(float)
    pos, J, Wt = skin_arrays
    step = max(1, len(pos) // 1500)
    skin = (np.asarray(pos, float)[::step], np.asarray(J)[::step].astype(int), np.asarray(Wt, float)[::step], sk["joints"], ibm)
    P0 = stand_pose(pk, stand)
    PL = pose_of(pk, *lying)
    g0, cloud = lowest_y(j, P0, skin)
    width = float(np.ptp(cloud[:, 0]))
    X, Y, Z = np.eye(3)
    rep = {"stand_from": " + ".join(f"{c} @ {fr}" for c, fr in (stand if isinstance(stand[0], (list, tuple)) else [stand])),
           "lying_from": f"{lying[0]} @ {lying[1]}", "ground_y": g0}

    def copyP(P):
        return [None if x is None else [v.copy() for v in x] for x in P]

    def grounded(P):
        lo, _ = lowest_y(j, P, skin)
        P[facing][0] = P[facing][0] + np.array([0, g0 - lo, 0])
        return P

    # ---- stand_idle: breathing, tail sway, a slow look
    keys = []
    for t in np.linspace(0, 2.4, 9):
        P = copyP(P0)
        ph = 2 * math.pi * t / 2.4
        for n in nn["spine"]:
            world_rot(j, P, n, X, math.radians(1.2) * math.sin(ph))
        for i, n in enumerate(nn["tail"]):
            world_rot(j, P, n, Y, math.radians(5.0) * math.sin(ph - 0.5 * i))
        for n in nn["head"]:
            world_rot(j, P, n, Y, math.radians(6.0) * math.sin(ph * 0.5 + 0.3) if t < 2.4 else 0.0)
        keys.append((float(t), grounded(P)))
    keys[-1] = (2.4, copyP(keys[0][1]))
    add_clip(pk, "stand_idle", keys, nodes)
    # ---- flinch
    keys = []
    for t, k in ((0.0, 0.0), (0.07, 1.0), (0.16, 0.75), (0.3, 0.25), (0.42, 0.0)):
        P = copyP(P0)
        P[facing][1] = G.qnorm(qmul(qaxis(Y, math.radians(-7) * k), P[facing][1]))
        P[facing][0] = P[facing][0] + np.array([0, 0, -0.05 * k * width])
        for n in nn["head"] + nn["neck"]:
            world_rot(j, P, n, X, math.radians(-12) * k)
        for n in nn["spine"]:
            world_rot(j, P, n, X, math.radians(3) * k)
        keys.append((t, grounded(P)))
    add_clip(pk, "flinch", keys, nodes)
    # ---- death_side
    keys = []
    pivot = np.array([+0.45 * width, g0, 0.0])            # the right side (the animal faces +Z: its right is -X? see below)
    plan = ((0.0, 0, 0.0, 0.0), (0.18, 6, 0.1, 0.0), (0.45, 38, 0.35, 0.25), (0.72, 78, 0.7, 0.6), (0.86, 92, 0.9, 0.9),
            (1.0, 86, 1.0, 1.0), (1.6, 88, 1.0, 1.0))
    for t, roll, legw, headw in plan:
        P = blend(P0, PL, legw * 0.8, nn["legs"])
        P = blend(P, PL, headw * 0.6, nn["neck"] + nn["head"])
        for n in nn["head"]:
            world_rot(j, P, n, X, math.radians(18) * headw)
        if t <= 0.18:
            P[facing][0] = P[facing][0] + np.array([0, -0.04 * width * (t / 0.18), 0])
        q = qaxis(Z, -math.radians(roll))                  # roll about the long axis toward +X
        R = G.q2m(q)
        P[facing][1] = G.qnorm(qmul(q, P[facing][1]))
        P[facing][0] = R @ (P[facing][0] - pivot) + pivot
        keys.append((t, grounded(P)))
    add_clip(pk, "death_side", keys, nodes)
    rep["death_end_lowest"] = lowest_y(j, keys[-1][1], skin)[0]
    rep["clips"] = ["stand_idle", "flinch", "death_side"]
    return rep
