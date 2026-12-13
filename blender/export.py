"""Export the flowers, wrap and greenery as glTF models, for the real-time
(three.js) bouquet in 3d.html. The same builders as the renders, without the
thickness and smoothing modifiers, with coarser petals (RES), and thinned
only if still over a triangle budget.

    blender -b --python blender/export.py -- [rose daisy wrap fern ...]

Writes models/<name>.glb (OUT_DIR overrides the folder). Each object is named
for how the page should colour it:
  tint            petals: the bouquet's colour, shaded by the vertex colours
  keep_RRGGBB     a part with its own colour
  leaf_RRGGBB     the same, with shading in the vertex colours (leaves, bracts)
  back, inner, front, ribbon   the wrap's layers (wrap.glb)
Flowers stand on the origin with their axis up; a sprig's stem starts there.
"""
import os
import random
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
os.environ.setdefault('RES', '0.5')  # coarser petals, built clean, instead of thinning dense ones afterwards
sys.path.insert(0, HERE)
import flowers as F  # noqa: E402
import wrap as W  # noqa: E402

import bpy  # noqa: E402

OUT = os.environ.get('OUT_DIR') or os.path.join(HERE, '..', 'models')
BUDGET = {'flower': 22000, 'sprig': 5000, 'wrap': 7000}  # triangles per object


def hexname(rgb):
    srgb = [c * 12.92 if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055 for c in rgb]
    return '%02x%02x%02x' % tuple(max(0, min(255, round(c * 255))) for c in srgb)


def add(P, budget, tint_name='tint', petals_keep=None):
    """Parts -> objects in the scene, named for the page, thinned to the budget."""
    todo = [(P.tint, 'leaf_' + hexname(petals_keep) if petals_keep else tint_name)]
    for rgb, bm in P.keep.items():
        leafy = bool(bm.loops.layers.uv) and bool(bm.loops.layers.color)
        if leafy:
            col = bm.loops.layers.color.active
            for f in bm.faces:
                for loop in f.loops:
                    if loop[col][3] == 0:
                        loop[col] = (1, 1, 1, 1)
        todo.append((bm, ('leaf_' if leafy else 'keep_') + hexname(rgb)))
    for bm, name in todo:
        if not bm.verts:
            bm.free()
            continue
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        for p in me.polygons:
            p.use_smooth = True
        ob = bpy.data.objects.new(name, me)
        bpy.context.collection.objects.link(ob)
        tris = sum(len(p.vertices) - 2 for p in me.polygons)
        if tris > budget:
            dec = ob.modifiers.new('thin', 'DECIMATE')
            dec.ratio = budget / tris


def save(name):
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_apply=True, export_yup=True,
                              export_vertex_color='ACTIVE', export_active_vertex_color_when_no_material=True,
                              export_materials='NONE', export_cameras=False, export_lights=False)
    print('wrote', name, os.path.getsize(path) // 1024, 'KB', flush=True)


def main(names):
    names = names or list(F.FLOWERS) + ['wrap'] + list(W.SPRIGS)
    for name in names:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        if name in F.FLOWERS:
            fn, variants, _ = F.FLOWERS[name]
            seed, openness, _ = variants[0]
            parts, opts = fn(random.Random(f'{name}:{seed}'), openness)
            add(parts, BUDGET['flower'], petals_keep=opts.get('petals_keep'))
        elif name == 'wrap':
            for layer, parts in W.wrap_parts(random.Random('wrap:0')).items():
                add(parts, BUDGET['wrap'], tint_name=layer)
        else:
            parts = W.SPRIGS[name](random.Random(f'{name}:0'))
            W.fit_sprig(parts)
            add(parts, BUDGET['sprig'])
        save(name if name in F.FLOWERS or name == 'wrap' else 'sprig-' + name)


if __name__ == '__main__':
    main(F.argv())
