/** Shapes the surroundings of London Gateway are painted with, on top of `MeshPainter`: plots, roads, decks along a line. */
import * as THREE from 'three'
import { footprintPoint, type Footprint, type MeshPainter, type Point } from '../../modules/meshPainter'
import { rolling } from '../../modules/backdropGeometry'
import type { Line, Spot } from './mapData'

const flat = ([x, z]: Spot, y: number): Point => [x, y, z]

/** A part of a building: `a` along and `b` across from the middle of `f`, turned with it. */
export function part(f: Footprint, a: number, b: number, length: number, width: number): Footprint {
  const [x, z] = footprintPoint(f, a, b)
  return { x, z, length, width, heading: f.heading }
}

function boundsOf(outline: Line): { x0: number; x1: number; z0: number; z1: number } {
  const xs = outline.map(([x]) => x)
  const zs = outline.map(([, z]) => z)
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }
}

export function middleOf(outline: Line): { x: number; z: number } {
  const { x0, x1, z0, z1 } = boundsOf(outline)
  return { x: (x0 + x1) / 2, z: (z0 + z1) / 2 }
}

/** A flat plot of any outline, seen from above. */
export function plotOf(p: MeshPainter, outline: Line, y: number, colour: string): void {
  const corners = outline.map(([x, z]) => new THREE.Vector2(x, z))
  for (const triangle of THREE.ShapeUtils.triangulateShape(corners, [])) {
    const [a, b, c] = triangle.map((i) => corners[i]!) as [THREE.Vector2, THREE.Vector2, THREE.Vector2]
    const up = (b.y - a.y) * (c.x - a.x) - (b.x - a.x) * (c.y - a.y) > 0
    p.face((up ? [a, b, c] : [a, c, b]).map((v): Point => [v.x, y, v.y]), colour)
  }
}

/** Bare ground of any outline: lighter and darker where it was dug over. */
export function groundOf(p: MeshPainter, outline: Line, y: number, colour: string): void {
  plotOf(p, outline, y, colour)
  const cell = 24
  const { x0, x1, z0, z1 } = boundsOf(outline)
  const tone = ([x, , z]: Point) => 0.78 + 0.45 * rolling(x, z * 2.2, 130)
  for (let x = x0; x < x1; x += cell) {
    for (let z = z0; z < z1; z += cell) {
      const corners: Point[] = [[x, y + 0.12, z + cell], [x + cell, y + 0.12, z + cell], [x + cell, y + 0.12, z], [x, y + 0.12, z]]
      if (corners.every(([cx, , cz]) => inside(outline, cx, cz))) p.face(corners, colour, undefined, corners.map(tone))
    }
  }
}

/** The same line with its bends rounded, a point about every 20 m. */
export function smooth(line: Line): Line {
  if (line.length < 3) return line
  const curve = new THREE.CatmullRomCurve3(line.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal')
  return curve.getPoints(Math.ceil(curve.getLength() / 20)).map((v): Spot => [v.x, v.z])
}

/** The line `aside` metres beside a line: north of one that runs east (falling x), south of one that runs west; negative is the other side. */
export function beside(line: Line, aside: number): Spot[] {
  return line.map(([x, z], i) => {
    const way = ([ax, az]: Spot, [bx, bz]: Spot): Spot => {
      const m = Math.hypot(bx - ax, bz - az)
      return [(bx - ax) / m, (bz - az) / m]
    }
    const before = i > 0 ? way(line[i - 1]!, line[i]!) : way(line[0]!, line[1]!)
    const after = i + 1 < line.length ? way(line[i]!, line[i + 1]!) : before
    const [nx, nz] = [before[1] + after[1], -(before[0] + after[0])]
    const m = Math.hypot(nx, nz)
    // wider in a bend, so that both sides keep their distance
    const stretch = Math.min(2, 2 / m)
    return [x + (nx / m) * aside * stretch, z + (nz / m) * aside * stretch]
  })
}

/** A strip of ground along a line. */
export function ribbon(p: MeshPainter, line: Line, width: number, y: number, colour: string): void {
  const left = beside(line, width / 2)
  const right = beside(line, -width / 2)
  for (let i = 0; i + 1 < line.length; i++) p.face([flat(right[i]!, y), flat(right[i + 1]!, y), flat(left[i + 1]!, y), flat(left[i]!, y)], colour)
}

/** The footprint of a beam from a to b. */
export function between([ax, az]: Spot, [bx, bz]: Spot, width: number): Footprint {
  return { x: (ax + bx) / 2, z: (az + bz) / 2, length: Math.hypot(bx - ax, bz - az), width, heading: Math.atan2(-(bz - az), bx - ax) }
}

/** Points every `step` metres along a line, with the heading there. */
export function* along(line: Line, step: number, from = 0): Generator<{ x: number; z: number; heading: number }> {
  let next = from
  let passed = 0
  for (let i = 0; i + 1 < line.length; i++) {
    const f = between(line[i]!, line[i + 1]!, 0)
    for (; next <= passed + f.length; next += step) {
      const [x, z] = footprintPoint(f, next - passed - f.length / 2, 0)
      yield { x, z, heading: f.heading }
    }
    passed += f.length
  }
}

/** How far a spot is from a line (m). */
export function distanceTo(line: Line, x: number, z: number): number {
  let nearest = Infinity
  for (let i = 0; i + 1 < line.length; i++) {
    const [[ax, az], [bx, bz]] = [line[i]!, line[i + 1]!]
    const [dx, dz] = [bx - ax, bz - az]
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)))
    nearest = Math.min(nearest, Math.hypot(x - ax - t * dx, z - az - t * dz))
  }
  return nearest
}

export function inside(outline: Line, x: number, z: number): boolean {
  let within = false
  outline.forEach(([ax, az], i) => {
    const [bx, bz] = outline[(i + 1) % outline.length]!
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) within = !within
  })
  return within
}
