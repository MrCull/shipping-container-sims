/** The sky, the water and the ground detail (their look is checked by eye; here: textures, colours over the day, shader hooks). */
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { ambientIntensity } from '../modules/atmosphere'
import { buildBackdrop } from '../modules/backdrop'
import { createFacadeMaterial } from '../modules/facadeMaterial'
import { withGroundDetail } from '../modules/groundDetail'
import { createSkyDome, createSkyUniforms, setDisplayColour } from '../modules/skyDome'
import { noisePixels, surfaceTextures, wavePixels } from '../modules/surfaceTextures'
import { createWaterMaterial } from '../modules/water'
import { sceneryFor } from './sceneryFor'

/** Mean absolute difference between neighbouring columns; `at` = the column whose right-hand neighbour is compared. */
function columnStep(pixels: Uint8Array, size: number, at: number): number {
  let sum = 0
  for (let y = 0; y < size; y++) sum += Math.abs(pixels[(y * size + at) * 4] - pixels[(y * size + ((at + 1) % size)) * 4])
  return sum / size
}

describe('surface textures', () => {
  it.each([['noise', noisePixels], ['waves', wavePixels]] as const)('%s tiles without a seam, uses its range and is the same every time', (_, make) => {
    const size = 128
    const pixels = make(size)
    const red = pixels.filter((_v, i) => i % 4 === 0)
    expect(Math.max(...red) - Math.min(...red)).toBeGreaterThan(80)
    const inside = Math.max(...Array.from({ length: size - 1 }, (_v, x) => columnStep(pixels, size, x)))
    expect(columnStep(pixels, size, size - 1)).toBeLessThanOrEqual(inside * 1.2)
    expect(make(size)).toEqual(pixels)
  })

  it('are made once and shared', () => {
    expect(surfaceTextures()).toBe(surfaceTextures())
  })
})

describe('sky and water', () => {
  it('share the uniforms that follow the time of day', () => {
    const sky = createSkyUniforms()
    const water = createWaterMaterial(sky)
    const dome = createSkyDome(sky)
    for (const key of Object.keys(sky) as (keyof typeof sky)[]) {
      expect(water.uniforms[key], key).toBe(sky[key])
      expect(dome.material.uniforms[key], key).toBe(sky[key])
    }
  })

  it('write colours as display values', () => {
    const v = new THREE.Vector3()
    setDisplayColour(v, new THREE.Color('#336699'))
    expect(v.toArray().map((c) => Math.round(c * 255))).toEqual([0x33, 0x66, 0x99])
  })

  it("give a terminal's channel the scene's water", () => {
    const water = createWaterMaterial(createSkyUniforms())
    const b = buildBackdrop(sceneryFor('TTI Algeciras baseline'), 1000, water)
    expect((b.group.getObjectByName('seaChannel') as THREE.Mesh).material).toBe(water)
    b.dispose()
  })
})

describe('light', () => {
  it('leaves the shade by day to the sun, and is stronger at night', () => {
    expect(ambientIntensity(1)).toBeLessThan(1)
    expect(ambientIntensity(0)).toBeGreaterThan(1.5)
  })
})

describe('ground detail', () => {
  it.each(['concrete', 'grass', 'country'] as const)('hooks %s into the lit materials of this three.js version', (kind) => {
    for (const [material, lib] of [[new THREE.MeshLambertMaterial(), THREE.ShaderLib.lambert], [new THREE.MeshStandardMaterial(), THREE.ShaderLib.standard]] as const) {
      const patched = withGroundDetail(material, kind)
      const shader = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader }
      patched.onBeforeCompile(shader as never, null as never)
      expect(shader.uniforms.groundNoise.value).toBe(surfaceTextures().noise)
      expect(shader.vertexShader).toContain('vGround = (modelMatrix')
      expect(shader.fragmentShader).toContain('texture2D(groundNoise')
      expect(patched.customProgramCacheKey()).toBe(`ground-${kind}`)
    }
  })
})

describe('painted buildings', () => {
  it('hook windows into the lit material of this three.js version and share the daylight', () => {
    const daylight = { value: 1 }
    const material = createFacadeMaterial(daylight)
    const shader = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader }
    material.onBeforeCompile(shader as never, null as never)
    expect(shader.uniforms.facadeDaylight).toBe(daylight)
    expect(shader.vertexShader).toContain('vFacade = facade;')
    expect(shader.fragmentShader).toContain('vec2 pane =')
    expect(shader.fragmentShader).toContain('totalEmissiveRadiance +=')
  })
})
