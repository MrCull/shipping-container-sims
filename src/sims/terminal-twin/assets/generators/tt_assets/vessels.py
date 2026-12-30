"""Container-ship hulls for the five vessel size classes (Feeder -> ULCV), each
with three LODs, built on the engine's bay grid.

The class table (LOA, beam, bays, rows, tiers, deck height) and the bay-plan
pitches come from `scenario/vesselClasses.ts`: `pnpm run tt:assets` writes them
to a JSON file and passes `--vessel-classes`. So the hatch covers, lashing
bridges and the `bay_grid` marker sit exactly where the engine puts the slots.

Hierarchy (glTF names):
  vessel-<class>          root; origin = stern (aft end of LOA), centreline, waterline
    LOD0                  ~8-20k triangles
      hull                hull (lofted, bulbous bow, transom), deck, topside band,
                          wordmark decals, breakwater, accommodation, bridge and
                          wings, funnel, lifeboats, mooring gear, anchors
      hatch_covers        coamings + hatch-cover pontoons, one hatch per 40 ft bay
      lashing_bridges     between bays, 1-3 levels by deck tiers
    LOD1                  ~2-5k
      hull_lod1
    LOD2                  <800
      hull_lod2
    bay_grid              empty at the bay-grid origin (aft edge of bay 0,
                          quay-side edge of row 0, deck-stack base)

Blender axes: X = length (stern 0 -> bow +X), Y = beam (row 0 at -Y), Z = up (0 = waterline).
glTF axes:    X = length, Y = up, Z = beam (row 0 at +Z = the quay side).
The hull is wall sided amidships and faired over the last fifth of the length into the hold profile
(`holdRows`), which gives the flared bow. Occlusion is baked per vertex (`bake_occlusion`, glTF COLOR_0).
One material (`vessel_livery`, the vessel livery atlas); every UV is authored
for atlas tile 0 and the renderer shifts it to the vessel's line.
"""
import math

import mathutils
from mathutils.bvhtree import BVHTree

from .blender import MeshBuilder, bake_occlusion, empty, textured_material
from . import vessel_liveries as VL

# [A] Design draft per class (m): keel below the waterline.
DRAFT_M = {'feeder': 8.0, 'feedermax': 9.5, 'panamax': 12.0, 'neo-panamax': 15.2, 'ulcv': 16.0}
COVER_T = 0.5            # hatch-cover thickness = engine's hold offset under the deck stack
COAMING_M = 1.7          # main deck below the coaming top
FORECASTLE_RISE = 2.6
HATCH_GAP = 1.4          # between hatch covers of adjacent bays (lashing bridge)
LASHING_W = 1.0
BULWARK_M = 1.3          # solid bulwark above the forecastle deck
COUNTER_Z = 1.8          # the transom ends here (m above the waterline); the counter runs forward below
DECAL_OFFSET = 0.03      # hull plating sits this far inside the beam; decals sit on the beam line


def smoothstep(a, b, x):
    if b <= a:
        return 1.0 if x >= b else 0.0
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


class Hull:
    """Derived dimensions and the hull's shape functions for one class."""

    def __init__(self, key, cls, grid):
        self.key = key
        self.L = cls['loaM']
        self.B = cls['beamM']
        self.HB = self.B / 2
        self.bays, self.rows = cls['bays'], cls['rows']
        self.hold_tiers, self.deck_tiers = cls['holdTiers'], cls['deckTiers']
        self.BP, self.RP, self.TP = grid['bayPitchM'], grid['rowPitchM'], grid['tierPitchM']
        self.half_offset = grid['halfOffsetM']
        self.q = grid['quayAboveWaterM']
        self.T = DRAFT_M[key]
        self.gx0 = self.L - self.bays * self.BP - grid['bowM']       # aft edge of bay 0
        self.gaps = {g['kind']: g for g in cls.get('bayGaps') or []}  # bridge and funnel between the bays (two largest classes)
        self.gx0 -= sum(g['lengthM'] for g in self.gaps.values())
        self.gx1 = self.L - grid['bowM']                             # fore edge of the last bay
        self.run_x = max(self.gx0, 0.11 * self.L)                    # the stern's fairing keeps its length whatever the bays do
        self.rows_half = self.rows * self.RP / 2
        self.zH = cls['deckHeightM'] + self.q                        # deck-stack base (hatch top)
        self.hold_top = self.zH - COVER_T
        self.zD = self.hold_top - COAMING_M                          # main deck
        self.zF = self.zD + FORECASTLE_RISE                          # forecastle deck
        self.hold_bottom = self.hold_top - self.hold_tiers * self.TP
        self.band = min(3.5, max(1.5, 0.16 * self.zD))               # topside band under the deck edge
        self.lash_levels = 1 if self.deck_tiers <= 4 else 2 if self.deck_tiers <= 7 else 3
        self.z_bridge = self.zH + self.deck_tiers * self.TP + 2.0    # wheelhouse floor: sees over the stack
        self.bilge_r = min(2.5, 0.08 * self.B)
        self.skin_tree = None                                        # set once LOD0's plating is built
        self.x_fore = self.gx1 + 1.6                                 # forecastle bulkhead
        self.x_entrance = self.gx1 - 0.2 * self.L                    # end of the parallel mid-body
        # Fore section through the outer lower corner of every hold tier (rows per tier from the engine's hull profile).
        side = self.HB - DECAL_OFFSET
        tiers = [(self.hold_bottom + t * self.TP - 0.2, min(side, n * self.RP / 2 + 0.4)) for t, n in enumerate(cls['holdRows'])]
        self.fore_points = [(-self.T, 0.7 * tiers[0][1])] + tiers + [(self.zD, side)]

    def bay_x(self, bay):
        """Aft edge of a bay, past the gaps aft of it (`bayAftM` in scenario/vesselClasses.ts)."""
        return self.gx0 + bay * self.BP + sum(g['lengthM'] for g in self.gaps.values() if bay >= g['beforeBay'])

    def gap(self, kind):
        """Aft and fore end of the gap that holds the bridge or the funnel."""
        x1 = self.bay_x(self.gaps[kind]['beforeBay'])
        return x1 - self.gaps[kind]['lengthM'], x1

    def bay_groups(self):
        """The runs of neighbouring bays, as (first, end) indices."""
        cuts = sorted(g['beforeBay'] for g in self.gaps.values())
        return list(zip([0] + cuts, cuts + [self.bays]))

    # --- shape ---------------------------------------------------------
    def z_top(self, x):
        """Top edge of the shell plating: the deck edge, then the forecastle bulwark sweeping up to the stem."""
        return self.zD + (self.zF + BULWARK_M - self.zD) * smoothstep(self.gx1 - 5.0, self.gx1 + 4.0, x)

    def z_deck(self, x):
        return self.zF if x > self.x_fore else self.zD

    def stem_x(self, z):
        """Forward end of the hull at height z (raked, slightly hollow stem over a bulbous bow)."""
        L, T = self.L, self.T
        top = self.zF + BULWARK_M
        rake = 6.0
        base = L - rake * (1 - min(1.0, max(0.0, z) / top)) ** 1.35
        zb, rb = -0.55 * T, 0.3 * T
        d = (z - zb) / rb
        if abs(d) < 1:
            base = max(base, L - 3.0 - 7.0 * (1 - math.sqrt(1 - d * d)))
        return base

    def stern_start(self, z):
        """Aft end of the hull at height z: a flat transom above `COUNTER_Z`, the counter running forward below it."""
        return min(max(0.0, COUNTER_Z - z) * 1.8, 0.085 * self.L)

    def section_mid(self, z):
        """Half-breadth of the parallel mid-body: wall sided over a rounded bilge."""
        r, h = self.bilge_r, z + self.T
        return self.HB - DECAL_OFFSET - (0 if h >= r else r - math.sqrt(max(0.0, r * r - (r - h) ** 2)))

    def section_fore(self, z):
        """Half-breadth at the fore end of the bay grid: the hold stacks' own stepped V (`holdRows`) faired into a
        flared section, so the entrance is fine at the waterline and full at the deck, outside every hold cell."""
        pts = self.fore_points
        if z <= pts[0][0]:
            return pts[0][1]
        for (z0, w0), (z1, w1) in zip(pts, pts[1:]):
            if z <= z1:
                return w0 + (w1 - w0) * (z - z0) / (z1 - z0)
        return pts[-1][1]

    def half_breadth(self, x, z):
        w = self.section_mid(z)
        k = min(1.0, max(0.0, (x - self.x_entrance) / (self.gx1 - self.x_entrance))) ** 1.7
        if k > 0:
            w += (min(w, self.section_fore(z)) - w) * k
        if x > self.gx1:
            lead = self.stem_x(z)
            u = min(1.0, (x - self.gx1) / max(1e-6, lead - self.gx1))
            up = min(1.0, max(0.0, z / self.zF))
            up = up ** 0.8
            w *= max(0.0, 1 - u ** (1.2 + 0.9 * up)) ** (1.1 - 0.55 * up)
        if x < self.run_x - 1:
            up = min(1.0, max(0.0, (z - COUNTER_Z) / (self.zD - COUNTER_Z)))
            below = min(1.0, max(0.0, (COUNTER_Z - z) / (self.T + COUNTER_Z)))
            deck = 0.05 if self.gaps else 0.09        # with bays right up to the stern the deck stays wider than their outer rows
            narrow = 0.32 + (deck - 0.32) * up ** 0.7 + 0.6 * below
            w *= 1 - narrow * (1 - smoothstep(-0.25, 1.0, x / (self.run_x - 1)))
        return w

    def skin(self, x, z):
        """Half-breadth of the plating as modelled at LOD0 (flat facets), so marks lie on it and never sink in."""
        if self.skin_tree is not None:
            hit = self.skin_tree.ray_cast(mathutils.Vector((x, -self.B, z)), mathutils.Vector((0, 1, 0)))[0]
            if hit is not None:
                return -hit.y
        return self.half_breadth(x, z)

    def bulge(self, xs, z0, z1):
        """How far the plating stands out of the straight line from z0 to z1 (m), at most over `xs`: what a flat mark must clear."""
        most = 0.0
        for x in xs:
            a, b = self.skin(x, z0), self.skin(x, z1)
            for i in range(1, 8):
                most = max(most, self.skin(x, z0 + (z1 - z0) * i / 8) - (a + (b - a) * i / 8))
        return most

    def stations(self, lod):
        """Hull sections, aft to fore, as ('stern', q) | ('x', x) | ('bow', q). Stern and bow
        sections follow each height's own stern / stem line (`section_x`), so the run and the
        stem close cleanly; parallel mid-body sections are plain x positions."""
        step_stern, step_ent, n_bow, mid = {0: (3.0, 4.5, 14, 3), 1: (7.0, 10.0, 7, 1), 2: (16.0, 30.0, 4, 0)}[lod]
        a, b = self.stern_end, self.x_entrance
        n = max(2, math.ceil(a / step_stern))
        out = [('stern', i / n) for i in range(n)]
        xs = [a + (b - a) * i / (mid + 1) for i in range(mid + 2)]
        n = max(2, math.ceil((self.gx1 - b) / step_ent))
        xs += [b + (self.gx1 - b) * i / n for i in range(1, n)]
        out += [('x', round(x, 5)) for x in xs]
        # Sections crowd towards the stem, where the waterlines turn fastest.
        out += [('bow', 1 - (1 - i / n_bow) ** 1.7) for i in range(n_bow + 1)]
        return out

    @property
    def stern_end(self):
        return self.run_x + 0.5 * self.BP

    def section_x(self, station, z):
        kind, v = station
        if kind == 'x':
            return v
        if kind == 'bow':
            return self.gx1 + v * (self.stem_x(z) - self.gx1)
        start = self.stern_start(z)
        return start + v * (self.stern_end - start)

    def deck_x(self, station):
        kind, v = station
        if kind == 'x':
            return v
        if kind == 'bow':
            return self.gx1 + v * (self.L - self.gx1)
        return v * self.stern_end


# --- helpers ---------------------------------------------------------------

def sw(name):
    return VL.swatch_uv(name)


ALL = ('+x', '-x', '+y', '-y', '+z', '-z')


def box(m, lo, hi, swatch, faces=('+x', '-x', '+y', '-y', '+z')):
    uv = sw(swatch)
    lo, hi = tuple(min(a, b) for a, b in zip(lo, hi)), tuple(max(a, b) for a, b in zip(lo, hi))
    m.box_faces(lo, hi, list(faces), lambda f, pts: [uv] * 4)


def plate(m, pts, swatch, outward):
    """A one-sided polygon in a flat colour."""
    m.quad(pts, [sw(swatch)] * len(pts), outward=outward)


def beam(m, a, b, w, swatch, sides=4):
    """A thin prism between two points (rails, braces, masts, pipes)."""
    a, b = mathutils.Vector(a), mathutils.Vector(b)
    d = (b - a).normalized()
    up = mathutils.Vector((0, 0, 1)) if abs(d.z) < 0.95 else mathutils.Vector((1, 0, 0))
    s = d.cross(up).normalized()
    t = s.cross(d).normalized()
    ring = [(s * math.cos(q) + t * math.sin(q)) * (w * 0.7071) for q in (2 * math.pi * (k + 0.5) / sides for k in range(sides))]
    uv = sw(swatch)
    for k in range(sides):
        p, q = ring[k], ring[(k + 1) % sides]
        m.quad([a + p, a + q, b + q, b + p], [uv] * 4, outward=p + q)


def railing(m, pts, swatch='white', height=1.1, post_every=2.4, rails=(0.55, 1.1)):
    """Guard rail along a polyline of deck points: flat posts and bars, each drawn from both sides."""
    uv = sw(swatch)
    for a, b in zip(pts, pts[1:]):
        dx, dy = b[0] - a[0], b[1] - a[1]
        length = math.hypot(dx, dy)
        if length < 0.05:
            continue
        nrm = (-dy / length, dx / length, 0)
        quads = []
        for r in rails:
            z = height * r / rails[-1]
            quads.append([(a[0], a[1], a[2] + z - 0.06), (b[0], b[1], b[2] + z - 0.06), (b[0], b[1], b[2] + z), (a[0], a[1], a[2] + z)])
        n = max(1, round(length / post_every))
        ex, ey = 0.035 * dx / length, 0.035 * dy / length
        for i in range(n):
            x, y, z = (a[c] + (b[c] - a[c]) * i / n for c in range(3))
            quads.append([(x - ex, y - ey, z), (x + ex, y + ey, z), (x + ex, y + ey, z + height), (x - ex, y - ey, z + height)])
        for q in quads:
            for s in (1, -1):
                m.quad(q, [uv] * 4, outward=tuple(s * c for c in nrm))


def strip(m, region, face, fixed, a0, a1, z0, z1, side, span, whole=True, off=0.0):
    """A repeating atlas strip (`windows`, `bridge`) along a wall: `face` 'x' (wall normal ±X, runs along y) or 'y'.
    The wall is cut into runs of at most `span` metres so the texture keeps its scale."""
    u0, v0, u1, v1 = VL.region_uv_rect(region)
    length = a1 - a0
    n = max(1, math.ceil(length / span - 1e-6))
    fixed += side * off
    for i in range(n):
        p, q = a0 + length * i / n, a0 + length * (i + 1) / n
        frac = min(1.0, (q - p) / span)
        if whole:                                       # keep whole windows: 12 (cabins) or 16 (bridge panes) per span
            cells = 12 if region == 'windows' else 16
            frac = max(1, round(frac * cells)) / cells
        ue = u0 + (u1 - u0) * frac
        if face == 'x':
            pts = [(fixed, p, z0), (fixed, q, z0), (fixed, q, z1), (fixed, p, z1)]
            out = (side, 0, 0)
        else:
            pts = [(p, fixed, z0), (q, fixed, z0), (q, fixed, z1), (p, fixed, z1)]
            out = (0, side, 0)
        m.quad(pts, [(u0, v0), (ue, v0), (ue, v1), (u0, v1)], outward=out)


def decal(m, region, pts, outward):
    """An atlas region on a quad given as bottom-left, bottom-right, top-right, top-left."""
    u0, v0, u1, v1 = VL.region_uv_rect(region)
    m.quad(pts, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)], outward=outward)


def dome(m, c, r, swatch, sides=8):
    """Low-poly radome: a cylinder skirt and a two-ring cap."""
    prof = [(r * 0.8, -0.5 * r), (r, 0.0), (r * 0.8, 0.6 * r), (0.0, r)]
    uv = sw(swatch)
    for k in range(sides):
        a0, a1 = 2 * math.pi * k / sides, 2 * math.pi * (k + 1) / sides
        out = (math.cos((a0 + a1) / 2), math.sin((a0 + a1) / 2), 0.4)
        for (r0, z0), (r1, z1) in zip(prof, prof[1:]):
            p = [(c[0] + r0 * math.cos(a0), c[1] + r0 * math.sin(a0), c[2] + z0), (c[0] + r0 * math.cos(a1), c[1] + r0 * math.sin(a1), c[2] + z0)]
            if r1 < 1e-6:
                m.ngon(p + [(c[0], c[1], c[2] + z1)], [uv] * 3, outward=out)
            else:
                m.quad(p + [(c[0] + r1 * math.cos(a1), c[1] + r1 * math.sin(a1), c[2] + z1), (c[0] + r1 * math.cos(a0), c[1] + r1 * math.sin(a0), c[2] + z1)],
                       [uv] * 4, outward=out)


# --- hull -------------------------------------------------------------------

def build_hull_surface(h, lod, m):
    stations = h.stations(lod)
    # Heights: few under water (never seen), dense from the waterline up, where the flare shows.
    n_up = {0: 9, 1: 5, 2: 2}[lod]
    under = {0: (0.0, 0.25, 0.45, 0.65, 0.85), 1: (0.0, 0.45, 0.8), 2: (0.0, 0.7)}[lod]
    n_band = {0: 2, 1: 1, 2: 1}[lod]
    low, band, xs = [], [], []

    def point(st, z):
        x = h.section_x(st, z)
        return (x, -h.half_breadth(x, z), z)

    for st in stations:
        xd = h.deck_x(st)
        xs.append(xd)
        top = h.z_top(xd)
        band_bottom = top - h.band
        zs = [-h.T + s * (h.T - 0.5) for s in under] + [-0.5]
        zs += [COUNTER_Z + (band_bottom - COUNTER_Z) * i / n_up for i in range(n_up + 1)]
        low.append([point(st, z) for z in zs])
        zb = [band_bottom + (top - band_bottom) * i / n_band for i in range(n_band + 1)]
        band.append([point(st, z) for z in zb])

    def mirror(rings):
        return [[(x, -y, z) for (x, y, z) in ring] for ring in rings]

    hull_uv = lambda p: VL.hull_uv(p[2])  # noqa: E731
    top_uv = lambda p: sw('topside')  # noqa: E731
    # A grid's faces point -Y (quay side); the +Y side is the mirror image with the winding flipped.
    m.grid(low, hull_uv)
    m.grid(mirror(low), hull_uv, flip=True)
    m.grid(band, top_uv)
    m.grid(mirror(band), top_uv, flip=True)
    # Flat bottom, transom, decks.
    red = VL.hull_uv(-h.T)
    for i in range(len(xs) - 1):
        a, b = low[i][0], low[i + 1][0]
        m.quad([a, b, (b[0], -b[1], b[2]), (a[0], -a[1], a[2])], [red] * 4, outward=(0, 0, -1))
    stern = low[0] + band[0][1:]
    for j in range(len(stern) - 1):
        p, q = stern[j], stern[j + 1]
        uv = [VL.hull_uv(p[2]), VL.hull_uv(q[2]), VL.hull_uv(q[2]), VL.hull_uv(p[2])]
        if j >= len(low[0]) - 1:
            uv = [sw('topside')] * 4
        m.quad([p, q, (q[0], -q[1], q[2]), (p[0], -p[1], p[2])], uv, outward=(-1, 0, -0.2))
    deck_uv = sw('deck')
    main = [x for x in xs if x < h.x_fore - 0.2] + [h.x_fore]
    fore = [h.x_fore] + [x for x in xs if x > h.x_fore + 0.2]
    for line, z in ((main, h.zD), (fore, h.zF)):
        for a, b in zip(line, line[1:]):
            ya, yb = h.half_breadth(a, z), h.half_breadth(min(b, h.stem_x(z)), z)
            m.quad([(a, -ya, z), (b, -yb, z), (b, yb, z), (a, ya, z)], [deck_uv] * 4, outward=(0, 0, 1))
    # Forecastle bulkhead (faces the boxes) and the inside of the bow bulwark.
    y = h.half_breadth(h.x_fore, h.zF)
    plate(m, [(h.x_fore, -y, h.zD), (h.x_fore, y, h.zD), (h.x_fore, y, h.zF), (h.x_fore, -y, h.zF)], 'white', (-1, 0, 0))
    if lod < 2:
        rim = [x for x in xs if h.gx1 - 5.0 < x < h.L - 0.3]
        for side in (-1, 1):
            for a, b in zip(rim, rim[1:]):
                quad_in, cap = [], []
                for x in (a, b):
                    zt, zd = h.z_top(x), h.z_deck(x)
                    lead = h.stem_x(zd)
                    y_deck = side * max(0.0, h.half_breadth(min(x, lead), zd) - 0.3)
                    y_out = side * h.half_breadth(x, zt)
                    y_in = side * max(0.0, abs(y_out) - 0.3)
                    quad_in.append(((x, y_deck, zd), (x, y_in, zt)))
                    cap.append(((x, y_out, zt), (x, y_in, zt)))
                m.quad([quad_in[0][0], quad_in[1][0], quad_in[1][1], quad_in[0][1]], [sw('white')] * 4, outward=(0, -side, 0))
                m.quad([cap[0][0], cap[1][0], cap[1][1], cap[0][1]], [sw('white')] * 4, outward=(0, 0, 1))
    return xs


def shell_quad(m, h, x0, x1, z0, z1, side, swatch=None, region=None, off=0.08):
    """A patch lying on the shell plating (openings, marks, doors)."""
    pts = [(x, side * min(h.HB, h.skin(x, z) + off), z) for x, z in ((x0, z0), (x1, z0), (x1, z1), (x0, z1))]
    if region:
        if side > 0:                      # read from outside: the far side runs the other way
            pts = [pts[1], pts[0], pts[3], pts[2]]
        decal(m, region, pts, (0, side, 0))
    else:
        plate(m, pts, swatch, (0, side, 0))


def build_shell_details(h, m):
    """LOD0: draught and thruster marks, mooring openings, pilot door, stowed gangway, tug marks, rails."""
    d0, d1 = VL.DRAUGHT_Z
    d1 = min(d1, h.zD - h.band - 0.2)
    u0, v0, u1, v1 = VL.region_uv_rect('draught')
    for side in (-1, 1):
        # Draught marks aft, amidships and forward. The strip carries its own waterline, so it lines up with the hull's.
        for x in (h.gx0 + 1.0, (h.gx0 + h.gx1) / 2 - 0.36 * (h.gx1 - h.gx0) + 6, h.gx1 - 1.5):
            w = 1.0
            steps = 13
            off = 0.08 + max(h.bulge((x, x + w / 2, x + w), d0 + (d1 - d0) * i / steps, d0 + (d1 - d0) * (i + 1) / steps) for i in range(steps))
            for i in range(steps):
                za, zb = d0 + (d1 - d0) * i / steps, d0 + (d1 - d0) * (i + 1) / steps
                pts = [(xx, side * min(h.HB, h.skin(xx, z) + off), z) for xx, z in ((x, za), (x + w, za), (x + w, zb), (x, zb))]
                va, vb = (v0 + (v1 - v0) * (z - d0) / (VL.DRAUGHT_Z[1] - d0) for z in (za, zb))
                uv = [(u0, va), (u1, va), (u1, vb), (u0, vb)]
                if side > 0:
                    uv = [(u1, va), (u0, va), (u0, vb), (u1, vb)]
                m.quad(pts, uv, outward=(0, side, 0))
        z = 4.2
        shell_quad(m, h, h.gx1 - 6.2, h.gx1 - 4.2, z, z + 2.0, side, region='thruster')
        # Mooring deck openings aft, and fairleads in the bow bulwark.
        for x in (2.2, 6.2):
            shell_quad(m, h, x, x + 2.6, h.zD - 1.75, h.zD - 0.55, side, swatch='soot')
        for x in (h.gx1 + 6.0, h.gx1 + 9.5, h.gx1 + 12.5):
            shell_quad(m, h, x, x + 1.1, h.zF + 0.3, h.zF + 0.85, side, swatch='soot', off=0.06)
        # Pilot door with its frame, a third of the way forward.
        x = h.gx0 + 0.16 * (h.gx1 - h.gx0)
        z0 = min(4.0, 0.35 * h.zD)
        shell_quad(m, h, x - 0.12, x + 2.12, z0 - 0.12, z0 + 2.32, side, swatch='yellow', off=0.03)
        shell_quad(m, h, x, x + 2.0, z0, z0 + 2.2, side, swatch='machinery', off=0.05)
        # Accommodation ladder stowed on edge below the deck line.
        x0 = h.gx0 + 3.0
        y = side * (h.half_breadth(x0 + 5, h.zD) - 0.35)
        box(m, (x0, y - 0.3, h.zD + 0.15), (x0 + 11.0, y + 0.3, h.zD + 1.0), 'steel', ALL)
    # Transom: mooring deck openings and the rudder head's shadow line.
    w = h.half_breadth(0.0, h.zD - 1.2)
    n = 4 if h.B > 30 else 2
    for i in range(n):
        yc = -w * 0.72 + 1.44 * w * i / (n - 1)
        hw = 0.5 * w / n
        plate(m, [(-0.02, yc - hw, h.zD - 1.75), (-0.02, yc + hw, h.zD - 1.75), (-0.02, yc + hw, h.zD - 0.55), (-0.02, yc - hw, h.zD - 0.55)], 'soot', (-1, 0, 0))
    # Guard rails along the deck edge, round the stern, following the plating.
    n = max(6, round((h.gx1 - 5.0) / 12.0))
    side_pts = [(0.25 + (h.gx1 - 5.25) * i / n) for i in range(n + 1)]
    for side in (-1, 1):
        railing(m, [(x, side * (h.half_breadth(x, h.zD) - 0.12), h.zD) for x in side_pts], post_every=3.0)
    w = h.half_breadth(0.25, h.zD) - 0.12
    railing(m, [(0.25, -w, h.zD), (0.25, w, h.zD)], post_every=3.0)


def build_wordmarks(h, m):
    """Hull-side wordmark decals (both sides), on the parallel mid-body."""
    aspect = VL.wordmark_aspect()
    span = h.x_entrance - h.gx0
    hw = min(13.0, max(2.5, 0.66 * (h.zD - h.band - 3.0)), 0.72 * span / aspect)
    ww = hw * aspect
    cx = h.gx0 + 0.56 * span
    z1 = h.zD - h.band - 0.5
    z0 = z1 - hw
    u0, v0, u1, v1 = VL.region_uv_rect('wordmark')
    x0, x1 = cx - ww / 2, cx + ww / 2
    y = h.HB
    # Quay side (-Y) reads along +X; sea side (+Y) along -X.
    m.quad([(x0, -y, z0), (x1, -y, z0), (x1, -y, z1), (x0, -y, z1)], [(u0, v0), (u1, v0), (u1, v1), (u0, v1)], outward=(0, -1, 0))
    m.quad([(x1, y, z0), (x0, y, z0), (x0, y, z1), (x1, y, z1)], [(u0, v0), (u1, v0), (u1, v1), (u0, v1)], outward=(0, 1, 0))
    return {'centreX': cx, 'widthM': ww, 'heightM': hw, 'z0': z0}


def build_breakwater(h, m, lod):
    """V-shaped breakwater on the forecastle, raked forward, with stiffeners behind it."""
    x, tip = h.gx1 + 2.6, h.gx1 + 5.6
    ht = min(4.2, max(2.6, 0.075 * h.B + 1.0))
    yw = min(h.rows_half, h.half_breadth(x, h.zF) - 1.2)
    lean = 0.35 * ht
    z0, z1 = h.zF, h.zF + ht
    for side in (-1, 1):
        for off, sign in ((0.0, 1), (-0.2, -1)):
            pts = [(x + off, side * yw, z0), (tip + off, 0, z0), (tip + off + lean, 0, z1), (x + off + lean, side * yw, z1)]
            plate(m, pts, 'white', (sign, sign * side * 0.2, 0))
        if lod == 0:
            plate(m, [(x + lean, side * yw, z1), (tip + lean, 0, z1), (tip + lean - 0.2, 0, z1), (x + lean - 0.2, side * yw, z1)], 'white', (0, 0, 1))
            n = max(3, round(yw / 3.0))
            for i in range(1, n):
                t = i / n
                xb, y = tip + (x - tip) * t - 0.2, side * yw * t
                tri = [(xb, y, z0), (xb - 1.3, y, z0), (xb + lean * 0.9, y, z1 - 0.1 * ht)]
                for s in (1, -1):
                    m.ngon(tri, [sw('white')] * 3, outward=(0, s, 0))


def build_superstructure(h, m, lod):
    """Accommodation tower with cabin windows, deck edges and outside stairs, wheelhouse with wings, masts, engine
    casing and funnel, lifeboats in davits."""
    L_acc = min(16.0, max(8.0, 0.4 * h.gx0))
    hx1 = h.gx0 - 1.5
    hx0 = hx1 - L_acc
    if h.gaps:
        a, b = h.gap('bridge')
        hx0, hx1 = a + 1.5, b - 1.5
        L_acc = hx1 - hx0
    zD, zb = h.zD, h.z_bridge
    decks = max(3, round((zb - zD) / VL.WINDOW_DECK_M))
    dh = (zb - zD) / decks
    low_decks = 2 if decks > 5 else 1
    z_low = zD + low_decks * dh                  # boat deck: roof of the full-width lower block
    w_low = h.half_breadth(hx0, zD) - 1.6
    w_up = min(w_low - 2.6, max(7.0, 0.66 * h.HB))
    ax = hx0 + 1.6                               # aft wall of the tower
    if lod == 2:
        box(m, (hx0, -w_low, zD), (hx1, w_low, z_low), 'white')
        for i in range(low_decks, decks, 3):
            z0, z1 = zD + i * dh, zD + min(decks, i + 3) * dh
            strip(m, 'windows', 'x', hx1, -w_up, w_up, z0, z1, 1, VL.WINDOW_SPAN_M)
            for side in (-1, 1):
                strip(m, 'windows', 'y', side * w_up, ax, hx1, z0, z1, side, VL.WINDOW_SPAN_M)
        box(m, (ax, -w_up, z_low), (hx1, w_up, zb), 'white', ('-x', '+z'))
    else:
        for i in range(decks):
            z0, z1 = zD + i * dh, zD + (i + 1) * dh
            low = i < low_decks
            half, back = (w_low, hx0) if low else (w_up, ax)
            strip(m, 'windows', 'x', hx1, -half, half, z0, z1, 1, VL.WINDOW_SPAN_M)
            strip(m, 'windows', 'x', back, -half, half, z0, z1, -1, VL.WINDOW_SPAN_M)
            for side in (-1, 1):
                strip(m, 'windows', 'y', side * half, back, hx1, z0, z1, side, VL.WINDOW_SPAN_M)
            if lod == 0 and not low:
                # Side walkway of each deck: slab, and a rail on its edge.
                for side in (-1, 1):
                    box(m, (ax - 1.3, side * w_up, z0 - 0.14), (hx1 - 0.4, side * (w_up + 1.15), z0), 'white', ALL)
                    y = side * (w_up + 1.1)
                    railing(m, [(hx1 - 0.45, side * w_up, z0), (hx1 - 0.45, y, z0), (ax - 1.25, y, z0)], post_every=4.4 if h.gaps else 2.4)
                box(m, (ax - 1.3, -w_up, z0 - 0.14), (ax, w_up, z0), 'white', ('-x', '+z', '-z'))
        box(m, (hx0, -w_low, z_low - 0.14), (hx1 + 0.12, w_low, z_low), 'white', ALL if lod == 0 else ('+z',))
        if lod == 0:
            railing(m, [(hx0 + 0.1, -w_low + 0.1, z_low), (hx0 + 0.1, w_low - 0.1, z_low)])
            # House-front notice under the wheelhouse.
            nw = min(1.5 * w_up, 16.0)
            nh = min(1.25, nw * 18 / 260 * 1.15)
            zn = zD + (decks - 0.92) * dh - nh / 2 - 0.05   # the blank strip between two rows of windows
            decal(m, 'notice', [(hx1 + 0.04, -nw / 2, zn), (hx1 + 0.04, nw / 2, zn), (hx1 + 0.04, nw / 2, zn + nh), (hx1 + 0.04, -nw / 2, zn + nh)], (1, 0, 0))
            # Outside stairs zigzag down the aft wall.
            for i in range(low_decks, decks):
                z0 = zD + i * dh
                s = 1 if i % 2 else -1
                y0 = 0.62 * w_up
                beam(m, (ax - 0.7, y0 - s * 1.7, z0), (ax - 0.7, y0 + s * 1.7, z0 + dh), 0.55, 'steel')
    # Wheelhouse: glazed all round under a visor roof, wings out to the ship's side.
    wh0, z_roof = hx1 - min(7.0, L_acc - 2.0), zb + 3.0
    w_wh = w_up + 0.6
    for (face, fixed, a0, a1, side) in (('x', hx1 + 0.35, -w_wh, w_wh, 1), ('x', wh0, -w_wh, w_wh, -1), ('y', w_wh, wh0, hx1 + 0.35, 1), ('y', -w_wh, wh0, hx1 + 0.35, -1)):
        zg0, zg1 = zb + 1.05, zb + 2.45
        for za, zc in ((zb - 0.4, zg0), (zg1, z_roof)):
            if face == 'x':
                plate(m, [(fixed, a0, za), (fixed, a1, za), (fixed, a1, zc), (fixed, a0, zc)], 'white', (side, 0, 0))
            else:
                plate(m, [(a0, fixed, za), (a1, fixed, za), (a1, fixed, zc), (a0, fixed, zc)], 'white', (0, side, 0))
        strip(m, 'bridge', face, fixed, a0, a1, zg0, zg1, side, VL.BRIDGE_SPAN_M)
    box(m, (wh0 - 0.3, -w_wh - 0.3, z_roof), (hx1 + 0.9, w_wh + 0.3, z_roof + 0.2), 'white', ALL)
    if lod < 2:
        tip = h.HB - 0.15
        wx0, wx1 = hx1 - 3.6, hx1 + 0.35
        for side in (-1, 1):
            a, b = side * w_wh, side * tip
            box(m, (wx0, a, zb - 0.4), (wx1, b, zb - 0.15), 'white', ALL)
            # Solid wing parapets, inside and out, with the enclosed control cab at the tip.
            for x, s in ((wx1, 1), (wx0, -1)):
                for off in (0.0, -0.12 * s):
                    out = s if off == 0.0 else -s
                    plate(m, [(x + off, a, zb - 0.15), (x + off, b, zb - 0.15), (x + off, b, zb + 1.05), (x + off, a, zb + 1.05)], 'white', (out, 0, 0))
            cab = b - side * 2.4
            box(m, (wx0 + 0.2, cab, zb - 0.15), (wx1, b, zb + 1.05), 'white', ('+x', '-x', '+y', '-y'))
            for face, fixed, a0, a1, s in (('x', wx1, *sorted((cab, b)), 1), ('x', wx0 + 0.2, *sorted((cab, b)), -1), ('y', b, wx0 + 0.2, wx1, side), ('y', cab, wx0 + 0.2, wx1, -side)):
                strip(m, 'bridge', face, fixed, a0, a1, zb + 1.05, zb + 2.35, s, VL.BRIDGE_SPAN_M)
            box(m, (wx0, cab - side * 0.15, zb + 2.35), (wx1 + 0.15, b, zb + 2.5), 'white', ALL)
            if lod == 0:
                # Struts carry the wing from the tower's side.
                for x in (wx0 + 0.5, wx1 - 0.8):
                    reach = min(abs(b) - w_up - 1.5, 2.6 * dh)
                    beam(m, (x, side * w_up, zb - 0.4 - reach * 0.75), (x, side * (w_up + reach), zb - 0.4), 0.45, 'white')
        # Monkey island: main mast with yards and radar scanners, radomes, rail.
        mx, zt = wh0 + 2.6, z_roof + 0.2
        mast_top = zb + 9.0
        beam(m, (mx, 0, zt), (mx, 0, mast_top), 0.55, 'white', 6 if lod == 0 else 4)
        box(m, (mx - 0.12, -2.6, zt + 3.1), (mx + 0.12, 2.6, zt + 3.35), 'white', ALL)
        if lod == 0:
            for side in (-1, 1):
                beam(m, (mx - 1.6, side * 1.3, zt), (mx, side * 0.12, zt + 3.6), 0.2, 'white')
                dome(m, (mx - 0.8, side * min(5.0, 0.6 * w_wh), zt + 1.4), 0.95, 'white')
                beam(m, (mx - 0.8, side * min(5.0, 0.6 * w_wh), zt), (mx - 0.8, side * min(5.0, 0.6 * w_wh), zt + 1.0), 0.4, 'white')
            box(m, (mx + 0.2, -1.1, zt + 1.9), (mx + 1.0, 1.1, zt + 2.0), 'white', ALL)
            box(m, (mx + 0.5, -1.9, zt + 2.3), (mx + 0.75, 1.9, zt + 2.55), 'steel', ALL)
            box(m, (mx - 0.1, -1.4, zt + 4.4), (mx + 0.15, 1.4, zt + 4.62), 'steel', ALL)
            for y in (-2.4, 2.4):
                beam(m, (mx, y, zt + 3.3), (mx, y, zt + 5.0), 0.08, 'steel')
            ring = [(wh0, -w_wh, zt), (hx1 + 0.6, -w_wh, zt), (hx1 + 0.6, w_wh, zt), (wh0, w_wh, zt), (wh0, -w_wh, zt)]
            railing(m, ring)
        # Enclosed lifeboats in their davits on the boat deck, outboard of the tower.
        for side in (-1, 1):
            build_lifeboat(m, hx0 + 0.45 * L_acc + 0.6, side * (w_low - 0.9), z_low + 1.7, side, lod)
    house = (hx0, hx1)
    # Engine casing behind the house, or in its own gap between the bays, with the funnel on top of it.
    if h.gaps:
        ea, eb = h.gap('funnel')
        hx0 = eb                                 # the casing no longer leans on the house
    fl = min(12.0, max(4.6, 0.19 * h.B), hx0 - 4.2)
    fw = min(fl * 0.85, 9.5)
    if h.gaps:
        fl = min(fl, eb - ea - 3.6)
        fw = 0.24 * h.B                          # the biggest ships: wide across the ship, short along it
    fc = (ea + eb) / 2 if h.gaps else max(fl / 2 + 2.6, hx0 - fl / 2 - 0.9)
    z1 = zb + 4.5
    perimeter = math.pi * (fl + min(fl * 0.85, 9.5)) / 2 * 1.06   # the marks sit on the sides, which `fw` leaves alone
    z0 = max(z_low, z1 - perimeter / 1.87)       # the funnel region of the atlas keeps its proportions
    cw, cl = fw / 2 + 1.6, fl / 2 + 0.8
    box(m, (fc - cl, -cw, zD), (fc + cl if h.gaps else max(fc + cl, hx0 + 0.1), cw, z0), 'white', ('+x', '-x', '+y', '-y', '+z'))
    build_engine_deck(h, m, lod, fc, cl, cw)
    if lod == 0:
        for side in (-1, 1):
            for k in range(max(2, int((z0 - zD) / 5))):
                za = zD + 1.6 + k * 5.0
                if za + 1.9 > z0:
                    break
                for j in range(5):               # louvres
                    plate(m, [(fc - 1.6, side * (cw + 0.03), za + j * 0.4), (fc + 1.6, side * (cw + 0.03), za + j * 0.4),
                              (fc + 1.6, side * (cw + 0.03), za + j * 0.4 + 0.24), (fc - 1.6, side * (cw + 0.03), za + j * 0.4 + 0.24)], 'machinery', (0, side, 0))
        edge = [(fc - cl + 0.1, -cw + 0.1, z0), (fc - cl + 0.1, cw - 0.1, z0)]
        rx = fc + cl if h.gaps else hx0
        railing(m, [(rx, -cw + 0.1, z0)] + edge + [(rx, cw - 0.1, z0)] + ([(rx, -cw + 0.1, z0)] if h.gaps else []))
    build_funnel(h, m, lod, fc, fl, fw, z0, z1)
    return {'house': house, 'wheelhouseTop': z_roof, 'mastTop': zb + 9.0, 'funnel': (fc - cl, fc + cl), 'funnelTop': z1 + 1.4}


def build_engine_deck(h, m, lod, fc, cl, cw):
    """Ventilation houses beside the engine casing, out to the side passages: on the biggest ships a tall one against the
    casing and a low one outboard of it, on the others one low house. Fan heads and a provision crane stand on the low one."""
    zD = h.zD
    edge = h.half_breadth(fc, zD) - 2.6
    if h.gaps:
        step, low = cw + 0.5 * (edge - cw), zD + 5.2
        houses = ((cw, step, zD + 9.0, 0.5), (step, edge, low, 1.2))
    else:
        step, low = cw, zD + 3.2
        houses = ((cw, edge, low, 0.3),)
    for side in (-1, 1):
        for y0, y1, top, inset in houses:
            x0, x1 = fc - cl + inset, fc + cl - inset
            ya, yb = sorted((side * y0, side * y1))
            box(m, (x0, ya, zD), (x1, yb, top), 'white', ('+x', '-x', '+z', '+y' if side > 0 else '-y'))
            if lod == 0:
                for x, s in ((x0 - 0.03, -1), (x1 + 0.03, 1)):   # air intakes fore and aft
                    ym, w = (ya + yb) / 2, 0.3 * (yb - ya)
                    for z in (top - 2.6, top - 1.9, top - 1.2):
                        plate(m, [(x, ym - w, z), (x, ym + w, z), (x, ym + w, z + 0.45), (x, ym - w, z + 0.45)], 'machinery', (s, 0, 0))
                railing(m, [(x0 + 0.1, side * y0, top), (x0 + 0.1, side * (y1 - 0.1), top), (x1 - 0.1, side * (y1 - 0.1), top), (x1 - 0.1, side * y0, top)], post_every=5.0)
        if lod == 0:
            reach = min(2.6, cl - 1.6)
            for x in (fc - reach, fc + reach):
                for t in (0.3, 0.7) if h.gaps else (0.35,):      # mushroom fan heads
                    y = side * (step + t * (edge - step))
                    m.cylinder((x, y, low), 0.45, 1.0, 6, sw('white'))
                    m.cylinder((x, y, low + 1.0), 0.85, 0.45, 8, sw('white'))
        if lod < 2:
            # Provision crane: a pedestal at the outboard edge, its jib stowed fore and aft.
            y, tall, jib = side * (edge - 0.9), 3.4, cl + 0.8
            beam(m, (fc, y, low), (fc, y, low + tall), 0.8, 'white', 6 if lod == 0 else 4)
            beam(m, (fc + 0.9, y, low + tall), (fc - jib, y, low + tall + 0.5), 0.5, 'white')
            if lod == 0:
                box(m, (fc - 0.5, y - 0.75, low + tall - 0.6), (fc + 1.1, y + 0.75, low + tall + 0.5), 'white', ALL)
                beam(m, (fc - jib + 0.3, y, low + tall + 0.3), (fc - jib + 0.3, y, low + tall - 0.9), 0.1, 'machinery', 3)
                beam(m, (fc - jib + 0.3, y, low + tall - 1.3), (fc - jib + 0.3, y, low + tall - 0.9), 0.35, 'lifeboat')


def build_lifeboat(m, cx, cy, cz, side, lod):
    """Totally enclosed lifeboat (a faceted capsule) hanging from two davit arms."""
    half = 3.6
    stations = [(-1.0, 0.25), (-0.8, 0.8), (-0.35, 1.0), (0.45, 1.0), (0.82, 0.75), (1.0, 0.2)] if lod == 0 else [(-1.0, 0.4), (-0.5, 1.0), (0.6, 1.0), (1.0, 0.35)]
    n = 8 if lod == 0 else 6
    rings = [[(cx + t * half, cy + s * 1.25 * math.cos(2 * math.pi * (k + 0.5) / n), cz + s * 1.35 * math.sin(2 * math.pi * (k + 0.5) / n)) for k in range(n)]
             for t, s in stations]
    uv = sw('lifeboat')
    for a, b in zip(rings, rings[1:]):
        for k in range(n):
            j = (k + 1) % n
            c = [(a[k][i] + a[j][i]) / 2 for i in range(3)]
            m.quad([a[k], a[j], b[j], b[k]], [uv] * 4, outward=(0, c[1] - cy, c[2] - cz))
    m.quad(rings[0], [uv] * n, outward=(-1, 0, 0))
    m.quad(rings[-1], [uv] * n, outward=(1, 0, 0))
    if lod == 0:
        box(m, (cx - 1.9, cy - 0.7, cz + 1.2), (cx - 0.4, cy + 0.7, cz + 1.75), 'lifeboat', ('+x', '-x', '+y', '-y', '+z'))
        for dx in (-2.6, 2.6):
            y_in = cy - side * 1.9
            beam(m, (cx + dx, y_in, cz - 1.7), (cx + dx, y_in, cz + 1.9), 0.4, 'white')
            beam(m, (cx + dx, y_in, cz + 1.9), (cx + dx, cy, cz + 2.4), 0.35, 'white')
            beam(m, (cx + dx, cy, cz + 2.4), (cx + dx, cy, cz + 0.9), 0.08, 'machinery')


def build_funnel(h, m, lod, cx, fl, fw, z0, z1):
    """Funnel casing: a rounded box in the line's colours, an open sooted top with the exhaust uptakes standing in it."""
    sides = {0: 20, 1: 12, 2: 8}[lod]
    u0, v0, u1, v1 = VL.region_uv_rect('funnel')

    def pt(k, z, inset=0.0):
        a = 2 * math.pi * (k + (0.5 if lod == 2 else 0.0)) / sides
        c, s = math.cos(a), math.sin(a)
        e = 0.55                                 # superellipse: flat sides, round corners
        t = (z - z0) / (z1 - z0)
        x = math.copysign(abs(c) ** e, c) * (fl / 2 - inset)
        y = math.copysign(abs(s) ** e, s) * (fw / 2 - inset)
        # The aft face rakes back up its height; the top slopes down aft.
        return (cx + x * (1 - 0.06 * t), y * (1 - 0.06 * t), z)

    for k in range(sides):
        uv_a, uv_b = (u0 + (u1 - u0) * min(1.0, (k + i + (0.5 if lod == 2 else 0.0)) / sides) for i in (0, 1))
        p, q = pt(k, z0), pt(k + 1, z0)
        out = ((p[0] + q[0]) / 2 - cx, (p[1] + q[1]) / 2, 0)
        m.quad([p, q, pt(k + 1, z1), pt(k, z1)], [(uv_a, v0), (uv_b, v0), (uv_b, v1), (uv_a, v1)], outward=out)
        if lod == 0:
            plate(m, [pt(k, z1), pt(k + 1, z1), pt(k + 1, z1, 0.25), pt(k, z1, 0.25)], 'soot', (0, 0, 1))
            plate(m, [pt(k, z1, 0.25), pt(k + 1, z1, 0.25), pt(k + 1, z1 - 1.0, 0.25), pt(k, z1 - 1.0, 0.25)], 'soot', tuple(-c for c in out))
    zt, inset = (z1 - 1.0, 0.25) if lod == 0 else (z1, 0.0)
    m.quad([pt(k, zt, inset) for k in range(sides)], [sw('soot')] * sides, outward=(0, 0, 1))
    if lod == 0:
        r = 0.085 * fl
        for dx, dy, rr in ((-0.18, 0.0, 1.5), (0.16, -0.22, 0.8), (0.16, 0.22, 0.8), (-0.2, -0.3, 0.6), (-0.2, 0.3, 0.6)):
            x, y = cx + dx * fl, dy * fw
            beam(m, (x, y, zt), (x - 0.5, y, z1 + 1.3), 2 * r * rr, 'steel', 8)
            m.cylinder((x - 0.5, y, z1 + 1.25), r * rr * 0.9, 0.12, 8, sw('soot'))


def bollard_pair(m, x, y, z, segments):
    box(m, (x - 0.9, y - 0.35, z), (x + 0.9, y + 0.35, z + 0.12), 'machinery')
    for dx in (-0.45, 0.45):
        m.cylinder((x + dx, y, z), 0.24, 0.8, segments, sw('machinery'))


def winch(m, x, y, z, lod):
    """Mooring winch: gear case, two rope drums with flanges, warping end."""
    box(m, (x - 0.7, y - 0.45, z), (x + 0.7, y + 0.45, z + 1.5), 'steel')
    if lod == 0:
        for dy in (-1.75, 0.55):
            m.cylinder((x, y + dy, z + 0.95), 0.55, 1.2, 10, sw('rope'), axis='y')
            for e in (dy - 0.06, dy + 1.2):
                m.cylinder((x, y + e, z + 0.95), 0.85, 0.08, 10, sw('steel'), axis='y')


def build_mooring(h, m, lod):
    """Windlasses, winches, bollards, foremast and anchors. Returns the bollard attach points."""
    seg = 8
    points = []
    zF, zD = h.zF, h.zD
    for i, x in enumerate((h.gx1 + 13.0, h.gx1 + 9.8, h.gx1 + 6.5)):
        for side, label in ((-1, 'quay'), (1, 'sea')):
            y = side * max(1.0, h.half_breadth(x, zF) - 1.5)
            bollard_pair(m, x, y, zF, seg)
            points.append((f'bollard_fwd_{i + 1}_{label}', (x, y, zF + 0.75)))
    for side in (-1, 1):
        winch(m, h.gx1 + 12.0, side * 0.2 * h.HB, zF, lod)
        winch(m, h.gx1 + 9.0, side * 0.5 * h.HB, zF, lod)
        winch(m, 4.2, side * 0.62 * h.HB, zD, lod)
        # Anchor chain from the windlass to the hawse pipe.
        beam(m, (h.gx1 + 12.6, side * 0.2 * h.HB, zF + 0.9), (h.gx1 + 15.0, side * 0.2 * h.HB, zF + 0.1), 0.35, 'machinery')
    for i, x in enumerate((1.8, 7.5)):
        for side, label in ((-1, 'quay'), (1, 'sea')):
            y = side * max(1.0, h.half_breadth(x, zD) - 1.4)
            bollard_pair(m, x, y, zD, seg)
            points.append((f'bollard_aft_{i + 1}_{label}', (x, y, zD + 0.75)))
    # Foremast with its light platform.
    fx = h.gx1 + 10.5
    beam(m, (fx, 0, zF), (fx, 0, zF + 9.0), 0.5, 'white', 6)
    box(m, (fx - 0.5, -0.9, zF + 6.2), (fx + 0.5, 0.9, zF + 6.32), 'white', ALL)
    for side in (-1, 1):
        beam(m, (fx - 1.8, side * 1.2, zF), (fx, 0, zF + 5.0), 0.18, 'white')
    # Anchors housed in their pockets on both bow flanks.
    xa = h.gx1 + 0.47 * (h.L - h.gx1)
    za = zF - 0.36 * (zF - 2.0)
    for side in (-1, 1):
        build_anchor(h, m, xa, za, side)
    return points


def build_anchor(h, m, xa, za, side):
    """Stockless anchor against its bolster: a dark pocket on the plating, shank, crown and two flukes."""
    def on(x, z, off):
        return (x, side * (h.skin(x, z) + off), z)
    n = 10
    ring = [(xa + 1.75 * math.cos(2 * math.pi * k / n), za + 1.75 * math.sin(2 * math.pi * k / n)) for k in range(n)]
    inner = [(xa + 1.35 * math.cos(2 * math.pi * k / n), za + 1.35 * math.sin(2 * math.pi * k / n)) for k in range(n)]
    uv = sw('soot')
    m.ngon([on(x, z, 0.16) for x, z in inner], [uv] * n, outward=(0, side, 0))
    for k in range(n):
        j = (k + 1) % n
        m.quad([on(*ring[k], 0.03), on(*ring[j], 0.03), on(*inner[j], 0.3), on(*inner[k], 0.3)], [sw('hull')] * 4, outward=(0, side, 0))
    beam(m, on(xa, za + 0.9, 0.25), on(xa, za - 1.5, 0.45), 0.4, 'machinery')
    beam(m, on(xa - 1.15, za - 1.55, 0.4), on(xa + 1.15, za - 1.55, 0.4), 0.6, 'machinery')
    for s in (-1, 1):
        beam(m, on(xa + s * 0.95, za - 1.5, 0.45), on(xa + s * 1.15, za + 0.5, 0.45), 0.42, 'machinery')


def build_hatches(h, m, lod):
    """Coamings and hatch-cover pontoons; cover tops = the deck-stack base."""
    yw = h.rows_half + 0.25
    panels = max(1, round(h.rows / 6))
    gap = 0.06
    for bay in range(h.bays):
        x0 = h.bay_x(bay) + HATCH_GAP / 2
        x1 = x0 + h.BP - HATCH_GAP
        if lod == 0:
            box(m, (x0 + 0.1, -(yw - 0.1), h.zD), (x1 - 0.1, yw - 0.1, h.hold_top), 'hatch', faces=('+x', '-x', '+y', '-y'))
            # Coaming stays along the side passage.
            for side in (-1, 1):
                for i in range(1, 6):
                    x, y = x0 + (x1 - x0) * i / 6, side * (yw - 0.1)
                    tri = [(x, y, h.zD), (x, y + side * 0.55, h.zD), (x, y, h.hold_top - 0.15)]
                    for s in (1, -1):
                        m.ngon(tri, [sw('hatch')] * 3, outward=(s, 0, 0))
        for p in range(panels):
            ya = -yw + 2 * yw * p / panels + (gap / 2 if p > 0 else 0)
            yb = -yw + 2 * yw * (p + 1) / panels - (gap / 2 if p < panels - 1 else 0)
            box(m, (x0, ya, h.hold_top if lod == 0 else h.zD), (x1, yb, h.zH), 'hatch')


def build_lashing_bridges(h, m, lod):
    yw = h.rows_half + 0.1
    top = h.zH + h.lash_levels * h.TP
    for k in range(1, h.bays):
        x = h.bay_x(k)
        if any(g['beforeBay'] == k for g in h.gaps.values()):
            continue
        x0, x1 = x - LASHING_W / 2, x + LASHING_W / 2
        if lod > 0:
            posts = max(2, round(h.rows / 8)) + 1
            for i in range(posts):
                y = -yw + 2 * yw * i / (posts - 1)
                box(m, (x0, y - 0.2, h.zD), (x1, y + 0.2, top - 1.0), 'lashing', faces=('+x', '-x', '+y', '-y'))
            for lvl in range(1, h.lash_levels + 1):
                z = h.zH + lvl * h.TP - 1.0
                box(m, (x0, -yw, z - 0.2), (x1, yw, z), 'lashing', faces=('+x', '-x', '+z'))
            continue
        posts = max(2, round(h.rows / 3)) + 1
        ys = [-yw + 2 * yw * i / (posts - 1) for i in range(posts)]
        for y in ys:
            # Plate frames with a man-hole's worth of light between the two legs.
            for xa in (x0, x1 - 0.22):
                box(m, (xa, y - 0.13, h.zD), (xa + 0.22, y + 0.13, top - 1.0), 'lashing', faces=('+x', '-x', '+y', '-y'))
        for lvl in range(1, h.lash_levels + 1):
            z = h.zH + lvl * h.TP - 1.0
            box(m, (x0, -yw, z - 0.18), (x1, yw, z), 'lashing', faces=ALL)
            for xr in (x0 + 0.03, x1 - 0.03):
                wide = h.lash_levels > 2         # the biggest class has 23 bridges: top bar only, fewer posts
                railing(m, [(xr, -yw, z), (xr, yw, z)], swatch='lashing', height=1.0, post_every=15.0 if wide else 7.6,
                        rails=(1.0,) if wide else (0.5, 1.0))
        # Shear bracing in the outer panels of each side.
        z_lo, z_hi = h.zH + 0.1, h.zH + h.TP - 1.2
        for a, b in ((ys[0], ys[1]), (ys[-1], ys[-2])):
            beam(m, (x, a, z_lo), (x, b, z_hi), 0.16, 'lashing', 3)
            beam(m, (x, b, z_lo), (x, a, z_hi), 0.16, 'lashing', 3)


def nameboards(h):
    """Name boards (centre, outward normal, max width, letter height, surface). The bow boards follow the flared plating:
    `surface` is the bottom and the top edge as polylines, evenly spaced along the ship, aft to fore."""
    hh = min(2.8, max(1.2, 0.1 * h.zD))
    wmax = min(30.0, 0.2 * h.L)
    xb = h.gx1 + 1.0 - wmax / 2
    zb = h.zD - h.band - 0.4 - hh / 2
    n = 24

    def edge(side, z):
        xs = [xb - wmax / 2 + wmax * i / n for i in range(n + 1)]
        clear = 0.1 + h.bulge(xs, zb - hh / 2, zb + hh / 2)
        return [(x, side * min(h.HB, h.skin(x, z) + clear), z) for x in xs]
    stern_z = h.zD - 2.2 - hh / 2
    stern_w = h.half_breadth(0.0, stern_z) * 1.4
    out = []
    for name, side in (('nameboard_bow_quay', -1), ('nameboard_bow_sea', 1)):
        lower, upper = edge(side, zb - hh / 2), edge(side, zb + hh / 2)
        c = tuple((lower[n // 2][i] + upper[n // 2][i]) / 2 for i in range(3))
        out.append((name, c, (0, side, 0), wmax, hh, (lower, upper)))
    out.append(('nameboard_stern', (-0.03, 0.0, stern_z), (-1, 0, 0), stern_w, hh, None))
    return out


# --- assembly ---------------------------------------------------------------

def gl(p):
    """Blender (x, y, z) -> glTF (x, z, -y), rounded to 0.1 mm."""
    x, y, z = p
    return [round(x, 4), round(z, 4), round(-y + 0.0, 4)]


def build_vessel(key, cls, grid, atlas_image):
    h = Hull(key, cls, grid)
    name = f'vessel-{key}'
    mat = textured_material('vessel_livery', atlas_image, roughness=0.62)
    # Single-sided: bulwark and breakwater plates have separate inner/outer faces.
    mat.use_backface_culling = True
    root = empty(name)
    tris = {}
    info = {}

    # LOD0: hull (+ everything except covers and bridges), hatch_covers, lashing_bridges.
    lod0 = empty('LOD0', root)
    hull = MeshBuilder()
    build_hull_surface(h, 0, hull)
    h.skin_tree = BVHTree.FromPolygons(hull.verts, hull.faces)
    build_shell_details(h, hull)
    info['wordmark'] = build_wordmarks(h, hull)
    build_breakwater(h, hull, 0)
    info['superstructure'] = build_superstructure(h, hull, 0)
    mooring = build_mooring(h, hull, 0)
    hatch = MeshBuilder()
    build_hatches(h, hatch, 0)
    lash = MeshBuilder()
    build_lashing_bridges(h, lash, 0)
    bake_occlusion([hull, hatch, lash])
    hull.to_object('hull', mat, lod0)
    hatch.to_object('hatch_covers', mat, lod0)
    lash.to_object('lashing_bridges', mat, lod0)
    tris['LOD0'] = hull.triangles + hatch.triangles + lash.triangles

    for lod in (1, 2):
        parent = empty(f'LOD{lod}', root)
        m = MeshBuilder()
        build_hull_surface(h, lod, m)
        build_wordmarks(h, m)
        build_breakwater(h, m, lod)
        build_superstructure(h, m, lod)
        if lod == 1:
            for side in (-1, 1):
                winch(m, h.gx1 + 9.0, side * 0.5 * h.HB, h.zF, 1)
                build_anchor(h, m, h.gx1 + 0.47 * (h.L - h.gx1), h.zF - 0.36 * (h.zF - 2.0), side)
            build_hatches(h, m, 1)
            build_lashing_bridges(h, m, 1)
        else:
            yw = h.rows_half + 0.25
            for b0, b1 in h.bay_groups():
                box(m, (h.bay_x(b0) + HATCH_GAP / 2, -yw, h.zD), (h.bay_x(b1 - 1) + h.BP - HATCH_GAP / 2, yw, h.zH), 'hatch')
        bake_occlusion([m])
        m.to_object(f'hull_lod{lod}', mat, parent)
        tris[f'LOD{lod}'] = m.triangles

    origin = (h.gx0, -h.rows_half, h.zH)   # Blender: row 0 at -Y
    empty('bay_grid', root, location=origin)
    info.update({'hull': h, 'triangles': tris, 'mooring': mooring, 'origin': origin, 'name': name})
    return root, info


def sidecar(key, cls, grid, info):
    h = info['hull']
    s = info['superstructure']
    attach = [{'name': n, 'position': gl(p), 'tag': 'A'} for n, p in info['mooring']]
    for n, p, normal, w, hh, surface in nameboards(h):
        attach.append({'name': n, 'position': gl(p), 'normal': gl(normal), 'widthM': round(w, 3), 'heightM': round(hh, 3),
                       'tag': 'A', 'description': 'runtime name board: the renderer draws the vessel name here',
                       **({'surface': {'bottom': [gl(q) for q in surface[0]], 'top': [gl(q) for q in surface[1]]}} if surface else {})})
    origin = gl(info['origin'])
    return {
        'asset': info['name'],
        'kind': 'vessel',
        'sizeClass': key,
        'label': cls['label'],
        'version': 1,
        'generator': 'src/sims/terminal-twin/assets/generators/build.py --only vessels',
        'units': 'm',
        'dimensions': {
            'loaM': h.L, 'beamM': h.B, 'draftM': h.T,
            'depthM': round(h.zD + h.T, 3),
            'airDraftM': round(s['mastTop'], 3),
            'tag': 'A', 'source': 'scenario/vesselClasses.ts (LOA, beam); draft per class [A]',
        },
        'axes': {
            'up': '+Y',
            'length': '+X (stern at x = 0, bow at x = LOA)',
            'width': '+Z is the quay side (row 0); rows run towards -Z',
            'origin': 'stern (aft end of LOA), on the centreline, on the waterline',
            'handedness': 'right-handed, glTF',
        },
        'waterline': {'y': 0, 'quayLevelAboveWaterlineM': h.q, 'tag': 'A',
                      'description': 'the twin places the waterline this far below quay level (y = 0)'},
        'bayGrid': {
            'origin': origin,
            'holdTopY': round(h.hold_top, 4),
            'bays': h.bays, 'rows': h.rows, 'holdTiers': h.hold_tiers, 'deckTiers': h.deck_tiers,
            'bayAftX': [round(h.bay_x(b), 4) for b in range(h.bays)],
            'bayPitchM': h.BP, 'rowPitchM': h.RP, 'tierPitchM': h.TP, 'halfOffsetM': h.half_offset,
            'axes': {'bay': '+X', 'row': '-Z', 'tier': '+Y'},
            'description': 'origin = aft edge of bay 0, quay-side edge of row 0, deck-stack base (hatch-cover top); '
                           'bay b starts at bayAftX[b] (gaps for a bridge or funnel between bays included); '
                           'deck tier t stacks from origin.y + (t - holdTiers) * tierPitch, hold tier t from '
                           'holdTopY - (holdTiers - t) * tierPitch; same grid as scenario/vesselClasses.ts',
        },
        'superstructures': [
            {'kind': kind, 'fromX': round(x0, 3), 'toX': round(x1, 3), 'topY': round(top, 3), 'tag': 'A'}
            for kind, (x0, x1), top in sorted((('bridge', s['house'], s['mastTop']), ('funnel', s['funnel'], s['funnelTop'])), key=lambda e: e[1])
        ],
        'nodes': [
            {'name': 'LOD0', 'parent': info['name'], 'role': 'lod', 'description': 'detailed, near the camera'},
            {'name': 'hull', 'parent': 'LOD0', 'role': 'mesh',
             'description': 'hull, deck, wordmarks, breakwater, accommodation, bridge, funnel, lifeboats, mooring gear, anchors'},
            {'name': 'hatch_covers', 'parent': 'LOD0', 'role': 'mesh', 'description': 'coamings and hatch-cover pontoons, one hatch per 40 ft bay'},
            {'name': 'lashing_bridges', 'parent': 'LOD0', 'role': 'mesh', 'description': f'{h.lash_levels}-level lashing bridges between bays'},
            {'name': 'LOD1', 'parent': info['name'], 'role': 'lod', 'description': 'mid distance'},
            {'name': 'hull_lod1', 'parent': 'LOD1', 'role': 'mesh', 'description': 'everything merged, simplified'},
            {'name': 'LOD2', 'parent': info['name'], 'role': 'lod', 'description': 'far / anchorage'},
            {'name': 'hull_lod2', 'parent': 'LOD2', 'role': 'mesh', 'description': 'silhouette'},
            {'name': 'bay_grid', 'parent': info['name'], 'role': 'marker', 'description': 'bay-grid origin (see bayGrid)'},
        ],
        'travelLimits': {},
        'attachPoints': attach,
        'groundContact': {'y': 0, 'description': 'floats: y = 0 is the waterline', 'tag': 'A'},
        'lods': {k: {'triangles': v, 'material': 'vessel_livery'} for k, v in info['triangles'].items()},
        'liveries': {
            'atlas': 'vessel-livery-atlas.json',
            'uv': 'TEXCOORD_0 is authored for atlas tile 0 (HMM); offset by the tile of the vessel\'s line',
            'wordmark': {k: round(v, 3) for k, v in info['wordmark'].items()},
        },
        'provenance': [
            {'fact': f'LOA {h.L} m, beam {h.B} m, {h.bays} bays x {h.rows} rows x {h.hold_tiers}+{h.deck_tiers} tiers', 'tag': 'A',
             'source': 'scenario/vesselClasses.ts'},
            {'fact': 'bay grid (pitches, aft offset, row margins, tier heights) is the engine bay plan', 'tag': 'V',
             'source': 'scenario/vesselClasses.ts slotX/slotZ/tierBaseY'},
            {'fact': f'draft {h.T} m, bilge radius, bulbous bow, raked stem and transom stern', 'tag': 'A'},
            {'fact': 'bridge forward and engine casing with funnel aft, each in its own gap between the bays', 'tag': 'A',
             'source': 'scenario/vesselClasses.ts bayGaps'} if h.gaps else
            {'fact': 'aft accommodation and funnel behind one unbroken row of bays', 'tag': 'A', 'source': 'scenario/vesselClasses.ts'},
            {'fact': 'wheelhouse floor 2 m above the top of a full deck stack (line of sight)', 'tag': 'A'},
            {'fact': 'hatch covers 0.5 m thick, coaming 1.7 m, 1.4 m gap between hatches for lashing bridges', 'tag': 'A'},
            {'fact': 'above the holds the hull keeps its full beam over the whole bay grid; below, the entrance follows the hold profile', 'tag': 'M', 'reason': 'every bay has the full row count on deck in the engine'},
            {'fact': 'line hull colours, funnel marks, wordmarks', 'tag': 'A', 'source': 'vessel-livery-atlas.json'},
            {'fact': 'vessel names are drawn at runtime on the name boards (attachPoints nameboard_*)', 'tag': 'A'},
        ],
    }
