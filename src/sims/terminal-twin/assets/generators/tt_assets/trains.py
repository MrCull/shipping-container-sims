"""The trains (#564), each after a named machine. Measures: `V` published, `A` estimated from the machine's known shape.

- `loco-na`: EMD SD70ACe (North America). V: 22.63 m over couplers, 4.85 m high, cab 3.12 m wide, walkway 1.84 m above the rail,
  truck centres 14.58 m, truck wheelbase 4.14 m, wheels 1.067 m (thedieselshop.us, trainiax.net). Livery after Union Pacific.
- `loco-eu`: Vossloh Euro 4000 (Spain's class 335). V: 23.02 m over buffers, 2.85 m wide, 4.264 m high, bogie centres 14.6 m,
  bogie wheelbase 3.6 m, wheels 1.067 m (Railway Gazette, July 2006). Livery after Captrain Espana: white and lime.
- `wagon-flat`: a 60 ft container wagon on Y25 bogies (Sgns type), 19.64 m over buffers.
- `wagon-well`: one 40 ft well of an articulated set (Gunderson Maxi-Stack type), 16.2 m between shared trucks.
No photograph was read or copied.
"""
import math

from .rail_drawing import Drawing
from .rail_kit import Kit, Paint, Solid

# shared paints
BLACK = Paint('#17181a', 0.6, 0.0, 0.8)
FRAME = Paint('#2b2d2f', 0.62, 0.0, 1.0)
CAST = Paint('#33302d', 0.75, 0.15, 1.0)
WHEEL = Paint('#4a3a31', 0.7, 0.35, 0.9)
TREAD = Paint('#b9babb', 0.28, 1.0, 0.0)
STEEL = Paint('#85888a', 0.42, 0.75, 0.6)
RUBBER = Paint('#141516', 0.85, 0.0, 0.7)
WHITE = Paint('#dcdad3', 0.5, 0.0, 0.5)
LAMP = Paint('#f4f1e2', 0.12, 0.1, 0.0)
REDLAMP = Paint('#a3120f', 0.15, 0.0, 0.0)
CHROME = Paint('#c9ccce', 0.18, 1.0, 0.1)
MESH = Paint('#101112', 0.7, 0.2, 0.5)
SEAT = Paint('#23272d', 0.9, 0.0, 0.0)
CABIN = Paint('#8d9186', 0.8, 0.0, 0.0)
DESK = Paint('#2c3033', 0.7, 0.0, 0.0)
GLASS = Paint('#0d1417', 0.06, 0.0, 0.0)


def mirror_z(points):
    return [(x, y, -z) for x, y, z in points]


def wheelset(k, x, r, gauge_half, inner_axle=True):
    """Wheels turned from their real profile: flange inside, tread, dished plate and hub."""
    if not k.detail:
        for s in (-1, 1):
            k.cyl(r, 0.13, (x, r, s * gauge_half), WHEEL, 'z', 24, keep=True)
        return
    for s in (-1, 1):
        g = gauge_half * s
        prof = [(0.12, -0.1), (0.12, -0.06), (0.2, -0.045), (r - 0.1, -0.02), (r - 0.085, -0.055), (r + 0.026, -0.052), (r + 0.03, -0.03), (r + 0.004, -0.015)]
        out = [(r - 0.004, 0.075), (r - 0.075, 0.078), (r - 0.095, 0.03), (0.21, 0.055), (0.15, 0.1), (0.0001, 0.1)]
        flip = (lambda ps: ps) if s < 0 else (lambda ps: [(a, -b) for a, b in reversed(ps)])
        # Blender's lathe axis for 'z' points along the scene's -z... both ways are closed, so mirror by hand
        k.lathe(flip([(0.0001, -0.1)] + prof + out), (x, r, g), WHEEL, 'z', 40)
        if k.detail:
            k.tube_ring(r + 0.0015, 0.07, (x, r, g + s * 0.03), TREAD)
    if inner_axle:
        k.cyl(0.09, 2 * gauge_half, (x, r, 0), WHEEL, 'z', 12)


def bolt(k, p, r=0.022, h=0.02, paint=CAST, axis='z'):
    if k.detail:
        k.cyl(r, h, p, paint, axis, 6)


def grille(k, a0, y0, a1, y1, z, frame, slat, n, deep=0.05, tilt=0.6):
    """A framed louvre on the side at `z` (its outside faces away from 0)."""
    s = 1 if z > 0 else -1
    w, h = a1 - a0, y1 - y0
    k.box((w, h, 0.012), ((a0 + a1) / 2, (y0 + y1) / 2, z - s * deep), MESH)
    if not k.detail:
        return
    for i in range(n):
        k.box((w - 0.02, h / n * 0.95, 0.006), ((a0 + a1) / 2, y0 + (i + 0.5) * h / n, z - s * deep * 0.45), slat, (s * tilt, 0, 0))
    t = 0.035
    for a in (a0, a1):
        k.box((t, h + t, 0.03), (a, (y0 + y1) / 2, z), frame, bevel=0.006)
    for y in (y0, y1):
        k.box((w + t, t, 0.03), ((a0 + a1) / 2, y, z), frame, bevel=0.006)


def fan(k, x, y, z, r, paint, blades=8):
    """A roof fan: its ring, guard and blades."""
    k.lathe([(r + 0.1, 0.0), (r + 0.07, 0.17), (0.0001, 0.17)], (x, y, z), paint, 'y', 36)
    k.cyl(r, 0.02, (x, y + 0.168, z), MESH, 'y', 32)
    if not k.detail:
        return
    for i in range(blades):
        a = 2 * math.pi * i / blades
        with k.at((x, y + 0.19, z), (0, a, 0)):
            k.prism([(0.12, -0.05), (r * 0.94, -0.13), (r * 0.94, 0.12), (0.12, 0.05)], 0.01, (0, 0, 0), STEEL, 'y', r=(0.3, 0, 0))
    k.cyl(0.13, 0.05, (x, y + 0.2, z), FRAME, 'y', 14)
    for i in range(1, 6):
        n = 28
        k.tube([(x + math.cos(2 * math.pi * j / n) * r * i / 5, y + 0.225, z + math.sin(2 * math.pi * j / n) * r * i / 5) for j in range(n + 1)], 0.006, STEEL, 3)
    for i in range(4):
        a = math.pi * i / 4 + 0.2
        k.tube([(x - math.cos(a) * r, y + 0.225, z - math.sin(a) * r), (x + math.cos(a) * r, y + 0.225, z + math.sin(a) * r)], 0.01, STEEL, 4)


def hose(k, p, q, sag, paint=RUBBER, r=0.024):
    mid = tuple((a + b) / 2 for a, b in zip(p, q))
    k.tube([p, ((p[0] * 3 + mid[0]) / 4, (p[1] + mid[1]) / 2 - sag * 0.65, (p[2] + mid[2]) / 2), (mid[0], mid[1] - sag, mid[2]), ((q[0] * 3 + mid[0]) / 4, (q[1] + mid[1]) / 2 - sag * 0.65, (q[2] + mid[2]) / 2), q], r, paint, 7, 5)


# --------------------------------------------------------------------------------------------------- EMD SD70ACe

NA_GAUGE = 0.76
NA_TRUCK_X = 7.29
NA_R = 0.5335


def truck_na6(k):
    """The three-axle radial truck: cast side frames outside the wheels, coil springs over the end axles, brake cylinders."""
    axles = (-2.07, 0.0, 2.07)
    for a in axles:
        wheelset(k, a, NA_R, NA_GAUGE)
    r = NA_R
    for s in (-1, 1):
        z = s * 1.1
        upper = [(-2.72, r + 0.30), (-2.72, r + 0.12), (-2.42, r + 0.10), (-2.38, r + 0.2), (-1.78, r + 0.2), (-1.7, r + 0.04), (-1.3, r - 0.12), (-0.75, r - 0.12), (-0.38, r + 0.06), (-0.32, r + 0.2), (0.32, r + 0.2), (0.38, r + 0.06), (0.75, r - 0.12), (1.3, r - 0.12), (1.7, r + 0.04), (1.78, r + 0.2), (2.38, r + 0.2), (2.42, r + 0.10), (2.72, r + 0.12), (2.72, r + 0.30), (2.3, r + 0.42), (1.2, r + 0.36), (0.6, r + 0.44), (-0.6, r + 0.44), (-1.2, r + 0.36), (-2.3, r + 0.42)]
        k.prism(upper, 0.17, (0, 0, z), CAST, bevel=0.028, keep=True)
        for a in axles:
            # bearing housing between its guides
            k.box((0.36, 0.34, 0.2), (a, r - 0.01, s * 1.13), CAST, bevel=0.04)
            k.cyl(0.135, 0.1, (a, r, s * 1.26), CAST, 'z', 20, bevel=0.015)
            k.cyl(0.085, 0.03, (a, r, s * 1.32), STEEL, 'z', 14)
            for i in range(3):
                t = 2 * math.pi * i / 3 + 0.5
                bolt(k, (a + math.cos(t) * 0.1, r + math.sin(t) * 0.1, s * 1.315))
            for e in (-1, 1):
                k.box((0.07, 0.36, 0.2), (a + e * 0.225, r - 0.03, s * 1.1), CAST, bevel=0.015)
                k.spring(0.085, 0.24, (a + e * 0.42, r - 0.02 if a else r - 0.04, s * 1.24), Paint('#4b4742', 0.6, 0.3, 0.8), 4, 0.019)
            k.box((0.5, 0.05, 0.16), (a, r - 0.2, s * 1.1), CAST, bevel=0.01)
        for a in (-1.03, 1.03):
            k.cyl(0.115, 0.3, (a, r + 0.12, s * 1.28), FRAME, 'x', 18, bevel=0.02)
            k.cyl(0.03, 0.34, (a + 0.28, r + 0.1, s * 1.27), STEEL, 'x', 8)
            k.box((0.09, 0.3, 0.1), (a + 0.42, r - 0.02, s * 0.98), CAST, bevel=0.015)
        k.box((0.62, 0.12, 0.3), (0, r + 0.5, s * 0.98), CAST, bevel=0.03)
        k.cyl(0.15, 0.13, (0, r + 0.62, s * 0.95), RUBBER, 'y', 16)
        # yaw damper and sand pipes
        k.tube([(-0.55, r + 0.52, s * 1.27), (0.95, r + 0.52, s * 1.27)], 0.032, STEEL, 8)
        k.tube([(-0.9, r + 0.52, s * 1.27), (-0.1, r + 0.52, s * 1.27)], 0.055, FRAME, 10)
        for e in (-1, 1):
            k.tube([(e * 2.55, r + 0.35, s * 1.0), (e * 2.72, r - 0.05, s * 0.88), (e * 2.62, 0.1, s * 0.78)], 0.02, RUBBER, 6, 4)
            k.box((0.1, 0.34, 0.12), (e * 2.62 - e * 0.02, r - 0.02, s * 0.8), CAST, bevel=0.02)
    k.box((4.9, 0.3, 1.5), (0, r + 0.12, 0), FRAME)
    for a in axles:
        k.cyl(0.36, 0.9, (a + 0.45, r + 0.02, 0), FRAME, 'z', 16)


def coupler_na(k, x, e):
    """Type E knuckle coupler: shank out of the draft gear box at `x`, pulling face 0.52 m on."""
    k.box((0.3, 0.42, 0.6), (x + e * 0.05, 0.86, 0), FRAME, bevel=0.03)
    k.box((0.42, 0.17, 0.15), (x + e * 0.27, 0.86, 0), CAST, bevel=0.03)
    head = [(0.0, -0.13), (0.1, -0.17), (0.2, -0.2), (0.27, -0.19), (0.2, -0.06), (0.17, 0.02), (0.2, 0.09), (0.26, 0.13), (0.24, 0.2), (0.12, 0.2), (0.0, 0.13)]
    with k.at((x + e * 0.42, 0.86, 0), (0, 0 if e > 0 else math.pi, 0)):
        k.prism(head, 0.29, (0, 0, 0), CAST, 'y', bevel=0.02, keep=True)
        k.prism([(0.16, 0.1), (0.3, 0.12), (0.34, 0.04), (0.33, -0.06), (0.25, -0.09), (0.2, -0.02)], 0.25, (0, 0, 0), Paint('#5a4e45', 0.5, 0.5, 0.6), 'y', bevel=0.02, keep=True)
        k.cyl(0.025, 0.36, (0.2, 0, 0.12), STEEL, 'y', 8)


NA_SIDE = (-11.4, 11.4, 0.0, 4.95)
YELLOW, GREY, RED = '#f0a91a', '#868d91', '#a9201b'


def sd70_side(flip):
    """`flip`: the side seen from -z, where the front is on the left."""
    d = Drawing((NA_SIDE[0], NA_SIDE[1], NA_SIDE[2], NA_SIDE[3]))
    f = -1 if flip else 1
    # grey roof with a red line under it, stepping up at the cab
    d.fill(-11.4, 4.12, 11.4, 4.95, GREY)
    d.fill(-11.4, 4.05, 11.4, 4.12, RED)
    d.fill(f * 5.95, 4.12, f * 8.6, 4.95, YELLOW)
    d.fill(f * 5.95, 4.5, f * 8.6, 4.95, GREY)
    d.fill(f * 5.95, 4.44, f * 8.6, 4.5, RED)
    # the hood: name, seams of the upper panels
    d.text('UNION PACIFIC', f * -2.2, 3.71, 0.42, RED, outline='#1c1a18', stretch=1.05)
    for a in (-9.35, -5.15, -3.2, -1.2, 0.8, 2.55):
        d.seam([(f * a, 1.9), (f * a, 4.7)])
    d.seam([(-9.4, 3.42), (6.0, 3.42)] if not flip else [(9.4, 3.42), (-6.0, 3.42)])
    d.bolts(f * -9.3, 3.47, f * 5.9, 3.47, 0.14)
    # cab side: number, seams, notices
    d.text('8456', f * 7.15, 2.72, 0.36, RED, outline='#1c1a18')
    d.seam([(f * 6.05, 2.2), (f * 8.3, 2.2)])
    for a in (6.12, 8.28):
        d.bolts(f * a, 2.0, f * a, 4.3, 0.14)
    d.text('SD70ACe', f * 7.15, 2.36, 0.08, '#1c1a18')
    for a in (3.0, 4.4):
        d.door(min(f * a, f * (a + 1.25)), 2.0, max(f * a, f * (a + 1.25)), 3.3, 3)
    d.fill(f * 5.5 - 0.1, 2.6, f * 5.5 + 0.1, 2.8, '#d8d4c8')
    d.text('DANGER', f * 5.5, 2.75, 0.035, '#b01c16')
    # sill
    d.fill(-11.4, 1.42, 11.4, 1.86, GREY)
    d.fill(-11.4, 1.60, 11.4, 1.66, RED)
    for i in range(-7, 8):
        d.fill(i * 1.45 - 0.3, 1.47, i * 1.45 + 0.3, 1.56, '#e9e6da')
    d.text('UP 8456', f * 9.0, 1.75, 0.07, '#1c1a18')
    return d.layer()


def sd70_end(front):
    d = Drawing((-1.7, 1.7, 0.0, 4.95))
    if front:
        d.fill(-1.7, 3.02, 1.7, 3.09, RED)
        d.fill(-1.7, 4.44, 1.7, 4.5, RED)
        d.fill(-1.7, 4.5, 1.7, 4.95, GREY)
        # the winged shield, simplified
        d.poly([(-1.25, 2.62), (-0.3, 2.44), (0.3, 2.44), (1.25, 2.62), (1.2, 2.72), (0.35, 2.66), (-0.35, 2.66), (-1.2, 2.72)], '#e8e4d8')
        d.poly([(-0.27, 2.78), (0.27, 2.78), (0.25, 2.42), (0.0, 2.22), (-0.25, 2.42)], '#1d3a7a')
        d.poly([(-0.21, 2.6), (0.21, 2.6), (0.2, 2.43), (0.0, 2.28), (-0.2, 2.43)], '#e8e4d8')
        for i in range(-2, 3):
            d.fill(i * 0.08 - 0.02, 2.33 + abs(i) * 0.03, i * 0.08 + 0.02, 2.6, '#a9201b')
        d.bolts(-1.2, 1.95, 1.2, 1.95, 0.14)
    else:
        d.fill(-1.7, 4.12, 1.7, 4.95, GREY)
        d.fill(-1.7, 4.05, 1.7, 4.12, RED)
        d.door(-0.75, 2.1, -0.08, 3.3, 3)
        d.door(0.08, 2.1, 0.75, 3.3, 3)
        d.text('8456', 0, 3.62, 0.2, RED)
    d.fill(-1.7, 1.42, 1.7, 1.86, GREY)
    return d.layer()


def handrail(k, points, stand, paint=WHITE, r=0.019):
    """A rail through `points` on stanchions down to `stand` (y) at each point."""
    k.tube(points, r, paint, 6)
    for x, y, z in points:
        k.tube([(x, stand, z), (x, y, z)], r * 0.95, paint, 6)
        k.box((0.09, 0.02, 0.07), (x, stand + 0.01, z), paint)


def loco_na(k, glass):
    """Front at +x, middle at x 0, rail top at y 0."""
    yellow = Paint(YELLOW, 0.36, 0.0, 0.55, livery=1.0)
    plain = Paint(YELLOW, 0.4, 0.0, 0.55)
    grey = Paint(GREY, 0.45, 0.0, 0.8, livery=1.0)
    roof = Paint('#7c8387', 0.55, 0.0, 0.9)
    deck = 1.84
    # --- frame, walkways, ends
    k.box((21.0, 0.4, 3.06), (0, 1.62, 0), grey, bevel=0.012, keep=True)
    k.box((18.6, 0.42, 1.1), (0, 1.25, 0), FRAME, keep=True)
    k.box((21.0, 0.025, 3.1), (0, deck, 0), Paint('#565b5e', 0.9, 0.1, 1.0))
    for s in (-1, 1):
        for i in range(14):
            k.box((0.03, 0.3, 0.02), (-9.1 + i * 1.4, 1.6, s * 1.54), FRAME)
    for e in (-1, 1):
        # end plate, step wells with their treads, plough
        k.box((0.09, 1.0, 3.04), (e * 10.5, 1.32, 0), grey, bevel=0.012, keep=True)
        k.box((0.35, 0.09, 2.3), (e * 10.66, 1.72, 0), FRAME, bevel=0.015)  # anticlimber
        for j in range(3):
            k.box((0.34, 0.018, 2.26), (e * 10.67, 1.68 + j * 0.045, 0), FRAME)
        for s in (-1, 1):
            for dx in (0.0, 0.72):
                k.prism([(0, 0.36), (0.03, 0.36), (0.03, 1.8), (0, 1.8)], 0.44, (e * (9.74 + dx) - 0.015, 0, s * 1.32), grey if dx == 0 else FRAME)
            k.box((0.72, 1.42, 0.025), (e * 10.1, 1.1, s * 1.1), FRAME)
            for j in range(4):
                k.box((0.7, 0.025, 0.4), (e * 10.1, 0.42 + j * 0.36, s * 1.31), Paint('#6b6f70', 0.8, 0.3, 0.8), keep=True)
                k.box((0.7, 0.05, 0.02), (e * 10.1, 0.41 + j * 0.36, s * 1.515), WHITE)
        k.prism([(0, 0.14), (0.1, 0.12), (0.42, 0.2), (0.16, 0.62), (0.05, 0.95), (0, 0.95)], 2.62, (e * 10.55, 0, 0), FRAME, r=(0, 0 if e > 0 else math.pi, 0), bevel=0.012, keep=True)
        coupler_na(k, e * 10.55, e)
        # hoses, cut lever, sockets
        for s in (-1, 1):
            for j in range(3):
                z = s * (0.5 + j * 0.1)
                k.tube([(e * 10.56, 1.16, z), (e * 10.76, 1.1, z), (e * 10.84, 0.8, z * 1.02), (e * 10.8, 0.52, z)], 0.021, RUBBER, 6, 5)
                k.cyl(0.03, 0.06, (e * 10.8, 0.5, z), STEEL, 'y', 8)
            k.box((0.1, 0.16, 0.2), (e * 10.6, 1.42, s * 0.55), FRAME, bevel=0.02)
        k.tube([(e * 10.62, 1.12, -1.45), (e * 10.66, 1.12, -0.3), (e * 10.9, 1.08, -0.06), (e * 10.9, 1.08, 0.06), (e * 10.66, 1.12, 0.3), (e * 10.62, 1.12, 1.45)], 0.016, STEEL, 6)
        k.tube([(e * 10.56, 1.3, 0.38), (e * 10.8, 0.9, 0.36), (e * 11.02, 0.62, 0.12)], 0.028, RUBBER, 7, 6)
    # --- cab: nose and cab, each cut to its side, front and plan shape
    cab = Solid([(5.95, deck), (8.36, deck), (8.36, 3.42), (8.12, 4.36), (7.95, 4.62), (7.6, 4.74), (6.2, 4.76), (5.95, 4.7)], 3.2, 'z')
    cab.and_([(-1.555, 1.0), (1.555, 1.0), (1.555, 4.22), (1.40, 4.52), (0.95, 4.70), (0.45, 4.77), (-0.45, 4.77), (-0.95, 4.70), (-1.40, 4.52), (-1.555, 4.22)], 6, 'x', (7, 0, 0))
    inner = Solid([(6.05, 2.25), (8.27, 2.25), (8.27, 3.42), (8.04, 4.33), (7.8, 4.5), (6.05, 4.52)], 2.94, 'z')
    cab.minus(inner)
    # windscreen: two panes with a post; the corner is cut across
    for z0, z1 in ((-1.36, -0.07), (0.07, 1.36)):
        cab.cut([(z0, 3.48), (z1, 3.48), (z1 if z1 < 1 else z1 - 0.12, 4.20), (z0 if z0 > -1 else z0 + 0.12, 4.20)], 1.2, 'x', (8.3, 0, 0))
    for x0, x1 in ((6.38, 7.02), (7.1, 7.74)):
        cab.cut([(x0, 3.36), (x1, 3.36), (x1, 4.10), (x0, 4.10)], 4, 'z')
    cab.round(0.045, 2)
    k.solid(cab.done(), yellow)
    nose = Solid([(8.2, deck), (9.98, deck), (9.98, 2.72), (9.72, 3.22), (9.5, 3.32), (8.2, 3.5)], 3.0, 'z')
    nose.and_([(8.0, -1.48), (9.2, -1.48), (9.72, -1.12), (10.0, -0.72), (10.0, 0.72), (9.72, 1.12), (9.2, 1.48), (8.0, 1.48)], 8, 'y')
    nose.and_([(-1.48, 1.0), (1.48, 1.0), (1.48, 3.05), (1.30, 3.36), (1.1, 3.6), (-1.1, 3.6), (-1.30, 3.36), (-1.48, 3.05)], 6, 'x', (9, 0, 0))
    nose.cut_box((0.09, 0.32, 0.56), (9.98, 2.98, 0))
    nose.round(0.06, 2)
    k.solid(nose.done(), yellow)
    # nose door with its window, headlight, number boards
    k.box((0.03, 1.22, 0.62), (9.44, 2.42, 1.31), plain, (0, -0.6, 0), bevel=0.012)
    k.box((0.03, 0.1, 0.05), (9.6, 2.42, 1.23), STEEL, (0, -0.6, 0))
    k.box((0.05, 0.24, 0.5), (9.86, 3.0, 0), CHROME, (0, 0, 0.35), bevel=0.02)
    for s in (-1, 1):
        k.cyl(0.095, 0.05, (9.9, 3.0, s * 0.125), LAMP, 'x', 20)
        k.box((0.16, 0.24, 0.62), (8.17, 4.42, s * 0.62), BLACK, (0, 0, 0.3), bevel=0.025)
        k.box((0.02, 0.17, 0.54), (8.262, 4.44, s * 0.62), WHITE, (0, 0, 0.3))
        k.cyl(0.085, 0.09, (10.6, 1.98, s * 0.98), FRAME, 'x', 16)
        k.cyl(0.07, 0.03, (10.655, 1.98, s * 0.98), LAMP, 'x', 16)
        k.cyl(0.085, 0.09, (-10.6, 1.98, s * 0.98), FRAME, 'x', 16)
        k.cyl(0.07, 0.03, (-10.655, 1.98, s * 0.98), LAMP, 'x', 16)
        # wipers
        k.tube([(8.33, 3.5, s * 0.72), (8.22, 3.98, s * 0.42)], 0.012, BLACK, 5)
        k.box((0.02, 0.5, 0.025), (8.235, 3.93, s * 0.42), RUBBER, (0, 0, 0.25))
        # window glass, frames, armrest, mirror, sunshade
        glass.box((0.02, 0.8, 1.3), (8.2, 3.85, s * 0.71), GLASS, (0, 0, 0.25), keep=True)
        glass.box((1.42, 0.8, 0.02), (7.06, 3.73, s * 1.505), GLASS, keep=True)
        for x in (6.38, 7.06, 7.74):
            k.box((0.045, 0.8, 0.05), (x, 3.73, s * 1.55), BLACK, bevel=0.01)
        for y in (3.35, 4.11):
            k.box((1.42, 0.045, 0.05), (7.06, y, s * 1.55), BLACK, bevel=0.01)
        k.box((1.5, 0.05, 0.12), (7.06, 3.29, s * 1.6), RUBBER, bevel=0.015)
        k.box((1.6, 0.03, 0.2), (7.06, 4.22, s * 1.62), roof, (s * 0.35, 0, 0))
        k.box((0.02, 0.34, 0.16), (7.92, 3.72, s * 1.68), BLACK, (0, s * 0.3, 0), bevel=0.008)
        k.tube([(7.86, 3.72, s * 1.55), (7.92, 3.72, s * 1.66)], 0.012, BLACK, 5)
        # grab rails at the nose
        k.tube([(8.55, 2.0, s * 1.54), (8.55, 3.1, s * 1.54)], 0.017, WHITE, 6)
        # cab: seat and desk
        k.box((0.5, 0.12, 0.5), (6.75, 2.95, s * 0.9), SEAT, bevel=0.04)
        k.box((0.12, 0.75, 0.48), (6.5, 3.35, s * 0.9), SEAT, (0, 0, 0.12), bevel=0.05)
        k.box((0.45, 0.35, 1.0), (7.7, 3.2, s * 0.85), DESK, (0, 0, 0.3), bevel=0.04)
    k.box((0.03, 2.2, 2.9), (6.07, 3.4, 0), CABIN)
    k.box((2.2, 0.03, 2.9), (7.1, 2.27, 0), CABIN)
    # --- inverter cabinet and dynamic brake behind the cab
    k.prism([(-1.5, deck), (0.93, deck), (0.93, 3.42), (-1.5, 3.3)], 1.9, (4.9, 0, 0), yellow, 'x', bevel=0.02, keep=True)
    db = Solid([(-0.945, 3.4), (0.945, 3.4), (0.945, 3.45), (1.36, 3.82), (1.36, 4.42), (1.05, 4.72), (-1.05, 4.72), (-1.36, 4.42), (-1.36, 3.82), (-0.945, 3.45)], 3.2, 'x', (4.35, 0, 0))
    for s in (-1, 1):
        db.cut_box((2.5, 0.46, 0.14), (4.4, 4.11, s * 1.36))
    db.round(0.025, 1)
    k.solid(db.done(), grey)
    for s in (-1, 1):
        grille(k, 3.17, 3.9, 5.63, 4.32, s * 1.355, grey, roof, 9)
    # --- engine hood
    hood = Solid([(-0.93, deck), (0.93, deck), (0.93, 4.22), (0.70, 4.46), (-0.70, 4.46), (-0.93, 4.22)], 12.2, 'x', (-3.3, 0, 0))
    hood.round(0.03, 2)
    k.solid(hood.done(), yellow)
    k.box((1.9, 0.12, 1.3), (1.75, 4.5, 0), roof, bevel=0.03)  # air intake hatch
    for s in (-1, 1):
        grille(k, 0.95, 3.55, 2.45, 4.12, s * 0.945, plain, roof, 10, 0.03)
        for i in range(8):
            x = -4.68 + i * 0.94
            k.box((0.86, 1.36, 0.022), (x, 2.66, s * 0.942), plain, bevel=0.008)
            for y in (2.2, 2.66, 3.12):
                k.cyl(0.016, 0.12, (x - 0.42, y, s * 0.958), STEEL, 'y', 6)
            k.tube([(x + 0.33, 2.55, s * 0.955), (x + 0.33, 2.55, s * 0.985), (x + 0.33, 2.78, s * 0.985), (x + 0.33, 2.78, s * 0.955)], 0.011, STEEL, 5)
            if k.detail and i in (1, 2, 5, 6):
                for j in range(7):
                    k.box((0.56, 0.028, 0.03), (x - 0.04, 2.9 + j * 0.05, s * 0.958), plain, (s * 0.6, 0, 0))
    # exhaust silencer and stack, lifting eyes, hatches
    k.box((2.3, 0.16, 1.1), (-1.0, 4.52, 0), roof, bevel=0.03)
    k.box((0.95, 0.2, 0.5), (-1.0, 4.66, 0), Paint('#4d4641', 0.8, 0.3, 1.0), bevel=0.02)
    k.box((0.85, 0.02, 0.4), (-1.0, 4.765, 0), BLACK)
    for x in (-4.3, -2.7, 0.6):
        for s in (-1, 1):
            k.tube([(x - 0.07, 4.44, s * 0.62), (x - 0.05, 4.56, s * 0.62), (x + 0.05, 4.56, s * 0.62), (x + 0.07, 4.44, s * 0.62)], 0.014, STEEL, 5)
    for x in (-3.4, 0.45):
        k.box((1.2, 0.05, 1.1), (x, 4.48, 0), roof, bevel=0.012)
    # --- flared radiators
    rad = Solid([(-0.945, 3.56), (0.945, 3.56), (0.945, 3.62), (1.53, 4.18), (1.53, 4.52), (1.2, 4.74), (-1.2, 4.74), (-1.53, 4.52), (-1.53, 4.18), (-0.945, 3.62)], 4.1, 'x', (-7.25, 0, 0))
    for s in (-1, 1):
        rad.cut_box((3.8, 0.5, 0.16), (-7.25, 3.9 + 0.01, s * 1.235), (s * 0.82, 0, 0))
    rad.round(0.025, 1)
    k.solid(rad.done(), grey)
    for s in (-1, 1):
        with k.at((-7.25, 3.91, s * 1.22), (s * 0.82, 0, 0)):
            k.box((3.8, 0.5, 0.02), (0, 0, -s * 0.02), MESH)
            if k.detail:
                for i in range(12):
                    k.box((3.78, 0.03, 0.012), (0, -0.23 + i * 0.042, s * 0.012), roof, (s * 0.7, 0, 0))
                for i in range(5):
                    k.box((0.04, 0.52, 0.035), (-1.9 + i * 0.95, 0, s * 0.02), roof)
        for i in range(4):
            k.box((0.9, 1.1, 0.02), (-8.75 + i * 1.0, 2.6, s * 0.942), plain, bevel=0.008)
            k.tube([(-8.4 + i * 1.0, 2.5, s * 0.955), (-8.4 + i * 1.0, 2.5, s * 0.985), (-8.4 + i * 1.0, 2.75, s * 0.985), (-8.4 + i * 1.0, 2.75, s * 0.955)], 0.011, STEEL, 5)
    for x in (-8.15, -6.35):
        fan(k, x, 4.72, 0, 0.66, roof)
    fan(k, 4.4, 4.68, 0, 0.6, roof)
    # rear: hood end, headlight, ladder rungs
    k.box((0.14, 0.26, 0.56), (-9.42, 4.3, 0), BLACK, bevel=0.03)
    for s in (-1, 1):
        k.cyl(0.095, 0.05, (-9.49, 4.3, s * 0.125), LAMP, 'x', 20)
        for j in range(5):
            k.tube([(-9.41, 2.2 + j * 0.36, s * 0.62), (-9.48, 2.2 + j * 0.36, s * 0.62), (-9.48, 2.2 + j * 0.36, s * 0.88), (-9.41, 2.2 + j * 0.36, s * 0.88)], 0.012, WHITE, 5)
    # horns, antenna, bell
    k.box((0.5, 0.03, 0.3), (6.9, 4.79, 0), roof)
    for i, z in enumerate((-0.26, -0.13, 0.0, 0.13, 0.26)):
        ln = 0.42 - 0.05 * abs(i - 2)
        k.cyl(0.028, ln, (3.0 - ln / 2, 4.95, z), STEEL, 'x', 10, 0.07 if i % 2 else 0.062)
    k.box((0.1, 0.22, 0.7), (2.8, 4.84, 0), FRAME)
    k.cyl(0.11, 0.05, (7.3, 4.83, 0.3), WHITE, 'y', 14)
    k.box((0.3, 0.09, 0.3), (6.6, 4.83, -0.35), WHITE, bevel=0.02)
    # --- handrails along the walkways and across the ends
    for s in (-1, 1):
        z = s * 1.5
        xs = [-9.7, -8.2, -6.7, -5.2, -3.7, -2.2, -0.7, 0.8, 2.3, 3.7]
        k.tube([(-9.72, 1.0, z), (-9.72, 2.86, z)], 0.019, WHITE, 6)
        handrail(k, [(x, 2.92, z) for x in xs], deck)
        k.tube([(3.7, 2.92, z), (3.82, 2.8, z), (3.84, deck, z)], 0.018, WHITE, 6, 3)
        for e in (-1, 1):
            k.tube([(e * 10.52, 0.9, z), (e * 10.52, 2.75, z), (e * 10.5, 2.86, s * 1.42)], 0.019, WHITE, 6)
            handrail(k, [(e * 10.5, 2.86, s * 1.42), (e * 10.5, 2.86, s * 0.95), (e * 10.5, 2.86, s * 0.42)], deck)
            k.tube([(e * 10.5, 2.35, s * 1.42), (e * 10.5, 2.35, s * 0.42)], 0.013, WHITE, 5)
        k.tube([(9.72, 1.0, z), (9.72, 2.5, z), (9.4, 2.7, s * 1.5)], 0.019, WHITE, 6)
        # --- under the walkway: tank, air reservoirs, filters, boxes
        k.cyl(0.2, 3.4 if s > 0 else 2.6, (-0.6, 1.22, s * 1.22), Paint('#6d7376', 0.5, 0.1, 0.9), 'x', 22, bevel=0.05)
        for x in (-1.9, -0.6, 0.6):
            k.box((0.05, 0.44, 0.06), (x, 1.24, s * 1.42), FRAME)
        k.box((1.1, 0.42, 0.42), (2.6, 1.2, s * 1.18), FRAME, bevel=0.03)
        k.box((0.7, 0.36, 0.4), (-3.2, 1.22, s * 1.2), FRAME, bevel=0.03)
        for x in (2.35, 2.85):
            k.cyl(0.09, 0.34, (x, 1.12, s * 1.44), STEEL, 'y', 14, bevel=0.02)
        k.tube([(-8.8, 1.36, s * 1.3), (-4.2, 1.36, s * 1.36), (3.6, 1.36, s * 1.36), (8.8, 1.36, s * 1.3)], 0.022, FRAME, 6)
        k.box((0.03, 0.22, 0.22), (1.5, 0.75, s * 1.5), Paint('#a9201b', 0.4, 0, 0.3), (0, math.pi / 2, 0))
        k.cyl(0.07, 0.08, (0.9, 0.86, s * 1.5), STEEL, 'z', 12)
        k.box((0.05, 0.34, 0.05), (-0.2, 0.68, s * 1.505), CHROME)
    tank = [(-1.0, 0.22), (1.0, 0.22), (1.34, 0.42), (1.5, 0.62), (1.5, 0.98), (-1.5, 0.98), (-1.5, 0.62), (-1.34, 0.42)]
    k.prism(tank, 7.6, (0, 0, 0), Paint('#5f6568', 0.5, 0.1, 1.0), 'x', bevel=0.03, keep=True)
    for x in (-3.75, -1.25, 1.25, 3.75):
        k.prism([(a * 1.008, b * 1.0 - 0.004) for a, b in tank], 0.05, (x, 0, 0), FRAME, 'x')
    k.box((7.6, 0.14, 2.2), (0, 1.05, 0), FRAME)


# ---------------------------------------------------------------------------------------------------- Euro 4000

EU_GAUGE = 0.865  # half the Iberian gauge (1,668 mm) and a little, the middle of the wheel
RAIL_IBERIAN_M, RAIL_STANDARD_M = 0.87, 0.753  # middle of a rail from the middle of the track
EU_BOGIE_X = 7.3
EU_R = 0.5335
SLAT, SLAT_FRAME = Paint('#b4b9b9', 0.5, 0.1, 0.8), Paint('#6d7376', 0.5, 0.1, 0.8)
LIME, OFFWHITE, ANTHRACITE = '#a9c51f', '#e4e6e3', '#3a3f43'


def euro4000_side(_flip=False):
    d = Drawing((-11.6, 11.6, 0.0, 4.3))
    for f in (-1, 1):
        # the lime sweep over each cab and down behind its door
        d.poly([(f * 11.6, 0.9), (f * 7.55, 0.9), (f * 7.9, 1.75), (f * 8.6, 2.7), (f * 9.2, 3.5), (f * 9.4, 4.3), (f * 11.6, 4.3)], LIME)
        d.poly([(f * 7.55, 0.9), (f * 7.25, 0.9), (f * 7.6, 1.8), (f * 8.32, 2.76), (f * 8.95, 3.55), (f * 9.15, 4.3), (f * 9.4, 4.3), (f * 9.2, 3.5), (f * 8.6, 2.7), (f * 7.9, 1.75)], ANTHRACITE)
    d.fill(-11.6, 0.9, 11.6, 1.3, ANTHRACITE)
    d.fill(-7.45, 1.3, 7.45, 1.34, LIME)
    d.fill(-8.8, 3.98, 8.8, 4.3, '#7d8488')
    d.text('captrain', -2.6, 2.12, 0.42, ANTHRACITE, 'Montserrat-ExtraBold.ttf')
    d.text('335.003', 6.45, 1.86, 0.2, ANTHRACITE, 'Montserrat-ExtraBold.ttf')
    d.text('335.003', -6.55, 1.86, 0.2, ANTHRACITE, 'Montserrat-ExtraBold.ttf')
    d.text('EURO 4000', 3.0, 2.12, 0.2, '#7d8488', 'Montserrat-ExtraBold.ttf')
    d.text('92 71 1335 003-3 E-CPTR', 2.9, 1.42, 0.075, ANTHRACITE, 'Montserrat-SemiBold.ttf')
    for a, s in ((-4.1, '123 t'), (-3.6, 'R 97 t'), (-3.0, 'P 120 t'), (6.4, '23,02 m')):
        d.text(s, a, 1.42, 0.06, ANTHRACITE, 'Montserrat-SemiBold.ttf')
    for a in (-7.4, -4.45, -1.5, 1.5, 4.45, 7.4):
        d.seam([(a, 1.34), (a, 4.0)])
        d.bolts(a - 0.05, 1.4, a - 0.05, 2.45, 0.16)
        d.bolts(a + 0.05, 1.4, a + 0.05, 2.45, 0.16)
    d.seam([(-7.4, 2.5), (7.4, 2.5)])
    d.seam([(-10.9, 1.33), (10.9, 1.33)], 0.018, 0.012)
    d.seam([(-8.9, 3.97), (8.9, 3.97)], 0.02, 0.014)
    for a in (-5.2, -0.9, 0.9, 5.1):
        d.door(a - 0.42, 1.4, a + 0.42, 2.0, 2)
    for a in (-4.25, 4.25):
        d.poly([(a - 0.07, 1.62), (a + 0.07, 1.62), (a, 1.75)], '#f0c419')
    return d.layer()


def euro4000_end():
    d = Drawing((-1.5, 1.5, 0.0, 4.3))
    d.fill(-1.5, 0.9, 1.5, 4.3, LIME)
    d.fill(-1.5, 0.9, 1.5, 1.34, ANTHRACITE)
    d.poly([(-1.5, 2.05), (1.5, 2.05), (1.32, 2.42), (-1.32, 2.42)], ANTHRACITE)
    d.text('335.003', 0, 2.24, 0.115, '#e9ebe8', 'Montserrat-ExtraBold.ttf')
    d.text('captrain', 0, 1.68, 0.2, ANTHRACITE, 'Montserrat-ExtraBold.ttf')
    d.seam([(-1.4, 1.36), (1.4, 1.36)], 0.016, 0.01)
    return d.layer()


def buffer_eu(k, x, face, y, z):
    """Side buffer pointing to +x: foot on the headstock at `x`, plate at `face`."""
    length = face - x
    k.box((0.035, 0.38, 0.38), (x + 0.018, y, z), FRAME, bevel=0.01)
    for a, b in ((-1, -1), (-1, 1), (1, -1), (1, 1)):
        bolt(k, (x + 0.045, y + a * 0.145, z + b * 0.145), axis='x')
    k.cyl(0.125, length * 0.58, (x + length * 0.29, y, z), FRAME, 'x', 22, bevel=0.012, keep=True)
    k.cyl(0.092, length * 0.42, (x + length * 0.7, y, z), STEEL, 'x', 20)
    plate = [(0.0001, -0.05), (0.1, -0.05), (0.15, -0.035), (0.225, -0.03), (0.235, -0.02), (0.23, -0.008), (0.12, 0.0), (0.0001, 0.0)]
    k.lathe(plate, (face, y, z), Paint('#5c5751', 0.45, 0.6, 0.7), 'x', 30, keep=True)


def coupling_eu(k, x, y, reach=0.31, hung=False):
    """Draw hook pointing to +x with its screw coupling, tight to a mate `reach` on, or hung up on its own hook."""
    k.box((0.04, 0.34, 0.42), (x + 0.02, y, 0), FRAME, bevel=0.012)
    hook = [(0.0, -0.06), (0.2, -0.06), (0.29, -0.05), (0.335, 0.02), (0.33, 0.11), (0.29, 0.14), (0.265, 0.12), (0.275, 0.06), (0.25, 0.035), (0.2, 0.05), (0.0, 0.05)]
    k.prism(hook, 0.055, (x + 0.03, y, 0), CAST, 'z', bevel=0.01, keep=True)
    if hung:
        for s in (-1, 1):
            k.tube([(x + 0.18, y, s * 0.06), (x + 0.21, y - 0.24, s * 0.075), (x + 0.2, y - 0.3, s * 0.07)], 0.017, CAST, 7)
        k.cyl(0.026, 0.3, (x + 0.21, y - 0.36, 0), STEEL, 'y', 10)
        k.tube([(x + 0.2, y - 0.5, -0.07), (x + 0.23, y - 0.62, -0.05), (x + 0.23, y - 0.62, 0.05), (x + 0.2, y - 0.5, 0.07), (x + 0.2, y - 0.5, -0.07)], 0.017, CAST, 7)


def pipes_eu(k, x, y, mate=None):
    """Brake hoses at a headstock facing +x: red-tapped brake pipe and yellow-tapped main pipe on each side."""
    for z, tap in ((0.34, '#a8201a'), (0.5, '#d8b322'), (-0.34, '#a8201a'), (-0.5, '#d8b322')):
        k.box((0.12, 0.055, 0.055), (x + 0.05, y - 0.13, z), Paint(tap, 0.45, 0.0, 0.5), bevel=0.01)
        k.tube([(x + 0.06, y - 0.1, z), (x + 0.06, y - 0.02, z + 0.05)], 0.01, Paint(tap, 0.45), 5)
        k.tube([(x + 0.1, y - 0.13, z), (x + 0.2, y - 0.17, z), (x + 0.24, y - 0.4, z), (x + 0.17, y - 0.52, z), (x + 0.08, y - 0.44, z)], 0.022, RUBBER, 7, 5)
        k.box((0.07, 0.07, 0.05), (x + 0.07, y - 0.42, z), STEEL, bevel=0.01)


def bogie_eu6(k):
    """The locomotive's three-axle bogie: welded frame over the wheels, axle boxes with twin springs, dampers, brake units."""
    r = EU_R
    for a in (-1.8, 0, 1.8):
        wheelset(k, a, r, EU_GAUGE)
    for s in (-1, 1):
        z = s * 1.17
        frame = [(-2.65, r + 0.18), (-2.65, r + 0.42), (-2.3, r + 0.48), (-1.1, r + 0.40), (-0.7, r + 0.52), (0.7, r + 0.52), (1.1, r + 0.40), (2.3, r + 0.48), (2.65, r + 0.42), (2.65, r + 0.18), (2.25, r + 0.16), (1.35, r + 0.14), (0.9, r + 0.2), (0.45, r + 0.2), (-0.45, r + 0.2), (-0.9, r + 0.2), (-1.35, r + 0.14), (-2.25, r + 0.16)]
        k.prism(frame, 0.16, (0, 0, z), FRAME, bevel=0.02, keep=True)
        for a in (-1.8, 0, 1.8):
            box = [(-0.24, -0.16), (-0.12, -0.2), (0.12, -0.2), (0.24, -0.16), (0.2, 0.12), (0.1, 0.17), (-0.1, 0.17), (-0.2, 0.12)]
            k.prism(box, 0.2, (a, r, z), CAST, bevel=0.02, keep=True)
            k.cyl(0.13, 0.05, (a, r, s * 1.29), CAST, 'z', 22, bevel=0.012)
            for i in range(6):
                t = math.pi * i / 3
                bolt(k, (a + math.cos(t) * 0.095, r + math.sin(t) * 0.095, s * 1.32), 0.016)
            for e in (-1, 1):
                k.box((0.24, 0.05, 0.22), (a + e * 0.31, r - 0.13, z), CAST, bevel=0.012)
                k.spring(0.088, 0.31, (a + e * 0.32, r - 0.105, s * 1.2), Paint('#50545a', 0.5, 0.2, 0.7), 5, 0.02)
            # damper from the box to the frame
            k.tube([(a + 0.12, r - 0.05, s * 1.33), (a + 0.12, r + 0.2, s * 1.33)], 0.024, STEEL, 8)
            k.tube([(a + 0.12, r + 0.12, s * 1.33), (a + 0.12, r + 0.42, s * 1.33)], 0.04, BLACK, 10)
        for a in (-0.9, 0.9):
            k.box((0.3, 0.26, 0.2), (a, r + 0.02, s * 1.0), FRAME, bevel=0.03)
            k.cyl(0.1, 0.16, (a, r + 0.02, s * 1.14), CAST, 'z', 16, bevel=0.02)
            k.box((0.07, 0.36, 0.1), (a + 0.3, r - 0.02, s * 0.88), CAST, bevel=0.012)
        k.spring(0.16, 0.24, (-0.42, r + 0.5, s * 1.12), Paint('#50545a', 0.5, 0.2, 0.7), 4, 0.03)
        k.spring(0.16, 0.24, (0.42, r + 0.5, s * 1.12), Paint('#50545a', 0.5, 0.2, 0.7), 4, 0.03)
        for e in (-1, 1):
            k.tube([(e * 2.5, r + 0.3, s * 1.0), (e * 2.62, r - 0.1, s * 0.93), (e * 2.46, 0.09, s * 0.9)], 0.021, RUBBER, 6, 4)
            k.box((0.05, 0.4, 0.08), (e * 2.6, 0.32, s * 0.9), FRAME, bevel=0.01)
        k.tube([(-2.2, r + 0.55, s * 1.24), (0.2, r + 0.6, s * 1.27), (2.2, r + 0.55, s * 1.24)], 0.014, FRAME, 5)
    k.box((4.9, 0.24, 1.9), (0, r + 0.28, 0), FRAME)
    for a in (-1.8, 0, 1.8):
        k.cyl(0.34, 1.1, (a + 0.42, r, 0), FRAME, 'z', 16)


def loco_eu(k, glass):
    """Middle at x 0, the same cab at both ends; rail top at y 0."""
    paint = Paint(OFFWHITE, 0.34, 0.0, 0.5, livery=1.0)
    roof = Paint('#7d8488', 0.55, 0.0, 0.9)
    dark = Paint(ANTHRACITE, 0.5, 0.0, 0.7)
    lo, hi = 0.98, 4.05
    front = [(11.02, lo), (11.12, 1.5), (11.1, 2.1), (10.98, 2.48), (10.28, 3.62), (10.02, 3.88), (9.6, 4.0), (8.9, 4.06)]
    side = front + [(-x, y) for x, y in reversed(front)]
    body = Solid(side, 2.86, 'z')
    body.and_([(-1.425, 0.9), (1.425, 0.9), (1.425, 3.56), (1.37, 3.75), (1.2, 3.91), (0.85, 4.01), (0.4, 4.05), (-0.4, 4.05), (-0.85, 4.01), (-1.2, 3.91), (-1.37, 3.75), (-1.425, 3.56)], 24, 'x')
    plan = [(11.2, -0.95), (11.2, 0.95), (11.08, 1.2), (10.8, 1.37), (10.35, 1.43), (-10.35, 1.43), (-10.8, 1.37), (-11.08, 1.2), (-11.2, 0.95), (-11.2, -0.95), (-11.08, -1.2), (-10.8, -1.37), (-10.35, -1.43), (10.35, -1.43), (10.8, -1.37), (11.08, -1.2)]
    body.and_(plan, 8, 'y', (0, 2, 0))
    slope = math.atan2(0.70, 1.14)
    for e in (-1, 1):
        room = Solid([(e * a, b) for a, b in ((8.75, 1.75), (10.3, 1.75), (10.86, 2.46), (10.16, 3.64), (9.9, 3.82), (8.75, 3.88))], 2.6, 'z')
        room.and_([(-1.31, 1.0), (1.31, 1.0), (1.31, 3.5), (1.23, 3.66), (1.05, 3.8), (-1.05, 3.8), (-1.23, 3.66), (-1.31, 3.5)], 24, 'x')
        room.and_([(e * a, b) for a, b in ((8.7, -1.31), (10.1, -1.31), (10.62, -1.21), (10.95, -1.0), (10.95, 1.0), (10.62, 1.21), (10.1, 1.31), (8.7, 1.31))], 8, 'y', (0, 2, 0))
        body.minus(room)
        for z0, z1 in ((-1.16, -0.045), (0.045, 1.16)):
            outer = z0 if z0 < -1 else z1
            top = outer * 0.86
            pts = [(z0, 2.58), (z1, 2.58), (z1 if z1 != outer else top, 3.5), (z0 if z0 != outer else top, 3.5)]
            body.cut(pts, 1.6, 'x', (e * 10.7, 0, 0))
        # side window and the door behind it (its window too)
        body.cut([(e * 9.42, 2.55), (e * 10.1, 2.55), (e * 9.92, 3.3), (e * 9.42, 3.3)], 4, 'z')
        for s in (-1, 1):
            body.cut_box((0.78, 2.12, 0.05), (e * 8.86, 2.46, s * 1.425))
            # recess of the lower lamps
            body.cut_box((0.12, 0.26, 0.5), (e * 11.1, 2.24, s * 0.66))
    for s in (-1, 1):
        for x0, x1 in ((-7.2, -4.6), (-4.3, -1.65), (-1.35, 1.35), (1.65, 4.3), (4.6, 7.2)):
            body.cut_box((x1 - x0, 0.98, 0.16), ((x0 + x1) / 2, 3.12, s * 1.41), (0, 0, 0))
    body.round(0.035, 2)
    k.solid(body.done(), paint, top=roof)
    # --- side grilles, five fields: filters, and finer ones where the cooler sits
    for s in (-1, 1):
        for x0, x1, n in ((-7.2, -4.6, 1), (-4.3, -1.65, 1), (-1.35, 1.35, 1), (1.65, 4.3, 2), (4.6, 7.2, 2)):
            with k.at(((x0 + x1) / 2, 3.12, s * 1.40), (0, 0, 0)):
                w = x1 - x0
                parts = 3 if n == 1 else 2
                for i in range(parts):
                    a0 = -w / 2 + w * i / parts + 0.02
                    a1 = -w / 2 + w * (i + 1) / parts - 0.02
                    grille(k, a0, -0.46, a1, 0.46, s * 0.02, SLAT_FRAME, SLAT, 11 if n == 1 else 17, 0.05, 0.7)
    # --- cabs
    for e in (-1, 1):
        with k.at((0, 0, 0), (0, 0 if e > 0 else math.pi, 0)), glass.at((0, 0, 0), (0, 0 if e > 0 else math.pi, 0)):
            cab_euro4000(k, glass, slope, paint, dark, roof)
    # --- under the body
    k.box((21.6, 0.26, 2.7), (0, 0.98, 0), FRAME, bevel=0.02, keep=True)
    for s in (-1, 1):
        k.box((15.2, 0.12, 0.08), (0, 0.9, s * 1.37), FRAME, bevel=0.015)
        for x in (-4.4, 4.4):
            k.box((0.3, 0.22, 0.12), (x, 0.86, s * 1.38), Paint('#e0b71c', 0.5, 0, 0.6), bevel=0.02)  # jacking point
        k.cyl(0.17, 1.5, (-3.35, 0.62, s * 1.08), FRAME, 'x', 20, bevel=0.04)
        k.cyl(0.17, 1.5, (-3.35, 0.27 + 0.02, s * 1.08), FRAME, 'x', 20, bevel=0.04)
        for x in (-3.9, -2.8):
            k.box((0.05, 0.78, 0.38), (x, 0.5, s * 1.06), BLACK)
        k.box((1.35, 0.55, 0.5), (3.4, 0.56, s * 1.08), dark, bevel=0.03)
        for x in (3.08, 3.72):
            k.box((0.55, 0.42, 0.02), (x, 0.56, s * 1.335), dark, bevel=0.008)
            k.box((0.1, 0.03, 0.03), (x, 0.7, s * 1.35), STEEL)
        # filler and gauge on the tank
        k.cyl(0.08, 0.08, (1.7, 0.72, s * 1.36), STEEL, 'z', 16)
        k.box((0.05, 0.4, 0.03), (1.2, 0.55, s * 1.36), CHROME)
        k.tube([(-6.6, 0.86, s * 1.3), (-2.0, 0.84, s * 1.3), (6.6, 0.86, s * 1.3)], 0.018, FRAME, 5)
    tank = [(-1.08, 0.2), (1.08, 0.2), (1.28, 0.34), (1.33, 0.5), (1.33, 0.86), (-1.33, 0.86), (-1.33, 0.5), (-1.28, 0.34)]
    k.prism(tank, 4.6, (0, 0, 0), dark, 'x', bevel=0.03, keep=True)
    for x in (-1.8, 0, 1.8):
        k.prism([(a * 1.008, b - 0.004) for a, b in tank], 0.06, (x, 0, 0), FRAME, 'x')
    # --- roof: panels that lift off, cooler fans, silencer, brake resistor, ribs
    for x, w in ((-6.3, 2.6), (-3.4, 2.9), (-0.4, 2.8), (6.95, 1.6)):
        k.box((w, 0.05, 1.9), (x, 4.06, 0), roof, bevel=0.015, keep=True)
        for s in (-1, 1):
            for a in (-0.4, 0.4):
                k.tube([(x + a * w - 0.07, 4.07, s * 0.8), (x + a * w - 0.05, 4.14, s * 0.8), (x + a * w + 0.05, 4.14, s * 0.8), (x + a * w + 0.07, 4.07, s * 0.8)], 0.012, STEEL, 5)
        for a in (-0.25, 0, 0.25):
            k.box((0.05, 0.03, 1.86), (x + a * w, 4.095, 0), roof, bevel=0.008)
    for x in (2.55, 4.75):
        k.box((2.1, 0.06, 2.0), (x, 4.05, 0), roof, bevel=0.02)
        fan(k, x, 4.03, 0, 0.78, roof, 9)
    k.box((1.1, 0.14, 0.62), (-0.9, 4.13, 0), Paint('#4a4541', 0.8, 0.3, 1.0), bevel=0.03)
    k.box((0.95, 0.02, 0.44), (-0.9, 4.205, 0), BLACK)
    for i in range(9):
        k.box((0.02, 0.05, 1.3), (-7.3 + i * 0.16, 4.12, 0), dark)
    for s in (-1, 1):
        k.tube([(-8.6, 4.06, s * 1.02), (8.6, 4.06, s * 1.02)], 0.014, roof, 5)


def cab_euro4000(k, glass, slope, paint, dark, roof):
    """One end, facing +x."""
    frame = Paint('#1b1d1f', 0.5, 0.0, 0.3)
    # windscreen and its rubber, wipers
    for s in (-1, 1):
        with glass.at((10.60, 3.04, s * 0.6), (0, 0, slope)):
            glass.box((0.02, 1.1, 1.14), (0, 0, 0), GLASS, keep=True)
        glass.box((0.72, 0.8, 0.02), (9.77, 2.92, s * 1.39), GLASS, keep=True)
        k.tube([(9.42, 2.55, s * 1.43), (10.1, 2.55, s * 1.43), (9.92, 3.3, s * 1.43), (9.42, 3.3, s * 1.43), (9.42, 2.55, s * 1.43)], 0.022, frame, 6)
        k.box((0.03, 0.74, 0.03), (9.72, 2.92, s * 1.425), frame)
        a, b = (10.94, 2.57), (10.38, 3.49)
        k.tube([(a[0], a[1], s * 0.045), (a[0] - 0.03, a[1], s * 1.12), (b[0] - 0.02, b[1], s * 1.0), (b[0], b[1], s * 0.045), (a[0], a[1], s * 0.045)], 0.02, frame, 6)
        k.cyl(0.03, 0.05, (10.97, 2.5, s * 0.62), BLACK, 'x', 10)
        k.tube([(10.99, 2.5, s * 0.62), (10.84, 2.86, s * 0.45), (10.77, 2.95, s * 0.42)], 0.011, BLACK, 5)
        with k.at((10.74, 2.98, s * 0.4), (0, 0, slope)):
            k.box((0.02, 0.72, 0.022), (0.02, 0, 0), RUBBER)
        # lower lamps: a dark housing with headlamp and tail lamp
        with k.at((11.06, 2.24, s * 0.66)):
            k.box((0.03, 0.27, 0.51), (0, 0, 0), CHROME, bevel=0.01)
            k.box((0.05, 0.3, 0.03), (0.02, 0, -0.26), frame, bevel=0.01)
            k.box((0.05, 0.3, 0.03), (0.02, 0, 0.26), frame, bevel=0.01)
            k.box((0.05, 0.03, 0.55), (0.02, 0.145, 0), frame, bevel=0.01)
            k.box((0.05, 0.03, 0.55), (0.02, -0.145, 0), frame, bevel=0.01)
            k.lathe([(0.0001, 0.0), (0.1, 0.0), (0.095, 0.03), (0.05, 0.05), (0.0001, 0.055)], (0.015, 0, -s * 0.12), LAMP, 'x', 24)
            k.lathe([(0.0001, 0.0), (0.075, 0.0), (0.07, 0.03), (0.0001, 0.045)], (0.015, 0, s * 0.13), REDLAMP, 'x', 20)
        # door: leaf, window, handle, rails at both sides, steps
        k.box((0.76, 2.1, 0.03), (8.86, 2.46, s * 1.40), paint, bevel=0.01, keep=True)
        glass.box((0.4, 0.62, 0.01), (8.86, 2.98, s * 1.421), GLASS, keep=True)
        k.tube([(8.65, 2.66, s * 1.42), (9.07, 2.66, s * 1.42), (9.07, 3.3, s * 1.42), (8.65, 3.3, s * 1.42), (8.65, 2.66, s * 1.42)], 0.017, frame, 5)
        k.box((0.16, 0.035, 0.04), (9.1, 2.3, s * 1.435), STEEL, bevel=0.01)
        for x in (8.4, 9.32):
            k.tube([(x, 1.35, s * 1.43), (x, 1.38, s * 1.5), (x, 3.02, s * 1.5), (x, 3.05, s * 1.43)], 0.017, STEEL, 7)
        for j, y in enumerate((0.36, 0.66, 0.96)):
            k.box((0.5, 0.03, 0.2), (8.86, y, s * 1.34), Paint('#7b7f80', 0.7, 0.4, 0.7), bevel=0.006)
        for x in (8.6, 9.12):
            k.box((0.03, 0.72, 0.16), (x, 0.68, s * 1.33), FRAME)
        # mirror camera and lamp at the door
        k.box((0.14, 0.1, 0.09), (9.3, 3.5, s * 1.45), frame, bevel=0.02)
        # seats and desk
        k.box((0.5, 0.12, 0.5), (9.6, 2.5, s * 0.62), SEAT, bevel=0.04)
        k.box((0.12, 0.8, 0.48), (9.36, 2.92, s * 0.62), SEAT, (0, 0, 0.12), bevel=0.05)
        buffer_eu(k, 11.0, 11.51, 1.045, s * 0.875)
        # headstock: steps for the shunter, rails, sockets
        k.tube([(11.08, 1.24, s * 1.12), (11.2, 1.24, s * 1.12), (11.2, 1.24, s * 0.62), (11.08, 1.24, s * 0.62)], 0.014, STEEL, 6)
        k.tube([(11.1, 1.42, s * 0.98), (11.2, 1.45, s * 0.98), (11.18, 2.0, s * 0.98), (11.08, 2.03, s * 0.98)], 0.014, STEEL, 6)
        k.box((0.1, 0.13, 0.13), (11.14, 1.3, s * 0.36), frame, bevel=0.02)
        k.cyl(0.05, 0.03, (11.2, 1.3, s * 0.36), Paint('#c2452b', 0.5), 'x', 12)
    k.box((0.45, 0.4, 2.3), (10.45, 2.3, 0), DESK, (0, 0, 0.3), bevel=0.05)
    k.box((0.03, 2.1, 2.5), (8.78, 2.8, 0), CABIN)
    k.box((2.1, 0.03, 2.5), (9.8, 1.78, 0), CABIN)
    # top lamp in the brow, horns, aerial
    with k.at((10.12, 3.8, 0), (0, 0, 0.75)):
        k.box((0.08, 0.2, 0.46), (0, 0, 0), frame, bevel=0.03)
        for s in (-1, 1):
            k.lathe([(0.0001, 0.0), (0.08, 0.0), (0.075, 0.03), (0.0001, 0.045)], (0.035, 0, s * 0.105), LAMP, 'x', 20)
    for s in (-1, 1):
        k.cyl(0.03, 0.34, (9.55, 4.09, s * 0.3), STEEL, 'x', 12, 0.075)
        k.box((0.06, 0.08, 0.08), (9.42, 4.05, s * 0.3), FRAME)
    k.cyl(0.05, 0.1, (9.0, 4.1, 0), BLACK, 'y', 12, 0.02)
    k.box((0.5, 0.03, 1.4), (8.7, 4.06, 0), roof, bevel=0.01)
    # air conditioning on the cab roof
    k.box((0.9, 0.12, 1.1), (8.05, 4.09, 0), roof, bevel=0.04)
    # headstock and what hangs from it
    k.box((0.12, 0.42, 2.7), (10.95, 1.03, 0), FRAME, bevel=0.015, keep=True)
    coupling_eu(k, 11.0, 1.045)
    pipes_eu(k, 11.0, 1.045)
    # track clearer: a bent plate on brackets, with lifeguards by the rails
    plough = [(10.62, -1.28), (10.95, -1.05), (11.12, 0), (10.95, 1.05), (10.62, 1.28), (10.58, 1.28), (10.9, 1.03), (11.07, 0), (10.9, -1.03), (10.58, -1.28)]
    k.prism(plough, 0.44, (0, 0.4, 0), FRAME, 'y', bevel=0.008, keep=True)
    for s in (-1, 1):
        k.box((0.1, 0.3, 0.1), (10.78, 0.72, s * 0.75), FRAME)
        k.box((0.05, 0.34, 0.12), (10.7, 0.24, s * EU_GAUGE), FRAME, bevel=0.01)


# ----------------------------------------------------------------------------------------------- 60 ft flat wagon

WAGON = '#74382a'
FLAT_HALF = 19.64 / 2
FLAT_BOGIE_X = 7.1
DECK = 1.155


def flat_side():
    d = Drawing((-9.4, 9.4, 0.3, 1.2), 128)
    ink = '#e8e5dc'
    font = 'Montserrat-SemiBold.ttf'
    d.text('33 71 456 8 214-3', -3.3, 0.99, 0.085, ink, font)
    d.text('Sgnss', -3.3, 0.83, 0.10, ink, font)
    d.text('E-RAIL', -4.35, 0.92, 0.10, ink, 'Montserrat-ExtraBold.ttf')
    # load table
    for i in range(5):
        d.seam([(-1.9, 1.02 - i * 0.055), (-0.9, 1.02 - i * 0.055)], 0.006, 0, '#e8e5dcd0')
    for i in range(5):
        d.seam([(-1.9 + i * 0.25, 1.02), (-1.9 + i * 0.25, 0.80)], 0.006, 0, '#e8e5dcd0')
    for i, h in enumerate('ABCD'):
        d.text(h, -1.72 + i * 0.25 if i < 3 else -1.0, 0.992, 0.032, ink, font)
    for i, v in enumerate(('43,5', '51,5', '61,0', '70,0')):
        d.text(v, -1.775 + i * 0.25, 0.937, 0.03, ink, font)
    for a, s in ((0.62, '20 000 kg'), (1.25, '18,50 m'), (1.86, '14,20 m')):
        d.text(s, a, 0.95, 0.055, ink, font)
    d.fill(2.35, 0.80, 2.75, 1.02, '#d9c02a')
    d.text('60\'', 2.55, 0.91, 0.12, '#1c1a18', font)
    d.text('REV 06.24', 3.4, 0.95, 0.05, ink, font)
    for a in (-7.1, 7.1):
        d.text('|', a, 1.0, 0.09, ink, font)
    for a in (-8.7, 8.7):
        d.poly([(a - 0.06, 0.92), (a + 0.06, 0.92), (a, 1.03)], '#d9c02a')
    for i in range(-8, 9):
        d.seam([(i * 1.1, 0.4), (i * 1.1, 1.15)], 0.006, 0.004, '#00000040')
    return d.layer()


def bogie_y25(k):
    """Y25 bogie: a welded H frame, axle boxes between nested springs, Lenoir links, brake blocks on both sides of each wheel."""
    r = 0.46
    for a in (-0.9, 0.9):
        wheelset(k, a, r, EU_GAUGE)
    for s in (-1, 1):
        z = s * 1.13
        frame = [(-1.56, r + 0.36), (-1.56, r + 0.24), (-1.42, r + 0.2), (-0.5, r + 0.16), (-0.38, r - 0.06), (0.38, r - 0.06), (0.5, r + 0.16), (1.42, r + 0.2), (1.56, r + 0.24), (1.56, r + 0.36)]
        k.prism(frame, 0.12, (0, 0, z), CAST, bevel=0.014, keep=True)
        k.prism([(a, b) for a, b in ((-1.58, r + 0.35), (1.58, r + 0.35), (1.58, r + 0.375), (-1.58, r + 0.375))], 0.2, (0, 0, z), CAST)
        for a in (-0.9, 0.9):
            k.prism([(-0.36, -0.15), (0.36, -0.15), (0.36, -0.1), (0.2, -0.06), (0.16, 0.13), (0.08, 0.17), (-0.08, 0.17), (-0.16, 0.13), (-0.2, -0.06), (-0.36, -0.1)], 0.19, (a, r, z), CAST, bevel=0.014, keep=True)
            k.cyl(0.115, 0.05, (a, r, s * 1.245), CAST, 'z', 20, bevel=0.012)
            for i in range(3):
                t = 2 * math.pi * i / 3 + 0.5
                bolt(k, (a + math.cos(t) * 0.07, r + math.sin(t) * 0.07, s * 1.275), 0.018)
            for e in (-1, 1):
                k.spring(0.075, 0.27, (a + e * 0.275, r - 0.1, s * 1.15), Paint('#4d4a45', 0.6, 0.25, 0.9), 5, 0.017)
            k.tube([(a + 0.19, r + 0.2, s * 1.24), (a + 0.21, r + 0.03, s * 1.25)], 0.018, STEEL, 6)
            for e in (-1, 1):
                k.prism([(e * 0.0, -0.17), (e * 0.055, -0.15), (e * 0.055, 0.15), (e * 0.0, 0.17), (e * -0.02, 0.0)], 0.09, (a + e * 0.50, r - 0.02, s * EU_GAUGE), CAST, keep=False)
                k.tube([(a + e * 0.54, r + 0.12, s * 0.8), (a + e * 0.56, r + 0.36, s * 0.8)], 0.02, CAST, 5)
        k.box((0.34, 0.1, 0.24), (0, r + 0.42, s * 0.85), CAST, bevel=0.02)
    k.box((0.42, 0.3, 2.2), (0, r + 0.16, 0), CAST, bevel=0.02)
    k.cyl(0.24, 0.1, (0, r + 0.36, 0), STEEL, 'y', 20)
    for a in (-1.45, 1.45):
        k.tube([(a, r + 0.02, -0.86), (a, r + 0.02, 0.86)], 0.032, CAST, 8)
    for a in (-1.5, 1.5):
        k.box((0.08, 0.13, 2.2), (a, r + 0.28, 0), CAST)


def flat_wagon(k):
    paint = Paint(WAGON, 0.55, 0.0, 0.8, livery=1.0)
    plain = Paint(WAGON, 0.55, 0.0, 0.85)
    grey = Paint('#77797a', 0.55, 0.3, 0.8)
    L = 18.5
    for s in (-1, 1):
        z = s * 1.05
        # the sill: a deep fish belly web between two flanges, gussets behind
        k.prism([(-L / 2, DECK - 0.03), (-L / 2, 0.85), (-6.2, 0.80), (-4.7, 0.50), (4.7, 0.50), (6.2, 0.80), (L / 2, 0.85), (L / 2, DECK - 0.03)], 0.018, (0, 0, z), paint, keep=True)
        k.box((L, 0.03, 0.2), (0, DECK - 0.015, z), plain, bevel=0.006, keep=True)
        for x0, y0, x1, y1 in ((-L / 2, 0.85, -6.2, 0.80), (-6.2, 0.80, -4.7, 0.50), (-4.7, 0.50, 4.7, 0.50), (4.7, 0.50, 6.2, 0.80), (6.2, 0.80, L / 2, 0.85)):
            k.box((math.hypot(x1 - x0, y1 - y0) + 0.01, 0.025, 0.19), ((x0 + x1) / 2, (y0 + y1) / 2, z), plain, (0, 0, math.atan2(y1 - y0, x1 - x0)), bevel=0.005, keep=True)
        for i in range(-8, 9):
            x = i * 1.1
            low = 0.52 if abs(x) < 4.7 else 0.84 if abs(x) > 6.2 else 0.52 + (abs(x) - 4.7) / 1.5 * 0.31
            k.box((0.014, DECK - 0.05 - low, 0.08), (x, (DECK - 0.03 + low) / 2, z - s * 0.05), plain)
        # folding spigots on their plates
        for x in (-9.07, -6.15, -3.05, 3.05, 6.15, 9.07, -0.13, 0.13):
            k.box((0.24, 0.022, 0.3), (x, DECK + 0.006, s * 1.1), grey, bevel=0.006)
            k.box((0.1, 0.03, 0.12), (x, DECK + 0.028, s * 1.13), CAST, bevel=0.01)
            k.cyl(0.036, 0.075, (x, DECK + 0.075, s * 1.13), STEEL, 'y', 10, 0.02)
            k.box((0.16, 0.12, 0.03), (x, DECK - 0.08, s * 1.2), grey, bevel=0.008)
        # lashing rings, lamp irons, step and rail at the corners
        for x in (-7.8, -2.0, 2.0, 7.8):
            k.tube([(x - 0.05, 0.83, s * 1.07), (x - 0.05, 0.75, s * 1.12), (x + 0.05, 0.75, s * 1.12), (x + 0.05, 0.83, s * 1.07)], 0.011, STEEL, 5, 2)
        for e in (-1, 1):
            k.box((0.34, 0.025, 0.2), (e * 8.85, 0.42, s * 1.2), grey, bevel=0.005)
            for dx in (-0.15, 0.15):
                k.box((0.03, 0.46, 0.015), (e * 8.85 + dx, 0.64, s * 1.15), plain)
            k.tube([(e * 9.27, 0.72, s * 1.22), (e * 9.42, 0.7, s * 1.22), (e * 9.42, 0.7, s * 0.98), (e * 9.36, 0.72, s * 0.98)], 0.013, STEEL, 6)
            k.box((0.03, 0.14, 0.05), (e * 9.27, 1.14, s * 1.2), STEEL)
        # brake gear along the middle, seen under the belly
        k.box((0.02, 0.26, 0.34), (3.95 if s > 0 else -3.95, 0.72, s * 1.17), Paint('#d9d6cc', 0.6, 0, 0.6), (0, math.pi / 2, 0))
        k.tube([(2.9 * s, 0.78, s * 1.12), (2.9 * s, 0.78, s * 1.22)], 0.02, STEEL, 6)
        k.tube([(2.9 * s, 0.78, s * 1.22), (2.9 * s + 0.2, 0.86, s * 1.22)], 0.014, Paint('#d8b322', 0.5), 6)
        k.lathe([(0.2, -0.012), (0.2, 0.012), (0.17, 0.012), (0.17, -0.012), (0.2, -0.012)][:4], (-5.3 * s, 0.72, s * 1.2), Paint('#c7b03a', 0.5, 0.0, 0.8), 'z', 28)
        k.cyl(0.05, 0.12, (-5.3 * s, 0.72, s * 1.16), CAST, 'z', 12)
    k.cyl(0.2, 1.4, (-1.6, 0.68, 0.48), FRAME, 'x', 22, bevel=0.05, keep=True)
    k.cyl(0.14, 0.62, (0.4, 0.72, -0.4), FRAME, 'x', 20, bevel=0.03)
    k.box((0.42, 0.34, 0.36), (1.3, 0.72, 0.45), FRAME, bevel=0.03)
    k.tube([(-6.8, 0.78, 0.16), (-2, 0.62, 0.16), (2, 0.62, 0.16), (6.8, 0.78, 0.16)], 0.026, CAST, 6)
    k.tube([(-9.2, 0.95, -0.3), (-6, 0.88, -0.3), (-4.4, 0.66, -0.72), (4.4, 0.66, -0.72), (6, 0.88, -0.3), (9.2, 0.95, -0.3)], 0.017, FRAME, 6)
    for i in range(-8, 9):
        x = i * 1.1
        k.box((0.09, 0.02, 1.96), (x, DECK - 0.05, 0), plain, keep=i % 2 == 0)
        k.box((0.014, 0.16, 1.96), (x, DECK - 0.14, 0), plain)
        k.box((0.09, 0.014, 1.96), (x, DECK - 0.225, 0), plain)
    for z in (-0.17, 0.17):
        k.box((L - 0.6, 0.26, 0.018), (0, DECK - 0.2, z), plain, keep=True)
        k.box((L - 0.6, 0.018, 0.12), (0, DECK - 0.065, z), plain)
    for x0 in (-8.8, -7.7, 6.6, 7.7):
        k.tube([(x0, DECK - 0.12, -0.98), (x0 + 1.1, DECK - 0.12, 0.98)], 0.03, plain, 5)
    for e in (-1, 1):
        k.box((0.02, 0.36, 2.56), (e * 9.25, DECK - 0.2, 0), plain, bevel=0.004, keep=True)
        k.box((0.14, 0.02, 2.56), (e * 9.19, DECK - 0.02, 0), plain)
        k.box((0.14, 0.02, 2.56), (e * 9.19, DECK - 0.375, 0), plain)
        for s in (-1, 1):
            k.box((0.5, 0.3, 0.014), (e * 8.98, DECK - 0.2, s * 0.875), plain)
        with k.at((0, 0, 0), (0, 0 if e > 0 else math.pi, 0)):
            for s in (-1, 1):
                buffer_eu(k, 9.26, FLAT_HALF, 1.045, s * 0.875)
            coupling_eu(k, 9.26, 1.045)
        k.box((0.9, 0.12, 0.5), (e * FLAT_BOGIE_X, 0.9, 0), plain)
        for s in (-1, 1):
            k.box((0.3, 0.1, 0.2), (e * FLAT_BOGIE_X, 0.95, s * 0.85), plain)
        with k.at((e * FLAT_BOGIE_X, 0, 0)):
            bogie_y25(k)
    joint_eu(k, FLAT_HALF)


def joint_eu(k, x):
    """What joins this wagon to the next: the screw coupling drawn tight and the brake hoses, about the plane the buffers meet in."""
    if not k.detail:
        return k.box((1.12, 0.2, 1.9), (x, 1.0, 0), FRAME, keep=True)
    y = 1.05
    for e in (-1, 1):
        for s in (-1, 1):
            k.tube([(x + e * 0.285, y + 0.02, s * 0.03), (x + e * 0.26, y + 0.0, s * 0.075), (x + e * 0.1, y - 0.02, s * 0.085)], 0.018, CAST, 7)
        k.cyl(0.042, 0.23, (x + e * 0.1, y - 0.02, 0), CAST, 'z', 12)
    k.cyl(0.026, 0.42, (x, y - 0.02, 0), STEEL, 'x', 12)
    k.tube([(x, y - 0.02, 0.0), (x + 0.02, y - 0.27, 0.03)], 0.012, CAST, 6)
    k.cyl(0.045, 0.045, (x + 0.02, y - 0.29, 0.03), CAST, 'z', 12)
    low = 0.56
    for z, tap in ((0.36, '#a8201a'), (-0.36, '#d8b322')):
        for e in (-1, 1):
            k.box((0.11, 0.055, 0.055), (x + e * 0.5, 0.92, z), Paint(tap, 0.45, 0, 0.5), bevel=0.01)
            k.tube([(x + e * 0.5, 0.95, z), (x + e * 0.5, 1.02, z + 0.05)], 0.009, Paint(tap, 0.45), 5)
        k.tube([(x - 0.46, 0.92, z), (x - 0.36, 0.86, z), (x - 0.2, low + 0.05, z), (x, low, z), (x + 0.2, low + 0.05, z), (x + 0.36, 0.86, z), (x + 0.46, 0.92, z)], 0.022, RUBBER, 8, 5)
        k.box((0.15, 0.075, 0.06), (x, low, z), STEEL, bevel=0.012)


# -------------------------------------------------------------------------------------------------------- track

SLEEPER_PITCH = 0.65
BED = (2.6, 3.7)  # the repeating piece of ballast: four sleepers long, the width between the kerbs


def sleeper(k, gauge_half):
    """A prestressed concrete sleeper, its two rail seats with pads, shoulders and spring clips. Top of the seats at y 0."""
    concrete = Paint('#a39c8f', 0.85, 0.0, 0.7)
    out = [(-0.13, -0.09), (0.13, -0.09), (0.105, 0.0), (-0.105, 0.0)]
    k.prism(out, 2.6, (0, 0, 0), concrete, bevel=0.012, keep=True)
    if not k.detail:
        return
    for s in (-1, 1):
        z = s * gauge_half
        k.box((0.17, 0.012, 0.19), (0, 0.005, z), RUBBER)
        for e in (-1, 1):
            zz = z + e * 0.125
            k.box((0.11, 0.035, 0.05), (0, 0.016, zz + e * 0.02), CAST, bevel=0.01)
            # the clip: a bent spring bar from the shoulder on to the rail's foot
            k.tube([(-0.055, 0.03, zz + e * 0.03), (-0.06, 0.045, zz - e * 0.045), (-0.02, 0.05, zz - e * 0.05), (-0.015, 0.05, zz + e * 0.02), (0.015, 0.05, zz + e * 0.02), (0.02, 0.05, zz - e * 0.05), (0.06, 0.045, zz - e * 0.045), (0.055, 0.03, zz + e * 0.03)], 0.0085, Paint('#5b3f30', 0.6, 0.5, 0.6), 5, 3)
            k.cyl(0.016, 0.055, (0, 0.05, zz + e * 0.012), CAST, 'y', 6)


# ------------------------------------------------------------------------------------------------------ well wagon

WELL = '#8a3226'
WELL_HALF = 8.1  # half of 16.2 m between the shared trucks


def well_side():
    d = Drawing((-8.2, 8.2, 0.2, 1.5), 128)
    ink = '#ece9df'
    # between the posts, which stand every 1.02 m
    d.text('DTTX', -4.59, 0.98, 0.2, ink)
    d.text('748215', -3.57, 0.98, 0.17, ink)
    d.text('40\'', 4.59, 0.98, 0.24, ink)
    for a, t in ((-1.53, 'LD LMT 120,000'), (0.51, 'LT WT 41,100'), (2.55, 'NO HUMPING')):
        d.text(t, a, 1.1, 0.075, ink, 'Montserrat-SemiBold.ttf')
    for a, t in ((-1.53, 'CAPY 121,000 LB'), (0.51, 'NEW 03-14')):
        d.text(t, a, 0.96, 0.075, ink, 'Montserrat-SemiBold.ttf')
    for i in range(-6, 6, 2):  # the reflective strips along the sill
        d.fill((i + 0.5) * 1.02 - 0.22, 0.47, (i + 0.5) * 1.02 + 0.22, 0.56, '#e3c23a')
    for i in range(-6, 7):
        d.bolts(i * 1.02 - 0.12, 1.22, i * 1.02 + 0.12, 1.22, 0.06)
    return d.layer()


def truck_na4(k):
    """The shared three-piece truck: cast side frames with their windows and spring nests, a bolster between, roller bearings."""
    r, half = 0.4825, 0.89
    for a in (-half, half):
        wheelset(k, a, r, NA_GAUGE)
    for s in (-1, 1):
        z = s * 1.02
        frame = Solid([(-half - 0.24, r + 0.17), (-half - 0.24, r + 0.05), (-half - 0.16, r + 0.02), (-half - 0.14, r - 0.1), (-half + 0.16, r - 0.12), (-0.42, r - 0.3), (0.42, r - 0.3), (half - 0.16, r - 0.12), (half + 0.14, r - 0.1), (half + 0.16, r + 0.02), (half + 0.24, r + 0.05), (half + 0.24, r + 0.17), (0.5, r + 0.37), (-0.5, r + 0.37)], 0.15, 'z', (0, 0, z))
        for hole in ([(-0.7, r + 0.1), (-0.38, r + 0.22), (-0.38, r - 0.14), (-0.5, r - 0.12)], [(0.7, r + 0.1), (0.5, r - 0.12), (0.38, r - 0.14), (0.38, r + 0.22)], [(-0.27, r - 0.17), (0.27, r - 0.17), (0.27, r + 0.2), (-0.27, r + 0.2)]):
            frame.cut(hole, 0.6, 'z', (0, 0, z))
        if k.detail:
            frame.round(0.022, 2)
        k.solid(frame.done(), CAST)
        for q in (-0.17, 0.0, 0.17):
            k.spring(0.07, 0.27, (q, r - 0.16, z), Paint('#5b4c40', 0.6, 0.3, 0.8), 5, 0.017)
        k.box((0.5, 0.13, 0.2), (0, r + 0.15, z), CAST, bevel=0.02)
        for a in (-half, half):
            k.cyl(0.115, 0.13, (a, r, s * 1.13), CAST, 'z', 20, bevel=0.014)
            k.cyl(0.07, 0.03, (a, r, s * 1.21), STEEL, 'z', 14)
            for i in range(3):
                t = 2 * math.pi * i / 3
                bolt(k, (a + math.cos(t) * 0.05, r + math.sin(t) * 0.05, s * 1.225), 0.012)
            for e in (-1, 1):
                k.prism([(0, -0.16), (e * 0.05, -0.14), (e * 0.05, 0.14), (0, 0.16)], 0.1, (a + e * 0.5, r, s * NA_GAUGE), CAST)
    k.box((0.36, 0.3, 2.0), (0, r + 0.16, 0), CAST, bevel=0.03, keep=True)
    for a in (-0.42, 0.42):
        k.tube([(a, r + 0.02, -0.8), (a, r + 0.02, 0.8)], 0.035, CAST, 8)


def well_wagon(k):
    """One well, with the joint it shares with the well before it (at -x), without the truck under that."""
    paint = Paint(WELL, 0.5, 0.0, 0.8, livery=1.0)
    plain = Paint(WELL, 0.5, 0.0, 0.85)
    grate = Paint('#8a8c8a', 0.6, 0.5, 0.7)
    W = 1.46
    for s in (-1, 1):
        z = s * W
        k.prism([(-7.05, 1.3), (-7.05, 1.0), (-6.4, 0.36), (6.4, 0.36), (7.05, 1.0), (7.05, 1.3)], 0.016, (0, 0, z), paint, keep=True)
        k.box((14.2, 0.13, 0.13), (0, 1.33, z), plain, bevel=0.012, keep=True)
        k.box((12.8, 0.03, 0.2), (0, 0.35, z - s * 0.06), plain, keep=True)
        k.box((12.8, 0.11, 0.03), (0, 0.4, z + s * 0.02), plain, bevel=0.006)
        for e in (-1, 1):
            k.box((0.91, 0.09, 0.05), (e * 6.72, 0.68, z + s * 0.02), plain, (0, 0, e * 0.777), bevel=0.006)
        for i in range(-6, 7):  # pressed posts
            k.prism([(-0.075, 0), (0.075, 0), (0.05, 0.075), (-0.05, 0.075)], 0.84, (i * 1.02, 0.84, z + s * 0.008), plain, 'y', r=(0, 0, 0) if s > 0 else (0, math.pi, 0), bevel=0.008)
        for e in (-1, 1):
            for i in range(4):
                k.tube([(e * 7.28 - 0.19, 0.52 + i * 0.27, z), (e * 7.28 - 0.19, 0.52 + i * 0.27, z + s * 0.09), (e * 7.28 + 0.19, 0.52 + i * 0.27, z + s * 0.09), (e * 7.28 + 0.19, 0.52 + i * 0.27, z)], 0.013, WHITE, 6)
            for dx in (-0.2, 0.2):
                k.box((0.05, 1.0, 0.02), (e * 7.28 + dx, 0.94, z), plain)
            k.box((0.45, 0.02, 0.24), (e * 7.28, 0.4, z), grate)
        # container guides and the locks that hold the upper box
        for e in (-1, 1):
            k.prism([(0, 0), (0.24, 0), (0.24, 0.16), (0.1, 0.2), (0, 0.2)], 0.1, (e * 6.05 - 0.12, 1.4, z), grate, bevel=0.012)
    for x in (-5.95, -4.0, -2.0, 0.0, 2.0, 4.0, 5.95):
        k.box((0.5 if abs(x) in (5.95, 0.0) else 0.22, 0.09, 2.84), (x, 0.30, 0), CAST, bevel=0.008, keep=abs(x) in (5.95, 0.0))
    for e in (-1, 1):
        k.tube([(e * 5.9, 0.3, -1.3), (e * 4.0, 0.3, 1.3), (e * 2.0, 0.3, -1.3), (0, 0.3, 1.3)], 0.045, CAST, 6)
        for s in (-1, 1):
            k.box((0.2, 0.05, 0.2), (e * 6.0, 0.36, s * 1.13), STEEL, bevel=0.01)
        # sloping end wall, platform with its grating
        k.box((0.03, 1.02, 2.88), (e * 6.72, 0.83, 0), plain, keep=True)
        for z in (-0.95, -0.32, 0.32, 0.95):
            k.prism([(0, 0.4), (0, 1.26), (e * 0.62, 1.26), (e * 0.1, 0.4)], 0.02, (e * 6.74, 0, z), plain)
        k.box((1.28, 0.05, 2.86), (e * 7.42, 1.26, 0), plain, bevel=0.008, keep=True)
        k.box((1.2, 0.2, 0.3), (e * 7.45, 1.13, 0), plain)
        for s in (-1, 1):
            k.box((0.06, 0.16, 2.86), (e * 8.03, 1.2, 0), plain)
        for i in range(9):
            k.box((1.1, 0.03, 0.06), (e * 7.42, 1.30, -1.24 + i * 0.31), grate)
        for i in range(5):
            k.box((0.03, 0.03, 2.6), (e * 7.42 - 0.5 + i * 0.25, 1.30, 0), grate)
    with k.at((-WELL_HALF, 0, 0)):
        # the articulated joint: one well's tongue in the other's cup on the centre plate, and the brake pipe across
        k.cyl(0.26, 0.12, (0, 0.9, 0), CAST, 'y', 24, bevel=0.015)
        k.box((0.62, 0.22, 0.36), (-0.3, 1.02, 0), CAST, bevel=0.04)
        k.box((0.62, 0.3, 0.46), (0.3, 1.02, 0), CAST, bevel=0.04)
        k.cyl(0.075, 0.42, (0, 1.05, 0), STEEL, 'y', 14)
        k.tube([(-0.62, 0.98, 0.62), (-0.35, 0.8, 0.62), (0, 0.72, 0.62), (0.35, 0.8, 0.62), (0.62, 0.98, 0.62)], 0.027, RUBBER, 7, 4)
        k.tube([(-0.62, 0.98, -0.62), (-0.35, 0.8, -0.62), (0, 0.72, -0.62), (0.35, 0.8, -0.62), (0.62, 0.98, -0.62)], 0.02, RUBBER, 7, 4)


def well_end(k):
    """The outer end of the set, facing +x, its truck's middle at x 0: draft gear, coupler, hoses, end rail and hand brake."""
    plain = Paint(WELL, 0.5, 0.0, 0.85)
    k.box((0.9, 0.36, 0.4), (0.1, 0.96, 0), plain, bevel=0.02)
    coupler_na(k, 0.42, 1)
    k.tube([(0.5, 0.82, 0.3), (0.66, 0.76, 0.3), (0.86, 0.5, 0.22), (0.92, 0.34, 0.12)], 0.026, RUBBER, 7, 5)
    k.box((0.05, 0.2, 2.9), (0.02, 1.2, 0), plain)
    for s in (-1, 1):
        k.tube([(0, 1.28, s * 1.36), (0, 2.3, s * 1.36), (0, 2.36, s * 1.30), (0, 2.36, s * 0.3), (0, 2.3, s * 0.24), (0, 1.28, s * 0.24)], 0.018, WHITE, 6)
        k.tube([(0, 1.82, s * 1.36), (0, 1.82, s * 0.24)], 0.014, WHITE, 6)
    # the brake wheel on its own stand, with the gear box and chain rod
    k.box((0.1, 0.85, 0.12), (-0.02, 1.68, 0.82), plain, bevel=0.01)
    k.box((0.14, 0.26, 0.22), (0.05, 2.02, 0.82), CAST, bevel=0.03)
    n = 24
    k.tube([(0.2, 2.02 + math.sin(2 * math.pi * i / n) * 0.27, 0.82 + math.cos(2 * math.pi * i / n) * 0.27) for i in range(n + 1)], 0.014, STEEL, 6)
    for i in range(3):
        t = 2 * math.pi * i / 3 + 0.4
        k.tube([(0.14, 2.02, 0.82), (0.2, 2.02 + math.sin(t) * 0.27, 0.82 + math.cos(t) * 0.27)], 0.011, STEEL, 5)
    k.tube([(0.05, 1.9, 0.82), (0.0, 1.0, 0.82)], 0.012, STEEL, 5)


def well_models():
    near, truck, end, far = Kit(), Kit(), Kit(), Kit(False, 0.6)
    well_wagon(near)
    truck_na4(truck)
    well_end(end)
    well_wagon(far)
    with far.at((-WELL_HALF, 0, 0)):
        truck_na4(far)
    livery = _livery((well_side(), well_side()))
    return {'wagon': (near, 2048, livery), 'truck': (truck, 1024, None), 'end': (end, 512, None), 'far': (far, 512, livery)}


# ------------------------------------------------------------------------------------------------------- assets

def _livery(side, end=None):
    left, right = side
    out = {'+z': left, '-z': right}
    if end:
        out['+x'], out['-x'] = end
    return out


def loco_models(which):
    """The locomotive's meshes, ready to bake: name -> (kit, map size, livery)."""
    eu = which == 'loco-eu'
    build, bogie, at = (loco_eu, bogie_eu6, EU_BOGIE_X) if eu else (loco_na, truck_na6, NA_TRUCK_X)
    livery = _livery((euro4000_side(), euro4000_side()), (euro4000_end(), euro4000_end())) if eu else _livery((sd70_side(False), sd70_side(True)), (sd70_end(True), sd70_end(False)))
    body, glass, under, far = Kit(), Kit(), Kit(), Kit(False, 0.5)
    build(body, glass)
    bogie(under)
    build(far, far)
    for x in (at, -at):
        with far.at((x, 0, 0)):
            bogie(far)
    return {'body': (body, 2048, livery), 'bogie': (under, 1024, None), 'glass': (glass, 0, None), 'far': (far, 512, livery)}


def wagon_models():
    near, far = Kit(), Kit(False, 0.6)
    flat_wagon(near)
    flat_wagon(far)
    livery = _livery((flat_side(), flat_side()))
    return {'wagon': (near, 2048, livery), 'far': (far, 512, livery)}


def track_models(gauge_half):
    near = Kit()
    sleeper(near, gauge_half)
    return {'sleeper': (near, 512, None)}


SOURCES = {
    'loco-eu': ('Vossloh Euro 4000, Spanish class 335', 'Railway Gazette International, July 2006, table II', {'overBuffersM': 23.02, 'widthM': 2.85, 'heightM': 4.264, 'bogieCentresM': 14.6, 'bogieWheelbaseM': 3.6, 'wheelM': 1.067}),
    'loco-na': ('EMD SD70ACe', 'thedieselshop.us and trainiax.net data pages', {'overCouplersM': 22.63, 'widthM': 3.12, 'heightM': 4.85, 'truckCentresM': 14.58, 'truckWheelbaseM': 4.14, 'wheelM': 1.067}),
    'wagon-flat': ('60 ft container wagon, type Sgnss, on Y25 bogies', 'knowledge-base/dk_ops__rail_container_trains.md', {'overBuffersM': 19.64, 'deckM': DECK, 'bogieCentresM': 2 * FLAT_BOGIE_X, 'wheelM': 0.92}),
    'wagon-well': ('40 ft well of an articulated double-stack set, Gunderson Maxi-Stack type', 'knowledge-base/dk_ops__rail_container_trains.md', {'truckCentresM': 2 * WELL_HALF, 'floorM': 0.36, 'wheelM': 0.965}),
    'track-standard': ('Concrete sleepers with spring clips in stone ballast, standard gauge', 'gauge 1,435 mm; sleeper pitch and stone size estimated', {'gaugeM': 1.435, 'sleeperPitchM': SLEEPER_PITCH, 'bedM': list(BED)}),
    'track-iberian': ('Concrete sleepers with spring clips in stone ballast, Iberian gauge', 'gauge 1,668 mm; sleeper pitch and stone size estimated', {'gaugeM': 1.668, 'sleeperPitchM': SLEEPER_PITCH, 'bedM': list(BED)}),
}


def sidecar(name, triangles, bounds):
    machine, source, measures = SOURCES[name]
    lo, hi = bounds
    return {
        'asset': name,
        'kind': 'train-track' if name.startswith('track') else 'train-wagon' if name.startswith('wagon') else 'train-loco',
        'machine': machine,
        'dimensions': {'boundsMin': lo, 'boundsMax': hi, **measures},
        'axes': {'up': '+Y', 'forward': '+X', 'origin': 'middle of the vehicle on the top of the rail'},
        'nodes': [{'name': n, 'role': 'lod' if n.startswith('LOD') else 'mesh'} for n in triangles],
        'travelLimits': {},
        'attachPoints': [{'name': 'bogie', 'x': x} for x in ({'loco-eu': (EU_BOGIE_X, -EU_BOGIE_X), 'loco-na': (NA_TRUCK_X, -NA_TRUCK_X)}.get(name, ()))],
        'groundContact': {'y': 0, 'points': [], 'note': 'y 0 is the top of the rail'},
        'provenance': [{'fact': 'measures', 'tag': 'V', 'source': source}, {'fact': 'shape and small parts', 'tag': 'A', 'source': 'known shape of the machine; no photograph was read or copied'}],
        'triangles': {k: v for k, v in triangles.items() if v},
    }
