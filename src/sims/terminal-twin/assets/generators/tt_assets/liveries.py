"""Container livery atlas: one tile per shipping line.

Each tile holds the regions a container face samples (pixel rects, origin at
the tile's top-left):
  side40  long side of a 40 ft box (wordmark, number, type code)
  side20  long side of a 20 ft box
  door    door end (seam, locking bars, number, plates)
  front   front end wall (number)
  solid   flat body colour (frame, rails, roof)
  dark    shaded body colour (corner castings, interior)
  metal   galvanised grey (locking bars, handles)

Wordmarks are the line's name set in a close open-licence typeface and the
line's colours [A]. Official logo files can replace them later: draw them into
the same regions (keep the layout) and re-run the generator.
"""
import os

import bpy
import mathutils

from .blender import emission_material, hex_to_linear

# The atlas grew from 2x6 to 2x9 tiles for the leasing variants (#360) by growing its height, so every tile keeps its
# 1024 x 341.33 px size and the regions below are unchanged.
ATLAS_W = 2048
TILE_COLS = 2
TILE_ROWS = 9
BASE_TILE_ROWS = 6                        # the original 2x6 grid of a square atlas, which fixes the tile height
TILE_W = ATLAS_W // TILE_COLS             # 1024
TILE_H = ATLAS_W / BASE_TILE_ROWS         # 341.33
ATLAS_H = round(TILE_H * TILE_ROWS)       # 3072

REGIONS = {
    'side40': (8, 8, 1016, 222),
    'side20': (8, 232, 244, 333),
    'door': (254, 232, 349, 333),
    'front': (359, 232, 454, 333),
    'solid': (470, 240, 530, 325),
    'dark': (546, 240, 606, 325),
    'metal': (622, 240, 682, 325),
}

METAL = '#b4b9bf'

# A wordmark as large as its box allows, per kind of owner: the share of the side it may fill (`long` a 40 ft and `short`
# a 20 ft side's width, `height`), its centre from the top, and for a lessor its left edge (None = centred). The renderer
# sets the close-up and hero lettering from the same numbers (livery-atlas.json `wordmarkFit`, modules/wordmark.ts), so a
# name never changes size as the camera moves.
WORDMARK_FIT = {
    'line': {'long': 0.76, 'short': 0.84, 'height': 0.50, 'centreY': 0.55, 'left': None},
    'lessor': {'long': 0.32, 'short': 0.50, 'height': 0.24, 'centreY': 0.30, 'left': 0.05},
}
SIDE_M = {'side40': (12.192, 2.591), 'side20': (6.058, 2.591)}
END_M = (2.438, 2.591)
# The number on the atlas is a stand-in, the size and place of the real one the close-up prints (`drawSideMarks`,
# `drawDoorMarks`, `drawFrontMarks` in modules/containerTextures.ts): from where the atlas shows it is too small to read.
STAND_IN_SERIAL = '417302 5'
STAND_IN_OWNER = 'TCNU'
# Where a stand-in number is, in tile pixels: the renderer paints these out on a box near enough to read them, for a side
# that never gets its real number (half hidden by a neighbour, or past the close-up budget).
STAND_IN_RECTS = {
    'side40': (862, 14, 972, 66),
    'side20': (176, 234, 230, 259),
    'door': (306, 241, 347, 261),
    'front': (388, 240, 425, 253),
}
LEAF_M = 1.064                                # half the door opening (containers.py `fy`)
DOOR_BAR_FRACS = (0.17, 0.55)                 # as containers.py, so a painted bar lies under the modelled one

# Order = atlas tile index = the renderer's per-instance livery index.
# Lines and owner prefixes match scenario/builder.ts LINE_OWNER_PREFIX.
# Body colours are paint as it stands in a yard: strong oranges, brick reds and blues, a little short of a clean primary
# (matched by eye to photographs of real yards). Fading and dirt are the shader's work (modules/boxPaint.ts).
# tests/generator-constants.test.ts holds the saturation and value ceilings and the wordmark contrast floor.
# White is for the reefers alone (modules/boxLivery.ts), so the greys are dark ones.
LIVERIES = [
    {'line': 'HMM', 'owner': 'HDMU', 'body': '#c4662c', 'text': '#ffffff', 'wordmark': 'HMM',
     'font': 'Montserrat-ExtraBold.ttf', 'spacing': 1.05, 'shear': 0.0},
    {'line': 'MSC', 'owner': 'MSCU', 'body': '#cbb36a', 'text': '#1d1d1b', 'wordmark': 'MSC',
     'font': 'LibreBaskerville-Bold.ttf', 'spacing': 1.0, 'shear': 0.18},
    {'line': 'Maersk', 'owner': 'MAEU', 'body': '#4f93b5', 'text': '#ffffff', 'wordmark': 'MAERSK',
     'font': 'Montserrat-SemiBold.ttf', 'spacing': 1.25, 'shear': 0.0},
    {'line': 'CMA CGM', 'owner': 'CMAU', 'body': '#22407c', 'text': '#ffffff', 'wordmark': 'CMA CGM',
     'font': 'Archivo-ExtraBold.ttf', 'spacing': 1.0, 'shear': 0.0, 'accent': '#a8333a'},
    {'line': 'Hapag-Lloyd', 'owner': 'HLXU', 'body': '#cf6a26', 'text': '#002b5c', 'wordmark': 'Hapag-Lloyd',
     'font': 'Archivo-ExtraBold.ttf', 'spacing': 1.0, 'shear': 0.0},
    {'line': 'ONE', 'owner': 'ONEU', 'body': '#b83a66', 'text': '#ffffff', 'wordmark': 'ONE',
     'font': 'Montserrat-ExtraBold.ttf', 'spacing': 1.3, 'shear': 0.0},
    {'line': 'Evergreen', 'owner': 'EGHU', 'body': '#237050', 'text': '#ffffff', 'wordmark': 'EVERGREEN',
     'font': 'Archivo-ExtraBold.ttf', 'spacing': 1.1, 'shear': 0.0},
    {'line': 'COSCO', 'owner': 'CSNU', 'body': '#2f62a3', 'text': '#ffffff', 'wordmark': 'COSCO SHIPPING',
     'font': 'Archivo-ExtraBold.ttf', 'spacing': 1.0, 'shear': 0.0},
    {'line': 'ZIM', 'owner': 'ZIMU', 'body': '#6c7882', 'text': '#ffffff', 'wordmark': 'ZIM',
     'font': 'Montserrat-ExtraBold.ttf', 'spacing': 1.1, 'shear': 0.0},
    {'line': 'Yang Ming', 'owner': 'YMLU', 'body': '#bf9f45', 'text': '#1d1d1b', 'wordmark': 'YANG MING',
     'font': 'Archivo-ExtraBold.ttf', 'spacing': 1.05, 'shear': 0.0},
    {'line': None, 'owner': '', 'body': '#7d8794', 'text': '#ffffff', 'wordmark': '',
     'font': 'Archivo-ExtraBold.ttf', 'spacing': 1.0, 'shear': 0.0},
]
GENERIC_INDEX = len(LIVERIES) - 1

# Leasing and old-stock variants (#360): lessor boxes, most with the leasing company's name small at the top left, no line
# wordmark and no fixed owner code (the real number comes from the box id in the close-up). The renderer (modules/boxLivery.ts) draws about half the yard in these,
# picked by a hash of the box id with `weight`: real yards are rust, oxblood and brown dominated. Tiles follow LIVERIES
# in the atlas, so LIVERIES (and the vessel atlas that mirrors it) keep their indices and GENERIC_INDEX.
LEASING_LIVERIES = [
    {'leasing': 'rust', 'weight': 4, 'line': None, 'owner': '', 'body': '#a34a34', 'text': '#ffffff', 'wordmark': 'TRITON',
     'font': 'Archivo-ExtraBold.ttf', 'spacing': 1.0, 'shear': 0.0},
    {'leasing': 'oxblood', 'weight': 3, 'line': None, 'owner': '', 'body': '#74292b', 'text': '#ffffff', 'wordmark': 'TEXTAINER',
     'font': 'Archivo-ExtraBold.ttf', 'spacing': 1.0, 'shear': 0.0},
    {'leasing': 'brown', 'weight': 3, 'line': None, 'owner': '', 'body': '#8e3f31', 'text': '#ffffff', 'wordmark': 'CAI',
     'font': 'Archivo-ExtraBold.ttf', 'spacing': 1.0, 'shear': 0.0},
    {'leasing': 'dull blue', 'weight': 1, 'line': None, 'owner': '', 'body': '#2c568c', 'text': '#ffffff', 'wordmark': 'FLORENS',
     'font': 'Archivo-ExtraBold.ttf', 'spacing': 1.0, 'shear': 0.0},
    {'leasing': 'faded green', 'weight': 1, 'line': None, 'owner': '', 'body': '#3f7d62', 'text': '#ffffff', 'wordmark': 'BEACON',
     'font': 'Archivo-ExtraBold.ttf', 'spacing': 1.0, 'shear': 0.0},
    {'leasing': 'grey', 'weight': 1, 'line': None, 'owner': '', 'body': '#62686d', 'text': '#ffffff', 'wordmark': '',
     'font': 'Archivo-ExtraBold.ttf', 'spacing': 1.0, 'shear': 0.0},
    {'leasing': 'off-white', 'weight': 1, 'line': None, 'owner': '', 'body': '#d8d5ca', 'text': '#1d1d1b', 'wordmark': '',
     'font': 'Archivo-ExtraBold.ttf', 'spacing': 1.0, 'shear': 0.0},
]
ATLAS_TILES = LIVERIES + LEASING_LIVERIES
assert len(ATLAS_TILES) <= TILE_COLS * TILE_ROWS


def tile_origin(index):
    """Top-left pixel of tile `index`."""
    return (index % TILE_COLS) * TILE_W, (index // TILE_COLS) * TILE_H


def region_uv_rect(name, index=0):
    """Blender UV rect (u0, v0, u1, v1) of a region in tile `index` (v up)."""
    ox, oy = tile_origin(index)
    x0, y0, x1, y1 = REGIONS[name]
    w, h = ATLAS_W, ATLAS_H
    return (ox + x0) / w, 1 - (oy + y1) / h, (ox + x1) / w, 1 - (oy + y0) / h


def region_uv_point(name, index=0):
    u0, v0, u1, v1 = region_uv_rect(name, index)
    return (u0 + u1) / 2, (v0 + v1) / 2


def shade(hex_colour, factor):
    h = hex_colour.lstrip('#')
    return '#' + ''.join(f'{min(255, round(int(h[i:i + 2], 16) * factor)):02x}' for i in (0, 2, 4))


def atlas_manifest():
    """JSON-safe description of the atlas for the renderer (livery-atlas.json)."""
    return {
        'image': 'embedded in each container GLB (material container_lod0 / container_lod1 baseColorTexture)',
        'size': [ATLAS_W, ATLAS_H],
        'tileCols': TILE_COLS,
        'tileRows': TILE_ROWS,
        'tileSizeUv': [TILE_W / ATLAS_W, TILE_H / ATLAS_H],
        'uvConvention': 'glTF TEXCOORD_0 is authored for tile 0; add (index % tileCols, floor(index / tileCols)) * tileSizeUv per instance',
        'genericIndex': GENERIC_INDEX,
        'liveries': [
            {'index': i, 'line': l['line'], 'ownerPrefix': l['owner'], 'body': l['body'], 'text': l['text'],
             'wordmark': l['wordmark'], 'typeface': l['font'].replace('.ttf', ''),
             'spacing': l['spacing'], 'shear': l['shear'], 'accent': l.get('accent'), 'tag': 'A'}
            for i, l in enumerate(ATLAS_TILES)
        ],
        'leasing': [
            {'index': len(LIVERIES) + i, 'name': l['leasing'], 'weight': l['weight']} for i, l in enumerate(LEASING_LIVERIES)
        ],
        'regions': {k: list(v) for k, v in REGIONS.items()},
        'wordmarkFit': WORDMARK_FIT,
        'standIns': {k: list(v) for k, v in STAND_IN_RECTS.items()},
        'provenance': [
            {'fact': 'line and lessor wordmarks are the brand name set in an open-licence typeface close to the brand typeface, in brand colours', 'tag': 'A'},
            {'fact': 'livery body colours are approximations of each line\'s container colour', 'tag': 'A'},
            {'fact': 'owner prefixes (BIC codes) as used by scenario/builder.ts', 'tag': 'A'},
            {'fact': 'no official logo artwork is included; draw it into the same regions to replace a wordmark', 'tag': 'M'},
        ],
    }


class _Canvas:
    """Draws flat rectangles and text in pixel coordinates (origin top-left)."""

    def __init__(self, fonts_dir):
        self.fonts_dir = fonts_dir
        self.fonts = {}
        self.materials = {}
        self.z = 0.0

    def _mat(self, hex_colour):
        if hex_colour not in self.materials:
            self.materials[hex_colour] = emission_material(f'em-{hex_colour}', hex_colour)
        return self.materials[hex_colour]

    def _next_z(self):
        self.z += 0.01
        return self.z

    def rect(self, x0, y0, x1, y1, colour):
        z = self._next_z()
        mesh = bpy.data.meshes.new('rect')
        mesh.from_pydata([(x0, -y1, z), (x1, -y1, z), (x1, -y0, z), (x0, -y0, z)], [], [(0, 1, 2, 3)])
        mesh.materials.append(self._mat(colour))
        obj = bpy.data.objects.new('rect', mesh)
        bpy.context.scene.collection.objects.link(obj)

    def text(self, body, font_file, colour, cx, cy, max_w, max_h, spacing=1.0, shear=0.0, align='centre', stretch=False):
        """Text no larger than max_w x max_h about cx, cy (cx is the left or right edge with `align`); `stretch` fills both."""
        if not body:
            return
        if font_file not in self.fonts:
            self.fonts[font_file] = bpy.data.fonts.load(os.path.join(self.fonts_dir, font_file))
        curve = bpy.data.curves.new('text', type='FONT')
        curve.body = body
        curve.font = self.fonts[font_file]
        curve.size = 100
        curve.space_character = spacing
        curve.shear = shear
        curve.align_x = 'CENTER'
        curve.align_y = 'CENTER'
        obj = bpy.data.objects.new('text', curve)
        obj.data.materials.append(self._mat(colour))
        bpy.context.scene.collection.objects.link(obj)
        bpy.context.view_layer.update()
        w, h = obj.dimensions.x, obj.dimensions.y
        scale = min(max_w / w, max_h / h)
        obj.scale = (max_w / w, max_h / h, 1) if stretch else (scale, scale, 1)
        obj.location = (0, 0, self._next_z())
        bpy.context.view_layer.update()
        xs = [(obj.matrix_world @ mathutils.Vector(c)).x for c in obj.bound_box]
        ys = [(obj.matrix_world @ mathutils.Vector(c)).y for c in obj.bound_box]
        obj.location.x = cx - {'centre': (min(xs) + max(xs)) / 2, 'left': min(xs), 'right': max(xs)}[align]
        obj.location.y = -cy - (min(ys) + max(ys)) / 2


def _draw_tile(canvas, index, liv):
    ox, oy = tile_origin(index)
    body, text = liv['body'], liv['text']
    number = f"{liv['owner'] or STAND_IN_OWNER} {STAND_IN_SERIAL}"
    small = 'Archivo-ExtraBold.ttf'

    def r(name):
        x0, y0, x1, y1 = REGIONS[name]
        return ox + x0, oy + y0, ox + x1, oy + y1

    canvas.rect(ox, oy, ox + TILE_W, oy + TILE_H, body)
    # Long sides: the wordmark, and the number and type code top right.
    fit = WORDMARK_FIT['lessor' if 'leasing' in liv else 'line']
    for name, (length, height) in SIDE_M.items():
        x0, y0, x1, y1 = r(name)
        w, h = x1 - x0, y1 - y0
        mx, my = w / length, h / height        # pixels per metre
        left = fit['left']
        canvas.text(liv['wordmark'], liv['font'], text, x0 + w * (0.5 if left is None else left), y0 + h * fit['centreY'],
                    w * fit['long' if name == 'side40' else 'short'], h * fit['height'], liv['spacing'], liv['shear'],
                    align='centre' if left is None else 'left')
        if liv.get('accent'):
            canvas.rect(x0 + w * 0.2, y0 + h * 0.84, x1 - w * 0.2, y0 + h * 0.87, liv['accent'])
        canvas.text(number, small, text, x1 - 0.5 * mx, y0 + h * 0.12, 1.19 * mx, 0.143 * my, align='right', stretch=True)
        canvas.text('42G1' if name == 'side40' else '22G1', small, text, x1 - 0.5 * mx, y0 + h * 0.12 + 0.22 * my, 0.39 * mx, 0.143 * my,
                    align='right', stretch=True)
    # Door end: two leaves, centre seam, four locking bars, number, type code and weight plate on the right leaf, approval plate on the left.
    x0, y0, x1, y1 = r('door')
    w, h = x1 - x0, y1 - y0
    mx, my = w / END_M[0], h / END_M[1]
    xc = (x0 + x1) / 2
    canvas.rect(x0, y0, x1, y1, shade(body, 0.94))
    canvas.rect(xc - 0.6, y0, xc + 0.6, y1, shade(body, 0.55))
    canvas.text(number, small, text, xc + 1.02 * mx, y0 + 0.4 * my, 0.78 * mx, 0.082 * my, align='right', stretch=True)
    canvas.text('42G1', small, text, xc + 1.02 * mx, y0 + 0.58 * my, 0.27 * mx, 0.082 * my, align='right', stretch=True)
    for k in range(4):
        canvas.text('30,480 KGS', small, text, xc + 1.02 * mx, y0 + (0.8 + 0.19 * k) * my, 0.36 * mx, 0.05 * my, align='right', stretch=True)
        canvas.text('MAX GROSS', small, text, xc + 0.22 * mx, y0 + (0.8 + 0.19 * k) * my, 0.3 * mx, 0.045 * my, align='left', stretch=True)
    canvas.rect(xc - 0.94 * mx, y0 + 1.6 * my, xc - 0.74 * mx, y0 + 1.75 * my, '#8f9396')
    for frac in DOOR_BAR_FRACS:
        for side in (-1, 1):
            bx = xc + side * frac * LEAF_M * mx
            canvas.rect(bx - 1.0, y0 + h * 0.04, bx + 1.0, y1 - h * 0.04, METAL)
    # Front end wall: the number.
    x0, y0, x1, y1 = r('front')
    w, h = x1 - x0, y1 - y0
    mx, my = w / END_M[0], h / END_M[1]
    canvas.rect(x0, y0, x1, y1, shade(body, 0.97))
    canvas.text(number, small, text, (x0 + x1) / 2, y0 + 0.36 * my, 0.78 * mx, 0.093 * my, stretch=True)
    canvas.rect(*r('solid'), body)
    canvas.rect(*r('dark'), shade(body, 0.45))
    canvas.rect(*r('metal'), METAL)


def render_atlas(path, fonts_dir, samples=16):
    """Renders the 2048 x 3072 livery atlas as a PNG (Cycles, emission only, orthographic)."""
    from .blender import reset_scene
    scene = reset_scene()
    canvas = _Canvas(fonts_dir)
    canvas.rect(0, 0, ATLAS_W, ATLAS_H, '#808080')
    for i, liv in enumerate(ATLAS_TILES):
        _draw_tile(canvas, i, liv)
    cam = bpy.data.objects.new('atlas-camera', bpy.data.cameras.new('atlas-camera'))
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = max(ATLAS_W, ATLAS_H)  # sensor fit AUTO: the scale spans the longer side
    cam.data.clip_start = 0.1
    cam.data.clip_end = 100
    cam.location = (ATLAS_W / 2, -ATLAS_H / 2, 50)
    scene.collection.objects.link(cam)
    scene.camera = cam
    world = bpy.data.worlds.new('none')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = hex_to_linear('#000000')
    scene.world = world
    scene.render.resolution_x = ATLAS_W
    scene.render.resolution_y = ATLAS_H
    scene.render.resolution_percentage = 100
    scene.cycles.samples = samples
    scene.cycles.max_bounces = 0
    scene.cycles.filter_width = 1.2
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.render.image_settings.color_depth = '8'
    scene.render.image_settings.compression = 90
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


# Corrugation profile over one pitch (u in [0, 1)): valley, slope, rib top, slope, valley. Used by the hero faces, and by
# the renderer's shader for every other level (modules/boxPaint.ts, checked by tests/generator-constants.test.ts).
RIB_BASE_HALF = 0.30   # fraction of the pitch
RIB_TOP_HALF = 0.175
RIB_DEPTH_M = 0.038
