"""Hero SHC body (#275): a detailed shuttle carrier body, shown in place of `shc.glb` LOD0 near the camera.

The body is `shc.py` LOD0 without the `spreader` subtree (spreader and its four twist-locks): the #273 hero spreader
already replaces those under LOD0's `spreader` node and keeps working unchanged. Same root frame as `shc.glb` (origin =
ground contact below the frame centre, Blender X = front, Z = up), same rig node names, pivots and axes, imported from
`shc.py` rather than copied:

  hero-shc > LOD0 > frame                      static: shc.py frame + leg-head sprockets, bolts, access plates, cab
                                               interior with the operator, wipers, cab handrails, conduits
                    glass                      the cab's see-through panes, material shc_glass
                    plates                     fleet-number plates, material shc_plate (the renderer finds it by name)
                    steer_fl|fr|rl|rr > steer_*_geo
                      wheel_* > wheel_*_geo    tyre with geometric chevron tread lugs, sidewall ribs, dished rim with 10 nuts
                    hoist > hoist_geo          shc.py hoist + chain stubs and hazard bands on the beam ends

Rig nodes are empties at the pivot with the mesh in `<name>_geo` (as in shc.glb). Three materials, the shc.glb atlas
(`shc_atlas`), plates (`shc_plate`) and glass (`shc_glass`): 12 meshes, 12 draw calls. Deterministic.
"""
import math

import bpy

from . import shc as S
from .blender import empty, hex_to_linear, textured_material

NAME = 'hero-shc'
LUGS = 36          # chevron tread lugs per tyre half
TYRE_SEGS = 72
NUTS = 10


# ---- wheel -------------------------------------------------------------------
def _sector_block(p, a0, a1, r0, r1, y0, y1, swatch):
    """A block between two angles about the Blender Y axle, radii r0..r1, axle offsets y0..y1 (no inner face)."""
    def pt(r, y, a):
        return (r * math.cos(a), y, r * math.sin(a))
    uv = [S.ATLAS_SPEC.swatch_uv(swatch)] * 4
    am = (a0 + a1) / 2
    radial = (math.cos(am), 0, math.sin(am))
    p.m.quad([pt(r1, y0, a0), pt(r1, y0, a1), pt(r1, y1, a1), pt(r1, y1, a0)], uv, outward=radial)
    for a, s in ((a0, -1), (a1, 1)):
        tangent = (-math.sin(a) * s, 0, math.cos(a) * s)
        p.m.quad([pt(r0, y0, a), pt(r1, y0, a), pt(r1, y1, a), pt(r0, y1, a)], uv, outward=tangent)
    for y, s in ((y0, -1), (y1, 1)):
        p.m.quad([pt(r0, y, a0), pt(r1, y, a0), pt(r1, y, a1), pt(r0, y, a1)], uv, outward=(0, s, 0))


def wheel_mesh():
    """One large single tyre on a dished white rim, axle origin, rolls about Blender Y. The tread is a recessed band with
    raised chevron lugs reaching the full tyre radius (S.TYRE_R), so the rolling radius and the bounds match shc.glb."""
    p = S.Part()
    w, r = S.TYRE_W / 2, S.TYRE_R
    base = r - 0.035
    half = [(S.RIM_R, w - 0.05), (S.RIM_R + 0.03, w - 0.015), (0.62, w - 0.004), (0.74, w), (r - 0.12, w - 0.015), (r - 0.05, w - 0.06), (base, w - 0.1)]
    p.lathe((0, 0, 0), 'y', [(rho, -h) for rho, h in half] + [(rho, h) for rho, h in reversed(half)], TYRE_SEGS, 'rubber', (0.2, -1))
    pitch = 2 * math.pi / LUGS
    for i in range(LUGS):
        for side, off in ((-1, 0.0), (1, 0.5)):   # staggered halves read as a chevron
            a0 = (i + off) * pitch
            y0, y1 = (-w * 0.82, -w * 0.06) if side < 0 else (w * 0.06, w * 0.82)
            _sector_block(p, a0, a0 + pitch * 0.62, base - 0.005, r, y0, y1, 'rubber')
    for sgn in (-1, 1):
        for rho in (0.6, 0.8):   # raised sidewall ribs
            p.lathe((0, 0, 0), 'y', [(rho + 0.012, sgn * (w - 0.012)), (rho, sgn * (w + 0.008)), (rho - 0.012, sgn * (w - 0.012))], 40, 'rubber', (1, sgn))
        S.rim(p, sgn, 40, 0)
        for i in range(NUTS):
            a = i * 2 * math.pi / NUTS
            x, z = 0.33 * math.cos(a), 0.33 * math.sin(a)
            f = 'a+' if sgn > 0 else 'a-'
            p.revolve((x, 0, z), 'y', [(0.032, sgn * (w - 0.2), 'r', 'zinc'), (0.032, sgn * (w - 0.13), f, 'zinc'), (0.0, sgn * (w - 0.13), f, 'zinc')], 6, lambda k, e: 'zinc')
        p.beam((0.42, sgn * (w - 0.1), 0.0), (0.46, sgn * (w - 0.02), 0.0), 0.02, 0.02, 'black')   # valve stem
    return p


# ---- steering, hoist ---------------------------------------------------------
def steer_mesh():
    p = S.steer_mesh(0)
    fork_y = S.TYRE_W / 2 + 0.07
    top = 1.75 - S.AXLE_Z
    for sy in (-1, 1):   # stiffener down each fork leg, axle bolts, brake line
        y = sy * (fork_y + 0.06)
        p.prism([(-0.03, top), (-0.03, 0.18), (0.03, 0.18), (0.03, top)], y, y + sy * 0.05, 'red')
        for i in range(6):
            a = i * math.pi / 3
            p.cbox((0.085 * math.cos(a), sy * (fork_y + 0.105), 0.085 * math.sin(a)), (0.025, 0.02, 0.025), 'zinc')
        p.beam((0.12, y, top), (0.12, y, 0.1), 0.025, 0.025, 'black')
    for y in (-0.42, 0.42):
        p.revolve((-0.45, y, top - 0.07), 'z', [(0.07, -0.06, 'r', 'dark'), (0.07, 0.12, 'a+', 'dark'), (0.0, 0.12, 'a+', 'dark')], 10, lambda k, e: 'dark')   # cylinder clevis
    return p


def hoist_mesh():
    p = S.hoist_mesh(0)
    z0 = 0.5
    for sx in (-1, 1):
        for sy in (-1, 1):
            # hazard bands on the beam ends, outer faces (clear of the guide shoes at x = +-3.0)
            p.plate((sx * 2.5 + sy * 0.3, sy * 1.94, z0 + 0.04), (-sy, 0, 0), (0, 0, 1), 0.6, 0.37, 'hazard', normal=(0, sy, 0))
            # hoist chain from the frame corner up to the sprockets (travels with the frame), links as alternating plates
            cx, cy = sx * 2.83, sy * 1.8
            for k in range(6):
                z = z0 + 0.5 + k * 0.1
                if k % 2 == 0:
                    p.box((cx - 0.04, cy - 0.012, z), (cx + 0.04, cy + 0.012, z + 0.11), 'steel')
                else:
                    p.box((cx - 0.012, cy - 0.04, z), (cx + 0.012, cy + 0.04, z + 0.11), 'steel')
    return p


# ---- frame -------------------------------------------------------------------
def cab_interior(p):
    """What shows through the cab's glass: floor, swivel seat with armrest consoles, screens, and the operator."""
    cx0, cx1, cy0, cy1, cz0 = S.CAB
    x, y = cx0 + 0.95, (cy0 + cy1) / 2
    z = cz0
    p.box((cx0 + 0.03, cy0 + 0.03, z + 0.01), (cx1 - S.CAB_RAKE - 0.03, cy1 - 0.03, z + 0.03), 'seat', ('+z',))
    p.box((cx0 + 0.03, cy0 + 0.03, z + S.CAB_H - 0.03), (cx1 - 0.1, cy1 - 0.03, z + S.CAB_H - 0.01), 'grey', ('-z',))
    p.revolve((x, y, z), 'z', [(0.16, 0.02, 'r', 'dark'), (0.1, 0.4, 'r', 'dark')], 10, lambda k, e: 'dark')
    p.soft_box((x - 0.26, y - 0.27, z + 0.4), (x + 0.28, y + 0.27, z + 0.54), 'seat', 0.04)
    p.soft_box((x - 0.32, y - 0.26, z + 0.5), (x - 0.18, y + 0.26, z + 1.15), 'seat', 0.04)
    p.soft_box((x - 0.31, y - 0.14, z + 1.18), (x - 0.2, y + 0.14, z + 1.38), 'seat', 0.03)
    for s in (-1, 1):   # armrest consoles with joysticks
        p.soft_box((x - 0.1, y + s * 0.38 - 0.09, z + 0.62), (x + 0.45, y + s * 0.38 + 0.09, z + 0.74), 'dark', 0.02)
        p.beam((x + 0.34, y + s * 0.38, z + 0.74), (x + 0.36, y + s * 0.38, z + 0.9), 0.04, 0.04, 'black')
        p.beam((x + 0.05, y + s * 0.38, z + 0.03), (x + 0.05, y + s * 0.38, z + 0.62), 0.07, 0.07, 'dark')
    for s, t in ((-1, 0.0), (1, 0.0)):   # two screens on a post by the front corner posts
        c = (cx1 - 0.55, y + s * 0.72, z + 1.05)
        p.cbox(c, (0.05, 0.42, 0.3), 'dark')
        p.lens((c[0] - 0.03, c[1], c[2]), (0.01, 0.37, 0.25), 'screen', 'x', -1)
        p.beam((c[0] + 0.02, c[1], z), (c[0] + 0.02, c[1], z + 0.95), 0.05, 0.05, 'dark')
    # the operator: hi-vis vest, dark trousers, white helmet
    p.soft_box((x - 0.17, y - 0.21, z + 0.55), (x + 0.07, y + 0.21, z + 1.12), 'vest', 0.07, 2)
    p.box((x - 0.172, y - 0.215, z + 0.78), (x + 0.075, y + 0.215, z + 0.83), 'zinc', ('+x', '-x', '+y', '-y'))
    p.lathe((x - 0.04, y, z + 1.1), 'z', [(0.06, 0.0), (0.09, 0.08), (0.1, 0.16), (0.09, 0.22)], 12, 'skin', (1, 0))
    p.lathe((x - 0.04, y, z + 1.27), 'z', [(0.15, 0.0), (0.125, 0.02), (0.12, 0.08), (0.08, 0.14), (0.005, 0.16)], 12, 'white', (1, 0.2))
    for s in (-1, 1):
        p.beam((x, y + s * 0.1, z + 0.6), (x + 0.42, y + s * 0.12, z + 0.6), 0.15, 0.14, 'dark')       # thigh
        p.beam((x + 0.42, y + s * 0.12, z + 0.64), (x + 0.5, y + s * 0.12, z + 0.06), 0.12, 0.12, 'dark')
        p.beam((x - 0.04, y + s * 0.26, z + 1.05), (x + 0.03, y + s * 0.34, z + 0.8), 0.1, 0.1, 'vest')     # arms to the joysticks
        p.beam((x + 0.03, y + s * 0.34, z + 0.8), (x + 0.33, y + s * 0.38, z + 0.86), 0.08, 0.08, 'skin')


def frame_mesh():
    """Returns (frame, glass): shc.py's frame with the finer detail, and the cab's see-through panes."""
    glass = S.Part()
    p = S.frame_mesh(0, glass)
    LW = S.LEG_W / 2
    for _, sx, sy in S.CORNERS:
        cx, cy = sx * S.LEG_X, sy * S.LEG_Y
        # chain sprocket at the leg head, inner face: a toothed disc on a shaft
        iy = cy - sy * (LW + 0.12)
        p.revolve((cx - sx * 0.25, iy, S.TOP_UNDER - 0.3), 'y', [(0.0, -0.04, 'a-', 'dark'), (0.2, -0.04, 'r', 'dark'), (0.2, 0.04, 'a+', 'dark'), (0.0, 0.04, 'a+', 'dark')],
                  16, lambda k, e: 'dark')
        for t in range(12):
            a = t * math.pi / 6
            px, pz = cx - sx * 0.25 + 0.22 * math.cos(a), S.TOP_UNDER - 0.3 + 0.22 * math.sin(a)
            p.cbox((px, iy, pz), (0.05, 0.06, 0.05), 'steel')
        p.beam((cx - sx * 0.25, cy - sy * LW, S.TOP_UNDER - 0.3), (cx - sx * 0.25, iy - sy * 0.06, S.TOP_UNDER - 0.3), 0.07, 0.07, 'zinc')
        # bolts round the head flange, lifting lug, access plate with its bolts
        for k in range(4):
            u = -0.3 + k * 0.2
            for f in (-1, 1):
                p.cbox((cx + u, cy + f * (LW + 0.05), S.TOP_UNDER - 0.11), (0.04, 0.03, 0.04), 'zinc')
                p.cbox((cx + f * (LW + 0.05), cy + u, S.TOP_UNDER - 0.11), (0.03, 0.04, 0.04), 'zinc')
        ox = cx + sx * LW
        p.box((ox, cy - 0.22, 5.1), (ox + sx * 0.02, cy + 0.22, 5.7), 'red')
        for dy in (-0.18, 0.18):
            for z in (5.15, 5.65):
                p.cbox((ox + sx * 0.03, cy + dy, z), (0.02, 0.035, 0.035), 'zinc')
    cx0, cx1, cy0, cy1, cz0 = S.CAB
    ch = S.CAB_H
    cab_interior(p)
    # wipers on the leaning front screen
    rake = S.CAB_RAKE
    fx = lambda z: cx1 - rake + rake * z / ch + 0.04
    for y in (cy0 + 0.75, cy1 - 0.45):
        p.beam((fx(0.28), y, cz0 + 0.28), (fx(1.05), y - 0.3, cz0 + 1.05), 0.025, 0.02, 'black')
        p.beam((fx(0.7), y - 0.32, cz0 + 0.7), (fx(1.4), y - 0.28, cz0 + 1.4), 0.03, 0.015, 'black')
    # cab roof handrail
    rz = cz0 + ch + 0.16
    xs, ys = (cx0 - 0.05, cx1 - 0.2), (cy0 - 0.05, cy1 + 0.05)
    for x in xs:
        for y in ys:
            p.box((x - 0.018, y - 0.018, rz), (x + 0.018, y + 0.018, rz + 0.42), 'yellow')
        p.box((x - 0.018, ys[0], rz + 0.4), (x + 0.018, ys[1], rz + 0.436), 'yellow')
    for y in ys:
        p.box((xs[0], y - 0.018, rz + 0.4), (xs[1], y + 0.018, rz + 0.436), 'yellow')
    # cable conduit and junction boxes along the inside of the top beams
    for sy in (-1, 1):
        yi = sy * (S.LEG_Y - LW - 0.04)
        p.box((-2.8, yi - 0.03, 6.75), (2.8, yi + 0.03, 6.83), 'dark')
        for x in (-1.9, 1.9):
            p.soft_box((x - 0.18, yi - 0.09, 6.62), (x + 0.18, yi + 0.04, 6.95), 'grey', 0.02)
    return p, glass


# ---- the asset -----------------------------------------------------------------
RIG = [(f'steer_{n}', (sx * S.LEG_X, sy * S.LEG_Y, S.AXLE_Z)) for n, sx, sy in S.CORNERS]


def _gl(p):
    return [round(p[0], 4), round(p[2], 4), round(-p[1] + 0.0, 4)]


def glass_material():
    """Tinted see-through cab glass (`shc_glass`, alpha blended)."""
    mat = bpy.data.materials.new('shc_glass')
    mat.use_nodes = True
    mat.blend_method = 'BLEND'
    mat.use_backface_culling = True
    bsdf = mat.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = hex_to_linear('#15242b')
    bsdf.inputs['Roughness'].default_value = 0.05
    bsdf.inputs['Alpha'].default_value = 0.45
    return mat


def build(atlas_image, plate_image, rough_image, emissive_image):
    """Builds the hero body; returns (root, info)."""
    material = S.atlas_material(atlas_image, rough_image, emissive_image)
    plate_material = textured_material('shc_plate', plate_image, roughness=0.5, metallic=0.1)
    root = empty(NAME)
    lod = empty('LOD0', root)
    tris = 0
    meshes = 0
    lo, hi = [1e9] * 3, [-1e9] * 3

    def obj(part, name, mat, parent, origin):
        nonlocal tris, meshes
        for v in part.m.verts:
            for i in range(3):
                lo[i], hi[i] = min(lo[i], v[i] + origin[i]), max(hi[i], v[i] + origin[i])
        tris += part.triangles
        meshes += 1
        return part.m.to_object(name, mat, parent)

    def rig(part, name, parent, loc, origin):
        node = empty(name, parent, loc)
        obj(part, name + '_geo', material, node, origin)
        return node

    frame, glass = frame_mesh()
    steers = [steer_mesh() for _ in RIG]
    S.shade_together([(frame, (0, 0, 0))] + [(m, pivot) for m, (_, pivot) in zip(steers, RIG)])
    obj(frame, 'frame', material, lod, (0, 0, 0))
    obj(glass, 'glass', glass_material(), lod, (0, 0, 0))
    obj(S.plates_mesh(), 'plates', plate_material, lod, (0, 0, 0))
    wheel, hoist = wheel_mesh(), hoist_mesh()
    for part in (wheel, hoist):   # moving parts are shaded on their own
        S.shade_together([(part, (0, 0, 0))])
    for mesh, (name, pivot), (c, _, _) in zip(steers, RIG, S.CORNERS):
        steer = rig(mesh, name, lod, pivot, pivot)
        rig(wheel, f'wheel_{c}', steer, (0, 0, 0), pivot)
    rig(hoist, 'hoist', lod, (0, 0, S.ATTACH_Z), (0, 0, S.ATTACH_Z))
    bounds = {'min': [round(lo[0], 4), round(lo[2], 4), round(-hi[1], 4)], 'max': [round(hi[0], 4), round(hi[2], 4), round(-lo[1], 4)]}
    return root, {'name': NAME, 'triangles': tris, 'meshes': meshes, 'bounds': bounds}


def sidecar(info):
    b = info['bounds']
    size = [round(b['max'][i] - b['min'][i], 3) for i in range(3)]
    nodes = [
        {'name': 'LOD0', 'parent': NAME, 'role': 'lod', 'description': 'the only level; same frame as shc.glb LOD0, without the spreader subtree'},
        {'name': 'frame', 'parent': 'LOD0', 'role': 'mesh', 'description': 'shc.py frame plus leg-head sprockets, flange bolts, access plates, cab interior with the operator, wipers, roof handrail, cable conduits'},
        {'name': 'glass', 'parent': 'LOD0', 'role': 'mesh', 'description': 'see-through tinted cab panes in material shc_glass'},
        {'name': 'plates', 'parent': 'LOD0', 'role': 'mesh', 'description': 'fleet-number plates in material shc_plate (authored for tile 0, as shc.glb)'},
    ]
    for (name, pivot), (c, _, _) in zip(RIG, S.CORNERS):
        nodes.append({'name': name, 'parent': 'LOD0', 'role': 'rig', 'pivot': _gl(pivot), 'axis': '+Y', 'description': 'steering knuckle and fork'})
        nodes.append({'name': f'wheel_{c}', 'parent': name, 'role': 'rig', 'pivot': _gl(pivot), 'axis': '+Z', 'description': 'tyre with tread lugs on a rim with nuts'})
    nodes.append({'name': 'hoist', 'parent': 'LOD0', 'role': 'rig', 'pivot': _gl((0, 0, S.ATTACH_Z)), 'axis': '+Y',
                  'description': 'lifting frame with chain stubs and hazard bands; the hero spreader hangs below it (not in this file)'})
    for rig in [n for n in nodes if n['role'] == 'rig']:
        nodes.append({'name': rig['name'] + '_geo', 'parent': rig['name'], 'role': 'mesh', 'description': 'mesh of ' + rig['name']})
    limits = {}
    for c, _, _ in S.CORNERS:
        limits[f'steer_{c}'] = {'type': 'rotation', 'axis': '+Y', 'minDeg': -35, 'maxDeg': 35, 'rest': 0, 'tag': 'A'}
        limits[f'wheel_{c}'] = {'type': 'rotation', 'axis': '+Z', 'minDeg': -360, 'maxDeg': 360, 'rest': 0, 'continuous': True, 'tag': 'A'}
    limits['hoist'] = {'type': 'translation', 'axis': '+Y', 'minM': -S.HOIST_TRAVEL, 'maxM': 0, 'rest': 0, 'tag': 'A'}
    return {
        'asset': NAME,
        'kind': 'hero-shc',
        'version': 1,
        'generator': 'src/sims/terminal-twin/assets/generators/build.py --only hero-equipment',
        'units': 'm',
        'dimensions': {'lengthM': size[0], 'widthM': size[2], 'heightM': size[1], 'boundsMin': b['min'], 'boundsMax': b['max'], 'tag': 'A',
                       'source': 'shc.glb LOD0 without the spreader subtree (same origin, axes and extents; tests/hero-shc-asset.test.ts compares them)'},
        'axes': {'up': '+Y', 'length': '+X (front, cab end)', 'width': '+Z', 'origin': 'ground contact below the frame centre', 'handedness': 'right-handed, glTF'},
        'heroEquipment': {
            'kind': 'shc-body', 'sourceAsset': 'shc', 'replaces': 'LOD0',
            'attach': "add LOD0 under the SHC's root beside its own LOD0 (identity transform) and drive the rig nodes with the same values as LOD0's nodes of the same name; the spreader stays LOD0's (or the #273 hero spreader) and is not in this file",
            'leftOut': ['spreader', 'spreader_tele_fore', 'spreader_tele_aft', 'twistlock_fl', 'twistlock_fr', 'twistlock_rl', 'twistlock_rr'],
            'materials': {'shc_atlas': 'the shc.glb atlas', 'shc_glass': 'alpha-blended cab glass', 'shc_plate': 'fleet-number plates; the renderer offsets the UVs per SHC as for shc.glb'},
        },
        'nodes': nodes,
        'travelLimits': limits,
        'attachPoints': [],
        'groundContact': {'y': 0, 'points': [f'wheel_{c}' for c, _, _ in S.CORNERS], 'tag': 'V'},
        'lods': {'LOD0': {'triangles': info['triangles'], 'meshes': info['meshes']}},
        'provenance': [
            {'fact': 'frame, pivots, tyre radius and overall extents from shc.py LOD0', 'tag': 'A', 'source': 'tt_assets/shc.py'},
            {'fact': 'chevron tread lugs, sidewall ribs, rim nuts, sprockets and chains, bolts, cab interior and operator, wipers, handrails, conduits',
             'tag': 'A', 'source': 'generic shuttle carrier detail; no manufacturer drawing'},
        ],
    }
