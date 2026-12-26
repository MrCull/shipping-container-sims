/**
 * The two places where the look replaces code inside three.js's own shaders: the tone mapping hook and the shadow edge.
 * A three.js update that renames either would leave the stock look without an error, so they are checked here.
 */
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { STOCK_TONE_HOOK, useFilmTone } from '../modules/filmTone'
import { heroDepthBias } from '../modules/heroMarkings'
import { useSteadyShadowEdges } from '../modules/sunShadow'

describe('film look', () => {
  it('replaces the custom tone mapping hook, once', () => {
    expect(THREE.ShaderChunk.tonemapping_pars_fragment).toContain(STOCK_TONE_HOOK)
    const renderer = { toneMapping: THREE.NoToneMapping, toneMappingExposure: 1 } as unknown as THREE.WebGLRenderer
    useFilmTone(renderer)
    useFilmTone(renderer)
    expect(renderer.toneMapping).toBe(THREE.CustomToneMapping)
    const chunk = THREE.ShaderChunk.tonemapping_pars_fragment
    expect(chunk).not.toContain(STOCK_TONE_HOOK)
    expect(chunk.split('vec3 CustomToneMapping(').length).toBe(2)
    // what the shorter curve still takes from three.js
    expect(chunk).toContain('vec3 agxDefaultContrastApprox(')
    expect(chunk).toContain('const mat3 LINEAR_REC2020_TO_LINEAR_SRGB')
  })

  it('replaces the noisy shadow taps by four fixed ones', () => {
    const turns = (): number => THREE.ShaderChunk.shadowmap_pars_fragment.split('interleavedGradientNoise( gl_FragCoord.xy ) * PI2').length - 1
    expect(turns()).toBe(2)
    useSteadyShadowEdges()
    const chunk = THREE.ShaderChunk.shadowmap_pars_fragment
    expect(turns()).toBe(1) // point lights keep theirs; the terminal has none
    expect(chunk).toContain('shadow = 0.25 * ( texture( shadowMap, vec3(')
  })

  it('moves the depth of a hero face along its own normal', () => {
    expect(heroDepthBias([0, 0, 1])).toContain('vec3(0.0, 0.0, 1.0)')
    expect(heroDepthBias([0, 0, 1])).not.toBe(heroDepthBias([1, 0, 0]))
  })
})
