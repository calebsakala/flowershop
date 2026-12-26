"""Procedural flowers for Flowershop, built and rendered with Blender.

Every flower is generated from code (no hand modelling) and rendered on a
transparent background in two layers:

  assets/<name>-<n>.webp    petals, in three strengths of pigment at once (R, G,
                            B: see PIGMENTS): the site works any palette
                            colour out from them
  assets/<name>-<n>-k.webp  parts that keep their own colour (centres,
                            stamens, stems); only written when there are any
  assets/<name>-t<d>-<n>(-k).webp  the same flower tipped over to face one of
                            five directions (see LEAN_DIRS), for the heads
                            around the edge of the bouquet

    pip install bpy pillow                 # Blender as a Python module
    python blender/flowers.py              # everything
    python blender/flowers.py rose daisy   # just these
    PREVIEW=1 python blender/flowers.py    # fast, small, one variant each

Also runs inside a Blender binary, which is how to render on a GPU:

    blender -b --python-use-system-env --python blender/flowers.py -- rose daisy

Settings via environment: SIZE (px, long side), SAMPLES, PREVIEW, OUT_DIR,
VIEWS=top|lean|all (the straight-on variants, the three-quarter views, both),
ONLY=2,3 (just those variants of each flower named), THREADS (CPU threads),
RAW_DIR (also keep the pictures as rendered, before grading, as PNG),
DEVICE=GPU (GPU_TYPE=CUDA|OPTIX|HIP|METAL|ONEAPI picks the backend; default:
the first one that has a device). Blender's own Python has no Pillow: install
it somewhere (pip install --target DIR pillow) and put DIR on PYTHONPATH.
"""
import json
import math
import os
import random
import sys

import bpy  # noqa: I001  (bpy must be imported before bmesh)
import bmesh
from mathutils import Matrix, Quaternion, Vector, noise as mnoise

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.environ.get('OUT_DIR') or os.path.join(HERE, '..', 'assets')
PREVIEW = bool(os.environ.get('PREVIEW'))
RES = float(os.environ.get('RES', 1))  # petal mesh density; the glTF export halves it
TAU = math.tau
GOLDEN = math.radians(137.508)
rad = math.radians


# ================================================================ geometry
def wave(rnd, seed_scale=100):
    """Smooth random undulation f(x, y), about -1..1: no two petals alike."""
    o = Vector((rnd.uniform(0, seed_scale), rnd.uniform(0, seed_scale), rnd.uniform(0, seed_scale)))
    return lambda x, y: 1.6 * mnoise.noise(o + Vector((x, y, 0)))


SHAPES = {
    # half-width of a petal (0..1) along its length v (0 = base, 1 = tip)
    'obovate': lambda v: 0.22 + 0.78 * math.sin(math.pi * min(1.0, v * 0.72 + 0.06)) ** 0.8,
    'round': lambda v: 0.16 + 0.84 * math.sin(math.pi * min(1.0, v * 0.6 + 0.14)) ** 0.55,
    'point': lambda v: 0.03 + 0.97 * math.sin(math.pi * (v * 0.94 + 0.03)) ** 0.85,
    'lance': lambda v: 0.03 + 0.97 * min(1.0, v * 3.2) ** 0.6 * max(0.0, 1 - v ** 2.4) ** 0.75,
    'strap': lambda v: 0.05 + 0.95 * min(1.0, v * 5) ** 0.5,
    'wedge': lambda v: 0.12 + 0.88 * min(1.0, v * 1.05) ** 0.55,
    'spade': lambda v: 0.20 + 0.80 * math.sin(math.pi / 2 * min(1.0, v / 0.62)) ** 1.5,
}


# where the round end of each shape begins: from here on its outline is half an ellipse
CAP = {'spade': 0.55, 'obovate': 0.5, 'round': 0.42, 'strap': 0.86, 'wedge': 0.8}


def grid(nu, nv, cap):
    """Petal coordinates (u across, v along) with columns that end on a smooth
    round outline, crowded toward the side edges where it turns. cap=None:
    the shape closes itself (pointed petals)."""
    us = [math.sin(math.pi / 2 * (i / nu * 2 - 1)) for i in range(nu + 1)] if cap is not None else \
         [i / nu * 2 - 1 for i in range(nu + 1)]
    ends = [cap + (1 - cap) * math.sqrt(max(0.0, 1 - u * u)) if cap is not None else 1.0 for u in us]
    return us, [[j / nv * e for e in ends] for j in range(nv + 1)]


def petal(bm, rnd, L, W, tilt=0.0, bend=0.0, cup=0.0, reflex=0.0, phi=0.0, r0=0.0,
          lift=0.0, shape='obovate', round_top=0.32, teeth=0.0, ruffle=0.025,
          crinkle=0.0, midrib=0.0, shade=None, nu=14, nv=18, cupf=None,
          tiltf=None, wrap=0.0, cupmax=1.4, skew=0.0, organic=0.07, roll=0.0):
    """Add one petal to bm and return its verts.

    Local frame: the flower's axis is +Z and its centre lies toward +Y. The
    petal grows up from (0, -r0, lift), leans outward by `tilt` (0 = upright,
    90 deg = flat), bends further outward along its length by `bend`, cups
    its edges toward the centre by `cup` (radians of arc each side) and rolls
    its upper edges back by `reflex`. It is then turned to angle `phi`.

    tiltf(v) replaces tilt/bend with any lean profile (radians along the
    length). wrap > 0 cups the petal around the flower's axis instead (1 =
    exactly the arc at its distance from the axis), up to cupmax radians a
    side. skew pushes one edge out and the other in, so that neighbours
    overlap like roof tiles instead of passing through each other. organic is
    the depth of the soft random undulation, roll curls the tip back (radians).
    """
    nu, nv = max(3, round(nu * RES)), max(3, round(nv * RES))
    spine, normals = [], []
    p = Vector((0.0, -r0, lift))
    ns = 2 * nv
    for j in range(ns + 1):
        v = j / ns
        a = (tiltf(v) if tiltf else tilt + bend * v * v) + roll * max(0.0, (v - 0.6) / 0.4) ** 2
        spine.append(p.copy())
        normals.append(Vector((0.0, math.cos(a), math.sin(a))))  # toward the centre
        p += Vector((0.0, -math.sin(a), math.cos(a))) * (L / ns)
    us, vg = grid(nu, nv, CAP.get(shape) if not callable(shape) else None)
    swell, frill = wave(rnd), wave(rnd)

    wob = [rnd.uniform(-1, 1) for _ in range(6)]
    hwf = shape if callable(shape) else SHAPES[shape]
    rows = []
    for vrow in vg:
        row = []
        for u, v in zip(us, vrow):
            hw = W * hwf(v) * (1 + 0.06 * wob[0] * math.sin(v * 7))
            t = min(1.0, v) * ns
            j0 = min(ns - 1, int(t))
            f = t - j0
            cupv = cup * (cupf(v) if cupf else 0.35 + 0.65 * v)
            if wrap:
                cupv = min(cupmax, wrap * hw / max(0.1, abs(spine[j0].lerp(spine[j0 + 1], f).y))) * (1 - v ** 8)
            top = 1 - 0.3 * round_top * v ** 5 * u * u
            if teeth:
                top -= teeth * v ** 8 * abs(math.sin(u * math.pi * 1.5 + 0.7 * frill(u * 3, 7)))
            if abs(cupv) > 1e-4:
                R = hw / cupv
                th = u * cupv
                x, d = R * math.sin(th), R * (1 - math.cos(th))
            else:
                x, d = u * hw, 0.0
            d -= reflex * abs(u) ** 2.2 * v ** 2.5 * hw
            if skew:
                d -= skew * u * hw
            d += organic * W * swell(u * 1.3, v * 1.8) * min(1.0, v * 2)
            # the free edge is the wavy part: it grew faster than the middle
            rim = max(abs(u) ** 3, max(0.0, (v - 0.5) * 2) ** 2)
            d += ruffle * W * 2.2 * frill(u * 2.6, v * 3.2) * rim * v
            if crinkle:
                d += crinkle * W * (math.sin(u * 11 + v * 7 + wob[3] * 5) * 0.6
                                    + math.sin(u * 23 - v * 13 + wob[4] * 5) * 0.4) * v ** 1.5
            if midrib:
                d -= midrib * W * math.exp(-(u / 0.18) ** 2) * math.sin(math.pi * v)
            t = min(1.0, v * top) * ns
            j0 = min(ns - 1, int(t))
            f = t - j0
            pt = Vector((x, 0, 0)) + spine[j0].lerp(spine[j0 + 1], f) + normals[j0].lerp(normals[j0 + 1], f) * d
            row.append(pt)
        rows.append(row)

    rot = Matrix.Rotation(phi, 3, 'Z')
    return skin(bm, rnd, [[rot @ pt for pt in row] for row in rows], us, vg, L, W, shade)


def skin(bm, rnd, rows, us, vg, L, W, shade=None):
    """Mesh a grid of points (rows from claw to tip) as a petal, with its shading and vein UVs."""
    nu, nv = len(rows[0]) - 1, len(rows) - 1
    bv = [[bm.verts.new(pt) for pt in row] for row in rows]
    col = bm.loops.layers.color.verify()
    uvl = bm.loops.layers.uv.verify()  # u across, v along: the material draws veins with it
    shade = shade or default_shade
    seed = rnd.random() * 100
    for j in range(nv):
        for i in range(nu):
            f = bm.faces.new((bv[j][i], bv[j][i + 1], bv[j + 1][i + 1], bv[j + 1][i]))
            for loop, (ii, jj) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                k = shade(us[ii], vg[jj][ii], seed)
                loop[col] = (k, k, k, 1.0)
                loop[uvl].uv = (seed + us[ii] * W, vg[jj][ii] * L)
    return [v for row in bv for v in row]


def whorl(bm, rnd, L, W, rim, phi=0.0, r0=0.05, lift=0.0, close=0.0, curl=0.0, spiral=0.05, reflex=0.0,
          shape='round', ruffle=0.03, organic=0.03, freq=3.0, notch=0.0, point=0.0, teeth=0.0,
          shade=None, nu=22, nv=18, leanf=None):
    """Add a petal of a rosette (rose, ranunculus, peony ...).

    It is a piece of a bowl around the flower's axis rather than a flat blade,
    so petals nest inside one another and never cut through their neighbours.
    The petal leaves the axis at radius r0, height lift, and its upper part
    stands `rim` from the axis. close leans the top back over the centre
    (radians), curl rolls the lip outward, reflex turns the side edges down,
    and spiral sets one edge outside the next petal, the other inside the last.
    """
    nu, nv = max(4, round(nu * RES)), max(4, round(nv * RES))
    lean = math.asin(max(-0.97, min(0.97, (rim - r0) / (0.8 * L))))
    swell, frill, side = wave(rnd), wave(rnd), rnd.uniform(-0.12, 0.12)
    hwf = shape if callable(shape) else SHAPES[shape]
    spine, r, z, ns = [], r0, lift, 2 * nv
    for j in range(ns + 1):
        v = j / ns
        # swings out from the claw, stands up, then the lip turns out (curl) or in (close)
        a = leanf(v) if leanf else min(2.6, lean * (1.35 - 0.7 * v) - close * v ** 1.5 + curl * max(0.0, (v - 0.55) / 0.45) ** 2)
        spine.append((r, z, a))
        r, z = r + math.sin(a) * L / ns, z + math.cos(a) * L / ns
    us, vg = grid(nu, nv, CAP.get(shape) if not callable(shape) else None)
    rows = []
    for vrow in vg:
        row = []
        for u, v in zip(us, vrow):
            t = v * ns
            j0 = min(ns - 1, int(t))
            r, z, a = (p + (q - p) * (t - j0) for p, q in zip(spine[j0], spine[j0 + 1]))
            hw = W * hwf(v)
            edge = max(abs(u) ** 2.5, max(0.0, (v - 0.5) * 2) ** 2) * v
            off = spiral * u + organic * swell(u * 1.4, v * 1.5) * v + ruffle * 2 * frill(u * freq, v * freq) * edge
            back = reflex * hw * abs(u) ** 2.4 * v ** 1.6
            cut = notch * L * v ** 5 * math.exp(-(u / 0.22) ** 2) - point * L * v ** 6 * math.exp(-(u / 0.2) ** 2)
            if teeth:
                cut += teeth * L * v ** 6 * abs(math.sin(u * 8 + side * 20 + 1.5 * frill(u * 4, 9)))
            rr = max(0.004, r + off * math.cos(a) + back * 0.8 - cut * math.sin(a))
            zz = z - off * math.sin(a) - back * 0.7 - cut * math.cos(a)
            th = phi + side * v + u * min(3.6, hw / max(0.05, abs(r)))
            row.append(Vector((rr * math.sin(th), -rr * math.cos(th), zz)))
        rows.append(row)
    return skin(bm, rnd, rows, us, vg, L, W, shade)


def default_shade(u, v, seed):
    # darker toward the claw (base of the petal), full brightness by mid-petal
    return 0.4 + 0.6 * min(1.0, v * 1.5) ** 0.8


def veined(strength=0.12, base=0.4):
    def f(u, v, seed):
        k = base + (1 - base) * min(1.0, v * 1.6) ** 0.8
        return k * (1 - strength * (0.5 + 0.5 * math.cos(u * 26 + math.sin(v * 3 + seed))) * (1 - v * 0.6))
    return f


def speckled(rnd, n=26, W=0.28, L=1.1):
    spots = [(rnd.uniform(-0.5, 0.5), rnd.uniform(0.1, 0.55), rnd.uniform(0.012, 0.022)) for _ in range(n)]

    def f(u, v, seed):
        k = 0.55 + 0.45 * min(1.0, v * 2.2)
        for su, sv, sr in spots:
            if ((u - su) * W) ** 2 + ((v - sv) * L) ** 2 < sr * sr:
                return 0.15
        return k
    return f


def blotched(u, v, seed):
    if v < 0.16:
        return 0.04
    return 0.45 + 0.55 * min(1.0, (v - 0.16) * 2.5) ** 0.7


def paint(bm, faces, k=1.0):
    col = bm.loops.layers.color.verify()
    for f in faces:
        for loop in f.loops:
            kk = k(loop.vert.co) if callable(k) else k
            loop[col] = (kk, kk, kk, 1.0)


def transform(verts, M):
    for v in verts:
        v.co = M @ v.co


def sphere(bm, centre, r, scale=(1, 1, 1), segs=10, rings=6, M=None):
    m = Matrix.Translation(centre) @ Matrix.Diagonal((*scale, 1))
    if M is not None:
        m = M @ m
    res = bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=r, matrix=m)
    return res['verts']


def dome(bm, R, H, z0=0.0, rings=10, segs=40):
    """A shallow dome (flower disc) of radius R, height H."""
    pts = [[None] * segs for _ in range(rings)]
    top = bm.verts.new((0, 0, z0 + H))
    for i in range(rings):
        r = R * (i + 1) / rings
        z = z0 + H * (1 - (r / R) ** 2)
        for s in range(segs):
            a = TAU * s / segs
            pts[i][s] = bm.verts.new((r * math.cos(a), r * math.sin(a), z))
    faces = []
    for s in range(segs):
        faces.append(bm.faces.new((top, pts[0][s], pts[0][(s + 1) % segs])))
    for i in range(rings - 1):
        for s in range(segs):
            s2 = (s + 1) % segs
            faces.append(bm.faces.new((pts[i][s], pts[i + 1][s], pts[i + 1][s2], pts[i][s2])))
    return faces


def lathe(bm, profile, segs=24, k=1.0):
    """A surface of revolution about +Z through profile [(r, z), ...], shaded k."""
    col = bm.loops.layers.color.verify()
    rings = [[bm.verts.new((r * math.cos(TAU * q / segs), r * math.sin(TAU * q / segs), z)) for q in range(segs)]
             for r, z in profile]
    for j in range(len(rings) - 1):
        for q in range(segs):
            q2 = (q + 1) % segs
            f = bm.faces.new((rings[j][q], rings[j][q2], rings[j + 1][q2], rings[j + 1][q]))
            for loop in f.loops:
                loop[col] = (k, k, k, 1.0)


def dome_z(R, H, z0, r):
    return z0 + H * max(0.0, 1 - (r / R) ** 2)


def tube(bm, pts, r0, r1=None, segs=6):
    """A tapered tube along a polyline of Vectors."""
    r1 = r0 if r1 is None else r1
    rings = []
    n = len(pts)
    for k, p in enumerate(pts):
        t = (pts[min(n - 1, k + 1)] - pts[max(0, k - 1)]).normalized()
        a = t.orthogonal().normalized()
        b = t.cross(a)
        r = r0 + (r1 - r0) * k / (n - 1)
        rings.append([bm.verts.new(p + (a * math.cos(TAU * s / segs) + b * math.sin(TAU * s / segs)) * r)
                      for s in range(segs)])
    for k in range(n - 1):
        for s in range(segs):
            s2 = (s + 1) % segs
            bm.faces.new((rings[k][s], rings[k][s2], rings[k + 1][s2], rings[k + 1][s]))
    return [v for ring in rings for v in ring]


def curve(p0, d0, length, droop, steps=8):
    """Points along a gently curving filament starting at p0 heading d0."""
    pts, p, d = [], p0.copy(), d0.normalized()
    for k in range(steps + 1):
        pts.append(p.copy())
        d = (d + Vector((0, 0, -droop / steps))).normalized()
        p += d * (length / steps)
    return pts


# ================================================================ scene
class Parts:
    """Meshes of one flower, grouped by how they are coloured."""

    def __init__(self):
        self.tint = bmesh.new()
        self.tint.loops.layers.color.verify()
        self.keep = {}  # colour (r, g, b) -> bmesh

    def k(self, rgb):
        if rgb not in self.keep:
            self.keep[rgb] = bmesh.new()
        return self.keep[rgb]


def hsl(h, s, l):
    """HSL (deg, %, %) to linear RGB for Blender materials."""
    import colorsys
    r, g, b = colorsys.hls_to_rgb(h / 360, l / 100, s / 100)
    lin = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (round(lin(r), 4), round(lin(g), 4), round(lin(b), 4))


# The petals are photographed at three strengths of pigment at once. Light in
# the red, green and blue channels never mixes, so a petal that reflects 92% of
# red, 40% of green and 4% of blue gives, in one render, three pictures: a
# nearly white flower, a mid-toned one and a nearly black one, each with its
# own true bounce light, glow and sheen. The site rebuilds a flower of any
# colour by blending the three (tintFilter in flowers.js, which has the same
# numbers), so colour deepens in the folds as it does in a real flower.
PIGMENTS = (0.92, 0.40, 0.04)
PACK = (1.0, 1.5, 2.5)  # see pack()


def math_node(nt, op, a, b=None, c=None):
    n = nt.nodes.new('ShaderNodeMath')
    n.operation = op
    for i, x in enumerate((a, b, c)):
        if x is None:
            continue
        if isinstance(x, (int, float)):
            n.inputs[i].default_value = x
        else:
            nt.links.new(x, n.inputs[i])
    return n.outputs[0]


def noise_node(nt, vector, scale, detail=2.0):
    n = nt.nodes.new('ShaderNodeTexNoise')
    n.inputs['Scale'].default_value = scale
    n.inputs['Detail'].default_value = detail
    if vector is not None:
        nt.links.new(vector, n.inputs['Vector'])
    return n.outputs['Fac']


def albedo_node(nt, rgb):
    """The material's own colour, in a node that light_mode() can find."""
    n = nt.nodes.new('ShaderNodeRGB')
    n.name = 'albedo'
    n.outputs[0].default_value = (*rgb, 1)
    return n.outputs[0]


def light_mode(obs, tint):
    """tint=True: photograph the petals at the three PIGMENTS, with everything
    else a neutral grey, so that it does not colour them. tint=False: true
    colours, with the tinted petals neutral, for the parts that keep theirs."""
    for ob, is_tint in obs:
        n = ob.data.materials[0].node_tree.nodes.get('albedo')
        if n is None:
            continue
        if 'own' not in ob:
            ob['own'] = list(n.outputs[0].default_value)[:3]
        own = tuple(ob['own'])
        lum = 0.21 * own[0] + 0.72 * own[1] + 0.07 * own[2]
        rgb = own if is_tint == tint else (lum,) * 3 if tint else (0.55,) * 3
        n.outputs[0].default_value = (*rgb, 1)


def mat_tint():
    m = bpy.data.materials.new('tint')
    petal_surface(m.node_tree, PIGMENTS)
    return m


def petal_surface(nt, rgb):
    """A petal (or leaf): thin, softly glossy, veined, letting light through."""
    bsdf = nt.nodes['Principled BSDF']
    bsdf.inputs['Roughness'].default_value = 0.48
    bsdf.inputs['Specular IOR Level'].default_value = 0.32
    bsdf.inputs['Sheen Weight'].default_value = 0.12
    bsdf.inputs['Sheen Roughness'].default_value = 0.35
    vc = nt.nodes.new('ShaderNodeVertexColor')
    vc.layer_name = 'Col'
    sep = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(vc.outputs['Color'], sep.inputs[0])
    k = sep.outputs[0]
    uv = nt.nodes.new('ShaderNodeUVMap').outputs['UV']   # petal() lays out the UVs: v along
    co = nt.nodes.new('ShaderNodeTexCoord').outputs['Object']

    def stretched(sx, sy, detail):
        mp = nt.nodes.new('ShaderNodeMapping')
        mp.inputs['Scale'].default_value = (sx, sy, 1)
        nt.links.new(uv, mp.inputs['Vector'])
        return noise_node(nt, mp.outputs['Vector'], 1.0, detail)
    veins, fine = stretched(20, 1.0, 2), stretched(70, 3, 2)
    blotch, grain = noise_node(nt, co, 3.2, 3), noise_node(nt, co, 90, 2)
    # Pigment is a filter: twice as much of it squares the colour. Petals carry
    # more at the claw (where the shade k is low) and along the veins, and it is
    # never laid down evenly. White petals hardly change; coloured ones deepen.
    conc = math_node(nt, 'MULTIPLY_ADD', math_node(nt, 'SUBTRACT', 1.0, k), 1.3, 0.92)
    conc = math_node(nt, 'ADD', conc, math_node(nt, 'MULTIPLY', math_node(nt, 'SUBTRACT', veins, 0.5), 0.35))
    conc = math_node(nt, 'ADD', conc, math_node(nt, 'MULTIPLY', math_node(nt, 'SUBTRACT', blotch, 0.5), 0.7))
    conc = math_node(nt, 'MAXIMUM', conc, 0.5)
    power = nt.nodes.new('ShaderNodeVectorMath')
    power.operation = 'POWER'
    nt.links.new(albedo_node(nt, rgb), power.inputs[0])
    nt.links.new(conc, power.inputs[1])
    # only markings (spots, blotches: k below 0.2) are dark in every colour
    mark = nt.nodes.new('ShaderNodeMapRange')
    mark.interpolation_type = 'SMOOTHSTEP'
    mark.inputs['From Min'].default_value, mark.inputs['From Max'].default_value = 0.06, 0.2
    mark.inputs['To Min'].default_value, mark.inputs['To Max'].default_value = 0.1, 1.0
    nt.links.new(k, mark.inputs['Value'])
    mul = nt.nodes.new('ShaderNodeVectorMath')
    mul.operation = 'SCALE'
    nt.links.new(power.outputs['Vector'], mul.inputs[0])
    nt.links.new(math_node(nt, 'MULTIPLY', math_node(nt, 'POWER', k, 0.18), mark.outputs['Result']), mul.inputs['Scale'])
    color = mul.outputs['Vector']
    nt.links.new(color, bsdf.inputs['Base Color'])
    # relief: ribs along the petal, finer lines between them, a crisp cell texture
    height = math_node(nt, 'ADD', math_node(nt, 'MULTIPLY', veins, 0.6),
                       math_node(nt, 'ADD', math_node(nt, 'MULTIPLY', fine, 0.3), math_node(nt, 'MULTIPLY', grain, 0.1)))
    bump = nt.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.22
    bump.inputs['Distance'].default_value = 0.03
    nt.links.new(height, bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    # petals are thin: a good part of the light passes through, so they glow
    tr = nt.nodes.new('ShaderNodeBsdfTranslucent')
    mix = nt.nodes.new('ShaderNodeMixShader')
    mix.inputs['Fac'].default_value = 0.38
    nt.links.new(color, tr.inputs['Color'])
    nt.links.new(bump.outputs['Normal'], tr.inputs['Normal'])
    nt.links.new(bsdf.outputs['BSDF'], mix.inputs[1])
    nt.links.new(tr.outputs['BSDF'], mix.inputs[2])
    nt.links.new(mix.outputs['Shader'], nt.nodes['Material Output'].inputs['Surface'])


def mat_keep(rgb, petals=False):
    m = bpy.data.materials.new('keep')
    nt = m.node_tree
    if petals:
        petal_surface(nt, rgb)
        return m
    # nothing in a flower is perfectly even: mottle the colour and the surface a little
    bsdf = nt.nodes['Principled BSDF']
    bsdf.inputs['Roughness'].default_value = 0.55
    bsdf.inputs['Subsurface Weight'].default_value = 0.3
    bsdf.inputs['Subsurface Radius'].default_value = (1, 0.7, 0.4)
    bsdf.inputs['Subsurface Scale'].default_value = 0.02
    noise = noise_node(nt, nt.nodes.new('ShaderNodeTexCoord').outputs['Object'], 22, 4)
    mottle = nt.nodes.new('ShaderNodeMapRange')
    mottle.inputs['From Min'].default_value, mottle.inputs['From Max'].default_value = 0.3, 0.7
    mottle.inputs['To Min'].default_value, mottle.inputs['To Max'].default_value = 0.72, 1.18
    nt.links.new(noise, mottle.inputs['Value'])
    mul = nt.nodes.new('ShaderNodeVectorMath')
    mul.operation = 'SCALE'
    nt.links.new(albedo_node(nt, rgb), mul.inputs[0])
    nt.links.new(mottle.outputs['Result'], mul.inputs['Scale'])
    nt.links.new(mul.outputs['Vector'], bsdf.inputs['Base Color'])
    bump = nt.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.2
    bump.inputs['Distance'].default_value = 0.03
    nt.links.new(noise, bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    return m


def develop(im):
    """Print the picture: lift the middle tones and ease the highlights off, as
    film does, in slightly warm light. Tinted layers are graded by the page
    instead (LIGHT, VIVID and PRINT in flowers.js)."""
    lut = []
    for gain in (1.3, 1.2, 1.08):  # in linear light, so ** 1/2.4 of it here
        lut += [round(255 * (1 - (1 - min(1.0, x / 255 * gain ** (1 / 2.4))) ** 1.4)) for x in range(256)]
    return im.point(lut + list(range(256)))


def pack(im):
    """Ready a tinted layer for WebP, which keeps colour at low quality: put the
    three channels on curves (value ** 1/PACK, in linear light) that bring them
    close to one grey. The page's filter undoes it."""
    lut = []
    for g in PACK:
        for x in range(256):
            x /= 255
            v = (x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) ** (1 / g)
            lut.append(round(255 * (v * 12.92 if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055)))
    return im.point(lut + list(range(256)))


def to_objects(parts, petals_keep=None):
    """Turn Parts into Blender objects. Returns [(object, is_tint)]."""
    obs = []

    def add(bm, name, mat, is_tint, soft):
        if not bm.verts:
            bm.free()
            return
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        ob = bpy.data.objects.new(name, me)
        bpy.context.collection.objects.link(ob)
        for p in me.polygons:
            p.use_smooth = True
        if soft:
            sol = ob.modifiers.new('thick', 'SOLIDIFY')
            sol.thickness = 0.005
            sol.offset = 0
            sub = ob.modifiers.new('smooth', 'SUBSURF')
            sub.levels = sub.render_levels = 2
        me.materials.append(mat)
        obs.append((ob, is_tint))

    if petals_keep:  # e.g. sunflower: petals in fixed colour, nothing tinted
        add(parts.tint, 'petals', mat_keep(petals_keep, petals=True), False, True)
    else:
        add(parts.tint, 'petals', mat_tint(), True, True)
    for rgb, bm in parts.keep.items():
        # leaves and bracts made with petal() carry shading and vein UVs: give
        # them the petal surface (veined, a little translucent) in their own colour
        leafy = bool(bm.loops.layers.uv) and bool(bm.loops.layers.color)
        if leafy:
            col = bm.loops.layers.color.active
            for f in bm.faces:
                for loop in f.loops:
                    if loop[col][3] == 0:  # parts added without a shade: full colour
                        loop[col] = (1, 1, 1, 1)
        add(bm, 'keep', mat_keep(rgb, petals=leafy), False, leafy)
    return obs


def use_gpu(sc):
    """Render on the GPU when DEVICE=GPU and Cycles can find one."""
    if os.environ.get('DEVICE', '').upper() != 'GPU':
        return
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for kind in (os.environ.get('GPU_TYPE'), 'OPTIX', 'CUDA', 'HIP', 'METAL', 'ONEAPI'):
        if not kind:
            continue
        try:
            prefs.compute_device_type = kind.upper()
        except TypeError:
            continue
        prefs.get_devices()
        if any(d.type == kind.upper() for d in prefs.devices):
            for d in prefs.devices:
                d.use = d.type == kind.upper()
            sc.cycles.device = 'GPU'
            return
    print('DEVICE=GPU but no GPU found: rendering on the CPU', flush=True)


def argv():
    """Our arguments: after `--` inside Blender, otherwise all of them."""
    return sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]


def aim(ob, direction):
    """Point a light so that it shines along `direction`."""
    ob.rotation_euler = Vector(direction).to_track_quat('-Z', 'Y').to_euler()


def light_rig(cam):
    """Place the lights relative to the camera (cam: its 3x3 rotation).

    Whatever the camera looks at is the bouquet seen from the front, so the
    lights keep their place in the picture: the key from the upper left and a
    little in front (matching the bouquet's drop shadows), the rim from
    behind on the right, a weak fill from the front right.
    """
    aim(bpy.data.objects['key'], cam @ Vector((0.5, -0.55, -0.67)))
    aim(bpy.data.objects['rim'], cam @ Vector((-0.45, -0.5, 0.74)))
    fill = bpy.data.objects['fill']
    fill.location = cam @ Vector((3, 1.5, 3.2))
    aim(fill, -fill.location)


def setup_scene(res_x, res_y, samples):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    use_gpu(sc)
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces, sc.cycles.diffuse_bounces = 7, 6   # light finds its way deep into the folds
    sc.cycles.glossy_bounces, sc.cycles.transmission_bounces = 1, 2
    sc.cycles.caustics_reflective = sc.cycles.caustics_refractive = False
    sc.cycles.adaptive_threshold = 0.03
    sc.render.use_persistent_data = True
    if os.environ.get('THREADS'):
        sc.render.threads_mode, sc.render.threads = 'FIXED', int(os.environ['THREADS'])
    sc.render.film_transparent = True
    sc.render.resolution_x, sc.render.resolution_y = res_x, res_y
    sc.view_settings.view_transform = 'Standard'
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    world = bpy.data.worlds.new('w')
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = float(os.environ.get('AMB', 0.4))
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (1, 1, 1, 1)
    sc.world = world
    for name, kind, energy, size in (('key', 'SUN', 3.0, rad(28)),   # a big soft source, like window light
                                     ('rim', 'SUN', 1.5, rad(25)),   # back light through the petals
                                     ('fill', 'AREA', 10, 4)):
        light = bpy.data.objects.new(name, bpy.data.lights.new(name, kind))
        light.data.energy = energy
        if kind == 'SUN':
            light.data.angle = size
        else:
            light.data.size = size
        sc.collection.objects.link(light)
    light_rig(Matrix.Identity(3))
    return sc


def frame(sc, obs, tilt_deg, centred):
    """Orthographic camera tilted `tilt_deg` from straight down, fitted to the flower.

    centred=True keeps the flower's axis (origin) in the middle of the frame,
    so the site can place the image by the head's centre. Otherwise the
    camera centres on the bounding box (side views: tulips, spikes).
    """
    t = rad(tilt_deg)
    rot = Matrix.Rotation(t, 3, 'X')
    inv = rot.inverted()
    dg = bpy.context.evaluated_depsgraph_get()
    xs, ys = [], []
    for ob, _ in obs:
        me = ob.evaluated_get(dg).to_mesh()
        mw = ob.matrix_world
        for v in me.vertices:
            c = inv @ (mw @ v.co)
            xs.append(c.x)
            ys.append(c.y)
        ob.evaluated_get(dg).to_mesh_clear()
    if centred:
        cx = cy = 0.0
        hx = max(abs(min(xs)), abs(max(xs)))
        hy = max(abs(min(ys)), abs(max(ys)))
    else:
        cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
        hx, hy = (max(xs) - min(xs)) / 2, (max(ys) - min(ys)) / 2
    rx, ry = sc.render.resolution_x, sc.render.resolution_y
    aspect = rx / ry
    # Blender's ortho_scale spans the longer side of the image
    span = max(2 * hx, 2 * hy * aspect) if rx >= ry else max(2 * hy, 2 * hx / aspect)
    span *= 1.04
    if sc.camera:
        bpy.data.objects.remove(sc.camera)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = span
    cam.data.clip_end = 100
    cam.rotation_euler = (t, 0, 0)
    cam.location = rot @ Vector((cx, cy, 20))
    sc.collection.objects.link(cam)
    sc.camera = cam
    light_rig(rot)
    return span


def shoot(name, n, obs):
    """Photograph obs with the scene's camera into <name>-<n>.webp and -k.webp."""
    sc = bpy.context.scene
    has_keep = any(not t for _, t in obs)
    has_tint = any(t for _, t in obs)
    from PIL import Image
    files = {}
    # Two photographs: the petals at three pigment strengths, then the rest in
    # true colour. The first leaves the other parts out of sight (they still cast
    # shade), so the petals run on beneath them; in the second the petals only
    # punch their outline out of the picture (a holdout). Laid over each other,
    # the two have clean edges.
    for tint, suffix in ((True, ''), (False, '-k')):
        if not (has_tint if tint else has_keep):
            continue
        light_mode(obs, tint)
        for ob, t in obs:
            ob.visible_camera = t or not tint
            ob.is_holdout = t and not tint
        raw = sc.render.filepath = os.path.join(OUT, f'.{name}-{n}{suffix}.png')
        bpy.ops.render.render(write_still=True)
        im = Image.open(raw).convert('RGBA')
        path = os.path.join(OUT, f'{name}-{n}{suffix}.webp')
        (pack(im) if tint else develop(im)).save(path, quality=92, method=6)
        files[suffix] = os.path.basename(path)
        if os.environ.get('RAW_DIR'):  # keep the uncompressed picture too
            im.save(os.path.join(os.environ['RAW_DIR'], f'{name}-{n}{suffix}.png'))
        os.remove(raw)
    return files


def render(name, n, parts, tilt, res, samples, centred=True, petals_keep=None, spin=0.0, lean=None):
    """Render one image. lean=(degrees, direction) tips the whole flower over
    so it faces `direction` (degrees clockwise from the top of the image)
    while the lights stay where they are: the three-quarter views."""
    sc = bpy.context.scene
    # parts may be objects already built (several views of one flower)
    obs = to_objects(parts, petals_keep) if isinstance(parts, Parts) else parts
    sc.render.resolution_x, sc.render.resolution_y = res
    turn = Quaternion((0, 0, 1), spin)
    if lean:
        T, a = rad(lean[0]), rad(lean[1])
        to = Vector((math.sin(T) * math.sin(a), math.sin(T) * math.cos(a), math.cos(T)))
        turn = Vector((0, 0, 1)).rotation_difference(to) @ turn
    for ob, _ in obs:
        ob.rotation_mode = 'QUATERNION'
        ob.rotation_quaternion = turn
    bpy.context.view_layer.update()
    span = frame(sc, obs, tilt, centred)
    files = shoot(name, n, obs)
    print(f'wrote {name}-{n}', files, f'span={span:.3f}', flush=True)
    return {'tint': '' in files, 'keep': '-k' in files}


# ================================================================ flowers
# Each builder takes (rnd, openness 0..1) and returns (Parts, options).
# Sizes are in flower units: the outermost petals reach about 1.2 from the axis.

def fold(depth=0.5):
    """Shade for rosettes: more pigment low in the petal, paler toward the lip."""
    return lambda u, v, s: 1 - depth * (1 - min(1.0, v * 1.15) ** 1.3)


def rose(rnd, o):
    """A garden rose: a tight spiral heart, opening into broad petals whose lips roll back."""
    P = Parts()
    N = int(30 + 8 * o)
    phi = rnd.uniform(0, TAU)
    for i in range(N):
        t = i / (N - 1)
        rim = 0.05 + 1.02 * t ** (1.25 - 0.2 * o) + rnd.uniform(-0.012, 0.012)
        L = 0.72 + 0.5 * t ** 1.5 + rnd.uniform(-0.03, 0.03)
        whorl(P.tint, rnd, L, 0.3 + 0.36 * t ** 0.8, rim, phi=phi, r0=0.02 + 0.1 * t, lift=-0.12 - 0.22 * t,
              close=0.5 * (1 - t) ** 2, curl=(0.15 + 1.75 * t ** 1.1) * rnd.uniform(0.8, 1.15),
              reflex=0.32 * t ** 1.3, spiral=0.02 + 0.045 * t, ruffle=0.006 + 0.045 * t, organic=0.008 + 0.055 * t,
              freq=2.0, point=0.05 * t, notch=0.0, shade=fold(0.45))
        phi += GOLDEN + rnd.uniform(-0.12, 0.12)
    return P, {'base': (0.3, -0.3)}


def peony(rnd, o):
    """A full double peony: broad silky guard petals around a mass of ruffled ones."""
    P = Parts()
    phi = rnd.uniform(0, TAU)
    N = 76
    for i in range(N):
        t = i / (N - 1)
        guard = t > 0.78
        rim = 0.05 + (1.0 if guard else 0.92) * t ** 0.95 + rnd.uniform(-0.05, 0.05) * (1 - t)
        L = 0.74 + 0.42 * t ** 1.6 + rnd.uniform(-0.08, 0.08) * (0.4 if guard else 1)
        whorl(P.tint, rnd, L, (0.24 + 0.2 * t) if not guard else 0.56, rim, phi=phi, r0=0.02 + 0.12 * t,
              lift=-0.12 - 0.2 * t, close=0.75 * (1 - t) + 0.35 * (1 - o) * t, curl=rnd.uniform(0.0, 0.7) * t,
              spiral=0.03, ruffle=0.055 if not guard else 0.04, organic=0.045, freq=4.0 if not guard else 2.6,
              notch=rnd.uniform(0.0, 0.22) if not guard else rnd.uniform(0, 0.08), shade=fold(0.5))
        phi += (TAU * 0.3 if guard else GOLDEN) + rnd.uniform(-0.3, 0.3)
    return P, {'base': (0.3, -0.3)}


def ranunculus(rnd, o):
    """Dozens of paper-thin petals wrapped round a tight button."""
    P = Parts()
    N = 74
    phi = rnd.uniform(0, TAU)
    for i in range(N):
        t = i / (N - 1)
        whorl(P.tint, rnd, 0.62 + 0.42 * t ** 1.2, 0.2 + 0.4 * t ** 0.9, 0.07 + 0.95 * t ** (1.02 - 0.1 * o), phi=phi,
              r0=0.02 + 0.1 * t, lift=-0.1 - 0.16 * t, close=1.15 * (1 - t) ** 0.8 + 0.12, curl=0.35 * t ** 3,
              spiral=0.012 + 0.012 * t, ruffle=0.004 + 0.018 * t ** 2, organic=0.004 + 0.014 * t, freq=2.4,
              shade=fold(0.4), nu=20, nv=14)
        phi += GOLDEN + rnd.uniform(-0.06, 0.06)
    sphere(P.k(hsl(84, 42, 34)), Vector((0, 0, 0.3)), 0.07, (1, 1, 0.8), 14, 8)
    return P, {'base': (0.3, -0.3)}


def dahlia(rnd, o):
    P = Parts()
    N = 190
    phi0 = rnd.uniform(0, TAU)
    for i in range(N):
        t = i / (N - 1)
        L = 0.22 + 0.94 * t ** 0.75 + rnd.uniform(-0.03, 0.03)
        # soft spoon-shaped petals: cupped at the base, opening to a rounded point
        petal(P.tint, rnd, L, L * 0.3, shape='obovate', round_top=0.75, nu=10, nv=14,
              tilt=rad(4 + (72 + 12 * o) * t ** 1.05 + rnd.uniform(-4, 4)),
              bend=rad(10 + 22 * t), cup=1.6 - 0.5 * t, ruffle=0.012, organic=0.04,
              cupf=lambda v: 1.15 - 0.35 * v,
              r0=0.01 + 0.07 * t, lift=-0.15 * t,
              phi=phi0 + i * GOLDEN + rnd.uniform(-0.03, 0.03),
              shade=lambda u, v, s: 0.45 + 0.55 * min(1.0, v * 1.5) ** 0.8)
    return P, {'base': (0.34, -0.34)}


def sunflower(rnd, o):
    P = Parts()
    yellow = hsl(rnd.uniform(40, 47), 94, 52)
    R, H = 0.5, 0.07
    for ring_ in range(2):
        n = 21
        for i in range(n):
            petal(P.tint, rnd, 0.62 + rnd.uniform(-0.05, 0.05), 0.15, shape='lance',
                  tilt=rad(80 + 8 * ring_ + rnd.uniform(-5, 5)), bend=rad(rnd.uniform(-8, 22)),
                  cup=0.6, ruffle=0.02, r0=R * 0.92, lift=-0.02 - 0.02 * ring_, midrib=0.15,
                  phi=(i + 0.5 * ring_) * TAU / n + rnd.uniform(-0.06, 0.06))
    # seed head: a dome covered in florets, darker toward the middle
    dome(P.k(hsl(28, 50, 12)), R, H, z0=0.0)
    cols = [hsl(20, 55, 10), hsl(26, 55, 16), hsl(36, 60, 28), hsl(80, 35, 22)]
    for i in range(1, 520):
        rr = math.sqrt(i / 520) * R * 0.97
        a = i * GOLDEN
        c = cols[3] if rr < R * 0.18 else cols[2] if rr > R * 0.86 else cols[i % 2]
        z = dome_z(R, H, 0.0, rr)
        sphere(P.k(c), Vector((rr * math.cos(a), rr * math.sin(a), z)), 0.016 + 0.006 * rr / R, (1, 1, 0.8), 6, 4)
    return P, {'petals_keep': yellow}


def daisy(rnd, o):
    P = Parts()
    R, H = 0.24, 0.12
    for ring_ in range(2):
        n = rnd.randint(13, 15)
        for i in range(n):
            petal(P.tint, rnd, 0.95 + rnd.uniform(-0.06, 0.05), 0.125, shape='strap', round_top=0.12,
                  tilt=rad(74 + 8 * ring_ + rnd.uniform(-6, 6)), bend=rad(rnd.uniform(0, 25)),
                  cup=0.3, ruffle=0.03, r0=R * 0.85, lift=0.02 - 0.02 * ring_, midrib=0.1,
                  phi=(i + 0.5 * ring_) * TAU / n + rnd.uniform(-0.05, 0.05), nu=8)
    disc(P, rnd, R, H, [hsl(44, 92, 50), hsl(40, 90, 42)], 170, 0.017)
    return P, {}


def disc(P, rnd, R, H, cols, n, fr):
    dome(P.k(cols[1]), R, H)
    for i in range(1, n):
        rr = math.sqrt(i / n) * R * 0.95
        a = i * GOLDEN
        sphere(P.k(cols[i % 3 == 0]), Vector((rr * math.cos(a), rr * math.sin(a), dome_z(R, H, 0, rr))),
               fr, (1, 1, 0.9), 6, 4)


def cosmos(rnd, o):
    P = Parts()
    phi0 = rnd.uniform(0, TAU)
    for i in range(8):
        petal(P.tint, rnd, 1.0 + rnd.uniform(-0.05, 0.05), 0.42, shape='wedge', round_top=0.15,
              teeth=0.08, tilt=rad(66 + 12 * o + rnd.uniform(-5, 5)), bend=rad(10),
              cup=0.35, ruffle=0.04, r0=0.12, lift=0.0,
              phi=phi0 + i * TAU / 8 + rnd.uniform(-0.08, 0.08), shade=veined(0.14, 0.35))
    disc(P, rnd, 0.17, 0.1, [hsl(46, 92, 52), hsl(38, 90, 40)], 70, 0.022)
    return P, {}


def anemone(rnd, o):
    P = Parts()
    phi0 = rnd.uniform(0, TAU)
    for i in range(6):
        petal(P.tint, rnd, 1.0, 0.52, shape='round', tilt=rad(58 + 18 * o + rnd.uniform(-5, 5)),
              bend=rad(14), cup=0.7, ruffle=0.03, r0=0.1, lift=-0.04,
              phi=phi0 + i * TAU / 6 + rnd.uniform(-0.1, 0.1), shade=veined(0.06, 0.45))
    for i in range(5):
        petal(P.tint, rnd, 0.84, 0.46, shape='round', tilt=rad(44 + 18 * o + rnd.uniform(-5, 5)),
              bend=rad(14), cup=0.8, ruffle=0.03, r0=0.08, lift=-0.02,
              phi=phi0 + (i + 0.5) * TAU / 5 + rnd.uniform(-0.1, 0.1), shade=veined(0.06, 0.45))
    ink, ink2 = hsl(250, 30, 12), hsl(250, 25, 22)
    dome(P.k(ink), 0.15, 0.13, z0=0.02)
    for i in range(48):
        a = i * TAU / 48 + rnd.uniform(-0.05, 0.05)
        p0 = Vector((0.12 * math.cos(a), 0.12 * math.sin(a), 0.05))
        pts = curve(p0, Vector((math.cos(a), math.sin(a), 1.1)), rnd.uniform(0.14, 0.2), 0.3, 3)
        tube(P.k(ink), pts, 0.007, 0.005, 4)
        sphere(P.k(ink2), pts[-1], 0.016, (1, 1, 1), 6, 4)
    return P, {}


def poppy(rnd, o):
    """Four crepe-paper petals, two over two, around a ribbed pod."""
    P = Parts()
    phi0 = rnd.uniform(0, TAU)
    for i in range(4):
        inner = i > 1
        whorl(P.tint, rnd, 1.12 - 0.08 * inner, 0.92 - 0.04 * inner, (0.86 if inner else 0.98) - 0.12 * (1 - o),
              phi=phi0 + i * math.pi + (math.pi / 2 if inner else 0) + rnd.uniform(-0.12, 0.12), r0=0.06,
              lift=-0.05 + 0.03 * inner, close=0.35 * (1 - o), curl=0.35 + 0.3 * o, spiral=0.05, ruffle=0.055,
              organic=0.07, freq=4.5, reflex=0.05, shade=blotched, nu=40, nv=30)
    pod, dark = hsl(86, 40, 40), hsl(80, 25, 18)
    sphere(P.k(pod), Vector((0, 0, 0.1)), 0.13, (1, 1, 0.9), 20, 12)
    sphere(P.k(dark), Vector((0, 0, 0.205)), 0.09, (1, 1, 0.25), 20, 8)
    for i in range(10):
        a = i * TAU / 10
        tube(P.k(hsl(60, 25, 34)), [Vector((0, 0, 0.232)), Vector((0.085 * math.cos(a), 0.085 * math.sin(a), 0.214))], 0.008, 0.007, 5)
    stamen, tips = hsl(260, 25, 10), hsl(40, 22, 22)
    for i in range(130):
        a = rnd.uniform(0, TAU)
        p0 = Vector((0.1 * math.cos(a), 0.1 * math.sin(a), 0.03))
        pts = curve(p0, Vector((math.cos(a), math.sin(a), rnd.uniform(0.7, 2.2))), rnd.uniform(0.15, 0.26), 0.2, 3)
        tube(P.k(stamen), pts, 0.004, 0.003, 4)
        sphere(P.k(tips), pts[-1], 0.012, (1, 1, 1.5), 6, 4)
    return P, {}


def lily(rnd, o):
    P = Parts()
    phi0 = rnd.uniform(0, TAU)
    for ring_ in range(2):
        for i in range(3):
            petal(P.tint, rnd, 1.15 - 0.05 * ring_, 0.27 + 0.04 * ring_, shape='lance', round_top=0.0,
                  tilt=rad(34 + 6 * ring_ + rnd.uniform(-5, 5)), bend=rad(80 + 30 * o + rnd.uniform(-8, 8)),
                  cup=0.55, reflex=0.25, ruffle=0.05, midrib=0.35, r0=0.05, lift=-0.1,
                  phi=phi0 + (i + 0.5 * ring_) * TAU / 3 + rnd.uniform(-0.06, 0.06),
                  shade=speckled(rnd), nu=12, nv=22)
    fil, anther, pist = hsl(80, 35, 72), hsl(20, 70, 30), hsl(90, 40, 55)
    for i in range(6):
        a = phi0 + i * TAU / 6 + 0.5 + rnd.uniform(-0.15, 0.15)
        pts = curve(Vector((0, 0, 0)), Vector((math.cos(a) * 0.55, math.sin(a) * 0.55, 1)), 0.62, 0.35, 8)
        tube(P.k(fil), pts, 0.012, 0.008, 6)
        d = Vector((-math.sin(a), math.cos(a), 0))
        M = Matrix.Translation(pts[-1]) @ Vector((0, 0, 1)).rotation_difference(d).to_matrix().to_4x4()
        sphere(P.k(anther), Vector((0, 0, 0)), 0.05, (0.5, 0.5, 1.5), 8, 6, M=M)
    pts = curve(Vector((0, 0, 0)), Vector((0.15, 0.05, 1)), 0.7, 0.25, 8)
    tube(P.k(pist), pts, 0.016, 0.012, 6)
    sphere(P.k(pist), pts[-1], 0.035, (1, 1, 0.7), 8, 6)
    return P, {}


def tulip_hw(v):
    """A tulip tepal: broad low down, a rounded shoulder, a soft point."""
    rise = 0.36 + 0.64 * math.sin(min(1.0, v / 0.48) * math.pi / 2)
    fall = max(0.0, 1 - max(0.0, (v - 0.48) / 0.52) ** 2.1) ** 0.5
    return 0.02 + 0.98 * rise * fall


def tulip(rnd, o):
    """An egg-shaped cup: three inner tepals, three outer ones lapped over them."""
    P = Parts()
    phi0 = rnd.uniform(0, TAU)
    for ring_ in (1, 0):  # inner three, then the outer three
        for i in range(3):
            L = 1.24 - 0.1 * ring_ + rnd.uniform(-0.03, 0.03)
            flare = rad(86 - 8 * ring_)
            close = rad(32 - 20 * o + rnd.uniform(-2, 2))
            flick = rad(rnd.uniform(4, 12)) * (0.2 + o)

            def lean(v, flare=flare, close=close, flick=flick):
                # out from the stem, up the side of the cup, in toward the mouth,
                # with the very tip turning out a touch
                return (flare * math.exp(-3.7 * v) - rad(5) - close * v ** 2
                        + flick * max(0.0, (v - 0.8) / 0.2) ** 2)
            whorl(P.tint, rnd, L, 0.5 - 0.05 * ring_, 0.5, shape=tulip_hw, leanf=lean, spiral=0.028,
                  phi=phi0 + (i + 0.5 * ring_) * TAU / 3 + rnd.uniform(-0.05, 0.05), r0=0.075 - 0.025 * ring_,
                  lift=0.015 * ring_, ruffle=0.012, organic=0.016, freq=2.0, nu=24, nv=30,
                  shade=lambda u, v, s: (0.5 + 0.5 * min(1.0, v * 1.5) ** 0.7) * (1 - 0.12 * math.exp(-(u / 0.12) ** 2)))
    return P, {'centred': False}


def ribbed_bud(bm, M, L, R, ribs=7, k=0.6):
    """A ribbed, barrel-shaped calyx along +Z (lavender), moved by M."""
    segs, rings = ribs * 2, 7
    col = bm.loops.layers.color.verify()
    ring_v = []
    for j in range(rings + 1):
        t = j / rings
        rr = R * (0.42 + 0.58 * math.sin(math.pi * min(1.0, t * 0.82 + 0.1)) ** 0.7)
        if j == rings:
            rr *= 0.55
        ring_v.append([bm.verts.new(M @ Vector((rr * (1 + 0.14 * math.cos(ribs * TAU * q / segs)) * math.cos(TAU * q / segs),
                                                rr * (1 + 0.14 * math.cos(ribs * TAU * q / segs)) * math.sin(TAU * q / segs),
                                                L * t))) for q in range(segs)])
    caps = [bm.verts.new(M @ Vector((0, 0, -0.02 * L))), bm.verts.new(M @ Vector((0, 0, L * 0.97)))]
    faces = []
    for q in range(segs):
        q2 = (q + 1) % segs
        faces.append(bm.faces.new((caps[0], ring_v[0][q2], ring_v[0][q])))
        faces.append(bm.faces.new((caps[1], ring_v[-1][q], ring_v[-1][q2])))
        for j in range(rings):
            faces.append(bm.faces.new((ring_v[j][q], ring_v[j][q2], ring_v[j + 1][q2], ring_v[j + 1][q])))
    for f in faces:
        for q, loop in enumerate(f.loops):
            loop[col] = (k, k, k, 1.0)
    return faces


def lavender(rnd, o):
    """Whorls of ribbed calyces up a bare stem, some with their little flowers open."""
    P = Parts()
    Ltot = 4.2
    stem = hsl(105, 24, 40)
    lean = rnd.uniform(-0.08, 0.08)
    axis = lambda z: Vector((lean * (z / Ltot) ** 2 * Ltot * 0.5, 0, z))
    tube(P.k(stem), [axis(Ltot * q / 10) for q in range(11)], 0.034, 0.018, 8)
    bract = hsl(70, 22, 44)
    n = rnd.randint(9, 11)
    for i in range(n):
        t = i / (n - 1)
        z = Ltot * (0.4 + 0.585 * t ** 0.82)      # lower whorls stand apart, upper ones crowd
        s = 1.0 - 0.38 * t
        m = rnd.randint(7, 9) if t < 0.9 else 5
        a0 = rnd.uniform(0, TAU)
        for k in range(m):
            a = a0 + k * TAU / m + rnd.uniform(-0.2, 0.2)
            el = rad(34 + 30 * t + rnd.uniform(-8, 8))
            d = Vector((math.cos(a) * math.cos(el), math.sin(a) * math.cos(el), math.sin(el)))
            M = (Matrix.Translation(axis(z + rnd.uniform(-0.03, 0.03)) + d * 0.03)
                 @ Vector((0, 0, 1)).rotation_difference(d).to_matrix().to_4x4()
                 @ Matrix.Rotation(rnd.uniform(0, TAU), 4, 'Z'))
            Lc = (0.27 + rnd.uniform(-0.03, 0.03)) * s
            ribbed_bud(P.tint, M, Lc, 0.066 * s, k=rnd.uniform(0.42, 0.56))
            if rnd.random() < 0.5 * (1 - t ** 3):   # an open flower: two lobes up, three down
                vs = []
                cs = s * rnd.uniform(0.85, 1.1)
                for ph, big in ((0.5, 1.25), (-0.5, 1.25), (math.pi, 1.0), (math.pi - 1.0, 0.9), (math.pi + 1.0, 0.9)):
                    vs += petal(P.tint, rnd, 0.1 * cs * big, 0.05 * cs * big, shape='round', round_top=0.4,
                                tilt=rad(62 + rnd.uniform(-10, 10)), bend=rad(20), cup=0.4, ruffle=0.05,
                                r0=0.012 * cs, phi=ph, nu=4, nv=5, shade=lambda u, v, s_: 0.86 + 0.14 * v)
                transform(vs, M @ Matrix.Translation((0, 0, Lc * 1.02)))
        for k in range(2):   # the small papery bracts under each whorl
            a = a0 + k * math.pi
            vs = petal(P.k(bract), rnd, 0.16 * s, 0.07 * s, shape='point', round_top=0.0, tilt=rad(58), cup=0.5,
                       r0=0.02, phi=a, nu=4, nv=5)
            transform(vs, Matrix.Translation(axis(z - 0.05)))
    return P, {'centred': False}


def spike(rnd, o, kind):
    """Delphinium / stock: florets up a stem, seen from the side."""
    P = Parts()
    Ltot = 4.2
    stem = hsl(110, 30, 30)
    tube(P.k(stem), [Vector((0, 0, z)) for z in (0, Ltot * 0.5, Ltot * 0.99)], 0.035, 0.02, 8)
    delph = kind == 'delphinium'
    n = 24 if delph else 30
    eye = hsl(50, 40, 90) if delph else hsl(48, 80, 62)
    bee = hsl(48, 30, 94)
    for i in range(n):
        t = i / (n - 1)
        z = Ltot * (0.2 + 0.78 * t ** 0.92)
        size = (0.5 if delph else 0.44) * (1 - 0.6 * t)
        a = i * GOLDEN + rnd.uniform(-0.2, 0.2)
        d = Vector((math.cos(a), math.sin(a), 0.2 + 0.6 * t)).normalized()
        M = (Matrix.Translation(Vector((0, 0, z)) + d * size * 0.42) @ Vector((0, 0, 1)).rotation_difference(d).to_matrix().to_4x4()
             @ Matrix.Rotation(rnd.uniform(0, TAU), 4, 'Z'))
        # each floret on its own short stalk
        tube(P.k(stem), [Vector((0, 0, z - size * 0.25)), Vector((0, 0, z)) + d * size * 0.4], 0.014, 0.01, 5)
        vs, vk = [], []
        if t > 0.84:  # buds near the tip
            vs += sphere(P.tint, Vector((0, 0, 0.0)), size * 0.36, (1, 1, 1.5), 10, 6)
            paint(P.tint, {f for v in vs for f in v.link_faces}, 0.7)
        else:
            npet = 5 if delph else 4
            for k in range(npet):
                vs += petal(P.tint, rnd, size, size * (0.42 if delph else 0.5), shape='round',
                            tilt=rad(64 + rnd.uniform(-9, 9)), bend=rad(18), cup=0.5,
                            ruffle=0.05 if delph else 0.12, crinkle=0.0 if delph else 0.03,
                            r0=size * 0.08, phi=k * TAU / npet + rnd.uniform(-0.1, 0.1), nu=8, nv=8,
                            shade=veined(0.06, 0.5))
            if delph:   # the pale "bee" at the heart of the flower
                for k in range(4):
                    vk += petal(P.k(bee), rnd, size * 0.24, size * 0.09, shape='obovate', tilt=rad(28), cup=0.8,
                                r0=size * 0.03, phi=k * TAU / 4 + 0.4, nu=4, nv=5)
            else:       # stock is double: a ruffled inner whorl
                for k in range(5):
                    vs += petal(P.tint, rnd, size * 0.62, size * 0.36, shape='round', tilt=rad(36 + rnd.uniform(-8, 8)),
                                bend=rad(20), cup=0.9, ruffle=0.14, crinkle=0.04, r0=size * 0.04,
                                phi=k * TAU / 5 + 0.6 + rnd.uniform(-0.15, 0.15), nu=8, nv=8,
                                shade=lambda u, v, s_: 0.62 + 0.38 * v)
                sphere(P.k(eye), Vector((0, 0, 0.02)), size * 0.1, (1, 1, 0.6), 8, 6, M=M)
        transform(vs + vk, M)
    return P, {'centred': False}


def orient(verts, pos, normal, spin=0.0):
    """Move verts built around the origin (axis +Z) to pos, facing normal."""
    M = (Matrix.Translation(pos) @ Vector((0, 0, 1)).rotation_difference(normal).to_matrix().to_4x4()
         @ Matrix.Rotation(spin, 4, 'Z'))
    transform(verts, M)
    return M


def sepal(v):
    """A hydrangea sepal: a rounded diamond."""
    return max(0.0, math.sin(math.pi * (0.1 + 0.9 * v) ** 1.15)) ** 0.62 if v < 0.995 else 0.0


def hydrangea(rnd, o):
    """A mophead: a loose, lumpy dome of overlapping four-sepalled florets."""
    P = Parts()
    n = 150
    lump = [(rnd.uniform(0, TAU), rnd.uniform(0, TAU), rnd.uniform(1.5, 3.5)) for _ in range(3)]
    # the shaded inside of the head, seen in the gaps between florets
    sphere(P.k(hsl(105, 28, 15)), Vector((0, 0, -0.12)), 0.74, (1, 1, 0.9), 24, 12)
    bead = hsl(70, 45, 72)
    for i in range(n):
        # Fibonacci points over a cap of the sphere
        z = 1 - (i + 0.5) / n * (1 - math.cos(rad(122)))
        rr = math.sqrt(max(0.0, 1 - z * z))
        a = i * GOLDEN + rnd.uniform(-0.12, 0.12)
        nrm = Vector((rr * math.cos(a), rr * math.sin(a), z))
        R = 0.9 + sum(0.035 * math.sin(f * a + p1) * math.sin(f * z * 2 + p2) for p1, p2, f in lump) + rnd.uniform(-0.05, 0.05)
        pos = nrm * R + Vector((0, 0, -0.12))
        face = (nrm + Vector((rnd.uniform(-0.17, 0.17), rnd.uniform(-0.17, 0.17), rnd.uniform(0.0, 0.2)))).normalized()
        k = rnd.uniform(0.7, 1.0)
        size = rnd.uniform(0.21, 0.27)
        m = 5 if rnd.random() < 0.15 else 4
        vs = []
        for j in range(m):
            big = 1.0 if j % 2 == 0 else rnd.uniform(0.82, 0.95)
            vs += petal(P.tint, rnd, size * big, size * big * rnd.uniform(0.6, 0.7), shape=sepal, round_top=0.0,
                        tilt=rad(82 + rnd.uniform(-7, 5)), bend=rad(rnd.uniform(-4, 10)), cup=rnd.uniform(0.08, 0.28),
                        ruffle=0.03, skew=0.04, r0=0.012, lift=0.003 * (j % 2),
                        phi=j * TAU / m + rnd.uniform(-0.14, 0.14), nu=10, nv=10,
                        shade=lambda u, v, s, k=k: k * (0.55 + 0.45 * min(1.0, v * 1.7)) * (1 - 0.12 * (0.5 + 0.5 * math.cos(u * 14))))
        M = orient(vs, pos, face, rnd.uniform(0, TAU))
        sphere(P.k(bead), Vector((0, 0, 0.012)), 0.021, (1, 1, 0.9), 6, 4, M=M)
    return P, {'base': None}


def bract_hw(v):
    """A protea bract: broad where it clasps the head, tapering evenly to a sharp tip."""
    if v < 0.22:
        return 0.3 + 0.7 * (v / 0.22) ** 0.6
    return 0.02 + 0.98 * (1 - ((v - 0.22) / 0.78) ** 1.35) ** 0.95


def protea(rnd, o):
    """King protea: ranks of pointed bracts cupped around a silky, peaked dome."""
    P = Parts()
    phi0 = rnd.uniform(0, TAU)
    # bracts: long ones standing close around the dome, shorter and broader
    # ones lower down the cup, like the scales of an artichoke
    ranks = ((16, 1.0, 0.19, 36 + 12 * o, 0.5, 0.0), (16, 0.9, 0.2, 44 + 12 * o, 0.52, -0.08),
             (14, 0.7, 0.19, 50 + 9 * o, 0.53, -0.2), (12, 0.46, 0.19, 52 + 5 * o, 0.52, -0.3),
             (12, 0.4, 0.2, 40, 0.46, -0.44), (10, 0.34, 0.18, 32, 0.36, -0.6), (8, 0.3, 0.15, 26, 0.24, -0.76))
    # the cup they grow from, down to the stem (seen when the head is turned away)
    lathe(P.tint, [(0.07, -1.0), (0.12, -0.9), (0.3, -0.7), (0.44, -0.48), (0.52, -0.25), (0.53, -0.05)], k=0.5)
    for q, (n, L, W, tl, r0, lift) in enumerate(ranks):
        for i in range(n):
            LL = L * rnd.uniform(0.92, 1.06)
            petal(P.tint, rnd, LL, W * rnd.uniform(0.9, 1.1), shape=bract_hw, round_top=0.0,
                  tilt=rad(tl + rnd.uniform(-5, 5)), bend=rad(-10 + 5 * q + rnd.uniform(-6, 6)),
                  cup=0.95, cupf=lambda v: 1.0 - 0.35 * v, ruffle=0.01, midrib=0.1, skew=0.06,
                  r0=r0, lift=lift, phi=phi0 + (i + 0.5 * (q % 2)) * TAU / n + rnd.uniform(-0.07, 0.07), nu=8, nv=14,
                  # pale and silvery at the base and along the edges, colour deepening to the tip
                  shade=lambda u, v, s: min(1.0, (0.98 - 0.34 * v ** 1.3) + 0.12 * abs(u) ** 3))
    # the dome: a soft mound of silky styles, all combed in toward the peak.
    # They take the flower's colour at its palest, deepening at the very top.
    R, H, z0 = 0.5, 0.44, -0.14
    mound = lambda rr: z0 + H * (1 - (rr / R) ** 2.6) ** 0.8     # round-shouldered, not a cone
    cream = hsl(42, 30, 88)
    lathe(P.k(cream), [(R * q / 12, mound(R * q / 12)) for q in range(1, 13)] + [(R * 1.02, z0 - 0.1)], k=1.0)
    apex = Vector((0, 0, z0 + H + 0.03))
    N = 1100
    silk = (hsl(34, 70, 91), hsl(14, 70, 86), hsl(42, 70, 94))
    for i in range(1, N):
        rr = math.sqrt(i / N) * R * 0.99
        a = i * GOLDEN
        p0 = Vector((rr * math.cos(a), rr * math.sin(a), mound(rr)))
        nrm = Vector((p0.x, p0.y, 0.2 + 0.6 * (1 - rr / R))).normalized()
        to = (apex - p0).normalized()
        Lh = rnd.uniform(0.16, 0.26)
        lift = rnd.uniform(0.03, 0.07)   # each stands a little proud of the next: the fuzz
        pts = [p0 + nrm * lift * q ** 0.5 + to * Lh * q for q in (0.0, 0.35, 0.7, 1.0)]
        if rr < R * 0.34 and rnd.random() < 1.25 - rr / (R * 0.34):
            vs = tube(P.tint, pts, 0.012, 0.006, 4)
            paint(P.tint, {f for v in vs for f in v.link_faces}, rnd.uniform(0.75, 1.0))
        else:
            tube(P.k(silk[i % 3]), pts, 0.013, 0.005, 4)
    return P, {'base': None}


def chrysanthemum(rnd, o):
    """Decorative mum: many narrow incurving petals."""
    P = Parts()
    N = 170
    phi0 = rnd.uniform(0, TAU)
    for i in range(N):
        t = i / (N - 1)
        L = 0.22 + 0.9 * t ** 0.75 + rnd.uniform(-0.03, 0.03)
        petal(P.tint, rnd, L, L * 0.16, shape='strap', round_top=0.6, nu=6, nv=12,
              tilt=rad(2 + (72 + 14 * o) * t ** 0.95 + rnd.uniform(-4, 4)),
              bend=rad(-18 + 12 * t + rnd.uniform(-6, 6)), cup=1.5 - 0.5 * t, ruffle=0.0,
              r0=0.01 + 0.06 * t, lift=-0.12 * t, phi=phi0 + i * GOLDEN + rnd.uniform(-0.03, 0.03),
              shade=lambda u, v, s: 0.45 + 0.55 * min(1.0, v * 1.4) ** 0.8)
    return P, {'base': (0.34, -0.34)}


def gerbera(rnd, o):
    P = Parts()
    for ring_ in range(2):
        n = 24
        for i in range(n):
            petal(P.tint, rnd, 0.98 - 0.08 * ring_, 0.11, shape='strap', round_top=0.45,
                  tilt=rad(82 - 4 * ring_ + rnd.uniform(-4, 4)), bend=rad(rnd.uniform(-4, 10)),
                  cup=0.3, ruffle=0.02, midrib=0.15, r0=0.27, lift=0.02 * ring_,
                  phi=(i + 0.5 * ring_) * TAU / n + rnd.uniform(-0.04, 0.04), nu=8)
    for q, (m, L, r0) in enumerate(((44, 0.26, 0.23), (40, 0.2, 0.19), (34, 0.14, 0.155))):  # a crest of tiny inner rays
        for i in range(m):
            petal(P.tint, rnd, L * rnd.uniform(0.85, 1.1), 0.022, shape='strap', tilt=rad(52 - 12 * q + rnd.uniform(-9, 9)),
                  bend=rad(24), cup=0.5, r0=r0, lift=0.03 + 0.01 * q, phi=(i + rnd.uniform(-0.3, 0.3)) * TAU / m, nu=4, nv=6)
    h0 = rnd.choice([28, 80])
    disc(P, rnd, 0.155, 0.05, [hsl(h0, 42, 30), hsl(h0, 40, 14)], 150, 0.0095)
    for i in range(46):
        a, rr = i * GOLDEN, 0.15 + 0.03 * rnd.random()
        sphere(P.k(hsl(46, 85, 55)), Vector((rr * math.cos(a), rr * math.sin(a), 0.055)), 0.0085, (1, 1, 1.8), 6, 4)
    return P, {}


def carnation(rnd, o):
    """A frilly dome of fringed, crimped petals."""
    P = Parts()
    N = 54
    phi = rnd.uniform(0, TAU)
    for i in range(N):
        t = i / (N - 1)
        whorl(P.tint, rnd, 0.72 + 0.36 * t + rnd.uniform(-0.05, 0.05), 0.3 + 0.27 * t, 0.05 + 0.95 * t ** 0.85,
              phi=phi, r0=0.02 + 0.06 * t, lift=-0.15 - 0.15 * t, close=0.2 * (1 - t), curl=0.5 + 0.5 * t,
              shape='wedge', ruffle=0.085, organic=0.05, freq=5.0, teeth=0.075, spiral=0.02, shade=fold(0.45), nu=36, nv=16)
        phi += GOLDEN + rnd.uniform(-0.25, 0.25)
    return P, {'base': (0.3, -0.3)}


def lisianthus(rnd, o):
    P = Parts()
    phi0 = rnd.uniform(0, TAU)
    for ring_ in range(3):
        for i in range(5):
            whorl(P.tint, rnd, 1.05 - 0.09 * ring_, 0.56 - 0.05 * ring_, 0.98 - 0.23 * ring_ - 0.08 * (1 - o),
                  phi=phi0 + (i + 0.5 * ring_) * TAU / 5 + rnd.uniform(-0.12, 0.12), r0=0.08 - 0.015 * ring_,
                  lift=-0.08 + 0.02 * ring_, close=0.25 * (1 - o), curl=0.7 - 0.1 * ring_, spiral=0.045,
                  ruffle=0.045, organic=0.04, freq=3.2, shade=fold(0.5), nu=28, nv=20)
    g = hsl(75, 40, 55)
    pts = curve(Vector((0, 0, -0.1)), Vector((0, 0, 1)), 0.45, 0.0, 4)
    tube(P.k(g), pts, 0.03, 0.025, 6)
    for j in range(2):
        a = j * math.pi + 0.4
        sphere(P.k(g), pts[-1] + Vector((0.04 * math.cos(a), 0.04 * math.sin(a), 0)), 0.04, (1, 1, 0.6), 8, 5)
    for j in range(5):
        a = phi0 + j * TAU / 5
        p2 = curve(Vector((0, 0, -0.1)), Vector((math.cos(a) * 0.3, math.sin(a) * 0.3, 1)), 0.35, 0.1, 4)
        tube(P.k(hsl(55, 40, 80)), p2, 0.012, 0.01, 5)
        sphere(P.k(hsl(45, 70, 50)), p2[-1], 0.03, (1, 1, 1.5), 6, 4)
    return P, {}


def streaked(rnd):
    """The short dark dashes that guide bees into an alstroemeria."""
    lines = [(rnd.uniform(-0.62, 0.62), rnd.uniform(0.22, 0.62), rnd.uniform(0.03, 0.08)) for _ in range(12)]

    def f(u, v, seed):
        if any(abs(v - lv) < ll and abs(u - lu) < 0.03 for lu, lv, ll in lines):
            return 0.1
        return 0.5 + 0.5 * min(1.0, v * 1.5)
    return f


def alstroemeria(rnd, o):
    P = Parts()
    phi0 = rnd.uniform(0, TAU)
    for i in range(3):
        petal(P.tint, rnd, 1.0, 0.36, shape='obovate', round_top=0.3,
              tilt=rad(42 + 12 * o + rnd.uniform(-5, 5)), bend=rad(38), cup=0.55, ruffle=0.04, midrib=0.12,
              r0=0.04, phi=phi0 + i * TAU / 3 + rnd.uniform(-0.06, 0.06), nu=16, nv=18, shade=veined(0.1, 0.5))
    for i in range(3):
        petal(P.tint, rnd, 0.98, 0.21, shape=lambda v: 0.18 + 0.82 * math.sin(math.pi * min(1, v * 0.92 + 0.02)) ** 1.1 if v < 0.97 else 0.12,
              tilt=rad(36 + 12 * o + rnd.uniform(-5, 5)), bend=rad(48), cup=0.7, ruffle=0.02, round_top=0.0, midrib=0.15,
              r0=0.035, lift=0.03, phi=phi0 + (i + 0.5) * TAU / 3 + rnd.uniform(-0.08, 0.08), shade=streaked(rnd), nu=40, nv=44)
    for i in range(6):
        a = phi0 + i * TAU / 6 + 0.25
        pts = curve(Vector((0, 0, 0)), Vector((math.cos(a) * 0.5, math.sin(a) * 0.5, 1)), 0.55, 0.5, 6)
        tube(P.k(hsl(330, 25, 70)), pts, 0.01, 0.008, 5)
        sphere(P.k(hsl(20, 50, 35)), pts[-1], 0.03, (1, 1, 1.6), 6, 4)
    return P, {}


def zinnia(rnd, o):
    P = Parts()
    rings = 6
    for k in range(rings):
        t = k / (rings - 1)
        n = 17 - k
        for i in range(n):
            petal(P.tint, rnd, 1.0 - 0.14 * k, 0.25 - 0.024 * k, shape='obovate', round_top=0.3,
                  tilt=rad(86 - (34 + 10 * (1 - o)) * t + rnd.uniform(-4, 4)), bend=rad(6),
                  cup=0.5, ruffle=0.02, r0=0.18 - 0.03 * k, lift=0.03 * k,
                  phi=(i + 0.5 * (k % 2)) * TAU / n + rnd.uniform(-0.05, 0.05), nu=10, nv=12)
    dome(P.k(hsl(25, 50, 18)), 0.17, 0.15, z0=0.1)
    for i in range(1, 60):
        rr, a = math.sqrt(i / 60) * 0.12, i * GOLDEN
        sphere(P.k(hsl(18, 55, 26)), Vector((rr * math.cos(a), rr * math.sin(a), 0.1 + dome_z(0.17, 0.15, 0, rr))), 0.012, (1, 1, 1.6), 6, 4)
    for i in range(16):   # a crown of tiny golden stars
        a, rr = i * TAU / 16 + rnd.uniform(-0.1, 0.1), 0.145 + rnd.uniform(-0.015, 0.02)
        vs = []
        for j in range(5):
            vs += petal(P.k(hsl(46, 95, 54)), rnd, 0.042, 0.013, shape='lance', tilt=rad(58), r0=0.004, phi=j * TAU / 5, nu=3, nv=4)
        orient(vs, Vector((rr * math.cos(a), rr * math.sin(a), 0.19)), Vector((math.cos(a) * 0.5, math.sin(a) * 0.5, 1)))
    return P, {'base': (0.34, -0.34)}


def scabiosa(rnd, o):
    P = Parts()
    for i in range(12):
        petal(P.tint, rnd, 1.0, 0.36, shape='wedge', round_top=0.1, teeth=0.12,
              tilt=rad(80 + rnd.uniform(-5, 5)), bend=rad(8), cup=0.3, ruffle=0.1, crinkle=0.04,
              r0=0.3, phi=i * TAU / 12 + rnd.uniform(-0.06, 0.06), nu=14, nv=10)
    # the pincushion: tiny florets on a dome, with pale pins
    R, H = 0.4, 0.22
    for i in range(1, 110):
        rr = math.sqrt(i / 110) * R
        a = i * GOLDEN
        pos = Vector((rr * math.cos(a), rr * math.sin(a), dome_z(R, H, 0.0, rr)))
        vs = []
        for j in range(4):
            vs += petal(P.tint, rnd, 0.06, 0.04, shape='round', tilt=rad(60), r0=0.005,
                        phi=j * TAU / 4, nu=4, nv=4, shade=lambda u, v, s: 0.6)
        M = orient(vs, pos, Vector((pos.x, pos.y, 0.5)).normalized())
        if i % 2:
            pts = [Vector((0, 0, 0)), Vector((0, 0, 0.09))]
            tube(P.k(hsl(50, 30, 92)), [M @ q for q in pts], 0.005, 0.004, 4)
            sphere(P.k(hsl(50, 30, 96)), M @ pts[-1], 0.012, (1, 1, 1), 5, 3)
    return P, {}


def orchid(rnd, o):
    """Phalaenopsis: three sepals, two broad petals and a lip."""
    P = Parts()
    up = math.pi  # the dorsal sepal points up the image
    for k, a in enumerate((0, 2.2, -2.2)):
        petal(P.tint, rnd, 1.0, 0.3, shape='obovate', round_top=0.3, tilt=rad(84), bend=rad(-6),
              cup=0.3, ruffle=0.01, r0=0.05, phi=up + a, nu=10, nv=12, shade=veined(0.08, 0.55))
    for a in (1.15, -1.15):
        petal(P.tint, rnd, 0.92, 0.48, shape='round', round_top=0.4, tilt=rad(80), bend=rad(6),
              cup=0.22, ruffle=0.03, r0=0.04, lift=0.02, phi=up + a + rnd.uniform(-0.06, 0.06), nu=14, nv=12,
              shade=veined(0.07, 0.6))
    lip = lambda u, v, s: 0.22 + 0.4 * v
    petal(P.tint, rnd, 0.36, 0.15, shape='obovate', tilt=rad(70), bend=rad(30), cup=0.9,
          r0=0.03, lift=0.06, phi=0.0, shade=lip, nu=10, nv=10)
    for a in (0.7, -0.7):
        petal(P.tint, rnd, 0.2, 0.12, shape='round', tilt=rad(30), cup=1.2, r0=0.03, lift=0.06,
              phi=a, shade=lip, nu=8, nv=8)
    sphere(P.k(hsl(50, 30, 92)), Vector((0, 0.04, 0.1)), 0.07, (0.8, 1.3, 0.8), 10, 6)
    sphere(P.k(hsl(48, 90, 55)), Vector((0, -0.1, 0.1)), 0.035, (1.3, 1, 0.6), 8, 5)
    return P, {'spin': 0.3, 'base': None}


def calla(rnd, o):
    """One waxy spathe rolled into a funnel around a golden spadix (side view).

    The tube is closed low down (its margins overlap in a spiral); higher up
    they part into an oblique mouth, flare and roll back, and the back of the
    limb rises to a recurved point.
    """
    P = Parts()
    bm = P.tint
    col = bm.loops.layers.color.verify()
    uvl = bm.loops.layers.uv.verify()
    Hh, nu, nv = 1.5, 44, 32
    side = rnd.choice((-1, 1))
    wob = [rnd.uniform(0, TAU) for _ in range(3)]
    rows = []
    for j in range(nv + 1):
        v = j / nv
        r = 0.062 + 0.075 * v + (0.3 + 0.07 * o) * v ** 2.7
        Th = math.pi * (1.17 - (0.3 + 0.07 * o) * v ** 1.6)
        row = []
        for i in range(nu + 1):
            u = i / nu * 2 - 1
            th = u * Th
            front = (1 - math.cos(th)) / 2                # 0 at the back, 1 at the front
            rr = r + 0.016 * u * side                     # a spiral, so the margins overlap
            rr *= 1 + (0.5 + 0.25 * o) * v ** 3 * abs(u) ** 2.5   # the margins flare
            rr *= 1 + 0.03 * v ** 2 * math.sin(u * 7 + wob[0])
            z = Hh * (v - 0.36 * v ** 1.8 * front)        # an oblique mouth, lower in front
            z -= Hh * (0.06 + 0.07 * o) * v ** 3 * abs(u) ** 3    # ...whose lips roll down
            tip = v ** 7 * math.exp(-(th / 0.5) ** 2)
            z += Hh * 0.16 * tip
            x, y = rr * math.sin(th), rr * math.cos(th)
            y += (0.1 + 0.12 * o) * v ** 4 * math.exp(-(th / 1.0) ** 2) + 0.2 * tip   # the limb leans back
            x += 0.05 * side * v ** 3 * math.sin(wob[1])
            row.append(bm.verts.new((x, y, z)))
        rows.append(row)
    for j in range(nv):
        for i in range(nu):
            f = bm.faces.new((rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]))
            for loop, (ii, jj) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                k = 0.74 + 0.26 * min(1.0, jj / nv * 1.5) ** 0.7
                loop[col] = (k, k, k, 1.0)
                loop[uvl].uv = (ii / nu * 1.6, jj / nv * Hh)
    gold = hsl(46, 90, 50)
    pts = [Vector((0.01 * math.sin(q), -0.012 * q, Hh * (0.1 + 0.12 * q))) for q in range(6)]
    tube(P.k(gold), pts, 0.05, 0.04, 10)
    sphere(P.k(gold), pts[-1], 0.04, (1, 1, 1.3), 10, 6)
    tube(P.k(hsl(100, 34, 36)), [Vector((0, 0, -0.22)), Vector((0, 0, 0.03))], 0.06, 0.066, 10)
    return P, {'centred': False}


def snapdragon(rnd, o):
    """A spire of puffy two-lipped florets, seen from the side."""
    P = Parts()
    Ltot = 4.2
    tube(P.k(hsl(110, 30, 30)), [Vector((0, 0, z)) for z in (0, Ltot * 0.5, Ltot * 0.99)], 0.035, 0.02, 8)
    n = 22
    for i in range(n):
        t = i / (n - 1)
        z = Ltot * (0.18 + 0.8 * t)
        size = 0.42 * (1 - 0.6 * t)
        a = i * 2.1 + rnd.uniform(-0.3, 0.3)
        d = Vector((math.cos(a), math.sin(a), 0.4)).normalized()
        vs = []
        if t > 0.8:
            vs += sphere(P.tint, Vector((0, 0, 0)), size * 0.45, (1, 1, 1.5), 10, 6)
            paint(P.tint, {f for v in vs for f in v.link_faces}, 0.7)
        else:
            for j, (L, W, tl) in enumerate(((1.0, 0.7, 30), (0.85, 0.75, 70), (0.85, 0.75, 70))):
                vs += petal(P.tint, rnd, size * L, size * W, shape='round', round_top=0.5,
                            tilt=rad(tl), bend=rad(48), cup=1.0, ruffle=0.09, r0=size * 0.05,
                            phi=(0.0, 2.4, -2.4)[j], nu=8, nv=8)
            vs += sphere(P.tint, Vector((0, 0, size * 0.12)), size * 0.3, (1.15, 0.8, 0.9), 14, 10)
        orient(vs, Vector((0, 0, z)) + d * size * 0.5, d, rnd.uniform(-0.3, 0.3))
    return P, {'centred': False}


def gladiolus(rnd, o):
    """Big ruffled florets climbing one side of a stem."""
    P = Parts()
    Ltot = 4.2
    tube(P.k(hsl(110, 30, 30)), [Vector((0, 0, z)) for z in (0, Ltot * 0.5, Ltot * 0.99)], 0.035, 0.02, 8)
    n = 12
    for i in range(n):
        t = i / (n - 1)
        z = Ltot * (0.2 + 0.78 * t)
        size = 0.68 * (1 - 0.5 * t)
        side = 1 if i % 2 else -1
        a = -math.pi / 2 + side * 0.55
        d = Vector((math.cos(a), math.sin(a), 0.55)).normalized()
        vs = []
        if t > 0.75:
            vs += sphere(P.tint, Vector((0, 0, 0)), size * 0.3, (1, 1, 2.2), 10, 6)
            paint(P.tint, {f for v in vs for f in v.link_faces}, 0.7)
        else:
            for k in range(6):
                vs += petal(P.tint, rnd, size * (1.0 if k % 2 == 0 else 0.85), size * 0.46, shape='obovate',
                            round_top=0.4, tilt=rad(40 + rnd.uniform(-6, 6)), bend=rad(58), cup=0.6,
                            ruffle=0.1, r0=size * 0.04, lift=-size * 0.25, phi=k * TAU / 6, nu=14, nv=12,
                            shade=lambda u, v, s: 0.45 + 0.55 * min(1.0, v * 1.6))
        orient(vs, Vector((0, 0, z)) + d * size * 0.35, d)
    return P, {'centred': False}


# ------------------------------------------------------ the third planting
def iris(rnd, o):
    """A bearded iris: three broad falls that droop, three standards arching up over the heart."""
    P = Parts()
    phi0 = rnd.uniform(0, TAU)
    gold, pale = hsl(40, 96, 50), hsl(48, 50, 90)
    for i in range(3):
        a = phi0 + i * TAU / 3 + rnd.uniform(-0.05, 0.05)
        petal(P.tint, rnd, 1.24 * rnd.uniform(0.96, 1.04), 0.54, shape='spade', round_top=0.15, tilt=rad(62),
              bend=rad(52 + 14 * o), cup=-0.22, ruffle=0.13, organic=0.05, r0=0.05, phi=a, nu=30, nv=26,
              shade=lambda u, v, s_: (0.62 + 0.38 * min(1, v * 1.3)) * (1 - 0.42 * (0.5 + 0.5 * math.cos(u * 40)) * max(0, 1 - v * 1.5)))
        # the pale throat, its veins, and the beard: a brush of gold hairs along the fall
        petal(P.k(pale), rnd, 0.66, 0.17, shape='lance', tilt=rad(61), bend=rad(13), cup=0.1, r0=0.06, lift=0.022, phi=a, nu=8, nv=12)
        out, side = Vector((math.sin(a), -math.cos(a), 0)), Vector((math.cos(a), math.sin(a), 0))
        for _ in range(150):
            t = rnd.random()
            q = out * (0.12 + 0.44 * t) + side * rnd.gauss(0, 0.030 * (1.1 - 0.5 * t)) + Vector((0, 0, 0.06 + 0.225 * t - 0.03 * t * t))
            tube(P.k(gold), [q, q + (Vector((0, 0, 1)) + out * rnd.uniform(-0.5, 0.5) + side * rnd.uniform(-0.6, 0.6)).normalized() * rnd.uniform(0.06, 0.10)], 0.010, 0.006, 3)
        # a standard, between two falls, and the style arm that roofs the beard
        petal(P.tint, rnd, 0.94 * rnd.uniform(0.95, 1.05), 0.40, shape='spade', round_top=0.1, tilt=rad(50 + 8 * o),
              bend=rad(-52 + rnd.uniform(-8, 8)), cup=0.5, ruffle=0.17, organic=0.10, r0=0.05, lift=0.03,
              phi=a + math.pi / 3, nu=24, nv=22, shade=lambda u, v, s_: 0.70 + 0.30 * v)
        petal(P.tint, rnd, 0.40, 0.12, shape='wedge', round_top=0.1, tilt=rad(40), bend=rad(4), cup=-0.5, r0=0.03,
              lift=0.12, phi=a, nu=10, nv=10, shade=lambda u, v, s_: 0.85 + 0.15 * v)
    return P, {}


def daffodil(rnd, o):
    """Six overlapping tepals behind a frilled trumpet."""
    P = Parts()
    phi0 = rnd.uniform(0, TAU)
    for ring_ in range(2):
        for i in range(3):
            petal(P.tint, rnd, (1.0 - 0.05 * ring_) * rnd.uniform(0.96, 1.04), 0.36, shape='lance', round_top=0.0,
                  tilt=rad(76 + rnd.uniform(-6, 6)), bend=rad(rnd.uniform(-6, 20)), cup=0.25, ruffle=0.035, organic=0.09, midrib=0.14,
                  roll=rnd.uniform(-0.2, 0.3), r0=0.10, lift=0.02 * ring_, phi=phi0 + (i + 0.5 * ring_) * TAU / 3 + rnd.uniform(-0.05, 0.05),
                  nu=18, nv=20, shade=lambda u, v, s_: 0.66 + 0.34 * min(1, v * 1.6))
    # the trumpet: a tube that flares and frills at the lip
    cup_c, deep = hsl(32, 100, 48), hsl(46, 90, 46)
    nu, nv, H = max(24, round(72 * RES)), max(8, round(18 * RES)), 0.50
    frill, side = wave(rnd), wave(rnd)
    us, rows = [2 * i / nu - 1 for i in range(nu + 1)], []
    for j in range(nv + 1):
        v, row = j / nv, []
        for u in us:
            th = math.pi * u
            c_, s_ = math.cos(th), math.sin(th)
            lip = max(0.0, (v - 0.72) / 0.28) ** 1.6
            r = 0.215 + 0.035 * v + 0.14 * lip + 0.006 * math.cos(12 * th) * v + lip * 0.050 * math.sin(11 * th + 2 * frill(c_ * 1.5, s_ * 1.5))
            z = 0.02 + H * v * (1 - 0.14 * lip) + lip * 0.03 * side(c_ * 3, s_ * 3)
            row.append(Vector((r * s_, -r * c_, z)))
        rows.append(row)
    bm = P.k(cup_c)                  # plain faces, not a petal: the same orange inside and out
    ring = [[bm.verts.new(q) for q in row[:-1]] for row in rows]
    for j in range(nv):
        for i in range(nu):
            i2 = (i + 1) % nu
            bm.faces.new((ring[j][i], ring[j][i2], ring[j + 1][i2], ring[j + 1][i]))
    lathe(P.k(deep), [(0.215, 0.03), (0.10, 0.015), (0.0, 0.01)], 24)
    for i in range(6):
        a = i * TAU / 6 + 0.3
        d = Vector((math.cos(a), math.sin(a), 0))
        tube(P.k(deep), [d * 0.05, d * 0.055 + Vector((0, 0, 0.27))], 0.010, 0.008, 5)
        sphere(P.k(hsl(44, 90, 48)), d * 0.056 + Vector((0, 0, 0.30)), 0.020, (0.8, 0.8, 2.4), 6, 5)
    tube(P.k(hsl(70, 50, 62)), [Vector((0, 0, 0)), Vector((0.01, 0, 0.38))], 0.015, 0.013, 6)
    sphere(P.k(hsl(66, 55, 60)), Vector((0.01, 0, 0.39)), 0.034, (1, 1, 0.7), 8, 6)
    return P, {}


def marigold(rnd, o):
    """A pompom of crimped, crowded petals."""
    P = Parts()
    N, phi0 = 170, rnd.uniform(0, TAU)
    for i in range(N):
        t = i / (N - 1)
        L = 0.30 + 0.62 * t ** 0.75 + rnd.uniform(-0.05, 0.05)
        petal(P.tint, rnd, L, 0.15 + 0.12 * t, shape='spade', round_top=0.15, teeth=0.02,
              tilt=rad(5 + (76 + 12 * o) * t ** 0.95 + rnd.uniform(-9, 9)), bend=rad(26 + rnd.uniform(-14, 22)),
              cup=rnd.uniform(0.1, 1.0), ruffle=0.30, organic=0.18, crinkle=0.03, skew=rnd.uniform(-0.25, 0.25),
              r0=0.012 + 0.08 * t, lift=-0.16 * t, phi=phi0 + i * GOLDEN + rnd.uniform(-0.12, 0.12), nu=14, nv=9,
              shade=lambda u, v, s_: 0.34 + 0.66 * min(1.0, v * 1.1) ** 1.5)
    return P, {'base': (0.42, -0.24)}


def hibiscus(rnd, o):
    """Five crepe petals round a deep eye, and the long column that carries the pollen."""
    P = Parts()
    phi0 = rnd.uniform(0, TAU)

    def shade(u, v, s_):
        eye = 0.42 + 0.05 * math.cos(u * 9)
        vein = 1 - 0.14 * (0.5 + 0.5 * math.cos(u * 30)) * (1 - 0.7 * v)
        return 0.12 if v < eye * 0.7 else (0.12 + 0.88 * min(1.0, (v - eye * 0.7) * 3.6) ** 0.8) * vein
    for i in range(5):
        petal(P.tint, rnd, 1.10 * rnd.uniform(0.95, 1.05), 0.64, shape='spade', round_top=0.1, tilt=rad(50 + 9 * o),
              bend=rad(38 + rnd.uniform(-10, 14)), cup=0.2, skew=0.20, ruffle=0.14, organic=0.06, crinkle=0.016, r0=0.05,
              roll=rnd.uniform(0, 0.5), phi=phi0 + i * TAU / 5 + rnd.uniform(-0.05, 0.05), nu=34, nv=28, shade=shade)
    a = rnd.uniform(0, TAU)
    pts = curve(Vector((0, 0, 0)), Vector((0.22 * math.cos(a), 0.22 * math.sin(a), 1)), 0.92, -0.25, 10)
    tube(P.k(hsl(350, 55, 74)), pts, 0.034, 0.018, 8)
    pollen, thread, pad = hsl(46, 95, 56), hsl(350, 40, 82), hsl(352, 74, 42)
    for i in range(80):
        t = 0.42 + 0.50 * (i + rnd.random()) / 80
        k = t * (len(pts) - 1)
        q = pts[int(k)].lerp(pts[min(len(pts) - 1, int(k) + 1)], k % 1)
        b = i * GOLDEN
        e = q + Vector((math.cos(b), math.sin(b), rnd.uniform(0.1, 0.7))).normalized() * rnd.uniform(0.07, 0.12)
        tube(P.k(thread), [q, e], 0.004, 0.003, 3)
        sphere(P.k(pollen), e, 0.0185, (1, 1, 0.85), 6, 4)
    for i in range(5):
        b = i * TAU / 5
        e = pts[-1] + Vector((0.075 * math.cos(b), 0.075 * math.sin(b), 0.07))
        tube(P.k(thread), [pts[-1], e], 0.007, 0.006, 4)
        sphere(P.k(pad), e, 0.027, (1, 1, 0.8), 8, 6)
    return P, {}


def boat(v):
    """A lotus petal: full in the middle, drawn to a soft point."""
    return max(0.0, math.sin(math.pi * min(1.0, 0.10 + 0.90 * v ** 1.35))) ** 0.56


def lotus(rnd, o):
    """Boat-shaped petals in ranks, deepest at the tips, round the golden seed cup."""
    P = Parts()
    phi0 = rnd.uniform(0, TAU)
    for k, (n, L, W, tl, bd) in enumerate(((8, 1.10, 0.33, 76, -22), (8, 1.04, 0.33, 58, -24), (7, 0.94, 0.30, 41, -22), (5, 0.80, 0.25, 27, -16))):
        for i in range(n):
            petal(P.tint, rnd, L * rnd.uniform(0.95, 1.04), W, shape=boat, round_top=0.0, tilt=rad(tl + 7 * (o - 0.5) + rnd.uniform(-5, 5)),
                  bend=rad(bd + rnd.uniform(-7, 7)), cup=0.8, ruffle=0.02, organic=0.05, r0=0.20 - 0.015 * k, lift=0.012 * k,
                  phi=phi0 + (i + 0.5 * (k % 2)) * TAU / n + rnd.uniform(-0.07, 0.07), nu=16, nv=22,
                  shade=lambda u, v, s_: 1.0 - 0.22 * max(0.0, (v - 0.45) / 0.55) ** 1.6 - 0.06 * (0.5 + 0.5 * math.cos(u * 24)) * v)
    cup_c, rim, seed = hsl(62, 62, 50), hsl(52, 74, 56), hsl(80, 40, 34)
    lathe(P.k(cup_c), [(0.30, 0.03), (0.13, 0.0), (0.10, 0.06), (0.17, 0.25), (0.182, 0.285)], 28)
    lathe(P.k(rim), [(0.182, 0.285), (0.17, 0.302), (0.0, 0.305)], 28)
    for i in range(1, 15):
        r, a = 0.15 * math.sqrt(i / 15), i * GOLDEN
        sphere(P.k(seed), Vector((r * math.cos(a), r * math.sin(a), 0.306)), 0.017, (1, 1, 0.7), 8, 5)
    for i in range(200):
        a = rnd.uniform(0, TAU)
        d = Vector((math.cos(a), math.sin(a), rnd.uniform(0.9, 2.6)))
        pts = curve(Vector((0.16 * math.cos(a), 0.16 * math.sin(a), 0.01)), d, rnd.uniform(0.26, 0.42), 0.5, 3)
        tube(P.k(hsl(48, 80, 72)), pts, 0.0055, 0.0045, 3)
        sphere(P.k(hsl(43, 94, 54)), pts[-1], 0.011, (1, 1, 2.6), 5, 4)
    return P, {}


def forgetmenot(rnd, o):
    """A loose cushion of tiny five-petalled flowers, each with a yellow eye."""
    P = Parts()
    green, eye, star = hsl(104, 30, 36), hsl(47, 96, 54), hsl(48, 40, 95)
    n = 40
    for i in range(n):
        q = math.sqrt((i + 0.5) / n)
        a = i * GOLDEN + rnd.uniform(-0.12, 0.12)
        th = q * 1.28
        nrm = Vector((math.sin(th) * math.cos(a), math.sin(th) * math.sin(a), math.cos(th)))
        pos = Vector((nrm.x * 0.80, nrm.y * 0.80, nrm.z * 0.52 - 0.22)) * rnd.uniform(0.92, 1.07)
        face = (nrm + Vector((rnd.uniform(-0.3, 0.3), rnd.uniform(-0.3, 0.3), 0.35))).normalized()
        tube(P.k(green), [Vector((pos.x * 0.15, pos.y * 0.15, -0.55)), pos * 0.6 + Vector((0, 0, -0.14)), pos], 0.013, 0.009, 4)
        if rnd.random() < 0.12:      # still shut
            vs = sphere(P.tint, Vector((0, 0, 0.03)), 0.045, (1, 1, 1.4), 8, 6)
            paint(P.tint, {f for v in vs for f in v.link_faces}, 0.6)
            orient(vs, pos, face)
            continue
        size, vs, vk = rnd.uniform(0.165, 0.205), [], []
        for k in range(5):
            vs += petal(P.tint, rnd, size, size * 0.52, shape='round', round_top=0.5, tilt=rad(80 + rnd.uniform(-7, 7)), bend=rad(-8),
                        cup=0.25, ruffle=0.03, r0=size * 0.10, phi=k * TAU / 5 + rnd.uniform(-0.06, 0.06), nu=8, nv=7,
                        shade=lambda u, v, s_: 0.74 + 0.26 * min(1, v * 2))
            b = k * TAU / 5
            vk += sphere(P.k(star), Vector((math.sin(b), -math.cos(b), 0)) * size * 0.24 + Vector((0, 0, 0.013)), size * 0.075, (1, 1, 0.6), 6, 4)
        vk += sphere(P.k(eye), Vector((0, 0, 0.008)), size * 0.19, (1, 1, 0.55), 10, 6)
        orient(vs + vk, pos, face, rnd.uniform(0, TAU))
    for i in range(7):               # a few small leaves under the cushion
        petal(P.k(hsl(106, 32, 34)), rnd, 0.62, 0.13, shape='lance', tilt=rad(86), bend=rad(18), cup=0.3, r0=0.18, lift=-0.40,
              phi=i * TAU / 7 + rnd.uniform(-0.2, 0.2), nu=6, nv=8)
    return P, {'base': False}


def hyacinth(rnd, o):
    """A fat spire packed with waxy stars whose tips curl right back."""
    P = Parts()
    Ltot, green = 4.2, hsl(98, 34, 36)
    tube(P.k(green), [Vector((0, 0, z)) for z in (0, Ltot * 0.5, Ltot * 0.97)], 0.075, 0.04, 8)
    n = 46
    for i in range(n):
        t = i / (n - 1)
        z = Ltot * (0.30 + 0.66 * t)
        a = i * GOLDEN + rnd.uniform(-0.12, 0.12)
        size = 0.52 * (1 - 0.34 * t ** 2.2)
        d = Vector((math.cos(a), math.sin(a), -0.05 + 1.15 * t ** 3)).normalized()
        stand = 0.40 * (1 - 0.45 * t ** 2) * rnd.uniform(0.9, 1.1)
        vs = []
        if t > 0.94:
            vs += sphere(P.tint, Vector((0, 0, 0)), size * 0.30, (1, 1, 1.9), 8, 6)
            paint(P.tint, {f for v in vs for f in v.link_faces}, 0.66)
        else:
            for k in range(6):
                vs += petal(P.tint, rnd, size, size * 0.20, shape='strap', round_top=0.5, nu=7, nv=12,
                            tiltf=lambda v: 0.10 + 2.35 * max(0.0, (v - 0.34) / 0.66) ** 0.85,
                            cup=0.5, r0=size * 0.15, lift=-size * 0.32, phi=k * TAU / 6 + rnd.uniform(-0.06, 0.06),
                            shade=lambda u, v, s_: (0.52 + 0.48 * min(1.0, v * 1.5)) * (1 - 0.16 * math.exp(-(u / 0.22) ** 2)))
        orient(vs, Vector((0, 0, z)) + d * stand, d, rnd.uniform(0, TAU))
        tube(P.k(green), [Vector((0, 0, z)), Vector((0, 0, z)) + d * stand * 0.7], 0.018, 0.014, 4)
    return P, {'centred': False}


def cherry(rnd, o):
    """A blossoming cherry twig: knuckled bark, clusters of notched petals, dark buds."""
    P = Parts()
    Ltot, bark, stalk, calyx = 4.2, hsl(14, 26, 20), hsl(80, 30, 42), hsl(350, 40, 34)
    w1, w2, spots = rnd.uniform(0, TAU), rnd.uniform(0, TAU), []

    def way(t):
        return Vector((0.13 * math.sin(3.1 * t + w1) - 0.13 * math.sin(w1), 0.08 * math.sin(4.3 * t + w2) - 0.08 * math.sin(w2), Ltot * t))
    tube(P.k(bark), [way(k / 16) for k in range(17)], 0.055, 0.018, 7)
    for i in range(12):              # spurs, each ending in a cluster
        t = 0.22 + 0.75 * i / 11
        a = i * 2.4 + rnd.uniform(-0.4, 0.4)
        d = Vector((math.cos(a), 0.7 * math.sin(a), rnd.uniform(0.5, 1.0))).normalized()
        L = rnd.uniform(0.16, 0.46) * (1.15 - 0.6 * t)
        pts = curve(way(t), d, L, -0.3, 4)
        tube(P.k(bark), pts, 0.026, 0.014, 5)
        sphere(P.k(bark), way(t), 0.062, (1, 1, 0.8), 7, 5)
        spots.append((pts[-1], d, t))
    for c, d, t in spots:
        for j in range(rnd.randint(3, 6)):
            f = (d + Vector((rnd.uniform(-1.0, 1.0), rnd.uniform(-1.3, 0.5), rnd.uniform(-0.5, 0.8)))).normalized()
            e = c + f * rnd.uniform(0.17, 0.30)
            tube(P.k(stalk), [c, c.lerp(e, 0.5) + Vector((0, 0, 0.02)), e], 0.010, 0.009, 4)
            if rnd.random() < 0.16 + 0.35 * t:
                vs = sphere(P.tint, Vector((0, 0, 0.055)), 0.068, (1, 1, 1.25), 10, 7)
                paint(P.tint, {fc for v in vs for fc in v.link_faces}, 0.34)
                vk = sphere(P.k(calyx), Vector((0, 0, 0)), 0.042, (1, 1, 1.4), 8, 6)
                orient(vs + vk, e, f)
                continue
            size, vs, vk, spread = rnd.uniform(0.37, 0.45), [], [], rnd.uniform(58, 78)
            for k in range(5):
                vs += petal(P.tint, rnd, size, size * 0.44, shape='round', round_top=0.2, teeth=0.0, tilt=rad(spread + rnd.uniform(-7, 7)),
                            bend=rad(rnd.uniform(-14, 10)), cup=0.45, ruffle=0.045, organic=0.08, r0=size * 0.07,
                            phi=k * TAU / 5 + rnd.uniform(-0.06, 0.06), nu=10, nv=9,
                            shade=lambda u, v, s_: 0.72 + 0.28 * min(1.0, v * 2.4))
            for k in range(13):
                b, h = k * TAU / 13 + rnd.uniform(-0.2, 0.2), size * rnd.uniform(0.34, 0.56)
                q = Vector((math.cos(b) * 0.55, math.sin(b) * 0.55, 1)).normalized() * h
                vk += tube(P.k(hsl(345, 55, 80)), [Vector((0, 0, 0)), q], 0.0045, 0.0035, 3)
                vk += sphere(P.k(hsl(44, 80, 58)), q, 0.0125, (1, 1, 1), 5, 4)
            vk += sphere(P.k(calyx), Vector((0, 0, -0.012)), 0.040, (1, 1, 1.2), 8, 6)
            orient(vs + vk, e, f, rnd.uniform(0, TAU))
        if rnd.random() < 0.6:       # a young leaf, still bronze
            vs = petal(P.k(hsl(26, 42, 34) if rnd.random() < 0.5 else hsl(82, 36, 38)), rnd, rnd.uniform(0.26, 0.38), 0.075, shape='lance',
                       tilt=rad(30), bend=rad(30), cup=0.8, nu=6, nv=8)
            orient(vs, c, (d + Vector((rnd.uniform(-0.6, 0.6), 0.4, 0.6))).normalized(), rnd.uniform(0, TAU))
    return P, {'centred': False}


# Three-quarter views of the top-view flowers, for heads at the edge of the
# bouquet: <name>-t<d>-<n>.webp, tipped LEAN degrees to face direction
# LEAN_DIRS[d] (degrees clockwise from the top of the image), for the first
# LEAN_VARIANTS variants of each kind. flowers.js picks d by where a head sits.
LEAN, LEAN_DIRS, LEAN_VARIANTS, LEAN_RES = 48, (-72, -36, 0, 36, 72), 2, (384, 384)

# name -> (builder, [(seed, openness, camera tilt)], resolution (w, h))
TOP = [(11, 0.55, 12), (23, 0.8, 20), (37, 0.35, 8), (51, 1.0, 16), (67, 0.65, 24), (79, 0.9, 10)]
SIDE = [(5, 0.3, 72), (17, 0.6, 76), (29, 0.1, 70), (41, 0.8, 74)]
SPIKE = [(7, 0.5, 84), (19, 0.5, 80), (31, 0.5, 86), (43, 0.5, 82)]
FLOWERS = {
    'rose': (rose, TOP, (512, 512)),
    'peony': (peony, TOP, (512, 512)),
    'dahlia': (dahlia, TOP, (512, 512)),
    'sunflower': (sunflower, TOP, (512, 512)),
    'lily': (lily, TOP, (512, 512)),
    'ranunculus': (ranunculus, TOP[:4], (384, 384)),
    'anemone': (anemone, TOP[:4], (384, 384)),
    'poppy': (poppy, TOP[:4], (384, 384)),
    'daisy': (daisy, TOP[:4], (384, 384)),
    'cosmos': (cosmos, TOP[:4], (384, 384)),
    'tulip': (tulip, SIDE, (320, 320)),
    'lavender': (lavender, SPIKE, (240, 600)),
    'delphinium': (lambda r, o: spike(r, o, 'delphinium'), SPIKE, (240, 600)),
    'stock': (lambda r, o: spike(r, o, 'stock'), SPIKE, (240, 600)),
    'hydrangea': (hydrangea, TOP, (512, 512)),
    'protea': (protea, TOP, (512, 512)),
    'chrysanthemum': (chrysanthemum, TOP, (512, 512)),
    'gerbera': (gerbera, TOP[:4], (384, 384)),
    'carnation': (carnation, TOP[:4], (384, 384)),
    'lisianthus': (lisianthus, TOP[:4], (384, 384)),
    'alstroemeria': (alstroemeria, TOP[:4], (384, 384)),
    'zinnia': (zinnia, TOP[:4], (384, 384)),
    'scabiosa': (scabiosa, TOP[:4], (384, 384)),
    'orchid': (orchid, TOP[:4], (384, 384)),
    'calla': (calla, SIDE, (320, 320)),
    'snapdragon': (snapdragon, SPIKE, (240, 600)),
    'gladiolus': (gladiolus, SPIKE, (240, 600)),
    'iris': (iris, TOP[:4], (384, 384)),
    'daffodil': (daffodil, TOP[:4], (384, 384)),
    'marigold': (marigold, TOP[:4], (384, 384)),
    'hibiscus': (hibiscus, TOP[:4], (512, 512)),
    'lotus': (lotus, TOP[:4], (512, 512)),
    'forgetmenot': (forgetmenot, TOP[:4], (384, 384)),
    'hyacinth': (hyacinth, SPIKE, (240, 600)),
    'cherry': (cherry, SPIKE, (240, 600)),
}


def main(names):
    os.makedirs(OUT, exist_ok=True)
    man_path = os.path.join(OUT, 'manifest.json')
    manifest = json.load(open(man_path)) if os.path.exists(man_path) else {}
    views = os.environ.get('VIEWS', 'all')  # top | lean | all
    only = [v for v in os.environ.get('ONLY', '').split(',') if v]  # e.g. ONLY=2,3: just those variants
    for name in names or FLOWERS:
        fn, variants, res = FLOWERS[name]
        lean_res = LEAN_RES
        if PREVIEW:
            variants, res, lean_res = variants[:1], (res[0] // 2, res[1] // 2), (LEAN_RES[0] // 2, LEAN_RES[1] // 2)
        samples = int(os.environ.get('SAMPLES', 20 if PREVIEW else 40))
        if os.environ.get('SIZE'):
            k = int(os.environ['SIZE']) / max(res)
            res = (int(res[0] * k), int(res[1] * k))
            lean_res = (int(os.environ['SIZE']),) * 2
        info, leans = {}, 0
        for n, (seed, openness, tilt) in enumerate(variants):
            lean_dirs = [(d, a) for d, a in enumerate(LEAN_DIRS) if not (PREVIEW and d % 2)]
            want_top = views in ('all', 'top')
            want_lean = views in ('all', 'lean') and n < LEAN_VARIANTS
            if not (want_top or want_lean) or (only and str(n) not in only):
                continue
            # build the flower once, then photograph it from every side
            rnd = random.Random(f'{name}:{seed}')
            parts, opts = fn(rnd, openness)
            centred = opts.get('centred', True)
            spin = (rnd.uniform(-opts['spin'], opts['spin']) if 'spin' in opts
                    else rnd.uniform(0, TAU) if centred else rnd.uniform(-0.3, 0.3))
            if centred and opts.get('base', True):
                # the shaded underside of the head, so that no daylight shows
                # between the petals when it is seen from the side
                if opts.get('base', True) is True:   # open flowers: just the green calyx
                    lathe(parts.k(hsl(98, 34, 34)), [(0.03, -0.44), (0.045, -0.32), (0.08, -0.23), (0.075, -0.17), (0.01, -0.12)])
                else:
                    r, z = opts['base']
                    vs = sphere(parts.tint, Vector((0, 0, z)), r, (1, 1, 0.5), 16, 8)
                    paint(parts.tint, {f for v in vs for f in v.link_faces}, 0.3)
            setup_scene(*res, samples)
            obs = to_objects(parts, opts.get('petals_keep'))
            if want_top:
                info = render(name, n, obs, tilt, res, samples, centred=centred, spin=spin)
            if want_lean and centred:
                for d, a in lean_dirs:
                    # a different side of the flower each way
                    render(name, f't{d}-{n}', obs, 0, lean_res, samples, spin=spin + rad(a) * (0 if 'spin' in opts else 1.7),
                           lean=(LEAN, a))
                leans = n + 1
        if not PREVIEW:
            entry = dict(manifest.get(name, {}), variants=len(variants), aspect=round(res[0] / res[1], 4))
            entry.update(info or {})
            if views in ('all', 'lean'):
                entry['lean'] = leans
            manifest[name] = entry
    if not PREVIEW:
        # re-read first: another render may have updated other flowers meanwhile
        latest = json.load(open(man_path)) if os.path.exists(man_path) else {}
        latest.update({k: manifest[k] for k in (names or FLOWERS)})
        json.dump(latest, open(man_path, 'w'), indent=1, sort_keys=True)


if __name__ == '__main__':
    main(argv())
