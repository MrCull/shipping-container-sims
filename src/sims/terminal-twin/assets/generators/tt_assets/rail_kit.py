"""Modelling and baking for the trains (#564): solids cut and rounded in Blender, one painted and worn texture set per model.

Coordinates of every helper are the scene's: x along the track, y up from the rail top, z across (+z towards the viewer of a
side elevation whose x runs to the right). `mesh_of` turns them into Blender's Z-up. A solid carries its paint as face
attributes; `bake` turns paint, livery drawings, dirt, rust and worn edges into colour, roughness, metal, occlusion and normal maps.
"""
import math

import bmesh
import bpy
import mathutils
import numpy as np

from . import blender as B

V = mathutils.Vector


def P(p):
    """Scene to Blender."""
    return V((p[0], -p[2], p[1]))


def turn(r):
    """A scene rotation (radians about x, y, z) as a Blender matrix."""
    m = mathutils.Matrix.Rotation(r[0], 4, V((1, 0, 0))) @ mathutils.Matrix.Rotation(r[1], 4, V((0, 0, 1))) @ mathutils.Matrix.Rotation(-r[2], 4, V((0, 1, 0)))
    return m


class Paint:
    """Colour (sRGB hex), roughness, metalness, how much dirt it takes (0 to 1) and whether the livery drawing covers it."""

    def __init__(self, colour, rough=0.55, metal=0.0, dirt=0.5, livery=0.0):
        self.rgb = B.hex_to_linear(colour)[:3]
        self.pbr = (rough, metal, dirt)
        self.livery = livery

    def with_livery(self):
        p = Paint('#000000', *self.pbr, livery=1.0)
        p.rgb = self.rgb
        return p


class Kit:
    """Collects painted solids. `detail` False leaves out what is smaller than `small` and rounds nothing."""

    def __init__(self, detail=True, small=0.3):
        self.detail = detail
        self.small = small
        self.bm = bmesh.new()
        self.layers = [self.bm.faces.layers.float_vector.new(n) for n in ('Tint', 'Pbr')] + [self.bm.faces.layers.float.new('Livery')]
        self.stack = [mathutils.Matrix.Identity(4)]

    # placing
    def at(self, p, r=(0, 0, 0), scale=(1, 1, 1)):
        kit = self

        class Placed:
            def __enter__(self):
                kit.stack.append(kit.stack[-1] @ (mathutils.Matrix.Translation(P(p)) @ turn(r) @ mathutils.Matrix.Diagonal(V((scale[0], scale[2], scale[1], 1)))))

            def __exit__(self, *_):
                kit.stack.pop()
        return Placed()

    def add(self, bm, paint, p=(0, 0, 0), r=(0, 0, 0), smooth=False, keep=False):
        """Takes over `bm` (Blender axes, about its own origin)."""
        if not self.detail and not keep:
            size = [max(c) - min(c) for c in zip(*(v.co for v in bm.verts))]
            if max(size) < self.small or sorted(size)[1] < 0.05:
                bm.free()
                return
        m = self.stack[-1] @ mathutils.Matrix.Translation(P(p)) @ turn(r)
        flip = m.determinant() < 0
        verts = [self.bm.verts.new(m @ v.co) for v in bm.verts]
        bm.verts.index_update()
        tint, pbr, livery = self.layers
        for f in bm.faces:
            loop = [verts[v.index] for v in f.verts]
            g = self.bm.faces.new(reversed(loop) if flip else loop)
            g[tint], g[pbr], g[livery] = V(paint.rgb), V(paint.pbr), paint.livery
            g.smooth = smooth or f.smooth
        bm.free()

    # solids
    def box(self, size, p, paint, r=(0, 0, 0), bevel=0.0, keep=False):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        for v in bm.verts:
            v.co = V((v.co.x * size[0], v.co.y * size[2], v.co.z * size[1]))
        if bevel and self.detail:
            bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, min(size) * 0.45), segments=1 if bevel < 0.03 else 2, affect='EDGES', profile=0.5)
        self.add(bm, paint, p, r, keep=keep)

    def cyl(self, radius, length, p, paint, axis='y', seg=20, r2=None, bevel=0.0, keep=False):
        bm = bmesh.new()
        n = seg if self.detail else max(6, min(10, seg // 2))
        bmesh.ops.create_cone(bm, cap_ends=True, segments=n, radius1=radius, radius2=radius if r2 is None else r2, depth=length)
        if bevel and self.detail:
            rim = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6]
            bmesh.ops.bevel(bm, geom=rim, offset=bevel, segments=1, affect='EDGES')
        for f in bm.faces:
            f.smooth = abs(f.normal.z) < 0.5
        turned = {'y': None, 'x': mathutils.Matrix.Rotation(math.pi / 2, 4, 'Y'), 'z': mathutils.Matrix.Rotation(math.pi / 2, 4, 'X')}[axis]
        if turned:
            bm.transform(turned)
        self.add(bm, paint, p, keep=keep)

    def lathe(self, profile, p, paint, axis='z', seg=32, keep=False, ring=False):
        """A turned solid: `profile` is [(radius, along)...], closed on the axis by its caps, or on itself (`ring`, a tyre)."""
        bm = bmesh.new()
        n = seg if self.detail else 12
        rings = [[bm.verts.new((rho * math.cos(2 * math.pi * k / n), rho * math.sin(2 * math.pi * k / n), h)) for k in range(n)] for rho, h in profile]
        for a, b in zip(rings, [*rings[1:], rings[0]] if ring else rings[1:]):
            for k in range(n):
                bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k])).smooth = True
        if not ring:
            bm.faces.new(reversed(rings[0]))
            bm.faces.new(rings[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        # sharp where the profile turns: split the rings there
        if axis == 'z':
            bm.transform(mathutils.Matrix.Rotation(math.pi / 2, 4, 'X'))
        elif axis == 'x':
            bm.transform(mathutils.Matrix.Rotation(math.pi / 2, 4, 'Y'))
        self.add(bm, paint, p, keep=keep)

    def tube(self, points, radius, paint, seg=6, smooth_path=0, keep=False):
        """A round bar or hose through `points`; `smooth_path` puts that many points between two (a curve)."""
        pts = [P(q) for q in points]
        if smooth_path:
            pts = spline(pts, smooth_path if self.detail else 1)
        n = seg if self.detail else 3
        if not self.detail and radius < 0.03 and not keep:
            return
        bm = bmesh.new()
        rings = []
        up = None
        for i, q in enumerate(pts):
            d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            if up is None:
                up = d.orthogonal().normalized()
            up = (up - d * up.dot(d)).normalized()
            side = d.cross(up)
            rings.append([bm.verts.new(q + (up * math.cos(2 * math.pi * k / n) + side * math.sin(2 * math.pi * k / n)) * radius) for k in range(n)])
        for a, b in zip(rings, rings[1:]):
            for k in range(n):
                bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k])).smooth = True
        bm.faces.new(reversed(rings[0]))
        bm.faces.new(rings[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        self.add(bm, paint, keep=True)

    def spring(self, radius, height, p, paint, turns=5, wire=0.018):
        """A coil spring standing at `p` (its foot)."""
        if not self.detail:
            return None
        steps = turns * 8
        self.tube([(p[0] + radius * math.cos(2 * math.pi * k / 8), p[1] + wire + (height - 2 * wire) * k / steps, p[2] + radius * math.sin(2 * math.pi * k / 8)) for k in range(steps + 1)], wire, paint, seg=4)

    def prism(self, outline, depth, p, paint, axis='z', bevel=0.0, r=(0, 0, 0), keep=False):
        """An outline extruded by `depth`, centred. Outline axes: 'z' (x, y), 'x' (z, y), 'y' (x, z)."""
        self.add(prism_mesh(outline, depth, axis, bevel if self.detail else 0), paint, p, r, keep=keep)

    def solid(self, obj, paint, top=None):
        """A finished Blender object (see `Solid`) as it stands, what faces up painted `top`."""
        for part, colour in ((0, paint), (1, top)):
            if colour is None:
                continue
            bm = bmesh.new()
            bm.from_mesh(obj.data)
            if top is not None:
                bmesh.ops.delete(bm, geom=[f for f in bm.faces if (f.normal.z > 0.5) != bool(part)], context='FACES')
            self.add(bm, colour, keep=True)

    def tube_ring(self, radius, width, p, paint, seg=40):
        """The bare rim of a wheel, an open band about the z axis."""
        bm = bmesh.new()
        rings = [[bm.verts.new((radius * math.cos(2 * math.pi * i / seg), h, radius * math.sin(2 * math.pi * i / seg))) for i in range(seg)] for h in (-width / 2, width / 2)]
        for i in range(seg):
            bm.faces.new((rings[0][i], rings[1][i], rings[1][(i + 1) % seg], rings[0][(i + 1) % seg])).smooth = True
        self.add(bm, paint, p, keep=True)

    @property
    def triangles(self):
        return sum(len(f.verts) - 2 for f in self.bm.faces)

    def to_object(self, name, sharp_deg=38):
        mesh = bpy.data.meshes.new(name)
        self.bm.to_mesh(mesh)
        for p in mesh.polygons:
            p.use_smooth = True
        mesh.set_sharp_from_angle(angle=math.radians(sharp_deg))
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj


def spline(pts, between):
    out = []
    for i in range(len(pts) - 1):
        a, b, c, d = pts[max(i - 1, 0)], pts[i], pts[i + 1], pts[min(i + 2, len(pts) - 1)]
        for k in range(between):
            t = k / between
            out.append(0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return out + [pts[-1]]


def prism_mesh(outline, depth, axis='z', bevel=0.0):
    bm = bmesh.new()

    def at(a, b, h):
        return P({'z': (a, b, h), 'x': (h, b, a), 'y': (a, h, b)}[axis])
    lo = [bm.verts.new(at(a, b, -depth / 2)) for a, b in outline]
    hi = [bm.verts.new(at(a, b, depth / 2)) for a, b in outline]
    bm.faces.new(lo)
    bm.faces.new(reversed(hi))
    n = len(lo)
    for i in range(n):
        bm.faces.new((lo[i], hi[i], hi[(i + 1) % n], lo[(i + 1) % n]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=1 if bevel < 0.03 else 2, affect='EDGES', profile=0.5)
    return bm


class Solid:
    """A solid made by cutting: starts as an extruded outline, `and_` keeps what lies in another, `cut` takes one away."""

    def __init__(self, outline, depth, axis='z', at=(0, 0, 0), bevel=0.0):
        self.obj = self._object(outline, depth, axis, at, bevel)

    @staticmethod
    def _object(outline, depth, axis, at, bevel=0.0):
        mesh = bpy.data.meshes.new('solid')
        bm = prism_mesh(outline, depth, axis, bevel)
        bm.transform(mathutils.Matrix.Translation(P(at)))
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new('solid', mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj

    def _boolean(self, other, operation):
        m = self.obj.modifiers.new('b', 'BOOLEAN')
        m.operation, m.object, m.solver = operation, other, 'EXACT'
        self._apply()
        bpy.data.objects.remove(other)
        return self

    def _apply(self):
        graph = bpy.context.evaluated_depsgraph_get()
        mesh = bpy.data.meshes.new_from_object(self.obj.evaluated_get(graph))
        self.obj.modifiers.clear()
        self.obj.data = mesh

    def and_(self, outline, depth, axis, at=(0, 0, 0), bevel=0.0):
        return self._boolean(self._object(outline, depth, axis, at, bevel), 'INTERSECT')

    def cut(self, outline, depth, axis, at=(0, 0, 0), bevel=0.0):
        return self._boolean(self._object(outline, depth, axis, at, bevel), 'DIFFERENCE')

    def cut_box(self, size, at, r=(0, 0, 0), bevel=0.0):
        w, h, d = size
        o = self._object([(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)], d, 'z', (0, 0, 0), bevel)
        o.data.transform(mathutils.Matrix.Translation(P(at)) @ turn(r))
        return self._boolean(o, 'DIFFERENCE')

    def minus(self, other):
        return self._boolean(other.obj, 'DIFFERENCE')

    def round(self, width=0.03, segments=2, angle_deg=28):
        m = self.obj.modifiers.new('r', 'BEVEL')
        m.width, m.segments, m.limit_method, m.angle_limit, m.use_clamp_overlap = width, segments, 'ANGLE', math.radians(angle_deg), True
        self._apply()
        return self

    def done(self):
        """Takes the object out of the scene and gives it."""
        bpy.context.scene.collection.objects.unlink(self.obj)
        return self.obj


# ---------------------------------------------------------------------------------------------------------------- baking

# what the grey of a relief drawing spans, black to white (m)
RELIEF_M = 0.06


class Graph:
    """Small helpers to write a shader as an expression."""

    def __init__(self, mat):
        self.nt = mat.node_tree

    def link(self, sock, value):
        if isinstance(value, bpy.types.NodeSocket):
            self.nt.links.new(value, sock)
        else:
            sock.default_value = value

    def math(self, op, a, b=0.0, c=0.0, clamp=False):
        n = self.nt.nodes.new('ShaderNodeMath')
        n.operation, n.use_clamp = op, clamp
        for s, v in zip(n.inputs, (a, b, c)):
            self.link(s, v)
        return n.outputs[0]

    def smooth(self, x, lo, hi):
        n = self.nt.nodes.new('ShaderNodeMapRange')
        n.interpolation_type = 'SMOOTHSTEP'
        for s, v in zip(n.inputs, (x, lo, hi, 0.0, 1.0)):
            self.link(s, v)
        return n.outputs[0]

    def mix(self, f, a, b):
        n = self.nt.nodes.new('ShaderNodeMix')
        n.data_type = 'RGBA'
        self.link(n.inputs[0], f)
        self.link(n.inputs[6], a)
        self.link(n.inputs[7], b)
        return n.outputs[2]

    def scale(self, colour, k):
        n = self.nt.nodes.new('ShaderNodeVectorMath')
        n.operation = 'SCALE'
        self.link(n.inputs[0], colour)
        self.link(n.inputs['Scale'], k)
        return n.outputs[0]

    def noise(self, at, scale, stretch=(1, 1, 1), detail=5.0):
        m = self.nt.nodes.new('ShaderNodeVectorMath')
        m.operation = 'MULTIPLY'
        self.link(m.inputs[0], at)
        m.inputs[1].default_value = stretch
        n = self.nt.nodes.new('ShaderNodeTexNoise')
        n.inputs['Scale'].default_value = scale
        n.inputs['Detail'].default_value = detail
        self.nt.links.new(m.outputs[0], n.inputs['Vector'])
        return n.outputs[0]


def image_of(name, pixels, non_color=False):
    """A Blender image from an array (rows from the top, RGBA 0 to 1)."""
    h, w = pixels.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=True, float_buffer=False)
    if non_color:
        img.colorspace_settings.name = 'Non-Color'
    img.pixels.foreach_set(np.flipud(pixels).astype(np.float32).ravel())
    img.update()
    img.pack()
    return img


def wear_material(name, livery=None, tintable=False, age=1.0):
    """Paint, livery, dirt, rust and worn edges. `livery`: drawings by side ('+z', '-z', '+x', '-x'), each (colour RGBA array,
    height array, box (lo a, hi a, lo y, hi y)) seen from that side. `tintable` keeps the main paint free of rust colour casts."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    g = Graph(mat)
    nt = mat.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)

    def attr(n, out='Vector'):
        a = nt.nodes.new('ShaderNodeAttribute')
        a.attribute_name = n
        return a.outputs[out]
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    coord = nt.nodes.new('ShaderNodeTexCoord').outputs['Object']
    xyz = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(coord, xyz.inputs[0])
    x, z, y = xyz.outputs[0], g.math('MULTIPLY', xyz.outputs[1], -1.0), xyz.outputs[2]
    nrm = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(geo.outputs['True Normal'], nrm.inputs[0])
    nx, nz, up = nrm.outputs[0], g.math('MULTIPLY', nrm.outputs[1], -1.0), nrm.outputs[2]
    base = attr('Tint')
    pbr = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(attr('Pbr'), pbr.inputs[0])
    rough, metal, takes = pbr.outputs
    flag = attr('Livery', 'Fac')
    height = 0.0
    for side, (colour, relief, (a0, a1, y0, y1)) in (livery or {}).items():
        along = z if 'x' in side else x
        facing = nx if 'x' in side else nz
        sign = 1 if side[0] == '+' else -1
        u = g.math('DIVIDE', g.math('SUBTRACT', along, a0), a1 - a0)
        # seen from +z x runs right; from -z left; from +x z runs left; from -x right
        if side in ('-z', '+x'):
            u = g.math('SUBTRACT', 1.0, u)
        v = g.math('DIVIDE', g.math('SUBTRACT', y, y0), y1 - y0)
        uv = nt.nodes.new('ShaderNodeCombineXYZ')
        g.link(uv.inputs[0], u)
        g.link(uv.inputs[1], v)
        on = g.math('MULTIPLY', flag, g.math('GREATER_THAN', g.math('MULTIPLY', facing, sign), 0.5))
        for kind, pixels in (('colour', colour), ('relief', relief)):
            t = nt.nodes.new('ShaderNodeTexImage')
            t.extension = 'CLIP'
            t.image = image_of(f'{name}{side}{kind}', pixels, kind == 'relief')
            nt.links.new(uv.outputs[0], t.inputs[0])
            if kind == 'colour':
                base = g.mix(g.math('MULTIPLY', on, t.outputs['Alpha']), base, t.outputs['Color'])
            else:
                height = g.math('ADD', height, g.math('MULTIPLY', on, g.math('MULTIPLY', g.math('SUBTRACT', t.outputs['Color'], 0.5), RELIEF_M)))
    ao = nt.nodes.new('ShaderNodeAmbientOcclusion')
    ao.samples = 12
    ao.inputs['Distance'].default_value = 0.45
    near = ao.outputs['AO']
    wide = nt.nodes.new('ShaderNodeAmbientOcclusion')
    wide.samples = 16
    wide.inputs['Distance'].default_value = 1.8
    shade = wide.outputs['AO']
    broad = g.noise(coord, 0.9)
    fine = g.noise(coord, 9.0)
    grain = g.noise(coord, 60.0, detail=3.0)
    streak = g.noise(coord, 1.0, (9.0, 9.0, 0.45))
    low = g.smooth(y, 1.9, 0.35)
    crevice = g.smooth(near, 0.85, 0.35)
    # dust thrown up from the track, soot and grease in the corners, streaks down the sides, dust that lies on top
    dust = g.math('MULTIPLY', g.math('MULTIPLY', low, g.smooth(broad, 0.25, 0.75)), 0.62 * age)
    dust = g.math('ADD', dust, g.math('MULTIPLY', g.smooth(up, 0.6, 1.0), g.math('MULTIPLY', g.smooth(fine, 0.35, 0.7), 0.30 * age)))
    grime = g.math('ADD', g.math('MULTIPLY', crevice, g.math('ADD', 0.35, g.math('MULTIPLY', fine, 0.5))), g.math('MULTIPLY', g.smooth(streak, 0.55, 0.8), 0.28 * age))
    dust = g.math('MULTIPLY', dust, takes, clamp=True)
    grime = g.math('MULTIPLY', grime, takes, clamp=True)
    # edges the paint has gone from
    bev = nt.nodes.new('ShaderNodeBevel')
    bev.samples = 6
    bev.inputs['Radius'].default_value = 0.018
    dot = nt.nodes.new('ShaderNodeVectorMath')
    dot.operation = 'DOT_PRODUCT'
    nt.links.new(bev.outputs[0], dot.inputs[0])
    nt.links.new(geo.outputs['Normal'], dot.inputs[1])
    edge = g.math('MULTIPLY', g.smooth(dot.outputs['Value'], 0.985, 0.90), g.smooth(g.noise(coord, 14.0), 0.52, 0.66))
    rusty = g.math('MULTIPLY', g.math('MULTIPLY', g.smooth(g.noise(coord, 2.6), 0.60, 0.74), g.smooth(near, 0.98, 0.7)), g.math('MULTIPLY', takes, 0.55 * age), clamp=True)
    colour = g.scale(base, g.math('ADD', 0.90, g.math('MULTIPLY', g.math('SUBTRACT', broad, 0.5), 0.28)))
    colour = g.mix(dust, colour, B.hex_to_linear('#7a6a57' if not tintable else '#8a8178'))
    colour = g.mix(grime, colour, B.hex_to_linear('#1d1916'))
    colour = g.mix(rusty, colour, B.hex_to_linear('#5a2f1b' if not tintable else '#6e5a50'))
    colour = g.mix(g.math('MULTIPLY', edge, g.math('MULTIPLY', takes, 0.55)), colour, B.hex_to_linear('#6b4a38' if not tintable else '#a59a92'))
    colour = g.scale(colour, g.math('ADD', 0.62, g.math('MULTIPLY', shade, 0.38)))
    r = g.math('ADD', rough, g.math('ADD', g.math('MULTIPLY', g.math('ADD', dust, grime), 0.35), g.math('MULTIPLY', g.math('SUBTRACT', grain, 0.5), 0.12)), clamp=True)
    m = g.math('MULTIPLY', metal, g.math('SUBTRACT', 1.0, g.math('ADD', dust, rusty), clamp=True), clamp=True)
    orm = nt.nodes.new('ShaderNodeCombineColor')
    for s, v in zip(orm.inputs, (shade, r, m)):
        g.link(s, v)
    bump = nt.nodes.new('ShaderNodeBump')
    bump.inputs['Distance'].default_value = 1.0
    bump.inputs['Strength'].default_value = 1.0
    g.link(bump.inputs['Height'], g.math('ADD', height, g.math('MULTIPLY', grain, 0.0009)))
    bs = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(bump.outputs[0], bs.inputs['Normal'])
    em = nt.nodes.new('ShaderNodeEmission')
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    return mat, {'colour': colour, 'orm': orm.outputs[0], 'surface': bs.outputs[0], 'emission': em, 'out': out}


def unwrap(obj, margin=0.0012, angle_deg=62):
    bpy.context.view_layer.objects.active = obj
    for o in bpy.context.scene.objects:
        o.select_set(o is obj)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle_deg), island_margin=0.0, scale_to_bounds=False, correct_aspect=False)
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=margin, rotate=True, shape_method='AABB')
    bpy.ops.object.mode_set(mode='OBJECT')


def bake(obj, name, size, livery=None, tintable=False, age=1.0, samples=8, unwrapped=False):
    """Unwraps `obj` and bakes its maps; gives it one plain material with them."""
    if not unwrapped:
        unwrap(obj, margin=2.5 / size)
    mat, s = wear_material(name, livery, tintable, age)
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    nt = mat.node_tree
    scene = bpy.context.scene
    scene.cycles.samples = samples
    maps = {}
    for kind in ('colour', 'orm', 'normal'):
        img = bpy.data.images.new(f'{name}-{kind}', size, size, alpha=False)
        if kind != 'colour':
            img.colorspace_settings.name = 'Non-Color'
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = img
        nt.nodes.active = t
        if kind == 'normal':
            nt.links.new(s['surface'], s['out'].inputs[0])
        else:
            nt.links.new(s[kind], s['emission'].inputs[0])
            nt.links.new(s['emission'].outputs[0], s['out'].inputs[0])
        bpy.ops.object.bake(type='NORMAL' if kind == 'normal' else 'EMIT', margin=6, use_clear=True)
        img.pack()
        maps[kind] = img
    obj.data.materials.clear()
    obj.data.materials.append(map_material(name, maps))
    for a in ('Tint', 'Pbr', 'Livery'):
        if a in obj.data.attributes:
            obj.data.attributes.remove(obj.data.attributes[a])
    return maps


def map_material(name, maps):
    mat = bpy.data.materials.new(f'{name}-paint')
    mat.use_nodes = True
    nt = mat.node_tree
    bs = nt.nodes['Principled BSDF']

    def tex(kind):
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = maps[kind]
        return t.outputs[0]
    nt.links.new(tex('colour'), bs.inputs['Base Color'])
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nt.links.new(tex('normal'), nm.inputs['Color'])
    nt.links.new(nm.outputs[0], bs.inputs['Normal'])
    if 'orm' not in maps:
        bs.inputs['Roughness'].default_value = 0.95
        return mat
    sep = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(tex('orm'), sep.inputs[0])
    nt.links.new(sep.outputs[1], bs.inputs['Roughness'])
    nt.links.new(sep.outputs[2], bs.inputs['Metallic'])
    # the exporter takes occlusion from a group of this name
    grp = bpy.data.node_groups.get('glTF Material Output')
    if grp is None:
        grp = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
        grp.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
    gn = nt.nodes.new('ShaderNodeGroup')
    gn.node_tree = grp
    nt.links.new(sep.outputs[0], gn.inputs[0])
    return mat
