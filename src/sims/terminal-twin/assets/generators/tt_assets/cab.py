"""The tractors of the haulier trucks: three real European 4x2 cab-overs, in truck coordinates (Blender: X forward, Y left, Z up).

  high   Volvo FH 4x2T, Globetrotter XL cab
  mid    Scania R 4x2, Highline cab
  day    DAF XF 4x2, Space Cab

The cab is one skin lofted from its side profile: every level has the front's position, the half width and the corner's
radius, so the screen rakes back, the corners round and the roof falls away as on the real one. What sits on the skin
(glass, grille, lamps, door seams, lettering) is laid on it by the same functions, so nothing floats and nothing sinks in.

[A] All measures are estimated from published overall figures (2.5 m wide, 3.7 m wheelbase, 1.35 m front overhang, cab
2.25 m long, heights as in CABS) and from memory of the makers' fronts; no drawing and no photo was used.
"""
import math

import mathutils

FRONT_AXLE_X, DRIVE_AXLE_X, WHEEL_R = 8.4, 4.7, 0.5
CAB_BACK = 7.5
ARCH_R = 0.6
NOSE_BACK = FRONT_AXLE_X + ARCH_R      # the bumper and the steps stand ahead of the front wheel
LOW = 1.12                             # the cab's floor: above it the cab, below it bumper, wheel arch and side box
CROWN = 0.05                           # how far the middle of the front stands ahead of where its corners start

# Levels of the skin from the bumper's lower edge to the roof: height, front, half width, corner radius.
CABS = {
    'high': {
        'maker': 'Volvo', 'model': 'Volvo FH 4x2T, Globetrotter XL cab', 'height': 3.94, 'screen': (2.0, 3.06),
        'nose': [(0.34, 9.62, 1.2, 0.26), (0.5, 9.72, 1.24, 0.28), (0.86, 9.76, 1.25, 0.3), (LOW, 9.74, 1.25, 0.3)],
        'skin': [(LOW, 9.74, 1.25, 0.3), (1.76, 9.72, 1.25, 0.3), (2.0, 9.68, 1.25, 0.3), (2.5, 9.55, 1.245, 0.28), (3.06, 9.38, 1.235, 0.26), (3.2, 9.33, 1.23, 0.28),
                 (3.5, 9.18, 1.21, 0.34), (3.74, 8.96, 1.165, 0.42), (3.88, 8.66, 1.08, 0.5), (3.94, 8.3, 0.95, 0.5)],
        'window': [(8.12, 2.06), (8.72, 1.96), (9.3, 1.74), (9.1, 2.9), (8.2, 2.9)],
    },
    'mid': {
        'maker': 'Scania', 'model': 'Scania R 4x2, Highline cab', 'height': 3.76, 'screen': (2.02, 3.0),
        'nose': [(0.32, 9.64, 1.22, 0.18), (0.46, 9.73, 1.245, 0.2), (0.86, 9.75, 1.25, 0.2), (LOW, 9.75, 1.25, 0.2)],
        'skin': [(LOW, 9.75, 1.25, 0.2), (1.76, 9.73, 1.25, 0.2), (2.02, 9.7, 1.25, 0.2), (2.5, 9.6, 1.245, 0.19), (3.0, 9.47, 1.235, 0.18), (3.14, 9.43, 1.23, 0.2),
                 (3.38, 9.3, 1.21, 0.24), (3.58, 9.06, 1.17, 0.32), (3.7, 8.76, 1.09, 0.42), (3.76, 8.4, 0.98, 0.44)],
        'window': [(8.12, 1.96), (9.42, 1.96), (9.26, 2.86), (8.18, 2.86)],
    },
    'day': {
        'maker': 'DAF', 'model': 'DAF XF 4x2, Space Cab', 'height': 3.58, 'screen': (1.94, 2.9),
        'nose': [(0.36, 9.58, 1.19, 0.3), (0.52, 9.7, 1.24, 0.34), (0.86, 9.76, 1.25, 0.36), (LOW, 9.75, 1.25, 0.36)],
        'skin': [(LOW, 9.75, 1.25, 0.36), (1.7, 9.74, 1.25, 0.36), (1.94, 9.7, 1.25, 0.36), (2.4, 9.58, 1.245, 0.34), (2.9, 9.41, 1.235, 0.32), (3.04, 9.36, 1.23, 0.33),
                 (3.26, 9.2, 1.205, 0.38), (3.43, 8.96, 1.15, 0.44), (3.53, 8.66, 1.07, 0.5), (3.58, 8.3, 0.94, 0.5)],
        'window': [(8.12, 1.98), (8.8, 1.9), (9.3, 1.72), (9.12, 2.76), (8.2, 2.76)],
    },
}


class Skin:
    """The cab's surface: where the front is at a height and a distance from the middle, and how wide the cab is there."""

    def __init__(self, levels):
        self.levels = levels

    def at(self, z):
        """Front, half width and corner radius at height z."""
        lv = self.levels
        z = min(max(z, lv[0][0]), lv[-1][0])
        for a, b in zip(lv, lv[1:]):
            if z <= b[0]:
                t = (z - a[0]) / (b[0] - a[0])
                return tuple(a[i] + (b[i] - a[i]) * t for i in (1, 2, 3))
        return lv[-1][1:]

    def front(self, y, z):
        """X of the front at y, round the corner up to the full width."""
        xf, hw, r = self.at(z)
        flat = hw - r
        a = abs(y)
        if a <= flat:
            return xf - CROWN * (a / flat) ** 2
        k = min(1.0, (a - flat) / r)
        return xf - CROWN - r * (1 - math.sqrt(max(0.0, 1 - k * k)))

    def ring(self, z, back, corner, face):
        """Half a section, from the back along the side, round the corner to the middle: [(x, y)...]."""
        xf, hw, r = self.at(z)
        flat = hw - r
        pts = [(back, hw), ((back + xf - CROWN - r) / 2, hw)]
        for k in range(corner + 1):
            a = math.pi / 2 * k / corner
            pts.append((xf - CROWN - r + r * math.sin(a), flat + r * math.cos(a)))
        for k in range(1, face + 1):
            y = flat * (1 - k / face)
            pts.append((xf - CROWN * (y / flat) ** 2, y))
        return pts


def loft(p, skin, heights, back, corner, face, colour):
    """The skin between `heights`, both sides, shaded round. `colour(z0, z1, part)`: the swatch of a cell; part 'side',
    ('corner', k of n) or 'front'."""
    rings = [[mathutils.Vector((x, y, z)) for x, y in skin.ring(z, back, corner, face)] for z in heights]
    n = len(rings[0])

    def normal(i, j):
        # along the section and up the side, from the neighbours; the flat back edge keeps the side's own
        a, b = rings[i][max(j - 1, 0)], rings[i][min(j + 1, n - 1)]
        if j == n - 1:
            b = mathutils.Vector((a.x, -a.y, a.z))
        c, d = rings[max(i - 1, 0)][j], rings[min(i + 1, len(rings) - 1)][j]
        v = (d - c).cross(b - a)
        out = mathutils.Vector((1, 0, 0)) if j > 2 + corner else mathutils.Vector((0, 1, 0))
        return (v if v.dot(out) > 0 else -v).normalized()
    normals = [[normal(i, j) for j in range(n)] for i in range(len(rings))]
    for i in range(len(rings) - 1):
        for j in range(n - 1):
            part = 'side' if j < 2 else ('corner', j - 2, corner) if j < 2 + corner else 'front'
            uv = [p.atlas.swatch_uv(colour(heights[i], heights[i + 1], part))] * 4
            quad = [(i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j)]
            for sy in (1, -1):
                pts = [mathutils.Vector((rings[a][b].x, sy * rings[a][b].y, rings[a][b].z)) for a, b in quad]
                nrm = [mathutils.Vector((normals[a][b].x, sy * normals[a][b].y, normals[a][b].z)) for a, b in quad]
                p.m.quad(pts, uv, outward=sum(nrm, mathutils.Vector((0, 0, 0))), normals=nrm)
    return rings


def lid(p, ring, swatch, up=1):
    """Closes a loft at a level."""
    pts = [(v.x, v.y, v.z) for v in ring] + [(v.x, -v.y, v.z) for v in reversed(ring[:-1])]
    p.m.ngon(pts, [p.atlas.swatch_uv(swatch)] * len(pts), outward=(0, 0, up))


def on_front(p, skin, z0, z1, low, high, swatch, lift=0.01, cols=6, rows=1, thick=0.0):
    """A panel laid on the front between two heights, from low[0]..low[1] at its lower edge to high[0]..high[1] at its upper
    one. `thick`: its edges go this deep into the skin."""
    uv = [p.atlas.swatch_uv(swatch)] * 4
    coarse = getattr(p, 'coarse', False)
    if coarse:   # from 60 m on: the large panels only, a little proud of the skin's few facets
        if (z1 - z0) * abs(high[1] - high[0]) < 0.09 and swatch != 'white':
            return
        cols, rows, thick, lift = min(cols, 2), 1, 0.0, lift + 0.02
    elif thick or cols > 2:
        cols = max(cols, math.ceil(max(low[1] - low[0], high[1] - high[0], low[0] - low[1]) / 0.13))
    # a row ends wherever the skin has a level, or its ridge would come through
    ts = sorted({i / rows for i in range(rows + 1)} | {(q[0] - z0) / (z1 - z0) for q in skin.levels if z0 + 0.004 < q[0] < z1 - 0.004 and not coarse})
    rows = len(ts) - 1

    def at(i, j, out):
        t, s = ts[i], j / cols
        y = (low[0] + (low[1] - low[0]) * s) * (1 - t) + (high[0] + (high[1] - high[0]) * s) * t
        z = z0 + (z1 - z0) * t
        return (skin.front(y, z) + out, y, z)
    for i in range(rows):
        for j in range(cols):
            p.m.quad([at(i, j, lift), at(i, j + 1, lift), at(i + 1, j + 1, lift), at(i + 1, j, lift)], uv, outward=(1, 0, 0))
    if thick:
        for i, up in ((0, -1), (rows, 1)):
            for j in range(cols):
                p.m.quad([at(i, j, lift), at(i, j + 1, lift), at(i, j + 1, lift - thick), at(i, j, lift - thick)], uv, outward=(0, 0, up))
        for j, side in ((0, low[0] - low[1]), (cols, low[1] - low[0])):
            for i in range(rows):
                p.m.quad([at(i, j, lift), at(i + 1, j, lift), at(i + 1, j, lift - thick), at(i, j, lift - thick)], uv, outward=(0, side, 0))


def both_front(p, skin, z0, z1, low, high, swatch, **kw):
    for sy in (1, -1):
        on_front(p, skin, z0, z1, (sy * low[0], sy * low[1]), (sy * high[0], sy * high[1]), swatch, **kw)


def on_side(p, skin, outline, swatch, lift=0.004):
    """A convex panel [(x, z)...] laid on both sides."""
    uv = [p.atlas.swatch_uv(swatch)] * len(outline)
    for sy in (1, -1):
        p.m.ngon([(x, sy * (skin.at(z)[1] + lift), z) for x, z in outline], uv, outward=(0, sy, 0))


def seam(p, skin, line, swatch='black', width=0.014, lift=0.003):
    """A thin line along [(x, z)...] on both sides."""
    cut = [line[0]]
    for a, b in zip(line, line[1:]):
        n = max(1, math.ceil(abs(b[1] - a[1]) / 0.22))   # short pieces, so that it follows the side where that leans in
        cut += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(1, n + 1)]
    for (xa, za), (xb, zb) in zip(cut, cut[1:]):
        d = math.hypot(xb - xa, zb - za)
        nx, nz = -(zb - za) / d * width / 2, (xb - xa) / d * width / 2
        on_side(p, skin, [(xa + nx, za + nz), (xb + nx, zb + nz), (xb - nx, zb - nz), (xa - nx, za - nz)], swatch, lift)


def rounded(outline, r, steps):
    """The outline with its corners rounded."""
    if steps == 0:
        return outline
    out = []
    n = len(outline)
    for i, q in enumerate(outline):
        a, b, c = (mathutils.Vector(outline[k % n]) for k in (i - 1, i, i + 1))
        s, e = b + (a - b).normalized() * r, b + (c - b).normalized() * r
        for k in range(steps + 1):
            t = k / steps
            out.append(tuple(s * (1 - t) ** 2 + b * 2 * t * (1 - t) + e * t * t))
    return out


def grown(outline, by):
    cx, cz = sum(q[0] for q in outline) / len(outline), sum(q[1] for q in outline) / len(outline)
    out = []
    for x, z in outline:
        out.append((x + math.copysign(by, x - cx), z + math.copysign(by, z - cz)))
    return out


# ---- the three fronts ---------------------------------------------------------------------------------------------------
def volvo_front(p, nose, skin, detail):
    # the black band under the screen with the name, the tall grille with the ring and its diagonal bar
    on_front(p, skin, 1.78, 2.0, (-1.04, 1.04), (-1.06, 1.06), 'dark', lift=0.006, cols=10)
    on_front(p, skin, LOW, 1.75, (-0.7, 0.7), (-0.82, 0.82), 'dark', lift=0.01, rows=2)
    on_front(p, nose, 0.9, LOW, (-0.64, 0.64), (-0.7, 0.7), 'dark', lift=0.01)
    p.plate((skin.front(0, 1.89) + 0.004, -0.34, 1.81), (0, 1, 0), (0, 0, 1), 0.68, 0.17, 'wordmark', normal=(1, 0, 0))
    if detail < 1:
        for i in range(9):
            z = 1.17 + i * 0.066
            w = 0.7 + 0.12 * (z - LOW) / 0.63 - 0.03
            on_front(p, skin, z, z + 0.026, (-w, w), (-w, w), 'black', lift=0.016, thick=0.012, cols=4)
        # frame of the grille
        both_front(p, skin, LOW, 1.75, (0.69, 0.72), (0.81, 0.84), 'zinc', lift=0.02, thick=0.01, cols=1, rows=3)
        on_front(p, skin, 1.735, 1.76, (-0.83, 0.83), (-0.84, 0.84), 'zinc', lift=0.02, thick=0.01)
    # the diagonal bar in short pieces so that it follows the crown, and the ring at its middle
    steps = 6 if detail < 1 else 2
    for i in range(steps):
        a, b = i / steps, (i + 1) / steps
        ya, yb, za, zb = -0.7 + 1.5 * a, -0.7 + 1.5 * b, 1.16 + 0.56 * a, 1.16 + 0.56 * b
        p.beam((skin.front(ya, za) + 0.02, ya, za), (skin.front(yb, zb) + 0.02, yb, zb), 0.03, 0.045, 'zinc')
    x = skin.front(0, 1.44)
    if detail < 1:
        p.revolve((x, 0.0, 1.44), 'x', [(0.125, 0.0, 'r', 'zinc'), (0.125, 0.04, 'a+', 'zinc'), (0.085, 0.04, 'ri', 'zinc'), (0.085, 0.025, 'a+', 'black'), (0.0, 0.025, 'a+', 'black')], 16, None)
    # lamps: a dark housing round the corner with the V of the running light
    both_front(p, nose, 0.7, 1.06, (0.72, 1.23), (0.8, 1.24), 'black', lift=0.014, cols=8, rows=2)
    both_front(p, nose, 0.735, 0.77, (0.75, 1.2), (0.77, 1.21), 'white', lift=0.024, cols=5)
    for i in range(3 if detail < 1 else 1):
        n = 3 if detail < 1 else 1
        a, b = i / n, (i + 1) / n
        both_front(p, nose, 0.77 + 0.24 * a, 0.77 + 0.24 * b, (0.77 + 0.4 * a, 0.83 + 0.4 * a), (0.77 + 0.4 * b, 0.83 + 0.4 * b), 'white', lift=0.024, cols=2)
    both_front(p, nose, 0.8, 0.88, (0.98, 1.12), (1.02, 1.14), 'zinc', lift=0.02, cols=2)
    # lower intake and fog lamps
    on_front(p, nose, 0.42, 0.6, (-0.78, 0.78), (-0.72, 0.72), 'black')
    both_front(p, nose, 0.45, 0.58, (0.86, 1.05), (0.88, 1.07), 'black', cols=2)
    both_front(p, nose, 0.48, 0.55, (0.91, 1.0), (0.92, 1.01), 'white', lift=0.02, cols=2)


def scania_front(p, nose, skin, detail):
    # the name on its own band, five broad slats that narrow downwards, a slot for the air down each corner
    on_front(p, skin, 1.8, 2.02, (-1.1, 1.1), (-1.12, 1.12), 'dark', lift=0.006, cols=12)
    p.plate((skin.front(0, 1.9) + 0.004, -0.38, 1.8), (0, 1, 0), (0, 0, 1), 0.76, 0.19, 'wordmark', normal=(1, 0, 0))
    on_front(p, skin, LOW, 1.77, (-0.8, 0.8), (-0.92, 0.92), 'black', lift=0.01, rows=2)
    on_front(p, nose, 0.66, LOW, (-0.7, 0.7), (-0.8, 0.8), 'black', lift=0.01)
    for i in range(6):
        z = 0.7 + i * 0.178
        s = skin if z >= LOW else nose
        w = 0.7 + 0.22 * (z - 0.66) / 1.1 - 0.02
        on_front(p, s, z, z + 0.115, (-w, w), (-w - 0.02, w + 0.02), 'cab' if i == 5 else 'dark', lift=0.03, thick=0.03 if detail < 1 else 0, cols=6 if detail < 1 else 2)
        if detail < 1:
            on_front(p, s, z + 0.1, z + 0.115, (-w, w), (-w - 0.02, w + 0.02), 'zinc', lift=0.033)
    both_front(p, skin, 1.16, 1.96, (1.12, 1.17), (1.12, 1.17), 'black', cols=2, rows=2)
    # lamps: narrow, cut off at a slant, a light line along the lower edge and an eyelid
    both_front(p, nose, 0.74, 1.04, (0.8, 1.23), (0.88, 1.235), 'black', lift=0.014, cols=8, rows=2)
    both_front(p, nose, 0.75, 0.78, (0.82, 1.2), (0.83, 1.21), 'white', lift=0.024, cols=4)
    both_front(p, nose, 0.98, 1.01, (0.9, 1.2), (0.91, 1.2), 'white', lift=0.024, cols=4)
    both_front(p, nose, 0.82, 0.94, (0.9, 1.0), (0.92, 1.02), 'zinc', lift=0.02, cols=2)
    both_front(p, nose, 0.82, 0.94, (1.05, 1.13), (1.07, 1.15), 'zinc', lift=0.02, cols=2)
    on_front(p, nose, 0.4, 0.58, (-0.7, 0.7), (-0.74, 0.74), 'black')
    both_front(p, nose, 0.42, 0.56, (0.84, 1.1), (0.84, 1.12), 'black', cols=2)
    both_front(p, nose, 0.46, 0.53, (0.9, 1.02), (0.9, 1.02), 'white', lift=0.02, cols=2)


def daf_front(p, nose, skin, detail):
    # a dark shield that narrows downwards, a bright line under the name, thin bright slats
    on_front(p, skin, LOW, 1.86, (-0.76, 0.76), (-1.02, 1.02), 'black', lift=0.01, rows=2, cols=8)
    on_front(p, nose, 0.8, LOW, (-0.62, 0.62), (-0.76, 0.76), 'black', lift=0.01)
    p.plate((skin.front(0, 1.76) + 0.006, -0.28, 1.69), (0, 1, 0), (0, 0, 1), 0.56, 0.14, 'wordmark', normal=(1, 0, 0))
    on_front(p, skin, 1.63, 1.665, (-0.93, 0.93), (-0.945, 0.945), 'zinc', lift=0.022, thick=0.02, cols=8 if detail < 1 else 4)
    for i in range(6 if detail < 1 else 3):
        z = 0.86 + i * (0.128 if detail < 1 else 0.256)
        s = skin if z >= LOW else nose
        w = 0.62 + 0.3 * (z - 0.8) / 0.95 - 0.02
        on_front(p, s, z, z + 0.06, (-w, w), (-w - 0.015, w + 0.015), 'dark', lift=0.02, thick=0.02 if detail < 1 else 0, cols=6 if detail < 1 else 2)
        if detail < 1:
            on_front(p, s, z + 0.048, z + 0.06, (-w, w), (-w, w), 'zinc', lift=0.023)
    # lamps: an L of light round a deep housing
    both_front(p, nose, 0.72, 1.06, (0.74, 1.22), (0.84, 1.23), 'black', lift=0.014, cols=8, rows=2)
    both_front(p, nose, 0.73, 0.765, (0.77, 1.18), (0.78, 1.19), 'white', lift=0.024, cols=4)
    both_front(p, nose, 0.765, 1.03, (0.78, 0.82), (0.86, 0.9), 'white', lift=0.024, cols=1, rows=2)
    both_front(p, nose, 0.82, 0.96, (0.92, 1.03), (0.95, 1.06), 'zinc', lift=0.02, cols=2)
    both_front(p, nose, 0.82, 0.96, (1.07, 1.15), (1.09, 1.17), 'amber', lift=0.02, cols=2)
    on_front(p, nose, 0.42, 0.62, (-0.66, 0.66), (-0.6, 0.6), 'black')
    both_front(p, nose, 0.45, 0.58, (0.78, 1.0), (0.78, 1.0), 'black', cols=2)
    both_front(p, nose, 0.48, 0.55, (0.84, 0.94), (0.84, 0.94), 'white', lift=0.02, cols=2)


FRONTS = {'high': volvo_front, 'mid': scania_front, 'day': daf_front}


# ---- cab and tractor ----------------------------------------------------------------------------------------------------
def between(levels, detail):
    """Heights the skin is cut at: its own levels, with one more between two where the detail asks for it."""
    zs = [q[0] for q in levels]
    if detail == 1:
        return [z for i, z in enumerate(zs) if i not in (1, 3, 5, 7)] if len(zs) > 4 else [zs[0], zs[-1]]
    if detail >= 0:
        return zs
    return sorted(set(zs + [(a + b) / 2 for a, b in zip(zs, zs[1:]) if b - a > 0.2]))


def far_cab(p, cab):
    """From far off: the outline, the glass and the dark grille."""
    c = CABS[cab]
    skin = Skin(c['skin'])
    s0, s1 = c['screen']
    heights = [LOW, s0, s1, c['skin'][6][0], c['skin'][8][0], c['height']]
    rings = loft(p, skin, heights, CAB_BACK, 1, 1, lambda a, b, part: 'glass' if a == s0 and part == 'front' else 'cab')
    lid(p, rings[-1], 'cab')
    back_wall(p, skin, heights, 'cab_dark')
    p.box((CAB_BACK, -1.24, 0.6), (CAB_BACK + 0.3, 1.24, LOW), 'dark')
    p.box((NOSE_BACK, -1.24, 0.36), (9.7, 1.24, LOW), 'cab', ('+x', '+y', '-y'))
    on_front(p, skin, 1.2, 1.75, (-0.75, 0.75), (-0.85, 0.85), 'black', lift=0.02, cols=2)
    on_side(p, skin, c['window'], 'glass', 0.012)


def back_wall(p, skin, heights, swatch):
    for a, b in zip(heights, heights[1:]):
        ha, hb = skin.at(a)[1], skin.at(b)[1]
        p.m.quad([(CAB_BACK, -ha, a), (CAB_BACK, ha, a), (CAB_BACK, hb, b), (CAB_BACK, -hb, b)], [p.atlas.swatch_uv(swatch)] * 4, outward=(-1, 0, 0))


def cab_mesh(p, cab, detail):
    """The whole cab. `detail`: -1 the close-up model, 0 near, 1 middle distance, 2 far."""
    if detail == 2:
        far_cab(p, cab)
        return
    p.coarse = detail == 1
    c = CABS[cab]
    skin, nose = Skin(c['skin']), Skin(c['nose'])
    s0, s1 = c['screen']
    corner, face = {-1: (8, 5), 0: (5, 3), 1: (2, 1)}[detail]

    def colour(a, b, part):
        if a >= s0 and b <= s1:
            # the glass turns a little way round the corner; a black edge hides where it is glued
            if part == 'front' or (part[0] == 'corner' and part[1] >= part[2] * 0.75):
                return 'glass'
            if part[0] == 'corner' and part[1] >= part[2] * 0.5:
                return 'black'
        return 'cab'
    heights = between(c['skin'], detail)
    rings = loft(p, skin, heights, CAB_BACK, corner, face, colour)
    lid(p, rings[-1], 'cab')
    lid(p, rings[0], 'dark', -1)
    back_wall(p, skin, [q[0] for q in c['skin']], 'cab')
    heights = between(c['nose'], detail)
    rings = loft(p, nose, heights, NOSE_BACK, corner, face, lambda a, b, part: 'dark' if b <= c['nose'][1][0] else 'cab')
    lid(p, rings[0], 'dark', -1)
    p.box((NOSE_BACK - 0.01, -1.23, 0.36), (NOSE_BACK, 1.23, LOW), 'black', ('-x',))
    FRONTS[cab](p, nose, skin, detail)
    # lower edge of the screen: wipers lie on it
    on_front(p, skin, s0 - 0.01, s0 + 0.05, (-1.0, 1.0), (-1.0, 1.0), 'black', lift=0.005, cols=8 if detail < 1 else 2)
    p.plate((nose.front(0.26, 0.68) + 0.035, -0.26, 0.63), (0, 1, 0), (0, 0, 1), 0.52, 0.11, 'plate', normal=(1, 0, 0))
    # wheel arch: the panel over the wheel, its lip and the inside
    segs = {-1: 18, 0: 12, 1: 5}[detail]
    arc = [(FRONT_AXLE_X + ARCH_R * math.cos(math.pi * k / segs), WHEEL_R + ARCH_R * math.sin(math.pi * k / segs)) for k in range(segs + 1)]
    cabuv, black = [p.atlas.swatch_uv('cab')] * 4, [p.atlas.swatch_uv('black')] * 4
    for sy in (1, -1):
        for (xa, za), (xb, zb) in zip(arc, arc[1:]):
            p.m.quad([(xa, sy * 1.25, za), (xb, sy * 1.25, zb), (xb, sy * 1.25, LOW), (xa, sy * 1.25, LOW)], cabuv, outward=(0, sy, 0))
            p.m.quad([(xa, sy * 1.265, za), (xb, sy * 1.265, zb), (xb, sy * 0.72, zb), (xa, sy * 0.72, za)], black, outward=(FRONT_AXLE_X - xa, 0, WHEEL_R - za - 0.01))
            if detail < 1:
                k = 1.09
                o = [(FRONT_AXLE_X + (x - FRONT_AXLE_X) * k, WHEEL_R + (z - WHEEL_R) * k) for x, z in ((xa, za), (xb, zb))]
                p.m.quad([(xa, sy * 1.265, za), (xb, sy * 1.265, zb), (o[1][0], sy * 1.265, o[1][1]), (o[0][0], sy * 1.265, o[0][1])], black, outward=(0, sy, 0))
        p.box((CAB_BACK, sy * 0.74, 0.5), (FRONT_AXLE_X - ARCH_R, sy * 1.25, LOW), 'cab')
    # side: windows with their black edge, door seams, handle, steps
    window = c['window']
    steps = {-1: 4, 0: 3, 1: 0}[detail]
    on_side(p, skin, rounded(grown(window, 0.035), 0.09, steps), 'black', 0.005)
    on_side(p, skin, rounded(window, 0.07, steps), 'glass', 0.009)
    rear, fore, top = 8.0, window[-3][0] + 0.12, window[-1][1] + 0.08
    foot = c['skin'][0][1] - 0.38
    if detail < 1:
        seam(p, skin, [(foot, LOW + 0.02), (foot, 1.6), (fore, top), (rear, top), (rear, LOW + 0.02)], width=0.016)
    on_side(p, skin, [(8.07, 1.56), (8.32, 1.56), (8.32, 1.66), (8.07, 1.66)], 'black', 0.005)
    for sy in (1, -1):
        y = sy * (1.25 + 0.03)
        p.cbox((8.2, y, 1.63), (0.2, 0.02, 0.03), 'zinc', ('+y', '-y', '+z', '-z', '+x', '-x'))
    for z in (0.42, 0.76) if detail < 1 else ():
        on_side(p, nose, rounded([(NOSE_BACK + 0.04, z), (9.42, z), (9.4, z + 0.2), (NOSE_BACK + 0.04, z + 0.2)], 0.03, min(steps, 2)), 'black', 0.004)
        for sy in (1, -1):
            p.box((NOSE_BACK + 0.06, sy * 1.18, z + 0.01), (9.38, sy * 1.262, z + 0.035), 'zinc')
    if detail < 1:
        # a locker behind the door, the maker's name low on the door, a rubbing strip
        seam(p, skin, [(7.58, 1.2), (7.94, 1.2), (7.94, 1.72), (7.58, 1.72), (7.58, 1.2)], width=0.01)
        for sy in (1, -1):
            p.plate((8.86 if sy > 0 else 8.34, sy * 1.25, 1.24), (-sy, 0, 0), (0, 0, 1), 0.52, 0.13, 'wordmark', lift=0.006, normal=(0, sy, 0))
        # grab rails up both sides of the door
        for sy in (1, -1):
            for x in (7.95,):
                p.beam((x, sy * 1.3, 1.3), (x, sy * 1.3, 2.2), 0.025, 0.025, 'black')
                for z in (1.32, 2.18):
                    p.beam((x, sy * 1.24, z), (x, sy * 1.3, z), 0.025, 0.025, 'black')
        # wipers
        for y in (-0.85, -0.05):
            a = (skin.front(y, s0 + 0.04) + 0.03, y, s0 + 0.03)
            b = (skin.front(y + 0.62, s0 + 0.24) + 0.02, y + 0.62, s0 + 0.24)
            p.beam(a, b, 0.018, 0.02, 'black')
            p.beam((b[0], y + 0.2, s0 + 0.2), (b[0], y + 0.86, s0 + 0.27), 0.014, 0.022, 'black')
    # sun visor over the top of the screen, lamps in the header, horns
    vz = s1 - 0.03
    on_front(p, skin, vz, vz + 0.16, (-1.04, 1.04), (-1.0, 1.0), 'black', lift=0.1, thick=0.03 if detail < 1 else 0, cols=8 if detail < 1 else 3)
    if detail < 1:
        for y in (-0.8, 0.8):
            p.beam((skin.front(y, vz + 0.15), y, vz + 0.15), (skin.front(y, vz + 0.15) + 0.09, y, vz + 0.14), 0.03, 0.02, 'black')
        z = c['skin'][5][0] + 0.12
        for y in (-0.78, -0.62, 0.62, 0.78):
            on_front(p, skin, z, z + 0.06, (y - 0.06, y + 0.06), (y - 0.06, y + 0.06), 'white' if abs(y) < 0.7 else 'amber', lift=0.02, thick=0.012, cols=1)
        zr = c['height'] - 0.06
        for y in (0.35, 0.55):
            p.revolve((8.35, y, zr + 0.1), 'x', [(0.02, -0.3, 'r', 'zinc'), (0.03, 0.05, 'r', 'zinc'), (0.07, 0.22, 'a+', 'black'), (0.0, 0.2, 'a+', 'black')], 8, None)
    # mirrors: two arms from the door's front edge, a tall housing with the kerb glass under it
    for sy in (1, -1):
        top, foot = s0 + 0.78, s0 + 0.02
        x = skin.at(s0 + 0.4)[0] - 0.3
        for z in (top - 0.04, foot + 0.06):
            p.beam((x - 0.04, sy * 1.22, z), (x + 0.02, sy * 1.42, z), 0.05, 0.04, 'black')
        if detail < 1:
            p.soft_box((x - 0.06, sy * 1.36, foot + 0.24), (x + 0.12, sy * 1.55, top), 'black', r=0.035)
            p.soft_box((x - 0.05, sy * 1.36, foot - 0.06), (x + 0.11, sy * 1.55, foot + 0.21), 'black', r=0.03)
            for z0, z1 in ((foot + 0.28, top - 0.04), (foot - 0.02, foot + 0.17)):
                p.box((x - 0.064, sy * 1.39, z0), (x - 0.062, sy * 1.52, z1), 'glass', ('-x',))
        else:
            p.box((x - 0.05, sy * 1.36, foot), (x + 0.1, sy * 1.55, top), 'black')
    p.beam((skin.front(-1.0, s1) - 0.02, -1.0, s1 + 0.05), (skin.front(-1.0, s1) + 0.3, -1.12, s1 - 0.08), 0.03, 0.03, 'black') if detail < 1 else None
    if detail < 1:
        x = skin.front(-1.0, s1) + 0.3
        p.soft_box((x - 0.06, -1.24, s1 - 0.3), (x + 0.06, -1.0, s1 - 0.08), 'black', r=0.03)
    # fins that carry the air on to the load
    top = c['skin'][6][0]
    for sy in (1, -1):
        hw = 1.235
        p.box((CAB_BACK - 0.36, sy * (hw - 0.035), 1.2), (CAB_BACK + 0.01, sy * hw, top), 'cab', ('+y', '-y', '-x', '+z', '-z'))


def tractor_mesh(p, cab, detail):
    """Cab, frame, tanks, fifth wheel and mudguards. `detail` as in `cab_mesh`."""
    cab_mesh(p, cab, detail)
    close = detail < 1
    if detail == 2:
        p.box((3.85, -0.5, 0.7), (8.9, 0.5, 1.0), 'dark')
        p.box((5.6, -1.2, 0.42), (7.1, 1.2, 1.0), 'steel', ('+x', '-x', '+y', '-y', '+z'))
        p.box((DRIVE_AXLE_X - 0.55, -1.24, 1.03), (DRIVE_AXLE_X + 0.55, 1.24, 1.08), 'black')
        return
    # rails with their flanges, cross members, engine and gearbox under the cab
    for sy in (1, -1):
        y = sy * 0.4
        if close:
            p.box((3.85, y - 0.008, 0.74), (8.95, y + 0.008, 0.99), 'dark', ('+y', '-y', '-x'))
            for z in (0.73, 0.98):
                p.box((3.85, y - sy * 0.07, z), (8.95, y + sy * 0.01, z + 0.02), 'dark')
        else:
            p.box((3.85, y - 0.05, 0.73), (8.95, y + 0.05, 1.0), 'dark')
    for x in ((3.9, 5.5, 6.6) if close else (3.9,)):
        p.box((x, -0.4, 0.78), (x + 0.08, 0.4, 0.94), 'dark')
    p.box((7.4, -0.38, 0.5), (8.8, 0.38, LOW), 'black', ('-x', '+y', '-y', '-z'))
    p.box((FRONT_AXLE_X - 0.07, -0.9, 0.4), (FRONT_AXLE_X + 0.07, 0.9, 0.54), 'dark')
    # drive axle: the casing swells at the differential; shaft, air springs
    p.revolve((DRIVE_AXLE_X, 0, WHEEL_R), 'y', [(0.1, -0.7, 'r', 'dark'), (0.12, -0.32, 'r', 'dark'), (0.24, -0.12, 'r', 'dark'), (0.24, 0.12, 'r', 'dark'), (0.12, 0.32, 'r', 'dark'), (0.1, 0.7, 'r', 'dark')], 10 if close else 6, None)
    p.beam((DRIVE_AXLE_X + 0.2, 0, 0.55), (7.45, 0, 0.72), 0.12, 0.12, 'steel')
    if close:
        for sy in (1, -1):
            for x in (DRIVE_AXLE_X - 0.42, DRIVE_AXLE_X + 0.42):
                p.revolve((x, sy * 0.4, 0.5), 'z', [(0.1, 0.0, 'r', 'rubber'), (0.13, 0.06, 'r', 'rubber'), (0.13, 0.17, 'r', 'rubber'), (0.1, 0.23, 'a+', 'rubber')], 10, None)
    # fifth wheel: plate with its slot and ramps on two brackets; the slide rails under it
    king = 4.9
    for sy in (1, -1):
        p.box((king - 0.6, sy * 0.36, 1.0), (king + 0.62, sy * 0.44, 1.05), 'steel')
        p.box((king - 0.12, sy * 0.34, 1.05), (king + 0.12, sy * 0.5, 1.17), 'dark')
    n = 20 if close else 8
    ring = [(king + 0.46 * math.cos(2 * math.pi * k / n), 0.46 * math.sin(2 * math.pi * k / n)) for k in range(n)]
    grease = p.atlas.swatch_uv('black')
    p.m.ngon([(x, y, 1.225) for x, y in ring], [grease] * n, outward=(0, 0, 1))
    for (xa, ya), (xb, yb) in zip(ring, ring[1:] + ring[:1]):
        p.m.quad([(xa, ya, 1.15), (xb, yb, 1.15), (xb, yb, 1.225), (xa, ya, 1.225)], [p.atlas.swatch_uv('steel')] * 4, outward=(xa + xb - 2 * king, ya + yb, 0))
    for sy in (1, -1):
        p.slant([(king - 0.3, sy * 0.12, 1.224), (king - 0.3, sy * 0.4, 1.224), (king - 0.72, sy * 0.36, 1.08), (king - 0.72, sy * 0.16, 1.08)], 'steel', (-0.3, 0, 1))
    if close:
        p.box((king - 0.46, -0.05, 1.226), (king, 0.05, 1.23), 'dark', ('+z',))
    # mudguards: three-quarter hoops over the drive wheels, with flaps
    segs = {-1: 14, 0: 9, 1: 4}[detail]
    uv = [p.atlas.swatch_uv('black')] * 4
    hoop = [(math.radians(8 + 164 * k / segs)) for k in range(segs + 1)]
    for sy in (1, -1):
        for a, b in zip(hoop, hoop[1:]):
            pts = [(DRIVE_AXLE_X + 0.575 * math.cos(t), 0.52 + 0.575 * math.sin(t)) for t in (a, b)]
            (xa, za), (xb, zb) = pts
            out = (math.cos((a + b) / 2), 0, math.sin((a + b) / 2))
            for s in (1, -1):
                p.m.quad([(xa, sy * 0.62, za), (xb, sy * 0.62, zb), (xb, sy * 1.26, zb), (xa, sy * 1.26, za)], uv, outward=tuple(s * v for v in out))
            k = 0.94
            p.m.quad([(xa, sy * 1.26, za), (xb, sy * 1.26, zb), (DRIVE_AXLE_X + (xb - DRIVE_AXLE_X) * k, sy * 1.26, 0.52 + (zb - 0.52) * k), (DRIVE_AXLE_X + (xa - DRIVE_AXLE_X) * k, sy * 1.26, 0.52 + (za - 0.52) * k)], uv, outward=(0, sy, 0))
        p.box((DRIVE_AXLE_X - 0.6, sy * 0.66, 0.2), (DRIVE_AXLE_X - 0.575, sy * 1.24, 0.62), 'black')
        if close:
            p.beam((DRIVE_AXLE_X, sy * 0.4, 0.95), (DRIVE_AXLE_X, sy * 1.2, 1.07), 0.04, 0.04, 'dark')
    # rear lamps on the frame's end
    p.box((3.8, -0.95, 0.7), (3.86, 0.95, 0.88), 'dark')
    for sy in (1, -1):
        p.lens((3.795, sy * 0.72, 0.79), (0.01, 0.3, 0.13), 'lens_red', 'x', -1)
        p.lens((3.79, sy * 0.86, 0.79), (0.01, 0.09, 0.1), 'amber', 'x', -1)
    # left: the long fuel tank; right: a shorter one, the silencer box and the batteries. Bright metal, held by straps
    if close:
        p.soft_box((5.62, 0.6, 0.4), (7.3, 1.22, 0.98), 'zinc', r=0.09)
        p.soft_box((5.62, -1.22, 0.4), (6.35, -0.6, 0.98), 'zinc', r=0.09)
        p.soft_box((6.45, -1.22, 0.42), (7.32, -0.6, 1.0), 'dark', r=0.04)
        for x in (5.86, 6.46, 7.06):
            p.box((x, 0.98, 0.385), (x + 0.05, 1.235, 0.995), 'black')
        for x in (5.78, 6.14):
            p.box((x, -1.235, 0.385), (x + 0.05, -0.98, 0.995), 'black')
        p.revolve((6.76, 0.98, 0.97), 'z', [(0.06, 0.0, 'r', 'black'), (0.06, 0.05, 'a+', 'black'), (0.0, 0.05, 'a+', 'black')], 10, None)
        p.revolve((5.72, -0.98, 0.97), 'z', [(0.05, 0.0, 'r', 'cab'), (0.05, 0.05, 'a+', 'yellow'), (0.0, 0.05, 'a+', 'yellow')], 10, None)
        for i in range(6):   # louvres of the silencer box
            p.box((6.52, -1.228, 0.5 + i * 0.07), (7.25, -1.22, 0.53 + i * 0.07), 'steel', ('-y', '+z', '-z'))
        # catwalk between the tanks, its tread bars, two air tanks across the frame
        p.box((5.7, -0.55, 1.0), (7.35, 0.55, 1.02), 'steel')
        for i in range(10 if detail < 0 else 5):
            step = 1.6 / (10 if detail < 0 else 5)
            p.box((5.75 + i * step, -0.53, 1.02), (5.79 + i * step, 0.53, 1.03), 'zinc', ('+z', '+x', '-x'))
        for sy in (1, -1):
            p.revolve((5.42, sy * 0.68, 0.72), 'x', [(0.0, -0.16, 'a-', 'black'), (0.13, -0.14, 'r', 'black'), (0.13, 0.14, 'a+', 'black'), (0.0, 0.16, 'a+', 'black')], 10, None)
        # hoses from the cab's back to the trailer, hanging in a bow from their bracket
        p.box((CAB_BACK - 0.05, -0.32, 1.5), (CAB_BACK, 0.32, 1.72), 'black')
        for y, swatch in ((-0.24, 'lens_red'), (-0.08, 'black'), (0.08, 'black'), (0.24, 'yellow')):
            m = 9 if detail < 0 else 5
            pts = []
            for k in range(m + 1):
                t = k / m
                pts.append((CAB_BACK - 0.05 - 1.25 * t, y * (1 - 0.4 * t), 1.6 - 0.3 * t - 0.75 * t * (1 - t)))
            for a, b in zip(pts, pts[1:]):
                p.beam(a, b, 0.035, 0.035, swatch)
        # hinges and vent in the back wall
        for y in (-0.7, 0.7):
            p.box((CAB_BACK - 0.03, y - 0.2, 2.1), (CAB_BACK, y + 0.2, 2.45), 'black', ('-x', '+z', '-z', '+y', '-y'))
    else:
        p.box((5.62, 0.6, 0.4), (7.3, 1.22, 0.98), 'zinc')
        p.box((5.62, -1.22, 0.4), (7.3, -0.6, 0.98), 'steel')
