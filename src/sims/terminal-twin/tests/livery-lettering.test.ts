/**
 * One lettering at every distance: the livery atlas (plain boxes) and the canvas painter (close-up and hero faces) set a
 * name at the same size and place, and a far box samples its own tile only.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { closeupReachUniform, liveryMaterial, LIVERY_ATLAS } from '../modules/containerAssets'
import { drawWordmark } from '../modules/wordmark'

const generator = readFileSync(join(__dirname, '../assets/generators/tt_assets/liveries.py'), 'utf8')

/** A context in which every letter is 60 wide and 70 high at the 100 px layout size. */
const context = () =>
  new Proxy({ measureText: (s: string) => ({ width: 60 * s.length, actualBoundingBoxAscent: 70, actualBoundingBoxDescent: 0 }) } as Record<string, unknown>, {
    get: (o, k: string) => o[k] ?? (() => undefined),
    set: () => true,
  }) as unknown as CanvasRenderingContext2D

function compile(mat: THREE.Material) {
  const lib = THREE.ShaderLib.standard
  const shader = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader }
  ;(mat.onBeforeCompile as (s: unknown, r: unknown) => void)(shader, null)
  return shader
}

describe('wordmark size', () => {
  it('comes from the generator, through the atlas json', () => {
    for (const [owner, fit] of Object.entries(LIVERY_ATLAS.wordmarkFit)) {
      const row = new RegExp(`'${owner}': \\{'long': ([0-9.]+), 'short': ([0-9.]+), 'height': ([0-9.]+), 'centreY': ([0-9.]+), 'left': (None|[0-9.]+)\\}`).exec(generator)!
      expect(row.slice(1, 5).map(Number)).toEqual([fit.long, fit.short, fit.height, fit.centreY])
      expect(row[5] === 'None' ? null : Number(row[5])).toBe(fit.left)
    }
  })

  it('fills its share of a side: a line centred, a lessor small at the left', () => {
    const { line, lessor } = LIVERY_ATLAS.wordmarkFit
    const wide = drawWordmark(context(), 'COSCO', 12.192, 2.591, '#fff')! // 14 letters: held by the width
    expect(wide.w).toBeCloseTo(12.192 * line.long, 5)
    expect(wide.x + wide.w / 2).toBeCloseTo(6.096, 5)
    const tall = drawWordmark(context(), 'HMM', 12.192, 2.591, '#fff')! // 3 letters: held by the height
    expect(tall.h).toBeCloseTo(2.591 * line.height, 5)
    const leased = drawWordmark(context(), 'TRITON', 12.192, 2.591, '#fff')!
    expect(leased.x).toBeCloseTo(12.192 * lessor.left, 5)
    expect(leased.w).toBeLessThanOrEqual(12.192 * lessor.long + 1e-9)
  })
})

describe('livery sampling', () => {
  it('reads one atlas, held inside the tile of the box', () => {
    const s = compile(liveryMaterial(new THREE.MeshStandardMaterial({ map: new THREE.Texture() }), LIVERY_ATLAS, true))
    expect(s.vertexShader).toContain('vLiveryOrigin = vec2(')
    expect(s.fragmentShader).toContain('texture2D( map, clamp( vMapUv, vLiveryOrigin + liveryRim')
    expect(s.fragmentShader).not.toContain('#include <map_fragment>')
    expect(s.uniforms.liveryAtlasPx.value).toEqual(new THREE.Vector2(...LIVERY_ATLAS.size))
  })

  it('paints the stand-in numbers out within reach of the real ones', () => {
    const s = compile(liveryMaterial(new THREE.MeshStandardMaterial({ map: new THREE.Texture() }), LIVERY_ATLAS, true))
    expect(s.uniforms.closeupReach).toBe(closeupReachUniform)
    for (const [region, [x0, y0, x1, y1]] of Object.entries(LIVERY_ATLAS.standIns)) {
      const [rx0, ry0, rx1, ry1] = LIVERY_ATLAS.regions[region as keyof typeof LIVERY_ATLAS.regions]
      expect(x0 >= rx0 && y0 >= ry0 && x1 <= rx1 && y1 <= ry1, region).toBe(true)
    }
  })

  it('leaves the map of a vessel as three.js reads it', () => {
    expect(compile(liveryMaterial(new THREE.MeshStandardMaterial({ map: new THREE.Texture() }))).fragmentShader).toContain('#include <map_fragment>')
  })
})
