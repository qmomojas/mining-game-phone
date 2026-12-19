"""Snowline • a daylight breach above a glacial adit."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "_shared"))
from stage import (
    V,
    b,
    s,
    cam,
    terrain,
    atmosphere,
    choice,
    cos,
    crag,
    finish,
    iron,
    light,
    loft,
    mat,
    oval,
    parts,
    pick,
    rod,
    seed,
    sin,
    tau,
    u,
)

seed(743)
cam.rotation_euler.x -= 0.104
atmosphere((0.064, 0.115, 0.285), (0.19, 0.32, 0.55), 47)
snow = mat("Snow", (0.83, 0.89, 0.99), 0, 0.71, -16)
stone = mat("Slate", (0.081, 0.096, 0.127), 0.1, 0.48, 4.5)
bark = mat("Cork", (0.071, 0.058, 0.063), 0.05, 0.61, 8)
ore = mat("Copper mica", (0.42, 0.115, 0.037), 0.48, 0.23, 12)
paint = mat("Bronze", (0.41, 0.23, 0.115), 0.61, 0.26, -120)
bud = mat("Catkin", (0.018, 0.86, 1), power=2.2)
lamp = mat("Beacon", (1, 0.39, 0.075), power=5)
# Deposit snow where the noisy slate surface faces the sky.
t = stone.node_tree


def shader(kind, x, y):
    n = t.nodes.new("ShaderNode" + kind)
    n.location = x, y
    return n


def connect(a, c):
    t.links.new(a, c)


geo = shader("NewGeometry", -1230, 770)
split = shader("SeparateXYZ", -1000, 780)
connect(geo.outputs["Normal"], split.inputs[0])
mask = shader("Math", -790, 780)
mask.operation = "ADD"
connect(split.outputs[2], mask.inputs[0])
connect(t.nodes.get("Noise Texture").outputs[0], mask.inputs[1])
ramp = shader("ValToRGB", -540, 790)
ramp.color_ramp.elements[0].position = 0.955
ramp.color_ramp.elements[1].position = 0.999
connect(mask.outputs[0], ramp.inputs[0])
coat = shader("MixRGB", -210, 680)
connect(ramp.outputs[0], coat.inputs[0])
connect(t.nodes.get("Color Ramp").outputs[0], coat.inputs[1])
coat.inputs[2].default_value = (0.52, 0.61, 0.72, 1)
connect(coat.outputs[0], t.nodes.get("Principled BSDF").inputs["Base Color"])

sun = b.data.lights.new("Rift", "SUN")
sun.energy = 4.5
sun.angle = 0.017
sun.color = (1, 0.86, 0.73)
o = b.data.objects.new("Rift", sun)
s.collection.objects.link(o)
o.rotation_euler = V((-0.27, 0.21, -1)).to_track_quat("-Z", "Y").to_euler()


# Snow drifts thicken at the edges of the footpath.
def ground(x, y):
    return (
        0.16 * terrain.fractal(V((x, y, 0.4)) * 0.6, 0.91, 2, 5)
        + 0.08 * abs(x + 0.6 * sin(y))
        - 0.025 * y
    )


vs, fs = parts.setdefault(("Gallery", snow, True, 0), ([], []))
for j in range(310):
    y = j * 0.1 - 1
    for i in range(181):
        x = (i - 90) * 0.1
        k = len(vs)
        vs.append((x, y, ground(x, y)))
        if i and j:
            fs.append((k - 182, k - 181, k, k - 1))
for side in [-1, 1]:
    for i in range(105):
        y = u(1.6, 29)
        x = side * (u(1.43, 5.4) + y * 0.092)
        w = u(0.23, 1.52)
        crag(x, y, ground(x, y), w, w * 1.38, w * u(0.46, 1.15), stone)
    for i in range(42):
        y = u(4, 34)
        crag(side * u(7.6, 11), y, u(0, 6), 3, 3, u(2, 6), stone)
for i in range(100):
    a = u(0, 3.14)
    r = u(5.3, 10)
    crag(-1 + r * cos(a), u(14, 20), r * sin(a), 2.45, 3, 2.25, stone)
for i in range(26):
    crag(u(-5, 5), u(23, 32), u(0.3, 7), 2, 3, 3, stone)


# Bent, frost-laden branches cast broken shadows across the approach.
def branch(p, d, r, order):
    a = p
    for j in range(4):
        q = a + d * 0.25 + V((u(-0.09, 0.09), u(-0.09, 0.09), u(-0.12, 0.06)))
        rod(a, q, r * (1 - j * 0.19), bark, r * (0.81 - j * 0.19), 6)
        if r > 0.032:
            h = V((0, 0, r * 0.62))
            rod(a + h, q + h, r * 0.77, snow, r * 0.55, 6)
        if order and j:
            t = u(0, tau)
            branch(
                q,
                d * 0.36 + V((cos(t), sin(t), u(-1, 0.88))) * d.length * 0.33,
                r * 0.46,
                order - 1,
            )
        a = q


for i in range(52):
    y = u(4, 32)
    x = choice([-1, 1]) * u(3.5, 7.7)
    r = u(0.14, 0.57)
    p = V((x, y, -0.6))
    d = V((u(-1.2, 1.2), u(-1, 1), u(11, 22)))
    rod(p, p + d, r, bark, r * 0.35)
    for j in range(9):
        t = u(0, tau)
        branch(
            p + d * u(0.18, 0.8),
            V((cos(t), sin(t), u(-0.33, 0.55))) * u(1.5, 4.1),
            r * 0.25,
            2 if y < 15 else 1,
        )
for i in range(210):
    y = u(2.4, 16)
    x = choice([-1, 1]) * u(1.4, 4.4)
    h = u(0.33, 1.16)
    branch(V((x, y, ground(x, y))), V((u(-0.4, 0.4), u(-0.4, 0.4), h)), 0.014, 1)
# Nested support frames and recessed guide lights mark the opening.
for y in [14, 17, 20]:
    for side in [-1, 1]:
        x = -1 + side * 2.04
        rod((x, y, -1), (x, y, 3.15), 0.145, iron, n=8)
        rod((x, y, 2.12), (x - side, y, 3.15), 0.095, iron, n=8)
        rod((x, y - 0.15, 1.42), (x, y - 0.15, 2), 0.043, lamp)
        light((x, y - 0.4, 1.8), (1, 0.29, 0.04), 97, 0.32)
    rod((-3.28, y, 3.15), (1.28, y, 3.15), 0.16, iron, n=8)
light((-1, 18, 1), (0.035, 0.55, 1), 1300, 1.4)
for x, y in [(-1.82, 3.36), (-2.45, 5.45), (2.66, 6.8)]:
    crag(x, y, 0.25, 0.8, 0.77, 0.62, stone)
    for j in range(32):
        p = V((x + u(-0.43, 0.43), y - 0.57 + u(-0.2, 0.2), 0.23))
        d = V((u(-0.5, 0.5), u(-0.27, 0.22), u(0.15, 0.69)))
        w = V((0.095, 0.045, 0.026))
        v = V((-0.026, 0.042, 0.013))
        loft(
            [
                [p + d * k + q * r for q in (w, v, -w, -v)]
                for k, r in [(0, 0.58), (0.76, 1), (1, 0.24)]
            ],
            ore,
        )
for i in range(41):
    y = u(2.67, 13)
    x = choice([-1, 1]) * u(1.41, 2.46)
    z = ground(x, y)
    for j in range(10):
        a = u(0, tau)
        p = V((x, y, z))
        d = V((cos(a) * 0.19, sin(a) * 0.19, u(0.18, 0.62)))
        rod(p, p + d, 0.009, bark, 0.004, 6)
        for k in range(4):
            oval(p + d * (1 - 0.068 * k), (0.017, 0.016, 0.025), bud, 6)
    if i % 3 == 0:
        light((x, y, z + 0.24), (0.015, 0.76, 1), 4, 0.21)
for i in range(870):
    x, y, z = u(-8, 8), u(1.8, 18), u(0.2, 6)
    rod((x, y, z), (x, y, z + 0.012), u(0.003, 0.014), snow, n=4)
# Thin canopy above the camera breaks the shaft of sunlight.
for j in range(31):
    p = V((u(0, 6), u(-1, 10), u(5, 8)))
    branch(p, V((u(-4, -1), u(-2, 2), u(-0.6, 0.45))), u(0.043, 0.189), 2)
for i in range(420):
    y = u(2.6, 12)
    x = choice([-1, 1]) * u(0.82, 2.9)
    w = u(0.012, 0.095)
    crag(x, y, ground(x, y), w, w, w * 0.66, stone, 6)
for x, y in [(-1.82, 3.36), (-2.45, 5.45)]:
    light((x + 0.38, y - 1.11, 1.41), (1, 0.26, 0.046), 67, 0.54)
# Broken bedding beneath the snow lip and wind-blown scree.
for side in [-1, 1]:
    for i in range(42):
        x = side * u(1.31, 2.23)
        y = u(2.05, 4.34)
        z = ground(x, y)
        r = u(0.16, 0.5)
        for j in range(4):
            crag(
                x + side * j * 0.049,
                y,
                z + 0.092 * j,
                r,
                r * 1.52,
                u(0.064, 0.15),
                stone,
                8,
            )
for i in range(1350):
    x = choice([-1, 1]) * u(0.52, 1.82)
    y = u(2.45, 7)
    w = u(0.004, 0.038)
    crag(x, y, ground(x, y), w, w * 1.73, w * 0.83, stone, 5)
# Wind-torn sedges with frost on the blade tips.
grass = mat("Winter sedge", (0.19, 0.115, 0.058), 0.12, 0.58, 34)
for i in range(77):
    x = choice([-1, 1]) * u(0.86, 2.25)
    y = u(2.54, 9.8)
    z = ground(x, y) - 0.05
    for j in range(19):
        a = u(0, tau)
        h = u(0.16, 0.55)
        p = V((x + 0.065 * sin(a), y + 0.065 * cos(a), z))
        for k in range(1, 5):
            f = k * 0.25
            q = V(
                (
                    x + (0.065 + h * f * f) * sin(a),
                    y + (0.065 + h * f * f) * cos(a),
                    z + h * (1.8 * f - f * f),
                )
            )
            rod(
                p,
                q,
                0.006 * (1.15 - f),
                snow if j % 4 == 0 else grass,
                0.006 * (1.03 - f),
                4,
            )
            p = q
# Weathered braces, exposed bolts and icicles around the tunnel crown.
ice = mat("Rime", (0.39, 0.61, 0.75), 0.33, 0.19, -28)
for x in [-3.04, 1.04]:
    for z in [0.36, 0.52, 1.18, 2.24, 2.9]:
        rod((x, 14, z), (x, 14, z + 0.086), 0.19, paint, n=8)
        rod((x, 13.82, z + 0.043), (x, 13.77, z + 0.043), 0.039, iron, n=6)
for i in range(44):
    x = u(-3.2, 1.27)
    rod(
        (x, 13.94, 3.13),
        (x + 0.024, 13.94, 3.13 - u(0.05, 0.56)),
        u(0.018, 0.063),
        ice,
        0.002,
        7,
    )
for i in range(4):
    a = V((-3.15, 13.82, 3 + 0.042 * i))
    for j in range(1, 25):
        f = j / 24
        q = V(
            (-3.15 + 4.36 * f, 13.82, 3 + 0.042 * i - sin(f * 3.14) * (0.19 + 0.08 * i))
        )
        rod(a, q, 0.018, iron)
        a = q
finish(__file__, pick(2, paint, bud))
