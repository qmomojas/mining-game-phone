"""Blender 4.3. Build one primitive per interchangeable module. Design coordinates Y up, metres."""

import bpy as b
import numpy as np
from mathutils import Vector as V
from math import sin, cos, tau
from pathlib import Path
from random import Random

folder = Path(__file__).resolve().parent
out = folder.parents[2] / "web/assets/frost"
out.mkdir(exist_ok=True, parents=True)
b.ops.wm.read_factory_settings(use_empty=True)
b.context.preferences.filepaths.save_version = 0
rng = Random(42)
iron = "263143"
steel = "8394a4"
copper = "bf713f"
brass = "edb977"
grip = "19202a"
leather = "80563d"
cyan = "64edff"
ice = "dfe9f5"
verts = []
faces = []
colors = []
lights = []


def xyz(p):
    return (p[0], -p[2], p[1])


def loft(rings, col, light=0):
    n = len(rings[0])
    base = len(verts)
    rgb = [(int(col[i : i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4)]
    for ring in rings:
        for v in ring:
            verts.append(xyz(v))
            colors.append([x * rng.uniform(0.79, 1.12) for x in rgb] + [1])
            lights.append(light)
    faces.append(tuple(reversed(range(base, base + n))))
    for j in range(len(rings) - 1):
        for i in range(n):
            a = base + j * n + i
            c = base + j * n + (i + 1) % n
            faces.append((a, c, c + n, a + n))
    base += n * (len(rings) - 1)
    faces.append(tuple(range(base, base + n)))


def bar(a, z, r, c, end=None, n=8, light=0, flat=1):
    a, z = V(a), V(z)
    d = (z - a).normalized()
    u = d.cross(V((0, 0, 1)) if abs(d.z) < 0.98 else V((0, 1, 0))).normalized()
    v = d.cross(u) * flat
    loft(
        [
            [p + size * (u * cos(i * tau / n) + v * sin(i * tau / n)) for i in range(n)]
            for p, size in [(a, r), (z, end if end is not None else r)]
        ],
        c,
        light,
    )


def block(x, y, z, w, h, d, c, light=0):
    loft(
        [
            [
                (x + i * w / 2, y + j * h / 2, k)
                for i, j in [(-1, -1), (1, -1), (1, 1), (-1, 1)]
            ]
            for k in (z - d / 2, z + d / 2)
        ],
        c,
        light,
    )


def save(name, sockets=None, budget=1500):
    b.ops.object.select_all(action="DESELECT")
    mesh = b.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    attr = mesh.color_attributes.new(name="Color", type="FLOAT_COLOR", domain="POINT")
    attr.data.foreach_set("color", np.asarray(colors, dtype=np.float32).ravel())
    mesh.attributes.new("_glow", "FLOAT", "POINT").data.foreach_set(
        "value", np.asarray(lights, dtype=np.float32)
    )
    obj = b.data.objects.new(name, mesh)
    b.context.collection.objects.link(obj)
    obj.select_set(True)
    b.context.view_layer.objects.active = obj
    for socket, loc in (sockets or {}).items():
        e = b.data.objects.new(socket, None)
        b.context.collection.objects.link(e)
        e.parent = obj
        e.location = xyz(loc)
        e.empty_display_size = 0.012
        e.select_set(True)
    print(name, len(mesh.loop_triangles), flush=True)
    assert len(mesh.loop_triangles) <= budget
    b.ops.export_scene.gltf(
        filepath=str(out / (name + ".glb")),
        use_selection=True,
        export_attributes=True,
        export_vertex_color="ACTIVE",
        export_active_vertex_color_when_no_material=True,
    )
    verts.clear()
    faces.clear()
    lights.clear()
    colors.clear()
    # Spread out the source parts only after local-space export.
    obj.location.x = (len(b.data.meshes) - 1) * 0.65


for i in range(4):
    a = (rng.uniform(-0.14, 0.14), -0.09, rng.uniform(-0.1, 0.1))
    h = 0.19 + i * 0.084
    z = (a[0] * 1.8, h, a[2] * 1.8)
    bar(a, z, 0.006, "37657a", 0.005, 4)
    for j in range(4):
        p = V(z) + V((0.015 * (-1) ** j, -j * 0.036, 0))
        bar(p, p + V((0.009, 0.047, 0)), 0.024, cyan, 0.008, 4, 0.86)
    bar(a, (a[0] * 2, 0.19, a[2] * 2), 0.02, "38727c", 0.002, 3, 0, 0.22)
save("catkin", budget=300)
for i in range(8):
    a = tau * i / 8
    p = (0.16 * cos(a), rng.uniform(0.08, 0.25), 0.16 * sin(a))
    bar((0, -0.02, 0), p, 0.048, "427387", 0.009, 5, 0, 0.24)
    bar(
        p,
        V(p) + V((0.035 * cos(a), 0.04, 0.035 * sin(a))),
        0.014,
        "96dcfc",
        0.002,
        4,
        0.95,
    )
save("rosette", budget=300)
for i in range(5):
    x = rng.uniform(-0.21, 0.21)
    h = rng.uniform(0.4, 1.4)
    bar((x, -0.04, 0), (x, h, 0), 0.023, "63839a", 0.007, 4)
    for j in range(3):
        bar(
            (x, h - j * 0.09, 0),
            (x, h + 0.065 - j * 0.09, 0),
            0.02,
            "82c8ff",
            0.006,
            4,
            0.8,
        )
save("tassel", budget=300)
for i in range(6):
    x = rng.uniform(-0.18, 0.18)
    z = rng.uniform(-0.14, 0.14)
    h = rng.uniform(0.07, 0.14)
    bar((x, -0.12, z), (x + 0.09, h, z), 0.115, "d49c76", 0.053, 5, 0, 0.18)
    bar(
        (x + 0.09, h, z), (x + 0.105, h + 0.012, z), 0.054, "ff893d", 0.03, 5, 2.7, 0.22
    )
save("mica", budget=300)
# Split slabs with irregular caps and thin wind-deposited ledges.
for i in range(5):
    x = rng.uniform(-0.26, 0.26)
    z = rng.uniform(-0.22, 0.22)
    h = rng.uniform(0.08, 0.36)
    corners = [
        (
            rng.uniform(0.14, 0.28) * cos(a * tau / 6),
            rng.uniform(0.11, 0.21) * sin(a * tau / 6),
        )
        for a in reversed(range(6))
    ]

    def ledge(t, scale):
        return [
            (x + u * scale + 0.24 * t, t + u * 0.28, z + v * scale) for u, v in corners
        ]

    loft([ledge(-0.19, 1.25), ledge(h * 0.5, 1.07), ledge(h, 0.88)], "354258")
    loft([ledge(h - 0.012, 0.93), ledge(h + 0.026, 0.78)], ice)
save("scree", budget=300)
for i in range(3):
    a = V((rng.uniform(-0.16, 0.16), -0.13, rng.uniform(-0.12, 0.12)))
    for j in range(4):
        z = a + V(
            (
                rng.uniform(-0.11, 0.11),
                rng.uniform(0.09, 0.19),
                rng.uniform(-0.09, 0.09),
            )
        )
        bar(a, z, 0.011 - j * 0.002, "4c3f39", 0.009 - j * 0.002, 3)
        tip = z + V((rng.uniform(-0.16, 0.16), 0.08, rng.uniform(-0.13, 0.13)))
        bar(z, tip, 0.005, "705441", 0.001, 3)
        if j >= 2:
            bar(tip, tip + V((-0.025, 0.066, 0.012)), 0.004, ice, 0.001, 3)
        a = z
save("briar", budget=300)
for side in (-1, 1):
    x = side * 1.72
    block(x, 0.9, 0, 0.19, 5.0, 0.24, iron)
    for dx in (-0.085, 0.085):
        block(x + dx, 1.0, 0.13, 0.035, 4.8, 0.035, steel)
    for y in [0.15, 1.4, 2.35, 3.2]:
        block(x, y, 0, 0.29, 0.15, 0.34, copper)
        for dx in [-0.08, 0.08]:
            bar((x + dx, y, 0.16), (x + dx, y, 0.19), 0.034, steel, n=6)
    bar((x, 2.5, 0), (x * 0.52, 3.39, 0), 0.106, steel, n=6)
    block(x, 1.9, 0.2, 0.25, 0.82, 0.16, iron)
    for dx in [-0.055, 0.055]:
        block(x + dx, 1.9, 0.29, 0.045, 0.64, 0.04, "ffb061", 3)
    for y in [1.57, 1.9, 2.23]:
        block(x, y, 0.31, 0.24, 0.032, 0.04, steel)
block(0, 3.4, 0, 3.95, 0.22, 0.35, iron)
block(0, 3.44, 0.18, 3.95, 0.05, 0.05, steel)
block(0, 3.54, 0, 3.9, 0.06, 0.36, ice)
for i in range(17):
    x = rng.uniform(-1.65, 1.65)
    bar(
        (x, 3.34, 0.15),
        (x, 3.34 - rng.uniform(0.06, 0.38), 0.15),
        0.027,
        "95b3cd",
        0.002,
        4,
    )
save("gantry")
bar((0, -0.24, 0), (0, 0.315, 0), 0.018, iron, n=12)
for i in range(26):
    y = i * 0.011 - 0.2
    bar((0, y, 0), (0, y + 0.0103, 0), 0.024, grip, 0.022, 10)
for y, r, h, col in [
    (-0.22, 0.028, 0.02, copper),
    (0.089, 0.027, 0.01, copper),
    (0.102, 0.024, 0.006, cyan),
    (0.11, 0.021, 0.112, steel),
    (0.208, 0.025, 0.02, iron),
]:
    bar((0, y, 0), (0, y + h, 0), r, col, n=12, light=1 if col == cyan else 0)
block(0, 0.159, 0.021, 0.028, 0.088, 0.012, iron)
for i in range(4):
    block(0, 0.13 + i * 0.018, 0.028, 0.015, 0.006, 0.002, cyan, 1.5)
for x in [-0.018, 0.018]:
    bar((x, 0.111, 0.014), (x, 0.198, 0.014), 0.003, copper, n=6)
save("handle", {"socket_head": (0, 0.31, 0)})
for y, r, h, c in [
    (-0.093, 0.028, 0.02, copper),
    (-0.078, 0.032, 0.013, steel),
    (-0.065, 0.03, 0.08, iron),
    (0.014, 0.036, 0.017, copper),
]:
    bar((0, y, 0), (0, y + h, 0), r, c, n=12)
for s in (-1, 1):
    bar((s * 0.017, -0.069, 0), (s * 0.108, 0, 0), 0.009, copper, n=6)
    bar(
        (s * 0.026, -0.06, 0.008), (s * 0.098, -0.004, 0.008), 0.002, cyan, n=4, light=1
    )
    bar(
        (s * 0.022, 0.003, 0.014),
        (s * 0.104, 0.001, 0.014),
        0.022,
        copper,
        0.011,
        6,
        flat=0.28,
    )
    for x in [0.05, 0.078, 0.095]:
        for z, r, c in [
            (0.019, 0.007, iron),
            (0.023, 0.004, steel),
            (0.025, 0.002, grip),
        ]:
            bar((s * x, 0.002, z), (s * x, 0.002, z + 0.003), r, c, n=6)
save(
    "clamp",
    {
        "socket_gem": (0, 0, 0.023),
        "socket_ornament_2": (0, 0, 0.021),
        "socket_ornament_3": (0, 0, 0.023),
        "socket_ornament_5": (0, 0, 0.036),
    },
)
for z, r, c, n in [
    (0, 0.042, iron, 8),
    (0.006, 0.037, steel, 8),
    (0.009, 0.031, iron, 16),
    (0.011, 0.024, copper, 12),
    (0.012, 0.021, grip, 12),
]:
    bar((0, 0, z), (0, 0, z + 0.005), r, c, n=n)
for i in range(8):
    x = 0.033 * cos(tau * i / 8)
    y = 0.033 * sin(tau * i / 8)
    bar((x, y, 0.009), (x, y, 0.014), 0.0035, brass, n=6)
save("hub", {"socket_ornament_4": (0, 0, 0.017)})
for s in (-1, 1):
    for i in range(5):
        x = s * (0.044 + i * 0.008)
        bar((x, -0.012, 0), (x + s * 0.005, -0.006, 0), 0.0016, brass, n=4)
save("etch")
for s in (-1, 1):
    bar((s * 0.039, 0.012, 0), (s * 0.094, 0.006, 0), 0.002, cyan, n=5, light=1.5)
save("strip")
for z, r, c in [(0, 0.018, cyan), (0.004, 0.014, iron), (0.007, 0.009, cyan)]:
    bar((0, 0, z), (0, 0, z + 0.005), r, c, r * 0.89, 8, 1.6 if c == cyan else 0)
save("core")
for i in range(12):
    a = tau * i / 12
    bar(
        (0.026 * cos(a), 0.026 * sin(a), 0),
        (0.03 * cos(a), 0.03 * sin(a), 0),
        0.0018,
        brass,
        n=5,
    )
save("filigree")
# Right palm, overlapping phalanges, reinforced knuckles and thumb seam.
bar((0.24, -0.26, 0.34), (0.073, -0.044, 0.07), 0.088, "334459", 0.052, 12)
for i in range(5):
    p = V((0.066, -0.04, 0.06)) + V((0.009, -0.011, 0.015)) * i
    bar(p, p + V((0.009, -0.011, 0.015)), 0.059, leather if i in (1, 4) else grip, n=12)
bar((0.045, -0.059, 0.043), (0.043, 0.045, 0.007), 0.05, leather, 0.043, 12)
for i in range(4):
    y = 0.038 - 0.023 * i
    joints = [
        (0.04, y, -0.007),
        (-0.003, y, -0.04),
        (-0.041, y, -0.019),
        (-0.039, y, 0.019),
        (-0.006, y, 0.034),
    ]
    for j, (a, z) in enumerate(zip(joints, joints[1:])):
        d = (V(z) - V(a)).normalized()
        bar(
            V(a) - d * 0.006,
            V(z) + d * 0.006,
            0.016,
            grip if j != 2 else leather,
            0.015,
            8,
            flat=0.88,
        )
    bar((-0.043, y, 0.011), (-0.016, y, 0.035), 0.012, iron, n=6)
    bar((-0.044, y + 0.004, 0.02), (-0.022, y + 0.004, 0.038), 0.002, steel, n=4)
bar((0.073, -0.022, 0.06), (0.028, 0.036, 0.054), 0.029, leather, 0.025, 10)
bar((0.028, 0.036, 0.054), (-0.01, 0.052, 0.026), 0.023, grip, 0.017, 10)
bar((0.071, -0.009, 0.079), (0.025, 0.042, 0.072), 0.016, iron, 0.014, 8, flat=0.48)
for j in range(8):
    p = V((0.053, -0.019, 0.079)) + j * V((-0.005, 0.006, 0))
    bar(p, p + V((-0.003, 0.004, 0)), 0.001, brass, n=4)
# Cuff clasp, leather piping and dorsal plates.
for i in range(4):
    y = 0.038 - 0.023 * i
    bar((-0.038, y, 0.026), (-0.009, y, 0.043), 0.008, "343b49", 0.011, 8, flat=0.58)
    for j in range(3):
        bar(
            (-0.036 + j * 0.008, y + 0.007, 0.029 + j * 0.005),
            (-0.032 + j * 0.008, y + 0.007, 0.032 + j * 0.005),
            0.00085,
            brass,
            n=4,
        )
for i in range(3):
    a = V((0.097, -0.022, 0.087)) + V((0.012, -0.014, 0.017)) * i
    bar(a, a + V((-0.07, -0.034, 0.011)), 0.019, iron, 0.016, 6, flat=0.48)
    bar(
        a,
        a + V((-0.07, -0.034, 0.011)) + V((0, 0, 0.003)),
        0.012,
        steel,
        0.009,
        6,
        flat=0.54,
    )
bar((0.054, -0.076, 0.163), (0.148, -0.038, 0.122), 0.013, copper, n=6)
save("glove", budget=2400)
b.ops.wm.save_as_mainfile(filepath=str(folder / "frost.blend"), compress=True)

# Seamless slate. RG stores slopes, B the lamination and A the snow breakup.
random = np.random.default_rng(312)
y, x = np.indices((1024, 1024)) / 1024


def noise(x, y, w, h):
    grid = random.random((h, w))
    u = x * w
    v = y * h
    i = np.floor(u).astype(int)
    j = np.floor(v).astype(int)
    dx = u - i
    dy = v - j
    dx = dx * dx * (3 - 2 * dx)
    dy = dy * dy * (3 - 2 * dy)

    def row(j):
        return grid[j % h, i % w] * (1 - dx) + grid[j % h, (i + 1) % w] * dx

    return row(j) * (1 - dy) + row(j + 1) * dy


drift = noise(x, y, 6, 6)
grit = (
    noise(x, y, 52, 52) * 0.5
    + noise(x, y, 160, 160) * 0.3
    + noise(x, y, 512, 512) * 0.2
)
fold = y + drift * 0.13 + 0.023 * noise(x, y, 21, 19) + grit * 0.008
layers = noise(x, fold, 11, 65)
cracks = np.abs(noise(x, fold, 7, 20) - 0.49)
value = 0.48 * layers + 0.25 * grit + 0.27 * drift - 0.28 * np.exp(-cracks * 85)
rgba = np.stack(
    [0.5 + 2.4 * (np.roll(value, 1, axis) - value) for axis in (1, 0)]
    + [value, 0.55 * drift + 0.45 * grit],
    axis=2,
)
img = b.data.images.new("shale", 1024, 1024, alpha=True)
img.colorspace_settings.name = "Non-Color"
img.alpha_mode = "CHANNEL_PACKED"
img.pixels.foreach_set(np.clip(rgba, 0, 1).astype(np.float32).ravel())
img.filepath_raw = str(out / "shale.png")
img.file_format = "PNG"
img.save()
