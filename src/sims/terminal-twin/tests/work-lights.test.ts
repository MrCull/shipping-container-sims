/** Lights that move after dark (`modules/workLights.ts`): the quay strip and the headlights' pools. */
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { Headlights, QuayStrip, QUAY_CELLS } from '../modules/workLights'

const at = (s: QuayStrip, x: number, k: number) => s.data[Math.floor((x - s.frame[0]) * s.frame[1] * QUAY_CELLS) * 4 + k]

describe('quay strip', () => {
  it('is bright under a crane, dark away from it, and lights the ship only from a lowered boom', () => {
    const s = new QuayStrip(850)
    expect(s.draw([{ x: 200, boomDeg: 0 }, { x: 600, boomDeg: 80 }], [[100, 400]])).toBe(true)
    expect(at(s, 200, 0)).toBeGreaterThan(240)
    expect(at(s, 200, 1)).toBeGreaterThan(240)
    expect(at(s, 600, 0)).toBeGreaterThan(240)
    expect(at(s, 600, 1)).toBe(0)
    expect(at(s, 400, 0)).toBe(0)
    expect([at(s, 90, 2), at(s, 250, 2), at(s, 410, 2)]).toEqual([0, 255, 0])
  })

  it('says when nothing changed, so the texture is not sent again', () => {
    const s = new QuayStrip(850)
    s.draw([{ x: 200, boomDeg: 0 }], [])
    expect(s.draw([{ x: 200, boomDeg: 0 }], [])).toBe(false)
    expect(s.draw([{ x: 230, boomDeg: 0 }], [])).toBe(true)
  })
})

it('a headlight lies on the ground ahead of the bumper, the way the vehicle points', () => {
  const h = new Headlights()
  h.begin()
  h.put(10, 20, Math.PI / 2) // towards -z
  h.end()
  expect(h.mesh.count).toBe(1)
  const m = new THREE.Matrix4()
  h.mesh.getMatrixAt(0, m)
  const box = new THREE.Box3().setFromBufferAttribute(h.mesh.geometry.getAttribute('position') as THREE.BufferAttribute).applyMatrix4(m)
  expect(box.max.z).toBeCloseTo(20, 5)
  expect(box.min.z).toBeLessThan(5)
  expect(box.max.y).toBeLessThan(0.3)
})
