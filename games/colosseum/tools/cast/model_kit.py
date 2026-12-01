"""The gladiators' kit -- weapons, shields and the net -- modelled and baked in Blender (lane "kit", 2026-11-30).

Same method as model_helmets.py (whose helpers this imports): every piece is a list of shaped parts
(swept blades with real cross-sections, lathed grips and shafts, curved boards, bindings, bosses,
straps, rivets); a high copy (subdivided with creased edges, high-only fullers / rivets / wraps, and a
procedural shader with grind lines, wood grain, paint chips, grime) is baked onto the game mesh:
base colour (local AO in the recesses, worn edges, grime), tangent normal and a glTF
metallic-roughness map (G roughness, B metal), 1024 baked then halved to 512. The gladius and the
spatha are rebuilt from the existing Meshy props (assets/props/gladius_ornate.glb, spatha_ornate.glb):
hilt proportions corrected, decimated, re-baked from the source textures, emissive dropped.

    blender -b --python tools/cast/model_kit.py -- build [name ...]      # model + bake + export + turntable sheet
    blender -b --python tools/cast/model_kit.py -- low <name> <out.png>  # quick look at the game mesh only
    blender -b --python tools/cast/model_kit.py -- measure               # grip / shield / arm-blade / belt frames on all 11 bodies
    blender -b --python tools/cast/model_kit.py -- sheet <name>          # turntable sheet of the shipped file only

Outputs: assets/props/kit/<name>.glb (+ <name>__<variant>_basecolor.webp / _mr.webp texture variants),
assets/props/kit/kit.json, tools/cast/qc/kit_<name>.jpg; scratch in tools/cast/_work/kit/.

FILE CONVENTION (glTF, metres, one primitive, one material):
  weapons   origin = the centre of the fist's grip, +Y along the blade / shaft toward the point,
            +X toward the fingertips = the cutting edge, +Z = X x Y (the flat of the blade).
            Drop the file into the bench's grip frame (README "Prove": RightHand + 0.075 m toward the
            fingers + 0.028 m palm-side; +Y = knuckle line Pinky1 -> Index1) with NO offset.
            Child empties `tip` and `base` (also in kit.json).
  shields   origin = the centre of the forearm contact (the bench's shield frame: 55 % along
            LeftForeArm -> LeftHand, 0.075 m out of the back of the forearm), +Z out of the face,
            +Y up the long axis (= the thumb side), +X toward the elbow.
  arm blade origin = the LeftHand joint, +Y = elbow -> wrist, +Z = the back of the forearm, +X = Y x Z.
  net       bundle: the left-hand grip frame (as a weapon); disc: centre, flat in XZ, +Y up;
            drape: origin = the crown of the victim's head, +Y up, +Z his front.
Modelled in Blender coordinates: Z up (= glTF +Y), glTF +X = Blender +X, glTF +Z = Blender -Y.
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
import model_helmets as MH          # noqa: E402  (Part, sweep, surf, catmull, frames, ellipsoid, rivets, shader nodes)
BH = MH.BH                          # build_helmets: reset, import_glb, join_meshes, bake_setup, bind_worlds, CDP ...

GAME = HERE.parent.parent
OUT = GAME / "assets" / "props" / "kit"
MANIFEST = OUT / "kit.json"
WORK = HERE / "_work" / "kit"
QC = HERE / "qc"
TEX = 512
BAKE = 1024
D = math.radians
V = Vector
Part = MH.Part
lin = MH.lin
N, mixc, math_n, maprange, mixf = MH.N, MH.mixc, MH.math_n, MH.maprange, MH.mixf


def log(*a):
    print("[kit]", *a, flush=True)


def g2b(v):
    return V((v[0], -v[2], v[1]))


def b2g(v):
    return (v[0], v[2], -v[1])


# ================================================================================================
# material classes (merged into model_helmets.CLASSES so its material pool / metal shader are reused)
# ================================================================================================
KC = {
    # MH metal kinds (hammered, worn edges, patina / rust) -- fittings, bosses, bindings
    "k_bronze": {"kind": "metal", "base": 0xb08a4e, "dark": 0x3a2412, "edge": 0xe8c47e, "rough": 0.36, "patina": 0x4f6b4a},
    "k_bronze_gilt": {"kind": "metal", "base": 0xc9a063, "dark": 0x4a2e14, "edge": 0xf2d48e, "rough": 0.30, "patina": 0x55704e},
    "k_iron": {"kind": "metal", "base": 0x7e8186, "dark": 0x26272a, "edge": 0xbcc0c6, "rough": 0.44, "rust": 0x5a2a12},
    "k_iron_dark": {"kind": "metal", "base": 0x5c5f64, "dark": 0x1b1b1d, "edge": 0xa2a6ac, "rough": 0.42, "rust": 0x4e2410},
    # blades: polished steel, grind lines along the blade, darker fuller (PRESENTATION 4.1: 0xc8ccd2, 0.22-0.28)
    # (fix-3, 2026-11-30: at rough 0.25 the polished blade mirrored the baked sky; held upright it showed
    # saturated royal blue in sun and shade alike -- "a painted blue toy", critic -- and a pair of gladii
    # read one blue, one bronze (sky vs sand). 0.40 is a honed, satin blade: the reflection blurs to the
    # steel's own grey under any sky. Outside PRESENTATION 4.1's 0.22-0.28 on purpose; named in the report.)
    # The base is neutral too: a metal's base colour multiplies what it reflects, and 0xc8ccd2 (cool) on top of
    # the blue sky and the blue-grey shade grade pushed it further to blue; real steel's F0 is near grey.
    "k_steel": {"kind": "blade", "base": 0xc4c2bd, "dark": 0x55534f, "edge": 0xeeedea, "rough": 0.40},
    "k_steel_dark": {"kind": "blade", "base": 0x9da2a9, "dark": 0x3a3d42, "edge": 0xd8dbe0, "rough": 0.30},
    "k_bronze_blade": {"kind": "blade", "base": 0xc49a5a, "dark": 0x4a2e14, "edge": 0xf0d090, "rough": 0.30},
    # wood: ash shafts / oak practice gear / shield backs (0x7a5a36, rough 0.75)
    "k_ash": {"kind": "wood", "base": 0x8a6a44, "dark": 0x3c2a18, "rough": 0.72, "grain": "z"},
    "k_oak": {"kind": "wood", "base": 0x7a5a36, "dark": 0x33230f, "rough": 0.75, "grain": "z"},
    "k_wood_back": {"kind": "wood", "base": 0x6e5233, "dark": 0x2e2010, "rough": 0.80, "grain": "z"},
    "k_planks": {"kind": "wood", "base": 0x8a6a44, "dark": 0x33230f, "rough": 0.78, "grain": "z", "planks": 3},
    # leather (0x4a3221 - 0x6b4a30, 0.62-0.72)
    "k_leather": {"kind": "leather", "base": 0x5a3d26, "rough": 0.66},
    "k_leather_dark": {"kind": "leather", "base": 0x3e2a1a, "rough": 0.64},
    "k_leather_red": {"kind": "leather", "base": 0x7a1f16, "rough": 0.62},
    # painted shield faces (image in pUV space) and the white hide face
    "k_paint": {"kind": "paint", "base": 0x8e2f22, "rough": 0.62},
    "k_hide": {"kind": "hide", "base": 0xd8d2c4, "rough": 0.82},
    "k_cloth_red": {"kind": "cloth", "base": 0x8e1f18, "rough": 0.92},
    "k_bone": {"kind": "leather", "base": 0xcbbfa3, "rough": 0.55},
}
MH.CLASSES.update(KC)


# ================================================================================================
# geometry helpers (Blender coordinates)
# ================================================================================================
def lathe(part, prof, n=8, c=V((0, 0, 0)), R=None, ex=1.0, ey=1.0, cap0=True, cap1=True, phase=0.0, twist=0.0):
    """Surface of revolution about local Z: prof = [(z, r)] (r > 0). Ring k: radius r scaled (ex, ey).
    Closed rings without duplicate seam vertices; caps fan to a centre vertex, wound outward."""
    R = R or Matrix.Identity(3)
    f0 = len(part.f)
    rings = []
    nk = len(prof)
    for k, (z, r) in enumerate(prof):
        ring = []
        for i in range(n):
            a = phase + 2 * math.pi * i / n + twist * k
            p = c + R @ V((r * ex * math.cos(a), r * ey * math.sin(a), z))
            ring.append(part.add_v(p, (i / n, k / max(nk - 1, 1))))
        rings.append(ring)
    for k in range(nk - 1):
        r0, r1 = rings[k], rings[k + 1]
        for i in range(n):
            j = (i + 1) % n
            part.f.append((r0[i], r0[j], r1[j], r1[i]))
    MH.orient_rings(part, f0, rings)
    for which, ring, nb in ((cap0, rings[0], rings[1] if nk > 1 else None), (cap1, rings[-1], rings[-2] if nk > 1 else None)):
        if not which:
            continue
        cen = sum((part.v[i] for i in ring), V()) / len(ring)
        ci = part.add_v(cen, (0.5, 0.5))
        out = cen - (sum((part.v[i] for i in nb), V()) / len(nb)) if nb else (R @ V((0, 0, 1)))
        tris = [(ring[i], ring[(i + 1) % n], ci) for i in range(n)]
        if MH.newell([part.v[x] for x in tris[0]]).dot(out) < 0:
            tris = [tuple(reversed(t)) for t in tris]
        part.f.extend(tris)
    return rings


def tube(part, frames, section, cap0=False, cap1=False, closed_path=False):
    """Sweep a CLOSED cross-section (list of (sb, sn) per frame k) along frames [(o, b, n)] without
    duplicating the seam. section(k) -> points; uv u = k/(n-1), v = q/m."""
    f0 = len(part.f)
    rings = []
    nf = len(frames)
    for k, (o, b, nn) in enumerate(frames):
        sec = section(k)
        m = len(sec)
        rings.append([part.add_v(o + b * sb + nn * sn, (k / max(nf - 1, 1), q / m)) for q, (sb, sn) in enumerate(sec)])
    m = len(rings[0])
    for k in range(nf if closed_path else nf - 1):
        r0, r1 = rings[k], rings[(k + 1) % nf]
        for q in range(m):
            part.f.append((r0[q], r0[(q + 1) % m], r1[(q + 1) % m], r1[q]))
    MH.orient_rings(part, f0, rings)
    for which, ring, nb in ((cap0, rings[0], rings[1]), (cap1, rings[-1], rings[-2])):
        if not which:
            continue
        cen = sum((part.v[i] for i in ring), V()) / len(ring)
        ncen = sum((part.v[i] for i in nb), V()) / len(nb)
        face = tuple(ring)
        if MH.newell([part.v[i] for i in face]).dot(cen - ncen) < 0:
            face = tuple(reversed(face))
        part.f.append(face)
    return rings


def axis_frames(pts, side=V((1, 0, 0))):
    """Frames along a path: b = the `side` axis made perpendicular to the tangent, n = t x b."""
    out = []
    for k in range(len(pts)):
        t = (pts[min(k + 1, len(pts) - 1)] - pts[max(k - 1, 0)]).normalized()
        b = (side - t * side.dot(t)).normalized()
        n = t.cross(b).normalized()
        out.append((pts[k], b, n))
    return out


def blade_section(w, t, edge2=True, fuller=0.0, spine=None, ridge=True):
    """Closed blade cross-section in (b = width, n = thickness) coordinates, CCW.
    edge2: double-edged (lens / diamond); else single edge at +b, flat spine of thickness `spine` at -b.
    fuller: depth of a central groove (high copies only)."""
    if edge2:
        if fuller > 0:
            pts = [(w, 0.0), (0.62 * w, 0.55 * t), (0.30 * w, 0.95 * t), (0.17 * w, t - fuller), (0.0, t - fuller * 1.15),
                   (-0.17 * w, t - fuller), (-0.30 * w, 0.95 * t), (-0.62 * w, 0.55 * t)]
        elif ridge:
            pts = [(w, 0.0), (0.55 * w, 0.62 * t), (0.0, t), (-0.55 * w, 0.62 * t)]
        else:
            pts = [(w, 0.0), (0.6 * w, 0.8 * t), (-0.6 * w, 0.8 * t)]
        lower = [(x, -y) for (x, y) in reversed(pts[1:])]
        return [pts[0]] + pts[1:] + [(-w, 0.0)] + lower
    sp = spine if spine is not None else t
    up = [(w, 0.0), (0.45 * w, 0.75 * t), (-0.35 * w, t), (-w, sp)]
    if fuller > 0:
        up = [(w, 0.0), (0.45 * w, 0.75 * t), (0.15 * w, t - fuller * 0.6), (-0.25 * w, t - fuller), (-0.55 * w, t), (-w, sp)]
    lower = [(x, -y) for (x, y) in reversed(up[1:])]
    return up + lower


def rr_outline(w, h, r, n_side=(6, 8), n_corner=3):
    """Rounded-rectangle outline (x, z), CCW from the bottom-right corner start, w/h full sizes."""
    pts = []
    hw, hh = w / 2 - r, h / 2 - r
    corners = [(hw, -hh, -90), (hw, hh, 0), (-hw, hh, 90), (-hw, -hh, 180)]
    for ci, (cx, cz, a0) in enumerate(corners):
        for k in range(n_corner + 1):
            a = D(a0 + 90 * k / n_corner)
            pts.append((cx + r * math.cos(a), cz + r * math.sin(a)))
        # straight side to the next corner (intermediate points)
        nx, nz, na = corners[(ci + 1) % 4]
        a_end = D(a0 + 90)
        p0 = (cx + r * math.cos(a_end), cz + r * math.sin(a_end))
        a_n = D(na)
        p1 = (nx + r * math.cos(a_n), nz + r * math.sin(a_n))
        ns = n_side[0] if ci % 2 == 0 else n_side[1]
        for s in range(1, ns):
            t = s / ns
            pts.append((p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t))
    return pts


def squircle(a, b, p=10.0):
    """Map a point of the square [-1,1]^2 onto the superellipse |x|^p + |y|^p <= 1 (rounded rectangle)."""
    m = max(abs(a), abs(b))
    if m < 1e-9:
        return a, b
    da, db = a / m, b / m
    s = (abs(da) ** p + abs(db) ** p) ** (-1.0 / p)
    return a * s, b * s


# ================================================================================================
# objects, shaders, bake
# ================================================================================================
def mk_object(part, high, crease_deg=None):
    """model_helmets.mk_object plus: low_only parts, and creased sharp edges on the high copy so
    blade edges / board corners stay crisp under subdivision."""
    me = bpy.data.meshes.new(part.name + ("_hi" if high else ""))
    me.from_pydata([tuple(v) for v in part.v], [], [tuple(f) for f in part.f])
    me.validate(clean_customdata=False)
    uvl = me.uv_layers.new(name="pUV")
    for poly in me.polygons:
        for li, vi in zip(poly.loop_indices, poly.vertices):
            uvl.data[li].uv = part.uv[vi] if vi < len(part.uv) else (0, 0)
    ob = bpy.data.objects.new(me.name, me)
    bpy.context.scene.collection.objects.link(ob)
    me.materials.append(MH.class_material(part.cls))
    bpy.context.view_layer.objects.active = ob
    if part.thick:
        m = ob.modifiers.new("solid", "SOLIDIFY")
        m.thickness = part.thick
        m.offset = getattr(part, "solid_offset", -1.0)
        m.use_rim = True
        m.use_rim_only = getattr(part, "rim_only", True)
        m.use_even_offset = True
    MH.apply_mods(ob)
    cd = getattr(part, "crease", None) if crease_deg is None else crease_deg
    if high and part.sub:
        if cd is not None:
            bm = bmesh.new()
            bm.from_mesh(me)
            lay = bm.edges.layers.float.get("crease_edge") or bm.edges.layers.float.new("crease_edge")
            lim = math.radians(cd)
            for e in bm.edges:
                if len(e.link_faces) != 2 or e.calc_face_angle(0) > lim:
                    e[lay] = 1.0 if len(e.link_faces) == 2 else 0.0
            bm.to_mesh(me)
            bm.free()
        m = ob.modifiers.new("sub", "SUBSURF")
        m.levels = m.render_levels = part.sub
        m.uv_smooth = "PRESERVE_CORNERS"
        try:
            m.use_creases = True
        except AttributeError:
            pass
        MH.apply_mods(ob)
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
    # tag every face with its part's UV weight (texel density) for the low's layout
    if not high:
        attr = me.attributes.new("uvw", "FLOAT", "FACE")
        for i in range(len(me.polygons)):
            attr.data[i].value = getattr(part, "uvw", 1.0)
    return ob


def tex_node(nt, img, uv_name="pUV"):
    t = N(nt, "ShaderNodeTexImage")
    t.image = img
    t.interpolation = "Linear"
    t.extension = "EXTEND"
    u = N(nt, "ShaderNodeUVMap", uv_map=uv_name)
    nt.links.new(u.outputs["UV"], t.inputs["Vector"])
    return t


def finish(nt, bs, col, rough, metal, hgt, strength):
    bump = N(nt, "ShaderNodeBump")
    bump.inputs["Distance"].default_value = 0.001
    bump.inputs["Strength"].default_value = strength
    if hgt is not None:
        nt.links.new(hgt, bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bs.inputs["Normal"])
    alb = N(nt, "NodeReroute", label="ALB")
    nt.links.new(col, alb.inputs[0]) if not isinstance(col, (list, tuple)) else None
    if isinstance(col, (list, tuple)):
        rgb = N(nt, "ShaderNodeRGB")
        rgb.outputs[0].default_value = (*col[:3], 1)
        nt.links.new(rgb.outputs[0], alb.inputs[0])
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


def grime_zones(nt, obj, zones):
    """1 inside any (z0, z1) band of object Z (handling grime on grips), soft edges."""
    if not zones:
        return None
    sz = N(nt, "ShaderNodeSeparateXYZ")
    nt.links.new(obj, sz.inputs[0])
    acc = None
    for z0, z1 in zones:
        a = maprange(nt, sz.outputs["Z"], z0 - 0.02, z0, 0.0, 1.0)
        b = maprange(nt, sz.outputs["Z"], z1, z1 + 0.02, 1.0, 0.0)
        m = math_n(nt, "MINIMUM", a, b)
        acc = m if acc is None else math_n(nt, "MAXIMUM", acc, m)
    return acc


def build_kit_shaders(seed, ctx):
    """Every class material gets a Principled whose Normal = procedural bump and two reroutes 'ALB'
    and 'MR' (the bake routes them through Emission). Metal classes use model_helmets' shader."""
    mats = dict(MH._MATS)
    metal = {k: m for k, m in mats.items() if MH.CLASSES[k]["kind"] in ("metal", "feather")}
    MH._MATS.clear()
    MH._MATS.update(metal)
    MH.build_class_shaders(seed)
    MH._MATS.clear()
    MH._MATS.update(mats)
    for cls, mat in mats.items():
        spec = MH.CLASSES[cls]
        if spec["kind"] in ("metal", "feather", "src"):
            continue
        nt = mat.node_tree
        nt.nodes.clear()
        out = N(nt, "ShaderNodeOutputMaterial")
        bs = N(nt, "ShaderNodeBsdfPrincipled")
        nt.links.new(bs.outputs[0], out.inputs[0])
        tc = N(nt, "ShaderNodeTexCoord")
        geo = N(nt, "ShaderNodeNewGeometry")
        obj = tc.outputs["Object"]
        ao = N(nt, "ShaderNodeAmbientOcclusion", samples=16)
        ao.inputs["Distance"].default_value = 0.02
        ao.only_local = True
        cav = maprange(nt, ao.outputs["AO"], 0.35, 0.95, 1.0, 0.0)          # 1 in recesses
        edge = maprange(nt, geo.outputs["Pointiness"], 0.52, 0.62)
        base = lin(spec["base"])
        kind = spec["kind"]
        grime = grime_zones(nt, obj, ctx.get("grime_z"))
        if kind == "blade":
            mp = N(nt, "ShaderNodeMapping")
            mp.inputs["Scale"].default_value = (110.0, 110.0, 1.6)
            nt.links.new(obj, mp.inputs["Vector"])
            gr = N(nt, "ShaderNodeTexNoise")
            gr.inputs["Scale"].default_value = 30.0
            gr.inputs["Detail"].default_value = 3.0
            gr.noise_dimensions = "4D"
            gr.inputs["W"].default_value = seed
            nt.links.new(mp.outputs["Vector"], gr.inputs["Vector"])
            grind = maprange(nt, gr.outputs["Fac"], 0.3, 0.7)
            # cross scratches from use (short, random): stretched noise rotated
            ms = N(nt, "ShaderNodeMapping")
            ms.inputs["Scale"].default_value = (2.0, 70.0, 2.0)
            ms.inputs["Rotation"].default_value = (0.4, 0.2, 0.9)
            nt.links.new(obj, ms.inputs["Vector"])
            sc = N(nt, "ShaderNodeTexNoise")
            sc.inputs["Scale"].default_value = 18.0
            sc.inputs["Detail"].default_value = 3.0
            nt.links.new(ms.outputs["Vector"], sc.inputs["Vector"])
            scratch = maprange(nt, sc.outputs["Fac"], 0.66, 0.76)
            # stains / light pitting (a used blade, not a museum piece)
            st = N(nt, "ShaderNodeTexNoise")
            st.inputs["Scale"].default_value = 26.0
            st.inputs["Detail"].default_value = 8.0
            nt.links.new(obj, st.inputs["Vector"])
            stain = maprange(nt, st.outputs["Fac"], 0.60, 0.74)
            pit = N(nt, "ShaderNodeTexVoronoi", feature="F1")
            pit.inputs["Scale"].default_value = 260.0
            nt.links.new(obj, pit.inputs["Vector"])
            pits = maprange(nt, pit.outputs["Distance"], 0.0, 0.12, 1.0, 0.0)
            pits = math_n(nt, "MULTIPLY", pits, stain, clamp=True)
            col = mixc(nt, grind, [x * 0.72 for x in base], base)
            # honed edge band(s) along the section parameter of the swept blade (pUV v = position round the
            # cross-section; v = 0 is the +X edge, v = 0.5 the -X edge of a double-edged blade)
            hone = None
            if not ctx.get("no_puv"):
                sxv = N(nt, "ShaderNodeSeparateXYZ")
                uvp = N(nt, "ShaderNodeUVMap", uv_map="pUV")
                nt.links.new(uvp.outputs["UV"], sxv.inputs[0])
                vv = sxv.outputs["Y"]
                e1 = math_n(nt, "MINIMUM", vv, math_n(nt, "SUBTRACT", 1.0, vv))
                hone = maprange(nt, e1, 0.0, 0.075, 1.0, 0.0)
                if not ctx.get("single_edge"):
                    e2 = math_n(nt, "ABSOLUTE", math_n(nt, "SUBTRACT", vv, 0.5))
                    hone = math_n(nt, "MAXIMUM", hone, maprange(nt, e2, 0.0, 0.075, 1.0, 0.0))
                col = mixc(nt, math_n(nt, "MULTIPLY", hone, 0.75), col, [min(1.0, x * 1.12) for x in lin(spec["edge"])])
            col = mixc(nt, math_n(nt, "MULTIPLY", stain, 0.45), col, [x * 0.55 for x in lin(0x8a7660)])
            col = mixc(nt, math_n(nt, "MULTIPLY", scratch, 0.5), col, lin(spec["edge"]))
            col = mixc(nt, math_n(nt, "MULTIPLY", cav, 1.3, clamp=True), col, lin(spec["dark"]))
            col = mixc(nt, math_n(nt, "MULTIPLY", edge, 0.8, clamp=True), col, lin(spec["edge"]))
            col = mixc(nt, math_n(nt, "MULTIPLY", pits, 0.7), col, lin(spec["dark"]))
            hgt = math_n(nt, "ADD", math_n(nt, "MULTIPLY", grind, 0.12), math_n(nt, "MULTIPLY", pits, -0.25))
            hgt = math_n(nt, "SUBTRACT", hgt, math_n(nt, "MULTIPLY", scratch, 0.15))
            rough = math_n(nt, "ADD", spec["rough"], math_n(nt, "MULTIPLY", math_n(nt, "SUBTRACT", gr.outputs["Fac"], 0.5), 0.10))
            rough = math_n(nt, "ADD", rough, math_n(nt, "MULTIPLY", stain, 0.22))
            rough = math_n(nt, "ADD", rough, math_n(nt, "MULTIPLY", cav, 0.2))
            rough = math_n(nt, "SUBTRACT", rough, math_n(nt, "MULTIPLY", edge, 0.08))
            if hone is not None:
                rough = math_n(nt, "SUBTRACT", rough, math_n(nt, "MULTIPLY", hone, 0.10))
                hgt = math_n(nt, "ADD", hgt, math_n(nt, "MULTIPLY", hone, 0.25))
            if grime is not None:
                col = mixc(nt, math_n(nt, "MULTIPLY", grime, 0.5), col, lin(spec["dark"]))
            finish(nt, bs, col, rough, 1.0, hgt, 0.35)
        elif kind == "wood":
            ax = spec.get("grain", "z")
            mp = N(nt, "ShaderNodeMapping")
            mp.inputs["Scale"].default_value = (45.0, 45.0, 1.2) if ax == "z" else (1.2, 45.0, 45.0)
            mp.inputs["Location"].default_value = (seed * 0.37, seed * 0.11, 0.0)
            nt.links.new(obj, mp.inputs["Vector"])
            gn = N(nt, "ShaderNodeTexNoise")
            gn.inputs["Scale"].default_value = 6.0
            gn.inputs["Detail"].default_value = 6.0
            gn.inputs["Distortion"].default_value = 0.6
            nt.links.new(mp.outputs["Vector"], gn.inputs["Vector"])
            wv = N(nt, "ShaderNodeTexWave", wave_type="BANDS", bands_direction="X")
            wv.inputs["Scale"].default_value = 3.0
            wv.inputs["Distortion"].default_value = 6.0
            wv.inputs["Detail"].default_value = 3.0
            nt.links.new(mp.outputs["Vector"], wv.inputs["Vector"])
            lines = maprange(nt, wv.outputs["Fac"], 0.72, 0.95)
            fig = maprange(nt, gn.outputs["Fac"], 0.35, 0.65)
            big = N(nt, "ShaderNodeTexNoise")
            big.inputs["Scale"].default_value = 4.0
            nt.links.new(obj, big.inputs["Vector"])
            col = mixc(nt, fig, [x * 0.78 for x in base], [min(1, x * 1.12) for x in base])
            col = mixc(nt, math_n(nt, "MULTIPLY", lines, 0.55), col, lin(spec["dark"]))
            col = mixc(nt, math_n(nt, "MULTIPLY", maprange(nt, big.outputs["Fac"], 0.4, 0.6), 0.25), col, [x * 0.7 for x in base])
            if spec.get("planks"):
                # plank seams across pUV u (boards glued edge to edge)
                sx = N(nt, "ShaderNodeSeparateXYZ")
                uvn = N(nt, "ShaderNodeUVMap", uv_map="pUV")
                nt.links.new(uvn.outputs["UV"], sx.inputs[0])
                fr_ = math_n(nt, "FRACT", math_n(nt, "MULTIPLY", sx.outputs["X"], float(spec["planks"])))
                seam = math_n(nt, "MINIMUM", fr_, math_n(nt, "SUBTRACT", 1.0, fr_))
                seam = maprange(nt, seam, 0.0, 0.012, 1.0, 0.0)
                col = mixc(nt, math_n(nt, "MULTIPLY", seam, 0.85), col, lin(spec["dark"]))
                plank_h = math_n(nt, "MULTIPLY", seam, -0.6)
            else:
                plank_h = None
            col = mixc(nt, math_n(nt, "MULTIPLY", cav, 0.75, clamp=True), col, lin(spec["dark"]))
            col = mixc(nt, math_n(nt, "MULTIPLY", edge, 0.45, clamp=True), col, [min(1, x * 1.35) for x in base])
            if grime is not None:
                col = mixc(nt, math_n(nt, "MULTIPLY", grime, 0.55), col, [x * 0.45 for x in base])
            hgt = math_n(nt, "ADD", math_n(nt, "MULTIPLY", lines, -0.5), math_n(nt, "MULTIPLY", fig, 0.15))
            if plank_h is not None:
                hgt = math_n(nt, "ADD", hgt, plank_h)
            rough = math_n(nt, "ADD", spec["rough"], math_n(nt, "MULTIPLY", lines, 0.08))
            if grime is not None:
                rough = math_n(nt, "SUBTRACT", rough, math_n(nt, "MULTIPLY", grime, 0.2))
            finish(nt, bs, col, rough, 0.0, hgt, 0.45)
        elif kind in ("leather", "cloth", "hide"):
            fn = N(nt, "ShaderNodeTexNoise")
            fn.inputs["Scale"].default_value = 160.0 if kind != "cloth" else 260.0
            fn.inputs["Detail"].default_value = 4.0
            nt.links.new(obj, fn.inputs["Vector"])
            big = N(nt, "ShaderNodeTexNoise")
            big.inputs["Scale"].default_value = 12.0
            big.inputs["Detail"].default_value = 5.0
            big.noise_dimensions = "4D"
            big.inputs["W"].default_value = seed
            nt.links.new(obj, big.inputs["Vector"])
            mott = maprange(nt, big.outputs["Fac"], 0.35, 0.65)
            col = mixc(nt, mott, [x * 0.78 for x in base], [min(1, x * 1.1) for x in base])
            hgt = math_n(nt, "MULTIPLY", fn.outputs["Fac"], 0.5)
            if kind == "hide":
                # hide: darker irregular patches and a faint hair direction
                sp = N(nt, "ShaderNodeTexNoise")
                sp.inputs["Scale"].default_value = 7.0
                sp.inputs["Detail"].default_value = 8.0
                sp.noise_dimensions = "4D"
                sp.inputs["W"].default_value = seed + 3
                nt.links.new(obj, sp.inputs["Vector"])
                patch = maprange(nt, sp.outputs["Fac"], 0.56, 0.68)
                col = mixc(nt, math_n(nt, "MULTIPLY", patch, 0.55), col, lin(0x9a8466))
                mh = N(nt, "ShaderNodeMapping")
                mh.inputs["Scale"].default_value = (300.0, 300.0, 14.0)
                nt.links.new(obj, mh.inputs["Vector"])
                hn = N(nt, "ShaderNodeTexNoise")
                hn.inputs["Scale"].default_value = 1.0
                nt.links.new(mh.outputs["Vector"], hn.inputs["Vector"])
                hgt = math_n(nt, "ADD", hgt, math_n(nt, "MULTIPLY", hn.outputs["Fac"], 0.4))
            if kind == "cloth":
                wv = N(nt, "ShaderNodeTexWave", wave_type="BANDS", bands_direction="DIAGONAL")
                wv.inputs["Scale"].default_value = 160.0
                nt.links.new(obj, wv.inputs["Vector"])
                hgt = math_n(nt, "ADD", hgt, math_n(nt, "MULTIPLY", wv.outputs["Fac"], 0.4))
            col = mixc(nt, math_n(nt, "MULTIPLY", cav, 0.8, clamp=True), col, [x * 0.3 for x in base])
            col = mixc(nt, math_n(nt, "MULTIPLY", edge, 0.35, clamp=True), col, [min(1, x * 1.3 + 0.03) for x in base])
            if grime is not None:
                col = mixc(nt, math_n(nt, "MULTIPLY", grime, 0.4), col, [x * 0.55 for x in base])
            rough = math_n(nt, "ADD", spec["rough"], math_n(nt, "MULTIPLY", math_n(nt, "SUBTRACT", mott, 0.5), 0.08))
            rough = math_n(nt, "SUBTRACT", rough, math_n(nt, "MULTIPLY", edge, 0.1))
            finish(nt, bs, col, rough, 0.0, hgt, 0.3 if kind != "hide" else 0.25)
        elif kind == "paint":
            # painted board: the blazon image in pUV space, worn: chips to the wood at the edges and
            # where it was hit, scratches, dust settling low on the face, grime in the recesses
            img = tex_node(nt, ctx["blazon"])
            gold = tex_node(nt, ctx["gold"]) if ctx.get("gold") else None
            sx = N(nt, "ShaderNodeSeparateXYZ")
            uvn = N(nt, "ShaderNodeUVMap", uv_map="pUV")
            nt.links.new(uvn.outputs["UV"], sx.inputs[0])
            u, v = sx.outputs["X"], sx.outputs["Y"]
            bord = math_n(nt, "MINIMUM", math_n(nt, "MINIMUM", u, math_n(nt, "SUBTRACT", 1.0, u)),
                          math_n(nt, "MINIMUM", v, math_n(nt, "SUBTRACT", 1.0, v)))
            near_edge = maprange(nt, bord, 0.0, 0.06, 1.0, 0.0)
            cn = N(nt, "ShaderNodeTexNoise")
            cn.inputs["Scale"].default_value = 30.0
            cn.inputs["Detail"].default_value = 10.0
            cn.inputs["Roughness"].default_value = 0.7
            cn.noise_dimensions = "4D"
            cn.inputs["W"].default_value = seed
            nt.links.new(obj, cn.inputs["Vector"])
            chip_n = maprange(nt, cn.outputs["Fac"], 0.25, 0.85)
            chips = math_n(nt, "GREATER_THAN", math_n(nt, "ADD", math_n(nt, "MULTIPLY", near_edge, 0.55), math_n(nt, "MULTIPLY", chip_n, 0.62)), 0.80)
            # sword cuts: long thin scratches
            ms = N(nt, "ShaderNodeMapping")
            ms.inputs["Scale"].default_value = (2.5, 2.5, 80.0)
            ms.inputs["Rotation"].default_value = (0.3, 0.9, 0.5)
            nt.links.new(obj, ms.inputs["Vector"])
            sc = N(nt, "ShaderNodeTexNoise")
            sc.inputs["Scale"].default_value = 9.0
            sc.inputs["Detail"].default_value = 2.0
            nt.links.new(ms.outputs["Vector"], sc.inputs["Vector"])
            cut = maprange(nt, sc.outputs["Fac"], 0.70, 0.76)
            wood = lin(0x7a5a36)
            col = img.outputs["Color"]
            # paint is matte and a little uneven
            bn = N(nt, "ShaderNodeTexNoise")
            bn.inputs["Scale"].default_value = 8.0
            bn.inputs["Detail"].default_value = 6.0
            nt.links.new(obj, bn.inputs["Vector"])
            col = mixc(nt, math_n(nt, "MULTIPLY", maprange(nt, bn.outputs["Fac"], 0.3, 0.7), 0.18), col, [0.05, 0.04, 0.03])
            col = mixc(nt, math_n(nt, "MULTIPLY", cut, 0.8), col, lin(0xa58a66))
            col = mixc(nt, chips, col, wood)
            dust = maprange(nt, v, 0.0, 0.30, 0.16, 0.0)          # a little sand settled low on the face, not a wash
            col = mixc(nt, math_n(nt, "MULTIPLY", dust, maprange(nt, bn.outputs["Fac"], 0.45, 0.65)), col, lin(0x9c8462))
            col = mixc(nt, math_n(nt, "MULTIPLY", cav, 0.8, clamp=True), col, [0.02, 0.015, 0.01])
            hgt = math_n(nt, "ADD", math_n(nt, "MULTIPLY", chips, -0.8), math_n(nt, "MULTIPLY", cut, -0.5))
            hgt = math_n(nt, "ADD", hgt, math_n(nt, "MULTIPLY", bn.outputs["Fac"], 0.1))
            rough = mixf(nt, chips, spec["rough"], 0.8)
            metal = 0.0
            if gold is not None:
                gm = math_n(nt, "MULTIPLY", gold.outputs["Color"], math_n(nt, "SUBTRACT", 1.0, chips))
                gm = math_n(nt, "MULTIPLY", gm, math_n(nt, "SUBTRACT", 1.0, math_n(nt, "MULTIPLY", dust, 1.5)), clamp=True)
                rough = mixf(nt, gm, rough, 0.42)
                metal = math_n(nt, "MULTIPLY", gm, 0.75)
            finish(nt, bs, col, rough, metal, hgt, 0.35)
        else:
            finish(nt, bs, base, spec.get("rough", 0.7), 0.0, None, 0.0)


# ================================================================================================
# pieces register (filled below the builders)
# ================================================================================================
PIECES = {}


def piece(name, **kw):
    def deco(fn):
        PIECES[name] = dict(kw, build=fn, name=name)
        return fn
    return deco


# ================================================================================================
# shared shapes: blades, hilts, shafts
# ================================================================================================
def smooth01(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def lowpart(name, cls, **kw):
    p = Part(name, cls, **kw)
    p.low_only = True
    return p


def blade(pfx, cls, z0, length, wfun, tfun, nseg=12, curve=None, edge2=True, spine=None, fuller=None,
          sub=1, uvw=1.0, ss=None):
    """A blade swept from (curve(0), 0, z0) up +Z: width along X (edge at +X), thickness along Y.
    wfun(s) / tfun(s): half width / half thickness; curve(s): x offset; fuller(s): groove depth
    (high copy only -- the low gets the same outline without it). Returns (parts, tip, frames)."""
    ss = ss or [i / nseg for i in range(nseg + 1)]
    pts = [V(((curve(s) if curve else 0.0), 0.0, z0 + length * s)) for s in ss]
    fr = axis_frames(pts)
    def sec(fun_f):
        return lambda k: blade_section(max(wfun(ss[k]), 4e-4), max(tfun(ss[k]), 2e-4), edge2=edge2,
                                       fuller=(fun_f(ss[k]) if fun_f else 0.0), spine=(spine(ss[k]) if callable(spine) else spine))
    parts = []
    if fuller:
        lo = lowpart(pfx + "_blade", cls, sharp=60)
        tube(lo, fr, sec(None), cap0=True, cap1=True)
        lo.uvw = uvw
        hi = Part(pfx + "_blade_hi", cls, sub=sub, high_only=True)
        hi.crease = 12
        tube(hi, fr, sec(lambda s: max(fuller(s), 2e-5)), cap0=True, cap1=True)
        parts += [lo, hi]
    else:
        p = Part(pfx + "_blade", cls, sub=sub, sharp=60)
        p.crease = 12
        p.uvw = uvw
        tube(p, fr, sec(None), cap0=True, cap1=True)
        parts.append(p)
    return parts, pts[-1], fr


def gladius_hilt(pfx, grip_cls, guard_cls, pommel_cls, L=0.095, rg=0.0150, gw=0.084, gd=0.046, gt=0.024,
                 pr=0.027, ph=0.046, ridges=3, wrap=False):
    """Roman hilt: oval hand-guard block over the grip, a ridged grip (finger grooves), an ovoid
    pommel with the tang peened over a button. z = 0 is the grip centre (the fist)."""
    parts = []
    g = Part(pfx + "_grip", grip_cls, sub=1, sharp=70)
    g.uvw = 1.6
    prof = []
    nk = 3 * ridges + 1
    for k in range(nk):
        s = k / (nk - 1)
        z = -L / 2 + L * s
        r = rg * (0.93 + 0.10 * (0.5 + 0.5 * math.cos(2 * math.pi * ridges * s)))
        prof.append((z, r))
    lathe(g, prof, n=8, ex=1.08, ey=0.86, cap0=False, cap1=False)
    parts.append(g)
    if wrap:     # high-only spiral cord / leather wrap ridges
        w = Part(pfx + "_wrap", grip_cls, sub=0, high_only=True)
        nt_ = 26
        pts = []
        for k in range(nt_ * 6 + 1):
            s = k / (nt_ * 6)
            a = 2 * math.pi * nt_ * s
            z = -L / 2 + 0.004 + (L - 0.008) * s
            pts.append(V((rg * 1.08 * math.cos(a), rg * 0.86 * math.sin(a), z)))
        fr = MH.frames_on_curve(pts, lambda k: V((0, 0, 1)))
        tube(w, fr, lambda k: [(0.0016 * math.cos(2 * math.pi * q / 4), 0.0016 * math.sin(2 * math.pi * q / 4)) for q in range(4)])
        parts.append(w)
    gu = Part(pfx + "_guard", guard_cls, sub=2, sharp=50)
    gu.crease = 70
    z0 = L / 2 - 0.002
    gprof = [(z0, 0.62), (z0 + 0.004, 0.92), (z0 + 0.010, 1.0), (z0 + gt - 0.008, 1.0), (z0 + gt - 0.002, 0.86), (z0 + gt, 0.55)]
    lathe(gu, gprof, n=14, ex=gw / 2, ey=gd / 2)
    parts.append(gu)
    po = Part(pfx + "_pommel", pommel_cls, sub=2, sharp=55)
    zt = -L / 2 + 0.002
    pprof = [(zt, 0.010), (zt - 0.005, 0.016), (zt - 0.010, 0.022), (zt - 0.020, pr), (zt - 0.030, pr * 0.97),
             (zt - 0.039, pr * 0.78), (zt - ph + 0.002, pr * 0.40)]
    lathe(po, pprof, n=12, ex=1.0, ey=0.82)
    parts.append(po)
    pb = Part(pfx + "_peen", pommel_cls, sub=1, high_only=True)
    lathe(pb, [(zt - ph + 0.004, 0.006), (zt - ph - 0.002, 0.0055), (zt - ph - 0.0035, 0.003)], n=8)
    parts.append(pb)
    return parts, {"guard_bottom": z0, "guard_top": z0 + gt, "pommel_bottom": zt - ph - 0.0035}


def shaft(pfx, cls, z0, z1, r0, r1, n=8, rings=6, uvw=0.55):
    p = Part(pfx + "_shaft", cls, sub=1, sharp=80)
    p.uvw = uvw
    prof = [(z0 + (z1 - z0) * k / rings, r0 + (r1 - r0) * k / rings) for k in range(rings + 1)]
    lathe(p, prof, n=n, cap0=True, cap1=True)
    return p


def band(pfx, cls, z, r, h=0.012, n=10, bulge=0.0018, sub=2):
    """A raised metal ring (ferrule / binding) around a shaft at z."""
    p = Part(pfx, cls, sub=sub, sharp=50)
    lathe(p, [(z - h / 2, r - 0.0005), (z - h / 2 + 0.002, r + bulge), (z + h / 2 - 0.002, r + bulge), (z + h / 2, r - 0.0005)], n=n,
          cap0=False, cap1=False)
    return p


def wrap_ridges(pfx, cls, z0, z1, r, turns, n_sec=4, rr=0.0014):
    """High-only helical wrap (leather thong / cord) over a grip from z0 to z1."""
    w = Part(pfx, cls, sub=0, high_only=True)
    pts = []
    nn = int(turns * 10)
    for k in range(nn + 1):
        s = k / nn
        a = 2 * math.pi * turns * s
        pts.append(V((r * math.cos(a), r * math.sin(a), z0 + (z1 - z0) * s)))
    fr = MH.frames_on_curve(pts, lambda k: V((0, 0, 1)))
    tube(w, fr, lambda k: [(rr * math.cos(2 * math.pi * q / n_sec), rr * math.sin(2 * math.pi * q / n_sec)) for q in range(n_sec)])
    return w


def rivet_heads(pfx, cls, pts_normals, r=0.004, h=0.5):
    p = Part(pfx, cls, sub=0, high_only=True)
    MH.rivets(p, pts_normals, r=r, h=h)
    return p


# ================================================================================================
# swords and daggers (procedural)
# ================================================================================================
@piece("sica", kind="sword", budget=800, weapon_ids=["sica"], users=["thraex", "scissor"],
       grime_z=[(-0.06, 0.06)], seed=11.0, single_edge=True,
       note="Thracian curved single-edged blade; edge on the concave (+X) side, made to hook round a shield")
def build_sica():
    parts = []
    hp, hm = gladius_hilt("sica", "k_bone", "k_bronze", "k_bronze", L=0.094, rg=0.0145, gw=0.060, gd=0.036, gt=0.014, pr=0.021, ph=0.034, ridges=2)
    parts += hp
    # bronze ferrules either end of the bone grip
    parts += [band("sica_fer0", "k_bronze", -0.044, 0.0148, h=0.008, n=8), band("sica_fer1", "k_bronze", 0.044, 0.0148, h=0.008, n=8)]
    z0 = hm["guard_top"] - 0.002
    Lb = 0.575
    curve = lambda s: 0.125 * max(0.0, (s - 0.28) / 0.72) ** 2.1
    wf = lambda s: (0.0165 + 0.0045 * math.sin(math.pi * min(s, 0.85) / 0.85 * 0.9)) * (1 - smooth01((s - 0.78) / 0.22) * 0.97)
    tf = lambda s: 0.0029 - 0.0014 * s
    bp, tip, fr = blade("sica", "k_steel", z0, Lb, wf, tf, nseg=14, curve=curve, edge2=False,
                        spine=lambda s: 0.0026 - 0.0012 * s, fuller=lambda s: 0.0009 * (1 - smooth01((s - 0.55) / 0.3)) if 0.05 < s < 0.85 else 0.0)
    parts += bp
    meta = dict(hm, tip=tip, base=V((0, 0, z0 + 0.01)), blade_len=Lb, close=[V((0.02, 0, 0.03)), tip - V((0, 0, 0.06))])
    return parts, meta


@piece("pugio", kind="sword", budget=800, weapon_ids=[], users=["retiarius"], grime_z=[(-0.05, 0.05)], seed=12.0,
       note="Roman dagger; worn at the retiarius's belt (kit.json bodies.<slug>.belt_dagger), drawable into either fist")
def build_pugio():
    parts = []
    L = 0.085
    g = Part("pugio_grip", "k_iron_dark", sub=1, sharp=60)
    g.uvw = 1.4
    prof = [(-L / 2, 0.0115), (-L / 2 + 0.012, 0.0125), (-0.006, 0.0150), (0.0, 0.0172), (0.006, 0.0150), (L / 2 - 0.012, 0.0125), (L / 2, 0.0115)]
    lathe(g, prof, n=8, ex=1.15, ey=0.78, cap0=False, cap1=False)
    parts.append(g)
    # wooden / horn grip plates show between the iron frame edges (high: inlaid panels)
    inl = Part("pugio_inlay", "k_oak", sub=1, high_only=True)
    lathe(inl, [(-L / 2 + 0.008, 0.0125), (-0.004, 0.0148), (0.004, 0.0148), (L / 2 - 0.008, 0.0125)], n=8, ex=1.17, ey=0.8, cap0=False, cap1=False)
    parts.append(inl)
    gu = Part("pugio_guard", "k_iron_dark", sub=2, sharp=50)
    gu.crease = 70
    z0 = L / 2 - 0.001
    lathe(gu, [(z0, 0.55), (z0 + 0.003, 1.0), (z0 + 0.010, 1.0), (z0 + 0.013, 0.6)], n=12, ex=0.030, ey=0.0115)
    parts.append(gu)
    po = Part("pugio_pommel", "k_iron_dark", sub=2, sharp=50)
    po.crease = 70
    zt = -L / 2 + 0.001
    lathe(po, [(zt, 0.45), (zt - 0.003, 1.0), (zt - 0.011, 1.0), (zt - 0.015, 0.7)], n=14, ex=0.024, ey=0.0115)
    parts.append(po)
    parts.append(rivet_heads("pugio_rivets", "k_bronze", [(V((s * 0.016, -0.0118, zt - 0.007)), V((0, -1, 0))) for s in (-1, 0, 1)]
                             + [(V((s * 0.016, 0.0118, zt - 0.007)), V((0, 1, 0))) for s in (-1, 0, 1)]
                             + [(V((s * 0.018, -0.0118, z0 + 0.0065)), V((0, -1, 0))) for s in (-1, 1)], r=0.0028))
    zb = z0 + 0.012
    Lb = 0.215
    # the pugio's waisted leaf: broad at the hilt, narrowing, swelling again, a long point; strong midrib
    wf = lambda s: (0.024 - 0.008 * smooth01(s / 0.55) + 0.003 * math.exp(-((s - 0.68) / 0.12) ** 2)) * (1 - smooth01((s - 0.72) / 0.28))
    tf = lambda s: 0.0036 - 0.0022 * s
    bp, tip, fr = blade("pugio", "k_steel", zb, Lb, wf, tf, nseg=10, edge2=True)
    parts += bp
    rib = Part("pugio_rib", "k_steel", sub=1, high_only=True)
    pts = [V((0, 0, zb + Lb * s)) for s in [0.0, 0.2, 0.4, 0.6, 0.8, 0.95]]
    tube(rib, axis_frames(pts), lambda k: [(0.0025 * (1 - k / 6), 0.0), (0.0, 0.0038 - 0.0024 * k / 5), (-0.0025 * (1 - k / 6), 0.0), (0.0, -(0.0038 - 0.0024 * k / 5))])
    parts.append(rib)
    meta = {"guard_bottom": z0, "guard_top": z0 + 0.013, "pommel_bottom": zt - 0.015, "tip": tip, "base": V((0, 0, zb + 0.01)),
            "blade_len": Lb, "close": [V((0, 0, 0.0)), V((0, 0, zb + 0.08))]}
    return parts, meta


@piece("rudis", kind="sword", budget=800, weapon_ids=["rudis"], users=["paegniarius"], grime_z=[(-0.06, 0.06)], seed=13.0,
       note="oak practice sword in the gladius's shape and weight; blunt rounded point; leather-wrapped grip")
def build_rudis():
    parts = []
    hp, hm = gladius_hilt("rudis", "k_leather", "k_oak", "k_oak", L=0.095, rg=0.0158, gw=0.078, gd=0.050, gt=0.026, pr=0.026, ph=0.044, ridges=3)
    parts += hp
    parts.append(wrap_ridges("rudis_wrap", "k_leather", -0.044, 0.044, 0.0158 * 1.0, 9, rr=0.0016))
    z0 = hm["guard_top"] - 0.003
    Lb = 0.52
    # a thick oak blade: straight, blunt edges, a rounded point (no metal anywhere)
    wf = lambda s: 0.0215 * (1 - 0.06 * s) * (math.sqrt(max(0.0, 1 - ((s - 0.86) / 0.14) ** 2)) if s > 0.86 else 1.0)
    tf = lambda s: 0.0085 * (math.sqrt(max(0.0, 1 - ((s - 0.86) / 0.14) ** 2)) if s > 0.86 else 1.0) * (1 - 0.15 * s)
    ss = [0, 0.1, 0.25, 0.4, 0.55, 0.7, 0.8, 0.86, 0.91, 0.95, 0.98, 1.0]
    bp, tip, fr = blade("rudis", "k_oak", z0, Lb, wf, tf, ss=ss, edge2=True)
    for p in bp:
        p.crease = 35        # rounded wooden edges, not sharp
    parts += bp
    meta = dict(hm, tip=tip, base=V((0, 0, z0 + 0.01)), blade_len=Lb, close=[V((0, 0, 0.02)), tip - V((0, 0, 0.08))])
    return parts, meta


# ================================================================================================
# polearms
# ================================================================================================
def leaf_head(pfx, cls, z0, L, wmax, t=0.0042, socket_len=0.10, socket_r=(0.0175, 0.0115), midrib=True):
    """Socketed leaf blade: socket from z0, blade from z0 + socket_len*0.8 to the point."""
    parts = []
    so = Part(pfx + "_socket", cls, sub=1, sharp=60)
    zs = z0
    lathe(so, [(zs, socket_r[0]), (zs + 0.008, socket_r[0] + 0.0012), (zs + 0.014, socket_r[0]), (zs + socket_len, socket_r[1])], n=8)
    parts.append(so)
    zb = z0 + socket_len * 0.75
    wf = lambda s: wmax * (math.sin(math.pi * min(1.0, s / 0.9) * 0.5 + 0.05) if s < 0.38 else 1.0) * (1 - smooth01((s - 0.38) / 0.62) * 1.0) + 0.003 * (1 - s)
    tf = lambda s: t * (1 - 0.65 * s)
    bp, tip, fr = blade(pfx, cls, zb, L, wf, tf, nseg=10, edge2=True, uvw=1.4)
    parts += bp
    if midrib:
        rib = Part(pfx + "_rib", cls, sub=1, high_only=True)
        pts = [V((0, 0, zb + L * s)) for s in (0.0, 0.2, 0.45, 0.7, 0.92)]
        tube(rib, axis_frames(pts), lambda k: [(0.0035 * (1 - k / 5), 0.0), (0.0, t * 1.25 * (1 - k / 6)), (-0.0035 * (1 - k / 5), 0.0), (0.0, -t * 1.25 * (1 - k / 6))])
        parts.append(rib)
    return parts, tip, zb


@piece("hasta", kind="polearm", budget=900, weapon_ids=["hasta"], users=["hoplomachus", "eques"],
       grime_z=[(-0.12, 0.12), (0.30, 0.75)], seed=21.0,
       note="spear: socketed leaf blade, ash shaft, iron butt spike (sauroter); held a third up from the butt")
def build_hasta():
    parts = []
    zb0, zh = -0.735, 1.30
    parts.append(shaft("hasta", "k_ash", -0.64, zh + 0.02, 0.0158, 0.0136, n=8, rings=6))
    # butt spike: square-section iron spike in a round socket
    bs = Part("hasta_butt", "k_iron", sub=1, sharp=40)
    bs.crease = 30
    lathe(bs, [(-0.60, 0.0170), (-0.615, 0.0182), (-0.63, 0.0170), (-0.655, 0.0135), (-0.68, 0.0100), (-0.71, 0.0062), (zb0, 0.0012)], n=4, phase=D(45))
    parts.append(bs)
    hp, tip, zb = leaf_head("hasta", "k_steel_dark", zh - 0.01, 0.30, 0.027, t=0.0040, socket_len=0.11)
    parts += hp
    parts.append(band("hasta_ring", "k_iron", zh - 0.005, 0.0165, h=0.010, n=8))
    parts.append(rivet_heads("hasta_rivets", "k_iron", [(V((0, -0.0172, zh + 0.025)), V((0, -1, 0))), (V((0, 0.0172, zh + 0.025)), V((0, 1, 0)))], r=0.0035))
    meta = {"tip": tip, "base": V((0, 0, zb)), "butt": V((0, 0, zb0)), "shaft_r": 0.0158,
            "close": [tip - V((0, 0, 0.17)), V((0, 0, -0.62))], "front_hand": (0.25, 0.85, 0.45)}
    return parts, meta


@piece("trident", kind="polearm", budget=900, weapon_ids=["trident"], users=["retiarius"],
       grime_z=[(-0.12, 0.12), (0.25, 0.80)], seed=22.0,
       note="fuscina: three barbed tines on a forged head, ash shaft, bronze butt cap; rear (right) hand a fifth up from the butt")
def build_trident():
    parts = []
    zb0, zh = -0.45, 1.20
    parts.append(shaft("trident", "k_ash", zb0 + 0.025, zh + 0.03, 0.0165, 0.0142, n=8, rings=6))
    cap = Part("trident_cap", "k_bronze", sub=2, sharp=50)
    lathe(cap, [(zb0 + 0.045, 0.0172), (zb0 + 0.04, 0.0185), (zb0 + 0.012, 0.0188), (zb0 + 0.003, 0.016), (zb0, 0.010)], n=10)
    parts.append(cap)
    so = Part("trident_socket", "k_iron_dark", sub=1, sharp=55)
    lathe(so, [(zh, 0.0168), (zh + 0.010, 0.0180), (zh + 0.018, 0.0166), (zh + 0.085, 0.0128), (zh + 0.10, 0.0145)], n=8)
    parts.append(so)
    # forged head: a curved crossbar rising into the two outer tines (one U), the centre tine from the socket
    zc = zh + 0.10
    pts = []
    for k in range(13):
        s = k / 12
        x = -0.072 + 0.144 * s
        z = zc + 0.028 * (abs(x) / 0.072) ** 2.2
        pts.append(V((x, 0, z)))
    arm = Part("trident_bar", "k_iron_dark", sub=1, sharp=55)
    arm.crease = 40
    fr = MH.frames_on_curve(pts, lambda k: V((0, 1, 0)))
    fr = [(o, b, n) for (o, b, n) in fr]
    tube(arm, fr, lambda k: [(0.0065, 0.006), (-0.0065, 0.006), (-0.0065, -0.006), (0.0065, -0.006)], cap0=True, cap1=True)
    parts.append(arm)
    tips = []
    for xs, h in ((-0.072, 0.245), (0.0, 0.285), (0.072, 0.245)):
        t = Part(f"trident_tine{int(xs * 1000)}", "k_steel_dark", sub=1, sharp=45)
        t.crease = 30
        t.uvw = 1.3
        z0 = zc + (0.028 if xs else -0.01)
        tp = [V((xs * (1 + 0.06 * smooth01(s)), 0, z0 + h * s)) for s in [0, 0.15, 0.35, 0.55, 0.72, 0.84, 0.93, 1.0]]
        def tsec(k, n_=len(tp)):
            s = k / (n_ - 1)
            r = 0.0068 * (1 - 0.35 * s) if s < 0.84 else 0.0068 * 0.65 * (1 - (s - 0.84) / 0.16) + 0.0003
            if 0.80 < s < 0.86:
                r *= 1.25     # swell under the barbs
            return [(r, 0), (0, r * 0.85), (-r, 0), (0, -r * 0.85)]
        tube(t, axis_frames(tp), tsec, cap0=True, cap1=True)
        parts.append(t)
        tips.append(tp[-1])
        # barbs: backward-pointing spurs below the point (outer side on the outer tines, both on the centre)
        sides = [1, -1] if xs == 0 else [1 if xs > 0 else -1]
        bpart = Part(f"trident_barb{int(xs * 1000)}", "k_steel_dark", sub=1, sharp=45)
        bpart.crease = 30
        for sd in sides:
            root = tp[5] + V((0, 0, 0.004))
            bpts = [root, root + V((sd * 0.010, 0, -0.012)), root + V((sd * 0.017, 0, -0.030))]
            tube(bpart, axis_frames(bpts, side=V((0, 1, 0))), lambda k: [(0.0032 * (1 - k / 2.3), 0), (0, 0.0028 * (1 - k / 2.3)), (-0.0032 * (1 - k / 2.3), 0), (0, -0.0028 * (1 - k / 2.3))], cap0=True, cap1=True)
        parts.append(bpart)
    parts.append(band("trident_ring", "k_iron_dark", zh + 0.004, 0.0170, h=0.008, n=8))
    parts.append(rivet_heads("trident_rivets", "k_iron", [(V((0, -0.0168, zh + 0.04)), V((0, -1, 0))), (V((0, 0.0168, zh + 0.04)), V((0, 1, 0)))], r=0.0034))
    meta = {"tip": tips[1], "base": V((0, 0, zc)), "butt": V((0, 0, zb0)), "shaft_r": 0.0165, "tines": tips,
            "close": [V((0, 0, zc + 0.12)), V((0, 0, zb0 + 0.05))], "front_hand": (0.25, 0.85, 0.45)}
    return parts, meta


@piece("contus", kind="polearm", budget=900, weapon_ids=["contus"], users=["eques"], grime_z=[(-0.14, 0.14)], seed=23.0,
       note="cavalry lance for the tilt: long ash shaft, leather grip, slender head, red swallow-tail pennant, bronze butt knob")
def build_contus():
    parts = []
    zb0, zh = -0.50, 2.52
    parts.append(shaft("contus", "k_ash", zb0 + 0.04, zh + 0.02, 0.0195, 0.0140, n=8, rings=8))
    knob = Part("contus_knob", "k_bronze", sub=2, sharp=50)
    lathe(knob, [(zb0 + 0.06, 0.0200), (zb0 + 0.052, 0.0215), (zb0 + 0.035, 0.0262), (zb0 + 0.016, 0.0255), (zb0 + 0.004, 0.017), (zb0, 0.008)], n=10)
    parts.append(knob)
    gp = Part("contus_grip", "k_leather_dark", sub=1, sharp=70)
    lathe(gp, [(-0.13, 0.0196), (-0.125, 0.0212), (0.125, 0.0212), (0.13, 0.0196)], n=8, cap0=False, cap1=False)
    parts.append(gp)
    parts.append(wrap_ridges("contus_wrap", "k_leather_dark", -0.12, 0.12, 0.0212, 12, rr=0.0015))
    hp, tip, zb = leaf_head("contus", "k_steel_dark", zh - 0.01, 0.27, 0.019, t=0.0045, socket_len=0.12, socket_r=(0.0155, 0.0105))
    parts += hp
    # swallow-tailed pennant below the head, flying back along the shaft
    pen = Part("contus_pennant", "k_cloth_red", thick=0.0016, sub=1, sharp=80)
    pen.uvw = 0.9
    za, zb_ = zh - 0.24, zh - 0.04
    def Pp(u, v):
        # u: 0 at the shaft .. 1 at the tails; v: 0 bottom .. 1 top edge of the cloth
        x = -(0.018 + 0.36 * u)
        zt = zb_ - 0.10 * u
        zbm = za + 0.02 * u
        z = zbm + (zt - zbm) * v
        if u > 0.55:                     # the swallow-tail notch
            mid = 0.5
            depth = (u - 0.55) / 0.45
            z = zbm + (zt - zbm) * (v * (1 - 0.0 * depth))
        y = 0.022 * math.sin(math.pi * 2.2 * u + 0.6) * u + 0.004 * math.sin(math.pi * 3 * v)
        return V((x, y, z))
    us = [i / 7 for i in range(8)]
    vs = [j / 4 for j in range(5)]
    notch = {(5, 1), (5, 2), (6, 1), (6, 2)}       # cells removed for the swallow-tail fork (middle rows, last two columns)
    MH.surf(pen, Pp, us, vs, open_cells=notch)
    parts.append(pen)
    lace = Part("contus_lace", "k_leather_dark", sub=1, sharp=70)
    for zz in (za + 0.02, zb_ - 0.01):
        lathe(lace, [(zz - 0.005, 0.0156), (zz - 0.003, 0.0175), (zz + 0.003, 0.0175), (zz + 0.005, 0.0156)], n=8, cap0=False, cap1=False)
    parts.append(lace)
    meta = {"tip": tip, "base": V((0, 0, zb)), "butt": V((0, 0, zb0)), "shaft_r": 0.0195,
            "close": [V((-0.12, 0, zh - 0.05)), V((0, 0, 0.0))], "front_hand": None}
    return parts, meta


# ================================================================================================
# heavy: the labrys and the scissor's arm blade
# ================================================================================================
def ring_tube(part, rings, cap0=False, cap1=False):
    """Connect pre-built rings (lists of vertex positions, same count, closed) into a tube."""
    f0 = len(part.f)
    ids = [[part.add_v(p, (k / max(len(rings) - 1, 1), q / len(r))) for q, p in enumerate(r)] for k, r in enumerate(rings)]
    m = len(ids[0])
    for k in range(len(ids) - 1):
        for q in range(m):
            part.f.append((ids[k][q], ids[k][(q + 1) % m], ids[k + 1][(q + 1) % m], ids[k + 1][q]))
    MH.orient_rings(part, f0, ids)
    for which, ring, nb in ((cap0, ids[0], ids[1]), (cap1, ids[-1], ids[-2])):
        if not which:
            continue
        cen = sum((part.v[i] for i in ring), V()) / len(ring)
        ncen = sum((part.v[i] for i in nb), V()) / len(nb)
        face = tuple(ring)
        if MH.newell([part.v[i] for i in face]).dot(cen - ncen) < 0:
            face = tuple(reversed(face))
        part.f.append(face)
    return ids


@piece("labrys", kind="heavy", budget=900, weapon_ids=["spatha"], users=["minotaur"], grime_z=[(-0.20, 0.10)], seed=31.0,
       note="bronze double axe for the minotaur (the visual of weapon id spatha on him; PRESENTATION 4.4); two-handed: left hand under the right")
def build_labrys():
    parts = []
    zb0, zt = -0.215, 0.835
    zc = 0.66                     # head centre
    parts.append(shaft("labrys", "k_oak", zb0 + 0.02, zt - 0.05, 0.0185, 0.0165, n=8, rings=5, uvw=0.8))
    cap = Part("labrys_cap", "k_bronze", sub=2, sharp=50)
    lathe(cap, [(zb0 + 0.04, 0.0190), (zb0 + 0.035, 0.0205), (zb0 + 0.012, 0.0215), (zb0 + 0.004, 0.017), (zb0, 0.009)], n=10)
    parts.append(cap)
    gp = Part("labrys_grip", "k_leather_dark", sub=1, sharp=70)
    lathe(gp, [(-0.19, 0.0186), (-0.185, 0.0200), (0.075, 0.0200), (0.08, 0.0186)], n=8, cap0=False, cap1=False)
    parts.append(gp)
    parts.append(wrap_ridges("labrys_wrap", "k_leather_dark", -0.18, 0.07, 0.0200, 11, rr=0.0016))
    # socket boss through which the haft passes, with raised rings; a finial spike on top
    so = Part("labrys_socket", "k_bronze_gilt", sub=2, sharp=50)
    so.crease = 60
    lathe(so, [(zc - 0.075, 0.020), (zc - 0.070, 0.026), (zc - 0.062, 0.026), (zc - 0.058, 0.0235), (zc + 0.058, 0.0235),
               (zc + 0.062, 0.026), (zc + 0.070, 0.026), (zc + 0.075, 0.020), (zc + 0.10, 0.012), (zt - 0.02, 0.006), (zt, 0.0008)], n=10)
    parts.append(so)
    # two crescent blades (Minoan double axe): waisted at the socket, flaring horns, a convex edge
    for sd in (1, -1):
        bl = Part(f"labrys_blade{sd}", "k_bronze_blade", sub=1, sharp=50)
        bl.crease = 25
        bl.uvw = 1.2
        rings = []
        ns = 9
        for k in range(ns):
            s = k / (ns - 1)
            xm = 0.020 + 0.185 * s                      # mid-height x of this section
            h = 0.040 + 0.115 * s ** 1.6                # half height (waist -> horns)
            th = 0.0105 * (1 - s) ** 0.9 + 0.0009        # half thickness
            ring = []
            nq = 10
            for q in range(nq):
                a = 2 * math.pi * q / nq
                zz = h * math.sin(a)
                yy = th * math.cos(a) * (1 - 0.25 * abs(math.sin(a)) ** 4)
                bow = 0.055 * s ** 2 * (zz / max(h, 1e-6)) ** 2    # the edge is convex: horns sit back
                ring.append(V((sd * (xm - bow), yy, zc + zz)))
            rings.append(ring)
        ring_tube(bl, rings, cap0=True, cap1=True)
        parts.append(bl)
    # incised decoration: a raised bead along the socket side of each blade (high only)
    bead = Part("labrys_bead", "k_bronze", sub=1, high_only=True)
    for sd in (1, -1):
        pts = [V((sd * (0.045 + 0.004 * abs(t)), 0, zc + 0.05 * t)) for t in (-1, -0.5, 0, 0.5, 1)]
        for yy in (-1, 1):
            pp = [p + V((0, yy * 0.0096, 0)) for p in pts]
            tube(bead, axis_frames(pp, side=V((1, 0, 0))), lambda k: [(0.0015, 0), (0, 0.0015), (-0.0015, 0), (0, -0.0015)])
    parts.append(bead)
    meta = {"tip": V((0.205, 0, zc)), "base": V((0.03, 0, zc)), "butt": V((0, 0, zb0)), "shaft_r": 0.0185, "head_centre": V((0, 0, zc)),
            "edges": [V((0.205, 0, zc)), V((-0.205, 0, zc))], "close": [V((0, 0, zc)), V((0, 0, -0.06))], "left_hand": (-0.19, -0.08, -0.15)}
    return parts, meta


@piece("scissor_blade", kind="arm", budget=900, weapon_ids=[], users=["scissor"], seed=32.0,
       note="steel tube over the left forearm, closed over the fist by an end plate, a crescent blade (arbelas) riveted on; rides LeftForeArm")
def build_scissor_blade():
    parts = []
    # arm-blade frame in Blender coords: Blender +Z = glTF +Y (elbow -> wrist), Blender -Y = glTF +Z (back of
    # the forearm), Blender +X = glTF +X (thumb side). Inner radii = the measured scissor forearm / fist + ~6 mm.
    st = [(-0.200, 0.072, 0.077), (-0.185, 0.066, 0.071), (-0.15, 0.063, 0.068), (-0.09, 0.059, 0.064), (-0.03, 0.057, 0.060),
          (0.02, 0.063, 0.063), (0.07, 0.068, 0.066), (0.108, 0.066, 0.063)]
    wall = 0.0035
    nq = 14
    ell = lambda rx, ry, z, d=0.0: [V(((rx + d) * math.cos(2 * math.pi * q / nq), (ry + d) * math.sin(2 * math.pi * q / nq), z)) for q in range(nq)]
    tb = Part("scissor_tube", "k_iron", sub=1, sharp=60)
    ring_tube(tb, [ell(rx, ry, z, wall) for z, rx, ry in st])
    parts.append(tb)
    tin = Part("scissor_inner", "k_leather_dark", sub=0, sharp=80)
    ring_tube(tin, [ell(rx, ry, z) for z, rx, ry in st[:3]])
    tin.f = [tuple(reversed(f)) for f in tin.f]
    parts.append(tin)
    # rolled lip at the elbow opening
    lip = Part("scissor_lip", "k_iron", sub=2, sharp=60)
    z0, rx0, ry0 = st[0]
    path = ell(rx0, ry0, z0, wall / 2)
    fr = [(path[q], V((0, 0, 1)).cross((path[(q + 1) % nq] - path[q - 1]).normalized()).normalized(), V((0, 0, 1))) for q in range(nq)]
    tube(lip, fr, lambda k: [(0.0045 * math.cos(2 * math.pi * j / 4), 0.0045 * math.sin(2 * math.pi * j / 4)) for j in range(4)], closed_path=True)
    parts.append(lip)
    # raised bands + rivet rows (high: baked into the normal map)
    rv = []
    for i, zz in enumerate((-0.15, -0.06, 0.04)):
        rx, ry = [(a_, b_) for (z, a_, b_) in st if z >= zz - 1e-6][0]
        bp = Part(f"scissor_band{i}", "k_iron_dark", sub=1, sharp=60, high_only=True)
        ring_tube(bp, [ell(rx, ry, zz + dz, wall + dw) for dz, dw in ((-0.008, -0.0005), (-0.006, 0.0028), (0.006, 0.0028), (0.008, -0.0005))])
        parts.append(bp)
        for q in range(0, nq, 2):
            ang = 2 * math.pi * q / nq
            n = V((math.cos(ang) / (rx + wall), math.sin(ang) / (ry + wall), 0)).normalized()
            rv.append((V(((rx + wall + 0.0028) * math.cos(ang), (ry + wall + 0.0028) * math.sin(ang), zz)), n))
    for q in range(0, nq, 2):                      # a seam of rivets along the back
        pass
    parts.append(rivet_heads("scissor_rivets", "k_iron", rv, r=0.0036))
    # end plate: a shallow dome closing the tube over the fist
    zc_, rx, ry = st[-1]
    cap = Part("scissor_cap", "k_iron", sub=1, sharp=60)
    ring_tube(cap, [ell(rx * f, ry * f, zc_ + dz, wall * f) for f, dz in ((1.0, 0.0), (0.86, 0.012), (0.5, 0.019))], cap1=True)
    parts.append(cap)
    # the crescent, in the thumb plane (Blender XZ): the lune between two circles. Its spine (inner arc)
    # sits on a mounting block on the end plate; the convex edge faces forward; the horns sweep back beside the fist.
    zp = zc_ + 0.019                            # top of the end plate
    blk = Part("scissor_mount", "k_iron_dark", sub=1, sharp=50)
    blk.crease = 50
    lathe(blk, [(zp - 0.010, 0.75), (zp + 0.004, 1.0), (zp + 0.028, 1.0), (zp + 0.034, 0.8)], n=8, ex=0.050, ey=0.016, phase=D(22.5))
    parts.append(blk)
    zi0 = zp + 0.030                            # the spine's middle sits in the block's top
    Ri, Ro = 0.150, 0.168
    ci, co = zi0 - Ri, None
    co = zi0 + 0.118 - Ro                       # outer edge 11.8 cm ahead of the spine at the middle
    # horn points: where the circles meet
    yy = ((Ro ** 2 - Ri ** 2) - (co ** 2 - ci ** 2)) / (2 * (ci - co))
    xh = math.sqrt(max(Ri ** 2 - (yy - ci) ** 2, 1e-8))
    cr = Part("scissor_crescent", "k_steel", sub=1, sharp=50)
    cr.crease = 20
    cr.uvw = 1.3
    rings = []
    nA = 15
    for k in range(nA):
        x = -xh * 0.995 + 2 * xh * 0.995 * k / (nA - 1)
        zi = ci + math.sqrt(max(Ri ** 2 - x * x, 0.0))
        zo = co + math.sqrt(max(Ro ** 2 - x * x, 0.0))
        i_, o = V((x, 0, zi)), V((x, 0, zo))
        w = (zo - zi)
        thk = 0.0060 * min(1.0, w / 0.05) + 0.0006
        ring = []
        for t_, ny in ((0.0, 0.0012), (0.40, 0.55), (0.80, 1.0), (1.0, 0.75), (1.0, -0.75), (0.80, -1.0), (0.40, -0.55), (0.0, -0.0012)):
            ring.append(o.lerp(i_, t_) + V((0, ny * thk, 0)))
        rings.append(ring)
    ring_tube(cr, rings, cap0=True, cap1=True)
    parts.append(cr)
    parts.append(rivet_heads("scissor_crrivets", "k_iron", [(V((sx, -0.0168, zp + 0.016)), V((0, -1, 0))) for sx in (-0.03, 0.0, 0.03)]
                             + [(V((sx, 0.0168, zp + 0.016)), V((0, 1, 0))) for sx in (-0.03, 0.0, 0.03)], r=0.0038))
    tipz = co + Ro
    meta = {"tip": V((0, 0, tipz)), "base": V((0, 0, zi0)),
            "edge_ends": [V((xh, 0, ci + math.sqrt(max(Ri ** 2 - xh * xh, 0)))), V((-xh, 0, ci + math.sqrt(max(Ri ** 2 - xh * xh, 0))))],
            "tube": {"from_y": st[0][0], "to_y": zp, "inner_rx_rz": [[z, rx_, ry_] for z, rx_, ry_ in st],
                     "note": "inner half-widths (x = thumb side, z = back of the forearm) of the tube along y; the fist sits inside its end"},
            "close": [V((0, 0, zi0 + 0.03)), V((0, 0, -0.17))]}
    return parts, meta


# ================================================================================================
# shields. Shield frame in Blender coords: the face looks toward -Y (glTF +Z), up = +Z (glTF +Y),
# +X toward the elbow. The forearm axis runs along X at y = +0.075 (glTF z = -0.075); the measured left
# grip point (6 shield bodies: x -0.165..-0.196, glTF z -0.099..-0.117) -> the hand loop / bar sits at
# x = -0.18, y = +0.108 and runs along Z. The board's back touches the origin (the arm pad fills the
# 2-3 cm to the skin); curvature and centring keep the board 8+ mm off the forearm at the elbow end.
# ================================================================================================
GRIP_X, GRIP_Y = -0.18, 0.108
ARM_Y = 0.075


class CurvedBoard:
    """A board curved about the vertical axis (sagitta `sag` over the half width), centred at (cx, cz),
    its back surface through the origin at x = 0. Outline: squircle exponent p (rounded rectangle).
    front(a, b) / back(a, b): a, b in [-1, 1] (across, up)."""

    def __init__(self, w, h, sag, thick, cx, cz, p=12.0, yaw_deg=0.0, standoff=0.0):
        self.w, self.h, self.thick, self.cx, self.cz, self.p, self.sag = w, h, thick, cx, cz, p, sag
        # the whole board turned about the vertical (yaw about Blender Z: the elbow side, +X, lifts away from
        # the arm) and moved standoff m out of the face; the arm hardware is built against the moved board
        self.yaw = math.radians(yaw_deg)
        self.dy = -standoff
        self.Rz = Matrix.Rotation(self.yaw, 3, "Z")
        hw = w / 2
        self.R = (hw * hw + sag * sag) / (2 * sag)
        self.tmax = math.asin(min(1.0, hw / self.R))
        t0 = math.asin(max(-1.0, min(1.0, (0 - cx) / (self.R - thick))))
        self.yF = (self.R - thick) * math.cos(t0) - self.R      # back surface through y = 0 at x = 0

    def xf(self, p):
        return self.Rz @ p + V((0, self.dy, 0))

    def pt(self, a, b, off=0.0):
        """a, b in [-1, 1]; off: along the outward normal from the FRONT surface (negative = inward)."""
        a, b = squircle(a, b, self.p)
        th = a * self.tmax
        r = self.R + off
        return self.xf(V((self.cx + r * math.sin(th), self.yF + self.R - r * math.cos(th), self.cz + b * self.h / 2)))

    def front(self, a, b):
        return self.pt(a, b, 0.0)

    def back(self, a, b):
        return self.pt(a, b, -self.thick)

    def uv(self, p):
        p = self.Rz.transposed() @ (p - V((0, self.dy, 0)))
        th = math.atan2(p.x - self.cx, (self.yF + self.R) - p.y)
        return (0.5 + 0.5 * th / self.tmax, 0.5 + (p.z - self.cz) / self.h)

    def normal(self, a, b):
        a, b = squircle(a, b, self.p)
        th = a * self.tmax
        return self.Rz @ V((math.sin(th), -math.cos(th), 0))

    def back_y_local(self, x):
        th = math.asin(max(-1.0, min(1.0, (x - self.cx) / (self.R - self.thick))))
        return self.yF + self.R - (self.R - self.thick) * math.cos(th)

    def back_y(self, x, z=0.0):
        """world y of the (moved) back surface at world x"""
        c, s_ = math.cos(self.yaw), math.sin(self.yaw)
        xl = x
        for _ in range(8):
            yl = self.back_y_local(xl)
            xw = xl * c - yl * s_
            xl += (x - xw) / max(c, 0.5)
        yl = self.back_y_local(xl)
        return xl * s_ + yl * c + self.dy


class RoundBoard:
    """Round shield: a spherical cap of sagitta `sag` over radius r - flange (0 = flat) plus a flat
    flange, centre (cx, cz); the back passes through the origin."""

    def __init__(self, r, sag, thick, cx, cz, flange=0.0):
        self.r, self.sag, self.thick, self.cx, self.cz, self.flange = r, sag, thick, cx, cz, flange
        rc = r - flange
        self.Rs = (rc * rc + sag * sag) / (2 * sag) if sag > 1e-6 else 0.0
        self.y0 = 0.0
        self.y0 = -self.back_y(0.0, 0.0)

    def height(self, rho):
        rc = self.r - self.flange
        if self.sag <= 1e-6 or rho >= rc:
            return 0.0
        return math.sqrt(self.Rs ** 2 - rho ** 2) - (self.Rs - self.sag)

    def front_rho(self, rho, ang):
        return V((self.cx + rho * math.cos(ang), self.y0 - self.height(rho), self.cz + rho * math.sin(ang)))

    def back_y(self, x, z=0.0):
        rho = math.hypot(x - self.cx, z - self.cz)
        return self.y0 - self.height(rho) + self.thick

    def uv(self, p):
        return (0.5 + (p.x - self.cx) / (2 * self.r), 0.5 + (p.z - self.cz) / (2 * self.r))


def _face_out(part, want, f0=0):
    s = sum(MH.newell([part.v[i] for i in f]).dot(want) for f in part.f[f0:])
    if s < 0:
        part.f[f0:] = [tuple(reversed(f)) for f in part.f[f0:]]


def board_parts(name, B, face_cls, back_cls, nu=10, nv=8, nbu=6, nbv=6, rim_cls="k_bronze", rim_r=(0.0075, 0.0105), nrim=(10, 14), face_uvw=1.8):
    parts = []
    fp = Part(name + "_face", face_cls, sub=1, sharp=70)
    fp.uvw = face_uvw
    MH.surf(fp, B.front, [-1 + 2 * i / nu for i in range(nu + 1)], [-1 + 2 * j / nv for j in range(nv + 1)])
    fp.uv = [B.uv(v) for v in fp.v]
    _face_out(fp, V((0, -1, 0)))
    parts.append(fp)
    bp = Part(name + "_back", back_cls, sub=1, sharp=70)
    bp.uvw = 0.6
    MH.surf(bp, B.back, [-1 + 2 * i / nbu for i in range(nbu + 1)], [-1 + 2 * j / nbv for j in range(nbv + 1)])
    bp.uv = [B.uv(v) for v in bp.v]
    _face_out(bp, V((0, 1, 0)))
    parts.append(bp)
    rim = Part(name + "_rim", rim_cls, sub=1, sharp=60)
    rim.uvw = 0.8
    na, nb = nrim
    path = ([(-1 + 2 * i / na, -1.0) for i in range(na)] + [(1.0, -1 + 2 * j / nb) for j in range(nb)]
            + [(1 - 2 * i / na, 1.0) for i in range(na)] + [(-1.0, 1 - 2 * j / nb) for j in range(nb)])
    fr = []
    for k, (a, b) in enumerate(path):
        o = (B.front(a, b) + B.back(a, b)) / 2
        n = B.normal(a, b)
        a2, b2 = path[(k + 1) % len(path)]
        a0, b0 = path[k - 1]
        t = (B.front(a2, b2) - B.front(a0, b0)).normalized()
        out = t.cross(n).normalized()
        if out.dot(o - V((B.cx, o.y, B.cz))) < 0:
            out = -out
        fr.append((o, out, n))
    ro, rn = rim_r
    tube(rim, fr, lambda k: [(ro * math.cos(2 * math.pi * q / 4) - ro * 0.25, rn * math.sin(2 * math.pi * q / 4)) for q in range(4)], closed_path=True)
    parts.append(rim)
    return parts


def round_parts(name, B, face_cls, back_cls, n=28, rings_f=(0.0, 0.12, 0.3, 0.5, 0.68, 0.82, 0.92, 1.0), rim_cls="k_bronze",
                rim_r=(0.008, 0.011), face_uvw=1.8):
    parts = []
    rot = Matrix.Rotation(D(90), 3, "X")         # lathe axis (local Z) -> world -Y (out of the face)
    c = V((B.cx, B.y0, B.cz))
    fp = Part(name + "_face", face_cls, sub=1, sharp=70)
    fp.uvw = face_uvw
    lathe(fp, [(B.height(max(f * B.r, 1e-4)), max(f * B.r, 0.006)) for f in rings_f], n=n, c=c, R=rot, cap0=True, cap1=False)
    fp.uv = [B.uv(v) for v in fp.v]
    _face_out(fp, V((0, -1, 0)))
    parts.append(fp)
    bp = Part(name + "_back", back_cls, sub=1, sharp=70)
    bp.uvw = 0.6
    lathe(bp, [(B.height(max(f * B.r, 1e-4)) - B.thick, max(f * B.r, 0.006)) for f in (0.0, 0.35, 0.7, 1.0)], n=n // 2, c=c, R=rot, cap0=True, cap1=False)
    bp.uv = [B.uv(v) for v in bp.v]
    _face_out(bp, V((0, 1, 0)))
    parts.append(bp)
    rim = Part(name + "_rim", rim_cls, sub=1, sharp=60)
    rim.uvw = 0.8
    fr = []
    for k in range(n):
        a = 2 * math.pi * k / n
        fr.append((V((B.cx + B.r * math.cos(a), B.y0 + B.thick / 2, B.cz + B.r * math.sin(a))), V((math.cos(a), 0, math.sin(a))), V((0, -1, 0))))
    ro, rn = rim_r
    tube(rim, fr, lambda k: [(ro * math.cos(2 * math.pi * q / 4) - ro * 0.25, rn * math.sin(2 * math.pi * q / 4)) for q in range(4)], closed_path=True)
    parts.append(rim)
    return parts


def arm_hardware(name, B, handle="loop", strap_x=(0.07,), pad=(-0.06, 0.09), handle_cls="k_leather_dark"):
    """Back of a shield: a leather arm pad at the forearm contact, strap(s) round the forearm, and the
    hand hold at the measured grip point (GRIP_X, GRIP_Y): a leather loop or a wooden bar on brackets."""
    parts = []
    yb = B.back_y
    pd = Part(name + "_pad", "k_leather", sub=1, sharp=70)
    rot = Matrix.Rotation(D(90), 3, "Y")          # lathe axis (local Z) -> world X
    x0, x1 = pad
    y0p = max(yb(-x1 + (x1 - x0) * k / 10) for k in range(11)) - 0.001     # the pad's face follows the board's back
    lathe(pd, [(-x1, 0.6), (-x1 + 0.014, 0.95), (-x0 - 0.014, 0.95), (-x0, 0.6)], n=8, c=V((0, (y0p + 0.026) / 2, 0)), R=rot, ex=0.040,
          ey=max(0.0125, (0.026 - y0p) / 2 + 0.001))
    parts.append(pd)
    for i, xs in enumerate(strap_x):
        st = Part(f"{name}_strap{i}", "k_leather_dark", sub=1, sharp=70)
        y_in = yb(xs)
        ring_c = V((xs, (y_in + 0.130) / 2, 0))
        ry, rz = (0.130 - y_in) / 2, 0.056
        nq = 10
        sec = [(-0.016, 0.0), (0.016, 0.0), (0.016, 0.0042), (-0.016, 0.0042)]
        ids = [[st.add_v(ring_c + V((dx, -(ry + dr) * math.cos(2 * math.pi * q / nq), (rz + dr) * math.sin(2 * math.pi * q / nq))), (k / 4, q / nq))
                for q in range(nq)] for k, (dx, dr) in enumerate(sec)]
        for k in range(4):
            a, b_ = ids[k], ids[(k + 1) % 4]
            for q in range(nq):
                f = (a[q], a[(q + 1) % nq], b_[(q + 1) % nq], b_[q])
                pts = [st.v[x] for x in f]
                fc = sum(pts, V()) / 4
                qa = 2 * math.pi * (q + 0.5) / nq
                mid = ring_c + V((0, -(ry + 0.0021) * math.cos(qa), (rz + 0.0021) * math.sin(qa)))
                if MH.newell(pts).dot(fc - mid) < 0:
                    f = tuple(reversed(f))
                st.f.append(f)
        parts.append(st)
        parts.append(rivet_heads(f"{name}_strivet{i}", "k_bronze", [(V((xs, y_in - 0.0005, zz)), V((0, 1, 0))) for zz in (-0.05, 0.05)], r=0.0045))
    if handle == "bar":
        hb = Part(name + "_bar", "k_oak", sub=1, sharp=60)
        hb.uvw = 1.2
        lathe(hb, [(-0.070, 0.0125), (-0.062, 0.0140), (0.062, 0.0140), (0.070, 0.0125)], n=8, c=V((GRIP_X, GRIP_Y, 0)))
        parts.append(hb)
        br = Part(name + "_brackets", "k_iron_dark", sub=1, sharp=50)
        for zz in (-0.078, 0.078):
            pts = MH.catmull([V((GRIP_X, yb(GRIP_X, zz) - 0.002, zz * 1.06)), V((GRIP_X, (yb(GRIP_X, zz) + GRIP_Y) / 2, zz * 1.04)), V((GRIP_X, GRIP_Y + 0.002, zz * 0.9))], 6)
            tube(br, axis_frames(pts, side=V((1, 0, 0))), lambda k: [(0.010, 0.003), (-0.010, 0.003), (-0.010, -0.003), (0.010, -0.003)], cap0=True, cap1=True)
        parts.append(br)
        parts.append(rivet_heads(name + "_brrivets", "k_iron", [(V((GRIP_X, yb(GRIP_X, zz) - 0.0025, zz * 1.06)), V((0, 1, 0))) for zz in (-0.078, 0.078)], r=0.005))
    else:
        hl = Part(name + "_loop", handle_cls, sub=1, sharp=70)
        hl.uvw = 1.2
        pts = [V((GRIP_X, yb(GRIP_X, -0.085) + 0.002, -0.085)), V((GRIP_X, GRIP_Y * 0.55, -0.080)), V((GRIP_X, GRIP_Y + 0.004, -0.045)),
               V((GRIP_X, GRIP_Y + 0.007, 0.0)), V((GRIP_X, GRIP_Y + 0.004, 0.045)), V((GRIP_X, GRIP_Y * 0.55, 0.080)), V((GRIP_X, yb(GRIP_X, 0.085) + 0.002, 0.085))]
        tube(hl, axis_frames(MH.catmull(pts, 11), side=V((1, 0, 0))),
             lambda k: [(0.011 * math.cos(2 * math.pi * q / 5), 0.0065 * math.sin(2 * math.pi * q / 5)) for q in range(5)], cap0=True, cap1=True)
        parts.append(hl)
        parts.append(rivet_heads(name + "_lprivets", "k_bronze", [(V((GRIP_X, yb(GRIP_X, zz) - 0.0005, zz)), V((0, 1, 0))) for zz in (-0.095, 0.095)], r=0.0045))
    return parts


@piece("scutum", kind="shield", budget=1200, shield_ids=["scutum"], users=["murmillo", "secutor", "provocator", "player"], seed=41.0,
       note="tall curved rectangular shield, bronze boss and rim binding, spina, battens and a wooden hand bar behind",
       variants=["red_wings", "blue_bolts", "ochre_border", "oxblood"], default_variant="red_wings",
       variant_users={"red_wings": ["murmillo"], "blue_bolts": ["secutor"], "ochre_border": ["provocator (runtime may scale y 0.85: 'shorter')"], "oxblood": ["player's first shield"]})
def build_scutum():
    B = CurvedBoard(0.66, 1.02, 0.10, 0.013, cx=0.0, cz=-0.05, p=14.0, yaw_deg=-12.0, standoff=0.015)
    parts = board_parts("scutum", B, "k_paint", "k_wood_back", nu=10, nv=9, nbu=5, nbv=6, rim_r=(0.0075, 0.0105), nrim=(8, 11))
    # spina: a raised rib down the middle, painted with the face, broken by the boss
    for seg, (b0, b1) in enumerate(((-0.95, -0.25), (0.25, 0.95))):
        sp = Part(f"scutum_spina{seg}", "k_paint", sub=1, sharp=60)
        sp.uvw = 1.8
        pts = [B.front(0, b0 + (b1 - b0) * s) for s in (0, 0.25, 0.5, 0.75, 1)]
        fr = [(p, V((1, 0, 0)), V((0, -1, 0))) for p in pts]
        def ssec(k, n_=len(pts), seg=seg):
            s = k / (n_ - 1)
            far = (1 - s) if seg == 0 else s          # the rim end tapers
            w = 0.016 * (1 - 0.45 * far)
            return [(w, 0.0008), (w * 0.5, -0.0065), (-w * 0.5, -0.0065), (-w, 0.0008)]
        tube(sp, fr, ssec, cap0=True, cap1=True)
        sp.uv = [B.uv(v) for v in sp.v]
        parts.append(sp)
    bc = B.front(0, 0)
    pl = Part("scutum_bossplate", "k_bronze", sub=1, sharp=70)
    pl.uvw = 1.4
    sq = 0.115
    def Pp(a, b):
        aa, bb = squircle(a, b, 3.5)
        x = B.cx + aa * sq
        th = math.asin(max(-1, min(1, (x - B.cx) / B.R)))
        return B.xf(V((B.cx + (B.R + 0.0012) * math.sin(th), B.yF + B.R - (B.R + 0.0012) * math.cos(th), B.cz + bb * sq)))
    MH.surf(pl, Pp, [-1 + 2 * i / 4 for i in range(5)], [-1 + 2 * j / 4 for j in range(5)])
    _face_out(pl, V((0, -1, 0)))
    parts.append(pl)
    dm = Part("scutum_boss", "k_bronze_gilt", sub=2, sharp=50)
    dm.crease = 60
    rot = Matrix.Rotation(D(90), 3, "X")
    dprof = [(0.0, 0.080), (0.006, 0.078), (0.014, 0.073), (0.032, 0.063), (0.049, 0.042), (0.058, 0.020), (0.061, 0.004)]
    lathe(dm, dprof, n=12, c=bc + B.Rz @ V((0, -0.0035, 0)), R=B.Rz @ rot, cap0=False, cap1=True)
    parts.append(dm)
    rv = [(Pp(a, b) + B.Rz @ V((0, -0.0035, 0)), B.Rz @ V((0, -1, 0))) for a, b in ((-0.86, -0.86), (0.86, -0.86), (-0.86, 0.86), (0.86, 0.86), (0, -0.92), (0, 0.92), (-0.92, 0), (0.92, 0))]
    parts.append(rivet_heads("scutum_bossrivets", "k_bronze", rv, r=0.0055))
    for i, bz in enumerate((-0.62, 0.55)):
        bt = Part(f"scutum_batten{i}", "k_oak", sub=1, sharp=60)
        bt.uvw = 0.5
        aa = [-0.9 + 1.8 * k / 4 for k in range(5)]
        fr = [(B.back(a, bz), V((0, 0, 1)), -B.normal(a, bz)) for a in aa]
        tube(bt, fr, lambda k: [(0.022, -0.001), (0.022, 0.011), (-0.022, 0.011), (-0.022, -0.001)], cap0=True, cap1=True)
        parts.append(bt)
    parts += arm_hardware("scutum", B, handle="bar", strap_x=(0.07,), pad=(-0.07, 0.10))
    meta = {"B": B, "board": {"w": B.w, "h": B.h, "sagitta_m": 0.10, "thickness_m": B.thick}, "board_centre": V((B.cx, 0, B.cz)), "boss": bc,
            "close": [bc + V((0, -0.05, 0)), V((GRIP_X, GRIP_Y, 0))]}
    return parts, meta


@piece("parmula", kind="shield", budget=800, shield_ids=["parmula"], users=["thraex", "player (purchase)"], seed=42.0,
       note="small curved rectangular shield, green, bronze rim binding and boss; leather hand loop",
       variants=["green"], default_variant="green", variant_users={"green": ["thraex"]})
def build_parmula():
    B = CurvedBoard(0.50, 0.56, 0.045, 0.012, cx=-0.03, cz=-0.01, p=9.0, yaw_deg=-12.0, standoff=0.015)
    parts = board_parts("parmula", B, "k_paint", "k_wood_back", nu=7, nv=7, nbu=3, nbv=3, rim_r=(0.0075, 0.0100), nrim=(6, 7))
    bc = B.front(0, 0)
    dm = Part("parmula_boss", "k_bronze", sub=2, sharp=50)
    dm.crease = 60
    rot = Matrix.Rotation(D(90), 3, "X")
    lathe(dm, [(0.0, 0.058), (0.005, 0.054), (0.016, 0.046), (0.030, 0.031), (0.038, 0.004)], n=12, c=bc + B.Rz @ V((0, -0.001, 0)), R=B.Rz @ rot, cap0=False, cap1=True)
    parts.append(dm)
    parts.append(rivet_heads("parmula_bossrivets", "k_bronze", [(bc + B.Rz @ V((0.051 * math.cos(a), -0.004, 0.051 * math.sin(a))), B.Rz @ V((0, -1, 0))) for a in [D(45 + 90 * k) for k in range(4)]], r=0.0045))
    parts += arm_hardware("parmula", B, handle="loop", strap_x=(0.07,), pad=(-0.05, 0.10))
    meta = {"B": B, "board": {"w": B.w, "h": B.h, "sagitta_m": 0.045, "thickness_m": B.thick}, "board_centre": V((B.cx, 0, B.cz)), "boss": bc,
            "close": [bc + V((0, -0.04, 0)), V((GRIP_X, GRIP_Y, 0))]}
    return parts, meta


@piece("round_bronze", kind="shield", budget=800, shield_ids=["parmula"], users=["hoplomachus"], seed=43.0,
       note="small round convex bronze-faced shield (0.45 m), embossed concentric ridges, rolled rim; wood and leather behind")
def build_round_bronze():
    B = RoundBoard(0.225, 0.040, 0.012, cx=-0.02, cz=0.0, flange=0.030)
    parts = round_parts("round", B, "k_bronze", "k_wood_back", n=18, rings_f=(0.0, 0.18, 0.38, 0.58, 0.76, 0.87, 1.0))
    for i, f in enumerate((0.40, 0.84, 0.905)):
        bd = Part(f"round_ridge{i}", "k_bronze", sub=1, sharp=60, high_only=True)
        rho = f * B.r
        fr = []
        for k in range(26):
            a = 2 * math.pi * k / 26
            tng = V((-math.sin(a), 0, math.cos(a)))
            radial = (B.front_rho(rho + 0.002, a) - B.front_rho(rho - 0.002, a)).normalized()
            nrm = radial.cross(tng).normalized()
            if nrm.y > 0:
                nrm = -nrm
            fr.append((B.front_rho(rho, a), radial, nrm))
        hh = 0.0035 if i != 0 else 0.0028
        tube(bd, fr, lambda k, hh=hh: [(0.0045, -0.001), (0.0018, hh), (-0.0018, hh), (-0.0045, -0.001)], closed_path=True)
        parts.append(bd)
    om = Part("round_omphalos", "k_bronze_gilt", sub=2, sharp=50)
    rot = Matrix.Rotation(D(90), 3, "X")
    c0 = B.front_rho(0.0, 0.0)
    lathe(om, [(0.0, 0.040), (0.008, 0.036), (0.019, 0.024), (0.026, 0.002)], n=12, c=c0 + V((0, 0.002, 0)), R=rot, cap0=False, cap1=True)
    parts.append(om)
    hb = Part("round_studs", "k_bronze", sub=0, high_only=True)
    MH.rivets(hb, [(B.front_rho(0.62 * B.r, 2 * math.pi * k / 18 + 0.1), V((0, -1, 0))) for k in range(18)], r=0.0040, h=0.5)
    parts.append(hb)
    parts += arm_hardware("round", B, handle="loop", strap_x=(0.06,), pad=(-0.05, 0.09))
    meta = {"B": B, "board": {"diameter": 0.45, "sagitta_m": 0.040, "thickness_m": B.thick}, "board_centre": V((B.cx, 0, B.cz)), "boss": c0,
            "close": [c0 + V((0.09, -0.05, 0.06)), V((GRIP_X, GRIP_Y, 0))]}
    return parts, meta


@piece("cavalry", kind="shield", budget=800, shield_ids=["parmula"], users=["eques"], seed=44.0,
       note="parma equestris: flat round 0.60 m, white hide face, red leather rim, small bronze boss")
def build_cavalry():
    B = RoundBoard(0.30, 0.0, 0.012, cx=-0.03, cz=0.0)
    parts = round_parts("cavalry", B, "k_hide", "k_wood_back", n=20, rings_f=(0.0, 0.45, 0.80, 1.0),
                        rim_cls="k_leather_red", rim_r=(0.016, 0.0115))
    st = Part("cavalry_stitch", "k_leather_red", sub=0, high_only=True)
    MH.rivets(st, [(B.front_rho(0.935 * B.r, 2 * math.pi * k / 48), V((0, -1, 0))) for k in range(48)], r=0.0022, h=0.6)
    parts.append(st)
    rr = Part("cavalry_redring", "k_leather_red", sub=1, sharp=70, high_only=True)
    fr = [(B.front_rho(0.865 * B.r, 2 * math.pi * k / 28) + V((0, -0.0004, 0)), V((math.cos(2 * math.pi * k / 28), 0, math.sin(2 * math.pi * k / 28))), V((0, -1, 0)))
          for k in range(28)]
    tube(rr, fr, lambda k: [(0.010, 0.0), (0.0, 0.0012), (-0.010, 0.0), (0.0, -0.0004)], closed_path=True)
    parts.append(rr)
    dm = Part("cavalry_boss", "k_bronze", sub=2, sharp=50)
    rot = Matrix.Rotation(D(90), 3, "X")
    c0 = B.front_rho(0.0, 0.0)
    lathe(dm, [(0.0, 0.052), (0.006, 0.047), (0.020, 0.036), (0.031, 0.016), (0.034, 0.002)], n=12, c=c0 + V((0, 0.001, 0)), R=rot, cap0=False, cap1=True)
    parts.append(dm)
    parts.append(rivet_heads("cavalry_rivets", "k_bronze", [(c0 + V((0.045 * math.cos(a), -0.003, 0.045 * math.sin(a))), V((0, -1, 0))) for a in [D(90 * k) for k in range(4)]], r=0.004))
    parts += arm_hardware("cavalry", B, handle="loop", strap_x=(0.07,), pad=(-0.05, 0.10))
    meta = {"B": B, "board": {"diameter": 0.60, "sagitta_m": 0.0, "thickness_m": B.thick}, "board_centre": V((B.cx, 0, B.cz)), "boss": c0,
            "close": [c0 + V((0.16, -0.06, 0.10)), V((GRIP_X, GRIP_Y, 0))]}
    return parts, meta


@piece("practice_board", kind="shield", budget=800, shield_ids=[], users=["paegniarius (visual only; weapons.js gives him no shield)"], seed=45.0,
       note="small plain wooden practice board: three oak planks, two battens, rawhide edge, leather hand loop; no metal")
def build_practice_board():
    B = CurvedBoard(0.40, 0.50, 0.012, 0.016, cx=-0.03, cz=0.0, p=7.0)
    parts = board_parts("practice", B, "k_planks", "k_wood_back", nu=6, nv=6, nbu=3, nbv=3, rim_cls="k_leather", rim_r=(0.0055, 0.0100), nrim=(6, 7))
    for i, bz in enumerate((-0.55, 0.55)):
        bt = Part(f"practice_batten{i}", "k_oak", sub=1, sharp=60)
        aa = [-0.88 + 1.76 * k / 4 for k in range(5)]
        tube(bt, [(B.back(a, bz), V((0, 0, 1)), V((0, 1, 0))) for a in aa],
             lambda k: [(0.020, -0.001), (0.020, 0.012), (-0.020, 0.012), (-0.020, -0.001)], cap0=True, cap1=True)
        parts.append(bt)
    pegs = [(B.front(a, bz) + V((0, -0.0005, 0)), V((0, -1, 0))) for bz in (-0.55, 0.55) for a in (-0.66, 0.0, 0.66)]
    parts.append(rivet_heads("practice_pegs", "k_oak", pegs, r=0.0050, h=0.35))
    parts += arm_hardware("practice", B, handle="loop", strap_x=(0.07,), pad=(-0.05, 0.09), handle_cls="k_leather")
    meta = {"B": B, "board": {"w": B.w, "h": B.h, "sagitta_m": 0.012, "thickness_m": B.thick}, "board_centre": V((B.cx, 0, B.cz)), "boss": B.front(0, 0),
            "close": [B.front(0.4, 0.4) + V((0, -0.1, 0)), V((GRIP_X, GRIP_Y, 0))]}
    return parts, meta


# ================================================================================================
# the two existing Meshy swords, rebuilt: real hilt proportions, the kit's blade steel, no emissive
# ================================================================================================
# Source landmarks (source units along the blade axis, measured by slicing the files; the spatha file
# has its pommel at +Y -- it is flipped end for end first). zones: (src_lo, src_hi, dst_lo, dst_hi,
# scale_x, scale_y) -- the cross-section scale per zone; dst in metres, grip centre at 0.
IMPORTED = {
    "gladius": {"src": "assets/props/gladius_ornate.glb", "flip": False, "zones": [
        (-0.960, -0.785, -0.0975, -0.0475, 0.30, 0.24),       # ball pommel (18 cm wide in the file -> 5.4 cm)
        (-0.785, -0.300, -0.0475, 0.0475, 0.240, 0.240),      # cord grip (14 -> 3.4 cm, 48 -> 9.5 cm long)
        (-0.300, -0.205, 0.0475, 0.0715, 0.235, 0.33),        # cross-guard (49 cm -> 11.5 cm)
        (-0.205, 0.960, 0.0715, 0.6315, 0.487, 0.487)]},      # blade 0.56 m
    "spatha": {"src": "assets/props/spatha_ornate.glb", "flip": True, "source_zones": (2,), "zones": [
        (-0.960, -0.805, -0.1025, -0.0475, 0.50, 0.50),       # pommel
        (-0.805, -0.370, -0.0475, 0.0475, 0.53, 0.53),        # grip
        (-0.370, -0.275, 0.0475, 0.0695, 0.33, 0.50),         # curved quillons (36 cm -> 12 cm)
        (-0.275, 0.960, 0.0695, 0.8495, 0.64, 0.64)]},        # blade 0.78 m
}


def remap_point(z, zones):
    for i, (s0, s1, d0, d1, sx, sy) in enumerate(zones):
        if z <= s1 or i == len(zones) - 1:
            t = (z - s0) / (s1 - s0)
            return d0 + (d1 - d0) * t, sx, sy, i
    return z, 1, 1, len(zones) - 1


@piece("gladius", kind="sword", budget=800, weapon_ids=["gladius", "dimachaerus"],
       users=["murmillo", "secutor", "provocator", "crupellarius", "hoplomachus (phase two)", "eques (on foot)", "dimachaerus (both hands)", "player"],
       grime_z=[(-0.06, 0.06)], seed=1.0, variants=["ornate", "plain"], default_variant="ornate",
       variant_users={"ornate": ["murmillo", "secutor", "provocator", "dimachaerus", "player"], "plain": ["crupellarius", "hoplomachus", "eques", "trainees"]},
       source="assets/props/gladius_ornate.glb",
       note="rebuilt from gladius_ornate.glb: hilt re-proportioned (the file's hilt was 37 % of its length; the fist sat on the pommel), "
            "decimated with the detail baked, blade in the kit steel, emissive dropped; 'plain' = leather grip, iron guard and pommel")
def build_gladius():
    return None


@piece("spatha", kind="sword", budget=800, weapon_ids=["spatha"], users=["player (purchase)"], grime_z=[(-0.06, 0.06)], seed=2.0,
       source="assets/props/spatha_ornate.glb",
       note="rebuilt from spatha_ornate.glb: the file is upside down (pommel at +Y; the game held it by the blade), flipped; hilt "
            "re-proportioned, quillons narrowed (gilded, from the source), leather grip and iron pommel (the source's were white), the dark 'scabbard' texture at the blade tip replaced by the kit steel, emissive dropped")
def build_spatha():
    return None


def import_source(name):
    """The source sword, flipped / remapped to real proportions, as the HIGH mesh with zone materials."""
    d = IMPORTED[name]
    objs = BH.import_glb(GAME / d["src"])
    hi = BH.join_meshes(objs, name + "_src")
    me = hi.data
    zone_of_v = []
    for v in me.vertices:
        x, y, z = v.co
        if d["flip"]:
            y, z = -y, -z
        nz, sx, sy, zi = remap_point(z, d["zones"])
        v.co = V((x * sx, y * sy, nz))
        zone_of_v.append(zi)
    me.update()
    # zone per face (majority of its vertices) -> material slots: 0 source, 1 blade steel, 2 grip, 3 fittings
    src_mat = me.materials[0]
    MH.CLASSES["src"] = {"kind": "src", "base": 0x808080, "rough": 0.5}
    MH._MATS["src"] = src_mat
    for cls in ("k_steel", "k_leather_dark", "k_iron"):
        me.materials.append(MH.class_material(cls))
    face_zone = []
    for p in me.polygons:
        zs = [zone_of_v[i] for i in p.vertices]
        face_zone.append(max(set(zs), key=zs.count))
    return hi, face_zone


def prep_source_material(mat):
    """Rebuild the imported Principled for the emission bake: ALB = base-colour texture, MR = its
    metal/rough texture; the normal map stays connected (baked into the new tangent normal)."""
    nt = mat.node_tree
    bs = BH.find_bsdf(mat)
    tb = BH.tex_feeding(bs.inputs["Base Color"])
    tm = BH.tex_feeding(bs.inputs["Metallic"]) or BH.tex_feeding(bs.inputs["Roughness"])
    for l in list(bs.inputs["Emission Color"].links):
        nt.links.remove(l)
    for l in list(bs.inputs["Base Color"].links):
        nt.links.remove(l)
    alb = N(nt, "NodeReroute", label="ALB")
    nt.links.new(tb.outputs["Color"], alb.inputs[0])
    cmb = N(nt, "ShaderNodeCombineColor")
    cmb.inputs[0].default_value = 1.0
    if tm is not None:
        sep = N(nt, "ShaderNodeSeparateColor")
        nt.links.new(tm.outputs["Color"], sep.inputs[0])
        nt.links.new(sep.outputs["Green"], cmb.inputs[1])
        nt.links.new(sep.outputs["Blue"], cmb.inputs[2])
    else:
        cmb.inputs[1].default_value, cmb.inputs[2].default_value = 0.4, 1.0
    mr = N(nt, "NodeReroute", label="MR")
    nt.links.new(cmb.outputs[0], mr.inputs[0])
    bs.inputs["Emission Strength"].default_value = 1.0
    bs.inputs["Base Color"].default_value = (0, 0, 0, 1)


def set_zone_materials(hi, face_zone, variant):
    """slot per face: blade -> kit steel; hilt -> the source texture (ornate) or plain kit materials."""
    keep = IMPORTED[hi.name.replace("_src", "")].get("source_zones", (0, 1, 2))     # zones that keep the source texture
    for p, z in zip(hi.data.polygons, face_zone):
        if z == 3:
            p.material_index = 1
        elif variant == "plain" or z not in keep:
            p.material_index = 2 if z == 1 else 3
        else:
            p.material_index = 0


def build_imported_low(name, hi, budget):
    lo = hi.copy()
    lo.data = hi.data.copy()
    lo.name = name
    bpy.context.scene.collection.objects.link(lo)
    BH.weld(lo, 2e-4)
    lo.data.materials.clear()
    m = lo.modifiers.new("dec", "DECIMATE")
    m.decimate_type = "COLLAPSE"
    n0 = tris(lo)
    m.ratio = min(1.0, (budget * 0.96) / max(n0, 1))
    m.use_collapse_triangulate = True
    MH.apply_mods(lo)
    bm = bmesh.new()
    bm.from_mesh(lo.data)
    bmesh.ops.triangulate(bm, faces=bm.faces, quad_method="BEAUTY", ngon_method="BEAUTY")
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(55):
            e.smooth = False
    bm.to_mesh(lo.data)
    bm.free()
    attr = lo.data.attributes.new("uvw", "FLOAT", "FACE")
    for p in lo.data.polygons:
        c = p.center
        attr.data[p.index].value = 1.6 if c.z < 0.08 else 1.0      # the hilt gets more texels
    log(f"{name}: source {n0} tris -> low {tris(lo)}")
    return lo


# ================================================================================================
# pipeline
# ================================================================================================
def tris(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def make_low_high(name):
    MH._MATS.clear()
    parts, meta = PIECES[name]["build"]()
    lows = [mk_object(p, False) for p in parts if not p.high_only]
    low = MH.join(lows, name)
    bm = bmesh.new()
    bm.from_mesh(low.data)
    bmesh.ops.triangulate(bm, faces=bm.faces, quad_method="BEAUTY", ngon_method="BEAUTY")
    bm.to_mesh(low.data)
    bm.free()
    highs = [mk_object(p, True) for p in parts if not getattr(p, "low_only", False)]
    high = MH.join(highs, name + "_high")
    log(name, "parts:", ", ".join(f"{p.name}" for p in parts))
    return low, high, meta


def cmd_low(args):
    name, out = args[0], args[1]
    BH.reset()
    if PIECES[name].get("source"):
        hi, fz = import_source(name)
        low = build_imported_low(name, hi, PIECES[name]["budget"])
        bpy.data.objects.remove(hi)
        meta = {}
    else:
        low, high, meta = make_low_high(name)
        bpy.data.objects.remove(high)
    log(name, "low tris", tris(low))
    render_sheet([low], Path(out), meta, size=384)


def uv_layout(low):
    while low.data.uv_layers:
        low.data.uv_layers.remove(low.data.uv_layers[0])
    low.data.uv_layers.new(name="UVMap")
    bpy.ops.object.select_all(action="DESELECT")
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(55), island_margin=0.004, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")
    me = low.data
    w = me.attributes.get("uvw")
    if w is not None:
        uvl = me.uv_layers.active.data
        for p in me.polygons:
            s = w.data[p.index].value
            if abs(s - 1.0) < 1e-6:
                continue
            for li in p.loop_indices:
                u = uvl[li].uv
                uvl[li].uv = (0.5 + (u[0] - 0.5) * s, 0.5 + (u[1] - 0.5) * s)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(margin=0.004, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")
    if w is not None:
        me.attributes.remove(me.attributes["uvw"])


def bake_maps(low, high, tag, keys, ext):
    """Bake `keys` (normal / basecolor / mr) from high onto low at BAKE, halve to TEX. Returns images."""
    imgs = {}
    for key in keys:
        im = bpy.data.images.new(f"{tag}_{key}", BAKE, BAKE, alpha=False)
        if key != "basecolor":
            im.colorspace_settings.name = "Non-Color"
        imgs[key] = im
    mat = low.data.materials[0]
    nt = mat.node_tree
    tn = nt.nodes.new("ShaderNodeTexImage")
    bpy.ops.object.select_all(action="DESELECT")
    high.select_set(True)
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    for key in keys:
        typ, route = {"normal": ("NORMAL", "ALB"), "basecolor": ("EMIT", "ALB"), "mr": ("EMIT", "MR")}[key]
        MH.route_emission(route)
        tn.image = imgs[key]
        nt.nodes.active = tn
        kw = dict(type=typ, use_selected_to_active=True, cage_extrusion=ext, max_ray_distance=ext * 2.2, margin=8)
        if typ == "NORMAL":
            kw.update(normal_space="TANGENT")
        bpy.ops.object.bake(**kw)
        imgs[key].scale(TEX, TEX)
        log(f"{tag}: baked {key}")
    nt.nodes.remove(tn)
    WORK.mkdir(parents=True, exist_ok=True)
    for im in imgs.values():
        im.filepath_raw = str((WORK / f"{im.name}.png").resolve())
        im.file_format = "PNG"
        im.save()
    return imgs


def save_webp(img, dst):
    img.filepath_raw = str(Path(dst).resolve())
    img.file_format = "WEBP"
    img.save(quality=82)


def piece_ctx(spec, variant):
    ctx = {"grime_z": spec.get("grime_z"), "single_edge": spec.get("single_edge", False), "no_puv": bool(spec.get("source"))}
    if variant and spec["kind"] == "shield":
        p = WORK / f"blazon_{spec['name']}_{variant}.png"
        if not p.exists():
            raise SystemExit(f"missing {p}: run `python tools/cast/build_kit.py blazons` first")
        ctx["blazon"] = bpy.data.images.load(str(p), check_existing=True)
        g = WORK / f"blazon_{spec['name']}_{variant}_metal.png"
        if g.exists():
            im = bpy.data.images.load(str(g), check_existing=True)
            im.colorspace_settings.name = "Non-Color"
            ctx["gold"] = im
    return ctx


def build_piece(name):
    spec = PIECES[name]
    if spec["kind"] == "net":
        return build_net(name)
    BH.reset()
    sc = bpy.context.scene
    variants = spec.get("variants") or [None]
    if spec.get("source"):
        hi, face_zone = import_source(name)
        prep_source_material(hi.data.materials[0])
        low = build_imported_low(name, hi, spec["budget"])
        high, meta = hi, imported_meta(name)
        set_zone_materials(high, face_zone, variants[0])
    else:
        low, high, meta = make_low_high(name)
    t = tris(low)
    log(f"{name}: low {t} tris, high {tris(high)} tris")
    if t > spec["budget"]:
        raise SystemExit(f"{name}: {t} triangles > budget {spec['budget']}")
    build_kit_shaders(spec.get("seed", 0.0), piece_ctx(spec, variants[0]))
    uv_layout(low)
    BH.bake_setup(sc)
    sc.cycles.samples = 24
    low.data.materials.clear()
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    low.data.materials.append(mat)
    ext = spec.get("cage", 0.004 if spec["kind"] in ("sword", "polearm", "heavy") else 0.006)
    imgs = bake_maps(low, high, name, ["normal", "basecolor", "mr"], ext)
    OUT.mkdir(parents=True, exist_ok=True)
    var_rec = {}
    if variants[0]:
        var_rec[variants[0]] = {"baseColor": "(embedded)", "metallicRoughness": "(embedded)"}
    for v in variants[1:]:
        if spec.get("source"):
            set_zone_materials(high, face_zone, v)
        build_kit_shaders(spec.get("seed", 0.0), piece_ctx(spec, v))
        vi = bake_maps(low, high, f"{name}__{v}", ["basecolor", "mr"], ext)
        files = {}
        for key, gl in (("basecolor", "baseColor"), ("mr", "metallicRoughness")):
            dst = OUT / f"{name}__{v}_{key}.webp"
            save_webp(vi[key], dst)
            files[gl] = f"assets/props/kit/{dst.name}"
        var_rec[v] = files
    # final material: base colour + normal + metallicRoughness (G rough, B metal); no emissive
    nt = mat.node_tree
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
    for o in list(bpy.data.objects):
        if o != low:
            bpy.data.objects.remove(o)
    rec = export_piece(name, low, meta, spec, t)
    rec["variants"] = var_rec or None
    if variants[0]:
        rec["default_variant"] = spec.get("default_variant", variants[0])
        rec["variant_users"] = spec.get("variant_users")
    merge_kit({"pieces": {name: rec}})
    turntable(name)
    return rec


def imported_meta(name):
    d = IMPORTED[name]
    z = d["zones"]
    tip_z = z[-1][3]
    return {"pommel_bottom": z[0][2], "guard_bottom": z[2][2], "guard_top": z[2][3], "tip": V((0, 0, tip_z)),
            "base": V((0, 0, z[2][3] + 0.01)), "blade_len": z[-1][3] - z[-1][2], "close": [V((0, 0, 0.02)), V((0, 0, tip_z - 0.08))]}


def export_piece(name, low, meta, spec, t):
    empties = []
    for key in ("tip", "base"):
        if meta.get(key) is not None:
            e = bpy.data.objects.new(key, None)
            bpy.context.scene.collection.objects.link(e)
            e.parent = low
            e.location = meta[key]
            empties.append(e)
    bpy.ops.object.select_all(action="DESELECT")
    low.select_set(True)
    for e in empties:
        e.select_set(True)
    bpy.context.view_layer.objects.active = low
    dst = OUT / f"{name}.glb"
    OUT.mkdir(parents=True, exist_ok=True)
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
    lo, hi = b2g(mn), b2g(mx)
    bmin = [round(min(lo[i], hi[i]), 4) for i in range(3)]
    bmax = [round(max(lo[i], hi[i]), 4) for i in range(3)]
    G = lambda v: rnd(b2g(v)) if v is not None else None
    rec = {"file": f"assets/props/kit/{name}.glb", "triangles": t, "kb": round(dst.stat().st_size / 1024, 1),
           "made_with": "blender-procedural", "generator": "tools/cast/model_kit.py", "kind": spec["kind"],
           "note": spec.get("note"), "source": spec.get("source"),
           "weapon_ids": spec.get("weapon_ids"), "shield_ids": spec.get("shield_ids"), "users": spec.get("users"),
           "textures": {"baseColor": TEX, "normal": TEX, "metallicRoughness": TEX, "format": "WebP q82 embedded"},
           "material": "one MeshStandardMaterial: baseColor + normal + metallicRoughness (G rough, B metal), no emissive, doubleSided",
           "bbox_m": {"min": bmin, "max": bmax}}
    if spec["kind"] in ("sword", "polearm", "heavy"):
        rec["length_m"] = round(bmax[1] - bmin[1], 4)
        rec["grip"] = {"origin": [0, 0, 0], "axis": "+Y toward the point, +X = edge (toward the fingertips), +Z = the flat",
                       "fist": "fist centre at the origin; drop into the hand grip frame with no offset"}
        rec["tip"], rec["base"] = G(meta.get("tip")), G(meta.get("base"))
        rec["tip_from_grip_m"] = round(meta["tip"].length, 4) if meta.get("tip") is not None else None
        for k in ("guard_bottom", "guard_top", "pommel_bottom"):
            if k in meta:
                rec[k + "_y_m"] = round(meta[k], 4)
        if "guard_bottom" in meta:
            rec["fist_under_guard_m"] = round(meta["guard_bottom"], 4)
        if meta.get("blade_len"):
            rec["blade_len_m"] = round(meta["blade_len"], 4)
        if meta.get("butt") is not None:
            rec["butt"] = G(meta["butt"])
            rec["butt_behind_grip_m"] = round(-meta["butt"].z, 4)
            rec["shaft_line"] = {"point": [0, 0, 0], "dir": [0, 1, 0], "radius_m": meta.get("shaft_r"),
                                 "note": "the shaft is the local Y axis through the origin: pull the other hand onto it"}
            fh = meta.get("front_hand")
            if fh:
                rec["hands"] = {"rear_right": {"point": [0, 0, 0]},
                                "front_left": {"range_along_y_m": [fh[0], fh[1]], "typical_y_m": fh[2], "point_typical": [0, fh[2], 0],
                                               "note": "the left grip frame's origin goes ONTO the shaft line at y in range; its +Y along the shaft"}}
            if meta.get("left_hand"):
                lh = meta["left_hand"]
                rec["hands"] = {"right": {"point": [0, 0, 0]},
                                "left": {"range_along_y_m": [lh[0], lh[1]], "typical_y_m": lh[2], "point_typical": [0, lh[2], 0],
                                         "note": "two-handed: left fist UNDER the right on the haft"}}
        for k in ("edges", "tines", "edge_ends"):
            if meta.get(k):
                rec[k] = [G(p) for p in meta[k]]
        if meta.get("head_centre") is not None:
            rec["head_centre"] = G(meta["head_centre"])
    if spec["kind"] == "arm":
        rec["tip"], rec["base"] = G(meta.get("tip")), G(meta.get("base"))
        rec["edge_ends"] = [G(p) for p in meta["edge_ends"]]
        rec["tube"] = meta["tube"]
        rec["length_m"] = round(bmax[1] - bmin[1], 4)
    if spec["kind"] == "shield":
        rec["board"] = meta["board"]
        rec["board_centre"] = G(meta["board_centre"])
        rec["boss"] = G(meta["boss"])
        rec["grip_bar"] = {"centre": G(V((GRIP_X, GRIP_Y, 0))), "axis": [0, 1, 0], "length_m": 0.13 if name == "scutum" else 0.10,
                           "kind": "wooden bar on iron brackets" if name == "scutum" else "leather hand loop",
                           "note": "the left fist closes on it with its knuckle line (grip frame +Y) along the bar; per-body offsets in bodies.<slug>.left_grip_in_shield_frame_m"}
        rec["arm_strap_x_m"] = 0.07 if name != "round_bronze" else 0.06
        B = meta.get("B")
        if isinstance(B, CurvedBoard):
            rec["back_surface"] = {"type": "arc", "cx": round(B.cx, 4), "R_back": round(B.R - B.thick, 4), "centre_z": round(-(B.yF + B.R), 4),
                                   "half_w": B.w / 2, "half_h": B.h / 2, "cy": round(B.cz, 4), "thick": B.thick,
                                   "rotation_y_rad": round(B.yaw, 5), "offset_z": round(-B.dy, 4),
                                   "formula": "board-local p = RotY(-rotation_y_rad) * (p_file - (0, 0, offset_z)); then z_back(x) = centre_z + sqrt(R_back^2 - (x - cx)^2); inside when |x-cx| < half_w and |y-cy| < half_h"}
        elif isinstance(B, RoundBoard):
            rec["back_surface"] = {"type": "cap", "cx": round(B.cx, 4), "cy": round(B.cz, 4), "r": B.r, "rc": round(B.r - B.flange, 4), "Rs": round(B.Rs, 4),
                                   "sag": B.sag, "y0": round(B.y0, 5), "thick": B.thick,
                                   "formula": "glTF: rho = |(x,y) - (cx,cy)|; h = rho < rc and sag > 0 ? sqrt(Rs^2 - rho^2) - (Rs - sag) : 0; z_back = -(y0 - h + thick); inside when rho < r"}
    return rec


def merge_kit(update):
    m = BH.read_json(MANIFEST, {})
    for k, v in update.items():
        if isinstance(v, dict) and isinstance(m.get(k), dict):
            m[k].update(v)
        else:
            m[k] = v
    BH.write_json(MANIFEST, m)


# ------------------------------------------------------------------------------------------ looks
def env_rig(sc, size):
    BH.set_engine(sc, ["BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"])
    sc.render.resolution_x = sc.render.resolution_y = size
    sc.render.film_transparent = False
    sc.view_settings.view_transform = "AgX" if "AgX" in [i.identifier for i in sc.view_settings.bl_rna.properties["view_transform"].enum_items] else "Filmic"
    w = bpy.data.worlds.new("kit_env")
    sc.world = w
    w.use_nodes = True
    nt = w.node_tree
    bg = next(n for n in nt.nodes if n.type == "BACKGROUND")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sp = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Generated"], sp.inputs[0])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    mr_ = nt.nodes.new("ShaderNodeMapRange")
    mr_.inputs["From Min"].default_value, mr_.inputs["From Max"].default_value = -1.0, 1.0
    nt.links.new(sp.outputs["Z"], mr_.inputs["Value"])
    nt.links.new(mr_.outputs["Result"], ramp.inputs["Fac"])
    cr = ramp.color_ramp
    cr.elements[0].position, cr.elements[0].color = 0.0, (0.20, 0.16, 0.11, 1)
    cr.elements[1].position, cr.elements[1].color = 1.0, (0.30, 0.46, 0.72, 1)
    for pos, col in ((0.46, (0.55, 0.45, 0.31, 1)), (0.50, (0.70, 0.66, 0.58, 1)), (0.54, (0.50, 0.43, 0.35, 1)), (0.60, (0.74, 0.76, 0.78, 1))):
        e = cr.elements.new(pos)
        e.color = col
    nt.links.new(ramp.outputs["Color"], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = 1.0
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 4.2
    sun.data.angle = math.radians(0.6)
    sun.rotation_euler = (math.radians(40), 0, math.radians(-38))
    sc.collection.objects.link(sun)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    try:
        sc.eevee.use_shadows = True
    except AttributeError:
        pass
    return cam


def render_sheet(objs, out, meta, size=512):
    """Six cells: front, three-quarter, side, back-three-quarter (whole piece), two close-ups."""
    import numpy as np
    sc = bpy.context.scene
    cam = env_rig(sc, size)
    pts = [o.matrix_world @ v.co for o in objs if o.type == "MESH" for v in o.data.vertices]
    mn = V([min(p[i] for p in pts) for i in range(3)])
    mx = V([max(p[i] for p in pts) for i in range(3)])
    c, r = (mn + mx) / 2, (mx - mn).length / 2
    cam.data.lens = 50
    views = [("v", 0, 8, c, r * 3.1), ("v", 38, 16, c, r * 3.1), ("v", 90, 6, c, r * 3.1), ("v", 205, 24, c, r * 3.1)]
    for p in (meta or {}).get("close", [])[:2]:
        views.append(("c", 30, 18, V(p), max(0.22, min(0.5, r * 0.9))))
    while len(views) < 6:
        views.append(("c", 60, 30, c, r * 1.4))
    cols, rows = 3, 2
    sheet = np.zeros((rows * size, cols * size, 4), dtype=np.float32)
    tmp = WORK / "_cell.png"
    WORK.mkdir(parents=True, exist_ok=True)
    for i, (_, az, el, tgt, dist) in enumerate(views):
        a, e = math.radians(az), math.radians(el)
        d = V((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
        BH.aim(cam, tgt + d * dist, tgt)
        sc.render.filepath = str(tmp)
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(str(tmp))
        px = np.array(img.pixels[:], dtype=np.float32).reshape(size, size, 4)
        bpy.data.images.remove(img)
        rr, cc = i // cols, i % cols
        sheet[(rows - 1 - rr) * size:(rows - rr) * size, cc * size:(cc + 1) * size] = px
    im = bpy.data.images.new("sheet", cols * size, rows * size, alpha=False)
    im.pixels[:] = sheet.ravel()
    out = Path(out)
    im.filepath_raw = str(out.resolve())
    im.file_format = "JPEG" if out.suffix.lower() == ".jpg" else "PNG"
    im.save(quality=88) if im.file_format == "JPEG" else im.save()
    log("wrote", out)


def turntable(name):
    BH.reset()
    ob = BH.join_meshes(BH.import_glb(OUT / f"{name}.glb"), name)
    rec = BH.read_json(MANIFEST, {}).get("pieces", {}).get(name, {})
    spec = PIECES.get(name, {})
    meta = {}
    if spec.get("build") and not spec.get("source") and spec["kind"] != "net":
        MH._MATS.clear()
        try:
            _, meta = spec["build"]()
        except Exception as e:       # looks only
            log("meta failed", e)
        MH._MATS.clear()
    elif spec.get("source"):
        meta = imported_meta(name)
    elif spec.get("kind") == "net":
        meta = {"close": [g2b(p) for p in (rec.get("close") or [])]}
    render_sheet([ob], QC / f"kit_{name}.jpg", meta, size=512)


# ================================================================================================
# the net (rete): three states, three meshes, one alpha-tested rope texture (build_kit.py blazons)
# ================================================================================================
NET_R = 1.40                  # net radius (m): a 2.8 m throwing net
NET_TILE = 0.36               # one texture tile (4 x 4 meshes of 9 cm) per 0.36 m of net
NET_RINGS = [0.0, 0.10, 0.22, 0.36, 0.52, 0.70, 0.88, 1.06, 1.24, 1.40]
LEAD = (0.30, 0.31, 0.33)


@piece("net_disc", kind="net", weapon_ids=[], users=["retiarius"], seed=51.0,
       note="the net in flight: an open disc 2.8 m across, cupped, lead weights on a cord round the rim")
def build_net_disc():
    return None


@piece("net_drape", kind="net", weapon_ids=[], users=["retiarius (on his victim)"], seed=52.0,
       note="the net over a man: cloth-simulated over a 1.80 m standing figure; origin = the crown of his head")
def build_net_drape():
    return None


@piece("net_bundle", kind="net", weapon_ids=[], users=["retiarius (left hand)"], seed=53.0,
       note="the net gathered in the left fist: the neck through the grip, the mass hanging below the little finger")
def build_net_bundle():
    return None


def net_uv(rest):
    """Planar UV on the flat (rest) disc, the rope grid turned 45 degrees (a diamond mesh)."""
    x, y = rest.x, rest.y
    return ((x + y) / (NET_TILE * math.sqrt(2)), (x - y) / (NET_TILE * math.sqrt(2)))


def polar_disc(n_seg, rings, z_fn=None):
    """Flat disc vertices (rest positions on z = 0) with a centre pole. Returns verts, faces, rest."""
    verts, faces = [V((0, 0, 0))], []
    ids = []
    for k, r in enumerate(rings[1:]):
        ring = []
        for i in range(n_seg):
            a = 2 * math.pi * i / n_seg
            verts.append(V((r * math.cos(a), r * math.sin(a), 0)))
            ring.append(len(verts) - 1)
        ids.append(ring)
    for i in range(n_seg):
        faces.append((0, ids[0][i], ids[0][(i + 1) % n_seg]))
    for k in range(len(ids) - 1):
        a, b = ids[k], ids[k + 1]
        for i in range(n_seg):
            j = (i + 1) % n_seg
            faces.append((a[i], b[i], b[j], a[j]))
    return verts, faces, ids


def net_material(name):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bs = BH.find_bsdf(mat)
    col = bpy.data.images.load(str(WORK / "net_rope.png"), check_existing=True)
    nrm = bpy.data.images.load(str(WORK / "net_rope_normal.png"), check_existing=True)
    nrm.colorspace_settings.name = "Non-Color"
    tc = nt.nodes.new("ShaderNodeTexImage")
    tc.image = col
    tc.extension = "REPEAT"
    nt.links.new(tc.outputs["Color"], bs.inputs["Base Color"])
    gt = nt.nodes.new("ShaderNodeMath")
    gt.operation = "GREATER_THAN"
    gt.inputs[1].default_value = 0.4                     # glTF alphaMode MASK, alphaCutoff 0.4
    nt.links.new(tc.outputs["Alpha"], gt.inputs[0])
    nt.links.new(gt.outputs[0], bs.inputs["Alpha"])
    tn = nt.nodes.new("ShaderNodeTexImage")
    tn.image = nrm
    tn.extension = "REPEAT"
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], bs.inputs["Normal"])
    bs.inputs["Roughness"].default_value = 0.9
    bs.inputs["Metallic"].default_value = 0.0
    mat.use_backface_culling = False
    return mat


def mesh_from(name, verts, faces, uvs, cols=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    me.validate(clean_customdata=False)
    uvl = me.uv_layers.new(name="UVMap")
    for p in me.polygons:
        for li, vi in zip(p.loop_indices, p.vertices):
            uvl.data[li].uv = uvs[vi]
    if cols is not None:
        ca = me.color_attributes.new("Col", "BYTE_COLOR", "POINT")
        for i, c in enumerate(cols):
            ca.data[i].color = (*c, 1.0)
        me.color_attributes.active_color = ca
    for p in me.polygons:
        p.use_smooth = True
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def rim_and_weights(verts, faces, uvs, cols, rim_pts, normal_fn, n_weights=18):
    """A cord round the rim (UV laid along one rope of the texture: opaque, twisted) and lead weights."""
    n = len(rim_pts)
    base = len(verts)
    sec = 4
    for k, p in enumerate(rim_pts):
        t = (rim_pts[(k + 1) % n] - rim_pts[k - 1]).normalized()
        nn = normal_fn(k)
        b = t.cross(nn).normalized()
        nn = b.cross(t).normalized()
        for q in range(sec):
            a = 2 * math.pi * q / sec
            verts.append(p + (b * math.cos(a) + nn * math.sin(a)) * 0.011)
            uvs.append((0.125 + 0.03 * math.cos(a), 0.125 + 4.0 * k / n * 8))
            cols.append((1.0, 1.0, 1.0))
    for k in range(n):
        for q in range(sec):
            a0, a1 = base + k * sec + q, base + k * sec + (q + 1) % sec
            b0, b1 = base + ((k + 1) % n) * sec + q, base + ((k + 1) % n) * sec + (q + 1) % sec
            faces.append((a0, a1, b1, b0))
    for w in range(n_weights):
        k = int(round(w * n / n_weights)) % n
        p = rim_pts[k]
        t = (rim_pts[(k + 1) % n] - rim_pts[k - 1]).normalized()
        nn = normal_fn(k)
        b = t.cross(nn).normalized()
        nn = b.cross(t).normalized()
        c0 = len(verts)
        ring = []
        for q in range(5):
            a = 2 * math.pi * q / 5
            verts.append(p + (b * math.cos(a) + nn * math.sin(a)) * 0.020 - nn * 0.004)
            uvs.append((0.125 + 0.02 * math.cos(a), 0.125 + 0.02 * math.sin(a)))
            cols.append(LEAD)
            ring.append(len(verts) - 1)
        for sgn in (1, -1):
            verts.append(p + t * 0.034 * sgn - nn * 0.004)
            uvs.append((0.125, 0.125))
            cols.append(LEAD)
            tip = len(verts) - 1
            for q in range(5):
                f = (ring[q], ring[(q + 1) % 5], tip)
                faces.append(f if sgn > 0 else tuple(reversed(f)))


def build_net(name):
    BH.reset()
    sc = bpy.context.scene
    if name == "net_disc":
        nseg = 28
        verts, faces, ids = polar_disc(nseg, NET_RINGS)
        rest = [v.copy() for v in verts]
        # cupped, with the weighted rim sagging in waves
        out = []
        for v in verts:
            r = v.length
            a = math.atan2(v.y, v.x)
            z = 0.26 * (1 - (r / NET_R) ** 1.7) - 0.05 * (r / NET_R) ** 3 * (1 + math.sin(5 * a + 0.7))
            out.append(V((v.x, v.y, z)))
        uvs = [net_uv(p) for p in rest]
        cols = [(1.0, 1.0, 1.0)] * len(out)
        cols = list(cols)
        rim = [out[i] for i in ids[-1]]
        rim_and_weights(out, faces, uvs, cols, rim, lambda k: V((0, 0, 1)), n_weights=18)
        ob = mesh_from(name, out, faces, uvs, cols)
        meta = {"close": [V((NET_R * 0.7, 0, 0.0)), V((0, 0, 0.2))], "radius_m": NET_R,
                "frame": "centre of the disc; flat in XZ (glTF), +Y up; the rim weights hang below"}
    elif name == "net_drape":
        ob, meta = drape_sim(sc)
    else:
        ob, meta = bundle()
    ob.data.materials.append(net_material(name))
    t = tris(ob)
    log(f"{name}: {t} tris")
    for o in list(bpy.data.objects):
        if o != ob:
            bpy.data.objects.remove(o)
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    dst = OUT / f"{name}.glb"
    OUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(dst), export_format="GLB", use_selection=True, export_yup=True, export_apply=True,
        export_texcoords=True, export_normals=True, export_tangents=False, export_materials="EXPORT",
        export_image_format="WEBP", export_image_quality=86, export_vertex_color="ACTIVE",
        export_attributes=False, export_skins=False, export_animations=False, export_morph=False, export_cameras=False,
        export_lights=False, export_extras=False, export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
        export_draco_position_quantization=14, export_draco_normal_quantization=10, export_draco_texcoord_quantization=12,
        export_draco_generic_quantization=12)
    mn, mx = BH.bbox(ob)
    lo, hi = b2g(mn), b2g(mx)
    rec = {"file": f"assets/props/kit/{name}.glb", "triangles": t, "kb": round(dst.stat().st_size / 1024, 1),
           "made_with": "blender-procedural", "generator": "tools/cast/model_kit.py", "kind": "net", "note": PIECES[name]["note"],
           "users": PIECES[name]["users"], "weapon_ids": [],
           "material": "one MeshStandardMaterial: rope baseColor RGBA 512 (alphaMode MASK, alphaCutoff 0.4) + normal 512, roughness 0.9, metal 0, "
                       "doubleSided; COLOR_0 tints the lead weights (white elsewhere); textures REPEAT (one tile = 0.36 m of net)",
           "bbox_m": {"min": [round(min(lo[i], hi[i]), 4) for i in range(3)], "max": [round(max(lo[i], hi[i]), 4) for i in range(3)]},
           "frame": meta.get("frame"), "close": [rnd(b2g(p)) for p in meta.get("close", [])]}
    for k in ("radius_m", "proxy_height_m", "crown_to_hem_m", "hem_height_m"):
        if k in meta:
            rec[k] = meta[k]
    merge_kit({"pieces": {name: rec}})
    turntable(name)
    return rec


def drape_sim(sc):
    """Drop a fine copy of the net disc on a 1.80 m standing figure (head, shoulders, torso, arms a
    little forward as in a guard) and let it settle; the game mesh is the every-other-vertex subset."""
    nseg_f = 56
    rings_f = [0.0]
    for a, b in zip(NET_RINGS, NET_RINGS[1:]):
        rings_f += [(a + b) / 2, b]
    verts, faces, ids = polar_disc(nseg_f, rings_f)
    rest = [v.copy() for v in verts]
    H = 1.80
    drop = [V((v.x, v.y, H + 0.04 + 0.02 * (v.length / NET_R) ** 2)) for v in verts]
    me = bpy.data.meshes.new("net_sim")
    me.from_pydata([tuple(v) for v in drop], [], faces)
    cloth = bpy.data.objects.new("net_sim", me)
    sc.collection.objects.link(cloth)
    # proxy figure (collision only, never shipped)
    proxies = []
    def add(prim, loc, scale, rot=(0, 0, 0)):
        if prim == "sphere":
            bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=1.0, location=loc, rotation=rot)
        else:
            bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=1.0, depth=2.0, location=loc, rotation=rot)
        o = bpy.context.active_object
        o.scale = scale
        proxies.append(o)
    add("sphere", (0, 0.0, 1.68), (0.105, 0.115, 0.125))                    # head
    add("cyl", (0, 0, 1.53), (0.06, 0.06, 0.06))                            # neck
    add("sphere", (0, 0.0, 1.42), (0.235, 0.125, 0.09))                     # shoulders
    add("sphere", (0, 0.0, 1.18), (0.19, 0.125, 0.27))                      # chest / belly
    add("sphere", (0, 0.0, 0.92), (0.18, 0.12, 0.14))                       # hips
    for sx in (1, -1):
        add("cyl", (sx * 0.25, -0.10, 1.22), (0.048, 0.048, 0.22), (D(28), 0, 0))       # upper arms, a little forward
        add("cyl", (sx * 0.24, -0.30, 1.02), (0.040, 0.040, 0.15), (D(70), 0, 0))       # forearms raised in front
        add("cyl", (sx * 0.10, 0, 0.45), (0.07, 0.07, 0.45))                            # legs
    bpy.ops.mesh.primitive_plane_add(size=6, location=(0, 0, 0))
    proxies.append(bpy.context.active_object)
    for o in proxies:
        m = o.modifiers.new("col", "COLLISION")
        o.collision.thickness_outer = 0.012
        o.collision.cloth_friction = 8.0
    cm = cloth.modifiers.new("cloth", "CLOTH")
    s = cm.settings
    s.quality = 8
    s.mass = 0.25
    s.tension_stiffness = 8.0
    s.compression_stiffness = 2.0
    s.shear_stiffness = 1.0
    s.bending_stiffness = 0.02
    s.air_damping = 2.0
    cm.collision_settings.collision_quality = 4
    cm.collision_settings.distance_min = 0.010
    cm.collision_settings.use_self_collision = False
    cm.point_cache.frame_start = 1
    cm.point_cache.frame_end = 90
    sc.frame_start, sc.frame_end = 1, 90
    for f in range(1, 91):
        sc.frame_set(f)
    dg = bpy.context.evaluated_depsgraph_get()
    ev = cloth.evaluated_get(dg)
    sim = [ev.matrix_world @ v.co for v in ev.data.vertices]
    log("drape: settled; lowest", round(min(p.z for p in sim), 3), "highest", round(max(p.z for p in sim), 3))
    # every other ring / segment -> the game mesh (same topology as the flying disc)
    crown = max(sim, key=lambda p: p.z)
    nseg = nseg_f // 2
    keep_rings = [ids[k] for k in range(1, len(ids), 2)]          # rings at NET_RINGS[1:]
    verts2, rest2 = [sim[0] - crown], [rest[0]]
    rid = []
    for ring in keep_rings:
        r_ = []
        for i in range(0, nseg_f, 2):
            verts2.append(sim[ring[i]] - crown)
            rest2.append(rest[ring[i]])
            r_.append(len(verts2) - 1)
        rid.append(r_)
    faces2 = [(0, rid[0][i], rid[0][(i + 1) % nseg]) for i in range(nseg)]
    for k in range(len(rid) - 1):
        a, b = rid[k], rid[k + 1]
        for i in range(nseg):
            j = (i + 1) % nseg
            faces2.append((a[i], b[i], b[j], a[j]))
    uvs = [net_uv(p) for p in rest2]
    cols = [(1.0, 1.0, 1.0)] * len(verts2)
    cols = list(cols)
    rim = [verts2[i] for i in rid[-1]]
    centre = sum(rim, V()) / len(rim)
    rim_and_weights(verts2, faces2, uvs, cols, rim, lambda k: (rim[k] - V((centre.x, centre.y, rim[k].z))).normalized(), n_weights=18)
    for o in proxies + [cloth]:
        bpy.data.objects.remove(o)
    ob = mesh_from("net_drape", verts2, faces2, uvs, cols)
    hem = min(p.z for p in rim)
    meta = {"close": [V((0.0, -0.15, -0.15)), V((0.3, -0.2, -0.9))], "proxy_height_m": H, "crown_to_hem_m": round(-hem, 3),
            "hem_height_m": round(H + hem - 0.0, 3),
            "frame": "origin = the crown of the head it lies on (proxy figure 1.80 m); +Y up, +Z = his front; scale by victim height / 1.80"}
    return ob, meta


def bundle():
    """The net gathered in the fist: two layers of the disc pulled to a neck at the grip, the mass
    hanging below the little finger (-Y glTF = Blender -Z), a frill over the top of the fist."""
    nseg = 20
    rings = [0.0, 0.12, 0.30, 0.55, 0.85, 1.15, 1.40]
    verts, faces, cols, uvs = [], [], [], []
    for layer, (ph, sc_, tw) in enumerate(((0.0, 1.0, 0.0), (1.3, 0.82, 0.6))):
        v0, f0, ids = polar_disc(nseg, rings)
        base = len(verts)
        for v in v0:
            r = v.length / NET_R
            a = math.atan2(v.y, v.x) + tw
            # neck at the fist (r ~ 0), the cloth falls down and bulges out, folds round
            drop = -(0.04 + 0.30 * r ** 0.9) * sc_
            bulge = (0.018 + 0.115 * math.sin(math.pi * min(1.0, r * 1.05)) ** 0.8) * sc_
            fold = 1 + 0.30 * math.sin(6 * a + ph + 3 * r) * r
            x = math.cos(a) * bulge * fold
            yb = math.sin(a) * bulge * fold * 0.82
            z = drop + 0.03 * math.sin(4 * a + ph) * r
            if r < 0.1:                       # the frill above the thumb
                z = 0.05 * (1 - r / 0.1) * sc_
            verts.append(V((x, yb, z)))
            uvs.append(net_uv(v * 1.0 + V((0.07 * layer, 0.05 * layer, 0))))
            cols.append((1.0, 1.0, 1.0))
        faces += [tuple(base + i for i in f) for f in f0]
    ob = mesh_from("net_bundle", verts, faces, uvs, cols)
    meta = {"close": [V((0, 0, -0.10)), V((0.1, 0, -0.25))],
            "frame": "the left-hand grip frame (as a weapon: origin = grip centre, +Y = knuckle line); the mass hangs along -Y"}
    return ob, meta


# ================================================================================================
# body measurements (glTF bind-pose frames, the same rules as viewer.js / runtime/view/cast.js)
# ================================================================================================
SLUGS = ["murmillo", "secutor", "thraex", "hoplomachus", "provocator", "retiarius", "dimachaerus",
         "crupellarius", "eques", "scissor", "minotaur"]


def basis(x, y, z, p):
    M = Matrix.Identity(4)
    for i in range(3):
        M[i][0], M[i][1], M[i][2], M[i][3] = x[i], y[i], z[i], p[i]
    return M


def frames_of(bw):
    """Grip (both hands), shield and arm-blade world frames (4x4, glTF) from bind worlds."""
    def P(n):
        m = bw.get("mixamorig:" + n)
        return m.translation.copy() if m is not None else None

    def grip(side):
        hn = side + "Hand"
        H = P(hn)
        ref = P(hn + "Middle1") or P(hn + "Index1")
        along = (ref - H).normalized() if ref else V((-1 if side == "Right" else 1, 0, 0))
        i1, p1 = P(hn + "Index1"), P(hn + "Pinky1")
        blade = (i1 - p1) if (i1 and p1) else V((0, 0, 1))
        blade = (blade - along * blade.dot(along)).normalized()
        palm = along.cross(blade).normalized()
        if palm.y > 0:
            palm = -palm
        pos = H + along * 0.075 + palm * 0.028
        z = along.cross(blade).normalized()
        return basis(along, blade, z, pos)

    F, Hh = P("LeftForeArm"), P("LeftHand")
    along = (Hh - F).normalized()
    back = (V((0, 1, 0)) - along * along.y).normalized()
    up = V((0, 0, 1))
    up = (up - along * up.dot(along) - back * up.dot(back)).normalized()
    shield = basis(up.cross(back).normalized(), up, back, F.lerp(Hh, 0.55) + back * 0.075)
    arm = basis(along.cross(back).normalized(), along, back, Hh.copy())
    return {"grip_R": grip("Right"), "grip_L": grip("Left"), "shield": shield, "armblade": arm,
            "forearm_len": (Hh - F).length, "hand": Hh, "elbow": F}


def rnd(v, k=4):
    return [round(float(x), k) for x in v]


def body_mesh(slug):
    path = BH.BODIES / slug / "body.glb"
    BH.reset()
    objs = BH.import_glb(path)
    me = max((o for o in objs if o.type == "MESH"), key=lambda o: len(o.vertex_groups) * 1e7 + len(o.data.vertices))
    gi = {g.index: g.name for g in me.vertex_groups}
    M = me.matrix_world
    pos, dom = [], []
    for v in me.data.vertices:
        pos.append(V(b2g(M @ v.co)))
        best, bw_ = None, 0
        for g in v.groups:
            if g.weight > bw_:
                bw_, best = g.weight, gi.get(g.group)
        dom.append(best or "")
    tris = []
    for poly in me.data.polygons:
        vs = list(poly.vertices)
        for i in range(1, len(vs) - 1):
            tris.append((vs[0], vs[i], vs[i + 1]))
    return pos, dom, tris, BH.bind_worlds(path)


def cmd_measure(args):
    """Per body: the grip / shield / arm-blade frames (bone-local, as the bench mounts them), the left
    grip point in the shield frame, the forearm + hand cross-section in the arm-blade frame (scissor
    tube sizing) and a belt mount for the dagger. -> WORK/bodies.json (merged into kit.json)."""
    from mathutils.bvhtree import BVHTree
    out = {}
    for slug in (args or SLUGS):
        pos, dom, tris, bw = body_mesh(slug)
        F = frames_of(bw)
        inv_sh = F["shield"].inverted()
        rec = {"forearm_len_m": round(F["forearm_len"], 4),
               "left_grip_in_shield_frame_m": rnd(inv_sh @ F["grip_L"].translation),
               "hand_joint_in_shield_frame_m": rnd(inv_sh @ F["hand"]),
               "elbow_in_shield_frame_m": rnd(inv_sh @ F["elbow"])}
        inv_a = F["armblade"].inverted()
        bins = {}
        for p, d in zip(pos, dom):
            if not (d.startswith("mixamorig:LeftForeArm") or d.startswith("mixamorig:LeftHand")):
                continue
            q = inv_a @ p
            k = int(math.floor(q.y / 0.02))
            e = bins.setdefault(k, [0.0, 0.0, 0.0, 0])
            e[0] = max(e[0], abs(q.x))
            e[1] = max(e[1], abs(q.z))
            e[2] = max(e[2], math.hypot(q.x, q.z))
            e[3] += 1
        rec["forearm_section"] = [{"y0": round(k * 0.02, 2), "max_x": round(e[0], 4), "max_z": round(e[1], 4), "max_r": round(e[2], 4), "n": e[3]}
                                  for k, e in sorted(bins.items())]
        hips = bw["mixamorig:Hips"].translation
        bvh = BVHTree.FromPolygons([tuple(p) for p in pos], tris)
        belt = []
        for dy in (0.02, 0.05, 0.08):
            o = V((hips.x, hips.y + dy, hips.z))
            d = V((math.sin(D(55)), 0, math.cos(D(55))))
            hit = bvh.ray_cast(o + d * 0.6, -d, 0.6)
            if hit[0] is not None:
                belt.append((dy, hit[0], hit[1]))
        if belt:
            dy, hp, hn = max(belt, key=lambda b: (b[1] - V((hips.x, b[1].y, hips.z))).length)
            zf = V((hn.x, 0, hn.z)).normalized()
            fwd = V((0, 0, 1))
            fwd_t = (fwd - zf * fwd.dot(zf)).normalized()
            yb = (V((0, -1, 0)) * math.cos(D(15)) + fwd_t * math.sin(D(15))).normalized()
            yb = (yb - zf * yb.dot(zf)).normalized()
            xb = yb.cross(zf).normalized()
            p = hp + zf * 0.022 - yb * 0.045
            loc = bw["mixamorig:Hips"].inverted() @ basis(xb, yb, zf, p)
            t, q, s = loc.decompose()
            rec["belt_dagger"] = {"bone": "mixamorigHips", "position": rnd(t), "quaternion_xyzw": rnd((q.x, q.y, q.z, q.w), 5),
                                  "world_bind_position": rnd(p), "belt_height_above_hips_m": dy}
        for k, bone in (("grip_R", "RightHand"), ("grip_L", "LeftHand"), ("shield", "LeftForeArm"), ("armblade", "LeftForeArm")):
            loc = bw["mixamorig:" + bone].inverted() @ F[k]
            t, q, s = loc.decompose()
            rec[k] = {"bone": "mixamorig" + bone, "position": rnd(t), "quaternion_xyzw": rnd((q.x, q.y, q.z, q.w), 5)}
        ht = bw.get("mixamorig:HeadTop_End")
        if ht is not None:
            rec["head_top_bind_m"] = rnd(ht.translation)
        out[slug] = rec
        log(slug, "grip_L in shield frame", rec["left_grip_in_shield_frame_m"], "forearm", rec["forearm_len_m"])
    WORK.mkdir(parents=True, exist_ok=True)
    prev = BH.read_json(WORK / "bodies.json", {})
    prev.update(out)
    BH.write_json(WORK / "bodies.json", prev)
    log("wrote", WORK / "bodies.json")


def main(argv):
    args = argv[argv.index("--") + 1:] if "--" in argv else []
    if not args:
        print(__doc__)
        return 1
    cmd, rest = args[0], args[1:]
    if cmd == "measure":
        cmd_measure(rest)
    elif cmd == "low":
        cmd_low(rest)
    elif cmd == "build":
        for n in rest or list(PIECES):
            build_piece(n)
    elif cmd == "sheet":
        for n in rest or list(PIECES):
            turntable(n)
    else:
        print(__doc__)
        return 1
    return 0


if __name__ == "__main__":
    rc = main(sys.argv)
    sys.stdout.flush()
    os._exit(rc or 0)
