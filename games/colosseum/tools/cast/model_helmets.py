"""Procedural gladiator helmets, modelled in Blender (lane "helmets", 2026-11-30).

Used for every helmet Meshy did not make (the paid Meshy calls were not available to this lane).
Each helmet is built from shaped parts -- a shell surface with real thickness at every open edge,
brims, neck guards, cheek plates, visors with cut grille holes / eye holes, crests, fins, feathers,
raised bands -- then a high copy (subdivided, rivets added, hammered / horsehair / feather bump in the
shader) is baked onto the game mesh: base colour (with AO in the recesses, worn edges, rust or patina),
tangent normal, and a glTF metallic-roughness map, all 512.

    blender -b --python tools/cast/model_helmets.py -- build [name ...]     # model + bake + export + look
    blender -b --python tools/cast/model_helmets.py -- low <name> <out.png>  # quick look at the game mesh only

Output conventions are the ones in build_helmets.py (CONVENTIONS): metres, +Y up, face +Z, origin =
centre of the head cavity, scale 1 = a 0.23 m head. Modelled in Blender coordinates: Z up, face -Y.
Every helmet built here is marked in helmets.json as made_with "blender-procedural" with
regenerate_with_meshy true, so it can be replaced by a Meshy piece when credits allow.
"""
import json
import math
import os
import sys
from pathlib import Path

import bpy
import bmesh
from mathutils import Vector, Matrix

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import build_helmets as BH          # noqa: E402  (shared: cavity, manifest, look renders, paths)

TEX = 512
BAKE = 1024                         # baked at 2x, then halved
TRI_BUDGET = 3500
D = math.radians

# ------------------------------------------------------------------------------------------------
# material classes: albedo / roughness / metal + bump kind (sRGB hex -> linear in the shader)
# ------------------------------------------------------------------------------------------------
def lin(hexv):
    c = [((hexv >> s) & 255) / 255 for s in (16, 8, 0)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]


CLASSES = {
    # metal: base / dark (recess) / edge (worn high points) colours
    "bronze": {"kind": "metal", "base": 0xb48a4e, "dark": 0x3a2412, "edge": 0xe6c07a, "rough": 0.38, "patina": 0x4f6b4a},
    "bronze_bright": {"kind": "metal", "base": 0xd0a45e, "dark": 0x4a2e14, "edge": 0xf0cc86, "rough": 0.30, "patina": 0x55704e},
    "iron": {"kind": "metal", "base": 0x7c7f84, "dark": 0x26272a, "edge": 0xb4b7bc, "rough": 0.46, "rust": 0x5a2a12},
    "iron_dark": {"kind": "metal", "base": 0x55585d, "dark": 0x1b1b1d, "edge": 0x9ea2a8, "rough": 0.42, "rust": 0x4e2410},
    "iron_rusty": {"kind": "metal", "base": 0x6a6865, "dark": 0x221c18, "edge": 0xa8a8a8, "rough": 0.52, "rust": 0x6b3314},
    "feather_white": {"kind": "feather", "base": 0xd2ccbe, "tip": 0x2a2420, "rough": 0.85},
    "feather_red": {"kind": "feather", "base": 0x9a1a14, "tip": 0x3a0a08, "rough": 0.85},
    "leather": {"kind": "cloth", "base": 0x4a3221, "rough": 0.7},
}


def log(*a):
    print("[model]", *a, flush=True)


# ================================================================================================
# geometry helpers (Blender coords, metres)
# ================================================================================================
class Part:
    def __init__(self, name, cls, thick=0.0, sub=2, sharp=55, high_only=False):
        self.name, self.cls, self.thick, self.sub, self.sharp, self.high_only = name, cls, thick, sub, sharp, high_only
        self.v, self.f, self.uv = [], [], []        # verts, faces (index tuples), per-vertex (u, v) param

    def add_v(self, p, uv=(0, 0)):
        self.v.append(Vector(p))
        self.uv.append(uv)
        return len(self.v) - 1


def surf(part, P, us, vs, closed_u=False, open_cells=(), holes=None, pole_top=None, cell_ok=None):
    """Quad surface P(u, v) on the grid us x vs. Cells (i, j) span us[i]..us[i+1], vs[j]..vs[j+1].
    open_cells: cells left empty (openings). holes: {(i, j): (fu, fv[, rot])} -> an octagonal hole cut
    in that cell (fu, fv = hole radius as a fraction of the half cell). cell_ok(i, j) -> False skips."""
    holes = holes or {}
    nu, nv = len(us), len(vs)
    u0, u1, v0, v1 = us[0], us[-1], vs[0], vs[-1]
    nrm = lambda u, v: ((u - u0) / ((u1 - u0) or 1), (v - v0) / ((v1 - v0) or 1))
    vid = [[part.add_v(P(u, v), nrm(u, v)) for v in vs] for u in us]
    ncu = nu if closed_u else nu - 1
    for i in range(ncu):
        i2 = (i + 1) % nu
        ua, ub = us[i], (us[i2] if i2 or not closed_u else us[0] + 2 * math.pi)
        for j in range(nv - 1):
            if (i, j) in open_cells or (cell_ok and not cell_ok(i, j)):
                continue
            a, b, c, d = vid[i][j], vid[i2][j], vid[i2][j + 1], vid[i][j + 1]
            if (i, j) not in holes:
                part.f.append((a, b, c, d))
                continue
            hf = holes[(i, j)]
            fu, fv = hf[0], hf[1]
            uc, vc = (ua + ub) / 2, (vs[j] + vs[j + 1]) / 2
            hu, hv = (ub - ua) / 2 * fu, (vs[j + 1] - vs[j]) / 2 * fv
            H = {}
            for k in range(8):
                ang = D(45 * k)
                # octagon pushed toward a circle in the cell's own aspect
                uu, vv = uc + hu * math.cos(ang), vc + hv * math.sin(ang)
                H[45 * k] = part.add_v(P(uu, vv), nrm(uu, vv))
            C = {225: a, 315: b, 45: c, 135: d}
            for a1 in (225, 315, 45, 135):
                a2 = (a1 + 90) % 360
                part.f.append((C[a1], C[a2], H[a2], H[(a1 + 45) % 360], H[a1]))
    if pole_top is not None:
        top = part.add_v(P(us[0], pole_top), (0.5, 1.0))
        for i in range(ncu):
            i2 = (i + 1) % nu
            part.f.append((vid[i][nv - 1], vid[i2][nv - 1], top))
    return vid


def sweep(part, frames, section, closed=False, cap0=False, cap1=False):
    """frames: [(origin, side b, normal n)], section(k) -> [(sb, sn)] (same length for every k).
    Builds rings and quads between them; uv = (k / (n-1), index / (m-1))."""
    rings = []
    n = len(frames)
    for k, (o, b, nn) in enumerate(frames):
        sec = section(k)
        m = len(sec)
        rings.append([part.add_v(o + b * sb + nn * sn, (k / max(n - 1, 1), q / max(m - 1, 1))) for q, (sb, sn) in enumerate(sec)])
    m = len(rings[0])
    kk = n if closed else n - 1
    for k in range(kk):
        r0, r1 = rings[k], rings[(k + 1) % n]
        for q in range(m - 1):
            part.f.append((r0[q], r0[q + 1], r1[q + 1], r1[q]))
    if cap0:
        part.f.append(tuple(reversed(rings[0])))
    if cap1:
        part.f.append(tuple(rings[-1]))
    return rings


def catmull(pts, n):
    """Catmull-Rom through pts (list of Vector), n samples incl. ends."""
    P = [pts[0]] + list(pts) + [pts[-1]]
    seg = len(pts) - 1
    out = []
    for s in range(n):
        t = s / (n - 1) * seg
        i = min(int(t), seg - 1)
        u = t - i
        p0, p1, p2, p3 = P[i], P[i + 1], P[i + 2], P[i + 3]
        out.append(0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u ** 3))
    return out


def snormal(P, u, v, e=1e-4):
    du = P(u + e, v) - P(u - e, v)
    dv = P(u, v + e) - P(u, v - e)
    return du.cross(dv).normalized()


def frames_on_surface(P, uvs):
    """Frames for a sweep lying ON a parametric surface along the (u, v) path uvs."""
    pts = [P(u, v) for u, v in uvs]
    out = []
    for k, (u, v) in enumerate(uvs):
        n = snormal(P, u, v)
        t = (pts[min(k + 1, len(pts) - 1)] - pts[max(k - 1, 0)]).normalized()
        b = t.cross(n).normalized()
        out.append((pts[k], b, n))
    return out


def frames_on_curve(pts, up_hint):
    """Frames along a free curve: b = tangent x up_hint (side), n = b x tangent."""
    out = []
    for k in range(len(pts)):
        t = (pts[min(k + 1, len(pts) - 1)] - pts[max(k - 1, 0)]).normalized()
        b = t.cross(up_hint(k) if callable(up_hint) else up_hint).normalized()
        n = b.cross(t).normalized()
        out.append((pts[k], b, n))
    return out


def ellipsoid(part, c, r, nu=10, nv=7, rot=None, squash=None):
    """Low-poly ellipsoid (poles at +-Z of its own frame)."""
    rot = rot or Matrix.Identity(3)

    def P(u, v):
        x = math.cos(v) * math.cos(u)
        y = math.cos(v) * math.sin(u)
        z = math.sin(v)
        p = Vector((x * r[0], y * r[1], z * r[2]))
        if squash:
            p = squash(p)
        return c + rot @ p
    us = [2 * math.pi * i / nu for i in range(nu)]
    vs = [-math.pi / 2 + math.pi * (j + 0.5) / nv for j in range(nv)]
    vid = surf(part, P, us, vs, closed_u=True)
    bot = part.add_v(c + rot @ Vector((0, 0, -r[2])), (0.5, 0))
    top = part.add_v(c + rot @ Vector((0, 0, r[2])), (0.5, 1))
    for i in range(nu):
        i2 = (i + 1) % nu
        part.f.append((vid[i2][0], vid[i][0], bot))
        part.f.append((vid[i][-1], vid[i2][-1], top))


def rivets(part, pts_normals, r=0.0045, h=0.5):
    """High-only rivet heads: flattened domes on the surface."""
    for p, n in pts_normals:
        q = n.to_track_quat("Z", "Y").to_matrix()
        ellipsoid(part, p - n * (r * 0.2), (r, r, r * h), nu=8, nv=4, rot=q)


# ================================================================================================
# objects, modifiers, bake
# ================================================================================================
def mk_object(part, high):
    me = bpy.data.meshes.new(part.name + ("_hi" if high else ""))
    me.from_pydata([tuple(v) for v in part.v], [], [tuple(f) for f in part.f])
    me.validate(clean_customdata=False)
    uvl = me.uv_layers.new(name="pUV")
    for poly in me.polygons:
        for li, vi in zip(poly.loop_indices, poly.vertices):
            uvl.data[li].uv = part.uv[vi] if vi < len(part.uv) else (0, 0)
    ob = bpy.data.objects.new(me.name, me)
    bpy.context.scene.collection.objects.link(ob)
    mat = class_material(part.cls)
    me.materials.append(mat)
    bpy.context.view_layer.objects.active = ob
    if part.thick:
        m = ob.modifiers.new("solid", "SOLIDIFY")
        m.thickness = part.thick
        m.offset = -1.0
        m.use_rim = True
        m.use_rim_only = True
        m.use_even_offset = True
    if high and part.sub:
        m = ob.modifiers.new("sub", "SUBSURF")
        m.levels = m.render_levels = part.sub
        m.uv_smooth = "PRESERVE_CORNERS"
    apply_mods(ob)
    bm = bmesh.new()
    bm.from_mesh(me)
    for f in bm.faces:
        f.smooth = True
    if not high:
        lim = math.radians(part.sharp)
        for e in bm.edges:
            if len(e.link_faces) == 2 and e.calc_face_angle(0) > lim:
                e.smooth = False
    bm.to_mesh(me)
    bm.free()
    return ob


def apply_mods(ob):
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    for m in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    return ob


_MATS = {}


def class_material(cls):
    if cls in _MATS:
        return _MATS[cls]
    mat = bpy.data.materials.new("cls_" + cls)
    mat.use_nodes = True
    _MATS[cls] = mat
    return mat


def N(nt, typ, **kw):
    n = nt.nodes.new(typ)
    for k, v in kw.items():
        setattr(n, k, v)
    return n


def mixc(nt, fac, a, b):
    m = N(nt, "ShaderNodeMix", data_type="RGBA")
    if isinstance(fac, (int, float)):
        m.inputs[0].default_value = fac
    else:
        nt.links.new(fac, m.inputs[0])
    for sock, val in ((m.inputs[6], a), (m.inputs[7], b)):
        if isinstance(val, (list, tuple)):
            sock.default_value = (*val[:3], 1)
        else:
            nt.links.new(val, sock)
    return m.outputs[2]


def math_n(nt, op, a, b=None, clamp=False):
    m = N(nt, "ShaderNodeMath", operation=op, use_clamp=clamp)
    for sock, val in ((m.inputs[0], a), (m.inputs[1], b)):
        if val is None:
            continue
        if isinstance(val, (int, float)):
            sock.default_value = val
        else:
            nt.links.new(val, sock)
    return m.outputs[0]


def maprange(nt, x, a, b, c=0.0, d=1.0):
    m = N(nt, "ShaderNodeMapRange", clamp=True)
    nt.links.new(x, m.inputs["Value"])
    m.inputs["From Min"].default_value, m.inputs["From Max"].default_value = a, b
    m.inputs["To Min"].default_value, m.inputs["To Max"].default_value = c, d
    return m.outputs["Result"]


def build_class_shaders(seed=0.0):
    """Give every class material: Principled whose Normal = procedural bump, plus two emission
    outputs kept on reroutes: 'ALB' (albedo) and 'MR' (0, roughness, metal)."""
    for cls, mat in _MATS.items():
        spec = CLASSES[cls]
        nt = mat.node_tree
        nt.nodes.clear()
        out = N(nt, "ShaderNodeOutputMaterial")
        bs = N(nt, "ShaderNodeBsdfPrincipled")
        nt.links.new(bs.outputs[0], out.inputs[0])
        tc = N(nt, "ShaderNodeTexCoord")
        geo = N(nt, "ShaderNodeNewGeometry")
        uvn = N(nt, "ShaderNodeUVMap", uv_map="pUV")
        obj = tc.outputs["Object"]
        ao = N(nt, "ShaderNodeAmbientOcclusion", samples=16)
        ao.inputs["Distance"].default_value = 0.035
        ao.only_local = True
        aof = ao.outputs["AO"]
        bump = N(nt, "ShaderNodeBump")
        bump.inputs["Distance"].default_value = 0.001
        if spec["kind"] == "metal":
            # hammer dents: smooth voronoi cells + fine noise; scratches: stretched noise
            vor = N(nt, "ShaderNodeTexVoronoi", feature="SMOOTH_F1", voronoi_dimensions="4D")
            vor.inputs["Scale"].default_value = 70.0
            vor.inputs["W"].default_value = seed
            nt.links.new(obj, vor.inputs["Vector"])
            fn = N(nt, "ShaderNodeTexNoise")
            fn.inputs["Scale"].default_value = 300.0
            nt.links.new(obj, fn.inputs["Vector"])
            hgt = math_n(nt, "ADD", math_n(nt, "MULTIPLY", vor.outputs["Distance"], 0.7), math_n(nt, "MULTIPLY", fn.outputs["Fac"], 0.25))
            bump.inputs["Strength"].default_value = 0.35
            nt.links.new(hgt, bump.inputs["Height"])
            # colour: base mottled by large noise; recesses (AO) dark; worn convex edges bright
            big = N(nt, "ShaderNodeTexNoise")
            big.inputs["Scale"].default_value = 9.0
            big.inputs["Detail"].default_value = 6.0
            nt.links.new(obj, big.inputs["Vector"])
            mottle = maprange(nt, big.outputs["Fac"], 0.3, 0.7, 0.0, 1.0)
            base = lin(spec["base"])
            darker = [x * 0.62 for x in base]
            col = mixc(nt, mottle, darker, base)
            cav = maprange(nt, aof, 0.35, 0.95, 1.0, 0.0)              # 1 in recesses
            if "rust" in spec:
                rn = N(nt, "ShaderNodeTexNoise")
                rn.inputs["Scale"].default_value = 22.0
                rn.inputs["Detail"].default_value = 8.0
                nt.links.new(obj, rn.inputs["Vector"])
                rmask = math_n(nt, "MULTIPLY", maprange(nt, rn.outputs["Fac"], 0.45, 0.65), math_n(nt, "ADD", cav, 0.25, clamp=True), clamp=True)
                if cls == "iron_rusty":
                    rmask = math_n(nt, "ADD", rmask, math_n(nt, "MULTIPLY", maprange(nt, rn.outputs["Fac"], 0.52, 0.7), 0.6), clamp=True)
                col = mixc(nt, rmask, col, lin(spec["rust"]))
            else:
                rmask = None
                pn = N(nt, "ShaderNodeTexNoise")
                pn.inputs["Scale"].default_value = 16.0
                nt.links.new(obj, pn.inputs["Vector"])
                pmask = math_n(nt, "MULTIPLY", cav, maprange(nt, pn.outputs["Fac"], 0.45, 0.6), clamp=True)
                col = mixc(nt, pmask, col, lin(spec["patina"]))
            col = mixc(nt, math_n(nt, "MULTIPLY", cav, 0.85, clamp=True), col, lin(spec["dark"]))
            edge = maprange(nt, geo.outputs["Pointiness"], 0.52, 0.62)
            col = mixc(nt, math_n(nt, "MULTIPLY", edge, 0.8, clamp=True), col, lin(spec["edge"]))
            # dent shading in the albedo too (hammered metal reads under a flat sky)
            col = mixc(nt, maprange(nt, vor.outputs["Distance"], 0.0, 0.5, 0.12, 0.0), col, lin(spec["dark"]))
            rough = math_n(nt, "ADD", spec["rough"], math_n(nt, "MULTIPLY", math_n(nt, "SUBTRACT", big.outputs["Fac"], 0.5), 0.16))
            rough = math_n(nt, "SUBTRACT", rough, math_n(nt, "MULTIPLY", edge, 0.12))
            metal = 1.0
            if rmask is not None:
                rough = mixf(nt, rmask, rough, 0.85)
                metal = mixf(nt, rmask, 1.0, 0.25)
        elif spec["kind"] == "feather":
            # pUV: u along the feather (0 base .. 1 tip), v across (0 .. 1, rachis at 0.5)
            sep = N(nt, "ShaderNodeSeparateXYZ")
            nt.links.new(uvn.outputs["UV"], sep.inputs[0])
            u, v = sep.outputs["X"], sep.outputs["Y"]
            across = math_n(nt, "ABSOLUTE", math_n(nt, "SUBTRACT", v, 0.5))
            barb = math_n(nt, "SINE", math_n(nt, "MULTIPLY", math_n(nt, "ADD", math_n(nt, "MULTIPLY", u, 9.0), math_n(nt, "MULTIPLY", across, 4.0)), 2 * math.pi * 6))
            fn = N(nt, "ShaderNodeTexNoise")
            fn.inputs["Scale"].default_value = 40.0
            nt.links.new(uvn.outputs["UV"], fn.inputs["Vector"])
            hgt = math_n(nt, "ADD", math_n(nt, "MULTIPLY", barb, 0.3), math_n(nt, "MULTIPLY", fn.outputs["Fac"], 0.5))
            rach = maprange(nt, across, 0.0, 0.05, 1.0, 0.0)
            hgt = math_n(nt, "ADD", hgt, math_n(nt, "MULTIPLY", rach, 1.2))
            bump.inputs["Strength"].default_value = 0.5
            nt.links.new(hgt, bump.inputs["Height"])
            base = lin(spec["base"])
            col = mixc(nt, maprange(nt, barb, -1.0, 1.0, 0.0, 0.25), base, [x * 0.55 for x in base])
            col = mixc(nt, maprange(nt, u, 0.72, 0.95), col, lin(spec["tip"]))
            col = mixc(nt, math_n(nt, "MULTIPLY", rach, 0.7), col, [0.75, 0.72, 0.65])
            col = mixc(nt, maprange(nt, aof, 0.3, 0.9, 0.6, 0.0), col, [0.02, 0.02, 0.02])
            rough, metal = spec["rough"], 0.0
        else:
            base = lin(spec["base"])
            col = mixc(nt, maprange(nt, aof, 0.3, 0.9, 0.6, 0.0), base, [0.02, 0.02, 0.02])
            bump.inputs["Strength"].default_value = 0.0
            rough, metal = spec["rough"], 0.0
        nt.links.new(bump.outputs["Normal"], bs.inputs["Normal"])
        alb = N(nt, "NodeReroute", label="ALB")
        nt.links.new(col, alb.inputs[0])
        cmb = N(nt, "ShaderNodeCombineColor")
        for sock, val in ((cmb.inputs[0], 1.0), (cmb.inputs[1], rough), (cmb.inputs[2], metal)):
            if isinstance(val, (int, float)):
                sock.default_value = val
            else:
                nt.links.new(val, sock)
        mr = N(nt, "NodeReroute", label="MR")
        nt.links.new(cmb.outputs[0], mr.inputs[0])
        bs.inputs["Emission Strength"].default_value = 1.0
        bs.inputs["Base Color"].default_value = (0, 0, 0, 1)


def mixf(nt, fac, a, b):
    m = N(nt, "ShaderNodeMix", data_type="FLOAT")
    nt.links.new(fac, m.inputs[0])
    for sock, val in ((m.inputs[2], a), (m.inputs[3], b)):
        if isinstance(val, (int, float)):
            sock.default_value = val
        else:
            nt.links.new(val, sock)
    return m.outputs[0]


def route_emission(which):
    for mat in _MATS.values():
        nt = mat.node_tree
        bs = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        r = next(n for n in nt.nodes if n.type == "REROUTE" and n.label == which)
        nt.links.new(r.outputs[0], bs.inputs["Emission Color"])


# ================================================================================================
# the six helmets -- each returns a list of Parts (low parts + high-only parts)
# Head frame at scale 1 (0.23 m head): apex of the cavity z 0.117; brow z ~0; eyes z ~-0.055;
# nose tip z ~-0.10, y ~-0.19; chin z ~-0.21; ears z -0.04..-0.11 at |x| ~0.12; nape z ~-0.13.
# ================================================================================================
def smooth01(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def lerp(a, b, t):
    return a + (b - a) * t


def interp(z, table):
    """Piecewise-smooth lookup: table [(z, value)] sorted by z."""
    if z <= table[0][0]:
        return table[0][1]
    for (z0, a), (z1, b) in zip(table, table[1:]):
        if z <= z1:
            return lerp(a, b, smooth01((z - z0) / (z1 - z0)))
    return table[-1][1]


def dome_k(z, H, z_start=0.0, p=2.0):
    if z <= z_start:
        return 1.0
    t = min((z - z_start) / (H - z_start), 1.0)
    return max(1e-4, (1 - t ** p)) ** (1 / p)


def shell_fn(A, Bf, Bb, H, p=2.0, z_start=0.0, sq=2.0, yc=0.0):
    """Closed-section shell: half-width A(z), front depth Bf(z), back depth Bb(z) (callables or numbers),
    dome above z_start with superellipse exponent p, horizontal superellipse exponent sq."""
    f = lambda q: q if callable(q) else (lambda z: q)
    A, Bf, Bb = f(A), f(Bf), f(Bb)

    def P(th, z):
        k = dome_k(z, H, z_start, p)
        s, c = math.sin(th), math.cos(th)
        e = 2.0 / sq
        ss = math.copysign(abs(s) ** e, s)
        cc = math.copysign(abs(c) ** e, c)
        b = Bf(z) if c > 0 else Bb(z)
        zz = min(z, H)
        return Vector((A(z) * k * ss, -b * k * cc + yc, zz))
    return P


def theta_cols(extra=(), n=36):
    base = [D(-180 + 360 * i / n) for i in range(n)]
    cols = sorted(set([round(x, 6) for x in base] + [round(x, 6) for x in extra]))
    return cols


def sagittal_path(P, z_front, z_back, ztop, n):
    """Points along the midline: front (th=0) from z_front up to ztop, back (th=pi) from ztop to z_back."""
    nf = n // 2
    pf = [P(0.0, lerp(z_front, ztop, (k / nf) ** 0.8)) for k in range(nf)]
    pb = [P(math.pi, lerp(ztop, z_back, (k / (n - nf - 1)) ** 1.25)) for k in range(n - nf)]
    return pf + pb


def path_frames(pts, center=Vector((0, 0, 0))):
    out = []
    for k in range(len(pts)):
        t = (pts[min(k + 1, len(pts) - 1)] - pts[max(k - 1, 0)]).normalized()
        b = Vector((1, 0, 0))
        n = t.cross(b).normalized()
        if n.dot(pts[k] - center) < 0:
            n = -n
        out.append((pts[k], b, n))
    return out


# ---------------------------------------------------------------------------------------- secutor
def secutor(cls="iron_dark"):
    parts = []
    H = 0.122
    A = lambda z: interp(z, [(-0.245, 0.122), (-0.215, 0.112), (-0.17, 0.116), (-0.11, 0.124), (0.0, 0.124)])
    Bf = lambda z: interp(z, [(-0.235, 0.188), (-0.205, 0.178), (-0.15, 0.192), (-0.085, 0.203), (-0.03, 0.188), (0.0, 0.170)])
    Bb = lambda z: interp(z, [(-0.26, 0.205), (-0.225, 0.165), (-0.16, 0.140), (-0.08, 0.150), (0.0, 0.152)])
    S = shell_fn(A, Bf, Bb, H, p=2.3, z_start=0.0, sq=2.15)

    def P(th, z):
        # the hem dips at the back into a short flared neck guard
        if z < -0.2:
            back = max(0.0, -math.cos(th))
            z = z - 0.025 * back ** 1.5 * (-0.2 - z) / 0.035
        return S(th, z)
    ex = D(23.0)
    dth = D(9.5)
    cols = theta_cols([-ex - dth, -ex + dth, ex - dth, ex + dth, 0.0], 40)
    cols = [c for c in cols if not (abs(abs(c) - ex) < dth - 1e-6) or abs(c) < 1e-9]   # nothing inside the eye cells
    zrows = [-0.235, -0.222, -0.205, -0.18, -0.15, -0.12, -0.0855, -0.0295, 0.0, 0.03, 0.058, 0.08, 0.097, 0.109, 0.117]
    shell = Part("secutor_shell", cls, thick=0.004)
    iE = [cols.index(min(cols, key=lambda c: abs(c - (s * ex - dth)))) for s in (-1, 1)]
    jE = zrows.index(-0.0855)
    holes = {(iE[0], jE): (0.62, 0.55), (iE[1], jE): (0.62, 0.55)}
    surf(shell, P, cols, zrows, closed_u=True, holes=holes, pole_top=H)
    parts.append(shell)
    # rolled hem: a half-round bead along the lower edge
    hem = Part("secutor_hem", cls, sub=2)
    n = 48
    path = [(2 * math.pi * k / n - math.pi, -0.235) for k in range(n)]
    fr = frames_on_surface(P, path)
    sweep(hem, fr, lambda k: [(0.0, -0.003), (0.006, 0.003), (0.0, 0.009), (-0.006, 0.003), (0.0, -0.003)], closed=True)
    parts.append(hem)
    # low rounded fin, forehead over the top to the nape
    fin = Part("secutor_fin", cls, sub=2)
    pts = sagittal_path(P, -0.005, -0.18, H - 0.0005, 30)
    fr = path_frames(pts)
    nfr = len(fr)

    def fsec(k):
        s = k / (nfr - 1)
        h = 0.036 * smooth01(s / 0.18) * (1 - smooth01((s - 0.7) / 0.3)) + 0.002
        t = 0.0085
        return [(-t, -0.005), (-t * 0.95, h * 0.45), (-t * 0.6, h * 0.85), (0.0, h), (t * 0.6, h * 0.85), (t * 0.95, h * 0.45), (t, -0.005)]
    sweep(fin, fr, fsec)
    parts.append(fin)
    # eye rims: raised rings around the two eye holes (reads "made", not "punched")
    for s in (-1, 1):
        ring_ = Part(f"secutor_eye{s}", cls, sub=2)
        cu, cv = s * ex, (-0.0855 - 0.0295) / 2
        ru, rv = dth * 0.62, (0.056 / 2) * 0.55
        path = [(cu + ru * 1.02 * math.cos(2 * math.pi * k / 12), cv + rv * 1.02 * math.sin(2 * math.pi * k / 12)) for k in range(12)]
        sweep(ring_, frames_on_surface(P, path), lambda k: [(-0.002, -0.002), (-0.003, 0.002), (0.004, 0.0035), (0.008, -0.002)], closed=True)
        parts.append(ring_)
    # high only: rivets along the hem and the fin base
    rv_ = Part("secutor_rivets", cls, sub=0, high_only=True)
    pn = []
    for k in range(20):
        th = 2 * math.pi * k / 20 - math.pi
        pn.append((P(th, -0.212), snormal(P, th, -0.212)))
    rivets(rv_, pn, r=0.0042)
    parts.append(rv_)
    # high only: a vertical seam down the face (two forged halves)
    return parts, {"name": "secutor", "eyes": "two small round holes", "notes": "egg shell, low fin"}


# ---------------------------------------------------------------------------------------- brimmed bowl + grille visor (thraex / hoplomachus / eques)
def brimmed(name, cls, brim_w, hem_back_drop, grille_rows, crest=None, plume=None, side_feathers=None,
            eye_grilles=False, visor_cls=None, brim_turn=0.0):
    parts = []
    H = 0.120
    A0, Bf0, Bb0 = 0.125, 0.150, 0.152
    bowl_P = shell_fn(A0, Bf0, Bb0, H, p=2.1, z_start=-0.02, sq=2.0)

    def hem_z(th):
        back = (1 - math.cos(th)) / 2
        return -0.006 - hem_back_drop * back ** 1.6

    def BP(th, t):          # t in [0, 1]: hem .. top
        z = lerp(hem_z(th), H, t)
        return bowl_P(th, z)
    cols = theta_cols((), 36)
    trows = [0.0, 0.12, 0.26, 0.40, 0.53, 0.65, 0.75, 0.84, 0.91, 0.96, 0.995]
    bowl = Part(name + "_bowl", cls, thick=0.004)
    surf(bowl, BP, cols, trows, closed_u=True, pole_top=1.0)
    parts.append(bowl)

    # brim: ring from the hem outward, drooping toward the back, rolled outer edge
    def brimP(th, t):
        base = BP(th, 0.0)
        out = Vector((base.x, base.y, 0)).normalized()
        w = brim_w(th)
        droop = -0.018 * t ** 1.6 * (0.4 + 0.6 * (1 - math.cos(th)) / 2) + brim_turn * t ** 2
        return base + out * (w * t - 0.004) + Vector((0, 0, droop + 0.002))
    brim = Part(name + "_brim", cls, thick=0.005, sharp=70)
    surf(brim, brimP, cols, [0.0, 0.35, 0.7, 1.0], closed_u=True)
    parts.append(brim)
    rim = Part(name + "_brimrim", visor_cls or cls, sub=2)
    path = [(cols[k], 1.0) for k in range(len(cols))]
    fr = frames_on_surface(brimP, path)
    sweep(rim, fr, lambda k: [(0.0, -0.004), (0.004, 0.0), (0.0, 0.006), (-0.004, 0.0), (0.0, -0.004)], closed=True)
    parts.append(rim)

    # visor: wraps the face from under the brim to the chin, bulging forward over the nose
    vcls = visor_cls or cls
    VA = lambda z: interp(z, [(-0.215, 0.112), (-0.15, 0.124), (-0.06, 0.130), (0.0, 0.130)])
    VB = lambda z: interp(z, [(-0.215, 0.178), (-0.14, 0.198), (-0.08, 0.205), (-0.03, 0.190), (0.0, 0.176)])
    VP0 = shell_fn(VA, VB, VB, 1.0, sq=2.0)

    def VP(th, z):
        return VP0(th, z)
    vcols = [D(x) for x in (-100, -88, -76, -64, -52, -40, -28, -16, -5.5, 5.5, 16, 28, 40, 52, 64, 76, 88, 100)]
    vrows = [-0.215, -0.19, -0.162, -0.132, -0.104, -0.0785, -0.053, -0.028, -0.0095]
    visor = Part(name + "_visor", vcls, thick=0.004)
    holes = {}
    if eye_grilles:
        # two round eye grilles: 2 x 2 perforated cells around each eye + a raised ring
        for i0 in (vcols.index(D(-28)), vcols.index(D(5.5))):
            for di in (0, 1):
                for dj in (0, 1):
                    holes[(i0 + di, 5 + dj)] = (0.62, 0.6)
    else:
        for j in grille_rows:
            for i in range(2, len(vcols) - 3):
                if abs((vcols[i] + vcols[i + 1]) / 2) < D(70):
                    holes[(i, j)] = (0.58, 0.55)
    surf(visor, VP, vcols, vrows, holes=holes)
    parts.append(visor)
    # visor edge bead (frame) and a central vertical ridge on the lower face
    bead = Part(name + "_visorbead", vcls, sub=2)
    edge = [(vcols[0], z) for z in reversed(vrows)] + [(th, vrows[0]) for th in vcols[1:-1]] + [(vcols[-1], z) for z in vrows]
    sweep(bead, frames_on_surface(VP, edge), lambda k: [(-0.004, -0.002), (0.0, 0.004), (0.004, -0.002)])
    parts.append(bead)
    ridge = Part(name + "_ridge", vcls, sub=2)
    zr = [lerp(-0.21, -0.11 if not eye_grilles else -0.02, k / 9) for k in range(10)]
    sweep(ridge, frames_on_surface(VP, [(0.0, z) for z in zr]), lambda k: [(-0.006, -0.003), (0.0, 0.0045), (0.006, -0.003)])
    parts.append(ridge)
    if eye_grilles:
        for s in (-1, 1):
            r = Part(f"{name}_eyering{s}", visor_cls or cls, sub=2)
            cu = (D(5.5) + D(28)) / 2 * s
            cv = (-0.0785 - 0.028) / 2
            ru, rv = D(12.6), 0.027
            path = [(cu + ru * math.cos(2 * math.pi * k / 16), cv + rv * math.sin(2 * math.pi * k / 16)) for k in range(16)]
            sweep(r, frames_on_surface(VP, path), lambda k: [(-0.004, -0.003), (-0.003, 0.004), (0.003, 0.004), (0.005, -0.003)], closed=True)
            parts.append(r)
    # cheek/ear hinge plates where the visor meets the bowl (high-only rivets)
    rv_ = Part(name + "_rivets", visor_cls or "bronze_bright", sub=0, high_only=True)
    pn = []
    for k in range(28):
        th = 2 * math.pi * k / 28 - math.pi
        p = BP(th, 0.06)
        pn.append((p, snormal(BP, th, 0.06)))
    for z in (-0.04, -0.12, -0.19):
        for s in (-1, 1):
            th = D(96 * s)
            pn.append((VP(th, z), snormal(VP, th, z)))
    rivets(rv_, pn, r=0.0045)
    parts.append(rv_)
    if crest:
        parts += crest(BP, H)
    if plume:
        parts += plume(BP, H)
    if side_feathers:
        parts += side_feathers(BP, H)
    return parts


def griffin_crest(cls):
    def build(BP, H):
        parts = []
        # crest blade: lower edge on / just under the bowl midline, upper edge sweeping up and forward
        L = [Vector(p) for p in [(0, 0.140, 0.005), (0, 0.128, 0.06), (0, 0.090, 0.103), (0, 0.030, 0.121), (0, -0.035, 0.118),
                                 (0, -0.090, 0.098), (0, -0.122, 0.080), (0, -0.150, 0.105), (0, -0.168, 0.150)]]
        U = [Vector(p) for p in [(0, 0.150, 0.010), (0, 0.165, 0.090), (0, 0.130, 0.165), (0, 0.065, 0.205), (0, -0.005, 0.222),
                                 (0, -0.070, 0.224), (0, -0.118, 0.215), (0, -0.150, 0.200), (0, -0.172, 0.180)]]
        n = 30
        Ls, Us = catmull(L, n), catmull(U, n)
        crest = Part("thraex_crest", cls, sub=2)
        rings = []
        for k in range(n):
            s = k / (n - 1)
            t = lerp(0.0075, 0.0105, smooth01(s * 1.5))
            l, u = Ls[k], Us[k]
            d = (u - l)
            hgt = d.length
            dn = d.normalized() if hgt > 1e-6 else Vector((0, 0, 1))
            sec = [(-t, 0.0), (-t, 0.5), (-t * 0.75, 0.86), (0.0, 1.0), (t * 0.75, 0.86), (t, 0.5), (t, 0.0)]
            ring = []
            for q, (sx, sy) in enumerate(sec):
                p = l + d * sy + Vector((sx, 0, 0))
                if sy == 1.0:
                    p = u + dn * 0.003
                ring.append(crest.add_v(p, (s, q / 6)))
            rings.append(ring)
        for k in range(n - 1):
            for q in range(6):
                crest.f.append((rings[k][q], rings[k][q + 1], rings[k + 1][q + 1], rings[k + 1][q]))
        crest.f.append(tuple(rings[0][::-1]))
        parts.append(crest)
        # raised ribs along both faces of the blade (embossed feather/scale lines read up close)
        # griffin head at the front end: skull, hooked beak, brow, swept-back crest feathers
        head = Part("thraex_griffin", "bronze_bright", sub=2)
        hc = Vector((0, -0.188, 0.183))
        rot = Matrix.Rotation(D(-18), 3, "X")
        ellipsoid(head, hc, (0.020, 0.030, 0.022), nu=10, nv=7, rot=rot)
        parts.append(head)
        beak = Part("thraex_beak", "bronze_bright", sub=2)
        bp = catmull([Vector(p) for p in [(0, -0.205, 0.183), (0, -0.226, 0.181), (0, -0.243, 0.172), (0, -0.250, 0.158), (0, -0.246, 0.146)]], 9)
        fr = frames_on_curve(bp, Vector((1, 0, 0)))

        def bsec(k):
            r = lerp(0.014, 0.0015, (k / 8) ** 0.9)
            return [(r * math.cos(a), r * math.sin(a) * 1.2) for a in [D(x) for x in (0, 60, 120, 180, 240, 300, 360)]]
        rings = sweep(beak, [(o, Vector((1, 0, 0)), n) for (o, b, n) in fr], bsec)
        parts.append(beak)
        # the curling neck feathers / ear tufts: two swept blades on top of the head
        for s in (-1, 1):
            tuft = Part(f"thraex_tuft{s}", "bronze_bright", sub=2)
            tp = catmull([Vector(p) for p in [(0.008 * s, -0.192, 0.196), (0.013 * s, -0.176, 0.214), (0.016 * s, -0.152, 0.226), (0.017 * s, -0.130, 0.228)]], 7)
            fr = frames_on_curve(tp, Vector((0, 0, 1)))
            sweep(tuft, fr, lambda k: [(-lerp(0.006, 0.001, k / 6), 0.0), (0.0, 0.0025), (lerp(0.006, 0.001, k / 6), 0.0), (0.0, -0.0025)], closed=False, cap0=True)
            parts.append(tuft)
        # eyes (high only): domed balls on each side of the head
        eyes = Part("thraex_eyes", "bronze_bright", sub=0, high_only=True)
        for s in (-1, 1):
            ellipsoid(eyes, hc + rot @ Vector((0.0165 * s, -0.012, 0.006)), (0.0045, 0.0055, 0.0045), nu=8, nv=5)
        parts.append(eyes)
        return parts
    return build


def feather(part, base, direction, length, width, curl, side=Vector((1, 0, 0)), n=9, fold=0.004):
    """One feather: rachis from base along direction curling by `curl` (radians), vane width profile."""
    pts = []
    d = direction.normalized()
    axis = d.cross(side).normalized()
    for k in range(n):
        s = k / (n - 1)
        ang = curl * s * s
        dd = Matrix.Rotation(ang, 3, axis) @ d
        pts.append(base + dd * length * s if k == 0 else pts[-1] + dd * (length / (n - 1)))
    fr = frames_on_curve(pts, lambda k: axis)
    sec_w = lambda s: width * (math.sin(math.pi * min(1.0, 0.12 + s * 0.95)) ** 0.6) * (0.45 if s < 0.15 else 1.0)
    rings = []
    for k, (o, b, nn) in enumerate(fr):
        s = k / (n - 1)
        w = sec_w(s)
        ring = [part.add_v(o + b * w * (1 - 0.15 * s) - nn * fold * 0.5, (s, 0.0)),
                part.add_v(o + nn * fold, (s, 0.5)),
                part.add_v(o - b * w - nn * fold * 0.5, (s, 1.0))]
        rings.append(ring)
    for k in range(n - 1):
        for q in range(2):
            part.f.append((rings[k][q], rings[k][q + 1], rings[k + 1][q + 1], rings[k + 1][q]))


def tall_plume(cls):
    def build(BP, H):
        parts = []
        # crest holder: a short bronze box-tube on top of the bowl
        hold = Part("hoplo_holder", "bronze_bright", sub=2)
        pts = []
        for y in [0.10, 0.06, 0.02, -0.02, -0.06, -0.095]:
            # height of the bowl top along the midline at this y
            z = top_z_at(BP, y)
            pts.append(Vector((0, y, z - 0.004)))
        fr = [(p, Vector((1, 0, 0)), Vector((0, 0, 1))) for p in pts]
        sweep(hold, fr, lambda k: [(-0.010, 0.0), (-0.010, 0.028), (-0.006, 0.034), (0.006, 0.034), (0.010, 0.028), (0.010, 0.0)], cap0=True, cap1=True)
        parts.append(hold)
        fe = Part("hoplo_plume", cls, sub=1)
        nfe = 11
        for i in range(nfe):
            s = i / (nfe - 1)
            y = lerp(0.085, -0.080, s)
            z = top_z_at(BP, y) + 0.026
            lean = lerp(D(-28), D(14), s)                 # rear ones lean back, front ones up/slightly forward
            d = Vector((0, -math.sin(lean), math.cos(lean)))
            L = 0.20 + 0.06 * math.sin(math.pi * s)
            feather(fe, Vector((0.0015 * (1 if i % 2 else -1), y, z)), d, L, 0.024, D(-22), side=Vector((1, 0, 0)), n=8, fold=0.004)
        parts.append(fe)
        return parts
    return build


def top_z_at(BP, y):
    """z of the bowl surface on the midline at fore/aft position y (bisection over t)."""
    th = 0.0 if y < 0 else math.pi
    lo, hi = 0.0, 0.999
    for _ in range(40):
        m = (lo + hi) / 2
        p = BP(th, m)
        if abs(p.y) > abs(y):
            lo = m
        else:
            hi = m
    return BP(th, (lo + hi) / 2).z


def two_side_feathers(cls):
    def build(BP, H):
        parts = []
        fe = Part("eques_feathers", cls, sub=1)
        for s in (-1, 1):
            th = D(86 * s)
            base = BP(th, 0.38)
            nrm = snormal(BP, th, 0.38)
            tube = Part(f"eques_tube{s}", "bronze_bright", sub=2)
            p0 = base - nrm * 0.004
            pts = [p0 + Vector((0.006 * s, 0, 0.0)) + Vector((0.012 * s, 0, 1)).normalized() * 0.055 * (k / 4) for k in range(5)]
            fr = frames_on_curve(pts, Vector((0, 1, 0)))
            sweep(tube, fr, lambda k: [(0.0065 * math.cos(a), 0.0065 * math.sin(a)) for a in [D(x) for x in range(0, 361, 60)]], cap1=True)
            parts.append(tube)
            d = Vector((0.20 * s, 0.10, 1.0))
            feather(fe, pts[-1] - Vector((0, 0, 0.012)), d, 0.25, 0.030, D(-30), side=Vector((0, 1, 0)), n=9, fold=0.005)
        parts.append(fe)
        return parts
    return build


# ---------------------------------------------------------------------------------------- provocator
def provocator():
    parts = []
    H = 0.120
    hem = lambda th: -0.012 - 0.105 * ((1 - math.cos(th)) / 2) ** 2.2
    bowlS = shell_fn(0.126, 0.150, 0.150, H, p=2.0, z_start=-0.03, sq=2.0)

    def BP(th, t):
        return bowlS(th, lerp(hem(th), H, t))
    cols = theta_cols((), 36)
    bowl = Part("provocator_bowl", "iron", thick=0.004)
    surf(bowl, BP, cols, [0.0, 0.1, 0.22, 0.36, 0.5, 0.62, 0.73, 0.82, 0.9, 0.96, 0.995], closed_u=True, pole_top=1.0)
    parts.append(bowl)
    # brow guard: a raised bronze bar across the forehead, ends curling back over the temples
    brow = Part("provocator_brow", "bronze", sub=2)
    path = [(D(a), 0.10) for a in range(-96, 97, 8)]
    sweep(brow, frames_on_surface(BP, path), lambda k: [(-0.010, -0.002), (-0.009, 0.006), (0.0, 0.009), (0.009, 0.006), (0.010, -0.002)], cap0=True, cap1=True)
    parts.append(brow)
    # crest knob (no crest): a small turned knob on the apex
    knob = Part("provocator_knob", "bronze", sub=2)
    ellipsoid(knob, BP(0.0, 1.0) + Vector((0, 0, 0.004)), (0.011, 0.011, 0.009), nu=10, nv=5)
    parts.append(knob)
    # wide flaring neck guard: from the back hem outward and down, with two raised ribs
    def NG(th, t):
        base = BP(th, 0.0)
        out = Vector((base.x, base.y, 0)).normalized()
        w = 0.075 * math.cos((th - math.pi) * 0.9) ** 0.6 if abs(th - math.pi) < D(98) else 0.0
        return base + out * (w * t + 0.0) + Vector((0, 0, -0.030 * t - 0.008 * t * t))
    ncols = [D(a) for a in range(100, 261, 10)]
    ng = Part("provocator_neckguard", "iron", thick=0.005, sharp=70)
    surf(ng, NG, ncols, [0.0, 0.33, 0.66, 1.0])
    parts.append(ng)
    for tt in (0.35, 0.7):
        rib = Part(f"provocator_rib{tt}", "iron", sub=2)
        sweep(rib, frames_on_surface(NG, [(c, tt) for c in ncols[1:-1]]), lambda k: [(-0.003, -0.002), (0.0, 0.003), (0.003, -0.002)])
        parts.append(rib)
    nb = Part("provocator_ngbead", "bronze", sub=2)
    sweep(nb, frames_on_surface(NG, [(c, 1.0) for c in ncols]), lambda k: [(0.0, -0.004), (0.004, 0.0), (0.0, 0.005), (-0.004, 0.0), (0.0, -0.004)])
    parts.append(nb)
    # visor (face guard) with two round perforated eye grilles
    VA = lambda z: interp(z, [(-0.212, 0.10), (-0.15, 0.118), (-0.06, 0.126), (0.0, 0.127)])
    VB = lambda z: interp(z, [(-0.212, 0.176), (-0.14, 0.196), (-0.08, 0.203), (-0.03, 0.188), (0.0, 0.172)])
    VP = shell_fn(VA, VB, VB, 1.0, sq=2.0)
    vcols = [D(x) for x in (-62, -48, -34.75, -26.25, -17.75, -9.25, 0, 9.25, 17.75, 26.25, 34.75, 48, 62)]
    vrows = [-0.212, -0.185, -0.155, -0.125, -0.0985, -0.0715, -0.0445, -0.0175, 0.0]
    holes = {}
    for i0 in (vcols.index(D(-34.75)), vcols.index(D(9.25))):
        for di in range(3):
            for dj in range(3):
                if (di, dj) in ((0, 0), (2, 0), (0, 2), (2, 2)):
                    holes[(i0 + di, 4 + dj)] = (0.42, 0.42)
                else:
                    holes[(i0 + di, 4 + dj)] = (0.62, 0.6)
    visor = Part("provocator_visor", "iron", thick=0.004)
    surf(visor, VP, vcols, vrows, holes=holes)
    parts.append(visor)
    for s in (-1, 1):
        r = Part(f"provocator_eyering{s}", "bronze", sub=2)
        cu = s * D(22.0)
        cv = (-0.0985 - 0.0175) / 2
        ru, rv = D(14.0), 0.0445
        path = [(cu + ru * math.cos(2 * math.pi * k / 18), cv + rv * math.sin(2 * math.pi * k / 18)) for k in range(18)]
        sweep(r, frames_on_surface(VP, path), lambda k: [(-0.004, -0.003), (-0.004, 0.004), (0.004, 0.005), (0.006, -0.003)], closed=True)
        parts.append(r)
    ridge = Part("provocator_vridge", "iron", sub=2)
    sweep(ridge, frames_on_surface(VP, [(0.0, lerp(-0.21, -0.005, k / 9)) for k in range(10)]), lambda k: [(-0.006, -0.003), (0.0, 0.005), (0.006, -0.003)])
    parts.append(ridge)
    bead = Part("provocator_visorbead", "bronze", sub=2)
    edge = [(vcols[0], z) for z in reversed(vrows)] + [(th, vrows[0]) for th in vcols[1:-1]] + [(vcols[-1], z) for z in vrows]
    sweep(bead, frames_on_surface(VP, edge), lambda k: [(-0.004, -0.002), (0.0, 0.004), (0.004, -0.002)])
    parts.append(bead)
    # hinged cheek plates over the sides of the visor
    for s in (-1, 1):
        def CP(u, z, s=s):
            tf = lerp(D(50), D(64), smooth01((z + 0.2) / 0.2))      # front edge swings forward toward the chin
            tb = D(112) if z > -0.08 else lerp(D(112), D(96), smooth01((-0.08 - z) / 0.12))
            th = s * lerp(tf, tb, u)
            a = interp(z, [(-0.2, 0.118), (-0.12, 0.136), (-0.03, 0.137), (0.0, 0.136)]) + 0.002
            b = interp(z, [(-0.2, 0.18), (-0.12, 0.20), (-0.03, 0.19), (0.0, 0.176)]) + 0.004
            return Vector((a * math.sin(th), -(b if math.cos(th) > 0 else 0.152) * math.cos(th), z))
        cp = Part(f"provocator_cheek{s}", "iron", thick=0.004)
        us = [0.0, 0.25, 0.5, 0.75, 1.0] if s > 0 else [1.0, 0.75, 0.5, 0.25, 0.0]
        surf(cp, CP, us, [-0.195, -0.165, -0.135, -0.105, -0.075, -0.045, -0.02, 0.0])
        parts.append(cp)
        cb = Part(f"provocator_cheekbead{s}", "bronze", sub=2)
        edge = [(0.0, z) for z in (-0.0, -0.02, -0.045, -0.075, -0.105, -0.135, -0.165, -0.195)] + [(0.5, -0.195), (1.0, -0.195)] + \
               [(1.0, z) for z in (-0.165, -0.135, -0.105, -0.075, -0.045)]
        fr = frames_on_surface(CP, edge)
        if s < 0:
            fr = [(o, -b, n) for (o, b, n) in fr]
        sweep(cb, fr, lambda k: [(-0.0035, -0.002), (0.0, 0.0035), (0.0035, -0.002)])
        parts.append(cb)
    rv_ = Part("provocator_rivets", "bronze_bright", sub=0, high_only=True)
    pn = []
    for a in range(-88, 89, 16):
        pn.append((BP(D(a), 0.10), snormal(BP, D(a), 0.10)))
    for c in ncols[1:-1:2]:
        pn.append((NG(c, 0.85), snormal(NG, c, 0.85)))
    for s in (-1, 1):
        for z in (-0.03, -0.1, -0.17):
            th = s * D(103)
            pn.append((Vector((0.139 * math.sin(th), -0.152 * math.cos(th) * (1 if math.cos(th) < 0 else 1), z)), Vector((math.sin(th), -math.cos(th), 0))))
    rivets(rv_, pn, r=0.005)
    parts.append(rv_)
    return parts


# ---------------------------------------------------------------------------------------- crupellarius
def crupellarius():
    parts = []
    H = 0.124
    A = lambda z: interp(z, [(-0.305, 0.150), (-0.27, 0.138), (-0.225, 0.128), (-0.16, 0.130), (-0.05, 0.133), (0.04, 0.132)])
    Bf = lambda z: interp(z, [(-0.305, 0.222), (-0.27, 0.210), (-0.2, 0.205), (-0.1, 0.206), (-0.02, 0.192), (0.04, 0.175)])
    Bb = lambda z: interp(z, [(-0.30, 0.205), (-0.265, 0.172), (-0.2, 0.160), (-0.1, 0.162), (0.04, 0.160)])
    S = shell_fn(A, Bf, Bb, H, p=2.6, z_start=0.035, sq=2.35)

    def P(th, z):
        if z < -0.27:          # the hem dips lower at the front over the beard
            fr = max(0.0, math.cos(th))
            z = z - 0.02 * fr * (-0.27 - z) / 0.035
        return S(th, z)
    front = [-60, -46, -33, -20, -7, 7, 20, 33, 46, 60]
    cols = sorted([D(x) for x in front] + [D(x) for x in range(-170, 181, 10) if abs(x) > 60])
    cols = [c for c in cols if c < math.pi - 1e-6] + [D(180)] if False else sorted(set(round(c, 6) for c in cols if c > -math.pi + 1e-6))
    zrows = [-0.305, -0.287, -0.27, -0.25, -0.225, -0.2, -0.178, -0.156, -0.134, -0.112, -0.09, -0.07, -0.045, -0.02, 0.005, 0.035, 0.064, 0.088, 0.105, 0.116, 0.1225]
    shell = Part("crup_shell", "iron_rusty", thick=0.005)
    ci = {round(math.degrees(c)): k for k, c in enumerate(cols)}
    zj = {round(z, 3): j for j, z in enumerate(zrows)}
    holes = {}
    # breathing holes: three rows of small round holes on the lower face plate (not under the nasal bar)
    for a in (-46, -33, -20, 7, 20, 33):
        for z in (-0.2, -0.178, -0.156):
            holes[(ci[a], zj[z])] = (0.42, 0.45)
    # eye slits: two open cells per eye, one row high (a long narrow slot each side of the nasal bar)
    opens = {(ci[a], zj[-0.07]) for a in (-33, -20, 7, 20)}
    surf(shell, P, cols, zrows, closed_u=True, holes=holes, open_cells=opens, pole_top=H)
    parts.append(shell)
    # bands: brow band, lower band, hem bead; cross bands over the dome (front-back, side-side)
    def band(name, path_uv, w=0.013, h=0.0035, closed=True, cls="iron_dark"):
        b = Part(name, cls, sub=2)
        sweep(b, frames_on_surface(P, path_uv), lambda k: [(-w, -0.002), (-w, h * 0.7), (-w * 0.6, h), (w * 0.6, h), (w, h * 0.7), (w, -0.002)], closed=closed)
        parts.append(b)
        return b
    n = 48
    ring = lambda z: [(2 * math.pi * k / n - math.pi, z) for k in range(n)]
    band("crup_band_brow", ring(0.02))
    band("crup_band_low", ring(-0.24))
    band("crup_hem", ring(-0.298), w=0.008, h=0.005)
    # cross bands: walk over the dome from the brow band up to the top and down the other side
    for a in (0.0, math.pi / 2):
        pts = []
        for k in range(17):
            t = k / 16
            th = a if t < 0.5 else a + math.pi
            z = lerp(0.02, H - 0.0008, (t / 0.5) ** 0.75) if t < 0.5 else lerp(H - 0.0008, 0.02, ((t - 0.5) / 0.5) ** 1.33)
            pts.append(P(th, z))
        fr = path_frames(pts) if a == 0.0 else [(p, Vector((0, 1, 0)), (p - Vector((0, 0, -0.05))).normalized()) for p in pts]
        if a != 0.0:
            fr = []
            for k, p in enumerate(pts):
                t = (pts[min(k + 1, 16)] - pts[max(k - 1, 0)]).normalized()
                b = Vector((0, 1, 0))
                nn = t.cross(b).normalized()
                if nn.dot(p) < 0:
                    nn = -nn
                fr.append((p, b, nn))
        b = Part(f"crup_cross{a:.1f}", "iron_dark", sub=2)
        sweep(b, fr, lambda k: [(-0.011, -0.002), (-0.011, 0.0025), (-0.007, 0.0035), (0.007, 0.0035), (0.011, 0.0025), (0.011, -0.002)])
        parts.append(b)
    # face: nasal bar down the middle and a brow ridge over the slits
    band("crup_nasal", [(0.0, lerp(0.02, -0.2, k / 10)) for k in range(11)], w=0.009, h=0.005, closed=False)
    band("crup_browridge", [(D(a), -0.036) for a in range(-40, 41, 8)], w=0.006, h=0.006, closed=False)
    # top knob where the cross bands meet
    knob = Part("crup_knob", "iron_dark", sub=2)
    ellipsoid(knob, P(0.0, H) + Vector((0, 0, 0.004)), (0.014, 0.014, 0.008), nu=10, nv=5)
    parts.append(knob)
    rv_ = Part("crup_rivets", "iron_dark", sub=0, high_only=True)
    pn = []
    for z in (0.02, -0.24):
        for k in range(24):
            th = 2 * math.pi * k / 24 - math.pi
            pn.append((P(th, z), snormal(P, th, z)))
    for k in range(1, 8):
        for a in (0.0, math.pi / 2, math.pi, -math.pi / 2):
            z = lerp(0.02, H * 0.97, k / 8)
            pn.append((P(a, z), snormal(P, a, z)))
    rivets(rv_, pn, r=0.0055, h=0.7)
    parts.append(rv_)
    return parts


# ---------------------------------------------------------------------------------------- registry
def build_thraex():
    bw = lambda th: 0.040 + 0.030 * ((1 - math.cos(th)) / 2) ** 1.5
    return brimmed("thraex", "bronze", bw, 0.062, grille_rows=[5, 6, 7], crest=griffin_crest("bronze"), brim_turn=0.004)


def build_hoplomachus():
    bw = lambda th: 0.036 + 0.014 * ((1 - math.cos(th)) / 2)
    return brimmed("hoplomachus", "bronze", bw, 0.035, grille_rows=[4, 5, 6, 7], plume=tall_plume("feather_white"))


def build_eques():
    bw = lambda th: 0.020
    return brimmed("eques", "bronze", bw, 0.02, grille_rows=[], eye_grilles=True, side_feathers=two_side_feathers("feather_red"))


MODELS = {
    "secutor": {"build": lambda: secutor()[0], "metal": "iron", "seed": 1.0},
    "thraex": {"build": build_thraex, "metal": "bronze", "seed": 2.0},
    "hoplomachus": {"build": build_hoplomachus, "metal": "bronze", "seed": 3.0},
    "provocator": {"build": provocator, "metal": "iron", "seed": 4.0},
    "eques": {"build": build_eques, "metal": "bronze", "seed": 5.0},
    "crupellarius": {"build": crupellarius, "metal": "iron", "seed": 6.0},
}


# ================================================================================================
# pipeline
# ================================================================================================
def make_low_high(name):
    _MATS.clear()
    parts = MODELS[name]["build"]()
    lows = [mk_object(p, False) for p in parts if not p.high_only]
    log(name, "part tris:", ", ".join(f"{o.name}={tris(o)}" for o in lows))
    low = join(lows, name)
    bm = bmesh.new()
    bm.from_mesh(low.data)
    bmesh.ops.triangulate(bm, faces=bm.faces, quad_method="BEAUTY", ngon_method="BEAUTY")
    bm.to_mesh(low.data)
    bm.free()
    highs = [mk_object(p, True) for p in parts]
    high = join(highs, name + "_high")
    return low, high, parts


def tris(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def cmd_low(args):
    name, out = args[0], args[1]
    BH.reset()
    low, high, parts = make_low_high(name)
    bpy.data.objects.remove(high)
    log(name, "low tris", tris(low))
    BH.render_views([low], out, [(0, 8, 0.8), (35, 12, 0.8), (90, 5, 0.8), (150, 25, 0.8)])


def bake_one(name):
    BH.reset()
    sc = bpy.context.scene
    low, high, parts = make_low_high(name)
    t = tris(low)
    log(f"{name}: low {t} tris, high {tris(high)} tris")
    if t > TRI_BUDGET:
        raise SystemExit(f"{name}: {t} triangles > budget {TRI_BUDGET}")
    build_class_shaders(MODELS[name]["seed"])
    # UVs for the low
    while low.data.uv_layers:
        low.data.uv_layers.remove(low.data.uv_layers[0])
    low.data.uv_layers.new(name="UVMap")
    low.data.materials.clear()
    bpy.ops.object.select_all(action="DESELECT")
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(55), island_margin=0.004, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(margin=0.004, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")
    BH.bake_setup(sc)
    sc.cycles.samples = 24
    imgs = {
        "basecolor": bpy.data.images.new(name + "_basecolor", BAKE, BAKE, alpha=False),
        "normal": bpy.data.images.new(name + "_normal", BAKE, BAKE, alpha=False),
        "mr": bpy.data.images.new(name + "_mr", BAKE, BAKE, alpha=False),
    }
    imgs["normal"].colorspace_settings.name = "Non-Color"
    imgs["mr"].colorspace_settings.name = "Non-Color"
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    tn = nt.nodes.new("ShaderNodeTexImage")
    low.data.materials.append(mat)
    bpy.ops.object.select_all(action="DESELECT")
    high.select_set(True)
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    ext = 0.006
    for key, typ, route in (("normal", "NORMAL", "ALB"), ("basecolor", "EMIT", "ALB"), ("mr", "EMIT", "MR")):
        route_emission(route)
        tn.image = imgs[key]
        nt.nodes.active = tn
        kw = dict(type=typ, use_selected_to_active=True, cage_extrusion=ext, max_ray_distance=ext * 2.2, margin=8)
        if typ == "NORMAL":
            kw.update(normal_space="TANGENT")
        bpy.ops.object.bake(**kw)
        imgs[key].scale(TEX, TEX)
        log(f"{name}: baked {key}")
    BH.WORK.mkdir(parents=True, exist_ok=True)
    for img in imgs.values():
        img.filepath_raw = str((BH.WORK / f"{img.name}.png").resolve())
        img.file_format = "PNG"
        img.save()
    # final material: base colour + normal + metallicRoughness (G rough, B metal), no emission
    nt.nodes.remove(tn)
    bs = BH.find_bsdf(mat)
    tc = nt.nodes.new("ShaderNodeTexImage")
    tc.image = imgs["basecolor"]
    nt.links.new(tc.outputs["Color"], bs.inputs["Base Color"])
    tnn = nt.nodes.new("ShaderNodeTexImage")
    tnn.image = imgs["normal"]
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(tnn.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], bs.inputs["Normal"])
    tm = nt.nodes.new("ShaderNodeTexImage")
    tm.image = imgs["mr"]
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(tm.outputs["Color"], sep.inputs[0])
    nt.links.new(sep.outputs["Green"], bs.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], bs.inputs["Metallic"])
    bs.inputs["Emission Strength"].default_value = 0.0
    mat.use_backface_culling = False
    bpy.data.objects.remove(high)
    for o in list(bpy.data.objects):
        if o != low:
            bpy.data.objects.remove(o)
    # export
    bpy.ops.object.select_all(action="DESELECT")
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    dst = BH.OUT / f"{name}.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(dst), export_format="GLB", use_selection=True, export_yup=True, export_apply=True,
        export_texcoords=True, export_normals=True, export_tangents=False,
        export_materials="EXPORT", export_image_format="WEBP", export_image_quality=82,
        export_vertex_color="NONE", export_attributes=False, export_skins=False, export_animations=False,
        export_morph=False, export_cameras=False, export_lights=False, export_extras=False,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
        export_draco_position_quantization=14, export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12, export_draco_generic_quantization=12)
    mn, mx = BH.bbox(low)
    cav = BH.cavity_in_file(dst)
    lo, hi = BH.b2g(mn), BH.b2g(mx)
    rec = {"file": f"assets/props/helmets/{name}.glb", "triangles": t, "kb": round(dst.stat().st_size / 1024, 1),
           "made_with": "blender-procedural", "generator": "tools/cast/model_helmets.py", "regenerate_with_meshy": True,
           "source": "procedural (tools/cast/model_helmets.py)", "metal": MODELS[name]["metal"],
           "metallic": 1.0, "roughness": 1.0, "metal_rough_map": "metallicRoughnessTexture 512 (G roughness, B metal)",
           "textures": {"baseColor": TEX, "normal": TEX, "metallicRoughness": TEX},
           "bbox_m": {"min": [round(min(lo[i], hi[i]), 4) for i in range(3)], "max": [round(max(lo[i], hi[i]), 4) for i in range(3)]},
           "cavity": cav}
    BH.merge_manifest({"helmets": {name: rec}})
    log(f"{name}: wrote {dst.name} {rec['kb']} KB {t} tris cavity {cav}")
    return rec


def main(argv):
    args = argv[argv.index("--") + 1:] if "--" in argv else []
    if not args:
        print(__doc__)
        return 1
    if args[0] == "low":
        cmd_low(args[1:])
    elif args[0] == "build":
        for n in args[1:] or list(MODELS):
            bake_one(n)
            BH.look_shipped(n)
    else:
        print(__doc__)
        return 1
    return 0


if __name__ == "__main__":
    rc = main(sys.argv)
    sys.stdout.flush()
    os._exit(rc or 0)
