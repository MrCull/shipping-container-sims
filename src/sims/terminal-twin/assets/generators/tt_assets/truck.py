"""Haulier truck assets (TT-26): a Volvo FH, a Scania R and a DAF XF (cab.py) with a skeletal container chassis.

Three tractors (`truck-cab-high`, `truck-cab-mid`, `truck-cab-day`), each GLB holding the tractor AND the
chassis, plus `truck-chassis` (the chassis alone). Hierarchy (glTF names; every LOD repeats the rig names, the
build step strips the `@LODn` suffix that keeps Blender's object names unique):

  <asset>                      root, origin = ground contact below the centre of a 40 ft box on the chassis
    LOD0 / LOD1 / LOD2
      chassis                  static: rails, cross members, gooseneck, landing legs, twist-lock housings, lights
      wheel_t1|t2|t3           trailer axles (one node each, single wide tyres both sides; pivot on the axle)
      fifth_wheel              articulation pivot (vertical axis through the kingpin); everything of the tractor hangs here
        tractor                static: frame, fifth wheel, tanks, cab, mirrors, lights, bumper
        steer_fl|fr            steering knuckles (vertical axis), pivot at the wheel centre
          wheel_fl|fr          front tyres
        wheel_r                drive axle, dual tyres both sides

Blender axes: X = length (cab end +X), Y = width (left +Y), Z = up. glTF: X forward, Y up, Z = -Blender Y.
One material and one atlas: 8 livery tiles (cab colour + maker wordmark); the renderer selects a tile by UV offset.
Every dimension is [A] (generic European tractor, typical 3-axle 40 ft skeletal) unless the sidecar tags it otherwise.
"""
import math

from . import cab as K
from .blender import bake_occlusion, empty, textured_material
from .parts import Atlas, Part as _Part

# ---- dimensions (m) --------------------------------------------------------
DECK = 1.3                       # box bottom = top of the twist-lock housings (engine TRUCK_DECK_M)
R = 0.5                          # all tyres: outer radius (445/385/315 mm sections on 22.5 in rims)
PIN_X_END = 5.9925               # ISO 1161: casting centres of a 40 ft box (11.985 m apart)
PIN_X_MID = 0.1405               # inner castings of two 20 ft boxes standing end to end (76 mm gap)
PIN_Y = 1.1295                   # casting centres 2.259 m apart
BOX20_X = 3.0675                 # centre of a 20 ft box on the front / rear pins
KING_X = 4.9                     # kingpin / fifth wheel centre
DRIVE_X = 4.7                    # tractor drive axle
FRONT_X = 8.4                    # tractor steer axle
TRAILER_X = (-3.4, -4.7, -6.0)   # tri-axle group
REAR_X = -6.55                   # rear of the chassis (under-run bar, lamps)
FRONT_STEER_Y = 1.0
TRACK_TRAILER_Y = 1.0
DRIVE_Y = (0.80, 1.10)           # inner / outer dual tyre centres
TYRE_W = {'front': 0.315, 'drive': 0.295, 'trailer': 0.385}
MAX_STEER_DEG = 35
MAX_ARTIC_DEG = 40
CORNERS = (('fl', 1), ('fr', -1))  # steered front corners: name, Blender Y sign

CAB_X1 = 9.76                    # foremost point of the cab: the bumper

# ---- atlas -----------------------------------------------------------------
ATLAS_W, ATLAS_H = 2048, 1024
TILE = 512
CELL = 64
TILE_COLS, TILE_ROWS = 4, 2
SWATCH_NAMES = ['cab', 'cab_dark', 'chassis', 'steel', 'dark', 'rubber', 'black', 'glass', 'white', 'yellow', 'orange', 'amber',
                'lens_red', 'zinc', 'grey', 'seat']
REGIONS = {                      # pixel rects inside a tile (x0, y0, x1, y1), origin top-left
    'wordmark': (0, 256, 512, 384),
    'plate': (0, 384, 256, 448),
}

# Base swatch colours that do not depend on the livery (the livery overrides `cab`, `cab_dark`, `chassis`).
BASE_SWATCHES = {
    'steel': '#8b9198', 'dark': '#2b2e33', 'rubber': '#18181a', 'black': '#0d0d0e', 'glass': '#1c262d', 'white': '#f1f1ef',
    'yellow': '#f2b705', 'orange': '#e8641b', 'amber': '#ffb43a', 'lens_red': '#d11818', 'zinc': '#a8adb3', 'grey': '#b9bdc2',
    'seat': '#3a3d44',
}

# Surface per swatch: (roughness, metalness); the rest is SURFACE_DEFAULT (paint).
SURFACE_DEFAULT = (0.42, 0.0)
SURFACE = {'glass': (0.08, 0.0), 'zinc': (0.32, 0.75), 'steel': (0.55, 0.5), 'rubber': (0.95, 0.0), 'black': (0.6, 0.0), 'dark': (0.7, 0.1), 'chassis': (0.6, 0.0),
           'white': (0.25, 0.0), 'amber': (0.25, 0.0), 'lens_red': (0.25, 0.0), 'orange': (0.6, 0.0), 'yellow': (0.6, 0.0)}

# Order = the livery index the renderer picks: it takes one whose maker is the cab's (cab.py). The wordmark stands on the cab;
# no logo artwork, no haulier branding.
LIVERIES = [
    {'maker': 'Volvo', 'cab': '#1f4e9c', 'chassis': '#2b2e33', 'font': 'Montserrat-SemiBold.ttf', 'spacing': 1.35, 'text': '#f1f1ef'},
    {'maker': 'Scania', 'cab': '#b3122b', 'chassis': '#3a3f45', 'font': 'Archivo-ExtraBold.ttf', 'spacing': 1.1, 'text': '#f1f1ef'},
    {'maker': 'DAF', 'cab': '#f1f1ef', 'chassis': '#5a6169', 'font': 'Archivo-ExtraBold.ttf', 'spacing': 1.0, 'text': '#1b3a82'},
    {'maker': 'Volvo', 'cab': '#2c3f4e', 'chassis': '#2b2e33', 'font': 'Montserrat-SemiBold.ttf', 'spacing': 1.35, 'text': '#f1f1ef'},
    {'maker': 'Scania', 'cab': '#b7bcc2', 'chassis': '#2b2e33', 'font': 'Archivo-ExtraBold.ttf', 'spacing': 1.1, 'text': '#1d1d1b'},
    {'maker': 'Volvo', 'cab': '#e9eaec', 'chassis': '#1f4e9c', 'font': 'Montserrat-SemiBold.ttf', 'spacing': 1.35, 'text': '#1d1d1b'},
    {'maker': 'Scania', 'cab': '#16294d', 'chassis': '#16294d', 'font': 'Archivo-ExtraBold.ttf', 'spacing': 1.1, 'text': '#f1f1ef'},
    {'maker': 'DAF', 'cab': '#d65a1a', 'chassis': '#3a3f45', 'font': 'Archivo-ExtraBold.ttf', 'spacing': 1.0, 'text': '#ffffff'},
]


def shade(hex_colour, factor):
    h = hex_colour.lstrip('#')
    return '#' + ''.join(f'{min(255, round(int(h[i:i + 2], 16) * factor)):02x}' for i in (0, 2, 4))


def tile_swatches(index):
    out = dict(BASE_SWATCHES)
    liv = LIVERIES[index]
    out['cab'] = liv['cab']
    out['cab_dark'] = shade(liv['cab'], 0.72)
    out['chassis'] = liv['chassis']
    return out


class TruckAtlas(Atlas):
    """Tile 0 of a 4 x 2 tile atlas; the renderer shifts UVs to other tiles."""

    def __init__(self):
        super().__init__(ATLAS_W, CELL, {n: None for n in SWATCH_NAMES}, REGIONS)

    def swatch_uv(self, name):
        i = self.order.index(name)
        cx, cy = (i % 8) * CELL + CELL / 2, (i // 8) * CELL + CELL / 2
        return (cx / ATLAS_W, 1 - cy / ATLAS_H)

    def region_uv(self, name):
        x0, y0, x1, y1 = self.regions[name]
        return (x0 / ATLAS_W, 1 - y1 / ATLAS_H, x1 / ATLAS_W, 1 - y0 / ATLAS_H)


ATLAS_SPEC = TruckAtlas()


def write_surface_map(path, size=512):
    """The surface map of every tile, one flat cell per swatch: G = roughness, B = metalness. Laid out like tile 0 only: the
    runtime shifts the colour map to a livery's tile, not this one."""
    import bpy
    cell = CELL * size // TILE
    img = bpy.data.images.new('truck-surface', size * TILE_COLS, size * TILE_ROWS)
    img.colorspace_settings.name = 'Non-Color'
    w, h = size * TILE_COLS, size * TILE_ROWS
    px = [1.0, SURFACE_DEFAULT[0], SURFACE_DEFAULT[1], 1.0] * (w * h)
    for name, (rough, metal) in SURFACE.items():
        i = SWATCH_NAMES.index(name)
        cx, cy = (i % 8) * cell, (i // 8) * cell
        for y in range(cy, cy + cell):
            o = ((h - 1 - y) * w + cx) * 4
            px[o:o + cell * 4] = [1.0, rough, metal, 1.0] * cell
    img.pixels = px
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    bpy.data.images.remove(img)


def truck_material(atlas_image, surface_image):
    """`truck_atlas`: the livery atlas with a roughness / metalness map on the same UVs."""
    mat = textured_material('truck_atlas', atlas_image)
    nt = mat.node_tree
    bsdf = nt.nodes['Principled BSDF']
    uv = next(n for n in nt.nodes if n.type == 'UVMAP')
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = surface_image
    tex.extension = 'EXTEND'
    nt.links.new(uv.outputs['UV'], tex.inputs['Vector'])
    split = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(tex.outputs['Color'], split.inputs['Color'])
    nt.links.new(split.outputs['Green'], bsdf.inputs['Roughness'])
    nt.links.new(split.outputs['Blue'], bsdf.inputs['Metallic'])
    return mat


AO = {'reach': 1.6, 'rays': 24, 'strength': 0.6, 'sky': 0.5}   # shade where parts meet; no dirt


class Part(_Part):
    def __init__(self):
        super().__init__(ATLAS_SPEC)

    def slant(self, pts, swatch, outward):
        """One quad through four explicit points."""
        self.m.quad(pts, [ATLAS_SPEC.swatch_uv(swatch)] * 4, outward=outward)


# ---- wheels ----------------------------------------------------------------
def tyre(p, y, width, detail):
    """One tyre centred at (0, y, 0), axle along Y (rolls about Blender Y)."""
    w = width / 2
    if detail == 0:
        segs = 24
        # profile points; the edge that leaves each point takes its kind and swatch
        prof = [(0.0, -0.8 * w, 'a-', 'zinc'), (0.3, -0.8 * w, 'a-', 'steel'), (0.36, -w, 'a-', 'rubber'), (R - 0.07, -w, 'r', 'rubber'),
                (R, -0.75 * w, 'r', 'rubber'), (R, 0.75 * w, 'r', 'black'), (R - 0.07, w, 'a+', 'rubber'), (0.36, w, 'a+', 'steel'),
                (0.3, 0.8 * w, 'a+', 'zinc'), (0.0, 0.8 * w, 'a+', 'zinc')]

        def sw(k, e):
            return 'rubber' if (e == 4 and k % 2 == 0) else prof[e][3]
    else:
        segs = 10
        prof = [(0.3, -w, 'a-', 'steel'), (R - 0.05, -w, 'r', 'rubber'), (R, 0.0, 'r', 'black'), (R - 0.05, w, 'a+', 'rubber'), (0.3, w, 'a+', 'steel')]
        sw = None
    shifted = [(r, h + y, kind, s) for r, h, kind, s in prof]
    p.revolve((0, 0, 0), 'y', shifted, segs, sw if sw else (lambda k, e: shifted[e][3]))


def front_wheel_mesh(sy, detail):
    p = Part()
    tyre(p, 0.0, TYRE_W['front'], detail)
    if detail == 0:
        p.cbox((0, sy * (TYRE_W['front'] / 2 + 0.04), 0), (0.1, 0.08, 0.1), 'zinc', ('+y', '-y'))
    return p


def drive_wheel_mesh(detail):
    p = Part()
    for sy in (-1, 1):
        for y in DRIVE_Y:
            tyre(p, sy * y, TYRE_W['drive'], detail)
    if detail == 0:
        p.beam((0, -0.7, 0), (0, 0.7, 0), 0.14, 0.14, 'dark')
    return p


def trailer_wheel_mesh(detail):
    p = Part()
    for sy in (-1, 1):
        tyre(p, sy * TRACK_TRAILER_Y, TYRE_W['trailer'], detail)
    if detail == 0:
        p.beam((0, -0.8, 0), (0, 0.8, 0), 0.13, 0.13, 'dark')
    return p


# ---- chassis ----------------------------------------------------------------
PIN_XS = (PIN_X_END, PIN_X_MID, -PIN_X_MID, -PIN_X_END)


def chassis_mesh(detail, with_wheels=False):
    """Skeletal gooseneck chassis in truck coordinates (no wheels unless `with_wheels`, LOD2)."""
    p = Part()
    x0, x1 = REAR_X + 0.15, 4.5
    for sy in (-1, 1):
        yc = sy * 0.55
        if detail == 2:
            p.box((x0, yc - 0.09, 0.98), (x1, yc + 0.09, 1.27), 'chassis')
            continue
        p.box((x0, yc - 0.09, 1.22), (x1, yc + 0.09, 1.27), 'chassis')   # top flange
        p.box((x0, yc - 0.09, 0.98), (x1, yc + 0.09, 1.03), 'chassis')   # bottom flange
        p.box((x0, yc - 0.015, 1.03), (x1, yc + 0.015, 1.22), 'chassis', ('+y', '-y', '+x', '-x'))  # web
        # gooseneck: diagonal beams from the rail ends to the front cross member
        p.beam((x1, yc, 1.2), (PIN_X_END - 0.1, sy * (PIN_Y - 0.05), 1.2), 0.18, 0.16, 'chassis')
    # kingpin plate
    p.box((4.2, -0.62, 1.22), (5.55, 0.62, 1.30), 'steel' if detail < 2 else 'dark')
    if detail == 2:
        p.box((PIN_X_END - 0.12, -1.25, 1.15), (PIN_X_END + 0.12, 1.25, 1.3), 'chassis')
        p.box((-PIN_X_END - 0.12, -1.25, 1.15), (-PIN_X_END + 0.12, 1.25, 1.3), 'chassis')
        p.box((-0.3, -1.2, 1.15), (0.3, 1.2, 1.3), 'chassis')
        p.box((REAR_X, -1.12, 0.45), (REAR_X + 0.1, 1.12, 0.6), 'dark', ('+x', '-x', '+z'))
        if with_wheels:
            for ax in TRAILER_X:
                p.box((ax - R * 0.8, -1.2, 0.05), (ax + R * 0.8, 1.2, 2 * R - 0.05), 'rubber', ('+x', '-x', '+y', '-y', '+z'))
        return p
    # cross members and the 8 twist-lock housings (outriggers carry the castings)
    xs = [PIN_X_END, PIN_X_MID, -PIN_X_MID, -PIN_X_END] + ([x for x in (4.3, 2.8, 1.5, -1.3, -2.2, -3.0, -4.2, -5.0, -5.6) if detail == 0] or [2.8, -2.2, -4.2])
    pin_set = set(PIN_XS)
    for x in xs:
        is_pin = x in pin_set
        half = PIN_Y + 0.12 if is_pin else 0.62
        p.box((x - 0.07, -half, 1.12), (x + 0.07, half, 1.2), 'chassis')
        if is_pin:
            for sy in (-1, 1):
                p.box((x - 0.11, sy * PIN_Y - 0.11, 1.12), (x + 0.11, sy * PIN_Y + 0.11, DECK), 'dark')   # housing
                if detail == 0:
                    p.revolve((x, sy * PIN_Y, DECK), 'z', [(0.03, 0.0, 'r', 'zinc'), (0.03, 0.05, 'a+', 'zinc'), (0.0, 0.05, 'a+', 'zinc')], 6, lambda k, e: 'zinc')
    # front cross member between the gooseneck beams
    p.box((PIN_X_END - 0.12, -1.2, 1.15), (PIN_X_END + 0.12, 1.2, 1.28), 'chassis', ('+x', '-x', '+z', '-z', '+y', '-y'))
    # landing legs (stowed) and bracing
    for sy in (-1, 1):
        yl = sy * 0.95
        p.box((3.3 - 0.07, yl - 0.07, 0.3), (3.3 + 0.07, yl + 0.07, 1.0), 'steel')
        p.box((3.3 - 0.12, yl - 0.12, 0.2), (3.3 + 0.12, yl + 0.12, 0.3), 'dark')
        if detail == 0:
            p.box((3.3 - 0.09, yl - 0.09, 0.9), (3.3 + 0.09, yl + 0.09, 1.2), 'chassis')
    p.box((3.3 - 0.04, -0.95, 0.6), (3.3 + 0.04, 0.95, 0.68), 'zinc')
    if detail == 0:
        # landing-leg gearbox and crank handle on the right leg, and the foot pads' cross stay
        p.box((3.3 - 0.14, -0.95 - 0.2, 0.85), (3.3 + 0.14, -0.95 + 0.14, 1.12), 'dark')
        p.beam((3.3, -0.95 - 0.2, 0.98), (3.3, -1.45, 0.98), 0.03, 0.03, 'zinc')
        p.beam((3.3, -1.45, 0.98), (3.3, -1.45, 0.62), 0.03, 0.03, 'zinc')
        # twist-lock levers on every housing, pointing outboard
        for x in PIN_XS:
            for sy in (-1, 1):
                p.beam((x, sy * (PIN_Y + 0.11), 1.26), (x, sy * (PIN_Y + 0.42), 1.26), 0.035, 0.035, 'zinc')
                p.box((x - 0.03, sy * (PIN_Y + 0.42) - 0.03, 1.24), (x + 0.03, sy * (PIN_Y + 0.42) + 0.03, 1.3), 'orange')
    # tri-axle wing guards over the tyres (grey sheet, outer lip and a raked front end), as on the photographed chassis
    gx0, gx1 = TRAILER_X[2] - 0.62, TRAILER_X[0] + 0.62
    for sy in (-1, 1):
        y0, y1 = (0.74, 1.24) if sy > 0 else (-1.24, -0.74)
        p.box((gx0, y0, 1.04), (gx1, y1, 1.08), 'chassis', ('+z', '-z', '+x', '-x', '+y', '-y'))
        p.box((gx0, sy * 1.24 - 0.02, 0.8), (gx1, sy * 1.24 + 0.02, 1.08), 'chassis', ('+y', '-y', '+x', '-x'))
        p.slant([(gx1, y0, 1.08), (gx1, y1, 1.08), (gx1 + 0.3, y1, 0.9), (gx1 + 0.3, y0, 0.9)], 'chassis', (0.5, 0, 1))
    # rear under-run bar, lamps, plate, mud flaps
    p.box((REAR_X - 0.04, -1.12, 0.45), (REAR_X + 0.06, 1.12, 0.6), 'dark')
    for sy in (-1, 1):
        p.box((REAR_X, sy * 1.0 - 0.04, 0.6), (REAR_X + 0.06, sy * 1.0 + 0.04, 1.12), 'dark')
        p.lens((REAR_X - 0.045, sy * 1.12, 0.95), (0.03, 0.25, 0.12), 'lens_red', 'x', -1)
        p.lens((REAR_X - 0.045, sy * 0.95, 0.95), (0.03, 0.12, 0.12), 'amber', 'x', -1)
    if detail == 0:
        p.plate((REAR_X - 0.06, 0.26, 0.64), (0, -1, 0), (0, 0, 1), 0.52, 0.11, 'plate', normal=(-1, 0, 0))
        for ax in TRAILER_X:
            for sy in (-1, 1):
                p.box((ax - R - 0.05, sy * 0.72 - 0.1, 0.62), (ax + R + 0.05, sy * 0.72 + 0.1, 1.0), 'dark')  # air springs / hangers
        p.revolve((-1.6, -0.62, 0.85), 'x', [(0.17, -0.6, 'r', 'zinc'), (0.17, 0.6, 'a+', 'zinc'), (0.0, 0.6, 'a+', 'zinc')], 10, lambda k, e: 'zinc')  # air tank
        p.box((0.5, 0.55, 0.78), (1.4, 0.88, 1.0), 'dark')                                                                                       # tool / battery box
        # brake chambers, mud flaps and ABS valves at every axle
        for ax in TRAILER_X:
            for sy in (-1, 1):
                p.revolve((ax + 0.3, sy * 0.78, 0.7), 'y', [(0.11, -0.1, 'r', 'dark'), (0.11, 0.1, 'a+', 'dark'), (0.0, 0.1, 'a+', 'dark')], 10, lambda k, e: 'dark')
            p.box((ax + 0.55, -1.15, 0.2), (ax + 0.59, -0.85, 0.65), 'black')
            p.box((ax + 0.55, 0.85, 0.2), (ax + 0.59, 1.15, 0.65), 'black')
        # side marker lights and reflectors along the rails
        for sy in (-1, 1):
            for x in (-5.4, -3.6, -1.0, 1.6, 3.6):
                p.lens((x, sy * 0.642, 1.12), (0.12, 0.03, 0.05), 'amber', 'y', sy)
    else:
        for ax in TRAILER_X:
            p.box((ax - 0.2, -0.72, 0.62), (ax + 0.2, 0.72, 1.0), 'dark')
    if with_wheels:
        for ax in TRAILER_X:
            p.box((ax - R * 0.8, -1.2, 0.05), (ax + R * 0.8, 1.2, 2 * R - 0.05), 'rubber')
    return p


# ---- tractor ----------------------------------------------------------------
CABS = K.CABS


def tractor_mesh(cab, detail):
    """The tractor of `cab` (see cab.py) in truck coordinates; detail -1 is the close-up model's."""
    p = Part()
    K.tractor_mesh(p, cab, detail)
    return p


# ---- assembly -----------------------------------------------------------------
def _obj(part, name, material, parent, location=(0, 0, 0)):
    obj = part.m.to_object(name, material, parent)
    obj.location = location
    return obj


def build_lod(root, level, material, cab=None):
    """One LOD subtree. `cab` None builds the chassis alone (the standalone chassis asset)."""
    suffix = f'@LOD{level}'
    lod = empty(f'LOD{level}', root)
    tris = 0

    def add(part, name, parent, loc=(0, 0, 0), pivot=None):
        nonlocal tris
        if pivot is not None:
            part.m.shift(pivot)
        tris += part.triangles
        bake_occlusion([part.m], **AO)
        return _obj(part, name + suffix, material, parent, loc)

    if level == 2:
        add(chassis_mesh(2, with_wheels=True), 'chassis', lod)
        if cab is not None:
            fw = empty('fifth_wheel' + suffix, lod, (KING_X, 0, 0))
            t = tractor_mesh(cab, 2)
            t.box((DRIVE_X - R * 0.8, -1.2, 0.05), (DRIVE_X + R * 0.8, 1.2, 2 * R - 0.05), 'rubber', ('+x', '-x', '+y', '-y', '+z'))
            t.box((FRONT_X - R * 0.8, -1.15, 0.05), (FRONT_X + R * 0.8, 1.15, 2 * R - 0.05), 'rubber', ('+x', '-x', '+y', '-y', '+z'))
            add(t, 'tractor', fw, (-KING_X, 0, 0))
        return lod, tris
    detail = level
    add(chassis_mesh(detail), 'chassis', lod)
    for i, ax in enumerate(TRAILER_X):
        add(trailer_wheel_mesh(detail), f'wheel_t{i + 1}', lod, (ax, 0, R))
    if cab is None:
        return lod, tris
    fw = empty('fifth_wheel' + suffix, lod, (KING_X, 0, 0))
    add(tractor_mesh(cab, detail), 'tractor', fw, (-KING_X, 0, 0))
    for name, sy in CORNERS:
        piv = (FRONT_X, sy * FRONT_STEER_Y, R)
        steer = empty(f'steer_{name}{suffix}', fw, (piv[0] - KING_X, piv[1], piv[2]))
        add(front_wheel_mesh(sy, detail), f'wheel_{name}', steer, (0, 0, 0))
    add(drive_wheel_mesh(detail), 'wheel_r', fw, (DRIVE_X - KING_X, 0, R))
    return lod, tris


def build_truck(atlas_image, surface_image, cab):
    """Returns (root, info): `cab` is a CABS key, or None for the chassis-only asset."""
    material = truck_material(atlas_image, surface_image)
    name = f'truck-cab-{cab}' if cab else 'truck-chassis'
    root = empty(name)
    triangles = {}
    for level in (0, 1, 2):
        _, tris = build_lod(root, level, material, cab)
        triangles[f'LOD{level}'] = tris
    return root, {'name': name, 'cab': cab, 'triangles': triangles, 'height': CABS[cab]['height'] if cab else 1.3 + 0.0}


def hide_lods_for_preview(keep='LOD0'):
    import bpy
    for obj in bpy.data.objects:
        if obj.name.startswith('LOD') and obj.name != keep and obj.type == 'EMPTY':
            stack = [obj]
            while stack:
                o = stack.pop()
                o.hide_render = True
                stack.extend(o.children)
