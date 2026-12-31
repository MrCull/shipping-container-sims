/**
 * Many trees, cheap to draw. Two kinds that grow round the Bay of Algeciras: the stone pine (Pinus pinea: a bare trunk under a
 * flat parasol) along the roads, and a round-headed broadleaf (an olive or a holm oak) in the fields and gardens. Near the
 * camera a crown is made of twigs, cards with a cut-out leaf picture that take the light like the crown they stand on; from
 * `NEAR_M` on it is one plain lump. [A] proportions.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { unlitAtNight } from './floodlight'

export type TreeKind = 'pine' | 'broadleaf'

export interface TreeSpot {
  x: number
  y: number
  z: number
  /** Height (m). */
  height: number
  /** 0 to 1: turns the tree and picks its green. */
  variety: number
  kind: TreeKind
}

/** Camera distance within which a tree has its twigs (m). */
const NEAR_M = 260

/** The crown of each kind in a tree of unit height: its middle, half its width, half its height; how many twigs, how large. */
const CROWN = {
  pine: { y: 0.82, width: 0.44, height: 0.15, twigs: 40, size: 0.27, trunk: 0.026, light: '#7d9a4e', dark: '#4a6b36' },
  broadleaf: { y: 0.62, width: 0.36, height: 0.33, twigs: 42, size: 0.29, trunk: 0.032, light: '#94a368', dark: '#566f3e' },
} as const

/** Red enough to come out brown once multiplied by the tree's green. */
const BARK = [0.95, 0.42, 0.95] as const
/** The leaf picture: size, and the opaque white corner that bark takes its colour from (pixels). */
const PICTURE = { size: 128, corner: 6 }

function seeded(seed: number): () => number {
  let s = seed
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

/** A twig full of leaves, in greys that a tree's own green multiplies, transparent round it. */
function leafPicture(): THREE.DataTexture {
  const { size, corner } = PICTURE
  const data = new Uint8Array(size * size * 4).fill(150)
  for (let i = 3; i < data.length; i += 4) data[i] = 0
  const random = seeded(7)
  const put = (x: number, y: number, tone: number) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return
    data.set([tone, tone, tone, 255], (Math.floor(y) * size + Math.floor(x)) * 4)
  }
  for (let leaf = 0; leaf < 230; leaf++) {
    // thick in the middle, loose at the rim
    const r = 54 * Math.sqrt(random()) * (0.75 + 0.25 * random())
    const a = random() * 2 * Math.PI
    const [cx, cy] = [size / 2 + r * Math.cos(a), size / 2 + r * Math.sin(a)]
    const turn = a + (random() - 0.5) * 2
    const [long, wide] = [5 + random() * 4, 2 + random() * 1.4]
    const tone = 130 + random() * 125
    for (let u = -long; u <= long; u += 0.5) {
      const w = wide * Math.sqrt(1 - (u / long) ** 2)
      for (let v = -w; v <= w; v += 0.5) put(cx + u * Math.cos(turn) - v * Math.sin(turn), cy + u * Math.sin(turn) + v * Math.cos(turn), tone)
    }
  }
  for (let y = 0; y < corner; y++) for (let x = 0; x < corner; x++) put(x, y, 255)
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

/** Paints a part in tones by height, and gives all of it the bark's place on the picture. */
function painted(g: THREE.BufferGeometry, tone: (y: number) => readonly [number, number, number]): THREE.BufferGeometry {
  const y = g.getAttribute('position')
  g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: y.count }, (_, i) => tone(y.getY(i))).flat(), 3))
  const at = PICTURE.corner / 2 / PICTURE.size
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(y.count * 2).fill(at), 2))
  return g
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts)!
  for (const p of parts) p.dispose()
  return merged
}

/** Bare earth that seats the tree; the red in it undoes the green every part of a tree is multiplied by. */
const patch = (radius: number, sides: number) => painted(new THREE.CircleGeometry(radius, sides).rotateX(-Math.PI / 2).toNonIndexed().translate(0, 0.015, 0), () => [0.85, 0.4, 0.75])

/** From far off: a lump on a stick, of unit height. */
export function farTreeGeometry(kind: TreeKind): THREE.BufferGeometry {
  const { y: middle, width, height } = CROWN[kind]
  const crown = new THREE.IcosahedronGeometry(1, 0).scale(width * 0.96, height * 1.05, width * 0.96).translate(0, middle, 0)
  const trunk = new THREE.CylinderGeometry(0.03, 0.045, middle - height * 0.6, 3, 1, true).toNonIndexed().translate(0, (middle - height * 0.6) / 2, 0)
  return merge([
    painted(crown, (y) => {
      const k = 0.42 + 0.7 * THREE.MathUtils.smoothstep(y, middle - height, middle + height)
      return [k, k, k]
    }),
    painted(trunk, () => BARK),
    patch(0.13, 6),
  ])
}

/** Nearby: a trunk that parts into boughs, and a crown of twigs, of unit height. */
export function nearTreeGeometry(kind: TreeKind): THREE.BufferGeometry {
  const { y: middle, width, height, twigs, size, trunk } = CROWN[kind]
  const random = seeded(kind === 'pine' ? 31 : 53)
  const fork = middle - height * (kind === 'pine' ? 1.5 : 1.15)
  const bough = (from: THREE.Vector3, to: THREE.Vector3, r0: number, r1: number, sides: number) => {
    const along = new THREE.Vector3().subVectors(to, from)
    const g = new THREE.CylinderGeometry(r1, r0, along.length(), sides, 1, true).toNonIndexed().translate(0, along.length() / 2, 0)
    return painted(g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.normalize())).translate(from.x, from.y, from.z), () => BARK)
  }
  const top = new THREE.Vector3(0.02, fork, 0.012)
  const parts = [patch(0.13, 9), bough(new THREE.Vector3(), top, trunk * 1.5, trunk, 6)]
  for (let i = 0; i < 4; i++) {
    const a = (i + random() * 0.6) * (Math.PI / 2)
    parts.push(bough(top, new THREE.Vector3(Math.cos(a) * width * 0.55, middle - height * 0.1, Math.sin(a) * width * 0.55), trunk * 0.7, trunk * 0.25, 4))
  }
  const [position, normal, colour, uv]: number[][] = [[], [], [], []]
  const golden = Math.PI * (3 - Math.sqrt(5))
  for (let i = 0; i < twigs; i++) {
    // spread evenly over the crown, a few of them inside it
    const up = 1 - (2 * (i + 0.5)) / twigs
    const depth = i % 4 === 0 ? 0.45 : 0.78 + 0.14 * random()
    const out = new THREE.Vector3(Math.sqrt(1 - up * up) * Math.cos(i * golden), up, Math.sqrt(1 - up * up) * Math.sin(i * golden))
    const at = new THREE.Vector3(out.x * width * depth, middle + out.y * height * depth, out.z * width * depth)
    const facing = out.clone().add(new THREE.Vector3(random() - 0.5, random() * 0.6, random() - 0.5)).normalize()
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), facing).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), random() * 6.3))
    const half = size * (0.42 + 0.16 * random())
    const shade = (0.72 + 0.4 * random()) * (depth < 0.5 ? 0.6 : 1)
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => ({ p: new THREE.Vector3(u * half, v * half, 0).applyQuaternion(turn).add(at), u: (u + 1) / 2, v: (v + 1) / 2 }))
    // seen from either side with the same light: the crown's, not the card's
    for (const k of [0, 1, 2, 0, 2, 3, 2, 1, 0, 3, 2, 0]) {
      const { p, u, v } = corners[k]
      const n = new THREE.Vector3(p.x / width, (p.y - middle) / height + 0.35, p.z / width).normalize()
      const tone = shade * (0.5 + 0.6 * THREE.MathUtils.smoothstep(p.y, middle - height * 1.1, middle + height))
      position.push(p.x, p.y, p.z)
      normal.push(n.x, n.y, n.z)
      colour.push(tone, tone, tone)
      // the picture's opaque corner stays out of the twig
      uv.push(0.06 + 0.92 * u, 0.06 + 0.92 * v)
    }
  }
  const crown = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    .setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
    .setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    .setAttribute('color', new THREE.Float32BufferAttribute(colour, 3))
  return merge([...parts, crown])
}

type Track = <T extends { dispose(): void }>(thing: T) => T

/** The two materials every wood of a scene shares. */
export interface TreeMaterials {
  near: THREE.Material
  far: THREE.Material
}

export function treeMaterials(track: Track): TreeMaterials {
  return {
    near: track(unlitAtNight(new THREE.MeshLambertMaterial({ vertexColors: true, map: track(leafPicture()), alphaTest: 0.42 }))),
    far: track(unlitAtNight(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }))),
  }
}

/** The trees of one kind in one part of the land. A `THREE.LOD` only so that the renderer calls `update` with its camera. */
export class Trees extends THREE.LOD {
  readonly near: THREE.InstancedMesh
  readonly far: THREE.InstancedMesh
  private readonly matrices: THREE.Matrix4[]
  private readonly colours: THREE.Color[]
  private readonly eye = new THREE.Vector3()
  private shown = ''

  constructor(private readonly spots: readonly TreeSpot[], kind: TreeKind, materials: TreeMaterials, track: Track) {
    super()
    this.name = `trees-${kind}`
    const [light, dark] = [new THREE.Color(CROWN[kind].light), new THREE.Color(CROWN[kind].dark)]
    const up = new THREE.Vector3(0, 1, 0)
    this.matrices = spots.map((s) => {
      const width = s.height * (0.85 + 0.45 * s.variety)
      return new THREE.Matrix4().compose(new THREE.Vector3(s.x, s.y, s.z), new THREE.Quaternion().setFromAxisAngle(up, s.variety * 40), new THREE.Vector3(width, s.height, width))
    })
    this.colours = spots.map((s) => new THREE.Color().lerpColors(dark, light, s.variety))
    const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const m = track(new THREE.InstancedMesh(track(geometry), material, Math.max(1, spots.length)))
      spots.forEach((_, i) => this.put(m, i, i))
      m.computeBoundingSphere() // of them all, whichever it shows
      this.add(m)
      return m
    }
    this.near = mesh(nearTreeGeometry(kind), materials.near)
    this.far = mesh(farTreeGeometry(kind), materials.far)
    this.near.castShadow = true
    this.near.count = 0
    this.near.visible = false
  }

  private put(mesh: THREE.InstancedMesh, slot: number, tree: number): void {
    mesh.setMatrixAt(slot, this.matrices[tree])
    mesh.setColorAt(slot, this.colours[tree])
  }

  override update(camera: THREE.Camera): void {
    this.eye.setFromMatrixPosition(camera.matrixWorld)
    const near: number[] = []
    const far: number[] = []
    this.spots.forEach((s, i) => (Math.hypot(s.x - this.eye.x, s.y - this.eye.y, s.z - this.eye.z) < NEAR_M ? near : far).push(i))
    const shown = near.join()
    if (shown === this.shown) return
    this.shown = shown
    for (const [mesh, members] of [[this.near, near], [this.far, far]] as const) {
      members.forEach((tree, slot) => this.put(mesh, slot, tree))
      mesh.count = members.length
      mesh.visible = members.length > 0
      mesh.instanceMatrix.needsUpdate = true
      mesh.instanceColor!.needsUpdate = true
    }
  }
}
