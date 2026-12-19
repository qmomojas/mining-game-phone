"""Brine • tidal shelves and phototrophic bells."""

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
    light,
    mat,
    oval,
    pick,
    rod,
    seed,
    shore,
    sin,
    tau,
    u,
)

seed(381)
atmosphere((0.09, 0.23, 0.36), (0.042, 0.28, 0.48), 65)
stone = mat("Serpentinite", (0.066, 0.132, 0.155), 0.24, 0.29, 2.8)
water = mat("Brine", (0.016, 0.115, 0.13), 0.56, 0.12, -3)
shell = mat("Porcelain", (0.6, 0.74, 0.74), 0.38, 0.26, -100)
mint = mat("Bell rim", (0.015, 1, 0.68), power=2.3)
blue = mat("Bell tissue", (0.003, 0.21, 0.43), power=0.64)
gold = mat("Sun salt", (1, 0.39, 0.06), 0.55, 0.24, -22, power=0.14)
wick = mat("Filament", (1, 0.53, 0.1), power=1.68)
shore(stone, water, lambda y: sin(y * 0.45) * 1.45)
for side in [-1, 1]:
    for i in range(33):
        y = u(2, 54)
        x = side * (2 + 0.48 * y + u(0, 6))
        for j in range(8):
            crag(x, y, j * 3, min(6, y * 0.22 + 1.3) * u(0.65, 1.2), 4, 2.6, stone)
for y, r, dx in [(14, 8, -1.6), (25, 13, 4), (42, 19, -6)]:
    for i in range(32):
        t = i * 0.104
        crag(dx + r * cos(t), y, r * 0.83 * sin(t), u(1.4, 3.3), 3, 2.1, stone)
    light((dx, y + 4, 5), (0.035, 0.83, 1), 2400, 4)
for i in range(45):
    x, y = u(-14, 14), u(29, 45)
    crag(x, y, 0, 2, 3, u(1, 12), stone)
bridge((-12, 21, 2.5), (13, 25, 3.8), wick)
for i in range(62):
    y = u(4, 25)
    x = choice([-1, 1]) * (0.48 * y + u(0.12, 1.75))
    h = u(0.22, 1.18)
    if i == 0:
        x, y, h = -2.1, 3.8, 1.82
    for j in range(5):
        X, Y = x + u(-0.33, 0.33), y + u(-0.22, 0.22)
        H = h * u(0.42, 1.18)
        w = H * 0.22
        rod((X, Y, -0.45), (X, Y, H), 0.014, blue)
        for k in range(8):
            t = k * tau / 8
            rod(
                (X, Y, H),
                (X + w * cos(t), Y + w * sin(t), H - 0.13 * H),
                0.007,
                mint,
                0.003,
            )
            rod(
                (X + w * cos(t), Y + w * sin(t), H - 0.13 * H),
                (X + w * cos(t), Y + w * sin(t), H - u(0.2, 0.55) * H),
                0.003,
                mint,
                0.0006,
            )
        oval((X, Y, H - 0.083 * H), (w, w, 0.083 * H), blue, 16)
        rod((X, Y, H - 0.132 * H), (X, Y, H - 0.12 * H), w, mint, n=24)
    light((x, y, h * 0.61), (0.01, 0.95, 0.77), 13, 0.53)
for x, y in [(-1.34, 2.83), (2, 4), (-3, 8), (-1.7, 9), (-4, 13)]:
    for i in range(24):
        p = V((x + u(-0.45, 0.45), y + u(-0.31, 0.31), -0.28))
        q = p + V((u(-0.37, 0.37), u(-0.23, 0.23), u(0.42, 1.28)))
        r = u(0.035, 0.128)
        rod(p, q, r, gold, r * 0.68, 6, False)
        rod(q, q + (q - p) * 0.08, r * 0.68, wick, 0.001, 6, False)
    light((x, y, 0.73), (1, 0.35, 0.04), 29, 0.38)
light((-1, 3, 4), (0.4, 0.69, 1), 200, 2)
for i in range(620):
    x, y, z = u(-9, 9), u(2.6, 19), u(-0.1, 4.6)
    rod((x, y, z), (x, y, z + 0.012), u(0.003, 0.012), mint, n=4)
for i in range(950):
    y = u(2.6, 9)
    w = u(0.01, 0.096)
    crag(u(-2.6, 2.6), y, u(-0.22, 0.03), w, w, w * 0.77, stone, 6)
finish(__file__, pick(0, shell, mint))
