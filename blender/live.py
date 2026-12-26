"""Models for the live, softly lit bouquet (live.js).

Same idea as export.py, but built for realistic light instead of ink: denser
petals with real folds, and everything the page's petal material needs carried
in the vertices. Writes live/models/<name>.bin (see write()).

    python blender/live.py                      # the flowers done so far
    python blender/live.py poppy sprig-olive    # just these

File: gzip of [uint32 header length, a JSON header, then per part its columns].
A column is one number per vertex (or per index), stored as the difference from
the one before; 16-bit ones as all the low bytes, then all the high bytes.
Columns: int16 position x y z (x part.scale) | int8 normal x y z | uint16 u, v
across and along the petal | uint8 colour x 4 | index (uint16, or uint32 as four bytes)
Part kinds, and what the colour holds:
  petal  thin; tinted by the page.  r shade, g random, b half-width, a length
  leaf   thin; own colour (part.rgb). the same
  bud    solid; tinted.             r shade
  solid  solid; its own colour in the vertices (sRGB)
  back, inner, front, ribbon        the wrap's layers. r shade
"""
import gzip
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
    P = F.Parts()
    slant = rnd.choice((-1, 1))
    for k, (a0, a1) in enumerate(((178, 292), (248, 364))):
        sg, lowc = slant * (1 if k == 0 else -1), rnd.uniform(0.95, 1.2) + 0.15 * k
        W.sheet(P.tint, rnd, rad(a0), rad(a1), lambda a, sg=sg, lowc=lowc: lowc + 1.25 * abs(math.cos(a)) ** 1.3 + 0.45 * sg * math.cos(a),
                rw=0.37 + 0.02 * k, flare=0.5, pleats=4, amp=0.07, crinkle=0.005, curl=0.2, nu=90, nv=44)
    parts['front'] = P
    return parts


def rose(rnd, o):
    """A garden rose: a tight high heart, then wide rounded petals whose lips roll back."""
    P = F.Parts()
    N = int(36 + 6 * o)
    phi = rnd.uniform(0, TAU)
    for i in range(N):
        t = i / (N - 1)
        out = max(0.0, (t - 0.35) / 0.65)
        roll = rnd.uniform(0.7, 1.35)

        def lean(v, t=t, out=out, roll=roll):   # out from the claw, up like a cup, and over at the lip
            base = rad(66) * t ** 0.9 * (1.32 - 0.75 * v) - 0.50 * (1 - t) ** 2 * v ** 1.5
            return min(2.7, base + (0.25 * t + 1.75 * out) * roll * max(0.0, (v - 0.62) / 0.38) ** 2.2)
        creased(lambda: F.whorl(
            P.tint, rnd, 0.72 + 0.46 * t ** 1.3 + rnd.uniform(-0.03, 0.03), 0.28 + 0.46 * t ** 0.9, 0.5, leanf=lean,
            phi=phi, r0=0.015 + 0.10 * t, lift=-0.10 - 0.26 * t, reflex=0.22 * out,
            spiral=0.02 + 0.045 * t, ruffle=0.004 + 0.030 * t * rnd.uniform(0.4, 1.5), organic=0.008 + 0.05 * t, freq=1.8,
            point=0.03 * out * rnd.uniform(-0.3, 1.3), shade=lambda u, v, s: 0.58 + 0.42 * min(1, v * 1.1) ** 1.5,
            nu=24, nv=18), crepe(rnd, 0.005, 3, 1.0))
        phi += F.GOLDEN + rnd.uniform(-0.13, 0.13)
    for i in range(5):      # green sepals under the head
        F.petal(P.k(hsl(104, 30, 32)), rnd, 0.62, 0.11, shape='point', tilt=rad(96), bend=rad(26), r0=0.12, lift=-0.38,
                phi=i * TAU / 5 + 0.3, nu=6, nv=8)
    return P


def peony(rnd, o):
    """A bomb of silky ruffled petals sitting in a saucer of broad ones."""
    P = F.Parts()
    phi = rnd.uniform(0, TAU)
    N = 74
    for i in range(N):
        t = i / (N - 1)
        guard = t > 0.78
        creased(lambda: F.whorl(
            P.tint, rnd, 0.74 + 0.42 * t ** 1.6 + rnd.uniform(-0.09, 0.09) * (0.4 if guard else 1),
            (0.26 + 0.24 * t) if not guard else 0.60,
            0.05 + (1.0 if guard else 0.90) * t ** 0.95 + rnd.uniform(-0.05, 0.05) * (1 - t), phi=phi, r0=0.02 + 0.12 * t,
            lift=-0.12 - 0.2 * t, close=0.85 * (1 - t) + 0.45 * (1 - o) * t, curl=rnd.uniform(0.1, 0.9) * t, spiral=0.035,
            ruffle=0.034 if not guard else 0.030, organic=0.055, freq=2.6 if not guard else 2.0,
            notch=rnd.uniform(0.0, 0.12) if not guard else rnd.uniform(0, 0.05),
            shade=lambda u, v, s: 0.55 + 0.45 * min(1, v * 1.15) ** 1.4, nu=22, nv=12), crepe(rnd, 0.008, 4, 1.0))
        phi += (TAU * 0.3 if guard else F.GOLDEN) + rnd.uniform(-0.3, 0.3)
    return P


def ranunculus(rnd, o):
    """Tissue-thin petals packed round a green button, loosening toward the rim."""
    P = F.Parts()
    N = 60
    phi = rnd.uniform(0, TAU)
    for i in range(N):
        t = i / (N - 1)
        loose = max(0.0, (t - 0.6) / 0.4)
        creased(lambda: F.whorl(
            P.tint, rnd, 0.60 + 0.42 * t ** 1.2 + rnd.uniform(-0.02, 0.02), 0.22 + 0.42 * t ** 0.9,
            0.07 + 0.95 * t ** (1.02 - 0.1 * o) + rnd.uniform(-0.012, 0.012), phi=phi, r0=0.02 + 0.1 * t, lift=-0.08 - 0.18 * t,
            close=1.2 * (1 - t) ** 0.8 + 0.10, curl=0.95 * loose ** 1.4 * rnd.uniform(0.6, 1.3), spiral=0.014 + 0.018 * t,
            ruffle=0.006 + 0.034 * t ** 1.5, organic=0.006 + 0.03 * t, freq=2.8, reflex=0.12 * loose,
            shade=lambda u, v, s: 0.55 + 0.45 * min(1, v * 1.2) ** 1.6, nu=20, nv=11), crepe(rnd, 0.004, 4, 1.0))
        phi += F.GOLDEN + rnd.uniform(-0.1, 0.1)
    F.sphere(P.k(hsl(84, 42, 34)), Vector((0, 0, 0.32)), 0.075, (1, 1, 0.7), 14, 8)
    return P


def spoon(v):
    """A dahlia ray: narrow at the claw, full above the middle, ending in a soft round point."""
    return 0.16 + 0.84 * math.sin(math.pi * min(1.0, 0.10 + v * 0.66)) ** 1.1 if v < 0.55 else \
        (1.0 - ((v - 0.55) / 0.45) ** 2.4 * 0.99) ** 0.62


def dahlia(rnd, o):
    """Ranks of quilled rays, every one folded along its middle, in golden-angle order."""
    P = F.Parts()
    N = 150
    phi0 = rnd.uniform(0, TAU)
    for i in range(N):
        t = i / (N - 1)
        L = 0.20 + 0.94 * t ** 0.78 + rnd.uniform(-0.03, 0.03)
        creased(lambda: F.petal(
            P.tint, rnd, L, L * (0.27 - 0.03 * t), shape=spoon, round_top=0.0, nu=8, nv=11,
            tilt=rad(4 + (70 + 14 * o) * t ** 1.02 + rnd.uniform(-5, 5)), bend=rad(6 + 22 * t + rnd.uniform(-6, 6)),
            cup=1.75 - 0.75 * t, cupf=lambda v: 1.2 - 0.55 * v, ruffle=0.015, organic=0.05, skew=rnd.uniform(-0.1, 0.1),
            r0=0.012 + 0.07 * t, lift=-0.17 * t, phi=phi0 + i * F.GOLDEN + rnd.uniform(-0.04, 0.04),
            shade=lambda u, v, s: 0.42 + 0.58 * min(1.0, v * 1.25) ** 0.9), ribs(rnd, 0.004, 3))
    return P


def chrysanthemum(rnd, o):
    """A football mum: long narrow rays that curve up and in, loosest at the rim."""
    P = F.Parts()
    N = 210
    phi0 = rnd.uniform(0, TAU)
    hw = lambda v: 0.42 + 0.58 * min(1, v * 1.8) ** 0.7 if v < 0.8 else (1 - ((v - 0.8) / 0.2) ** 2 * 0.98) ** 0.5
    for i in range(N):
        t = i / (N - 1)
        L = 0.24 + 0.86 * t ** 0.72 + rnd.uniform(-0.05, 0.05)
        F.petal(P.tint, rnd, L, 0.036 + 0.052 * t ** 0.6, shape=hw, round_top=0.0, nu=5, nv=10,
                tilt=rad(4 + (78 + 12 * o) * t ** 0.92 + rnd.uniform(-5, 5)),
                bend=rad(-52 + 34 * t + rnd.uniform(-14, 14)), cup=1.35 - 0.35 * t, ruffle=0.0, organic=0.10,
                r0=0.012 + 0.07 * t, lift=-0.14 * t, phi=phi0 + i * F.GOLDEN + rnd.uniform(-0.06, 0.06),
                shade=lambda u, v, s: 0.40 + 0.60 * min(1.0, v * 1.15) ** 1.1)
    return P


def zinnia(rnd, o):
    """Shingled round-tipped rays round a brown cone crowned with gold stars."""
    P = F.Parts()
    for k in range(6):
        t, n = k / 5, 17 - k
        for i in range(n):
            creased(lambda: F.petal(
                P.tint, rnd, (1.0 - 0.14 * k) * rnd.uniform(0.95, 1.05), 0.235 - 0.022 * k, shape='obovate', round_top=0.0,
                tilt=rad(88 - (36 + 10 * (1 - o)) * t + rnd.uniform(-5, 5)), bend=rad(rnd.uniform(4, 24)),
                cup=0.45, ruffle=0.03, organic=0.07, r0=0.18 - 0.03 * k, lift=0.032 * k, skew=rnd.uniform(-0.1, 0.1),
                phi=(i + 0.5 * (k % 2)) * TAU / n + rnd.uniform(-0.06, 0.06), nu=12, nv=11,
                shade=lambda u, v, s: 0.42 + 0.58 * min(1, v * 1.3)), ribs(rnd, 0.006, 3, 0.2))
    F.dome(P.k(hsl(20, 50, 16)), 0.17, 0.15, z0=0.1)
    for i in range(1, 90):
        rr, a = math.sqrt(i / 90) * 0.15, i * F.GOLDEN
        F.sphere(P.k(hsl(14, 58, 24) if i % 3 else hsl(28, 60, 34)), Vector((rr * math.cos(a), rr * math.sin(a), 0.1 + F.dome_z(0.17, 0.15, 0, rr))),
                 0.012, (1, 1, 2.0), 5, 3)
    for i in range(18):
        a, rr = i * TAU / 18 + rnd.uniform(-0.1, 0.1), 0.15 + rnd.uniform(-0.02, 0.02)
        vs = []
        for j in range(5):
            vs += F.petal(P.k(hsl(46, 95, 54)), rnd, 0.046, 0.014, shape='lance', tilt=rad(58), r0=0.004, phi=j * TAU / 5, nu=3, nv=3)
        F.orient(vs, Vector((rr * math.cos(a), rr * math.sin(a), 0.2)), Vector((math.cos(a) * 0.5, math.sin(a) * 0.5, 1)))
    return P


def scabiosa(rnd, o):
    """A lacy ruff of lobed rays, two deep, round a pincushion of small florets."""
    P = F.Parts()
    for ring_, (n, L, tl, r0) in enumerate(((10, 0.74, 84, 0.34), (10, 0.52, 64, 0.32))):
        for i in range(n):
            creased(lambda: F.petal(
                P.tint, rnd, L * rnd.uniform(0.86, 1.10), L * rnd.uniform(0.36, 0.44), shape='wedge', round_top=0.35, teeth=0.17,
                tilt=rad(tl + rnd.uniform(-9, 9)), bend=rad(rnd.uniform(-4, 30)), cup=rnd.uniform(0.0, 0.7), ruffle=0.11, organic=0.12,
                skew=rnd.uniform(-0.2, 0.2), r0=r0, lift=0.03 * ring_, phi=(i + 0.5 * ring_) * TAU / n + rnd.uniform(-0.1, 0.1),
                nu=20, nv=13, shade=lambda u, v, s: 0.55 + 0.45 * v), crepe(rnd, 0.016, 6))
    R, H = 0.36, 0.20
    F.dome(P.k(hsl(92, 24, 34)), R, H, z0=-0.02, rings=5, segs=20)
    for i in range(1, 120):
        q = math.sqrt(i / 120)
        rr, a = q * R, i * F.GOLDEN
        pos = Vector((rr * math.cos(a), rr * math.sin(a), F.dome_z(R, H, 0.0, rr)))
        nrm = Vector((pos.x * 1.4, pos.y * 1.4, 0.5)).normalized()
        if q < 0.45:      # still in bud
            vs = F.sphere(P.k(hsl(96, 26, 62)), Vector((0, 0, 0.012)), 0.021, (1, 1, 1.3), 6, 4)
            F.orient(vs, pos, nrm)
            continue
        vs, sz = [], 0.05 + 0.05 * q
        for j in range(4):
            vs += F.petal(P.tint, rnd, sz, sz * 0.62, shape='round', tilt=rad(52 + rnd.uniform(-12, 12)), cup=0.4, r0=0.005,
                          phi=j * TAU / 4, nu=4, nv=3, shade=lambda u, v, s: 0.72 + 0.2 * v)
        M = F.orient(vs, pos, nrm, rnd.uniform(0, TAU))
        for _ in range(2):
            tip = M @ Vector((rnd.uniform(-0.02, 0.02), rnd.uniform(-0.02, 0.02), rnd.uniform(0.07, 0.12)))
            F.tube(P.k(hsl(50, 26, 88)), [pos, tip], 0.004, 0.003, 3)
            F.sphere(P.k(hsl(300, 14, 78)), tip, 0.0105, (1.4, 1, 1), 5, 3)
    return P


def old(name, res=1.0, crease=None):
    """One of flowers.py's builders, at its own mesh density, with a relief pressed into its petals."""
    def fn(rnd, o):
        F.RES = res
        try:
            P = creased(lambda: F.FLOWERS[name][0](rnd, o)[0], crease(rnd)) if crease else F.FLOWERS[name][0](rnd, o)[0]
        finally:
            F.RES = 1.0
        return P
    return fn


def calla(rnd, o):
    """flowers.py's spathe, marked as thin so light comes through it."""
    P = F.FLOWERS['calla'][0](rnd, o)[0]
    bm = P.tint
    col, uvl = bm.loops.layers.color.verify(), bm.loops.layers.uv.verify()
    for f in bm.faces:
        f.material_index = 1
        for loop in f.loops:
            loop[col] = (loop[col][0], 0.4, 0.35, 0.75)
            loop[uvl].uv = (loop[uvl].uv[0] / 1.6, loop[uvl].uv[1] / 1.5)
    return P


soft = lambda amp, f=6: (lambda rnd: crepe(rnd, amp, f, 1.0))
rib = lambda amp, n=3, tip=0.0: (lambda rnd: ribs(rnd, amp, n, tip))
# name -> (builder, [openness of each variant])
FLOWERS = {
    'poppy': (poppy, (0.95, 0.55, 0.8)), 'sunflower': (sunflower, (1, 1)), 'cosmos': (cosmos, (0.9, 0.5)),
    'orchid': (orchid, (1, 1)), 'lavender': (old('lavender'), (1,)),
    'rose': (rose, (0.35, 0.75, 1.0)), 'peony': (peony, (0.6, 0.9)),
    'dahlia': (dahlia, (0.6,)), 'lily': (old('lily', 1.2, rib(0.006, 4)), (0.5, 0.8)),
    'hydrangea': (old('hydrangea', 0.6), (1, 1)), 'protea': (old('protea', 0.8, rib(0.004, 3)), (0.7,)),
    'chrysanthemum': (chrysanthemum, (0.6,)), 'ranunculus': (ranunculus, (0.6, 0.9)),
    'anemone': (old('anemone', 1.5, rib(0.008, 6)), (0.8, 0.45)), 'daisy': (old('daisy', 1.0, rib(0.006, 2)), (0.9, 0.5)),
    'tulip': (old('tulip', 1.0, rib(0.006, 4)), (0.3, 0.6)), 'gerbera': (old('gerbera', 1.0, rib(0.006, 2)), (1, 1)),
    'carnation': (old('carnation', 0.85, soft(0.006, 6)), (0.7,)), 'lisianthus': (old('lisianthus', 1.0, soft(0.012, 5)), (0.8, 0.4)),
    'alstroemeria': (old('alstroemeria', 1.0, rib(0.005, 4)), (0.7, 0.4)), 'zinnia': (zinnia, (0.8,)),
    'scabiosa': (scabiosa, (0.8, 1)), 'calla': (calla, (0.6, 0.2)),
    'delphinium': (old('delphinium', 1.0, soft(0.004, 5)), (1,)), 'stock': (old('stock', 0.75, soft(0.004, 5)), (1,)),
    'snapdragon': (old('snapdragon', 1.2), (1,)), 'gladiolus': (old('gladiolus', 1.0, rib(0.005, 3)), (1,)),
    'iris': (old('iris', 1.0, soft(0.010, 6)), (0.8, 0.3)), 'daffodil': (old('daffodil', 1.0, rib(0.005, 4)), (0.8, 0.4)),
    'marigold': (old('marigold', 1.0, rib(0.005, 3)), (0.8,)), 'hibiscus': (old('hibiscus', 1.0, soft(0.016, 9)), (0.9, 0.3)),
    'lotus': (old('lotus', 1.0, rib(0.004, 4)), (0.7, 0.2)), 'forgetmenot': (old('forgetmenot', 0.75), (1, 1)),
    'hyacinth': (old('hyacinth', 0.8), (1,)), 'cherry': (old('cherry', 0.9), (1, 1)),
}
SPRIGS = ('olive', 'ruscus', 'breath', 'berries', 'eucalyptus', 'fern')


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
        def column(x, t):
            x = np.asarray(x).astype(np.int64)
            d = np.diff(x, prepend=0).astype(t)   # wraps round, as the page's sums do
            return d.view('u1').reshape(len(d), -1).T.tobytes()
        wide = len(co) > 65535
        cols = [column(np.round(co[:, i] / s * 32767), '<u2') for i in range(3)]
        cols += [column(np.round(no[:, i] * 127), 'u1') for i in range(3)]
        cols += [column(np.round(np.clip(uv[:, i], 0, 1) * 65535), '<u2') for i in range(2)]
        cols += [column(np.round(np.clip(col[:, i], 0, 1) * 255), 'u1') for i in range(4)]
        cols.append(column(tri, '<u4' if wide else '<u2'))
        head.append({'kind': kind, 'rgb': rgb and [round(x, 4) for x in srgb(rgb)], 'scale': s, 'verts': len(co),
                     'index': len(tri), 'wide': wide})
        blob += b''.join(cols)
        tris += len(tri) // 3
    js = json.dumps(head).encode()
    path = os.path.join(OUT, name + '.bin')   # not .gz, or some hosts would unpack it on the way
    with open(path, 'wb') as f:
        f.write(gzip.compress(struct.pack('<I', len(js)) + js + blob, 9, mtime=0))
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
            for i in range(3):
                parts = []
                for layer, P in wrap_layers(random.Random(f'wrap:{i}')).items():
                    if layer == 'stems':
                        parts += collect(P)
                    else:
                        parts.append((layer, None, arrays(P.tint, None)))
                write(f'wrap-{i}', parts)
        else:
            for i in range(2):
                P = (breath if name == 'sprig-breath' else W.SPRIGS[name[6:]])(random.Random(f'live:{name}:{i}'))
                W.fit_sprig(P)
                write(f'{name}-{i}', collect(P))


if __name__ == '__main__':
    main(F.argv())
