"""Shared studio for the three stills. Blender coordinates, metres, +Y into frame."""

import bpy as b
from math import sin, cos, tau
from mathutils import Vector as V, Matrix, noise as terrain
from pathlib import Path
from random import uniform as u, seed, choice
import os

b.ops.wm.read_factory_settings(use_empty=True)
s = b.context.scene
s.render.engine = "CYCLES"
s.cycles.samples = 12
s.cycles.max_bounces = 2
s.cycles.use_denoising = True
s.render.resolution_x = 1600
s.render.resolution_y = 900
s.render.resolution_percentage = int(os.getenv("PROOF", "100"))
if s.render.resolution_percentage < 100:
    s.cycles.samples = 2
s.view_settings.look = "AgX - Medium High Contrast"
b.ops.object.camera_add(location=(0, 0, 1.65), rotation=(tau / 4, 0, 0))
cam = s.camera = b.context.object
cam.data.lens = 23
cam.data.clip_end = 400
s.world = b.data.worlds.new("Horizon")
s.use_nodes = True
tree = s.node_tree
tree.nodes.clear()


def node(kind, x, y):
    n = tree.nodes.new("CompositorNode" + kind)
    n.location = x, y
    return n


link = tree.links.new
s.view_layers[0].use_pass_z = True
src = node("RLayers", 0, 0)
depth = node("MapRange", 260, -250)
depth.inputs[1].default_value = 1.5
depth.inputs[2].default_value = 55
depth.use_clamp = True
link(src.outputs["Depth"], depth.inputs[0])
mix = node("MixRGB", 490, 0)
link(depth.outputs[0], mix.inputs[0])
link(src.outputs[0], mix.inputs[1])
glow = node("Glare", 720, 0)
glow.glare_type = "FOG_GLOW"
glow.quality = "HIGH"
glow.threshold = 1.25
glow.size = 8
link(mix.outputs[0], glow.inputs[0])
link(glow.outputs[0], node("Composite", 960, 0).inputs[0])


def atmosphere(sky, fog, reach):
    s.world.color = sky
    mix.inputs[2].default_value = (*fog, 1)
    depth.inputs[2].default_value = reach


def mat(name, c, metal=0, rough=0.45, grain=0, power=0):
    m = b.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    p = t.nodes.get("Principled BSDF").inputs
    p["Base Color"].default_value = (*c, 1)
    p["Metallic"].default_value = metal
    p["Roughness"].default_value = rough
    if power:
        p["Emission Color"].default_value = (*c, 1)
        p["Emission Strength"].default_value = power
    if grain:

        def shader(kind, x, y):
            n = t.nodes.new("ShaderNode" + kind)
            n.location = x, y
            return n

        coord = shader("NewGeometry", -1150, 200)
        noise = shader("TexNoise", -925, 200)
        noise.inputs["Scale"].default_value = abs(grain)
        noise.inputs["Detail"].default_value = 7
        noise.inputs["Roughness"].default_value = 0.66
        t.links.new(coord.outputs["Position"], noise.inputs[0])
        ramp = shader("ValToRGB", -670, 300)
        for e, f, pos in zip(
            ramp.color_ramp.elements,
            [0.08 if grain > 0 else 0.48, 1.85 if grain > 0 else 1.32],
            [0.34, 0.68],
        ):
            e.color = (*(v * f for v in c), 1)
            e.position = pos
        t.links.new(noise.outputs[0], ramp.inputs[0])
        t.links.new(ramp.outputs[0], p["Base Color"])
        bump = shader("Bump", -405, -100)
        bump.inputs["Strength"].default_value = 0.87 if grain > 0 else 0.115
        bump.inputs["Distance"].default_value = 0.39 / abs(grain)
        t.links.new(noise.outputs[0], bump.inputs["Height"])
        t.links.new(bump.outputs[0], p["Normal"])
        if name in {
            "Slate",
            "Serpentinite",
            "Char",
            "Scoria",
            "Copper mica",
            "Ground edge",
            "Blued titanium",
            "Bronze",
            "Porcelain",
            "Oxide enamel",
        }:
            # Cross-scale relief. Fold the bedding through geological noise;
            # on tools, stretch it into directional grinding marks instead.
            rock = name in {"Slate", "Serpentinite", "Char", "Scoria", "Copper mica"}
            vector = shader("VectorMath", -930, -440)
            vector.operation = "MULTIPLY"
            vector.inputs[1].default_value = (
                (0.74, 0.92, 4.8) if rock else (0.09, 0.8, 1)
            )
            t.links.new(coord.outputs["Position"], vector.inputs[0])
            micro = shader("TexNoise", -680, -465)
            micro.inputs["Scale"].default_value = 12 if rock else 660
            micro.inputs["Detail"].default_value = 4
            micro.inputs["Distortion"].default_value = 0.55 if rock else 0.04
            t.links.new(vector.outputs[0], micro.inputs[0])
            fine = shader("Bump", -390, -490)
            fine.inputs["Strength"].default_value = 0.72 if rock else 0.29
            fine.inputs["Distance"].default_value = 0.016 if rock else 0.00032
            t.links.new(micro.outputs[0], fine.inputs["Height"])
            t.links.new(fine.outputs[0], bump.inputs["Normal"])
            wear = shader("MapRange", -151, -520)
            wear.inputs[1].default_value = 0.33
            wear.inputs[2].default_value = 0.67
            wear.inputs[3].default_value = rough * 0.48
            wear.inputs[4].default_value = rough * 1.5
            t.links.new(micro.outputs[0], wear.inputs[0])
            t.links.new(wear.outputs[0], p["Roughness"])
        # Warped fracture faces emit independently of the host mineral.
        if name in {"Copper mica", "Chrome spinel", "Sun salt"}:
            vein = shader("TexVoronoi", -680, -900)
            vein.feature = "DISTANCE_TO_EDGE"
            vein.inputs["Scale"].default_value = 6.5
            warp = shader("VectorMath", -900, -880)
            warp.operation = "SCALE"
            warp.inputs["Scale"].default_value = 0.058
            t.links.new(noise.outputs["Color"], warp.inputs[0])
            add = shader("VectorMath", -900, -1100)
            add.operation = "ADD"
            t.links.new(warp.outputs[0], add.inputs[0])
            t.links.new(coord.outputs["Position"], add.inputs[1])
            t.links.new(add.outputs[0], vein.inputs[0])
            veins = shader("ValToRGB", -415, -960)
            for el, pos, val in zip(
                veins.color_ramp.elements, [0.009, 0.052], [1, 0.028]
            ):
                el.position = pos
                el.color = (val, val, val, 1)
            veins.color_ramp.interpolation = "EASE"
            t.links.new(vein.outputs["Distance"], veins.inputs[0])
            tint = shader("MixRGB", -104, -870)
            tint.blend_type = "MULTIPLY"
            tint.inputs[0].default_value = 1
            tint.inputs[2].default_value = {
                "Copper mica": (1, 0.175, 0.012, 1),
                "Chrome spinel": (0.016, 1, 0.52, 1),
                "Sun salt": (1, 0.36, 0.043, 1),
            }[name]
            t.links.new(veins.outputs[0], tint.inputs[1])
            t.links.new(tint.outputs[0], p["Emission Color"])
            p["Emission Strength"].default_value = 12 if name == "Copper mica" else 5
    return m


def light(pos, color, watts, size):
    d = b.data.lights.new("Pool", "POINT")
    d.energy = watts
    d.color = color
    d.shadow_soft_size = size
    o = b.data.objects.new("Pool", d)
    o.location = pos
    s.collection.objects.link(o)


# Batch by surface and assembly so thousands of individual stones need no operators.
parts = {}
group = "Gallery"


def loft(rows, m, smooth=False, bevel=0):
    vs, fs = parts.setdefault((group, m, smooth, bevel), ([], []))
    n = len(rows[0])
    for i, row in enumerate(rows):
        a = len(vs)
        vs.extend(row)
        if not i:
            fs.append(tuple(reversed(range(a, a + n))))
        else:
            for j in range(n):
                q = a + (j + 1) % n
                fs.append((a + j - n, q - n, q, a + j))
    fs.append(tuple(range(a, a + n)))


def rod(a, z, r, m, end=None, n=10, smooth=True):
    a, z = V(a), V(z)
    rot = (z - a).to_track_quat("Z", "Y")
    axes = [rot @ V((cos(t * tau / n), sin(t * tau / n), 0)) for t in range(n)]
    loft(
        [
            [p + d * k for d in axes]
            for p, k in [(a, r), (z, r if end is None else end)]
        ],
        m,
        smooth,
    )


def oval(p, d, m, n=10, rot=Matrix.Identity(3)):
    loft(
        [
            [
                V(p)
                + rot
                @ V(
                    (
                        d[0] * cos(i * tau / n) * cos(k),
                        d[1] * sin(i * tau / n) * cos(k),
                        d[2] * sin(k),
                    )
                )
                for i in range(n)
            ]
            for k in [-1.54, -1.05, -0.55, 0, 0.55, 1.05, 1.54]
        ],
        m,
        True,
    )


def crag(x, y, z, w, d, h, m, n=9):
    angles = [i * tau / n + u(-0.19, 0.19) for i in range(n)]
    edges = [u(0.7, 1.23) for i in angles]
    tilt = u(-0.33, 0.33)
    rows = []
    for a, r in [(-1, 0.77), (-0.3, 1), (0.53, 0.94), (0.91, 0.68)]:
        row = []
        for t, e in zip(angles, edges):
            k = r * e * u(0.82, 1.15)
            row.append(
                (
                    x + w * (k * cos(t) + tilt * a),
                    y + d * k * sin(t),
                    z + h * (a + u(-0.16, 0.16) + 0.23 * cos(t)),
                )
            )
        rows.append(row)
    # Subdivide the larger blocks, breaking the planes along bedding.
    steps = 6 if w > 0.9 and y < 19 else 3 if w > 0.31 and y < 22 else 1
    if steps == 1:
        loft(rows, m)
        return
    rings = []
    for j in range(3 * steps + 1):
        a = min(j // steps, 2)
        row = [V(p).lerp(V(q), j / steps - a) for p, q in zip(rows[a], rows[a + 1])]
        ring = []
        for i, p in enumerate(row):
            for k in range(steps):
                v = p.lerp(row[(i + 1) % n], k / steps)
                t = V((v.x, v.y, v.z * 2.9))
                f = terrain.fractal(t * 1.6, 0.85, 2, 4)
                ring.append(v + (v - V((x, y, z))) * (0.19 * f))
        rings.append(ring)
    loft(rings, m, True)


def shore(m, water, curve):
    crag(0, 1, -1.72, 7, 6, 1.8, m, 24)
    loft(
        [
            [(-90, -20, z), (90, -20, z), (90, 130, z), (-90, 130, z)]
            for z in [-2, -0.36]
        ],
        water,
    )
    for i in range(2100):
        y = u(1.5, 23)
        x = curve(y) + u(-1, 1) * (1.7 + 0.09 * y)
        w = 0.018 + u(0, 1) ** 5 * 0.53
        crag(x, y, -0.19 - 0.023 * y, w, w * u(0.6, 1.7), w * 0.56, m, 6)
    for side in [-1, 1]:
        for i in range(125):
            y = u(1.8, 14)
            x = side * (1.15 + 0.27 * y + u(-0.3, 2.8))
            w = u(0.08, 1.33)
            crag(x, y, -0.22, w, w, w * u(0.45, 1.3), m)


def bridge(a, z, led):
    a, z = V(a), V(z)
    for h in [0, 1.05]:
        v = V((0, 0, h))
        rod(a + v, z + v, 0.17 if not h else 0.035, iron)
    for i in range(41):
        p = a.lerp(z, i / 40)
        rod(p, p + V((0, 0, 1.05)), 0.032, iron)
        if i % 4 == 0:
            oval(p + V((0, 0, 1.1)), (0.09, 0.09, 0.09), led, 6)
            rod(p, p + V((0, 0, 26)), 0.028, iron)


iron = mat("Blued titanium", (0.09, 0.13, 0.17), 0.78, 0.29, -95)
steel = mat("Ground edge", (0.53, 0.6, 0.64), 0.84, 0.24, -180)
rubber = mat("Grip", (0.017, 0.022, 0.029), 0.12, 0.57, 290)
cloth = mat("Glove", (0.058, 0.065, 0.08), 0, 0.52, 380)


def pick(style, paint, led):
    global group
    group = "Grip"
    # Local origin is the palm. A small roll presents the cheek of the head.
    rot = (
        Matrix.Rotation(-0.25, 3, "Y")
        @ Matrix.Rotation(-0.43, 3, "X")
        @ Matrix.Rotation(-0.19, 3, "Z")
    )
    pivot = V((0.323, 0.619, 1.485 + cam.rotation_euler.x - tau / 4))

    def pt(x, y, z):
        return pivot + rot @ V((x, y, z))

    def bar(a, z, r, m, end=None, n=12):
        rod(pt(*a), pt(*z), r, m, end, n, False)

    def panel(poly, y, d, m, bv=0.001):
        loft([[pt(x, t, z) for x, z in poly] for t in [y + d, y - d]], m, False, bv)

    def slab(x, y, z, w, d, h, m, bv=0.001):
        panel(
            [(x - w, z - h), (x + w, z - h), (x + w, z + h), (x - w, z + h)],
            y,
            d,
            m,
            bv,
        )

    def pad(x, y, z, w, d, h, m, angle=0):
        oval(pt(x, y, z), (w, d, h), m, 14, rot @ Matrix.Rotation(angle, 3, "Y"))

    bar((0, 0, -0.28), (0, 0, 0.32), 0.017, iron)
    for i in range(26):
        h = -0.15 + i * 0.009
        bar((0, 0, h), (0, 0, h + 0.0085), 0.021, rubber, 0.022, 20)
    for h, r, l, m in [
        (0.083, 0.026, 0.014, paint),
        (0.1, 0.023, 0.007, led),
        (0.111, 0.022, 0.11, iron),
        (0.22, 0.024, 0.033, paint),
        (0.25, 0.03, 0.015, steel),
    ]:
        bar((0, 0, h), (0, 0, h + l), r, m)
    for i in range(6):
        slab(0, -0.022, 0.13 + i * 0.012, 0.005, 0.001, 0.003, led if i < 4 else rubber)
    for side in [-1, 1]:
        bar((side * 0.013, -0.017, 0.11), (side * 0.013, -0.017, 0.218), 0.0023, steel)
        for i in range(9):
            h = 0.113 + i * 0.012
            bar(
                (side * 0.009, -0.020, h),
                (side * 0.015, -0.017, h + 0.004),
                0.00068,
                steel,
            )
    # Spring boot, inspection window and hydraulic return line.
    slab(0, -0.021, 0.159, 0.009, 0.001, 0.041, rubber)
    for i in range(7):
        h = 0.223 + i * 0.004
        bar((0, 0, h), (0, 0, h + 0.0024), 0.0247, iron if i % 3 else steel)
    for sign in [-1, 1]:
        pts = [
            (0.017, 0.11),
            (0.028, 0.119),
            (0.029, 0.2),
            (0.037, 0.226),
            (0.037, 0.26),
            (0.03, 0.28),
        ]
        for (x, z), (X, Z) in zip(pts, pts[1:]):
            bar((sign * x, -0.009, z), (sign * X, -0.009, Z), 0.0037, rubber)
            bar((sign * x, -0.012, z), (sign * X, -0.012, Z), 0.0012, paint)
        for h in [0.121, 0.126, 0.185, 0.19, 0.195]:
            bar(
                (sign * 0.029, -0.009, h),
                (sign * 0.029, -0.009, h + 0.003),
                0.005,
                steel,
            )
    # Forged spine, replaceable cutting surfaces and recessed light channels
    profiles = [
        [
            (-0.267, 0.19),
            (-0.19, 0.266),
            (-0.095, 0.31),
            (0, 0.325),
            (0.084, 0.305),
            (0.172, 0.247),
        ],
        [
            (-0.26, 0.214),
            (-0.135, 0.313),
            (-0.065, 0.317),
            (0, 0.317),
            (0.117, 0.317),
            (0.149, 0.312),
        ],
        [
            (-0.263, 0.163),
            (-0.215, 0.259),
            (-0.13, 0.32),
            (0, 0.332),
            (0.12, 0.315),
            (0.205, 0.21),
        ],
    ]
    path = profiles[style]
    for i, ((x, z), (X, Z)) in enumerate(zip(path, path[1:])):
        h = [0.001, 0.016, 0.023, 0.029, 0.021, [0.003, 0.038, 0.001][style]]
        a, c = h[i], h[i + 1]
        panel(
            [(x, z - a), (X, Z - c), (X, Z + c), (x, z + a)],
            0,
            0.013 if i in [0, 4] else 0.019,
            steel if i in [0, 4] else iron,
        )
        if i in [0, 4]:
            # A raised bevel and dark spine leave a thin polished cutting edge.
            panel(
                [
                    (x, z - a * 0.84),
                    (X, Z - c * 0.84),
                    (X, Z + c * 0.3),
                    (x, z + a * 0.3),
                ],
                -0.013,
                0.0009,
                iron,
                0.0004,
            )
            bar((x, -0.014, z + a * 0.4), (X, -0.014, Z + c * 0.4), 0.001, steel)
            for j in range(12):
                t = (j + 0.5) / 14
                if i == 0:
                    t = 1 - t
                x1 = x + (X - x) * t
                z1 = z + (Z - z) * t
                height = (a + (c - a) * t) * 0.75
                bar(
                    (x1, -0.014, z1), (x1 - 0.003, -0.014, z1 - height), 0.00039, rubber
                )
        if i in [1, 2, 3]:
            for side in [-1, 1]:
                panel(
                    [
                        (x, z - a * 0.5),
                        (X, Z - c * 0.5),
                        (X, Z + c * 0.79),
                        (x, z + a * 0.79),
                    ],
                    0.02 * side,
                    0.003,
                    paint,
                )
                bar((x, 0.024 * side, z), (X, 0.024 * side, Z), 0.002, led)
            # Alternating bare-metal ribs and socket-head fasteners.
            for f in [0.12, 0.22, 0.65, 0.79, 0.9]:
                xx = x + (X - x) * f
                zz = z + (Z - z) * f
                hh = a + (c - a) * f
                bar(
                    (xx, -0.024, zz + hh * 0.8),
                    (xx - 0.004, -0.024, zz + hh * 0.21),
                    0.0018,
                    iron,
                )
                if f in [0.12, 0.79]:
                    bar(
                        (xx, -0.024, zz + hh * 0.51),
                        (xx, -0.027, zz + hh * 0.51),
                        0.0033,
                        steel,
                        n=6,
                    )
                    bar(
                        (xx, -0.027, zz + hh * 0.51),
                        (xx, -0.028, zz + hh * 0.51),
                        0.0019,
                        rubber,
                        n=6,
                    )
            bar((x, -0.022, z - a * 0.65), (X, -0.022, Z - c * 0.65), 0.0014, steel)
    if style == 1:
        for i in range(5):
            slab(0.075 + 0.009 * i, 0, 0.317, 0.002, 0.026, 0.031, iron)
        slab(0.15, 0, 0.312, 0.009, 0.034, 0.042, steel, 0.003)
    if style == 2:
        for sign in [-1, 1]:
            bar((0, 0, 0.247), (0.119 * sign, 0, 0.304), 0.008, paint)
            bar((0, -0.008, 0.247), (0.119 * sign, -0.008, 0.304), 0.002, led)
    slab(0, 0, 0.303, 0.041, 0.034, 0.048, paint, 0.007)
    slab(0, -0.035, 0.303, 0.034, 0.004, 0.038, iron, 0.004)
    for y, r, m in [
        (-0.039, 0.027, steel),
        (-0.043, 0.023, rubber),
        (-0.047, 0.019, led),
        (-0.05, 0.015, iron),
        (-0.053, 0.007, steel),
    ]:
        bar((0, y, 0.303), (0, y - 0.004, 0.303), r, m, n=24)
    for x in [-0.026, 0.026]:
        for h in [0.273, 0.333]:
            bar((x, -0.039, h), (x, -0.043, h), 0.004, steel, n=6)
    for i in range(24):
        a = i * tau / 24
        bar(
            (0.023 * cos(a), -0.044, 0.303 + 0.023 * sin(a)),
            (0.026 * cos(a), -0.044, 0.303 + 0.026 * sin(a)),
            0.0008,
            rubber,
        )
    # Central rotor and locking dogs.
    bar((0, -0.057, 0.303), (0, -0.058, 0.303), 0.005, rubber, n=6)
    for j in range(3):
        a = tau * j / 3
        bar(
            (0.01 * cos(a), -0.054, 0.303 + 0.01 * sin(a)),
            (0.02 * cos(a + 0.21), -0.054, 0.303 + 0.02 * sin(a + 0.21)),
            0.0021,
            paint,
        )
    for sign in [-1, 1]:
        slab(0.037 * sign, -0.035, 0.305, 0.004, 0.003, 0.022, steel)
        for j in range(7):
            slab(
                0.037 * sign,
                -0.038,
                0.289 + j * 0.005,
                0.003,
                0.001,
                0.0014,
                rubber,
                0.0003,
            )
    # Tapered blade sockets, retaining pins, abrasion and witness marks.
    seed(831)
    brass = mat("Fastener", (0.57, 0.287, 0.091), 0.81, 0.31, -86)
    scoring = mat("Exposed metal", (0.53, 0.52, 0.45), 0.58, 0.43, -180)
    for i in [0, 4]:
        x, z = path[i]
        X, Z = path[i + 1]
        for j in range(38):
            a = u(0.12, 0.94)
            k = u(-0.71, 0.23)
            h = (a if not i else 1 - a) * 0.015
            xx, zz = x + (X - x) * a, z + (Z - z) * a + h * k
            delta = u(0.012, 0.085)
            bar(
                (xx, -0.014, zz),
                (xx + (X - x) * delta, -0.014, zz + (Z - z) * delta + u(-0.002, 0.002)),
                u(0.00011, 0.00054),
                choice([scoring, rubber]),
                0.00006,
                n=4,
            )
        if i and style == 1:
            continue
        a = 0.13 if i else 0.87
        xx = x + (X - x) * a
        zz = z + (Z - z) * a
        panel(
            [
                (xx - 0.008, zz - 0.017),
                (xx + 0.008, zz - 0.015),
                (xx + 0.008, zz + 0.017),
                (xx - 0.008, zz + 0.015),
            ],
            0,
            0.02,
            iron,
            0.002,
        )
        for h in [-0.008, 0.008]:
            bar((xx, -0.02, zz + h), (xx, -0.024, zz + h), 0.005, steel, n=8)
            bar((xx, -0.024, zz + h), (xx, -0.025, zz + h), 0.0026, rubber, n=6)
    for i in range(1, 4):
        x, z = path[i]
        X, Z = path[i + 1]
        for j in range(36):
            a = u(0.015, 0.97)
            dx = u(0.001, 0.009)
            xx = x + (X - x) * a
            zz = z + (Z - z) * a + u(-0.007, 0.011)
            bar(
                (xx, -0.0231, zz),
                (xx + dx, -0.0231, zz + dx * (Z - z) / (X - x) + u(-0.002, 0.002)),
                u(0.00015, 0.00062),
                choice([scoring, iron]),
                0.000085,
                4,
            )
    for x in [-0.026, 0.026]:
        for z in [0.273, 0.333]:
            bar((x, -0.043, z), (x, -0.044, z), 0.0026, rubber, n=6)
            bar(
                (x - 0.003, -0.044, z - 0.002),
                (x + 0.002, -0.044, z + 0.001),
                0.00056,
                brass,
            )
    # Paired fork over the hub protects the rotor during a glancing blow.
    for sign in [-1, 1]:
        panel(
            [
                (sign * x, z)
                for x, z in [
                    (0.039, 0.266),
                    (0.056, 0.279),
                    (0.063, 0.316),
                    (0.045, 0.333),
                    (0.039, 0.326),
                ]
            ],
            0,
            0.028,
            iron,
            0.003,
        )
        for h in [0.288, 0.316]:
            bar(
                (sign * 0.049, -0.028, h), (sign * 0.049, -0.032, h), 0.0053, brass, n=8
            )
            bar(
                (sign * 0.049, -0.032, h),
                (sign * 0.049, -0.033, h),
                0.0031,
                rubber,
                n=6,
            )
        for j in range(3):
            h = 0.296 + j * 0.005
            bar(
                (sign * 0.043, -0.029, h),
                (sign * 0.057, -0.029, h + 0.003),
                0.001,
                steel,
            )
    # The four fingers curl behind the grip and return across the near face.
    pad(0.046, -0.002, -0.016, 0.051, 0.049, 0.075, cloth, -0.42)
    bar((0.055, 0, -0.043), (0.177, -0.066, -0.212), 0.058, cloth, 0.093)
    for i in range(4):
        z = 0.039 - i * 0.026
        pad(-0.021, 0.006, z, 0.021, 0.03, 0.0145, cloth)
        pad(-0.009, -0.024, z - 0.003, 0.033, 0.017, 0.014, rubber, 0.17)
        pad(-0.023, -0.032, z, 0.017, 0.009, 0.011, iron, 0.17)
    pad(0.033, -0.036, 0.01, 0.029, 0.023, 0.05, cloth, -0.62)
    pad(0.007, -0.046, 0.038, 0.035, 0.018, 0.018, cloth, 0.29)
    pad(0.009, -0.061, 0.039, 0.019, 0.004, 0.012, rubber, 0.29)
    for j in range(3):
        pad(
            0.036 + j * 0.009,
            -0.053,
            0.001 - j * 0.012,
            0.021,
            0.006,
            0.008,
            rubber,
            0.42,
        )
    for i in range(4):
        z = 0.039 - i * 0.026
        for j in range(5):
            pad(
                -0.026 + j * 0.005,
                -0.041,
                z - 0.001 * j,
                0.0015,
                0.001,
                0.006,
                cloth,
                0.21,
            )
    # Articulated overglove. Follow the hand plane for pads and top stitching.
    hide = mat("Waxed leather", (0.134, 0.067, 0.038), 0.08, 0.55, 165)
    thread = mat("Kevlar", (0.64, 0.37, 0.106), 0.05, 0.63, -175)
    pad(0.047, -0.046, -0.011, 0.031, 0.019, 0.057, hide, -0.67)
    for j in range(4):
        xx = 0.025 + j * 0.011
        zz = 0.011 - j * 0.013
        pad(xx, -0.063, zz, 0.021, 0.006, 0.0074, iron, 0.54)
        for k in range(5):
            bar(
                (xx - 0.009 + k * 0.004, -0.069, zz + 0.005 - k * 0.002),
                (xx - 0.007 + k * 0.004, -0.069, zz + 0.006 - k * 0.002),
                0.00074,
                rubber,
                n=5,
            )
    for i in range(18):
        x = 0.012 + i * 0.0036
        z = 0.019 - i * 0.0042
        bar((x, -0.063, z), (x + 0.0026, -0.063, z - 0.0026), 0.00063, thread, n=5)
    # Wrist seal, locking strap and metal buckle.
    for j, m in enumerate([rubber, hide, iron, hide, rubber]):
        x = 0.068 + j * 0.008
        z = -0.058 - j * 0.011
        bar(
            (x, -0.013, z),
            (x + 0.008, -0.013, z - 0.011),
            0.069 + 0.002 * (j % 2),
            m,
            n=32,
        )
    panel(
        [(0.046, -0.061), (0.067, -0.091), (0.116, -0.062), (0.094, -0.032)],
        -0.077,
        0.006,
        iron,
        0.003,
    )
    panel(
        [(0.054, -0.062), (0.069, -0.082), (0.108, -0.061), (0.092, -0.041)],
        -0.084,
        0.002,
        rubber,
        0.001,
    )
    for i in range(4):
        bar(
            (0.065 + i * 0.007, -0.087, -0.067 + i * 0.004),
            (0.072 + i * 0.007, -0.087, -0.057 + i * 0.004),
            0.0017,
            brass,
        )
    for j in range(5):
        pad(
            0.009 - j * 0.004,
            -0.064,
            0.042 + j * 0.001,
            0.0013,
            0.002,
            0.0075,
            cloth,
            0.23,
        )
    # Hand-sewn perimeter of the thumb patch.
    for j in range(22):
        t = tau * j / 22

        def seam(a):
            return (
                0.009 + 0.019 * cos(a),
                -0.062,
                0.039 + 0.011 * sin(a) - 0.006 * cos(a),
            )

        bar(seam(t), seam(t + 0.176), 0.00058, thread, n=5)
    for i in range(4):
        z = 0.039 - i * 0.026
        pad(-0.024, -0.037, z, 0.015, 0.006, 0.009, hide, 0.15)
        for j in range(3):
            pad(-0.029 + j * 0.005, -0.043, z, 0.0016, 0.0012, 0.006, rubber, 0.2)
    light((0.04, 0.18, 1.96), (0.77, 0.9, 1), 2, 0.22)
    light((0.61, 0.93, 1.96), (0.55, 0.8, 1), 5, 0.18)
    group = "Gallery"
    return pivot


def finish(file, pivot):
    folder = Path(file).resolve().parent
    for (g, m, smooth, bevel), (vs, fs) in parts.items():
        origin = pivot if g == "Grip" else V()
        mesh = b.data.meshes.new(m.name)
        mesh.from_pydata([V(v) - origin for v in vs], [], fs)
        mesh.materials.append(m)
        if smooth:
            mesh.polygons.foreach_set("use_smooth", [True] * len(fs))
        mesh.update()
        obj = b.data.objects.new(g + " / " + m.name, mesh)
        obj.location = origin
        s.collection.objects.link(obj)
        if bevel:
            mod = obj.modifiers.new("Chamfer", "BEVEL")
            mod.width = bevel
            mod.segments = 3
            mod.harden_normals = True
    for area in b.context.screen.areas:
        if area.type == "VIEW_3D":
            area.spaces.active.region_3d.view_perspective = "CAMERA"
    s.render.filepath = (
        "//../../../../docs/art-style/proposals/" + folder.name + "/view.png"
    )
    if s.render.resolution_percentage == 100:
        b.ops.wm.save_as_mainfile(filepath=str(folder / "scene.blend"), compress=True)
    else:
        s.render.filepath = str(folder / "proof.png")
    b.ops.render.render(write_still=True)
