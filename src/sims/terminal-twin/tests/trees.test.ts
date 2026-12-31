/** The trees: which are drawn how, and what they cost (their look is checked by eye with `pnpm run tt:looks`). */
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { farTreeGeometry, nearTreeGeometry, treeMaterials, Trees, type TreeSpot } from '../modules/trees'

const triangles = (g: THREE.BufferGeometry) => g.getAttribute('position').count / 3
const spots: TreeSpot[] = [0, 100, 200, 400, 900].map((x) => ({ x, y: 0, z: 0, height: 8, variety: 0.5, kind: 'pine' }))

describe('trees', () => {
  it.each(['pine', 'broadleaf'] as const)('a %s is one unit high, stands on the ground, and is light to draw', (kind) => {
    for (const [g, most] of [[nearTreeGeometry(kind), 260], [farTreeGeometry(kind), 40]] as const) {
      g.computeBoundingBox()
      expect(g.boundingBox!.min.y).toBeGreaterThan(-0.01) // a leaning trunk's foot is a little in the ground
      expect(g.boundingBox!.max.y).toBeGreaterThan(0.9)
      expect(g.boundingBox!.max.y).toBeLessThan(1.15)
      expect(triangles(g)).toBeLessThan(most)
    }
  })

  it('draws every tree once: with its twigs near the camera, as a lump beyond', () => {
    const made: { dispose(): void }[] = []
    const track = <T extends { dispose(): void }>(thing: T): T => (made.push(thing), thing)
    const trees = new Trees(spots, 'pine', treeMaterials(track), track)
    const camera = new THREE.PerspectiveCamera()
    const at = (x: number) => {
      camera.position.set(x, 2, 0)
      camera.updateMatrixWorld()
      trees.update(camera)
      return [trees.near.count, trees.far.count]
    }
    expect(at(0)).toEqual([3, 2])
    expect(at(900)).toEqual([1, 4])
    expect(at(5000)).toEqual([0, 5])
    expect(trees.near.visible).toBe(false)
    for (const part of [trees.near, trees.near.geometry, trees.near.material as THREE.Material, trees.far.geometry]) expect(made.includes(part)).toBe(true)
    for (const m of made) m.dispose()
  })
})
