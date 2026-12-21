"""Original trading post and smithy. Run blender -b -t 2 -P docs/art-style/town/source/stations/build.py"""

from math import cos, sin, tau, pi
from pathlib import Path
from random import Random
import bpy
from mathutils import Vector as V

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[4] / "web/assets/town"
OUT.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
rng = Random(823)
verts, colors, tags, faces = [], [], [], []
# Work as seen from the customer: screen right, up, towards the customer.
# In glTF the stalls look down -Z and have their origin on the floor.
wood, pine, cut, oak = "633729", "975434", "de9254", "39232a"
slate, iron, steel, rim = "292334", "41445b", "7b8897", "d8d9c3"
gold, edge, copper = "cc7a37", "ffdc85", "a15332"
teal, cream, fire = "309588", "f8d390", "ff942c"
P = [(-1, -1), (1, -1), (1, 1), (-1, 1)]


def face(vs, c, tag=0, shade=1):
    n = len(verts)
    normal = (V(vs[1]) - V(vs[0])).cross(V(vs[2]) - V(vs[0])).normalized()
    light = 0.78 + 0.23 * abs(normal.z) + 0.18 * normal.y - 0.08 * normal.x
    if tag >= 6:
        light = 1
    r, g, b = [int(c[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    for x, y, z in vs:
        verts.append((-x, z, y))
        f = light * shade * (1 if tag >= 6 else min(1, 0.72 + y * 0.48))
        colors.append(
            (min(1, r * f), min(1, g * f), min(1, b * f + 0.03 * (1 - min(f, 1))), 1)
        )
        tags.append(tag)
    faces.append(tuple(range(n, n + len(vs))))


def loft(rows, c, tag=0, caps=True):
    if caps:
        face(rows[0][::-1], c, tag)
    for a, b in zip(rows, rows[1:]):
        for i in range(len(a)):
            face([a[i - 1], a[i], b[i], b[i - 1]], c, tag, rng.uniform(0.90, 1.05))
    if caps:
        face(rows[-1], c, tag, 1.1)


def block(x, y, z, w, h, d, c, tag=0):
    loft(
        [
            [(x + i * w / 2, y + j * h / 2, q) for i, j in P]
            for q in [z - d / 2, z + d / 2]
        ],
        c,
        tag,
    )


def beam(a, b, w, d, c, tag=0):
    u = (V(b) - V(a)).normalized()
    v = V((u.y, -u.x, 0)).normalized()
    t = u.cross(v)
    loft(
        [[V(q) + v * i * w * 0.5 + t * j * d * 0.5 for i, j in P] for q in (a, b)],
        c,
        tag,
    )


def bar(a, b, r, c, k=7, r2=None, tag=0, caps=True):
    d = (V(b) - V(a)).normalized()
    u = d.cross(V((0, 0, 1)) if abs(d.z) < 0.99 else V((0, 1, 0))).normalized()
    v = d.cross(u)
    loft(
        [
            [V(p) + R * (u * cos(t * tau / k) + v * sin(t * tau / k)) for t in range(k)]
            for p, R in ((a, r), (b, r if r2 is None else r2))
        ],
        c,
        tag,
        caps,
    )


def post(x, y, z, r, h, c, k=8, r2=None, tag=0, caps=True):
    bar((x, y, z), (x, y + h, z), r, c, k, r2, tag, caps)


def disk(x, y, z, r, d, c, k=10, r2=None, tag=0, caps=True):
    bar((x, y, z), (x, y, z + d), r, c, k, r2, tag, caps)


def nail(x, y, z, r=0.018):
    face([(x - r, y, z), (x, y - r, z), (x + r, y, z), (x, y + r, z)], edge)


def plank(x, y, z, w, h, d, c):
    block(x, y, z, w, h, d, c)
    for i in range(3):
        left = x + w * rng.uniform(-0.48, 0.12)
        right = min(x + w * 0.49, left + w * rng.uniform(0.11, 0.48))
        yy = y + h * rng.uniform(-0.39, 0.39)
        zz = z + d * 0.5 + 0.001
        face(
            [
                (left, yy, zz),
                (right, yy + 0.008, zz),
                (left + (right - left) * 0.29, yy + h * 0.068, zz),
            ],
            cut if i == 1 else wood,
            shade=0.95,
        )


def lantern(x, y, z):
    post(x, y + 0.16, z, 0.009, 0.28, iron, 5)
    post(x, y - 0.14, z, 0.064, 0.25, "ffca66", 6, 0.101, 8)
    post(x, y + 0.105, z, 0.126, 0.08, copper, 6, 0.042)
    post(x, y - 0.17, z, 0.045, 0.05, wood, 6, 0.087)
    for s in [-1, 1]:
        bar(
            (x + s * 0.046, y - 0.135, z + 0.04),
            (x + s * 0.07, y + 0.115, z + 0.065),
            0.009,
            gold,
            4,
        )
    face(
        [
            (x - 0.027, y, z + 0.096),
            (x, y - 0.113, z + 0.096),
            (x + 0.027, y, z + 0.096),
            (x, y + 0.09, z + 0.096),
        ],
        "fff9bc",
        8,
    )


def sign(x, y, z, w):
    # Recessed enamel face receives the localized lettering on the client.
    for dx in [-0.37, 0.37]:
        post(x + dx * w, y + 0.18, z, 0.016, 0.36, iron, 5)
        disk(x + dx * w, y + 0.23, z - 0.02, 0.038, 0.052, gold, 7)
    block(x, y, z, w + 0.11, 0.475, 0.085, oak)
    for s in [-1, 1]:
        block(x, y + s * 0.213, z + 0.048, w + 0.10, 0.027, 0.027, gold)
        block(x + s * (w / 2 + 0.011), y, z + 0.045, 0.04, 0.424, 0.044, cut)
        for j in [-1, 1]:
            nail(x + s * (w * 0.5 + 0.01), y + j * 0.167, z + 0.069)
        disk(x + s * (w / 2 + 0.078), y, z - 0.05, 0.109, 0.136, copper, 4, 0.076)
        nail(x + s * (w / 2 + 0.078), y, z + 0.088, 0.052)


def rafters(sell):
    for s in (-1, 1):
        x = s * 1.30
        block(x, 1.18, -0.28, 0.14, 2.64, 0.16, wood)
        block(x - 0.042, 1.28, -0.196, 0.031, 2.22, 0.014, pine)
        for y, r, h in [
            (0.10, 0.22, 0.37),
            (0.33, 0.19, 0.064),
            (1.45, 0.158, 0.09),
            (2.13, 0.168, 0.085),
            (2.41, 0.208, 0.16),
        ]:
            block(x, y, -0.28, r, h, r + 0.024, iron if h > 0.075 else copper)
            nail(x, y, -0.264 + r / 2, 0.022)
        beam((x, 1.82, -0.27), (s * 0.77, 2.44, -0.27), 0.098, 0.106, pine)
        if sell:
            beam((x, 1.98, -0.27), (x, 2.49, 0.58), 0.08, 0.074, wood)
    block(0, 2.49, -0.28, 3.24, 0.161, 0.20, pine)
    if sell:
        block(0, 2.52, 0.62, 3.27, 0.103, 0.113, wood)
        for s in [-1, 1]:
            block(1.3 * s, 2.53, 0.16, 0.089, 0.081, 0.97, pine)


def awning():
    # Each dyed panel sags between the poles, with a two-colour woven hem.
    def point(i, t):
        x = (i - 6) * 0.273
        return V(
            (x, 2.575 + 0.52 * (1 - t) ** 2 + 0.133 * (x / 1.64) ** 2, -0.76 + t * 1.48)
        )

    for i in range(12):
        c, tag = (cream, 0) if i in (2, 9) else (teal, 1)
        for j in range(4):
            u, v = j / 4, (j + 1) / 4
            face(
                [point(i, u), point(i + 1, u), point(i + 1, v), point(i, v)],
                c,
                tag,
                1.02 if i % 2 else 0.88,
            )
        a, b = point(i, 1), point(i + 1, 1)
        mid = (a + b) * 0.5
        drop = V((0, -0.115, 0.02))
        tip = mid + V((0, -(0.275 if i in (0, 11) else 0.18), 0.023))
        face([a, a + drop, tip, b + drop, b], c, tag)
        for p in [a, b]:
            face(
                [
                    p + drop,
                    tip,
                    tip + V((0, 0.028, 0.002)),
                    p + drop + V((0, 0.028, 0.002)),
                ],
                edge,
            )
        if tag:
            x, y, z = mid
            nail(x, y - 0.077, z + 0.024, 0.032)
    block(0, 3.11, -0.755, 3.51, 0.08, 0.087, wood)
    for s in [-1, 1]:
        disk(s * 1.64, 2.69, 0.674, 0.065, 0.107, gold, 6, 0.047)


def balance(x, y, z):
    post(x, y, z, 0.177, 0.052, iron, 10, 0.14)
    post(x, y + 0.052, z, 0.108, 0.074, gold, 8, 0.042)
    post(x, y + 0.10, z, 0.033, 0.62, gold, 8, 0.020)
    post(x, y + 0.68, z, 0.065, 0.107, edge, 6, 0.006)
    beam((x - 0.44, y + 0.594, z), (x + 0.44, y + 0.646, z), 0.036, 0.037, gold)
    disk(x, y + 0.62, z - 0.045, 0.072, 0.098, copper, 8, 0.048)
    nail(x, y + 0.62, z + 0.054, 0.032)
    for s in [-1, 1]:
        u, v = x + s * 0.403, y + 0.62 + s * 0.024
        disk(u, v, z - 0.027, 0.036, 0.057, edge, 6)
        for a in range(3):
            bar(
                (u, v, z),
                (u + 0.151 * cos(a * tau / 3), v - 0.323, z + 0.151 * sin(a * tau / 3)),
                0.006,
                edge,
                4,
            )
        post(u, v - 0.377, z, 0.071, 0.063, gold, 10, 0.171)
        post(u, v - 0.316, z, 0.171, 0.015, edge, 10)
        if s == 1:
            post(u, v - 0.308, z, 0.068, 0.062, iron, 7, 0.045)
            post(u, v - 0.247, z, 0.047, 0.03, steel, 7, 0.027)
        else:
            post(u, v - 0.315, z, 0.075, 0.103, teal, 5, 0.011, 2)


def stones():
    for i in range(4):
        x = -1.04 + i * 0.338
        base = 1.02 + [0, 0.046, 0.096, 0.009][i]
        block(x, (base + 0.93) / 2, 0.22, 0.315, base - 0.93, 0.35, oak)
        block(x, base, 0.22, 0.31, 0.024, 0.328, copper)
        block(x, base + 0.03, 0.22, 0.295, 0.05, 0.305, slate)
        for j in [0, 1, 2]:
            u = x + [0, 0.077, -0.085][j]
            z = 0.222 + (0.065 if j else -0.026)
            a = V((u, base + 0.04, z))
            h = [0.208, 0.134, 0.115][j] * (1 + i * 0.061)
            b = a + V(([0.022, 0.044, -0.023][j], h, -0.02))
            radius = 0.082 if not j else 0.052
            n = [7, 4, 5, 6][i]
            bar(a, b, radius, "daeafa", n, radius * 0.75, 2 + i)
            bar(
                b,
                b + V((0.018, radius, -0.005)),
                radius * 0.75,
                "ffffff",
                n,
                0.003,
                2 + i,
            )
            nail(b.x - 0.015, b.y - 0.027, b.z + radius * 0.79, 0.021)
        block(x, base - 0.036, 0.40, 0.118, 0.039, 0.014, edge)
        nail(x, base - 0.036, 0.41, 0.012)


def sell():
    rafters(True)
    awning()
    sign(0, 2.116, 0.625, 1.39)
    for x in [-1.195, 1.195]:
        lantern(x, 2.102, 0.595)
    block(0, 0.41, 0.077, 2.631, 0.92, 0.68, oak)
    for i in range(9):
        x = (i - 4) * 0.285
        plank(x, 0.42, 0.426, 0.277, 0.74, 0.044, [pine, "b77441", "975530"][i % 3])
        for y in [0.19, 0.72]:
            nail(x, y, 0.45)
    for y in [0.101, 0.761, 0.873]:
        plank(0, y, 0.468, 2.716, 0.087, 0.078, wood if y < 0.8 else cut)
    for s in [-1, 1]:
        for z in [0.37, -0.249]:
            block(s * 1.293, 0.387, z, 0.128, 0.987, 0.147, wood)
            for y in [0.06, 0.713]:
                block(s * 1.293, y, z, 0.15, 0.15, 0.166, iron)
        for t in [-1, 1]:
            beam(
                (0.48 * s, 0.395, 0.474),
                (1.19 * s, 0.395 + t * 0.25, 0.474),
                0.039,
                0.037,
                cut,
            )
    for i in range(4):
        plank(0, 0.91, -0.315 + i * 0.24, 2.815, 0.102, 0.233, "ba7643")
    for y, w in [(0.789, 2.34), (0.691, 2.22)]:
        block(0, y, 0.536, w, 0.084, 0.024, teal, 1)
    face([(-0.42, 0.722, 0.533), (0.42, 0.722, 0.533), (0, 0.085, 0.563)], teal, 1)
    for s in [-1, 1]:
        beam((0.36 * s, 0.697, 0.554), (0, 0.145, 0.568), 0.021, 0.01, edge)
    disk(0, 0.54, 0.558, 0.176, 0.033, oak, 4)
    disk(0, 0.54, 0.592, 0.142, 0.018, gold, 4)
    nail(0, 0.54, 0.612, 0.089)
    balance(0.698, 0.962, 0.18)
    stones()
    for i in range(4):
        x = 0.29 + i * 0.118
        post(x, 0.963, 0.45, 0.051, 0.028 + (i % 3) * 0.027, copper, 9, 0.052)
        post(x, 0.989 + (i % 3) * 0.027, 0.45, 0.052, 0.006, edge, 9)
    for i in range(3):
        x = -1.08 + i * 0.438
        block(x, 1.07, -0.287, 0.404, 0.23, 0.272, wood)
        plank(x, 1.196, -0.287, 0.413, 0.052, 0.29, pine)
        for s in [-1, 1]:
            block(x + s * 0.123, 1.09, -0.28, 0.038, 0.26, 0.31, iron)


def furnace(x):
    # Broad foot, brickwork hood and a faceted flue with hammered collars.
    for y, h, r, t, c in [
        (-0.14, 0.49, 0.72, 0.70, "473646"),
        (0.35, 0.44, 0.657, 0.643, "87514a"),
        (0.79, 0.88, 0.613, 0.607, "663d41"),
        (1.67, 0.18, 0.665, 0.636, "b56641"),
        (1.85, 0.53, 0.621, 0.391, "a85837"),
        (2.38, 0.75, 0.374, 0.30, iron),
        (3.13, 0.092, 0.38, 0.39, copper),
        (3.222, 0.16, 0.31, 0.28, slate),
    ]:
        post(x, y, -0.026, r, h, c, 10, t)
    for y, r in [
        (0.315, 0.737),
        (0.579, 0.69),
        (1.73, 0.673),
        (2.33, 0.438),
        (2.477, 0.41),
        (2.95, 0.346),
    ]:
        post(x, y, -0.026, r, 0.081, slate, 10)
        post(x, y + 0.071, -0.026, r + 0.002, 0.016, gold, 10)
    block(x, 0.791, 0.521, 1.23, 0.137, 0.576, iron)
    block(x, 0.848, 0.576, 1.17, 0.043, 0.5, copper)
    block(x, 1.076, 0.603, 0.81, 0.409, 0.091, "3e1920")
    # Recessed grate and reflected light under a voussoir arch.
    for i in range(9):
        a, b = i * pi / 9 + 0.019, (i + 1) * pi / 9 - 0.019

        def arch(t, r, z):
            return (x + r * cos(t), 1.203 + r * sin(t), z)

        loft(
            [
                [
                    arch(a, 0.396, z),
                    arch(a, 0.588, z),
                    arch(b, 0.588, z),
                    arch(b, 0.396, z),
                ]
                for z in (0.36, 0.722 + (i % 2) * 0.02)
            ],
            ["86483b", "a6593d", "ce7d4c"][i % 3],
        )
        face(
            [(x, 1.19, 0.652), arch(a, 0.424, 0.65), arch(b + 0.04, 0.424, 0.65)],
            "61232a",
            8,
        )
        face(
            [
                arch(a, 0.395, 0.727),
                arch(a, 0.425, 0.728),
                arch(b, 0.425, 0.728),
                arch(b, 0.395, 0.727),
            ],
            "ff8832",
            8,
        )
    for s in [-1, 1]:
        for i in [0, 1]:
            block(
                x + s * 0.491,
                0.95 + 0.176 * i,
                0.548,
                0.184,
                0.166,
                0.358,
                "ad6745" if i else "784132",
            )
    for i in range(12):
        u = x + (i - 5.5) * 0.067
        disk(
            u,
            0.934 + rng.uniform(-0.014, 0.018),
            0.69,
            0.074,
            0.085,
            rng.choice(["ef5920", "ff9927", "7c312a"]),
            5,
            0.046,
            8,
        )
    for j in range(2):
        for i in range(6):
            u = x + (i - 2.5) * 0.101
            h = 0.169 + (0.34 if not j else 0.18) * (
                1 - abs(i - 2.43) / 3
            ) * rng.uniform(0.55, 1.22)
            w = 0.096 if not j else 0.071
            base = 0.941
            z = 0.681 + j * 0.043
            for s in [-1, 1]:
                face(
                    [
                        (u, base, z),
                        (u + s * w, base, z),
                        (u + s * w * 0.41, base + h * 0.52, z + 0.025),
                        (u + 0.042, base + h, z),
                    ],
                    ["ff651b", "ffda42"][j],
                    6 + j,
                )
    for y in [0.878, 0.994]:
        block(x, y, 0.798, 1, 0.03, 0.041, oak)
    for i in range(-3, 4):
        block(x + i * 0.129, 0.962, 0.799, 0.018, 0.212, 0.031, "5a3241")
    for s in [-1, 1]:
        disk(x + s * 0.46, 0.785, 0.813, 0.026, 0.025, edge, 6)
    for i in range(14):
        u = x + rng.uniform(-0.337, 0.337)
        y = rng.uniform(1.086, 1.6)
        face(
            [(u, y, 0.769), (u + 0.013, y, 0.768), (u - 0.008, y + 0.053, 0.769)],
            "ffe992",
            7,
        )


def anvil(x, z):
    post(x, -0.102, z, 0.358, 0.743, wood, 9, 0.316)
    for y in [0.096, 0.449, 0.568]:
        post(x, y, z, 0.352, 0.058, iron, 9)
        for s in [-1, 1]:
            nail(x + s * 0.126, y + 0.024, z + 0.343)
    post(x, 0.63, z, 0.33, 0.02, cut, 9)
    loft(
        [
            [(x + u * w, y, z + d * v) for u, v in P]
            for y, w, d in [
                (0.656, 0.302, 0.208),
                (0.742, 0.272, 0.199),
                (0.777, 0.131, 0.12),
                (0.888, 0.147, 0.115),
                (0.98, 0.329, 0.196),
            ]
        ],
        iron,
    )
    block(x, 1, z, 0.71, 0.115, 0.384, "465169")
    block(x, 1.072, z, 0.711, 0.04, 0.391, steel)
    block(x, 1.089, z + 0.2, 0.714, 0.008, 0.005, rim)
    bar((x - 0.341, 1.018, z), (x - 0.673, 1.074, z), 0.114, steel, 7, 0.014)
    block(x + 0.421, 1.019, z, 0.189, 0.101, 0.188, iron)
    block(x + 0.421, 1.074, z, 0.185, 0.022, 0.188, rim)
    # Hammer with copper eye, handle leaning against the stump.
    beam(
        (x + 0.274, 0.011, z + 0.325), (x + 0.452, 0.803, z + 0.167), 0.056, 0.053, cut
    )
    bar((x + 0.295, 0.145, z + 0.298), (x + 0.34, 0.34, z + 0.259), 0.039, oak, 7)
    bar((x + 0.261, 0.798, z + 0.168), (x + 0.601, 0.735, z + 0.168), 0.102, iron, 8)
    for u in [0.269, 0.553]:
        disk(u + x, 0.787 - (u - 0.269) * 0.214, z + 0.251, 0.031, 0.018, gold, 6)


def bucket(x, z):
    post(x, -0.049, z, 0.238, 0.491, wood, 12, 0.277)
    for i in range(12):
        a, b = i * tau / 12 + 0.018, (i + 1) * tau / 12 - 0.018
        face(
            [
                (x + cos(t) * r, y, z + sin(t) * r)
                for t, y, r in [
                    (a, 0.004, 0.245),
                    (b, 0.004, 0.245),
                    (b, 0.522, 0.285),
                    (a, 0.522, 0.285),
                ]
            ],
            pine if i % 2 else "9c633d",
        )
    for y, r, c in [(0.061, 0.259, iron), (0.398, 0.287, iron), (0.477, 0.29, gold)]:
        post(x, y, z, r, 0.044, c, 12, r + 0.005, 0, False)
    post(x, 0.46, z, 0.274, 0.009, "5faaa9", 12)
    for i in range(3):
        face(
            [
                (x - 0.137, 0.476, z - 0.04 + i * 0.06),
                (x + 0.175 - i * 0.059, 0.476, z - 0.056 + i * 0.06),
                (x - 0.047, 0.476, z - 0.02 + i * 0.06),
            ],
            "b6f6db",
        )
    for i in range(6):
        handle = lambda t: (
            x + 0.298 * cos(t * pi / 6),
            0.439 + 0.265 * sin(t * pi / 6),
            z + 0.086 * sin(t * pi / 6),
        )
        bar(handle(i), handle(i + 1), 0.013, steel, 5)
    bar(handle(2), handle(4), 0.026, cut, 6)


def wheel(x, z):
    for s in [-1, 1]:
        beam((x + s * 0.34, -0.08, z), (x, 0.75, z), 0.119, 0.309, wood)
        beam(
            (x + s * 0.275, 0.194, z + 0.318), (x, 0.766, z + 0.316), 0.064, 0.073, pine
        )
    block(x, 0.204, z + 0.255, 0.764, 0.148, 0.181, wood)
    disk(x, 0.797, z - 0.096, 0.432, 0.238, "86838b", 18)
    disk(x, 0.797, z + 0.142, 0.432, 0.047, "c3b4a0", 18, 0.411)
    disk(x, 0.797, z + 0.19, 0.385, 0.007, "8e8890", 18)
    disk(x, 0.797, z + 0.202, 0.149, 0.042, iron, 10, 0.124)
    for i in range(4):
        a = i * tau / 4 + 0.22
        nail(x + 0.096 * cos(a), 0.797 + 0.096 * sin(a), z + 0.246)
    disk(x, 0.797, z + 0.243, 0.056, 0.16, gold, 8)
    bar((x, 0.797, z + 0.408), (x + 0.163, 0.718, z + 0.401), 0.033, steel, 5)
    disk(x + 0.166, 0.711, z + 0.393, 0.038, 0.178, pine, 6)
    block(x, 0.741, z + 0.332, 0.17, 0.16, 0.069, iron)


def forge():
    rafters(False)
    furnace(-0.998)
    # A tiled half-gable over the tools. Leave space around the chimney.
    for i in range(9):
        x = -0.308 + i * 0.234
        for j in range(3):
            d = -0.64 + 0.436 * j
            beam(
                (x, 2.975 - 0.127 * j, d),
                (x, 2.806 - 0.127 * j, d + 0.516),
                0.245,
                0.080,
                ["456771", "335969", "36535c"][i % 3],
                1,
            )
    block(0.617, 2.536, 0.625, 2.213, 0.13, 0.128, wood)
    block(0.617, 2.574, 0.694, 2.216, 0.035, 0.024, gold)
    beam((1.304, 1.946, -0.259), (1.304, 2.524, 0.629), 0.102, 0.089, pine)
    sign(0.52, 2.124, 0.641, 1.366)
    lantern(1.493, 2.104, 0.608)
    block(0.536, 1.696, -0.343, 1.606, 0.119, 0.136, wood)
    for i in range(5):
        x = -0.132 + i * 0.309
        post(x, 1.012, -0.253, 0.023, 0.685, cut, 6)
        block(x, 1.582, -0.255, 0.198, 0.124, 0.119, steel)
        nail(x, 1.587, -0.191)
        post(x, 1.035, -0.25, 0.028, 0.208, oak, 6)
    anvil(0.062, 0.39)
    wheel(1.102, 0.033)
    bucket(0.85, 0.763)
    # A few flat cut-offs stacked near the fire.
    for i in range(3):
        block(
            -1.227 + i * 0.023,
            0.065 + 0.063 * i,
            0.738,
            0.351,
            0.059,
            0.157,
            steel if i == 2 else iron,
        )


def save(name, offset):
    bpy.ops.object.select_all(action="DESELECT")
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    attr = mesh.color_attributes.new(name="Color", type="FLOAT_COLOR", domain="POINT")
    attr.data.foreach_set("color", [v for c in colors for v in c])
    mesh.attributes.new("_tint", "FLOAT", "POINT").data.foreach_set("value", tags)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    print(name, len(mesh.loop_triangles), "triangles", flush=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / (name + ".glb")),
        use_selection=True,
        export_attributes=True,
        export_normals=False,
        export_vertex_color="ACTIVE",
        export_active_vertex_color_when_no_material=True,
    )
    obj.location.x = offset
    verts.clear()
    faces.clear()
    colors.clear()
    tags.clear()


sell()
save("sell", -2.12)
forge()
save("forge", 2.12)
for area in bpy.context.screen.areas:
    if area.type == "VIEW_3D":
        space = area.spaces.active
        space.shading.color_type = "VERTEX"
        space.region_3d.view_location = (0, 0, 1.37)
        space.region_3d.view_distance = 8
        space.region_3d.view_rotation = (0.095, 0.075, 0.628, 0.769)
bpy.ops.wm.save_as_mainfile(filepath=str(HERE / "stations.blend"), compress=True)
