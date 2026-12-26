/**
 * Collects flat-coloured faces into one geometry, so a whole town or a row of sheds is one draw call. Each corner carries
 * a colour and a `facade` triple (metres along the wall, metres above its foot, `FACADE` kind) for `modules/facadeMaterial.ts`.
 */
import * as THREE from 'three'

export type Point = readonly [x: number, y: number, z: number]

/** What the material draws on a face. */
export const FACADE = { plain: 0, windows: 1, cladding: 2 } as const
export type FacadeKind = (typeof FACADE)[keyof typeof FACADE]

/** A rectangle on the ground: centre, size along its own axes and heading (rad, about +y). */
export interface Footprint {
  x: number
  z: number
  length: number
  width: number
  heading: number
}

/** A wall is this much darker at its foot than at its top: it grounds buildings that cast no shadow. */
const FOOT_SHADE = 0.72

const linear = new Map<string, THREE.Color>()
function colourOf(hex: string): THREE.Color {
  let c = linear.get(hex)
  if (!c) linear.set(hex, (c = new THREE.Color(hex)))
  return c
}

/** A point of a footprint's own frame (`along` its length, `across` its width) on the map. */
export function footprintPoint(f: Footprint, along: number, across: number): [x: number, z: number] {
  const c = Math.cos(f.heading)
  const s = Math.sin(f.heading)
  return [f.x + along * c + across * s, f.z - along * s + across * c]
}

export class MeshPainter {
  private readonly positions: number[] = []
  private readonly normals: number[] = []
  private readonly colours: number[] = []
  private readonly facades: number[] = []
  private readonly indices: number[] = []

  /** A convex face, corners counter-clockwise seen from outside. */
  face(corners: readonly Point[], colour: string, facade?: { kind: FacadeKind; uv: readonly (readonly [number, number])[] }, shades?: readonly number[]): void {
    const [a, b, c] = corners
    const normal = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize()
    const first = this.positions.length / 3
    const tone = colourOf(colour)
    corners.forEach((p, i) => {
      this.positions.push(...p)
      this.normals.push(normal.x, normal.y, normal.z)
      const shade = shades?.[i] ?? 1
      this.colours.push(tone.r * shade, tone.g * shade, tone.b * shade)
      this.facades.push(facade?.uv[i][0] ?? 0, facade?.uv[i][1] ?? 0, facade?.kind ?? FACADE.plain)
    })
    for (let i = 2; i < corners.length; i++) this.indices.push(first, first + i - 1, first + i)
  }

  /** The four walls of a footprint from y0 to y1. */
  walls(f: Footprint, y0: number, y1: number, colour: string, kind: FacadeKind = FACADE.plain): void {
    const corners = this.corners(f)
    for (let i = 0; i < 4; i++) {
      const [ax, az] = corners[i]
      const [bx, bz] = corners[(i + 1) % 4]
      const along = Math.hypot(bx - ax, bz - az)
      const h = y1 - y0
      this.face([[ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az]], colour, { kind, uv: [[0, 0], [along, 0], [along, h], [0, h]] }, [FOOT_SHADE, FOOT_SHADE, 1, 1])
    }
  }

  /** A flat top. */
  slab(f: Footprint, y: number, colour: string): void {
    this.face(this.corners(f).map(([x, z]): Point => [x, y, z]), colour)
  }

  box(f: Footprint, y0: number, y1: number, side: string, top = side, kind: FacadeKind = FACADE.plain): void {
    this.walls(f, y0, y1, side, kind)
    this.slab(f, y1, top)
  }

  /** A pitched roof on a footprint, its ridge along the length. `hip` pulls the ridge ends in (m); 0 leaves gables in `gable`. */
  roof(f: Footprint, y: number, rise: number, colour: string, hip: number, gable = colour): void {
    const [a, b, c, d] = this.corners(f).map(([x, z]): Point => [x, y, z])
    const [x0, z0] = footprintPoint(f, -f.length / 2 + hip, 0)
    const [x1, z1] = footprintPoint(f, f.length / 2 - hip, 0)
    const start: Point = [x0, y + rise, z0]
    const end: Point = [x1, y + rise, z1]
    this.face([a, b, end, start], colour)
    this.face([c, d, start, end], colour)
    this.face([b, c, end], hip ? colour : gable)
    this.face([d, a, start], hip ? colour : gable)
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colours, 3))
    g.setAttribute('facade', new THREE.Float32BufferAttribute(this.facades, 3))
    g.setIndex(this.indices)
    return g
  }

  /** Counter-clockwise seen from above. */
  private corners(f: Footprint): [number, number][] {
    const l = f.length / 2
    const w = f.width / 2
    return [footprintPoint(f, -l, w), footprintPoint(f, l, w), footprintPoint(f, l, -w), footprintPoint(f, -l, -w)]
  }
}
