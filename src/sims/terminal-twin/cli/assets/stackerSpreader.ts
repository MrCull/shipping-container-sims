/**
 * Makes `assets/models/stacker/stacker-spreader.glb` from "Kalmar reachstacker spreader" by All_Klem (CC BY 4.0, source in the
 * sidecar): the parts in the frame of `modules/reachStacker.ts`, joined into the pieces that move, textures at 1024 px. Needs
 * Python with Pillow. Run: `npx tsx src/sims/terminal-twin/cli/assets/stackerSpreader.ts` from the repo root; the result is committed.
 */
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { Document, NodeIO, type Material } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions'
import { meshopt, weld } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'

type V3 = [number, number, number]
const SOURCE = 'available-media/3d-models/reach-stacker-spreaker.glb'
const OUT = 'src/sims/terminal-twin/assets/models/stacker/stacker-spreader'
const SCALE = 1.6
/** In the source: middle of the spreader (x across the box, z along it) and the top of a box under its locks. */
const MID = { x: 0.246, z: 0.062, boxTopY: -0.42 }
/** The pin the boom head turns on, in the source. */
const PIN = { x: 0.14, y: 1.06 }
/** The spreader's end stands this much further out for a 40 ft box, and its beam starts here so that it still ends in the frame (m). */
const END_OUT_M = 2.85
const BEAM_FROM_M = 2.2
/** The arm's part of the boom head is drawn deeper and wider, to meet our inner arm. */
const ARM_FROM = 0.438
const ARM_DEEPER = 1.7
const ARM_WIDER = 1.15

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
const source = await io.read(SOURCE)
const nodes = source.getRoot().listNodes().filter((n) => n.getMesh())
const find = (name: string) => nodes.find((n) => n.getName().startsWith(name))!

/** Source (x forward, y up, z along the box) to the machine (z forward, y up, x along the box). */
const toMachine = ([x, y, z]: V3): V3 => [-(z - MID.z) * SCALE, (y - MID.boxTopY) * SCALE, (x - MID.x) * SCALE]

interface Piece {
  position: number[]
  normal: number[]
  uv: number[]
  index: number[]
}

/** The named source parts as one piece, each point through `move` (and its normal through the turn `move` makes). */
function join(names: string[], move: (world: V3, local: V3) => V3 = toMachine, turn: (n: V3, local: V3) => V3 = ([x, y, z]) => [-z, y, x]): Piece {
  const out: Piece = { position: [], normal: [], uv: [], index: [] }
  for (const name of names) {
    const node = find(name)
    const m = node.getWorldMatrix()
    const p = node.getMesh()!.listPrimitives()[0]
    const [pos, nor, uv, idx] = [p.getAttribute('POSITION')!, p.getAttribute('NORMAL')!, p.getAttribute('TEXCOORD_0')!, p.getIndices()!]
    const base = out.position.length / 3
    for (let i = 0; i < pos.getCount(); i++) {
      const [l, n] = [pos.getElement(i, [0, 0, 0]) as V3, nor.getElement(i, [0, 0, 0]) as V3]
      const w = [0, 1, 2].map((r) => m[r] * l[0] + m[4 + r] * l[1] + m[8 + r] * l[2] + m[12 + r]) as V3
      const wn = [0, 1, 2].map((r) => m[r] * n[0] + m[4 + r] * n[1] + m[8 + r] * n[2]) as V3
      out.position.push(...move(w, l))
      const t = turn(wn, n)
      const size = Math.hypot(...t) || 1
      out.normal.push(...t.map((v) => v / size))
      out.uv.push(...(uv.getElement(i, []) as number[]))
    }
    for (let i = 0; i < idx.getCount(); i++) out.index.push(base + idx.getScalar(i))
  }
  return out
}

const round = (v: V3): V3 => v.map((x) => Math.round(x * 1000) / 1000) as V3
const mean = (points: V3[]): V3 => [0, 1, 2].map((k) => points.reduce((s, p) => s + p[k], 0) / points.length) as V3

/** A damper from its lower pin along +y; returns the piece, its length and where the pins are. */
function damper(rod: string, tube: string): { piece: Piece; low: V3; high: V3; lengthM: number } {
  const all = join([rod, tube])
  const points = Array.from({ length: all.position.length / 3 }, (_, i) => all.position.slice(3 * i, 3 * i + 3) as V3)
  const ys = points.map((p) => p[1])
  const [bottom, top] = [Math.min(...ys), Math.max(...ys)]
  const low = mean(points.filter((p) => p[1] < bottom + 0.12))
  const high = mean(points.filter((p) => p[1] > top - 0.12))
  const [dy, dz] = [high[1] - low[1], high[2] - low[2]]
  const lengthM = Math.hypot(dy, dz)
  const [c, s] = [dy / lengthM, dz / lengthM]
  const upright = (v: V3): V3 => [v[0], v[1] * c + v[2] * s, -v[1] * s + v[2] * c]
  points.forEach((p, i) => all.position.splice(3 * i, 3, ...upright([p[0] - low[0], p[1] - low[1], p[2] - low[2]])))
  for (let i = 0; i < points.length; i++) all.normal.splice(3 * i, 3, ...upright(all.normal.slice(3 * i, 3 * i + 3) as V3))
  return { piece: all, low, high, lengthM }
}

const frame = join(['CraneStack', 'Platform', 'BottomHandler', 'GearBig', 'GearSmallFirst', 'GearSmallSecond', 'CylinderFirst', 'CylinderSecond', 'Binding'])
const end = join(['RightArrow'], (w) => {
  const p = toMachine(w)
  return [p[0] < 1 ? BEAM_FROM_M : p[0] + END_OUT_M, p[1], p[2]]
})
// the boom head in the arm's own frame: +z along the arm, the pin at the origin; its x (down and forward) is our -y
const head = join(
  ['Crane_low'],
  (_, [x, y, z]) => {
    const arm = x < -ARM_FROM
    return [y * SCALE * (arm ? ARM_WIDER : 1), (arm ? ARM_FROM + (-x - ARM_FROM) * ARM_DEEPER : -x) * SCALE, z * SCALE]
  },
  (_, [x, y, z]) => [y, -x, z],
)
const slopeOf = find('Crane_low').getWorldMatrix()
const headSlope = Math.atan2(slopeOf[9], slopeOf[8])
const rear = damper('MechanismFirst_low', 'MechanismFirstTop')
const front = damper('MechanismSecond_low', 'MechanismSecondTop')

const doc = new Document()
doc.createExtension(EXTTextureWebP).setRequired(true)
const buffer = doc.createBuffer()
const from = source.getRoot().listMaterials()[0]
function texture(name: string, image: Uint8Array, quality: number) {
  const code = 'import sys,io;from PIL import Image;i=Image.open(io.BytesIO(sys.stdin.buffer.read())).convert("RGB").resize((1024,1024),Image.LANCZOS);o=io.BytesIO();i.save(o,"WEBP",quality=int(sys.argv[1]),method=6);sys.stdout.buffer.write(o.getvalue())'
  const { stdout, status, stderr } = spawnSync('python3', ['-c', code, String(quality)], { input: image, maxBuffer: 1 << 26 })
  if (status !== 0) throw new Error(String(stderr))
  return doc.createTexture(name).setMimeType('image/webp').setImage(new Uint8Array(stdout))
}
const orm = texture('orm', from.getMetallicRoughnessTexture()!.getImage()!, 80)
const material: Material = doc
  .createMaterial('stacker-spreader')
  .setDoubleSided(true)
  .setBaseColorTexture(texture('colour', from.getBaseColorTexture()!.getImage()!, 84))
  .setMetallicRoughnessTexture(orm)
  .setOcclusionTexture(orm)
  .setNormalTexture(texture('normal', from.getNormalTexture()!.getImage()!, 88))

const lod0 = doc.createNode('LOD0')
doc.createScene().addChild(doc.createNode('stacker-spreader').addChild(lod0))
const triangles: Record<string, number> = {}
for (const [name, piece] of Object.entries({ frame, end, head, damperRear: rear.piece, damperFront: front.piece })) {
  const attribute = (type: 'VEC3' | 'VEC2', array: number[]) => doc.createAccessor().setType(type).setArray(new Float32Array(array)).setBuffer(buffer)
  const primitive = doc
    .createPrimitive()
    .setAttribute('POSITION', attribute('VEC3', piece.position))
    .setAttribute('NORMAL', attribute('VEC3', piece.normal))
    .setAttribute('TEXCOORD_0', attribute('VEC2', piece.uv))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(piece.index)).setBuffer(buffer))
    .setMaterial(material)
  lod0.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(primitive)))
  triangles[name] = piece.index.length / 3
}
await MeshoptEncoder.ready
await doc.transform(weld(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }))
io.registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
await io.write(`${OUT}.glb`, doc)

const all = [frame, end].flatMap((p) => p.position)
const bounds = [Math.min, Math.max].map((f) => round([0, 1, 2].map((k) => all.reduce((m, v, i) => (i % 3 === k ? f(m, v) : m), f === Math.min ? Infinity : -Infinity)) as V3))
const slide = { type: 'translation', axis: 'X', rest: 0, note: 'driven by modules/equipmentKinds/stacker.ts' }
const pin = toMachine([PIN.x, PIN.y, MID.z])
writeFileSync(
  `${OUT}.meta.json`,
  `${JSON.stringify(
    {
      asset: 'stacker-spreader',
      source: { title: 'Kalmar reachstacker spreader', author: 'All_Klem', url: 'https://sketchfab.com/3d-models/kalmar-reachstacker-spreader-421a02a29b9245909e903142d5dd129e', licence: 'CC BY 4.0', changes: 'Scaled, parts joined, end beam lengthened, textures reduced.' },
      kind: 'stacker-spreader',
      dimensions: { boundsMin: bounds[0], boundsMax: bounds[1], note: 'frame and one end, as for a 40 ft box; x along the box' },
      axes: { up: '+Y', forward: '+Z', origin: 'middle of the top of the box' },
      nodes: [
        { name: 'LOD0', role: 'lod', description: 'the only level' },
        { name: 'frame', role: 'mesh', description: 'middle beam, carriage, turning head and its links' },
        { name: 'end', role: 'mesh', description: 'the +x end with its beam; the other is this one turned round' },
        { name: 'head', role: 'mesh', description: 'boom end in the arm\'s frame: +z along the arm, the pin at the origin' },
        { name: 'damperRear', role: 'mesh', description: 'from its lower pin along +y' },
        { name: 'damperFront', role: 'mesh', description: 'from its lower pin along +y' },
      ],
      travelLimits: { end: { ...slide, min: -3.05, max: 0 } },
      attachPoints: [],
      groundContact: { y: 0, points: [], note: 'y 0 is the top of the box, not the ground' },
      provenance: [{ fact: 'shapes and textures', source: 'the model named under source' }, { fact: 'scale and the end\'s reach', source: 'ISO 20 and 40 ft corner castings' }],
      triangles,
      headSlopeRad: Math.round(headSlope * 10000) / 10000,
      pin: round(pin),
      armAboveM: Math.round(SCALE * (ARM_FROM + 0.5 * ARM_DEEPER * (0.702 - ARM_FROM)) * 1000) / 1000,
      dampers: { rear: { low: round(rear.low), high: round(rear.high), lengthM: rear.lengthM }, front: { low: round(front.low), high: round(front.high), lengthM: front.lengthM } },
    },
    null,
    2,
  )}\n`,
)
