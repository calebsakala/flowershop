"""Models for the live, softly lit bouquet (live.js).

Same idea as export.py, but built for realistic light instead of ink: denser
petals with real folds, and everything the page's petal material needs carried
in the vertices. Writes live/models/<name>.bin (see write()).

    python blender/live.py                      # the flowers done so far
    python blender/live.py poppy sprig-olive    # just these

File: uint32 header length, a JSON header, then one interleaved vertex block
and one index block per part. Vertex, 20 bytes:
  int16 x 3 position (x part.scale), int16 pad | int8 x 4 normal
  uint16 x 2 u, v across and along the petal   | uint8 x 4 colour
Part kinds, and what the colour holds:
  petal  thin; tinted by the page.  r shade, g random, b half-width, a length
  leaf   thin; own colour (part.rgb). the same
  bud    solid; tinted.             r shade
  solid  solid; its own colour in the vertices (sRGB)
  back, inner, front, ribbon        the wrap's layers. r shade
"""
import json
import math
import os
import random
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy  # noqa: E402,I001
import flowers as F  # noqa: E402
import wrap as W  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Matrix, Vector, noise as mnoise  # noqa: E402

OUT = os.environ.get('OUT_DIR') or os.path.join(HERE, '..', 'live', 'models')
TAU, rad = math.tau, math.radians
hsl = F.hsl
CREASE = None  # f(u, v) -> offset along the petal's normal, set around a petal() call


def skin(bm, rnd, rows, us, vg, L, Wd, shade=None):
    """flowers.py's skin(), with u, v and the petal's size kept in the vertices
    and an optional fine relief (CREASE) pressed into the surface."""
    nu, nv = len(rows[0]) - 1, len(rows) - 1
    if CREASE:
        src = [[p.copy() for p in r] for r in rows]
        for j in range(nv + 1):
            for i in range(nu + 1):
                a = src[j][min(nu, i + 1)] - src[j][max(0, i - 1)]
                b = src[min(nv, j + 1)][i] - src[max(0, j - 1)][i]
                n = a.cross(b)
                if n.length > 1e-9:
                    rows[j][i] = src[j][i] + n.normalized() * CREASE(us[i], vg[j][i])
    bv = [[bm.verts.new(p) for p in row] for row in rows]
    col, uvl = bm.loops.layers.color.verify(), bm.loops.layers.uv.verify()
    shade = shade or F.default_shade
    seed, r = rnd.random() * 100, rnd.random()
    for j in range(nv):
        for i in range(nu):
            f = bm.faces.new((bv[j][i], bv[j][i + 1], bv[j + 1][i + 1], bv[j + 1][i]))
            f.material_index = 1
            for loop, (ii, jj) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                loop[col] = (max(0, min(1, shade(us[ii], vg[jj][ii], seed))), r, min(1, Wd / 2), min(1, L / 2))
                loop[uvl].uv = (us[ii] * 0.5 + 0.5, min(1, vg[jj][ii]))
    return [v for row in bv for v in row]


F.skin = skin


def creased(fn, crease):
    global CREASE
    CREASE = crease
    try:
        return fn()
    finally:
        CREASE = None


def crepe(rnd, amp, freq=9, fan=0.6):
    """Crumpled silk: fine folds running from claw to rim, fanning out, deeper at the rim."""
    o = Vector((rnd.uniform(0, 99), rnd.uniform(0, 99), 0))

    def f(u, v):
        w = u + 0.10 * mnoise.noise(o + Vector((u * 2, v * 4, 3)))
        a = 1 - abs(2 * mnoise.noise(o + Vector((w * freq, v * 1.6, 0))))       # ridges
        b = mnoise.noise(o + Vector((w * freq * 2.3, v * 3.2, 7)))
        c = mnoise.noise(o + Vector((u * 3.0, v * 5.5, 11)))                     # cross creases
        return amp * (a - 0.6 + 0.5 * b + 0.7 * c) * min(1, v * 1.6) ** fan
    return f


def ribs(rnd, amp, n=3, tip=0.0):
    """Lengthwise pleats, as in sunflower and cosmos petals."""
    ph = rnd.uniform(-0.3, 0.3)
    o = Vector((rnd.uniform(0, 99), rnd.uniform(0, 99), 0))

    def f(u, v):
        s = math.sin(math.pi * min(1, max(0, v))) ** 0.5 + tip * v
        return amp * s * (math.cos(u * math.pi * n + ph) + 0.8 * mnoise.noise(o + Vector((u * 7, v * 2, 0))))
    return f


# ------------------------------------------------------------- flowers
def poppy(rnd, o):
    """Four petals of crumpled silk in a loose bowl round a ribbed pod."""
    P = F.Parts()
    phi0 = rnd.uniform(0, TAU)

    def shade(u, v, s):
        blot = 0.115 + 0.035 * math.cos(u * 3.5)
        if v < blot:
            return 0.05
        return 0.42 + 0.58 * min(1.0, (v - blot) * 2.0) ** 0.6
    for i in range(4):
        inner = i > 1
        creased(lambda: F.whorl(
            P.tint, rnd, (1.16 if not inner else 1.04) * rnd.uniform(0.96, 1.05), 0.98 - 0.08 * inner,
            (0.99 if not inner else 0.80) - 0.26 * (1 - o),
            phi=phi0 + i * math.pi + (math.pi / 2 if inner else 0) + rnd.uniform(-0.14, 0.14), r0=0.07,
            lift=-0.05 + 0.035 * inner, close=0.75 * (1 - o), curl=0.15 + 0.75 * o * rnd.uniform(0.6, 1.3), spiral=0.06,
            ruffle=0.085, organic=0.085, freq=3.6, reflex=0.05, shade=shade, nu=64, nv=40),
            crepe(rnd, 0.030, 8))
    pod, dark = hsl(82, 34, 44), hsl(80, 22, 26)
    F.lathe(P.k(pod), [(0.0, 0.0), (0.07, 0.01), (0.118, 0.07), (0.128, 0.13), (0.112, 0.185), (0.0, 0.2)], 20)
    F.lathe(P.k(dark), [(0.0, 0.225), (0.06, 0.222), (0.115, 0.196), (0.12, 0.186), (0.0, 0.18)], 20)
    for i in range(10):
        a = i * TAU / 10
        F.tube(P.k(hsl(58, 26, 50)), [Vector((0, 0, 0.228)), Vector((0.06 * math.cos(a), 0.06 * math.sin(a), 0.226)),
                                      Vector((0.112 * math.cos(a), 0.112 * math.sin(a), 0.2))], 0.0075, 0.006, 4)
    stamen, tips, tips2 = hsl(280, 18, 12), hsl(45, 18, 30), hsl(270, 14, 17)
    for i in range(170):
        a = rnd.uniform(0, TAU)
        p0 = Vector((0.1 * math.cos(a), 0.1 * math.sin(a), 0.03))
        pts = F.curve(p0, Vector((math.cos(a), math.sin(a), rnd.uniform(0.5, 2.4))), rnd.uniform(0.15, 0.29), 0.25, 3)
        F.tube(P.k(stamen), pts, 0.0042, 0.003, 3)
        F.sphere(P.k(tips if rnd.random() < 0.55 else tips2), pts[-1], 0.0135, (1, 1, 1.7), 5, 3)
    return P


def sunflower(rnd, o):
    """Rays of uneven length, pleated and twisted, over a disc whose outer florets have opened."""
    P = F.Parts()
    R, H = 0.46, 0.10
    for ring_ in range(3):
        n = (17, 17, 12)[ring_]
        for i in range(n):
            L = (0.60, 0.68, 0.60)[ring_] * rnd.uniform(0.86, 1.12)
            tl = (62, 78, 90)[ring_] + rnd.gauss(0, 7)
            curlup = rnd.random() < 0.12
            creased(lambda: F.petal(
                P.tint, rnd, L, rnd.uniform(0.125, 0.165), shape='lance', tilt=rad(tl),
                bend=rad(rnd.uniform(-45, -25) if curlup else rnd.uniform(-12, 34)), cup=rnd.uniform(0.3, 0.85),
                ruffle=0.05, organic=0.12, skew=rnd.uniform(-0.28, 0.28), r0=R * 0.9, lift=0.02 - 0.03 * ring_,
                roll=rnd.uniform(-0.5, 0.7), phi=(i + 0.37 * ring_) * TAU / n + rnd.uniform(-0.09, 0.09),
                nu=12, nv=16, shade=lambda u, v, s: 0.30 + 0.70 * min(1.0, v * 1.7) ** 0.9),
                ribs(rnd, 0.0085, 3))
    prof = lambda r: H * (1 - (r / R) ** 2) - 0.055 * math.exp(-(r / 0.15) ** 2)   # a dimple in the middle
    core = hsl(26, 45, 9)
    F.lathe(P.k(core), [(0.001, prof(0))] + [(R * q / 8, prof(R * q / 8) - 0.012) for q in range(1, 9)] + [(R * 0.98, -0.08)], 40)
    n = 760
    for i in range(1, n):
        q = math.sqrt(i / n)
        r, a = q * R, i * F.GOLDEN
        up = Vector((math.cos(a) * 0.5 * q, math.sin(a) * 0.5 * q, 1)).normalized()
        p = Vector((r * math.cos(a), r * math.sin(a), prof(r)))
        if q > 0.70:      # open florets: a dark tube, golden tips
            h = rnd.uniform(0.045, 0.085) * (1.15 if q > 0.85 else 1)
            c = p + up * h
            F.tube(P.k(hsl(28, 55, 17)), [p - up * 0.01, c], 0.0085, 0.0095, 4)
            tip = hsl(40, 88, 46) if rnd.random() < 0.62 else hsl(31, 72, 30)
            F.sphere(P.k(tip), c + up * 0.004, 0.0125, (1, 1, 1.1), 5, 3)
        else:             # closed buds, green in the middle
            c = hsl(74, 30, 30) if q < 0.26 else hsl(52, 34, 25) if q < 0.4 else hsl(28, 48, 15) if i % 3 else hsl(34, 50, 23)
            vs = F.sphere(P.k(c), Vector((0, 0, 0)), 0.0125 + 0.004 * q, (0.9, 0.9, 1.7), 5, 4)
            F.orient(vs, p + up * 0.008, up)
    for i in range(14):   # green bracts behind
        F.petal(P.k(hsl(98, 36, 32)), rnd, 0.42, 0.12, shape='point', tilt=rad(94), bend=rad(20), r0=R * 0.8, lift=-0.09,
                phi=i * TAU / 14 + rnd.uniform(-0.1, 0.1), nu=6, nv=8)
    return P


def cosmos(rnd, o):
    """Eight broad pleated rays with toothed tips, none lying quite flat."""
    P = F.Parts()
    phi0 = rnd.uniform(0, TAU)

    def hw(v):
        return 0.13 + 0.87 * min(1.0, v * 1.12) ** 0.95 * (1 - 0.16 * max(0, v - 0.72) / 0.28)
    for i in range(8):
        creased(lambda: F.petal(
            P.tint, rnd, rnd.uniform(0.93, 1.07), rnd.uniform(0.37, 0.43), shape='wedge', round_top=0.2,
            teeth=0.10, tilt=rad(60 + 14 * o + rnd.gauss(0, 5) + 6 * (i % 2)), bend=rad(rnd.uniform(2, 30)),
            cup=rnd.uniform(0.15, 0.6), ruffle=0.055, organic=0.09, skew=rnd.uniform(-0.12, 0.12), r0=0.11,
            lift=0.012 * (i % 2), roll=rnd.uniform(-0.2, 0.5), phi=phi0 + i * TAU / 8 + rnd.uniform(-0.09, 0.09),
            nu=26, nv=26, shade=lambda u, v, s: 0.40 + 0.60 * min(1, v * 1.5) ** 0.7),
            ribs(rnd, 0.0135, 5, 0.3))
    F.dome(P.k(hsl(40, 80, 34)), 0.15, 0.07)
    for i in range(1, 120):
        q = math.sqrt(i / 120)
        a, r = i * F.GOLDEN, q * 0.155
        p = Vector((r * math.cos(a), r * math.sin(a), 0.07 * (1 - q * q)))
        up = Vector((math.cos(a) * q * 0.7, math.sin(a) * q * 0.7, 1)).normalized()
        h = rnd.uniform(0.02, 0.06)
        F.tube(P.k(hsl(44, 90, 46)), [p, p + up * h], 0.009, 0.007, 4)
        F.sphere(P.k(hsl(47, 95, 55) if rnd.random() < 0.7 else hsl(24, 55, 24)), p + up * h, 0.0125, (1, 1, 1.2), 5, 3)
    return P


def orchid(rnd, o):
    """Phalaenopsis: three sepals behind, two wide petals in front, a coloured lip."""
    P = F.Parts()
    up = math.pi
    sh = lambda u, v, s: 0.62 + 0.38 * min(1, v * 1.8) ** 0.8
    for a in (0, 2.18, -2.18):
        creased(lambda: F.petal(P.tint, rnd, 0.98 * rnd.uniform(0.96, 1.04), 0.32, shape='obovate', round_top=0.35,
                tilt=rad(82 + rnd.gauss(0, 4)), bend=rad(rnd.uniform(0, 26)), cup=0.35, ruffle=0.02, organic=0.05, r0=0.05,
                lift=-0.02, phi=up + a + rnd.uniform(-0.05, 0.05), nu=18, nv=22, shade=sh), ribs(rnd, 0.005, 3))

    def broad(v):
        return 0.16 + 0.84 * math.sin(math.pi * min(1.0, v * 0.62 + 0.10)) ** 0.8
    for a in (1.22, -1.22):
        creased(lambda: F.petal(P.tint, rnd, 1.0, 0.60, shape='round', round_top=0.35, tilt=rad(74 + rnd.gauss(0, 4)),
                bend=rad(rnd.uniform(14, 34)), cup=-0.18, ruffle=0.035, organic=0.06, r0=0.045, lift=0.03,
                phi=up + a + rnd.uniform(-0.05, 0.05), nu=30, nv=28, shade=sh), ribs(rnd, 0.006, 4))
    lip, throat = hsl(338, 48, 52), hsl(44, 88, 55)
    F.petal(P.k(lip), rnd, 0.40, 0.15, shape='obovate', tilt=rad(48), bend=rad(48), cup=-0.7, ruffle=0.05, r0=0.05,
            lift=0.07, phi=0.0, nu=12, nv=14, shade=lambda u, v, s: 0.35 + 0.6 * v)
    for a in (0.95, -0.95):
        F.petal(P.k(lip), rnd, 0.27, 0.13, shape='round', tilt=rad(18), bend=rad(-22), cup=1.0, r0=0.05, lift=0.07,
                phi=a, nu=10, nv=10, shade=lambda u, v, s: 0.45 + 0.55 * v)
    F.sphere(P.k(throat), Vector((0, -0.075, 0.125)), 0.034, (1.5, 0.9, 0.8), 10, 6)
    F.sphere(P.k(hsl(50, 26, 90)), Vector((0, 0.03, 0.12)), 0.055, (0.8, 0.95, 1.6), 12, 8)
    return P


def breath(rnd):
    """Baby's breath: the same branching as wrap.py's, with florets light enough to draw live."""
    P = F.Parts()
    stem, white = hsl(96, 24, 42), hsl(52, 30, 94)

    def floret(c, face, size):
        bm = P.k(white)
        M = Matrix.Translation(c) @ Vector((0, 0, 1)).rotation_difference(face).to_matrix().to_4x4() @ Matrix.Rotation(rnd.uniform(0, TAU), 4, 'Z')
        for m, big, tl in ((6, 1.0, 1.25), (5, 0.78, 0.75), (4, 0.5, 0.3)):
            for q in range(m):
                a = (q + rnd.uniform(-0.2, 0.2)) * TAU / m + big * 3
                L, t = size * big * rnd.uniform(0.85, 1.15), tl + rnd.uniform(-0.2, 0.2)
                out, side = Vector((math.cos(a), math.sin(a), 0)), Vector((-math.sin(a), math.cos(a), 0))
                at = lambda r, w, tt: M @ (out * math.sin(tt) * L * r + Vector((0, 0, math.cos(tt) * L * r)) + side * L * w)
                v = [bm.verts.new(p) for p in (at(0, 0, t), at(0.62, 0.34, t), at(1.0, 0.2, t + 0.25), at(1.0, -0.2, t + 0.25), at(0.62, -0.34, t), at(0.75, 0, t + 0.12))]
                for i in range(5):
                    bm.faces.new((v[5], v[i], v[(i + 1) % 5]))

    def branch(p, d, L, depth):
        pts = F.curve(p, d, L, 0.05, 4)
        F.tube(P.k(stem), pts, 0.012 + 0.007 * depth, 0.009, 4)
        if depth == 0:
            for _ in range(rnd.randint(6, 9)):
                c = pts[-1] + Vector((rnd.uniform(-0.2, 0.2), rnd.uniform(-0.2, 0.12), rnd.uniform(-0.1, 0.18)))
                F.tube(P.k(stem), [pts[-1] - d * 0.12, c], 0.006, 0.004, 3)
                floret(c, (c - pts[-1] + Vector((rnd.uniform(-0.1, 0.1), -0.2, 0.1))).normalized(), rnd.uniform(0.045, 0.085))
            return
        for _ in range(rnd.randint(2, 3)):
            nd = (d + Vector((rnd.uniform(-1.05, 1.05), rnd.uniform(-0.5, 0.5), 0.55))).normalized()
            branch(pts[-1], nd, L * rnd.uniform(0.55, 0.75), depth - 1)
    branch(Vector((0, 0, 0)), Vector((0, 0, 1)), 1.9, 4)
    return P


def wrap_layers(rnd):
    """wrap.py's paper, with a calmer back sheet: a collar that stands behind the
    flowers with a soft uneven edge, instead of two horns."""
    parts = W.wrap_parts(rnd)
    P = F.Parts()
    for k, (a0, a1, peak) in enumerate(((-26, 136, 5.30), (44, 206, 5.75))):
        ph = rnd.uniform(0, TAU)
        W.sheet(P.tint, rnd, rad(a0), rad(a1),
                lambda a, peak=peak, ph=ph: peak - 2.55 * (1 - math.sin(a)) ** 0.80 + 0.13 * math.sin(5 * a + ph) + 0.04 * math.sin(13 * a + ph),
                rw=0.33 + 0.03 * k, flare=0.50 + 0.03 * k, pleats=9 + k, amp=0.13, crinkle=0.006, curl=0.16, crease=0.05, nu=110, nv=48)
    parts['back'] = P
    return parts


def old(name):
    fn = F.FLOWERS[name][0]
    return lambda rnd, o: fn(rnd, o)[0]


# name -> (builder, [openness of each variant])
FLOWERS = {
    'poppy': (poppy, (0.95, 0.55, 0.8)), 'sunflower': (sunflower, (1, 1)), 'cosmos': (cosmos, (0.9, 0.5)),
    'orchid': (orchid, (1, 1)), 'lavender': (old('lavender'), (1,)),
}
SPRIGS = ('olive', 'ruscus', 'breath', 'berries')


# ------------------------------------------------------------- output
def srgb(rgb):
    return [c * 12.92 if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055 for c in rgb]


def arrays(bm, pick):
    """Vertices and triangles of the faces with material_index == pick (None: all)."""
    bm2 = bm.copy()
    if pick is not None:
        import bmesh
        bmesh.ops.delete(bm2, geom=[f for f in bm2.faces if f.material_index != pick], context='FACES')
    if not bm2.faces:
        bm2.free()
        return None
    me = bpy.data.meshes.new('m')
    bm2.to_mesh(me)
    bm2.free()
    n, nl = len(me.vertices), len(me.loops)
    co = np.empty(n * 3, np.float32); me.vertices.foreach_get('co', co)
    no = np.empty(n * 3, np.float32); me.vertex_normals.foreach_get('vector', no)
    lv = np.empty(nl, np.int32); me.loops.foreach_get('vertex_index', lv)
    col, uv = np.ones((n, 4), np.float32), np.zeros((n, 2), np.float32)
    if me.color_attributes:
        c = np.empty(nl * 4, np.float32); me.color_attributes[0].data.foreach_get('color_srgb', c)
        col[lv] = c.reshape(-1, 4)
    if me.uv_layers:
        t = np.empty(nl * 2, np.float32); me.uv_layers[0].uv.foreach_get('vector', t)
        uv[lv] = t.reshape(-1, 2)
    me.calc_loop_triangles()
    tri = np.empty(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get('vertices', tri)
    bpy.data.meshes.remove(me)
    co, no = co.reshape(-1, 3), no.reshape(-1, 3)
    yup = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1)
    return yup(co), yup(no), uv, col, tri


def write(name, parts):
    os.makedirs(OUT, exist_ok=True)
    head, blob, tris = [], b'', 0
    for kind, rgb, (co, no, uv, col, tri) in parts:
        s = float(np.abs(co).max()) or 1.0
        v = np.zeros(len(co), np.dtype([('p', '<i2', 4), ('n', 'i1', 4), ('t', '<u2', 2), ('c', 'u1', 4)]))
        v['p'][:, :3] = np.round(co / s * 32767)
        v['n'][:, :3] = np.round(no * 127)
        v['t'] = np.round(np.clip(uv, 0, 1) * 65535)
        v['c'] = np.round(np.clip(col, 0, 1) * 255)
        wide = len(co) > 65535
        idx = tri.astype('<u4' if wide else '<u2').tobytes()
        idx += b'\0' * (-len(idx) % 4)
        head.append({'kind': kind, 'rgb': rgb and [round(x, 4) for x in srgb(rgb)], 'scale': s, 'verts': len(co),
                     'index': len(tri), 'wide': wide})
        blob += v.tobytes() + idx
        tris += len(tri) // 3
    js = json.dumps(head).encode()
    js += b' ' * (-len(js) % 4)
    path = os.path.join(OUT, name + '.bin')
    with open(path, 'wb') as f:
        f.write(struct.pack('<I', len(js)) + js + blob)
    print(f'{name}: {tris} triangles, {os.path.getsize(path) // 1024} KB', flush=True)


def collect(P, tint=('petal', 'bud')):
    out = []
    for pick, kind in ((1, tint[0]), (0, tint[1])):
        a = arrays(P.tint, pick)
        if a:
            out.append((kind, None, a))
    solids = []
    for rgb, bm in P.keep.items():
        a = arrays(bm, 1)
        if a:
            out.append(('leaf', rgb, a))
        a = arrays(bm, 0)
        if a:
            a[3][:] = (*srgb(rgb), 1)
            solids.append(a)
    if solids:
        off, tr = 0, []
        for a in solids:
            tr.append(a[4] + off)
            off += len(a[0])
        out.append(('solid', None, tuple(np.concatenate([a[i] for a in solids]) for i in range(4)) + (np.concatenate(tr),)))
    return out


def main(names):
    names = names or list(FLOWERS) + ['sprig-' + s for s in SPRIGS] + ['wrap']
    for name in names:
        if name in FLOWERS:
            fn, opens = FLOWERS[name]
            for i, o in enumerate(opens):
                write(f'{name}-{i}', collect(fn(random.Random(f'live:{name}:{i}'), o)))
        elif name == 'wrap':
            parts = []
            for layer, P in wrap_layers(random.Random('wrap:0')).items():
                if layer == 'stems':
                    parts += collect(P)
                else:
                    parts.append((layer, None, arrays(P.tint, None)))
            write('wrap-0', parts)
        else:
            for i in range(2):
                P = (breath if name == 'sprig-breath' else W.SPRIGS[name[6:]])(random.Random(f'live:{name}:{i}'))
                W.fit_sprig(P)
                write(f'{name}-{i}', collect(P))


if __name__ == '__main__':
    main(F.argv())
