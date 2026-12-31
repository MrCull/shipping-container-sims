"""The reach stacker (#564), after the Kalmar DRG450-65S5. Measures: `V` published, `A` estimated from the machine's known shape.

V (a DRG450-65S5XE's published specification): wheelbase 6.5 m, chassis RAL 3000 red, cab RAL 7037 grey, boom RAL 7021 black grey with white
lettering, black anti-slip on the mudguards and tanks, rubber flaps behind the wheels, mirrors and lamps on the front mudguards, lamps
on a bracket at the back, walkway and handrail with a long bottom step on the left, cab on slides.
A: everything else, tyres 18.00-25 (1.62 m) included. No photograph was read or copied.

The machine faces +x, front axle at the origin, ground at y 0, its left at -z. `boom` and `inner` have frames of their own: the boom
turns about its origin, the inner part has its origin on the boom's middle line above the pin of the spreader's head.
"""
import math

from .rail_drawing import Drawing
from .rail_kit import Kit, Paint, Solid
from .trains import BLACK, CAST, CHROME, DESK, FRAME, GLASS, LAMP, MESH, REDLAMP, RUBBER, SEAT, STEEL, bolt, grille, hose

RED = Paint('#a01c1c', 0.42, 0.0, 0.6)
RED_LIVERY = RED.with_livery()
RED_DARK = Paint('#741414', 0.5, 0.0, 0.8)
GREY = Paint('#85888a', 0.45, 0.0, 0.45)
BOOM = Paint('#34383b', 0.42, 0.0, 0.55)
BOOM_LIVERY = BOOM.with_livery()
SLIDER = Paint('#4a4e51', 0.36, 0.25, 0.7)
GRIP = Paint('#1f2021', 0.95, 0.0, 0.3)
YELLOW = Paint('#d8a21a', 0.45, 0.0, 0.5)
AMBER = Paint('#e0861a', 0.2, 0.0, 0.0)
HOT = Paint('#6c655e', 0.55, 0.6, 0.8)
TYRE = Paint('#1c1c1d', 0.92, 0.0, 0.75)
RIM = Paint('#b9b8b2', 0.42, 0.1, 0.8)
WHITE = '#dcdcd6'
SIDES = (-1, 1)

TYRE_R = 0.81
REAR_X = -6.5
DECK = 1.62
TAIL = -8.02
# as the scene uses them (`modules/stackerModels.ts`)
PIVOT = (-6.25, 3.95)
RAM = {'z': 0.93, 'footX': -0.95, 'footY': 1.35, 'alongM': 5.7, 'belowM': 0.38, 'lugZ': 0.77}
BOOM_M = 7.3


def arc(cx, cy, r, a0, a1, n):
    return [(cx + r * math.cos(a0 + (a1 - a0) * i / n), cy + r * math.sin(a0 + (a1 - a0) * i / n)) for i in range(n + 1)]


def rounded(k, solid, width, segments=2, angle_deg=28):
    """The finished solid, its edges rounded on the near level only."""
    return (solid.round(width, segments, angle_deg) if k.detail else solid).done()


# ------------------------------------------------------------------------------------------------------------ wheels

def wheel(k):
    """An earthmover tyre on its five-piece rim, axle along z, hub towards +z, middle at the origin."""
    r, w = TYRE_R, 0.25
    tyre = [(0.33, -w + 0.03), (0.36, -w), (0.45, -w - 0.018), (0.6, -w - 0.022), (0.7, -w - 0.004), (0.765, -w + 0.02), (0.785, -w + 0.06), (0.788, 0), (0.785, w - 0.06), (0.765, w - 0.02), (0.7, w + 0.004), (0.6, w + 0.022), (0.45, w + 0.018), (0.36, w), (0.33, w - 0.03)]
    if not k.detail:
        k.cyl(r - 0.01, 2 * w, (0, 0, 0), TYRE, 'z', 28, keep=True)
        k.cyl(0.37, 0.02, (0, 0, w), RIM, 'z', 20, keep=True)
        return
    k.lathe(tyre, (0, 0, 0), TYRE, 'z', 44, ring=True)
    # deep lugs from each shoulder to past the middle, grooves half as wide between them
    for i in range(22):
        for s in SIDES:
            with k.at((0, 0, 0), (0, 0, 2 * math.pi * (i + (0.5 if s > 0 else 0)) / 22)):
                k.prism([(-0.06, 0.0), (0.06, 0.0), (0.075, s * 0.14), (0.085, s * 0.246), (-0.06, s * 0.246), (-0.06, s * 0.13)], 0.05, (0, r - 0.028, 0), TYRE, 'y')
                k.box((0.14, 0.075, 0.02), (0.012, r - 0.07, s * 0.246), TYRE)
    # rim: flange with its lock ring, then the dish down to the disc the nuts hold
    k.lathe([(0.0001, -0.2), (0.36, -0.2), (0.375, w - 0.012), (0.375, w + 0.012), (0.345, w + 0.014), (0.335, w - 0.03), (0.32, w - 0.08), (0.3, 0.1), (0.27, 0.07), (0.2, 0.06), (0.0001, 0.06)], (0, 0, 0), RIM, 'z', 36)
    k.cyl(0.16, 0.16, (0, 0, 0.12), FRAME, 'z', 22, bevel=0.015)
    k.cyl(0.1, 0.05, (0, 0, 0.215), CAST, 'z', 16, bevel=0.01)
    for i in range(14):
        a = 2 * math.pi * i / 14
        bolt(k, (math.cos(a) * 0.225, math.sin(a) * 0.225, 0.08), 0.02, 0.05, STEEL)
    k.tube([(0.27, 0.05, 0.1), (0.3, 0.06, 0.2), (0.34, 0.06, 0.25)], 0.008, STEEL, 5)


WHEELS = [(0, s * z, s, twin) for s in SIDES for z, twin in ((1.8, False), (1.22, True))] + [(REAR_X, s * 1.25, s, False) for s in SIDES]


# ------------------------------------------------------------------------------------------------------------- chassis

def lamp(k, p, r=(0, 0, 0), size=0.15):
    """A square work lamp facing +x on its bracket."""
    with k.at(p, r):
        k.box((0.08, size, size), (0, 0, 0), BLACK, bevel=0.018)
        k.box((0.012, size * 0.78, size * 0.78), (0.04, 0, 0), LAMP, bevel=0.004)
        for y in (-0.03, 0, 0.03):
            k.box((0.03, 0.006, size * 0.9), (-0.045, y, 0), BLACK)


def fender(k, s):
    """Front mudguard over the double tyres: one plate rolled round them, flat on top to stand on, with a lip, flaps, lamps and mirror."""
    n = 30 if k.detail else 9
    e = 0.62
    def rolled(ax, ay):
        out = []
        for i in range(n + 1):
            a = -0.1 + (math.pi + 0.22) * i / n
            c, d = math.cos(a), math.sin(a)
            out.append((math.copysign(abs(c) ** e, c) * ax, TYRE_R + math.copysign(abs(d) ** e, d) * ay))
        return out
    outer, inner = rolled(1.03, 0.97), rolled(1.005, 0.945)
    k.prism(outer + inner[::-1], 1.3, (0, 0, s * 1.47), RED, 'z', keep=True)
    lip = rolled(0.955, 0.9)
    k.prism(outer + lip[::-1], 0.02, (0, 0, s * 2.115), RED, 'z', keep=True)
    k.prism(outer + lip[::-1], 0.02, (0, 0, s * 0.83), RED_DARK, 'z')
    # anti-slip on top, its edges in the plate
    k.box((1.24, 0.008, 1.1), (-0.02, TYRE_R + 0.973, s * 1.47), GRIP)
    for x in (-0.62, 0.58):
        k.box((0.06, 0.02, 1.2), (x, TYRE_R + 0.965, s * 1.47), RED_DARK, bevel=0.004)
    # flaps with their clamping bars
    for x, y, lean in ((-1.03, 0.62, 0.06), (1.03, 0.68, -0.04)):
        k.box((0.02, 0.42, 1.22), (x, y, s * 1.47), RUBBER, (0, 0, lean))
        k.box((0.03, 0.06, 1.24), (x * 1.01, y + 0.2, s * 1.47), STEEL)
        for i in range(6):
            bolt(k, (x * 1.03, y + 0.2, s * (0.95 + 0.21 * i)), 0.014, 0.02, STEEL, 'x')
    for x in (-0.72, 0.72):
        k.box((0.12, 0.09, 0.5), (x, 1.5, s * 0.72), RED_DARK, bevel=0.012)
    # lamp bracket and mirror on a bent post
    y = TYRE_R + 0.97
    k.box((0.05, 0.16, 0.72), (0.62, y + 0.08, s * 1.62), FRAME, bevel=0.012)
    for z in (1.42, 1.64):
        lamp(k, (0.68, y + 0.16, s * z), (0, 0, -0.1))
    k.box((0.07, 0.1, 0.16), (0.67, y + 0.13, s * 1.86), AMBER, bevel=0.02)
    k.tube([(0.6, y, s * 2.0), (0.6, y + 0.5, s * 2.02), (0.62, y + 0.92, s * 2.1), (0.62, y + 0.98, s * 2.16)], 0.02, FRAME, 8, 4)
    with k.at((0.62, y + 0.84, s * 2.12), (0, s * 0.18, 0)):
        k.box((0.07, 0.44, 0.26), (0, 0, 0), BLACK, bevel=0.03)
        k.box((0.01, 0.38, 0.21), (-0.036, 0, 0), CHROME, bevel=0.004)
    k.tube([(0.5, y, s * 1.02), (0.5, y + 0.62, s * 1.02), (0.05, y + 0.62, s * 1.02), (0.05, y, s * 1.02)], 0.019, YELLOW, 7)
    # a reflector and the lifting eye on the lip
    k.box((0.14, 0.05, 0.012), (-0.86, 1.36, s * 2.13), AMBER)


def chassis(k):
    # two deep frame plates with their flanges, floor, front cross member with the tow eyes
    side = [(0.98, 1.36), (0.98, 0.98), (0.72, 0.62), (-5.3, 0.5), (-5.5, 0.9), (-5.5, 1.5), (-1.3, 1.5), (-0.7, 1.66), (0.5, 1.66)]
    for s in SIDES:
        k.prism(side, 0.05, (0, 0, s * 0.66), RED, 'z', bevel=0.008, keep=True)
        k.box((4.6, 0.04, 0.2), (-3.1, 0.52, s * 0.66), RED_DARK, bevel=0.008)
    k.box((5.6, 0.05, 1.28), (-2.7, 0.62, 0), FRAME)
    k.box((0.09, 0.62, 1.36), (0.95, 1.16, 0), RED, bevel=0.02, keep=True)
    k.box((1.5, 0.05, 1.3), (0.2, 1.64, 0), RED, bevel=0.01, keep=True)
    k.box((0.9, 0.01, 1.0), (0.2, 1.67, 0), GRIP)
    # cover over the gear in front of the cab, and the gearbox behind it
    k.box((0.72, 0.03, 1.26), (-0.94, 1.5, 0), RED, bevel=0.006, keep=True)
    k.box((0.6, 0.01, 1.0), (-0.94, 1.518, 0), GRIP)
    for x, z in ((-0.64, 0.56), (-0.64, -0.56), (-1.24, 0.56), (-1.24, -0.56)):
        bolt(k, (x, 1.52, z), 0.02, 0.02, STEEL, 'y')
    k.box((0.9, 0.7, 0.8), (-3.4, 1.15, 0), CAST, bevel=0.06)
    for s in SIDES:
        k.prism([(0, -0.09), (0.12, -0.09), (0.19, -0.03), (0.19, 0.05), (0.12, 0.1), (0, 0.1)], 0.05, (0.99, 1.1, s * 0.42), STEEL, 'z', bevel=0.008)
        k.cyl(0.03, 0.1, (1.11, 1.105, s * 0.42), BLACK, 'z', 10)
        for i in range(4):
            bolt(k, (1.0, 0.95 + 0.14 * i, s * 0.6), 0.018, 0.02, CAST, 'x')
    # drive axle: banjo, diff, hub reductions; steering axle with its ram
    k.cyl(0.2, 2.5, (0, TYRE_R, 0), FRAME, 'z', 20)
    k.lathe([(0.0001, -0.34), (0.2, -0.32), (0.36, -0.12), (0.38, 0), (0.36, 0.12), (0.22, 0.34), (0.12, 0.5), (0.0001, 0.5)], (0, TYRE_R, 0), CAST, 'x', 24)
    k.cyl(0.06, 2.6, (-1.7, 0.86, 0), STEEL, 'x', 12)
    k.box((0.42, 0.4, 1.7), (REAR_X, TYRE_R, 0), FRAME, bevel=0.05)
    k.cyl(0.08, 1.5, (REAR_X - 0.3, TYRE_R, 0), STEEL, 'z', 14)
    for s in SIDES:
        k.box((0.3, 0.5, 0.2), (REAR_X, TYRE_R, s * 0.92), CAST, bevel=0.04)
        k.cyl(0.09, 0.62, (REAR_X, TYRE_R, s * 0.92), STEEL, 'y', 14)
        # feet of the lift rams: a fork on the frame
        x, y = RAM['footX'], RAM['footY']
        for dz in (-0.2, 0.2):
            k.prism([(-0.36, -0.36), (0.36, -0.36), (0.3, -0.05), *arc(0, 0, 0.17, 0.2, math.pi - 0.2, 8), (-0.3, -0.05)], 0.05, (x, y, s * (RAM['z'] + dz)), RED, 'z', bevel=0.008)
        k.box((0.8, 0.14, 0.62), (x, y - 0.4, s * 0.95), RED_DARK, bevel=0.02)
        k.cyl(0.08, 0.54, (x, y, s * RAM['z']), STEEL, 'z', 16, bevel=0.01)
        hose(k, (x - 0.3, y - 0.25, s * 0.72), (x - 0.05, y + 0.32, s * 0.78), 0.05)


def tanks(k):
    """Oil tank on the right, fuel and batteries on the left with the way up: long bottom step, steps, walkway and handrail."""
    for s in SIDES:
        body = Solid([(-1.45, 0.62), (-4.95, 0.62), (-5.2, 0.86), (-5.2, DECK - 0.04), (-1.45, DECK - 0.04)], 1.02, 'z', (0, 0, s * 1.24))
        k.solid(rounded(k, body, 0.05, 3), RED_LIVERY)
        # treads on top with a kick plate
        k.box((3.6, 0.03, 0.98), (-3.35, DECK - 0.02, s * 1.25), FRAME, bevel=0.006, keep=True)
        k.box((3.5, 0.008, 0.86), (-3.35, DECK, s * 1.25), GRIP)
        k.box((3.6, 0.09, 0.012), (-3.35, DECK + 0.03, s * 1.74), YELLOW)
        # handrail with a middle rail, bent at its ends
        z = s * 1.7
        k.tube([(-1.72, DECK - 0.02, z), (-1.72, DECK + 0.9, z), (-1.8, DECK + 1.02, z), (-4.95, DECK + 1.02, z), (-5.05, DECK + 0.92, z), (-5.05, DECK - 0.02, z)], 0.021, YELLOW, 8)
        k.tube([(-1.72, DECK + 0.52, z), (-5.05, DECK + 0.52, z)], 0.016, YELLOW, 7)
        for x in (-2.8, -3.95):
            k.tube([(x, DECK - 0.02, z), (x, DECK + 1.02, z)], 0.02, YELLOW, 7)
        for x in (-1.72, -2.8, -3.95, -5.05):
            k.box((0.1, 0.014, 0.08), (x, DECK + 0.005, z), YELLOW)
    # left: steps in side plates, the lowest one long
    for x in (-1.12, -1.7):
        k.box((0.025, 1.16, 0.3), (x, 1.02, -1.9), RED_DARK, bevel=0.006)
    k.box((0.025, 0.3, 0.3), (-2.42, 0.57, -1.9), RED_DARK, bevel=0.006)
    k.box((1.5, 0.04, 0.34), (-1.75, 0.44, -1.92), STEEL, bevel=0.008)
    k.box((1.5, 0.1, 0.02), (-1.75, 0.42, -2.09), YELLOW)
    for y in (0.83, 1.22):
        k.box((0.56, 0.035, 0.3), (-1.41, y, -1.9), STEEL, bevel=0.006)
        for i in range(5):
            k.box((0.5, 0.012, 0.02), (-1.41, y + 0.02, -1.8 - i * 0.05), GRIP)
    k.tube([(-1.72, 0.7, -2.07), (-1.72, 1.5, -2.07), (-1.72, DECK + 0.6, -1.86), (-1.72, DECK + 0.95, -1.72)], 0.019, YELLOW, 7, 3)
    k.tube([(-1.1, 0.7, -2.07), (-1.1, 2.45, -2.04), (-1.02, 2.56, -2.02), (-0.72, 2.56, -1.98), (-0.62, 2.46, -1.97), (-0.62, 1.76, -1.96)], 0.019, YELLOW, 7)
    k.cyl(0.075, 0.07, (-4.5, DECK + 0.03, -1.5), BLACK, 'y', 16, bevel=0.01)
    # right: filters, sight glass, filler, valve block with its pipes
    k.cyl(0.11, 0.2, (-4.3, DECK + 0.09, 1.15), CAST, 'y', 18, bevel=0.015)
    k.cyl(0.11, 0.2, (-4.7, DECK + 0.09, 1.15), CAST, 'y', 18, bevel=0.015)
    k.box((0.05, 0.3, 0.03), (-2.0, 1.2, 1.76), CHROME, bevel=0.006)
    k.box((0.5, 0.24, 0.3), (-1.75, DECK + 0.13, 1.1), CAST, bevel=0.02)
    for i in range(5):
        hose(k, (-1.55 - i * 0.09, DECK + 0.25, 1.06), (-1.12, 1.5 - i * 0.05, 0.86 + i * 0.03), 0.04 + i * 0.01, r=0.016)


def hood(k):
    """The engine under its hood, louvres along both sides, air cleaner and exhaust standing beside it."""
    top = Solid([(-3.62, 1.5), (-3.62, 2.42), (-3.8, 2.62), (-5.5, 2.74), (-5.5, 1.5)], 1.36, 'z').and_([(-0.68, 1.4), (-0.68, 2.5), (-0.5, 2.8), (0.5, 2.8), (0.68, 2.5), (0.68, 1.4)], 3, 'x', (-4.6, 0, 0))
    k.solid(rounded(k, top, 0.045, 3, 20), RED_LIVERY)
    for s in SIDES:
        grille(k, -5.3, 1.86, -4.62, 2.36, s * 0.685, RED_DARK, BLACK, 9, 0.02)
        grille(k, -4.42, 1.86, -3.86, 2.36, s * 0.685, RED_DARK, BLACK, 9, 0.02)
        for x in (-5.0, -4.1):
            k.box((0.12, 0.03, 0.03), (x, 2.44, s * 0.69), STEEL, bevel=0.008)
    for x in (-4.0, -5.1):
        k.tube([(x, 2.62, -0.16), (x, 2.73, -0.13), (x, 2.73, 0.13), (x, 2.62, 0.16)], 0.014, BLACK, 6)
    k.box((0.02, 0.012, 1.0), (-4.55, 2.685, 0), BLACK)
    # air cleaner with its rain cap, on a bracket
    k.lathe([(0.0001, -0.34), (0.15, -0.34), (0.17, -0.31), (0.17, 0.2), (0.15, 0.24), (0.09, 0.26), (0.09, 0.4), (0.15, 0.41), (0.16, 0.44), (0.13, 0.5), (0.0001, 0.52)], (-3.95, 2.35, 0.98), BLACK, 'y', 26)
    k.box((0.3, 0.05, 0.34), (-3.95, 2.12, 0.86), FRAME, bevel=0.01)
    k.tube([(-3.95, 2.02, 0.98), (-3.95, 1.9, 0.9), (-3.98, 1.88, 0.66)], 0.07, RUBBER, 12, 4)
    # exhaust: silencer in a pierced shield, pipe cut on the slant
    k.cyl(0.13, 0.72, (-4.75, 2.32, -0.98), HOT, 'y', 24, bevel=0.03)
    k.cyl(0.148, 0.5, (-4.75, 2.34, -0.98), Paint('#8f9190', 0.4, 0.7, 0.7), 'y', 24)
    for i in range(5):
        for j in range(12):
            a = 2 * math.pi * (j + 0.5 * (i % 2)) / 12
            k.cyl(0.018, 0.012, (-4.75 + math.cos(a) * 0.147, 2.16 + i * 0.09, -0.98 + math.sin(a) * 0.147), BLACK, 'y', 6)
    k.tube([(-4.75, 2.66, -0.98), (-4.75, 3.0, -0.98), (-4.8, 3.12, -0.98), (-4.98, 3.2, -0.98)], 0.055, HOT, 14, 4)
    k.box((0.06, 0.05, 0.36), (-4.75, 2.1, -0.86), FRAME)
    k.tube([(-4.75, 1.98, -0.98), (-4.75, 1.86, -0.9), (-4.75, 1.84, -0.66)], 0.055, HOT, 12, 4)


def counterweight(k):
    """One casting: rounded round the tail, waisted under, wheel arches with a lip, pockets for lamps, the radiator's opening in it."""
    r, half = 0.62, 1.53
    plan = [(-5.28, -half), *[(x, z) for x, z in arc(TAIL + r, -half + r, r, math.pi * 1.5, math.pi, 10)], (TAIL - 0.05, -0.5), (TAIL - 0.05, 0.5), *arc(TAIL + r, half - r, r, math.pi, math.pi * 0.5, 10), (-5.28, half)]
    outline = [(-5.28, 0.72), (-7.3, 0.56), (-7.75, 0.62), (TAIL - 0.02, 0.95), (TAIL - 0.1, 1.3), (TAIL - 0.1, 1.62), (TAIL + 0.08, 2.2), (TAIL + 0.3, 2.42), (-5.28, 2.42)]
    w = Solid(plan, 3, 'y', (0, 1.5, 0)).and_(outline, 4, 'z')
    for s in SIDES:
        w.cut([(REAR_X + 1.03, -0.2), *arc(REAR_X, TYRE_R, 1.03, 0, math.pi, 22), (REAR_X - 1.03, -0.2)], 1.0, 'z', (0, 0, s * 1.34))
        # pockets for the lamps at the corners, a long shallow panel along the side
        w.cut_box((0.5, 0.22, 0.5), (TAIL + 0.12, 2.02, s * 1.02), bevel=0.03)
        w.cut_box((0.55, 0.2, 0.1), (-5.75, 2.16, s * 1.56), bevel=0.02)
        w.cut_box((0.16, 0.2, 0.32), (-7.0, 2.42, s * 1.1), bevel=0.03)
    w.cut_box((0.5, 0.46, 1.36), (TAIL + 0.02, 1.96, 0), bevel=0.03)
    k.solid(rounded(k, w, 0.05, 3, 25), RED_LIVERY)
    for s in SIDES:
        # arch lip, inside of the arch, flap behind the wheel
        k.prism(arc(REAR_X, TYRE_R, 1.05, 0.02, math.pi - 0.02, 26) + arc(REAR_X, TYRE_R, 0.99, math.pi - 0.02, 0.02, 26), 0.05, (0, 0, s * 1.52), RED_DARK, 'z', keep=True)
        k.box((0.02, 0.4, 0.5), (REAR_X - 1.05, 0.55, s * 1.24), RUBBER)
        # lamps in their pockets
        k.box((0.02, 0.2, 0.46), (TAIL + 0.33, 2.02, s * 1.02), BLACK)
        for z, paint, rad in ((0.88, REDLAMP, 0.07), (1.04, AMBER, 0.07), (1.19, LAMP, 0.055)):
            k.lathe([(0.0001, -0.02), (rad, -0.02), (rad + 0.012, 0.0), (rad + 0.012, 0.1), (0.0001, 0.1)], (TAIL + 0.16, 2.02, s * z), paint, 'x', 20)
        # lifting eye in its recess
        k.tube([(-7.0, 2.36, s * 1.0), (-7.0, 2.47, s * 1.02), (-7.0, 2.47, s * 1.18), (-7.0, 2.36, s * 1.2)], 0.024, CAST, 8, 3)
        # lamp bracket on top, facing back
        k.tube([(-7.6, 2.4, s * 1.28), (-7.6, 2.72, s * 1.28)], 0.022, FRAME, 7)
        lamp(k, (-7.66, 2.78, s * 1.28), (0, math.pi, 0.0), 0.16)
    # radiator: core, bars, its frame
    k.box((0.02, 0.44, 1.3), (TAIL + 0.24, 1.96, 0), MESH)
    for i in range(12):
        k.box((0.05, 0.012, 1.3), (TAIL + 0.16, 1.76 + i * 0.036, 0), FRAME, (0, 0, 0.5))
    for z in (-0.33, 0, 0.33):
        k.box((0.03, 0.44, 0.03), (TAIL + 0.13, 1.96, z), FRAME)
    # tow pin, camera and a plate with bolts
    k.box((0.14, 0.26, 0.4), (TAIL - 0.09, 1.02, 0), CAST, bevel=0.03)
    k.box((0.16, 0.09, 0.3), (TAIL - 0.12, 1.02, 0), BLACK)
    k.cyl(0.03, 0.42, (TAIL - 0.13, 1.06, 0), STEEL, 'y', 12, bevel=0.006)
    k.box((0.08, 0.08, 0.1), (TAIL + 0.06, 2.3, 0), BLACK, bevel=0.02)
    # beacon on its post
    k.tube([(-7.2, 2.4, -1.3), (-7.2, 3.3, -1.3)], 0.022, FRAME, 8)
    k.lathe([(0.0001, 0.0), (0.075, 0.0), (0.08, -0.1), (0.07, -0.16), (0.0001, -0.18)], (-7.2, 3.3, -1.3), AMBER, 'y', 18)


def towers(k):
    """The two plates that hold the boom, stiffened, with the bearing of its pin."""
    px, py = PIVOT
    for s in SIDES:
        plate = Solid([(-5.35, 2.36), (-5.5, 2.75), (px + 0.44, py - 0.1), *arc(px, py, 0.4, 0.15, math.pi * 0.95, 14), (px - 0.62, 3.2), (-7.35, 2.36)], 0.09, 'z', (0, 0, s * 0.64))
        plate.cut(arc(-6.3, 2.98, 0.24, 0, math.pi * 2, 22)[:-1], 1, 'z')
        k.solid(rounded(k, plate, 0.012, 1, 40), RED)
        edge = [(-5.42, 2.4), (-5.56, 2.76), (px + 0.42, py - 0.12)]
        for (a, b), (c, d) in zip(edge, edge[1:]):
            n = math.hypot(c - a, d - b)
            k.box((n, 0.035, 0.26), ((a + c) / 2, (b + d) / 2, s * 0.74), RED, (0, 0, math.atan2(d - b, c - a)), bevel=0.006, keep=True)
        k.box((0.035, 1.02, 0.24), (-7.02, 2.86, s * 0.74), RED, (0, 0, -0.38), bevel=0.006)
        k.box((2.1, 0.05, 0.42), (-6.35, 2.44, s * 0.74), RED_DARK, bevel=0.01)
        for i in range(8):
            bolt(k, (-5.5 - i * 0.24, 2.48, s * 0.88), 0.022, 0.03, CAST, 'y')
        k.lathe([(0.0001, 0.05), (0.13, 0.05), (0.15, 0.03), (0.24, 0.025), (0.25, -0.03), (0.0001, -0.03)][::-1] if s < 0 else [(0.0001, -0.05), (0.13, -0.05), (0.15, -0.03), (0.24, -0.025), (0.25, 0.03), (0.0001, 0.03)], (px, py, s * 0.7), CAST, 'z', 28)
        for i in range(8):
            a = 2 * math.pi * i / 8
            bolt(k, (px + math.cos(a) * 0.195, py + math.sin(a) * 0.195, s * 0.735), 0.02, 0.03, STEEL)
        hose(k, (px + 0.5, 2.6, s * 0.5), (px + 0.3, py - 0.25, s * 0.48), -0.1, r=0.02)
        hose(k, (px + 0.6, 2.6, s * 0.44), (px + 0.36, py - 0.22, s * 0.42), -0.12, r=0.02)
    k.cyl(0.11, 1.34, (px, py, 0), STEEL, 'z', 18)
    k.box((0.5, 0.06, 1.2), (-6.95, 2.8, 0), RED, (0, 0, 1.15), bevel=0.01)


# ----------------------------------------------------------------------------------------------------------------- cab

CAB_FRONT = [(-1.42, 1.66), (-1.24, 1.95), (-1.13, 2.35), (-1.12, 2.8), (-1.2, 3.18), (-1.34, 3.36)]


def cab(k, glass):
    """Low between the rams, the windscreen bowed and carried into the roof, on slides so that it can be moved back."""
    half, back, floor, sill, roof = 0.7, -3.12, 1.6, 2.1, 3.36
    for s in SIDES:
        k.box((2.4, 0.09, 0.09), (-2.42, 1.54, s * 0.52), STEEL, bevel=0.012)
        for x in (-1.6, -2.9):
            k.box((0.16, 0.07, 0.14), (x, 1.6, s * 0.52), FRAME, bevel=0.01)
    shell = Solid([(-1.42, floor), (-1.26, 1.92), (-1.22, 2.05), (-1.9, sill), (back, sill + 0.05), (back, floor)], 2 * half, 'z')
    shell.and_([(-0.95, -0.42), (-0.95, 0.42), (-1.5, half), (back - 0.1, half), (back - 0.1, -half), (-1.5, -half)], 3, 'y', (0, 2, 0))
    k.solid(rounded(k, shell, 0.05, 3, 25), GREY.with_livery())
    top = Solid([(-1.02, roof + 0.0), (-1.1, roof + 0.05), (-1.5, roof + 0.09), (back + 0.05, roof + 0.1), (back - 0.06, roof + 0.02), (back - 0.04, roof - 0.04), (-1.06, roof - 0.04)], 2 * half + 0.05, 'z')
    top.and_([(-0.9, -0.46), (-0.9, 0.46), (-1.45, half + 0.03), (back - 0.1, half + 0.03), (back - 0.1, -half - 0.03), (-1.45, -half - 0.03)], 3, 'y', (0, 3, 0))
    k.solid(rounded(k, top, 0.03, 2, 25), GREY)
    k.box((0.8, 0.02, 0.86), (-1.85, roof + 0.095, 0), GLASS, bevel=0.004)
    for z in (-0.28, 0, 0.28):
        k.tube([(-1.45, roof + 0.13, z), (-2.28, roof + 0.13, z)], 0.012, FRAME, 6)
    k.box((0.5, 0.08, 0.7), (-2.72, roof + 0.12, 0), GREY, bevel=0.025)
    # pillars and frames; the front ones follow the bow, set in from the corners
    for s in SIDES:
        k.tube([(x - 0.13, y, s * (half - 0.035)) for x, y in CAB_FRONT[1:]], 0.034, BLACK, 8, 3, keep=True)
        for x in (-2.18, back + 0.05):
            k.tube([(x, sill - 0.02, s * (half - 0.03)), (x, roof, s * (half - 0.03))], 0.034, BLACK, 8, keep=True)
        k.tube([(-1.36, sill, s * (half - 0.02)), (back + 0.04, sill + 0.04, s * (half - 0.02))], 0.024, BLACK, 7)
        k.tube([(-1.42, roof - 0.05, s * (half - 0.03)), (back + 0.04, roof - 0.04, s * (half - 0.03))], 0.026, BLACK, 7)
        # sliding window's bar, handle, hinges, grab rail
        k.box((0.02, 1.1, 0.02), (-1.78, 2.72, s * (half - 0.015)), BLACK)
        k.box((0.16, 0.035, 0.035), (-2.05, 1.96, s * (half + 0.02)), BLACK, bevel=0.01)
        for y in (1.75, 2.0):
            k.box((0.05, 0.09, 0.03), (-1.42, y, s * (half + 0.005)), BLACK, bevel=0.01)
        k.tube([(-2.28, 2.1, s * (half + 0.01)), (-2.28, 2.16, s * (half + 0.06)), (-2.28, 3.0, s * (half + 0.06)), (-2.28, 3.06, s * (half + 0.01))], 0.014, STEEL, 7)
        lamp(k, (-1.06, roof - 0.12, s * 0.5), (0, 0, -0.3), 0.13)
    k.tube([(-1.24, 2.02, -0.6), (-1.13, 2.04, 0), (-1.24, 2.02, 0.6)], 0.022, BLACK, 7, 4)
    # wiper on the bowed glass
    k.cyl(0.03, 0.05, (-1.14, 2.06, 0.1), BLACK, 'x', 10)
    k.tube([(-1.09, 2.06, 0.1), (-1.085, 2.4, -0.02), (-1.09, 2.82, -0.16)], 0.012, BLACK, 6)
    k.tube([(-1.09, 2.42, -0.2), (-1.085, 2.82, -0.17), (-1.12, 3.14, -0.13)], 0.013, RUBBER, 5)
    # inside: floor, seat on its column with arm rests, wheel, levers, screens
    k.box((1.7, 0.03, 1.2), (-2.2, 1.98, 0), DESK)
    k.cyl(0.14, 0.2, (-2.35, 2.05, 0), DESK, 'y', 14)
    k.box((0.52, 0.13, 0.52), (-2.3, 2.2, 0), SEAT, bevel=0.05)
    k.box((0.14, 0.74, 0.5), (-2.62, 2.6, 0), SEAT, (0, 0, 0.14), bevel=0.055)
    k.box((0.1, 0.2, 0.3), (-2.72, 3.06, 0), SEAT, (0, 0, 0.14), bevel=0.04)
    for s in SIDES:
        k.box((0.42, 0.07, 0.1), (-2.25, 2.44, s * 0.32), SEAT, bevel=0.025)
    k.tube([(-2.06, 2.47, 0.32), (-2.04, 2.62, 0.32)], 0.022, BLACK, 8)
    k.tube([(-1.5, 2.0, 0), (-1.72, 2.46, 0)], 0.04, DESK, 9)
    k.tube([(-1.73 + 0.06 * math.cos(a), 2.48 + 0.07 * math.cos(a), 0.2 * math.sin(a)) for a in [2 * math.pi * i / 20 for i in range(21)]], 0.014, BLACK, 6)
    k.box((0.04, 0.2, 0.28), (-1.52, 2.62, 0.46), BLACK, (0, 0.5, 0.15), bevel=0.01)
    k.box((0.04, 0.16, 0.22), (-1.5, 2.86, 0.5), BLACK, (0, 0.5, 0.15), bevel=0.01)
    k.box((0.24, 0.3, 1.0), (-1.45, 2.1, 0), DESK, (0, 0, 0.2), bevel=0.04)
    # panes: the bowed screen with its corners, both sides, back
    n = CAB_FRONT[1:]
    bow = [(x, y) for x, y in n] + [(-1.6, roof - 0.04), (-1.6, 1.95)]
    pane = Solid(bow, 2 * half - 0.05, 'z')
    pane.and_([(-1.0, -0.4), (-1.09, -0.55), (-1.3, -half + 0.03), (-1.62, -half + 0.03), (-1.62, half - 0.03), (-1.3, half - 0.03), (-1.09, 0.55), (-1.0, 0.4)], 4, 'y', (0, 2.5, 0))
    pane.cut_box((0.6, 3, 1.28), (-1.62, 2.5, 0))
    glass.solid(pane.done(), GLASS)
    for s in SIDES:
        glass.box((1.6, 1.24, 0.012), (-2.32, 2.74, s * (half - 0.035)), GLASS, keep=True)
    glass.box((0.012, 1.2, 1.26), (back + 0.05, 2.76, 0), GLASS, keep=True)


# ---------------------------------------------------------------------------------------------------------------- boom

def boom(k):
    """The outer part: a welded box, deepest where the rams push, with flanges, collar, pipes and the hose chain on top."""
    side = [(-0.32, -0.22), (-0.36, 0.0), (-0.3, 0.24), (0.55, 0.56), (BOOM_M, 0.5), (BOOM_M, -0.43), (6.35, -0.5), (4.9, -0.5), (0.8, -0.34)]
    k.solid(rounded(k, Solid(side, 0.84, 'z'), 0.018), BOOM_LIVERY)
    k.cyl(0.24, 0.92, (0, 0, 0), BOOM, 'z', 26, bevel=0.015, keep=True)
    # flange strips along top and bottom, weld plates over the lugs
    for a, b in (((0.6, 0.555), (BOOM_M - 0.1, 0.505)), ((0.9, -0.345), (4.85, -0.495)), ((4.95, -0.5), (6.3, -0.5))):
        n = math.hypot(b[0] - a[0], b[1] - a[1])
        k.box((n, 0.03, 0.96), ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0), BOOM, (0, 0, math.atan2(b[1] - a[1], b[0] - a[0])), bevel=0.005, keep=True)
    for s in SIDES:
        lx, ly = RAM['alongM'], -RAM['belowM']
        for dz in (0.58, 0.92):
            k.prism([(-0.5, 0.34), (0.46, 0.34), (0.3, -0.02), *arc(0, 0, 0.18, 0.1, -math.pi - 0.1, 10), (-0.32, 0.0)], 0.045, (lx, ly, s * (dz + 0.02)), BOOM, 'z', bevel=0.006, keep=True)
        k.box((0.96, 0.045, 0.56), (lx, ly + 0.36, s * 0.69), BOOM, bevel=0.006)
        k.cyl(0.085, 0.46, (lx, ly, s * RAM['lugZ']), STEEL, 'z', 18, bevel=0.01, keep=True)
        lamp(k, (BOOM_M + 0.02, 0.2, s * 0.58), (0, 0, -0.35), 0.15)
        lamp(k, (BOOM_M + 0.02, -0.06, s * 0.58), (0, 0, -0.5), 0.13)
        k.box((0.05, 0.5, 0.12), (BOOM_M - 0.04, 0.06, s * 0.52), FRAME, bevel=0.01)
        # wear pads' screws round the collar
        for x in (BOOM_M - 0.32, BOOM_M - 0.18):
            for y in (-0.24, 0.0, 0.24):
                bolt(k, (x, y, s * 0.455), 0.026, 0.03, STEEL)
    # collar: a heavy frame round the mouth
    for s in SIDES:
        k.box((0.4, 1.0, 0.05), (BOOM_M - 0.24, 0.035, s * 0.43), BOOM, bevel=0.01, keep=True)
        k.box((0.1, 1.06, 0.12), (BOOM_M - 0.03, 0.035, s * 0.43), BOOM, bevel=0.015, keep=True)
    for y in (0.53, -0.47):
        k.box((0.1, 0.1, 0.98), (BOOM_M - 0.03, y, 0), BOOM, bevel=0.015, keep=True)
    # pipes in clamps and the chain that carries hoses to the head, in its tray
    for i, z in enumerate((-0.36, -0.3, -0.24, -0.18)):
        k.tube([(0.1, 0.42, z), (0.6, 0.6, z), (BOOM_M - 0.5 - i * 0.1, 0.545, z)], 0.016, STEEL if i % 2 else BLACK, 7)
    for x in (1.0, 2.2, 3.4, 4.6, 5.8):
        k.box((0.07, 0.05, 0.3), (x, 0.6 - x * 0.0075, -0.27), FRAME, bevel=0.008)
    k.box((4.9, 0.02, 0.24), (4.5, 0.555, 0.25), FRAME, (0, 0, -0.0075))
    for z in (0.13, 0.37):
        k.box((4.9, 0.1, 0.012), (4.5, 0.6, z), FRAME, (0, 0, -0.0075))
    for i in range(40):
        k.box((0.09, 0.075, 0.19), (2.2 + i * 0.115, 0.612 - i * 0.0009, 0.25), BLACK, bevel=0.012)
    for z in (-0.05, 0.06):
        hose(k, (-0.1, 0.24, z), (0.75, 0.6, z), -0.12, r=0.022)


def boom_inner(k):
    """The part that slides out, its frame at the head's pin (`stacker-spreader.glb` carries on from there)."""
    k.box((4.6, 0.72, 0.66), (-4.7, 0, 0), SLIDER.with_livery(), bevel=0.02, keep=True)
    for s in SIDES:
        for y in (-0.29, 0.29):
            k.box((4.5, 0.06, 0.012), (-4.7, y, s * 0.333), STEEL)
    k.box((4.5, 0.012, 0.1), (-4.7, 0.363, 0.2), STEEL)
    k.box((4.5, 0.012, 0.1), (-4.7, 0.363, -0.2), STEEL)


# ------------------------------------------------------------------------------------------------------------ drawings

HALF = 8.4


def body_side(f):
    """What is painted on and pressed into the sides; `f` 1 seen from the right (+z), -1 from the left."""
    d = Drawing((-HALF, HALF, 0.0, 3.6))
    font = 'Archivo-ExtraBold.ttf'
    small = 'Montserrat-SemiBold.ttf'
    # casting: type and load, joints of its slabs
    d.text('DRG450', f * -6.95, 2.12, 0.25, WHITE, font)
    d.seam([(f * -5.3, 1.86), (f * -5.62, 1.86)], 0.016, 0.012)
    d.seam([(f * -7.42, 1.5), (f * -8.1, 1.5)], 0.016, 0.012)
    d.poly([(f * -7.98, 0.98), (f * -7.62, 0.98), (f * -7.62, 1.16), (f * -7.98, 1.16)], '#d8a21a')
    for i in range(3):
        a = -7.96 + i * 0.12
        d.poly([(f * a, 0.98), (f * (a + 0.055), 0.98), (f * (a + 0.1), 1.16), (f * (a + 0.045), 1.16)], '#17181a')
    # tanks: doors, straps, labels
    if f > 0:
        for x in (-2.2, -3.35, -4.5):
            d.raise_(f * (x - 0.05), 0.66, f * (x + 0.05), 1.56, 0.012)
            d.bolts(f * x, 0.72, f * x, 1.5, 0.39, 0.016)
        d.text('HYDRAULIC OIL', f * -2.78, 1.36, 0.05, WHITE, small)
        d.seam([(f * -1.5, 1.44), (f * -5.15, 1.44)], 0.01, 0.006)
        d.raise_(f * -4.32, 0.82, f * -3.52, 1.3, -0.012, 0.04)
    else:
        for x0, x1 in ((-2.0, -2.86), (-2.94, -3.8)):
            d.door(f * x0, 0.76, f * x1, 1.48, 2)
        d.door(f * -3.9, 0.76, f * -5.05, 1.48, 2)
        for i in range(8):
            y = 0.86 + i * 0.05
            d.fill(f * -2.15, y, f * -2.7, y + 0.022, '#141516')
        d.text('DIESEL', f * -4.45, 1.32, 0.07, WHITE, small)
        d.text('24 V', f * -3.35, 1.32, 0.06, WHITE, small)
        d.poly([(f * -3.47, 0.98), (f * -3.23, 0.98), (f * -3.35, 1.18)], '#e3b51c')
        d.text('!', f * -3.35, 1.055, 0.09, '#17181a', font)
    # hood: panels between the louvres; cab: door with its seam
    d.seam([(f * -4.52, 1.6), (f * -4.52, 2.52)])
    d.seam([(f * -3.7, 2.42), (f * -5.45, 2.42)])
    d.seam([(f * -1.42, 1.64), (f * -2.18, 1.64), (f * -2.18, 2.1)], 0.014, 0.01)
    d.seam([(f * -1.42, 1.64), (f * -1.42, 2.1)], 0.014, 0.01)
    d.bolts(f * -2.35, 1.68, f * -3.05, 1.68, 0.23, 0.012)
    return d.layer()


def body_back():
    d = Drawing((-1.8, 1.8, 0.0, 3.6))
    # warning bars across the tail, both ways from the middle
    y0, y1 = 1.36, 1.56
    for s in SIDES:
        d.fill(s * 0.02, y0, s * 1.22, y1, '#d8d6cf')
        for i in range(6):
            a = 0.02 + i * 0.2
            d.poly([(s * a, y0), (s * (a + 0.1), y0), (s * min(1.22, a + 0.2), y1), (s * min(1.22, a + 0.1), y1)], '#b3201a')
    d.text('KALMAR', -0.72, 1.18, 0.17, WHITE)
    d.text('45 t', 0.72, 1.18, 0.17, WHITE)
    d.seam([(-1.5, 1.66), (1.5, 1.66)], 0.016, 0.012)
    d.bolts(-1.15, 0.86, 1.15, 0.86, 0.46, 0.02)
    return d.layer()


def boom_side(f):
    d = Drawing((-BOOM_M - 0.2, BOOM_M + 0.2, -0.7, 0.8))
    d.text('KALMAR', f * 3.1, 0.05, 0.42, WHITE)
    d.text('45', f * 6.3, 0.04, 0.3, WHITE)
    for x in (1.35, 4.75):
        d.seam([(f * x, -0.5), (f * x, 0.6)], 0.018, -0.006, '#00000030')
    d.poly([(f * 0.62, -0.1), (f * 0.94, -0.1), (f * 0.78, 0.17)], '#e3b51c')
    d.text('!', f * 0.78, 0.0, 0.13, '#17181a')
    return d.layer()


def inner_side(f):
    """Metre marks along the slide, and the bare streaks its pads leave."""
    d = Drawing((-7.2, 7.2, -0.4, 0.4))
    for i in range(1, 4):
        d.text(str(i), f * (-7.0 + i * 1.1), 0.0, 0.16, WHITE)
        d.fill(f * (-7.0 + i * 1.1 + 0.16), -0.14, f * (-7.0 + i * 1.1 + 0.18), 0.14, WHITE)
    return d.layer()


# -------------------------------------------------------------------------------------------------------------- models

def build(k, glass):
    chassis(k)
    for s in SIDES:
        fender(k, s)
    tanks(k)
    hood(k)
    counterweight(k)
    towers(k)
    cab(k, glass)


def stacker_models():
    """The machine's meshes, ready to bake: name -> (kit, map size, livery)."""
    body, glass, one, arm, inner, far, arm_far = Kit(), Kit(), Kit(), Kit(), Kit(), Kit(False, 0.45), Kit(False, 0.45)
    build(body, glass)
    build(far, far)
    wheel(one)
    boom(arm)
    boom(arm_far)
    boom_inner(inner)
    for x, z, s, _ in WHEELS:
        with far.at((x, TYRE_R, z), (0, 0 if s > 0 else math.pi, 0)):
            wheel(far)
    sides = {'+z': body_side(1), '-z': body_side(-1), '-x': body_back()}
    arm_sides = {'+z': boom_side(1), '-z': boom_side(-1)}
    return {
        'body': (body, 2048, sides), 'glass': (glass, 0, None), 'wheel': (one, 1024, None),
        'boom': (arm, 1024, arm_sides), 'inner': (inner, 512, {'+z': inner_side(1), '-z': inner_side(-1)}),
        'far': (far, 512, sides), 'boom-far': (arm_far, 256, arm_sides),
    }


def sidecar(triangles, bounds):
    lo, hi = bounds
    return {
        'asset': 'stacker-body',
        'kind': 'stacker-body',
        'machine': 'Kalmar DRG450-65S5 reach stacker',
        'dimensions': {'boundsMin': lo, 'boundsMax': hi, 'wheelbaseM': -REAR_X, 'tyreM': 2 * TYRE_R},
        'axes': {'up': '+Y', 'forward': '+X', 'origin': 'on the ground below the middle of the front axle'},
        'nodes': [{'name': n, 'role': 'lod' if n.startswith('LOD') else 'mesh'} for n in triangles],
        'travelLimits': {},
        'attachPoints': [{'name': 'boomPivot', 'x': PIVOT[0], 'y': PIVOT[1]}, {'name': 'ramFoot', 'x': RAM['footX'], 'y': RAM['footY'], 'z': RAM['z']}, {'name': 'ramLug', 'alongM': RAM['alongM'], 'belowM': RAM['belowM'], 'z': RAM['lugZ']}],
        'wheels': [{'x': x, 'y': TYRE_R, 'z': z, 'side': s, 'hubInside': twin} for x, z, s, twin in WHEELS],
        'groundContact': {'y': 0, 'points': [], 'note': 'tyres on y 0'},
        'provenance': [
            {'fact': 'wheelbase, colours, lamps, flaps, anti-slip, walkway side', 'tag': 'V', 'source': 'published specification of a DRG450-65S5XE'},
            {'fact': 'other measures, shape and small parts', 'tag': 'A', 'source': 'known shape of the machine; no photograph was read or copied'},
        ],
        'triangles': {k: v for k, v in triangles.items() if v},
    }
