"""Procedural garden rose for Flowershop.

Renders neutral (near-white) rose heads on a transparent background; the site
tints them to the palette colour at runtime, so one render serves every colour.

    python blender/rose.py            # needs `pip install bpy` (Blender as a module)

Writes assets/rose-<n>.webp (or .png if Pillow is missing).
"""
import math
import os
import random

import bpy  # noqa: E402  (must come before bmesh)
import bmesh
from mathutils import Vector

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets')
SIZE = int(os.environ.get('ROSE_SIZE', 512))
SAMPLES = int(os.environ.get('ROSE_SAMPLES', 96))
VARIANTS = int(os.environ.get('ROSE_VARIANTS', 4))


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


# ---------------------------------------------------------------- petal mesh
def petal_mesh(bm, rnd, L, W, tilt, bend, cup, reflex, phi, r0, lift, nu=14, nv=18):
    """One petal as a grid in bm.

    Built in a local frame where the flower's centre lies toward +Y: the petal
    grows up (+Z) from (0, -r0), tilts outward by `tilt` (radians), bends
    further outward along its length by `bend`, cups its edges toward the
    centre by `cup`, and rolls its upper edges back by `reflex`.
    """
    # spine of the petal in the (y, z) plane
    spine, normals, ang = [], [], []
    p = Vector((0.0, -r0, lift))
    for j in range(nv + 1):
        v = j / nv
        a = tilt + bend * v * v
        spine.append(p.copy())
        normals.append(Vector((0.0, math.cos(a), math.sin(a))))  # points to centre
        ang.append(a)
        p += Vector((0.0, -math.sin(a), math.cos(a))) * (L / nv)

    wob = [rnd.uniform(-1, 1) for _ in range(4)]
    verts = []
    for j in range(nv + 1):
        v = j / nv
        # obovate outline: narrow claw, widest near 70%, rounded top
        hw = W * (0.22 + 0.78 * math.sin(math.pi * min(1.0, v * 0.72 + 0.06)) ** 0.8)
        hw *= 1 + 0.06 * wob[0] * math.sin(v * 7)
        cupv = cup * (0.35 + 0.65 * v)  # cup tightens toward the rim
        row = []
        for i in range(nu + 1):
            u = i / nu * 2 - 1
            s = u * hw
            # round the top edge, plus a little notch/irregularity
            top = (1 - 0.32 * (v ** 5) * u * u) + 0.03 * v ** 6 * math.sin(u * 5 + wob[1] * 3)
            # cross-section: arc of total angle 2*cupv
            if abs(cupv) > 1e-4:
                R = hw / cupv
                th = u * cupv
                x, d = R * math.sin(th), R * (1 - math.cos(th))
            else:
                x, d = s, 0.0
            # edges roll back (outward) near the top
            d -= reflex * (abs(u) ** 2.2) * (v ** 2.5) * hw
            # gentle ruffle
            d += 0.025 * W * math.sin(u * 6 + wob[2] * 4) * v ** 3
            # pull the rounded top down along the spine
            t = j * top
            j0 = int(t)
            j1 = min(nv, j0 + 1)
            sp = spine[j0].lerp(spine[j1], t - j0)
            nm = normals[j0].lerp(normals[j1], t - j0)
            pt = Vector((x, 0, 0)) + sp + nm * d
            row.append(pt)
        verts.append(row)

    cphi, sphi = math.cos(phi), math.sin(phi)
    bv = []
    for j, row in enumerate(verts):
        brow = []
        for pt in row:
            # rotate so the petal's "outward" (-Y) points along angle phi
            x, y, z = pt
            brow.append(bm.verts.new((x * cphi - y * sphi, x * sphi + y * cphi, z)))
        bv.append(brow)
    uvl = bm.loops.layers.uv.verify()
    col = bm.loops.layers.color.verify()
    for j in range(nv):
        for i in range(nu):
            f = bm.faces.new((bv[j][i], bv[j][i + 1], bv[j + 1][i + 1], bv[j + 1][i]))
            for loop, (ii, jj) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                loop[uvl].uv = (ii / nu, jj / nv)
                v = jj / nv
                # darker, warmer toward the claw; slightly lighter at the rim
                k = 0.4 + 0.6 * min(1.0, v * 1.5) ** 0.8
                loop[col] = (k, k, k, 1.0)


def build_rose(seed, openness):
    rnd = random.Random(seed)
    bm = bmesh.new()
    golden = math.radians(137.508)
    N = int(38 + 8 * openness)
    phi0 = rnd.uniform(0, math.tau)
    for i in range(N):
        t = i / (N - 1)  # 0 = heart, 1 = outermost
        e = t ** 1.15
        L = 0.42 + 0.75 * e + rnd.uniform(-0.04, 0.04)
        W = L * (0.48 + 0.18 * e)
        # the heart stays furled; outer petals open according to `openness`
        tilt = math.radians(-6 + (14 + 62 * openness) * t ** 1.8 + rnd.uniform(-4, 4))
        bend = math.radians(8 + (30 + 25 * openness) * t ** 1.4 + rnd.uniform(-5, 5))
        cup = 1.45 - 0.9 * e + rnd.uniform(-0.08, 0.08)
        reflex = max(0.0, (t - 0.45) * 1.6) * (0.6 + 0.5 * openness)
        r0 = 0.02 + 0.2 * e
        lift = -0.25 * e
        phi = phi0 + i * golden + rnd.uniform(-0.12, 0.12)
        petal_mesh(bm, rnd, L, W, tilt, bend, cup, reflex, phi, r0, lift)

    me = bpy.data.meshes.new('rose')
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new('rose', me)
    bpy.context.collection.objects.link(ob)
    for p in me.polygons:
        p.use_smooth = True
    sol = ob.modifiers.new('thick', 'SOLIDIFY')
    sol.thickness = 0.012
    sol.offset = 0
    sub = ob.modifiers.new('smooth', 'SUBSURF')
    sub.levels = sub.render_levels = 2
    return ob


# ---------------------------------------------------------------- shading
def petal_material():
    m = bpy.data.materials.new('petal')
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    attr = nt.nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Col'  # bmesh's default colour layer
    # neutral base: the page multiplies this by the palette colour
    ramp = nt.nodes.new('ShaderNodeMath')
    ramp.operation = 'MULTIPLY'
    ramp.inputs[1].default_value = 0.92
    nt.links.new(attr.outputs['Color'], ramp.inputs[0])
    comb = nt.nodes.new('ShaderNodeCombineColor')
    for k in range(3):
        nt.links.new(ramp.outputs[0], comb.inputs[k])
    nt.links.new(comb.outputs[0], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.55
    bsdf.inputs['Subsurface Weight'].default_value = 0.35
    bsdf.inputs['Subsurface Radius'].default_value = (0.2, 0.2, 0.2)
    bsdf.inputs['Subsurface Scale'].default_value = 0.03
    bsdf.inputs['Sheen Weight'].default_value = 0.35
    bsdf.inputs['Sheen Roughness'].default_value = 0.4
    # faint velvety noise so petals aren't plastic
    noise = nt.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 60
    bump = nt.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.04
    nt.links.new(noise.outputs['Fac'], bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    return m


def scene_setup(tilt_deg):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = SAMPLES
    sc.cycles.use_denoising = True
    sc.render.film_transparent = True
    sc.render.resolution_x = sc.render.resolution_y = SIZE
    sc.view_settings.view_transform = 'Standard'
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'

    world = bpy.data.worlds.new('w')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.28
    sc.world = world

    # key light from upper left (matches the SVG drop shadows: down-right)
    sun = bpy.data.objects.new('key', bpy.data.lights.new('key', 'SUN'))
    sun.data.energy = 3.2
    sun.data.angle = math.radians(12)
    sun.rotation_euler = (math.radians(38), math.radians(-22), math.radians(-30))
    sc.collection.objects.link(sun)
    fill = bpy.data.objects.new('fill', bpy.data.lights.new('fill', 'AREA'))
    fill.data.energy = 50
    fill.data.size = 4
    fill.location = (3, -2, 3)
    fill.rotation_euler = (math.radians(45), 0, math.radians(55))
    sc.collection.objects.link(fill)

    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = 2.55
    t = math.radians(tilt_deg)
    cam.location = (0, -6 * math.sin(t), 6 * math.cos(t) + 0.15)
    cam.rotation_euler = (t, 0, 0)
    sc.collection.objects.link(cam)
    sc.camera = cam


def main():
    os.makedirs(OUT, exist_ok=True)
    variants = [  # (seed, openness, camera tilt)
        (11, 0.55, 12), (23, 0.8, 20), (37, 0.35, 8), (51, 1.0, 16),
        (67, 0.65, 24), (79, 0.9, 10),
    ][:VARIANTS]
    for n, (seed, openness, tilt) in enumerate(variants):
        reset()
        ob = build_rose(seed, openness)
        ob.data.materials.append(petal_material())
        scene_setup(tilt)
        png = os.path.join(OUT, f'rose-{n}.png')
        bpy.context.scene.render.filepath = png
        bpy.ops.render.render(write_still=True)
        try:
            from PIL import Image
            Image.open(png).save(png[:-4] + '.webp', quality=88, method=6)
            os.remove(png)
            print('wrote', png[:-4] + '.webp')
        except ImportError:
            print('wrote', png)


if __name__ == '__main__':
    main()
