/**
 * Shade between the stacks (`stackShade.ts`): the map of the yard follows the boxes, a gap sees less sky than a roof, and
 * patching it box by box ends at the same map as making it at once.
 */
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { patchStackShade, setStackShade, StackMap, STACK_CELL_M, type StandingBox } from '../modules/stackShade'

const AREA = { minX: 0, maxX: 60, minZ: 0, maxZ: 40 }
const box = (x: number, z: number, top: number): StandingBox => ({ x, z, top, sizeX: 12.2, sizeZ: 2.44 })
/** Two rows four high with a 3 m lane between them, and a lone box. */
const YARD = [box(20, 10, 11.6), box(20, 15.5, 11.6), box(45, 30, 2.9)]

function at(map: StackMap, x: number, z: number): { height: number; sky: number } {
  const c = Math.floor((x - map.frame.x) / map.cellM)
  const r = Math.floor((z - map.frame.y) / map.cellM)
  const i = (r * map.cols + c) * 4
  return { height: map.data[i] / 10, sky: map.data[i + 1] / 255 }
}

function mapOf(boxes: StandingBox[]): StackMap {
  const map = new StackMap(AREA)
  for (const b of boxes) map.add(b)
  while (settle(map));
  return map
}

/** One update; true while it changed something. */
function settle(map: StackMap): boolean {
  const version = map.texture.version
  map.update()
  return map.texture.version !== version
}

describe('stack shade map', () => {
  it('holds the height of the stack and how much sky its top and the ground see', () => {
    const map = mapOf(YARD)
    expect(map.cellM).toBe(STACK_CELL_M)
    expect(at(map, 20, 10).height).toBeCloseTo(11.6)
    expect(at(map, 20, 10).sky).toBeGreaterThan(0.95) // the highest roof about
    expect(at(map, 20, 12.75).height).toBe(0)
    expect(at(map, 20, 12.75).sky).toBeLessThan(0.5) // the lane between two high rows
    expect(at(map, 58, 2).sky).toBe(1) // open ground
  })

  it('patches a box that came or went, and ends at the map made at once', () => {
    const map = mapOf(YARD)
    map.remove(YARD[0])
    map.update()
    expect(at(map, 20, 10).height).toBe(0) // the height at once, the sky round it in its turn
    const back = box(45, 30, 5.8) // a second box on the lone one
    map.add(back)
    while (settle(map));
    expect(Buffer.from(map.data).equals(Buffer.from(mapOf([YARD[1], YARD[2], back]).data))).toBe(true)
  })

  it('uploads the whole map once it was made anew, also when a box came before the next drawn frame', () => {
    const map = new StackMap(AREA)
    for (const b of YARD) map.add(b)
    map.update()
    map.add(box(45, 30, 5.8))
    map.update()
    expect(map.texture.updateRanges).toHaveLength(0) // none: three.js uploads all of it
    map.texture.onUpdate!(map.texture)
    map.add(box(45, 10, 2.9))
    map.update()
    expect(map.texture.updateRanges.length).toBeGreaterThan(0)
  })

  it('spreads the sky of many changes over the frames, one place a frame', () => {
    const map = mapOf(YARD)
    for (const b of YARD) map.remove(b)
    let frames = 0
    while (settle(map)) frames++
    expect(frames).toBe(YARD.length)
    expect(map.data.every((v, i) => v === (i % 4 === 1 ? 255 : 0))).toBe(true)
  })

  it('works nothing out while the shade is off, and catches up when it is on again', () => {
    const map = mapOf(YARD)
    setStackShade(false)
    map.remove(YARD[0])
    expect(settle(map)).toBe(false)
    setStackShade(true)
    expect(settle(map)).toBe(true)
    expect(Buffer.from(map.data).equals(Buffer.from(mapOf(YARD.slice(1)).data))).toBe(true)
  })

  it('uploads only the rows round a changed box, and nothing when nothing changed', () => {
    const map = mapOf(YARD)
    map.texture.onUpdate!(map.texture) // the first upload took the whole map
    map.texture.clearUpdateRanges()
    map.remove(YARD[2])
    map.update()
    const uploaded = map.texture.updateRanges.reduce((n, r) => n + r.count, 0)
    expect(uploaded).toBeGreaterThan(0)
    expect(uploaded).toBeLessThan(map.data.length)
    expect(settle(map)).toBe(false)
  })

  it('caps the size of the map of a large terminal', () => {
    const map = new StackMap({ minX: 0, maxX: 5000, minZ: 0, maxZ: 300 })
    expect(Math.max(map.cols, map.rows)).toBeLessThanOrEqual(2048)
    expect(map.cols * map.cellM).toBeGreaterThanOrEqual(5000)
  })

  it('hooks into the standard and the Lambert shader and is off on Low', () => {
    for (const lib of [THREE.ShaderLib.standard, THREE.ShaderLib.lambert]) {
      const shader = { uniforms: {} as Record<string, THREE.IUniform>, fragmentShader: lib.fragmentShader }
      patchStackShade(shader)
      expect(shader.fragmentShader).toContain('float stackOpen(')
      expect(shader.fragmentShader).toContain('reflectedLight.indirectDiffuse *= open')
      setStackShade(false)
      expect(shader.uniforms.stackShade.value).toBe(0)
      setStackShade(true)
      expect(shader.uniforms.stackShade.value).toBeGreaterThan(0)
    }
  })
})
