import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { floodMapOf, lampLight, patchFloodlight, patchLandAtNight, patchUnlitAtNight, type FloodMap } from '../modules/floodlight'

const at = (m: FloodMap, x: number, z: number): number => m.data[Math.floor((z - m.frame[1]) / m.cellM) * m.cols + Math.floor((x - m.frame[0]) / m.cellM)]!

describe('light under the high masts', () => {
  it('is brightest at the foot of a mast and gone well before the next terminal', () => {
    expect(lampLight(0)).toBe(1)
    expect(lampLight(20)).toBeLessThan(lampLight(5))
    expect(lampLight(200)).toBe(0)
  })

  it('puts a pool under every mast, brighter where two of them reach', () => {
    const m = floodMapOf([[0, 0], [70, 0]])!
    expect(at(m, 0, 0)).toBeGreaterThan(at(m, 35, 0))
    expect(at(m, 35, 0)).toBeGreaterThan(at(m, -35, 0))
    expect(m.data[0]).toBe(0)
    expect(floodMapOf([])).toBeNull()
  })

  it('keeps the map small for a long quay', () => {
    const m = floodMapOf([[0, 0], [9000, 400]])!
    expect(Math.max(m.cols, m.rows)).toBeLessThanOrEqual(512)
  })
})

it.each(['standard', 'lambert'] as const)('the patches find their places in the %s shader of this three.js', (name) => {
  for (const [patch, added] of [[patchFloodlight, 'texture2D( floodMap'], [patchUnlitAtNight, '* floodGlow'], [patchLandAtNight, '* lampHere() )']] as const) {
    const shader = { uniforms: {}, fragmentShader: THREE.ShaderLib[name].fragmentShader }
    patch(shader)
    expect(shader.fragmentShader).toContain('uniform float floodGlow;')
    expect(shader.fragmentShader).toContain(added)
    expect(shader.fragmentShader.split('float lampHere()').length - 1).toBe(patch === patchUnlitAtNight ? 0 : 1)
  }
})
