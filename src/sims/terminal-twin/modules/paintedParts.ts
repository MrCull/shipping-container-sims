/**
 * Vehicles built of painted faces in code, and the material that draws them: every face has its own colour and shine, or
 * takes one of its vehicle's paints (instanced attributes), so one mesh draws a park full of different ones.
 */
import * as THREE from 'three'

export type Point = readonly [x: number, y: number, z: number]

/** Which colour a face takes: its own, or one of the vehicle's paints. */
export const SLOT = { own: 0, cab: 1, trailer: 2, stripe: 3 } as const

export interface Finish {
  slot: number
  /** The face's own colour; for a truck's colour, what it is multiplied by. */
  colour: string
  roughness: number
  /** 1 on a trailer's curtain side: the shader draws its folds. */
  curtain?: number
}

export const own = (colour: string, roughness = 0.8): Finish => ({ slot: SLOT.own, colour, roughness })
export const GLASS = own('#10181f', 0.12)
export const BLACK = own('#1b1d20')
export const FRAME = own('#33373b')
export const RUBBER = own('#17181a', 0.95)
export const RIM = own('#a4a9ad', 0.45)
export const METAL = own('#9298a0', 0.4)
export const HEADLIGHT = own('#e8edf0', 0.15)
export const TAIL_LIGHT = own('#a3170f', 0.3)
export const AMBER = own('#d07a16', 0.3)

/** Tyre radius of a lorry (m). */
export const TRUCK_WHEEL_R = 0.5

export class PartPainter {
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

  /** The same face on both sides of the vehicle, given for the +x side. */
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

  /** A pair of wheels: tread, tyre wall, rim, and on `hub` a ring of nuts round it. */
  wheels(z: number, outer: number, width: number, hub = false, radius = TRUCK_WHEEL_R): void {
    const k = radius / TRUCK_WHEEL_R
    const n = hub ? 18 : 10
    const ring = (r: number, x: number, n: number) =>
      Array.from({ length: n }, (_, i): Point => [x, radius + k * r * Math.sin((i / n) * 2 * Math.PI), z - k * r * Math.cos((i / n) * 2 * Math.PI)])
    const wall = ring(TRUCK_WHEEL_R, outer, n)
    wall.forEach((p, i) => {
      const q = wall[(i + 1) % wall.length]
      this.sides([p, [outer - width, p[1], p[2]], [outer - width, q[1], q[2]], q], RUBBER)
    })
    this.sides(wall, RUBBER)
    this.sides(ring(0.3, outer + 0.01, hub ? 16 : 8), RIM)
    if (hub) this.sides(ring(0.2, outer + 0.015, 12), FRAME)
    this.sides(ring(hub ? 0.13 : 0.11, outer + 0.02, hub ? 10 : 4), hub ? METAL : FRAME)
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

/** Paints each face in its own colour or one of its vehicle's, with its own shine, and folds in the curtains. */
export function createPaintedMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0 })
  material.name = 'paintedVehicle'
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
  material.customProgramCacheKey = () => 'paintedVehicle'
  return material
}
