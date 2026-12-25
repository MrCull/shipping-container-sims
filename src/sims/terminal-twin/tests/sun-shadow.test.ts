/**
 * The sun's shadow map: it covers the ground in view, holds a raised STS boom at every hour that casts shadows (#301: the
 * tip is about 126 m up), moves in steps, and is drawn again only when something it shows has changed.
 */
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { lightingFor } from '../modules/atmosphere'
import { sunPosition } from '../modules/atmosphereRig'
import { STS, stsBoundsYZ } from '../modules/equipmentDims'
import { sceneCamera } from '../modules/sceneCamera'
import { aimSunShadow, SHADOW_EVERY_FRAMES, shadowBoxFor, ShadowSchedule } from '../modules/sunShadow'

const BOUNDS = { minX: -600, maxX: 1450, minZ: -120, maxZ: 900 }

function cameraAt(position: [number, number, number], target: [number, number, number]): THREE.PerspectiveCamera {
  const camera = sceneCamera(16 / 9)
  camera.position.set(...position)
  camera.lookAt(...target)
  camera.updateMatrixWorld()
  return camera
}

function toSunAt(hour: number): THREE.Vector3 | null {
  const l = lightingFor(hour, false)
  const p = sunPosition(l)
  return l.shadows ? new THREE.Vector3(p.x, p.y, p.z).normalize() : null
}

function aimed(camera: THREE.PerspectiveCamera, toSun: THREE.Vector3): THREE.DirectionalLight {
  const sun = new THREE.DirectionalLight()
  sun.shadow.mapSize.set(2048, 2048)
  aimSunShadow(sun, toSun, shadowBoxFor(camera, toSun, BOUNDS))
  sun.shadow.updateMatrices(sun)
  return sun
}

const NOON = toSunAt(13)!

describe('sun shadow box', () => {
  it('holds every corner of a raised STS (boom at 80 degrees) and its shadow, at every shadow-casting hour', () => {
    const raised = stsBoundsYZ(80, 'malaccamax', 0)
    expect(raised.y1).toBeGreaterThan(124)
    const camera = cameraAt([300, 190, 330], [300, 0, 40])
    let checked = 0
    for (let hour = 0; hour < 24; hour += 0.5) {
      const toSun = toSunAt(hour)
      if (!toSun) continue
      const shadowCamera = aimed(camera, toSun).shadow.camera
      for (const x of [300 - STS.legSpacingX / 2 - 2, 300 + STS.legSpacingX / 2 + 2]) {
        for (const y of [raised.y0, raised.y1]) {
          for (const z of [raised.z0, raised.z1]) {
            const corner = new THREE.Vector3(x, y, z)
            const ground = corner.clone().addScaledVector(toSun, -y / toSun.y)
            // a shadow that falls outside the ground in view need not be in the map
            const at = ground.clone().project(shadowCamera)
            if (Math.abs(at.x) > 1 || Math.abs(at.y) > 1) continue
            const where = `hour ${hour}, corner ${x} ${y} ${z}`
            expect(Math.abs(corner.clone().project(shadowCamera).z), where).toBeLessThanOrEqual(1)
            expect(Math.abs(at.z), `ground, ${where}`).toBeLessThanOrEqual(1)
            checked++
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(100)
  })

  it('covers the middle of the picture, sharply close up and widely from afar', () => {
    const near = cameraAt([300, 20, 80], [300, 0, 40])
    const far = cameraAt([300, 700, 1100], [300, 0, 300])
    for (const [camera, x, z] of [[near, 300, 40], [far, 300, 300]] as const) {
      const p = new THREE.Vector3(x, 0, z).project(aimed(camera, NOON).shadow.camera)
      expect(Math.max(Math.abs(p.x), Math.abs(p.y))).toBeLessThan(1)
    }
    expect(shadowBoxFor(near, NOON, BOUNDS).half).toBeLessThan(shadowBoxFor(far, NOON, BOUNDS).half / 3)
  })

  it('stays put for a small camera move, and moves by whole texels for a larger one', () => {
    const at = (dx: number) => shadowBoxFor(cameraAt([300 + dx, 60, 200], [300 + dx, 0, 60]), NOON, BOUNDS)
    const keys = Array.from({ length: 100 }, (_, i) => at(i * 0.5).key)
    expect(new Set(keys).size).toBeLessThan(8)
    const [a, b] = [at(0), at(100)]
    expect(b.half).toBe(a.half)
    const texel = (2 * a.half) / 512
    const right = new THREE.Vector3(0, 1, 0).cross(NOON).normalize()
    const steps = b.centre.clone().sub(a.centre).dot(right) / texel
    expect(Math.abs(steps)).toBeGreaterThan(1)
    expect(steps).toBeCloseTo(Math.round(steps), 4)
  })
})

describe('sun shadow schedule', () => {
  it('draws once and then not at all while nothing changes', () => {
    const s = new ShadowSchedule()
    expect(s.due('box', 'still')).toBe(true)
    for (let i = 0; i < 20; i++) expect(s.due('box', 'still')).toBe(false)
  })

  it('draws every few frames while things move, and catches the last change', () => {
    const s = new ShadowSchedule()
    const drawn = Array.from({ length: 6 * SHADOW_EVERY_FRAMES }, (_, i) => s.due('box', `t${i}`)).filter(Boolean)
    expect(drawn).toHaveLength(6)
    const settling = Array.from({ length: 4 }, () => s.due('box', 'end'))
    expect(settling.filter(Boolean)).toHaveLength(1)
  })

  it('draws at once when the box moves or it is told to', () => {
    const s = new ShadowSchedule()
    s.due('a', 't')
    expect(s.due('b', 't')).toBe(true)
    s.invalidate()
    expect(s.due('b', 't')).toBe(true)
  })
})
