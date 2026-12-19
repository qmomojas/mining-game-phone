import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "_shared"))
from stage import (
    V,
    atmosphere,
    bridge,
    choice,
    cos,
    crag,
    finish,
    iron,
    light,
    mat,
    oval,
    pick,
    rod,
    seed,
    sin,
    tau,
    u,
)

seed(71)
atmosphere((0.18, 0.103, 0.095), (0.52, 0.112, 0.043), 54)
basalt = mat("Char", (0.087, 0.064, 0.064), 0.24, 0.43, 3.5)
ash = mat("Scoria", (0.22, 0.105, 0.056), 0.21, 0.54, 5)
brass = mat("Oxide enamel", (0.86, 0.205, 0.022), 0.53, 0.3, -130)
fire = mat("Vent", (1, 0.18, 0.008), power=3)
tissue = mat("Vane", (1, 0.025, 0.005), power=0.51)
jade = mat("Chrome spinel", (0.006, 0.27, 0.23), 0.42, 0.23, -18, power=0.065)
ice = mat("Cleavage", (0.25, 1, 0.73), power=1.2)
# The haul ring spans a vertical shaft, hanging from four paired cables.
for i in range(100):
    t = i * tau / 100

    def rim(r, t, y):
        return (-3.4 + r * cos(t), y, 2.65 + r * sin(t))

    for r, y, w, m in [
        (7, 24, 0.44, iron),
        (6.38, 23.6, 0.074, fire),
        (7.64, 24, 0.14, iron),
        (7, 25, 0.44, iron),
    ]:
        rod(rim(r, t, y), rim(r, t + tau / 100, y), w, m, n=8)
    if i % 2 == 0:
        rod(rim(6.48, t, 23.4), rim(7.87, t, 23.4), 0.135, iron, n=6)
    if i % 10 == 0:
        rod(rim(7.16, t, 23.18), rim(7.68, t, 23.18), 0.086, ice)
for x in [-10, -8.6, 1.8, 3.2]:
    for j in [0, 0.23]:
        rod((x + j, 24, 5.5), (x + j, 24, 35), 0.085, iron)
bridge((-18, 18, -1), (16, 20, 1.35), fire)
for i in range(240):
    y = u(4, 53)
    x = choice([-1, 1]) * (0.59 * y + u(0.5, 8))
    if y > 37:
        x = u(-28, 28)
    r = u(0.45, 2.85)
    h = u(-4, 19)
    rod((x, y, -20), (x + 0.08 * h, y, h), r, basalt, r * 0.88, 6, False)
    crag(x + 0.08 * h, y, h, r, r, r * 0.59, basalt, 6)
    for k in range(7):
        crag(x, y, h - k * 2.3, r * 1.19, r * 1.18, 1.67, basalt, 7)
    if i % 5 == 0:
        light((x * 0.78, y, h - 3), (1, 0.109, 0.015), 980, 1.5)
for i in range(105):
    x, y = u(-5, 6), u(-1, 7)
    z = -0.8 + u(-0.25, 0.24) + 0.14 * abs(x)
    crag(x, y, z, 1.6, 1.65, 0.68, basalt)
for i in range(1150):
    x, y = u(-5, 5), u(1.6, 8)
    r = u(0, 1) ** 5 * 0.24 + 0.016
    crag(x, y, -0.13 + 0.14 * abs(x), r, r * 1.4, r * 0.89, choice([ash, basalt]), 6)
# Bipyramids split into two offset halves around a hot equator.
for x, y in [(-1.7, 3.5), (-2.95, 5.7), (2.9, 5.1), (-2.6, 7)]:
    for i in range(13):
        p = V((x + u(-0.53, 0.53), y + u(-0.55, 0.55), 0.05))
        h = u(0.23, 1.29)
        d = V((u(-0.56, 0.56), u(-0.3, 0.3), h))
        rod(p, p + d * 0.65, 0.04, jade, h * 0.165, 5, False)
        rod(p + d * 0.65, p + d * 0.68, h * 0.165, ice, h * 0.16, 5, False)
        rod(p + d * 0.68, p + d, h * 0.16, jade, 0.001, 5, False)
    light((x, y, 1.1), (0.03, 1, 0.68), 65, 0.52)
# Heat-fed fans grow on the exposed edge of the shelf.
for i in range(37):
    y = u(2.55, 8)
    x = choice([-1, 1]) * u(0.25, 0.62) * y
    h = u(0.31, 1.22)
    for j in range(11):
        a = (j - 5) * 0.21
        last = V((x, y, 0))
        for k in range(1, 7):
            t = k / 6
            p = V(
                (
                    x + h * t * sin(a) * 0.68 + 0.085 * t * sin(5 * t + a),
                    y + 0.13 * sin(4 * t + a),
                    h * t * cos(a) + 0.1,
                )
            )
            rod(
                last,
                p,
                h * 0.018 * (1.2 - t),
                tissue if k < 6 else fire,
                h * 0.018 * (1.1 - t),
                5,
            )
            if k == 6:
                oval(p, (0.014, 0.014, 0.032), fire, 6)
            last = p
    light((x, y, 0.49), (1, 0.057, 0.003), 19, 0.28)
for i in range(530):
    x, y, z = u(-9, 9), u(2, 22), u(-3, 7)
    rod((x, y, z), (x + 0.012, y, z + u(0.012, 0.069)), u(0.003, 0.014), fire, n=4)
light((-3, 29, 4), (1, 0.21, 0.02), 24000, 5)
light((0, 9, -4), (1, 0.08, 0.01), 7500, 3)
light((-1, 3, 5), (0.37, 0.54, 0.76), 520, 3)
finish(__file__, pick(1, brass, fire))
