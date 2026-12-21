"""Run from repo root with blender -b -t 1 -P docs/art-style/town/source/pick/build.py.

The .blend scenes show each module in assembly order. Every exported GLB is
socket-local in metres. Pure white vertex paint is reserved for dynamic enamel.
"""
import json
from math import cos, sin, tau
from pathlib import Path
import subprocess

import bpy

here = Path(__file__).resolve().parent
out = here.parents[4] / "web/assets/town/pick"
out.mkdir(parents=True, exist_ok=True)
source = json.loads(subprocess.check_output(["node", str(here / "measure.mjs")]))


def xyz(x, y, z):
    # Y-up game coordinates -> Z-up Blender
    return x, -z, y


def triples(values):
    it = iter(values)
    return zip(it, it, it)


def decorate(name, base):
    vertices = [xyz(*p) for p in triples(base["xyz"])]
    colors = [(*rgb, 1) for rgb in triples(base["rgb"])]
    bright, honey, shadow = 0xF8D188, 0xC6884B, 0x723F30

    def tri(a, b, c, col):
        vertices.extend(xyz(*p) for p in (a, b, c))
        colors.extend([tuple(((col >> k) & 255) / 255 for k in (16, 8, 0)) + (1,)] * 3)

    def boss(x, y, z, w, h, d, tint):
        # Asymmetrically cut raised kite, facing the wielder.
        points = [(x, y + h, z), (x - w, y, z), (x, y - h, z), (x + w, y, z)]
        for i, col in enumerate(tint):
            tri(points[i], points[(i + 1) % 4], (x, y + h * 0.21, z + d), col)

    brass = [bright, honey, shadow, 0xEAAC69]
    if name == "ash":
        # Inlaid lozenges on ash, flattened waxed-cord ridges under the hand.
        for j in range(4):
            boss(0, 0.104 + j * 0.019, 0.0207, 0.0056, 0.009, 0.001, brass)
        for level in (-0.151, -0.11, -0.069):
            for i in range(10):
                a, b = i * tau / 10, (i + 1) * tau / 10
                x, z = 0.024 * cos(a), 0.024 * sin(a)
                u, v = 0.024 * cos(b), 0.024 * sin(b)
                y, t = level + 0.009 * sin(a), level + 0.009 * sin(b)
                tri((x, y, z), (u, t, v), (x, y - 0.02, z), shadow)
                tri((x, y - 0.02, z), (u, t, v), (u, t - 0.02, v), 0x673728)
    elif name == "binding":
        for s in (-1, 1):
            for i in range(3):
                boss(s * (0.062 + 0.006 * i), -0.007, 0.0245, 0.0024, 0.002, 0.001, brass)
        boss(0, -0.046, 0.032, 0.014, 0.010, 0.004, brass)
        boss(0, -0.046, 0.036, 0.004, 0.003, 0.001, [0xFFFFFF] * 4)
    elif name == "bezel":
        for i in range(4):
            a = tau * i / 4
            boss(0.031 * cos(a), 0.031 * sin(a), 0.011, 0.004, 0.005, 0.003, brass)
    elif name == "tier2":
        for s in (-1, 1):
            for i in range(3):
                boss(s * (0.043 + i * 0.012), 0.013, 0.027, 0.006, 0.008, 0.002, brass)
    elif name == "tier3":
        for s in (-1, 1):
            boss(s * 0.046, 0.002, 0.028, 0.005, 0.008, 0.002, [0xFFFFFF] * 4)
    elif name == "tier4":
        for i in range(4):
            a = tau * i / 4
            boss(0.018 * cos(a), 0.018 * sin(a), 0.021, 0.004, 0.005, 0.003, brass)
    elif name == "tier5":
        for s in (-1, 1):
            for i in range(2):
                boss(s * (0.051 + i * 0.004), -0.079 - i * 0.009, 0.038, 0.003, 0.004, 0.001, brass)

    mesh = bpy.data.meshes.new(name)
    # Weld coincident corners with matching paint before export. Preserve
    # separate normals on hard-edged facets when reloaded.
    weld = {}
    indices = [weld.setdefault(pair, len(weld)) for pair in zip(vertices, colors)]
    vertices, colors = zip(*weld)
    mesh.from_pydata(vertices, [], list(triples(indices)))
    mesh.update()
    attr = mesh.color_attributes.new(name="Color", type="FLOAT_COLOR", domain="POINT")
    attr.data.foreach_set("color", [v for row in colors for v in row])
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    for socket, loc in base["sockets"].items():
        e = bpy.data.objects.new(socket, None)
        bpy.context.collection.objects.link(e)
        e.parent = obj
        e.location = xyz(*loc)
        e.empty_display_size = 0.012
        e.select_set(True)
    return obj


for art, parts in source.items():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    modules = {}
    for kind, names in {
        "ash": ["ash"], "binding": ["binding"], "bezel": ["bezel"],
        "ornaments": ["tier2", "tier3", "tier4", "tier5"],
    }.items():
        bpy.ops.object.select_all(action="DESELECT")
        for name in names:
            modules[name] = decorate(name, parts[name])
        bpy.ops.export_scene.gltf(
            filepath=str(out / f"{kind}-{art}.glb"),
            use_selection=True,
            export_vertex_color="ACTIVE",
            export_normals=False,
            export_active_vertex_color_when_no_material=True,
        )
    for name, socket in {
        "binding": "head", "bezel": "gem",
        **{"tier" + str(n): "ornament_" + str(n) for n in range(2, 6)},
    }.items():
        modules[name].parent = bpy.data.objects["socket_" + socket]
    bpy.ops.object.select_all(action="DESELECT")
    bpy.ops.wm.save_as_mainfile(filepath=str(here / f"{art}.blend"), compress=True)
