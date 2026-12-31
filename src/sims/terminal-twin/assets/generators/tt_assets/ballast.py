"""The ballast between the rails (#564): thousands of broken stones laid in Blender and photographed from above, so one
repeating texture shows real stones with their own shade. No random numbers from outside: one fixed seed."""
import math
import random

import bmesh
import bpy
import mathutils
import numpy as np

from . import blender as B


def stones(length, width, count, seed=7):
    rnd = random.Random(seed)
    shapes = []
    for _ in range(14):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1)
        # a few cuts make a broken stone out of a ball
        for _ in range(9):
            n = mathutils.Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))).normalized()
            d = rnd.uniform(0.45, 0.78)
            for v in bm.verts:
                over = v.co.dot(n) - d
                if over > 0:
                    v.co -= n * over
        mesh = bpy.data.meshes.new('stone')
        bm.to_mesh(mesh)
        bm.free()
        shapes.append(mesh)
    scene = bpy.context.scene.collection
    for i in range(count):
        x, y = rnd.uniform(0, length), rnd.uniform(-width / 2 - 0.05, width / 2 + 0.05)
        size = rnd.uniform(0.021, 0.040)
        z = rnd.uniform(-0.03, 0.012)
        rot = (rnd.uniform(0, 6.28), rnd.uniform(0, 6.28), rnd.uniform(0, 6.28))
        scale = (size * rnd.uniform(0.8, 1.3), size * rnd.uniform(0.7, 1.1), size * rnd.uniform(0.6, 0.9))
        mesh, tone = shapes[rnd.randrange(len(shapes))], rnd.randrange(8)
        for shift in (-length, 0, length):  # what sticks out at one end comes in at the other
            if -0.08 < x + shift < length + 0.08:
                o = bpy.data.objects.new('stone', mesh)
                o.location, o.rotation_euler, o.scale = (x + shift, y, z), rot, scale
                scene.objects.link(o)
                o['tone'] = tone


def photograph(path, length, width, px, gauge_half, kind):
    """`kind` 'colour' or 'normal' of the bed from above, along x to the right, -y (scene +z) down."""
    B.reset_scene()
    scene = bpy.context.scene
    stones(length, width, 17000)
    ground = bpy.data.meshes.new('ground')
    ground.from_pydata([(-1, -width, -0.03), (length + 1, -width, -0.03), (length + 1, width, -0.03), (-1, width, -0.03)], [], [(0, 1, 2, 3)])
    scene.collection.objects.link(bpy.data.objects.new('ground', ground))
    mat = bpy.data.materials.new('look')
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    em, out = nt.nodes.new('ShaderNodeEmission'), nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(em.outputs[0], out.inputs[0])
    if kind == 'colour':
        ramp = nt.nodes.new('ShaderNodeValToRGB')
        ramp.color_ramp.interpolation = 'LINEAR'
        cols = ['#4f4b47', '#6f6a63', '#8b857b', '#7c6a57', '#969087', '#5f5a54', '#a39c90']
        el = ramp.color_ramp.elements
        while len(el) < len(cols):
            el.new(0.5)
        for i, c in enumerate(cols):
            el[i].position = i / (len(cols) - 1)
            el[i].color = B.hex_to_linear(c)
        ident = nt.nodes.new('ShaderNodeAttribute')
        ident.attribute_type, ident.attribute_name = 'OBJECT', 'tone'
        hue = nt.nodes.new('ShaderNodeMath')
        hue.operation = 'DIVIDE'
        hue.inputs[1].default_value = 7.0
        nt.links.new(ident.outputs['Fac'], hue.inputs[0])
        nt.links.new(hue.outputs[0], ramp.inputs[0])
        ao = nt.nodes.new('ShaderNodeAmbientOcclusion')
        ao.samples, ao.inputs['Distance'].default_value = 16, 0.06
        geo = nt.nodes.new('ShaderNodeNewGeometry')
        noise = nt.nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = 90
        nt.links.new(geo.outputs['Position'], noise.inputs['Vector'])
        shade = nt.nodes.new('ShaderNodeMath')
        shade.operation = 'MULTIPLY_ADD'
        shade.inputs[1].default_value, shade.inputs[2].default_value = 0.5, 0.75
        nt.links.new(noise.outputs[0], shade.inputs[0])
        power = nt.nodes.new('ShaderNodeMath')
        power.operation = 'POWER'
        power.inputs[1].default_value = 1.4
        nt.links.new(ao.outputs['AO'], power.inputs[0])
        both = nt.nodes.new('ShaderNodeMath')
        both.operation = 'MULTIPLY'
        nt.links.new(shade.outputs[0], both.inputs[0])
        nt.links.new(power.outputs[0], both.inputs[1])
        # rust and brake dust beside the rails, oil down the middle
        pos = nt.nodes.new('ShaderNodeSeparateXYZ')
        nt.links.new(geo.outputs['Position'], pos.inputs[0])
        off = nt.nodes.new('ShaderNodeMath')
        off.operation = 'ABSOLUTE'
        nt.links.new(pos.outputs[1], off.inputs[0])
        dist = nt.nodes.new('ShaderNodeMath')
        dist.operation = 'SUBTRACT'
        dist.inputs[1].default_value = gauge_half
        nt.links.new(off.outputs[0], dist.inputs[0])
        d2 = nt.nodes.new('ShaderNodeMath')
        d2.operation = 'ABSOLUTE'
        nt.links.new(dist.outputs[0], d2.inputs[0])
        r = nt.nodes.new('ShaderNodeMapRange')
        r.inputs[1].default_value, r.inputs[2].default_value, r.inputs[3].default_value, r.inputs[4].default_value = 0.0, 0.42, 0.55, 0.0
        nt.links.new(d2.outputs[0], r.inputs[0])
        mix = nt.nodes.new('ShaderNodeMix')
        mix.data_type = 'RGBA'
        nt.links.new(r.outputs[0], mix.inputs[0])
        nt.links.new(ramp.outputs[0], mix.inputs[6])
        mix.inputs[7].default_value = B.hex_to_linear('#5a4232')
        s = nt.nodes.new('ShaderNodeVectorMath')
        s.operation = 'SCALE'
        nt.links.new(mix.outputs[2], s.inputs[0])
        nt.links.new(both.outputs[0], s.inputs['Scale'])
        nt.links.new(s.outputs[0], em.inputs[0])
    else:
        geo = nt.nodes.new('ShaderNodeNewGeometry')
        half = nt.nodes.new('ShaderNodeVectorMath')
        half.operation = 'MULTIPLY_ADD'
        half.inputs[1].default_value, half.inputs[2].default_value = (0.5, 0.5, 0.5), (0.5, 0.5, 0.5)
        nt.links.new(geo.outputs['Normal'], half.inputs[0])
        nt.links.new(half.outputs[0], em.inputs[0])
        scene.view_settings.view_transform = 'Raw'
    for o in scene.objects:
        if o.type == 'MESH' and not o.data.materials:
            o.data.materials.append(mat)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = max(length, width)
    cam.location = (length / 2, 0, 2)
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.resolution_x, scene.render.resolution_y = px, round(px * width / length)
    scene.cycles.samples = 16
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
