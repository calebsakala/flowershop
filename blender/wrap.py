"""The rest of the bouquet, rendered in Blender: florist's paper wrap, satin
ribbon, stem bundle and greenery sprigs.

The wrap is rendered at the size of the whole bouquet (the SVG's 800 x 1000
canvas, tie point at 400, 775) in separate layers, so the site can slot the
flowers between them:

  wrap-back-<n>.webp     outer back sheets   (tinted: outer paper colour)
  wrap-inner-<n>.webp    inner tissue sheets (tinted: inner paper colour)
  wrap-stems-<n>.webp    the stem ends below the paper (own colour)
  wrap-front-<n>.webp    front sheets folded across the stems (tinted)
  wrap-ribbon-<n>.webp   ribbon and bow (tinted: ribbon colour)

Each layer is rendered with the others hidden from the camera but still
casting shadows, so shading stays consistent across layers.

Sprigs are rendered upright with their stem starting at the bottom centre:

  sprig-<kind>-<n>.webp (+ -k.webp for parts with their own colour)

    python blender/wrap.py [wrap] [eucalyptus ruscus olive fern breath berries]
"""
import math
import os
import random
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import flowers as F  # noqa: E402  (shared geometry, materials, rendering helpers)

import bpy  # noqa: E402
import bmesh  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

rad, TAU, GOLDEN = math.radians, math.tau, F.GOLDEN
PREVIEW = F.PREVIEW
OUT = F.OUT

# ---------------------------------------------------------------- the wrap
# Units: 1 = 100 px of the bouquet canvas. Origin = the tie point, +Z up,
# the camera looks along +Y, so the front of the bouquet is toward -Y.


def radius_at(z, rw, flare, below):
    """Paper radius at height z: pinched at the waist (z=0) by the ribbon."""
    if z >= 0:
        return rw + flare * z ** 1.25
    return rw + below * (-z)


def sheet(bm, rnd, a0, a1, top, bottom=-1.75, rw=0.34, flare=0.62, below=0.1,
          pleats=7, amp=0.12, crinkle=0.03, curl=0.35, nu=90, nv=46, shade=0.9):
    """A sheet of paper wrapped around the bouquet from angle a0 to a1 (radians).

    `top(a)` gives the height of the top edge at angle a. Pleats are soft
    radial folds that deepen toward the top; the top edge curls outward.
    """
    ph = [rnd.uniform(0, TAU) for _ in range(4)]
    rows = []
    for j in range(nv + 1):
        t = j / nv
        row = []
        for i in range(nu + 1):
            u = i / nu
            a = a0 + (a1 - a0) * u
            zt = top(a)
            z = bottom + (zt - bottom) * t
            h = max(0.0, z) / max(0.5, zt)  # 0 at the waist, 1 at the top edge
            r = radius_at(z, rw, flare, below)
            r += amp * h ** 1.3 * (math.sin(pleats * a + ph[0]) + 0.35 * math.sin(2.3 * pleats * a + ph[1]))
            r += crinkle * (math.sin(a * 37 + z * 9 + ph[2]) * math.sin(z * 23 - a * 11 + ph[3]))
            r += curl * max(0.0, t - 0.86) ** 2 * 30  # the edge rolls outward
            zz = z - curl * max(0.0, t - 0.9) ** 2 * 8  # ...and droops a little
            row.append(bm.verts.new((r * math.cos(a), r * math.sin(a), zz)))
        rows.append(row)
    col = bm.loops.layers.color.verify()
    for j in range(nv):
        for i in range(nu):
            f = bm.faces.new((rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]))
            for loop in f.loops:
                p = loop.vert.co
                m = shade * (1 - 0.02 * (1 + math.sin(p.x * 6 + p.z * 4 + ph[2]) * math.sin(p.z * 9 - p.x * 3 + ph[3])))
                loop[col] = (m, m, m, 1)


def strip(bm, pts, widths, normal_fn, col=1.0):
    """A ribbon: a flat strip along pts, `widths` across, facing normal_fn(k)."""
    rows = []
    n = len(pts)
    for k, p in enumerate(pts):
        tg = (pts[min(n - 1, k + 1)] - pts[max(0, k - 1)]).normalized()
        nrm = normal_fn(k, p, tg)
        side = tg.cross(nrm).normalized()
        w = widths(k / (n - 1)) if callable(widths) else widths
        rows.append((bm.verts.new(p - side * w / 2), bm.verts.new(p + side * w / 2)))
    lay = bm.loops.layers.color.verify()
    for k in range(n - 1):
        f = bm.faces.new((rows[k][0], rows[k][1], rows[k + 1][1], rows[k + 1][0]))
        for loop in f.loops:
            loop[lay] = (col, col, col, 1)
    return rows


def ribbon(bm, rnd, rw):
    """A satin band around the waist, a two-loop bow in front, and two tails."""
    W = 0.52
    # the band hugging the paper at the waist
    band = [Vector(((rw + 0.03) * math.cos(a), (rw + 0.03) * math.sin(a), 0.02 * math.sin(3 * a)))
            for a in [TAU * k / 48 for k in range(49)]]
    strip(bm, band, W, lambda k, p, tg: Vector((0, 0, 1)))
    knot = Vector((0, -rw - 0.09, 0.0))
    # loops: satin turned so its width runs front to back, tipped toward the
    # camera, so each loop reads as a full teardrop with its inside showing
    tip = Matrix.Rotation(rad(-38), 3, 'X')
    for side in (-1, 1):
        L = rnd.uniform(1.2, 1.4)
        lift = rnd.uniform(0.15, 0.28)
        loc = []
        for k in range(49):
            ang = TAU * k / 48
            x = side * L * (0.5 - 0.5 * math.cos(ang)) * (1 + 0.1 * math.sin(ang))
            z = 0.42 * L * math.sin(ang) * (0.55 + 0.45 * (0.5 - 0.5 * math.cos(ang))) + lift * (0.5 - 0.5 * math.cos(ang))
            loc.append(Vector((x, 0, z)))
        pts = [knot + tip @ v for v in loc]
        c = knot + tip @ Vector((side * L * 0.55, 0, lift * 0.6 + 0.05))

        def nrm(k, p, tg, c=c):
            v = c - p
            v = v - tg * v.dot(tg)
            return v.normalized()
        strip(bm, pts, lambda t: W * (0.8 + 0.2 * math.sin(math.pi * t)), nrm)
    # tails hanging down, slightly apart, with a gentle twist and V-cut ends
    for side in (-1, 1):
        L = rnd.uniform(1.4, 1.75)
        pts = [knot + Vector((side * (0.05 + 0.42 * t ** 1.2) + 0.05 * math.sin(t * 5 + side), -0.04 * t,
                              -L * t)) for t in [k / 30 for k in range(31)]]
        tw = rnd.uniform(0.3, 0.8) * side

        def nrm(k, p, tg, tw=tw):
            a = tw * math.sin(k / 30 * math.pi)
            return Vector((math.sin(a), -math.cos(a), 0))
        rows = strip(bm, pts, W * 0.9, nrm)
        # V-cut: pull the end's middle up by moving the last row's inner corner
        a, b = rows[-1]
        mid = (a.co + b.co) / 2
        (a if side > 0 else b).co = mid + Vector((0, 0, 0.18))
    # the knot
    vs = F.sphere(bm, knot + Vector((0, -0.04, 0.03)), 0.15, (1.1, 0.7, 1.25), 16, 10)
    F.paint(bm, {f for v in vs for f in v.link_faces}, 0.9)


def stems(P, rnd, rw):
    """The spiral stem bundle; only its cut ends below the paper will show."""
    green = F.hsl(105, 32, 30)
    for i in range(22):
        a = rnd.uniform(0, TAU)
        rr = math.sqrt(rnd.random()) * (rw - 0.05)
        twist = rnd.uniform(0.25, 0.45)
        z_end = rnd.uniform(-2.35, -2.05)
        pts = []
        for k in range(9):
            z = 0.4 + (z_end - 0.4) * k / 8
            aa = a + twist * z
            spread = rr * (1 + 0.15 * max(0.0, -z - 1.5))
            pts.append(Vector((spread * math.cos(aa), spread * math.sin(aa), z)))
        F.tube(P.k(green), pts, rnd.uniform(0.04, 0.06), None, 8)
        # a paler, angled cut face
        F.sphere(P.k(F.hsl(80, 30, 62)), pts[-1], 0.05, (1, 1, 0.25), 8, 4)


def wrap_variant(rnd, n):
    """Build and render all five layers of one wrap variant."""
    rw = 0.34
    parts = {}
    # back: the outer sheets fan behind the flowers, highest at the back
    P = F.Parts()
    for k in range(2):
        span = rad(rnd.uniform(118, 140))
        mid = rad(90 + rnd.uniform(-25, 25) + (-34 if k == 0 else 34))
        peak = rnd.uniform(4.9, 5.6) - 0.5 * k
        c1, c2 = mid - span * rnd.uniform(0.25, 0.4), mid + span * rnd.uniform(0.25, 0.4)
        top = (lambda a, mid=mid, peak=peak, c1=c1, c2=c2:
               peak - 2.2 * (1 - math.sin(a)) ** 1.2 - 0.5
               + 1.5 * math.exp(-(abs(a - c1) / 0.2) ** 1.3) + 1.25 * math.exp(-(abs(a - c2) / 0.22) ** 1.3))
        sheet(P.tint, rnd, mid - span / 2 - rad(40), mid + span / 2 + rad(40), top,
              flare=0.56 + 0.04 * k, pleats=5 + k, amp=0.2, crinkle=0.012, curl=0.4)
    parts['back'] = P
    # inner tissue: softer, more crinkled, a little smaller, peeking out
    P = F.Parts()
    peak = rnd.uniform(4.5, 5.0)
    sheet(P.tint, rnd, rad(-30), rad(210),
          lambda a: peak - 1.3 * (1 - math.sin(a)) ** 1.1 + 0.12 * math.sin(5 * a),
          rw=rw - 0.03, flare=0.52, pleats=11, amp=0.12, crinkle=0.04, curl=0.08, shade=0.95)
    parts['inner'] = P
    # stems below the paper
    P = F.Parts()
    stems(P, rnd, rw)
    parts['stems'] = P
    # front: two overlapping sheets folded diagonally across the stems
    P = F.Parts()
    slant = rnd.choice((-1, 1))
    for k, (a0, a1) in enumerate(((rad(178), rad(292)), (rad(248), rad(364)))):
        s = slant * (1 if k == 0 else -1)
        lowc = rnd.uniform(0.95, 1.2) + 0.15 * k
        top = lambda a, s=s, lowc=lowc: lowc + 1.9 * abs(math.cos(a)) ** 1.3 + 0.55 * s * math.cos(a)
        sheet(P.tint, rnd, a0, a1, top, rw=rw + 0.03 + 0.02 * k, flare=0.5, pleats=4,
              amp=0.07, crinkle=0.006, curl=0.3)
    parts['front'] = P
    P = F.Parts()
    ribbon(P.tint, rnd, rw + 0.05)
    parts['ribbon'] = P

    # one scene with everything; each pass shows one layer to the camera
    res = (400, 500) if PREVIEW else (1000, 1250)
    samples = int(os.environ.get('SAMPLES', 16 if PREVIEW else 64))
    F.setup_scene(*res, samples)
    sc = bpy.context.scene
    objs = {}
    for name, P in parts.items():
        obs = F.to_objects(P)
        if name == 'ribbon':
            for ob, _ in obs:  # satin: smooth and a little glossy
                b = ob.data.materials[0].node_tree.nodes['Principled BSDF']
                b.inputs['Roughness'].default_value = 0.3
                b.inputs['Sheen Weight'].default_value = 0.6
                b.inputs['Subsurface Weight'].default_value = 0.05
        if name in ('back', 'inner', 'front'):
            for ob, _ in obs:  # paper: matte, fibrous, a little translucent
                nt = ob.data.materials[0].node_tree
                b = nt.nodes['Principled BSDF']
                b.inputs['Roughness'].default_value = 0.85
                b.inputs['Sheen Weight'].default_value = 0.1
                b.inputs['Subsurface Weight'].default_value = 0.15
                ob.modifiers['smooth'].levels = ob.modifiers['smooth'].render_levels = 1
        objs[name] = obs
    # camera: the bouquet canvas exactly (x 0..800, y 0..1000; tie point at 400, 775)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = 10.0
    cam.data.clip_end = 100
    cam.location = (0, -20, 7.75 - 5.0)
    cam.rotation_euler = (rad(90), 0, 0)
    sc.collection.objects.link(cam)
    sc.camera = cam
    # light from the upper left and front, like the flowers
    key = bpy.data.objects['key']
    key.rotation_euler = (rad(60), rad(-35), rad(-20))
    for name in parts:
        for other, obs in objs.items():
            for ob, _ in obs:
                ob.visible_camera = other == name
        path = os.path.join(OUT, f'.wrap-{name}-{n}.png')
        sc.render.filepath = path
        bpy.ops.render.render(write_still=True)
        from PIL import Image
        im = Image.open(path).convert('RGBA')
        im.save(os.path.join(OUT, f'wrap-{name}-{n}.webp'), quality=84, method=6)
        os.remove(path)
        print(f'wrote wrap-{name}-{n}', flush=True)


# ---------------------------------------------------------------- sprigs
# A sprig's stem runs from (0, 0, 0) up to about (0, 0, 5). The camera frames
# x -1.5..1.5, z -0.1..5.3, so the site can anchor the image at the stem's base.

def stem_curve(rnd, L=5.0, bend=0.5, steps=24):
    s = rnd.uniform(-1, 1)
    return [Vector((bend * s * (k / steps) ** 2 + 0.08 * math.sin(k / steps * 5 + s), 0, L * k / steps))
            for k in range(steps + 1)]


def leaf_at(bm, rnd, pos, side, up, L, W, shape, tilt, cup=0.5, shade=None, droop=0.0, teeth=False):
    """One leaf attached at pos, pointing out to `side` (+1/-1) and up by `up` radians."""
    vs = F.petal(bm, rnd, L, W, shape=shape, round_top=0.0 if shape != 'round' else 0.4, tilt=0.0,
                 bend=rad(droop), cup=cup, ruffle=0.01, midrib=0.25, nu=8, nv=10 if not teeth else 16, shade=shade,
                 crinkle=0.25 if teeth else 0.0)
    # the leaf grows along +Z; turn it out sideways and slightly toward the camera
    M = (Matrix.Translation(pos) @ Matrix.Rotation(-side * (math.pi / 2 - up), 4, 'Y')
         @ Matrix.Rotation(rad(max(-35, min(35, tilt))), 4, 'Z') @ Matrix.Rotation(math.pi, 4, 'Z'))
    F.transform(vs, M)
    return vs


def leaf_shade(base=0.55):
    return lambda u, v, s: base + (1 - base) * (1 - abs(u) * 0.35) * (0.7 + 0.3 * v)


def sprig_eucalyptus(rnd):
    P = F.Parts()
    pts = stem_curve(rnd)
    green = F.hsl(160, 16, 58)
    F.tube(P.k(F.hsl(150, 15, 42)), pts, 0.035, 0.015, 6)
    k = 0
    for i in range(3, len(pts) - 1, 3):
        t = i / (len(pts) - 1)
        size = 0.72 * (1 - 0.45 * t)
        for side in (-1, 1):
            leaf_at(P.k(green), rnd, pts[i], side, rad(25 + 30 * t), size, size * 0.95, 'round',
                    tilt=rnd.uniform(-30, 30) + 90 * (k % 2), cup=0.35)
        k += 1
    return P


def sprig_ruscus(rnd):
    P = F.Parts()
    pts = stem_curve(rnd, bend=0.3)
    green = F.hsl(118, 36, 30)
    F.tube(P.k(green), pts, 0.03, 0.012, 6)
    for i in range(4, len(pts) - 1, 2):
        t = i / (len(pts) - 1)
        side = 1 if (i // 2) % 2 else -1
        leaf_at(P.k(green), rnd, pts[i], side, rad(40 + 20 * t), 1.35 * (1 - 0.4 * t), 0.34 * (1 - 0.3 * t), 'lance',
                tilt=rnd.uniform(-40, 40), cup=0.4, droop=10)
    return P


def sprig_olive(rnd):
    P = F.Parts()
    pts = stem_curve(rnd, bend=0.7)
    green, grey = F.hsl(92, 18, 42), F.hsl(70, 10, 58)
    F.tube(P.k(F.hsl(60, 12, 38)), pts, 0.03, 0.012, 6)
    for i in range(2, len(pts) - 1):
        t = i / (len(pts) - 1)
        for side in ((-1,) if i % 2 else (1,)):
            leaf_at(P.k(green if rnd.random() < 0.6 else grey), rnd, pts[i], side, rad(rnd.uniform(25, 60)),
                    0.95 * (1 - 0.35 * t), 0.13, 'lance', tilt=rnd.uniform(-60, 60), cup=0.3, droop=rnd.uniform(-10, 20))
    return P


def sprig_fern(rnd):
    """Leatherleaf: a triangular frond of lobed pinnae."""
    P = F.Parts()
    pts = stem_curve(rnd, bend=0.4)
    green = F.hsl(120, 40, 26)
    F.tube(P.k(green), pts, 0.03, 0.01, 6)
    for i in range(6, len(pts), 2):
        t = (i - 6) / (len(pts) - 7)
        for side in (-1, 1):
            leaf_at(P.k(green), rnd, pts[i], side, rad(55 + 20 * t), 1.25 * (1 - 0.85 * t) + 0.1, 0.13 * (1 - 0.6 * t) + 0.03,
                    'lance', tilt=rnd.uniform(-15, 15), cup=0.2, droop=15, teeth=True)
    return P


def sprig_breath(rnd):
    """Baby's breath: wiry branching stems ending in clouds of tiny white florets."""
    P = F.Parts()
    stem = F.hsl(100, 25, 45)
    white = F.hsl(50, 25, 97)

    def branch(p, d, L, depth):
        pts = F.curve(p, d, L, 0.05, 5)
        F.tube(P.k(stem), pts, 0.012 + 0.008 * depth, 0.01, 4)
        if depth == 0:
            for _ in range(rnd.randint(12, 18)):
                c = pts[-1] + Vector((rnd.uniform(-0.2, 0.2), rnd.uniform(-0.2, 0.05), rnd.uniform(-0.1, 0.16)))
                vs = F.sphere(P.k(white), c, rnd.uniform(0.05, 0.07), (1, 1, 0.8), 8, 5)
                F.paint(P.k(white), {f for v in vs for f in v.link_faces}, 1.0)
            return
        for _ in range(rnd.randint(2, 3)):
            nd = (d + Vector((rnd.uniform(-0.8, 0.8), rnd.uniform(-0.3, 0.3), 0.6))).normalized()
            branch(pts[-1], nd, L * rnd.uniform(0.55, 0.75), depth - 1)
    branch(Vector((0, 0, 0)), Vector((0, 0, 1)), 1.9, 4)
    return P


def sprig_berries(rnd):
    """Hypericum: paired leaves and clusters of glossy berries (tinted)."""
    P = F.Parts()
    pts = stem_curve(rnd, L=4.4)
    green = F.hsl(110, 30, 32)
    F.tube(P.k(green), pts, 0.03, 0.02, 6)
    for i in range(4, len(pts) - 6, 3):
        for side in (-1, 1):
            leaf_at(P.k(green), rnd, pts[i], side, rad(45), 0.9, 0.3, 'lance', tilt=rnd.uniform(-30, 30), cup=0.4)

    def cluster(c, n):
        for _ in range(n):
            d = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(0.3, 1))).normalized()
            p = c + d * rnd.uniform(0.12, 0.3)
            F.tube(P.k(green), [c, p], 0.01, 0.008, 4)
            vs = F.sphere(P.tint, p + d * 0.08, 0.1, (0.85, 0.85, 1.15), 12, 8)
            F.paint(P.tint, {f for v in vs for f in v.link_faces}, 0.85)
    cluster(pts[-1], 9)
    for i in (len(pts) - 8, len(pts) - 14):
        side = rnd.choice((-1, 1))
        c = pts[i] + Vector((side * 0.6, 0, 0.5))
        F.tube(P.k(green), [pts[i], c], 0.02, 0.015, 5)
        cluster(c, 6)
    return P


SPRIGS = {
    'eucalyptus': sprig_eucalyptus, 'ruscus': sprig_ruscus, 'olive': sprig_olive,
    'fern': sprig_fern, 'breath': sprig_breath, 'berries': sprig_berries,
}


def render_sprig(kind, n, P):
    res = (150, 270) if PREVIEW else (300, 540)
    samples = int(os.environ.get('SAMPLES', 16 if PREVIEW else 48))
    F.setup_scene(*res, samples)
    sc = bpy.context.scene
    vs = [v for bm in [P.tint] + list(P.keep.values()) for v in bm.verts]
    if vs:
        k = min(1.0, 1.4 / max(abs(v.co.x) for v in vs), 5.15 / max(v.co.z for v in vs))
        for v in vs:
            v.co *= k
    obs = F.to_objects(P)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = 5.4
    cam.location = (0, -20, 2.6)
    cam.rotation_euler = (rad(90), 0, 0)
    sc.collection.objects.link(cam)
    sc.camera = cam
    bpy.data.objects['key'].rotation_euler = (rad(60), rad(-35), rad(-20))
    # reuse the flower renderer's two-layer split (tinted / own colour)
    path = os.path.join(OUT, f'.sprig-{kind}-{n}.png')
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    has_tint = any(t for _, t in obs)
    from PIL import Image, ImageChops
    im = Image.open(path).convert('RGBA')
    if has_tint:
        white, black = F.mat_flat(1.0), F.mat_flat(0.0)
        for ob, t in obs:
            ob.data.materials[0] = white if t else black
        sc.cycles.samples, sc.cycles.use_denoising = 16, False
        sc.world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0
        mpath = path.replace('.png', '-m.png')
        sc.render.filepath = mpath
        bpy.ops.render.render(write_still=True)
        m = Image.open(mpath).convert('RGBA').getchannel('R')
        a = im.getchannel('A')
        t_im, k_im = im.copy(), im.copy()
        t_im.putalpha(ImageChops.multiply(a, m))
        k_im.putalpha(ImageChops.multiply(a, ImageChops.invert(m)))
        t_im.save(os.path.join(OUT, f'sprig-{kind}-{n}.webp'), quality=86, method=6)
        k_im.save(os.path.join(OUT, f'sprig-{kind}-{n}-k.webp'), quality=86, method=6)
        os.remove(mpath)
    else:
        im.save(os.path.join(OUT, f'sprig-{kind}-{n}-k.webp'), quality=86, method=6)
    os.remove(path)
    print(f'wrote sprig-{kind}-{n}', flush=True)


def main(names):
    names = names or ['wrap'] + list(SPRIGS)
    os.makedirs(OUT, exist_ok=True)
    count = 1 if PREVIEW else 3
    for name in names:
        for n in range(count):
            rnd = random.Random(f'{name}:{n}')
            if name == 'wrap':
                wrap_variant(rnd, n)
            else:
                render_sprig(name, n, SPRIGS[name](rnd))


if __name__ == '__main__':
    main(sys.argv[1:])
