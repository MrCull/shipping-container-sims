"""Kalmar-style shuttle carrier (SHC) asset, three LODs, rigged (TT-25).

Hierarchy (glTF names; every animated LOD repeats the rig names, the build
step strips the `@LODn` suffix that keeps Blender's object names unique):
  shc                       root, origin = ground contact below the frame centre
    LOD0 / LOD1 / LOD2
      frame                 static: legs, gantry, sills, bracing, engine/hoist assembly,
                            cab, ladder, rails, stripes, branding plates
      steer_fl|fr|rl|rr     steering knuckle + fork, pivot on the vertical steer axis
        wheel_fl|...        one large tyre, pivot on the axle (rolls about glTF +Z)
      hoist                 lifting frame, pivot at the container attach plane (rest = raised)
        spreader            telescopic spreader, 40 ft at rest; LOD0: spreader_tele_fore|aft slide in for a 20 ft box, twist-locks on them (LOD2: none; a small float travel)
          twistlock_fl|...  four corner twist-locks (LOD0 only)

Blender axes: X = travel direction (front +X, cab end), Y = width, Z = up.
glTF axes: X = front, Y = up, Z = -Blender Y. One material, one small swatch atlas.
All dimensions are [A] approximations of a Kalmar shuttle carrier unless the
sidecar says otherwise.
"""
import math

import bpy

from .blender import bake_occlusion, empty, textured_material
from .parts import Atlas, Part as _Part

# ---- dimensions (m) --------------------------------------------------------
LEG_X, LEG_Y = 3.3, 2.35         # leg centres (wheelbase 6.6, track 4.7)
LEG_W = 0.8                      # leg section (heavy red box section)
LEG_BOTTOM = 2.2                 # steer housing meets the leg here
TOP_UNDER = 6.4                  # underside of the top beams = clear height
TOP_OVER = 7.2                   # top of the top beams
TYRE_R, TYRE_W, TYRE_GAP = 0.95, 0.72, 0.0   # one large single tyre per corner (TYRE_GAP = offset between tyres, 0 = single)
AXLE_Z = TYRE_R
HOIST_TRAVEL = 3.1               # lowest attach plane: 6.0 - 3.1 = 2.9 m, the top of a 40 ft high-cube box standing on the ground (2.896)
ATTACH_Z = 6.0                   # twist-lock plane at rest (raised)
SPREADER_FLOAT = 0.35
TWIST_DEG = 90
FRAME_HALF_LEN = 4.1
SILL_Z0, SILL_Z1 = 2.2, 3.15     # chassis sill between the legs and over the wheels: wordmarks, hazard end plates
CORNERS = (('fl', 1, 1), ('fr', 1, -1), ('rl', -1, 1), ('rr', -1, -1))  # name, x sign, y sign

SPREADER_HALF_X = 6.0                # end beam centres at 40 ft
SPREADER_HOUSING_HALF = 2.5          # [A] centre housing half length: shorter than a 20 ft box, so the end beams clear it when retracted
SPREADER_STROKE = (11.985 - 5.853) / 2   # [V] ISO 1161 casting spacing, 40 ft less 20 ft, per end
SPREADER_TUBE = 3.8                  # [A] telescopic tube length per end; it stays inside the housing at both ends of the stroke
TELESCOPES = (('fore', 1), ('aft', -1))   # sliding spreader ends: name, x sign (front = +X)

# ---- swatch atlas ----------------------------------------------------------
ATLAS = 1024
CELL = 128
SWATCHES = {
    'red': '#c1121a', 'red_dark': '#8d0d13', 'steel': '#8b9198', 'dark': '#2b2e33', 'rubber': '#18181a',
    'glass': '#7fa6bb', 'white': '#f1f1ef', 'yellow': '#f2b705', 'orange': '#e8641b', 'grey': '#b9bdc2',
    'black': '#0d0d0e', 'amber': '#ffb43a', 'lens_red': '#d11818', 'zinc': '#a8adb3', 'seat': '#3a3d44', 'rope': '#4a4d52',
    'tint': '#2b3c45', 'lamp': '#f4f1e6', 'beacon': '#ff9a1f', 'screen': '#16384a', 'vest': '#e6e13a', 'skin': '#b98a6c', 'grating': '#6d7378',
}
SWATCH_COLS = 8                # 8 columns of 128 px cells from the top-left, above the regions
ATLAS_SPEC = Atlas(ATLAS, CELL, SWATCHES, {}, SWATCH_COLS)
SWATCH_ORDER = list(SWATCHES)
# Surface per swatch: (roughness, metalness). Everything else, wide regions included, is `SURFACE_DEFAULT` (gloss paint).
SURFACE_DEFAULT = (0.42, 0.0)
SURFACE = {
    'steel': (0.45, 0.7), 'zinc': (0.5, 0.75), 'grating': (0.7, 0.5), 'dark': (0.6, 0.1), 'rubber': (0.93, 0.0), 'black': (0.9, 0.0),
    'glass': (0.06, 0.0), 'tint': (0.06, 0.0), 'lamp': (0.12, 0.0), 'beacon': (0.2, 0.0), 'amber': (0.2, 0.0), 'lens_red': (0.2, 0.0),
    'screen': (0.15, 0.0), 'seat': (0.85, 0.0), 'rope': (0.6, 0.4), 'vest': (0.9, 0.0), 'skin': (0.7, 0.0), 'grey': (0.6, 0.0),
}
# Lit lenses: the emitted colour per swatch (kept low, so they read as lamps by day and do not glare at night).
EMISSIVE = {'lamp': '#c9c2ae', 'beacon': '#c86a10', 'amber': '#7a4a08', 'lens_red': '#7a0808', 'screen': '#1d4c63'}
# Wide regions (pixel rect x0, y0, x1, y1; origin top-left) below the swatch grid.
REGIONS = {
    'hazard': (0, 512, 512, 640),       # white diagonal stripes on red
    'wordmark': (0, 640, 1024, 768),    # KALMAR (white on red)
    'livery': (0, 768, 512, 896),       # TTI ALGECIRAS (white on red), text only: no logo artwork
    'plate': (512, 512, 1024, 640),     # small spec plate (dark, light text)
}
ATLAS_SPEC.regions = REGIONS

# Fleet-number plates ("SHC nn", white on dark): a second 1024 px texture, 8 x 15 tiles of 128 x 64 px, one per SHC id
# 1..120 (the setup dialog allows up to 120 SHCs). The GLB authors the plate quads for tile 0; the renderer offsets the
# UVs of its own copy of the `shc_plate` material per SHC (see shcAssets.ts).
PLATE_ATLAS = 1024
PLATE_COLS, PLATE_ROWS = 8, 15
PLATE_TILE_W, PLATE_TILE_H = 128, 64
PLATE_FIRST, PLATE_COUNT = 1, 120
PLATE_INSET = 2
PLATE_SPEC = Atlas(PLATE_ATLAS, 128, {}, {'tile0': (PLATE_INSET, PLATE_INSET, PLATE_TILE_W - PLATE_INSET, PLATE_TILE_H - PLATE_INSET)})


def swatch_uv(name):
    return ATLAS_SPEC.swatch_uv(name)


def region_uv(name):
    return ATLAS_SPEC.region_uv(name)


# ---- geometry helpers ------------------------------------------------------
class Part(_Part):
    """The shared Part vocabulary bound to the SHC atlas."""

    def __init__(self):
        super().__init__(ATLAS_SPEC)



# ---- parts -----------------------------------------------------------------
RIM_R = 0.5                      # rim lip radius: a wide earthmover tyre with a deep sidewall
WHEEL_NUTS = 10


def tyre(p, segs, rows):
    """The smooth tyre body: sidewall, shoulder and tread band. `rows` picks how finely the section is drawn."""
    w, r = TYRE_W / 2, TYRE_R
    half = [(RIM_R, w - 0.05), (RIM_R + 0.05, w - 0.01), (0.7, w), (r - 0.1, w - 0.02), (r - 0.025, w - 0.09), (r, w - 0.17)]
    if rows < 2:
        half = [half[0], half[2], half[4], half[5]]
    p.lathe((0, 0, 0), 'y', [(rho, -h) for rho, h in half] + [(rho, h) for rho, h in reversed(half)], segs, 'rubber', (0.2, -1))


def rim(p, sgn, segs, nuts):
    """One dished white wheel face with its hub; `nuts` wheel nuts."""
    w = TYRE_W / 2
    face = 'a+' if sgn > 0 else 'a-'
    p.lathe((0, 0, 0), 'y', [(RIM_R + 0.01, sgn * (w - 0.055)), (RIM_R - 0.02, sgn * (w - 0.035)), (RIM_R - 0.05, sgn * (w - 0.06)),
                             (RIM_R - 0.08, sgn * (w - 0.17)), (0.26, sgn * (w - 0.2)), (0.19, sgn * (w - 0.12))], segs, 'white', (0.3, sgn))
    p.revolve((0, 0, 0), 'y', [(0.19, sgn * (w - 0.14), 'r', 'steel'), (0.17, sgn * (w - 0.02), face, 'steel'), (0.0, sgn * (w - 0.02), face, 'steel')], 12, lambda k, e: 'steel')
    for i in range(nuts):
        a = i * 2 * math.pi / nuts
        c = (0.32 * math.cos(a), sgn * (w - 0.165), 0.32 * math.sin(a))
        p.cbox(c, (0.05, 0.05, 0.05), 'zinc', ('+x', '-x', '+z', '-z', '+y' if sgn > 0 else '-y'))


def wheel_mesh(detail):
    """One large single tyre on a dished white rim, centred on the axle origin (rolls about Blender Y)."""
    p = Part()
    tyre(p, {0: 36, 1: 20}[detail], 2 - detail)
    if detail == 0:
        w, r = TYRE_W / 2, TYRE_R
        for i in range(24):          # tread: dark grooves across each half of the band, staggered
            for side in (-1, 1):
                a = (i + (0.5 if side > 0 else 0.0)) * 2 * math.pi / 24
                c, s_ = math.cos(a), math.sin(a)
                ca, sa = 0.035 * -s_, 0.035 * c
                q = 1.004 * r
                y0, y1 = side * 0.02, side * (w - 0.15)
                p.m.quad([(q * c - ca, y0, q * s_ - sa), (q * c + ca, y0, q * s_ + sa), (q * c + ca, y1, q * s_ + sa), (q * c - ca, y1, q * s_ - sa)],
                         [ATLAS_SPEC.swatch_uv('black')] * 4, outward=(c, 0, s_))
    for sgn in (-1, 1):
        rim(p, sgn, 28 if detail == 0 else 14, 8 if detail == 0 else 0)
    return p


def steer_mesh(detail):
    """Steering knuckle and fork around the single wheel; origin on the steer axis at axle height."""
    p = Part()
    fork_y = TYRE_W / 2 + 0.07
    top = 1.76 - AXLE_Z
    for sy in (-1, 1):   # tapered fork legs, narrow at the axle so the wheel face shows
        p.prism([(-0.34, top), (-0.34, top - 0.25), (-0.17, 0.1), (-0.17, -0.12), (-0.09, -0.2), (0.09, -0.2), (0.17, -0.12), (0.17, 0.1), (0.34, top - 0.25), (0.34, top)],
                sy * fork_y - 0.06, sy * fork_y + 0.06, 'red')
    if detail == 0:
        p.soft_box((-0.5, -fork_y - 0.12, 1.75 - AXLE_Z), (0.5, fork_y + 0.12, 2.12 - AXLE_Z), 'red', 0.05)
        p.revolve((0, 0, 2.1 - AXLE_Z), 'z', [(0.42, 0.0, 'r', 'steel'), (0.42, 0.11, 'a+', 'steel'), (0.3, 0.11, 'a+', 'steel')], 20, lambda k, e: 'steel')   # slewing ring
        for sy in (-1, 1):       # axle caps on the fork
            face = 'a+' if sy > 0 else 'a-'
            p.revolve((0, 0, 0), 'y', [(0.12, sy * (fork_y + 0.05), 'r', 'dark'), (0.12, sy * (fork_y + 0.1), face, 'dark'), (0.0, sy * (fork_y + 0.1), face, 'dark')], 10, lambda k, e: 'dark')
        p.beam((-0.45, -fork_y + 0.1, 1.68 - AXLE_Z), (-0.45, fork_y - 0.1, 1.68 - AXLE_Z), 0.1, 0.1, 'zinc')   # steering cylinder
    else:
        p.box((-0.5, -fork_y - 0.12, 1.75 - AXLE_Z), (0.5, fork_y + 0.12, 2.2 - AXLE_Z), 'red')
    return p


# Livery panel on the front end beam: over the -Y half so it clears the cab (+Y half), as on the TTI SHCs.
PANEL_X0, PANEL_X1 = LEG_X - 0.2, LEG_X + 0.45
PANEL_Y0, PANEL_Y1 = -3.0, 0.5
PANEL_H = 0.85
# Cab block (x0, x1, y0, y1, floor z): elevated, offset to the +Y side at the front, overhanging the front leg.
CAB = (2.1, 4.5, 0.9, 3.25, TOP_OVER + 0.1)
CAB_H = 1.95
CAB_RAKE = 0.3                   # the front screen leans out by this much from floor to roof
EDGE = 0.06                      # chamfer of the welded box sections


def cab_shell(p, detail, glass=None):
    """The operator's cab: white skirt and roof, dark posts, tinted glazing, the front screen leaning out over the box.
    `glass`: a separate Part for see-through panes (hero body); without it the panes are opaque tinted glass."""
    x0, x1, y0, y1, z0 = CAB
    ch = CAB_H
    sides = (  # name, floor corners, head corners, outward, skirt height, panes
        ('front', (x1 - CAB_RAKE, y0), (x1 - CAB_RAKE, y1), (x1, y0), (x1, y1), (1, 0, 0), 0.2, 2),
        ('rear', (x0, y1), (x0, y0), (x0, y1), (x0, y0), (-1, 0, 0), 0.7, 1),
        ('left', (x1 - CAB_RAKE, y1), (x0, y1), (x1, y1), (x0, y1), (0, 1, 0), 0.5, 2),
        ('right', (x0, y0), (x1 - CAB_RAKE, y0), (x0, y0), (x1, y0), (0, -1, 0), 0.5, 2),
    )

    def at(side, u, z, off=0.0):
        """A point of a side: u across (0..1), z above the floor, `off` outward."""
        _, a0, b0, a1, b1, n, _, _ = side
        t = z / ch
        a = [a0[i] + (a1[i] - a0[i]) * t for i in (0, 1)]
        b = [b0[i] + (b1[i] - b0[i]) * t for i in (0, 1)]
        return (a[0] + (b[0] - a[0]) * u + n[0] * off, a[1] + (b[1] - a[1]) * u + n[1] * off, z0 + z)

    def pane(part, side, u0, u1, za, zb, swatch, off=0.0):
        uv = ATLAS_SPEC.swatch_uv(swatch)
        part.m.quad([at(side, u0, za, off), at(side, u1, za, off), at(side, u1, zb, off), at(side, u0, zb, off)], [uv] * 4, outward=side[5])
    for side in sides:
        skirt, panes = side[6], side[7]
        pane(p, side, 0, 1, 0, skirt, 'white', 0.02)
        pane(glass or p, side, 0, 1, skirt, ch, 'tint', -0.01)
        if detail < 2:
            pane(p, side, 0, 1, ch - 0.14, ch, 'dark', 0.02)            # header over the glass
        if detail == 0:
            p.beam(at(side, 0, 0), at(side, 0, ch), 0.1, 0.1, 'dark')   # corner post
            p.beam(at(side, 0, skirt), at(side, 1, skirt), 0.06, 0.06, 'dark')
            for k in range(1, panes):
                p.beam(at(side, k / panes, skirt), at(side, k / panes, ch), 0.05, 0.05, 'dark')
    if detail == 2:
        p.box((x0 - 0.12, y0 - 0.12, z0 + ch), (x1 + 0.12, y1 + 0.12, z0 + ch + 0.14), 'white')
        return
    if detail == 1:
        p.box((x0 - 0.15, y0 - 0.15, z0 + ch), (x1 + 0.15, y1 + 0.15, z0 + ch + 0.12), 'white')
        return
    p.soft_box((x0 - 0.15, y0 - 0.15, z0 + ch), (x1 + 0.15, y1 + 0.15, z0 + ch + 0.16), 'white', 0.05)
    p.soft_box((x0 - 0.05, y0 - 0.05, z0 - 0.2), (x1 - CAB_RAKE + 0.1, y1 + 0.05, z0), 'dark', 0.03)                     # floor pan
    left = sides[2]
    p.beam(at(left, 0.56, 0.75, 0.08), at(left, 0.56, 1.25, 0.08), 0.035, 0.035, 'zinc')                                 # door handle
    p.soft_box((x0 + 0.25, y0 + 0.35, z0 + ch + 0.16), (x0 + 1.15, y1 - 0.35, z0 + ch + 0.36), 'grey', 0.04)             # air-conditioning unit
    for k in range(4):                                                                                                    # work lights along the front of the roof
        y = y0 + 0.2 + k * (y1 - y0 - 0.4) / 3
        p.box((x1 - 0.08, y - 0.13, z0 + ch + 0.17), (x1 + 0.08, y + 0.13, z0 + ch + 0.33), 'dark')
        p.lens((x1 + 0.085, y, z0 + ch + 0.25), (0.01, 0.21, 0.12), 'lamp', 'x', 1)
    for y, s in ((y1, 1), (y0, -1)):                                                                                      # mirrors on arms
        p.beam((x1 + 0.02, y, z0 + ch - 0.12), (x1 + 0.3, y + s * 0.34, z0 + ch - 0.25), 0.04, 0.04, 'dark')
        p.soft_box((x1 + 0.28, y + s * 0.24, z0 + ch - 0.75), (x1 + 0.36, y + s * 0.46, z0 + ch - 0.25), 'dark', 0.02)
    beacon(p, x0 + 0.1, y1 - 0.15, z0 + ch + 0.16)


def beacon(p, x, y, z):
    """An amber warning beacon on a dark base."""
    p.revolve((x, y, z), 'z', [(0.1, 0.0, 'r', 'dark'), (0.1, 0.06, 'a+', 'dark'), (0.0, 0.06, 'a+', 'dark')], 10, lambda k, e: 'dark')
    p.lathe((x, y, z), 'z', [(0.085, 0.05), (0.08, 0.17), (0.05, 0.22), (0.005, 0.235)], 12, 'beacon', (1, 0))


def floodlight(p, x, y, z, sx, sy):
    """A work light under a beam end, tipped down and out along X (sx)."""
    p.beam((x, y, z), (x, y, z - 0.12), 0.05, 0.05, 'dark')
    a, b = (x - sx * 0.08, y, z - 0.18), (x + sx * 0.1, y, z - 0.25)
    p.beam(a, b, 0.3, 0.2, 'dark')
    c = (x + sx * 0.105, y, z - 0.252)
    n = (sx * 0.93, 0, -0.36)
    u = (0.36, 0, sx * 0.93)
    uv = ATLAS_SPEC.swatch_uv('lamp')
    p.m.quad([tuple(c[i] + n[i] * 0.004 + (0, dy, 0)[i] + u[i] * dz for i in range(3)) for dy, dz in ((-0.12, -0.075), (0.12, -0.075), (0.12, 0.075), (-0.12, 0.075))],
             [uv] * 4, outward=n)


def _side_decal(p, sy, xc, zc, w, h, region):
    """A wide decal on the outer face of a side member (y = sy * (LEG_Y + LEG_W / 2)), reading left to right from outside."""
    yb = sy * (LEG_Y + LEG_W / 2)
    p.plate((xc + sy * w / 2, yb, zc - h / 2), (-sy, 0, 0), (0, 0, 1), w, h, region, normal=(0, sy, 0))


def frame_decals(p):
    """Flat textured parts of the frame (main atlas): hazard stripes, KALMAR and TTI ALGECIRAS wordmarks."""
    LW = LEG_W / 2
    for _, sx, sy in CORNERS:
        cx, cy = sx * LEG_X, sy * LEG_Y
        z0 = SILL_Z1 + 0.05
        half = LW - EDGE         # the flat of the face, inside the rounded edges; square cells keep the stripes at 45 degrees
        for k in range(2):
            z = z0 + k * 2 * half
            p.plate((cx + sy * half, cy + sy * LW, z), (-sy, 0, 0), (0, 0, 1), 2 * half, 2 * half, 'hazard', normal=(0, sy, 0), cell=(k, 4))
            p.plate((cx + sx * LW, cy - sx * half, z), (0, sx, 0), (0, 0, 1), 2 * half, 2 * half, 'hazard', normal=(sx, 0, 0), cell=(k, 4))
    for sx in (-1, 1):  # hazard end plates on the chassis sills (end faces)
        for sy in (-1, 1):
            xe = sx * FRAME_HALF_LEN
            w, h = LW - EDGE, SILL_Z1 - SILL_Z0 - 2 * EDGE
            p.plate((xe, sy * LEG_Y - sx * w, SILL_Z0 + EDGE), (0, sx, 0), (0, 0, 1), 2 * w, h, 'hazard', normal=(sx, 0, 0), cell=(0 if sy > 0 else 1, 4))
    for sy in (-1, 1):  # sill wordmarks: KALMAR to the rear, TTI ALGECIRAS amidships
        zc = (SILL_Z0 + SILL_Z1) / 2
        _side_decal(p, sy, -2.35, zc, 2.4, 0.3, 'wordmark')
        _side_decal(p, sy, -0.15, zc, 2.0, 0.5, 'livery')
    # livery panel face (front, +X) and small KALMAR plates on the end beams
    p.plate((PANEL_X1, PANEL_Y0 + 0.1, TOP_OVER + 0.14), (0, 1, 0), (0, 0, 1), 2.2, 0.55, 'livery', normal=(1, 0, 0))
    p.plate((-LEG_X - LW, 1.2, 6.55), (0, -1, 0), (0, 0, 1), 1.6, 0.2, 'wordmark', normal=(-1, 0, 0))
    p.plate((LEG_X + LW, -1.6, 6.55), (0, 1, 0), (0, 0, 1), 1.6, 0.2, 'wordmark', normal=(1, 0, 0))


def plates_mesh():
    """The fleet-number plates ("SHC nn", tile 0 of the plate atlas; the renderer picks the tile per SHC): front panel, sills, top beams, rear."""
    p = _Part(PLATE_SPEC)
    LW = LEG_W / 2
    pw, ph = 1.0, 0.5
    # front livery panel, beside the TTI ALGECIRAS text (seen from the front, -Y is on the right)
    p.plate((PANEL_X1, PANEL_Y0 + 2.4, TOP_OVER + 0.14), (0, 1, 0), (0, 0, 1), pw, ph, 'tile0', normal=(1, 0, 0))
    # rear end beam
    p.plate((-LEG_X - LW, 0.5 + pw, 6.55), (0, -1, 0), (0, 0, 1), pw, 0.4, 'tile0', normal=(-1, 0, 0))
    for sy in (-1, 1):
        _side_decal(p, sy, 2.0, (SILL_Z0 + SILL_Z1) / 2, pw, ph, 'tile0')   # sill, ahead of the TTI ALGECIRAS text
        _side_decal(p, sy, -2.6, 6.8, pw, ph, 'tile0')                       # top beam
    return p


def frame_mesh(detail, glass=None):
    """The static welded gantry: everything that does not move. `glass` receives the cab's panes (see `cab_shell`)."""
    p = Part()
    LW = LEG_W / 2

    def section(lo, hi, swatch, segs=1, r=EDGE, ends=True):
        """A welded box section: rounded edges near the camera, a plain box at LOD1."""
        if detail == 0:
            p.soft_box(lo, hi, swatch, r, segs, ends)
        else:
            p.box(lo, hi, swatch)
    for _, sx, sy in CORNERS:
        cx, cy = sx * LEG_X, sy * LEG_Y
        section((cx - LW, cy - LW, SILL_Z1), (cx + LW, cy + LW, TOP_UNDER), 'red', 5, ends=False)
        if detail == 0:
            p.soft_box((cx - LW - 0.04, cy - LW - 0.04, TOP_UNDER - 0.16), (cx + LW + 0.04, cy + LW + 0.04, TOP_UNDER - 0.06), 'red', 0.03)   # head flange
            iy = -sy
            p.box((cx - 0.1, cy + iy * (LW + 0.03) - 0.04, 4.0), (cx + 0.1, cy + iy * (LW + 0.03) + 0.04, TOP_UNDER), 'steel')   # hoist guide rail
            for dx in (0.2, 0.27):    # hydraulic lines down the inner face
                p.beam((cx - sx * dx, cy + iy * (LW + 0.04), TOP_UNDER - 0.2), (cx - sx * dx, cy + iy * (LW + 0.04), SILL_Z1 + 0.1), 0.04, 0.04, 'black')
    for sy in (-1, 1):
        # chassis sills: a deep red beam over the wheels, longer than the leg base
        section((-FRAME_HALF_LEN, sy * LEG_Y - LW, SILL_Z0), (FRAME_HALF_LEN, sy * LEG_Y + LW, SILL_Z1), 'red', 8)
        # top side beams
        section((-FRAME_HALF_LEN, sy * LEG_Y - LW, TOP_UNDER), (FRAME_HALF_LEN, sy * LEG_Y + LW, TOP_OVER), 'red', 8)
    for sx in (-1, 1):
        section((sx * LEG_X - LW, -LEG_Y + LW, TOP_UNDER), (sx * LEG_X + LW, LEG_Y - LW, TOP_OVER), 'red', 4, ends=False)
    p.box((-1.6, -LEG_Y + LW, TOP_OVER - 0.5), (1.6, LEG_Y - LW, TOP_OVER), 'red_dark')   # bridge for the engine and hoist machinery
    for sy in (-1, 1):   # X bracing in the side frames, between the sill and the top beam
        for s in (-1, 1):
            p.beam((-s * (LEG_X - LW), sy * LEG_Y, SILL_Z1), (s * (LEG_X - LW), sy * LEG_Y, TOP_UNDER), 0.24, 0.24, 'red')
        if detail == 0:
            p.soft_box((-0.35, sy * LEG_Y - 0.14, (SILL_Z1 + TOP_UNDER) / 2 - 0.3), (0.35, sy * LEG_Y + 0.14, (SILL_Z1 + TOP_UNDER) / 2 + 0.3), 'red', 0.04)   # brace node
    # livery panel: a red box standing on the front end beam, over the -Y half
    section((PANEL_X0, PANEL_Y0, TOP_OVER), (PANEL_X1, PANEL_Y1, TOP_OVER + PANEL_H), 'red')
    frame_decals(p)
    cab_shell(p, detail, glass)
    e = TOP_OVER
    if detail == 0:
        for _, sx, sy in CORNERS:   # triangular gusset plates at the leg heads
            cx, cy = sx * LEG_X, sy * LEG_Y
            xi = cx - sx * LW
            p.prism([(xi, TOP_UNDER), (xi - sx * 0.6, TOP_UNDER), (xi, TOP_UNDER - 0.8)], cy - 0.2, cy + 0.2, 'red')
        engine_deck(p)
        walkways(p)
        ladders(p)
        # fuel tank, battery box and hydraulic reservoir on the -Y side, above the sill
        yo = -LEG_Y - LW
        p.soft_box((-1.6, yo - 0.85, 3.3), (0.6, yo + 0.05, 4.4), 'red', 0.08)
        for x in (-1.1, 0.1):
            p.box((x - 0.05, yo - 0.87, 3.28), (x + 0.05, yo, 4.42), 'dark', ('-y', '+z', '-z', '+x', '-x'))   # tank straps
        p.revolve((-0.5, yo - 0.45, 4.4), 'z', [(0.1, 0.0, 'r', 'dark'), (0.1, 0.09, 'a+', 'dark'), (0.0, 0.09, 'a+', 'dark')], 10, lambda k, e_: 'dark')   # filler cap
        p.soft_box((1.0, yo - 0.5, 3.4), (2.2, yo + 0.05, 4.2), 'dark', 0.04)
        p.box((1.55, yo - 0.52, 3.72), (1.65, yo - 0.5, 3.88), 'zinc', ('-y', '+z', '-z', '+x', '-x'))
        # lights: amber at the front, red at the rear, work lights under the top beam ends, beacons at two corners
        for sy in (-1, 1):
            p.lens((LEG_X + LW + 0.01, sy * 1.5, TOP_UNDER + 0.4), (0.03, 0.4, 0.2), 'amber', 'x', 1)
            p.lens((-LEG_X - LW - 0.01, sy * 1.5, TOP_UNDER + 0.4), (0.03, 0.4, 0.2), 'lens_red', 'x', -1)
            for sx in (-1, 1):
                floodlight(p, sx * (FRAME_HALF_LEN + 0.1), sy * (LEG_Y - 0.1), TOP_UNDER - 0.3, sx, sy)
        beacon(p, -FRAME_HALF_LEN + 0.2, LEG_Y + 0.1, e)
        beacon(p, -FRAME_HALF_LEN + 0.2, -LEG_Y - 0.1, e)
        for sx in (-1, 1):       # bumper rails across both ends
            p.soft_box((sx * FRAME_HALF_LEN - (0.1 if sx > 0 else 0.05), -LEG_Y - LW, TOP_UNDER - 0.35), (sx * FRAME_HALF_LEN + (0.05 if sx > 0 else 0.1), LEG_Y + LW, TOP_UNDER), 'dark', 0.03)
            xf = sx * (FRAME_HALF_LEN + 0.05)
            for i in range(0, 12, 2):   # warning bands
                y0 = -LEG_Y - LW + 0.04 + i * (2 * (LEG_Y + LW) - 0.08) / 12
                p.box((xf, y0, TOP_UNDER - 0.31), (xf + sx * 0.006, y0 + (2 * (LEG_Y + LW) - 0.08) / 12, TOP_UNDER - 0.04), 'yellow', ('+x' if sx > 0 else '-x',))
    else:
        # LOD1 details that survive: engine block, stack, rails and tank as boxes
        p.box((-3.7, -1.6, e), (0.5, 1.6, e + 1.34), 'red')
        for sy in (-1, 1):
            p.box((-3.3, sy * 1.6, e + 0.3), (-0.4, sy * 1.62, e + 1.05), 'dark', ('+y' if sy > 0 else '-y',))
        p.box((0.7, -1.3, e), (2.5, 1.3, e + 0.9), 'red_dark')
        p.box((-3.26, 0.74, e + 1.3), (-2.94, 1.06, e + 2.7), 'dark')
        for sy in (-1, 1):
            y0, yr = sy * (LEG_Y + LW), sy * (LEG_Y + LW + 0.55)
            p.box((-FRAME_HALF_LEN, y0, e - 0.08), (FRAME_HALF_LEN, yr, e), 'grating')
            for z in (0.5, 1.05):
                p.box((-FRAME_HALF_LEN, yr - 0.025, e + z - 0.05), (FRAME_HALF_LEN, yr + 0.025, e + z), 'dark', ('+y', '-y', '+z'))
            for i in range(5):
                x = -FRAME_HALF_LEN + 0.1 + i * 2.0
                p.box((x - 0.03, yr - 0.03, e), (x + 0.03, yr + 0.03, e + 1.05), 'dark', ('+x', '-x', '+y', '-y'))
        p.box((-1.6, -LEG_Y - LW - 0.85, 3.3), (0.6, -LEG_Y - LW, 4.4), 'red')
        for sx in (-1, 1):
            p.box((sx * FRAME_HALF_LEN - 0.05, -LEG_Y - LW, TOP_UNDER - 0.35), (sx * FRAME_HALF_LEN + 0.05, LEG_Y + LW, TOP_UNDER), 'dark')
    return p


def engine_deck(p):
    """Engine housing, radiator fan, exhaust, intake and the hoist winch above the tunnel."""
    e = TOP_OVER
    p.soft_box((-3.7, -1.6, e - 0.02), (0.5, 1.6, e + 1.25), 'red', 0.07)
    p.soft_box((-3.76, -1.66, e + 1.25), (0.56, 1.66, e + 1.34), 'red_dark', 0.03)
    for sy in (-1, 1):
        f = '+y' if sy > 0 else '-y'
        for x0, x1 in ((-3.45, -2.15), (-2.0, -0.7)):   # two louvred doors a side
            p.box((x0, sy * 1.6, e + 0.18), (x1, sy * 1.615, e + 1.12), 'black', (f,))
            for k in range(7):                          # slats lean out at the foot
                z = e + 0.24 + k * 0.125
                uv = ATLAS_SPEC.swatch_uv('red')
                p.m.quad([(x0 + 0.05, sy * 1.655, z), (x1 - 0.05, sy * 1.655, z), (x1 - 0.05, sy * 1.612, z + 0.1), (x0 + 0.05, sy * 1.612, z + 0.1)], [uv] * 4, outward=(0, sy, 0.3))
        p.box((-0.55, sy * 1.6, e + 0.18), (0.3, sy * 1.62, e + 1.12), 'red_dark', (f, '+x', '-x', '+z'))   # service door
        p.box((0.12, sy * 1.62, e + 0.6), (0.2, sy * 1.65, e + 0.76), 'zinc', (f, '+x', '-x', '+z', '-z'))
    # radiator fan in the roof
    p.revolve((-1.0, 0.0, e + 1.34), 'z', [(0.62, 0.0, 'r', 'dark'), (0.62, 0.12, 'a+', 'dark'), (0.54, 0.12, 'ri', 'dark'), (0.54, 0.02, 'a+', 'black'), (0.0, 0.02, 'a+', 'black')], 20,
              lambda k, i: 'black' if i >= 3 else 'dark')
    for k in range(3):
        a = k * math.pi / 3
        c, s_ = 0.56 * math.cos(a), 0.56 * math.sin(a)
        p.beam((-1.0 - c, -s_, e + 1.44), (-1.0 + c, s_, e + 1.44), 0.03, 0.03, 'zinc')
    p.soft_box((-3.6, -1.2, e + 1.32), (-2.6, 0.0, e + 1.7), 'dark', 0.05)     # air intake
    # silencer, stack and rain cap
    p.lathe((-3.1, 0.9, e + 1.34), 'z', [(0.22, 0.0), (0.24, 0.06), (0.24, 0.66), (0.15, 0.76), (0.12, 0.8), (0.12, 1.4)], 14, 'steel', (1, 0))
    p.revolve((-3.1, 0.9, e + 2.74), 'z', [(0.17, 0.0, 'r', 'dark'), (0.17, 0.08, 'a+', 'dark'), (0.0, 0.08, 'a+', 'dark')], 12, lambda k, e_: 'dark')
    # hoist winch: gearbox, rope drum between two cheeks, sheaves
    p.soft_box((0.7, -1.3, e - 0.02), (1.35, 1.3, e + 0.9), 'red_dark', 0.05)
    p.revolve((1.95, 0.0, e + 0.5), 'y', [(0.36, -1.05, 'r', 'rope'), (0.36, 1.05, 'a+', 'rope')], 18, lambda k, e_: 'rope')
    for sy in (-1, 1):
        p.revolve((1.95, sy * 1.08, e + 0.5), 'y', [(0.0, -0.04, 'a-', 'red'), (0.46, -0.04, 'r', 'red'), (0.46, 0.04, 'a+', 'red'), (0.0, 0.04, 'a+', 'red')], 18, lambda k, e_: 'red')
        p.box((1.7, sy * 1.2 - 0.06, e), (2.2, sy * 1.2 + 0.06, e + 0.55), 'red_dark')


def walkways(p):
    """Grating walkways with kick plates and black handrails along both top beams."""
    LW = LEG_W / 2
    e = TOP_OVER
    for sy in (-1, 1):
        y0, yr = sy * (LEG_Y + LW), sy * (LEG_Y + LW + 0.55)
        p.box((-FRAME_HALF_LEN, y0, e - 0.06), (FRAME_HALF_LEN, yr, e), 'grating')
        p.box((-FRAME_HALF_LEN, yr - 0.015, e - 0.08), (FRAME_HALF_LEN, yr + 0.015, e + 0.12), 'zinc')   # kick plate
        for i in range(9):
            x = -FRAME_HALF_LEN + 0.1 + i * 0.9875
            p.box((x - 0.022, yr - 0.022, e), (x + 0.022, yr + 0.022, e + 1.05), 'dark', ('+x', '-x', '+y', '-y'))
            if i % 2 == 0:
                p.beam((x, y0, e - 0.42), (x, yr, e - 0.06), 0.05, 0.05, 'red')     # bracket
        for z in (e + 0.55, e + 1.05):
            p.box((-FRAME_HALF_LEN, yr - 0.025, z - 0.025), (FRAME_HALF_LEN, yr + 0.025, z + 0.025), 'dark')
        for x in (-FRAME_HALF_LEN + 0.03,):   # end rail
            for z in (e + 0.55, e + 1.05):
                p.box((x - 0.022, y0, z - 0.022), (x + 0.022, yr, z + 0.022), 'dark')


def ladders(p):
    """Caged cab ladder on the front +Y leg and a plain service ladder on the rear -Y leg."""
    LW = LEG_W / 2
    for lx, sy, cage in ((LEG_X + 0.15, 1, True), (-LEG_X, -1, False)):
        ly = sy * (LEG_Y + LW + 0.14)
        for dx in (-0.22, 0.22):
            p.box((lx + dx - 0.025, ly - 0.025, 1.9), (lx + dx + 0.025, ly + 0.025, TOP_OVER + (0.05 if cage else 1.0)), 'dark', ('+x', '-x', '+y', '-y'))
            for z in (3.6, 5.8):
                p.box((lx + dx - 0.02, sy * (LEG_Y + LW), z), (lx + dx + 0.02, ly, z + 0.05), 'dark', ('+x', '-x', '+z', '-z'))   # stand-offs
        for i in range(19):
            z = 2.05 + i * 0.28
            p.box((lx - 0.22, ly - 0.016, z - 0.016), (lx + 0.22, ly + 0.016, z + 0.016), 'zinc', ('+y', '-y', '+z', '-z'))
        if not cage:
            continue
        hoop = [(-0.22, 0.0), (-0.38, 0.22), (-0.27, 0.46), (0.0, 0.54), (0.27, 0.46), (0.38, 0.22), (0.22, 0.0)]
        for z in (4.3, 5.1, 5.9, 6.7):
            for (xa, ya), (xb, yb) in zip(hoop, hoop[1:]):
                p.beam((lx + xa, ly + ya, z), (lx + xb, ly + yb, z), 0.02, 0.05, 'dark')
        for x, y in hoop[1:-1]:
            p.box((lx + x - 0.015, ly + y - 0.01, 4.3), (lx + x + 0.015, ly + y + 0.01, 6.75), 'dark', ('+x', '-x', '+y', '-y'))
        p.box((lx - 0.4, ly - 0.45, TOP_OVER - 0.05), (lx + 0.4, ly + 0.15, TOP_OVER + 0.03), 'grating')   # landing at the ladder head


def hoist_mesh(detail):
    """Lifting frame sliding on the leg guides; origin on the attach plane at the centre."""
    p = Part()
    z0 = 0.5  # frame bottom above the attach plane
    for sy in (-1, 1):
        lo, hi = (-3.0, sy * 1.8 - 0.14, z0), (3.0, sy * 1.8 + 0.14, z0 + 0.45)
        p.soft_box(lo, hi, 'red', 0.03, 3) if detail == 0 else p.box(lo, hi, 'red')
    for sx in (-1, 1):
        p.box((sx * 1.5 - 0.2, -1.8, z0), (sx * 1.5 + 0.2, 1.8, z0 + 0.4), 'red')
    if detail == 0:
        for sx in (-1, 1):
            for sy in (-1, 1):
                p.box((sx * 3.0 - 0.15 - (0.0 if sx > 0 else 0.0), sy * 1.8 - 0.2, z0 - 0.05), (sx * 3.0 + 0.15, sy * 1.8 + 0.2, z0 + 0.5), 'dark')  # guide shoes
                p.beam((sx * 1.5, sy * 0.6, 0.45), (sx * 1.5, sy * 0.6, z0), 0.1, 0.1, 'rope')  # hanger rods
        for sx in (-1, 1):  # hoist ropes up to the sheaves (stubs, they travel with the frame)
            p.beam((sx * 1.5, 0.0, z0 + 0.4), (sx * 1.5, 0.0, z0 + 0.9), 0.06, 0.06, 'rope')
    return p


def _spreader_housing(p, detail):
    """The fixed middle of the spreader: centre housing with its collars, holes, junction box and spec plate."""
    hh = SPREADER_HOUSING_HALF
    p.box((-hh, -0.9, 0.2), (hh, 0.9, 0.7), 'red')                                     # centre telescopic housing
    if detail == 0:
        for sy in (-1, 1):
            for sx in (-1, 1):
                p.box((sx * hh - 0.06, sy * 0.5 - 0.16, 0.24), (sx * hh + 0.06, sy * 0.5 + 0.16, 0.56), 'dark')  # tube collars
            for x in (-1.2, 0.0, 1.2):  # lightening holes through the housing sides
                p.box((x - 0.2, sy * 0.9 - (0.0 if sy > 0 else 0.02), 0.32), (x + 0.2, sy * 0.9 + (0.02 if sy > 0 else 0.0), 0.58), 'dark', ('+y' if sy > 0 else '-y',))
        p.box((-0.6, -0.5, 0.7), (0.6, 0.5, 1.0), 'dark')                                  # junction box
        p.plate((-0.5, 0.905, 0.3), (-1, 0, 0), (0, 0, 1), 1.0, 0.3, 'plate', normal=(0, 1, 0))     # spec plate on the telescopic housing


def _spreader_end(p, detail, sx):
    """What slides at the `sx` end, drawn extended (40 ft): end beam, guides, flipper pivots and the two telescopic tubes."""
    hl = SPREADER_HALF_X
    p.box((sx * hl - 0.3, -1.4, 0.04), (sx * hl + 0.3, 1.4, 0.5), 'red')               # end beam
    for sy in (-1, 1):
        p.box((min(sx * (hl - SPREADER_TUBE), sx * hl), sy * 0.5 - 0.12, 0.28), (max(sx * (hl - SPREADER_TUBE), sx * hl), sy * 0.5 + 0.12, 0.52), 'steel')   # inner telescopic tubes
    if detail == 0:
        p.box((sx * hl - 0.32, -1.42, 0.0), (sx * hl + 0.32, -1.1, 0.06), 'dark')      # casting guides
        p.box((sx * hl - 0.32, 1.1, 0.0), (sx * hl + 0.32, 1.42, 0.06), 'dark')
        p.box((sx * hl - 0.1, -1.0, 0.5), (sx * hl + 0.1, 1.0, 0.62), 'steel')         # flipper pivots / cabling


def spreader_mesh(detail):
    """The fixed housing of the telescopic spreader; origin on the twist-lock plane at the centre. LOD1 has the whole 40 ft
    spreader in this one mesh (no telescope nodes: the renderer squeezes it, too far away to tell)."""
    p = Part()
    _spreader_housing(p, detail)
    if detail > 0:
        for sx in (-1, 1):
            _spreader_end(p, detail, sx)
    return p


def telescope_mesh(sx):
    """One sliding end of the LOD0 spreader in the spreader's frame, extended (40 ft)."""
    p = Part()
    _spreader_end(p, 0, sx)
    return p


def twistlock_mesh():
    """One twist-lock: a stem with a locking cone; origin at the casting aperture centre on the plane."""
    p = Part()
    p.revolve((0, 0, 0), 'z', [(0.045, -0.06, 'r', 'dark'), (0.045, 0.06, 'a+', 'dark'), (0.0, 0.06, 'a+', 'dark')], 8, lambda k, e: 'dark')
    p.box((-0.07, -0.03, -0.08), (0.07, 0.03, -0.04), 'steel')
    return p


def lod2_mesh():
    """The far silhouette in boxes, with the parts that carry the colours: white rims, glazed cab, dark rails and louvres."""
    p = Part()
    LW = LEG_W / 2
    w = TYRE_W / 2
    for _, sx, sy in CORNERS:
        cx, cy = sx * LEG_X, sy * LEG_Y
        p.box((cx - LW, cy - LW, SILL_Z1), (cx + LW, cy + LW, TOP_UNDER), 'red', ('+x', '-x', '+y', '-y'))
        for f in (-1, 1):   # fork
            p.box((cx - 0.22, cy + f * (w + 0.07) - 0.06, AXLE_Z - 0.15), (cx + 0.22, cy + f * (w + 0.07) + 0.06, SILL_Z0), 'red', ('+x', '-x', '+y', '-y'))
        p.box((cx - 0.5, cy - w - 0.12, 1.85), (cx + 0.5, cy + w + 0.12, SILL_Z0), 'red', ('+x', '-x', '+y', '-y'))
        prof = [(0.0, -w, 'a-', 'white'), (RIM_R, -w, 'a-', 'rubber'), (TYRE_R, -w, 'r', 'rubber'), (TYRE_R, w, 'a+', 'rubber'), (RIM_R, w, 'a+', 'white'), (0.0, w, 'a+', 'white')]
        p.revolve((cx, cy, AXLE_Z), 'y', prof, 12, lambda k, e: prof[e][3])
    for sy in (-1, 1):
        p.box((-FRAME_HALF_LEN, sy * LEG_Y - LW, TOP_UNDER), (FRAME_HALF_LEN, sy * LEG_Y + LW, TOP_OVER), 'red')
        p.box((-FRAME_HALF_LEN, sy * LEG_Y - LW, SILL_Z0), (FRAME_HALF_LEN, sy * LEG_Y + LW, SILL_Z1), 'red')
        yr = sy * (LEG_Y + LW + 0.55)
        p.box((-FRAME_HALF_LEN, sy * (LEG_Y + LW), TOP_OVER - 0.08), (FRAME_HALF_LEN, yr, TOP_OVER), 'grating', ('+z', '-z', '+y', '-y'))
        p.box((-FRAME_HALF_LEN, yr - 0.03, TOP_OVER + 0.93), (FRAME_HALF_LEN, yr + 0.03, TOP_OVER + 1.05), 'dark', ('+y', '-y', '+z'))
        for s in (-1, 1):
            p.beam((-s * (LEG_X - LW), sy * LEG_Y, SILL_Z1), (s * (LEG_X - LW), sy * LEG_Y, TOP_UNDER), 0.24, 0.24, 'red')
        p.box((-3.3, sy * 1.6, TOP_OVER + 0.3), (-0.4, sy * 1.63, TOP_OVER + 1.05), 'dark', ('+y' if sy > 0 else '-y',))
    for sx in (-1, 1):
        p.box((sx * LEG_X - LW, -LEG_Y + LW, TOP_UNDER), (sx * LEG_X + LW, LEG_Y - LW, TOP_OVER), 'red', ('+x', '-x', '+z', '-z'))
    p.box((-3.7, -1.6, TOP_OVER), (0.5, 1.6, TOP_OVER + 1.34), 'red')
    p.box((0.7, -1.3, TOP_OVER), (2.5, 1.3, TOP_OVER + 0.9), 'red_dark')
    p.box((-3.26, 0.74, TOP_OVER + 1.34), (-2.94, 1.06, TOP_OVER + 2.8), 'dark', ('+x', '-x', '+y', '-y'))
    p.box((-1.6, -LEG_Y - LW - 0.85, 3.3), (0.6, -LEG_Y - LW, 4.4), 'red', ('+x', '-x', '-y', '+z', '-z'))
    cab_shell(p, 2)
    p.box((PANEL_X0, PANEL_Y0, TOP_OVER), (PANEL_X1, PANEL_Y1, TOP_OVER + PANEL_H), 'red', ('+x', '-x', '+z', '+y', '-y'))
    return p


# ---- the asset ---------------------------------------------------------------
def write_surface_maps(rough_path, emissive_path, size=256):
    """The atlas' surface maps, one flat cell per swatch: G = roughness, B = metalness (`SURFACE`); emitted colour (`EMISSIVE`)."""
    cell = CELL * size // ATLAS

    def write(path, base, cells):
        img = bpy.data.images.new('surface-map', size, size)
        img.colorspace_settings.name = 'Non-Color'
        px = list(base + (1.0,)) * (size * size)
        for name, colour in cells.items():
            i = SWATCH_ORDER.index(name)
            cx, cy = (i % SWATCH_COLS) * cell, (i // SWATCH_COLS) * cell
            for y in range(cy, cy + cell):
                o = ((size - 1 - y) * size + cx) * 4
                px[o:o + cell * 4] = list(colour + (1.0,)) * cell
        img.pixels = px
        img.filepath_raw = path
        img.file_format = 'PNG'
        img.save()
        bpy.data.images.remove(img)
    write(rough_path, (1.0,) + SURFACE_DEFAULT, {n: (1.0,) + v for n, v in SURFACE.items()})
    write(emissive_path, (0.0, 0.0, 0.0), {n: tuple(int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)) for n, h in EMISSIVE.items()})


def atlas_material(atlas_image, rough_image, emissive_image):
    """`shc_atlas`: the swatch atlas with a roughness / metalness and an emissive map on the same UVs."""
    mat = textured_material('shc_atlas', atlas_image)
    nt = mat.node_tree
    bsdf = nt.nodes['Principled BSDF']
    uv = next(n for n in nt.nodes if n.type == 'UVMAP')

    def image_node(image):
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = image
        tex.extension = 'EXTEND'
        nt.links.new(uv.outputs['UV'], tex.inputs['Vector'])
        return tex
    split = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(image_node(rough_image).outputs['Color'], split.inputs['Color'])
    nt.links.new(split.outputs['Green'], bsdf.inputs['Roughness'])
    nt.links.new(split.outputs['Blue'], bsdf.inputs['Metallic'])
    nt.links.new(image_node(emissive_image).outputs['Color'], bsdf.inputs['Emission Color'])
    bsdf.inputs['Emission Strength'].default_value = 1.0
    return mat


AO = {'reach': 3.0, 'rays': 24, 'strength': 0.62, 'sky': 0.6}   # soft contact shading only: no dirt


def shade_together(parts):
    """Bakes contact shading into the vertex colours of `parts` [(Part, origin)] as they stand together."""
    for part, o in parts:
        part.m.shift(tuple(-c for c in o))
    bake_occlusion([part.m for part, _ in parts], **AO)
    for part, o in parts:
        part.m.shift(o)


def _obj(part, name, material, parent, location=(0, 0, 0)):
    obj = part.m.to_object(name, material, parent)
    obj.location = location
    return obj


def build_lod(root, level, material, plate_material):
    """Builds one LOD subtree; returns {name: triangles} for the meshes, summed in 'total'."""
    suffix = f'@LOD{level}'
    lod = empty(f'LOD{level}', root)
    tris = 0
    parts = {}

    def add(part, name, parent, loc=(0, 0, 0)):
        nonlocal tris
        if part.m.shade is None:   # moving parts are shaded on their own
            shade_together([(part, (0, 0, 0))])
        tris += part.triangles
        parts[name] = part.triangles
        if name == 'frame':
            return _obj(part, name + suffix, material, parent, loc)
        # a rig node: an empty at the mechanical pivot, with its mesh in the child `<name>_geo` (the compression step puts its
        # dequantisation transform on mesh nodes, which must never be rig nodes)
        rig = empty(name + suffix, parent, loc)
        _obj(part, name + '_geo' + suffix, material, rig)
        return rig

    if level == 2:
        add(lod2_mesh(), 'frame', lod)
        # a bare spreader plate keeps the node name for the viewer at rest height
        sp = Part()
        sp.box((-6.0, -1.3, 0), (6.0, 1.3, 0.5), 'red', ('+z', '+x', '-x', '+y', '-y'))
        add(sp, 'spreader', lod, (0, 0, ATTACH_Z))
        return lod, tris, parts

    detail = level
    frame = frame_mesh(detail)
    steers = {name: steer_mesh(detail) for name, _, _ in CORNERS}
    shade_together([(frame, (0, 0, 0))] + [(steers[name], (sx * LEG_X, sy * LEG_Y, AXLE_Z)) for name, sx, sy in CORNERS])
    add(frame, 'frame', lod)
    plates = plates_mesh()  # fleet-number plates: own material so the renderer can show each SHC's number
    tris += plates.triangles
    parts['plates'] = plates.triangles
    _obj(plates, 'plates' + suffix, plate_material, lod)
    for name, sx, sy in CORNERS:
        pivot = (sx * LEG_X, sy * LEG_Y, AXLE_Z)
        steer = add(steers[name], f'steer_{name}', lod, pivot)
        add(wheel_mesh(detail), f'wheel_{name}', steer, (0, 0, 0))
    hoist = add(hoist_mesh(detail), 'hoist', lod, (0, 0, ATTACH_Z))
    housing = spreader_mesh(detail)
    ends = {sx: telescope_mesh(sx) for _, sx in TELESCOPES} if level == 0 else {}
    shade_together([(part, (0, 0, 0)) for part in (housing, *ends.values())])
    spreader = add(housing, 'spreader', hoist, (0, 0, 0))
    if level == 0:
        slides = {}
        for side, sx in TELESCOPES:
            ends[sx].m.shift((sx * SPREADER_HALF_X, 0.0, 0.0))   # about its pivot, the end beam centre
            slides[sx] = add(ends[sx], f'spreader_tele_{side}', spreader, (sx * SPREADER_HALF_X, 0, 0))
        for name, sx, sy in CORNERS:
            add(twistlock_mesh(), f'twistlock_{name}', slides[sx], (sx * (6.0 - SPREADER_HALF_X), sy * 1.138, 0.0))
    return lod, tris, parts


def build_shc(atlas_image, plate_image, rough_image, emissive_image):
    material = atlas_material(atlas_image, rough_image, emissive_image)
    plate_material = textured_material('shc_plate', plate_image, roughness=0.5, metallic=0.1)
    root = empty('shc')
    triangles = {}
    for level in (0, 1, 2):
        _, tris, _ = build_lod(root, level, material, plate_material)
        triangles[f'LOD{level}'] = tris
    return root, {'name': 'shc', 'triangles': triangles}


def hide_lods_for_preview(keep='LOD0'):
    for obj in bpy.data.objects:
        if obj.name.startswith('LOD') and obj.name != keep and obj.type == 'EMPTY':
            stack = [obj]
            while stack:
                o = stack.pop()
                o.hide_render = True
                stack.extend(o.children)
