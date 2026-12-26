/**
 * Lorries parked up as scenery: a cab-over tractor with its box trailer, 16.5 m long, built in code. [A] proportions of a
 * European 4x2 with a 13.6 m tri-axle trailer. One shape for all; each truck has its own cab, trailer and stripe colour.
 * The simulation does not know them. The trucks it drives are the GLBs of `truckAssets.ts`.
 */
import * as THREE from 'three'
import { buildParkedClusters, type ParkedSpot } from './parkedClusters'

export interface ParkedTruck extends ParkedSpot {
  cab: string
  trailer: string
  stripe: string
}

type Point = readonly [x: number, y: number, z: number]

/** Which colour a face takes: its own, or one of the truck's three. */
const SLOT = { own: 0, cab: 1, trailer: 2, stripe: 3 } as const

interface Finish {
  slot: number
  /** The face's own colour; for a truck's colour, what it is multiplied by. */
  colour: string
  roughness: number
  /** 1 on a trailer's curtain side: the shader draws its folds. */
  curtain?: number
}

const own = (colour: string, roughness = 0.8): Finish => ({ slot: SLOT.own, colour, roughness })
const CAB: Finish = { slot: SLOT.cab, colour: '#ffffff', roughness: 0.4 }
const TRAILER: Finish = { slot: SLOT.trailer, colour: '#ffffff', roughness: 0.65 }
const CURTAIN: Finish = { ...TRAILER, curtain: 1 }
const STRIPE: Finish = { slot: SLOT.stripe, colour: '#ffffff', roughness: 0.6 }
const GLASS = own('#10181f', 0.12)
const BLACK = own('#1b1d20')
const FRAME = own('#33373b')
const RUBBER = own('#17181a', 0.95)
const RIM = own('#a4a9ad', 0.45)
const METAL = own('#9298a0', 0.4)
const HEADLIGHT = own('#e8edf0', 0.15)
const TAIL_LIGHT = own('#a3170f', 0.3)
const AMBER = own('#d07a16', 0.3)

/** The truck's front is at -z. Heights and lengths in metres. */
const CAB_FRONT = -8.25
const CAB_BACK = -5.95
const TRAILER_FRONT = -5.35
const TRAILER_BACK = 8.25
const TRAILER_HALF = 1.27
const FLOOR_Y = 1.2
const ROOF_Y = 4
const WHEEL_R = 0.5
const TRACTOR_AXLES = [-6.9, -3.2] as const
const TRAILER_AXLES = [3.1, 4.41, 5.72] as const

/** Levels of the cab from its floor to the roof fairing: height, half width, front and back. */
const CAB_LEVELS = [
  { y: 0.95, half: 1.22, front: CAB_FRONT, back: CAB_BACK },
  { y: 1.9, half: 1.24, front: CAB_FRONT, back: CAB_BACK },
  { y: 2.85, half: 1.2, front: CAB_FRONT + 0.22, back: CAB_BACK },
  { y: 3.15, half: 1.18, front: CAB_FRONT + 0.4, back: CAB_BACK },
  { y: 3.8, half: 1.08, front: CAB_FRONT + 1.35, back: CAB_BACK },
] as const
/** Which gap between two levels is the windscreen. */
const WINDSCREEN = 1

class PartPainter {
  private readonly positions: number[] = []
  private readonly normals: number[] = []
  private readonly colours: number[] = []
  private readonly finishes: number[] = []
  private readonly indices: number[] = []

  /** A convex face, corners counter-clockwise seen from outside. */
  face(corners: readonly Point[], f: Finish): void {
    const [a, b, c] = corners.map((p) => new THREE.Vector3(...p))
    const normal = b.sub(a).cross(c.sub(a)).normalize()
    const first = this.positions.length / 3
    const tone = new THREE.Color(f.colour)
    for (const p of corners) {
      this.positions.push(...p)
      this.normals.push(normal.x, normal.y, normal.z)
      this.colours.push(tone.r, tone.g, tone.b)
      this.finishes.push(f.slot, f.roughness, f.curtain ?? 0)
    }
    for (let i = 2; i < corners.length; i++) this.indices.push(first, first + i - 1, first + i)
  }

  /** The same face on both sides of the truck, given for the +x side. */
  sides(corners: readonly Point[], f: Finish): void {
    this.face(corners, f)
    this.face(corners.map(([x, y, z]): Point => [-x, y, z]).reverse(), f)
  }

  /** An upright rectangle facing sideways, on both sides. */
  sidePanel(x: number, y0: number, y1: number, z0: number, z1: number, f: Finish): void {
    this.sides([[x, y0, z1], [x, y0, z0], [x, y1, z0], [x, y1, z1]], f)
  }

  /** An upright rectangle facing forwards (-1) or backwards (1). */
  endPanel(facing: -1 | 1, z: number, x0: number, x1: number, y0: number, y1: number, f: Finish): void {
    const corners: Point[] = [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]]
    this.face(facing > 0 ? corners : corners.reverse(), f)
  }

  /** A box without its underside. */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, f: Finish, top = f): void {
    this.endPanel(-1, z0, x0, x1, y0, y1, f)
    this.endPanel(1, z1, x0, x1, y0, y1, f)
    this.face([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], f)
    this.face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], f)
    this.face([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], top)
  }

  /** The same box on both sides, given for the +x side. */
  boxes(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, f: Finish): void {
    this.box(x0, x1, y0, y1, z0, z1, f)
    this.box(-x1, -x0, y0, y1, z0, z1, f)
  }

  /** A pair of wheels: tread, tyre wall and rim. */
  wheels(z: number, outer: number, width: number): void {
    const ring = (r: number, x: number, n: number) =>
      Array.from({ length: n }, (_, i): Point => [x, WHEEL_R + r * Math.sin((i / n) * 2 * Math.PI), z - r * Math.cos((i / n) * 2 * Math.PI)])
    const wall = ring(WHEEL_R, outer, 12)
    wall.forEach((p, i) => {
      const q = wall[(i + 1) % wall.length]
      this.sides([p, [outer - width, p[1], p[2]], [outer - width, q[1], q[2]], q], RUBBER)
    })
    this.sides(wall, RUBBER)
    this.sides(ring(0.3, outer + 0.01, 8), RIM)
    this.sides(ring(0.11, outer + 0.02, 6), FRAME)
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colours, 3))
    g.setAttribute('finish', new THREE.Float32BufferAttribute(this.finishes, 3))
    g.setIndex(this.indices)
    return g
  }
}

/** The cab's shell. `corner` cuts its two front corners (m), 0 leaves them square. */
function addCab(p: PartPainter, corner: number): void {
  const rings = CAB_LEVELS.map(({ y, half, front, back }): Point[] =>
    corner > 0
      ? [[-half, y, back], [half, y, back], [half, y, front + corner], [half - corner, y, front], [corner - half, y, front], [-half, y, front + corner]]
      : [[-half, y, back], [half, y, back], [half, y, front], [-half, y, front]])
  const windscreenFace = corner > 0 ? 3 : 2
  for (let level = 0; level + 1 < rings.length; level++) {
    const [low, high] = [rings[level], rings[level + 1]]
    low.forEach((a, i) => {
      const j = (i + 1) % low.length
      p.face([a, low[j], high[j], high[i]], level === WINDSCREEN && i === windscreenFace ? GLASS : CAB)
    })
  }
  p.face(rings[rings.length - 1], CAB)
}

/** The truck seen from nearby. */
export function nearTruckGeometry(): THREE.BufferGeometry {
  const p = new PartPainter()
  addCab(p, 0.2)
  // cab: side windows, door edges, grille, bumper, lamps, visor, mirrors, steps
  p.sides([[1.245, 1.95, -6.75], [1.245, 1.95, -7.85], [1.215, 2.72, -7.68], [1.215, 2.72, -6.75]], GLASS)
  p.sidePanel(1.245, 1, 1.9, -6.69, -6.66, BLACK)
  p.sides([[1.235, 0.95, -6.28], [1.235, 0.95, -7.52], [1.235, 1.12, -7.3], [1.235, 1.12, -6.5]], BLACK)
  p.endPanel(-1, CAB_FRONT - 0.01, -0.86, 0.86, 1.05, 1.68, BLACK)
  for (const y of [1.2, 1.36, 1.52]) p.endPanel(-1, CAB_FRONT - 0.02, -0.8, 0.8, y, y + 0.05, METAL)
  p.box(-1.24, 1.24, 0.36, 0.95, CAB_FRONT - 0.06, -7.52, CAB)
  p.endPanel(-1, CAB_FRONT - 0.07, -0.62, 0.62, 0.42, 0.72, BLACK)
  p.endPanel(-1, CAB_FRONT - 0.08, -0.26, 0.26, 0.5, 0.61, own('#dfe0d8'))
  for (const s of [-1, 1]) {
    p.endPanel(-1, CAB_FRONT - 0.07, s * 0.95 - 0.21, s * 0.95 + 0.21, 0.66, 0.86, HEADLIGHT)
    p.endPanel(-1, CAB_FRONT + 0.36, s * 0.75 - 0.09, s * 0.75 + 0.09, 3.0, 3.07, AMBER)
  }
  p.box(-1.02, 1.02, 2.78, 2.92, CAB_FRONT - 0.02, CAB_FRONT + 0.3, BLACK)
  p.boxes(1.2, 1.46, 2.05, 2.75, -7.96, -7.84, BLACK)
  p.boxes(0.95, 1.22, 0.4, 0.95, -6.28, CAB_BACK, BLACK)
  // tractor frame, fuel tanks, mudguards over the drive axle, fifth wheel
  p.box(-0.45, 0.45, 0.7, 1, -7.5, -2.3, FRAME)
  p.boxes(0.62, 1.2, 0.42, 0.98, -5.85, -4.25, METAL)
  p.boxes(0.66, 1.24, 1.03, 1.08, -3.78, -2.62, BLACK)
  p.wheels(TRACTOR_AXLES[0], 1.22, 0.32)
  p.wheels(TRACTOR_AXLES[1], 1.24, 0.6)
  // trailer: body between a dark floor rail and a roof rail, a stripe on the curtains, a plain front
  const H = TRAILER_HALF
  p.box(-H, H, FLOOR_Y + 0.16, ROOF_Y, TRAILER_FRONT, TRAILER_BACK, TRAILER)
  p.sidePanel(H + 0.01, FLOOR_Y + 0.2, ROOF_Y - 0.16, TRAILER_FRONT + 0.25, TRAILER_BACK - 0.25, CURTAIN)
  p.sidePanel(H + 0.02, ROOF_Y - 0.12, ROOF_Y - 0.03, TRAILER_FRONT, TRAILER_BACK, METAL)
  p.sides([[H + 0.025, 1.75, 5.6], [H + 0.025, 1.75, -3.6], [H + 0.025, 2.3, -3.2], [H + 0.025, 2.3, 6]], STRIPE)
  p.sides([[H + 0.025, 2.42, 6.1], [H + 0.025, 2.42, 3.2], [H + 0.025, 2.6, 3.34], [H + 0.025, 2.6, 6.24]], STRIPE)
  p.box(-H - 0.01, H + 0.01, FLOOR_Y - 0.06, FLOOR_Y + 0.17, TRAILER_FRONT, TRAILER_BACK + 0.01, FRAME)
  // the roof is a shade off the sides
  p.face([[-H + 0.08, ROOF_Y + 0.01, TRAILER_BACK - 0.08], [H - 0.08, ROOF_Y + 0.01, TRAILER_BACK - 0.08], [H - 0.08, ROOF_Y + 0.01, TRAILER_FRONT + 0.08], [-H + 0.08, ROOF_Y + 0.01, TRAILER_FRONT + 0.08]], own('#c9ccca'))
  // rear doors: frame, the gap between them, four lock rods, bumper and lamps
  const back = TRAILER_BACK + 0.015
  p.endPanel(1, back, -0.02, 0.02, FLOOR_Y + 0.2, ROOF_Y - 0.1, BLACK)
  for (const x of [-0.8, -0.35, 0.35, 0.8]) p.endPanel(1, back, x - 0.025, x + 0.025, FLOOR_Y + 0.2, ROOF_Y - 0.12, METAL)
  p.box(-1.2, 1.2, 0.52, 0.68, TRAILER_BACK - 0.35, TRAILER_BACK - 0.2, FRAME)
  for (const s of [-1, 1]) p.endPanel(1, back + 0.01, s * 1.02 - 0.2, s * 1.02 + 0.2, FLOOR_Y - 0.02, FLOOR_Y + 0.12, TAIL_LIGHT)
  // underneath: frame, side guards, landing legs, mudguards and wheels
  p.box(-0.55, 0.55, 0.85, FLOOR_Y - 0.06, -2, TRAILER_BACK - 0.3, FRAME)
  p.boxes(1.17, 1.21, 0.5, 0.64, -1.3, 2.3, METAL)
  p.boxes(1.17, 1.21, 0.8, 0.94, -1.3, 2.3, METAL)
  p.boxes(0.75, 0.9, 0.06, FLOOR_Y, -1.75, -1.6, FRAME)
  for (const z of TRAILER_AXLES) p.wheels(z, 1.24, 0.42)
  return p.build()
}

/** The truck from far off: the same outline and colours with a tenth of the faces. */
export function farTruckGeometry(): THREE.BufferGeometry {
  const p = new PartPainter()
  addCab(p, 0)
  p.sidePanel(1.25, 1.95, 2.7, -7.75, -6.75, GLASS)
  p.endPanel(-1, CAB_FRONT - 0.02, -0.86, 0.86, 1.05, 1.68, BLACK)
  p.box(-1.2, 1.2, 0.36, 0.95, CAB_FRONT, -7.5, CAB)
  p.box(-TRAILER_HALF, TRAILER_HALF, FLOOR_Y, ROOF_Y, TRAILER_FRONT, TRAILER_BACK, TRAILER, own('#c9ccca'))
  p.sidePanel(TRAILER_HALF + 0.03, 1.75, 2.3, -3.4, 5.8, STRIPE)
  p.box(-0.5, 0.5, 0.75, FLOOR_Y, -5.9, 7.9, FRAME)
  for (const z of TRACTOR_AXLES) p.sidePanel(1.23, 0.05, 0.95, z - 0.42, z + 0.42, RUBBER)
  p.sidePanel(1.23, 0.05, 0.95, TRAILER_AXLES[0] - 0.42, TRAILER_AXLES[2] + 0.42, RUBBER)
  return p.build()
}

/** Paints each face in its own colour or one of its truck's, with its own shine, and folds in the curtains. */
export function createParkedTruckMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0 })
  material.name = 'parkedTruck'
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 finish;\nattribute vec3 cabPaint;\nattribute vec3 trailerPaint;\nattribute vec3 stripePaint;\nvarying vec3 vFinish;')
      .replace('#include <color_vertex>', /* glsl */ `#include <color_vertex>
  if (finish.x > 2.5) vColor.rgb *= stripePaint;
  else if (finish.x > 1.5) vColor.rgb *= trailerPaint;
  else if (finish.x > 0.5) vColor.rgb *= cabPaint;
  vFinish = vec3(finish.yz, position.z);`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFinish;')
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
  float fold = vFinish.z / 0.68;
  diffuseColor.rgb *= 1.0 - 0.13 * vFinish.y * (1.0 - smoothstep(0.2, 0.6, fwidth(fold))) * pow(abs(cos(fold * 3.1416)), 6.0);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = vFinish.x;')
  }
  material.customProgramCacheKey = () => 'parkedTruck'
  return material
}

/** The trucks standing on ground `y` high; everything made goes through `track` for disposal. */
export function buildParkedTrucks(trucks: readonly ParkedTruck[], y: number, track: <T extends { dispose(): void }>(thing: T) => T): THREE.Group {
  const colour = new THREE.Color()
  const paints = [['cabPaint', 'cab'], ['trailerPaint', 'trailer'], ['stripePaint', 'stripe']] as const
  return buildParkedClusters(trucks, {
    name: 'parkedTrucks',
    near: track(nearTruckGeometry()),
    far: track(farTruckGeometry()),
    material: track(createParkedTruckMaterial()),
    y,
    paint(mesh, members) {
      for (const [attribute, part] of paints) {
        const values = members.flatMap((i) => colour.set(trucks[i][part]).toArray())
        mesh.geometry.setAttribute(attribute, new THREE.InstancedBufferAttribute(new Float32Array(values), 3))
      }
    },
  }, track)
}
