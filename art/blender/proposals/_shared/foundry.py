"""Parametric forge plates. Coordinates in mm, positive Y toward the spine."""

import os
from math import radians, tan, sin, cos, tau
import bpy as b
from mathutils import Vector as V

# Target sections (x, lower edge, spine), thickness, grind, finish, light.
DESIGNS = {
    "frost": (
        "弦月鎬",
        "霜林裂口",
        24,
        32,
        (0.48, 0.22, 0.085),
        (0.04, 0.83, 1),
        [
            (-263, -169, -167),
            (-231, -120, -92),
            (-198, -79, -46),
            (-158, -45, -10),
            (-125, -30, 10),
            (-95, -24, 24),
            (-51, -21, 33),
            (0, -26, 36),
            (60, -19, 31),
            (112, -32, 16),
            (155, -58, -16),
            (193, -99, -95),
        ],
    ),
    "brine": (
        "潮線鎬",
        "潮汐鹽廳",
        19,
        24,
        (0.71, 0.84, 0.89),
        (0.04, 1, 0.62),
        [
            (-267, -127, -124),
            (-228, -91, -66),
            (-196, -69, -34),
            (-158, -49, -9),
            (-125, -36, 7),
            (-95, -28, 18),
            (-55, -24, 27),
            (0, -28, 31),
            (62, -21, 26),
            (123, -34, 12),
            (178, -62, -9),
            (187, -38, -18),
        ],
    ),
    "caldera": (
        "退火鎬",
        "燼環豎井",
        32,
        38,
        (0.76, 0.13, 0.018),
        (1, 0.32, 0.025),
        [
            (-263, -109, -106),
            (-211, -73, -45),
            (-182, -55, -11),
            (-158, -42, 13),
            (-125, -30, 31),
            (-95, -25, 31),
            (-55, -25, 31),
            (0, -36, 31),
            (70, -24, 31),
            (109, -24, 31),
            (120, -43, 36),
            (177, -43, 36),
            (185, -37, 31),
        ],
    ),
}


def obj(name, parent, loc, data=None):
    o = b.data.objects.new(name, data)
    b.context.scene.collection.objects.link(o)
    o.parent = parent
    o.location = loc
    o.empty_display_size = 8
    return o


def surface(name, color, metal=0, rough=0.4, power=0, heat=None):
    m = b.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    p = t.nodes.get("Principled BSDF")
    for k, v in [
        ("Base Color", (*color, 1)),
        ("Metallic", metal),
        ("Roughness", rough),
        ("Emission Color", (*color, 1)),
        ("Emission Strength", power),
    ]:
        p.inputs[k].default_value = v

    def node(kind, x, y):
        n = t.nodes.new("ShaderNode" + kind)
        n.location = x, y
        return n

    if metal:
        uv = node("TexCoord", -1220, 300)
        mul = node("VectorMath", -1010, 300)
        mul.operation = "MULTIPLY"
        mul.inputs[1].default_value = (5, 95, 9)
        noise = node("TexNoise", -780, 300)
        noise.inputs["Scale"].default_value = 4
        bump = node("Bump", -270, 80)
        bump.inputs["Strength"].default_value = 0.32
        bump.inputs["Distance"].default_value = 0.32
        tint = node("MixRGB", -500, 410)
        tint.inputs[1].default_value = (*(c * 0.27 for c in color), 1)
        tint.inputs[2].default_value = (*(c * 1.45 for c in color), 1)
        for a, i, z, j in [
            (uv, 0, mul, 0),
            (mul, 0, noise, 0),
            (noise, 0, bump, "Height"),
            (bump, 0, p, "Normal"),
            (noise, 0, tint, 0),
            (tint, 0, p, "Base Color"),
        ]:
            t.links.new(a.outputs[i], z.inputs[j])
    if heat is not None:
        v = node("Value", -830, -270)
        v.name = v.label = "Temperature 0 - 1"
        v.outputs[0].default_value = heat
        ramp = node("ValToRGB", -530, -270)
        r = ramp.color_ramp
        r.elements[0].color = (0, 0, 0, 1)
        r.elements[1].color = (1, 0.83, 0.09, 1)
        r.elements.new(0.32).color = (0.15, 0.002, 0.001, 1)
        r.elements.new(0.7).color = (1, 0.12, 0.002, 1)
        t.links.new(v.outputs[0], ramp.inputs[0])
        t.links.new(ramp.outputs[0], p.inputs["Emission Color"])
        p.inputs["Emission Strength"].default_value = 3
    return m


def mesh(name, parent, verts, faces, m, bv=0):
    d = b.data.meshes.new(name)
    d.from_pydata(verts, [], faces)
    d.materials.append(m)
    o = obj(name, parent, (0, 0, 0), d)
    if bv:
        mod = o.modifiers.new("Radius", "BEVEL")
        mod.width = bv
        mod.segments = 3
        mod.harden_normals = True
        o.modifiers.new("Normals", "WEIGHTED_NORMAL")
    return o


def plate(parent, xy, z, h, m, bv=1, name="Plate"):
    n = len(xy)
    return mesh(
        name,
        parent,
        [(x, y, k) for k in (z - h / 2, z + h / 2) for x, y in xy],
        [tuple(reversed(range(n))), tuple(range(n, n * 2))]
        + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)],
        m,
        bv,
    )


def box(parent, x, y, z, w, h, d, m, bv=1):
    return plate(
        parent,
        [
            (x - w / 2, y - h / 2),
            (x + w / 2, y - h / 2),
            (x + w / 2, y + h / 2),
            (x - w / 2, y + h / 2),
        ],
        z,
        d,
        m,
        bv,
    )


def disk(parent, x, y, z, r, h, m, n=32, shaft=False):
    o = plate(
        parent,
        [(r * cos(tau * i / n), r * sin(tau * i / n)) for i in range(n)],
        0,
        h,
        m,
        min(h * 0.19, r * 0.11),
        "Collar" if shaft else "Hub",
    )
    o.location = x, y, z
    if shaft:
        o.rotation_euler.x = tau / 4
    return o


def line(parent, pts, z, width, m):
    d = b.data.curves.new("Inlay", "CURVE")
    d.dimensions = "3D"
    d.bevel_depth = width / 2
    d.bevel_resolution = 2
    d.materials.append(m)
    path = d.splines.new("POLY")
    path.points.add(len(pts) - 1)
    for p, (x, y) in zip(path.points, pts):
        p.co = x, y, z, 1
    return obj("Inlay", parent, (0, 0, 0), d)


def head(parent, sections, t, angle, steel, edge):
    # Same six vertices per section even on the unground blank. Keep XY limits.
    vs = []
    fs = []
    for x, lo, hi in sections:
        run = (
            min((hi - lo) * 0.68, (t / 2 - 1) / tan(radians(angle)))
            if angle
            else min(3, (hi - lo) * 0.5)
        )
        lip = 1 if angle else t / 2
        vs.extend(
            (x, y, z)
            for y, z in [
                (lo, -lip),
                (lo + run, -t / 2),
                (hi, -t / 2),
                (hi, t / 2),
                (lo + run, t / 2),
                (lo, lip),
            ]
        )
    for i in range(0, len(vs) - 6, 6):
        for j in range(6):
            k = (j + 1) % 6
            fs.append((i + j, i + k, i + k + 6, i + j + 6))
    fs.extend([tuple(reversed(range(6))), tuple(range(len(vs) - 6, len(vs)))])
    o = mesh("Player cut" if not angle else "Ground steel", parent, vs, fs, steel, 0.48)
    o.data.materials.append(edge)
    for p in list(o.data.polygons)[:-2]:
        p.material_index = int(p.index % 6 in (0, 4, 5))
    return o


def build(folder):
    b.ops.wm.read_factory_settings(use_empty=True)
    s = b.context.scene
    s.unit_settings.scale_length = 0.001
    s.world = b.data.worlds.new("Workshop")
    s.world.color = (0.28, 0.34, 0.43)
    s.render.engine = "CYCLES"
    s.cycles.samples = 7
    s.cycles.max_bounces = 1
    s.cycles.use_denoising = False
    s.render.resolution_x = 2240
    s.render.resolution_y = 1400
    s.render.resolution_percentage = int(os.getenv("PROOF", 100))
    b.context.preferences.filepaths.save_version = 0
    key = folder.name
    title, site, t, angle, paint, accent, target = DESIGNS[key]
    # Example wheel path removes one wedge of steel.
    actual = (
        target[:4]
        + [
            (-138, target[4][1] - 5, target[4][2] - 10),
            (-125, target[4][1], target[4][2] - 25),
            (-112, target[4][1] + 2, target[4][2] + 3),
        ]
        + target[5:]
    )
    steel = surface(
        "Billet / " + key,
        {
            "frost": (0.17, 0.21, 0.26),
            "caldera": (0.25, 0.15, 0.1),
            "brine": (0.13, 0.25, 0.29),
        }[key],
        0.82,
        0.42,
        heat=0,
    )
    hot = surface("Cut edge", (0.22, 0.11, 0.08), 0.72, 0.31, heat=0.62)
    bright = surface("Honed", (0.87, 0.91, 1), 0.38, 0.27, heat=0)
    trim = surface("Enamel", paint, 0.65, 0.28)
    black = surface("Oxide", (0.035, 0.049, 0.068), 0.75, 0.32)
    rubber = surface("Grip", (0.015, 0.021, 0.027), 0.12, 0.63)
    gold = surface("Pale brass", (0.84, 0.5, 0.19), 0.82, 0.25)
    lamp = surface("Phosphor", accent, 0.18, 0.22, 2)

    def ink(name, c):
        m = surface(name, c, power=1)
        tree = m.node_tree
        em = tree.nodes.new("ShaderNodeEmission")
        em.inputs[0].default_value = (*c, 1)
        tree.links.new(em.outputs[0], tree.nodes.get("Material Output").inputs[0])
        return m

    white = ink("Paper", (0.95, 1, 1))
    muted = ink("Caption", (0.45, 0.59, 0.7))
    cyan = ink("Spot", accent)
    rule = ink("Rule", (0.076, 0.119, 0.155))
    orange = ink("Error", (1, 0.29, 0.09))
    board = obj("Drawing", None, (0, 0, 0))
    box(
        board,
        800,
        -500,
        -155,
        2100,
        1510,
        6,
        surface("Charcoal", (0.004, 0.008, 0.014)),
    )
    cam = s.camera = obj(
        "Orthographic", None, (800, -500, 2000), b.data.cameras.new("Sheet")
    )
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 1600
    cam.data.clip_end = 5000
    for loc, power, size, color in [
        ((360, 50, 860), 8200000, 740, (0.76, 0.87, 1)),
        ((1500, -680, 620), 4900000, 460, (1, 0.81, 0.62)),
        ((800, -1350, 360), 3900000, 340, (0.6, 0.79, 1)),
    ]:
        d = b.data.lights.new("Strip", "AREA")
        d.shape = "RECTANGLE"
        d.size = size
        d.size_y = size * 0.42
        d.energy = power
        d.color = color
        o = obj("Softbox", None, loc, d)
        o.rotation_euler = (
            (V((800, -500, 0)) - o.location).to_track_quat("-Z", "Y").to_euler()
        )
    fonts = [
        b.data.fonts.load(
            os.getenv("CJK_DIR", "/usr/share/fonts/opentype/noto")
            + "/NotoSansCJK-"
            + f
            + ".ttc"
        )
        for f in ["Regular", "Bold"]
    ]
    labels = []

    def label(x, y, msg, size, m=white, bold=False):
        d = b.data.curves.new(msg, "FONT")
        d.font = fonts[int(bold)]
        d.body = msg
        d.size = size * 2.42
        d.materials.append(m)
        o = obj(msg, board, (x, -y, 310), d)
        o.visible_shadow = False
        o.visible_diffuse = False
        o.visible_glossy = False
        labels.append(o)

    def trace(pts, m=rule, width=1):
        o = line(board, [(x, -y) for x, y in pts], 300, width, m)
        o.visible_shadow = False
        o.visible_glossy = False

    label(52, 66, title + "   /   打造分解", 38, white, True)
    label(
        822,
        61,
        site + "     •     " + key.upper() + "     /     FORGE STUDY",
        21,
        cyan,
        True,
    )
    for y in [95, 941]:
        trace([(52, y), (1548, y)])
    for y in [388, 654]:
        trace([(52, y), (738, y)])
    trace([(775, 122), (775, 915)])
    for x, y, num, msg, sub in [
        (52, 146, "01", "鋼胚", f"目標輪廓   /   板厚 {t} mm"),
        (52, 437, "02", "切割輪廓後", "刃口餘熱   /   鎬背切偏"),
        (52, 704, "03", "開刃後", f"雙面研磨   /   斜角 {angle}°"),
        (822, 146, "04", "傳說完成品", "淬火後   /   保留原切口"),
    ]:
        label(x, y, num, 28, cyan, True)
        label(x + 58, y, msg, 27, white, True)
        label(x + 351, y, sub, 19, muted)
    label(
        52,
        979,
        "普通    /    素鋼          →          稀有    /    刻紋          →          超稀有    /    光帶          →          史詩    /    晶核          →          傳說    /    金飾",
        19,
        muted,
    )

    def mount(name, x, y, scale, tilt):
        o = obj(name, None, (x, -y, 0))
        o.scale = (scale,) * 3
        o.rotation_euler.x = radians(tilt)
        return o

    blank = mount("01 Stock", 435, 212, 0.92, -13)
    box(blank, -35, -66, 0, 490, 230, t, steel, 3)
    loop = [(x, y) for x, y, h in target] + [(x, h) for x, y, h in reversed(target)]
    for a, c in zip(loop, loop[1:] + loop[:1]):
        a = V(a)
        delta = V(c) - a
        count = max(1, round(delta.length / 12))
        for j in range(count):
            line(
                blank,
                [a + delta * j / count, a + delta * (j + 0.62) / count],
                t / 2 + 1,
                2.2,
                black,
            )
    cut = mount("02 Cut", 435, 490, 0.91, -15)
    head(cut, actual, t, 0, steel, hot)
    ground = mount("03 Grind", 435, 757, 0.96, -15)
    blade = head(ground, actual, t, angle, steel, bright)
    final = mount("04 Assembly", 1245, 280, 1.47, -12)
    final.rotation_euler.z = radians(-9)
    handle = obj("Grip module", final, (0, 0, 0))
    socket = obj("socket_head", handle, (0, 0, 0))
    legend = blade.copy()
    legend.name = "Legendary • same mesh"
    s.collection.objects.link(legend)
    legend.parent = socket
    coupler = obj("Clamp module", socket, (0, 0, 0))
    gem = obj("socket_gem", coupler, (0, 0, 34))
    etch = obj("socket_ornament_engraving", socket, (0, 0, t / 2 + 0.2))
    strip = obj("socket_ornament_light", socket, (0, 0, t / 2 + 1))
    crown = obj("socket_ornament_trim", coupler, (0, 0, 0))
    for y, r, h, m in [
        (-214, 17, 426, black),
        (-131, 20, 86, trim),
        (-190, 22, 12, bright),
        (-203, 23, 9, trim),
        (-402, 24, 17, trim),
        (-415, 20, 9, black),
        (-421, 16, 5, gold),
    ]:
        disk(handle, 0, y, 0, r, h, m, 32, True)
    for i in range(20):
        disk(handle, 0, -214 - 9.25 * i, 0, 22, 8.9, rubber, 24, True)
    for i in range(4):
        box(handle, 0, -111 - 16 * i, 19, 17, 11, 4, black)
        box(handle, 0, -111 - 16 * i, 22, 12, 5, 2, lamp)
    for y, r, h, m in [
        (-37, 29, 89, black),
        (-53, 32, 16, trim),
        (-68, 30, 9, bright),
        (-81, 27, 14, black),
        (-90, 24, 4, gold),
    ]:
        disk(coupler, 0, y, 0, r, h, m, 12, True)
    for sign in (-1, 1):
        a = sign
        poly = [
            (a * x, y) for x, y in [(26, -18), (74, -12), (94, 1), (72, 16), (25, 24)]
        ]
        plate(coupler, poly[::a], t / 2 + 3, 6, trim, 2)
        for x in [46, 68]:
            disk(coupler, a * x, 2, t / 2 + 7, 6, 3, black, 12)
            disk(coupler, a * x, 2, t / 2 + 10, 4.6, 4, bright, 6)
            disk(coupler, a * x, 2, t / 2 + 12, 2, 1, rubber, 6)
        if key == "frost":
            plate(
                coupler,
                [(a * x, y) for x, y in [(17, -78), (91, -8), (74, -9), (16, -55)]][
                    ::a
                ],
                6,
                13,
                trim,
                2,
            )
        for i in range(6):
            line(
                etch,
                [(a * (95 + i * 4), -2 - i), (a * (99 + i * 4), 5 - i)],
                0,
                1.5,
                black,
            )
        rail = [
            (x, lo + 0.53 * (hi - lo))
            for x, lo, hi in actual
            if a * x >= 95 and abs(x) < (120 if key == "caldera" else 230)
        ]
        line(etch, rail, 0, 5, black)
        line(strip, rail, 2, 2.7, lamp)
        line(crown, [(a * 32, 21), (a * 69, 14), (a * 87, 3)], t / 2 + 6, 2, gold)
    if key == "caldera":
        for i in range(5):
            box(coupler, 126 + i * 11, -3, 19, 8, 66, 8, black, 2)
            box(coupler, 126 + i * 11, -3, 24, 4, 62, 4, trim)
    for z, r, h, m, n in [
        (18, 41, 11, black, 8),
        (25, 38, 9, trim, 8),
        (30, 30, 5, bright, 32),
        (33, 26, 3, black, 32),
    ]:
        disk(coupler, 0, 0, z, r, h, m, n)
    for i in range(12):
        x, y = 33 * cos(tau * i / 12), 33 * sin(tau * i / 12)
        disk(crown, x, y, 30, 2.4, 2, gold, 6)
    disk(crown, 0, 0, 35, 23, 3, gold, 12)
    disk(gem, 0, 0, 3, 20, 5, black, 12)
    disk(gem, 0, 0, 6, 16, 5, lamp, 6)
    disk(gem, 0, 0, 9, 12, 3, trim, 6)
    disk(gem, 0, 0, 11, 8, 2, lamp, 6)
    # Drive cumulative tiers without changing the player's mesh.
    final["quality"] = 5
    final.id_properties_ui("quality").update(min=1, max=5)
    for tier, parent in enumerate([etch, strip, gem, crown], 2):
        parent["min_quality"] = tier
        for part in parent.children:
            for prop in ("hide_render", "hide_viewport"):
                driver = part.driver_add(prop).driver
                var = driver.variables.new()
                var.name = "quality"
                var.targets[0].id = final
                var.targets[0].data_path = '["quality"]'
                driver.expression = f"quality < {tier}"
    for x, y, txt, px, py in [
        (822, 526, "切偏缺口", 1059, 267),
        (1358, 515, "可換晶核", 1260, 294),
        (1358, 651, "鎖緊套環", 1242, 397),
        (828, 792, "防滑握柄", 1159, 746),
    ]:
        label(x, y, txt, 21, white, True)
        trace(
            [
                (x if x < 1000 else x + 112, y + 15),
                (x + 112 if x < 1000 else x - 22, y + 15),
                (px, py),
            ],
            cyan,
            1.3,
        )
    # Indexed fittings and edge wear on the grip.
    for side in [-1, 1]:
        for i in range(5):
            box(handle, side * 13, -113 - 14 * i, 16, 3, 10, 3, bright, 0.6)
        for i in range(3):
            disk(coupler, side * 19, -47 - 8 * i, 23, 2.6, 5, black, 6)
    for i in range(20):
        box(handle, 0, -214 - 9.25 * i, 22, 9, 5, 1, black, 0.45)
    for i in range(3):
        disk(handle, 0, -175 - 5 * i, 0, 21, 2, gold, 32, True)
    for o in labels:
        o.select_set(True)
    b.context.view_layer.objects.active = labels[0]
    b.ops.object.convert(target="MESH")
    out = folder.parents[3] / "docs/art-style/proposals" / key / "forge.png"
    s.render.filepath = b.path.relpath(str(out), start=str(folder))
    if not os.getenv("PROOF"):
        b.ops.wm.save_as_mainfile(
            filepath=str(folder / "forge.blend"), compress=True, relative_remap=False
        )
    s.render.filepath = os.getenv("PROOF_PATH", str(out))
    b.ops.render.render(write_still=True)
