"""Build the trail miner in metres. Run blender -b -t 1 -P docs/art-style/town/source/miner/build.py.

Design in Three.js coordinates (+Y up, -Z forward). The second object is local
to the right shoulder, so a single bone-free rotation carries the tool and arm.
Vertex colours use the game's display palette. The custom float _TINT selects
unmodified colour (0), dyed wool (1), or the equipped alloy (2).
"""

from math import cos, sin, tau
from pathlib import Path

import bpy
from mathutils import Vector as V

HERE = Path(__file__).resolve().parent
GLB = HERE.parents[4] / "web/assets/town/miner.glb"
GLB.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0

# Leather, canvas, brass and blued steel. The lamp lens is the lightest face.
hide, cord, grain = 0x743D30, 0x422936, 0xAB6240
rivet, gold = 0xB07846, 0xF3C37C
coal, ink, slate, wool = 0x212236, 0x343453, 0x515774, 0xB9A482
strap, steel = 0x312738, 0x657590
dyed, faded, hem = (0xFFFFFF, 1), (0xBFC1CE, 1), (0x828196, 1)
shoulder = (0.235, 1.422, 0)


def xyz(p):
    return p[0], -p[2], p[1]


verts, faces, colors, masks = [], [], [], []


def vertex(p, colour):
    rgb, mask = colour if isinstance(colour, tuple) else (colour, 0)
    colors.append([((rgb >> i) & 255) / 255 for i in (16, 8, 0)] + [1.0])
    masks.append(mask)
    verts.append(V(p))
    return len(verts) - 1


def loft(rows, bottom=False, top=False):
    """Rows are counterclockwise seen from the top. Hide internal end caps."""
    for i, (points, tint) in enumerate(rows):
        ring = [
            vertex(p, c) for p, c in zip(points, tint if isinstance(tint, list) else [tint] * len(points))
        ]
        if i:
            for j in range(len(ring)):
                faces.append((prev[j - 1], prev[j], ring[j], ring[j - 1]))
        elif bottom:
            faces.append(tuple(reversed(ring)))
        prev = ring
    if top:
        faces.append(tuple(ring))


def panel(points, tint):
    faces.append(tuple(vertex(p, tint) for p in points))


def circle(n, shift=0.5):
    for i in range(n):
        angle = tau * (i + shift) / n
        yield sin(angle), cos(angle)


def body(rows, n=8, base=False, cap=False):
    # Use two facets across the front, with optional folds at the hem.
    loft(
        [
            ([(x + a * w, y + (fold(a, b) if fold else 0), z + b * d) for a, b in circle(n)], col)
            for x, y, z, w, d, col, *extra in rows
            for fold in [extra[0] if extra else None]
        ],
        base,
        cap,
    )


def limb(rows, n=6, base=False, cap=False):
    """Sweep elliptical sections along a bent limb. Each ring follows the local tangent."""
    rings = []
    for i, (p, r, colour, *depth) in enumerate(rows):
        tangent = V(rows[min(i + 1, len(rows) - 1)][0]) - V(rows[max(0, i - 1)][0])
        u = tangent.cross(V((1, 0, 0)) if abs(tangent.normalized().x) < 0.95 else V((0, 1, 0))).normalized()
        v = u.cross(tangent.normalized())
        rings.append(
            ([V(p) + u * a * r + v * b * (depth[0] if depth else r) for a, b in circle(n)], colour)
        )
    loft(rings, base, cap)


def band(a, b, r, tint, n=6, end=None, closed=False):
    limb([(a, r, tint), (b, end or r, tint)], n, closed, closed)


def block(p, dims, tint):
    x, y, z = p
    w, h, d = [s * 0.5 for s in dims]
    loft(
        [
            ([(x + w * a, y + t * h, z + d * b) for a, b in ((-1, 1), (1, 1), (1, -1), (-1, -1))], tint)
            for t in [-1, 1]
        ],
        True,
        True,
    )


def badge(p, w, h, tint, back=False):
    x, y, z = p
    quad = [(x - w, y - h, z), (x - w, y + h, z), (x + w, y + h, z), (x + w, y - h, z)]
    panel(quad[::-1] if back else quad, tint)


def strap_strip(points, width, tint, back=False):
    for a, b in zip(points, points[1:]):
        quad = [(p[0] + width * t, p[1], p[2]) for p, t in [(a, -1), (a, 1), (b, 1), (b, -1)]]
        panel(quad if back else quad[::-1], tint)


def legs(s):
    heel, z = 0.157 * s, -0.038 * s
    # Downward flare and the two flared front corners give the boot its flattened toe.
    foot = [
        (-0.062, 0.093),
        (0.062, 0.093),
        (0.086, -0.108),
        (0.056, -0.200),
        (-0.066, -0.200),
        (-0.087, -0.100),
    ]
    loft(
        [
            ([(heel + x + k * -s * d, y + max(0.0, d) * rise, z + d * f) for x, d in foot], col)
            for y, k, f, rise, col in [
                (0, 0.16, 1.0, 0, coal),
                (0.043, 0.16, 1.0, 0, strap),
                (0.1, 0.13, 0.94, 0.52, grain),
            ]
        ],
        False,
        True,
    )
    body(
        [
            (heel, 0.083, z - 0.03, 0.087, 0.126, hide),
            (heel, 0.17, z, 0.082, 0.088, cord),
            (heel, 0.359, z - 0.007, 0.101, 0.097, hide),
            (heel, 0.39, z - 0.01, 0.101, 0.1, wool),
            (0.15 * s, 0.429, z - 0.015, 0.088, 0.093, strap),
            (0.14 * s, 0.516, z - 0.03, 0.112, 0.112, slate),
            (0.105 * s, 0.764, z * 0.2, 0.116, 0.128, ink),
            (0.085 * s, 0.907, 0, 0.099, 0.109, slate),
        ],
        6,
    )
    # Soot-darkened knee shield, straps and boot tabs.
    limb(
        [
            ((0.14 * s, 0.51, z - 0.103), 0.109, strap, 0.088),
            ((0.14 * s, 0.51, z - 0.145), 0.064, steel, 0.063),
        ],
        6,
        cap=True,
    )
    for y in (0.176, 0.256):
        a = z - (0.081 if y < 0.19 else 0.089)
        panel(
            [
                (heel - 0.051, y - 0.019, a),
                (heel - 0.051, y - 0.002, a),
                (heel + 0.051, y + 0.022, a),
                (heel + 0.051, y + 0.005, a),
            ],
            wool,
        )
    badge((heel + 0.042 * s, 0.354, z - 0.093), 0.023, 0.021, rivet)


def jacket():
    body(
        [
            (0, 0.823, 0, 0.264, 0.18, strap, lambda a, b: 0.023 * a),
            (0, 0.849, 0, 0.260, 0.179, grain, lambda a, b: 0.023 * a),
            (0, 1.045, 0, 0.173, 0.124, cord),
            (0, 1.298, -0.021, 0.233, 0.159, ink),
            (0, 1.41, -0.009, 0.248, 0.137, slate),
            (0, 1.494, 0.005, 0.103, 0.083, coal),
        ],
        8,
        True,
    )
    body([(0, 0.989, -0.005, 0.204, 0.146, cord), (0, 1.066, -0.005, 0.194, 0.145, grain)], 8)
    block((0, 1.028, -0.151), (0.099, 0.068, 0.024), gold)
    badge((0, 1.028, -0.167), 0.032, 0.021, cord)
    for s in (1, -1):
        x = 0.153 * s
        strap_strip(
            [
                (x, 1.449, -0.065),
                (x * 0.94, 1.386, -0.112),
                (x * 0.87, 1.298, -0.146),
                (x * 0.73, 1.17, -0.141),
                (x * 0.68, 1.067, -0.124),
            ],
            0.022,
            grain if s > 0 else hide,
        )
        badge((x * 0.76, 1.19, -0.148), 0.028, 0.019, gold)
        badge((x * 0.76, 1.193, -0.149), 0.016, 0.009, cord)
    # Belt pouches set at slightly different heights.
    for x, y in [(0.151, 0.967), (-0.151, 0.923)]:
        block((x, y, -0.124), (0.124, 0.121, 0.089), hide)
        panel(
            [
                (x - 0.064, y + 0.055, -0.171),
                (x + 0.064, y + 0.055, -0.171),
                (x + 0.051, y + 0.016, -0.175),
                (x, y - 0.012, -0.182),
                (x - 0.051, y + 0.016, -0.175),
            ],
            grain,
        )
        badge((x, y + 0.006, -0.184), 0.01, 0.009, gold)
    # Folded neckerchief. The long diagonal folds stay out of the pick's path.
    body(
        [
            (-0.027, 1.338, -0.023, 0.2, 0.188, hem, lambda a, b: 0.08 * a + 0.066 * b),
            (0, 1.413, -0.023, 0.231, 0.177, dyed, lambda a, b: 0.041 * a + 0.03 * b),
            (0, 1.462, -0.016, 0.187, 0.148, faded, lambda a, b: -0.027 * a),
            (0, 1.483, -0.014, 0.172, 0.145, dyed, lambda a, b: -0.028 * a),
            (0, 1.523, -0.022, 0.123, 0.13, hem, lambda a, b: 0.027 * a),
        ],
        8,
        cap=True,
    )
    for x, y, r, c in [(-0.11, 1.395, 0.038, gold), (-0.11, 1.395, 0.02, coal)]:
        z = -0.195 if c == gold else -0.198
        panel([(x - r, y, z), (x, y + r, z), (x + r, y, z), (x, y - r, z)], c)


def pack():
    # Waxed saddlebag, folded lid and a rolled blanket strapped over it.
    body(
        [
            (0, 1.019, 0.183, 0.159, 0.089, cord),
            (0, 1.076, 0.206, 0.198, 0.126, hide),
            (0, 1.305, 0.215, 0.195, 0.122, grain),
            (0, 1.321, 0.214, 0.207, 0.126, gold),
            (0, 1.407, 0.202, 0.194, 0.114, hide),
        ],
        8,
        True,
        True,
    )
    block((0, 1.196, 0.341), (0.233, 0.14, 0.067), hide)
    for s in (1, -1):
        x = 0.086 * s
        strap_strip(
            [
                (x, 1.022, 0.253),
                (x, 1.082, 0.318),
                (x, 1.124, 0.318),
                (x, 1.129, 0.377),
                (x, 1.268, 0.377),
                (x, 1.274, 0.328),
                (x, 1.335, 0.33),
                (x, 1.399, 0.31),
            ],
            0.017,
            cord,
            True,
        )
        badge((x, 1.197, 0.382), 0.021, 0.028, gold, True)
    band((-0.242, 1.435, 0.217), (0.242, 1.435, 0.217), 0.091, faded, 7, closed=True)
    for s in (1, -1):
        band((s * 0.086, 1.435, 0.217), (s * 0.124, 1.435, 0.217), 0.095, grain, 7)
        panel([(s * 0.243, 1.435 + u * 0.05, 0.217 + v * 0.05) for u, v in circle(6)][::-s], hem)
    # A diamond ore maker's mark on the back flap.
    for r, z, col in [(0.061, 0.38, rivet), (0.044, 0.381, dyed), (0.024, 0.382, gold)]:
        panel([(-r, 1.205, z), (0, 1.205 - r, z), (r, 1.205, z), (0, 1.205 + r, z)], col)


def head():
    # Broad jaw and face under the brow, cloth respirator and wind goggles.
    body(
        [
            (0, 1.479, -0.032, 0.066, 0.088, cord),
            (0, 1.574, -0.045, 0.108, 0.115, 0xAE6844),
            (0, 1.67, -0.034, 0.108, 0.121, 0xE6A067),
            (0, 1.73, -0.022, 0.105, 0.096, cord),
        ],
        8,
    )
    body(
        [
            (0, 1.488, -0.079, 0.073, 0.084, ink),
            (0, 1.568, -0.065, 0.107, 0.108, slate),
            (0, 1.604, -0.048, 0.103, 0.126, ink, lambda a, b: -0.029 * b - 0.022 * abs(a)),
        ],
        8,
    )
    for s in (1, -1):
        x = 0.048 * s
        limb(
            [
                ((x, 1.653, -0.121), 0.046, strap, 0.06),
                ((x, 1.653, -0.166), 0.042, gold, 0.051),
                ((x, 1.653, -0.174), 0.032, 0x28506A, 0.042),
            ],
            6,
            cap=True,
        )
        panel(
            [
                (x - 0.03, 1.65, -0.175),
                (x - 0.001, 1.677, -0.175),
                (x + 0.017, 1.677, -0.175),
                (x - 0.013, 1.65, -0.175),
            ],
            0xA5F2EA,
        )
        limb(
            [((s * 0.083, 1.62, -0.01), 0.064, hide), ((s * 0.124, 1.62, -0.01), 0.056, strap)], 6, cap=True
        )
    # Hairline enclosed by the ear guards.
    body([(0, 1.55, 0.025, 0.099, 0.079, cord), (0, 1.72, 0.035, 0.114, 0.087, strap)], 7)
    # Segmented miner's helmet with rolled brim and a central lamp.
    body(
        [
            (0, 1.69, -0.056, 0.159, 0.19, cord, lambda a, b: 0.02 * b),
            (0, 1.705, -0.052, 0.158, 0.187, gold, lambda a, b: 0.02 * b),
            (0, 1.716, -0.037, 0.141, 0.153, strap),
            (0, 1.753, -0.037, 0.141, 0.147, rivet),
            (0, 1.796, -0.033, 0.128, 0.134, grain),
            (0, 1.838, -0.024, 0.079, 0.091, gold),
        ],
        8,
        True,
        True,
    )
    limb(
        [
            ((0, 1.765, -0.146), 0.069, strap),
            ((0, 1.765, -0.20), 0.058, rivet),
            ((0, 1.765, -0.207), 0.043, gold),
            ((0, 1.765, -0.215), 0.034, 0xFFF4BD),
        ],
        8,
        cap=True,
    )


def arm(side):
    if side > 0:
        shoulder_pt = shoulder
        elbow = (0.339, 1.148, -0.116)
        hand = (0.324, 1.286, -0.409)
    else:
        shoulder_pt = (-0.235, 1.41, 0.013)
        elbow = (-0.326, 1.097, -0.033)
        hand = (-0.284, 0.892, -0.202)
    a, b, c = map(V, [shoulder_pt, elbow, hand])
    limb(
        [
            (a + (a - b) * 0.13, 0.057, slate),
            (a.lerp(b, 0.11), 0.107, ink),
            (a.lerp(b, 0.37), 0.097, slate),
            (a.lerp(b, 0.447), 0.097, dyed),
            (b, 0.084, ink),
            (b.lerp(c, 0.21), 0.087, grain),
            (b.lerp(c, 0.67), 0.068, cord),
            (b.lerp(c, 0.705), 0.069, gold),
            (b.lerp(c, 0.772), 0.061, hide),
            (c, 0.075, cord),
            (b.lerp(c, 1.18), 0.056, grain),
        ],
        6,
        True,
        True,
    )
    for i in range(3):
        # Parallel seams separate the folded leather around the knuckles.
        centre = c + V((0.012 * side, 0.027 - i * 0.021, -0.063))
        if side > 0:
            badge(centre, 0.032, 0.003, strap)
        else:
            badge(centre + V((0, -0.024, -0.013)), 0.03, 0.003, strap)
    # Thumb crossing the handle.
    band(
        c + V((-0.044 * side, 0.013, 0.027)),
        c + V((-0.049 * side, 0.04, -0.051)),
        0.033,
        grain,
        4,
        0.021,
        True,
    )
    return c


def tool(hand):
    axis = V((0.21, 0.95, -0.23)).normalized()
    cross = V((0.73, 0, -1))
    cross = (cross - axis * cross.dot(axis)).normalized()
    normal = axis.cross(cross).normalized()

    def grip(t):
        return hand + axis * t

    limb(
        [
            (grip(t), r, col)
            for t, r, col in [
                (-0.222, 0.028, cord),
                (-0.19, 0.026, grain),
                (0.253, 0.022, hide),
                (0.272, 0.029, gold),
                (0.307, 0.025, cord),
                (0.447, 0.035, strap),
            ]
        ],
        5,
        True,
        True,
    )
    head = grip(0.403)
    # Bevel the crescent in cross-section. The point projects along -Z.
    sections = []
    for x, lo, hi in [
        (-0.193, -0.074, -0.033),
        (-0.122, -0.029, 0.015),
        (0, -0.031, 0.046),
        (0.103, -0.022, 0.027),
        (0.213, -0.065, -0.024),
        (0.301, -0.141, -0.137),
    ]:
        sections.append(
            (
                [
                    head + cross * x + axis * y + normal * z
                    for y, z in [
                        (lo, 0.0),
                        (lo + (hi - lo) * 0.35, -0.019),
                        (hi, -0.019),
                        (hi, 0.019),
                        (lo + (hi - lo) * 0.35, 0.019),
                    ]
                ],
                [(v, 2) for v in (0xFFFFFF, 0x838497, 0xE4EFFA, 0xCADBE7, 0x77788B)],
            )
        )
    loft(sections[::-1], True, True)
    limb(
        [
            (head + normal * d, r, col)
            for d, r, col in [
                (-0.04, 0.032, gold),
                (-0.022, 0.052, grain),
                (0.022, 0.052, grain),
                (0.04, 0.032, gold),
            ]
        ],
        6,
        True,
        True,
    )
    for s in [-1, 1]:
        panel(
            [head + normal * s * 0.041 + axis * a * 0.024 + cross * b * 0.024 for a, b in circle(6)][::-s],
            (0xFFFFFF, 2),
        )


def finish(name, origin=(0, 0, 0)):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([xyz(p - V(origin)) for p in verts], [], faces)
    mesh.update()
    for face in mesh.polygons:
        face.use_smooth = True
    mesh.set_sharp_from_angle(angle=1.2)
    rgb = mesh.color_attributes.new(name="Color", type="FLOAT_COLOR", domain="POINT")
    rgb.data.foreach_set("color", [v for rgba in colors for v in rgba])
    mesh.attributes.new("_tint", "FLOAT", "POINT").data.foreach_set("value", masks)
    obj = bpy.data.objects.new(name, mesh)
    obj.location = xyz(origin)
    bpy.context.collection.objects.link(obj)
    print(name, len(mesh.loop_triangles), "triangles")
    verts.clear()
    faces.clear()
    colors.clear()
    masks.clear()


legs(-1)
legs(1)
jacket()
pack()
head()
arm(-1)
finish("worker")
tool(arm(1))
finish("swing", shoulder)
assert sum(len(m.loop_triangles) for m in bpy.data.meshes) <= 1500
# Show the painted colours immediately when opening the source file.
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == "VIEW_3D":
            area.spaces.active.shading.color_type = "VERTEX"
            area.spaces.active.region_3d.view_location = (0, 0, 0.95)
            area.spaces.active.region_3d.view_distance = 3.3

bpy.ops.wm.save_as_mainfile(filepath=str(HERE / "miner.blend"), compress=True)
bpy.ops.export_scene.gltf(
    filepath=str(GLB),
    export_attributes=True,
    export_vertex_color="ACTIVE",
    export_active_vertex_color_when_no_material=True,
)
