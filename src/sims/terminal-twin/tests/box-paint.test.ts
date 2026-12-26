/**
 * Container steel drawn in the shader (`boxPaint.ts`): the patch lands in this three.js version's standard shader at every
 * level, the rib layout is the hero generator's, and a box carries one weathering code through all of them.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { FACE_CODE, paintBox, RIB_CREST, RIB_FOOT, ROOF_MARGIN_M, ROOF_RIB_DEPTH_M, withBoxSize, type BoxPaintLevel } from '../modules/boxPaint'
import { ContainerCloseups } from '../modules/containerCloseups'
import { describeMarkings } from '../modules/containerMarkings'
import { exposedFaces } from '../modules/exposedFaces'
import { LIVERY_ATLAS, liveryMaterial } from '../modules/containerAssets'
import { WORDMARK_TYPEFACES } from '../modules/wordmark'

const generators = join(__dirname, '..', 'assets', 'generators', 'tt_assets')
const num = (file: string, name: string): number => Number(new RegExp(`^${name} = ([0-9.]+)`, 'm').exec(readFileSync(join(generators, file), 'utf8'))?.[1])

function compiled(material: THREE.MeshStandardMaterial) {
  const lib = THREE.ShaderLib.standard
  const shader = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader }
  material.onBeforeCompile(shader as never, null as never)
  return shader
}

describe('box paint shader', () => {
  it.each<BoxPaintLevel>(['body', 'block', 'stowed', 'face', 'hero'])('hooks into the standard material at level %s', (level) => {
    const material = level === 'body' || level === 'block' ? liveryMaterial(new THREE.MeshStandardMaterial(), LIVERY_ATLAS, true) : new THREE.MeshStandardMaterial()
    const plainKey = material.customProgramCacheKey()
    paintBox(material, level)
    const s = compiled(material)
    expect(s.uniforms.boxNoise.value).toBeInstanceOf(THREE.DataTexture)
    expect(s.vertexShader).toContain('vBoxAxis = normalize(')
    expect(s.fragmentShader).toContain('diffuseColor.rgb = boxSteel( diffuseColor.rgb )')
    expect(s.fragmentShader).toContain('roughnessFactor = mix(')
    expect(s.uniforms.boxWearMap.value).toBeInstanceOf(THREE.Texture)
    expect(s.fragmentShader).toContain('reflectedLight.directDiffuse *= sunlit') // the ribs' own shadows
    expect(s.fragmentShader).toContain('float stackOpen(')
    // a hero face has its corrugation as geometry, so only its dents tilt it; a modelled body has its own rails and castings
    expect(s.fragmentShader).toContain(level === 'hero' ? 'normal + boxDent * vBoxAxis' : 'normal + ( boxSlope + boxDent ) * vBoxAxis')
    expect(s.fragmentShader.includes('* boxFrame()')).toBe(!['body', 'hero'].includes(level))
    expect(material.customProgramCacheKey()).not.toBe(plainKey)
  })

  it('uses the rib profile and roof sheet of the hero generator, so no rib moves between levels', () => {
    expect(num('liveries.py', 'RIB_TOP_HALF')).toBe(RIB_CREST)
    expect(num('liveries.py', 'RIB_BASE_HALF')).toBe(RIB_FOOT)
    expect(num('hero_containers.py', 'ROOF_RIB_DEPTH_M')).toBe(ROOF_RIB_DEPTH_M)
    expect(readFileSync(join(generators, 'hero_containers.py'), 'utf8')).toContain(`x0, x1 = -hl + ${ROOF_MARGIN_M}, hl - ${ROOF_MARGIN_M}`)
  })

  it('bakes half the length and the height of the box on every vertex', () => {
    const size = withBoxSize(new THREE.BoxGeometry(1, 1, 1), '40HC').getAttribute('boxSize')
    expect(size.count).toBe(24)
    expect(size.getX(23)).toBeCloseTo(6.096)
    expect(size.getY(23)).toBeCloseTo(2.896)
  })

  it('hands a close-up face the code of its box, and none for a colour-by tint', () => {
    for (const code of [7.5, 0]) {
      const closeups = new ContainerCloseups({ createPage: () => ({ texture: new THREE.Texture(), ctx: null }), paint: () => {} })
      closeups.begin(new THREE.Vector3(0, 1, -12))
      closeups.offer(1, '40', 0, 0, 0, 0, exposedFaces('free'), () => ({ markings: describeMarkings({ id: 'MSCU3054383', size: '40', line: 'MSC', laden: true }), bodyColour: '#d8c9a3', code }))
      closeups.end()
      const mesh = closeups.group.children[0] as THREE.InstancedMesh
      const face = mesh.geometry.getAttribute('boxFace')
      expect(mesh.count).toBe(1)
      expect([face.getZ(0), face.getW(0)]).toEqual([code, -FACE_CODE.side])
      closeups.dispose()
    }
  })
})

describe('wordmark fonts', () => {
  it('has a font for the typeface of every wordmark in the atlas', () => {
    for (const l of LIVERY_ATLAS.liveries) if (l.wordmark) expect(WORDMARK_TYPEFACES).toContain(l.typeface)
  })
})
